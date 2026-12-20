/* Settings for Derp's pane. Settings imports this into its own window when
 * the pane opens, like its built-in config modules. */

import { Preferences } from "chrome://global/content/preferences/Preferences.mjs";
import { SettingGroupManager } from "chrome://browser/content/preferences/config/SettingGroupManager.mjs";
// "You and your dork" is Firefox's account page reworked (see derp-settings.js),
// so it needs that page's own settings (import, backup) as well as Derp's.
import "chrome://browser/content/preferences/config/account-sync.mjs";

const { DerpDork } = ChromeUtils.importESModule(window.derpURLs.dork);
const { DerpDuck, DUCK_URL } = ChromeUtils.importESModule(window.derpURLs.duck);
const { DerpPair, HISTORY_PREF } = ChromeUtils.importESModule(window.derpURLs.pair);
const { openCodesPage } = ChromeUtils.importESModule(window.derpURLs.codes);
const { DerpBackup } = ChromeUtils.importESModule(window.derpURLs.backup);
const { DerpUpdates } = ChromeUtils.importESModule(window.derpURLs.updates);
const { DerpWhatsNew } = ChromeUtils.importESModule(window.derpURLs.whatsNew);

const UNLOAD_AFTER_MINUTES = [15, 30, 60, 120, 240];

Preferences.addAll([
  { id: "derp.look", type: "string" },
  { id: "derp.doodle.results", type: "string" },
  { id: "derp.doodle.ai", type: "bool" },
  { id: "derp.memory.enabled", type: "bool" },
  { id: "derp.pair.history", type: "bool" },
  { id: "derp.memorySaver.enabled", type: "bool" },
  { id: "derp.memorySaver.minutes", type: "int" },
  { id: "browser.taskbarTabs.enabled", type: "bool" },
  { id: "image.jxl.enabled", type: "bool" },
  { id: DerpDuck.PREF, type: "bool" },
  { id: "derp.pet.enabled", type: "bool" },
  { id: "derp.fun.snail", type: "bool" },
  { id: "derp.fun.peekaboo", type: "bool" },
  { id: "derp.fun.party", type: "bool" },
  { id: "derp.fun.sleepy", type: "bool" },
  { id: "derp.fun.power", type: "bool" },
  { id: "derp.fun.hiccups", type: "bool" },
  { id: "derp.fun.ghosts", type: "bool" },
  { id: "derp.fun.rainbow", type: "bool" },
  { id: "derp.fun.seasons", type: "bool" },
  { id: "derp.fun.downloadDuck", type: "bool" },
]);

// Looks: Derp's colors (theme/derp-theme.css follows the pref).
const LOOKS = ["derp", "grape", "mint", "peach", "bubblegum", "graphite"];
Preferences.addSetting({ id: "derpLook", pref: "derp.look", get: look => (LOOKS.includes(look) ? look : "derp") });
Preferences.addSetting({
  id: "derpDoodleResults",
  pref: "derp.doodle.results",
  get: source => (source === "duckduckgo" ? "duckduckgo" : "google"),
});
Preferences.addSetting({ id: "derpDoodleAI", pref: "derp.doodle.ai" });
Preferences.addSetting({ id: "derpPageMemory", pref: "derp.memory.enabled" });
Preferences.addSetting({ id: "derpMemorySaver", pref: "derp.memorySaver.enabled" });
Preferences.addSetting({
  id: "derpMemorySaverMinutes",
  pref: "derp.memorySaver.minutes",
  deps: ["derpMemorySaver"],
  disabled: ({ derpMemorySaver }) => !derpMemorySaver.value,
  get: minutes => String(minutes),
  set: value => Number(value),
});
Preferences.addSetting({ id: "derpWebApps", pref: "browser.taskbarTabs.enabled" });
Preferences.addSetting({ id: "derpJpegXL", pref: "image.jxl.enabled" });
Preferences.addSetting({ id: "derpAiControls" });
Preferences.addSetting({ id: "derpDuck", pref: DerpDuck.PREF });
Preferences.addSetting({ id: "derpPet", pref: "derp.pet.enabled" });
Preferences.addSetting({ id: "derpSnail", pref: "derp.fun.snail" });
Preferences.addSetting({ id: "derpPeekaboo", pref: "derp.fun.peekaboo" });
Preferences.addSetting({ id: "derpParty", pref: "derp.fun.party" });
Preferences.addSetting({ id: "derpSleepy", pref: "derp.fun.sleepy" });
Preferences.addSetting({ id: "derpPower", pref: "derp.fun.power" });
Preferences.addSetting({ id: "derpHiccups", pref: "derp.fun.hiccups" });
Preferences.addSetting({ id: "derpGhosts", pref: "derp.fun.ghosts" });
Preferences.addSetting({ id: "derpRainbow", pref: "derp.fun.rainbow" });
Preferences.addSetting({ id: "derpSeasons", pref: "derp.fun.seasons" });
Preferences.addSetting({ id: "derpDownloadDuck", pref: "derp.fun.downloadDuck" });

