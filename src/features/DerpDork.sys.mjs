/* Your dork: Derp's own account. It's a cartoon you design (face, eyes,
 * mouth, hair or hat, extras, backdrop) plus a name. It's kept in this
 * profile's prefs (derp.dork) and never leaves the device: no sign-in, no
 * servers.
 *
 * It shows as the avatar button at the end of the tab strip, which opens the
 * editor, and on the "You and your dork" page in Settings. */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  CustomizableUI: "moz-src:///browser/components/customizableui/CustomizableUI.sys.mjs",
  PanelMultiView: "moz-src:///browser/components/customizableui/PanelMultiView.sys.mjs",
});

const PREF = "derp.dork";
// Dork pet (DerpPet.sys.mjs): whether it's on, and your days together, which
// unlock outfits.
const PET_PREF = "derp.pet.enabled";
const PET_DAYS = "derp.pet.days";
// Set once you've made your dork (pressed "That's me!"); until then Derp
// greets you with the editor at startup.
const MADE_PREF = "derp.dork.made";
const WIDGET = "derp-dork-button";
const VIEW = "PanelUI-derp-dork";
const XHTML = "http://www.w3.org/1999/xhtml";

// dork-art: begin. Everything down to "dork-art: end" is plain JavaScript
// that the website (site/build.py) copies in, so dorks look the same there.

const NAME_MAX = 24;

// ── The parts ──────────────────────────────────────────────────────────────

export const PARTS = {
  skin: {
    lime: "#b8ef62",
    teal: "#36d6bf",
    sky: "#6aa2ff",
    grape: "#a985ff",
    bubblegum: "#ff93c4",
    tangerine: "#ffa552",
    lemon: "#ffd94f",
    mint: "#93efc9",
    porcelain: "#ffe3cc",
    sand: "#f4c9a1",
    honey: "#dea274",
    caramel: "#bf7f50",
    cocoa: "#8c5a3c",
    espresso: "#5c3b29",
  },
  eyes: ["googly", "round", "happy", "sleepy", "wink", "hearts", "startled"],
  mouth: ["derp", "grin", "smile", "buck", "blep", "o", "smirk"],
  hair: ["none", "sprout", "bowl", "swoop", "spiky", "curly", "mohawk", "bun", "long", "beanie", "cap", "party", "flower", "crown", "wizard"],
  hairColor: {
    ink: "#2a2423",
    chestnut: "#5a3a26",
    toffee: "#9a6431",
    blond: "#efc75e",
    ginger: "#cf4f2c",
    silver: "#d9d9e1",
    pink: "#ff6fa0",
    blue: "#3b74f0",
    teal: "#22bfa8",
    purple: "#8f62f0",
  },
  extras: ["none", "nerd", "round", "shades", "freckles", "blush", "bandage", "headphones", "bowtie", "monocle"],
  backdrop: {
    derp: "linear-gradient(135deg, #c6f57e, #2fd6be 45%, #2f6feb)",
    sky: "#dce8ff",
    lavender: "#ebe0ff",
    mint: "#d6f5ea",
    peach: "#ffe4cc",
    rose: "#ffe0ea",
    butter: "#fff2c2",
    fog: "#e5e5ea",
    night: "#262833",
    stars: "radial-gradient(circle at 30% 32%, #fff 0 1.5px, transparent 2.5px), radial-gradient(circle at 68% 62%, #ffe27a 0 2px, transparent 3px), #232a5c",
    none: "transparent",
  },
};

// Outfits a dork earns as a pet (Just for fun → Dork pet), after so many days
// together. Until then they're locked, and random dorks never wear them.
const UNLOCKS = [
  { part: "hair", value: "flower", days: 3 },
  { part: "extras", value: "bowtie", days: 7 },
  { part: "hair", value: "crown", days: 14 },
  { part: "hair", value: "wizard", days: 30 },
  { part: "extras", value: "monocle", days: 45 },
  { part: "backdrop", value: "stars", days: 60 },
];
const unlockOf = (part, value) => UNLOCKS.find(u => u.part === part && u.value === value);
/** Whether a part is yours after [days] days together (null: not a pet). */
const unlocked = (part, value, days) => !unlockOf(part, value) || (days !== null && days >= unlockOf(part, value).days);

// The editor's tabs: each picks options (drawn as your dork wearing them)
// and/or colors.
const TABS = [
  { id: "face", colors: "skin" },
  { id: "eyes", options: "eyes" },
  { id: "mouth", options: "mouth" },
  { id: "hair", options: "hair", colors: "hairColor" },
  { id: "extras", options: "extras" },
  { id: "backdrop", colors: "backdrop" },
];

const isColorPart = part => !Array.isArray(PARTS[part]);
const choices = part => (isColorPart(part) ? Object.keys(PARTS[part]) : PARTS[part]);
const pick = list => list[Math.floor(Math.random() * list.length)];

// ── Drawing ────────────────────────────────────────────────────────────────

const INK = "#1d2030";
// Line features (smiles, closed eyes) on the darkest faces, where ink vanishes.
const INK_ON_DARK = "#fde3d2";
const TONGUE = "#ff6f91";
const HEAD = { x: 256, y: 284, r: 172 };
const EYES = [
  { x: 198, y: 262 },
  { x: 316, y: 256 },
];
const MOUTH = { x: 257, y: 360 };
const CHEEKS = [
  { x: 146, y: 330 },
  { x: 368, y: 322 },
];

