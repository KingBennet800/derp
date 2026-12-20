"use strict";
// Doodle's look for DuckDuckGo's results, when you've picked DuckDuckGo for
// Doodle (doodle-page.js is Google's), on Doodle searches only (the ones
// whose address carries Doodle's colors, DDG_LIGHT and DDG_DARK in
// DerpDoodle.sys.mjs). Doodle's header, its logo and a
// search box, takes the place of DuckDuckGo's, crediting DuckDuckGo with
// their own logo; results sit on cards in Derp's colors (doodle-page.css).
// DuckDuckGo's ads stay as they are. It's a content script: in desktop Derp's
// built-in Doodle's look extension (this folder), and in Derp for Android's.
(() => {
  const DOODLE = /[?&]k9=(2f6feb|86b1ff)(&|$)/;
  if (!DOODLE.test(location.search) || document.getElementById("doodle-bar")) {
    return;
  }
  const params = new URLSearchParams(location.search);
  const dark = params.get("kae") === "d";
  document.documentElement.dataset.doodle = dark ? "dark" : "light";
  // AI answers, if you've asked for them (Settings → Doodle): otherwise Doodle
  // asks DuckDuckGo for none (kbe=0&kbl=0), and doodle-ddg.css hides any left.
  document.documentElement.toggleAttribute("data-doodle-ai", params.get("kbe") !== "0");

  // Light or dark, as Derp is: when that changes (or the page came in the
  // other colors), it comes again in Doodle's colors for now, once you're
  // looking at it.
  const LIGHT = "k9=2f6feb&kaa=7a52c7&kx=0f8a74";
  const DARK = "kae=d&k9=86b1ff&kaa=a98bf0&kx=34c6a0";
  const darkMode = matchMedia("(prefers-color-scheme: dark)");
  const follow = () => {
    if (darkMode.matches === dark) {
      return;
    }
    if (document.hidden) {
      document.addEventListener("visibilitychange", follow, { once: true });
      return;
    }
    const url = new URL(location.href);
    for (const name of ["kae", "k9", "kaa", "kx"]) {
      url.searchParams.delete(name);
    }
    for (const [name, value] of new URLSearchParams(darkMode.matches ? DARK : LIGHT)) {
      url.searchParams.set(name, value);
    }
    // Once: if it comes straight back in the other colors, the page's light or
    // dark and Derp's disagree (resist fingerprinting makes pages see light,
    // say), and swapping again would go on for ever.
    let last = 0;
    try {
      last = Number(sessionStorage.getItem("doodle-follow")) || 0;
      sessionStorage.setItem("doodle-follow", String(Date.now()));
    } catch {}
    if (Date.now() - last < 10000) {
      return;
    }
    location.replace(url);
  };
  darkMode.addEventListener("change", follow);
  follow();

  // Doodle's logo (brand/doodle.svg), with its own ids.
  const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="6 6 268 84" role="img" aria-label="Doodle">
  <defs><linearGradient id="doodle-ink" x1="10" y1="0" x2="270" y2="0" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#7CC242"/><stop offset=".45" stop-color="#1FB5A0"/><stop offset="1" stop-color="#2F6FEB"/>
  </linearGradient></defs>
  <g fill="none" stroke="url(#doodle-ink)" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="30" cy="61" r="17"/><path d="M47 14V80"/><circle cx="170" cy="61" r="17"/>
    <path d="M187 14V80M208 14V71q0 9 8 9"/><path d="M229 61H262A17 17 0 1 0 256 74"/>
  </g>
  <g class="eyes" stroke="#18181B" stroke-width="5"><circle cx="78" cy="61" r="19" fill="#fff"/><circle cx="124" cy="61" r="19" fill="#fff"/></g>
  <g fill="#18181B"><circle class="pupil" cx="82" cy="66" r="8"/><circle class="pupil" cx="128" cy="66" r="8"/></g>
</svg>`;
  const HOME = "https://kingbennet800.github.io/derp/doodle/";

  const make = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  function build() {
    const header = document.querySelector("[data-testid=header], #header_wrapper");
    if (!header || document.getElementById("doodle-bar")) {
      return !!header;
    }
    const logo = make("a", { className: "doodle-logo", href: HOME, title: "Doodle" });
    logo.append(document.importNode(new DOMParser().parseFromString(LOGO, "image/svg+xml").documentElement, true));

    // A search here stays a Doodle search: it keeps Doodle's settings.
    const input = make("input", {
      type: "search",
      name: "q",
      value: params.get("q") || "",
      placeholder: "Search with Doodle",
      autocomplete: "off",
    });
    input.setAttribute("aria-label", "Search with Doodle");
    const form = make("form", { className: "doodle-search", action: "/", method: "get", role: "search" }, input);
    for (const [name, value] of params) {
      if (/^k/.test(name)) {
        form.append(make("input", { type: "hidden", name, value }));
      }
    }
    form.append(make("button", { type: "submit", textContent: "Search" }));

    // Credit where it's due: DuckDuckGo's logo (their duck) and name, linking to them.
    const duck = make("img", { src: "/favicon.ico", alt: "", width: 18, height: 18 });
    const theirs = make("a", { className: "doodle-ddg", href: "https://duckduckgo.com/" }, duck, "DuckDuckGo");
    const credit = make("span", { className: "doodle-credit" }, "Results from", theirs);

    const bar = make("div", { id: "doodle-bar" }, logo, form, credit);
    header.prepend(bar);
    align(bar);
    return true;
  }

  // Doodle's header lines up with the results below it (they move with the
  // window's width, so it follows).
  function align(bar) {
    const results = () =>
      [...document.querySelectorAll("article[data-testid=result], .react-results--main")].find(el => el.getBoundingClientRect().width > 0);
    const line = () => {
      const first = results();
      const left = first ? first.getBoundingClientRect().left - bar.parentElement.getBoundingClientRect().left : 0;
      bar.style.setProperty("--doodle-inset", `${Math.max(12, Math.round(left))}px`);
    };
    line();
    addEventListener("resize", line);
    // The results arrive after the header; line up again when they do.
    const watch = new MutationObserver(() => {
      if (results()) {
        watch.disconnect();
        line();
      }
    });
    watch.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => watch.disconnect(), 10000);
  }

  // DuckDuckGo draws its header as the page loads; wait for it if need be.
  if (!build()) {
    const watch = new MutationObserver(() => build() && watch.disconnect());
    watch.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => watch.disconnect(), 10000);
  }
})();
