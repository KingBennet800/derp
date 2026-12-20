"use strict";
// 2FA codes, in web pages: when a site asks for the code from your
// authenticator, and Derp has one for that site, a chip under the box offers
// it ("Fill 2FA code"); a tap fills it in. Derp asks for codes only once you
// reach such a box, and only the page's own site's. Shared by desktop Derp
// (a content script of its built-in extension), Derp for Android (the same,
// in its extension) and Derp for iOS (in Derp's own world): each gives
// globalThis.derpCodesHost, with codes() → [{ account, issuer, code }].
(() => {
  if (window.derpFillCode || !/^https?:$/.test(location.protocol)) {
    return;
  }
  window.derpFillCode = true;

  const WORDS = /one[\s_-]?time|otp|totp|2fa|mfa|two[\s_-]?factor|verification[\s_-]?code|verify[\s_-]?code|security[\s_-]?code|auth\w*[\s_-]?code|authenticator|passcode|token/i;
  const NOT = /zip|postal|promo|coupon|captcha|gift|discount|phone|card|cvc|cvv|search|sms/i;

  const describe = input =>
    [input.name, input.id, input.placeholder, input.getAttribute("aria-label"), input.labels?.[0]?.textContent, input.autocomplete].filter(Boolean).join(" ");

  /** The boxes a code goes in: one box, or a row of one-digit boxes. */
  function boxesFor(input) {
    if (!(input instanceof HTMLInputElement) || input.disabled || input.readOnly || !["text", "tel", "number", ""].includes(input.type)) {
      return null;
    }
    const auto = (input.getAttribute("autocomplete") || "").toLowerCase();
    if (input.maxLength === 1) {
      const row = [...(input.closest("form, fieldset, div")?.querySelectorAll("input") ?? [])].filter(
        i => i.maxLength === 1 && ["text", "tel", "number", ""].includes(i.type)
      );
      return row.length >= 6 && row.length <= 8 ? row : null;
    }
    if (auto.includes("one-time-code")) {
      return [input];
    }
    const text = describe(input);
    if (NOT.test(text) || !WORDS.test(text)) {
      return null;
    }
    return input.maxLength < 0 || (input.maxLength >= 6 && input.maxLength <= 10) ? [input] : null;
  }

  function fill(boxes, code) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    const parts = boxes.length > 1 ? [...code] : [code];
    boxes.forEach((box, i) => {
      box.focus();
      setter.call(box, parts[i] ?? "");
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.dispatchEvent(new Event("change", { bubbles: true }));
    });
    boxes.at(-1).focus();
  }

  let chip = null;
  function close() {
    chip?.remove();
    chip = null;
  }

  async function offer(input) {
    const boxes = boxesFor(input);
    if (!boxes || chip?.derpFor === boxes[0]) {
      return;
    }
    let codes = [];
    try {
      codes = (await globalThis.derpCodesHost?.codes()) || [];
    } catch {
      return;
    }
    if (!codes.length || document.activeElement !== input) {
      return;
    }
    close();
    chip = document.createElement("derp-code-chip");
    chip.derpFor = boxes[0];
    const root = chip.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; position: absolute; z-index: 2147483647; }
      div { display: flex; flex-direction: column; gap: 4px; font: 14px/1.3 system-ui, sans-serif; }
      button { all: unset; cursor: pointer; display: flex; gap: 8px; align-items: center; padding: 8px 12px;
               border-radius: 12px; background: #2f6feb; color: white; box-shadow: 0 4px 14px rgb(0 0 0 / .25); }
      button:hover { background: #2559c4; }
      small { opacity: .8; }
      b { font-variant-numeric: tabular-nums; letter-spacing: .06em; }
    `;
    const list = document.createElement("div");
    for (const item of codes.slice(0, 3)) {
      const button = document.createElement("button");
      const who = [item.issuer, item.account].filter(Boolean).join(" · ");
      button.append("Fill 2FA code ", Object.assign(document.createElement("b"), { textContent: item.code }));
      if (who) {
        button.append(Object.assign(document.createElement("small"), { textContent: who }));
      }
      button.addEventListener("mousedown", e => e.preventDefault());
      button.addEventListener("click", async e => {
        if (!e.isTrusted) {
          return;
        }
        // (A fresh code, in case this one has just run out.)
        const now = ((await globalThis.derpCodesHost.codes().catch(() => null)) || []).find(
          c => c.account === item.account && c.issuer === item.issuer
        );
        fill(boxes, now?.code ?? item.code);
        close();
      });
      list.append(button);
    }
    root.append(style, list);
    const box = boxes.at(-1).getBoundingClientRect();
    const first = boxes[0].getBoundingClientRect();
    chip.style.left = `${Math.max(4, first.left + scrollX)}px`;
    chip.style.top = `${box.bottom + scrollY + 6}px`;
    document.documentElement.append(chip);
  }

  document.addEventListener("focusin", e => offer(e.target), true);
  // (A click on a box that already had focus, and a window coming back to the
  // front with a box focused, give no focusin.)
  document.addEventListener("click", e => e.isTrusted && offer(e.target), true);
  addEventListener("focus", () => offer(document.activeElement));
  document.addEventListener(
    "focusout",
    () =>
      setTimeout(() => {
        if (chip && !boxesFor(document.activeElement)) {
          close();
        }
      }, 150),
    true
  );
  addEventListener("pagehide", close);
  // A box focused before Derp's script came.
  if (document.activeElement) {
    offer(document.activeElement);
  }
})();
