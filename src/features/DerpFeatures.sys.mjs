/* Derp's browser features, loaded at startup by derp.cfg (Firefox autoconfig).
 * Managed by Derp's installer.
 *
 * - Web apps: install a site as an app with its own window and dock icon.
 *   Firefox ships this as "Taskbar Tabs" (Windows-first, off on Linux); Derp
 *   turns it on and, on Linux, points the desktop entries it writes at Derp's
 *   launcher.
 * - Memory Saver: unloads tabs you haven't looked at for a while.
 * - Your dork: Derp's own account, an avatar you design, kept on this device
 *   (DerpDork.sys.mjs).
 * - Doodle: Derp's search (the default, by policy in config/policies.json),
 *   with Google's or DuckDuckGo's results as you pick (DerpDoodle.sys.mjs),
 *   in Doodle's look (doodle-look/), dark while Derp is dark.
 * - Your devices: pair with Derp on your phone to share bookmarks, passwords,
 *   2FA codes, history and open tabs, end-to-end encrypted (DerpPair.sys.mjs).
 * - 2FA codes: Derp makes sites' two-factor codes and offers them in their
 *   code boxes (DerpCodes.sys.mjs, with page-memory/fill-code.js and codes.html).
 * - Back up and restore: one passphrase-locked file with bookmarks, passwords,
 *   2FA codes and settings (DerpBackup.sys.mjs).
 * - Just for fun (all off by default): Duck mode, where now and then a duck
 *   eats what you typed in the address bar (DerpDuck.sys.mjs), Dork pet
 *   (DerpPet.sys.mjs), and Snail mode, Peekaboo, Party mode, Sleepy tabs,
 *   Power typing, Hiccups, Tab ghosts and Rainbow mode (DerpFun.sys.mjs).
 * - Screenshot with stickers, in a page's context menu (DerpStickers.sys.mjs,
 *   with stickers.js).
 * - What's new, after an update brings something new (DerpWhatsNew.sys.mjs,
 *   with whatsnew.json, which Derp for Android shows too).
 * - A "Derp" page in Settings for these, JPEG XL and AI controls, and
 *   checking for updates now (DerpUpdates.sys.mjs).
 * - Derp's minimal toolbar layout, applied once (you can rearrange after).
 * Mozilla's account and online services are off by policy (config/). */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  PrivateBrowsingUtils: "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
  ShellService: "moz-src:///browser/components/shell/ShellService.sys.mjs",
  TaskbarTabsUtils: "moz-src:///browser/components/taskbartabs/TaskbarTabsUtils.sys.mjs",
  setInterval: "resource://gre/modules/Timer.sys.mjs",
  webrtcUI: "resource:///modules/webrtcUI.sys.mjs",
});

// resource://derp/<name>, versioned by the file's modification time so the
// startup cache never serves an older copy after an update. Worked out once
// per session: an update that lands while Derp runs mustn't give Settings
// fresh copies of modules that never started (their init() ran on the old ones).
const URLS = new Map();
function derpURL(name) {
  if (!URLS.has(name)) {
    const base = Services.io.getProtocolHandler("resource").QueryInterface(Ci.nsIResProtocolHandler).getSubstitution("derp");
    const file = base.QueryInterface(Ci.nsIFileURL).file.clone();
    for (const part of name.split("/")) {
      file.append(part);
    }
    URLS.set(name, `resource://derp/${name}?v=${file.exists() ? file.lastModifiedTime : 0}`);
  }
  return URLS.get(name);
}

// What Settings loads (see addPane), noted at startup with everything else.
const SETTINGS_FILES = ["DerpSettings.mjs", "derp-settings.js", "DerpDork.sys.mjs", "DerpDuck.sys.mjs", "DerpPair.sys.mjs", "DerpCodes.sys.mjs", "DerpBackup.sys.mjs", "DerpUpdates.sys.mjs", "DerpWhatsNew.sys.mjs"];

const PREFS = {
  memorySaver: "derp.memorySaver.enabled",
  memorySaverMinutes: "derp.memorySaver.minutes",
};

export const DerpFeatures = {
  init() {
    SETTINGS_FILES.forEach(derpURL);
    const onStartup = () => {
      Services.obs.removeObserver(onStartup, "final-ui-startup");
      const failed = [];
      const features = { Strings, WebApps, MemorySaver, Dork, Duck, Fun, Pet, Stickers, WhatsNew, Doodle, PageMemory, Pair, SettingsSection, Layout };
      for (const [name, feature] of Object.entries(features)) {
        try {
          feature.init();
        } catch (e) {
          failed.push(name);
          console.error("Derp feature failed to start:", name, e);
        }
      }
      // Which didn't start, where tests/verify.py can read it (Firefox doesn't
      // print its console everywhere, Windows least of all).
      if (failed.length) {
        Services.prefs.setStringPref("derp.features.failed", failed.join(","));
      } else {
        Services.prefs.clearUserPref("derp.features.failed");
      }
    };
    Services.obs.addObserver(onStartup, "final-ui-startup");
  },
};

