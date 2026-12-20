#!/usr/bin/env python3
"""Derp's shared formats, in Python: 2FA codes (TOTP, RFC 6238, and the
otpauth:// links sites show as QR codes) and the backup file. Desktop Derp
(src/features/DerpCodes.sys.mjs, DerpBackup.sys.mjs), Derp for Android
(Codes.kt, Backup.kt) and Derp for iOS (Codes.swift, Backup.swift) each have
their own copy; all are checked against tests/vectors/formats.json, which
this writes (--write) and checks.

A backup is a JSON file:

    {"derp": "backup", "v": 1,
     "kdf": {"name": "PBKDF2", "hash": "SHA-256", "iterations": 600000, "salt": <base64, 16 bytes>},
     "cipher": {"name": "AES-GCM", "iv": <base64, 12 bytes>},
     "data": <base64: AES-256-GCM ciphertext with its 16-byte tag at the end>}

The key is PBKDF2-HMAC-SHA256 of the passphrase (UTF-8) for 32 bytes. Inside
is JSON (UTF-8):

    {"made": <ms>, "from": "desktop" | "android" | "ios",
     "bookmarks": [{"url", "title"}],
     "logins": [{"origin", "realm", "form", "username", "password"}],
     "codes": [{"origin", "account", "issuer", "secret", "digits", "period", "algorithm"}],
     "settings": {"doodle": "google" | "duckduckgo", "doodleAI": bool, "look": <a Look's name>}}

Restoring adds what's missing and updates what changed; it removes nothing.
A 2FA code's secret is base32, upper case, without padding.

    python3 tests/formats.py           # checks the vectors (and desktop Derp's copy, with node)
    python3 tests/formats.py --write   # writes them again
"""
import base64
import hashlib
import hmac
import json
import pathlib
import shutil
import struct
import subprocess
import sys
import urllib.parse

VECTORS = pathlib.Path(__file__).with_name("vectors") / "formats.json"
ALGORITHMS = {"SHA1": hashlib.sha1, "SHA256": hashlib.sha256, "SHA512": hashlib.sha512}
MIN_ITERATIONS, MAX_ITERATIONS = 1000, 10_000_000
ROOT = pathlib.Path(__file__).resolve().parent.parent

# Desktop Derp's copy (DerpCodes, DerpBackup), outside Firefox: their imports
# are lazy, so a stand-in ChromeUtils will do.
DESKTOP = """
globalThis.ChromeUtils = { defineESModuleGetters() {} };
const [codesURL, backupURL, vectorsPath, pythonBackup] = process.argv.slice(1);
const { totp, parseOtpauth, base32Secret } = await import(codesURL);
const { sealBackup, openBackup } = await import(backupURL);
const v = JSON.parse(require("fs").readFileSync(vectorsPath, "utf8"));
const out = { totp: [], otpauth: [], keys: [] };
for (const t of v.totp) out.totp.push(await totp(t.secret, t.time, t));
for (const o of v.otpauth) out.otpauth.push(parseOtpauth(o.link));
for (const k of v.keys) out.keys.push(base32Secret(k.text));
out.opens = await openBackup(v.backup.file, v.backup.passphrase);
try { await openBackup(v.backup.file, v.backup.wrong); out.wrong = "opened"; } catch (e) { out.wrong = "refused"; }
out.sealed = await sealBackup(v.backup.payload, v.backup.passphrase, { iterations: 1000 });
console.log(JSON.stringify(out));
"""


def base32_secret(text):
    """A 2FA key as sites show it (spaces, dashes, lower case, padding or not), normalized; None if it isn't one."""
    clean = "".join(ch for ch in text.upper() if ch not in " -\t").rstrip("=")
    if not clean or any(ch not in "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567" for ch in clean):
        return None
    try:
        raw = base64.b32decode(clean + "=" * (-len(clean) % 8))
    except ValueError:
        return None
    return clean if len(raw) >= 10 else None


