#!/usr/bin/env python3
"""2FA codes, Your devices' new lists, and backups, in desktop Derp as
installed (headless, under Marionette, with a test site of its own). Checks a
code is added (its key encrypted), a site's code box gets a "Fill 2FA code"
chip that fills it (one box, or a row of one-digit boxes), the 2FA codes page
and its ⋮ item, a phone's codes and history arrive through Your devices (and
history isn't sent back; a phone clearing its history clears what it gave),
backups round-trip (and open the reference's, tests/formats.py), and Settings
has 2FA codes and Back up and restore.

    python3 tests/codes_backup.py     (after install.sh; Linux)
"""
import http.server
import functools
import json
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from page_memory import ENGINE, ID, Marionette, check, failures  # noqa: E402

VECTORS = pathlib.Path(__file__).with_name("vectors") / "formats.json"
SITE = """<!doctype html><meta charset="utf-8"><title>Sign in</title>
<label>Code from your authenticator <input id="c" autocomplete="one-time-code" inputmode="numeric"></label>
<div id="split">""" + "".join('<input maxlength="1" inputmode="numeric">' for _ in range(6)) + "</div>"

CHROME = """
const resolve = arguments[arguments.length - 1];
const { DerpPair, keysFor } = ChromeUtils.importESModule("resource://derp/DerpPair.sys.mjs");
const { DerpCodes } = ChromeUtils.importESModule("resource://derp/DerpCodes.sys.mjs");
const { DerpBackup, sealBackup, openBackup } = ChromeUtils.importESModule("resource://derp/DerpBackup.sys.mjs");
const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
const PHONE = "ab".repeat(16);
const visited = async url => !!(await PlacesUtils.history.fetch(url));
(async () => {
%s
})().then(resolve, e => resolve("ERROR " + e + "\\n" + e.stack));
"""


