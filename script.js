/**
 * ============================================================
 *  MindHack 2.0 — Main Script
 *  Reads from window.MINDHACK_CONFIG (config.js).
 * ============================================================
 */

(function () {
  "use strict";

  const CFG = window.MINDHACK_CONFIG;

  /* ── Helpers ──────────────────────────────────────────────── */
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];
  const esc = (str) => String(str).replace(/</g, "&lt;").replace(/>/g, "&gt;");

  /* ══════════════════════════════════════════════════════════
     LENIS SMOOTH SCROLL & HIGH-REFRESH-RATE ENGINE
     - Optimised for 60Hz, 120Hz, 144Hz, and 240Hz displays
     - Frame-rate-independent exponential damping + dt clamping
     - Zero per-frame layout/reflow reads inside scroll tick
     - GPU-composited timeline progress & synced ScrollSpy
  ══════════════════════════════════════════════════════════ */
  const REFRESH_TIERS = [60, 120, 144, 240];
  const FRAME_WINDOW_SIZE = 24;
  const frameDeltas = new Float64Array(FRAME_WINDOW_SIZE);
  const sortedDeltas = new Float64Array(FRAME_WINDOW_SIZE);

  let frameIdx = 0;
  let frameCount = 0;
  let sampleCounter = 0;
  let detectedHz = 60;
  let detectedFrameMs = 1000 / 60;

  let lenisInstance = null;
  let rafLoopId = null;
  let lastRawRafTime = 0;
  let lenisVirtualClock = 0;
  let metricsRefreshTimer = null;

  const metricsCache = {
    navHeight: 72,
    navOffset: 132,
    windowHeight: typeof window !== "undefined" ? window.innerHeight : 900,
    docHeight: 0,
    sections: [],
    timeline: {
      container: null,
      rail: null,
      progressBar: null,
      firstDotDocY: 0,
      lastDotDocY: 0,
      totalTrackHeight: 0,
      railTop: -1,
      railHeight: -1,
      items: [],
    },
    nav: {
      navbar: null,
      vnavBtns: [],
      vnavByTarget: new Map(),
      topNavLinks: [],
      backToTopBtn: null,
      ensureButtonInView: null,
    },
    ui: {
      isScrolled: null,
      isBackToTop: null,
      currentId: null,
      activeNavTarget: null,
      lastProgress: -1,
    },
  };

  function recordFrameInterval(rawDt) {
    // Filter genuine display vsync intervals (~2.5ms = 400Hz max up to ~25ms = 40Hz)
    if (rawDt < 2.5 || rawDt > 25) return;

    frameDeltas[frameIdx] = rawDt;
    frameIdx = (frameIdx + 1) % FRAME_WINDOW_SIZE;
    if (frameCount < FRAME_WINDOW_SIZE) frameCount++;
    sampleCounter++;

    // Classify display refresh tier periodically with zero heap allocation
    if (frameCount >= 6 && (sampleCounter % 8 === 0 || frameCount === 6)) {
      for (let i = 0; i < frameCount; i++) {
        sortedDeltas[i] = frameDeltas[i];
      }
      // In-place insertion sort over <= 24 floats
      for (let i = 1; i < frameCount; i++) {
        const key = sortedDeltas[i];
        let j = i - 1;
        while (j >= 0 && sortedDeltas[j] > key) {
          sortedDeltas[j + 1] = sortedDeltas[j];
          j--;
        }
        sortedDeltas[j + 1] = key;
      }

      const medianDt = sortedDeltas[frameCount >> 1];
      const instantHz = 1000 / medianDt;

      let nextTier = 60;
      if (instantHz >= 186) nextTier = 240;
      else if (instantHz >= 132) nextTier = 144;
      else if (instantHz >= 90) nextTier = 120;

      detectedFrameMs = medianDt;
      if (nextTier !== detectedHz) {
        detectedHz = nextTier;
        document.documentElement.dataset.refreshRate = String(nextTier);
      }
    }
  }

  function startLenisRafLoop() {
    if (rafLoopId !== null) return;
    lastRawRafTime = 0;

    function rafTick(now) {
      if (document.hidden) {
        rafLoopId = null;
        lastRawRafTime = 0;
        return;
      }

      if (lastRawRafTime === 0) {
        lastRawRafTime = now;
        lenisVirtualClock = now;
        lenisInstance?.raf(lenisVirtualClock);
        rafLoopId = requestAnimationFrame(rafTick);
        return;
      }

      const rawDt = now - lastRawRafTime;
      lastRawRafTime = now;

      // Guard duplicate sub-ms callbacks while allowing full 240Hz (~4.17ms) resolution
      if (rawDt >= 0.5) {
        recordFrameInterval(rawDt);
        // Clamp spikes (>40ms) so waking from stalls/GC never teleports smooth inertia
        const clampedDt = rawDt > 40 ? 40 : rawDt;
        lenisVirtualClock += clampedDt;
        lenisInstance?.raf(lenisVirtualClock);
      }

      rafLoopId = requestAnimationFrame(rafTick);
    }

    rafLoopId = requestAnimationFrame(rafTick);
  }

  function stopLenisRafLoop() {
    if (rafLoopId !== null) {
      cancelAnimationFrame(rafLoopId);
      rafLoopId = null;
    }
    lastRawRafTime = 0;
  }

  function measureScrollMetrics() {
    const domScrollY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
    const activeScrollY = lenisInstance ? lenisInstance.scroll : domScrollY;
    const navbarEl = metricsCache.nav.navbar || $("#navbar");
    const rawNavHeight = getComputedStyle(document.documentElement).getPropertyValue("--nav-height").trim();
    const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const cssNavHeight = rawNavHeight.endsWith("rem")
      ? parseFloat(rawNavHeight) * rootFontSize
      : parseFloat(rawNavHeight);
    const navHeight = (navbarEl ? navbarEl.getBoundingClientRect().height : 0) || cssNavHeight || 72;

    metricsCache.navHeight = navHeight;
    metricsCache.navOffset = navHeight + 60;
    metricsCache.windowHeight = window.innerHeight;
    metricsCache.docHeight = document.documentElement.scrollHeight;

    metricsCache.sections = $$("section[id], footer[id]").map((sec) => ({
      id: sec.getAttribute("id"),
      el: sec,
      triggerTop: sec.getBoundingClientRect().top + domScrollY - metricsCache.navOffset,
    }));

    const container = $(".timeline-container");
    const list = $("#timeline-list");
    const trackRail = $(".timeline-track-rail");
    const progressBar = $("#timeline-progress-bar");

    if (container && list && progressBar) {
      const items = list.querySelectorAll(".timeline-item");
      const tl = metricsCache.timeline;
      tl.container = container;
      tl.rail = trackRail;
      tl.progressBar = progressBar;

      if (items.length) {
        const containerRect = container.getBoundingClientRect();
        const firstRect = items[0].getBoundingClientRect();
        const lastRect = items[items.length - 1].getBoundingClientRect();

        // Dot center Y = item top + 24px dot top offset + 8px radius = +32px
        const DOT_CENTER_OFFSET = 32;
        const firstDotDocY = firstRect.top + domScrollY + DOT_CENTER_OFFSET;
        const lastDotDocY = lastRect.top + domScrollY + DOT_CENTER_OFFSET;
        const firstDotOffset = firstDotDocY - (containerRect.top + domScrollY);
        const totalTrackHeight = Math.max(0, lastDotDocY - firstDotDocY);

        tl.firstDotDocY = firstDotDocY;
        tl.lastDotDocY = lastDotDocY;
        tl.totalTrackHeight = totalTrackHeight;

        if (trackRail) {
          if (Math.abs(firstDotOffset - tl.railTop) > 0.25) {
            tl.railTop = firstDotOffset;
            trackRail.style.top = `${firstDotOffset}px`;
          }
          if (Math.abs(totalTrackHeight - tl.railHeight) > 0.25) {
            tl.railHeight = totalTrackHeight;
            trackRail.style.height = `${totalTrackHeight}px`;
          }
        }

        const cachedItems = new Array(items.length);
        for (let i = 0; i < items.length; i++) {
          const itemEl = items[i];
          const dotDocY = itemEl.getBoundingClientRect().top + domScrollY + DOT_CENTER_OFFSET;
          cachedItems[i] = {
            el: itemEl,
            dotDocY,
            active: itemEl.classList.contains("active"),
          };
        }
        tl.items = cachedItems;
      } else {
        tl.items = [];
      }
    }

    syncScrollUI(activeScrollY);
  }

  function scheduleMetricsRefresh(immediate = false) {
    if (immediate) {
      measureScrollMetrics();
      lenisInstance?.resize();
      return;
    }
    if (metricsRefreshTimer) clearTimeout(metricsRefreshTimer);
    metricsRefreshTimer = setTimeout(() => {
      metricsRefreshTimer = null;
      measureScrollMetrics();
      lenisInstance?.resize();
    }, 60);
  }

  function syncScrollUI(scrollPos) {
    const scroll = typeof scrollPos === "number" ? scrollPos : (window.scrollY || 0);
    const { nav, timeline, ui } = metricsCache;

    // 1. Navbar scrolled glass state
    if (nav.navbar) {
      const shouldScrolled = scroll > 20;
      if (shouldScrolled !== ui.isScrolled) {
        ui.isScrolled = shouldScrolled;
        nav.navbar.classList.toggle("scrolled", shouldScrolled);
      }
    }

    // 2. Back-to-top button visibility
    if (nav.backToTopBtn) {
      const shouldVisible = scroll > 400;
      if (shouldVisible !== ui.isBackToTop) {
        ui.isBackToTop = shouldVisible;
        nav.backToTopBtn.classList.toggle("visible", shouldVisible);
      }
    }

    // 3. Timeline GPU-composited scaleY progress & sequential milestone activation
    if (timeline.progressBar && timeline.items.length) {
      const triggerDocY = scroll + metricsCache.windowHeight * 0.62;
      let progress = 0;

      if (triggerDocY <= timeline.firstDotDocY) {
        progress = 0;
      } else if (triggerDocY >= timeline.lastDotDocY) {
        progress = timeline.totalTrackHeight > 0 ? 1 : 0;
      } else if (timeline.totalTrackHeight > 0) {
        progress = (triggerDocY - timeline.firstDotDocY) / timeline.totalTrackHeight;
      }
      if (progress < 0) progress = 0;
      else if (progress > 1) progress = 1;

      if (Math.abs(progress - ui.lastProgress) > 0.0002) {
        ui.lastProgress = progress;
        timeline.progressBar.style.transform = `scaleY(${progress.toFixed(5)})`;
        timeline.progressBar.style.opacity = progress <= 0.0002 ? "0" : "1";
      }

      for (let i = 0; i < timeline.items.length; i++) {
        const entry = timeline.items[i];
        const isActive = entry.dotDocY <= triggerDocY;
        if (isActive !== entry.active) {
          entry.active = isActive;
          entry.el.classList.toggle("active", isActive);
        }
      }
    }

    // 4. ScrollSpy section detection (no DOM reads)
    if (metricsCache.sections.length) {
      let currentId = "hero";
      if (scroll + metricsCache.windowHeight >= metricsCache.docHeight - 90) {
        currentId = "contact";
      } else {
        for (let i = 0; i < metricsCache.sections.length; i++) {
          if (scroll >= metricsCache.sections[i].triggerTop) {
            currentId = metricsCache.sections[i].id;
          }
        }
      }

      let activeNavTarget = currentId;
      if (currentId === "countdown") activeNavTarget = "hero";
      if (currentId === "how-to" || currentId === "rules") activeNavTarget = "timeline";

      if (activeNavTarget !== ui.activeNavTarget) {
        ui.activeNavTarget = activeNavTarget;
        let activeBtn = null;
        for (let i = 0; i < nav.vnavBtns.length; i++) {
          const btn = nav.vnavBtns[i];
          const isMatch = btn.getAttribute("data-target") === activeNavTarget;
          btn.classList.toggle("active", isMatch);
          if (isMatch) {
            btn.setAttribute("aria-current", "true");
            activeBtn = btn;
          } else {
            btn.removeAttribute("aria-current");
          }
        }
        if (activeBtn && nav.ensureButtonInView) {
          nav.ensureButtonInView(activeBtn);
        }
      }

      if (currentId !== ui.currentId) {
        ui.currentId = currentId;
        for (let i = 0; i < nav.topNavLinks.length; i++) {
          const link = nav.topNavLinks[i];
          const hrefId = link.getAttribute("href")?.replace("#", "");
          link.classList.toggle("active", hrefId === currentId);
        }
      }
    }
  }

  function scrollToTarget(targetOrEl, opts = {}) {
    const navOffset = (metricsCache.navHeight || 72) + 8;
    const domScrollY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
    const currentScroll = lenisInstance ? lenisInstance.scroll : domScrollY;
    let targetY = 0;

    if (typeof targetOrEl === "number") {
      targetY = targetOrEl;
    } else if (typeof targetOrEl === "string") {
      if (targetOrEl === "#" || targetOrEl === "#hero" || targetOrEl === "hero") {
        targetY = 0;
      } else {
        const id = targetOrEl.startsWith("#") ? targetOrEl.slice(1) : targetOrEl;
        const el = document.getElementById(id);
        if (!el) return;
        targetY = Math.max(0, el.getBoundingClientRect().top + domScrollY - navOffset);
      }
    } else if (targetOrEl instanceof Element) {
      if (targetOrEl.id === "hero") {
        targetY = 0;
      } else {
        targetY = Math.max(0, targetOrEl.getBoundingClientRect().top + domScrollY - navOffset);
      }
    } else {
      return;
    }

    if (lenisInstance) {
      const maxLimit = lenisInstance.limit || Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const clampedY = Math.max(0, Math.min(targetY, maxLimit));
      const distance = Math.abs(clampedY - currentScroll);
      const duration = typeof opts.duration === "number"
        ? opts.duration
        : Math.max(0.45, Math.min(1.05, distance / 2600));

      lenisInstance.scrollTo(clampedY, {
        immediate: !!opts.immediate,
        duration,
        easing: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
        onComplete: opts.onComplete,
      });
    } else {
      window.scrollTo({
        top: targetY,
        behavior: opts.immediate ? "auto" : "smooth",
      });
    }
  }

  function initLenisScroll() {
    document.documentElement.dataset.refreshRate = String(detectedHz);

    if (typeof window.Lenis === "function") {
      lenisInstance = new window.Lenis({
        lerp: 0.095,
        smoothWheel: true,
        wheelMultiplier: 1,
        syncTouch: false,
        touchMultiplier: 1.5,
        autoResize: true,
        autoRaf: false,
        anchors: false,
        stopInertiaOnNavigate: true,
        respectReducedMotion: true,
        overscroll: true,
      });

      lenisInstance.on("scroll", ({ scroll }) => {
        syncScrollUI(scroll);
      });

      startLenisRafLoop();

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          stopLenisRafLoop();
        } else {
          startLenisRafLoop();
        }
      });
    } else {
      // Fallback native scroll listener if Lenis script failed to load
      let fallbackScheduled = false;
      window.addEventListener(
        "scroll",
        () => {
          if (!fallbackScheduled) {
            fallbackScheduled = true;
            requestAnimationFrame(() => {
              syncScrollUI(window.scrollY);
              fallbackScheduled = false;
            });
          }
        },
        { passive: true }
      );
    }

    window.addEventListener("resize", () => scheduleMetricsRefresh(), { passive: true });
    window.addEventListener("load", () => scheduleMetricsRefresh(true), { passive: true });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => scheduleMetricsRefresh(true));
    }

    if ("ResizeObserver" in window) {
      const ro = new ResizeObserver(() => scheduleMetricsRefresh());
      ro.observe(document.body);
    }

    window.MINDHACK_SCROLL = {
      get lenis() { return lenisInstance; },
      get refreshRate() { return detectedHz; },
      get frameTimeMs() { return Number(detectedFrameMs.toFixed(2)); },
      get metrics() {
        return {
          refreshRate: detectedHz,
          frameTimeMs: Number(detectedFrameMs.toFixed(2)),
          supportedRates: REFRESH_TIERS.slice(),
          hasLenis: !!lenisInstance,
          isScrolling: lenisInstance ? lenisInstance.isScrolling : false,
        };
      },
      scrollTo: scrollToTarget,
      refresh: () => scheduleMetricsRefresh(true),
    };
  }

  /* ── Wait for DOM ─────────────────────────────────────────── */
  document.addEventListener("DOMContentLoaded", () => {
    initMetroverseScene();
    initMetroTrailerSponsors();
    initLenisScroll();
    initNav();
    initHeroMeta();
    initCountdown();
    initEventStats();
    renderHighlights();
    initHighlightsModal();
    initHighlightsShowcase();
    renderDomains();
    renderTimeline();
    initMentorsFlipbook();
    renderPrizes();
    renderEligibility();
    renderRegistration();
    renderCommittee();
    renderFAQ();
    renderContactSocial();
    renderFooterSocial();
    initScrollReveal();
    initBackToTop();
    setFooterYear();
    scheduleMetricsRefresh(true);
    hydrateFromBackend();
  });

  /* ── Dynamic Live Hydration from Admin CMS ─────────────────── */
  async function hydrateFromBackend() {
    try {
      const apiBase = window.MindHackSupabase
        ? ""
        : ((window.location.protocol === "file:" || (window.location.port && window.location.port !== "5000"))
          ? "http://localhost:5000"
          : "");
      const res = await fetch(`${apiBase}/api/public/content`, { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.status !== "success") return;

      if (data.event) {
        if (data.event.event_name) CFG.event.name = data.event.event_name;
        if (data.event.edition) CFG.event.edition = data.event.edition;
        if (data.event.tagline) CFG.event.tagline = data.event.tagline;
        if (data.event.event_date) CFG.dates.displayStart = data.event.event_date;
        if (data.event.countdown_target) {
          CFG.dates.targetDate = data.event.countdown_target;
          initCountdown();
        }
        if (data.event.venue) CFG.venue.name = data.event.venue;
        if (data.event.city) CFG.venue.city = data.event.city;
        if (data.event.registration_fee) CFG.registration.fee = data.event.registration_fee;
        if (data.event.registration_deadline) CFG.dates.registrationDeadline = data.event.registration_deadline;
        if (data.event.footer_copyright) {
          const fc = $("#footer-copy");
          if (fc) fc.innerHTML = data.event.footer_copyright;
        }
        if (data.event.footer_disclaimer) {
          const fd = $(".footer-disclaimer");
          if (fd) fd.textContent = data.event.footer_disclaimer;
        }
      }

      if (data.domains && data.domains.length > 0) {
        CFG.domains = data.domains;
        renderDomains();
      }

      if (data.prizes && data.prizes.length > 0) {
        CFG.prizes = data.prizes;
        renderPrizes();
      }

      if (data.faqs && data.faqs.length > 0) {
        CFG.faqs = data.faqs.map(f => ({ q: f.question, a: f.answer }));
        renderFAQ();
      }

      if (data.contact) {
        if (data.contact.email) CFG.contact.email = data.contact.email;
        if (data.contact.phone) CFG.contact.phone = data.contact.phone;
        if (data.contact.twitter_url) CFG.contact.twitter = data.contact.twitter_url;
        if (data.contact.instagram_url) CFG.contact.instagram = data.contact.instagram_url;
        if (data.contact.linkedin_url) CFG.contact.linkedin = data.contact.linkedin_url;
        if (data.contact.discord_url) CFG.contact.discord = data.contact.discord_url;
        renderContactSocial();
        renderFooterSocial();
      }

      renderRegistration();
      scheduleMetricsRefresh(true);
    } catch (e) {
      // Graceful fallback to config.js when offline or in static mode
    }
  }

  /* ══════════════════════════════════════════════════════════
     INTELLIGENT FLOATING VERTICAL NAVIGATION DOCK
     - Zero black sidebar / Zero rectangular container
     - Dynamic mouse proximity detection (160px right-edge threshold)
     - 1.8s idle auto-fade to nearly transparent watermark
     - 5-item visible carousel window with gradient masks
     - Up & Down navigation arrows
     - 10 actual website sections (01. INTRO to 10. REGISTER)
     - Wheel scrolling on dock without hijacking main page scrolling
     - Touch interaction & mobile floating trigger
     - Keyboard navigation (Tab, Arrow keys, Enter)
     - Active section detection (ScrollSpy) with auto-centering
  ══════════════════════════════════════════════════════════ */
  function initNav() {
    const navbar   = $("#navbar");
    const dock     = $("#vertical-dock");
    const viewport = $("#vnav-viewport");
    const arrowUp  = $("#vnav-arrow-up");
    const arrowDown= $("#vnav-arrow-down");
    const mobileToggle = $("#vnav-mobile-toggle");
    const vnavBtns = $$(".vnav-btn");

    const ITEM_STEP = 56; // 46px circle + 10px gap
    const PROXIMITY_THRESHOLD = 160; // px from right viewport edge
    const FADE_DELAY_MS = 1800; // 1.8 seconds grace period before idle fade

    let hideTimeout = null;
    let isMouseOverDock = false;
    let isDockFocused = false;

    // ── Helper: Show Dock ─────────────────────────────────────
    function showDock() {
      if (!dock) return;
      dock.classList.add("dock-active");
      dock.classList.remove("idle");
      if (hideTimeout) {
        clearTimeout(hideTimeout);
        hideTimeout = null;
      }
    }

    // ── Helper: Schedule Dock Fade Out ───────────────────────
    function scheduleHideDock() {
      if (!dock || isMouseOverDock || isDockFocused) return;
      if (hideTimeout) clearTimeout(hideTimeout);
      hideTimeout = setTimeout(() => {
        if (!isMouseOverDock && !isDockFocused) {
          dock.classList.remove("dock-active");
          dock.classList.add("idle");
        }
      }, FADE_DELAY_MS);
    }

    // ── Mouse Proximity Detection ────────────────────────────
    window.addEventListener(
      "pointermove",
      (e) => {
        if (window.innerWidth <= 768) return; // Mobile handled via toggle
        const distFromRight = window.innerWidth - e.clientX;
        if (distFromRight <= PROXIMITY_THRESHOLD) {
          showDock();
        } else {
          scheduleHideDock();
        }
      },
      { passive: true }
    );

    // ── Mouse Enter / Leave on Dock ──────────────────────────
    dock?.addEventListener("mouseenter", () => {
      isMouseOverDock = true;
      showDock();
    });

    dock?.addEventListener("mouseleave", () => {
      isMouseOverDock = false;
      scheduleHideDock();
    });

    // ── Keyboard Focus / Blur on Dock ────────────────────────
    dock?.addEventListener("focusin", () => {
      isDockFocused = true;
      showDock();
    });

    dock?.addEventListener("focusout", () => {
      isDockFocused = false;
      scheduleHideDock();
    });

    // ── Mobile Toggle ────────────────────────────────────────
    mobileToggle?.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = dock?.classList.toggle("mobile-open");
      mobileToggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
      if (isOpen) {
        showDock();
        updateArrows();
      }
    });

    // Close mobile dock when tapping outside
    document.addEventListener("click", (e) => {
      if (window.innerWidth <= 768 && dock?.classList.contains("mobile-open")) {
        if (!dock.contains(e.target)) {
          dock.classList.remove("mobile-open");
          mobileToggle?.setAttribute("aria-expanded", "false");
        }
      }
    });

    // ── Arrow Controls & Viewport Scrolling ──────────────────
    function updateArrows() {
      if (!viewport || !arrowUp || !arrowDown) return;
      const maxScroll = viewport.scrollHeight - viewport.clientHeight;
      arrowUp.classList.toggle("hidden", viewport.scrollTop <= 4);
      arrowDown.classList.toggle("hidden", viewport.scrollTop >= maxScroll - 4);
    }

    viewport?.addEventListener("scroll", updateArrows, { passive: true });

    arrowUp?.addEventListener("click", () => {
      viewport?.scrollBy({ top: -ITEM_STEP, behavior: "smooth" });
    });

    arrowDown?.addEventListener("click", () => {
      viewport?.scrollBy({ top: ITEM_STEP, behavior: "smooth" });
    });

    // Initial arrow check
    setTimeout(updateArrows, 150);

    // ── Mouse Wheel on Dock (Without Hijacking Page Scroll) ──
    dock?.addEventListener(
      "wheel",
      (e) => {
        if (!viewport) return;
        e.preventDefault();
        e.stopPropagation();
        viewport.scrollBy({
          top: e.deltaY > 0 ? ITEM_STEP : -ITEM_STEP,
          behavior: "smooth"
        });
      },
      { passive: false }
    );

    // ── Keyboard Arrow Keys Navigation ───────────────────────
    dock?.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const btns = Array.from($$(".vnav-btn"));
        const currentIdx = btns.indexOf(document.activeElement);
        if (currentIdx !== -1) {
          const nextIdx = e.key === "ArrowDown"
            ? Math.min(btns.length - 1, currentIdx + 1)
            : Math.max(0, currentIdx - 1);
          btns[nextIdx].focus();
          ensureButtonInView(btns[nextIdx]);
        }
      }
    });

    // ── Ensure Active Button is Visible in 5-Item Viewport ────
    function ensureButtonInView(btn) {
      if (!btn || !viewport) return;
      const vRect = viewport.getBoundingClientRect();
      const bRect = btn.getBoundingClientRect();
      if (bRect.top < vRect.top + 8 || bRect.bottom > vRect.bottom - 8) {
        btn.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }

    // Register navigation elements with unified Lenis ScrollSpy pipeline
    metricsCache.nav.navbar = navbar;
    metricsCache.nav.vnavBtns = vnavBtns;
    metricsCache.nav.topNavLinks = $$(".nav-link");
    metricsCache.nav.ensureButtonInView = ensureButtonInView;

    // ── Button Click Handling (Lenis Smooth Scroll) ─────────
    vnavBtns.forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const targetId = btn.getAttribute("data-target");

        if (targetId === "hero") {
          scrollToTarget(0);
        } else if (targetId) {
          scrollToTarget(targetId);
        }

        // On mobile, close dock after selection
        if (window.innerWidth <= 768 && dock?.classList.contains("mobile-open")) {
          dock.classList.remove("mobile-open");
          mobileToggle?.setAttribute("aria-expanded", "false");
        }
      });
    });

    // ── Unified Internal Hash Link Handling (Top Nav, Hero CTA, Scroll Cue, Footer)
    document.addEventListener("click", (e) => {
      const link = e.target.closest('a[href^="#"]');
      if (!link) return;
      const rawHref = link.getAttribute("href");
      if (!rawHref || rawHref.length <= 1) return;
      const targetId = rawHref.slice(1);
      if (!document.getElementById(targetId)) return;

      e.preventDefault();
      scrollToTarget(targetId);
    });

    syncScrollUI(lenisInstance ? lenisInstance.scroll : window.scrollY);
  }

  /* ══════════════════════════════════════════════════════════
     METROVERSE HERO ENVIRONMENT CONTROLLER
     - Lightweight Canvas particle system (viewport & visibility aware)
     - Gentle GPU-composited mouse parallax on background depth layers
     - Respects prefers-reduced-motion & simplifies on smaller screens
  ══════════════════════════════════════════════════════════ */
  function initMetroTrailerSponsors() {
    const trailer = document.getElementById("mv-sponsor-trailer");
    const logosWrap = document.getElementById("mv-trailer-logos");
    if (!trailer || !logosWrap) return;

    const list = CFG && Array.isArray(CFG.metroSponsors) ? CFG.metroSponsors : null;
    if (!list) return;

    const valid = list.filter(
      (item) => item && typeof item.name === "string" && item.name.trim() && typeof item.logo === "string" && item.logo.trim()
    );

    if (valid.length === 0) {
      trailer.hidden = true;
      logosWrap.innerHTML = "";
      return;
    }

    trailer.hidden = false;
    logosWrap.innerHTML = valid
      .map(
        (s) =>
          `<img src="${esc(s.logo.trim())}" alt="${esc(s.name.trim())}" class="mv-trailer-logo" loading="eager" decoding="async" draggable="false" />`
      )
      .join("");
  }

  function initMetroverseScene() {
    const hero = document.getElementById("hero");
    if (!hero) return;

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) return;

    // 1. Gentle Mouse Parallax (Desktop fine pointers only)
    const parallaxLayers = $$(".mv-parallax-layer[data-parallax]", hero);
    const supportsParallax = window.matchMedia("(pointer: fine)").matches && window.innerWidth > 768;

    if (supportsParallax && parallaxLayers.length) {
      let targetX = 0;
      let targetY = 0;
      let parallaxRaf = null;

      const applyParallax = () => {
        parallaxRaf = null;
        for (let i = 0; i < parallaxLayers.length; i++) {
          const layer = parallaxLayers[i];
          const depth = parseFloat(layer.getAttribute("data-parallax")) || 0;
          const x = (-targetX * depth * 380).toFixed(2);
          const y = (-targetY * depth * 260).toFixed(2);
          layer.style.setProperty("--px", `${x}px`);
          layer.style.setProperty("--py", `${y}px`);
        }
      };

      hero.addEventListener(
        "pointermove",
        (e) => {
          const rect = hero.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          targetX = (e.clientX - rect.left) / rect.width - 0.5;
          targetY = (e.clientY - rect.top) / rect.height - 0.5;
          if (!parallaxRaf) {
            parallaxRaf = requestAnimationFrame(applyParallax);
          }
        },
        { passive: true }
      );

      hero.addEventListener(
        "pointerleave",
        () => {
          targetX = 0;
          targetY = 0;
          if (!parallaxRaf) {
            parallaxRaf = requestAnimationFrame(applyParallax);
          }
        },
        { passive: true }
      );
    }

    // 2. Lightweight Particle System on Canvas
    const canvas = document.getElementById("mv-particles-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const palette = [
      "rgba(168, 85, 247, ",  // Neon purple
      "rgba(201, 182, 255, ", // Lavender
      "rgba(135, 59, 255, ",  // Primary violet
      "rgba(217, 70, 239, ",  // Magenta
      "rgba(34, 211, 238, ",  // Subtle cyan
    ];

    let width = 0;
    let height = 0;
    let particles = [];
    let particleRaf = null;
    let isHeroVisible = true;
    let lastTime = 0;

    function createParticle(randomY = true) {
      const depth = Math.random();
      const isCyan = Math.random() < 0.09;
      const colorPrefix = isCyan ? palette[4] : palette[Math.floor(Math.random() * 4)];
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : height + 8,
        radius: 0.7 + depth * 1.5,
        vy: -(8 + depth * 22),
        vx: (Math.random() - 0.5) * 6,
        alpha: 0.16 + depth * 0.42,
        phase: Math.random() * Math.PI * 2,
        colorPrefix,
      };
    }

    function resizeCanvas() {
      const rect = hero.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = width < 768 ? 16 : 42;
      if (particles.length !== targetCount) {
        particles = Array.from({ length: targetCount }, () => createParticle(true));
      }
    }

    function renderParticles(now) {
      if (!isHeroVisible || document.hidden) {
        particleRaf = null;
        lastTime = 0;
        return;
      }

      if (!lastTime) lastTime = now;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += dt * 1.1;
        p.x += (p.vx + Math.sin(p.phase) * 4) * dt;
        p.y += p.vy * dt;

        if (p.y < -10) {
          particles[i] = createParticle(false);
          continue;
        }
        if (p.x < -10) p.x = width + 8;
        else if (p.x > width + 10) p.x = -8;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `${p.colorPrefix}${p.alpha.toFixed(2)})`;
        ctx.fill();
      }

      particleRaf = requestAnimationFrame(renderParticles);
    }

    function startParticles() {
      if (particleRaf !== null || !isHeroVisible || document.hidden) return;
      lastTime = 0;
      particleRaf = requestAnimationFrame(renderParticles);
    }

    function stopParticles() {
      if (particleRaf !== null) {
        cancelAnimationFrame(particleRaf);
        particleRaf = null;
      }
      lastTime = 0;
    }

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas, { passive: true });

    if ("IntersectionObserver" in window) {
      const heroObserver = new IntersectionObserver(
        (entries) => {
          isHeroVisible = entries[0]?.isIntersecting ?? true;
          if (isHeroVisible) startParticles();
          else stopParticles();
        },
        { threshold: 0.05 }
      );
      heroObserver.observe(hero);
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stopParticles();
      else startParticles();
    });

    startParticles();
  }

  /* ══════════════════════════════════════════════════════════
     HERO META — populate from config
  ══════════════════════════════════════════════════════════ */
  function initHeroMeta() {
    const { dates, venue, participation, event } = CFG;

    const heroDate  = $("#hero-date");
    const heroVenue = $("#hero-venue");
    const heroYear  = $("#hero-event-year");

    if (heroDate)  heroDate.textContent  = dates.displayStart;
    if (heroVenue) heroVenue.textContent = venue.name;
    if (heroYear)  heroYear.textContent  = event.year;

    const heroTeam = $("#hero-team");
    if (heroTeam) {
      heroTeam.textContent = `Team Size: ${participation.teamSize.min}–${participation.teamSize.max} Members`;
    }
  }

  /* ══════════════════════════════════════════════════════════
     COUNTDOWN
  ══════════════════════════════════════════════════════════ */
  let countdownTimerId = null;

  function initCountdown() {
    if (countdownTimerId) {
      clearInterval(countdownTimerId);
      countdownTimerId = null;
    }

    const display = $("#countdown-display");
    const note    = $("#countdown-note");
    if (!display) return;

    // Countdown target from configuration (Asia/Kolkata timezone: +05:30)
    const targetString = CFG.dates.targetDate || CFG.dates.startDate;
    const targetTime   = targetString ? new Date(targetString).getTime() : NaN;

    if (isNaN(targetTime)) {
      display.innerHTML = `
        <div class="countdown-tba">
          <span class="countdown-tba-text">[ Date TBA ]</span>
        </div>`;
      if (note) note.textContent = "Official event date will be announced soon. Stay tuned!";
      return;
    }

    // Ensure the 4 countdown cards exist
    let daysEl    = $("#cd-days");
    let hoursEl   = $("#cd-hours");
    let minutesEl = $("#cd-minutes");
    let secondsEl = $("#cd-seconds");

    if (!daysEl || !hoursEl || !minutesEl || !secondsEl) {
      display.innerHTML = `
        <div class="countdown-grid">
          <div class="countdown-card">
            <span class="countdown-card-hud" aria-hidden="true"></span>
            <span class="countdown-num" id="cd-days">00</span>
            <span class="countdown-unit-label">Days</span>
          </div>
          <div class="countdown-card">
            <span class="countdown-card-hud" aria-hidden="true"></span>
            <span class="countdown-num" id="cd-hours">00</span>
            <span class="countdown-unit-label">Hours</span>
          </div>
          <div class="countdown-card">
            <span class="countdown-card-hud" aria-hidden="true"></span>
            <span class="countdown-num" id="cd-minutes">00</span>
            <span class="countdown-unit-label">Minutes</span>
          </div>
          <div class="countdown-card">
            <span class="countdown-card-hud" aria-hidden="true"></span>
            <span class="countdown-num" id="cd-seconds">00</span>
            <span class="countdown-unit-label">Seconds</span>
          </div>
        </div>`;
      daysEl    = $("#cd-days");
      hoursEl   = $("#cd-hours");
      minutesEl = $("#cd-minutes");
      secondsEl = $("#cd-seconds");
    }

    const pad = (n) => String(Math.max(0, n)).padStart(2, "0");

    function updateCard(el, val) {
      if (el && el.textContent !== val) {
        el.textContent = val;
        el.classList.remove("tick");
        void el.offsetWidth; // Trigger DOM reflow for CSS micro-transition
        el.classList.add("tick");
      }
    }

    function tick() {
      const now  = Date.now();
      const diff = targetTime - now;

      // Handle zero and negative remaining time
      if (diff <= 0) {
        if (countdownTimerId) {
          clearInterval(countdownTimerId);
          countdownTimerId = null;
        }
        display.innerHTML = `
          <div class="countdown-ended">
            <h3 class="countdown-ended-title">MindHack 2.0 Has Begun!</h3>
          </div>`;
        if (note) {
          note.textContent = "MindHack 2.0 is live! Hack the Future. Build the Impossible.";
        }
        return;
      }

      // Accurate time breakdown
      const days    = Math.floor(diff / 86400000);
      const hours   = Math.floor((diff % 86400000) / 3600000);
      const minutes = Math.floor((diff % 3600000) / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);

      updateCard(daysEl,    days >= 100 ? String(days) : pad(days));
      updateCard(hoursEl,   pad(hours));
      updateCard(minutesEl, pad(minutes));
      updateCard(secondsEl, pad(seconds));
    }

    if (note) {
      const targetDateObj = new Date(targetTime);
      const dateText = new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      }).format(targetDateObj);
      const timeText = new Intl.DateTimeFormat("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      }).format(targetDateObj).toUpperCase();
      note.textContent = `${dateText} • ${timeText} IST`;
    }

    // Run first tick immediately to prevent 1-second delay
    tick();
    countdownTimerId = setInterval(tick, 1000);
  }

  /* ══════════════════════════════════════════════════════════
     EVENT STATISTICS LIVE TRACKING & COUNTER ANIMATION
     Fetches live counts from Supabase and animates smoothly
  ══════════════════════════════════════════════════════════ */
  function initEventStats() {
    const statsSection = document.getElementById("event-stats");
    if (!statsSection) return;

    const statMap = {
      registrations: document.getElementById("stat-live-registrations"),
      attendees: document.getElementById("stat-live-attendees"),
      colleges: document.getElementById("stat-live-colleges"),
      cities: document.getElementById("stat-live-cities")
    };
    const statNumbers = Array.from(statsSection.querySelectorAll(".event-stat-number[data-target]"));
    if (!statNumbers.length) return;

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let isVisible = false;
    let animFrameId = null;

    function animateNumbersToTargets() {
      if (prefersReducedMotion) {
        statNumbers.forEach((el) => {
          const target = parseInt(el.getAttribute("data-target"), 10) || 0;
          el.textContent = target.toLocaleString("en-US");
        });
        statsSection.classList.add("visible");
        return;
      }

      if (animFrameId) cancelAnimationFrame(animFrameId);
      statsSection.classList.add("visible");

      const startVals = statNumbers.map((el) => parseInt(String(el.textContent || "0").replace(/,/g, ""), 10) || 0);
      const targetVals = statNumbers.map((el) => parseInt(el.getAttribute("data-target"), 10) || 0);
      const duration = 900;
      const startTime = performance.now();
      const easeOut = (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t));

      const step = (now) => {
        const progress = Math.min((now - startTime) / duration, 1);
        const eased = easeOut(progress);

        statNumbers.forEach((el, idx) => {
          const current = Math.round(startVals[idx] + (targetVals[idx] - startVals[idx]) * eased);
          el.textContent = current.toLocaleString("en-US");
        });

        if (progress < 1) {
          animFrameId = requestAnimationFrame(step);
        } else {
          statNumbers.forEach((el, idx) => {
            el.textContent = targetVals[idx].toLocaleString("en-US");
          });
          animFrameId = null;
        }
      };

      animFrameId = requestAnimationFrame(step);
    }

    async function refreshLiveStats() {
      try {
        const res = await fetch("/api/public/stats");
        if (!res.ok) return;
        const data = await res.json();
        if (data.status !== "success" || !data.stats) return;

        Object.entries(statMap).forEach(([key, el]) => {
          if (!el) return;
          const val = Math.max(0, Number(data.stats[key]) || 0);
          el.setAttribute("data-target", String(val));
        });

        if (isVisible) {
          animateNumbersToTargets();
        }
      } catch (e) {
        // Keep current numbers if offline
      }
    }

    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              isVisible = true;
              animateNumbersToTargets();
              observer.disconnect();
            }
          });
        },
        { threshold: 0.2 }
      );
      observer.observe(statsSection);
    } else {
      isVisible = true;
      animateNumbersToTargets();
    }

    refreshLiveStats();
    setInterval(() => {
      if (!document.hidden) refreshLiveStats();
    }, 30000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refreshLiveStats();
    });
  }

  /* ══════════════════════════════════════════════════════════
     HIGHLIGHTS & EVENT DETAILS MODAL
     - Editorial 3D Showcase (mdntevents-inspired)
     - Interactive modal popups for all highlight cards
     - Accessible, focus-trapped, ESC / backdrop dismissible
  ══════════════════════════════════════════════════════════ */
  const HIGHLIGHTS_DATA = [
    {
      id: "hackathon",
      image: "hackathon.jpg",
      badge: "24-HOUR CHALLENGE",
      title: "MINDHACK HACKATHON",
      desc: "Non-stop innovation, intense problem-solving, and prototyping over an exhilarating hackathon experience.",
      actionText: "Flagship Event",
      url: "hackathon.html",
    },
    {
      id: "techfest",
      image: "techfest.jpg",
      badge: "TECHNICAL ARENA",
      title: "TECHFEST",
      desc: "A premier celebration of technical excellence featuring interactive showcases, exhibitions, and tech events.",
      actionText: "Showcases & Expos",
      url: "techfest.html",
    },
  ];

  function renderHighlights() {
    const grid = $("#highlights-grid");
    if (!grid) return;

    grid.className = "highlights-grid highlights-showcase-stack";

    grid.innerHTML = HIGHLIGHTS_DATA.map(
      ({ id, image, badge, title, desc, url }) => `
        <article class="highlight-card highlight-showcase-card" data-event="${id}" data-url="${esc(url)}" role="link" tabindex="0" aria-label="${esc(title)} — Open full event details">
          <div class="showcase-tilt-wrapper">
            <div class="showcase-img-container">
              <img src="${image}" alt="${esc(title)}" class="showcase-img" loading="lazy" />
              <div class="showcase-img-overlay" aria-hidden="true"></div>
              <div class="showcase-pill-badge">
                <span class="showcase-pill-dot" aria-hidden="true"></span>
                <span class="showcase-pill-text">${badge}</span>
              </div>
            </div>
          </div>
          <div class="showcase-metadata-row">
            <div class="showcase-col-title">
              <h3 class="showcase-title">${esc(title)}</h3>
            </div>
            <div class="showcase-col-desc">
              <p class="showcase-desc">${esc(desc)}</p>
              <div class="showcase-mobile-action" aria-hidden="true">
                <span>EXPLORE EVENT &rarr;</span>
              </div>
            </div>
          </div>
        </article>`
    ).join("");

    reobserveScrollReveal();
    initHighlightsShowcase();
  }

  /* ══════════════════════════════════════════════════════════
     EVENT HIGHLIGHTS SHOWCASE 3D ENGINE (mdntevents-inspired)
     - Scroll-driven 3D perspective tilt (rotateX & scale)
     - Smooth inner-image vertical parallax (translateY & scale 1.06)
     - Floating magnetic hover cursor (EXPLORE EVENT) with velocity tilt
     - GPU-composited locked 60 FPS performance + IntersectionObserver
  ══════════════════════════════════════════════════════════ */
  let showcaseRafId = null;
  let showcaseObserver = null;
  let showcaseCleanups = [];

  function initHighlightsShowcase() {
    const section = $("#highlights");
    const grid = $("#highlights-grid");
    if (!section || !grid) return;

    // Clean up previous listeners & observers if re-rendering
    showcaseCleanups.forEach((fn) => fn());
    showcaseCleanups = [];
    if (showcaseRafId) {
      cancelAnimationFrame(showcaseRafId);
      showcaseRafId = null;
    }
    if (showcaseObserver) {
      showcaseObserver.disconnect();
      showcaseObserver = null;
    }

    const cards = $$(".highlight-showcase-card", grid);
    if (!cards.length) return;

    let cursorBadge = $("#showcase-cursor-badge");
    if (!cursorBadge) {
      cursorBadge = document.createElement("div");
      cursorBadge.id = "showcase-cursor-badge";
      cursorBadge.className = "showcase-cursor-badge";
      cursorBadge.setAttribute("aria-hidden", "true");
      cursorBadge.textContent = "EXPLORE EVENT";
      document.body.appendChild(cursorBadge);
    }

    // State for each card's 3D perspective tilt
    const cardStates = cards.map((card) => {
      const container = card.querySelector(".showcase-img-container");
      const img = card.querySelector(".showcase-img");
      return {
        card,
        container,
        img,
        currentRotateX: 24,
        targetRotateX: 0,
        currentScale: 0.92,
        targetScale: 1.0,
        currentParallaxY: 0,
        targetParallaxY: 0,
      };
    });

    // Magnetic cursor state with lerp & velocity inertia
    let mouseX = -200;
    let mouseY = -200;
    let lastMouseX = -200;
    let cursorX = -200;
    let cursorY = -200;
    let cursorScale = 0;
    let targetCursorScale = 0;
    let cursorOpacity = 0;
    let targetCursorOpacity = 0;
    let cursorTilt = -6;
    let targetCursorTilt = -6;
    let isHoveringAnyCard = false;

    const isTouchDevice = () => window.matchMedia("(hover: none) or (pointer: coarse)").matches;

    function handlePointerMove(e) {
      if (isTouchDevice()) return;
      mouseX = e.clientX;
      mouseY = e.clientY;

      const vx = mouseX - lastMouseX;
      lastMouseX = mouseX;

      if (isHoveringAnyCard) {
        // Dynamic tilt based on horizontal mouse velocity: resting around -6deg, clamped between -14deg and +10deg
        targetCursorTilt = Math.max(-14, Math.min(10, -6 + vx * 0.45));
      }
    }

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    showcaseCleanups.push(() => window.removeEventListener("pointermove", handlePointerMove));

    // Wire hover states for all showcase cards
    cards.forEach((card) => {
      const onEnter = (e) => {
        if (isTouchDevice()) return;
        isHoveringAnyCard = true;
        targetCursorScale = 1;
        targetCursorOpacity = 1;
        if (cursorScale === 0) {
          cursorX = e.clientX;
          cursorY = e.clientY;
          mouseX = e.clientX;
          mouseY = e.clientY;
          lastMouseX = e.clientX;
        }
      };

      const onLeave = () => {
        isHoveringAnyCard = false;
        targetCursorScale = 0;
        targetCursorOpacity = 0;
        targetCursorTilt = -6;
      };

      card.addEventListener("pointerenter", onEnter);
      card.addEventListener("pointerleave", onLeave);
      showcaseCleanups.push(() => {
        card.removeEventListener("pointerenter", onEnter);
        card.removeEventListener("pointerleave", onLeave);
      });
    });

    // 3D Scroll Perspective calculation
    let isSectionVisible = true;

    function updateCardTargets() {
      const vh = window.innerHeight;
      const isMobile = window.innerWidth < 768;
      const maxTilt = isMobile ? 12 : 24;

      cardStates.forEach((state) => {
        const rect = state.card.getBoundingClientRect();

        // Map scroll progress from entering bottom of viewport (rect.top = vh)
        // to reaching the center (rect.top <= vh * 0.42)
        const enterY = vh;
        const centerY = vh * 0.42;

        let progress = 0;
        if (rect.top >= enterY) {
          progress = 0;
        } else if (rect.top <= centerY) {
          progress = 1;
        } else {
          progress = (enterY - rect.top) / (enterY - centerY);
        }
        progress = Math.max(0, Math.min(1, progress));

        // When entering from bottom: rotateX(24deg) & scale(0.92)
        // Interpolate smoothly down to rotateX(0deg) & scale(1.0) at center
        state.targetRotateX = (1 - progress) * maxTilt;
        state.targetScale = 0.92 + progress * 0.08;

        // Inner-image vertical parallax (translateY ±20px, scale 1.06)
        const cardCenter = rect.top + rect.height * 0.5;
        const normCenter = (cardCenter - vh * 0.5) / (vh * 0.5);
        const clampedNorm = Math.max(-1.2, Math.min(1.2, normCenter));
        state.targetParallaxY = -clampedNorm * 20;
      });
    }

    function showcaseTick() {
      if (!isSectionVisible) {
        showcaseRafId = null;
        return;
      }

      updateCardTargets();

      // Lerp card 3D transforms (GPU-accelerated, locked 60 FPS)
      cardStates.forEach((state) => {
        if (!state.container) return;

        state.currentRotateX += (state.targetRotateX - state.currentRotateX) * 0.12;
        state.currentScale += (state.targetScale - state.currentScale) * 0.12;
        state.currentParallaxY += (state.targetParallaxY - state.currentParallaxY) * 0.12;

        state.container.style.transform =
          "perspective(1200px) rotateX(" +
          state.currentRotateX.toFixed(2) +
          "deg) scale(" +
          state.currentScale.toFixed(4) +
          ")";

        if (state.img) {
          state.img.style.transform =
            "translate3d(0, " +
            state.currentParallaxY.toFixed(2) +
            "px, 0) scale(1.06)";
        }
      });

      // Lerp magnetic cursor badge (0.14 ease factor)
      if (cursorBadge && !isTouchDevice()) {
        cursorX += (mouseX - cursorX) * 0.14;
        cursorY += (mouseY - cursorY) * 0.14;
        cursorScale += (targetCursorScale - cursorScale) * 0.14;
        cursorOpacity += (targetCursorOpacity - cursorOpacity) * 0.14;
        cursorTilt += (targetCursorTilt - cursorTilt) * 0.14;

        if (cursorScale > 0.005 || targetCursorScale > 0) {
          cursorBadge.style.opacity = cursorOpacity.toFixed(3);
          cursorBadge.style.transform =
            "translate3d(" +
            cursorX.toFixed(1) +
            "px, " +
            cursorY.toFixed(1) +
            "px, 0) translate(-50%, -50%) rotate(" +
            cursorTilt.toFixed(1) +
            "deg) scale(" +
            cursorScale.toFixed(3) +
            ")";
        } else {
          cursorBadge.style.opacity = "0";
        }
      }

      showcaseRafId = requestAnimationFrame(showcaseTick);
    }

    function startShowcaseLoop() {
      if (showcaseRafId) return;
      isSectionVisible = true;
      showcaseRafId = requestAnimationFrame(showcaseTick);
    }

    function stopShowcaseLoop() {
      isSectionVisible = false;
      if (showcaseRafId) {
        cancelAnimationFrame(showcaseRafId);
        showcaseRafId = null;
      }
    }

    // IntersectionObserver so calculations only run when near/in viewport
    if ("IntersectionObserver" in window) {
      showcaseObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              startShowcaseLoop();
            } else {
              stopShowcaseLoop();
            }
          });
        },
        { rootMargin: "250px 0px 250px 0px" }
      );
      showcaseObserver.observe(section);
      showcaseCleanups.push(() => {
        showcaseObserver?.disconnect();
      });
    } else {
      startShowcaseLoop();
    }
  }

  /* ── Highlights Modal Engine ───────────────────────────────── */
  let lastActiveHighlightTrigger = null;

  function getHighlightModalHtml(eventId) {
    if (eventId === "hackathon") {
      return `
        <div class="hl-modal-inner">
          <div class="hl-modal-header">
            <span class="hl-modal-badge">ICEAS INTRA-COLLEGE HACKATHON // 24 HOURS</span>
            <h2 class="hl-modal-title">MINDHACK 2.0 HACKATHON</h2>
            <p class="hl-modal-lead">Flagship 24-hour intra-college hackathon at Impact College of Engineering &amp; Applied Sciences (ICEAS), Bangalore—50+ squads turning raw ideas into working, deployable products.</p>
          </div>

          <div class="hl-modal-section">
            <h3 class="hl-section-heading">About MindHack 2.0</h3>
            <p class="hl-modal-text">For twenty-four nonstop hours, student developers, designers, and problem-solvers team up in squads of 2–4 builders to ship real-world MVPs through rapid prototyping, 1-on-1 mentor clinics, and midnight debugging before Demo Day.</p>
          </div>

          <div class="hl-modal-section">
            <h3 class="hl-section-heading">5 Innovation Tracks</h3>
            <ul class="hl-feature-list" role="list">
              <li class="hl-feature-item"><strong>TRK // 01 FullStack Development:</strong> End-to-end scalable web &amp; mobile systems.</li>
              <li class="hl-feature-item"><strong>TRK // 02 Cybersecurity and Fintech:</strong> Trustworthy digital &amp; financial rails.</li>
              <li class="hl-feature-item"><strong>TRK // 03 Agriculture:</strong> Smart farming, IoT sensors &amp; sustainable food chains.</li>
              <li class="hl-feature-item"><strong>TRK // 04 Artificial Intelligence:</strong> Applied LLMs, computer vision &amp; edge-AI copilots.</li>
              <li class="hl-feature-item"><strong>TRK // 05 Business Technology:</strong> Smarter operations, SaaS &amp; enterprise automation.</li>
            </ul>
          </div>

          <div class="hl-modal-section">
            <h3 class="hl-section-heading">Hackathon Journey</h3>
            <div class="hl-journey-grid">
              <div class="hl-journey-card">
                <span class="hl-journey-num">01</span>
                <h4 class="hl-journey-title">Check-In &amp; Kickoff</h4>
                <p class="hl-journey-desc">08:30 AM Check-in at ICEAS Main Auditorium; 10:00 AM 24-hour sprint begins.</p>
              </div>
              <div class="hl-journey-card">
                <span class="hl-journey-num">02</span>
                <h4 class="hl-journey-title">Mentor Alpha</h4>
                <p class="hl-journey-desc">04:00 PM 1-on-1 architecture reviews &amp; scope calibration at Mentor Pods A–D.</p>
              </div>
              <div class="hl-journey-card">
                <span class="hl-journey-num">03</span>
                <h4 class="hl-journey-title">Midnight Sprint</h4>
                <p class="hl-journey-desc">11:30 PM Cyber Lounge fuel &amp; debugging; 03:00 AM pre-dawn stability audit.</p>
              </div>
              <div class="hl-journey-card">
                <span class="hl-journey-num">04</span>
                <h4 class="hl-journey-title">Code Freeze &amp; Demo Day</h4>
                <p class="hl-journey-desc">08:00 AM GitHub lock; 10:30 AM live 3-min jury demos &amp; ₹90,000+ awards.</p>
              </div>
            </div>
          </div>

          <div class="hl-modal-section hl-info-section">
            <h3 class="hl-section-heading">Event &amp; Prize Overview</h3>
            <div class="hl-info-grid">
              <div class="hl-info-box">
                <span class="hl-info-label">Duration &amp; Team Size</span>
                <span class="hl-info-value">24 Hours &bull; 2–4 Builders</span>
              </div>
              <div class="hl-info-box">
                <span class="hl-info-label">Prize Pool</span>
                <span class="hl-info-value">₹90,000+ (₹50K / ₹25K / ₹15K)</span>
              </div>
            </div>
            <div class="hl-modal-actions">
              <a href="hackathon.html" class="hl-btn hl-btn-primary">
                Open Full Hackathon Page
              </a>
            </div>
          </div>
        </div>`;
    }

    if (eventId === "techfest") {
      return `
        <div class="hl-modal-inner">
          <div class="hl-modal-header">
            <span class="hl-modal-badge">TECHNICAL ARENA</span>
            <h2 class="hl-modal-title">TECHFEST</h2>
            <p class="hl-modal-lead">A celebration of technology, creativity and competitive spirit. Explore exciting technical challenges and showcase your skills through interactive competitions.</p>
          </div>

          <div class="hl-modal-section">
            <h3 class="hl-section-heading">Featured Competitions &amp; Arenas</h3>
            <div class="hl-activities-grid">
              <article class="hl-activity-card">
                <div class="hl-activity-header">
                  <span class="hl-activity-tag">Activity A</span>
                  <h4 class="hl-activity-title">Prompt Engineering Competition</h4>
                </div>
                <p class="hl-activity-desc">Challenge your ability to communicate with AI. Design creative, precise and effective prompts to generate impressive results and solve interesting challenges.</p>
                <ul class="hl-activity-points" role="list">
                  <li>Creativity and prompt design.</li>
                  <li>AI-powered problem-solving.</li>
                  <li>Accuracy and effectiveness.</li>
                  <li>Creative output evaluation.</li>
                </ul>
              </article>

              <article class="hl-activity-card">
                <div class="hl-activity-header">
                  <span class="hl-activity-tag">Activity B</span>
                  <h4 class="hl-activity-title">Tech Quiz</h4>
                </div>
                <p class="hl-activity-desc">Put your technical knowledge to the test through an engaging quiz covering programming, technology, computer science and emerging innovations.</p>
                <ul class="hl-activity-points" role="list">
                  <li>Technology knowledge.</li>
                  <li>Logical thinking.</li>
                  <li>Programming concepts.</li>
                  <li>Emerging technology.</li>
                </ul>
              </article>

              <article class="hl-activity-card">
                <div class="hl-activity-header">
                  <span class="hl-activity-tag">Activity C</span>
                  <h4 class="hl-activity-title">Robo Race</h4>
                </div>
                <p class="hl-activity-desc">Experience the excitement of robotics through a competitive racing challenge. Test speed, control and precision while navigating the race course.</p>
                <ul class="hl-activity-points" role="list">
                  <li>Robot navigation.</li>
                  <li>Speed and control.</li>
                  <li>Precision challenges.</li>
                  <li>Competitive racing.</li>
                </ul>
              </article>

              <article class="hl-activity-card">
                <div class="hl-activity-header">
                  <span class="hl-activity-tag">Activity D</span>
                  <h4 class="hl-activity-title">E-Sports</h4>
                </div>
                <p class="hl-activity-desc">Bring your gaming skills to the competition arena. Compete against other participants, demonstrate strategy and enjoy an exciting esports experience.</p>
                <ul class="hl-activity-points" role="list">
                  <li>Competitive gaming.</li>
                  <li>Strategy and teamwork.</li>
                  <li>Skill-based challenges.</li>
                  <li>Tournament experience.</li>
                </ul>
              </article>
            </div>
          </div>

          <div class="hl-modal-footer-note">
            <p>Specific schedules and tournament formats will be officially announced prior to the event.</p>
          </div>
        </div>`;
    }

    return "";
  }

  function openHighlightModal(eventId, triggerEl) {
    const modal = $("#highlight-modal");
    const content = $("#highlight-modal-content");
    if (!modal || !content) return;

    lastActiveHighlightTrigger = triggerEl;

    const html = getHighlightModalHtml(eventId);
    if (!html) return;

    content.innerHTML = html;

    lenisInstance?.stop();
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";

    // Focus close button
    const closeBtn = $("#highlight-modal-close");
    if (closeBtn) {
      setTimeout(() => closeBtn.focus(), 60);
    }
  }

  function closeHighlightModal() {
    const modal = $("#highlight-modal");
    if (!modal || !modal.classList.contains("open")) return;

    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    lenisInstance?.start();

    if (lastActiveHighlightTrigger && typeof lastActiveHighlightTrigger.focus === "function") {
      lastActiveHighlightTrigger.focus();
    }
  }

  function initHighlightsModal() {
    const grid = $("#highlights-grid");
    if (!grid) return;

    function getCardUrl(card) {
      if (!card) return null;
      return card.getAttribute("href") || card.dataset.url || (
        card.dataset.event === "hackathon" ? "hackathon.html" :
        card.dataset.event === "techfest" ? "techfest.html" : null
      );
    }

    grid.addEventListener("click", (e) => {
      const card = e.target.closest(".highlight-card");
      if (card) {
        const url = getCardUrl(card);
        if (url) {
          window.location.href = url;
        }
      }
    });

    grid.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        const card = e.target.closest(".highlight-card");
        if (card) {
          e.preventDefault();
          const url = getCardUrl(card);
          if (url) {
            window.location.href = url;
          }
        }
      }
    });

    // Close button
    const closeBtn = $("#highlight-modal-close");
    if (closeBtn) {
      closeBtn.addEventListener("click", () => closeHighlightModal());
    }

    // Overlay backdrop click to close
    const modal = $("#highlight-modal");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target.matches("[data-close-modal]") || e.target === modal) {
          closeHighlightModal();
        }
      });

      // Focus trapping inside modal
      modal.addEventListener("keydown", (e) => {
        if (e.key !== "Tab") return;
        const focusables = modal.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      });
    }

    // Global ESC key to close
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const m = $("#highlight-modal");
        if (m && m.classList.contains("open")) {
          e.preventDefault();
          closeHighlightModal();
        }
      }
    });
  }

  /* ══════════════════════════════════════════════════════════
     DOMAINS
     - Typography-focused & completely emoji-free
     - Clear visual hierarchy, balanced spacing & status labels
  ══════════════════════════════════════════════════════════ */
  function renderDomains() {
    const grid = $("#domains-grid");
    if (!grid) return;

    const domains = (CFG.domains && CFG.domains.length) ? CFG.domains : [
      {
        title: "Artificial Intelligence & Machine Learning",
        description: "Build intelligent systems, predictive models, and AI-powered solutions.",
        status: "tba"
      },
      {
        title: "Web3 & Decentralised Technologies",
        description: "Explore blockchain, smart contracts, and decentralised applications.",
        status: "tba"
      },
      {
        title: "HealthTech & MedTech",
        description: "Create technology solutions that advance healthcare and wellness.",
        status: "tba"
      },
      {
        title: "Sustainability & CleanTech",
        description: "Innovate for a greener planet and sustainable future.",
        status: "tba"
      },
      {
        title: "EdTech & Social Impact",
        description: "Reimagine education, accessibility, and community-driven solutions.",
        status: "tba"
      },
      {
        title: "Cybersecurity & Privacy",
        description: "Build tools that protect data, identities, and digital infrastructure.",
        status: "tba"
      }
    ];

    grid.innerHTML = domains.map((domain, index) => {
      const title = domain.title || "";
      const description = domain.description || "";
      const status = domain.status || "tba";
      const trackNumber = String(index + 1).padStart(2, "0");
      const isConfirmed = status.toLowerCase() === "confirmed";

      return `
        <article class="domain-card">
          <div class="domain-card-header">
            <span class="domain-track-label">Track ${trackNumber}</span>
            <span class="domain-status-tag ${isConfirmed ? 'confirmed' : 'tba'}">
              ${isConfirmed ? 'Confirmed' : 'TO BE CONFIRMED'}
            </span>
          </div>
          <div class="domain-card-body">
            <h3 class="domain-title">${esc(title)}</h3>
            <p class="domain-desc">${esc(description)}</p>
          </div>
        </article>`;
    }).join("");

    reobserveScrollReveal();
  }

  /* ══════════════════════════════════════════════════════════
     TIMELINE
     - Render timeline items
     - Dynamic scroll synchronization: progress line & glowing milestones
  ══════════════════════════════════════════════════════════ */
  function renderTimeline() {
    const list = $("#timeline-list");
    if (!list) return;

    list.innerHTML = CFG.timeline.map(
      ({ phase, title, date, description }) => `
        <li class="timeline-item">
          <div class="timeline-card">
            <div class="timeline-card-header">
              <span class="timeline-phase">${esc(phase)}</span>
              <span class="timeline-date">${esc(date)}</span>
            </div>
            <h3 class="timeline-title">${esc(title)}</h3>
            <p class="timeline-desc">${esc(description)}</p>
          </div>
        </li>`
    ).join("");

    initTimelineScrollSync();
  }

  function initTimelineScrollSync() {
    scheduleMetricsRefresh(true);
    setTimeout(() => scheduleMetricsRefresh(true), 120);
    setTimeout(() => scheduleMetricsRefresh(true), 350);
  }

  /* ══════════════════════════════════════════════════════════
     PRIZES
     - 3 Simple Prize Cards: FIRST PRIZE, SECOND PRIZE, THIRD PRIZE
     - Consistent design language with Hackathon Domains
  ══════════════════════════════════════════════════════════ */
  function renderPrizes() {
    const grid = $("#prizes-grid");
    if (!grid) return;

    const list = (CFG.prizes && CFG.prizes.length) ? CFG.prizes.slice(0, 3) : [
      {
        position: "FIRST PRIZE",
        amount: "TO BE ANNOUNCED",
        description: "Awarded to the overall champion team of MindHack 2.0."
      },
      {
        position: "SECOND PRIZE",
        amount: "TO BE ANNOUNCED",
        description: "Awarded to the first runner-up team for outstanding innovation."
      },
      {
        position: "THIRD PRIZE",
        amount: "TO BE ANNOUNCED",
        description: "Awarded to the second runner-up team for exceptional execution."
      }
    ];

    const fallbackTitles = ["FIRST PRIZE", "SECOND PRIZE", "THIRD PRIZE"];
    const fallbackDescs = [
      "Awarded to the overall champion team of MindHack 2.0.",
      "Awarded to the first runner-up team for outstanding innovation.",
      "Awarded to the second runner-up team for exceptional execution."
    ];

    grid.innerHTML = list.map((item, i) => {
      const rawPos = item.position || item.rank_title || fallbackTitles[i] || `PRIZE ${i + 1}`;
      let pos = rawPos.toUpperCase();
      if (pos.includes("1ST")) pos = "FIRST PRIZE";
      else if (pos.includes("2ND")) pos = "SECOND PRIZE";
      else if (pos.includes("3RD")) pos = "THIRD PRIZE";

      const amount = (item.amount && item.amount.toLowerCase() !== "to be announced")
        ? item.amount
        : "TO BE ANNOUNCED";
      const desc = item.description || fallbackDescs[i] || "Awarded for outstanding innovation and execution.";
      const isFirst = i === 0 || item.key === "first" || item.rank_key === "first";
      const isSecond = i === 1 || item.key === "second" || item.rank_key === "second";
      const tierLabel = isFirst ? "Winner" : isSecond ? "Runner Up" : "Second Runner Up";
      const tierClass = isFirst ? "prize-card-first" : isSecond ? "prize-card-second" : "prize-card-third";
      const orderNum = String(i + 1).padStart(2, "0");

      return `
        <article class="prize-card ${tierClass}">
          <div class="prize-card-header">
            <span class="prize-tier-badge">${tierLabel}</span>
            <span class="prize-order-label">${orderNum}</span>
          </div>
          <div class="prize-card-body">
            <h3 class="prize-position">${esc(pos)}</h3>
            <div class="prize-amount-box">
              <span class="prize-amount-tag">Prize Amount</span>
              <p class="prize-amount">${esc(amount)}</p>
            </div>
            <p class="prize-desc">${esc(desc)}</p>
          </div>
        </article>`;
    }).join("");

    reobserveScrollReveal();
  }

  /* ══════════════════════════════════════════════════════════
     ELIGIBILITY (Rules section)
  ══════════════════════════════════════════════════════════ */
  function renderEligibility() {
    const list = $("#eligibility-list");
    if (!list) return;

    list.innerHTML = CFG.participation.eligibility
      .map((item) => `<li>${esc(item)}</li>`)
      .join("");
  }

  /* ══════════════════════════════════════════════════════════
     REGISTRATION
  ══════════════════════════════════════════════════════════ */
  function renderRegistration() {
    const { registration, dates, participation } = CFG;

    setText("#reg-platform", registration.platform || "To Be Announced");
    setText("#reg-fee",      registration.fee      || "To Be Announced");
    setText("#reg-deadline", dates.registrationDeadline);
    setText("#reg-team",     `${participation.teamSize.min}–${participation.teamSize.max} Members`);

    const btn = $("#register-btn");
    const navBtn = $("#nav-register-btn");

    if (registration.isOpen && registration.url) {
      if (btn) {
        btn.textContent = "Register Now";
        btn.removeAttribute("disabled");
        btn.removeAttribute("aria-disabled");
        btn.title = "";
        if (btn.tagName === "A") {
          btn.href = registration.url;
          btn.removeAttribute("target");
          btn.removeAttribute("rel");
        } else {
          btn.disabled = false;
          btn.setAttribute("onclick", `window.location.href='${registration.url}'`);
        }
      }
      if (navBtn) {
        navBtn.href = registration.url;
        navBtn.removeAttribute("target");
        navBtn.removeAttribute("rel");
      }
    }
  }

  /* ══════════════════════════════════════════════════════════
     COMMITTEE
  ══════════════════════════════════════════════════════════ */
  const COMMITTEE_AVATAR_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>`;

  function renderCommittee() {
    const grid = $("#committee-grid");
    if (!grid) return;

    grid.innerHTML = CFG.committee.map(
      ({ role, name, dept }) => `
        <div class="committee-card reveal">
          <div class="committee-avatar" aria-hidden="true">
            ${COMMITTEE_AVATAR_SVG}
          </div>
          <p class="committee-role">${esc(role)}</p>
          <p class="committee-name">${esc(name)}</p>
          ${dept ? `<p class="committee-dept">${esc(dept)}</p>` : ""}
        </div>`
    ).join("");
  }

  /* ══════════════════════════════════════════════════════════
     FAQ ACCORDION
  ══════════════════════════════════════════════════════════ */
  function renderFAQ() {
    const container = $("#faq-list");
    if (!container) return;

    container.innerHTML = CFG.faqs.map((faq, i) => `
      <div class="faq-item" role="listitem" id="faq-item-${i}">
        <button
          class="faq-question"
          aria-expanded="false"
          aria-controls="faq-answer-${i}"
          id="faq-btn-${i}"
        >
          <span>${esc(faq.q)}</span>
          <svg class="faq-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor"
               stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"
               aria-hidden="true" focusable="false">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </button>
        <div
          class="faq-answer"
          id="faq-answer-${i}"
          role="region"
          aria-labelledby="faq-btn-${i}"
        >
          <div class="faq-answer-inner">${esc(faq.a)}</div>
        </div>
      </div>`
    ).join("");

    if (container.dataset.faqBound === "true") return;
    container.dataset.faqBound = "true";

    // Accordion interaction
    container.addEventListener("click", (e) => {
      const btn = e.target.closest(".faq-question");
      if (!btn) return;

      const item = btn.closest(".faq-item");
      const isOpen = item.classList.contains("open");

      // Close all
      $$(".faq-item.open", container).forEach((el) => {
        el.classList.remove("open");
        el.querySelector(".faq-question").setAttribute("aria-expanded", "false");
      });

      // Toggle clicked
      if (!isOpen) {
        item.classList.add("open");
        btn.setAttribute("aria-expanded", "true");
      }

      scheduleMetricsRefresh();
      setTimeout(() => scheduleMetricsRefresh(true), 320);
    });

    // Keyboard: Arrow key navigation
    container.addEventListener("keydown", (e) => {
      const btn = e.target.closest(".faq-question");
      if (!btn) return;

      const btns = $$(".faq-question", container);
      const idx  = btns.indexOf(btn);

      if (e.key === "ArrowDown") {
        e.preventDefault();
        btns[(idx + 1) % btns.length].focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        btns[(idx - 1 + btns.length) % btns.length].focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        btns[0].focus();
      } else if (e.key === "End") {
        e.preventDefault();
        btns[btns.length - 1].focus();
      }
    });
  }

  /* ══════════════════════════════════════════════════════════
     SOCIAL LINKS (contact + footer)
  ══════════════════════════════════════════════════════════ */
  const SOCIAL_META = {
    instagram: {
      label: "Instagram",
      ariaLabel: "Follow MindHack on Instagram",
      getIcon: (uid) => `
        <svg class="social-icon social-icon-instagram" viewBox="0 0 24 24" width="18" height="18" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="ig-grad-${uid}" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#FED373"/>
              <stop offset="26%" stop-color="#F15245"/>
              <stop offset="60%" stop-color="#D92E7F"/>
              <stop offset="85%" stop-color="#9B36B7"/>
              <stop offset="100%" stop-color="#515ECF"/>
            </linearGradient>
          </defs>
          <path fill="url(#ig-grad-${uid})" d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
        </svg>`
    },
    linkedin: {
      label: "LinkedIn",
      ariaLabel: "Connect with MindHack on LinkedIn",
      getIcon: () => `
        <svg class="social-icon social-icon-linkedin" viewBox="0 0 24 24" width="18" height="18" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
          <rect width="24" height="24" rx="4.5" fill="#0A66C2"/>
          <path fill="#FFFFFF" d="M7.4 6.7a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM6 10.7h2.8v8.6H6v-8.6zm4.5 0h2.7v1.2h.1c.4-.7 1.4-1.5 2.8-1.5 3 0 3.6 2 3.6 4.5v5.4h-2.8v-4.8c0-1.1 0-2.6-1.6-2.6s-1.8 1.2-1.8 2.5v4.9h-2.8v-8.6z"/>
        </svg>`
    },
    twitter: {
      label: "Twitter/X",
      ariaLabel: "Follow MindHack on X (formerly Twitter)",
      getIcon: () => `
        <svg class="social-icon social-icon-twitter" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
        </svg>`
    },
    discord: {
      label: "Discord",
      ariaLabel: "Join MindHack on Discord",
      getIcon: () => `
        <svg class="social-icon social-icon-discord" viewBox="0 0 24 24" width="18" height="18" fill="#5865F2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
          <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
        </svg>`
    }
  };

  function buildSocialLinks(context = "main") {
    const { contact } = CFG;
    const links = [];

    Object.entries(SOCIAL_META).forEach(([key, meta]) => {
      if (contact && contact[key]) {
        const svgIcon = meta.getIcon(`${context}-${key}`);
        if (context === "footer") {
          // Footer: Brand icons only (no text label)
          links.push(`
            <a href="${contact[key]}" target="_blank" rel="noopener noreferrer"
               class="social-link social-link-${key} footer-social-btn"
               aria-label="${meta.ariaLabel}" title="${meta.label}">
              <span class="social-icon-wrapper" aria-hidden="true">${svgIcon}</span>
            </a>`);
        } else {
          links.push(`
            <a href="${contact[key]}" target="_blank" rel="noopener noreferrer"
               class="social-link social-link-${key}" aria-label="${meta.ariaLabel}">
              <span class="social-icon-wrapper" aria-hidden="true">${svgIcon}</span>
              <span class="social-label">${meta.label}</span>
            </a>`);
        }
      }
    });

    return links;
  }

  function renderContactSocial() {
    const container = $("#social-links");
    if (!container) return; // Cleanly handled if removed from Contact section

    const links = buildSocialLinks("contact");
    if (links.length) {
      container.innerHTML = links.join("");
    } else {
      container.innerHTML = `<p class="social-tba">Social media links will be announced soon.</p>`;
    }
  }

  function renderFooterSocial() {
    const container = $("#footer-social");
    if (!container) return;

    const links = buildSocialLinks("footer");
    if (links.length) {
      container.innerHTML = links.join("");
    } else {
      container.innerHTML = `<p class="social-tba" style="font-size:var(--text-xs);">
        Social links coming soon
      </p>`;
    }
  }

  /* ══════════════════════════════════════════════════════════
     SCROLL REVEAL (IntersectionObserver)
  ══════════════════════════════════════════════════════════ */
  let scrollObserver = null;

  function reobserveScrollReveal() {
    if (!("IntersectionObserver" in window)) {
      $$(".reveal").forEach((el) => el.classList.add("revealed"));
      return;
    }
    if (!scrollObserver) return;
    $$(
      ".domain-card, .prize-card, .highlight-card, " +
      ".step-card, .rules-block, .committee-card, .faq-item"
    ).forEach((el) => {
      if (!el.classList.contains("revealed")) {
        el.classList.add("reveal");
        scrollObserver.observe(el);
      }
    });
  }

  function initScrollReveal() {
    if (!("IntersectionObserver" in window)) {
      $$(".reveal").forEach((el) => el.classList.add("revealed"));
      return;
    }

    scrollObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("revealed");
            scrollObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -40px 0px" }
    );

    // Observe all interactive cards and sections (timeline has its own reversible scroll sync)
    $$(
      ".highlight-card, .domain-card, .prize-card, " +
      ".step-card, .rules-block, .committee-card, .faq-item, " +
      ".section-header, .about-stats, .about-text, .registration-card, " +
      ".sponsors-tba, .contact-info, .contact-map"
    ).forEach((el) => {
      el.classList.add("reveal");
      scrollObserver.observe(el);
    });
  }

  /* ══════════════════════════════════════════════════════════
     BACK TO TOP
  ══════════════════════════════════════════════════════════ */
  /* ══════════════════════════════════════════════════════════
     05. MENTORS 3D INTERACTIVE FLIPBOOK (15 PAGES)
     Editorial physical page turn animation with 3D perspective
  ══════════════════════════════════════════════════════════ */
  function initMentorsFlipbook() {
    const book = document.getElementById("flipbook-book");
    const prevBtn = document.getElementById("flipbook-prev-btn");
    const nextBtn = document.getElementById("flipbook-next-btn");
    const pages = Array.from(document.querySelectorAll(".flipbook-page"));
    const currentNumEl = document.getElementById("flip-current-page");
    const progressFill = document.getElementById("flip-progress-fill");

    if (!book || pages.length === 0) return;

    let currentPage = 0;
    const totalPages = pages.length;
    let isFlipping = false;

    // Apply initial stacking indices and subtle fan-out rotations
    pages.forEach((page, idx) => {
      page.style.setProperty("--page-index", idx);
      const rot = -(idx * 0.28);
      page.style.setProperty("--rot-deg", rot + "deg");
      page.style.zIndex = totalPages - idx;
    });

    function updateControls() {
      if (currentNumEl) {
        currentNumEl.textContent = String(currentPage + 1).padStart(2, "0");
      }
      if (progressFill) {
        progressFill.style.width = ((currentPage + 1) / totalPages * 100) + "%";
      }
      if (prevBtn) {
        prevBtn.disabled = currentPage === 0;
        prevBtn.setAttribute("aria-disabled", String(currentPage === 0));
      }
      if (nextBtn) {
        nextBtn.disabled = currentPage >= totalPages - 1;
        nextBtn.setAttribute("aria-disabled", String(currentPage >= totalPages - 1));
      }
    }

    function flipForward() {
      if (currentPage >= totalPages - 1 || isFlipping) return;
      isFlipping = true;

      const pageToFlip = pages[currentPage];
      pageToFlip.classList.add("is-flipping");
      pageToFlip.classList.add("is-flipped");

      currentPage++;
      updateControls();

      setTimeout(() => {
        pageToFlip.classList.remove("is-flipping");
        isFlipping = false;
      }, 920);
    }

    function flipBackward() {
      if (currentPage <= 0 || isFlipping) return;
      isFlipping = true;

      currentPage--;
      const pageToUnflip = pages[currentPage];
      pageToUnflip.classList.add("is-flipping");
      pageToUnflip.classList.remove("is-flipped");

      updateControls();

      setTimeout(() => {
        pageToUnflip.classList.remove("is-flipping");
        isFlipping = false;
      }, 920);
    }

    if (nextBtn) nextBtn.addEventListener("click", flipForward);
    if (prevBtn) prevBtn.addEventListener("click", flipBackward);

    // Click directly on book: right side turns forward, left side turns back
    book.addEventListener("click", (e) => {
      const rect = book.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      if (clickX > rect.width * 0.42) {
        flipForward();
      } else {
        flipBackward();
      }
    });

    // Keyboard navigation when book or section is active
    book.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
        e.preventDefault();
        flipForward();
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        flipBackward();
      }
    });

    // Touch Swipe Gestures for Mobile / Tablet
    let touchStartX = 0;
    let touchStartY = 0;

    book.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches && e.touches[0]) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
      },
      { passive: true }
    );

    book.addEventListener(
      "touchend",
      (e) => {
        if (e.changedTouches && e.changedTouches[0]) {
          const deltaX = e.changedTouches[0].clientX - touchStartX;
          const deltaY = e.changedTouches[0].clientY - touchStartY;
          if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
            if (deltaX < 0) {
              flipForward();
            } else {
              flipBackward();
            }
          }
        }
      },
      { passive: true }
    );

    updateControls();
  }

  function initBackToTop() {
    const btn = $("#back-to-top");
    if (!btn) return;

    metricsCache.nav.backToTopBtn = btn;
    btn.addEventListener("click", () => scrollToTarget(0));
  }

  /* ══════════════════════════════════════════════════════════
     FOOTER YEAR
  ══════════════════════════════════════════════════════════ */
  function setFooterYear() {
    const el = $("#footer-year");
    if (el) el.textContent = new Date().getFullYear();
  }

  /* ── Utility ──────────────────────────────────────────────── */
  function setText(selector, value) {
    const el = $(selector);
    if (el) el.textContent = value;
  }

})();