const round1 = n => Math.round(n * 10) / 10;

// ── Light: dorks are drawn round, like clay (or a Memoji) ───────────────────
// Light comes from the top left: each round part gets a soft highlight there,
// shade on the far side, and the face a glossy spot and light bouncing up
// under the chin; eyes sit in soft sockets, and the head floats over its
// shadow. All gradients (no filters), so every renderer draws it the same.
const LIGHT =
  `<defs>` +
  `<radialGradient id="dork-hi" cx=".34" cy=".26" r=".72"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="dork-lo" cx=".38" cy=".3" r=".86"><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></radialGradient>` +
  `<radialGradient id="dork-bounce" cx=".5" cy="1.08" r=".5"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="dork-gloss"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="dork-floor"><stop offset="0" stop-color="#000" stop-opacity=".3"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="dork-socket"><stop offset=".72" stop-color="#000" stop-opacity=".16"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>` +
  `<radialGradient id="dork-eyeball" cx=".42" cy=".36" r=".72"><stop offset=".62" stop-color="${"#1d2030"}" stop-opacity="0"/><stop offset="1" stop-color="${"#1d2030"}" stop-opacity=".22"/></radialGradient>` +
  `<clipPath id="dork-head"><circle cx="256" cy="284" r="172"/></clipPath>` +
  `</defs>`;

/** What hair or a hat casts on the face: its shape, a little lower, as a soft shadow. */
const castShadow = front =>
  front
    ? `<g clip-path="url(#dork-head)" opacity=".16" transform="translate(0 12)">${front.replace(/fill="(?!none)[^"]*"/g, `fill="#000"`).replace(/ stroke="[^"]*"/g, "")}</g>`
    : "";

/** A shape (one element with a fill) made round: itself, then its shade and
 * its highlight on top (the same shape, without its outline). */
