"""
MindHack 2.0 - Official Server & Admin CMS Backend
===================================================
Built with Python & Flask.
Zero external database dependencies required (uses built-in SQLite).
Features:
 - Secure Admin Authentication & Session Management
 - Role-based access control & Login rate limiting
 - Audit logging of all administrative actions
 - Comprehensive Event & Content Management APIs
 - Secure registration query, CSV export & presentation download
 - Razorpay payment order creation and signature verification
"""

import os
import re
import csv
import io
import json
import uuid
import hmac
import hashlib
import sqlite3
from functools import wraps
from datetime import datetime, timezone, timedelta
from pathlib import Path
from flask import (
    Flask, request, jsonify, send_from_directory,
    session, redirect, send_file, abort
)
from werkzeug.utils import secure_filename
from werkzeug.security import generate_password_hash, check_password_hash

# ── Load Environment Variables ────────────────────────────────
def load_env():
    env_file = Path(__file__).resolve().parent / ".env"
    if env_file.exists():
        with open(env_file, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    key, val = line.split("=", 1)
                    os.environ.setdefault(key.strip(), val.strip())

load_env()

# ── Configuration ─────────────────────────────────────────────
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
STORAGE_DIR = BASE_DIR / "storage" / "presentations"
DB_PATH = DATA_DIR / "registrations.db"

# Ensure directories exist
DATA_DIR.mkdir(parents=True, exist_ok=True)
STORAGE_DIR.mkdir(parents=True, exist_ok=True)

# Central Registration Fee Configuration (INR)
raw_fee = os.getenv("REGISTRATION_FEE_INR", "").strip()
try:
    REGISTRATION_FEE = float(raw_fee) if raw_fee and raw_fee.lower() != "null" else None
except ValueError:
    REGISTRATION_FEE = None

# Razorpay Credentials (set in .env)
RAZORPAY_KEY_ID = os.getenv("RAZORPAY_KEY_ID", "").strip()
RAZORPAY_KEY_SECRET = os.getenv("RAZORPAY_KEY_SECRET", "").strip()

# File Upload Settings
MAX_FILE_SIZE = int(os.getenv("MAX_CONTENT_LENGTH", 10 * 1024 * 1024))  # 10 MB
ALLOWED_EXTENSIONS = {".ppt", ".pptx"}

# ── Flask Application Setup ───────────────────────────────────
app = Flask(__name__, static_folder=str(BASE_DIR), static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = MAX_FILE_SIZE
app.secret_key = os.getenv("SECRET_KEY", "mindhack-2.0-secure-secret-key-2026")
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(hours=8)
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"

# ── In-Memory Rate Limiter for Login ───────────────────────────
LOGIN_ATTEMPTS = {}  # { ip_address: [timestamp, ...] }
MAX_LOGIN_ATTEMPTS = 5
LOCKOUT_DURATION = 900  # 15 minutes in seconds

def is_rate_limited(ip):
    now = datetime.now(timezone.utc).timestamp()
    attempts = LOGIN_ATTEMPTS.get(ip, [])
    # Filter attempts within the lockout window
    attempts = [t for t in attempts if now - t < LOCKOUT_DURATION]
    LOGIN_ATTEMPTS[ip] = attempts
    return len(attempts) >= MAX_LOGIN_ATTEMPTS

def record_failed_login(ip):
    now = datetime.now(timezone.utc).timestamp()
    attempts = LOGIN_ATTEMPTS.get(ip, [])
    attempts.append(now)
    LOGIN_ATTEMPTS[ip] = attempts

def clear_failed_logins(ip):
    if ip in LOGIN_ATTEMPTS:
        del LOGIN_ATTEMPTS[ip]

# ── Cross-Origin Resource Sharing (CORS) Support ─────────────
@app.after_request
def add_cors_headers(response):
    origin = request.headers.get("Origin")
    if origin:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Requested-With"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
    else:
        response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Requested-With"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
    return response

@app.before_request
def handle_options_preflight():
    if request.method == "OPTIONS":
        res = app.make_default_options_response()
        origin = request.headers.get("Origin")
        if origin:
            res.headers["Access-Control-Allow-Origin"] = origin
            res.headers["Access-Control-Allow-Credentials"] = "true"
            res.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Requested-With"
            res.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
        else:
            res.headers["Access-Control-Allow-Origin"] = "*"
            res.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Requested-With"
            res.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS"
        return res

# ── Database Initialization & Connection ──────────────────────
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    with get_db() as conn:
        # 1. Registrations Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS registrations (
                id TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                primary_email TEXT NOT NULL,
                team_name TEXT NOT NULL,
                team_size INTEGER NOT NULL,
                leader_name TEXT NOT NULL,
                leader_phone TEXT NOT NULL,
                college TEXT NOT NULL,
                teammates_json TEXT NOT NULL,
                track TEXT NOT NULL,
                other_track TEXT,
                project_summary TEXT NOT NULL,
                ppt_filename TEXT NOT NULL,
                ppt_original_name TEXT NOT NULL,
                ppt_filesize INTEGER NOT NULL,
                github_url TEXT,
                agreement_accepted INTEGER NOT NULL,
                payment_order_id TEXT,
                payment_id TEXT,
                payment_signature TEXT,
                payment_status TEXT NOT NULL DEFAULT 'PENDING',
                registration_status TEXT NOT NULL DEFAULT 'PAYMENT_PENDING',
                amount_inr REAL,
                currency TEXT DEFAULT 'INR'
            )
        """)

        # 2. Admins Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS admins (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                full_name TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'superadmin',
                created_at TEXT NOT NULL,
                last_login TEXT,
                failed_login_attempts INTEGER DEFAULT 0,
                locked_until TEXT
            )
        """)

        # 3. Event Settings Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS event_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                event_name TEXT NOT NULL,
                edition TEXT NOT NULL,
                tagline TEXT NOT NULL,
                description TEXT NOT NULL,
                event_date TEXT NOT NULL,
                event_start_time TEXT NOT NULL,
                countdown_target TEXT NOT NULL,
                venue TEXT NOT NULL,
                city TEXT NOT NULL,
                registration_fee TEXT NOT NULL,
                registration_deadline TEXT NOT NULL,
                is_registration_open INTEGER NOT NULL DEFAULT 1,
                event_status TEXT NOT NULL DEFAULT 'Upcoming',
                announcement_banner TEXT,
                is_announcement_active INTEGER DEFAULT 0,
                footer_copyright TEXT NOT NULL,
                footer_disclaimer TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
        """)

        # 4. Domains Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS domains (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                icon TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                display_order INTEGER DEFAULT 0,
                is_active INTEGER DEFAULT 1
            )
        """)

        # 5. Highlights Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS highlights (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                badge TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                emoji TEXT NOT NULL,
                display_order INTEGER DEFAULT 0,
                is_active INTEGER DEFAULT 1
            )
        """)

        # 6. Prizes Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS prizes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                rank_key TEXT UNIQUE NOT NULL,
                rank_title TEXT NOT NULL,
                amount TEXT NOT NULL,
                description TEXT,
                perks_json TEXT NOT NULL,
                display_order INTEGER DEFAULT 0
            )
        """)

        # 7. Sponsors Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS sponsors (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                category TEXT NOT NULL,
                website_url TEXT,
                logo_url TEXT,
                display_order INTEGER DEFAULT 0,
                is_active INTEGER DEFAULT 1
            )
        """)

        # 8. FAQs Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS faqs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                question TEXT NOT NULL,
                answer TEXT NOT NULL,
                category TEXT DEFAULT 'General',
                display_order INTEGER DEFAULT 0,
                is_active INTEGER DEFAULT 1
            )
        """)

        # 9. Contact Settings Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS contact_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                email TEXT NOT NULL,
                phone TEXT,
                whatsapp TEXT,
                address TEXT,
                city TEXT,
                map_link TEXT,
                twitter_url TEXT,
                instagram_url TEXT,
                linkedin_url TEXT,
                discord_url TEXT,
                committee_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
        """)

        # 10. Audit Logs Table
        conn.execute("""
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                admin_email TEXT NOT NULL,
                action TEXT NOT NULL,
                entity TEXT NOT NULL,
                details TEXT,
                ip_address TEXT,
                created_at TEXT NOT NULL
            )
        """)

        conn.commit()
        seed_default_cms_data(conn)

def seed_default_cms_data(conn):
    """Seed initial defaults from official MindHack config if tables are empty."""
    now_iso = datetime.now(timezone.utc).isoformat()

    # Seed Event Settings
    if not conn.execute("SELECT 1 FROM event_settings WHERE id = 1").fetchone():
        conn.execute("""
            INSERT INTO event_settings (
                id, event_name, edition, tagline, description,
                event_date, event_start_time, countdown_target, venue, city,
                registration_fee, registration_deadline, is_registration_open,
                event_status, announcement_banner, is_announcement_active,
                footer_copyright, footer_disclaimer, updated_at
            ) VALUES (
                1, 'MindHack 2.0', '2nd Edition', 'Hack the Future. Build the Impossible.',
                'A premier 36-hour hackathon bringing together creative developers, designers, and innovators.',
                '19–20 March 2027', '12:00 AM IST', '2027-03-19T00:00:00+05:30',
                'Main Auditorium & Innovation Labs', 'Bangalore, India',
                'To Be Announced', '20 November 2026', 1,
                'Upcoming', 'Official registrations are now open for MindHack 2.0!', 1,
                '© 2026 MindHack 2.0. All rights reserved.',
                'Website under development. All details are subject to change.', ?
            )
        """, (now_iso,))

    # Seed Domains
    if conn.execute("SELECT COUNT(*) FROM domains").fetchone()[0] == 0:
        default_domains = [
            ("🤖", "Artificial Intelligence & Machine Learning", "Build intelligent systems, predictive models, and AI-powered solutions.", 1),
            ("⛓️", "Web3 & Decentralised Technologies", "Explore blockchain, smart contracts, and decentralised applications.", 2),
            ("🩺", "HealthTech & MedTech", "Create technology solutions that advance healthcare, diagnostics, and wellness.", 3),
            ("🌱", "Sustainability & CleanTech", "Innovate for a greener planet, energy efficiency, and a sustainable future.", 4),
            ("🎓", "EdTech & Social Impact", "Reimagine education, accessibility, and community-driven social impact.", 5),
            ("🔒", "Cybersecurity & Privacy", "Build tools that protect data, identity, and modern digital infrastructure.", 6)
        ]
        conn.executemany("""
            INSERT INTO domains (icon, title, description, display_order, is_active)
            VALUES (?, ?, ?, ?, 1)
        """, default_domains)

    # Seed Highlights
    if conn.execute("SELECT COUNT(*) FROM highlights").fetchone()[0] == 0:
        default_highlights = [
            ("⚡", "Experience", "36-Hour Hackathon", "36 hours of continuous hacking, creative collaboration, and intense building.", 1),
            ("👥", "Network", "500+ Participants", "Compete alongside top talent from prestigious colleges across the country.", 2),
            ("🏆", "Rewards", "Prize Pool & Grants", "Win cash prizes, sponsor bounties, direct interview tracks, and cloud credits.", 3),
            ("🧠", "Mentorship", "Industry Mentors", "Direct mentorship from experienced founders, engineers, and researchers.", 4),
            ("🍕", "Perks", "Food & Swag Bags", "Free meals, late-night snacks, caffeine stations, and premium hackathon merch.", 5),
            ("🚀", "Opportunity", "Incubation Fast-Track", "Opportunity to pitch to angel investors and seed accelerator programs.", 6)
        ]
        conn.executemany("""
            INSERT INTO highlights (emoji, badge, title, description, display_order, is_active)
            VALUES (?, ?, ?, ?, ?, 1)
        """, default_highlights)

    # Seed Prizes
    if conn.execute("SELECT COUNT(*) FROM prizes").fetchone()[0] == 0:
        default_prizes = [
            ("first", "1st Place (Winner)", "To Be Announced", "The ultimate MindHack 2.0 Champion.", json.dumps(["Grand Trophy & Certificate", "Direct Fast-track Interviews", "Cloud Credits & Partner Perks", "Exclusive Champion Swag"]), 1),
            ("second", "2nd Place (Runner Up)", "To Be Announced", "First runner-up outstanding project.", json.dumps(["Silver Trophy & Certificate", "Partner Mentorship Sessions", "Cloud Credits", "MindHack Merch"]), 2),
            ("third", "3rd Place (Second Runner Up)", "To Be Announced", "Second runner-up impressive solution.", json.dumps(["Bronze Trophy & Certificate", "Cloud Credits", "MindHack Merch"]), 3),
            ("domain", "Domain Excellence Awards", "To Be Announced", "Top project across each individual domain track.", json.dumps(["Domain Winner Certificate", "Track Sponsor Recognition", "Special Partner Bounty"]), 4)
        ]
        conn.executemany("""
            INSERT INTO prizes (rank_key, rank_title, amount, description, perks_json, display_order)
            VALUES (?, ?, ?, ?, ?, ?)
        """, default_prizes)

    # Seed FAQs
    if conn.execute("SELECT COUNT(*) FROM faqs").fetchone()[0] == 0:
        default_faqs = [
            ("Who can participate in MindHack 2.0?", "MindHack 2.0 is open to all undergraduate and postgraduate students from any college or university. Cross-department and inter-college teams are welcome.", "General", 1),
            ("What is the allowed team size?", "Teams must have a minimum of 2 and a maximum of 5 members (including the team leader). Solo participation is not permitted.", "General", 2),
            ("What is the registration fee?", "Registration details and fee policy are being finalized by organizers and will be displayed on the registration page.", "Registration", 3),
            ("What should we submit during registration?", "Teams submit their basic contact info, select a track, describe their project summary, and upload an introductory project presentation (.ppt or .pptx, max 10MB).", "Submission", 4),
            ("Will food, beverages, and rest areas be provided?", "Yes! Full catering (breakfast, lunch, dinner, midnight snacks, and coffee) as well as quiet rest zones are provided for all confirmed attendees.", "Logistics", 5),
            ("Can we work on an existing project?", "No. All core code and solutions must be built from scratch during the 36-hour hackathon period. Open-source libraries and APIs are permitted.", "Rules", 6)
        ]
        conn.executemany("""
            INSERT INTO faqs (question, answer, category, display_order, is_active)
            VALUES (?, ?, ?, ?, 1)
        """, default_faqs)

    # Seed Contact Settings
    if not conn.execute("SELECT 1 FROM contact_settings WHERE id = 1").fetchone():
        default_committee = [
            {"role": "Faculty Coordinator", "name": "Prof. S. R. Sharma", "dept": "Dept. of Computer Science"},
            {"role": "Student Coordinator", "name": "Aditya Verma", "dept": "Lead Organiser"},
            {"role": "Technical Lead", "name": "Sneha Nair", "dept": "Tech Operations"},
            {"role": "Design Lead", "name": "Karthik R.", "dept": "Brand & UI/UX"}
        ]
        conn.execute("""
            INSERT INTO contact_settings (
                id, email, phone, whatsapp, address, city, map_link,
                twitter_url, instagram_url, linkedin_url, discord_url,
                committee_json, updated_at
            ) VALUES (
                1, 'contact@mindhack.dev', '+91 98765 43210', '+91 98765 43210',
                'Innovation Complex, Tech Campus, Off Outer Ring Road',
                'Bangalore, Karnataka, India',
                'https://maps.google.com',
                'https://twitter.com/mindhack_dev',
                'https://instagram.com/mindhack.dev',
                'https://linkedin.com/company/mindhack',
                'https://discord.gg/mindhack',
                ?, ?
            )
        """, (json.dumps(default_committee), now_iso))

    conn.commit()

init_db()

# ── Helper: Audit Logger ──────────────────────────────────────
def log_audit_action(action, entity, details=""):
    admin_email = session.get("admin_email", "System")
    ip_addr = request.remote_addr or "127.0.0.1"
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        with get_db() as conn:
            conn.execute("""
                INSERT INTO audit_logs (admin_email, action, entity, details, ip_address, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (admin_email, action, entity, details, ip_addr, now_iso))
            conn.commit()
    except Exception as e:
        app.logger.error(f"Audit log error: {e}")

