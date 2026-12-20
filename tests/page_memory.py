#!/usr/bin/env python3
"""Page memory and Calm this page (src/features/page-memory/) in desktop
Derp, as installed: Derp runs headless under Marionette, with a test site of
its own. Checks the built-in extension starts (with its experiment API), a
page is remembered, a later visit shows what's new and offers your spot, your
spot reaches Your devices, Calm this page's shortcut calms, ⋮ → Rebuild
this page brings the swarm (and takes it away), Derp's built-in extensions
are hidden, clearing history forgets, and turning page memory off leaves
pages alone.

    python3 tests/page_memory.py     (after install.sh; Linux)
"""
import functools
import http.server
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

ID = "page-memory@kingbennet800.github.io"
ENGINE = pathlib.Path(os.environ.get("DERP_ENGINE", pathlib.Path.home() / ".local/share/derp/firefox/firefox"))
WORDS = "apple brook cedar delta ember fjord grove harbor islet juniper kestrel lagoon meadow nectar orchid pebble quartz ripple sorrel thistle".split()
failures = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what, flush=True)
    if not ok:
        failures.append(what)


def page(extra):
    out = ['<!doctype html><meta charset="utf-8"><title>Page memory test</title>'
           "<style>body{max-width:640px;margin:0 auto;font:17px/1.6 serif}header{position:sticky;top:0;background:#ffe}"
           ".spin{display:inline-block;animation:s 1s linear infinite}@keyframes s{to{transform:rotate(360deg)}}</style>"
           '<header>Sticky <span class="spin">*</span></header><h1>A long page</h1>']
    for i in range(1, 41):
        if extra and i in (5, 18):
            out.append(f"<p>Brand new paragraph {i}: the ducks came back with news nobody expected, and everybody listened.</p>")
        out.append(f"<p>Paragraph {WORDS[i % 20]} {WORDS[i * 7 % 20]} {WORDS[i * 3 % 20]}. Ducks sleep with one eye open "
                   f"near the {WORDS[i * 11 % 20]}, on a long page worth scrolling, part {i}.</p>")
    return "\n".join(out)


class Marionette:
    def __init__(self, port):
        for _ in range(120):
            try:
                self.sock = socket.create_connection(("127.0.0.1", port), timeout=60)
                break
            except OSError:
                time.sleep(0.5)
        else:
            raise RuntimeError("Marionette didn't start")
        self.read()
        self.id = 0
        self.call("WebDriver:NewSession", {})

    def read(self):
        size = b""
        while not size.endswith(b":"):
            size += self.sock.recv(1)
        data = b""
        while len(data) < int(size[:-1]):
            data += self.sock.recv(int(size[:-1]) - len(data))
        return json.loads(data)

    def call(self, name, params=None):
        self.id += 1
        body = json.dumps([0, self.id, name, params or {}]).encode()
        self.sock.sendall(str(len(body)).encode() + b":" + body)
        _, _, error, result = self.read()
        if error:
            raise RuntimeError(f"{name}: {error.get('message')}")
        return result

    def chrome(self, script, *args):
        self.call("Marionette:SetContext", {"value": "chrome"})
        name = "WebDriver:ExecuteAsyncScript" if "resolve" in script else "WebDriver:ExecuteScript"
        return self.call(name, {"script": script, "args": list(args)}).get("value")

    def content(self, script):
        self.call("Marionette:SetContext", {"value": "content"})
        return self.call("WebDriver:ExecuteScript", {"script": script}).get("value")

    def go(self, url):
        self.call("Marionette:SetContext", {"value": "content"})
        self.call("WebDriver:Navigate", {"url": url})


