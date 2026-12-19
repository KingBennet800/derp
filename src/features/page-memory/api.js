/* Derp's side of page memory (an experiment API, which Firefox lets Derp's
 * built-in extensions have): the Page memory setting, your reading spot in an
 * open tab for Your devices (DerpPair.sys.mjs listens for it), word when you
 * clear your history, so page memory forgets it too, and ⋮ → Calm this page
 * or Rebuild this page (DerpFeatures.sys.mjs adds them). Runs in Derp's own
 * (parent) process. */
/* globals ExtensionAPI, ExtensionCommon, Services */
"use strict";

this.derp = class extends ExtensionAPI {
  getAPI(context) {
    return {
      derp: {
        async settings() {
          return { memory: Services.prefs.getBoolPref("derp.memory.enabled", true) };
        },
        spot(url, spot) {
          Services.obs.notifyObservers(null, "derp-page-spot", JSON.stringify({ url, spot: spot ?? null }));
        },
        onForget: new ExtensionCommon.EventManager({
          context,
          name: "derp.onForget",
          register: fire => {
            const topics = ["browser:purge-session-history", "places-history-cleared"];
            const observer = () => fire.async();
            topics.forEach(topic => Services.obs.addObserver(observer, topic));
            return () => topics.forEach(topic => Services.obs.removeObserver(observer, topic));
          },
        }).api(),
        onAction: new ExtensionCommon.EventManager({
          context,
          name: "derp.onAction",
          register: fire => {
            const observer = (subject, topic, action) => fire.async(action);
            Services.obs.addObserver(observer, "derp-page-action");
            return () => Services.obs.removeObserver(observer, "derp-page-action");
          },
        }).api(),
      },
    };
  }
};
