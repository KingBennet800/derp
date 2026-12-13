"use strict";
// Calm this page: one tap (desktop Derp's page menu or Alt+Shift+C, the ⋮
// menu on Android and iPhone) and the page holds still. Animations and
// transitions stop, videos and sound pause, animated pictures freeze, and bars
// that follow you down the page (sticky headers, chat bubbles, "open in the
// app" banners) stay put at the top or step aside. Again, and it's as it was.
// The same file runs in desktop Derp, Derp for Android and Derp for iOS; it
// defines globalThis.derpCalm(), which the app calls.
(() => {
  if (window !== window.top || globalThis.derpCalm) {
    return;
  }
  const RULES = `*, *::before, *::after {
    animation-play-state: paused !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
  marquee { overflow: hidden !important; }`;
  let calm = null;

  /** A stylesheet the page's Content Security Policy can't refuse (a constructed one), or a <style>. */
  function sheet() {
    try {
      const made = new CSSStyleSheet();
      made.replaceSync(RULES);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, made];
      return () => (document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== made));
    } catch {
      const style = document.createElement("style");
      style.textContent = RULES;
      (document.head || document.documentElement).append(style);
      return () => style.remove();
    }
  }

  function set(node, name, value, undo) {
    undo.push([node, name, node.style.getPropertyValue(name), node.style.getPropertyPriority(name)]);
    node.style.setProperty(name, value, "important");
  }

  function hush() {
    const undo = [];
    const drop = sheet();
    const media = [];
    for (const player of document.querySelectorAll("video, audio")) {
      if (!player.paused) {
        player.pause();
        media.push(player);
      }
    }
    // Animated pictures: a still of where they are now, drawn on a canvas.
    const frozen = [];
    for (const img of document.querySelectorAll("img")) {
      const src = img.currentSrc || img.src;
      if (!/\.(gif|apng|webp)(\?|#|$)/i.test(src) || !img.complete || !img.naturalWidth) {
        continue;
      }
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.className = img.className;
      canvas.style.cssText = img.style.cssText;
      const box = img.getBoundingClientRect();
      canvas.style.width = `${box.width}px`;
      canvas.style.height = `${box.height}px`;
      try {
        canvas.getContext("2d").drawImage(img, 0, 0);
      } catch {
        continue;
      }
      img.replaceWith(canvas);
      frozen.push([canvas, img]);
    }
    // Things that follow you down the page: wide bars stay at the top (in
    // the page, not over it); small floating things step aside.
    for (const node of document.querySelectorAll("body *")) {
      const style = getComputedStyle(node);
      if (style.position !== "fixed" && style.position !== "sticky") {
        continue;
      }
      if (node.closest("derp-memory, derp-calm, [role=dialog], [aria-modal=true], dialog")) {
        continue;
      }
      const box = node.getBoundingClientRect();
      if (!box.width || !box.height) {
        continue;
      }
      // Sticky things are part of the page: they just stop following you.
      if (style.position === "sticky") {
        set(node, "position", "static", undo);
        continue;
      }
      if (box.height >= innerHeight * 0.6) {
        continue; // a menu or a dialog you're using, probably
      }
      // A bar across the top stays at the top of the page; anything else
      // floating (chat bubbles, "open in the app", bars along the bottom) steps aside.
      if (box.top <= 8 && box.width >= innerWidth * 0.5) {
        set(node, "position", "absolute", undo);
      } else {
        set(node, "visibility", "hidden", undo);
      }
    }
    return () => {
      drop();
      for (const [node, name, value, priority] of undo.reverse()) {
        if (value) {
          node.style.setProperty(name, value, priority);
        } else {
          node.style.removeProperty(name);
        }
      }
      for (const [canvas, img] of frozen) {
        if (canvas.isConnected) {
          canvas.replaceWith(img);
        }
      }
      for (const player of media) {
        player.play().catch(() => {});
      }
    };
  }

  /** A word at the bottom of the page (in a shadow root, out of the page's styles). */
  let note = null;
  function say(text, undo) {
    note?.remove();
    note = document.createElement("derp-calm");
    note.style.all = "initial";
    Object.assign(note.style, { position: "fixed", left: "50%", bottom: "16px", transform: "translateX(-50%)", zIndex: "2147483647" });
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const box = document.createElement("div");
    box.setAttribute("role", "status");
    box.textContent = text;
    Object.assign(box.style, {
      display: "flex",
      alignItems: "center",
      gap: "12px",
      padding: "8px 8px 8px 16px",
      borderRadius: "999px",
      background: dark ? "#26272B" : "#FFFFFF",
      color: dark ? "#ECECEF" : "#18181B",
      border: `1px solid ${dark ? "#3A3B40" : "#DEDEE3"}`,
      boxShadow: "0 8px 28px rgba(16, 24, 40, 0.18)",
      font: "500 14px/1.3 system-ui, -apple-system, 'Segoe UI', sans-serif",
    });
    if (undo) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Undo";
      Object.assign(button.style, {
        border: "0",
        borderRadius: "999px",
        padding: "5px 12px",
        font: "600 13px/1.2 system-ui, -apple-system, 'Segoe UI', sans-serif",
        background: "#2F6FEB",
        color: "#fff",
        cursor: "pointer",
      });
      button.addEventListener("click", () => globalThis.derpCalm());
      box.append(button);
    } else {
      box.style.padding = "10px 16px";
    }
    note.attachShadow({ mode: "open" }).append(box);
    (document.body || document.documentElement).append(note);
    const mine = note;
    setTimeout(() => mine.remove(), undo ? 6000 : 2500);
  }

  /** Calms the page, or (when it's calm) lets it be again. True if it's calm now. */
  globalThis.derpCalm = () => {
    if (calm) {
      calm();
      calm = null;
      say("The page is as it was");
      return false;
    }
    calm = hush();
    say("Page calmed: nothing moves or follows you", true);
    return true;
  };
})();
