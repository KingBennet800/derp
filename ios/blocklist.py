#!/usr/bin/env python3
"""Derp for iOS's ad blocker: Adblock Plus-style filter lists (EasyList,
EasyPrivacy, the lists uBlock Origin starts with) turned into WebKit content
blocker rules, which Derp compiles on the device. WebKit can't run uBlock
Origin, so this keeps what its rule format can say and leaves the rest out:

- ||example.com^, |https://…, plain patterns with * and ^ → "block", with
  $third-party, $domain=, $match-case and resource types;
- ##selector and example.com##selector (plain CSS) → "css-display-none";
- @@ exceptions → "ignore-previous-rules", after everything they could undo;
- example.com#@#selector, and @@||example.com^$generichide/$elemhide → the
  hidden elements (for those sites) leave out the sites they exempt.

Anything else (scriptlets, extended CSS, redirects, $csp, $removeparam…) is
skipped. A rule WebKit can't compile would sink the whole list, so selectors
and patterns are checked conservatively.

    python3 ios/blocklist.py easylist.txt easyprivacy.txt > blocklist.json
"""
import json
import re
import sys

# A small set for builds without the real lists (and for the tests).
SAMPLE = """! Derp test rules
||ads.example.com^
||tracker.example.net^$third-party
/banner-ad/*$image
##.derp-test-ad
example.org##.sponsored
@@||ads.example.com/allowed/*
||track.example.com^$domain=example.com|~safe.example.com
##.derp-test-box
quiet.example#@#.derp-test-box
@@||plain.example^$generichide
"""

# WebKit's resource types for filter options.
TYPES = {
    "script": "script",
    "image": "image",
    "stylesheet": "style-sheet",
    "css": "style-sheet",
    "font": "font",
    "media": "media",
    "xmlhttprequest": "raw",
    "xhr": "raw",
    "websocket": "websocket",
    "ping": "ping",
    "other": "other",
    "popup": "popup",
    "subdocument": "document",
    "frame": "document",
}
# Options that only narrow a rule, which can be dropped without blocking more.
HARMLESS = {"important", "~important", "all"}
# Characters a selector may use; anything fancier (:has, :-abp-…) is skipped.
SELECTOR = re.compile(r"^[A-Za-z0-9_\-\.#\[\]=\"'~\^\$\*\|:\(\)\s>+,]+$")
PSEUDO = re.compile(r":(?!not\(|nth-child\(|nth-of-type\(|first-child|last-child|first-of-type|last-of-type|only-child|empty\b)")
DOMAIN = re.compile(r"^[a-z0-9.\-]+$")
CHUNK = 250
LIMIT = 149_000


def _pattern(text, anchored_domain):
    """An ABP pattern as WebKit's url-filter regex, or None."""
    if not text or len(text) > 400:
        return None
    start = ""
    end = ""
    if anchored_domain:
        start = r"^[^:]+://+([^:/]+\.)?"
    elif text.startswith("|"):
        start = "^"
        text = text[1:]
    if text.endswith("|"):
        end = "$"
        text = text[:-1]
    out = []
    for ch in text:
        if ch == "*":
            out.append(".*")
        elif ch == "^":
            out.append("[/:?=&]")
        elif ch in ".+?$()[]{}\\|":
            out.append("\\" + ch)
        elif ch.isascii() and ch.isprintable():
            out.append(ch)
        else:
            return None
    # (WebKit has no alternation, so a separator can't also mean the end of
    # the address; addresses always have a path, so ||site^ still matches.)
    pattern = start + "".join(out) + end
    if pattern in ("", "^", ".*", "^.*") or "{" in pattern:
        return None
    return pattern


def _domains(value):
    """$domain=a.com|~b.com → (if, unless), or None if unusable."""
    yes, no = [], []
    for d in value.split("|"):
        neg = d.startswith("~")
        d = d.lstrip("~").lower()
        if not d or not DOMAIN.match(d) or "*" in d:
            return None
        (no if neg else yes).append("*" + d)
    return yes, no


def _network(line):
    """A blocking or exception rule, or None. (See _networks for $domain=a|~b.)"""
    rules = _networks(line)
    return rules[0] if rules else None


