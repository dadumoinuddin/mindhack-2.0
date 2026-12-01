"""
MindHack 2.0 — Techfest Arenas & Site Admin API
================================================
Self-contained Flask Blueprint. Plugged into server.py with two lines:

    from techfest_api import techfest_bp
    app.register_blueprint(techfest_bp)

Provides
 - Public arena registration   POST /api/techfest/register
 - Site admin login/logout     POST /api/siteadmin/login | /api/siteadmin/logout
 - Site admin session check    GET  /api/siteadmin/session
 - All registrations (4 lists) GET  /api/siteadmin/registrations
 - Hackathon PPT download      GET  /api/siteadmin/hackathon/<reg_id>/ppt

Shares the same SQLite file as server.py (data/registrations.db) but only
creates/writes its own table `techfest_registrations`. The hackathon
`registrations` table is read-only from here.
"""

import os
import re
import json
import hmac
import uuid
import sqlite3
from functools import wraps
from pathlib import Path
from datetime import datetime, timezone

from flask import Blueprint, request, jsonify, session, send_file, abort

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "data" / "registrations.db"
PPT_DIR = BASE_DIR / "storage" / "presentations"

# Simple protection for now — planned upgrade: 2FA / secret codes.
# Override in .env with SITEADMIN_PASSWORD=...
SITEADMIN_PASSWORD = os.getenv("SITEADMIN_PASSWORD", "siteadminkey")

# ── Arena catalogue (single source of truth for validation) ──
ARENAS = {
    "prompt-engineering": {"name": "Prompt Engineering", "prefix": "TFPE", "min": 2, "max": 5},
    "robo-race":          {"name": "Robo Race Grand Prix", "prefix": "TFRR", "min": 2, "max": 5},
    "crickverse":         {"name": "Crickverse",          "prefix": "TFCV", "min": 2, "max": 5},
}

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^\+?[0-9\s\-()]{7,20}$")

techfest_bp = Blueprint("techfest", __name__)


@techfest_bp.record_once
def _cross_site_sessions(state):
    """If the pages are hosted on a different domain than this API (e.g. GitHub Pages
    + Render), browsers only send the login cookie when it is SameSite=None; Secure.
    Opt-in via SITEADMIN_CROSS_SITE=1 so the default local setup is unchanged."""
    if os.getenv("SITEADMIN_CROSS_SITE", "").strip().lower() in ("1", "true", "yes"):
        state.app.config["SESSION_COOKIE_SAMESITE"] = "None"
        state.app.config["SESSION_COOKIE_SECURE"] = True

# ── In-memory login throttle ──────────────────────────────────
_LOGIN_FAILS = {}  # ip -> [timestamps]
_MAX_FAILS = 5
_LOCK_SECONDS = 900


def _now_iso():
    return datetime.now(timezone.utc).isoformat()


