/**
 * MindHack 2.0 — Techfest arena registration form (v3, Supabase)
 * Same fields and look as register.html (team info, team leader incl. city,
 * teammates, agreement) minus the hackathon-only parts (track, PPT,
 * project summary, payment).
 *
 * Saves straight to Supabase (table: techfest_registrations) through the
 * site's shared client from supabase-client.js → works on GitHub Pages.
 * One-time database setup: supabase/techfest_registrations.sql
 *
 *   <div data-arena-form="prompt2pixel" data-arena-name="Prompt2Pixel"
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
  const PREFIX = { prompt2pixel: "TFPP", "formula-x": "TFFX", crickverse: "TFCV" }[ARENA] || "TF";

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PHONE_RE = /^\+?[0-9\s\-()]{7,20}$/;
  const db = () => (window.MindHackSupabase && window.MindHackSupabase.client) || null;

  function newId() {
    const bytes = new Uint8Array(3);
    crypto.getRandomValues(bytes);
    return `${PREFIX}-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  }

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
            <input type="email" id="primary_email" class="form-input" placeholder="teamlead@college.edu" required autocomplete="email" maxlength="160" />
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
        <div class="form-grid-2" style="margin-top: 1rem;">
          <div class="form-group">
            <label for="college" class="form-label">College / Organization <span class="req-star">*</span></label>
            <input type="text" id="college" class="form-input" placeholder="Institution name" required maxlength="160" />
          </div>
          <div class="form-group">
            <label for="city" class="form-label">City <span class="req-star">*</span></label>
            <input type="text" id="city" class="form-input" placeholder="e.g. Bengaluru" required autocomplete="address-level2" maxlength="80" />
          </div>
        </div>
      </section>

      <section class="form-section-block">
        <div class="form-section-header">
          <span class="form-section-number">C</span>
          <h3 class="form-section-title">Teammates</h3>
        </div>
        <p class="form-help-text" style="margin-bottom: 1rem;">Both name and email are required for each teammate. The fields adjust to your selected team size.</p>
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
        <p class="conf-subtitle">Your ${esc(NAME)} registration has been received. Keep your registration ID handy; the organisers will reach out on your primary email.</p>
        <div class="conf-details-table">
          <div class="conf-row"><span class="conf-row-label">Registration ID</span>
            <span class="conf-row-value conf-id-highlight"><span id="tf-out-id">-</span>
              <button type="button" class="copy-id-btn" id="tf-copy">Copy</button></span></div>
          <div class="conf-row"><span class="conf-row-label">Arena</span><span class="conf-row-value" id="tf-out-arena">-</span></div>
          <div class="conf-row"><span class="conf-row-label">Team</span><span class="conf-row-value" id="tf-out-team">-</span></div>
          <div class="conf-row"><span class="conf-row-label">Members</span><span class="conf-row-value" id="tf-out-size">-</span></div>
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
              <input type="email" id="mate-email-${i}" class="form-input mate-email" placeholder="teammate${i + 1}@college.edu" value="${esc(p.email)}" required maxlength="160" />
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
    const teamSize = parseInt(sizeSel.value, 10);
    const row = {
      id: newId(),
      arena: ARENA,
      primary_email: val("primary_email").toLowerCase(),
      team_name: val("team_name"),
      team_size: teamSize,
      leader_name: val("leader_name"),
      leader_phone: val("leader_phone"),
      college: val("college"),
      city: val("city"),
      teammates: [],
      agreement_accepted: document.getElementById("agreement").checked,
    };

    const errors = [];
    if (!EMAIL_RE.test(row.primary_email)) errors.push("Enter a valid primary team contact email.");
    if (row.team_name.length < 2) errors.push("Team name is required (minimum 2 characters).");
    if (row.leader_name.length < 2) errors.push("Leader full name is required.");
    if (!PHONE_RE.test(row.leader_phone)) errors.push("Enter a valid leader phone / WhatsApp number.");
    if (row.college.length < 2) errors.push("College / Organization is required.");
    if (row.city.length < 2) errors.push("City is required.");

    list.querySelectorAll(".teammate-card").forEach((card, i) => {
      const name = card.querySelector(".mate-name").value.trim();
      const email = card.querySelector(".mate-email").value.trim().toLowerCase();
      if (!name) errors.push(`Full name for Teammate #${i + 1} is required.`);
      if (!EMAIL_RE.test(email)) errors.push(`Valid email for Teammate #${i + 1} is required.`);
      row.teammates.push({ name, email });
    });

    if (!row.agreement_accepted) errors.push(`You must agree to the ${NAME} rules to register.`);
    if (errors.length) { showAlert(errors.map(esc).join("<br>"), "error"); return; }

    const sb = db();
    if (!sb) {
      showAlert("The registration service couldn't load. Please check your internet connection and refresh the page.", "error");
      return;
    }

    setBusy(true);
    try {
      // Respect the organisers' open/closed switch (same as the hackathon form)
      const { data: ev } = await sb.from("event_settings").select("is_registration_open").eq("id", 1).maybeSingle();
      if (ev && ev.is_registration_open === false) {
        showAlert("Registrations are currently closed.", "error");
        setBusy(false);
        return;
      }

      const { error } = await sb.from("techfest_registrations").insert([row]);
      if (error) {
        const msg = String(error.message || "");
        if (error.code === "23505") {
          showAlert(`This email is already registered for ${esc(NAME)}. If you need to change your details, please contact the organisers.`, "error");
        } else if (error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(msg)) {
          console.warn("techfest_registrations table missing - run supabase/techfest_registrations.sql once in the Supabase SQL editor.");
          showAlert(`${esc(NAME)} registrations are opening soon. Please check back shortly.`, "error");
        } else {
          console.error("Registration insert failed:", error);
          showAlert("We couldn't save your registration. Please check your details and try again.", "error");
        }
        setBusy(false);
        return;
      }

      document.getElementById("tf-out-id").textContent = row.id;
      document.getElementById("tf-out-arena").textContent = NAME;
      document.getElementById("tf-out-team").textContent = row.team_name;
      document.getElementById("tf-out-size").textContent = `${row.team_size} members`;
      form.style.display = "none";
      clearAlert();
      const success = document.getElementById("tf-success");
      success.classList.add("is-shown");
      success.scrollIntoView({ behavior: "smooth", block: "center" });

      document.getElementById("tf-copy").addEventListener("click", (ev2) => {
        if (!navigator.clipboard) return;
        navigator.clipboard.writeText(row.id).then(() => {
          ev2.target.textContent = "Copied";
          setTimeout(() => { ev2.target.textContent = "Copy"; }, 1600);
        });
      });
    } catch (err) {
      console.error(err);
      showAlert("We couldn't reach the registration service. Please check your internet connection and try again.", "error");
      setBusy(false);
    }
  });
})();