# ── Middleware: Admin Authentication Decorator ────────────────
def admin_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if not session.get("admin_id"):
            if request.path.startswith("/api/"):
                return jsonify({"status": "error", "message": "Authentication required. Please log in as an administrator."}), 401
            return redirect("/admin/login")
        return f(*args, **kwargs)
    return decorated_function

# ── Helper Validators ─────────────────────────────────────────
EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_REGEX = re.compile(r"^\+?[0-9\s\-()]{7,20}$")
VALID_TRACKS = [
    "AI / Machine Learning",
    "Web3 / Blockchain",
    "FinTech",
    "HealthTech",
    "Open Innovation",
    "Other",
]

def generate_registration_id():
    return f"MH26-{uuid.uuid4().hex[:6].upper()}"

# ══════════════════════════════════════════════════════════════
# PUBLIC ROUTES & PAGES
# ══════════════════════════════════════════════════════════════

@app.route("/")
def index():
    return send_from_directory(BASE_DIR, "index.html")

@app.route("/register")
def register_page():
    return send_from_directory(BASE_DIR, "register.html")

@app.route("/confirmation")
def confirmation_page():
    return send_from_directory(BASE_DIR, "confirmation.html")

@app.route("/admin/login")
def admin_login_page():
    if session.get("admin_id"):
        return redirect("/admin/dashboard")
    return send_from_directory(BASE_DIR, "admin-login.html")

@app.route("/admin/dashboard")
@admin_required
def admin_dashboard_page():
    return send_from_directory(BASE_DIR, "admin-dashboard.html")

@app.route("/admin/<path:filename>")
def admin_static_assets(filename):
    """Ensure relative assets requested from /admin/ paths resolve correctly."""
    target_file = BASE_DIR / filename
    if target_file.exists() and target_file.is_file() and not filename.startswith((".", "data", "storage")):
        return send_from_directory(BASE_DIR, filename)
    abort(404)

# ══════════════════════════════════════════════════════════════
# PUBLIC CONTENT API (FOR DYNAMIC WEBSITE HYDRATION)
# ══════════════════════════════════════════════════════════════

@app.route("/api/public/content", methods=["GET"])
def get_public_content():
    """Returns live published content for the homepage without needing code changes."""
    with get_db() as conn:
        settings = dict(conn.execute("SELECT * FROM event_settings WHERE id = 1").fetchone())
        contact = dict(conn.execute("SELECT * FROM contact_settings WHERE id = 1").fetchone())
        domains = [dict(r) for r in conn.execute("SELECT * FROM domains WHERE is_active = 1 ORDER BY display_order ASC")]
        highlights = [dict(r) for r in conn.execute("SELECT * FROM highlights WHERE is_active = 1 ORDER BY display_order ASC")]
        prizes = [dict(r) for r in conn.execute("SELECT * FROM prizes ORDER BY display_order ASC")]
        sponsors = [dict(r) for r in conn.execute("SELECT * FROM sponsors WHERE is_active = 1 ORDER BY display_order ASC")]
        faqs = [dict(r) for r in conn.execute("SELECT * FROM faqs WHERE is_active = 1 ORDER BY display_order ASC")]

        for p in prizes:
            p["perks"] = json.loads(p.get("perks_json", "[]"))
        contact["committee"] = json.loads(contact.get("committee_json", "[]"))

        return jsonify({
            "status": "success",
            "event": settings,
            "contact": contact,
            "domains": domains,
            "highlights": highlights,
            "prizes": prizes,
            "sponsors": sponsors,
            "faqs": faqs
        })

