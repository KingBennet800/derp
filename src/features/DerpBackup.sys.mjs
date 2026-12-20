/* Back up and restore: one file with your bookmarks, passwords, 2FA codes and
 * a few settings, locked with a passphrase you choose, that any Derp (on a
 * computer or a phone) can restore. The format is in tests/formats.py:
 * PBKDF2-SHA256 for the key, AES-256-GCM for the contents. Restoring adds
 * what's missing and updates what changed; it removes nothing. */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  DerpCodes: "resource://derp/DerpCodes.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
});

const ITERATIONS = 600000;
const MIN_ITERATIONS = 1000;
const MAX_ITERATIONS = 10000000;
const MIN_PASSPHRASE = 8;
export const LOOKS = ["derp", "grape", "mint", "peach", "bubblegum", "graphite"];

const encoder = new TextEncoder();
const toB64 = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join(""));
const fromB64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const isText = (value, max = 4096) => typeof value == "string" && value.length <= max;
const isWeb = url => isText(url) && /^https?:\/\/[^\s]+$/i.test(url);
const originOf = url => URL.parse(url ?? "")?.origin ?? null;

async function keyFor(passphrase, salt, iterations) {
  const base = await crypto.subtle.importKey("raw", encoder.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/** The backup file's text for [payload]. */
export async function sealBackup(payload, passphrase, { iterations = ITERATIONS, salt, iv } = {}) {
  salt ??= crypto.getRandomValues(new Uint8Array(16));
  iv ??= crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(passphrase, salt, iterations);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(JSON.stringify(payload))));
  return JSON.stringify({
    derp: "backup",
    v: 1,
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: toB64(salt) },
    cipher: { name: "AES-GCM", iv: toB64(iv) },
    data: toB64(data),
  });
}

export class BackupError extends Error {}

/** What's in a backup file; a BackupError if it isn't one, or the passphrase is wrong. */
export async function openBackup(text, passphrase) {
  let salt, iv, data, iterations;
  try {
    const box = JSON.parse(text);
    if (box.derp !== "backup" || box.v !== 1 || box.kdf?.name !== "PBKDF2" || box.cipher?.name !== "AES-GCM") {
      throw new Error();
    }
    iterations = box.kdf.iterations;
    if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
      throw new Error();
    }
    [salt, iv, data] = [box.kdf.salt, box.cipher.iv, box.data].map(fromB64);
  } catch {
    throw new BackupError("That isn’t a Derp backup.");
  }
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await keyFor(passphrase, salt, iterations), data);
  } catch {
    throw new BackupError("That passphrase doesn’t open this backup.");
  }
  return JSON.parse(new TextDecoder().decode(plain));
}