STORED = """
  const resolve = arguments[arguments.length - 1];
  (async () => {
    const { ExtensionStorageIDB } = ChromeUtils.importESModule("resource://gre/modules/ExtensionStorageIDB.sys.mjs");
    const ext = WebExtensionPolicy.getByID(arguments[0]).extension;
    const db = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(ext));
    const all = await db.get(null);
    if (typeof arguments[1] == "string") {
      // Another page with this one's record, from two days ago: the test's "later visit".
      const record = all[arguments[1]];
      record.seen -= 2 * 86400000;
      await db.set({ [arguments[2]]: record });
    }
    return Object.keys(all);
  })().then(resolve, e => resolve(String(e)));
"""


def main():
    site = pathlib.Path(tempfile.mkdtemp())
    (site / "one.html").write_text(page(False))
    (site / "two.html").write_text(page(True))
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(Quiet, directory=str(site))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"

    profile = pathlib.Path(tempfile.mkdtemp())
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    (profile / "user.js").write_text(f'user_pref("marionette.port", {port});\nuser_pref("derp.dork.made", true);\n'
                                     'user_pref("derp.doodle.results", "google");\n')
    log = open(profile / "log.txt", "w")
    derp = subprocess.Popen([str(ENGINE), "--headless", "--marionette", "--no-remote", "--profile", str(profile)],
                            env={**os.environ, "MOZ_HEADLESS": "1", "MOZ_REMOTE_ALLOW_SYSTEM_ACCESS": "1"},
                            stdout=log, stderr=subprocess.STDOUT)
    try:
        m = Marionette(port)
        # The built-in extension installs a few seconds into startup.
        addon = None
        for _ in range(60):
            addon = m.chrome("""
              const resolve = arguments[arguments.length - 1];
              const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
              AddonManager.getAddonByID(arguments[0]).then(a => resolve(a && { active: a.isActive, privileged: a.isPrivileged }));
            """, ID)
            if addon and addon.get("active"):
                break
            time.sleep(1)
        check(bool(addon and addon["active"] and addon["privileged"]), "page memory's extension is on (privileged, for its experiment API)")
        # (Its background page, which answers its shortcut and your history, starts a moment later.)
        time.sleep(10)
        m.chrome('window.__spots = []; Services.obs.addObserver((s, t, data) => window.__spots.push(JSON.parse(data)), "derp-page-spot");')

        m.go(base + "/one.html")
        # (Scrolled once page memory has noted the page: it's watching by then.)
        for _ in range(20):
            if f"page {base}/one.html" in m.chrome(STORED, ID):
                break
            time.sleep(0.5)
        m.content("window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.5)")
        for _ in range(20):
            spots = m.chrome("return window.__spots")
            if spots:
                break
            time.sleep(0.5)
        check(any(s["url"].endswith("/one.html") and s["spot"] and 0.4 < s["spot"]["f"] < 0.6 for s in spots), "your spot reaches Derp")
        file_ = m.chrome("""
          const file = Services.io.getProtocolHandler("resource").QueryInterface(Ci.nsIResProtocolHandler).getSubstitution("derp").QueryInterface(Ci.nsIFileURL).file.clone();
          file.append("DerpPair.sys.mjs");
          return file.lastModifiedTime;
        """)
        tabs = m.chrome(f'return ChromeUtils.importESModule("resource://derp/DerpPair.sys.mjs?v={file_}").DerpPair.readTabs()')
        check(any(t["url"].endswith("/one.html") and t.get("read", {}).get("t") for t in tabs), "Your devices sends the tab with your spot")

        stored = m.chrome(STORED, ID, f"page {base}/one.html", f"page {base}/two.html")
        check(f"page {base}/one.html" in stored, "the page is remembered")
        m.go(base + "/two.html")
        time.sleep(3.5)
        seen = m.content("""
          const shelf = document.querySelector("derp-memory");
          return { chips: shelf ? [...shelf.shadowRoot.children].map(c => c.textContent) : [],
                   glowing: [...document.querySelectorAll("p")].filter(p => p.style.boxShadow).map(p => p.textContent.slice(0, 22)) };
        """)
        check(seen["glowing"] == ["Brand new paragraph 5:", "Brand new paragraph 18"], f"what's new glows ({seen['glowing']})")
        check(any("2 new parts since you last looked, 2 days ago" in c for c in seen["chips"]), "a chip says what's new")
        check(any("Pick up where you left off" in c for c in seen["chips"]), "a chip offers your spot")

        # Calm this page, with its shortcut (Alt+Shift+C).
        m.call("Marionette:SetContext", {"value": "chrome"})
        keys = ["", "", "C"]
        m.call("WebDriver:PerformActions", {"actions": [{"type": "key", "id": "keys", "actions":
            [{"type": "keyDown", "value": k} for k in keys] + [{"type": "keyUp", "value": k} for k in reversed(keys)]}]})
        time.sleep(1.5)
        calm = m.content("""
          return { header: getComputedStyle(document.querySelector("header")).position,
                   spin: getComputedStyle(document.querySelector(".spin")).animationPlayState };
        """)
        check(calm == {"header": "static", "spin": "paused"}, f"Calm this page holds the page still ({calm})")

        # ⋮ → Calm this page and Rebuild this page, after Find; Rebuild brings the swarm, and again takes it away.
        items = m.chrome("""
          const find = document.getElementById("appMenu-viewCache").content.querySelector("#appMenu-find-button2")
            || document.getElementById("appMenu-find-button2");
          return [find.nextElementSibling?.getAttribute("label"), find.nextElementSibling?.nextElementSibling?.getAttribute("label")];
        """)
        check(items == ["Calm this page", "Rebuild this page"], f"⋮ has Calm this page and Rebuild this page ({items})")
        m.chrome('Services.obs.notifyObservers(null, "derp-page-action", "swarm");')
        time.sleep(4)
        check(m.content('return !!document.querySelector("swarm-rebuild")'), "Rebuild this page brings the swarm")
        m.chrome('Services.obs.notifyObservers(null, "derp-page-action", "swarm");')
        time.sleep(2)
        check(not m.content('return !!document.querySelector("swarm-rebuild")'), "Rebuild this page again stops it")
        hidden = m.chrome("""
          const resolve = arguments[arguments.length - 1];
          const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
          AddonManager.getAddonsByTypes(["extension"]).then(all => resolve(all.filter(a => a.id.endsWith("@kingbennet800.github.io")).map(a => a.hidden)));
        """)
        check(hidden == [True, True], f"Derp's built-in extensions are hidden ({hidden})")

        # Settings → Derp draws (an unregistered pref leaves the whole page blank),
        # with page memory's setting and Doodle's AI answers (off) in it.
        m.go("about:preferences#derp")
        time.sleep(4)
        shown = m.content("""
          const deep = (root, sel) => {
            const found = root.querySelector(sel);
            if (found) return found;
            for (const el of root.querySelectorAll("*")) {
              const inner = el.shadowRoot && deep(el.shadowRoot, sel);
              if (inner) return inner;
            }
            return null;
          };
          return [deep(document, "#derpPageMemory")?.checked, deep(document, "#derpDoodleAI")?.checked];
        """)
        check(shown == [True, False], f"Settings → Derp has Page memory (on) and Doodle's AI answers (off) ({shown})")

        m.chrome('Services.obs.notifyObservers(null, "browser:purge-session-history");')
        time.sleep(1.5)
        left = m.chrome(STORED, ID)
        check(left == [], f"clearing history forgets pages ({left})")

        m.chrome('Services.prefs.setBoolPref("derp.memory.enabled", false);')
        m.go(base + "/one.html?off")
        time.sleep(3)
        check(f"page {base}/one.html?off" not in m.chrome(STORED, ID), "with page memory off, pages aren't remembered")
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
        errors = [line for line in (profile / "log.txt").read_text(errors="replace").splitlines() if "page-memory" in line or "moz-extension" in line]
        check(not errors, "no errors from page memory's scripts" + (":\n" + "\n".join(errors[-10:]) if errors else ""))
        server.shutdown()
        shutil.rmtree(profile, ignore_errors=True)
    if failures:
        sys.exit(1)


if __name__ == "__main__":
    main()
