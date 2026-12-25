"use strict";
// Derp for iOS's side of page memory (desktop Derp's memory.js, which runs
// next): it keeps its notes in the app (never for private tabs), and passes
// your spot along for Your devices. Calm this page (calm.js) needs nothing.
// 2FA codes (fill-code.js) ask the app for this site's codes (private tabs too).
(() => {
  if (window !== window.top || !/^https?:$/.test(location.protocol)) {
    return;
  }
  const ask = message => window.webkit.messageHandlers.derpMemory.postMessage(message).catch(() => null);
  globalThis.derpMemoryHost = {
    settings: ask({ type: "settings" }),
    get: key => ask({ type: "get", key }),
    set: (key, value) => ask({ type: "set", key, value }),
    spot: spot => ask({ type: "spot", url: location.href, spot }),
  };
  globalThis.derpCodesHost = { codes: async () => (await ask({ type: "codes" })) || [] };
})();