function lit(shape) {
  const bare = shape.replace(/ stroke(-[a-z]+)?="[^"]*"/g, "").replace(/ (fill-)?opacity="[^"]*"/g, "");
  return shape + bare.replace(/fill="[^"]*"/, `fill="url(#dork-lo)"`) + bare.replace(/fill="[^"]*"/, `fill="url(#dork-hi)"`);
}
// A point on a circle around the head, at an angle in degrees (0 = right,
// -90 = top).
function headPoint(deg, r = HEAD.r) {
  const a = (deg * Math.PI) / 180;
  return [round1(HEAD.x + r * Math.cos(a)), round1(HEAD.y + r * Math.sin(a))];
}
const onHead = (deg, r) => headPoint(deg, r).join(" ");
// Half the width of a circle around the head at height y.
const halfWidth = (y, r) => round1(Math.sqrt(r * r - (HEAD.y - y) ** 2));
// The top of the head down to height y, as a closed shape (hair, hats).
function cap(y, r = HEAD.r + 6) {
  const dx = halfWidth(y, r);
  return `M${HEAD.x - dx} ${y} A${r} ${r} 0 0 1 ${HEAD.x + dx} ${y} Z`;
}
// A crown of spikes standing on the head between two angles.
function spikes(from, to, count, height) {
  const step = (to - from) / count;
  let d = `M${onHead(from)}`;
  for (let i = 0; i < count; i++) {
    d += ` L${onHead(from + step * (i + 0.5), HEAD.r + height)} L${onHead(from + step * (i + 1))}`;
  }
  return `${d} A${HEAD.r} ${HEAD.r} 0 0 0 ${onHead(from)} Z`;
}

function eye({ x, y }, r, pupil = null) {
  let s = `<circle cx="${x}" cy="${y + 3}" r="${round1(r * 1.22)}" fill="url(#dork-socket)"/>`;
  s += `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x}" cy="${y}" r="${r}" fill="url(#dork-eyeball)"/>`;
  s += `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${INK}" stroke-opacity=".12" stroke-width="5"/>`;
  if (pupil) {
    const [dx, dy, pr] = pupil;
    s += lit(`<circle cx="${x + dx}" cy="${y + dy}" r="${pr}" fill="${INK}"/>`);
    s += `<circle cx="${round1(x + dx - pr * 0.35)}" cy="${round1(y + dy - pr * 0.38)}" r="${round1(pr * 0.3)}" fill="#fff"/>`;
    s += `<circle cx="${round1(x + dx + pr * 0.42)}" cy="${round1(y + dy + pr * 0.4)}" r="${round1(pr * 0.12)}" fill="#fff" opacity=".7"/>`;
  }
  return s;
}
const arcEye = ({ x, y }, ink) =>
  `<path d="M${x - 30} ${y + 8} Q${x} ${y - 32} ${x + 30} ${y + 8}" fill="none" stroke="${ink}" stroke-width="13" stroke-linecap="round"/>`;

// Is a face color dark enough that ink lines won't show on it?
function isDark(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.4;
}

function drawEyes(kind, skin, ink) {
  const [L, R] = EYES;
  switch (kind) {
    case "googly":
      return eye(L, 48, [14, -12, 21]) + eye(R, 56, [-16, 18, 24]);
    case "happy":
      return arcEye(L, ink) + arcEye(R, ink);
    case "sleepy":
      return [L, R]
        .map(
          e =>
            eye(e, 42, [0, 17, 18]) +
            lit(`<path d="M${e.x - 45} ${e.y + 2} A45 45 0 0 1 ${e.x + 45} ${e.y + 2} Z" fill="${skin}"/>`) +
            `<path d="M${e.x - 42} ${e.y + 2} H${e.x + 42}" stroke="${ink}" stroke-width="9" stroke-linecap="round"/>`
        )
        .join("");
    case "wink":
      return eye(L, 44, [2, 4, 19]) + arcEye(R, ink);
    case "hearts":
      return [L, R]
        .map(
          ({ x, y }) =>
            lit(`<path d="M${x} ${y + 30} C${x - 52} ${y - 2} ${x - 32} ${y - 50} ${x} ${y - 22} C${x + 32} ${y - 50} ${x + 52} ${y - 2} ${x} ${y + 30} Z" fill="#ff4f7b"/>`) +
            `<circle cx="${x - 18}" cy="${y - 18}" r="7" fill="#fff" opacity=".7"/>`
        )
        .join("");
    case "startled":
      return eye(L, 56, [0, 0, 10]) + eye(R, 58, [0, 0, 10]);
    default: // round
      return eye(L, 42, [0, 4, 19]) + eye(R, 42, [0, 4, 19]);
  }
}

function drawMouth(kind, ink) {
  const x = MOUTH.x;
  const stroke = (d, w = 12) =>
    `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  // Open mouths stay dark inside; on dark faces they get a light rim.
  const rim = ink === INK ? "" : ` stroke="${ink}" stroke-width="5" stroke-linejoin="round"`;
  const open = (d, inside) =>
    `<clipPath id="mouth"><path d="${d}"/></clipPath><path d="${d}" fill="${INK}"/><g clip-path="url(#mouth)">${inside}</g><path d="${d}" fill="none"${rim}/>`;
  switch (kind) {
    case "derp":
      return open(
        `M${x - 58} 344 C${x - 36} 398 ${x + 44} 406 ${x + 62} 338 C${x + 26} 356 ${x - 22} 358 ${x - 58} 344 Z`,
        lit(`<ellipse cx="${x + 10}" cy="390" rx="28" ry="19" fill="${TONGUE}"/>`)
      );
    case "grin":
      return open(
        `M${x - 64} 338 Q${x} 430 ${x + 64} 338 Z`,
        `<rect x="${x - 70}" y="330" width="140" height="22" fill="#fff"/>` + lit(`<ellipse cx="${x}" cy="398" rx="32" ry="18" fill="${TONGUE}"/>`)
      );
    case "smile":
      return stroke(`M${x - 46} 346 Q${x} 388 ${x + 46} 346`, 13);
    case "buck":
      return (
        stroke(`M${x - 46} 344 Q${x} 382 ${x + 46} 344`) +
        `<rect x="${x - 18}" y="358" width="17" height="25" rx="4" fill="#fff" stroke="${INK}" stroke-width="5"/>` +
        `<rect x="${x + 1}" y="358" width="17" height="25" rx="4" fill="#fff" stroke="${INK}" stroke-width="5"/>`
      );
    case "blep":
      return (
        lit(`<path d="M${x - 15} 358 v14 a15 15 0 0 0 30 0 v-14 Z" fill="${TONGUE}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`) +
        stroke(`M${x - 34} 350 Q${x} 374 ${x + 34} 350`, 11)
      );
    case "o":
      return `<ellipse cx="${x}" cy="368" rx="20" ry="26" fill="${INK}"${rim}/>`;
    default: // smirk
      return stroke(`M${x - 40} 366 Q${x + 8} 384 ${x + 46} 346`) + stroke(`M${x + 44} 342 l10 -6`, 8);
  }
}