def totp(secret, at, digits=6, period=30, algorithm="SHA1"):
    """The code for base32 [secret] at [at] (seconds)."""
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    mac = hmac.new(key, struct.pack(">Q", int(at) // period), ALGORITHMS[algorithm]).digest()
    offset = mac[-1] & 0x0F
    number = struct.unpack(">I", mac[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10 ** digits).zfill(digits)


def parse_otpauth(link):
    """An otpauth://totp/… link: {issuer, account, secret, digits, period, algorithm}, or None."""
    url = urllib.parse.urlsplit(link.strip())
    if url.scheme.lower() != "otpauth" or url.netloc.lower() != "totp":
        return None
    query = dict(urllib.parse.parse_qsl(url.query))
    secret = base32_secret(query.get("secret", ""))
    if not secret:
        return None
    label = urllib.parse.unquote(url.path.lstrip("/"))
    issuer, _, account = label.partition(":") if ":" in label else ("", "", label)
    digits = int(query.get("digits", 6)) if query.get("digits", "6").isdigit() else 6
    period = int(query.get("period", 30)) if query.get("period", "30").isdigit() else 30
    algorithm = query.get("algorithm", "SHA1").upper()
    if digits not in (6, 7, 8) or not 10 <= period <= 120 or algorithm not in ALGORITHMS:
        return None
    return {
        "issuer": query.get("issuer", issuer).strip(),
        "account": account.strip(),
        "secret": secret,
        "digits": digits,
        "period": period,
        "algorithm": algorithm,
    }


def _key(passphrase, salt, iterations):
    return hashlib.pbkdf2_hmac("sha256", passphrase.encode(), salt, iterations, 32)


def seal_backup(payload, passphrase, salt, iv, iterations=600_000):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    data = AESGCM(_key(passphrase, salt, iterations)).encrypt(iv, json.dumps(payload).encode(), None)
    return json.dumps({
        "derp": "backup",
        "v": 1,
        "kdf": {"name": "PBKDF2", "hash": "SHA-256", "iterations": iterations, "salt": base64.b64encode(salt).decode()},
        "cipher": {"name": "AES-GCM", "iv": base64.b64encode(iv).decode()},
        "data": base64.b64encode(data).decode(),
    })


def open_backup(text, passphrase):
    """The backup's contents; ValueError if it isn't a Derp backup, or the passphrase is wrong."""
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    try:
        box = json.loads(text)
        assert box["derp"] == "backup" and box["v"] == 1
        iterations = int(box["kdf"]["iterations"])
        assert MIN_ITERATIONS <= iterations <= MAX_ITERATIONS
        salt, iv, data = (base64.b64decode(v) for v in (box["kdf"]["salt"], box["cipher"]["iv"], box["data"]))
    except (ValueError, KeyError, TypeError, AssertionError) as e:
        raise ValueError("not a Derp backup") from e
    try:
        return json.loads(AESGCM(_key(passphrase, salt, iterations)).decrypt(iv, data, None))
    except InvalidTag as e:
        raise ValueError("wrong passphrase") from e


def make_vectors():
    seeds = {"SHA1": b"12345678901234567890", "SHA256": b"12345678901234567890123456789012",
             "SHA512": b"1234567890" * 6 + b"1234"}
    # RFC 6238, appendix B.
    rfc = {59: ("94287082", "46119246", "90693936"), 1111111109: ("07081804", "68084774", "25091201"),
           1234567890: ("89005924", "91819424", "93441116"), 2000000000: ("69279037", "90698825", "38618901")}
    totps = []
    for at, codes in rfc.items():
        for algorithm, code in zip(("SHA1", "SHA256", "SHA512"), codes):
            secret = base64.b32encode(seeds[algorithm]).decode().rstrip("=")
            totps.append({"secret": secret, "algorithm": algorithm, "digits": 8, "period": 30, "time": at, "code": code})
    secret = "JBSWY3DPEHPK3PXP"
    totps.append({"secret": secret, "algorithm": "SHA1", "digits": 6, "period": 30, "time": 1700000000,
                  "code": totp(secret, 1700000000)})
    links = [
        "otpauth://totp/Example:duck%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example",
        "otpauth://totp/duck?secret=jbsw%20y3dp%20ehpk%203pxp&digits=8&period=60&algorithm=sha256",
        "otpauth://totp/ACME%20Co:quack?secret=JBSWY3DPEHPK3PXP&issuer=ACME%20Co&algorithm=SHA512",
        "otpauth://hotp/Example:duck?secret=JBSWY3DPEHPK3PXP&counter=1",
        "otpauth://totp/Example:duck?secret=not-base32!",
    ]
    keys = ["JBSW Y3DP EHPK 3PXP", "jbswy3dpehpk3pxp====", "JBSW-Y3DP-EHPK-3PXP", "hello", "ABC"]
    payload = {
        "made": 1766000000000,
        "from": "desktop",
        "bookmarks": [{"url": "https://example.com/", "title": "Example Domain"}],
        "logins": [{"origin": "https://example.com", "realm": "", "form": "https://example.com",
                    "username": "duck", "password": "hunter2 quack ü"}],
        "codes": [{"origin": "https://example.com", "account": "duck@example.com", "issuer": "Example",
                   "secret": "JBSWY3DPEHPK3PXP", "digits": 6, "period": 30, "algorithm": "SHA1"}],
        "settings": {"doodle": "duckduckgo", "doodleAI": False, "look": "mint"},
    }
    passphrase = "correct horse duck"
    backup = seal_backup(payload, passphrase, bytes(range(16)), bytes(range(100, 112)), iterations=1000)
    return {
        "totp": totps,
        "otpauth": [{"link": link, "parsed": parse_otpauth(link)} for link in links],
        "keys": [{"text": key, "secret": base32_secret(key)} for key in keys],
        "backup": {"passphrase": passphrase, "wrong": "incorrect horse duck", "file": backup, "payload": payload},
    }


def main():
    vectors = make_vectors()
    if "--write" in sys.argv:
        VECTORS.parent.mkdir(exist_ok=True)
        VECTORS.write_text(json.dumps(vectors, indent=2, ensure_ascii=False) + "\n")
        print(f"wrote {VECTORS}")
        return
    saved = json.loads(VECTORS.read_text())
    failures = 0

    def check(ok, what):
        nonlocal failures
        print(f"  {'ok  ' if ok else 'FAIL'}  {what}")
        failures += not ok

    for v in saved["totp"]:
        check(totp(v["secret"], v["time"], v["digits"], v["period"], v["algorithm"]) == v["code"], f"TOTP {v['algorithm']} at {v['time']}")
    for v in saved["otpauth"]:
        check(parse_otpauth(v["link"]) == v["parsed"], f"otpauth {v['link'][:48]}")
    for v in saved["keys"]:
        check(base32_secret(v["text"]) == v["secret"], f"key {v['text']!r}")
    b = saved["backup"]
    check(open_backup(b["file"], b["passphrase"]) == b["payload"], "backup opens with its passphrase")
    try:
        open_backup(b["file"], b["wrong"])
        check(False, "backup refuses the wrong passphrase")
    except ValueError:
        check(True, "backup refuses the wrong passphrase")
    check(saved == make_vectors(), "vectors are up to date (python3 tests/formats.py --write)")
    if shutil.which("node"):
        features = ROOT / "src/features"
        run = subprocess.run(["node", "--input-type=commonjs", "-e", f"(async () => {{ {DESKTOP} }})()",
                              (features / "DerpCodes.sys.mjs").as_uri(), (features / "DerpBackup.sys.mjs").as_uri(), str(VECTORS)],
                             capture_output=True, text=True)
        if run.returncode:
            check(False, f"desktop Derp's copy runs: {run.stderr.strip()[-400:]}")
        else:
            got = json.loads(run.stdout)
            check(got["totp"] == [v["code"] for v in saved["totp"]], "desktop: TOTP codes")
            check(got["otpauth"] == [v["parsed"] for v in saved["otpauth"]], "desktop: otpauth links")
            check(got["keys"] == [v["secret"] for v in saved["keys"]], "desktop: keys")
            check(got["opens"] == b["payload"] and got["wrong"] == "refused", "desktop: opens the backup, refuses the wrong passphrase")
            check(open_backup(got["sealed"], b["passphrase"]) == b["payload"], "desktop's backup opens here")
    else:
        print("  (no node: desktop Derp's copy not checked)")
    if failures:
        sys.exit(f"\n{failures} check(s) failed")
    print("\nAll good")


if __name__ == "__main__":
    main()