// Derp's strings: resource://derp/locales/<locale>/derp/*.ftl
const Strings = {
  init() {
    const source = new L10nFileSource("derp", "app", ["en-US"], "resource://derp/locales/{locale}/");
    L10nRegistry.getInstance().registerSources([source]);
  },
};

const Dork = {
  init() {
    const { DerpDork } = ChromeUtils.importESModule(derpURL("DerpDork.sys.mjs"));
    DerpDork.init({ cssURL: derpURL("dork.css") });
  },
};

const Duck = {
  init() {
    const { DerpDuck } = ChromeUtils.importESModule(derpURL("DerpDuck.sys.mjs"));
    DerpDuck.init({ cssURL: derpURL("duck.css") });
  },
};

const Pet = {
  init() {
    const { DerpPet } = ChromeUtils.importESModule(derpURL("DerpPet.sys.mjs"));
    const { DerpDork } = ChromeUtils.importESModule(derpURL("DerpDork.sys.mjs"));
    DerpPet.init({ cssURL: derpURL("pet.css"), dork: DerpDork });
  },
};

const WhatsNew = {
  init() {
    const { DerpWhatsNew } = ChromeUtils.importESModule(derpURL("DerpWhatsNew.sys.mjs"));
    const { DerpDork } = ChromeUtils.importESModule(derpURL("DerpDork.sys.mjs"));
    const { DerpUpdates } = ChromeUtils.importESModule(derpURL("DerpUpdates.sys.mjs"));
    DerpWhatsNew.init({ cssURL: derpURL("whatsnew.css"), dataURL: derpURL("whatsnew.json"), dork: DerpDork, updates: DerpUpdates });
  },
};

const Stickers = {
  init() {
    const { DerpStickers } = ChromeUtils.importESModule(derpURL("DerpStickers.sys.mjs"));
    const { DerpDork } = ChromeUtils.importESModule(derpURL("DerpDork.sys.mjs"));
    const { DUCK_URL } = ChromeUtils.importESModule(derpURL("DerpDuck.sys.mjs"));
    const { SNAIL_URL, GHOST_URL } = ChromeUtils.importESModule(derpURL("DerpFun.sys.mjs"));
    DerpStickers.init({
      cssURL: derpURL("stickers.css"),
      scriptURL: derpURL("stickers.js"),
      dork: DerpDork,
      critters: { duck: DUCK_URL, snail: SNAIL_URL, ghost: GHOST_URL },
    });
  },
};

const Fun = {
  init() {
    const { DerpFun } = ChromeUtils.importESModule(derpURL("DerpFun.sys.mjs"));
    const { DerpDork } = ChromeUtils.importESModule(derpURL("DerpDork.sys.mjs"));
    const { DUCK_URL } = ChromeUtils.importESModule(derpURL("DerpDuck.sys.mjs"));
    DerpFun.init({ cssURL: derpURL("fun.css"), dork: DerpDork, duckURL: DUCK_URL });
  },
};

// Derp's built-in extensions (a folder in features/): web pages' processes
// can't read Derp's files, but an extension's content script reaches them.
// Each is installed again whenever its files change, and allowed in private
// windows (where they do what they do there).
async function installBuiltin({ id, folder, files, pref }) {
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const { ExtensionPermissions } = ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");
  const base = `resource://derp/${folder}/`;
  const stamp = files.map(f => derpURL(`${folder}/${f}`).split("?v=")[1]).join(".");
  const { version } = await (await fetch(base + "manifest.json")).json();
  if (Services.prefs.getStringPref(pref, "") !== stamp) {
    // Out with the old copy first: Firefox keeps an extension's manifest
    // (what pages it runs on) cached by version, which may not have changed.
    await (await AddonManager.getAddonByID(id))?.uninstall();
    await AddonManager.installBuiltinAddon(base);
    Services.prefs.setStringPref(pref, stamp);
  } else {
    await AddonManager.maybeInstallBuiltinAddon(id, version, base);
  }
  await ExtensionPermissions.add(id, { permissions: ["internal:privateBrowsingAllowed"], origins: [] });
}

