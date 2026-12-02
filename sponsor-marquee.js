/* ==========================================================
   MindHack 2.0 — Reusable Sponsor Logo Marquee
   - Reads confirmed sponsors from window.MINDHACK_CONFIG.sponsors
   - Hides completely when all sponsor category arrays are empty
   - Duplicates track dynamically for a mathematically seamless CSS loop
   - Reusable on sponsors.html, index.html, or any [data-sponsor-marquee] mount
========================================================== */
(function () {
  "use strict";

  const CATEGORY_BUCKETS = [
    { keys: ["titleSponsor", "titleSponsors"], label: "Title Sponsors" },
    { keys: ["goldSponsors", "goldSponsor"], label: "Gold Sponsors" },
    { keys: ["silverSponsors", "silverSponsor"], label: "Silver Sponsors" },
    { keys: ["communityPartners", "communityPartner"], label: "Community Partners" },
  ];

  const SAFE_URL_PROTOCOLS = new Set(["http:", "https:"]);
  const MAX_REPEAT_SETS = 12;

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeUrl(rawUrl) {
    if (typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim();
    if (!trimmed) return "";

    if (/^(\/|\.\.?\/)/.test(trimmed)) {
      return trimmed;
    }

    try {
      const parsed = new URL(trimmed, window.location.origin);
      return SAFE_URL_PROTOCOLS.has(parsed.protocol) ? parsed.href : "";
    } catch (_) {
      return "";
    }
  }

  function sanitizeLogoPath(rawLogo) {
    if (typeof rawLogo !== "string") return "";
    const trimmed = rawLogo.trim();
    if (!trimmed) return "";
    if (/^\s*javascript:/i.test(trimmed)) return "";
    return trimmed;
  }

  function normalizeEntry(entry, defaultCategory) {
    if (!entry || typeof entry !== "object") return null;

    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    const logo = sanitizeLogoPath(entry.logo || entry.logo_url || entry.logoPath || "");
    if (!name || !logo) return null;

    const url = sanitizeUrl(entry.url || entry.website_url || entry.website || "");
    const category =
      typeof entry.category === "string" && entry.category.trim()
        ? entry.category.trim()
        : defaultCategory;

    return {
      name,
      logo,
      url,
      category,
      invert: Boolean(entry.invert),
    };
  }

  function normalizeSponsors(source) {
    if (!source) return [];

    if (Array.isArray(source)) {
      return source
        .map((item) => normalizeEntry(item, "Partner"))
        .filter(Boolean);
    }

    if (typeof source !== "object") return [];

    const normalized = [];
    CATEGORY_BUCKETS.forEach(({ keys, label }) => {
      for (const key of keys) {
        const list = source[key];
        if (!Array.isArray(list) || list.length === 0) continue;
        list.forEach((item) => {
          const entry = normalizeEntry(item, label);
          if (entry) normalized.push(entry);
        });
        break;
      }
    });

    return normalized;
  }

  function createLogoMarkup(sponsor, isClone) {
    const imgClass = sponsor.invert
      ? "sponsor-marquee-logo is-inverted"
      : "sponsor-marquee-logo";
    const altText = isClone ? "" : escapeHtml(sponsor.name);
    const imgTag = `<img src="${escapeHtml(sponsor.logo)}" alt="${altText}" class="${imgClass}" loading="eager" decoding="async" draggable="false" />`;

    if (sponsor.url) {
      const tabAttr = isClone ? ' tabindex="-1" aria-hidden="true"' : "";
      const label = `${sponsor.name}${sponsor.category ? ` (${sponsor.category})` : ""}`;
      return `
        <li class="sponsor-marquee-item" data-category="${escapeHtml(sponsor.category)}">
          <a href="${escapeHtml(sponsor.url)}" class="sponsor-marquee-link" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"${tabAttr}>
            ${imgTag}
          </a>
        </li>`;
    }

    return `
      <li class="sponsor-marquee-item" data-category="${escapeHtml(sponsor.category)}" title="${escapeHtml(sponsor.name)}">
        <span class="sponsor-marquee-static">
          ${imgTag}
        </span>
      </li>`;
  }

  function buildGroupHtml(sponsors, repeatCount, isClone) {
    const items = [];
    for (let i = 0; i < repeatCount; i += 1) {
      for (let j = 0; j < sponsors.length; j += 1) {
        items.push(createLogoMarkup(sponsors[j], isClone));
      }
    }
    return items.join("");
  }

  function hideMount(mount) {
    mount.hidden = true;
    mount.setAttribute("aria-hidden", "true");
    mount.innerHTML = "";
  }

  function mountMarquee(mount, sponsorsInput) {
    if (!mount) return;

    // Clean up any previous resize observer attached to this mount
    if (typeof mount._sponsorMarqueeCleanup === "function") {
      mount._sponsorMarqueeCleanup();
      mount._sponsorMarqueeCleanup = null;
    }

    const configSource =
      sponsorsInput !== undefined
        ? sponsorsInput
        : window.MINDHACK_CONFIG && window.MINDHACK_CONFIG.sponsors;

    const sponsors = normalizeSponsors(configSource);
    if (sponsors.length === 0) {
      hideMount(mount);
      return;
    }

    const heading =
      mount.getAttribute("data-marquee-heading") || "Official Sponsors & Partners";
    const customDuration = mount.getAttribute("data-marquee-duration") || "";
    const durationStyle = customDuration
      ? ` style="--sponsor-marquee-duration: ${escapeHtml(customDuration)};"`
      : "";

    mount.hidden = false;
    mount.removeAttribute("aria-hidden");
    mount.innerHTML = `
      <div class="sponsor-marquee-band" role="region" aria-label="${escapeHtml(heading)}"${durationStyle}>
        <div class="sponsor-marquee-ambient" aria-hidden="true"></div>
        <div class="sponsor-marquee-header">
          <span class="sponsor-marquee-eyebrow">${escapeHtml(heading)}</span>
        </div>
        <div class="sponsor-marquee-viewport">
          <div class="sponsor-marquee-track">
            <ul class="sponsor-marquee-group" role="list"></ul>
            <ul class="sponsor-marquee-group sponsor-marquee-group-clone" aria-hidden="true"></ul>
          </div>
        </div>
      </div>
    `;

    const viewport = mount.querySelector(".sponsor-marquee-viewport");
    const track = mount.querySelector(".sponsor-marquee-track");
    const primaryGroup = mount.querySelector(".sponsor-marquee-group");
    const cloneGroup = mount.querySelector(".sponsor-marquee-group-clone");
    if (!viewport || !track || !primaryGroup || !cloneGroup) return;

    let currentRepeats = 1;
    let rafId = 0;

    function syncGroups(repeatCount) {
      currentRepeats = repeatCount;
      primaryGroup.innerHTML = buildGroupHtml(sponsors, repeatCount, false);
      cloneGroup.innerHTML = buildGroupHtml(sponsors, repeatCount, true);
      attachImageListeners();
    }

    function computeAndApplyRepeats() {
      const viewportWidth = viewport.clientWidth || window.innerWidth || 1280;
      const groupWidth = primaryGroup.scrollWidth;
      if (!groupWidth || currentRepeats <= 0) return;

      const singleSetWidth = groupWidth / currentRepeats;
      if (singleSetWidth <= 0) return;

      const desiredGroupWidth = Math.max(viewportWidth * 1.25, 1440);
      const neededRepeats = Math.min(
        MAX_REPEAT_SETS,
        Math.max(1, Math.ceil(desiredGroupWidth / singleSetWidth))
      );

      if (neededRepeats !== currentRepeats) {
        syncGroups(neededRepeats);
      }
    }

    function scheduleMeasure() {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        computeAndApplyRepeats();
      });
    }

    function attachImageListeners() {
      const imgs = primaryGroup.querySelectorAll("img");
      imgs.forEach((img) => {
        if (img.dataset.marqueeBound) return;
        img.dataset.marqueeBound = "1";
        if (!img.complete) {
          img.addEventListener("load", scheduleMeasure, { once: true });
        }
        img.addEventListener(
          "error",
          () => {
            const li = img.closest(".sponsor-marquee-item");
            if (!li) return;
            const index = Array.prototype.indexOf.call(primaryGroup.children, li);
            if (index >= 0) {
              const baseIdx = index % sponsors.length;
              for (let k = baseIdx; k < primaryGroup.children.length; k += sponsors.length) {
                primaryGroup.children[k].style.display = "none";
                if (cloneGroup.children[k]) {
                  cloneGroup.children[k].style.display = "none";
                }
              }
            } else {
              li.style.display = "none";
            }

            const anyVisible = Array.prototype.some.call(
              primaryGroup.children,
              (node) => node.style.display !== "none"
            );
            if (!anyVisible) {
              if (typeof mount._sponsorMarqueeCleanup === "function") {
                mount._sponsorMarqueeCleanup();
                mount._sponsorMarqueeCleanup = null;
              }
              hideMount(mount);
              return;
            }
            scheduleMeasure();
          },
          { once: true }
        );
      });
    }

    syncGroups(1);
    scheduleMeasure();

    let resizeObserver = null;
    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(scheduleMeasure);
      resizeObserver.observe(viewport);
    } else {
      window.addEventListener("resize", scheduleMeasure, { passive: true });
    }

    mount._sponsorMarqueeCleanup = function cleanup() {
      if (rafId) cancelAnimationFrame(rafId);
      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener("resize", scheduleMeasure);
      }
    };
  }

  function initAll(sponsorsOverride) {
    const mounts = document.querySelectorAll("[data-sponsor-marquee]");
    mounts.forEach((mount) => mountMarquee(mount, sponsorsOverride));
  }

  window.MindHackSponsorMarquee = {
    init: initAll,
    render: mountMarquee,
    normalize: normalizeSponsors,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initAll());
  } else {
    initAll();
  }
})();
