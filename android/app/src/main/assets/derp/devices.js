"use strict";
// Your devices: the Derps this phone is paired with, and their open tabs.
// Pairing starts on your computer (its QR code); the app does the syncing.
// Derps that scan the code themselves (Derp for iOS) say so in getState.
const lede = document.getElementById("lede");
const devices = document.getElementById("devices");
const problem = document.getElementById("problem");
const sync = document.getElementById("sync");
/** What this device is called in the page's words. */
let here = "this phone";

/** A link that opens where you'd read to on that device (a text fragment, #:~:text=…). */
function atSpot(url, read) {
  if (!read?.t || url === "#" || url.includes(":~:")) return url;
  const [base, part = ""] = url.split("#");
  return `${base}#${part}:~:text=${encodeURIComponent(read.t).replace(/-/g, "%2D")}`;
}

function ago(at) {
  const minutes = Math.round((Date.now() - at) / 60000);
  if (!at) return "not yet";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function show(state) {
  const paired = !!state?.paired;
  document.getElementById("unpaired").hidden = paired;
  document.getElementById("actions").hidden = !paired;
  document.getElementById("history-toggle").hidden = !paired;
  document.getElementById("history").checked = state?.history !== false;
  lede.textContent = paired
    ? `Bookmarks, passwords, 2FA codes, history and open tabs, shared with your other Derps. Synced ${ago(state.syncedAt)}.`
    : `Pair Derp on your computer with ${here}, and your bookmarks, passwords, 2FA codes, history and open tabs follow you between them.`;
  problem.hidden = !state?.problem;
  problem.textContent = state?.problem ? `Couldn’t sync just now (${state.problem}). Derp tries again in a few minutes.` : "";
  const list = paired ? state.devices || [] : [];
  devices.replaceChildren(
    ...(paired && !list.length ? [el("p", { className: "lib-empty", textContent: "Your computer shows up here once it syncs." })] : []),
    ...list.map(device =>
      el(
        "section",
        { className: "dev-card" },
        el("h2", { textContent: device.name }),
        el("p", { className: "lib-sub", textContent: `Synced ${ago(device.at)}` }),
        device.tabs?.length
          ? el(
              "ul",
              { className: "lib-list" },
              ...device.tabs.map(tab =>
                el(
                  "li",
                  {},
                  el(
                    "a",
                    { className: "lib-main", href: atSpot(webURL(tab.url), tab.read) },
                    siteTile(tab.url, tab.title),
                    el("span", { className: "lib-text" },
                      el("span", { className: "lib-title", textContent: tab.title || hostOf(tab.url) }),
                      // (How far you'd read it there: the link opens at that spot.)
                      el("span", { className: "lib-sub", textContent: hostOf(tab.url) + (tab.read ? ` · ${Math.round(tab.read.f * 100)}% read` : "") }))
                  )
                )
              )
            )
          : el("p", { className: "lib-sub", textContent: "No open tabs." })
      )
    )
  );
}

sync.addEventListener("click", async () => {
  sync.disabled = true;
  sync.textContent = "Syncing…";
  const answer = await derp({ type: "devices.sync" });
  sync.disabled = false;
  sync.textContent = "Sync now";
  if (answer?.devices) show(answer.devices);
});

document.getElementById("leave").addEventListener("click", async () => {
  const who = here[0].toUpperCase() + here.slice(1);
  if (!confirm(`Stop syncing? ${who} leaves the pair. Its bookmarks and passwords stay here, and your other devices keep theirs.`)) return;
  const answer = await derp({ type: "devices.leave" });
  show(answer?.devices || { paired: false });
});

document.getElementById("history").addEventListener("change", async e => {
  const answer = await derp({ type: "devices.history", on: e.target.checked });
  if (answer?.devices) show(answer.devices);
});

document.getElementById("scan").addEventListener("click", async () => {
  const answer = await derp({ type: "devices.scan" });
  if (answer?.devices) show(answer.devices);
});

(async () => {
  const state = await derp({ type: "getState" });
  if (state?.scan) {
    here = state.here || here;
    document.getElementById("step-camera").textContent = `Tap Scan the code, and point ${here}’s camera at it.`;
    document.getElementById("scan-actions").hidden = false;
  }
  show((await derp({ type: "devices.get" }))?.devices);
})();