// Hair and hats: [drawn behind the head, drawn over it].
function drawHair(kind, c) {
  const fill = d => lit(`<path d="${d}" fill="${c}"/>`);
  const shade = (d, o = 0.16) => `<path d="${d}" fill="#000" opacity="${o}"/>`;
  switch (kind) {
    case "sprout":
      return [
        "",
        `<path d="M256 116 Q246 86 262 60" fill="none" stroke="${c}" stroke-width="10" stroke-linecap="round"/>` +
          fill("M262 62 C284 38 322 40 332 58 C308 74 278 76 262 62 Z") +
          fill("M258 70 C238 46 208 48 200 62 C220 76 244 78 258 70 Z"),
      ];
    case "bowl":
      return ["", fill(cap(206))];
    case "swoop": {
      const r = HEAD.r + 6;
      const dx = halfWidth(206, r);
      return ["", fill(`M${HEAD.x - dx} 206 A${r} ${r} 0 0 1 ${HEAD.x + dx} 206 Q336 160 262 198 Q206 222 ${HEAD.x - dx} 206 Z`)];
    }
    case "spiky":
      return ["", fill(cap(204)) + fill(spikes(-168, -12, 7, 52))];
    case "curly": {
      let s = fill(cap(210));
      for (let a = -170; a <= -10; a += 20) {
        const [cx, cy] = headPoint(a, HEAD.r + 2);
        s += lit(`<circle cx="${cx}" cy="${cy}" r="36" fill="${c}"/>`);
      }
      for (let x = 136; x <= 380; x += 48) {
        s += lit(`<circle cx="${x}" cy="206" r="22" fill="${c}"/>`);
      }
      return ["", s];
    }
    case "mohawk":
      return ["", fill(spikes(-122, -58, 4, 64))];
    case "bun":
      return ["", lit(`<circle cx="256" cy="100" r="44" fill="${c}"/>`) + fill(cap(204)) + shade("M234 140 h44 v10 h-44 Z", 0.2)];
    case "long":
      return [
        fill(`M60 300 A196 196 0 0 1 452 300 L446 450 Q256 492 66 450 Z`),
        fill(cap(206)) + `<path d="M256 112 Q250 152 236 198" fill="none" stroke="#000" stroke-opacity=".18" stroke-width="6" stroke-linecap="round"/>`,
      ];
    case "beanie": {
      let ribs = "";
      for (let x = 96; x <= 416; x += 20) {
        ribs += `<path d="M${x} 196 v40" stroke="#000" stroke-opacity=".1" stroke-width="5"/>`;
      }
      return [
        "",
        fill(cap(214, 184)) +
          lit(`<rect x="${HEAD.x - 180}" y="192" width="360" height="46" rx="23" fill="${c}"/>`) +
          `<rect x="${HEAD.x - 180}" y="192" width="360" height="46" rx="23" fill="#000" opacity=".14"/>` +
          ribs +
          lit(`<circle cx="256" cy="96" r="30" fill="${c}"/>`) + `<circle cx="256" cy="96" r="30" fill="#fff" opacity=".3"/>`,
      ];
    }
    case "cap":
      return [
        "",
        fill(cap(222, 182)) +
          `<path d="M256 104 V222" stroke="#000" stroke-opacity=".12" stroke-width="5"/>` +
          fill("M150 222 Q330 198 474 236 Q336 264 150 238 Z") +
          shade("M150 222 Q330 198 474 236 Q336 264 150 238 Z", 0.2) +
          lit(`<circle cx="256" cy="104" r="11" fill="${c}"/>`),
      ];
    case "party":
      return [
        "",
        fill("M198 150 L256 24 L314 150 Q256 170 198 150 Z") +
          `<circle cx="246" cy="124" r="8" fill="#fff" opacity=".75"/><circle cx="272" cy="96" r="7" fill="#fff" opacity=".75"/><circle cx="262" cy="140" r="6" fill="#fff" opacity=".75"/>` +
          lit(`<circle cx="256" cy="24" r="17" fill="#ffd84d"/>`) + `<circle cx="250" cy="18" r="5" fill="#fff" opacity=".6"/>`,
      ];
    case "flower": {
      let petals = "";
      for (let a = 0; a < 360; a += 60) {
        petals += `<ellipse cx="192" cy="84" rx="19" ry="32" transform="rotate(${a} 192 116)" fill="#fff" stroke="${INK}" stroke-opacity=".12" stroke-width="3"/>`;
      }
      return ["", `<path d="M214 142 Q224 128 240 122" fill="none" stroke="#5fae3e" stroke-width="9" stroke-linecap="round"/>` + petals + lit(`<circle cx="192" cy="116" r="20" fill="#ffd43b"/>`)];
    }
    case "crown":
      return [
        "",
        lit(`<path d="M168 150 L160 66 L208 108 L256 46 L304 108 L352 66 L344 150 Q256 168 168 150 Z" fill="#ffd43b" stroke="#d99a00" stroke-width="6" stroke-linejoin="round"/>`) +
          `<path d="M172 136 Q256 152 340 136" fill="none" stroke="#d99a00" stroke-width="5"/>` +
          `<circle cx="256" cy="120" r="12" fill="#ff5d7a"/><circle cx="206" cy="128" r="9" fill="#3b74f0"/><circle cx="306" cy="128" r="9" fill="#22bfa8"/>` +
          `<circle cx="160" cy="66" r="8" fill="#ffd43b"/><circle cx="256" cy="46" r="9" fill="#ffd43b"/><circle cx="352" cy="66" r="8" fill="#ffd43b"/>`,
      ];
    case "wizard":
      return [
        "",
        fill("M176 150 Q232 92 250 8 Q300 30 338 150 Q256 170 176 150 Z") +
          lit(`<ellipse cx="256" cy="150" rx="150" ry="26" fill="${c}"/>`) + `<ellipse cx="256" cy="150" rx="150" ry="26" fill="#000" opacity=".16"/>` +
          `<path d="M242 74 l5 12 13 1 -10 8 3 13 -11 -7 -11 7 3 -13 -10 -8 13 -1 Z" fill="#ffd84d"/>` +
          `<circle cx="292" cy="112" r="6" fill="#ffd84d"/><circle cx="216" cy="122" r="5" fill="#ffd84d"/>`,
      ];
    default: // none
      return ["", ""];
  }
}