def _networks(line):
    """The rules for a blocking or exception line: none, one, or (for
    $domain=a.com|~b.a.com, which one WebKit trigger can't say) the rule for
    a.com plus an exception for b.a.com."""
    exception = line.startswith("@@")
    if exception:
        line = line[2:]
    # Regular expression filters (/…/, maybe with options) are skipped.
    if line.startswith("/") and re.search(r"/(\$[^/]*)?$", line[1:]):
        return []
    options = []
    if "$" in line:
        line, _, opts = line.rpartition("$")
        options = [o.strip() for o in opts.split(",") if o.strip()]
    trigger = {}
    types = []
    exempt = []
    for option in options:
        name, _, value = option.partition("=")
        name = name.lower()
        if name in ("third-party", "3p"):
            trigger["load-type"] = ["third-party"]
        elif name in ("~third-party", "first-party", "1p"):
            trigger["load-type"] = ["first-party"]
        elif name == "domain":
            domains = _domains(value)
            if domains is None:
                return []
            yes, no = domains
            if yes:
                trigger["if-domain"] = yes
                exempt = no
            elif no:
                trigger["unless-domain"] = no
        elif name == "match-case":
            trigger["url-filter-is-case-sensitive"] = True
        elif name in TYPES:
            types.append(TYPES[name])
        elif name == "document" and exception:
            types.append("document")
        elif name in HARMLESS:
            continue
        else:
            return []
    anchored = line.startswith("||")
    pattern = _pattern(line[2:] if anchored else line, anchored)
    if pattern is None:
        return []
    trigger = {"url-filter": pattern, **trigger}
    if types:
        trigger["resource-type"] = sorted(set(types))
        if "document" in types and not exception:
            trigger["load-context"] = ["child-frame"]
    rules = [{"trigger": trigger, "action": {"type": "ignore-previous-rules" if exception else "block"}}]
    if exempt and not exception:
        rules.append({"trigger": {**trigger, "if-domain": exempt}, "action": {"type": "ignore-previous-rules"}})
    return rules


def _selector_ok(selector):
    return len(selector) < 500 and SELECTOR.match(selector) and not PSEUDO.search(selector) and selector.count("(") == selector.count(")")


def convert(texts):
    """WebKit rules from the given filter lists' texts."""
    block, exceptions = [], []
    generic, by_domain = [], {}
    # Selectors some sites keep (example.com#@#.ad), and sites that keep all generic ones.
    kept, plain = {}, set()
    seen = set()
    for text in texts:
        for raw in text.splitlines():
            line = raw.strip()
            if not line or line.startswith("!") or line.startswith("["):
                continue
            if line in seen:
                continue
            seen.add(line)
            if "##" in line and "#?#" not in line and "#$#" not in line and "#@#" not in line:
                domains, _, selector = line.partition("##")
                if selector.startswith("+js(") or not _selector_ok(selector):
                    continue
                if not domains:
                    generic.append(selector)
                    continue
                names = domains.split(",")
                if any(n.startswith("~") or not DOMAIN.match(n.lower()) for n in names):
                    continue
                key = tuple(sorted("*" + n.lower() for n in names))
                by_domain.setdefault(key, []).append(selector)
                continue
            if "#@#" in line:
                domains, _, selector = line.partition("#@#")
                names = [n.lower() for n in domains.split(",") if n]
                if not names:
                    kept[selector] = None  # kept everywhere: never hidden
                elif all(DOMAIN.match(n) for n in names) and kept.get(selector, ()) is not None:
                    kept.setdefault(selector, set()).update("*" + n for n in names)
                continue
            if "#" in line and re.search(r"#[@?$%]#", line):
                continue
            whole = re.match(r"^@@\|\|([a-z0-9.\-]+)\^?\$(?:.*,)?(generichide|elemhide|ghide|ehide)(,.*)?$", line, re.I)
            if whole:
                plain.add("*" + whole.group(1).lower())
                continue
            for rule in _networks(line):
                (exceptions if rule["action"]["type"] == "ignore-previous-rules" else block).append(rule)
    hiding = []
    everywhere = [s for s in dict.fromkeys(generic) if s not in kept]
    for i in range(0, len(everywhere), CHUNK):
        trigger = {"url-filter": ".*"}
        if plain:
            trigger["unless-domain"] = sorted(plain)
        hiding.append({"trigger": trigger, "action": {"type": "css-display-none", "selector": ", ".join(everywhere[i:i + CHUNK])}})
    # A selector some sites keep hides everywhere else (one kept everywhere, nowhere).
    for selector in dict.fromkeys(generic):
        if kept.get(selector, 0):
            trigger = {"url-filter": ".*", "unless-domain": sorted(kept[selector] | plain)}
            hiding.append({"trigger": trigger, "action": {"type": "css-display-none", "selector": selector}})
    for domains, selectors in by_domain.items():
        # (Not where a site keeps it: example.com##.x with example.com#@#.x.)
        selectors = [s for s in selectors if s not in kept or (kept[s] is not None and not set(domains) <= kept[s])]
        for i in range(0, len(selectors), CHUNK):
            hiding.append({"trigger": {"url-filter": ".*", "if-domain": list(domains)},
                           "action": {"type": "css-display-none", "selector": ", ".join(selectors[i:i + CHUNK])}})
    # WebKit's limit for one list: if it's over, blocking rules give way, never
    # the exceptions (dropping one of those would block what a site needs).
    room = max(0, LIMIT - len(hiding) - len(exceptions))
    return block[:room] + hiding + exceptions


if __name__ == "__main__":
    texts = [open(path, encoding="utf-8", errors="replace").read() for path in sys.argv[1:]] or [SAMPLE]
    json.dump(convert(texts), sys.stdout, separators=(",", ":"))
