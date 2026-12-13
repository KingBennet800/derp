"use strict";
// Desktop Derp's page memory, behind the scenes: the setting and your spot
// pass between the pages (desktop.js) and Derp (api.js); clearing your history
// clears page memory too; and Calm this page, in the page's menu or with
// Alt+Shift+C.

browser.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "settings") {
    return browser.derp.settings();
  }
  if (message?.type === "spot" && sender.tab && !sender.tab.incognito && typeof message.url === "string") {
    browser.derp.spot(message.url, message.spot ?? null);
  }
  return undefined;
});

browser.derp.onForget.addListener(() => browser.storage.local.clear());

const calm = tab => tab?.id != null && browser.tabs.sendMessage(tab.id, { type: "calm" }).catch(() => {});

browser.menus.create({ id: "calm", title: "Calm this page", contexts: ["page"], documentUrlPatterns: ["http://*/*", "https://*/*"] });
browser.menus.onClicked.addListener((info, tab) => info.menuItemId === "calm" && calm(tab));
browser.commands.onCommand.addListener(async command => {
  if (command === "calm") {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    calm(tab);
  }
});
