/**
 * MindHack 2.0 — TECHFEST 3D objects (ES module, Three.js r160 via import map)
 * (classic script + dynamic import)
 * Procedural glossy/iridescent objects — no model files to download.
 *
 *   <canvas class="tf-hero-canvas" data-scene="techfest|prompt|robo|crick">
 *   <div class="tf-orb" data-orb="chevron|gear|ball|rings"></div>   (still renders)
 *
 * Performance design (low-end friendly):
 *  - ONE WebGL context per page. Corner orbs are rendered once into images by a
 *    throw-away renderer, then animated with compositor-only CSS.
 *  - No transmission (glass) materials → no extra full-scene render pass.
 *  - Time-based motion (identical speed at 30/60/120/144 Hz, no jumps after stalls).
 *  - Adaptive resolution: if frames run slow, pixel ratio steps down automatically.
 *  - Shaders compiled before the scene fades in → no first-frame hitch.
 *  - Paused off-screen / in background tabs; one still frame under reduced motion.
 */
(async function () {
"use strict";
// Loaded as a CLASSIC script (works even when the page is opened straight from disk via
// file://, where browsers refuse module scripts). Three.js itself comes from the CDN via
// dynamic import(), which the page's import map resolves.
let THREE, RoomEnvironment;
try {
  THREE = await import("three");
  ({ RoomEnvironment } = await import("three/addons/environments/RoomEnvironment.js"));
} catch (err) {
  console.warn("Techfest 3D unavailable (offline?) — keeping CSS orbs.", err);
  document.documentElement.classList.add("tf-no-webgl");
  return;
}

const root = document.documentElement;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const pointer = { x: 0, y: 0 };
window.addEventListener("pointermove", (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
}, { passive: true });

/* ── Materials (shared, created once) ────────────────────── */
const MATS = {};
function glossy(key, color, extra = {}) {
  if (!MATS[key]) {
    MATS[key] = new THREE.MeshPhysicalMaterial({
      color,
      metalness: 0.25,
      roughness: 0.16,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      iridescence: 1,
      iridescenceIOR: 1.35,
      iridescenceThicknessRange: [180, 820],
      envMapIntensity: 1.55,
      ...extra,
    });
  }
  return MATS[key];
}

const BEVEL = { bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 3, curveSegments: 12 };

/* ── Geometry builders ───────────────────────────────────── */
function makeChevron() {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(-0.62, 0.82); s.lineTo(-0.16, 0.82); s.lineTo(0.58, 0);
  s.lineTo(-0.16, -0.82); s.lineTo(-0.62, -0.82); s.lineTo(0.12, 0); s.closePath();
  const chev = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.34, ...BEVEL }),
    glossy("chev", "#8f5bff", { metalness: 0.1, roughness: 0.1 }));
  chev.geometry.center();
  chev.position.x = -0.35;
  const cur = new THREE.Shape();
  cur.moveTo(0, 0); cur.lineTo(0.78, 0); cur.lineTo(0.78, 0.2); cur.lineTo(0, 0.2); cur.closePath();
  const cursor = new THREE.Mesh(new THREE.ExtrudeGeometry(cur, { depth: 0.34, ...BEVEL }), glossy("cursor", "#e254ff"));
  cursor.geometry.center();
  cursor.position.set(0.72, -0.72, 0);
  cursor.userData.blink = true;
  g.add(chev, cursor);
  return g;
}

function makeGear(teeth = 12, rOuter = 1, rInner = 0.8, hole = 0.3, color = "#6d7cff", key = "gear") {
  const s = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    [[rInner, a], [rOuter, a + step * 0.12], [rOuter, a + step * 0.42], [rInner, a + step * 0.54]]
      .forEach(([r, ang], k) => {
        const x = Math.cos(ang) * r, y = Math.sin(ang) * r;
        if (i === 0 && k === 0) s.moveTo(x, y); else s.lineTo(x, y);
      });
  }
  s.closePath();
  const h = new THREE.Path();
  h.absarc(0, 0, hole, 0, Math.PI * 2, true);
  s.holes.push(h);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5;
    const p = new THREE.Path();
    p.absarc(Math.cos(a) * 0.56 * rOuter, Math.sin(a) * 0.56 * rOuter, 0.11 * rOuter, 0, Math.PI * 2, true);
    s.holes.push(p);
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.3, ...BEVEL, curveSegments: 10 });
  geo.center();
  return new THREE.Mesh(geo, glossy(key, color, { metalness: 0.55, roughness: 0.2 }));
}

