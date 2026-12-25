/* 2FA codes: the 6-digit codes (TOTP, RFC 6238) sites ask for after your
 * password, made by Derp, so you don't need an authenticator app. Each is
 * for one site: you add it on the site's own page (⋮ → 2FA codes), from the
 * key the site shows (or its otpauth:// link), and Derp offers the code when
 * that site asks for one (fill-code.js). Derp for Android and iPhone add them
 * by scanning the site's QR code; Your devices carries them between your
 * devices, like passwords (DerpPair.sys.mjs).
 *
 * They're kept in the profile (derp-codes.json), each key encrypted the way
 * Derp's saved passwords are (with the Primary Password, if you set one).
 * tests/formats.py has the same code generator and link reader, and
 * tests/vectors/formats.json checks them. */

const FILE = "derp-codes.json";
export const CODES_CHANGED = "derp-codes-changed";
const ALGORITHMS = { SHA1: "SHA-1", SHA256: "SHA-256", SHA512: "SHA-512" };
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** A 2FA key as sites show it (spaces, dashes, lower case, padding or not),
 * normalized; null if it isn't one. */
export function base32Secret(text) {
  const clean = String(text ?? "")
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/=+$/, "");
  if (!clean || [...clean].some(ch => !BASE32.includes(ch)) || [1, 3, 6].includes(clean.length % 8)) {
    return null;
  }
  return Math.floor((clean.length * 5) / 8) >= 10 ? clean : null;
}