// Extras: [drawn on the face, drawn over the hair].
function drawExtras(kind) {
  const [L, R] = EYES;
  switch (kind) {
    case "nerd":
      return [
        [L, R]
          .map(
            e =>
              `<rect x="${e.x - 56}" y="${e.y - 48}" width="112" height="96" rx="28" fill="#fff" fill-opacity=".14" stroke="${INK}" stroke-width="13"/>`
          )
          .join("") +
          `<path d="M${L.x + 56} ${L.y - 8} L${R.x - 56} ${R.y - 8}" stroke="${INK}" stroke-width="12"/>` +
          `<rect x="245" y="236" width="24" height="30" rx="5" fill="#fff" stroke="${INK}" stroke-width="4" transform="rotate(-8 257 251)"/>` +
          `<path d="M${L.x - 56} ${L.y - 14} L${HEAD.x - HEAD.r + 8} ${L.y - 24} M${R.x + 56} ${R.y - 14} L${HEAD.x + HEAD.r - 8} ${R.y - 24}" stroke="${INK}" stroke-width="10" stroke-linecap="round"/>`,
        "",
      ];
    case "round":
      return [
        [L, R]
          .map(
            e => `<circle cx="${e.x}" cy="${e.y}" r="56" fill="#fff" fill-opacity=".1" stroke="${INK}" stroke-width="7"/>`
          )
          .join("") + `<path d="M${L.x + 56} ${L.y - 4} Q257 ${L.y - 22} ${R.x - 56} ${R.y - 4}" fill="none" stroke="${INK}" stroke-width="7"/>`,
        "",
      ];
    case "shades":
      return [
        [L, R]
          .map(
            e =>
              lit(`<rect x="${e.x - 56}" y="${e.y - 36}" width="112" height="80" rx="30" fill="#15161c"/>`) +
              `<path d="M${e.x - 32} ${e.y - 14} l26 -12" stroke="#fff" stroke-opacity=".45" stroke-width="8" stroke-linecap="round"/>`
          )
          .join("") + `<path d="M${L.x + 56} ${L.y - 10} L${R.x - 56} ${R.y - 10}" stroke="#15161c" stroke-width="10"/>`,
        "",
      ];
    case "freckles":
      return [
        CHEEKS.map(({ x, y }) =>
          [
            [-16, -6],
            [2, 5],
            [18, -5],
            [-2, -16],
          ]
            .map(([dx, dy]) => `<circle cx="${x + dx}" cy="${y + dy}" r="6.5" fill="#9a4f2a" opacity=".62"/>`)
            .join("")
        ).join(""),
        "",
      ];
    case "blush":
      return [
        CHEEKS.map(
          ({ x, y }) =>
            `<ellipse cx="${x}" cy="${y}" rx="36" ry="20" fill="${TONGUE}" opacity=".7"/>` +
            `<path d="M${x - 16} ${y + 4} l10 -13 M${x + 2} ${y + 4} l10 -13" stroke="#fff" stroke-opacity=".75" stroke-width="5" stroke-linecap="round"/>`
        ).join(""),
        "",
      ];
    case "bandage":
      return [
        `<g transform="rotate(-24 368 318)"><rect x="332" y="304" width="72" height="28" rx="14" fill="#f2c48f" stroke="${INK}" stroke-opacity=".45" stroke-width="4"/>` +
          `<rect x="358" y="307" width="20" height="22" rx="4" fill="#dea06a"/></g>`,
        "",
      ];
    case "headphones":
      return [
        "",
        `<path d="M74 300 A182 182 0 0 1 438 300" fill="none" stroke="#2a2d3a" stroke-width="22" stroke-linecap="round"/>` +
          lit(`<rect x="50" y="244" width="52" height="100" rx="24" fill="#2a2d3a"/>`) + lit(`<rect x="410" y="244" width="52" height="100" rx="24" fill="#2a2d3a"/>`) +
          `<rect x="62" y="262" width="28" height="64" rx="14" fill="#2f6feb"/><rect x="422" y="262" width="28" height="64" rx="14" fill="#2f6feb"/>`,
      ];
    case "bowtie":
      return [
        lit(`<path d="M256 452 L188 420 Q176 452 188 484 Z M256 452 L324 420 Q336 452 324 484 Z" fill="#e8455b" stroke="${INK}" stroke-opacity=".25" stroke-width="5" stroke-linejoin="round"/>`) +
          `<rect x="238" y="436" width="36" height="32" rx="10" fill="#c92f45"/>`,
        "",
      ];
    case "monocle":
      return [
        `<circle cx="${R.x}" cy="${R.y}" r="58" fill="#fff" fill-opacity=".12" stroke="#d4a93a" stroke-width="9"/>` +
          `<path d="M${R.x + 50} ${R.y + 30} Q${R.x + 96} ${R.y + 110} ${R.x + 66} ${R.y + 190}" fill="none" stroke="#d4a93a" stroke-width="5" stroke-linecap="round"/>`,
        "",
      ];
    default: // none
      return ["", ""];
  }
}