function makeBall() {
  const g = new THREE.Group();
  const r = 0.85;
  g.add(new THREE.Mesh(new THREE.SphereGeometry(r, 40, 28), glossy("ball", "#c0164f", { metalness: 0.1, roughness: 0.22 })));
  const seamMat = glossy("seam", "#f5f0ff", { metalness: 0.05, roughness: 0.35, iridescence: 0.4 });
  const seam = new THREE.Group();
  seam.add(new THREE.Mesh(new THREE.TorusGeometry(r * 1.004, 0.03, 8, 72), seamMat));
  [-0.075, 0.075].forEach((d) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.sqrt(r * r - d * d) * 1.006, 0.012, 6, 72), seamMat);
    ring.position.z = d;
    seam.add(ring);
  });
  seam.rotation.set(0.35, 0.9, 0);
  g.add(seam);
  return g;
}

function makeRings() {
  const g = new THREE.Group();
  ["#d946ef", "#8f5bff", "#22d3ee"].forEach((c, i) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62 + i * 0.26, 0.055, 14, 84), glossy("ring" + i, c));
    ring.rotation.set(Math.PI / 2.4 + i * 0.5, i * 0.7, 0);
    ring.userData.spin = 0.9 + i * 0.35; // rad/s
    g.add(ring);
  });
  g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 2), glossy("core", "#f0c4ff", { metalness: 0.05, roughness: 0.08 })));
  return g;
}

const BUILDERS = {
  chevron: makeChevron,
  gear: () => makeGear(),
  gearSmall: () => makeGear(9, 0.62, 0.48, 0.18, "#d946ef", "gearSmall"),
  ball: makeBall,
  rings: makeRings,
};

/* ── Layouts: [builder, x, y, z, scale, depth, mode] ──────── */
const LAYOUTS = {
  techfest: {
    // Heading occupies roughly y ∈ [0.35, 1.7]; every object stays below it
    wide: [["chevron", -3.0, -0.5, 0, 0.9, 0.9], ["gear", 3.05, -0.95, -0.4, 0.92, 1.1], ["ball", 0.35, -1.45, 0.6, 0.64, 1.1], ["rings", -0.7, -0.45, -1.6, 0.5, 0.6]],
    tall: [["chevron", -0.72, -0.15, 0, 0.55, 0.6], ["gear", 0.78, 1.0, -0.4, 0.5, 0.7], ["ball", 0.72, -0.95, 0.6, 0.46, 0.8]],
  },
  prompt: {
    wide: [["chevron", 2.4, -0.45, 0, 1.75, 1], ["rings", -3.3, -1.2, -1.5, 0.5, 0.6]],
    tall: [["chevron", 0.35, 0.2, 0, 0.75, 0.7]],
  },
  robo: {
    wide: [["gear", 2.35, -0.55, 0, 1.3, 1], ["gearSmall", 3.95, 0.85, 0.2, 0.95, 1.2, "counter"]],
    tall: [["gear", 0.2, 0.3, 0, 0.75, 0.7], ["gearSmall", 0.98, -0.72, 0.2, 0.45, 0.8, "counter"]],
  },
  crick: {
    wide: [["ball", 2.3, -0.4, 0.3, 1.5, 1], ["rings", 2.3, -0.4, -0.3, 1.45, 0.6]],
    tall: [["ball", 0.25, 0.2, 0.3, 0.72, 0.7], ["rings", 0.25, 0.2, -0.3, 0.7, 0.5]],
  },
};

/* ── Shared lighting/environment setup ───────────────────── */
function setupScene(renderer) {
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  pmrem.dispose();
  [[0xb600a8, 14, [-4, 3, 3]], [0x22d3ee, 9, [5, -2, 2]], [0x873bff, 12, [0, 4, -4]]].forEach(([c, i, p]) => {
    const l = new THREE.PointLight(c, i, 20, 1.6);
    l.position.set(...p);
    scene.add(l);
  });
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));
  return scene;
}