function base32Bytes(secret) {
  const out = [];
  let bits = 0;
  let value = 0;
  for (const ch of secret) {
    value = (value << 5) | BASE32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** The code for base32 [secret] at [at] (seconds). */
export async function totp(secret, at, { digits = 6, period = 30, algorithm = "SHA1" } = {}) {
  const key = await crypto.subtle.importKey("raw", base32Bytes(secret), { name: "HMAC", hash: ALGORITHMS[algorithm] }, false, ["sign"]);
  const counter = new Uint8Array(8);
  let step = Math.floor(at / period);
  for (let i = 7; i >= 0; i--) {
    counter[i] = step % 256;
    step = Math.floor(step / 256);
  }
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = mac[mac.length - 1] & 0x0f;
  const number = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(number % 10 ** digits).padStart(digits, "0");
}

/** An otpauth://totp/… link: { issuer, account, secret, digits, period, algorithm }, or null. */
export function parseOtpauth(link) {
  const url = URL.parse(String(link ?? "").trim());
  if (!url || url.protocol !== "otpauth:") {
    return null;
  }
  // (otpauth://totp/Label: the "host" is the kind.)
  const [, kind, path = ""] = url.href.match(/^otpauth:\/\/([^/?#]*)\/?([^?#]*)/i) || [];
  if (kind?.toLowerCase() !== "totp") {
    return null;
  }
  const query = url.searchParams;
  const secret = base32Secret(query.get("secret") ?? "");
  if (!secret) {
    return null;
  }
  let label;
  try {
    label = decodeURIComponent(path);
  } catch {
    label = path;
  }
  const [issuer, account] = label.includes(":") ? [label.slice(0, label.indexOf(":")), label.slice(label.indexOf(":") + 1)] : ["", label];
  const number = (name, fallback) => (/^\d+$/.test(query.get(name) ?? String(fallback)) ? Number(query.get(name) ?? fallback) : fallback);
  const digits = number("digits", 6);
  const period = number("period", 30);
  const algorithm = (query.get("algorithm") ?? "SHA1").toUpperCase();
  if (![6, 7, 8].includes(digits) || period < 10 || period > 120 || !ALGORITHMS[algorithm]) {
    return null;
  }
  return { issuer: (query.get("issuer") ?? issuer).trim(), account: account.trim(), secret, digits, period, algorithm };
}

/** "https://example.com" for a page's address; null if it isn't a web page. */
export function siteOf(url) {
  const parsed = URL.parse(url ?? "");
  return parsed && /^https?:$/.test(parsed.protocol) ? parsed.origin : null;
}

/** Whether a code for [origin] belongs on a page at [url]: the same site,
 * or one of its own (accounts.example.com for example.com, and back). */
export function sameSite(origin, url) {
  const a = URL.parse(origin ?? "");
  const b = URL.parse(url ?? "");
  if (!a || !b || !/^https?:$/.test(b.protocol)) {
    return false;
  }
  const bare = host => host.replace(/^www\./, "");
  const [x, y] = [bare(a.hostname), bare(b.hostname)];
  return x === y || x.endsWith("." + y) || y.endsWith("." + x);
}

const keyOf = code => `${code.origin}\n${code.account}`;

/** Opens the 2FA codes page (page memory's extension has it), ready to add
 * a code for the site in [win]'s tab. */
export function openCodesPage(win) {
  const policy = WebExtensionPolicy.getByID("page-memory@kingbennet800.github.io");
  if (!policy) {
    return;
  }
  const site = siteOf(win.gBrowser.currentURI?.spec);
  const url = policy.getURL("codes.html") + (site ? `?site=${encodeURIComponent(site)}` : "");
  win.switchToTabHavingURI(url, true, { replaceQueryString: true, triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
}

// (Read from the file each time, not kept: Derp's code and its built-in
// extension may each load this module, from different addresses.)
export const DerpCodes = {
  sdr: null,
  codes: [],

  get file() {
    return PathUtils.join(PathUtils.profileDir, FILE);
  },

  get crypto() {
    this.sdr ??= Cc["@mozilla.org/login-manager/crypto/SDR;1"].getService(Ci.nsILoginManagerCrypto);
    return this.sdr;
  },

  /** Your codes, with their keys still encrypted. */
  async load() {
    const saved = await IOUtils.readJSON(this.file).catch(() => null);
    this.codes = Array.isArray(saved?.codes) ? saved.codes.filter(c => c && typeof c.origin == "string" && typeof c.sealed == "string") : [];
    return this.codes;
  },

  async save() {
    await IOUtils.writeJSON(this.file, { v: 1, codes: this.codes }, { tmpPath: this.file + ".tmp" });
    Services.obs.notifyObservers(null, CODES_CHANGED);
  },

  /** Every code, its key opened: for Your devices and backups. */
  async all() {
    const codes = await this.load();
    // (SDR won't take an empty list.)
    const secrets = codes.length ? await this.crypto.decryptMany(codes.map(c => c.sealed)) : [];
    return codes.map(({ sealed, ...code }, i) => ({ ...code, secret: secrets[i] }));
  },

  /** Adds (or replaces) a code: { origin, account, issuer, secret, digits, period, algorithm }. */
  async put(code) {
    const origin = siteOf(code.origin);
    const secret = base32Secret(code.secret);
    if (!origin || !secret) {
      throw new Error("That isn't a 2FA key");
    }
    const entry = {
      origin,
      account: String(code.account ?? "").slice(0, 300),
      issuer: String(code.issuer ?? "").slice(0, 300),
      digits: [6, 7, 8].includes(code.digits) ? code.digits : 6,
      period: code.period >= 10 && code.period <= 120 ? code.period : 30,
      algorithm: ALGORITHMS[code.algorithm] ? code.algorithm : "SHA1",
      added: Number(code.added) || Date.now(),
    };
    const [sealed] = await this.crypto.encryptMany([secret]);
    const codes = await this.load();
    const at = codes.findIndex(c => keyOf(c) === keyOf(entry));
    if (at >= 0) {
      codes[at] = { ...entry, added: codes[at].added, sealed };
    } else {
      codes.push({ ...entry, sealed });
    }
    await this.save();
    return entry;
  },

  /** Adds a code for [origin] from what you pasted: a key, or an otpauth:// link. */
  async add(origin, text, account = "") {
    const link = parseOtpauth(text);
    const secret = link?.secret ?? base32Secret(text);
    if (!secret) {
      throw new Error("That isn't a 2FA key");
    }
    return this.put({ ...link, origin, secret, account: account || link?.account || "" });
  },

  async remove(origin, account) {
    const codes = await this.load();
    this.codes = codes.filter(c => keyOf(c) !== keyOf({ origin, account }));
    if (this.codes.length !== codes.length) {
      await this.save();
    }
  },

  /** The codes for now, without their keys: for the 2FA codes page, or for
   * the page at [url] (only its site's). */
  async now(url = null) {
    const codes = (await this.load()).filter(c => !url || sameSite(c.origin, url));
    if (!codes.length) {
      return [];
    }
    const secrets = await this.crypto.decryptMany(codes.map(c => c.sealed));
    const seconds = Date.now() / 1000;
    return Promise.all(
      codes.map(async (c, i) => ({
        origin: c.origin,
        account: c.account,
        issuer: c.issuer,
        code: await totp(secrets[i], seconds, c),
        left: Math.ceil(c.period - (seconds % c.period)),
        period: c.period,
      }))
    );
  },
};
