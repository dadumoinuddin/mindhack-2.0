/**
 * MindHack 2.0 — Site Admin (Registration Ledger)
 * Editorial data storytelling: cream #fffdf7, ink #222, red #d62828 for
 * the series that matters (active category), muted blue #457b9d for the rest.
 * Bars grow from the baseline over exactly 20 frames (ease-out); counters
 * roll to the exact value and stop dead. Every number comes from the API.
 */
(function () {
  "use strict";

  // Backend location: assets/techfest/api-config.js (TF_API_BASE) wins; otherwise same
  // server as the page, or local Flask when opened from disk / another dev port.
  const API = (window.TF_API_BASE || "").replace(/\/+$/, "") ||
    ((location.protocol === "file:" || (location.port && location.port !== "5000")) ? "http://localhost:5000" : "");

  const COLORS = { ink: "#222222", red: "#d62828", blue: "#457b9d", paper: "#fffdf7" };
  const SHORT = {
    hackathon: "MindHack AI",
    "prompt-engineering": "Prompt Engineering",
    "robo-race": "Robo Race",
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

  /* ── Network ─────────────────────────────────────────────── */
  async function api(path, opts = {}) {
    const res = await fetch(API + path, {
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      ...opts,
    });
    let data = null;
    try { data = await res.json(); } catch (_) { /* non-JSON → not our API */ }
    // Static hosts (GitHub Pages etc.) answer API paths with 404/405 HTML: no backend there
    const noBackend = data === null || ((res.status === 404 || res.status === 405) && !data.status);
    return { ok: res.ok, status: res.status, data: data || {}, noBackend };
  }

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
    setTimeout(() => $("pw").focus(), 50);
  }

  function showApp() {
    $("login-view").style.display = "none";
    $("app-view").classList.add("is-on");
  }

  const SERVER_HINT = "Can't reach the registration server. Run “python server.py” and open http://localhost:5000/siteadmin.html";
  const STATIC_HINT = location.hostname.endsWith("github.io")
    ? "This copy is on GitHub Pages, which can't run the Python registration server, so the key can't be checked here. Run “python server.py” and open http://localhost:5000/siteadmin.html, or set the server URL in assets/techfest/api-config.js."
    : "No registration server is connected to this site. Run “python server.py” or set the server URL in assets/techfest/api-config.js.";

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("login-btn");
    btn.disabled = true;
    $("login-error").textContent = "";
    try {
      const { ok, data, noBackend } = await api("/api/siteadmin/login", {
        method: "POST",
        body: JSON.stringify({ password: $("pw").value }),
      });
      if (noBackend) { $("login-error").textContent = STATIC_HINT; return; }
      if (!ok) { $("login-error").textContent = data.message || "Incorrect key."; return; }
      $("pw").value = "";
      await load();
    } catch (_) {
      $("login-error").textContent = SERVER_HINT;
    } finally {
      btn.disabled = false;
    }
  });

  $("logout-btn").addEventListener("click", async () => {
    try { await api("/api/siteadmin/logout", { method: "POST" }); } catch (_) { /* ignore */ }
    state.categories = [];
    showLogin("Signed out.");
  });

  /* ── Data ────────────────────────────────────────────────── */
  async function load() {
    if (state.preview) { applyData(demoCategories(), new Date().toISOString()); return; }
    const { ok, status, data } = await api("/api/siteadmin/registrations");
    if (status === 401) { showLogin(); return; }
    if (!ok) { toast(data.message || "Could not load registrations."); return; }
    applyData(data.categories || [], data.generated_at);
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
    try { await load(); toast("Ledger refreshed."); } catch (_) { toast(SERVER_HINT); }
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
      ? `${tied.map((c) => esc(SHORT[c.key] || c.name)).join(" and ")} share the lead with <strong>${top.rows.length}</strong> each.`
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
      r.id, r.team_name, r.leader_name, r.leader_phone, r.college, r.primary_email, r.track,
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
              <td data-label="College">${esc(r.college)}</td>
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
        ${row("Status", statusTag(r))}
        ${isHack ? row("Track", esc(r.track === "Other" && r.other_track ? `Other (${r.other_track})` : r.track)) : ""}
        ${isHack ? row("Payment", `${esc(r.payment_status || "—")}${r.amount_inr != null ? ` · ₹${esc(r.amount_inr)}` : ""}`) : ""}
        ${isHack && r.github_url ? row("GitHub / Portfolio", `<a href="${esc(r.github_url)}" target="_blank" rel="noopener noreferrer">${esc(r.github_url)}</a>`) : ""}
        ${isHack && r.has_ppt ? row("Presentation", `<a href="${API}/api/siteadmin/hackathon/${encodeURIComponent(r.id)}/ppt">${esc(r.ppt_original_name || "Download PPT")}</a>`) : ""}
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

  $("drawer-body").addEventListener("click", (e) => {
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
    if (!window.jspdf || !window.jspdf.jsPDF) { toast("PDF library didn't load — check your internet connection."); return; }
    if (!state.categories.length) { toast("Nothing to export yet."); return; }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    const PW = doc.internal.pageSize.getWidth();
    const PH = doc.internal.pageSize.getHeight();
    const M = 42;
    const INK = [34, 34, 34], RED = [214, 40, 40], BLUE = [69, 123, 157], SOFT = [110, 110, 110];
    const stamp = fmtDate(state.generatedAt || new Date().toISOString()) + " IST";
    const cats = state.categories;
    const totalRegs = cats.reduce((s, c) => s + c.rows.length, 0);
    const allRows = cats.flatMap((c) => c.rows);

    const frame = () => {
      doc.setFillColor(...RED);
      doc.rect(0, 0, PW, 5, "F");
      doc.setDrawColor(...INK);
      doc.setLineWidth(0.6);
      doc.line(M, PH - 34, PW - M, PH - 34);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...SOFT);
      doc.text(pdfText("MindHack 2.0 | Registration Report | Confidential - contains participant personal data"), M, PH - 20);
      doc.text(`Page ${doc.internal.getCurrentPageInfo().pageNumber} of {total}`, PW - M, PH - 20, { align: "right" });
    };

    /* Cover */
    frame();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...SOFT);
    doc.text("MINDHACK 2.0  |  SITE ADMIN", M, 62, { charSpace: 1.5 });
    doc.setFont("times", "bold");
    doc.setFontSize(40);
    doc.setTextColor(...INK);
    doc.text("Registration Report", M, 108);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(...SOFT);
    doc.text(pdfText(`Generated ${stamp}  |  Hackathon + Techfest arenas${state.preview ? "  |  DEMO DATA" : ""}`), M, 130);
    doc.setDrawColor(...INK);
    doc.setLineWidth(2);
    doc.line(M, 146, PW - M, 146);
    doc.setLineWidth(0.6);
    doc.line(M, 150, PW - M, 150);

    const figures = [
      [String(totalRegs), "registrations", RED],
      [String(people(allRows)), "participants", INK],
      [String(colleges(allRows)), "colleges", INK],
    ];
    figures.forEach(([num, label, color], i) => {
      const x = M + i * 190;
      doc.setFont("times", "bold");
      doc.setFontSize(46);
      doc.setTextColor(...color);
      doc.text(num, x, 214);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(11);
      doc.setTextColor(...SOFT);
      doc.text(label, x, 234);
    });

    doc.autoTable({
      startY: 262,
      margin: { left: M, right: M, bottom: 50 },
      head: [["Category", "Registrations", "Participants", "Colleges", "Latest entry"]],
      body: cats.map((c) => [
        pdfText(c.name), c.rows.length, people(c.rows), colleges(c.rows),
        c.rows.length ? pdfText(fmtDate(c.rows[0].created_at)) : "-",
      ]),
      foot: [["Total", totalRegs, people(allRows), colleges(allRows), ""]],
      theme: "plain",
      styles: { font: "helvetica", fontSize: 10.5, textColor: INK, cellPadding: { top: 9, bottom: 9, left: 8, right: 8 } },
      headStyles: { fontStyle: "bold", fontSize: 8.5, textColor: SOFT, lineWidth: { bottom: 1 }, lineColor: INK },
      footStyles: { fontStyle: "bold", textColor: INK, lineWidth: { top: 1 }, lineColor: INK },
      bodyStyles: { lineWidth: { bottom: 0.4 }, lineColor: [215, 210, 198] },
      columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" } },
      didParseCell: (d) => { if (d.section !== "body" && d.column.index >= 1 && d.column.index <= 3) d.cell.styles.halign = "right"; },
    });

    /* One section per category */
    cats.forEach((c) => {
      doc.addPage();
      frame();
      const isHack = c.key === "hackathon";
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...SOFT);
      doc.text(isHack ? "HACKATHON" : "TECHFEST ARENA", M, 52, { charSpace: 1.4 });
      doc.setFont("times", "bold");
      doc.setFontSize(26);
      doc.setTextColor(...INK);
      doc.text(pdfText(c.name), M, 82);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10.5);
      doc.setTextColor(...RED);
      doc.text(`${plural(c.rows.length, "registration")}  |  ${plural(people(c.rows), "participant")}  |  ${plural(colleges(c.rows), "college")}`, M, 100);

      if (!c.rows.length) {
        doc.setTextColor(...SOFT);
        doc.setFontSize(12);
        doc.text("No registrations yet.", M, 136);
        return;
      }

      const head = ["#", "Reg. ID", "Team", "Leader / Phone", "Email", "College", "Size", "Members"];
      if (isHack) head.push("Track", "Status");
      head.push("Submitted");

      const body = c.rows.map((r, i) => {
        const members = [`${r.leader_name} (leader)`, ...(r.teammates || []).map((m) => `${m.name} - ${m.email}`)].join("\n");
        const line = [i + 1, r.id, r.team_name, `${r.leader_name}\n${r.leader_phone}`, r.primary_email, r.college, r.team_size, members];
        if (isHack) line.push(r.track === "Other" && r.other_track ? `Other (${r.other_track})` : r.track, String(r.registration_status || "").replace(/_/g, " "));
        line.push(fmtDate(r.created_at));
        return line.map(pdfText);
      });

      const widths = isHack
        ? { 0: 20, 1: 68, 2: 70, 3: 78, 4: 92, 5: 80, 6: 28, 7: 142, 8: 62, 9: 58, 10: 60 }
        : { 0: 22, 1: 64, 2: 88, 3: 92, 4: 120, 5: 110, 6: 30, 7: 160, 8: 72 };
      const columnStyles = {};
      Object.entries(widths).forEach(([k, w]) => { columnStyles[k] = { cellWidth: w }; });
      columnStyles[1] = { ...columnStyles[1], font: "courier", fontSize: 7.5 };
      columnStyles[6] = { ...columnStyles[6], halign: "center" };

      doc.autoTable({
        startY: 116,
        margin: { left: M, right: M, top: 40, bottom: 50 },
        head: [head],
        body,
        theme: "plain",
        styles: { font: "helvetica", fontSize: 7.8, textColor: INK, cellPadding: 5, valign: "top", overflow: "linebreak" },
        headStyles: { fillColor: INK, textColor: [255, 253, 247], fontStyle: "bold", fontSize: 7.5 },
        alternateRowStyles: { fillColor: [250, 246, 236] },
        bodyStyles: { lineWidth: { bottom: 0.4 }, lineColor: [215, 210, 198] },
        columnStyles,
        didParseCell: (d) => { if (d.section === "body" && d.column.index === 2) d.cell.styles.fontStyle = "bold"; },
        didDrawCell: (d) => {
          if (d.section === "body" && d.column.index === 0) {
            doc.setFillColor(...BLUE);
            doc.rect(d.cell.x, d.cell.y, 2, d.cell.height, "F");
          }
        },
        didDrawPage: (d) => { if (d.pageNumber > 1) frame(); },
      });
    });

    if (typeof doc.putTotalPages === "function") doc.putTotalPages("{total}");
    const day = new Date().toISOString().slice(0, 10);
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

  /* ── Demo mode (GitHub Pages only) ─────────────────────────
     Static hosting has no server, so there is no real data and nothing to protect:
     the ledger opens without a login and shows a few demo registrations per board.
     Every feature (tabs, chart, search, drawer, PDF) works as normal.
     Real servers (python server.py) keep the password and show real data. */
  const DEMO = {
    hackathon: { name: "MindHack AI Hackathon", prefix: "MH26-D", teams: [
      ["Byte Bandits", "Aarav Mehta", "ICEAS Bangalore", 4, "AI / Machine Learning"],
      ["Neural Nomads", "Diya Raman", "RV College of Engineering", 3, "HealthTech"],
      ["Chain Reaction", "Kabir Shah", "PES University", 5, "Web3 / Blockchain"],
      ["Green Pixels", "Meera Iyer", "BMS College of Engineering", 2, "Open Innovation"],
    ] },
    "prompt-engineering": { name: "Prompt Engineering", prefix: "TFPE-D", teams: [
      ["Token Tamers", "Rohan Das", "ICEAS Bangalore", 2],
      ["Context Kings", "Ananya Rao", "Christ University", 3],
      ["Zero Shot Squad", "Vikram Nair", "RV College of Engineering", 2],
    ] },
    "robo-race": { name: "Robo Race Grand Prix", prefix: "TFRR-D", teams: [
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

  function enterDemo() {
    state.preview = true;
    $("logout-btn").style.display = "none";           // no login to sign out of
    const mid = document.querySelector(".dateline span:nth-child(2)");
    if (mid) mid.textContent = "Demo data · GitHub Pages preview";
    load();
  }

  /* ── Boot ────────────────────────────────────────────────── */
  (async function boot() {
    if (location.hostname.endsWith("github.io") && !window.TF_API_BASE) { enterDemo(); return; }
    try {
      const { data, noBackend } = await api("/api/siteadmin/session");
      if (noBackend) showLogin(STATIC_HINT);
      else if (data.authenticated) await load();
      else showLogin();
    } catch (_) {
      showLogin(SERVER_HINT);
    }
  })();
})();
