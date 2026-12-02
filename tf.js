/**
 * MindHack 2.0 — TECHFEST interaction layer (classic script, no deps)
 * One shared rAF loop drives: Lenis smooth scroll · seamless auto-drifting
 * marquee (idle motion + scroll boost) · per-character reveal · sticky stack.
 * All layout is measured once (and on resize) — the per-frame work only
 * reads scrollY and writes transforms/opacity (compositor-friendly).
 */
(function () {
  "use strict";

  const root = document.documentElement;
  root.classList.add("tf-js");

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(pointer: fine)").matches;
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const docTop = (el) => el.getBoundingClientRect().top + window.scrollY;

  /* ── Smooth scroll ─────────────────────────────────────────── */
  let lenis = null;
  if (!reduceMotion && typeof window.Lenis === "function") {
    lenis = new window.Lenis({ lerp: 0.11, smoothWheel: true, anchors: false, autoRaf: false });
  }

  function scrollToHash(hash) {
    const el = hash && hash.length > 1 ? document.getElementById(hash.slice(1)) : null;
    if (!el) return false;
    if (lenis) lenis.scrollTo(el, { offset: -20, duration: 1.1 });
    else el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    return true;
  }

  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (a && scrollToHash(a.getAttribute("href"))) e.preventDefault();
  });

  /* ── Elements ──────────────────────────────────────────────── */
  const nav = document.querySelector(".tf-nav");
  const stack = document.querySelector("[data-stack]");
  const stackCards = stack ? $$(".tf-stack-item > .tf-card", stack) : [];

  // Marquee: duplicate each row's content once so it can loop seamlessly
  const marquee = $$("[data-marquee]").map((row) => {
    row.innerHTML += row.innerHTML;
    return { row, dir: row.dataset.marquee === "left" ? -1 : 1, unit: 0 };
  });
  const marqueeSection = marquee.length ? marquee[0].row.closest("section") : null;
  let marqueeVisible = false;

  // Per-character reveal: split once (words stay intact for natural wrapping)
  const reveals = $$("[data-reveal-text]").map((el) => {
    const text = el.textContent.trim().replace(/\s+/g, " ");
    el.setAttribute("aria-label", text);
    el.textContent = "";
    const chars = [];
    const frag = document.createDocumentFragment();
    text.split(" ").forEach((word, wi, arr) => {
      const w = document.createElement("span");
      w.style.display = "inline-block";
      w.setAttribute("aria-hidden", "true");
      for (const c of word) {
        const s = document.createElement("span");
        s.className = "tf-ch";
        s.textContent = c;
        w.appendChild(s);
        chars.push(s);
      }
      frag.appendChild(w);
      if (wi < arr.length - 1) frag.appendChild(document.createTextNode(" "));
    });
    el.appendChild(frag);
    return { el, chars, lit: 0, top: 0, height: 0 };
  });

  /* ── Fit giant hero titles to their container at ANY screen width ── */
  const fitEls = $$(".tf-hero-title, .tf-hero-sub, .tf-heading--xl, .tf-card-title");
  function fitTitles() {
    for (const el of fitEls) {
      el.style.fontSize = "";
      const par = el.parentElement, cs = getComputedStyle(par);
      const avail = par.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const need = el.scrollWidth;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (!avail || !need) continue;
      if (need > avail) {
        el.style.fontSize = `${Math.floor(size * (avail / need) * 0.98)}px`;
      }
    }
  }

  /* ── Layout cache (re-measured only on resize / load / font swap) ── */
  const M = { vh: window.innerHeight, stackOn: false, stackBottom: 0, cardTops: [] };

  function measure() {
    fitTitles();
    M.vh = window.innerHeight;
    marquee.forEach((m) => { m.unit = m.row.scrollWidth / 2; });
    reveals.forEach((r) => { r.top = docTop(r.el); r.height = r.el.offsetHeight; });
    M.stackOn = stackCards.length > 1 && window.innerWidth > 760 && !reduceMotion;
    if (stack) {
      const saved = stackCards.map((c) => c.style.transform);
      stackCards.forEach((c) => { c.style.transform = ""; });
      M.cardTops = stackCards.map((c) => docTop(c.parentElement));
      M.stackBottom = docTop(stack) + stack.offsetHeight;
      stackCards.forEach((c, i) => { c.style.transform = saved[i]; });
      if (!M.stackOn) stackCards.forEach((c) => { c.style.transform = ""; c.style.removeProperty("--dim"); });
    }
    lastY = -1;
  }

  /* ── Per-frame work ────────────────────────────────────────── */
  let lastY = -1;
  let drift = 0;

  function onScroll(y) {
    if (nav) nav.classList.toggle("is-scrolled", y > 24);

    for (const r of reveals) {
      const start = M.vh * 0.8, end = M.vh * 0.2;
      const rel = r.top - y;
      const p = reduceMotion ? 1 : clamp((start - rel) / (start - end + r.height * 0.5), 0, 1);
      const lit = Math.round(p * r.chars.length);
      if (lit === r.lit) continue;
      const lo = Math.min(lit, r.lit), hi = Math.max(lit, r.lit);
      for (let i = lo; i < hi; i++) r.chars[i].classList.toggle("is-lit", i < lit);
      r.lit = lit;
    }

    if (M.stackOn) {
      const n = stackCards.length;
      stackCards.forEach((card, i) => {
        const target = 1 - (n - 1 - i) * 0.04;
        const itemTop = M.cardTops[i] - y;
        const span = Math.max(1, M.stackBottom - M.vh - M.cardTops[i] + M.vh * 0.15);
        const p = clamp(-itemTop / span + 0.15, 0, 1);
        card.style.transform = `scale(${(1 - p * (1 - target)).toFixed(4)})`;
        if (i < n - 1) card.style.setProperty("--dim", (p * 0.35).toFixed(3));
      });
    }
  }

  function tickMarquee(y, dt) {
    if (!marqueeVisible || reduceMotion) return;
    drift += dt * 55;                                    // px/s idle drift — always alive
    const offset = drift + y * 0.35;                     // scrolling speeds it up
    for (const m of marquee) {
      if (!m.unit) continue;
      const o = offset % m.unit;
      const x = m.dir < 0 ? -o : o - m.unit;
      m.row.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
    }
  }

  let lastT = 0;
  function frame(t) {
    const dt = lastT ? Math.min(t - lastT, 50) / 1000 : 0.016;
    lastT = t;
    if (lenis) lenis.raf(t);
    const y = lenis ? lenis.animatedScroll : window.scrollY;
    if (y !== lastY) { onScroll(y); lastY = y; }
    tickMarquee(y, dt);
    requestAnimationFrame(frame);
  }

  /* ── Wiring ────────────────────────────────────────────────── */
  measure();
  onScroll(window.scrollY);
  requestAnimationFrame(frame);

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { measure(); lenis && lenis.resize(); }, 120);
  }, { passive: true });
  window.addEventListener("load", measure, { once: true });
  if (document.fonts) {
    if (document.fonts.ready) document.fonts.ready.then(measure);
    // fonts are loaded non-blocking: refit titles each time one arrives
    if (typeof document.fonts.addEventListener === "function") document.fonts.addEventListener("loadingdone", () => requestAnimationFrame(measure));
  }
  if ("ResizeObserver" in window) {
    let roTimer = null;
    new ResizeObserver(() => { clearTimeout(roTimer); roTimer = setTimeout(measure, 150); }).observe(document.body);
  }

  if (marqueeSection && "IntersectionObserver" in window) {
    new IntersectionObserver(([en]) => { marqueeVisible = en.isIntersecting; }, { rootMargin: "100px" }).observe(marqueeSection);
  } else {
    marqueeVisible = true;
  }

  /* ── Fade-ins (once) ───────────────────────────────────────── */
  const fades = $$("[data-fade]");
  fades.forEach((el) => {
    const d = el.dataset;
    if (d.delay) el.style.setProperty("--fdelay", d.delay + "s");
    if (d.x) el.style.setProperty("--fx", d.x + "px");
    if (d.y) el.style.setProperty("--fy", d.y + "px");
    if (d.dur) el.style.setProperty("--fd", d.dur + "s");
  });
  if ("IntersectionObserver" in window && !reduceMotion) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); }
      });
    }, { rootMargin: "50px 0px" });
    fades.forEach((el) => io.observe(el));
  } else {
    fades.forEach((el) => el.classList.add("is-in"));
  }

  /* ── Magnetic hover (rAF-batched, no layout reads per move) ── */
  if (finePointer && !reduceMotion) {
    const magnets = $$("[data-magnet]").map((el) => ({
      el, pad: parseFloat(el.dataset.magnet) || 120, strength: parseFloat(el.dataset.strength) || 3, active: false,
    }));
    let px = 0, py = 0, queued = false;
    const apply = () => {
      queued = false;
      for (const m of magnets) {
        const r = m.el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > M.vh) continue;
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const inside = Math.abs(px - cx) < r.width / 2 + m.pad && Math.abs(py - cy) < r.height / 2 + m.pad;
        if (inside) {
          if (!m.active) { m.el.style.transition = "transform 0.3s ease-out"; m.active = true; }
          m.el.style.transform = `translate3d(${((px - cx) / m.strength).toFixed(1)}px, ${((py - cy) / m.strength).toFixed(1)}px, 0)`;
        } else if (m.active) {
          m.active = false;
          m.el.style.transition = "transform 0.6s ease-in-out";
          m.el.style.transform = "translate3d(0,0,0)";
        }
      }
    };
    window.addEventListener("pointermove", (e) => {
      px = e.clientX; py = e.clientY;
      if (!queued) { queued = true; requestAnimationFrame(apply); }
    }, { passive: true });
  }

  /* ── Whole-card navigation (buttons inside keep their own links) ── */
  $$("[data-href]").forEach((card) => {
    const go = () => { window.location.href = card.dataset.href; };
    card.addEventListener("click", (e) => { if (!e.target.closest("a, button")) go(); });
    card.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && e.target === card) { e.preventDefault(); go(); }
    });
  });

  /* ── Config hydration ──────────────────────────────────────── */
  const CFG = window.MINDHACK_CONFIG;
  if (CFG) $$("[data-cfg='date']").forEach((el) => { el.textContent = CFG.dates.displayStart; });
  $$("[data-year]").forEach((el) => { el.textContent = new Date().getFullYear(); });

  /* ── Boarding-pass countdown (event date from config.js) ─── */
  const cd = document.querySelector("[data-countdown]");
  if (cd) {
    const target = Date.parse((CFG && CFG.dates && (CFG.dates.targetDate || CFG.dates.startDate)) || "");
    const out = {};
    ["d", "h", "m", "s"].forEach((k) => { out[k] = cd.querySelector(`[data-cd="${k}"]`); });
    const pad = (n, w = 2) => String(Math.max(0, n)).padStart(w, "0");
    const tick = () => {
      const left = target - Date.now();
      if (!Number.isFinite(left)) { cd.hidden = true; return false; }
      if (left <= 0) {
        cd.querySelector(".tf-ticket-count-label").textContent = "Now boarding";
        ["d", "h", "m", "s"].forEach((k) => { out[k].textContent = "00"; });
        return false;
      }
      const s = Math.floor(left / 1000);
      out.d.textContent = pad(Math.floor(s / 86400), 3);
      out.h.textContent = pad(Math.floor((s % 86400) / 3600));
      out.m.textContent = pad(Math.floor((s % 3600) / 60));
      out.s.textContent = pad(s % 60);
      return true;
    };
    if (tick()) {
      let timer = setInterval(() => { if (!tick()) clearInterval(timer); }, 1000);
      document.addEventListener("visibilitychange", () => {
        clearInterval(timer);
        if (!document.hidden && tick()) timer = setInterval(() => { if (!tick()) clearInterval(timer); }, 1000);
      });
    }
  }

  /* ── Boarding-pass tilt toward the pointer (desktop only) ── */
  if (finePointer && !reduceMotion) {
    $$("[data-tilt]").forEach((el) => {
      let raf = 0, ev = null;
      const apply = () => {
        raf = 0;
        const r = el.getBoundingClientRect();
        const x = (ev.clientX - r.left) / r.width - 0.5;
        const y = (ev.clientY - r.top) / r.height - 0.5;
        el.style.setProperty("--ry", `${(x * 10).toFixed(2)}deg`);
        el.style.setProperty("--rx", `${(-y * 8).toFixed(2)}deg`);
      };
      el.addEventListener("pointermove", (e) => { ev = e; if (!raf) raf = requestAnimationFrame(apply); }, { passive: true });
      el.addEventListener("pointerleave", () => { el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); });
    });
  }

  if (location.hash) window.addEventListener("load", () => setTimeout(() => scrollToHash(location.hash), 120));

  window.TF = { lenis, scrollToHash, refresh: measure };
})();