def main():
    site = pathlib.Path(tempfile.mkdtemp())
    (site / "otp.html").write_text(SITE)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(site)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"

    profile = pathlib.Path(tempfile.mkdtemp())
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    (profile / "user.js").write_text(f'user_pref("marionette.port", {port});\nuser_pref("derp.dork.made", true);\n'
                                     'user_pref("derp.pair.relay", "http://127.0.0.1:9/");\nuser_pref("devtools.console.stdout.content", true);\n')
    log = open(profile / "log.txt", "w")
    derp = subprocess.Popen([str(ENGINE), "--headless", "--marionette", "--no-remote", "--profile", str(profile)],
                            env={**os.environ, "MOZ_HEADLESS": "1", "MOZ_REMOTE_ALLOW_SYSTEM_ACCESS": "1"},
                            stdout=log, stderr=subprocess.STDOUT)
    try:
        m = Marionette(port)
        run = lambda body: m.chrome(CHROME % body)  # noqa: E731
        click = lambda css: m.call("WebDriver:ElementClick", {"id": next(iter(m.call("WebDriver:FindElement", {"using": "css selector", "value": css})["value"].values()))})  # noqa: E731
        for _ in range(60):
            if m.chrome(f'return !!WebExtensionPolicy.getByID("{ID}")'):
                break
            time.sleep(1)
        time.sleep(8)

        added = run(f'return await DerpCodes.add("{base}", "otpauth://totp/Test:duck?secret=JBSWY3DPEHPK3PXP&issuer=Test");')
        check(isinstance(added, dict) and added.get("account") == "duck" and added.get("issuer") == "Test", f"a 2FA code is added from an otpauth:// link ({added})")
        bad = run(f'try {{ await DerpCodes.add("{base}", "hello"); return "added"; }} catch (e) {{ return e.message; }}')
        check(bad != "added", f"something that isn't a key is refused ({bad})")
        stored = run('return await IOUtils.readUTF8(PathUtils.join(PathUtils.profileDir, "derp-codes.json"));')
        check("JBSWY3DP" not in stored and "sealed" in stored, "the key is stored encrypted")

        m.go(base + "/otp.html")
        time.sleep(2)
        click("#c")
        time.sleep(1.5)
        # (The first time takes a moment: the key store opens.)
        for _ in range(20):
            if m.content('return !!document.querySelector("derp-code-chip")'):
                break
            time.sleep(0.5)
        check(m.content('return !!document.querySelector("derp-code-chip")'), "a code box gets the Fill 2FA code chip")
        click("derp-code-chip")
        time.sleep(1)
        want = run(f'return (await DerpCodes.now("{base}/"))[0].code;')
        got = m.content('return document.getElementById("c").value')
        check(got == want, f"the chip fills the code ({got!r}, expected {want!r})")
        click("#split input")
        time.sleep(1.5)
        click("derp-code-chip")
        time.sleep(1)
        split = m.content('return [...document.querySelectorAll("#split input")].map(i => i.value).join("")')
        check(len(split) == 6 and split.isdigit(), f"a row of one-digit boxes is filled ({split!r})")

        menu = m.chrome('const b = document.getElementById("appMenu-viewCache").content.querySelector("#derp-codes-button");'
                        ' return b && [b.previousElementSibling.id, b.getAttribute("label")]')
        check(menu == ["appMenu-passwords-button", "2FA codes"], f"⋮ has 2FA codes, after Passwords ({menu})")
        m.chrome('ChromeUtils.importESModule("resource://derp/DerpCodes.sys.mjs").openCodesPage(window)')
        time.sleep(3)
        m.call("WebDriver:SwitchToWindow", {"handle": m.call("WebDriver:GetWindowHandles")[-1]})
        time.sleep(1)
        listed = m.content('return [document.getElementById("add").hidden, [...document.querySelectorAll("li")].map(li => li.innerText)]')
        check(listed[0] is False and len(listed[1]) == 1 and "duck" in listed[1][0], f"the 2FA codes page lists the code and offers to add one for the site ({listed})")

        merged = run("""
          DerpPair.keys = await keysFor(crypto.getRandomValues(new Uint8Array(32)));
          DerpPair.state = { secret: "test", relay: "http://127.0.0.1:9/", device: "cd".repeat(16), ledger: { bookmarks: {}, logins: {}, codes: {} }, imported: {}, cleared: 0, devices: {} };
          await PlacesUtils.history.insert({ url: "https://example.net/mine", title: "Mine", visits: [{ date: new Date(Date.now() - 120000) }] });
          let local = await DerpPair.readLocal();
          await DerpPair.noteLocal(local);
          const now = Date.now();
          const phone = { v: 1, codes: { k: { origin: "https://example.com", account: "duck", issuer: "Ex", secret: "JBSWY3DPEHPK3PXP", digits: 6, period: 30, algorithm: "SHA1", at: now, gone: false } },
                          history: [{ url: "https://example.org/from-phone", title: "Phone page", at: now - 60000 }], cleared: 0 };
          const changes = (await DerpPair.merge(phone, local)) + (await DerpPair.mergeHistory(PHONE, phone));
          local = await DerpPair.readLocal();
          await DerpPair.noteLocal(local);
          const snap = await DerpPair.snapshot(local);
          const again = (await DerpPair.merge(phone, local)) + (await DerpPair.mergeHistory(PHONE, phone));
          return { changes, again, code: (await DerpCodes.all()).some(c => c.origin == "https://example.com" && c.secret == "JBSWY3DPEHPK3PXP"),
                   visit: await visited("https://example.org/from-phone"), sends: snap.history.map(h => h.url),
                   codes: Object.values(snap.codes).map(c => c.secret) };
        """)
        check(isinstance(merged, dict) and merged["changes"] == 2 and merged["again"] == 0 and merged["code"] and merged["visit"],
              f"a phone's 2FA code and history arrive, once ({merged})")
        check(isinstance(merged, dict) and "https://example.org/from-phone" not in merged["sends"] and "https://example.net/mine" in merged["sends"]
              and merged["codes"].count("JBSWY3DPEHPK3PXP") == 2, "this computer sends its own history (not the phone's) and its codes")
        cleared = run("""
          const changes = await DerpPair.mergeHistory(PHONE, { v: 1, history: [], cleared: Date.now() });
          const gone = await DerpPair.merge({ codes: { k: { origin: "https://example.com", account: "duck", at: Date.now() + 5, gone: true } } }, await DerpPair.readLocal());
          return { changes, gone, phone: await visited("https://example.org/from-phone"), mine: await visited("https://example.net/mine"),
                   left: (await DerpCodes.all()).map(c => c.origin) };
        """)
        check(isinstance(cleared, dict) and not cleared["phone"] and cleared["mine"], f"the phone clearing its history clears what it gave, not this computer's own ({cleared})")
        check(isinstance(cleared, dict) and cleared["gone"] == 1 and "https://example.com" not in cleared["left"], "a code deleted on the phone goes here too")
        mine = run("await DerpPair.historyCleared(); const cleared = DerpPair.state.cleared; DerpPair.state = null; return cleared > 0;")
        check(mine is True, "clearing history here is noted for the other devices")

        vector = json.loads(VECTORS.read_text())["backup"]
        backup = run(f"""
          await PlacesUtils.bookmarks.insert({{ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: "https://example.net/b", title: "B" }});
          const file = await sealBackup(await DerpBackup.gather(), "a long passphrase", {{ iterations: 1000 }});
          const inside = await openBackup(file, "a long passphrase");
          let wrong = "opened";
          try {{ await openBackup(file, "not the passphrase"); }} catch (e) {{ wrong = e.message; }}
          await DerpCodes.remove("{base}", "duck");
          const restored = await DerpBackup.restore(inside);
          const again = await DerpBackup.restore(inside);
          const reference = await DerpBackup.restore(await openBackup({json.dumps(vector["file"])}, {json.dumps(vector["passphrase"])}));
          return {{ inside: [inside.bookmarks.length, inside.codes.length], wrong, restored, again, reference,
                   logins: (await Services.logins.getAllLogins()).map(l => [l.origin, l.username, l.password]),
                   codes: (await DerpCodes.all()).map(c => c.origin), look: Services.prefs.getStringPref("derp.look", "") }};
        """)
        ok = isinstance(backup, dict)
        check(ok and backup["inside"] == [1, 1] and backup["wrong"] != "opened", f"a backup has your bookmarks and codes, and needs its passphrase ({backup})")
        check(ok and backup["restored"]["codes"] == 1 and backup["again"] == {"bookmarks": 0, "logins": 0, "codes": 0}, "restoring brings back what's missing, and only once")
        check(ok and backup["reference"] == {"bookmarks": 1, "logins": 1, "codes": 1} and ["https://example.com", "duck", "hunter2 quack ü"] in backup["logins"]
              and backup["look"] == "mint", "the reference's backup restores (bookmark, password, code, Look)")

        m.go("about:preferences#sync")
        time.sleep(3)
        groups = m.content('return ["derpDevices", "derpCodes", "derpBackup"].filter(g => document.querySelector(`setting-group[groupid=${g}]`))')
        check(groups == ["derpDevices", "derpCodes", "derpBackup"], f"Settings has Your devices, 2FA codes and Back up and restore ({groups})")
        try:
            m.call("Marionette:Quit", {"flags": ["eForceQuit"]})
        except Exception:
            pass
    finally:
        try:
            derp.wait(timeout=30)
        except subprocess.TimeoutExpired:
            derp.kill()
        log.close()
        errors = [line for line in (profile / "log.txt").read_text(errors="replace").splitlines()
                  if ("Derp" in line or "derp" in line or "moz-extension" in line) and ("Error" in line or "error" in line)]
        check(not errors, "no errors from Derp" + (":\n" + "\n".join(errors[-10:]) if errors else ""))
        server.shutdown()
        shutil.rmtree(profile, ignore_errors=True)
        shutil.rmtree(site, ignore_errors=True)
    if failures:
        sys.exit(1)


if __name__ == "__main__":
    main()
