/**
 * MindHack 2.0 — Techfest arena registration form
 * Renders the same fields/look as register.html (Team info, Team leader,
 * Teammates, Agreement) minus the hackathon-only parts (track, PPT,
 * project summary, payment). Posts JSON to /api/techfest/register.
 *
 *   <div data-arena-form="prompt-engineering" data-arena-name="Prompt Engineering"
 *        data-min="2" data-max="5"></div>
 */
(function () {
  "use strict";

  const mount = document.querySelector("[data-arena-form]");
  if (!mount) return;

  const ARENA = mount.dataset.arenaForm;
  const NAME = mount.dataset.arenaName || "this arena";
  const MIN = parseInt(mount.dataset.min, 10) || 2;
  const MAX = parseInt(mount.dataset.max, 10) || 5;

  // Same API base rule as the rest of the site (file:// or non-5000 port → local Flask)
  // Backend location: assets/techfest/api-config.js (TF_API_BASE) wins; otherwise same
  // server as the page, or local Flask when opened from disk / another dev port.
  const API_BASE = (window.TF_API_BASE || "").replace(/\/+$/, "") ||
    ((location.protocol === "file:" || (location.port && location.port !== "5000")) ? "http://localhost:5000" : "");

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

  const sizeOptions = [];
  for (let n = MIN; n <= MAX; n++) {
    const mates = n - 1;
    sizeOptions.push(`<option value="${n}"${n === Math.min(MAX, Math.max(MIN, 4)) ? " selected" : ""}>${n} Members (Team Leader + ${mates} Teammate${mates === 1 ? "" : "s"})</option>`);
  }

  const ICON_ERR = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>';
  const ICON_OK = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>';

  mount.innerHTML = `
    <div id="tf-alert" class="form-alert-box" role="alert" aria-live="assertive">
      <span class="alert-icon" id="tf-alert-icon">${ICON_ERR}</span>
      <div id="tf-alert-content"></div>
    </div>

    <form id="tf-form" class="reg-form-shell" novalidate>
      <section class="form-section-block">
        <div class="form-section-header">
          <span class="form-section-number">A</span>
          <h3 class="form-section-title">Team Information</h3>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="primary_email" class="form-label">Primary Team Contact Email <span class="req-star">*</span></label>
            <input type="email" id="primary_email" class="form-input" placeholder="teamlead@college.edu" required autocomplete="email" />
            <span class="form-help-text">Used for all official ${esc(NAME)} updates and confirmations.</span>
          </div>
          <div class="form-group">
            <label for="team_name" class="form-label">Team Name <span class="req-star">*</span></label>
            <input type="text" id="team_name" class="form-input" placeholder="e.g. ByteCraft Innovations" required minlength="2" maxlength="60" />
          </div>
        </div>
        <div class="form-group" style="margin-top: 1rem;">
          <label for="team_size" class="form-label">Team Size (Including Leader) <span class="req-star">*</span></label>
          <select id="team_size" class="form-select" required>${sizeOptions.join("")}</select>
          <span class="form-help-text">Minimum ${MIN} members, maximum ${MAX} members per team.</span>
        </div>
      </section>

      <section class="form-section-block">
        <div class="form-section-header">
          <span class="form-section-number">B</span>
          <h3 class="form-section-title">Team Leader Information</h3>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label for="leader_name" class="form-label">Leader Full Name <span class="req-star">*</span></label>
            <input type="text" id="leader_name" class="form-input" placeholder="Full name" required autocomplete="name" maxlength="80" />
          </div>
          <div class="form-group">
            <label for="leader_phone" class="form-label">Phone / WhatsApp Number <span class="req-star">*</span></label>
            <input type="tel" id="leader_phone" class="form-input" placeholder="+91 98765 43210" required autocomplete="tel" maxlength="20" />
          </div>
        </div>
        <div class="form-group" style="margin-top: 1rem;">
          <label for="college" class="form-label">College / Organization <span class="req-star">*</span></label>
          <input type="text" id="college" class="form-input" placeholder="Institution name" required maxlength="160" />
        </div>
      </section>

      <section class="form-section-block">
        <div class="form-section-header">
          <span class="form-section-number">C</span>
          <h3 class="form-section-title">Teammates</h3>
        </div>
        <p class="form-help-text" style="margin-bottom: 1rem;">Both Name and Email are mandatory for each teammate. Fields adjust to your selected team size.</p>
        <div id="teammates-list" class="teammates-container"></div>
      </section>

      <section class="form-section-block">
        <div class="form-section-header">
          <span class="form-section-number">D</span>
          <h3 class="form-section-title">Terms &amp; Agreement</h3>
        </div>
        <label class="agreement-container">
          <input type="checkbox" id="agreement" class="agreement-checkbox" required />
          <span class="agreement-label">
            I confirm that the details above are accurate and that our team agrees to follow the official
            ${esc(NAME)} rules and the decisions of the MindHack 2.0 organisers and judges.
          </span>
        </label>
        <button type="submit" id="tf-submit" class="tf-pill tf-submit">
          <span id="tf-submit-text">Submit registration</span>
        </button>
      </section>
    </form>

    <div id="tf-success" class="tf-success" aria-live="polite">
      <div class="confirmation-card">
        <div class="conf-check-halo" aria-hidden="true">${ICON_OK}</div>
        <h3 class="conf-title">You're In</h3>
        <p class="conf-subtitle">Your ${esc(NAME)} registration has been received. Keep your Registration ID handy — organisers will reach out on your primary email.</p>
        <div class="conf-details-table">
          <div class="conf-row"><span class="conf-row-label">Registration ID</span>
            <span class="conf-row-value conf-id-highlight"><span id="tf-out-id">—</span>
              <button type="button" class="copy-id-btn" id="tf-copy">Copy</button></span></div>
          <div class="conf-row"><span class="conf-row-label">Arena</span><span class="conf-row-value" id="tf-out-arena">—</span></div>
          <div class="conf-row"><span class="conf-row-label">Team</span><span class="conf-row-value" id="tf-out-team">—</span></div>
          <div class="conf-row"><span class="conf-row-label">Members</span><span class="conf-row-value" id="tf-out-size">—</span></div>
        </div>
        <a href="techfest.html#arenas" class="tf-ghost">Explore other arenas</a>
      </div>
    </div>`;

  const form = document.getElementById("tf-form");
  const sizeSel = document.getElementById("team_size");
  const list = document.getElementById("teammates-list");
  const alertBox = document.getElementById("tf-alert");
  const alertIcon = document.getElementById("tf-alert-icon");
  const alertContent = document.getElementById("tf-alert-content");
  const submitBtn = document.getElementById("tf-submit");
  const submitText = document.getElementById("tf-submit-text");

  function renderMates() {
    const prev = Array.from(list.querySelectorAll(".teammate-card")).map((c) => ({
      name: c.querySelector(".mate-name").value,
      email: c.querySelector(".mate-email").value,
    }));
    const count = parseInt(sizeSel.value, 10) - 1;
    list.innerHTML = Array.from({ length: count }, (_, i) => {
      const p = prev[i] || { name: "", email: "" };
      return `
        <div class="teammate-card">
          <div class="teammate-card-header"><span class="teammate-badge">Teammate #${i + 1}</span></div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label" for="mate-name-${i}">Full Name <span class="req-star">*</span></label>
              <input type="text" id="mate-name-${i}" class="form-input mate-name" placeholder="Teammate ${i + 1} full name" value="${esc(p.name)}" required maxlength="80" />
            </div>
            <div class="form-group">
              <label class="form-label" for="mate-email-${i}">Email Address <span class="req-star">*</span></label>
              <input type="email" id="mate-email-${i}" class="form-input mate-email" placeholder="teammate${i + 1}@college.edu" value="${esc(p.email)}" required />
            </div>
          </div>
        </div>`;
    }).join("");
  }

  function showAlert(html, type) {
    alertBox.className = `form-alert-box show ${type}`;
    alertIcon.innerHTML = type === "error" ? ICON_ERR : ICON_OK;
    alertContent.innerHTML = html;
    alertBox.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function clearAlert() {
    alertBox.className = "form-alert-box";
    alertContent.innerHTML = "";
  }

  function setBusy(busy) {
    submitBtn.disabled = busy;
    submitText.textContent = busy ? "Submitting…" : "Submit registration";
  }

  sizeSel.addEventListener("change", renderMates);
  renderMates();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlert();

    const val = (id) => document.getElementById(id).value.trim();
    const errors = [];
    const payload = {
      arena: ARENA,
      primary_email: val("primary_email"),
      team_name: val("team_name"),
      team_size: parseInt(sizeSel.value, 10),
      leader_name: val("leader_name"),
      leader_phone: val("leader_phone"),
      college: val("college"),
      teammates: [],
      agreement: document.getElementById("agreement").checked,
    };

    if (!validEmail(payload.primary_email)) errors.push("Enter a valid primary team contact email.");
    if (payload.team_name.length < 2) errors.push("Team name is required (minimum 2 characters).");
    if (payload.leader_name.length < 2) errors.push("Leader full name is required.");
    if (!/^\+?[0-9\s\-()]{7,20}$/.test(payload.leader_phone)) errors.push("Enter a valid leader phone / WhatsApp number.");
    if (payload.college.length < 2) errors.push("College / Organization is required.");

    list.querySelectorAll(".teammate-card").forEach((card, i) => {
      const name = card.querySelector(".mate-name").value.trim();
      const email = card.querySelector(".mate-email").value.trim();
      if (!name) errors.push(`Full name for Teammate #${i + 1} is required.`);
      if (!validEmail(email)) errors.push(`Valid email for Teammate #${i + 1} is required.`);
      payload.teammates.push({ name, email });
    });

    if (!payload.agreement) errors.push(`You must agree to the ${NAME} rules to register.`);

    if (errors.length) {
      showAlert(errors.map(esc).join("<br>"), "error");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/api/techfest/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (data === null || ((res.status === 404 || res.status === 405) && !data.status)) {
        showAlert(location.hostname.endsWith("github.io")
          ? "Registrations can’t be submitted on this GitHub Pages preview — it has no registration server. Please use the official event website."
          : "The registration server isn’t connected to this site yet. Please try again later or contact the organisers.", "error");
        setBusy(false);
        return;
      }
      if (!res.ok) {
        const msgs = data.errors || [data.message || "Registration failed. Please try again."];
        showAlert(msgs.map(esc).join("<br>"), "error");
        setBusy(false);
        return;
      }

      document.getElementById("tf-out-id").textContent = data.registration_id;
      document.getElementById("tf-out-arena").textContent = data.arena;
      document.getElementById("tf-out-team").textContent = data.team_name;
      document.getElementById("tf-out-size").textContent = `${data.team_size} members`;
      form.style.display = "none";
      clearAlert();
      const success = document.getElementById("tf-success");
      success.classList.add("is-shown");
      success.scrollIntoView({ behavior: "smooth", block: "center" });

      document.getElementById("tf-copy").addEventListener("click", (ev) => {
        navigator.clipboard?.writeText(data.registration_id).then(() => {
          ev.target.textContent = "Copied";
          setTimeout(() => { ev.target.textContent = "Copy"; }, 1600);
        });
      });
    } catch (err) {
      showAlert("Unable to reach the registration server. If running locally, make sure <strong>python server.py</strong> is running.", "error");
      setBusy(false);
    }
  });
})();