// Your dork: shown large, with its name; follows edits made in the editor.
Preferences.addSetting({ id: "derpDorkBox" });
Preferences.addSetting({
  id: "derpDorkCard",
  setup(emitChange) {
    Services.prefs.addObserver(DerpDork.PREF, emitChange);
    return () => Services.prefs.removeObserver(DerpDork.PREF, emitChange);
  },
  getControlConfig(config) {
    const dork = DerpDork.get();
    config.iconSrc = DerpDork.dataURL(dork, 128);
    if (dork.name) {
      config.l10nId = "derp-dork-card-named";
      config.l10nArgs = { name: dork.name };
    } else {
      config.l10nId = "derp-dork-card";
    }
    return config;
  },
});
Preferences.addSetting({
  id: "derpDorkEdit",
  onUserClick: () => DerpDork.openEditor(window.browsingContext.topChromeWindow),
});

// Your devices: who you're paired with, and the panel to pair or see their tabs.
Preferences.addSetting({ id: "derpDevicesBox" });
Preferences.addSetting({ id: "derpBackupBox" });
Preferences.addSetting({
  id: "derpDevicesCard",
  setup(emitChange) {
    Services.obs.addObserver(emitChange, "derp-pair-changed");
    return () => Services.obs.removeObserver(emitChange, "derp-pair-changed");
  },
  getControlConfig(config) {
    const names = Object.values(DerpPair.state?.devices ?? {}).map(d => d.name);
    if (!DerpPair.paired) {
      config.l10nId = "derp-devices-none";
    } else if (!names.length) {
      config.l10nId = "derp-devices-alone-card";
    } else {
      config.l10nId = "derp-devices-some";
      config.l10nArgs = { names: new Intl.ListFormat(undefined, { type: "conjunction" }).format(names) };
    }
    return config;
  },
});
Preferences.addSetting({
  id: "derpDevicesOpen",
  onUserClick: () => DerpPair.open(window.browsingContext.topChromeWindow),
});
Preferences.addSetting({ id: "derpDevicesHistory", pref: HISTORY_PREF });

// 2FA codes, and backups of everything.
Preferences.addSetting({
  id: "derpCodesOpen",
  onUserClick: () => openCodesPage(window.browsingContext.topChromeWindow),
});
Preferences.addSetting({
  id: "derpBackupSave",
  onUserClick: () => DerpBackup.save(window.browsingContext.topChromeWindow).catch(console.error),
});
Preferences.addSetting({
  id: "derpBackupRestore",
  onUserClick: () => DerpBackup.restoreFrom(window.browsingContext.topChromeWindow).catch(console.error),
});

// Updates: Derp's and the engine's versions, and checking for updates now.
const UPDATE_STATES = {
  idle: "derp-updates-idle",
  checking: "derp-updates-checking",
  current: "derp-updates-current",
  updated: "derp-updates-updated",
  engine: "derp-updates-engine",
  busy: "derp-updates-busy",
  failed: "derp-updates-failed",
};
const watchUpdates = emitChange => {
  Services.obs.addObserver(emitChange, "derp-updates-changed");
  return () => Services.obs.removeObserver(emitChange, "derp-updates-changed");
};
Preferences.addSetting({ id: "derpUpdatesBox" });
Preferences.addSetting({
  id: "derpUpdatesCard",
  setup(emitChange) {
    DerpUpdates.load();
    return watchUpdates(emitChange);
  },
  getControlConfig(config) {
    config.l10nId = UPDATE_STATES[DerpUpdates.state] ?? UPDATE_STATES.idle;
    config.l10nArgs = { version: DerpUpdates.installed || "?", engine: Services.appinfo.version, new: DerpUpdates.newVersion };
    return config;
  },
});
Preferences.addSetting({
  id: "derpUpdatesCheck",
  setup: watchUpdates,
  disabled: () => DerpUpdates.state === "checking",
  onUserClick: () => DerpUpdates.check(),
});
Preferences.addSetting({
  id: "derpUpdatesWhatsNew",
  onUserClick: () => DerpWhatsNew.showCurrent(window.browsingContext.topChromeWindow),
});