// Doodle: its results from Google or DuckDuckGo, as you pick (DerpDoodle.sys.mjs),
// in Doodle's look (doodle-look/, on its result pages).
const Doodle = {
  init() {
    const { DerpDoodle } = ChromeUtils.importESModule(derpURL("DerpDoodle.sys.mjs"));
    DerpDoodle.init({ cssURL: derpURL("doodle.css") });
    installBuiltin({
      id: "doodle-look@kingbennet800.github.io",
      folder: "doodle-look",
      files: ["manifest.json", "doodle-page.js", "doodle-page.css", "doodle-ddg.js", "doodle-ddg.css"],
      pref: "derp.doodle.lookInstalled",
    }).catch(e => console.error("Doodle's look didn't install:", e));
  },
};

// Page memory (page-memory/): what's new on a page since you last looked,
// picking up where you left off (Settings → Derp → Page memory), and, in the
// ⋮ menu after Find, Calm this page and Rebuild this page (Swarm Rebuild,
// from CursorCraft). Your spot in open tabs goes to Your devices (DerpPair).
// It's a built-in extension, hidden: these are Derp's, not add-ons.
const PageMemory = {
  // CursorCraft, if you'd installed it: Derp has its Swarm Rebuild built in now.
  CURSORCRAFT: "cursorcraft@sabbu.addons",
  ITEMS: [
    ["derp-calm-page", "Calm this page", "calm", "Alt+Shift+C"],
    ["derp-swarm-page", "Rebuild this page", "swarm", "Alt+Shift+S"],
  ],
  init() {
    installBuiltin({
      id: "page-memory@kingbennet800.github.io",
      folder: "page-memory",
      files: [
        "manifest.json", "schema.json", "api.js", "background.js", "desktop.js", "memory.js", "calm.js", "swarm.js",
        "fill-code.js", "codes.html", "codes.js", "codes.css",
      ],
      pref: "derp.memory.installed",
    }).catch(e => console.error("Page memory didn't install:", e));
    if (!Services.prefs.getBoolPref("derp.swarm.builtIn", false)) {
      const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
      AddonManager.getAddonByID(this.CURSORCRAFT)
        .then(addon => addon?.uninstall())
        .then(() => Services.prefs.setBoolPref("derp.swarm.builtIn", true))
        .catch(e => console.error("CursorCraft didn't make way for Swarm Rebuild:", e));
    }
    Services.obs.addObserver(win => this.addItems(win), "browser-delayed-startup-finished");
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      this.addItems(win);
    }
  },
  /** ⋮ → Calm this page and Rebuild this page, after Find (on web pages; greyed out elsewhere). */
  addItems(win) {
    const doc = win.document;
    const root = doc.getElementById("appMenu-viewCache")?.content ?? doc;
    const find = root.querySelector("#appMenu-find-button2") ?? doc.getElementById("appMenu-find-button2");
    if (!find || find.parentNode.querySelector("#derp-calm-page")) {
      return;
    }
    let after = find;
    for (const [id, label, action, keys] of this.ITEMS) {
      const button = doc.createXULElement("toolbarbutton");
      button.id = id;
      button.className = "subviewbutton";
      button.setAttribute("label", label);
      button.setAttribute("shortcut", keys);
      button.addEventListener("command", () => {
        win.PanelUI.hide();
        Services.obs.notifyObservers(null, "derp-page-action", action);
      });
      after.after(button);
      after = button;
    }
    // ⋮ → 2FA codes, after Passwords.
    const passwords = root.querySelector("#appMenu-passwords-button") ?? doc.getElementById("appMenu-passwords-button");
    if (passwords) {
      const codes = doc.createXULElement("toolbarbutton");
      codes.id = "derp-codes-button";
      codes.className = "subviewbutton";
      codes.setAttribute("label", "2FA codes");
      codes.addEventListener("command", () => {
        win.PanelUI.hide();
        ChromeUtils.importESModule(derpURL("DerpCodes.sys.mjs")).openCodesPage(win);
      });
      passwords.after(codes);
    }
    const web = () => /^(https?|file)$/.test(win.gBrowser.currentURI?.scheme ?? "");
    win.addEventListener("ViewShowing", e => {
      if (e.target.id === "appMenu-mainView") {
        for (const [id] of this.ITEMS) {
          e.target.querySelector(`#${id}`)?.toggleAttribute("disabled", !web());
        }
      }
    });
  },
};

const Pair = {
  init() {
    const { DerpPair } = ChromeUtils.importESModule(derpURL("DerpPair.sys.mjs"));
    const { DerpDork } = ChromeUtils.importESModule(derpURL("DerpDork.sys.mjs"));
    DerpPair.init({ cssURL: derpURL("pair.css"), dork: DerpDork });
  },
};

