#!/usr/bin/env python3
"""Tests relay/derp-relay.php itself, on PHP's own server, with Derp's
pairing protocol (tests/pairing.py) playing the devices: pairing, leaving,
the limits, and the sweep (codes nobody scanned go, pairs stay).

    python3 tests/relay.py        (needs php and the cryptography package)
"""
import os
import pathlib
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import pairing  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
DAY = 86400


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def status(call):
    """The relay's answer to call(): its status, errors included."""
    try:
        return call()
    except urllib.error.HTTPError as e:
        return e.code


def age(path, days):
    when = time.time() - days * DAY
    os.utime(path, (when, when))


def main():
    with tempfile.TemporaryDirectory() as tmp:
        public = pathlib.Path(tmp, "public")
        public.mkdir()
        shutil.copy(ROOT / "relay/derp-relay.php", public)
        boxes = pathlib.Path(tmp, "derp-relay", "boxes")
        port = free_port()
        server = subprocess.Popen(["php", "-S", f"127.0.0.1:{port}", "-t", str(public)],
                                  env={**os.environ, "DERP_RELAY_SWEEP": "1"},
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            url = f"http://127.0.0.1:{port}/derp-relay.php"
            for _ in range(50):
                try:
                    urllib.request.urlopen(url, timeout=2).read()
                    break
                except OSError:
                    time.sleep(0.1)
            run(url, boxes)
        finally:
            server.terminate()
            server.wait()
    print("relay: all good")


def run(url, boxes):
    def pair():
        return pairing.Pair(secrets.token_bytes(32), url)

    def device():
        return secrets.token_hex(16)

    def snap(name):
        return pairing.snapshot("x", name)

    # Two devices pair: both read each other; the box is marked a pair.
    p = pair()
    desk, phone = device(), device()
    assert p.push(desk, snap("Desk")) == 204
    assert p.push(phone, snap("Phone")) == 204
    seen = p.pull()
    assert {seen[desk]["name"], seen[phone]["name"]} == {"Desk", "Phone"}, seen
    box = boxes / p.box
    assert (box / "paired").exists()

    # The wrong token can't write; nothing at all is too little, too much too big.
    stranger = pairing.Pair(p.secret, url)
    stranger.token = "0" * 64
    assert status(lambda: stranger.push(device(), snap("Nope"))) == 403
    assert status(lambda: p._request("POST", b"", {"X-Derp-Token": p.token, "X-Derp-Device": desk})[0]) == 413
    big = b"\x01" + secrets.token_bytes(524288)
    assert status(lambda: p._request("POST", big, {"X-Derp-Token": p.token, "X-Derp-Device": desk})[0]) == 413

    # Six devices at most, but a device gone quiet makes room for a new one.
    others = [device() for _ in range(4)]
    for other in others:
        assert p.push(other, snap("Another")) == 204
    assert status(lambda: p.push(device(), snap("Seventh"))) == 409
    age(box / f"{others[0]}.bin", 31)
    assert p.push(device(), snap("Seventh")) == 204
    assert not (box / f"{others[0]}.bin").exists()

    # Leaving removes the slot; the last one out removes the box.
    for d in [desk, phone, *others[1:]]:
        assert p.leave(d) == 204
    assert len(p.pull()) == 1
    seventh = next(iter(p.pull()))
    assert p.leave(seventh) == 204
    assert not box.exists()

    # A box left without its token (a write that stopped partway) gets one.
    z = pair()
    (boxes / z.box).mkdir()
    assert z.push(device(), snap("Zombie")) == 204
    assert (boxes / z.box / "token").exists()

    # The sweep: a code nobody scanned goes after 3 days; pairs stay, even
    # ones from before the relay marked them.
    lone = pair()
    assert lone.push(device(), snap("Alone")) == 204
    kept = pair()
    assert kept.push(device(), snap("A")) == 204 and kept.push(device(), snap("B")) == 204
    (boxes / kept.box / "paired").unlink()
    for b in (lone, kept):
        for f in (boxes / b.box).iterdir():
            age(f, 4)
    p.pull()  # any request sweeps here
    assert not (boxes / lone.box).exists()
    assert (boxes / kept.box / "paired").exists() and len(kept.pull()) == 2


if __name__ == "__main__":
    main()
