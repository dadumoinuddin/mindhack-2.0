/**
 * ============================================================
 *  MindHack 2.0 — Cyberpunk Metroverse Background Engine
 *  Background-only atmospheric effects:
 *   - Unified lightweight ambient particle field behind sections
 *   - Section-specific subtle grids, metro routes, light beams,
 *     nebulae, and dark metropolitan silhouettes
 *   - Strictly non-intrusive: z-index: 1 behind .container (z-index: 2)
 *   - pointer-events: none, zero layout impact, mobile & reduced-motion aware
 * ============================================================
 */
(function () {
  "use strict";

  const REDUCED_MOTION =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const SVG_NS = "http://www.w3.org/2000/svg";

  /* ── Section SVG Templates (Purely Decorative Behind Content) ── */
  const TEMPLATES = {
    countdown: `
      <div class="mv-bg-nebula mv-bg-nebula-countdown mv-bg-parallax" data-speed="0.06">
        <span class="mv-light-orb mv-orb-violet"></span>
        <span class="mv-light-orb mv-orb-blue"></span>
      </div>
      <div class="mv-bg-grid mv-bg-grid-digital"></div>
      <div class="mv-bg-scanbeam"></div>
    `,

    stats: `
      <div class="mv-bg-nebula mv-bg-nebula-stats"></div>
      <svg class="mv-bg-svg mv-bg-metro-routes mv-bg-parallax" data-speed="0.04"
           viewBox="0 0 1600 420" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="${SVG_NS}">
        <defs>
          <linearGradient id="mv-route-grad-a" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#873BFF" stop-opacity="0" />
            <stop offset="22%" stop-color="#873BFF" stop-opacity="0.34" />
            <stop offset="55%" stop-color="#C9B6FF" stop-opacity="0.28" />
            <stop offset="82%" stop-color="#D946EF" stop-opacity="0.30" />
            <stop offset="100%" stop-color="#873BFF" stop-opacity="0" />
          </linearGradient>
          <linearGradient id="mv-route-grad-b" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#4C5DD7" stop-opacity="0" />
            <stop offset="30%" stop-color="#4C5DD7" stop-opacity="0.30" />
            <stop offset="70%" stop-color="#A855F7" stop-opacity="0.26" />
            <stop offset="100%" stop-color="#4C5DD7" stop-opacity="0" />
          </linearGradient>
          <radialGradient id="mv-node-halo">
            <stop offset="0%" stop-color="#C9B6FF" stop-opacity="0.7" />
            <stop offset="45%" stop-color="#873BFF" stop-opacity="0.28" />
            <stop offset="100%" stop-color="#873BFF" stop-opacity="0" />
          </radialGradient>
        </defs>

        <!-- Primary interconnected chamfered metro transit corridors -->
        <path d="M-40 112 H260 L328 176 H640 L710 118 H1060 L1145 184 H1640"
              stroke="url(#mv-route-grad-a)" stroke-width="1.3" />
        <path d="M-40 286 H310 L390 218 H785 L865 288 H1245 L1335 212 H1640"
              stroke="url(#mv-route-grad-b)" stroke-width="1.2" />
        <path d="M180 420 L290 310 H545 L625 235 H970 L1050 315 H1390 L1500 420"
              stroke="#A855F7" stroke-opacity="0.14" stroke-width="1" />
        <path d="M410 0 L485 88 H845 L920 148 H1290 L1385 68"
              stroke="#4C5DD7" stroke-opacity="0.13" stroke-width="1" />

        <!-- Subtle travelling energy pulse along routes -->
        <path class="mv-route-signal"
              d="M-40 112 H260 L328 176 H640 L710 118 H1060 L1145 184 H1640"
              stroke="#C9B6FF" stroke-opacity="0.32" stroke-width="1.6"
              stroke-dasharray="28 190" />
        <path class="mv-route-signal mv-route-signal-slow"
              d="M-40 286 H310 L390 218 H785 L865 288 H1245 L1335 212 H1640"
              stroke="#22D3EE" stroke-opacity="0.22" stroke-width="1.4"
              stroke-dasharray="22 230" />

        <!-- Glowing metro connection nodes behind statistics cards -->
        <g class="mv-metro-nodes">
          <circle cx="260" cy="112" r="14" fill="url(#mv-node-halo)" class="mv-node-pulse" />
          <circle cx="260" cy="112" r="2.6" fill="#C9B6FF" fill-opacity="0.65" />

          <circle cx="640" cy="176" r="16" fill="url(#mv-node-halo)" class="mv-node-pulse mv-delay-1" />
          <circle cx="640" cy="176" r="2.8" fill="#A855F7" fill-opacity="0.7" />

          <circle cx="710" cy="118" r="12" fill="url(#mv-node-halo)" class="mv-node-pulse mv-delay-2" />
          <circle cx="710" cy="118" r="2.4" fill="#22D3EE" fill-opacity="0.55" />

          <circle cx="1145" cy="184" r="16" fill="url(#mv-node-halo)" class="mv-node-pulse mv-delay-1" />
          <circle cx="1145" cy="184" r="2.8" fill="#D946EF" fill-opacity="0.6" />

          <circle cx="390" cy="218" r="14" fill="url(#mv-node-halo)" class="mv-node-pulse mv-delay-2" />
          <circle cx="390" cy="218" r="2.5" fill="#C9B6FF" fill-opacity="0.6" />

          <circle cx="785" cy="218" r="15" fill="url(#mv-node-halo)" class="mv-node-pulse" />
          <circle cx="785" cy="218" r="2.6" fill="#873BFF" fill-opacity="0.7" />

          <circle cx="1245" cy="288" r="14" fill="url(#mv-node-halo)" class="mv-node-pulse mv-delay-2" />
          <circle cx="1245" cy="288" r="2.5" fill="#4C5DD7" fill-opacity="0.65" />
        </g>
      </svg>
    `,

    about: `
      <div class="mv-bg-nebula mv-bg-nebula-about mv-bg-parallax" data-speed="0.06">
        <span class="mv-nebula-cloud mv-cloud-purple"></span>
        <span class="mv-nebula-cloud mv-cloud-magenta"></span>
      </div>
      <div class="mv-bg-grid mv-bg-grid-architectural"></div>
      <svg class="mv-bg-svg mv-bg-about-rings mv-bg-parallax" data-speed="0.03"
           viewBox="0 0 1440 720" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="${SVG_NS}">
        <circle cx="1080" cy="360" r="265" stroke="#873BFF" stroke-opacity="0.11" stroke-width="1" stroke-dasharray="6 10" />
        <circle cx="1080" cy="360" r="195" stroke="#C9B6FF" stroke-opacity="0.08" stroke-width="1" />
        <circle cx="1080" cy="360" r="340" stroke="#D946EF" stroke-opacity="0.06" stroke-width="1" stroke-dasharray="18 28" />
        <path d="M840 120 H1340 M840 600 H1340" stroke="#873BFF" stroke-opacity="0.08" stroke-width="1" />
      </svg>
    `,

    highlights: `
      <div class="mv-bg-spotlights mv-bg-parallax" data-speed="0.05">
        <span class="mv-spotlight mv-spot-left"></span>
        <span class="mv-spotlight mv-spot-right"></span>
        <span class="mv-spotlight mv-spot-floor"></span>
      </div>
      <div class="mv-bg-horizon-strata"></div>
    `,

    mentors: `
      <div class="mv-bg-nebula mv-bg-nebula-mentors"></div>
      <svg class="mv-bg-svg mv-bg-mentors-pattern mv-bg-parallax" data-speed="0.03"
           viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="${SVG_NS}">
        <defs>
          <pattern id="mv-hex-blueprint" width="96" height="84" patternUnits="userSpaceOnUse">
            <path d="M24 0 L72 0 L96 42 L72 84 L24 84 L0 42 Z"
                  stroke="#A855F7" stroke-opacity="0.075" stroke-width="0.9" fill="none" />
            <circle cx="48" cy="42" r="1.1" fill="#C9B6FF" fill-opacity="0.16" />
          </pattern>
          <radialGradient id="mv-blueprint-mask" cx="50%" cy="54%" r="55%">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="1" />
            <stop offset="68%" stop-color="#ffffff" stop-opacity="0.45" />
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
          </radialGradient>
          <mask id="mv-mentors-radial-mask">
            <rect width="1600" height="900" fill="url(#mv-blueprint-mask)" />
          </mask>
        </defs>
        <rect width="1600" height="900" fill="url(#mv-hex-blueprint)" mask="url(#mv-mentors-radial-mask)" />
        <!-- Faint orbital stage arcs framing behind the notebook -->
        <circle cx="800" cy="480" r="390" stroke="#873BFF" stroke-opacity="0.12" stroke-width="1" stroke-dasharray="10 16" />
        <circle cx="800" cy="480" r="465" stroke="#C9B6FF" stroke-opacity="0.07" stroke-width="1" />
      </svg>
    `,

    contact: `
      <div class="mv-bg-nebula mv-bg-nebula-contact"></div>
      <svg class="mv-bg-svg mv-bg-city-skyline mv-bg-parallax" data-speed="0.04"
           viewBox="0 0 1600 320" preserveAspectRatio="xMidYMax slice" fill="none" xmlns="${SVG_NS}">
        <defs>
          <linearGradient id="mv-contact-sky-far" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#1D0B3B" stop-opacity="0.58" />
            <stop offset="65%" stop-color="#0D061C" stop-opacity="0.88" />
            <stop offset="100%" stop-color="#05030B" stop-opacity="1" />
          </linearGradient>
          <linearGradient id="mv-contact-sky-near" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#140729" stop-opacity="0.86" />
            <stop offset="100%" stop-color="#05030B" stop-opacity="1" />
          </linearGradient>
          <linearGradient id="mv-contact-spire" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#C9B6FF" stop-opacity="0.32" />
            <stop offset="55%" stop-color="#873BFF" stop-opacity="0.16" />
            <stop offset="100%" stop-color="#873BFF" stop-opacity="0" />
          </linearGradient>
        </defs>

        <!-- Distant atmospheric silhouette -->
        <path d="M0 320 V195 H58 V152 H112 V208 H165 V125 L178 96 L191 125 V190 H245 V140 H305 V215 H360 V165 H422 V230 H485 V138 L508 112 H550 V222 H635 V178 H705 V238 H885 V228 H945 V158 H1012 V224 H1072 V116 L1096 86 L1120 116 V202 H1175 V150 H1235 V218 H1295 V105 H1352 V186 H1408 V128 L1426 88 L1444 128 V210 H1510 V164 H1562 V220 H1600 V320 Z"
              fill="url(#mv-contact-sky-far)" />

        <!-- Closer dark cyberpunk towers along lower edge -->
        <path d="M0 320 V226 H86 V176 H142 V242 H214 V188 H274 V260 H354 V212 H430 V268 H520 V248 H640 V280 H960 V272 H1045 V216 H1118 V264 H1198 V192 H1272 V252 H1358 V174 H1430 V244 H1520 V206 H1600 V320 Z"
              fill="url(#mv-contact-sky-near)" stroke="#873BFF" stroke-opacity="0.12" stroke-width="1" />

        <!-- Subtle vertical cyber trims -->
        <rect x="177" y="108" width="1.5" height="125" fill="url(#mv-contact-spire)" />
        <rect x="508" y="118" width="1.5" height="115" fill="url(#mv-contact-spire)" />
        <rect x="1095" y="96" width="1.5" height="135" fill="url(#mv-contact-spire)" />
        <rect x="1425" y="98" width="1.5" height="140" fill="url(#mv-contact-spire)" />

        <!-- Minimal distant skyline lights -->
        <g fill="#C9B6FF" fill-opacity="0.24">
          <rect x="98" y="190" width="10" height="2" />
          <rect x="114" y="190" width="6" height="2" />
          <rect x="228" y="204" width="12" height="2" />
          <rect x="1062" y="232" width="14" height="2" />
          <rect x="1216" y="208" width="12" height="2" />
          <rect x="1376" y="192" width="14" height="2" />
        </g>

        <!-- Faint elevated metro corridor trim -->
        <rect x="0" y="286" width="1600" height="1.2" fill="#873BFF" fill-opacity="0.22" />
      </svg>
    `,

    domains: `
      <div class="mv-bg-nebula mv-bg-nebula-domains"></div>
      <div class="mv-bg-grid mv-bg-grid-digital"></div>
      <svg class="mv-bg-svg mv-bg-circuit-geo mv-bg-parallax" data-speed="0.04"
           viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="${SVG_NS}">
        <defs>
          <pattern id="mv-circuit-tile" width="160" height="160" patternUnits="userSpaceOnUse">
            <path d="M0 80 H48 L64 64 H112 L128 80 H160" stroke="#873BFF" stroke-opacity="0.09" stroke-width="1" />
            <path d="M80 0 V42 L96 58 V116 L80 132 V160" stroke="#4C5DD7" stroke-opacity="0.075" stroke-width="1" />
            <circle cx="64" cy="64" r="2" fill="#A855F7" fill-opacity="0.18" />
            <circle cx="128" cy="80" r="1.8" fill="#22D3EE" fill-opacity="0.14" />
          </pattern>
        </defs>
        <rect width="1600" height="900" fill="url(#mv-circuit-tile)" />
      </svg>
    `,

    prizes: `
      <div class="mv-bg-nebula mv-bg-nebula-prizes"></div>
      <div class="mv-bg-beams mv-bg-parallax" data-speed="0.05">
        <span class="mv-beam mv-beam-left"></span>
        <span class="mv-beam mv-beam-center"></span>
        <span class="mv-beam mv-beam-right"></span>
      </div>
      <div class="mv-bg-grid mv-bg-grid-subtle"></div>
    `,

    sponsors: `
      <div class="mv-bg-nebula mv-bg-nebula-sponsors"></div>
      <svg class="mv-bg-svg mv-bg-geo-lattice mv-bg-parallax" data-speed="0.035"
           viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="${SVG_NS}">
        <defs>
          <pattern id="mv-diamond-lattice" width="120" height="120" patternUnits="userSpaceOnUse">
            <path d="M60 8 L112 60 L60 112 L8 60 Z" stroke="#A855F7" stroke-opacity="0.075" stroke-width="0.9" />
            <path d="M60 28 L92 60 L60 92 L28 60 Z" stroke="#C9B6FF" stroke-opacity="0.045" stroke-width="0.8" />
            <circle cx="60" cy="60" r="1.4" fill="#D946EF" fill-opacity="0.16" />
          </pattern>
        </defs>
        <rect width="1600" height="900" fill="url(#mv-diamond-lattice)" />
      </svg>
    `,

    pageHero: `
      <div class="mv-bg-nebula mv-bg-nebula-hero"></div>
      <div class="mv-bg-grid mv-bg-grid-digital"></div>
    `,

    subtleGrid: `
      <div class="mv-bg-nebula mv-bg-nebula-subtle"></div>
      <div class="mv-bg-grid mv-bg-grid-subtle"></div>
    `,

    footer: `
      <div class="mv-bg-footer-glow"></div>
    `,
  };

  /* ── Inject Decorative Section Backdrops ─────────────────── */
  function attachLayer(el, themeKey) {
    if (!el || el.querySelector(":scope > .mv-bg-layer")) return;
    el.classList.add("mv-bg-host", `mv-bg-theme-${themeKey}`);

    const layer = document.createElement("div");
    layer.className = "mv-bg-layer";
    layer.setAttribute("aria-hidden", "true");
    layer.innerHTML = TEMPLATES[themeKey] || TEMPLATES.subtleGrid;
    el.prepend(layer);
  }

  function initSectionBackdrops() {
    const selectors = [
      ["#countdown", "countdown"],
      ["#event-stats", "stats"],
      ["#about", "about"],
      ["#highlights", "highlights"],
      ["#mentors", "mentors"],
      ["#contact", "contact"],
      [".domains-section", "domains"],
      [".podium-section", "prizes"],
      [".sponsors-showcase-section", "sponsors"],
      [".page-hero, .guide-page-hero", "pageHero"],
      [".rules-section, .how-section, .faq-section", "subtleGrid"],
      [".footer", "footer"],
    ];

    selectors.forEach(([sel, theme]) => {
      document.querySelectorAll(sel).forEach((el) => attachLayer(el, theme));
    });

    // Subpage primary content sections (hackathon.html, techfest.html, refreshments.html)
    const path = (window.location.pathname || "").toLowerCase();
    document.querySelectorAll("main section, body > section.section").forEach((sec) => {
      if (sec.id === "hero" || sec.classList.contains("mv-bg-host")) return;
      if (path.includes("hackathon")) attachLayer(sec, "domains");
      else attachLayer(sec, "subtleGrid");
    });
  }

  /* ── Lightweight Ambient Particle Canvas Behind Sections ─── */
  function initUniverseParticles() {
    if (document.getElementById("mv-universe-canvas")) return;

    const canvas = document.createElement("canvas");
    canvas.id = "mv-universe-canvas";
    canvas.className = "mv-universe-canvas";
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const palette = [
      "rgba(135, 59, 255, ",  // Neon violet
      "rgba(168, 85, 247, ",  // Purple
      "rgba(201, 182, 255, ", // Lavender
      "rgba(217, 70, 239, ",  // Magenta (sparingly)
      "rgba(96, 165, 250, ",  // Muted cyber blue
    ];

    let width = 0;
    let height = 0;
    let particles = [];
    let rafId = null;
    let lastTime = 0;
    let heroFullyCoversScreen = false;

    const heroEl = document.getElementById("hero");

    function createParticle(randomY) {
      const depth = Math.random();
      const roll = Math.random();
      let colorPrefix = palette[1];
      if (roll < 0.34) colorPrefix = palette[0];
      else if (roll < 0.64) colorPrefix = palette[1];
      else if (roll < 0.84) colorPrefix = palette[2];
      else if (roll < 0.93) colorPrefix = palette[4]; // occasional soft blue
      else colorPrefix = palette[3];                  // occasional magenta

      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : height + 10,
        radius: 0.65 + depth * 1.45,
        vy: -(5 + depth * 14),
        vx: (Math.random() - 0.5) * 4.5,
        alpha: 0.14 + depth * 0.34,
        phase: Math.random() * Math.PI * 2,
        twinkleSpeed: 0.6 + Math.random() * 1.1,
        glow: depth > 0.62,
        colorPrefix,
      };
    }

    function drawStaticFrame() {
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (p.glow) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * 3.1, 0, Math.PI * 2);
          ctx.fillStyle = `${p.colorPrefix}${(p.alpha * 0.18).toFixed(3)})`;
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `${p.colorPrefix}${p.alpha.toFixed(2)})`;
        ctx.fill();
      }
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, window.innerWidth);
      height = Math.max(1, window.innerHeight);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = width < 768 ? 14 : 34;
      if (particles.length !== targetCount) {
        particles = Array.from({ length: targetCount }, () => createParticle(true));
      }
      if (REDUCED_MOTION) {
        drawStaticFrame();
      }
    }

    function tick(now) {
      if (document.hidden || heroFullyCoversScreen || REDUCED_MOTION) {
        rafId = null;
        lastTime = 0;
        return;
      }

      if (!lastTime) lastTime = now;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += dt * p.twinkleSpeed;
        p.x += (p.vx + Math.sin(p.phase) * 3.2) * dt;
        p.y += p.vy * dt;

        if (p.y < -12) {
          particles[i] = createParticle(false);
          continue;
        }
        if (p.x < -12) p.x = width + 8;
        else if (p.x > width + 12) p.x = -8;

        const twinkle = 0.72 + 0.28 * Math.sin(p.phase * 1.4);
        const curAlpha = p.alpha * twinkle;

        if (p.glow) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * 3.0, 0, Math.PI * 2);
          ctx.fillStyle = `${p.colorPrefix}${(curAlpha * 0.17).toFixed(3)})`;
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `${p.colorPrefix}${curAlpha.toFixed(3)})`;
        ctx.fill();
      }

      rafId = requestAnimationFrame(tick);
    }

    function start() {
      if (REDUCED_MOTION || rafId !== null || document.hidden || heroFullyCoversScreen) return;
      lastTime = 0;
      rafId = requestAnimationFrame(tick);
    }

    function stop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTime = 0;
    }

    // Pause universe canvas while #hero completely covers the viewport to avoid redundant rendering
    function syncHeroVisibility() {
      if (!heroEl) {
        heroFullyCoversScreen = false;
        return;
      }
      const rect = heroEl.getBoundingClientRect();
      heroFullyCoversScreen = rect.bottom >= window.innerHeight - 2;
      if (heroFullyCoversScreen) stop();
      else start();
    }

    resize();
    window.addEventListener("resize", resize, { passive: true });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) stop();
      else syncHeroVisibility();
    });

    if (heroEl) {
      window.addEventListener("scroll", syncHeroVisibility, { passive: true });
      syncHeroVisibility();
    } else if (!REDUCED_MOTION) {
      start();
    }
  }

  /* ── Subtle Scroll Parallax for Desktop Atmospheric Layers ─ */
  function initSubtleParallax() {
    if (REDUCED_MOTION) return;
    if (window.innerWidth < 900) return;

    const layers = Array.from(document.querySelectorAll(".mv-bg-parallax"));
    if (!layers.length) return;

    let rafPending = false;

    function update() {
      rafPending = false;
      const vh = window.innerHeight || 900;
      for (let i = 0; i < layers.length; i++) {
        const el = layers[i];
        const host = el.closest(".mv-bg-host");
        if (!host) continue;
        const rect = host.getBoundingClientRect();
        if (rect.bottom < -100 || rect.top > vh + 100) continue;

        const speed = parseFloat(el.getAttribute("data-speed")) || 0.04;
        const centerOffset = (rect.top + rect.height * 0.5 - vh * 0.5) / vh;
        const shift = Math.max(-22, Math.min(22, -centerOffset * speed * 420));
        el.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`;
      }
    }

    function onScroll() {
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(update);
      }
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    update();
  }

  /* ── Boot ─────────────────────────────────────────────────── */
  function boot() {
    initSectionBackdrops();
    initUniverseParticles();
    initSubtleParallax();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