def _db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _init_table():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with _db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS techfest_registrations (
                id TEXT PRIMARY KEY,
                arena TEXT NOT NULL,
                created_at TEXT NOT NULL,
                primary_email TEXT NOT NULL,
                team_name TEXT NOT NULL,
                team_size INTEGER NOT NULL,
                leader_name TEXT NOT NULL,
                leader_phone TEXT NOT NULL,
                college TEXT NOT NULL,
                teammates_json TEXT NOT NULL,
                agreement_accepted INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'SUBMITTED'
            )
        """)
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tf_arena ON techfest_registrations(arena)")
        conn.commit()


_init_table()


def _clean(value, limit=200):
    return str(value or "").strip()[:limit]


# ══════════════════════════════════════════════════════════════
# PUBLIC — ARENA REGISTRATION
# ══════════════════════════════════════════════════════════════
@techfest_bp.route("/api/techfest/register", methods=["POST"])
def techfest_register():
    data = request.get_json(silent=True) or request.form.to_dict()

    arena_key = _clean(data.get("arena"), 40)
    arena = ARENAS.get(arena_key)
    primary_email = _clean(data.get("primary_email"), 160).lower()
    team_name = _clean(data.get("team_name"), 60)
    leader_name = _clean(data.get("leader_name"), 80)
    leader_phone = _clean(data.get("leader_phone"), 20)
    college = _clean(data.get("college"), 160)
    agreement = str(data.get("agreement", "")).strip().lower()

    raw_mates = data.get("teammates", [])
    if isinstance(raw_mates, str):
        try:
            raw_mates = json.loads(raw_mates or "[]")
        except json.JSONDecodeError:
            raw_mates = None

    errors = []
    if not arena:
        errors.append("Unknown arena. Please register from an arena page.")
        arena = {"min": 2, "max": 5}

    try:
        team_size = int(data.get("team_size", 0))
    except (TypeError, ValueError):
        team_size = 0
    if not (arena["min"] <= team_size <= arena["max"]):
        errors.append(f"Team size must be between {arena['min']} and {arena['max']} members (including team leader).")

    if not EMAIL_RE.match(primary_email):
        errors.append("A valid primary team contact email is required.")
    if len(team_name) < 2:
        errors.append("Team name is required (minimum 2 characters).")
    if len(leader_name) < 2:
        errors.append("Leader full name is required.")
    if not PHONE_RE.match(leader_phone):
        errors.append("A valid leader phone / WhatsApp number is required.")
    if len(college) < 2:
        errors.append("College or Organization name is required.")
    if agreement not in ("true", "1", "yes", "on"):
        errors.append("You must agree to the arena rules to register.")

    teammates = []
    if not isinstance(raw_mates, list):
        errors.append("Teammates data format is invalid.")
    elif team_size and len(raw_mates) != team_size - 1:
        errors.append(f"Expected {max(team_size - 1, 0)} teammate(s) for a team size of {team_size}.")
    else:
        for idx, mate in enumerate(raw_mates, start=1):
            mate = mate if isinstance(mate, dict) else {}
            m_name = _clean(mate.get("name"), 80)
            m_email = _clean(mate.get("email"), 160).lower()
            if not m_name:
                errors.append(f"Full name for Teammate #{idx} is required.")
            if not EMAIL_RE.match(m_email):
                errors.append(f"Valid email for Teammate #{idx} is required.")
            teammates.append({"name": m_name, "email": m_email})

    if errors:
        return jsonify({"status": "error", "message": "Validation failed", "errors": errors}), 400

    with _db() as conn:
        dup = conn.execute(
            "SELECT id FROM techfest_registrations WHERE arena = ? AND primary_email = ?",
            (arena_key, primary_email),
        ).fetchone()
        if dup:
            return jsonify({
                "status": "error",
                "message": "Already registered",
                "errors": [f"This email is already registered for {arena['name']} (ID {dup['id']})."],
            }), 409

        reg_id = f"{arena['prefix']}-{uuid.uuid4().hex[:6].upper()}"
        conn.execute("""
            INSERT INTO techfest_registrations (
                id, arena, created_at, primary_email, team_name, team_size,
                leader_name, leader_phone, college, teammates_json, agreement_accepted
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        """, (reg_id, arena_key, _now_iso(), primary_email, team_name, team_size,
              leader_name, leader_phone, college, json.dumps(teammates)))
        conn.commit()

    return jsonify({
        "status": "success",
        "registration_id": reg_id,
        "arena": arena["name"],
        "team_name": team_name,
        "team_size": team_size,
    }), 201


# ══════════════════════════════════════════════════════════════
# SITE ADMIN — AUTH
# ══════════════════════════════════════════════════════════════
def siteadmin_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        if not session.get("siteadmin_ok"):
            return jsonify({"status": "error", "message": "Site admin login required."}), 401
        return f(*args, **kwargs)
    return wrapper


def _locked(ip):
    now = datetime.now(timezone.utc).timestamp()
    fails = [t for t in _LOGIN_FAILS.get(ip, []) if now - t < _LOCK_SECONDS]
    _LOGIN_FAILS[ip] = fails
    return len(fails) >= _MAX_FAILS


@techfest_bp.route("/api/siteadmin/login", methods=["POST"])
def siteadmin_login():
    ip = request.remote_addr or "unknown"
    if _locked(ip):
        return jsonify({"status": "error", "message": "Too many attempts. Try again in 15 minutes."}), 429

    password = str((request.get_json(silent=True) or {}).get("password", ""))
    if hmac.compare_digest(password.encode(), SITEADMIN_PASSWORD.encode()):
        _LOGIN_FAILS.pop(ip, None)
        session.permanent = True
        session["siteadmin_ok"] = True
        return jsonify({"status": "success"})

    _LOGIN_FAILS.setdefault(ip, []).append(datetime.now(timezone.utc).timestamp())
    return jsonify({"status": "error", "message": "Incorrect password."}), 401


@techfest_bp.route("/api/siteadmin/logout", methods=["POST"])
def siteadmin_logout():
    session.pop("siteadmin_ok", None)
    return jsonify({"status": "success"})


@techfest_bp.route("/api/siteadmin/session", methods=["GET"])
def siteadmin_session():
    return jsonify({"status": "success", "authenticated": bool(session.get("siteadmin_ok"))})


# ══════════════════════════════════════════════════════════════
# SITE ADMIN — DATA
# ══════════════════════════════════════════════════════════════
def _table_exists(conn, name):
    return conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)
    ).fetchone() is not None


def _parse_mates(raw):
    try:
        mates = json.loads(raw or "[]")
        return mates if isinstance(mates, list) else []
    except json.JSONDecodeError:
        return []


@techfest_bp.route("/api/siteadmin/registrations", methods=["GET"])
@siteadmin_required
def siteadmin_registrations():
    with _db() as conn:
        hackathon = []
        if _table_exists(conn, "registrations"):
            for r in conn.execute("SELECT * FROM registrations ORDER BY created_at DESC"):
                row = dict(r)
                row.pop("payment_signature", None)
                row["teammates"] = _parse_mates(row.pop("teammates_json", "[]"))
                row["has_ppt"] = bool(row.get("ppt_filename"))
                hackathon.append(row)

        arenas = {key: [] for key in ARENAS}
        for r in conn.execute("SELECT * FROM techfest_registrations ORDER BY created_at DESC"):
            row = dict(r)
            row["teammates"] = _parse_mates(row.pop("teammates_json", "[]"))
            arenas.setdefault(row["arena"], []).append(row)

    return jsonify({
        "status": "success",
        "generated_at": _now_iso(),
        "categories": [
            {"key": "hackathon", "name": "MindHack AI Hackathon", "rows": hackathon},
            *[{"key": k, "name": v["name"], "rows": arenas.get(k, [])} for k, v in ARENAS.items()],
        ],
    })


@techfest_bp.route("/api/siteadmin/hackathon/<reg_id>/ppt", methods=["GET"])
@siteadmin_required
def siteadmin_hackathon_ppt(reg_id):
    with _db() as conn:
        row = conn.execute(
            "SELECT ppt_filename, ppt_original_name FROM registrations WHERE id = ?", (reg_id.strip(),)
        ).fetchone()
    if not row or not row["ppt_filename"]:
        abort(404)
    path = (PPT_DIR / row["ppt_filename"]).resolve()
    if PPT_DIR.resolve() not in path.parents or not path.is_file():
        abort(404)
    return send_file(path, as_attachment=True, download_name=row["ppt_original_name"] or path.name)
