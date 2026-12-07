#!/usr/bin/env python3
"""Desktop Derp's pairing (src/features/DerpPair.sys.mjs, run in Node) against
the reference (tests/pairing.py): the same keys from a secret, and each opens
what the other seals.

    python3 tests/desktop_pairing.py        (needs node and the cryptography package)
"""
import base64
import json
import pathlib
import secrets
import subprocess
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pairing  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent

# DerpPair outside Firefox: its imports are lazy, so a stand-in ChromeUtils will do.
DESKTOP = """
globalThis.ChromeUtils = { defineESModuleGetters() {} };
const { DerpPair, keysFor } = await import(process.argv[1]);
const input = JSON.parse(process.argv[2]);
const bytes = text => Uint8Array.from(Buffer.from(text, "base64"));
DerpPair.keys = await keysFor(bytes(input.secret));
DerpPair.state = { device: input.mine };
const opened = await DerpPair.unseal(bytes(input.blob), input.theirs);
const sealed = await DerpPair.seal({ v: 1, name: "Derp on a computer", echo: opened.name });
console.log(JSON.stringify({ box: DerpPair.keys.box, token: DerpPair.keys.token, opened, sealed: Buffer.from(sealed).toString("base64") }));
"""


def main():
    pair = pairing.Pair(secrets.token_bytes(32))
    phone, computer = secrets.token_hex(16), secrets.token_hex(16)
    snapshot = pairing.snapshot(phone, "Derp on a phone", kind="phone", bookmarks={"https://example.com/": {"at": 1, "title": "Ex"}})
    blob = pair.seal(snapshot, phone)
    module = (ROOT / "src/features/DerpPair.sys.mjs").as_uri()
    given = json.dumps({"secret": base64.b64encode(pair.secret).decode(), "blob": base64.b64encode(blob).decode(),
                        "theirs": phone, "mine": computer})
    out = subprocess.run(["node", "--input-type=module", "-e", DESKTOP, module, given], capture_output=True, text=True, check=True)
    desktop = json.loads(out.stdout)
    assert desktop["box"] == pair.box, "box names differ"
    assert desktop["token"] == pair.token, "write tokens differ"
    assert desktop["opened"] == snapshot, desktop["opened"]
    back = pair.open(base64.b64decode(desktop["sealed"]), computer)
    assert back == {"v": 1, "name": "Derp on a computer", "echo": "Derp on a phone"}, back
    print("desktop pairing: matches tests/pairing.py")


if __name__ == "__main__":
    main()