function makeRenderer(canvas, { antialias, alpha = true, preserve = false }) {
  const r = new THREE.WebGLRenderer({ canvas, antialias, alpha, powerPreference: "high-performance", preserveDrawingBuffer: preserve });
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  r.outputColorSpace = THREE.SRGBColorSpace;
  return r;
}

/* ── Hero scene (the only live WebGL context) ────────────── */
function mountHero(canvas) {
  const layout = LAYOUTS[canvas.dataset.scene];
  if (!layout) return;

  const dpr = window.devicePixelRatio || 1;
  // High-DPI screens hide aliasing; skipping MSAA there saves a lot of fill-rate.
  const renderer = makeRenderer(canvas, { antialias: dpr < 1.5 });
  const maxRatio = Math.min(dpr, 1.5);
  let ratio = maxRatio;
  renderer.setPixelRatio(ratio);

  const scene = setupScene(renderer);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, 9);
  const world = new THREE.Group();
  scene.add(world);
  let items = [];
  let layoutKey = "";

  function build(aspect) {
    const key = aspect < 0.9 && layout.tall ? "tall" : "wide";
    if (key === layoutKey) return;
    layoutKey = key;
    items.forEach((it) => world.remove(it.obj));
    items = layout[key].map(([name, x, y, z, s, depth, mode], idx) => {
      const obj = BUILDERS[name]();
      obj.position.set(x, y, z);
      obj.scale.setScalar(s);
      obj.rotation.set(0.25, -0.35 + idx * 0.4, 0);
      world.add(obj);
      return { obj, name, base: new THREE.Vector3(x, y, z), depth, phase: idx * 1.7, dir: mode === "counter" ? -1 : 1 };
    });
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.z = 9 * (camera.aspect < 1 ? 1.15 : 1);
    camera.updateProjectionMatrix();
    build(camera.aspect);
    if (reduceMotion || !running) draw(elapsed, 0);
  }

  const tilt = { x: 0, y: 0 };
  let elapsed = 0;

  function draw(t, dt) {
    // Ease toward pointer + an always-on slow sway so the scene breathes when idle
    const k = 1 - Math.exp(-dt * 4);
    tilt.x += (pointer.y * 0.18 + Math.sin(t * 0.35) * 0.08 - tilt.x) * k;
    tilt.y += (pointer.x * 0.28 + Math.sin(t * 0.27) * 0.14 - tilt.y) * k;
    world.rotation.set(tilt.x, tilt.y, 0);

    for (const it of items) {
      const { obj, base, depth, phase, name, dir } = it;
      obj.position.x = base.x + pointer.x * 0.22 * depth;
      obj.position.y = base.y + Math.sin(t * 1.1 + phase) * 0.2 - pointer.y * 0.16 * depth;
      if (name.startsWith("gear")) {
        obj.rotation.z += dir * 0.75 * dt;                       // clearly spinning
        obj.rotation.y = -0.45 + Math.sin(t * 0.5 + phase) * 0.22;
      } else if (name === "rings") {
        for (const c of obj.children) if (c.userData.spin) c.rotation.z += c.userData.spin * dt;
        obj.rotation.y += 0.25 * dt;
      } else if (name === "ball") {
        obj.rotation.y += 0.9 * dt;
        obj.rotation.x = 0.25 + Math.sin(t * 0.7 + phase) * 0.2;
      } else {                                                   // chevron: rock + blink
        obj.rotation.y = Math.sin(t * 0.8 + phase) * 0.55;
        obj.rotation.x = 0.2 + Math.sin(t * 0.6 + phase) * 0.15;
        for (const m of obj.children) if (m.userData.blink) m.visible = Math.floor(t * 1.8) % 2 === 0;
      }
    }
    renderer.render(scene, camera);
  }

  /* Adaptive resolution: sample frame times, step pixel ratio down when slow. */
  let slowFrames = 0, sampled = 0;
  function adapt(dtMs) {
    if (dtMs > 200) return; // tab switch / stall, not a perf signal
    sampled++;
    if (dtMs > 24) slowFrames++;
    if (sampled >= 45) {
      if (slowFrames / sampled > 0.5 && ratio > 0.75) {
        ratio = Math.max(0.75, +(ratio - 0.25).toFixed(2));
        renderer.setPixelRatio(ratio);
        renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
      }
      sampled = 0;
      slowFrames = 0;
    }
  }

  let running = false, visible = true, last = 0, raf = 0;
  function loop(now) {
    if (!running) return;
    const dtMs = last ? now - last : 16.7;
    last = now;
    const dt = Math.min(dtMs, 50) / 1000;                       // clamp: no teleports after stalls
    elapsed += dt;
    draw(elapsed, dt);
    adapt(dtMs);
    raf = requestAnimationFrame(loop);
  }
  function start() {
    if (running || reduceMotion || !visible || document.hidden) return;
    running = true;
    last = 0;
    raf = requestAnimationFrame(loop);
  }
  function stop() { running = false; cancelAnimationFrame(raf); }

  resize();
  new ResizeObserver(resize).observe(canvas);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([en]) => { visible = en.isIntersecting; visible ? start() : stop(); }, { rootMargin: "80px" }).observe(canvas);
  }
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));

  // Compile every shader up-front, draw once, then crossfade from the CSS orbs.
  renderer.compile(scene, camera);
  draw(0, 0);
  requestAnimationFrame(() => {
    root.classList.add("tf-3d-on");
    start();
  });

  /* Still renders for the corner orbs, made with THIS renderer: same context and
     already-compiled shaders, so it costs a few ms instead of a second context. */
  const snapCam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  snapCam.position.set(0, 0, 5);
  const SNAP_SCALE = { chevron: 1.2, gear: 1.3, ball: 1.5, rings: 1.15 };

  // Renders ONE object, copies the pixels into a 2D canvas (fast, same task), restores
  // the hero immediately; PNG encoding then happens asynchronously off the frame.
  function snapshot(name, done) {
    if (!BUILDERS[name]) return;
    const S = Math.round(256 * Math.min(dpr, 2));
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const obj = BUILDERS[name]();
    obj.scale.setScalar(SNAP_SCALE[name] || 1.2);
    obj.rotation.set(0.35, name === "gear" ? 0.25 : -0.5, name === "chevron" ? 0.1 : 0);
    obj.traverse((m) => { if (m.userData.blink) m.visible = true; });
    renderer.setPixelRatio(1);
    renderer.setSize(S, S, false);
    world.visible = false;
    scene.add(obj);
    renderer.render(scene, snapCam);
    const copy = document.createElement("canvas");
    copy.width = copy.height = S;
    copy.getContext("2d").drawImage(canvas, 0, 0, S, S, 0, 0, S, S);
    scene.remove(obj);
    world.visible = true;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    draw(elapsed, 0);                                  // hero restored before the frame is shown
    copy.toBlob((blob) => blob && done(URL.createObjectURL(blob)), "image/png");
  }

  return { snapshot };
}

