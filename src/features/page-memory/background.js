"use strict";
// Desktop Derp's page memory, behind the scenes: the setting and your spot
// pass between the pages (desktop.js) and Derp (api.js); clearing your history
// clears page memory too; Calm this page (⋮, the page's menu, or
// Alt+Shift+C); and Rebuild this page (⋮ or Alt+Shift+S), Swarm Rebuild
// (swarm.js, from CursorCraft).

browser.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "settings") {
    return browser.derp.settings();
  }
  // 2FA codes for the page's own site (fill-code.js), when it asks for one.
  if (message?.type === "codes" && sender.tab && typeof sender.url === "string") {
    return browser.derp.codesFor(sender.url);
  }
  if (message?.type === "spot" && sender.tab && !sender.tab.incognito && typeof message.url === "string") {
    browser.derp.spot(message.url, message.spot ?? null);
  }
  // The swarm's canvas covers the page now: its pictures and videos show again.
  if (message?.type === "swarm:unhide" && sender.tab) {
    return browser.tabs.removeCSS(sender.tab.id, { code: MEDIA_ONLY }).catch(() => {}).then(() => true);
  }
  return undefined;
});

browser.derp.onForget.addListener(() => browser.storage.local.clear());

const calm = tab => tab?.id != null && browser.tabs.sendMessage(tab.id, { type: "calm" }).catch(() => {});

// For one screenshot, only what the page's code can't give the swarm back
// (canvases, playing videos, other sites' frames), so it can crop them in
// (as CursorCraft's own background script does).
const MEDIA_ONLY = `
html body *:not(canvas):not(video):not(iframe):not(embed):not(object) { visibility: hidden !important; }
html body canvas, html body video, html body iframe, html body embed, html body object { visibility: visible !important; }
`;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Rebuild this page: a swarm of cursors rebuilds it; again, and it stops. */
async function swarm(tab) {
  if (tab?.id == null || !/^(https?|file):/.test(tab.url || "")) {
    return;
  }
  let hidden = false;
  try {
    const [probe] = await browser.tabs.executeScript(tab.id, {
      code: `(() => {
        const running = !!(window.__swarmRebuild && window.__swarmRebuild.app);
        let media = false;
        if (!running) {
          for (const el of document.querySelectorAll("canvas, video, iframe, embed, object")) {
            const r = el.getBoundingClientRect();
            if (r.width > 8 && r.height > 8 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth) {
              media = true;
              break;
            }
          }
        }
        return { running, media };
      })()`,
    });
    if (!probe?.running && probe?.media) {
      try {
        await browser.tabs.insertCSS(tab.id, { code: MEDIA_ONLY });
        hidden = true;
        await sleep(90);
        const shot = await browser.tabs.captureVisibleTab(tab.windowId, { format: "png" });
        await browser.tabs.executeScript(tab.id, { code: `window.__swarmShot = ${JSON.stringify(shot)}; window.__swarmHidden = true;` });
      } catch {
        // (No screenshot: those parts become placeholders.)
        if (hidden) {
          await browser.tabs.removeCSS(tab.id, { code: MEDIA_ONLY }).catch(() => {});
          hidden = false;
        }
      }
    }
    await browser.tabs.executeScript(tab.id, { file: "swarm.js" });
  } catch {
    if (hidden) {
      await browser.tabs.removeCSS(tab.id, { code: MEDIA_ONLY }).catch(() => {});
    }
  }
}

const activeTab = async () => (await browser.tabs.query({ active: true, currentWindow: true }))[0];
const ACTIONS = { calm, swarm };

browser.derp.onAction.addListener(async action => ACTIONS[action]?.(await activeTab()));
browser.menus.create({ id: "calm", title: "Calm this page", contexts: ["page"], documentUrlPatterns: ["http://*/*", "https://*/*"] });
browser.menus.onClicked.addListener((info, tab) => info.menuItemId === "calm" && calm(tab));
browser.commands.onCommand.addListener(async command => ACTIONS[command]?.(await activeTab()));
