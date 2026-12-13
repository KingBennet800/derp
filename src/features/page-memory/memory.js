"use strict";
// Derp's page memory, in the web pages you open (never private ones):
//
// - What's new since you last looked: the parts of a page that weren't there
//   on your last visit glow softly, and a chip says how many, taking you from
//   one to the next.
// - Pick up where you left off: long pages remember how far you'd read, and
//   offer to take you back there next time. Your open tabs' spots travel to
//   your paired devices (end-to-end encrypted, like the tabs themselves).
//
// What it keeps stays on this device: for each page, when you last looked, a
// short hash of each paragraph (never the text), and your spot. The same file
// runs in desktop Derp (its page memory extension), Derp for Android and Derp
// for iOS; each defines globalThis.derpMemoryHost first:
//
//   get(key) → Promise<record or null>     set(key, record) → Promise
//   settings: { memory: true } (or a Promise of them)
//   spot(spot or null): your spot, for syncing
(() => {
  const host = globalThis.derpMemoryHost;
  if (!host || window !== window.top || !/^https?:$/.test(location.protocol)) {
    return;
  }
  // Search results change by the minute: nothing there is news.
  if (/^(www\.)?(google\.[a-z.]+|duckduckgo\.com|bing\.com|search\.brave\.com|startpage\.com|ecosia\.org)$/.test(location.hostname)) {
    return;
  }

  const MINUTE = 60 * 1000;
  const HASHES = 600;
  const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, blockquote, dd, figcaption, pre, td";
  const SKIP = "nav, header, footer, aside, form, button, select, menu, [role=navigation], [role=banner], [role=contentinfo], [aria-hidden=true], [hidden]";

  /** The page, without what changes between visits to the same page (#parts, trackers). */
  const key = (() => {
    const url = new URL(location.href);
    url.hash = "";
    // (forEach: in Firefox's content scripts, searchParams can't be iterated directly.)
    const names = [];
    url.searchParams.forEach((value, name) => names.push(name));
    for (const name of names) {
      if (/^(utm_|fbclid$|gclid$|mc_[ce]id$|igshid$|si$|ref_src$)/i.test(name)) {
        url.searchParams.delete(name);
      }
    }
    return "page " + url.href;
  })();

  const words = node => (node.textContent || "").replace(/\s+/g, " ").trim();
  // A paragraph whose time ("5 minutes ago") or count ("1,204 views") moved on
  // isn't new; one with a new number otherwise (a version, a price) is.
  const gist = text =>
    text
      .toLowerCase()
      .replace(/\b\d[\d,.]*\s*(s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?|mo|months?|y|yrs?|years?)\s+ago\b/g, "# ago")
      .replace(/\b\d[\d,.]*\s*[km]?\s+(views?|likes?|comments?|points?|replies|reply|reactions?|shares?|upvotes?|votes?|stars?|forks?)\b/g, "# $1");
  function hash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
  }

  /** The page's paragraphs (and list items, headings…), innermost ones, on screen or below. */
  function blocks() {
    const found = [];
    for (const node of document.querySelectorAll(BLOCKS)) {
      if (found.length >= 1500) {
        break;
      }
      if (node.closest(SKIP) || node.querySelector(BLOCKS) || !node.getClientRects().length) {
        continue;
      }
      const text = words(node);
      if (text.length >= 25) {
        found.push({ node, text, hash: hash(gist(text)) });
      }
    }
    return found;
  }

  // ── Looks: a chip at the bottom of the page, and the new parts' glow ──────

  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TEAL = "#2FD6BE";
  let shelf = null;

  /** The chips' shelf: a shadow root, so the page's styles can't touch it (or it them). */
  function chipShelf() {
    if (shelf?.isConnected) {
      return shelf.shadowRoot;
    }
    shelf = document.createElement("derp-memory");
    // Nothing of the page's styles (all: initial), then its own.
    shelf.style.all = "initial";
    Object.assign(shelf.style, {
      position: "fixed",
      left: "50%",
      bottom: "16px",
      transform: "translateX(-50%)",
      zIndex: "2147483647",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      gap: "8px",
    });
    shelf.attachShadow({ mode: "open" });
    (document.body || document.documentElement).append(shelf);
    return shelf.shadowRoot;
  }

  function chip(icon, text, actions) {
    const root = chipShelf();
    const box = document.createElement("div");
    box.setAttribute("role", "status");
    Object.assign(box.style, {
      display: "flex",
      alignItems: "center",
      gap: "10px",
      maxWidth: "min(92vw, 560px)",
      padding: "8px 8px 8px 14px",
      borderRadius: "999px",
      background: dark ? "#26272B" : "#FFFFFF",
      color: dark ? "#ECECEF" : "#18181B",
      border: `1px solid ${dark ? "#3A3B40" : "#DEDEE3"}`,
      boxShadow: "0 8px 28px rgba(16, 24, 40, 0.18)",
      font: "500 14px/1.3 system-ui, -apple-system, 'Segoe UI', sans-serif",
      pointerEvents: "auto",
      opacity: "0",
      transform: "translateY(12px)",
      transition: still ? "none" : "opacity 220ms ease, transform 320ms cubic-bezier(0.2, 0.9, 0.3, 1.25)",
    });
    const dot = document.createElement("span");
    dot.textContent = icon;
    Object.assign(dot.style, {
      display: "grid",
      placeItems: "center",
      width: "24px",
      height: "24px",
      flex: "none",
      borderRadius: "50%",
      background: "linear-gradient(135deg, #C6F57E, #2FD6BE 45%, #2F6FEB)",
      color: "#fff",
      fontSize: "13px",
    });
    const label = document.createElement("span");
    label.textContent = text;
    Object.assign(label.style, { flex: "1", minWidth: "0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
    box.append(dot, label);
    for (const [name, run, main] of actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = name;
      button.setAttribute("aria-label", name === "×" ? "Dismiss" : name);
      Object.assign(button.style, {
        flex: "none",
        border: "0",
        borderRadius: "999px",
        padding: name === "×" ? "4px 9px" : "5px 12px",
        font: "600 13px/1.2 system-ui, -apple-system, 'Segoe UI', sans-serif",
        cursor: "pointer",
        background: main ? "#2F6FEB" : "transparent",
        color: main ? "#fff" : "inherit",
      });
      button.addEventListener("click", event => {
        event.stopPropagation();
        run(box);
      });
      box.append(button);
    }
    root.append(box);
    // (Laid out first, so it fades in from where it starts.)
    box.getBoundingClientRect();
    box.style.opacity = "1";
    box.style.transform = "none";
    return box;
  }

  function dismiss(box) {
    if (!box?.isConnected) {
      return;
    }
    box.style.opacity = "0";
    box.style.transform = "translateY(12px)";
    setTimeout(() => {
      box.remove();
      if (shelf && !shelf.shadowRoot.childElementCount) {
        shelf.remove();
      }
    }, still ? 0 : 260);
  }

  /** "2 days ago", "3 hours ago", "yesterday"… */
  function ago(at) {
    const minutes = Math.round((Date.now() - at) / MINUTE);
    if (minutes < 60) {
      return `${minutes} minutes ago`;
    }
    const hours = Math.round(minutes / 60);
    if (hours < 24) {
      return hours === 1 ? "an hour ago" : `${hours} hours ago`;
    }
    const days = Math.round(hours / 24);
    if (days === 1) {
      return "yesterday";
    }
    return days < 14 ? `${days} days ago` : `${Math.round(days / 7)} weeks ago`;
  }

  // The new parts' glow, set on the elements themselves (no stylesheet, which
  // a page's Content Security Policy might refuse), and taken off again.
  const GLOW = {
    "box-shadow": `-3px 0 0 0 ${TEAL}`,
    "background-image": `linear-gradient(90deg, rgba(47, 214, 190, ${dark ? 0.22 : 0.14}), rgba(47, 214, 190, 0) 85%)`,
    "border-radius": "3px",
  };
  const glowing = new Map();

  function glow(node) {
    const before = {};
    for (const [name, value] of Object.entries(GLOW)) {
      before[name] = [node.style.getPropertyValue(name), node.style.getPropertyPriority(name)];
      node.style.setProperty(name, value, "important");
    }
    glowing.set(node, before);
  }

  function unglow() {
    for (const [node, before] of glowing) {
      for (const [name, [value, priority]] of Object.entries(before)) {
        if (value) {
          node.style.setProperty(name, value, priority);
        } else {
          node.style.removeProperty(name);
        }
      }
    }
    glowing.clear();
  }

  function flash(node) {
    if (still || !node.animate) {
      return;
    }
    node.animate([{ outline: `2px solid ${TEAL}`, outlineOffset: "4px" }, { outline: "2px solid rgba(47, 214, 190, 0)", outlineOffset: "10px" }], {
      duration: 900,
      easing: "ease-out",
    });
  }

  function show(node) {
    node.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
    flash(node);
  }

  // ── What's new since you last looked ─────────────────────────────────────

  function news(record, found) {
    // Not for a quick reload, a page that's nearly all new (it's moved on, or
    // it's laid out anew), or a page with hardly anything to compare.
    if (!record?.h?.length || Date.now() - record.seen < 10 * MINUTE || found.length < 4) {
      return;
    }
    const seen = new Set(record.h);
    const fresh = found.filter(block => !seen.has(block.hash));
    if (!fresh.length || fresh.length > Math.max(3, found.length / 2)) {
      return;
    }
    const shown = fresh.slice(0, 60).map(block => block.node);
    shown.forEach(glow);
    let next = 0;
    const count = fresh.length === 1 ? "1 new part" : `${fresh.length} new parts`;
    const box = chip("✦", `${count} since you last looked, ${ago(record.seen)}`, [
      [
        "Show",
        found => {
          show(shown[next % shown.length]);
          next++;
          found.querySelector("button").textContent = next < shown.length ? "Next" : "Again";
        },
        true,
      ],
      [
        "×",
        found => {
          unglow();
          dismiss(found);
        },
      ],
    ]);
    // It glows until you dismiss it; the chip steps aside after a while.
    setTimeout(() => next === 0 && dismiss(box), 15000);
  }

  // ── Pick up where you left off ──────────────────────────────────────────

  const long = () => document.documentElement.scrollHeight > innerHeight * 3;

  /** Where you are: how far down (0–1), and the first words of the paragraph at the top. */
  function spotNow() {
    const room = document.documentElement.scrollHeight - innerHeight;
    if (room <= 0) {
      return null;
    }
    const f = Math.round((scrollY / room) * 1000) / 1000;
    let t = "";
    for (const node of document.querySelectorAll("p, li, h2, h3, blockquote")) {
      const box = node.getBoundingClientRect();
      if (box.bottom > 0 && box.top < innerHeight / 2 && !node.closest(SKIP)) {
        const text = words(node);
        if (text.length >= 40) {
          // Whole words, for a link that finds them again (#:~:text=).
          t = text.split(" ").slice(0, 8).join(" ").slice(0, 80);
          break;
        }
      }
    }
    return { f, t, at: Date.now() };
  }

  function jump(spot) {
    const start = spot.t.toLowerCase();
    if (start) {
      for (const node of document.querySelectorAll("p, li, h2, h3, blockquote")) {
        if (words(node).toLowerCase().startsWith(start)) {
          node.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
          flash(node);
          return;
        }
      }
    }
    const room = document.documentElement.scrollHeight - innerHeight;
    scrollTo({ top: spot.f * room, behavior: still ? "auto" : "smooth" });
  }

  function offerSpot(spot) {
    // Not if you're somewhere already: a link to a part of the page, or the
    // page coming back where you were (back and forward do that themselves).
    if (!spot || spot.f < 0.08 || spot.f > 0.92 || location.hash || scrollY > innerHeight / 2 || !long()) {
      return;
    }
    const box = chip("↧", `Pick up where you left off · ${Math.round(spot.f * 100)}%`, [
      [
        "Go",
        found => {
          jump(spot);
          dismiss(found);
        },
        true,
      ],
      ["×", dismiss],
    ]);
    // Reading on from the top yourself, or not wanting it: it steps aside.
    const away = () => {
      if (scrollY > innerHeight) {
        dismiss(box);
        removeEventListener("scroll", away);
      }
    };
    addEventListener("scroll", away, { passive: true });
    setTimeout(() => dismiss(box), 20000);
  }

  // ── Keeping track ────────────────────────────────────────────────────────

  let record = null;
  let seenNow = [];
  let spot = null;
  let dirty = false;

  /** Notes what you've seen of the page ([full]: looking it over again) and your spot. */
  async function save(full) {
    if (!dirty) {
      return;
    }
    dirty = false;
    // What you saw this visit, newest last, so the oldest go first.
    const now = full ? blocks().map(b => b.hash) : [];
    const hashes = [...new Set([...(record?.h || []), ...seenNow, ...now])].slice(-HASHES);
    record = { seen: Date.now(), h: hashes, spot };
    try {
      await host.set(key, record);
    } catch {}
  }

  let moved = 0;
  function scrolled() {
    clearTimeout(moved);
    moved = setTimeout(() => {
      if (!long()) {
        return;
      }
      const now = spotNow();
      // Read to the end (or never really started): nothing to come back to.
      const next = now && now.f >= 0.08 && now.f <= 0.92 ? now : null;
      if (next?.f !== spot?.f) {
        spot = next;
        dirty = true;
        host.spot?.(spot);
        save(false);
      }
    }, 1200);
  }

  async function start() {
    try {
      record = await host.get(key);
    } catch {
      record = null;
    }
    const found = blocks();
    seenNow = found.map(block => block.hash);
    spot = record?.spot || null;
    news(record, found);
    offerSpot(spot);
    if (spot) {
      host.spot?.(spot);
    }
    // Noted at once (an app can be closed without warning), and again as you leave.
    dirty = true;
    save(false);
    addEventListener("scroll", scrolled, { passive: true });
    const leaving = () => {
      dirty = true;
      save(true);
    };
    addEventListener("pagehide", leaving);
    document.addEventListener("visibilitychange", () => document.hidden && leaving());
  }

  // Pages finish filling themselves in a moment after they load; one that
  // loaded in the background waits until you look at it.
  function soon() {
    if (document.hidden) {
      document.addEventListener("visibilitychange", soon, { once: true });
      return;
    }
    setTimeout(start, 1200);
  }
  Promise.resolve(host.settings)
    .then(settings => settings?.memory && soon())
    .catch(() => {});
})();
