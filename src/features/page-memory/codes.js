"use strict";
// The 2FA codes page (⋮ → 2FA codes): your codes, fresh each second, and a
// form to add one for the site you opened it from (?site=).
const params = new URLSearchParams(location.search);
const site = /^https?:\/\//.test(params.get("site") || "") ? params.get("site") : null;
const list = document.getElementById("list");
const empty = document.getElementById("empty");
const form = document.getElementById("add");
const result = document.getElementById("result");
const host = origin => origin.replace(/^https?:\/\/(www\.)?/, "");

if (site) {
  form.hidden = false;
  document.getElementById("site").textContent = host(site);
}

const group = code => code.replace(code.length === 6 ? /(\d{3})(\d{3})/ : /(\d{4})(\d+)/, "$1 $2");

let shown = "";
async function render() {
  const codes = await browser.derp.codesNow();
  empty.hidden = codes.length > 0;
  // The same codes as a second ago: only their numbers change.
  const keys = codes.map(c => `${c.origin}\n${c.account}`).sort().join("\n\n");
  if (keys === shown) {
    for (const item of codes) {
      const li = [...list.children].find(li => li.dataset.origin === item.origin && li.dataset.account === item.account);
      li.querySelector(".code").textContent = group(item.code);
      li.querySelector(".left").textContent = `New code in ${item.left}s`;
    }
    return;
  }
  shown = keys;
  const rows = codes
    .sort((a, b) => host(a.origin).localeCompare(host(b.origin)) || a.account.localeCompare(b.account))
    .map(item => {
      const copy = Object.assign(document.createElement("button"), { type: "button", textContent: "Copy" });
      copy.addEventListener("click", async () => {
        await navigator.clipboard.writeText(item.code);
        copy.textContent = "Copied";
        setTimeout(() => (copy.textContent = "Copy"), 1500);
      });
      const remove = Object.assign(document.createElement("button"), { type: "button", className: "quiet", textContent: "Remove" });
      remove.addEventListener("click", async () => {
        if (confirm(`Remove the 2FA code for ${host(item.origin)}${item.account ? ` (${item.account})` : ""}? If you still use two-factor sign-in there, you’ll need another way to get its codes.`)) {
          await browser.derp.codesRemove(item.origin, item.account);
          shown = "";
          render();
        }
      });
      const li = document.createElement("li");
      li.dataset.origin = item.origin;
      li.dataset.account = item.account;
      li.append(
        Object.assign(document.createElement("span"), { className: "code", textContent: group(item.code) }),
        Object.assign(document.createElement("span"), { className: "actions" }),
        Object.assign(document.createElement("span"), {
          className: "who",
          textContent: [host(item.origin), item.issuer, item.account].filter(Boolean).join(" · "),
        }),
        Object.assign(document.createElement("span"), { className: "left", textContent: `New code in ${item.left}s` })
      );
      li.querySelector(".actions").append(copy, remove);
      return li;
    });
  list.replaceChildren(...rows);
}

form.addEventListener("submit", async e => {
  e.preventDefault();
  try {
    const added = await browser.derp.codesAdd(site, document.getElementById("key").value, document.getElementById("account").value.trim());
    result.textContent = `Added the code for ${host(added.origin)}${added.account ? ` (${added.account})` : ""}. Type its code into the site to finish setting it up.`;
    form.reset();
    shown = "";
    render();
  } catch {
    result.textContent = "That isn’t a 2FA key. Paste the key the site shows (letters A–Z and digits 2–7) or its otpauth:// link.";
  }
});

render();
setInterval(render, 1000);
