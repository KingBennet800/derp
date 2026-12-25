"use strict";
// 2FA codes, on the Passwords page: the codes for now (a new one every 30
// seconds or so), and adding one for the site you came from (?site=…), by
// scanning its QR code or pasting its key. The app keeps the keys.
(() => {
  const list = document.getElementById("codes-list");
  const empty = document.getElementById("codes-empty");
  const site = new URLSearchParams(location.search).get("site");
  let shown = "";

  const spaced = code => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);

  function row(item) {
    const status = el("span", { className: "lib-flash", role: "status" });
    const copy = el("button", { className: "lib-chip", type: "button", textContent: "Copy" });
    copy.addEventListener("click", async () => {
      const answer = await derp({ type: "codes.copy", code: copy.closest("li").dataset.code });
      if (answer?.ok) {
        status.textContent = "Copied";
        setTimeout(() => (status.textContent = ""), 2000);
      }
    });
    const who = [hostOf(item.origin), item.issuer, item.account].filter(Boolean).join(" · ");
    const li = el("li", { className: "lib-login" },
      el("span", { className: "lib-main" },
        siteTile(item.origin, hostOf(item.origin)),
        el("span", { className: "lib-text" },
          el("span", { className: "lib-title lib-code" }),
          el("span", { className: "lib-sub", textContent: who }),
          el("span", { className: "lib-pw" }, el("span", { className: "lib-sub lib-left" }), copy, status))),
      removeButton("Remove 2FA code", async () => {
        if (!confirm(`Remove the 2FA code for ${who}? Make sure you can still sign in to ${hostOf(item.origin)} another way.`)) return;
        await derp({ type: "codes.remove", origin: item.origin, account: item.account });
        refresh(true);
      }));
    return li;
  }

  function fill(li, item) {
    li.dataset.code = item.code;
    li.querySelector(".lib-code").textContent = spaced(item.code);
    li.querySelector(".lib-left").textContent = `New code in ${item.left}s`;
  }

  async function refresh(force = false) {
    const items = (await derp({ type: "codes.list" }))?.items || [];
    const which = items.map(i => `${i.origin}\n${i.account}`).join("\n\n");
    if (force || which !== shown) {
      shown = which;
      list.replaceChildren(...items.map(row));
    }
    items.forEach((item, i) => fill(list.children[i], item));
    empty.hidden = items.length > 0;
  }

  if (site) {
    const out = document.getElementById("add-result");
    document.getElementById("add").hidden = false;
    document.getElementById("add-title").textContent = `Add a code for ${hostOf(site)}`;
    const added = answer => {
      if (answer?.cancelled) return;
      out.textContent = answer?.ok ? "Added. Derp offers the code when the site asks for it." : answer?.error || "That didn’t work.";
      if (answer?.ok) {
        document.getElementById("key").value = "";
        refresh(true);
      }
    };
    document.getElementById("add-key").addEventListener("click", async () => {
      added(await derp({ type: "codes.add", site, key: document.getElementById("key").value, account: document.getElementById("account").value.trim() }));
    });
    document.getElementById("scan").addEventListener("click", async () => {
      added(await derp({ type: "codes.scan", site, account: document.getElementById("account").value.trim() }));
    });
    derp({ type: "getState" }).then(state => (document.getElementById("scan-actions").hidden = !state?.scan));
    if (location.hash === "#codes") document.getElementById("codes").scrollIntoView();
  }
  refresh();
  setInterval(refresh, 1000);
})();