const WebApps = {
  init() {
    // Windows has these natively; macOS doesn't support them yet.
    if (Services.appinfo.OS === "Darwin") {
      Services.prefs.getDefaultBranch("").setBoolPref("browser.taskbarTabs.enabled", false);
    }
    if (Services.appinfo.OS !== "Linux") {
      return;
    }
    // Linux desktop entries must start Derp through its launcher, which adds the
    // "derp" instance name; the bare engine would collide with a running Derp.
    const launcher = PathUtils.join(Services.dirsvc.get("Home", Ci.nsIFile).path, ".local", "bin", "derp");
    lazy.ShellService._findStartupCommand = async () => launcher;
    lazy.TaskbarTabsUtils._determineNewDesktopEntryName = id => `derp.webapp-${id}`;
  },
};

const Layout = {
  PREF: "derp.layout.version",
  // Each step runs once per profile, in order; you can rearrange freely after.
  STEPS: [
    // 1: uBlock Origin lives in the extensions menu, off the toolbar.
    CustomizableUI => CustomizableUI.addWidgetToArea("ublock0_raymondhill_net-browser-action", CustomizableUI.AREA_ADDONS),
    // 2: no Mozilla account button (Derp turns accounts off).
    CustomizableUI => CustomizableUI.removeWidgetFromArea("fxa-toolbar-menu-button"),
  ],

  init() {
    const done = Services.prefs.getIntPref(this.PREF, 0);
    if (done >= this.STEPS.length) {
      return;
    }
    const apply = () => {
      Services.obs.removeObserver(apply, "browser-delayed-startup-finished");
      for (const step of this.STEPS.slice(done)) {
        try {
          step(lazy.CustomizableUI);
        } catch (e) {
          console.error("Derp layout step failed:", e);
        }
      }
      Services.prefs.setIntPref(this.PREF, this.STEPS.length);
    };
    Services.obs.addObserver(apply, "browser-delayed-startup-finished");
  },
};

const MemorySaver = {
  init() {
    lazy.setInterval(() => this.sweep(), 60 * 1000);
  },

  sweep() {
    if (!Services.prefs.getBoolPref(PREFS.memorySaver, true)) {
      return;
    }
    const minutes = Math.max(5, Services.prefs.getIntPref(PREFS.memorySaverMinutes, 30));
    const cutoff = Date.now() - minutes * 60 * 1000;
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      if (win.closed || !win.gBrowser || lazy.PrivateBrowsingUtils.isWindowPrivate(win)) {
        continue;
      }
      for (const tab of win.gBrowser.tabs) {
        if (tab.lastAccessed < cutoff && !this.mustKeep(tab)) {
          // discardBrowser itself refuses selected tabs, open dialogs and
          // pages that would warn about unsaved changes.
          win.gBrowser.discardBrowser(tab);
        }
      }
    }
  },

  mustKeep(tab) {
    const browser = tab.linkedBrowser;
    return (
      !browser?.isConnected || // already unloaded
      tab.pinned ||
      tab.splitview ||
      tab.soundPlaying ||
      tab.pictureinpicture ||
      tab.undiscardable ||
      lazy.webrtcUI.browserHasStreams(browser) ||
      !!browser.browsingContext?.currentWindowGlobal?.hasActivePeerConnections()
    );
  },
};

const SettingsSection = {
  init() {
    Services.obs.addObserver(this, "document-element-inserted");
  },

  observe(doc) {
    const url = doc.documentURI || "";
    if (url.startsWith("about:preferences") || url.startsWith("about:settings")) {
      // Runs before Settings' own DOMContentLoaded handler, so Derp's pane
      // is registered by the time Settings picks which pane to show.
      // (Capture on the window runs before Settings' listener on the document.)
      doc.defaultView?.addEventListener("DOMContentLoaded", () => this.addPane(doc.defaultView), {
        once: true,
        capture: true,
      });
    }
  },

  addPane(win) {
    win.derpURLs = {
      settings: derpURL("DerpSettings.mjs"),
      dork: derpURL("DerpDork.sys.mjs"),
      duck: derpURL("DerpDuck.sys.mjs"),
      pair: derpURL("DerpPair.sys.mjs"),
      codes: derpURL("DerpCodes.sys.mjs"),
      backup: derpURL("DerpBackup.sys.mjs"),
      updates: derpURL("DerpUpdates.sys.mjs"),
      whatsNew: derpURL("DerpWhatsNew.sys.mjs"),
    };
    Services.scriptloader.loadSubScriptWithOptions(derpURL("derp-settings.js"), {
      target: win,
      ignoreCache: true,
    });
  },
};