function backdrop(kind) {
  if (kind === "none") {
    return "";
  }
  if (kind === "derp") {
    return (
      `<linearGradient id="derp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c6f57e"/>` +
      `<stop offset=".45" stop-color="#2fd6be"/><stop offset="1" stop-color="#2f6feb"/></linearGradient>` +
      `<circle cx="256" cy="256" r="256" fill="url(#derp)"/>`
    );
  }
  if (kind === "stars") {
    const stars = [[96, 120, 7], [404, 96, 6], [430, 300, 5], [70, 330, 6], [150, 440, 4], [380, 450, 5], [250, 40, 4]];
    return (
      `<circle cx="256" cy="256" r="256" fill="#232a5c"/>` +
      stars.map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${i % 2 ? "#ffe27a" : "#fff"}"/>`).join("")
    );
  }
  return `<circle cx="256" cy="256" r="256" fill="${PARTS.backdrop[kind]}"/>`;
}

function draw(dork, size) {
  const skin = PARTS.skin[dork.skin];
  const ink = isDark(skin) ? INK_ON_DARK : INK;
  const [hairBack, hairFront] = drawHair(dork.hair, PARTS.hairColor[dork.hairColor]);
  const [onFace, overHair] = drawExtras(dork.extras);
  const { x, y, r } = HEAD;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">` +
    LIGHT +
    backdrop(dork.backdrop) +
    `<ellipse cx="${x}" cy="${y + r + 14}" rx="${r * 0.72}" ry="22" fill="url(#dork-floor)"/>` +
    hairBack +
    lit(`<circle cx="${x}" cy="${y}" r="${r}" fill="${skin}"/>`) +
    `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#dork-bounce)"/>` +
    `<ellipse cx="192" cy="184" rx="54" ry="30" transform="rotate(-28 192 184)" fill="url(#dork-gloss)" opacity=".55"/>` +
    `<circle cx="${x}" cy="${y}" r="${r - 3}" fill="none" stroke="${INK}" stroke-opacity=".08" stroke-width="6"/>` +
    CHEEKS.map(c => `<ellipse cx="${c.x}" cy="${c.y}" rx="24" ry="13" fill="${TONGUE}" opacity=".22"/>`).join("") +
    drawEyes(dork.eyes, skin, ink) +
    drawMouth(dork.mouth, ink) +
    onFace +
    castShadow(hairFront) +
    hairFront +
    overHair +
    `</svg>`
  );
}

/** A random dork: everyone starts with their own. */
function randomDork(name = "") {
  return {
    name,
    skin: pick(choices("skin")),
    eyes: pick(["googly", "googly", "round", "happy", "wink", "startled"]),
    mouth: pick(PARTS.mouth),
    hair: pick(PARTS.hair.filter(h => !unlockOf("hair", h))),
    hairColor: pick(choices("hairColor")),
    extras: Math.random() < 0.5 ? "none" : pick(PARTS.extras.slice(1).filter(e => !unlockOf("extras", e))),
    backdrop: pick(choices("backdrop").filter(b => b !== "none" && !unlockOf("backdrop", b))),
  };
}

/** A saved dork with anything missing or unknown replaced. */
function normalizeDork(saved) {
  saved = saved && typeof saved === "object" ? saved : {};
  const dork = { name: typeof saved.name === "string" ? saved.name.trim().slice(0, NAME_MAX) : "" };
  for (const part of Object.keys(PARTS)) {
    dork[part] = choices(part).includes(saved[part]) ? saved[part] : choices(part)[0];
  }
  return dork;
}

// dork-art: end

// ── The dork ───────────────────────────────────────────────────────────────