/* ── Corner orbs: one still render per idle slot → <img>, animated by CSS ── */
function fillOrbs(hero, orbs) {
  const idle = (fn) => ("requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: 700 }) : setTimeout(fn, 120));
  const next = (i) => {
    if (i >= orbs.length) return;
    idle(() => {
      const el = orbs[i];
      hero.snapshot(el.dataset.orb, (url) => {
        const img = new Image();
        img.alt = "";
        img.decoding = "async";
        img.onload = () => img.classList.add("is-ready");
        img.src = url;
        el.appendChild(img);
      });
      next(i + 1);
    });
  };
  next(0);
}

/* ── Boot (after first paint so text is never blocked) ───── */
function boot() {
  try {
    const canvas = document.querySelector("canvas[data-scene]");
    const hero = canvas ? mountHero(canvas) : null;
    const orbs = Array.from(document.querySelectorAll("[data-orb]"));
    if (hero && orbs.length) {
      // Make them shortly before their section scrolls into view, during idle time
      const run = () => fillOrbs(hero, orbs);
      if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver(([en]) => { if (en.isIntersecting) { io.disconnect(); run(); } }, { rootMargin: "900px 0px" });
        io.observe(orbs[0].parentElement);
      } else run();
    }
    window.__tf3dReady = true;
  } catch (err) {
    console.warn("Techfest 3D disabled:", err);
    root.classList.add("tf-no-webgl");
  }
}

if (document.readyState === "complete") boot();
else window.addEventListener("load", boot, { once: true });
})();