export const DerpBackup = {
  /** Everything a backup holds, from this computer. */
  async gather() {
    const db = await lazy.PlacesUtils.promiseDBConnection();
    const rows = await db.execute(
      `SELECT h.url, b.title FROM moz_bookmarks b
         JOIN moz_places h ON h.id = b.fk
         JOIN moz_bookmarks p ON p.id = b.parent
       WHERE b.type = 1 AND p.parent <> (SELECT id FROM moz_bookmarks WHERE guid = 'tags________')
       ORDER BY b.dateAdded`
    );
    const bookmarks = new Map();
    for (const row of rows) {
      const url = row.getResultByName("url");
      if (isWeb(url) && !bookmarks.has(url)) {
        bookmarks.set(url, row.getResultByName("title") || "");
      }
    }
    const logins = (await Services.logins.getAllLogins())
      .filter(l => isWeb(l.origin))
      .map(l => ({ origin: l.origin, realm: l.httpRealm || "", form: l.formActionOrigin || "", username: l.username, password: l.password }));
    const codes = (await lazy.DerpCodes.all()).map(({ origin, account, issuer, secret, digits, period, algorithm }) => ({
      origin,
      account,
      issuer,
      secret,
      digits,
      period,
      algorithm,
    }));
    return {
      made: Date.now(),
      from: "desktop",
      bookmarks: [...bookmarks].map(([url, title]) => ({ url, title })),
      logins,
      codes,
      settings: {
        doodle: Services.prefs.getStringPref("derp.doodle.results", "google") === "duckduckgo" ? "duckduckgo" : "google",
        doodleAI: Services.prefs.getBoolPref("derp.doodle.ai", false),
        look: Services.prefs.getStringPref("derp.look", "derp"),
      },
    };
  },

  /** Adds what's missing and updates what changed; returns how many of each. */
  async restore(payload) {
    const done = { bookmarks: 0, logins: 0, codes: 0 };
    const bookmarks = Array.isArray(payload?.bookmarks) ? payload.bookmarks : [];
    const have = new Set((await this.gather().catch(() => ({ bookmarks: [] }))).bookmarks.map(b => b.url));
    for (const { url, title } of bookmarks.filter(b => isWeb(b?.url))) {
      if (have.has(url)) {
        continue;
      }
      have.add(url);
      try {
        await lazy.PlacesUtils.bookmarks.insert({ parentGuid: lazy.PlacesUtils.bookmarks.unfiledGuid, url, title: isText(title, 1000) ? title : "" });
        done.bookmarks++;
      } catch (e) {
        console.warn("Derp backup: couldn't add a bookmark", e);
      }
    }

    const mine = await Services.logins.getAllLogins();
    for (const l of Array.isArray(payload?.logins) ? payload.logins : []) {
      const origin = isWeb(l?.origin) ? originOf(l.origin) : null;
      if (!origin || !isText(l.username) || !isText(l.password) || !l.password) {
        continue;
      }
      const realm = isText(l.realm, 1000) ? l.realm : "";
      const form = isText(l.form, 1000) ? l.form : "";
      try {
        const same = mine.find(m => m.origin === origin && (m.httpRealm || "") === realm && m.username === l.username);
        if (same) {
          if (same.password !== l.password) {
            const bag = Cc["@mozilla.org/hash-property-bag;1"].createInstance(Ci.nsIWritablePropertyBag2);
            bag.setPropertyAsAString("password", l.password);
            await Services.logins.modifyLoginAsync(same, bag);
            done.logins++;
          }
          continue;
        }
        const login = Cc["@mozilla.org/login-manager/loginInfo;1"].createInstance(Ci.nsILoginInfo);
        login.init(origin, realm ? null : form || origin, realm || null, l.username, l.password, "", "");
        mine.push(await Services.logins.addLoginAsync(login));
        done.logins++;
      } catch (e) {
        console.warn("Derp backup: couldn't add a password", e);
      }
    }

    const codes = new Map((await lazy.DerpCodes.all()).map(c => [`${c.origin}\n${c.account}`, c]));
    for (const c of Array.isArray(payload?.codes) ? payload.codes : []) {
      try {
        const now = codes.get(`${originOf(c?.origin)}\n${c?.account ?? ""}`);
        if (now && ["secret", "issuer", "digits", "period", "algorithm"].every(k => now[k] === c[k])) {
          continue;
        }
        await lazy.DerpCodes.put({ ...c, account: isText(c.account ?? "", 300) ? (c.account ?? "") : "" });
        done.codes++;
      } catch (e) {
        console.warn("Derp backup: couldn't add a 2FA code", e);
      }
    }

    const settings = payload?.settings ?? {};
    if (["google", "duckduckgo"].includes(settings.doodle)) {
      Services.prefs.setStringPref("derp.doodle.results", settings.doodle);
    }
    if (typeof settings.doodleAI == "boolean") {
      Services.prefs.setBoolPref("derp.doodle.ai", settings.doodleAI);
    }
    if (LOOKS.includes(settings.look)) {
      Services.prefs.setStringPref("derp.look", settings.look);
    }
    return done;
  },

  // ── From Settings: pick a passphrase and a file ─────────────────────────

  async pickFile(win, save) {
    const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    picker.init(win.browsingContext, save ? "Save a Derp backup" : "Restore a Derp backup", save ? Ci.nsIFilePicker.modeSave : Ci.nsIFilePicker.modeOpen);
    picker.appendFilter("Derp backup", "*.derpbackup");
    picker.appendFilters(Ci.nsIFilePicker.filterAll);
    if (save) {
      picker.defaultString = `Derp backup ${new Date().toISOString().slice(0, 10)}.derpbackup`;
      picker.defaultExtension = "derpbackup";
    }
    const result = await new Promise(resolve => picker.open(resolve));
    return result === Ci.nsIFilePicker.returnCancel ? null : picker.file.path;
  },

  passphrase(win, text) {
    const value = { value: "" };
    return Services.prompt.promptPassword(win, "Derp backup", text, value) ? value.value : null;
  },

  async save(win) {
    let passphrase;
    for (let text = "Choose a passphrase for this backup. You’ll need it to restore it: Derp can’t get it back for you."; ; ) {
      passphrase = this.passphrase(win, text);
      if (passphrase === null) {
        return;
      }
      if (passphrase.length < MIN_PASSPHRASE) {
        text = `That’s too short: use at least ${MIN_PASSPHRASE} characters (a few words is best).`;
        continue;
      }
      const again = this.passphrase(win, "Type the passphrase again.");
      if (again === null) {
        return;
      }
      if (again === passphrase) {
        break;
      }
      text = "Those didn’t match. Choose a passphrase for this backup.";
    }
    const path = await this.pickFile(win, true);
    if (!path) {
      return;
    }
    try {
      const payload = await this.gather();
      await IOUtils.writeUTF8(path, await sealBackup(payload, passphrase), { tmpPath: path + ".tmp" });
      await IOUtils.setPermissions(path, 0o600).catch(() => {});
      Services.prompt.alert(
        win,
        "Derp backup",
        `Saved: ${payload.bookmarks.length} bookmarks, ${payload.logins.length} passwords and ${payload.codes.length} 2FA codes. Keep the file somewhere safe, and the passphrase somewhere else.`
      );
    } catch (e) {
      console.error(e);
      Services.prompt.alert(win, "Derp backup", `Couldn’t save the backup: ${e.message || e}`);
    }
  },

  async restoreFrom(win) {
    const path = await this.pickFile(win, false);
    if (!path) {
      return;
    }
    let text;
    try {
      text = await IOUtils.readUTF8(path);
    } catch (e) {
      Services.prompt.alert(win, "Derp backup", `Couldn’t read that file: ${e.message || e}`);
      return;
    }
    for (let ask = "The passphrase for this backup:"; ; ) {
      const passphrase = this.passphrase(win, ask);
      if (passphrase === null) {
        return;
      }
      try {
        const done = await this.restore(await openBackup(text, passphrase));
        Services.prompt.alert(
          win,
          "Derp backup",
          `Restored: ${done.bookmarks} bookmarks, ${done.logins} passwords and ${done.codes} 2FA codes added or updated, and your settings. Nothing was removed.`
        );
        return;
      } catch (e) {
        if (!(e instanceof BackupError)) {
          console.error(e);
          Services.prompt.alert(win, "Derp backup", `Couldn’t restore the backup: ${e.message || e}`);
          return;
        }
        if (/isn’t a Derp backup/.test(e.message)) {
          Services.prompt.alert(win, "Derp backup", e.message);
          return;
        }
        ask = `${e.message} Try again:`;
      }
    }
  },
};
