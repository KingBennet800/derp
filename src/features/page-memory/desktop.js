"use strict";
// Desktop Derp's side of page memory (memory.js) and Calm this page
// (calm.js): it keeps pages' memory in this extension's own storage (on this
// computer), never in private windows, asks Derp for the Page memory setting,
// and passes your reading spot along for Your devices. Calm this page works
// in private windows too.
(() => {
  if (window !== window.top) {
    return;
  }
  browser.runtime.onMessage.addListener(message => {
    if (message?.type === "calm" && globalThis.derpCalm) {
      return Promise.resolve(globalThis.derpCalm());
    }
    return undefined;
  });
  // 2FA codes (fill-code.js), private windows too: only this site's.
  globalThis.derpCodesHost = {
    codes: () => browser.runtime.sendMessage({ type: "codes" }),
  };
  if (browser.extension.inIncognitoContext) {
    return;
  }
  // At most this many pages are remembered; the longest unvisited go first.
  const PAGES = 1000;

  async function forgetOld() {
    const all = await browser.storage.local.get(null);
    const pages = Object.entries(all).filter(([key]) => key.startsWith("page "));
    if (pages.length <= PAGES) {
      return;
    }
    pages.sort((a, b) => (a[1]?.seen || 0) - (b[1]?.seen || 0));
    await browser.storage.local.remove(pages.slice(0, pages.length - PAGES).map(([key]) => key));
  }

  globalThis.derpMemoryHost = {
    settings: browser.runtime.sendMessage({ type: "settings" }),
    async get(key) {
      return (await browser.storage.local.get(key))[key] ?? null;
    },
    async set(key, record) {
      await browser.storage.local.set({ [key]: record });
      // Now and then (not every page), the oldest go.
      if (Math.random() < 0.05) {
        forgetOld().catch(() => {});
      }
    },
    spot(spot) {
      browser.runtime.sendMessage({ type: "spot", url: location.href, spot }).catch(() => {});
    },
  };
})();
