# Derp

A fast, fluid web browser built on Firefox, with its own name, logo, look and defaults.

**Website: https://bennettholland.com/derp**

Derp is the official Mozilla Firefox engine, downloaded straight from Mozilla
and verified, then rebranded and tuned on your machine. Derp never redistributes
Firefox: the installer fetches it from ftp.mozilla.org and checks it the
platform's way (Mozilla's GPG-signed checksums on Linux, Mozilla's Apple
signature on macOS, Mozilla's Authenticode signature on Windows). Everything
installs into your user account; nothing needs root or admin.

## Install

**Linux** (x86-64, ARM64) and **macOS** (Apple silicon, Intel):

```bash
curl -fsSL https://raw.githubusercontent.com/KingBennet800/derp/main/install.sh | bash
```

**Windows** 10/11 (x64, ARM64), in PowerShell:

```powershell
irm https://raw.githubusercontent.com/KingBennet800/derp/main/install.ps1 | iex
```

**Android** 8 or newer: download
[Derp for Android](https://github.com/KingBennet800/derp/releases/latest/download/derp-android-arm64.apk)
on your phone and open it (Android asks once to let your browser install apps).
That APK fits nearly every phone; there are also
[32-bit ARM](https://github.com/KingBennet800/derp/releases/latest/download/derp-android-arm.apk) and
[x86-64](https://github.com/KingBennet800/derp/releases/latest/download/derp-android-x86_64.apk) builds.
See [Derp for Android](#derp-for-android).

The one-liners download the latest [release](https://github.com/KingBennet800/derp/releases),
check it against the release's `SHA256SUMS`, and run its installer. When it's
done, Derp opens and has you make your dork first. You can also
download a release (or clone this repo) and run `install.sh` / `install.ps1` from it.
Run the installer again at any time to repair Derp.

Afterwards Derp is in your app grid (Linux), `~/Applications` (macOS) or the
Start menu (Windows). To make it your default browser, pick Derp in your system's
default-apps settings (`xdg-settings set default-web-browser derp.desktop` on Linux).

| | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Derp's files | `~/.local/share/derp` | `~/Library/Application Support/Derp` | `%LOCALAPPDATA%\Derp` |
| The app | `~/.local/bin/derp` | `~/Applications/Derp.app` | Start menu → Derp |
| Your profile | `…/derp/profile` | `…/Derp/profile` | `…\Derp\profile` |
| Update log | `…/derp/update.log` | `…/Derp/update.log` | `…\Derp\update.log` |

Put your own UI tweaks in `profile/chrome/custom.css`; reinstalls keep them.

## Updates

Derp keeps itself current, both Derp and its engine:

- **Derp** (theme, features, installer): new releases from this repo are
  downloaded, checked against their `SHA256SUMS` and installed.
- **The engine**: when Mozilla ships a new Firefox, Derp downloads and verifies
  it, brands it next to the current one, and swaps it in the next time Derp
  isn't running, already branded.

Checks run at most every 6 hours: when you open Derp on Linux, from a login
agent on macOS, and from the "Derp Update" scheduled task on Windows. Firefox's
own updater is off because it would install stock, Firefox-branded files. To
check right away, use **Settings → Derp → Updates → Check for updates**, which
runs the same updater and says how it went (or run `lib/derp-update` on Linux
and macOS, `lib\derp-update.ps1` on Windows, from Derp's files folder).

## Uninstall

Linux:

```bash
bash ~/.local/share/derp/lib/uninstall.sh
```

macOS:

```bash
bash ~/Library/Application\ Support/Derp/lib/uninstall.sh
```

Windows:

```powershell
powershell -ExecutionPolicy Bypass -File $env:LOCALAPPDATA\Derp\lib\uninstall.ps1
```

Your profile (bookmarks, history, logins) is kept; add `--purge` (`-Purge` on
Windows) to delete it too.

## What's different from stock Firefox

- **Look**: quiet and minimal. Tabs sit in the title bar; the selected tab is
  outlined by a hairline that runs on as the toolbar's top edge, with no
  separators and close buttons that appear on hover. The toolbar holds just
  sidebar, back, forward and reload, plus the extensions and ⋮ menus; the
  address bar has no pill until you hover or type, and its page buttons
  (bookmark, reader view, install) appear on hover. uBlock Origin lives in the
  extensions menu, and the bookmarks bar is off (Ctrl+Shift+B). Neutral grays, a blue accent, no translucency or blur.
  Follows GNOME light/dark; private windows are dark with a violet tint. Works
  with any theme: the selected tab takes the theme's toolbar color.
- **Looks** (Settings → Derp → Look): Grape, Mint, Peach, Bubblegum or
  Graphite instead of Derp's blue, light and dark, in the window, its menus and
  Derp's pages, switching at once.
- **What's new**: after an update brings something new, Derp shows what came
  with it and where to find it (`src/features/whatsnew.json`, on Android
  too); Settings → Derp → Updates shows it again.
- **Screenshot with stickers** (a page's right-click menu): a picture of what
  you see of the page, with stickers you drag on: your dork, the duck, the
  snail, a ghost, googly eyes, hearts, stars, shades, a crown and a "derp!"
  bubble. Drag a sticker's handle to resize and turn it. Save puts it in
  Downloads; Copy puts it on the clipboard.
- **Derp touches**: loading tabs show a tiny bouncing Derp orb, and a
  lime-teal-blue shimmer runs under the toolbar while a page loads, and the
  highlighted address-bar suggestion gets a soft wash of the same gradient. Derp pops in on every new tab and wiggles if you hover it,
  and a bookmark star pops when you star a page. Buttons act out what they do:
  back and forward nudge, reload twists, + and × spin. Switching tabs and
  light/dark fades smoothly. All motion is off when the system asks for reduced
  motion.
- **Just for fun** (all off by default; Settings → Derp → Just for fun):
  - **Duck mode**: 1 in 10 times you press Enter in the address bar, a duck
    waddles along it and eats what you typed. Quack.
  - **Dork pet**: your dork becomes a pet. Each day you use Derp is a day
    together, and some days unlock outfits (a flower, a bow tie, a crown, a
    wizard hat, a monocle, a starry night); it naps on its button while you're
    away and wiggles when you point at it.
  - **Snail mode**: when a page takes more than 3 seconds, a snail crawls along
    the loading bar, and zooms off once the page is there.
  - **Peekaboo**: now and then (1 in 6 new tabs) your dork peeks up from the
    bottom of the window and waves.
  - **Party mode**: confetti when you bookmark a page.
  - **Sleepy tabs**: tabs Memory Saver has put to sleep snore (💤).
  - **Power typing**: sparks fly from the address bar as you type.
  - **Hiccups**: now and then (1 in 12 pages) a page gets the hiccups. Hic!
  - **Tab ghosts**: a tab you close drifts away as a little ghost.
  - **Rainbow mode**: the loading bar is a rainbow.
  - **Seasons**: when a window opens (and now and then a new tab), the season
    drifts down over the toolbar: snow, blossoms, sunshine or leaves, with
    hearts for Valentine's Day and pumpkins for Halloween.
  - **Download duck**: a duck carries each download to the downloads button.
- **Fluid**: spring-physics smooth scrolling with momentum, elastic overscroll and
  kinetic touchpad scrolling.
- **Fast**: GPU canvas, shader pre-caching, more parallel connections, a bigger
  DNS/TLS cache, less frequent session writes, and uBlock Origin pre-installed
  (removable).
- **Quiet**: no telemetry, studies, remote rollouts, sponsored tiles/suggestions
  or onboarding nags; no default bookmarks. The previous session is restored on start.
- **No Mozilla account or services**: no sign-in, Sync or Send Tab, and none of
  Mozilla's online services: no VPN, Relay email masks, Monitor breach alerts,
  online address-bar suggestions, weather, stories, Firefox Labs, "More from
  Mozilla", feedback or "report broken site" forms, and no crash reports sent to
  Mozilla. Derp has its own account instead: your dork (below). Still on,
  because they keep you safe or are what the
  engine is: security updates to certificate revocation lists and blocklists,
  Safe Browsing, add-on installs and updates from addons.mozilla.org, and
  downloads of on-device translation models.
- **Doodle**: Derp's own search engine, and the default. It has googly eyes
  for its oo's. Its results come from Google or DuckDuckGo, as you pick when
  you first start Derp (right after making your dork; later, Settings → Derp →
  Doodle, or ⋮ → Search engine on Android); with DuckDuckGo, Doodle's searches
  and suggestions go straight there, never to Google. Either way they're in
  Doodle's look: Doodle's header
  and search box, results on cards in Derp's colors (dark while Derp is dark),
  with credit to Google or DuckDuckGo and their ads left as they are, and
  without their AI (Google's AI Overviews and AI Mode, DuckDuckGo's Search
  Assist and Duck.ai) or Google's Sign in. If you want the AI answers, turn
  on Show AI answers (desktop: Settings → Derp → Doodle; Android: ⋮ → AI
  answers in Doodle; iPhone and iPad: ⋯ → Search engine). Derp tells Google
  whether it's light or dark, as Chrome does, so Google's pages come in Derp's
  theme. The look is a small built-in extension (`src/features/doodle-look/`, on Android too)
  that only touches Doodle searches. Type `@doodle` to use Doodle when another engine is the default. Doodle has a home page too, at
  [kingbennet800.github.io/derp/doodle](https://kingbennet800.github.io/derp/doodle/),
  which other browsers can add as a search engine.
- **No Firefox branding**: name, logos, the fox mascot (about 90 illustrations,
  including the private-browsing mask), the first-run splash animation, UI text,
  the updater window and the process name all say Derp. Where Mozilla's own
  services are named, they keep Mozilla's name. The engine still
  tells websites it is Firefox (user agent), so sites work normally.

## Your dork

Derp's account is **your dork**: a cartoon you design, like a Memoji, plus a
name. It's your avatar at the top right of the tab strip. Click it to open the
editor, where you pick a face color, eyes, mouth, hair or a hat (and its color),
extras (taped nerd glasses, shades, headphones, freckles…) and a backdrop, or
hit **Shuffle**. **Save picture** saves it as a 1024px PNG. Settings' first page,
**You and your dork**, shows it too, along with importing data from other
browsers and backups.

Your dork is stored only on this device, in your profile's preferences
(`derp.dork`). There's no sign-in and no server. Every new profile starts with
a random dork of its own, and the first time Derp opens it welcomes you with
the editor so you can make it yours. It asks again each time Derp starts (and
a ring pulses around the avatar) until you press **That's me!**

## Your devices

Pair Derp on your computer with Derp on your phone, and your bookmarks,
passwords, 2FA codes, history and open tabs follow you between them. There's
still no account:

1. On the computer: **Settings → You and your dork → Your devices → Pair a
   phone**. Derp shows a QR code (with your dork in the middle).
2. Point the phone's camera at it, open the link in Derp, and tap **Pair**.

The code holds a secret that only your devices ever have; from it they derive
an encryption key (AES-256-GCM) and pass encrypted snapshots through a small
relay, `relay/derp-relay.php` on bennettholland.com, which can't read them.
Each device keeps a ledger of when every bookmark and password last changed,
or was deleted, so the newest change wins everywhere; it keeps only a keyed
hash of each password, never the password. Bookmarks from your phone land in
**Mobile Bookmarks** on the computer. The panel and ⋮ → **Your devices** on
the phone list your devices and their open tabs. **Stop syncing** leaves the
pair (the bookmarks and passwords stay). `tests/pairing.py` has the protocol
in Python.

History goes too: each device sends its own visits of the last month (not
ones it got from your other devices), and clearing all your history on one
device clears what it gave the others. Turn it off with **Share history too**
(Settings → You and your dork → Your devices, or the Your devices page on the
phone).

## 2FA codes

Derp makes the codes sites ask for after your password (TOTP, the kind an
authenticator app makes), so you don't need one. On the site's two-factor
setup page, choose to set up an authenticator app, then open ⋮ → **2FA codes**:
paste the key the site shows (or its `otpauth://` link), or on the phone scan
its QR code. From then on, when the site asks for a code, Derp offers it in a
chip under the box (one box, or a row of one-digit boxes); a tap fills it in.
Keys are encrypted like passwords (desktop: the password manager's encryption;
Android: a key in Android's keystore; iOS: the keychain), and Your devices
shares them, end-to-end encrypted.

## Back up and restore

One file with your bookmarks, passwords, 2FA codes and a few settings (Doodle's
results and AI answers, your Look), locked with a passphrase you choose
(PBKDF2-SHA256, 600,000 rounds, then AES-256-GCM). Derp on any computer or
phone restores it: restoring adds what's missing and updates what changed, and
never removes anything. Desktop: Settings → You and your dork → **Back up and
restore**; Android and iOS: ⋮ → Import data. `tests/formats.py` has the format
(and the 2FA codes') in Python, with test vectors every Derp is checked
against.

## Page memory

Things no other browser does, on your computer, Android, iPhone and iPad:

- **What's new since you last looked.** Come back to a page (a changelog, a
  forum thread, a news story, docs) and the parts that weren't there on your
  last visit glow softly, with a chip that says how many and takes you from
  one to the next. A paragraph whose time ("5 minutes ago") or count ("1,204
  views") moved on doesn't count as new; one with a new version or price does.
  Search results are left alone.
- **Pick up where you left off.** Long pages remember how far you'd read, and
  offer to take you back there next time. Your open tabs carry that spot to
  your paired devices, so **Your devices** opens a tab from your computer on
  your phone (or the other way round) right where you were reading (with a
  text fragment, `#:~:text=`).
- **Calm this page** (⋮/⋯ → Calm this page; desktop also right-click a page,
  or Alt+Shift+C). Animations and transitions stop, videos and sound
  pause, animated pictures freeze, sticky headers stay put, and chat bubbles
  and bars along the bottom step aside. Again, and it's as it was.

- **Rebuild this page** (⋮/⋯ → Rebuild this page; desktop also
  Alt+Shift+S): a swarm of named cursors wipes the page and rebuilds it live,
  typing its text, drawing its boxes and snapping to guides. Again, and it
  stops. It's Swarm Rebuild from [CursorCraft: Live Swarm Rebuild](https://github.com/S488U/cursor-craft)
  by S488U (MIT), a port of Joel Califa and Dhvanil Patel's Swarm Rebuild,
  built in unchanged (`src/features/page-memory/swarm.js`, with its license).

Page memory keeps, for each page, when you last looked, a short hash of each
paragraph (never the text) and your spot: on that device only, never for
private tabs, at most 1000 pages on a computer (500 on a phone), and cleared
with your history. Turn it off in Settings → Derp → Page memory (⋮/⋯ → Page
memory on phones). The scripts are shared by all three
(`src/features/page-memory/`): on desktop they're a small built-in extension,
hidden like Doodle's look, since they're Derp's features rather than add-ons.

## Features Firefox users keep asking for

Picked from Mozilla Connect's top-voted ideas and Reddit threads; toggles are in
**Settings → Derp**.

- **Web apps (Linux, Windows).** Open a site, click the install button in the
  address bar, and it becomes an app with its own window, app-grid or Start
  entry and taskbar/dock icon. Click the same button in the app's window to
  uninstall it. This is Firefox's own "Taskbar Tabs" feature, switched on and,
  on Linux, wired to Derp's launcher. (Not available on macOS yet.)
- **Memory Saver.** Tabs you haven't used for 30 minutes (adjustable) are
  unloaded and fade out; they reload when you click them. Pinned tabs, tabs
  playing sound, picture-in-picture, calls and pages with unsaved changes are
  left alone.
- **JPEG XL images.** Firefox's JXL decoder is built in but switched off; Derp
  turns it on.
- **AI blocked by default.** Derp starts with Firefox's AI enhancements blocked
  (chatbot, smart tab groups, link previews and so on). Translations still work
  and run on your device. Change it in Settings → AI controls.

Derp's features live in `src/features/` and load at startup through Firefox's
autoconfig (`config/derp.cfg`).

## Derp for Android

Firefox for Android can't be rebranded on a phone the way desktop Derp
rebrands Firefox, so Derp for Android is its own small browser built on
**GeckoView**, the Firefox engine Mozilla publishes for apps.

Its engine stays current on its own: every Monday the **Engine update**
workflow checks Mozilla for a newer GeckoView. If there is one, it builds
Derp for Android with it, tests it on an emulator, and releases a patch
version of Derp (for example 1.4.0 → 1.4.1), which installed copies then
pick up. The version in use is `android/geckoview-version.txt`.

- Desktop Derp's look: its colors and icons, an address bar with no pill
  until you type, and the lime-teal-blue loading shimmer. Phones have one
  bottom toolbar (address bar, tabs, your dork, menu) and a tabs view;
  tablets have desktop's tab strip with folder tabs, and back, forward and
  reload in the toolbar. Private tabs, and light and dark mode, in the same
  **Looks** (⋮ → Look). Just for fun is in the menu here too (all off by
  default), with Dork pet, Seasons and the Download duck.
- **Screenshot with stickers** (⋮ menu): the same sticker editor as desktop;
  Save keeps the picture in Pictures/Derp.
- **What's new** after an update, as on desktop (⋮ → About Derp → What's new
  shows it again).
- **Doodle** is the search engine here too; the address bar shows what you
  searched for.
- **Ad blocker**: uBlock Origin, built in like on desktop. Derp installs it
  from addons.mozilla.org the first time it starts and keeps it up to date;
  ⋮ → Ad blocker turns it off and on and opens its settings.
- **Find in page**, **Reader view** (Mozilla's Readability, as Firefox uses,
  showing only the article's text, links and pictures) and **Add to home
  screen** (with the site's own icon), from the menu.
- **Memory Saver**: tabs you haven't looked at for half an hour, or every tab
  but the one you're on when Android runs short of memory, fall asleep and
  wake up where they were, history and all. Tabs playing something stay
  awake. Sleeping tabs fade, and snore with Sleepy tabs on.
- **Your devices**: pair with Derp on your computer (above).
- **Your dork** is here too, drawn by the same code as desktop Derp, and the
  first start has you make it.
- **Bookmarks, history and passwords**: ☆ in the menu bookmarks a page (your
  newest show on the new tab page); history keeps the pages you visit, except
  in private tabs; and Derp offers to save passwords when you sign in and fills
  them in next time. Passwords are encrypted with a key in Android's keystore,
  and showing or copying one asks for your screen lock. **Import data** brings
  bookmarks (.html) and passwords (.csv) exported from Chrome, Edge, Firefox,
  Safari or Derp on a computer. All of it stays on the device.
- Strict tracking protection (social trackers too), tracking parameters
  stripped from links, tracker cookies purged, no telemetry.
- Downloads, file uploads, page dialogs, and camera, microphone and location
  only when you allow them. Can be your default browser.
- **Updates itself**: whenever you open it (at most once an hour) it checks
  this repo's latest release, and if there's a newer Derp it offers it ("Later"
  waits a day), downloads the APK, checks it against the release's
  `SHA256SUMS`, and hands it to Android's installer.

Release APKs are signed with Derp's key. Android only installs an update
signed with the same key, so check a download with
`apksigner verify --print-certs derp-android-arm64.apk`; the certificate's
SHA-256 digest is
`45628fb2c0f49ea29c903db5ebe59f71a9acb59c68de0d722ba6b14ffb22759d`
(also in `android/ci/release-cert.sha256`).

The app's code is in `android/` (Kotlin, no other UI libraries). CI builds the
APKs and runs one on an emulator for every change; releases need the signing
key in the `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD` repo
secrets.

## Derp for iPhone and iPad

Apple only lets apps on iPhone and iPad use its own engine, WebKit, so Derp
for iOS is Derp's look and features around WebKit (sideloaded apps too; the
Firefox engine isn't allowed there). It isn't on the App Store: install
`Derp.ipa` from the latest release with **SideStore** or **AltStore**, or run
it inside **LiveContainer**. Add this source to any of them and Derp's
updates show up there:

    https://github.com/KingBennet800/derp/releases/latest/download/derp-source.json

Derp notices where it runs and uses what that gives it:

- **Installed on its own** (SideStore, AltStore): Derp has its own `derp://`
  links (`derp://open?url=https://example.com` opens a page in Derp, from the
  Shortcuts app or a link), Home Screen quick actions (New tab, New private
  tab, Search with Doodle), its own folder in the Files app for downloads, and
  more than one window on an iPad. It reminds you before its signature runs
  out, and update offers open SideStore or AltStore.
- **In LiveContainer**: links come in through LiveContainer (share a link,
  choose LiveContainer, choose Derp), and Derp opens them. Each LiveContainer
  data container is its own Derp, with its own dork, tabs, bookmarks and
  passwords; Derp shows the container's name as a profile. Derp runs in
  LiveContainer's multitasking windows too, and **Add Derp to Home Screen**
  (⋯ → Open links in Derp) makes an icon that opens this Derp in its
  container.

Either way it has the rest of Derp for Android: your dork (and the dork pet),
Doodle with Google's or DuckDuckGo's results in Doodle's look, folder tabs on
iPad and a tabs view on iPhone, private tabs, Looks, Just for fun, What's new,
bookmarks, history, saved passwords (in the keychain; showing one asks for
Face ID), Import data, Reader view, find in page, Desktop site, Memory Saver,
Screenshot with stickers (saved to Photos), Your devices (scan the pairing
code from Derp on your computer), and **Add to Home Screen**, which makes a
small profile whose icon opens the page in Derp. Its ad blocker is WebKit's
content blocker with EasyList and EasyPrivacy (uBlock Origin can't run in
WebKit), and tracking parameters are stripped from links.

The app's code is in `ios/` (Swift, UIKit and WebKit). CI builds it on a Mac,
runs its unit tests and a UI test on iPad and iPhone simulators, and builds
the unsigned `Derp.ipa` (`.github/workflows/ios.yml`); `ios/prepare.py`
brings in Derp for Android's pages and the shared art first.

## This repo

- `install.sh`, `install.ps1`, `uninstall.sh`, `uninstall.ps1`: the installers.
- `src/`: `lib.sh` / `lib.ps1` (shared installer and updater code),
  `derp-update` / `derp-update.ps1` (the updaters), `derp-patch.py` (the
  branding patcher; its rules for which text and images get rebranded are at the
  top), the Linux launcher and desktop entry, and `features/` (web apps, Memory
  Saver, your dork, Doodle, Your devices, Just for fun, the Settings page).
- `brand/`: logo SVGs (regular, private, animated splash, single-color glyphs),
  brand strings and the About dialog style. `make-assets.py` regenerates the
  wordmark, PNGs, `.ico`, `.icns` and splash video in `brand/build/`.
- `theme/`: `derp-palette.css` (Derp's color scales), `derp-theme.css` (browser
  UI) and `derp-content.css` (built-in pages).
- `config/`: default prefs, enterprise policies, distribution identity, and
  `derp.cfg`, which loads the theme and features at startup.
- `site/`: the website. `build.py` fills `page.html` with the logo, version and
  the dork drawing code from `DerpDork.sys.mjs` into one self-contained
  `_site/index.html`, and builds Doodle's home page (`doodle.html`) and the
  page pairing codes open (`pair.html`); the Website workflow publishes them
  to GitHub Pages.
- `relay/derp-relay.php`: Your devices' relay (one PHP file; its data lives
  outside the web root).
- `android/`: Derp for Android (see above). `prepare_assets.py` copies the
  logo and the dork code into the app at build time.
- `ios/`: Derp for iPhone and iPad (see above). `project.yml` is its Xcode
  project (XcodeGen), `prepare.py` gathers its pages and art, `blocklist.py`
  turns filter lists into WebKit's rules, `source.py` writes its app source, and
  `icon.py` draws its app icons (light, and iOS 18's dark and tinted ones).
- `tests/pairing.py`: Your devices' protocol in Python, and a relay for
  tests.
- `tests/verify.py`: checks an installed Derp. CI installs, re-installs,
  verifies, launches, updates and uninstalls Derp on Linux, macOS and Windows
  (x64 and ARM) for every push.

Any setting in `config/derp-prefs.js` is only a default, so changes you make in
Settings or `about:config` persist. Derp's own "Make default" button is hidden on
purpose: the engine would register itself without Derp's profile.

### Releasing

Bump `VERSION`, commit, then tag and push it (`git tag v1.2.3 && git push --tags`).
The Release workflow publishes the archives, the APKs, `Derp.ipa`,
`derp-source.json` and `SHA256SUMS`, then installs the release with the
one-liners on all three platforms to check it.

## License

Derp's own files are under the [Mozilla Public License 2.0](LICENSE). Firefox is a
trademark of the Mozilla Foundation; Derp is not affiliated with or endorsed by
Mozilla.
