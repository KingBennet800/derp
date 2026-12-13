#!/usr/bin/env bash
# Install, update or repair Derp on Linux or macOS. Safe to re-run.
#
#   bash install.sh            install, or refresh Derp's files
#   bash install.sh --engine   also fetch the newest engine right now
#   bash install.sh --update   refresh Derp's files only (what the updater runs)
#   bash install.sh --ci       non-interactive install for CI (no login items)
#
# Or straight from GitHub:
#   curl -fsSL https://raw.githubusercontent.com/KingBennet800/derp/main/install.sh | bash
#
# Everything lives in your home folder; nothing needs root.
set -euo pipefail

# Derp installs for your account (in your home folder): as root it would end
# up root's, or leave files your own updates can't change. (DERP_ALLOW_ROOT=1
# where root is the only account, a container say.)
if [[ ${EUID:-$(id -u)} -eq 0 && -z ${DERP_ALLOW_ROOT:-} ]]; then
  echo "derp: run the installer without sudo; Derp installs for your account" >&2
  exit 1
fi

SRC=
if [[ -f ${BASH_SOURCE[0]:-} ]]; then SRC=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); fi

# Run from a pipe or as a lone file: fetch the latest release, check it
# against the release's checksums, and run its installer instead. (Through
# the release's own files: GitHub's API is rate-limited per IP address.)
if [[ ! $SRC || ! -f $SRC/src/lib.sh ]]; then
  releases=https://github.com/KingBennet800/derp/releases
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  curl -fsSL "$releases/latest/download/SHA256SUMS" -o "$work/SHA256SUMS"
  tarball=$(grep -oE 'derp-[0-9]+(\.[0-9]+)*\.tar\.gz$' "$work/SHA256SUMS" | head -n1)
  [[ $tarball ]] || { echo "derp: couldn't find the latest release" >&2; exit 1; }
  version=${tarball#derp-}
  curl -fsSL "$releases/download/v${version%.tar.gz}/$tarball" -o "$work/$tarball"
  (cd "$work" && grep " $tarball\$" SHA256SUMS >expected &&
    if command -v sha256sum >/dev/null; then sha256sum -c --quiet expected; else shasum -a 256 -c expected >/dev/null; fi) ||
    { echo "derp: release download failed its checksum" >&2; exit 1; }
  tar -xzf "$work/$tarball" -C "$work"
  bash "$work"/derp-*/install.sh "$@"
  exit
fi

# shellcheck source=src/lib.sh
source "$SRC/src/lib.sh"

mode=install engine_now='' ci=''
for arg in "$@"; do
  case $arg in
    --engine) engine_now=1 ;;
    --update) mode=update ;;
    --ci) ci=1 ;;
    *) die "unknown option: $arg" ;;
  esac
done

say "Installing Derp $(cat "$SRC/VERSION") for $PLATFORM"
mkdir -p "$DERP_HOME"/{brand,config,lib,profile}
cp -Rp "$SRC"/brand/{derp.svg,derp-private.svg,derp-splash.svg,derp-glyph.svg,derp-private-glyph.svg,brand.ftl,brand.properties,aboutDialog.css,build} "$DERP_HOME/brand/"
cp -p "$SRC"/config/{derp-prefs.js,policies.json,distribution.ini,autoconfig.js,derp.cfg} "$DERP_HOME/config/"
# The new features and theme are copied in beside the old ones, then swapped
# in by renaming: an update stopped partway (Derp's usually running) never
# leaves Derp without them. (One stopped between the two renames left .old.)
for part in features theme; do
  from=$SRC/theme
  [[ $part == features ]] && from=$SRC/src/features
  if [[ ! -e $DERP_HOME/$part && -e $DERP_HOME/$part.old ]]; then mv "$DERP_HOME/$part.old" "$DERP_HOME/$part"; fi
  rm -rf "$DERP_HOME/$part.new" "$DERP_HOME/$part.old"
  cp -Rp "$from" "$DERP_HOME/$part.new"
  if [[ -e $DERP_HOME/$part ]]; then mv "$DERP_HOME/$part" "$DERP_HOME/$part.old"; fi
  mv "$DERP_HOME/$part.new" "$DERP_HOME/$part"
  rm -rf "$DERP_HOME/$part.old"
