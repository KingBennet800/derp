#!/usr/bin/env python3
"""Derp for iOS's app icons, from Derp's orb (brand/derp.svg), at 1024px:

- AppIcon-1024.png: light, the orb on Derp's icon background (Android's too);
- AppIcon-dark-1024.png: dark (iOS 18 dark Home Screens), on Derp's dark gray;
- AppIcon-tinted-1024.png: tinted (iOS 18 tinted icons), the orb in gray on
  black, which iOS colors with the tint you pick.

The orb is big: about four fifths of the icon. Needs ImageMagick; the PNGs
are kept in the repo (CI's Mac has nothing to draw SVG with).

    python3 ios/icon.py
"""
import pathlib
import re
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "ios"
SIZE = 1024
# The orb is a 400-unit circle (r=200 at 256,262) in the 512 drawing; its shadow sits below.
ORB = 820
SCALE = ORB / 400
CENTER = (512, 486)

# Background: light as Android's adaptive icon (#F4F6FA); dark as desktop Derp's dark frame.
LIGHT = '<rect width="1024" height="1024" fill="#F4F6FA"/>'
DARK = """<defs><radialGradient id="bg" cx="512" cy="430" r="720" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="#2A2A2D"/><stop offset="1" stop-color="#121213"/></radialGradient>
  <radialGradient id="glow" cx="512" cy="486" r="520" gradientUnits="userSpaceOnUse">
  <stop offset="0.6" stop-color="#2FD6BE" stop-opacity=".22"/><stop offset="1" stop-color="#2FD6BE" stop-opacity="0"/></radialGradient></defs>
<rect width="1024" height="1024" fill="url(#bg)"/><circle cx="512" cy="486" r="520" fill="url(#glow)"/>"""
BLACK = '<rect width="1024" height="1024" fill="#000"/>'


def orb(dark):
    """Derp's orb, placed and scaled; on dark, its ground shadow goes (it'd vanish anyway)."""
    svg = (ROOT / "brand/derp.svg").read_text(encoding="utf-8")
    inner = re.search(r"<svg[^>]*>(.*)</svg>", svg, re.S).group(1)
    if dark:
        inner = re.sub(r'\s*<ellipse cx="256" cy="478"[^>]*/>', "", inner)
    tx = CENTER[0] - 256 * SCALE
    ty = CENTER[1] - 262 * SCALE
    return f'<g transform="translate({tx:.2f} {ty:.2f}) scale({SCALE:.4f})">{inner}</g>'


def render(name, background, dark, gray=False):
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{SIZE}" height="{SIZE}" viewBox="0 0 {SIZE} {SIZE}">{background}{orb(dark)}</svg>'
    with tempfile.TemporaryDirectory() as tmp:
        source = pathlib.Path(tmp) / "icon.svg"
        source.write_text(svg, encoding="utf-8")
        target = OUT / name
        command = ["magick", "-background", "none", "-density", "96", str(source), "-resize", f"{SIZE}x{SIZE}"]
        if gray:
            command += ["-colorspace", "Gray", "-level", "0%,92%"]
        command += ["-alpha", "off", "-depth", "8", "-strip", "-define", "png:compression-level=9", str(target)]
        subprocess.run(command, check=True)
        print(f"icon.py: wrote {target.relative_to(ROOT)}")


if __name__ == "__main__":
    render("AppIcon-1024.png", LIGHT, dark=False)
    render("AppIcon-dark-1024.png", DARK, dark=True)
    render("AppIcon-tinted-1024.png", BLACK, dark=True, gray=True)