export const DerpDork = {
  PARTS,
  PREF,
  UNLOCKS,
  /** How the toolbar's dork looks right now (its pet's mood), as eyes: null,
   * or "sleepy" while it naps. */
  mood: null,

  random: randomDork,

  /** This profile's dork. */
  get() {
    try {
      return normalizeDork(JSON.parse(Services.prefs.getStringPref(PREF, "{}")));
    } catch {
      return normalizeDork({});
    }
  },

  set(changes) {
    const dork = { ...this.get(), ...changes };
    dork.name = String(dork.name ?? "").trim().slice(0, NAME_MAX);
    Services.prefs.setStringPref(PREF, JSON.stringify(dork));
  },

  svg(dork = this.get(), size = 512) {
    return draw(dork, size);
  },

  dataURL(dork = this.get(), size = 512) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(draw(dork, size))}`;
  },

  /** Your days together with your dork pet, or null if it isn't one. */
  get petDays() {
    return Services.prefs.getBoolPref(PET_PREF, false) ? Services.prefs.getIntPref(PET_DAYS, 0) : null;
  },

  // ── In browser windows ───────────────────────────────────────────────────

  init({ cssURL }) {
    this.cssURL = cssURL;
    if (!Services.prefs.prefHasUserValue(PREF)) {
      this.set(this.random());
    }
    lazy.CustomizableUI.createWidget({
      id: WIDGET,
      type: "view",
      viewId: VIEW,
      defaultArea: lazy.CustomizableUI.AREA_TABSTRIP,
      l10nId: "derp-dork-button",
      onBeforeCreated: doc => {
        this.prepare(doc);
        return true;
      },
      onCreated: node => this.paintButton(node),
    });
    for (const pref of [PREF, MADE_PREF, PET_PREF, PET_DAYS]) {
      Services.prefs.addObserver(pref, () => this.refresh());
    }
    if (!this.made) {
      this.welcomeOnStartup();
    }
  },

  get made() {
    return Services.prefs.getBoolPref(MADE_PREF, false);
  },

  /** A new Derp makes you make your dork: the editor opens, welcoming you, in
   * the first window of each session until you press "That's me!". */
  welcomeOnStartup() {
    const greet = win => {
      Services.obs.removeObserver(greet, "browser-delayed-startup-finished");
      win.setTimeout(() => {
        if (!this.made && !win.closed) {
          this.openEditor(win, { welcome: true });
        }
      }, 700);
    };
    Services.obs.addObserver(greet, "browser-delayed-startup-finished");
  },

  /** Strings, styles and the editor for a browser window (once). The editor
   * waits in the window's panel view cache until it's opened. */
  prepare(doc) {
    let view = lazy.PanelMultiView.getViewNode(doc, VIEW);
    if (view) {
      return view;
    }
    const win = doc.defaultView;
    win.MozXULElement.insertFTLIfNeeded("derp/dork.ftl");
    win.windowUtils.loadSheetUsingURIString(this.cssURL, win.windowUtils.AUTHOR_SHEET);
    view = this.buildEditor(doc);
    doc.getElementById("appMenu-viewCache").content.append(view);
    return view;
  },

  paintButton(node, dork = this.get()) {
    node.setAttribute("image", this.dataURL(this.mood ? { ...dork, eyes: this.mood } : dork, 48));
    // A ring pulses around the avatar until you've made your dork.
    node.toggleAttribute("derp-new", !this.made);
    if (dork.name) {
      node.ownerDocument.l10n.setAttributes(node, "derp-dork-button-named", { name: dork.name });
    } else {
      node.ownerDocument.l10n.setAttributes(node, "derp-dork-button");
    }
  },

  refresh() {
    const dork = this.get();
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      const node = lazy.CustomizableUI.getWidget(WIDGET)?.forWindow(win)?.node;
      if (node) {
        this.paintButton(node, dork);
      }
      const view = lazy.PanelMultiView.getViewNode(win.document, VIEW);
      if (view?.closest("panel")?.state === "open") {
        this.render(view);
      }
    }
  },

  /** Open the editor in a browser window, from its avatar button if it has one. */
  openEditor(win, { welcome = false } = {}) {
    const view = this.prepare(win.document);
    view.toggleAttribute("welcome", welcome);
    const node = lazy.CustomizableUI.getWidget(WIDGET)?.forWindow(win)?.node;
    const anchor = node?.checkVisibility() ? node : win.document.getElementById("PanelUI-menu-button");
    win.PanelUI.showSubView(VIEW, anchor);
  },

  /** Your dork as a 1024px PNG, drawn in a browser window. */
  async picture(win, dork = this.get()) {
    const img = new win.Image();
    img.src = this.dataURL(dork, 1024);
    await img.decode();
    const canvas = win.document.createElementNS(XHTML, "canvas");
    canvas.width = canvas.height = 1024;
    canvas.getContext("2d").drawImage(img, 0, 0, 1024, 1024);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    return new Uint8Array(await blob.arrayBuffer());
  },

  async savePicture(win) {
    const dork = this.get();
    const [title, filterName] = await win.document.l10n.formatValues(["derp-dork-save-title", "derp-dork-save-filter"]);
    const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    picker.init(win.browsingContext, title, Ci.nsIFilePicker.modeSave);
    picker.appendFilter(filterName, "*.png");
    picker.defaultString = `${(dork.name || "dork").replace(/[\\/:*?"<>|]/g, "")}.png`;
    picker.defaultExtension = "png";
    const result = await new Promise(resolve => picker.open(resolve));
    if (result !== Ci.nsIFilePicker.returnCancel) {
      await IOUtils.write(picker.file.path, await this.picture(win, dork));
    }
  },

  // ── The editor ───────────────────────────────────────────────────────────

  buildEditor(doc) {
    const h = (tag, attrs = {}, ...children) => {
      const el = doc.createElementNS(XHTML, tag);
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, v);
      }
      el.append(...children);
      return el;
    };
    const view = doc.createXULElement("panelview");
    view.id = VIEW;
    view.className = "PanelUI-subView";
    view.dataset.tab = "face";

    const name = h("input", { class: "derp-dork-name", type: "text", maxlength: NAME_MAX, "data-l10n-id": "derp-dork-name" });
    const tabs = h(
      "div",
      { class: "derp-dork-tabs", role: "tablist" },
      ...TABS.map(t => h("button", { role: "tab", "data-tab": t.id, "data-l10n-id": `derp-dork-tab-${t.id}` }))
    );
    const editor = h(
      "div",
      { class: "derp-dork" },
      h(
        "div",
        { class: "derp-dork-welcome" },
        h("h2", { "data-l10n-id": "derp-dork-welcome-title" }),
        h("p", { "data-l10n-id": "derp-dork-welcome" })
      ),
      h(
        "div",
        { class: "derp-dork-hero" },
        h("img", { class: "derp-dork-face", alt: "" }),
        name,
        h("p", { class: "derp-dork-note", "data-l10n-id": "derp-dork-local" }),
        h("p", { class: "derp-dork-days" })
      ),
      tabs,
      h("div", { class: "derp-dork-grid", role: "radiogroup" }),
      h("div", { class: "derp-dork-colors", role: "radiogroup" }),
      h(
        "div",
        { class: "derp-dork-actions" },
        h("button", { "data-action": "shuffle", "data-l10n-id": "derp-dork-shuffle" }),
        h("button", { "data-action": "save", "data-l10n-id": "derp-dork-save" }),
        h("button", { "data-action": "done", class: "primary", "data-l10n-id": "derp-dork-done" })
      )
    );
    const body = doc.createXULElement("vbox");
    body.className = "panel-subview-body";
    body.append(editor);
    view.append(body);

    // However it's opened (the avatar, Settings, the welcome), it shows the
    // current dork; welcome mode lasts until it closes.
    view.addEventListener("ViewShowing", () => this.render(view, { pop: false }));
    view.addEventListener("ViewHiding", () => view.removeAttribute("welcome"));

    let typing = null;
    name.addEventListener("input", () => {
      doc.defaultView.clearTimeout(typing);
      typing = doc.defaultView.setTimeout(() => this.set({ name: name.value }), 250);
    });
    name.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        name.blur();
      }
    });
    name.addEventListener("change", () => this.set({ name: name.value }));
    editor.addEventListener("click", e => {
      const button = e.target.closest("button");
      if (!button) {
        return;
      }
      if (button.dataset.tab) {
        view.dataset.tab = button.dataset.tab;
        this.render(view, { pop: false });
      } else if (button.dataset.part) {
        this.set({ [button.dataset.part]: button.dataset.value });
      } else if (button.dataset.action === "shuffle") {
        this.set(this.random(this.get().name));
      } else if (button.dataset.action === "save") {
        this.savePicture(doc.defaultView).catch(console.error);
      } else if (button.dataset.action === "done") {
        Services.prefs.setBoolPref(MADE_PREF, true);
        view.closest("panel")?.hidePopup();
      }
    });
    return view;
  },

  render(view, { pop = true } = {}) {
    const doc = view.ownerDocument;
    const dork = this.get();
    const tab = TABS.find(t => t.id === view.dataset.tab) ?? TABS[0];

    const face = view.querySelector(".derp-dork-face");
    face.src = this.dataURL(dork, 256);
    if (pop) {
      face.classList.remove("derp-dork-pop");
      face.getBoundingClientRect(); // restart the animation
      face.classList.add("derp-dork-pop");
    }
    const name = view.querySelector(".derp-dork-name");
    if (doc.activeElement !== name) {
      name.value = dork.name;
    }
    for (const button of view.querySelectorAll(".derp-dork-tabs > button")) {
      button.setAttribute("aria-selected", button.dataset.tab === tab.id);
    }
    const days = this.petDays;
    const together = view.querySelector(".derp-dork-days");
    together.hidden = days === null;
    if (days !== null) {
      doc.l10n.setAttributes(together, "derp-dork-days", { days });
    }
    const done = view.querySelector("[data-action=done]");
    doc.l10n.setAttributes(done, view.hasAttribute("welcome") ? "derp-dork-welcome-done" : "derp-dork-done");

    const focused = doc.activeElement?.dataset?.value;
    // Pet outfits: offered once your dork pet has earned them, shown locked
    // until then, and not at all if your dork isn't a pet.
    const offered = (part, value) => days !== null || unlocked(part, value, null) || dork[part] === value;
    const choice = (part, value, content, attrs = {}) => {
      const button = doc.createElementNS(XHTML, "button");
      button.setAttribute("role", "radio");
      button.setAttribute("aria-checked", dork[part] === value);
      button.dataset.part = part;
      button.dataset.value = value;
      if (unlocked(part, value, days) || dork[part] === value) {
        doc.l10n.setAttributes(button, `derp-dork-${part}-${value}`);
      } else {
        button.disabled = true;
        button.classList.add("derp-dork-locked");
        doc.l10n.setAttributes(button, "derp-dork-locked", { days: unlockOf(part, value).days });
      }
      for (const [k, v] of Object.entries(attrs)) {
        button.style.setProperty(k, v);
      }
      if (content) {
        button.append(content);
      }
      return button;
    };
    const grid = view.querySelector(".derp-dork-grid");
    grid.hidden = !tab.options;
    if (tab.options) {
      grid.replaceChildren(
        ...PARTS[tab.options].filter(value => offered(tab.options, value)).map(value => {
          const img = doc.createElementNS(XHTML, "img");
          img.alt = "";
          img.src = this.dataURL({ ...dork, [tab.options]: value }, 128);
          return choice(tab.options, value, img);
        })
      );
    }
    const colors = view.querySelector(".derp-dork-colors");
    colors.hidden = !tab.colors;
    if (tab.colors) {
      colors.replaceChildren(
        ...Object.entries(PARTS[tab.colors])
          .filter(([value]) => offered(tab.colors, value))
          .map(([value, color]) => choice(tab.colors, value, null, { "--swatch": color }))
      );
    }
    if (focused) {
      view.querySelector(`button[data-value="${focused}"][data-part]`)?.focus();
    }
  },
};