@app.route("/api/config", methods=["GET"])
def get_config():
    """Returns registration config for frontend forms."""
    with get_db() as conn:
        settings = conn.execute("SELECT registration_fee, is_registration_open FROM event_settings WHERE id = 1").fetchone()
        fee_str = settings["registration_fee"] if settings else "To Be Announced"
        is_open = bool(settings["is_registration_open"]) if settings else True

    is_gateway_ready = bool(RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET and REGISTRATION_FEE is not None)
    return jsonify({
        "status": "success",
        "fee": REGISTRATION_FEE,
        "fee_display": fee_str,
        "currency": "INR",
        "is_open": is_open,
        "gateway_ready": is_gateway_ready,
        "razorpay_key_id": RAZORPAY_KEY_ID if is_gateway_ready else None,
        "max_file_size_mb": MAX_FILE_SIZE // (1024 * 1024),
    })

# ══════════════════════════════════════════════════════════════
# PUBLIC REGISTRATION & PAYMENT APIS
# ══════════════════════════════════════════════════════════════

@app.route("/api/register", methods=["POST"])
def submit_registration():
    try:
        primary_email = request.form.get("primary_email", "").strip()
        team_name = request.form.get("team_name", "").strip()
        raw_team_size = request.form.get("team_size", "").strip()
        leader_name = request.form.get("leader_name", "").strip()
        leader_phone = request.form.get("leader_phone", "").strip()
        college = request.form.get("college", "").strip()
        raw_teammates = request.form.get("teammates", "[]").strip()
        track = request.form.get("track", "").strip()
        other_track = request.form.get("other_track", "").strip()
        project_summary = request.form.get("project_summary", "").strip()
        github_url = request.form.get("github_url", "").strip()
        agreement = request.form.get("agreement", "").strip().lower()

        errors = []

        if not primary_email or not EMAIL_REGEX.match(primary_email):
            errors.append("A valid primary team contact email is required.")
        if not team_name or len(team_name) < 2:
            errors.append("Team name is required (minimum 2 characters).")

        try:
            team_size = int(raw_team_size)
            if team_size < 2 or team_size > 5:
                errors.append("Team size must be between 2 and 5 members (including team leader).")
        except ValueError:
            errors.append("Valid team size between 2 and 5 is required.")
            team_size = 2

        if not leader_name or len(leader_name) < 2:
            errors.append("Leader full name is required.")
        if not leader_phone or not PHONE_REGEX.match(leader_phone):
            errors.append("A valid leader phone / WhatsApp number is required.")
        if not college or len(college) < 2:
            errors.append("College or Organization name is required.")

        try:
            teammates = json.loads(raw_teammates)
            expected_teammates = team_size - 1
            if len(teammates) != expected_teammates:
                errors.append(f"Expected {expected_teammates} teammate(s) for a team size of {team_size}.")
            else:
                for idx, mate in enumerate(teammates, start=1):
                    m_name = mate.get("name", "").strip()
                    m_email = mate.get("email", "").strip()
                    if not m_name:
                        errors.append(f"Full name for Teammate #{idx} is required.")
                    if not m_email or not EMAIL_REGEX.match(m_email):
                        errors.append(f"Valid email for Teammate #{idx} is required.")
        except json.JSONDecodeError:
            errors.append("Teammates data format is invalid.")
            teammates = []

        if track not in VALID_TRACKS:
            errors.append("Please select a valid hackathon track.")
        if track == "Other" and not other_track:
            errors.append("Please specify your custom track since 'Other' was selected.")

        if not project_summary or len(project_summary) < 20:
            errors.append("Project summary is required (minimum 20 characters).")
        if len(project_summary) > 2000:
            errors.append("Project summary exceeds maximum limit of 2000 characters.")

        if github_url and not (github_url.startswith("http://") or github_url.startswith("https://")):
            errors.append("GitHub / Portfolio URL must start with http:// or https://")

        if agreement not in ("true", "1", "yes", "on"):
            errors.append("You must agree to the hackathon rules to register.")

        if "ppt_file" not in request.files:
            errors.append("Project presentation (.ppt or .pptx) file is required.")
            ppt_file = None
        else:
            ppt_file = request.files["ppt_file"]
            if ppt_file.filename == "":
                errors.append("No file selected for project presentation.")
            else:
                ext = Path(ppt_file.filename).suffix.lower()
                if ext not in ALLOWED_EXTENSIONS:
                    errors.append(f"Invalid file type '{ext}'. Only .ppt and .pptx formats are permitted.")

        if errors:
            return jsonify({"status": "error", "message": "Validation failed", "errors": errors}), 400

        # Save presentation securely
        original_filename = secure_filename(ppt_file.filename)
        file_ext = Path(original_filename).suffix.lower()
        reg_id = generate_registration_id()
        saved_filename = f"{reg_id}_{uuid.uuid4().hex[:8]}{file_ext}"
        saved_path = STORAGE_DIR / saved_filename
        
        ppt_file.save(str(saved_path))
        file_size = os.path.getsize(saved_path)

        if file_size > MAX_FILE_SIZE:
            if saved_path.exists():
                os.remove(saved_path)
            return jsonify({"status": "error", "message": f"Presentation file exceeds maximum allowed limit of {MAX_FILE_SIZE // (1024*1024)} MB."}), 400

        now_iso = datetime.now(timezone.utc).isoformat()
        
        if REGISTRATION_FEE is None:
            payment_status = "PENDING"
            reg_status = "PAYMENT_PENDING"
            amount_to_pay = None
        elif REGISTRATION_FEE == 0:
            payment_status = "PAID"
            reg_status = "CONFIRMED"
            amount_to_pay = 0
        else:
            payment_status = "PENDING"
            reg_status = "PAYMENT_PENDING"
            amount_to_pay = REGISTRATION_FEE

        with get_db() as conn:
            conn.execute("""
                INSERT INTO registrations (
                    id, created_at, primary_email, team_name, team_size,
                    leader_name, leader_phone, college, teammates_json,
                    track, other_track, project_summary, ppt_filename,
                    ppt_original_name, ppt_filesize, github_url, agreement_accepted,
                    payment_status, registration_status, amount_inr
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                reg_id, now_iso, primary_email, team_name, team_size,
                leader_name, leader_phone, college, json.dumps(teammates),
                track, other_track if track == "Other" else None,
                project_summary, saved_filename, original_filename, file_size,
                github_url if github_url else None, 1,
                payment_status, reg_status, amount_to_pay
            ))
            conn.commit()

        razorpay_ready = bool(RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET and REGISTRATION_FEE and REGISTRATION_FEE > 0)

        return jsonify({
            "status": "success",
            "message": "Registration submitted successfully.",
            "registration_id": reg_id,
            "team_name": team_name,
            "track": track if track != "Other" else f"Other ({other_track})",
            "registration_status": reg_status,
            "payment_status": payment_status,
            "fee": REGISTRATION_FEE,
            "razorpay_ready": razorpay_ready,
        }), 201

    except Exception as e:
        app.logger.error(f"Error submitting registration: {e}")
        return jsonify({"status": "error", "message": f"Server error: {str(e)}"}), 500

@app.route("/api/registration/<reg_id>", methods=["GET"])
def get_registration(reg_id):
    reg_id = reg_id.strip()
    with get_db() as conn:
        row = conn.execute("SELECT * FROM registrations WHERE id = ?", (reg_id,)).fetchone()
        if not row:
            return jsonify({"status": "error", "message": "Registration not found"}), 404

        track_display = row["track"]
        if track_display == "Other" and row["other_track"]:
            track_display = f"Other ({row['other_track']})"

        return jsonify({
            "status": "success",
            "data": {
                "id": row["id"],
                "created_at": row["created_at"],
                "team_name": row["team_name"],
                "team_size": row["team_size"],
                "leader_name": row["leader_name"],
                "college": row["college"],
                "track": track_display,
                "payment_status": row["payment_status"],
                "registration_status": row["registration_status"],
                "payment_id": row["payment_id"],
                "amount_inr": row["amount_inr"]
            }
        })

@app.route("/api/payment/create-order", methods=["POST"])
def create_payment_order():
    data = request.get_json() or {}
    reg_id = data.get("registration_id", "").strip()

    if not reg_id:
        return jsonify({"status": "error", "message": "Missing registration_id"}), 400

    if not (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET and REGISTRATION_FEE and REGISTRATION_FEE > 0):
        return jsonify({
            "status": "error",
            "message": "Official registration fee or Razorpay credentials have not been configured yet.",
            "code": "PAYMENT_GATEWAY_NOT_READY"
        }), 400

    with get_db() as conn:
        row = conn.execute("SELECT * FROM registrations WHERE id = ?", (reg_id,)).fetchone()
        if not row:
            return jsonify({"status": "error", "message": "Registration record not found."}), 404

        if row["payment_status"] == "PAID" and row["registration_status"] == "CONFIRMED":
            return jsonify({
                "status": "already_paid",
                "message": "Payment has already been confirmed for this registration.",
                "registration_id": reg_id
            }), 200

        amount_paise = int(REGISTRATION_FEE * 100)
        receipt_id = f"rcpt_{reg_id}"

        try:
            import requests
            response = requests.post(
                "https://api.razorpay.com/v1/orders",
                auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET),
                json={
                    "amount": amount_paise,
                    "currency": "INR",
                    "receipt": receipt_id,
                    "notes": {
                        "registration_id": reg_id,
                        "team_name": row["team_name"],
                        "leader_email": row["primary_email"]
                    }
                },
                timeout=10
            )

            if response.status_code not in (200, 201):
                return jsonify({"status": "error", "message": "Failed to create Razorpay order.", "details": response.json()}), 502

            order_data = response.json()
            order_id = order_data["id"]

            conn.execute("UPDATE registrations SET payment_order_id = ? WHERE id = ?", (order_id, reg_id))
            conn.commit()

            return jsonify({
                "status": "success",
                "order_id": order_id,
                "amount": amount_paise,
                "currency": "INR",
                "key_id": RAZORPAY_KEY_ID,
                "team_name": row["team_name"],
                "primary_email": row["primary_email"],
                "leader_phone": row["leader_phone"]
            })

        except Exception as e:
            return jsonify({"status": "error", "message": f"Payment gateway request failed: {str(e)}"}), 500

@app.route("/api/payment/verify", methods=["POST"])
def verify_payment():
    data = request.get_json() or {}
    reg_id = data.get("registration_id", "").strip()
    razorpay_order_id = data.get("razorpay_order_id", "").strip()
    razorpay_payment_id = data.get("razorpay_payment_id", "").strip()
    razorpay_signature = data.get("razorpay_signature", "").strip()

    if not all([reg_id, razorpay_order_id, razorpay_payment_id, razorpay_signature]):
        return jsonify({"status": "error", "message": "Missing required payment verification parameters."}), 400

    if not RAZORPAY_KEY_SECRET:
        return jsonify({"status": "error", "message": "Razorpay secret key not configured on server."}), 500

    body = f"{razorpay_order_id}|{razorpay_payment_id}".encode("utf-8")
    expected_sig = hmac.new(key=RAZORPAY_KEY_SECRET.encode("utf-8"), msg=body, digestmod=hashlib.sha256).hexdigest()

    if not hmac.compare_digest(expected_sig, razorpay_signature):
        with get_db() as conn:
            conn.execute("UPDATE registrations SET payment_status = 'FAILED', registration_status = 'PAYMENT_FAILED' WHERE id = ?", (reg_id,))
            conn.commit()
        return jsonify({"status": "error", "message": "Cryptographic payment signature mismatch."}), 400

    with get_db() as conn:
        row = conn.execute("SELECT * FROM registrations WHERE id = ?", (reg_id,)).fetchone()
        if not row:
            return jsonify({"status": "error", "message": "Registration record not found."}), 404

        conn.execute("""
            UPDATE registrations
            SET payment_order_id = ?, payment_id = ?, payment_signature = ?,
                payment_status = 'PAID', registration_status = 'CONFIRMED'
            WHERE id = ?
        """, (razorpay_order_id, razorpay_payment_id, razorpay_signature, reg_id))
        conn.commit()

    return jsonify({
        "status": "success",
        "message": "Payment verified and registration confirmed.",
        "registration_id": reg_id,
        "payment_status": "PAID",
        "registration_status": "CONFIRMED"
    })

# ══════════════════════════════════════════════════════════════
# ADMIN AUTHENTICATION APIS
# ══════════════════════════════════════════════════════════════

@app.route("/api/admin/login", methods=["POST"])
def admin_login():
    ip_addr = request.remote_addr or "127.0.0.1"

    if is_rate_limited(ip_addr):
        return jsonify({
            "status": "error",
            "message": "Too many failed login attempts. For security reasons, please try again in 15 minutes."
        }), 429

    data = request.get_json() or {}
    email = data.get("email", "").strip().lower()
    password = data.get("password", "").strip()

    if not email or not password:
        return jsonify({"status": "error", "message": "Email and password are required."}), 400

    with get_db() as conn:
        admin = conn.execute("SELECT * FROM admins WHERE LOWER(email) = ?", (email,)).fetchone()

        if not admin or not check_password_hash(admin["password_hash"], password):
            record_failed_login(ip_addr)
            log_audit_action("LOGIN_FAILED", "Admin Auth", f"Failed attempt for email: {email}")
            return jsonify({"status": "error", "message": "Invalid email or password."}), 401

        # Successful login
        clear_failed_logins(ip_addr)
        session.permanent = True
        session["admin_id"] = admin["id"]
        session["admin_email"] = admin["email"]
        session["admin_name"] = admin["full_name"]
        session["admin_role"] = admin["role"]

        now_iso = datetime.now(timezone.utc).isoformat()
        conn.execute("UPDATE admins SET last_login = ?, failed_login_attempts = 0 WHERE id = ?", (now_iso, admin["id"]))
        conn.commit()

        log_audit_action("LOGIN_SUCCESS", "Admin Auth", f"Logged in from IP: {ip_addr}")

        return jsonify({
            "status": "success",
            "message": "Authentication successful.",
            "admin": {
                "id": admin["id"],
                "email": admin["email"],
                "full_name": admin["full_name"],
                "role": admin["role"]
            }
        })

@app.route("/api/admin/logout", methods=["POST"])
def admin_logout():
    log_audit_action("LOGOUT", "Admin Auth", "Logged out")
    session.clear()
    return jsonify({"status": "success", "message": "Logged out successfully."})

@app.route("/api/admin/me", methods=["GET"])
@admin_required
def admin_me():
    return jsonify({
        "status": "success",
        "admin": {
            "id": session.get("admin_id"),
            "email": session.get("admin_email"),
            "full_name": session.get("admin_name"),
            "role": session.get("admin_role")
        }
    })

# ══════════════════════════════════════════════════════════════
# ADMIN DASHBOARD & REGISTRATION MANAGEMENT APIS
# ══════════════════════════════════════════════════════════════

@app.route("/api/admin/overview", methods=["GET"])
@admin_required
def admin_overview():
    """Provides high-level real metrics strictly based on existing verified records."""
    with get_db() as conn:
        total_registrations = conn.execute("SELECT COUNT(*) FROM registrations").fetchone()[0]
        total_teams = conn.execute("SELECT COUNT(DISTINCT team_name) FROM registrations").fetchone()[0]
        confirmed_count = conn.execute("""
            SELECT COUNT(*) FROM registrations
            WHERE registration_status = 'CONFIRMED' OR payment_status = 'PAID'
        """).fetchone()[0]
        successful_payments = conn.execute("""
            SELECT COUNT(*) FROM registrations
            WHERE payment_status = 'PAID' OR payment_status = 'SUCCESS'
        """).fetchone()[0]
        pending_payments = conn.execute("""
            SELECT COUNT(*) FROM registrations
            WHERE payment_status = 'PENDING'
        """).fetchone()[0]

        part_row = conn.execute("SELECT SUM(team_size) FROM registrations").fetchone()[0]
        total_participants = part_row if part_row is not None else 0

        total_domains = conn.execute("SELECT COUNT(*) FROM domains WHERE is_active = 1").fetchone()[0]
        total_sponsors = conn.execute("SELECT COUNT(*) FROM sponsors WHERE is_active = 1").fetchone()[0]

        # Activity timeline (by day)
        activity_timeline = [dict(r) for r in conn.execute("""
            SELECT SUBSTR(created_at, 1, 10) as date, COUNT(*) as count
            FROM registrations
            GROUP BY date
            ORDER BY date ASC
        """)]

        # Track distribution
        track_dist = [dict(r) for r in conn.execute("""
            SELECT track, COUNT(*) as count
            FROM registrations
            GROUP BY track
            ORDER BY count DESC
        """)]

        # Recent registrations (last 5)
        recent = [dict(r) for r in conn.execute("""
            SELECT id, team_name, leader_name, track, team_size, payment_status, registration_status, created_at, college
            FROM registrations
            ORDER BY created_at DESC
            LIMIT 5
        """)]

        # Recent payments (last 5)
        recent_payments = [dict(r) for r in conn.execute("""
            SELECT id, team_name, leader_name, amount_inr, payment_status, payment_id, created_at
            FROM registrations
            ORDER BY created_at DESC
            LIMIT 5
        """)]

        # Recent audit actions (last 5)
        audits = [dict(r) for r in conn.execute("""
            SELECT admin_email, action, entity, details, created_at
            FROM audit_logs
            ORDER BY created_at DESC
            LIMIT 5
        """)]

        return jsonify({
            "status": "success",
            "metrics": {
                "total_registrations": total_registrations,
                "confirmed_registrations": confirmed_count,
                "total_teams": total_teams,
                "successful_payments": successful_payments,
                "pending_payments": pending_payments,
                "total_participants": total_participants,
                "total_domains": total_domains,
                "total_sponsors": total_sponsors,
                "registration_growth": f"+{total_registrations}"
            },
            "activity_timeline": activity_timeline,
            "track_distribution": track_dist,
            "recent_registrations": recent,
            "recent_payments": recent_payments,
            "recent_audits": audits
        })

@app.route("/api/admin/registrations", methods=["GET"])
@admin_required
def admin_list_registrations():
    """Search, filter, and paginate registration records."""
    search = request.args.get("search", "").strip()
    track = request.args.get("track", "").strip()
    team_size = request.args.get("team_size", "").strip()
    payment_status = request.args.get("payment_status", "").strip()
    reg_status = request.args.get("registration_status", "").strip()
    college = request.args.get("college", "").strip()
    sort_by = request.args.get("sort_by", "created_at_desc")
    try:
        page = max(1, int(request.args.get("page", 1)))
        limit = max(1, min(100, int(request.args.get("limit", 25))))
    except ValueError:
        page, limit = 1, 25

    query = "SELECT * FROM registrations WHERE 1=1"
    count_query = "SELECT COUNT(*) FROM registrations WHERE 1=1"
    params = []

    if search:
        clause = " AND (team_name LIKE ? OR id LIKE ? OR leader_name LIKE ? OR primary_email LIKE ? OR leader_phone LIKE ? OR college LIKE ?)"
        term = f"%{search}%"
        query += clause
        count_query += clause
        params.extend([term, term, term, term, term, term])

    if track and track != "all":
        query += " AND track = ?"
        count_query += " AND track = ?"
        params.append(track)

    if team_size and team_size != "all":
        query += " AND team_size = ?"
        count_query += " AND team_size = ?"
        params.append(int(team_size))

    if payment_status and payment_status != "all":
        query += " AND payment_status = ?"
        count_query += " AND payment_status = ?"
        params.append(payment_status)

    if reg_status and reg_status != "all":
        query += " AND registration_status = ?"
        count_query += " AND registration_status = ?"
        params.append(reg_status)

    if college and college != "all":
        query += " AND college LIKE ?"
        count_query += " AND college LIKE ?"
        params.append(f"%{college}%")

    with get_db() as conn:
        total_count = conn.execute(count_query, params).fetchone()[0]

        # Sorting
        if sort_by == "created_at_asc":
            query += " ORDER BY created_at ASC"
        elif sort_by == "team_name_asc":
            query += " ORDER BY team_name ASC"
        elif sort_by == "team_name_desc":
            query += " ORDER BY team_name DESC"
        elif sort_by == "team_size_desc":
            query += " ORDER BY team_size DESC"
        elif sort_by == "team_size_asc":
            query += " ORDER BY team_size ASC"
        else:
            query += " ORDER BY created_at DESC"

        offset = (page - 1) * limit
        query += f" LIMIT {limit} OFFSET {offset}"

        rows = [dict(r) for r in conn.execute(query, params)]
        for r in rows:
            try:
                r["teammates"] = json.loads(r.get("teammates_json", "[]"))
            except Exception:
                r["teammates"] = []

        total_pages = max(1, (total_count + limit - 1) // limit)

        return jsonify({
            "status": "success",
            "count": len(rows),
            "total_count": total_count,
            "page": page,
            "limit": limit,
            "total_pages": total_pages,
            "registrations": rows
        })

@app.route("/api/admin/registrations/<reg_id>", methods=["GET", "PUT"])
@admin_required
def admin_registration_item(reg_id):
    if request.method == "GET":
        with get_db() as conn:
            row = conn.execute("SELECT * FROM registrations WHERE id = ?", (reg_id,)).fetchone()
            if not row:
                return jsonify({"status": "error", "message": "Registration not found"}), 404

            data = dict(row)
            try:
                data["teammates"] = json.loads(data.get("teammates_json", "[]"))
            except Exception:
                data["teammates"] = []
            return jsonify({"status": "success", "registration": data})

    # PUT: Edit registration details
    data = request.get_json() or {}
    team_name = data.get("team_name", "").strip()
    leader_name = data.get("leader_name", "").strip()
    primary_email = data.get("primary_email", "").strip()
    leader_phone = data.get("leader_phone", "").strip()
    college = data.get("college", "").strip()
    track = data.get("track", "").strip()
    other_track = data.get("other_track", "").strip()
    project_summary = data.get("project_summary", "").strip()
    github_url = data.get("github_url", "").strip()

    try:
        team_size = int(data.get("team_size", 2))
    except (ValueError, TypeError):
        return jsonify({"status": "error", "message": "Invalid team size"}), 400

    if not team_name:
        return jsonify({"status": "error", "message": "Team name cannot be empty"}), 400
    if not leader_name:
        return jsonify({"status": "error", "message": "Leader name cannot be empty"}), 400
    if not primary_email or "@" not in primary_email:
        return jsonify({"status": "error", "message": "Valid primary email is required"}), 400
    if team_size < 2 or team_size > 5:
        return jsonify({"status": "error", "message": "Team size must be between 2 and 5"}), 400

    teammates = data.get("teammates", [])
    if isinstance(teammates, list):
        for tm in teammates:
            if not tm.get("name") or not tm.get("email"):
                return jsonify({"status": "error", "message": "Teammates must have both a name and an email"}), 400
        teammates_json = json.dumps(teammates)
    else:
        teammates_json = "[]"

    with get_db() as conn:
        existing = conn.execute("SELECT id, team_name FROM registrations WHERE id = ?", (reg_id,)).fetchone()
        if not existing:
            return jsonify({"status": "error", "message": "Registration not found"}), 404

        conn.execute("""
            UPDATE registrations SET
                team_name = ?,
                team_size = ?,
                leader_name = ?,
                primary_email = ?,
                leader_phone = ?,
                college = ?,
                track = ?,
                other_track = ?,
                project_summary = ?,
                github_url = ?,
                teammates_json = ?
            WHERE id = ?
        """, (
            team_name, team_size, leader_name, primary_email, leader_phone,
            college, track, other_track, project_summary, github_url,
            teammates_json, reg_id
        ))

        log_audit_action("UPDATE_REGISTRATION", "Registrations", f"Updated details for team '{team_name}' ({reg_id})")

    return jsonify({"status": "success", "message": f"Registration {reg_id} updated successfully."})

@app.route("/api/admin/registrations/<reg_id>/status", methods=["POST"])
@admin_required
def admin_set_registration_status(reg_id):
    data = request.get_json() or {}
    new_status = data.get("registration_status", "").strip().upper()
    reason = data.get("reason", "").strip() or "Administrative action"

    allowed_statuses = {"CONFIRMED", "PAYMENT_PENDING", "VERIFIED", "INCOMPLETE", "CANCELLED", "ARCHIVED"}
    if new_status not in allowed_statuses:
        return jsonify({"status": "error", "message": f"Invalid status: {new_status}"}), 400

    with get_db() as conn:
        existing = conn.execute("SELECT id, team_name, registration_status FROM registrations WHERE id = ?", (reg_id,)).fetchone()
        if not existing:
            return jsonify({"status": "error", "message": "Registration not found"}), 404

        old_status = existing["registration_status"]
        conn.execute("UPDATE registrations SET registration_status = ? WHERE id = ?", (new_status, reg_id))
        log_audit_action("UPDATE_STATUS", "Registrations", f"Status for '{existing['team_name']}' ({reg_id}) changed from {old_status} to {new_status}. Reason: {reason}")

    return jsonify({"status": "success", "message": f"Registration status set to {new_status}."})

@app.route("/api/admin/registrations/<reg_id>/reconcile-payment", methods=["POST"])
@admin_required
def admin_reconcile_payment(reg_id):
    data = request.get_json() or {}
    new_status = data.get("payment_status", "").strip().upper()
    payment_id = data.get("payment_id", "").strip()
    reason = data.get("reason", "").strip()

    if not reason:
        return jsonify({"status": "error", "message": "A reason is mandatory for manual payment reconciliation"}), 400

    allowed = {"PAID", "PENDING", "FAILED", "REFUNDED"}
    if new_status not in allowed:
        return jsonify({"status": "error", "message": f"Invalid payment status: {new_status}"}), 400

    with get_db() as conn:
        existing = conn.execute("SELECT id, team_name, payment_status FROM registrations WHERE id = ?", (reg_id,)).fetchone()
        if not existing:
            return jsonify({"status": "error", "message": "Registration not found"}), 404

        old_payment = existing["payment_status"]
        reg_status_update = "CONFIRMED" if new_status == "PAID" else ("PAYMENT_PENDING" if new_status == "PENDING" else None)

        if reg_status_update:
            conn.execute("""
                UPDATE registrations
                SET payment_status = ?,
                    payment_id = CASE WHEN ? != '' THEN ? ELSE payment_id END,
                    registration_status = ?
                WHERE id = ?
            """, (new_status, payment_id, payment_id, reg_status_update, reg_id))
        else:
            conn.execute("""
                UPDATE registrations
                SET payment_status = ?,
                    payment_id = CASE WHEN ? != '' THEN ? ELSE payment_id END
                WHERE id = ?
            """, (new_status, payment_id, payment_id, reg_id))

        log_audit_action("RECONCILE_PAYMENT", "Payments", f"Reconciled payment for '{existing['team_name']}' ({reg_id}): {old_payment} -> {new_status}. Ref: {payment_id}. Reason: {reason}")

    return jsonify({"status": "success", "message": f"Payment successfully updated to {new_status}."})

@app.route("/api/admin/teams", methods=["GET"])
@admin_required
def admin_get_teams():
    with get_db() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM registrations ORDER BY created_at DESC")]
        email_counts = {}
        phone_counts = {}
        for r in rows:
            em = (r.get("primary_email") or "").lower()
            ph = (r.get("leader_phone") or "")
            if em: email_counts[em] = email_counts.get(em, 0) + 1
            if ph: phone_counts[ph] = phone_counts.get(ph, 0) + 1

        for r in rows:
            try:
                r["teammates"] = json.loads(r.get("teammates_json") or "[]")
            except Exception:
                r["teammates"] = []
            em = (r.get("primary_email") or "").lower()
            ph = (r.get("leader_phone") or "")
            r["is_duplicate"] = email_counts.get(em, 0) > 1 or phone_counts.get(ph, 0) > 1
            r["is_incomplete"] = (len(r["teammates"]) + 1 < r["team_size"]) or (r["payment_status"] != "PAID")

        return jsonify({"status": "success", "count": len(rows), "teams": rows})

@app.route("/api/admin/payments", methods=["GET"])
@admin_required
def admin_get_payments():
    status = request.args.get("status", "all").strip().upper()
    search = request.args.get("search", "").strip()

    query = "SELECT id, team_name, leader_name, primary_email, amount_inr, currency, payment_status, payment_id, payment_order_id, created_at, registration_status FROM registrations WHERE 1=1"
    params = []

    if status and status != "ALL":
        query += " AND payment_status = ?"
        params.append(status)

    if search:
        query += " AND (id LIKE ? OR team_name LIKE ? OR leader_name LIKE ? OR payment_id LIKE ? OR payment_order_id LIKE ?)"
        term = f"%{search}%"
        params.extend([term, term, term, term, term])

    query += " ORDER BY created_at DESC"

    with get_db() as conn:
        rows = [dict(r) for r in conn.execute(query, params)]
        total_vol = conn.execute("SELECT COALESCE(SUM(amount_inr), 0) FROM registrations WHERE payment_status = 'PAID'").fetchone()[0]
        paid_count = conn.execute("SELECT COUNT(*) FROM registrations WHERE payment_status = 'PAID'").fetchone()[0]
        pending_count = conn.execute("SELECT COUNT(*) FROM registrations WHERE payment_status = 'PENDING'").fetchone()[0]
        failed_count = conn.execute("SELECT COUNT(*) FROM registrations WHERE payment_status = 'FAILED'").fetchone()[0]

    return jsonify({
        "status": "success",
        "payments": rows,
        "count": len(rows),
        "summary": {
            "total_volume_inr": total_vol,
            "paid_count": paid_count,
            "pending_count": pending_count,
            "failed_count": failed_count
        }
    })

@app.route("/api/admin/participants", methods=["GET"])
@admin_required
def admin_get_participants():
    search = request.args.get("search", "").strip().lower()
    with get_db() as conn:
        rows = [dict(r) for r in conn.execute("SELECT id, team_name, leader_name, primary_email, leader_phone, college, track, teammates_json, payment_status, registration_status, created_at FROM registrations ORDER BY created_at DESC")]

    participants = []
    for r in rows:
        participants.append({
            "reg_id": r["id"],
            "team_name": r["team_name"],
            "name": r["leader_name"],
            "email": r["primary_email"],
            "phone": r["leader_phone"],
            "role": "Team Leader",
            "college": r["college"],
            "track": r["track"],
            "payment_status": r["payment_status"],
            "registration_status": r["registration_status"],
            "created_at": r["created_at"]
        })
        try:
            tm_list = json.loads(r["teammates_json"] or "[]")
        except Exception:
            tm_list = []
        for idx, tm in enumerate(tm_list):
            participants.append({
                "reg_id": r["id"],
                "team_name": r["team_name"],
                "name": tm.get("name", "Unnamed"),
                "email": tm.get("email", "-"),
                "phone": "-",
                "role": f"Teammate #{idx+1}",
                "college": r["college"],
                "track": r["track"],
                "payment_status": r["payment_status"],
                "registration_status": r["registration_status"],
                "created_at": r["created_at"]
            })

    if search:
        participants = [p for p in participants if search in p["name"].lower() or search in p["email"].lower() or search in p["team_name"].lower() or search in p["college"].lower()]

    return jsonify({
        "status": "success",
        "count": len(participants),
        "participants": participants
    })

@app.route("/api/admin/analytics", methods=["GET"])
@admin_required
def admin_get_analytics():
    with get_db() as conn:
        timeline = [dict(r) for r in conn.execute("""
            SELECT SUBSTR(created_at, 1, 10) as day, COUNT(*) as registrations, SUM(team_size) as participants
            FROM registrations
            GROUP BY day
            ORDER BY day ASC
        """)]

        tracks = [dict(r) for r in conn.execute("""
            SELECT track, COUNT(*) as count, SUM(team_size) as participants
            FROM registrations
            GROUP BY track
            ORDER BY count DESC
        """)]

        colleges = [dict(r) for r in conn.execute("""
            SELECT college, COUNT(*) as count
            FROM registrations
            GROUP BY college
            ORDER BY count DESC
            LIMIT 10
        """)]

        team_sizes = [dict(r) for r in conn.execute("""
            SELECT team_size, COUNT(*) as count
            FROM registrations
            GROUP BY team_size
            ORDER BY team_size ASC
        """)]

        payment_status_dist = [dict(r) for r in conn.execute("""
            SELECT payment_status, COUNT(*) as count
            FROM registrations
            GROUP BY payment_status
        """)]

        return jsonify({
            "status": "success",
            "timeline": timeline,
            "tracks": tracks,
            "colleges": colleges,
            "team_sizes": team_sizes,
            "payment_status_distribution": payment_status_dist
        })

@app.route("/api/admin/export/participants-csv", methods=["GET"])
@admin_required
def admin_export_participants_csv():
    with get_db() as conn:
        rows = [dict(r) for r in conn.execute("SELECT id, team_name, leader_name, primary_email, leader_phone, college, track, teammates_json, payment_status, registration_status, created_at FROM registrations ORDER BY created_at DESC")]

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Registration ID", "Team Name", "Participant Name", "Role", "Email", "Phone", "College", "Track", "Payment Status", "Registration Status", "Registered At"])

    for r in rows:
        writer.writerow([r["id"], r["team_name"], r["leader_name"], "Team Leader", r["primary_email"], r["leader_phone"], r["college"], r["track"], r["payment_status"], r["registration_status"], r["created_at"]])
        try:
            tm_list = json.loads(r["teammates_json"] or "[]")
        except Exception:
            tm_list = []
        for idx, tm in enumerate(tm_list):
            writer.writerow([r["id"], r["team_name"], tm.get("name", ""), f"Teammate #{idx+1}", tm.get("email", ""), "-", r["college"], r["track"], r["payment_status"], r["registration_status"], r["created_at"]])

    output.seek(0)
    log_audit_action("EXPORT_PARTICIPANTS", "Reports", f"Exported participants roster to CSV")
    return send_file(
        io.BytesIO(output.getvalue().encode("utf-8")),
        mimetype="text/csv",
        as_attachment=True,
        download_name=f"mindhack_participants_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
    )

@app.route("/api/admin/export/payments-csv", methods=["GET"])
@admin_required
def admin_export_payments_csv():
    with get_db() as conn:
        rows = [dict(r) for r in conn.execute("SELECT id, team_name, leader_name, primary_email, amount_inr, currency, payment_status, payment_id, payment_order_id, created_at, registration_status FROM registrations ORDER BY created_at DESC")]

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Registration ID", "Team Name", "Leader Name", "Leader Email", "Amount (INR)", "Currency", "Payment Status", "Transaction / Payment ID", "Gateway Order ID", "Registration Status", "Timestamp"])

    for r in rows:
        writer.writerow([r["id"], r["team_name"], r["leader_name"], r["primary_email"], r["amount_inr"] or 0, r["currency"] or "INR", r["payment_status"], r["payment_id"] or "", r["payment_order_id"] or "", r["registration_status"], r["created_at"]])

    output.seek(0)
    log_audit_action("EXPORT_PAYMENTS", "Reports", f"Exported payments ledger to CSV")
    return send_file(
        io.BytesIO(output.getvalue().encode("utf-8")),
        mimetype="text/csv",
        as_attachment=True,
        download_name=f"mindhack_payments_ledger_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
    )

@app.route("/api/admin/export/excel", methods=["GET"])
@admin_required
def admin_export_excel():
    """Generates an XML-SpreadsheetML workbook compatible with Microsoft Excel and Google Sheets."""
    with get_db() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM registrations ORDER BY created_at DESC")]

    xml_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<?mso-application progid="Excel.Sheet"?>',
        '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"',
        ' xmlns:o="urn:schemas-microsoft-com:office:office"',
        ' xmlns:x="urn:schemas-microsoft-com:office:excel"',
        ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"',
        ' xmlns:html="http://www.w3.org/TR/REC-html40">',
        ' <Styles>',
        '  <Style ss:ID="Header">',
        '   <Font ss:Bold="1" ss:Color="#FFFFFF"/>',
        '   <Interior ss:Color="#260B68" ss:Pattern="Solid"/>',
        '  </Style>',
        ' </Styles>',
        ' <Worksheet ss:Name="Registrations">',
        '  <Table>',
        '   <Row ss:StyleID="Header">',
        '    <Cell><Data ss:Type="String">Registration ID</Data></Cell>',
        '    <Cell><Data ss:Type="String">Team Name</Data></Cell>',
        '    <Cell><Data ss:Type="String">Team Size</Data></Cell>',
        '    <Cell><Data ss:Type="String">Leader Name</Data></Cell>',
        '    <Cell><Data ss:Type="String">Leader Email</Data></Cell>',
        '    <Cell><Data ss:Type="String">Leader Phone</Data></Cell>',
        '    <Cell><Data ss:Type="String">College</Data></Cell>',
        '    <Cell><Data ss:Type="String">Track</Data></Cell>',
        '    <Cell><Data ss:Type="String">Payment Status</Data></Cell>',
        '    <Cell><Data ss:Type="String">Registration Status</Data></Cell>',
        '    <Cell><Data ss:Type="String">Transaction Ref</Data></Cell>',
        '    <Cell><Data ss:Type="String">Registered At</Data></Cell>',
        '   </Row>'
    ]

    for r in rows:
        def clean_val(v):
            return str(v or '').replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
        xml_lines.append('   <Row>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["id"])}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["team_name"])}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="Number">{r["team_size"]}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["leader_name"])}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["primary_email"])}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["leader_phone"])}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["college"])}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["track"])}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["payment_status"])}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["registration_status"])}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["payment_id"])}</Data></Cell>')
        xml_lines.append(f'    <Cell><Data ss:Type="String">{clean_val(r["created_at"])}</Data></Cell>')
        xml_lines.append('   </Row>')

    xml_lines.extend([
        '  </Table>',
        ' </Worksheet>',
        '</Workbook>'
    ])

    log_audit_action("EXPORT_EXCEL", "Reports", f"Exported registrations to Excel XML format")
    xml_content = "\n".join(xml_lines).encode("utf-8")
    return send_file(
        io.BytesIO(xml_content),
        mimetype="application/vnd.ms-excel",
        as_attachment=True,
        download_name=f"mindhack_registrations_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xls"
    )

@app.route("/api/admin/registrations/<reg_id>/download-ppt", methods=["GET"])
@admin_required
def admin_download_ppt(reg_id):
    """Secure PPT download strictly restricted to authenticated administrators."""
    with get_db() as conn:
        row = conn.execute("SELECT ppt_filename, ppt_original_name, team_name FROM registrations WHERE id = ?", (reg_id,)).fetchone()
        if not row:
            abort(404, description="Registration not found")

        ppt_path = STORAGE_DIR / row["ppt_filename"]
        if not ppt_path.exists():
            abort(404, description="Presentation file missing from storage.")

        log_audit_action("DOWNLOAD_PPT", "Registrations", f"Downloaded presentation for {row['team_name']} ({reg_id})")

        return send_file(
            str(ppt_path),
            as_attachment=True,
            download_name=row["ppt_original_name"]
        )

@app.route("/api/admin/registrations/export-csv", methods=["GET"])
@admin_required
def admin_export_csv():
    """Exports confirmed registrations to CSV format."""
    filter_confirmed_only = request.args.get("confirmed_only", "false").lower() == "true"

    query = "SELECT * FROM registrations"
    if filter_confirmed_only:
        query += " WHERE registration_status = 'CONFIRMED' OR payment_status = 'PAID'"
    query += " ORDER BY created_at DESC"

    with get_db() as conn:
        rows = conn.execute(query).fetchall()

    output = io.StringIO()
    writer = csv.writer(output)

    # Header
    writer.writerow([
        "Registration ID", "Created At (UTC)", "Team Name", "Team Size",
        "Primary Email", "Leader Name", "Leader Phone", "College",
        "Track", "Custom Track", "Teammates (Name & Email)",
        "Project Summary", "Original PPT Filename", "GitHub URL",
        "Payment Status", "Registration Status", "Amount (INR)", "Payment ID"
    ])

    for r in rows:
        teammates_str = ""
        try:
            tm_list = json.loads(r["teammates_json"])
            teammates_str = "; ".join([f"{m.get('name')} ({m.get('email')})" for m in tm_list])
        except Exception:
            pass

        writer.writerow([
            r["id"], r["created_at"], r["team_name"], r["team_size"],
            r["primary_email"], r["leader_name"], r["leader_phone"], r["college"],
            r["track"], r["other_track"] or "", teammates_str,
            r["project_summary"], r["ppt_original_name"], r["github_url"] or "",
            r["payment_status"], r["registration_status"], r["amount_inr"] or 0, r["payment_id"] or ""
        ])

    output.seek(0)
    log_audit_action("EXPORT_CSV", "Registrations", f"Exported {len(rows)} registration records to CSV")

    return send_file(
        io.BytesIO(output.getvalue().encode("utf-8")),
        mimetype="text/csv",
        as_attachment=True,
        download_name=f"mindhack_registrations_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
    )

# ══════════════════════════════════════════════════════════════
# EVENT CONTENT MANAGEMENT APIS (CRUD)
# ══════════════════════════════════════════════════════════════

# ── Event Settings ────────────────────────────────────────────
@app.route("/api/admin/event", methods=["GET", "PUT"])
@admin_required
def admin_event_settings():
    with get_db() as conn:
        if request.method == "GET":
            row = conn.execute("SELECT * FROM event_settings WHERE id = 1").fetchone()
            return jsonify({"status": "success", "event": dict(row) if row else {}})

        data = request.get_json() or {}
        now_iso = datetime.now(timezone.utc).isoformat()

        conn.execute("""
            UPDATE event_settings SET
                event_name = ?, edition = ?, tagline = ?, description = ?,
                event_date = ?, event_start_time = ?, countdown_target = ?,
                venue = ?, city = ?, registration_fee = ?, registration_deadline = ?,
                is_registration_open = ?, event_status = ?, announcement_banner = ?,
                is_announcement_active = ?, footer_copyright = ?, footer_disclaimer = ?,
                updated_at = ?
            WHERE id = 1
        """, (
            data.get("event_name", "MindHack 2.0"),
            data.get("edition", "2nd Edition"),
            data.get("tagline", "Hack the Future. Build the Impossible."),
            data.get("description", ""),
            data.get("event_date", "19–20 March 2027"),
            data.get("event_start_time", "12:00 AM IST"),
            data.get("countdown_target", "2027-03-19T00:00:00+05:30"),
            data.get("venue", ""),
            data.get("city", "Bangalore, India"),
            data.get("registration_fee", "To Be Announced"),
            data.get("registration_deadline", "To Be Announced"),
            1 if data.get("is_registration_open") else 0,
            data.get("event_status", "Upcoming"),
            data.get("announcement_banner", ""),
            1 if data.get("is_announcement_active") else 0,
            data.get("footer_copyright", "© 2026 MindHack 2.0. All rights reserved."),
            data.get("footer_disclaimer", "Website under development. All details are subject to change."),
            now_iso
        ))
        conn.commit()
        log_audit_action("UPDATE_EVENT", "Event Settings", "Updated event parameters and timeline")
        return jsonify({"status": "success", "message": "Event settings updated successfully."})

# ── Domains CRUD ──────────────────────────────────────────────
@app.route("/api/admin/domains", methods=["GET", "POST"])
@admin_required
def admin_domains():
    with get_db() as conn:
        if request.method == "GET":
            rows = [dict(r) for r in conn.execute("SELECT * FROM domains ORDER BY display_order ASC")]
            return jsonify({"status": "success", "domains": rows})

        data = request.get_json() or {}
        icon = data.get("icon", "💡").strip()
        title = data.get("title", "").strip()
        desc = data.get("description", "").strip()
        order = int(data.get("display_order", 0))

        if not title:
            return jsonify({"status": "error", "message": "Domain title is required."}), 400

        cursor = conn.cursor()
        cursor.execute("INSERT INTO domains (icon, title, description, display_order, is_active) VALUES (?, ?, ?, ?, 1)",
                       (icon, title, desc, order))
        new_id = cursor.lastrowid
        conn.commit()

        log_audit_action("CREATE_DOMAIN", "Domains", f"Created domain: {title}")
        return jsonify({"status": "success", "message": "Domain added successfully.", "id": new_id}), 201

@app.route("/api/admin/domains/<int:domain_id>", methods=["PUT", "DELETE"])
@admin_required
def admin_domain_item(domain_id):
    with get_db() as conn:
        if request.method == "DELETE":
            conn.execute("DELETE FROM domains WHERE id = ?", (domain_id,))
            conn.commit()
            log_audit_action("DELETE_DOMAIN", "Domains", f"Deleted domain ID: {domain_id}")
            return jsonify({"status": "success", "message": "Domain deleted."})

        data = request.get_json() or {}
        conn.execute("""
            UPDATE domains SET
                icon = ?, title = ?, description = ?, display_order = ?, is_active = ?
            WHERE id = ?
        """, (
            data.get("icon", "💡"),
            data.get("title", ""),
            data.get("description", ""),
            int(data.get("display_order", 0)),
            1 if data.get("is_active", True) else 0,
            domain_id
        ))
        conn.commit()
        log_audit_action("UPDATE_DOMAIN", "Domains", f"Updated domain ID: {domain_id}")
        return jsonify({"status": "success", "message": "Domain updated."})

# ── Highlights CRUD ───────────────────────────────────────────
@app.route("/api/admin/highlights", methods=["GET", "POST"])
@admin_required
def admin_highlights():
    with get_db() as conn:
        if request.method == "GET":
            rows = [dict(r) for r in conn.execute("SELECT * FROM highlights ORDER BY display_order ASC")]
            return jsonify({"status": "success", "highlights": rows})

        data = request.get_json() or {}
        title = data.get("title", "").strip()
        badge = data.get("badge", "Highlight").strip()
        desc = data.get("description", "").strip()
        emoji = data.get("emoji", "⚡").strip()
        order = int(data.get("display_order", 0))

        if not title:
            return jsonify({"status": "error", "message": "Title is required"}), 400

        cursor = conn.cursor()
        cursor.execute("INSERT INTO highlights (emoji, badge, title, description, display_order, is_active) VALUES (?, ?, ?, ?, ?, 1)",
                       (emoji, badge, title, desc, order))
        new_id = cursor.lastrowid
        conn.commit()
        log_audit_action("CREATE_HIGHLIGHT", "Highlights", f"Created highlight: {title}")
        return jsonify({"status": "success", "message": "Highlight created.", "id": new_id}), 201

@app.route("/api/admin/highlights/<int:item_id>", methods=["PUT", "DELETE"])
@admin_required
def admin_highlight_item(item_id):
    with get_db() as conn:
        if request.method == "DELETE":
            conn.execute("DELETE FROM highlights WHERE id = ?", (item_id,))
            conn.commit()
            log_audit_action("DELETE_HIGHLIGHT", "Highlights", f"Deleted highlight ID: {item_id}")
            return jsonify({"status": "success", "message": "Highlight deleted."})

        data = request.get_json() or {}
        conn.execute("""
            UPDATE highlights SET
                emoji = ?, badge = ?, title = ?, description = ?, display_order = ?, is_active = ?
            WHERE id = ?
        """, (
            data.get("emoji", "⚡"),
            data.get("badge", ""),
            data.get("title", ""),
            data.get("description", ""),
            int(data.get("display_order", 0)),
            1 if data.get("is_active", True) else 0,
            item_id
        ))
        conn.commit()
        log_audit_action("UPDATE_HIGHLIGHT", "Highlights", f"Updated highlight ID: {item_id}")
        return jsonify({"status": "success", "message": "Highlight updated."})

# ── Prizes Management ─────────────────────────────────────────
@app.route("/api/admin/prizes", methods=["GET", "PUT"])
@admin_required
def admin_prizes():
    with get_db() as conn:
        if request.method == "GET":
            rows = [dict(r) for r in conn.execute("SELECT * FROM prizes ORDER BY display_order ASC")]
            for r in rows:
                r["perks"] = json.loads(r.get("perks_json", "[]"))
            return jsonify({"status": "success", "prizes": rows})

        data = request.get_json() or {}
        prizes_list = data.get("prizes", [])

        for p in prizes_list:
            perks = p.get("perks", [])
            perks_json = json.dumps(perks) if isinstance(perks, list) else json.dumps([str(perks)])
            conn.execute("""
                UPDATE prizes SET
                    rank_title = ?, amount = ?, description = ?, perks_json = ?
                WHERE rank_key = ?
            """, (
                p.get("rank_title", ""),
                p.get("amount", "To Be Announced"),
                p.get("description", ""),
                perks_json,
                p.get("rank_key")
            ))
        conn.commit()
        log_audit_action("UPDATE_PRIZES", "Prizes", "Updated prize amounts and descriptions")
        return jsonify({"status": "success", "message": "Prizes updated successfully."})

# ── Sponsors CRUD ─────────────────────────────────────────────
@app.route("/api/admin/sponsors", methods=["GET", "POST"])
@admin_required
def admin_sponsors():
    with get_db() as conn:
        if request.method == "GET":
            rows = [dict(r) for r in conn.execute("SELECT * FROM sponsors ORDER BY display_order ASC")]
            return jsonify({"status": "success", "sponsors": rows})

        data = request.get_json() or {}
        name = data.get("name", "").strip()
        category = data.get("category", "Technology Partner").strip()
        url = data.get("website_url", "").strip()
        logo = data.get("logo_url", "").strip()
        order = int(data.get("display_order", 0))

        if not name:
            return jsonify({"status": "error", "message": "Sponsor name is required."}), 400

        cursor = conn.cursor()
        cursor.execute("INSERT INTO sponsors (name, category, website_url, logo_url, display_order, is_active) VALUES (?, ?, ?, ?, ?, 1)",
                       (name, category, url, logo, order))
        new_id = cursor.lastrowid
        conn.commit()
        log_audit_action("CREATE_SPONSOR", "Sponsors", f"Added sponsor: {name} ({category})")
        return jsonify({"status": "success", "message": "Sponsor added.", "id": new_id}), 201

@app.route("/api/admin/sponsors/<int:sponsor_id>", methods=["PUT", "DELETE"])
@admin_required
def admin_sponsor_item(sponsor_id):
    with get_db() as conn:
        if request.method == "DELETE":
            conn.execute("DELETE FROM sponsors WHERE id = ?", (sponsor_id,))
            conn.commit()
            log_audit_action("DELETE_SPONSOR", "Sponsors", f"Deleted sponsor ID: {sponsor_id}")
            return jsonify({"status": "success", "message": "Sponsor deleted."})

        data = request.get_json() or {}
        conn.execute("""
            UPDATE sponsors SET
                name = ?, category = ?, website_url = ?, logo_url = ?, display_order = ?, is_active = ?
            WHERE id = ?
        """, (
            data.get("name", ""),
            data.get("category", "Partner"),
            data.get("website_url", ""),
            data.get("logo_url", ""),
            int(data.get("display_order", 0)),
            1 if data.get("is_active", True) else 0,
            sponsor_id
        ))
        conn.commit()
        log_audit_action("UPDATE_SPONSOR", "Sponsors", f"Updated sponsor ID: {sponsor_id}")
        return jsonify({"status": "success", "message": "Sponsor updated."})

# ── FAQ Management CRUD ───────────────────────────────────────
@app.route("/api/admin/faqs", methods=["GET", "POST"])
@admin_required
def admin_faqs():
    with get_db() as conn:
        if request.method == "GET":
            rows = [dict(r) for r in conn.execute("SELECT * FROM faqs ORDER BY display_order ASC")]
            return jsonify({"status": "success", "faqs": rows})

        data = request.get_json() or {}
        q = data.get("question", "").strip()
        a = data.get("answer", "").strip()
        cat = data.get("category", "General").strip()
        order = int(data.get("display_order", 0))

        if not q or not a:
            return jsonify({"status": "error", "message": "Both question and answer are required."}), 400

        cursor = conn.cursor()
        cursor.execute("INSERT INTO faqs (question, answer, category, display_order, is_active) VALUES (?, ?, ?, ?, 1)",
                       (q, a, cat, order))
        new_id = cursor.lastrowid
        conn.commit()
        log_audit_action("CREATE_FAQ", "FAQs", f"Added question: {q[:40]}...")
        return jsonify({"status": "success", "message": "FAQ added.", "id": new_id}), 201

@app.route("/api/admin/faqs/<int:faq_id>", methods=["PUT", "DELETE"])
@admin_required
def admin_faq_item(faq_id):
    with get_db() as conn:
        if request.method == "DELETE":
            conn.execute("DELETE FROM faqs WHERE id = ?", (faq_id,))
            conn.commit()
            log_audit_action("DELETE_FAQ", "FAQs", f"Deleted FAQ ID: {faq_id}")
            return jsonify({"status": "success", "message": "FAQ deleted."})

        data = request.get_json() or {}
        conn.execute("""
            UPDATE faqs SET
                question = ?, answer = ?, category = ?, display_order = ?, is_active = ?
            WHERE id = ?
        """, (
            data.get("question", ""),
            data.get("answer", ""),
            data.get("category", "General"),
            int(data.get("display_order", 0)),
            1 if data.get("is_active", True) else 0,
            faq_id
        ))
        conn.commit()
        log_audit_action("UPDATE_FAQ", "FAQs", f"Updated FAQ ID: {faq_id}")
        return jsonify({"status": "success", "message": "FAQ updated."})

# ── Contact Information Management ────────────────────────────
@app.route("/api/admin/contact", methods=["GET", "PUT"])
@admin_required
def admin_contact():
    with get_db() as conn:
        if request.method == "GET":
            row = dict(conn.execute("SELECT * FROM contact_settings WHERE id = 1").fetchone())
            row["committee"] = json.loads(row.get("committee_json", "[]"))
            return jsonify({"status": "success", "contact": row})

        data = request.get_json() or {}
        now_iso = datetime.now(timezone.utc).isoformat()
        committee = data.get("committee", [])
        committee_json = json.dumps(committee) if isinstance(committee, list) else "[]"

        conn.execute("""
            UPDATE contact_settings SET
                email = ?, phone = ?, whatsapp = ?, address = ?, city = ?,
                map_link = ?, twitter_url = ?, instagram_url = ?, linkedin_url = ?,
                discord_url = ?, committee_json = ?, updated_at = ?
            WHERE id = 1
        """, (
            data.get("email", ""),
            data.get("phone", ""),
            data.get("whatsapp", ""),
            data.get("address", ""),
            data.get("city", ""),
            data.get("map_link", ""),
            data.get("twitter_url", ""),
            data.get("instagram_url", ""),
            data.get("linkedin_url", ""),
            data.get("discord_url", ""),
            committee_json,
            now_iso
        ))
        conn.commit()
        log_audit_action("UPDATE_CONTACT", "Contact Settings", "Updated contact channels and committee")
        return jsonify({"status": "success", "message": "Contact info updated."})

# ── Audit Logs Query ──────────────────────────────────────────
@app.route("/api/admin/audit-logs", methods=["GET"])
@admin_required
def admin_audit_logs():
    limit = int(request.args.get("limit", 50))
    with get_db() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?", (limit,))]
        return jsonify({"status": "success", "logs": rows})

# ── Techfest arenas + Site Admin (self-contained module) ──────
from techfest_api import techfest_bp
app.register_blueprint(techfest_bp)

# ══════════════════════════════════════════════════════════════
# RUN SERVER
# ══════════════════════════════════════════════════════════════
if __name__ == "__main__":
    port = int(os.getenv("PORT", 5000))
    host = os.getenv("HOST", "0.0.0.0")
    debug = os.getenv("DEBUG", "False").lower() in ("true", "1")
    print(f"🚀 MindHack 2.0 Server running at http://localhost:{port}")
    print(f"🔒 Admin Login Portal: http://localhost:{port}/admin/login")
    print(f"📊 Admin Dashboard: http://localhost:{port}/admin/dashboard")
    app.run(host=host, port=port, debug=debug)