done
for f in derp-patch.py lib.sh derp-update; do
  # -p keeps mtimes, so an unchanged patcher doesn't trigger a re-brand. The
  # new file is renamed into place: derp-update runs this installer, and bash
  # keeps reading the running script from its original file.
  if ! cmp -s "$SRC/src/$f" "$DERP_HOME/lib/$f" 2>/dev/null; then
    cp -p "$SRC/src/$f" "$DERP_HOME/lib/.$f.new"
    mv -f "$DERP_HOME/lib/.$f.new" "$DERP_HOME/lib/$f"
  fi
done
install -m 755 "$SRC/uninstall.sh" "$DERP_HOME/lib/uninstall.sh"
chmod +x "$DERP_HOME/lib/derp-update"
cp "$SRC/VERSION" "$DERP_HOME/VERSION"
# This run fetches the newest engine itself, so the updater can wait its 6 hours.
[[ $mode == install ]] && touch "$DERP_HOME/.update-checked"
derp_python >/dev/null

if [[ $PLATFORM == linux ]]; then
  bin=$HOME/.local/bin apps=$HOME/.local/share/applications icons=$HOME/.local/share/icons/hicolor
  mkdir -p "$bin" "$apps"
  install -m 755 "$SRC/src/derp" "$bin/derp"
  # (The path's quoted in the file, for a home with a space in it; escaped here for sed.)
  sed "s|@BIN@|$(printf '%s' "$bin" | sed 's/[|&\\]/\\&/g')|g" "$SRC/src/derp.desktop" >"$apps/derp.desktop"
  for size in 16 22 24 32 48 64 128 256 512; do
    install -Dm644 "$SRC/brand/build/icons/derp-$size.png" "$icons/${size}x$size/apps/derp.png"
  done
  install -Dm644 "$SRC/brand/derp.svg" "$icons/scalable/apps/derp.svg"
  if command -v gtk-update-icon-cache >/dev/null; then gtk-update-icon-cache -qtf "$icons" || true; fi
  if command -v update-desktop-database >/dev/null; then update-desktop-database -q "$apps" || true; fi
elif [[ ! $ci ]]; then
  # macOS: check for updates at login and every 6 hours.
  agent=$HOME/Library/LaunchAgents/$DERP_BUNDLE_ID.update.plist
  mkdir -p "$(dirname "$agent")"
  cat >"$agent" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$DERP_BUNDLE_ID.update</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$DERP_HOME/lib/derp-update</string><string>--background</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>21600</integer>
  <key>ProcessType</key><string>Background</string>
</dict>
</plist>
EOF
  # The updater runs --update from this agent, so only a full install reloads it.
  if [[ $mode == install ]]; then
    launchctl bootout "gui/$(id -u)" "$agent" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$agent" 2>/dev/null || say "Couldn't load the update agent; it starts at next login"
  fi
fi

current=$(engine_version "$DERP_ENGINE")
if [[ -z $current || $engine_now ]]; then
  latest=$(latest_firefox_version || true)
  [[ $latest ]] || die "couldn't reach Mozilla to find the latest engine"
  if [[ -z $current ]] || version_newer "$latest" "$current" || [[ $engine_now ]]; then
    stage_engine "$latest"
    apply_staged
    [[ -e $DERP_STAGED ]] && say "Derp is running; the new engine is used once you quit it"
  fi
elif [[ $PLATFORM == linux ]]; then
  say "Branding the engine"
  rc=0
  "$(derp_python)" -I "$DERP_HOME/lib/derp-patch.py" --launch >/dev/null || rc=$?
  case $rc in
    0 | 3) ;;
    10) say "Derp is running — restart it to pick up the changes" ;;
    *) die "branding failed (exit $rc)" ;;
  esac
elif derp_running; then
  say "Derp is running; its new look is applied after you quit it"
else
  say "Branding Derp.app"
  brand_engine "$DERP_APP"
  register_app
fi

# Open Derp right away: the first thing it does is have you make your dork.
open_derp() {
  if [[ $PLATFORM == macos ]]; then
    open "$DERP_APP" 2>/dev/null
  else
    [[ ${WAYLAND_DISPLAY:-}${DISPLAY:-} ]] || return 1
    setsid -f "$HOME/.local/bin/derp" </dev/null >/dev/null 2>&1
  fi
}

if [[ $mode == install ]]; then
  if [[ ! $ci ]] && ! derp_running && open_derp; then
    say "Done. Derp is opening: first, make your dork!"
  elif [[ $PLATFORM == linux ]]; then
    say "Done. Open Derp from your app grid, or run: derp"
  else
    say "Done. Derp is in ~/Applications; open it from Launchpad or Spotlight."
  fi
fi
