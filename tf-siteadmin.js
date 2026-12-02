/**
 * MindHack 2.0 — Site Admin (Registration Ledger)
 * Editorial data storytelling: cream #fffdf7, ink #222, red #d62828 for
 * the series that matters (active category), muted blue #457b9d for the rest.
 * Bars grow from the baseline over exactly 20 frames (ease-out); counters
 * roll to the exact value and stop dead. Every number comes from the database.
 *
 * v3 data layer: Supabase via the site's shared client (supabase-client.js)
 *   registrations           hackathon (written by register.html)
 *   techfest_registrations  Prompt2Pixel / Formula X / Crickverse (tf-form.js)
 * Login: Supabase Auth (same admin accounts as admin-login.html).
 * "View demo ledger" on the login screen shows sample data without signing in.
 */
(function () {
  "use strict";

  const db = () => (window.MindHackSupabase && window.MindHackSupabase.client) || null;

  const COLORS = { ink: "#222222", red: "#d62828", blue: "#457b9d", paper: "#fffdf7" };
  const SHORT = {
    hackathon: "MindHack AI",
    prompt2pixel: "Prompt2Pixel",
    "formula-x": "Formula X",
    crickverse: "Crickverse",
  };
  const FRAMES = 20;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

  const state = { categories: [], active: "hackathon", query: "", generatedAt: null, frameJobs: new Map() };

  /* ── Formatting ─────────────────────────────────────────── */
  const fmtDate = (iso, withTime = true) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric", month: "short", year: "numeric",
      ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
      timeZone: "Asia/Kolkata",
    }).format(d);
  };

  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const people = (rows) => rows.reduce((n, r) => n + (parseInt(r.team_size, 10) || 0), 0);
  const colleges = (rows) => new Set(rows.map((r) => String(r.college || "").trim().toLowerCase()).filter(Boolean)).size;

  /* ── Data helpers ────────────────────────────────────────── */
  const ARENAS = [["prompt2pixel", "Prompt2Pixel"], ["formula-x", "Formula X"], ["crickverse", "Crickverse"]];
  const parseMates = (raw) => {
    if (Array.isArray(raw)) return raw;
    try { const v = JSON.parse(raw || "[]"); return Array.isArray(v) ? v : []; } catch (_) { return []; }
  };
  const missingTable = (err) => !!err && (err.code === "42P01" || err.code === "PGRST205" || /does not exist|schema cache/i.test(err.message || ""));
  const OFFLINE_HINT = "Couldn't reach the database. Check your internet connection and refresh the page.";

  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("is-on");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("is-on"), 2600);
  }

  /* ── Auth ────────────────────────────────────────────────── */
  function showLogin(message = "") {
    $("app-view").classList.remove("is-on");
    $("login-view").style.display = "";
    $("login-error").textContent = message;
    setTimeout(() => ($("email").value ? $("pw") : $("email")).focus(), 50);
  }

  function showApp() {
    $("login-view").style.display = "none";
    $("app-view").classList.add("is-on");
  }

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const sb = db();
    if (!sb) { $("login-error").textContent = OFFLINE_HINT; return; }
    const btn = $("login-btn");
    btn.disabled = true;
    $("login-error").textContent = "";
    try {
      const { error } = await sb.auth.signInWithPassword({ email: $("email").value.trim(), password: $("pw").value });
      if (error) { $("login-error").textContent = "Incorrect email or password."; return; }
      $("pw").value = "";
      state.preview = false;
      await load();
    } catch (_) {
      $("login-error").textContent = OFFLINE_HINT;
    } finally {
      btn.disabled = false;
    }
  });

  $("logout-btn").addEventListener("click", async () => {
    if (!state.preview) { try { await db().auth.signOut(); } catch (_) { /* ignore */ } }
    leaveDemo();
    state.categories = [];
    showLogin("Signed out.");
  });

  /* ── Data ────────────────────────────────────────────────── */
  async function load() {
    if (state.preview) { applyData(demoCategories(), new Date().toISOString()); return; }
    const sb = db();
    if (!sb) { showLogin(OFFLINE_HINT); return; }
    const { data: sess } = await sb.auth.getSession();
    if (!sess || !sess.session) { showLogin(); return; }

    const [hack, arena] = await Promise.all([
      sb.from("registrations").select("*").order("created_at", { ascending: false }),
      sb.from("techfest_registrations").select("*").order("created_at", { ascending: false }),
    ]);
    if (hack.error) { console.error(hack.error); toast("Couldn't load hackathon registrations."); }
    if (arena.error) {
      if (missingTable(arena.error)) toast("Arena registrations table isn't set up yet (supabase/techfest_registrations.sql).");
      else { console.error(arena.error); toast("Couldn't load arena registrations."); }
    }
    const hackRows = (hack.data || []).map((r) => ({ ...r, teammates: parseMates(r.teammates_json), has_ppt: !!r.ppt_filename }));
    const arenaRows = (arena.data || []).map((r) => ({ ...r, teammates: parseMates(r.teammates) }));
    applyData([
      { key: "hackathon", name: "MindHack AI Hackathon", rows: hackRows },
      ...ARENAS.map(([key, name]) => ({ key, name, rows: arenaRows.filter((r) => r.arena === key) })),
    ], new Date().toISOString());
  }

  function applyData(categories, generatedAt) {
    state.categories = categories;
    state.generatedAt = generatedAt;
    if (!state.categories.some((c) => c.key === state.active)) state.active = state.categories[0]?.key;
    showApp();
    $("stamp").textContent = `Updated ${fmtDate(state.generatedAt)} IST`;
    $("dateline-date").textContent = new Intl.DateTimeFormat("en-GB", {
      weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata",
    }).format(new Date(state.generatedAt || Date.now()));
    renderTabs();
    renderAll(true);
  }

  $("refresh-btn").addEventListener("click", async () => {
    const b = $("refresh-btn");
    b.disabled = true;
    try { await load(); toast("Ledger refreshed."); } catch (_) { toast(OFFLINE_HINT); }
    b.disabled = false;
  });

  /* ── Tabs ────────────────────────────────────────────────── */
  function renderTabs() {
    $("tabs").innerHTML = state.categories.map((c) => `
      <button class="tab" role="tab" type="button" id="tab-${c.key}" data-key="${c.key}"
        aria-selected="${c.key === state.active}" tabindex="${c.key === state.active ? 0 : -1}">
        ${esc(SHORT[c.key] || c.name)} <span class="tab-count">${c.rows.length}</span>
      </button>`).join("");
  }

  $("tabs").addEventListener("click", (e) => {
    const tab = e.target.closest(".tab");
    if (!tab || tab.dataset.key === state.active) return;
    state.active = tab.dataset.key;
    state.query = "";
    $("search").value = "";
    renderTabs();
    renderAll(true);
    $(`tab-${state.active}`).focus();
  });

  $("tabs").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const keys = state.categories.map((c) => c.key);
    const i = keys.indexOf(state.active);
    const next = keys[(i + (e.key === "ArrowRight" ? 1 : keys.length - 1)) % keys.length];
    $(`tab-${next}`).click();
  });

  const activeCat = () => state.categories.find((c) => c.key === state.active) || { rows: [], name: "" };

  /* ── Frame-counted animation (exactly N frames, ease-out) ── */
  function animate(id, frames, onFrame) {
    const prev = state.frameJobs.get(id);
    if (prev) cancelAnimationFrame(prev);
    if (reduceMotion) { onFrame(1); return; }
    let f = 0;
    const step = () => {
      f += 1;
      const t = f / frames;
      onFrame(1 - Math.pow(1 - t, 3));
      if (f < frames) state.frameJobs.set(id, requestAnimationFrame(step));
      else state.frameJobs.delete(id);
    };
    state.frameJobs.set(id, requestAnimationFrame(step));
  }

  function rollCounter(el, target) {
    animate(el.id, FRAMES, (e) => {
      el.textContent = e >= 1 ? String(target) : String(Math.floor(target * e));
    });
  }

  /* ── Reading: big figure + chart ─────────────────────────── */
  function renderReading(animateIn) {
    const cat = activeCat();
    const n = cat.rows.length;
    $("fig-label").textContent = `${n === 1 ? "registration" : "registrations"} — ${SHORT[cat.key] || cat.name}`;
    const total = state.categories.reduce((s, c) => s + c.rows.length, 0);
    if (animateIn) {
      rollCounter($("fig-count"), n);
      rollCounter($("fig-people"), people(cat.rows));
      rollCounter($("fig-colleges"), colleges(cat.rows));
      rollCounter($("fig-share"), total ? Math.round((n / total) * 100) : 0);
    }
    renderLede(total);
    renderChart();
  }

  // One sentence that tells the story of the whole ledger (numbers from data only)
  function renderLede(total) {
    const cats = state.categories;
    if (!total) {
      $("lede").innerHTML = "No sign-ups yet across the four lists — this page fills in as teams register.";
      return;
    }
    const sorted = [...cats].sort((a, b) => b.rows.length - a.rows.length);
    const top = sorted[0];
    const tied = sorted.filter((c) => c.rows.length === top.rows.length);
    const allPeople = people(cats.flatMap((c) => c.rows));
    const lead = tied.length > 1
      ? `${new Intl.ListFormat("en-GB", { style: "long", type: "conjunction" }).format(tied.map((c) => esc(SHORT[c.key] || c.name)))} share the lead with <strong>${top.rows.length}</strong> each.`
      : `${esc(SHORT[top.key] || top.name)} leads with <strong>${top.rows.length}</strong>.`;
    $("lede").innerHTML = `<strong>${total}</strong> ${total === 1 ? "team has" : "teams have"} signed up — <strong>${allPeople}</strong> participants across four lists. ${lead}`;
  }

  function renderChart() {
    const svg = $("chart-svg");
    const cats = state.categories;
    // viewBox width == rendered pixel width, so 28px labels are truly ≥ 28px on screen
    const W = Math.max(300, Math.round($("chart").clientWidth));
    const ROW = 112, BAR_H = 38, LABEL_Y = 30, BAR_Y = 46, VALUE_GAP = 16;
    const MAX_W = Math.max(120, W - 110);
    const H = cats.length * ROW;
    const max = Math.max(0, ...cats.map((c) => c.rows.length));

    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("width", W);
    svg.setAttribute("height", H);
    svg.innerHTML = cats.map((c, i) => {
      const hot = c.key === state.active;
      const y = i * ROW;
      return `
        <text class="lbl${hot ? " is-hot" : ""}" x="0" y="${y + LABEL_Y}">${esc(SHORT[c.key] || c.name)}</text>
        <rect data-i="${i}" x="0" y="${y + BAR_Y}" width="0" height="${BAR_H}" fill="${hot ? COLORS.red : COLORS.blue}"></rect>
        <text class="val${hot ? " is-hot" : ""}" data-v="${i}" x="${VALUE_GAP}" y="${y + BAR_Y + BAR_H - 8}">0</text>`;
    }).join("") + `<line class="base" x1="0" y1="${BAR_Y - 8}" x2="0" y2="${H - ROW + BAR_Y + BAR_H + 8}"></line>`;

    const targets = cats.map((c) => (max ? (c.rows.length / max) * MAX_W : 0));
    const rects = svg.querySelectorAll("rect");
    const vals = svg.querySelectorAll(".val");

    $("annotation").classList.remove("is-on");
    animate("chart", FRAMES, (e) => {
      rects.forEach((r, i) => r.setAttribute("width", (targets[i] * e).toFixed(1)));
      vals.forEach((v, i) => {
        const target = cats[i].rows.length;
        v.textContent = e >= 1 ? String(target) : String(Math.floor(target * e));
        v.setAttribute("x", (targets[i] * e + VALUE_GAP).toFixed(1));
      });
      if (e >= 1) placeAnnotation();
    });
  }

  function annotationText() {
    const cats = state.categories;
    const total = cats.reduce((s, c) => s + c.rows.length, 0);
    const cat = activeCat();
    const n = cat.rows.length;
    const name = SHORT[cat.key] || cat.name;
    if (!total) return "Nothing yet — these bars grow the moment teams sign up.";
    const sorted = [...cats].sort((a, b) => b.rows.length - a.rows.length);
    const leader = sorted[0];
    const pct = Math.round((n / total) * 100);
    if (n === 0) return `No ${name} entries yet — ${SHORT[leader.key]} leads with ${leader.rows.length}.`;
    const tiedTop = sorted.filter((c) => c.rows.length === leader.rows.length).length > 1;
    if (n === leader.rows.length) {
      return tiedTop
        ? `Tied for the lead — ${n} of ${total} sign-ups (${pct}%).`
        : `Leads the field: ${n} of ${total} sign-ups — ${pct}%.`;
    }
    return `${pct}% of all ${total} sign-ups — ${leader.rows.length - n} behind ${SHORT[leader.key]}.`;
  }

  function placeAnnotation() {
    const note = $("annotation");
    note.textContent = annotationText();
    const chart = $("chart");
    const idx = state.categories.findIndex((c) => c.key === state.active);
    const val = $("chart-svg").querySelector(`.val[data-v="${idx}"]`);
    if (val && window.innerWidth > 900) {
      const cRect = chart.getBoundingClientRect();
      const vRect = val.getBoundingClientRect();
      let left = vRect.right - cRect.left + 22;
      let top = vRect.top - cRect.top - 14;
      if (left + 260 > cRect.width) {           // no room on the right → tuck under the bar
        left = Math.max(0, Math.min(cRect.width - 280, vRect.left - cRect.left - 120));
        top = vRect.bottom - cRect.top + 10;
      }
      note.style.left = `${left}px`;
      note.style.top = `${top}px`;
    } else {
      note.style.left = note.style.top = "";
    }
    note.classList.add("is-on");
  }

  let resizeTimer = null;
  let lastChartW = 0;
  window.addEventListener("resize", () => {
    if (!$("app-view").classList.contains("is-on")) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const w = Math.round($("chart").clientWidth);
      if (Math.abs(w - lastChartW) > 24) { lastChartW = w; renderChart(); }
      else placeAnnotation();
    }, 150);
  }, { passive: true });

  /* ── Ledger table ────────────────────────────────────────── */
  function filteredRows() {
    const q = state.query.trim().toLowerCase();
    const rows = activeCat().rows;
    if (!q) return rows;
    return rows.filter((r) => [
      r.id, r.team_name, r.leader_name, r.leader_phone, r.college, r.city, r.primary_email, r.track,
      ...(r.teammates || []).flatMap((m) => [m.name, m.email]),
    ].some((v) => String(v || "").toLowerCase().includes(q)));
  }

  function statusTag(r) {
    const s = r.registration_status || r.status || "SUBMITTED";
    const ok = /CONFIRMED|SUBMITTED|PAID/i.test(s);
    return `<span class="tag ${ok ? "tag-ok" : "tag-warn"}">${esc(s.replace(/_/g, " "))}</span>`;
  }

  function renderTable() {
    const cat = activeCat();
    const isHack = cat.key === "hackathon";
    const rows = filteredRows();
    $("ledger-title").textContent = `${SHORT[cat.key] || cat.name} — ${rows.length} of ${cat.rows.length} ${cat.rows.length === 1 ? "entry" : "entries"}`;

    if (!cat.rows.length) {
      $("table-wrap").innerHTML = `<div class="empty"><span class="hand">Quiet so far.</span>No registrations in ${esc(SHORT[cat.key] || cat.name)} yet.</div>`;
      return;
    }
    if (!rows.length) {
      $("table-wrap").innerHTML = `<div class="empty"><span class="hand">No match.</span>Nothing in this list matches “${esc(state.query)}”.</div>`;
      return;
    }

    $("table-wrap").innerHTML = `
      <table>
        <thead><tr>
          <th>#</th><th>Reg. ID</th><th>Team</th><th>Leader</th><th>College</th><th>Size</th>
          ${isHack ? "<th>Track</th>" : ""}<th>Status</th><th>Submitted</th><th><span class="sr-only">Open</span></th>
        </tr></thead>
        <tbody>
          ${rows.map((r, i) => `
            <tr tabindex="0" data-id="${esc(r.id)}" aria-label="Open ${esc(r.team_name)} details">
              <td class="num c-num">${i + 1}</td>
              <td class="mono" data-label="Reg. ID">${esc(r.id)}</td>
              <td class="c-team"><strong>${esc(r.team_name)}</strong><small>${esc(r.primary_email)}</small></td>
              <td data-label="Leader">${esc(r.leader_name)}<small>${esc(r.leader_phone)}</small></td>
              <td data-label="College">${esc(r.college)}${r.city ? `<small>${esc(r.city)}</small>` : ""}</td>
              <td class="num" data-label="Size">${esc(r.team_size)}</td>
              ${isHack ? `<td data-label="Track">${esc(r.track === "Other" && r.other_track ? `Other (${r.other_track})` : r.track)}</td>` : ""}
              <td data-label="Status">${statusTag(r)}</td>
              <td class="mono" data-label="Submitted">${esc(fmtDate(r.created_at))}</td>
              <td class="c-open"><span class="open-hint">View entry &rarr;</span></td>
            </tr>`).join("")}
        </tbody>
      </table>`;
  }

  $("search").addEventListener("input", (e) => { state.query = e.target.value; renderTable(); });

  $("table-wrap").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) openDrawer(tr.dataset.id);
  });
  $("table-wrap").addEventListener("keydown", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openDrawer(tr.dataset.id); }
  });

  /* ── Detail drawer ───────────────────────────────────────── */
  let lastFocus = null;

  function openDrawer(id) {
    const cat = activeCat();
    const r = cat.rows.find((x) => x.id === id);
    if (!r) return;
    const isHack = cat.key === "hackathon";
    lastFocus = document.activeElement;

    $("drawer-kicker").textContent = `${SHORT[cat.key] || cat.name} · ${r.id}`;
    $("drawer-title").textContent = r.team_name;

    const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
    const copy = (v) => `<button type="button" class="copy" data-copy="${esc(v)}">copy</button>`;
    const mates = r.teammates || [];
    const allEmails = [r.primary_email, ...mates.map((m) => m.email)].filter(Boolean);
    $("drawer-body").innerHTML = `
      <div class="drawer-actions">
        <a class="btn btn-red" href="mailto:${esc(allEmails.join(","))}?subject=${encodeURIComponent(`MindHack 2.0 — ${r.team_name} (${r.id})`)}">Email whole team</a>
        <a class="btn" href="tel:${esc(String(r.leader_phone).replace(/\s/g, ""))}">Call leader</a>
      </div>
      <dl class="dl">
        ${row("Registration ID", `<span class="mono">${esc(r.id)}</span>${copy(r.id)}`)}
        ${row("Submitted", esc(fmtDate(r.created_at)) + " IST")}
        ${row("Team size", esc(r.team_size) + " members")}
        ${row("Primary email", `<a href="mailto:${esc(r.primary_email)}">${esc(r.primary_email)}</a>${copy(r.primary_email)}`)}
        ${row("Leader", esc(r.leader_name))}
        ${row("Phone / WhatsApp", `<a href="tel:${esc(String(r.leader_phone).replace(/\s/g, ""))}">${esc(r.leader_phone)}</a>${copy(r.leader_phone)}`)}
        ${row("College", esc(r.college))}
        ${r.city ? row("City", esc(r.city)) : ""}
        ${row("Status", statusTag(r))}
        ${isHack ? row("Track", esc(r.track === "Other" && r.other_track ? `Other (${r.other_track})` : r.track)) : ""}
        ${isHack ? row("Payment", `${esc(r.payment_status || "—")}${r.amount_inr != null ? ` · ₹${esc(r.amount_inr)}` : ""}`) : ""}
        ${isHack && r.github_url ? row("GitHub / Portfolio", `<a href="${esc(r.github_url)}" target="_blank" rel="noopener noreferrer">${esc(r.github_url)}</a>`) : ""}
        ${isHack && r.has_ppt && !state.preview ? row("Presentation", `<button type="button" class="copy" style="margin-left:0;font-size:0.8rem;padding:0.3rem 0.6rem" data-ppt="${esc(r.ppt_filename)}" data-ppt-name="${esc(r.ppt_original_name || r.ppt_filename)}">Download ${esc(r.ppt_original_name || "presentation")}</button>`) : ""}
      </dl>

      <h4>Members</h4>
      <ul class="members">
        <li><span>01</span><div>${esc(r.leader_name)} <em style="color:var(--red);font-style:normal">· leader</em><small>${esc(r.primary_email)} · ${esc(r.leader_phone)}</small></div></li>
        ${mates.map((m, i) => `<li><span>${String(i + 2).padStart(2, "0")}</span><div>${esc(m.name)}<small>${esc(m.email)}</small></div></li>`).join("")}
      </ul>

      ${isHack && r.project_summary ? `<h4>Project summary</h4><p class="summary">${esc(r.project_summary)}</p>` : ""}`;

    document.body.classList.add("drawer-open");
    $("drawer").setAttribute("aria-hidden", "false");
    setTimeout(() => $("drawer-close").focus(), 30);
  }

  function closeDrawer() {
    document.body.classList.remove("drawer-open");
    $("drawer").setAttribute("aria-hidden", "true");
    if (lastFocus) lastFocus.focus();
  }

  $("drawer-body").addEventListener("click", async (e) => {
    const ppt = e.target.closest("[data-ppt]");
    if (ppt) {
      const sb = db();
      ppt.disabled = true;
      const { data: blob, error } = sb ? await sb.storage.from("presentations").download(ppt.dataset.ppt) : { error: true };
      ppt.disabled = false;
      if (error || !blob) { toast("Couldn't download the presentation."); return; }
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement("a"), { href: url, download: ppt.dataset.pptName });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    const done = () => { b.textContent = "copied"; setTimeout(() => { b.textContent = "copy"; }, 1400); };
    if (navigator.clipboard) navigator.clipboard.writeText(b.dataset.copy).then(done, () => toast("Copy not allowed here."));
    else toast("Copy not supported in this browser.");
  });

  // "/" jumps to search (when not typing elsewhere)
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && $("app-view").classList.contains("is-on") && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
      e.preventDefault();
      $("search").focus();
    }
  });

  $("drawer-close").addEventListener("click", closeDrawer);
  $("drawer-veil").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("drawer-open")) closeDrawer();
  });

  function renderAll(animateIn) {
    renderReading(animateIn);
    renderTable();
  }

  /* ── PDF export (all categories) ─────────────────────────── */
  // Standard PDF fonts are Latin-1 only: normalise text so nothing turns into garbage glyphs.
  const pdfText = (v) => String(v ?? "")
    .replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/₹/g, "Rs. ").replace(/[•·]/g, "|")
    .normalize("NFKD").replace(/[^\x00-\xFF]/g, "");

  function exportPdf() {
    if (!window.jspdf || !window.jspdf.jsPDF) { toast("PDF library didn't load. Check your internet connection."); return; }
    if (!state.categories.length) { toast("Nothing to export yet."); return; }

    const { jsPDF } = window.jspdf;
    // 9:16 portrait page (7.5 x 13.33 in): tall, readable, prints well scaled to A4/Letter
    const PW = 540, PH = 960;
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: [PW, PH] });
    const M = 36, CW = PW - M * 2;
    const INK = [34, 34, 34], RED = [214, 40, 40], BLUE = [69, 123, 157], SOFT = [105, 105, 105];
    const PAPER = [255, 253, 247], CARD = [250, 246, 236], RULE = [214, 208, 196];
    const stamp = fmtDate(state.generatedAt || new Date().toISOString()) + " IST";
    const cats = state.categories;
    const totalRegs = cats.reduce((n, c) => n + c.rows.length, 0);
    const allRows = cats.flatMap((c) => c.rows);

    // Fit a string to a width on one line (ellipsis), using the current font
    const fit = (txt, w) => {
      let t = pdfText(txt);
      if (doc.getTextWidth(t) <= w) return t;
      while (t.length > 1 && doc.getTextWidth(t + "...") > w) t = t.slice(0, -1);
      return t + "...";
    };
    const font = (style, size, color) => { doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(...color); };

    const frame = () => {
      doc.setFillColor(...PAPER); doc.rect(0, 0, PW, PH, "F");
      doc.setFillColor(...RED); doc.rect(0, 0, PW, 6, "F");
      doc.setDrawColor(...INK); doc.setLineWidth(0.6); doc.line(M, PH - 40, PW - M, PH - 40);
      font("normal", 8, SOFT);
      doc.text(pdfText("MindHack 2.0 | Registration Report | Confidential"), M, PH - 24);
      doc.text(`Page ${doc.internal.getCurrentPageInfo().pageNumber} of {total}`, PW - M, PH - 24, { align: "right" });
    };

    /* ── Cover ───────────────────────────────────────────── */
    frame();
    font("bold", 9, SOFT);
    doc.text("MINDHACK 2.0  |  SITE ADMIN", M, 70, { charSpace: 1.5 });
    doc.setFont("times", "bold"); doc.setFontSize(40); doc.setTextColor(...INK);
    doc.text("Registration", M, 118);
    doc.text("Report", M, 160);
    font("normal", 11, SOFT);
    doc.text(pdfText(`Generated ${stamp}`), M, 188);
    doc.text(pdfText(`Hackathon + Techfest arenas${state.preview ? "  |  DEMO DATA" : ""}`), M, 204);
    doc.setDrawColor(...INK); doc.setLineWidth(2); doc.line(M, 222, PW - M, 222);
    doc.setLineWidth(0.6); doc.line(M, 226, PW - M, 226);

    [[String(totalRegs), "registrations", RED], [String(people(allRows)), "participants", INK], [String(colleges(allRows)), "colleges", INK]]
      .forEach(([num, label, color], i) => {
        const x = M + i * (CW / 3);
        doc.setFont("times", "bold"); doc.setFontSize(44); doc.setTextColor(...color);
        doc.text(num, x, 296);
        font("normal", 11, SOFT);
        doc.text(label, x, 316);
      });

    doc.autoTable({
      startY: 350,
      margin: { left: M, right: M, bottom: 60 },
      head: [["Category", "Teams", "People", "Colleges"]],
      body: cats.map((c) => [pdfText(c.name), c.rows.length, people(c.rows), colleges(c.rows)]),
      foot: [["Total", totalRegs, people(allRows), colleges(allRows)]],
      theme: "plain",
      styles: { font: "helvetica", fontSize: 12, textColor: INK, cellPadding: { top: 11, bottom: 11, left: 8, right: 8 } },
      headStyles: { fontStyle: "bold", fontSize: 9, textColor: SOFT, lineWidth: { bottom: 1 }, lineColor: INK },
      footStyles: { fontStyle: "bold", textColor: INK, lineWidth: { top: 1 }, lineColor: INK },
      bodyStyles: { lineWidth: { bottom: 0.4 }, lineColor: RULE },
      columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" } },
      didParseCell: (d) => { if (d.column.index >= 1) d.cell.styles.halign = "right"; },
    });

    font("normal", 10, SOFT);
    const howY = doc.lastAutoTable.finalY + 40;
    doc.splitTextToSize(pdfText("Each following page lists one category. Every registration has its own box with team, leader, contact, college, all members and tick boxes for verification and check-in on the day."), CW)
      .forEach((ln, i) => doc.text(ln, M, howY + i * 15));

    /* ── Registration cards ──────────────────────────────── */
    const CARD_H = 206, GAP = 14, PAD = 16;
    const bottomLimit = PH - 56;

    function categoryHeader(c, cont) {
      frame();
      const isHack = c.key === "hackathon";
      if (cont) {
        font("bold", 13, INK);
        doc.text(pdfText(`${c.name}  (continued)`), M, 46);
        return 64;
      }
      font("bold", 9, SOFT);
      doc.text(isHack ? "HACKATHON" : "TECHFEST ARENA", M, 52, { charSpace: 1.4 });
      doc.setFont("times", "bold"); doc.setFontSize(28); doc.setTextColor(...INK);
      doc.text(pdfText(c.name), M, 84);
      font("normal", 11, RED);
      doc.text(`${plural(c.rows.length, "team")}  |  ${plural(people(c.rows), "participant")}  |  ${plural(colleges(c.rows), "college")}`, M, 104);
      return 124;
    }

    function drawCard(r, idx, y, isHack) {
      // box
      doc.setFillColor(...CARD); doc.setDrawColor(...RULE); doc.setLineWidth(0.8);
      doc.roundedRect(M, y, CW, CARD_H, 8, 8, "FD");
      doc.setFillColor(...(isHack ? RED : BLUE));
      doc.roundedRect(M, y, 5, CARD_H, 2, 2, "F");

      const x0 = M + PAD + 4, xR = M + CW - PAD;
      // header row: number badge, team name, reg id
      doc.setFillColor(...INK); doc.roundedRect(x0, y + 14, 30, 22, 4, 4, "F");
      font("bold", 11, [255, 253, 247]); doc.text(String(idx).padStart(2, "0"), x0 + 15, y + 29, { align: "center" });
      doc.setFont("courier", "bold"); doc.setFontSize(10); doc.setTextColor(...SOFT);
      const idTxt = pdfText(r.id); doc.text(idTxt, xR, y + 24, { align: "right" });
      const idW = doc.getTextWidth(idTxt);
      font("bold", 15, INK);
      doc.text(fit(r.team_name, xR - idW - 16 - (x0 + 40)), x0 + 40, y + 30);
      doc.setDrawColor(...RULE); doc.setLineWidth(0.6); doc.line(x0, y + 46, xR, y + 46);

      // left column: details
      const colL = x0, colR = M + CW * 0.56, wL = colR - colL - 18, wR = xR - colR;
      const fields = [
        ["Leader", r.leader_name], ["Phone", r.leader_phone], ["Email", r.primary_email],
        ["College", r.college], ["City", r.city || "-"],
        isHack ? ["Track", r.track === "Other" && r.other_track ? `Other (${r.other_track})` : r.track] : ["Team size", `${r.team_size} members`],
        ["Submitted", fmtDate(r.created_at)],
      ];
      fields.forEach(([k, v], i) => {
        const fy = y + 64 + i * 16.5;
        font("bold", 7.5, SOFT); doc.text(k.toUpperCase(), colL, fy, { charSpace: 0.6 });
        font("normal", 10, INK); doc.text(fit(v, wL - 62), colL + 62, fy);
      });

      // right column: members
      font("bold", 7.5, SOFT);
      doc.text(`MEMBERS (${r.team_size})`, colR, y + 64, { charSpace: 0.6 });
      const members = [{ name: r.leader_name, email: r.primary_email, lead: true }, ...(r.teammates || [])].slice(0, 5);
      members.forEach((m, i) => {
        const my = y + 82 + i * 19;
        font("bold", 9.5, INK);
        doc.text(fit(`${i + 1}. ${m.name}${m.lead ? "  (leader)" : ""}`, wR), colR, my);
        font("normal", 7.5, SOFT);
        doc.text(fit(m.email || "", wR - 12), colR + 12, my + 9);
      });

      // status under the registration ID (header), tick boxes bottom-left (never overlap members)
      if (isHack && r.registration_status) {
        font("bold", 7.5, r.registration_status === "CONFIRMED" ? BLUE : RED);
        doc.text(pdfText(String(r.registration_status).replace(/_/g, " ")), xR, y + 37, { align: "right" });
      }
      const by = y + CARD_H - 14;
      doc.setDrawColor(...INK); doc.setLineWidth(0.8);
      font("normal", 9, INK);
      [["Verified", colL], ["Checked in", colL + 84], ["Paid / Kit", colL + 182]].forEach(([label, bx]) => {
        doc.rect(bx, by - 8, 10, 10);
        doc.text(label, bx + 15, by);
      });
    }

    cats.forEach((c) => {
      doc.addPage([PW, PH], "portrait");
      let y = categoryHeader(c, false);
      if (!c.rows.length) {
        font("normal", 13, SOFT);
        doc.text("No registrations yet.", M, y + 20);
        return;
      }
      const isHack = c.key === "hackathon";
      c.rows.forEach((r, i) => {
        if (y + CARD_H > bottomLimit) {
          doc.addPage([PW, PH], "portrait");
          y = categoryHeader(c, true);
        }
        drawCard(r, i + 1, y, isHack);
        y += CARD_H + GAP;
      });
    });

    if (typeof doc.putTotalPages === "function") doc.putTotalPages("{total}");
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());  // YYYY-MM-DD in IST
    doc.save(`mindhack-registrations-${day}.pdf`);
    toast("PDF exported.");
  }

  $("pdf-btn").addEventListener("click", () => {
    const b = $("pdf-btn");
    b.disabled = true;
    setTimeout(() => {
      try { exportPdf(); } catch (err) { console.error(err); toast("PDF export failed — see console."); }
      b.disabled = false;
    }, 20);
  });

  /* ── Demo ledger (opt-in from the login screen) ────────────
     Shows a few sample registrations per board without signing in, so the
     design (tabs, chart, search, drawer, PDF) can be previewed. Real data
     always needs a Supabase admin login. */
  const DEMO = {
    hackathon: { name: "MindHack AI Hackathon", prefix: "MH26-D", teams: [
      ["Byte Bandits", "Aarav Mehta", "ICEAS Bangalore", 4, "AI / Machine Learning"],
      ["Neural Nomads", "Diya Raman", "RV College of Engineering", 3, "HealthTech"],
      ["Chain Reaction", "Kabir Shah", "PES University", 5, "Web3 / Blockchain"],
      ["Green Pixels", "Meera Iyer", "BMS College of Engineering", 2, "Open Innovation"],
    ] },
    prompt2pixel: { name: "Prompt2Pixel", prefix: "TFPP-D", teams: [
      ["Pixel Pirates", "Rohan Das", "ICEAS Bangalore", 2],
      ["Prompt Painters", "Ananya Rao", "Christ University", 3],
      ["Neon Canvas", "Vikram Nair", "RV College of Engineering", 2],
    ] },
    "formula-x": { name: "Formula X", prefix: "TFFX-D", teams: [
      ["Torque Titans", "Riya Menon", "ICEAS Bangalore", 4],
      ["Circuit Breakers", "Arjun Kulkarni", "MS Ramaiah Institute of Technology", 3],
      ["Line Followers", "Sneha Pillai", "PES University", 4],
      ["Gear Shift", "Farhan Ali", "Dayananda Sagar College", 5],
    ] },
    crickverse: { name: "Crickverse", prefix: "TFCV-D", teams: [
      ["Six Sigma", "Ishaan Gupta", "ICEAS Bangalore", 5],
      ["Boundary Hunters", "Kavya Reddy", "Jain University", 4],
      ["Googly Gang", "Nikhil Joshi", "BMS College of Engineering", 3],
    ] },
  };
  const DEMO_MATES = ["Aditi Sharma", "Rahul Verma", "Pooja Hegde", "Sameer Khan", "Tanvi Desai", "Varun Bhat"];

  function demoCategories() {
    const now = Date.now();
    return Object.entries(DEMO).map(([key, cat]) => ({
      key, name: cat.name,
      rows: cat.teams.map(([team, leader, college, size, track], i) => {
        const slug = team.toLowerCase().replace(/[^a-z]+/g, "");
        return {
          id: `${cat.prefix}${String(i + 1).padStart(3, "0")}`,
          created_at: new Date(now - ((i + 1) * 7 + key.length) * 3600000).toISOString(),
          team_name: team,
          team_size: size,
          primary_email: `${slug}@example.com`,
          leader_name: leader,
          leader_phone: `+91 90000 0${String(10 + i * 7 + key.length).padStart(4, "0")}`,
          college,
          city: "Bengaluru",
          teammates: DEMO_MATES.slice(i % 2, i % 2 + size - 1).map((n) => ({ name: n, email: `${n.split(" ")[0].toLowerCase()}.${slug}@example.com` })),
          status: "SUBMITTED",
          ...(key === "hackathon" ? {
            track, registration_status: i % 2 ? "CONFIRMED" : "PAYMENT_PENDING", payment_status: i % 2 ? "PAID" : "PENDING",
            project_summary: `${team} is building a ${track.toLowerCase()} solution for campus problems. (Demo entry.)`,
          } : {}),
        };
      }),
    }));
  }

  const DATELINE_MID = "Hackathon + Techfest Arenas";

  function enterDemo() {
    state.preview = true;
    $("logout-btn").textContent = "Exit demo";
    const mid = document.querySelector(".dateline span:nth-child(2)");
    if (mid) mid.textContent = "Demo data · not real registrations";
    load();
  }

  function leaveDemo() {
    state.preview = false;
    $("logout-btn").textContent = "Sign out";
    const mid = document.querySelector(".dateline span:nth-child(2)");
    if (mid) mid.textContent = DATELINE_MID;
  }

  $("demo-btn").addEventListener("click", enterDemo);

  /* ── Boot ────────────────────────────────────────────────── */
  (async function boot() {
    const sb = db();
    if (!sb) { showLogin(OFFLINE_HINT); return; }
    try {
      const { data } = await sb.auth.getSession();
      if (data && data.session) await load();
      else showLogin();
    } catch (_) {
      showLogin(OFFLINE_HINT);
    }
  })();
})();