SettingGroupManager.registerGroups({
  derpDork: {
    l10nId: "derp-dork-group",
    headingLevel: 2,
    iconSrc: "chrome://browser/skin/fxa/avatar-empty.svg",
    items: [
      {
        id: "derpDorkBox",
        control: "moz-box-group",
        items: [
          {
            id: "derpDorkCard",
            control: "moz-box-item",
            l10nId: "derp-dork-card",
            controlAttrs: { layout: "large-icon" },
          },
          { id: "derpDorkEdit", control: "moz-box-button", l10nId: "derp-dork-edit" },
        ],
      },
    ],
  },
  derpUpdates: {
    l10nId: "derp-updates-group",
    headingLevel: 2,
    iconSrc: "chrome://global/skin/icons/update-icon.svg",
    items: [
      {
        id: "derpUpdatesBox",
        control: "moz-box-group",
        items: [
          { id: "derpUpdatesCard", control: "moz-box-item", l10nId: "derp-updates-idle" },
          { id: "derpUpdatesCheck", control: "moz-box-button", l10nId: "derp-updates-check" },
          { id: "derpUpdatesWhatsNew", control: "moz-box-button", l10nId: "derp-updates-whatsnew" },
        ],
      },
    ],
  },
  derpDevices: {
    l10nId: "derp-devices-group",
    headingLevel: 2,
    iconSrc: "chrome://browser/skin/device-phone.svg",
    items: [
      {
        id: "derpDevicesBox",
        control: "moz-box-group",
        items: [
          { id: "derpDevicesCard", control: "moz-box-item", l10nId: "derp-devices-none" },
          { id: "derpDevicesOpen", control: "moz-box-button", l10nId: "derp-devices-open" },
        ],
      },
      { id: "derpDevicesHistory", l10nId: "derp-devices-history" },
    ],
  },
  derpCodes: {
    l10nId: "derp-codes-group",
    headingLevel: 2,
    iconSrc: "chrome://browser/skin/login.svg",
    items: [{ id: "derpCodesOpen", control: "moz-box-button", l10nId: "derp-codes-open" }],
  },
  derpBackup: {
    l10nId: "derp-backup-group",
    headingLevel: 2,
    iconSrc: "chrome://browser/skin/save.svg",
    items: [
      {
        id: "derpBackupBox",
        control: "moz-box-group",
        items: [
          { id: "derpBackupSave", control: "moz-box-button", l10nId: "derp-backup-save" },
          { id: "derpBackupRestore", control: "moz-box-button", l10nId: "derp-backup-restore" },
        ],
      },
    ],
  },
  derpLook: {
    l10nId: "derp-look-group",
    headingLevel: 2,
    iconSrc: "chrome://browser/skin/customize.svg",
    items: [
      {
        id: "derpLook",
        l10nId: "derp-look",
        control: "moz-select",
        options: LOOKS.map(look => ({ value: look, l10nId: `derp-look-${look}` })),
      },
    ],
  },
  derpDoodle: {
    l10nId: "derp-doodle-group",
    headingLevel: 2,
    iconSrc: "chrome://global/skin/icons/search-glass.svg",
    items: [
      {
        id: "derpDoodleResults",
        l10nId: "derp-doodle-results",
        control: "moz-select",
        options: [
          { value: "google", l10nId: "derp-doodle-results-google" },
          { value: "duckduckgo", l10nId: "derp-doodle-results-duckduckgo" },
        ],
      },
      { id: "derpDoodleAI", l10nId: "derp-doodle-ai" },
    ],
  },
  derpPageMemory: {
    l10nId: "derp-page-memory-group",
    headingLevel: 2,
    iconSrc: "chrome://browser/skin/history.svg",
    items: [{ id: "derpPageMemory", l10nId: "derp-page-memory" }],
  },
  derpMemorySaver: {
    l10nId: "derp-memory-saver-group",
    headingLevel: 2,
    iconSrc: "chrome://global/skin/icons/performance.svg",
    items: [
      {
        id: "derpMemorySaver",
        l10nId: "derp-memory-saver",
        items: [
          {
            id: "derpMemorySaverMinutes",
            l10nId: "derp-memory-saver-after",
            control: "moz-select",
            options: UNLOAD_AFTER_MINUTES.map(m => ({ value: String(m), l10nId: `derp-after-${m}` })),
          },
        ],
      },
    ],
  },
  derpWebApps: {
    l10nId: "derp-web-apps-group",
    headingLevel: 2,
    iconSrc: "chrome://browser/skin/window.svg",
    items: [{ id: "derpWebApps", l10nId: "derp-web-apps" }],
  },
  derpImages: {
    l10nId: "derp-images-group",
    headingLevel: 2,
    iconSrc: "chrome://global/skin/icons/defaultFavicon.svg",
    items: [{ id: "derpJpegXL", l10nId: "derp-jpeg-xl" }],
  },
  derpAi: {
    l10nId: "derp-ai-group",
    headingLevel: 2,
    iconSrc: "chrome://global/skin/icons/highlights.svg",
    items: [{ id: "derpAiControls", control: "moz-box-button", l10nId: "derp-ai-controls-button", loadPane: "ai" }],
  },
  derpFun: {
    l10nId: "derp-fun-group",
    headingLevel: 2,
    iconSrc: DUCK_URL,
    items: [
      { id: "derpDuck", l10nId: "derp-duck" },
      { id: "derpPet", l10nId: "derp-pet" },
      { id: "derpSnail", l10nId: "derp-snail" },
      { id: "derpPeekaboo", l10nId: "derp-peekaboo" },
      { id: "derpParty", l10nId: "derp-party" },
      { id: "derpSleepy", l10nId: "derp-sleepy" },
      { id: "derpPower", l10nId: "derp-power" },
      { id: "derpHiccups", l10nId: "derp-hiccups" },
      { id: "derpGhosts", l10nId: "derp-ghosts" },
      { id: "derpRainbow", l10nId: "derp-rainbow" },
      { id: "derpSeasons", l10nId: "derp-seasons" },
      { id: "derpDownloadDuck", l10nId: "derp-download-duck" },
    ],
  },
});
