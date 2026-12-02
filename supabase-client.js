/**
 * ============================================================
 *  METROVERSE / MindHack 2.0 — Supabase Client & API Adapter
 * ============================================================
 *  Connects the static GitHub Pages frontend directly to:
 *    - Supabase PostgreSQL Database
 *    - Supabase Auth (Admin Portal)
 *    - Supabase Storage ("presentations" bucket)
 *
 *  NOTE: Only the public SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY
 *  are used in frontend code. Never expose secret keys here.
 * ============================================================
 */
(function () {
  const SUPABASE_URL = "https://hjcclrjcrgstgubmvqeh.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_i_ybqNwiQV0ICVOxZg40ag_z7mGltFH";

  if (!window.supabase || typeof window.supabase.createClient !== "function") {
    console.error("Supabase JS SDK not loaded. Include @supabase/supabase-js before supabase-client.js.");
    return;
  }

  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

  // ── Response & Validation Helpers ─────────────────────────
  function jsonRes(body, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" }
    });
  }

  function randomHex(len) {
    const bytes = new Uint8Array(Math.ceil(len / 2));
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("").slice(0, len);
  }

  function safeParseJsonArray(raw) {
    if (Array.isArray(raw)) return raw;
    try {
      const parsed = JSON.parse(raw || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function parseFeeValue(rawFee) {
    if (rawFee === null || rawFee === undefined) return { fee: null, display: "To Be Announced" };
    const text = String(rawFee).trim();
    if (!text || /tba|announce/i.test(text)) {
      return { fee: null, display: text || "To Be Announced" };
    }
    const numeric = Number(text.replace(/[^0-9.]/g, ""));
    if (!Number.isNaN(numeric) && /[0-9]/.test(text)) {
      return {
        fee: numeric,
        display: numeric === 0 ? "Free" : text
      };
    }
    return { fee: null, display: text };
  }

  function csvEscape(val) {
    const s = String(val ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function xmlEscape(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function timestampSlug() {
    const d = new Date();
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }

  // ── Auth & Audit Helpers ──────────────────────────────────
  async function getCurrentAdminUser() {
    const { data, error } = await sb.auth.getSession();
    if (error || !data || !data.session || !data.session.user) return null;
    const u = data.session.user;
    return {
      id: u.id,
      email: u.email,
      full_name: (u.user_metadata && u.user_metadata.full_name) || (u.email ? u.email.split("@")[0] : "Administrator"),
      role: "superadmin"
    };
  }

  async function requireAdmin() {
    const admin = await getCurrentAdminUser();
    if (!admin) {
      return { errorRes: jsonRes({ status: "error", message: "Authentication required. Please log in as an administrator." }, 401) };
    }
    return { admin };
  }

  async function writeAuditLog(adminEmail, action, entity, details = "") {
    try {
      await sb.from("audit_logs").insert([{
        admin_email: adminEmail || "System",
        action,
        entity,
        details,
        ip_address: "GitHub Pages"
      }]);
    } catch (err) {
      console.warn("Audit log skipped:", err);
    }
  }

  async function fetchAllRegistrations() {
    const { data, error } = await sb
      .from("registrations")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data || []).map(r => ({
      ...r,
      teammates: safeParseJsonArray(r.teammates_json)
    }));
  }

  // ── Public Endpoint Handlers ──────────────────────────────
  async function handlePublicContent() {
    const [evRes, domRes, hlRes, prRes, spRes, fqRes, ctRes] = await Promise.all([
      sb.from("event_settings").select("*").eq("id", 1).maybeSingle(),
      sb.from("domains").select("*").eq("is_active", true).order("display_order", { ascending: true }),
      sb.from("highlights").select("*").eq("is_active", true).order("display_order", { ascending: true }),
      sb.from("prizes").select("*").order("display_order", { ascending: true }),
      sb.from("sponsors").select("*").eq("is_active", true).order("display_order", { ascending: true }),
      sb.from("faqs").select("*").eq("is_active", true).order("display_order", { ascending: true }),
      sb.from("contact_settings").select("*").eq("id", 1).maybeSingle()
    ]);

    return jsonRes({
      status: "success",
      event: evRes.data || null,
      domains: domRes.data || [],
      highlights: hlRes.data || [],
      prizes: prRes.data || [],
      sponsors: spRes.data || [],
      faqs: fqRes.data || [],
      contact: ctRes.data || null
    });
  }

  async function handlePublicStats() {
    const { data, error } = await sb.rpc("get_event_live_stats");
    if (error || !data || data.length === 0) {
      return jsonRes({
        status: "success",
        stats: { registrations: 0, attendees: 0, colleges: 0, cities: 0 }
      });
    }
    const row = data[0];
    return jsonRes({
      status: "success",
      stats: {
        registrations: Number(row.registrations) || 0,
        attendees: Number(row.attendees) || 0,
        colleges: Number(row.colleges) || 0,
        cities: Number(row.cities) || 0
      }
    });
  }

  async function handlePublicConfig() {
    const { data: ev } = await sb.from("event_settings").select("registration_fee, is_registration_open").eq("id", 1).maybeSingle();
    const parsedFee = parseFeeValue(ev ? ev.registration_fee : null);
    return jsonRes({
      status: "success",
      fee: parsedFee.fee,
      fee_display: parsedFee.display,
      gateway_ready: false,
      razorpay_key_id: null,
      max_file_size_mb: 10,
      is_registration_open: ev ? ev.is_registration_open !== false : true
    });
  }

  async function handleSubmitRegistration(options) {
    const formData = options && options.body;
    if (!(formData instanceof FormData)) {
      return jsonRes({ status: "error", message: "Multipart form data is required." }, 400);
    }

    const { data: ev } = await sb.from("event_settings").select("registration_fee, is_registration_open").eq("id", 1).maybeSingle();
    if (ev && ev.is_registration_open === false) {
      return jsonRes({ status: "error", message: "Registrations are currently closed." }, 403);
    }

    const getStr = key => String(formData.get(key) || "").trim();
    const primary_email = getStr("primary_email");
    const team_name = getStr("team_name");
    const team_size = parseInt(getStr("team_size"), 10);
    const leader_name = getStr("leader_name");
    const leader_phone = getStr("leader_phone");
    const college = getStr("college");
    const city = getStr("city");
    const raw_teammates = getStr("teammates") || "[]";
    const track = getStr("track");
    const other_track = getStr("other_track");
    const project_summary = getStr("project_summary");
    const github_url = getStr("github_url");
    const agreement = getStr("agreement").toLowerCase();
    const ppt_file = formData.get("ppt_file");

    const errors = [];
    const emailRe = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
    const phoneRe = /^\+?[0-9\s\-()]{7,20}$/;
    const validTracks = ["AI / Machine Learning", "Web3 / Blockchain", "FinTech", "HealthTech", "Open Innovation", "Other"];

    if (!primary_email || !emailRe.test(primary_email)) errors.push("A valid primary team contact email is required.");
    if (!team_name || team_name.length < 2) errors.push("Team name is required (minimum 2 characters).");
    if (Number.isNaN(team_size) || team_size < 2 || team_size > 5) errors.push("Team size must be between 2 and 5 members.");
    if (!leader_name || leader_name.length < 2) errors.push("Leader full name is required.");
    if (!leader_phone || !phoneRe.test(leader_phone)) errors.push("A valid leader phone / WhatsApp number is required.");
    if (!college || college.length < 2) errors.push("College or Organization name is required.");
    if (!city || city.length < 2) errors.push("City name is required.");

    let teammates = [];
    try {
      teammates = JSON.parse(raw_teammates);
      if (!Array.isArray(teammates) || teammates.length !== (team_size - 1)) {
        errors.push(`Expected ${team_size - 1} teammate(s) for a team size of ${team_size}.`);
      } else {
        teammates.forEach((m, idx) => {
          const mName = String((m && m.name) || "").trim();
          const mEmail = String((m && m.email) || "").trim();
          if (!mName) errors.push(`Full name for Teammate #${idx + 1} is required.`);
          if (!mEmail || !emailRe.test(mEmail)) errors.push(`Valid email for Teammate #${idx + 1} is required.`);
        });
      }
    } catch {
      errors.push("Teammates data format is invalid.");
    }

    if (!validTracks.includes(track)) errors.push("Please select a valid hackathon track.");
    if (track === "Other" && !other_track) errors.push("Please specify your custom track since 'Other' was selected.");
    if (!project_summary || project_summary.length < 20) errors.push("Project summary is required (minimum 20 characters).");
    if (project_summary.length > 2000) errors.push("Project summary exceeds maximum limit of 2000 characters.");
    if (github_url && !/^https?:\/\//i.test(github_url)) errors.push("GitHub / Portfolio URL must start with http:// or https://");
    if (!["true", "1", "yes", "on"].includes(agreement)) errors.push("You must agree to the hackathon rules to register.");

    if (!(ppt_file instanceof File) || !ppt_file.name) {
      errors.push("Project presentation (.ppt or .pptx) file is required.");
    } else {
      const ext = ppt_file.name.slice(ppt_file.name.lastIndexOf(".")).toLowerCase();
      if (![".ppt", ".pptx"].includes(ext)) {
        errors.push(`Invalid file type '${ext}'. Only .ppt and .pptx formats are permitted.`);
      }
      if (ppt_file.size > 10 * 1024 * 1024) {
        errors.push("Presentation file exceeds maximum allowed limit of 10 MB.");
      }
    }

    if (errors.length > 0) {
      return jsonRes({ status: "error", message: "Validation failed", errors }, 400);
    }

    const regId = `MH26-${randomHex(6).toUpperCase()}`;
    const ext = ppt_file.name.slice(ppt_file.name.lastIndexOf(".")).toLowerCase();
    const savedFilename = `${regId}_${randomHex(8)}${ext}`;

    // 1. Upload presentation to Supabase Storage
    const { error: uploadErr } = await sb.storage
      .from("presentations")
      .upload(savedFilename, ppt_file, {
        contentType: ppt_file.type || "application/octet-stream",
        upsert: false
      });

    if (uploadErr) {
      return jsonRes({ status: "error", message: `Presentation upload failed: ${uploadErr.message}` }, 500);
    }

    // 2. Determine initial fee & status
    const parsedFee = parseFeeValue(ev ? ev.registration_fee : null);
    const isFree = parsedFee.fee === 0;
    const payment_status = isFree ? "PAID" : "PENDING";
    const registration_status = isFree ? "CONFIRMED" : "PAYMENT_PENDING";

    // 3. Insert registration record
    const { error: insertErr } = await sb.from("registrations").insert([{
      id: regId,
      primary_email,
      team_name,
      team_size,
      leader_name,
      leader_phone,
      college,
      city,
      teammates_json: JSON.stringify(teammates),
      track,
      other_track: other_track || null,
      project_summary,
      ppt_filename: savedFilename,
      ppt_original_name: ppt_file.name,
      ppt_filesize: ppt_file.size,
      github_url: github_url || null,
      agreement_accepted: true,
      payment_status,
      registration_status,
      amount_inr: parsedFee.fee,
      currency: "INR"
    }]);

    if (insertErr) {
      return jsonRes({ status: "error", message: `Database error saving registration: ${insertErr.message}` }, 500);
    }

    return jsonRes({
      status: "success",
      registration_id: regId,
      razorpay_ready: false,
      fee: parsedFee.fee
    }, 201);
  }

  async function handleGetRegistrationPublic(regId) {
    const { data, error } = await sb.rpc("get_registration_public", { p_id: regId });
    if (error || !data || data.length === 0) {
      return jsonRes({ status: "error", message: "Registration not found." }, 404);
    }
    return jsonRes({ status: "success", data: data[0] });
  }

  // ── Admin Endpoint Handlers ───────────────────────────────
  async function handleAdminLogin(options) {
    let body = {};
    try { body = JSON.parse((options && options.body) || "{}"); } catch {}
    const email = String(body.email || "").trim();
    const password = String(body.password || "");

    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error || !data || !data.user) {
      return jsonRes({ status: "error", message: (error && error.message) || "Invalid email or password." }, 401);
    }

    const admin = {
      email: data.user.email,
      full_name: (data.user.user_metadata && data.user.user_metadata.full_name) || data.user.email.split("@")[0]
    };
    await writeAuditLog(admin.email, "ADMIN_LOGIN", "Auth", "Signed in via Supabase Auth");
    return jsonRes({ status: "success", admin });
  }

  async function handleAdminOverview() {
    const auth = await requireAdmin();
    if (auth.errorRes) return auth.errorRes;

    const [regs, domRes] = await Promise.all([
      fetchAllRegistrations(),
      sb.from("domains").select("id", { count: "exact", head: true })
    ]);

    const total_registrations = regs.length;
    const confirmed_registrations = regs.filter(r => r.registration_status === "CONFIRMED").length;
    const successful_payments = regs.filter(r => ["PAID", "FREE"].includes(r.payment_status)).length;
    const pending_payments = regs.filter(r => r.payment_status === "PENDING").length;
    const total_participants = regs.reduce((sum, r) => sum + (Number(r.team_size) || 0), 0);

    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const recentWeekCount = regs.filter(r => new Date(r.created_at).getTime() >= weekAgo).length;

    const dateCounts = {};
    const trackCounts = {};
    regs.forEach(r => {
      const day = String(r.created_at || "").slice(0, 10);
      if (day) dateCounts[day] = (dateCounts[day] || 0) + 1;
      const tr = r.track || "Unassigned";
      trackCounts[tr] = (trackCounts[tr] || 0) + 1;
    });

    const activity_timeline = Object.keys(dateCounts)
      .sort()
      .slice(-14)
      .map(date => ({ date, count: dateCounts[date] }));

    const track_distribution = Object.entries(trackCounts)
      .map(([track, count]) => ({ track, count }))
      .sort((a, b) => b.count - a.count);

    return jsonRes({
      status: "success",
      metrics: {
        total_registrations,
        total_teams: total_registrations,
        confirmed_registrations,
        successful_payments,
        pending_payments,
        total_participants,
        registration_growth: `+${recentWeekCount}`,
        total_domains: domRes.count || 0
      },
      activity_timeline,
      track_distribution,
      recent_registrations: regs.slice(0, 8)
    });
  }

  async function handleAdminRegistrations(urlObj) {
    const auth = await requireAdmin();
    if (auth.errorRes) return auth.errorRes;

    const sp = urlObj.searchParams;
    const search = (sp.get("search") || "").trim().toLowerCase();
    const track = sp.get("track") || "";
    const payment = sp.get("payment_status") || "";
    const teamSize = sp.get("team_size") || "";
    const regStatus = sp.get("registration_status") || "";
    const page = Math.max(1, parseInt(sp.get("page") || "1", 10));
    const limit = Math.max(1, parseInt(sp.get("limit") || "25", 10));

    let rows = await fetchAllRegistrations();
    rows = rows.filter(r => {
      if (track && r.track !== track) return false;
      if (payment && r.payment_status !== payment) return false;
      if (teamSize && String(r.team_size) !== teamSize) return false;
      if (regStatus && r.registration_status !== regStatus) return false;
      if (search) {
        const hay = [r.id, r.team_name, r.leader_name, r.primary_email, r.college, r.city, r.leader_phone]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const total_count = rows.length;
    const total_pages = Math.max(1, Math.ceil(total_count / limit));
    const start = (page - 1) * limit;
    return jsonRes({
      status: "success",
      registrations: rows.slice(start, start + limit),
      total_count,
      page,
      total_pages
    });
  }

  async function handleUpdateRegistration(regId, options) {
    const auth = await requireAdmin();
    if (auth.errorRes) return auth.errorRes;

    let body = {};
    try { body = JSON.parse((options && options.body) || "{}"); } catch {}

    const updates = {
      team_name: body.team_name,
      team_size: Number(body.team_size),
      leader_name: body.leader_name,
      primary_email: body.primary_email,
      leader_phone: body.leader_phone,
      college: body.college,
      city: body.city || null,
      track: body.track,
      github_url: body.github_url || null,
      project_summary: body.project_summary,
      teammates_json: JSON.stringify(Array.isArray(body.teammates) ? body.teammates : [])
    };

    const { error } = await sb.from("registrations").update(updates).eq("id", regId);
    if (error) return jsonRes({ status: "error", message: error.message }, 400);

    await writeAuditLog(auth.admin.email, "UPDATE_REGISTRATION", "Registrations", `Updated team ${updates.team_name} (${regId})`);
    return jsonRes({ status: "success" });
  }

  async function handleReconcilePayment(regId, options) {
    const auth = await requireAdmin();
    if (auth.errorRes) return auth.errorRes;

    let body = {};
    try { body = JSON.parse((options && options.body) || "{}"); } catch {}
    const payment_status = String(body.payment_status || "PENDING").toUpperCase();
    const payment_id = String(body.payment_id || "").trim() || null;
    const reason = String(body.reason || "").trim();

    if (!reason) {
      return jsonRes({ status: "error", message: "Audit reason is required." }, 400);
    }

    const registration_status = ["PAID", "FREE"].includes(payment_status) ? "CONFIRMED" : "PAYMENT_PENDING";
    const { error } = await sb
      .from("registrations")
      .update({ payment_status, payment_id, registration_status })
      .eq("id", regId);

    if (error) return jsonRes({ status: "error", message: error.message }, 400);

    await writeAuditLog(auth.admin.email, "RECONCILE_PAYMENT", "Payments", `${regId} -> ${payment_status} (${reason})`);
    return jsonRes({ status: "success" });
  }

  async function handleAdminTeams() {
    const auth = await requireAdmin();
    if (auth.errorRes) return auth.errorRes;

    const regs = await fetchAllRegistrations();
    const nameCounts = {};
    const emailCounts = {};
    regs.forEach(r => {
      const n = String(r.team_name || "").trim().toLowerCase();
      const e = String(r.primary_email || "").trim().toLowerCase();
      if (n) nameCounts[n] = (nameCounts[n] || 0) + 1;
      if (e) emailCounts[e] = (emailCounts[e] || 0) + 1;
    });

    const teams = regs.map(r => ({
      ...r,
      is_incomplete: r.teammates.length < (Number(r.team_size) - 1),
      is_duplicate:
        (nameCounts[String(r.team_name || "").trim().toLowerCase()] || 0) > 1 ||
        (emailCounts[String(r.primary_email || "").trim().toLowerCase()] || 0) > 1
    }));

    return jsonRes({ status: "success", teams });
  }

  async function handleAdminPayments(urlObj) {
    const auth = await requireAdmin();
    if (auth.errorRes) return auth.errorRes;

    const search = (urlObj.searchParams.get("search") || "").trim().toLowerCase();
    const status = urlObj.searchParams.get("status") || "";

    let regs = await fetchAllRegistrations();
    regs = regs.filter(r => {
      if (status && r.payment_status !== status) return false;
      if (search) {
        const hay = [r.id, r.team_name, r.primary_email, r.payment_id, r.payment_order_id].join(" ").toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const paidRows = regs.filter(r => ["PAID", "FREE"].includes(r.payment_status));
    const total_volume_inr = paidRows.reduce((sum, r) => sum + (Number(r.amount_inr) || 0), 0);

    return jsonRes({
      status: "success",
      payments: regs,
      summary: {
        total_volume_inr,
        paid_count: paidRows.length,
        pending_count: regs.filter(r => r.payment_status === "PENDING").length
      }
    });
  }

  async function handleAdminParticipants(urlObj) {
    const auth = await requireAdmin();
    if (auth.errorRes) return auth.errorRes;

    const search = (urlObj.searchParams.get("search") || "").trim().toLowerCase();
    const regs = await fetchAllRegistrations();
    const participants = [];

    regs.forEach(r => {
      participants.push({
        name: r.leader_name,
        role: "Team Leader",
        email: r.primary_email,
        team_name: r.team_name,
        college: r.college,
        track: r.track,
        payment_status: r.payment_status
      });
      r.teammates.forEach((m, idx) => {
        participants.push({
          name: (m && m.name) || "",
          role: `Teammate #${idx + 1}`,
          email: (m && m.email) || "",
          team_name: r.team_name,
          college: r.college,
          track: r.track,
          payment_status: r.payment_status
        });
      });
    });

    const filtered = search
      ? participants.filter(p => [p.name, p.email, p.team_name, p.college, p.track].join(" ").toLowerCase().includes(search))
      : participants;

    return jsonRes({ status: "success", participants: filtered });
  }

  async function handleAdminAnalytics() {
    const auth = await requireAdmin();
    if (auth.errorRes) return auth.errorRes;

    const regs = await fetchAllRegistrations();
    const collegeMap = {};
    const sizeMap = {};

    regs.forEach(r => {
      const col = String(r.college || "Unknown").trim();
      collegeMap[col] = (collegeMap[col] || 0) + 1;
      const sz = Number(r.team_size) || 2;
      sizeMap[sz] = (sizeMap[sz] || 0) + 1;
    });

    const colleges = Object.entries(collegeMap)
      .map(([college, count]) => ({ college, count }))
      .sort((a, b) => b.count - a.count);

    const team_sizes = Object.entries(sizeMap)
      .map(([team_size, count]) => ({ team_size: Number(team_size), count }))
      .sort((a, b) => a.team_size - b.team_size);

    return jsonRes({ status: "success", colleges, team_sizes });
  }

  async function handleAdminAuditLogs() {
    const auth = await requireAdmin();
    if (auth.errorRes) return auth.errorRes;

    const { data, error } = await sb
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) return jsonRes({ status: "error", message: error.message }, 500);
    return jsonRes({ status: "success", logs: data || [] });
  }

  async function handleAdminEvent(method, options) {
    const auth = await requireAdmin();
    if (auth.errorRes) return auth.errorRes;

    if (method === "GET") {
      const { data, error } = await sb.from("event_settings").select("*").eq("id", 1).maybeSingle();
      if (error) return jsonRes({ status: "error", message: error.message }, 500);
      return jsonRes({ status: "success", event: data });
    }

    let body = {};
    try { body = JSON.parse((options && options.body) || "{}"); } catch {}
    const updates = {
      event_name: body.event_name,
      edition: body.edition,
      event_date: body.event_date,
      venue: body.venue,
      tagline: body.tagline,
      registration_fee: body.registration_fee,
      updated_at: new Date().toISOString()
    };

    const { error } = await sb.from("event_settings").update(updates).eq("id", 1);
    if (error) return jsonRes({ status: "error", message: error.message }, 400);

    await writeAuditLog(auth.admin.email, "UPDATE_EVENT", "CMS", "Updated event configuration parameters");
    return jsonRes({ status: "success" });
  }

  // ── Exports & Storage Downloads (Admin Dashboard) ─────────
  async function handleApiDownload(href) {
    const auth = await requireAdmin();
    if (auth.errorRes) {
      alert("Please sign in as an administrator first.");
      return;
    }

    // 1. Download PPT from Supabase Storage
    const pptMatch = href.match(/^\/api\/admin\/registrations\/([^/]+)\/download-ppt$/);
    if (pptMatch) {
      const regId = decodeURIComponent(pptMatch[1]);
      const { data: reg, error } = await sb
        .from("registrations")
        .select("ppt_filename, ppt_original_name, team_name")
        .eq("id", regId)
        .maybeSingle();

      if (error || !reg || !reg.ppt_filename) {
        alert("Presentation record not found.");
        return;
      }

      const { data: blob, error: dlErr } = await sb.storage
        .from("presentations")
        .download(reg.ppt_filename);

      if (dlErr || !blob) {
        alert(`Failed to download presentation: ${(dlErr && dlErr.message) || "File missing"}`);
        return;
      }

      await writeAuditLog(auth.admin.email, "DOWNLOAD_PPT", "Registrations", `Downloaded presentation for ${reg.team_name} (${regId})`);
      triggerBlobDownload(blob, reg.ppt_original_name || reg.ppt_filename);
      return;
    }

    const regs = await fetchAllRegistrations();
    const stamp = timestampSlug();

    if (href.startsWith("/api/admin/registrations/export-csv")) {
      const headers = ["Registration ID", "Team Name", "Team Size", "Leader Name", "Leader Email", "Leader Phone", "College", "City", "Track", "Other Track", "GitHub URL", "Payment Status", "Registration Status", "Amount (INR)", "Transaction ID", "Registered At"];
      const lines = [headers.map(csvEscape).join(",")];
      regs.forEach(r => {
        lines.push([
          r.id, r.team_name, r.team_size, r.leader_name, r.primary_email, r.leader_phone,
          r.college, r.city || "", r.track, r.other_track || "", r.github_url || "", r.payment_status,
          r.registration_status, r.amount_inr || 0, r.payment_id || "", r.created_at
        ].map(csvEscape).join(","));
      });
      await writeAuditLog(auth.admin.email, "EXPORT_CSV", "Reports", "Exported registrations CSV");
      triggerBlobDownload(new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }), `metroverse_registrations_${stamp}.csv`);
      return;
    }

    if (href.startsWith("/api/admin/export/participants-csv")) {
      const headers = ["Registration ID", "Team Name", "Participant Name", "Role", "Email", "Phone", "College", "Track", "Payment Status", "Registration Status", "Registered At"];
      const lines = [headers.map(csvEscape).join(",")];
      regs.forEach(r => {
        lines.push([r.id, r.team_name, r.leader_name, "Team Leader", r.primary_email, r.leader_phone, r.college, r.track, r.payment_status, r.registration_status, r.created_at].map(csvEscape).join(","));
        r.teammates.forEach((tm, idx) => {
          lines.push([r.id, r.team_name, tm.name || "", `Teammate #${idx + 1}`, tm.email || "", "-", r.college, r.track, r.payment_status, r.registration_status, r.created_at].map(csvEscape).join(","));
        });
      });
      await writeAuditLog(auth.admin.email, "EXPORT_PARTICIPANTS", "Reports", "Exported participants CSV");
      triggerBlobDownload(new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }), `metroverse_participants_${stamp}.csv`);
      return;
    }

    if (href.startsWith("/api/admin/export/payments-csv")) {
      const headers = ["Registration ID", "Team Name", "Leader Name", "Leader Email", "Amount (INR)", "Currency", "Payment Status", "Transaction / Payment ID", "Gateway Order ID", "Registration Status", "Timestamp"];
      const lines = [headers.map(csvEscape).join(",")];
      regs.forEach(r => {
        lines.push([r.id, r.team_name, r.leader_name, r.primary_email, r.amount_inr || 0, r.currency || "INR", r.payment_status, r.payment_id || "", r.payment_order_id || "", r.registration_status, r.created_at].map(csvEscape).join(","));
      });
      await writeAuditLog(auth.admin.email, "EXPORT_PAYMENTS", "Reports", "Exported payments ledger CSV");
      triggerBlobDownload(new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }), `metroverse_payments_ledger_${stamp}.csv`);
      return;
    }

    if (href.startsWith("/api/admin/export/excel")) {
      const cols = ["Registration ID", "Team Name", "Team Size", "Leader Name", "Leader Email", "Leader Phone", "College", "City", "Track", "Payment Status", "Registration Status", "Transaction Ref", "Registered At"];
      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<?mso-application progid="Excel.Sheet"?>',
        '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
        ' <Styles><Style ss:ID="Header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#260B68" ss:Pattern="Solid"/></Style></Styles>',
        ' <Worksheet ss:Name="Registrations"><Table>',
        `  <Row ss:StyleID="Header">${cols.map(c => `<Cell><Data ss:Type="String">${xmlEscape(c)}</Data></Cell>`).join("")}</Row>`
      ];
      regs.forEach(r => {
        xml.push(
          "  <Row>" +
          [
            `<Cell><Data ss:Type="String">${xmlEscape(r.id)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.team_name)}</Data></Cell>`,
            `<Cell><Data ss:Type="Number">${Number(r.team_size) || 0}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.leader_name)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.primary_email)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.leader_phone)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.college)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.city)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.track)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.payment_status)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.registration_status)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.payment_id)}</Data></Cell>`,
            `<Cell><Data ss:Type="String">${xmlEscape(r.created_at)}</Data></Cell>`
          ].join("") +
          "</Row>"
        );
      });
      xml.push(" </Table></Worksheet></Workbook>");
      await writeAuditLog(auth.admin.email, "EXPORT_EXCEL", "Reports", "Exported registrations Excel XML");
      triggerBlobDownload(new Blob([xml.join("\n")], { type: "application/vnd.ms-excel;charset=utf-8" }), `metroverse_registrations_${stamp}.xls`);
    }
  }

  // ── Central API Fetch Router ──────────────────────────────
  async function routeApiRequest(rawUrl, options = {}) {
    const cleanPath = rawUrl.replace(/^http:\/\/localhost:5000/, "");
    const urlObj = new URL(cleanPath, window.location.origin);
    const path = urlObj.pathname;
    const method = String((options && options.method) || "GET").toUpperCase();

    try {
      if (path === "/api/public/content" && method === "GET") return await handlePublicContent();
      if (path === "/api/public/stats" && method === "GET") return await handlePublicStats();
      if (path === "/api/config" && method === "GET") return await handlePublicConfig();
      if (path === "/api/register" && method === "POST") return await handleSubmitRegistration(options);

      const regPubMatch = path.match(/^\/api\/registration\/([^/]+)$/);
      if (regPubMatch && method === "GET") return await handleGetRegistrationPublic(decodeURIComponent(regPubMatch[1]));

      if (path === "/api/admin/login" && method === "POST") return await handleAdminLogin(options);
      if (path === "/api/admin/logout" && method === "POST") {
        await sb.auth.signOut();
        return jsonRes({ status: "success" });
      }
      if (path === "/api/admin/me" && method === "GET") {
        const auth = await requireAdmin();
        return auth.errorRes ? auth.errorRes : jsonRes({ status: "success", admin: auth.admin });
      }
      if (path === "/api/admin/overview" && method === "GET") return await handleAdminOverview();
      if (path === "/api/admin/registrations" && method === "GET") return await handleAdminRegistrations(urlObj);

      const regUpdateMatch = path.match(/^\/api\/admin\/registrations\/([^/]+)$/);
      if (regUpdateMatch && method === "PUT") return await handleUpdateRegistration(decodeURIComponent(regUpdateMatch[1]), options);

      const reconcileMatch = path.match(/^\/api\/admin\/registrations\/([^/]+)\/reconcile-payment$/);
      if (reconcileMatch && method === "POST") return await handleReconcilePayment(decodeURIComponent(reconcileMatch[1]), options);

      if (path === "/api/admin/teams" && method === "GET") return await handleAdminTeams();
      if (path === "/api/admin/payments" && method === "GET") return await handleAdminPayments(urlObj);
      if (path === "/api/admin/participants" && method === "GET") return await handleAdminParticipants(urlObj);
      if (path === "/api/admin/analytics" && method === "GET") return await handleAdminAnalytics();
      if (path === "/api/admin/audit-logs" && method === "GET") return await handleAdminAuditLogs();
      if (path === "/api/admin/event" && (method === "GET" || method === "PUT")) return await handleAdminEvent(method, options);

      return jsonRes({ status: "error", message: `Unsupported endpoint: ${method} ${path}` }, 404);
    } catch (err) {
      console.error("Supabase API router error:", err);
      return jsonRes({ status: "error", message: err.message || "Unexpected database error." }, 500);
    }
  }

  // Intercept /api/* fetch calls across all static pages
  const nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, options) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (url.startsWith("/api/") || url.startsWith("http://localhost:5000/api/")) {
      return routeApiRequest(url, options);
    }
    return nativeFetch(input, options);
  };

  window.MindHackSupabase = {
    client: sb,
    url: SUPABASE_URL,
    handleApiDownload
  };
})();
