// Art drawn in code for the Listener Type and Your Scene stories. Each piece
// is an SVG string; a seed from the username moves stars, windows and
// sparks around, so two people with the same scene get different pictures.
// No image files and no outside assets.

/** Small seeded random number generator (mulberry32). */
export function seededRandom(seedText) {
  let h = 1779033703 ^ String(seedText).length;
  for (const ch of String(seedText)) {
    h = Math.imul(h ^ ch.charCodeAt(0), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f1 = (n) => (Math.round(n * 10) / 10).toString();

function svg(viewBox, label, body, defs = "") {
  const a11y = label ? `role="img" aria-label="${label.replace(/"/g, "&quot;")}"` : `aria-hidden="true"`;
  return `<svg class="ys-art" viewBox="${viewBox}" ${a11y} preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${body}</svg>`;
}

function stars(rand, count, w, h, { maxR = 1.6, cls = "ys-art-twinkle" } = {}) {
  let out = "";
  for (let i = 0; i < count; i++) {
    const r = 0.5 + rand() * maxR;
    out += `<circle class="${i % 3 === 0 ? cls : ""}" style="animation-delay:${f1(rand() * 3)}s" cx="${f1(rand() * w)}" cy="${f1(rand() * h)}" r="${f1(r)}" fill="#fff" opacity="${f1(0.35 + rand() * 0.6)}"/>`;
  }
  return out;
}

function crowd(rand, y, w, color, { count = 22, size = 16 } = {}) {
  let out = "";
  for (let i = 0; i < count; i++) {
    const x = (i / (count - 1)) * w + (rand() - 0.5) * 12;
    const s = size * (0.8 + rand() * 0.4);
    const lift = rand() * 10;
    out += `<circle cx="${f1(x)}" cy="${f1(y - lift)}" r="${f1(s * 0.42)}" fill="${color}"/>`;
    out += `<rect x="${f1(x - s * 0.6)}" y="${f1(y - lift + s * 0.35)}" width="${f1(s * 1.2)}" height="${f1(s * 2)}" rx="${f1(s * 0.5)}" fill="${color}"/>`;
    if (rand() < 0.25) {
      out += `<line x1="${f1(x + s * 0.3)}" y1="${f1(y - lift + s * 0.5)}" x2="${f1(x + s * 0.9)}" y2="${f1(y - lift - s * 0.8)}" stroke="${color}" stroke-width="${f1(s * 0.28)}" stroke-linecap="round"/>`;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Listener Types (square)                                             */
/* ------------------------------------------------------------------ */

const TYPE_ART = {
  loyalist(rand) {
    let rings = "";
    for (let i = 1; i <= 5; i++) {
      rings += `<circle cx="200" cy="200" r="${i * 32}" fill="none" stroke="rgba(255,255,255,${f1(0.5 - i * 0.07)})" stroke-width="1.5" stroke-dasharray="${i % 2 ? "2 6" : "none"}"/>`;
    }
    let dots = "";
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rand() * 0.6;
      const r = 32 * (i + 1);
      dots += `<circle cx="${f1(200 + Math.cos(a) * r)}" cy="${f1(200 + Math.sin(a) * r)}" r="${f1(14 - i * 1.6)}" fill="url(#ysTypeGlow)"/>`;
    }
    return `<g class="ys-art-spin">${rings}${dots}</g><circle cx="200" cy="200" r="22" fill="#fff"/>`;
  },
  explorer(rand) {
    let points = "";
    const path = [];
    for (let i = 0; i < 9; i++) {
      const x = 40 + i * 40 + (rand() - 0.5) * 30;
      const y = 200 + Math.sin(i * 1.1 + rand()) * 110;
      path.push([x, y]);
      points += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(5 + rand() * 6)}" fill="#fff" opacity="${f1(0.55 + rand() * 0.45)}"/>`;
    }
    let scatter = "";
    for (let i = 0; i < 40; i++) {
      scatter += `<circle cx="${f1(rand() * 400)}" cy="${f1(rand() * 400)}" r="${f1(1 + rand() * 2)}" fill="rgba(255,255,255,.35)"/>`;
    }
    const d = path.map(([x, y], i) => `${i ? "L" : "M"}${f1(x)} ${f1(y)}`).join(" ");
    const star = (cx, cy, r) =>
      `<path d="M${cx} ${cy - r} L${cx + r * 0.22} ${cy - r * 0.22} L${cx + r} ${cy} L${cx + r * 0.22} ${cy + r * 0.22} L${cx} ${cy + r} L${cx - r * 0.22} ${cy + r * 0.22} L${cx - r} ${cy} L${cx - r * 0.22} ${cy - r * 0.22} Z" fill="#fff"/>`;
    return `${scatter}<path d="${d}" fill="none" stroke="rgba(255,255,255,.75)" stroke-width="3" stroke-dasharray="2 10" stroke-linecap="round"/>${points}<g class="ys-art-spin-slow" style="transform-origin:${f1(path[8][0])}px ${f1(path[8][1])}px">${star(Math.round(path[8][0]), Math.round(path[8][1]), 30)}</g>`;
  },
  double(rand) {
    const off = 50 + rand() * 12;
    return `
      <circle cx="${f1(200 - off)}" cy="200" r="110" fill="url(#ysTypeA)" opacity=".85" class="ys-art-breathe"/>
      <circle cx="${f1(200 + off)}" cy="200" r="110" fill="url(#ysTypeB)" opacity=".85" class="ys-art-breathe" style="animation-delay:1.2s"/>
      <circle cx="${f1(200 - off)}" cy="200" r="140" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="2"/>
      <circle cx="${f1(200 + off)}" cy="200" r="140" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="2"/>
      <text x="${f1(200 - off - 18)}" y="214" font-size="44" font-weight="800" fill="#fff" text-anchor="middle">1</text>
      <text x="${f1(200 + off + 18)}" y="214" font-size="44" font-weight="800" fill="#fff" text-anchor="middle">2</text>`;
  },
  globetrotter(rand) {
    let lines = "";
    for (let i = 1; i < 6; i++) {
      const rx = 150 * Math.cos((i / 6) * (Math.PI / 2));
      lines += `<ellipse cx="200" cy="200" rx="${f1(rx)}" ry="150" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1.5"/>`;
    }
    for (let i = -2; i <= 2; i++) {
      const y = 200 + i * 52;
      const half = Math.sqrt(150 * 150 - (y - 200) ** 2);
      lines += `<line x1="${f1(200 - half)}" y1="${y}" x2="${f1(200 + half)}" y2="${y}" stroke="rgba(255,255,255,.3)" stroke-width="1.5"/>`;
    }
    const pins = [];
    for (let i = 0; i < 7; i++) {
      const a = rand() * Math.PI * 2;
      const r = 30 + rand() * 105;
      pins.push([200 + Math.cos(a) * r, 200 + Math.sin(a) * r]);
    }
    let arcs = "";
    for (let i = 1; i < pins.length; i++) {
      const [x1, y1] = pins[i - 1];
      const [x2, y2] = pins[i];
      arcs += `<path d="M${f1(x1)} ${f1(y1)} Q${f1((x1 + x2) / 2)} ${f1(Math.min(y1, y2) - 60)} ${f1(x2)} ${f1(y2)}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="3 6" opacity=".8"/>`;
    }
    const dots = pins.map(([x, y]) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="7" fill="#fff"/>`).join("");
    return `<circle cx="200" cy="200" r="150" fill="url(#ysTypeA)" opacity=".55"/>${lines}${arcs}${dots}`;
  },
  shapeshifter(rand) {
    let out = "";
    const colors = ["#fff", "#c4b5fd", "#a5b4fc", "#f0abfc", "#fcd34d", "#93c5fd"];
    for (let i = 0; i < 6; i++) {
      const sides = 3 + i;
      const a0 = (i / 6) * Math.PI * 2 - Math.PI / 2;
      const cx = 200 + Math.cos(a0) * 105;
      const cy = 200 + Math.sin(a0) * 105;
      const r = 38 + rand() * 8;
      const rot = rand() * Math.PI;
      const pts = [];
      for (let k = 0; k < sides; k++) {
        const a = rot + (k / sides) * Math.PI * 2;
        pts.push(`${f1(cx + Math.cos(a) * r)},${f1(cy + Math.sin(a) * r)}`);
      }
      out += `<polygon class="ys-art-float" style="animation-delay:${f1(i * 0.4)}s" points="${pts.join(" ")}" fill="${colors[i]}" opacity=".9"/>`;
    }
    return `<circle cx="200" cy="200" r="60" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="2" stroke-dasharray="4 8"/>${out}`;
  },
  crate(rand) {
    let out = "";
    const colors = ["#7c3aed", "#4f46e5", "#db2777", "#f59e0b", "#0ea5e9", "#5b52b6", "#e11d48"];
    for (let i = 0; i < 7; i++) {
      const x = 70 + i * 6;
      const y = 120 + i * 22;
      const tilt = (rand() - 0.5) * 8;
      out += `<g transform="rotate(${f1(tilt)} 200 ${y + 60})">
        <circle cx="${x + 220}" cy="${y + 60}" r="58" fill="#111" stroke="rgba(255,255,255,.25)"/>
        <circle cx="${x + 220}" cy="${y + 60}" r="18" fill="${colors[(i + 2) % colors.length]}"/>
        <rect x="${x}" y="${y}" width="200" height="120" rx="6" fill="${colors[i % colors.length]}" stroke="rgba(255,255,255,.35)"/>
        <rect x="${x + 16}" y="${y + 16}" width="${f1(60 + rand() * 80)}" height="8" rx="4" fill="rgba(255,255,255,.6)"/>
      </g>`;
    }
    return `<rect x="50" y="300" width="300" height="80" rx="10" fill="rgba(0,0,0,.35)"/>${out}`;
  },
};

/**
 * Art for a Listener Type.
 * @param {string} id
 * @param {string} seed
 */
export function listenerTypeArt(id, seed) {
  const draw = TYPE_ART[id];
  if (!draw) return "";
  const rand = seededRandom(`${seed}:${id}`);
  const defs = `
    <radialGradient id="ysTypeGlow"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#c4b5fd"/></radialGradient>
    <linearGradient id="ysTypeA" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#4f46e5"/></linearGradient>
    <linearGradient id="ysTypeB" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#db2777"/><stop offset="1" stop-color="#f59e0b"/></linearGradient>`;
  return svg("0 0 400 400", "", draw(rand), defs);
}

/* ------------------------------------------------------------------ */
/* Scenes (wide)                                                       */
/* ------------------------------------------------------------------ */

const W = 400;
const H = 300;

function sky(id, top, bottom) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`;
}

const SCENE_ART = {
  "neon-arcade"(rand) {
    let grid = "";
    for (let i = 0; i <= 12; i++) {
      const x = (i / 12) * W;
      grid += `<line x1="${W / 2}" y1="185" x2="${f1((x - W / 2) * 3 + W / 2)}" y2="${H}" stroke="#f0abfc" stroke-width="1.2" opacity=".7"/>`;
    }
    for (let i = 0; i < 7; i++) {
      const y = 185 + Math.pow(i / 6, 1.8) * 115;
      grid += `<line x1="0" y1="${f1(y)}" x2="${W}" y2="${f1(y)}" stroke="#f0abfc" stroke-width="1.2" opacity=".7"/>`;
    }
    let sunStripes = "";
    for (let i = 0; i < 5; i++) sunStripes += `<rect x="130" y="${150 + i * 8}" width="140" height="${2 + i}" fill="#1e1036"/>`;
    let cabinets = "";
    for (let i = 0; i < 3; i++) {
      const x = i === 0 ? 24 : i === 1 ? 300 : 345;
      const hue = ["#22d3ee", "#f472b6", "#a78bfa"][i];
      cabinets += `<g><rect x="${x}" y="150" width="46" height="110" rx="4" fill="#120a24" stroke="${hue}" stroke-width="2"/>
        <rect class="ys-art-flicker" style="animation-delay:${f1(rand() * 2)}s" x="${x + 7}" y="162" width="32" height="26" fill="${hue}" opacity=".85"/>
        <circle cx="${x + 15}" cy="205" r="4" fill="${hue}"/><circle cx="${x + 30}" cy="205" r="4" fill="#fff"/></g>`;
    }
    return `<rect width="${W}" height="${H}" fill="url(#ysSky)"/>${stars(rand, 30, W, 150)}
      <circle cx="200" cy="150" r="70" fill="url(#ysSun)"/>${sunStripes}
      <rect y="185" width="${W}" height="${H - 185}" fill="#1e1036"/>${grid}${cabinets}`;
  },
  "basement-show"(rand) {
    let bricks = "";
    for (let row = 0; row < 12; row++) {
      for (let col = 0; col < 11; col++) {
        const x = col * 40 - (row % 2 ? 20 : 0);
        bricks += `<rect x="${x}" y="${row * 18}" width="38" height="16" fill="${rand() < 0.5 ? "#3b1f2b" : "#45232f"}"/>`;
      }
    }
    let bulbs = "";
    for (let i = 0; i < 4; i++) {
      const x = 60 + i * 95 + (rand() - 0.5) * 20;
      bulbs += `<line x1="${f1(x)}" y1="0" x2="${f1(x)}" y2="40" stroke="#222" stroke-width="2"/>
        <circle class="ys-art-flicker" style="animation-delay:${f1(rand() * 3)}s" cx="${f1(x)}" cy="46" r="8" fill="#fde68a"/>
        <circle cx="${f1(x)}" cy="46" r="30" fill="#fde68a" opacity=".12"/>`;
    }
    return `<rect width="${W}" height="${H}" fill="#2a1520"/>${bricks}<rect width="${W}" height="${H}" fill="url(#ysShade)"/>${bulbs}
      <rect x="40" y="150" width="70" height="60" rx="4" fill="#111" stroke="#555"/><circle cx="75" cy="180" r="20" fill="#222" stroke="#666"/>
      <rect x="290" y="140" width="80" height="70" rx="4" fill="#111" stroke="#555"/><circle cx="330" cy="175" r="24" fill="#222" stroke="#666"/>
      <rect y="205" width="${W}" height="12" fill="#1a0d14"/>
      ${crowd(rand, 248, W, "#0b0508", { count: 16, size: 20 })}`;
  },
  "concert-hall"(rand) {
    let arches = "";
    for (let i = 0; i < 5; i++) {
      const x = 20 + i * 76;
      arches += `<path d="M${x} 200 V90 Q${x + 33} 40 ${x + 66} 90 V200" fill="#3a1d1d" stroke="#d4a373" stroke-width="2"/>`;
      arches += `<path d="M${x + 10} 200 V95 Q${x + 33} 58 ${x + 56} 95 V200" fill="#22100f"/>`;
    }
    let chandelier = "";
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      chandelier += `<circle class="${i % 2 ? "ys-art-twinkle" : ""}" style="animation-delay:${f1(rand() * 2)}s" cx="${f1(200 + Math.cos(a) * 46)}" cy="${f1(70 + Math.sin(a) * 12)}" r="3.5" fill="#fde68a"/>`;
    }
    let seats = "";
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 16; i++) {
        seats += `<rect x="${f1(8 + i * 24.5 + (row % 2) * 10)}" y="${236 + row * 20}" width="18" height="14" rx="5" fill="#7f1d1d" opacity="${f1(0.7 + row * 0.1)}"/>`;
      }
    }
    return `<rect width="${W}" height="${H}" fill="#1a0b0b"/>${arches}
      <line x1="200" y1="0" x2="200" y2="58" stroke="#d4a373" stroke-width="2"/>
      <ellipse cx="200" cy="70" rx="50" ry="14" fill="none" stroke="#d4a373" stroke-width="2"/>${chandelier}
      <ellipse cx="200" cy="205" rx="200" ry="22" fill="#fcd34d" opacity=".18"/>
      <path d="M0 228 Q200 196 400 228 V240 Q200 210 0 240Z" fill="#d4a373"/>${seats}`;
  },
  "desert-highway"(rand) {
    let dashes = "";
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const y = 175 + Math.pow(t, 1.6) * 125;
      const h = 4 + t * 16;
      dashes += `<rect x="${f1(200 - (1 + t * 4))}" y="${f1(y)}" width="${f1(2 + t * 8)}" height="${f1(h)}" fill="#fde68a"/>`;
    }
    const mesa = (x, w, h, c) => `<path d="M${x} 175 L${x + w * 0.15} ${175 - h} H${x + w * 0.85} L${x + w} 175Z" fill="${c}"/>`;
    const cactus = (x, s) =>
      `<g fill="#14532d"><rect x="${x}" y="${f1(220 - 60 * s)}" width="${f1(10 * s)}" height="${f1(60 * s)}" rx="${f1(5 * s)}"/>
      <rect x="${f1(x - 12 * s)}" y="${f1(195 - 30 * s)}" width="${f1(8 * s)}" height="${f1(24 * s)}" rx="${f1(4 * s)}"/>
      <rect x="${f1(x - 12 * s)}" y="${f1(205 - 12 * s)}" width="${f1(16 * s)}" height="${f1(7 * s)}" rx="${f1(3 * s)}"/></g>`;
    return `<rect width="${W}" height="${H}" fill="url(#ysSky)"/>
      <circle cx="${f1(140 + rand() * 120)}" cy="140" r="42" fill="#fde68a" opacity=".95"/>
      ${mesa(10, 120, 50 + rand() * 20, "#7c2d12")}${mesa(260, 130, 40 + rand() * 25, "#9a3412")}${mesa(120, 90, 25, "#c2410c")}
      <rect y="175" width="${W}" height="${H - 175}" fill="#d97706"/>
      <path d="M190 175 L210 175 L330 300 L70 300Z" fill="#292524"/>${dashes}
      ${cactus(330, 1.1)}${cactus(46, 0.8)}`;
  },
  "rainy-cafe"(rand) {
    let bokeh = "";
    const colors = ["#fde68a", "#fca5a5", "#93c5fd", "#c4b5fd"];
    for (let i = 0; i < 22; i++) {
      bokeh += `<circle cx="${f1(rand() * W)}" cy="${f1(40 + rand() * 160)}" r="${f1(6 + rand() * 16)}" fill="${colors[i % 4]}" opacity="${f1(0.15 + rand() * 0.3)}"/>`;
    }
    let rain = "";
    for (let i = 0; i < 46; i++) {
      const x = rand() * W;
      const y = rand() * 220;
      rain += `<line class="ys-art-rain" style="animation-delay:${f1(rand() * 1.5)}s" x1="${f1(x)}" y1="${f1(y)}" x2="${f1(x - 3)}" y2="${f1(y + 14 + rand() * 10)}" stroke="#dbeafe" stroke-width="1.2" opacity=".55"/>`;
    }
    return `<rect width="${W}" height="${H}" fill="#1e293b"/>${bokeh}${rain}
      <rect x="0" y="0" width="${W}" height="230" fill="none" stroke="#3f2a1d" stroke-width="18"/>
      <line x1="200" y1="0" x2="200" y2="230" stroke="#3f2a1d" stroke-width="10"/>
      <line x1="0" y1="110" x2="${W}" y2="110" stroke="#3f2a1d" stroke-width="10"/>
      <rect y="228" width="${W}" height="${H - 228}" fill="#57351f"/>
      <path d="M150 250 h60 v26 a18 18 0 0 1 -18 18 h-24 a18 18 0 0 1 -18 -18z" fill="#f5f5f4"/>
      <path d="M210 258 a10 10 0 0 1 0 20" fill="none" stroke="#f5f5f4" stroke-width="5"/>
      <path class="ys-art-steam" d="M168 244 q-8 -12 0 -24 q8 -12 0 -24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".5"/>
      <path class="ys-art-steam" style="animation-delay:.8s" d="M190 244 q-8 -12 0 -24 q8 -12 0 -24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".5"/>
      <rect x="250" y="262" width="80" height="12" rx="3" fill="#7c3aed"/><rect x="256" y="250" width="70" height="12" rx="3" fill="#4f46e5"/>`;
  },
  rooftop(rand) {
    let city = "";
    let x = 0;
    while (x < W) {
      const w = 26 + rand() * 40;
      const h = 60 + rand() * 110;
      city += `<rect x="${f1(x)}" y="${f1(230 - h)}" width="${f1(w)}" height="${f1(h)}" fill="#4c1d95" opacity=".85"/>`;
      for (let wy = 230 - h + 10; wy < 222; wy += 14) {
        for (let wx = x + 5; wx < x + w - 6; wx += 10) {
          if (rand() < 0.35) city += `<rect x="${f1(wx)}" y="${f1(wy)}" width="5" height="7" fill="#fde68a" opacity=".9"/>`;
        }
      }
      x += w + 3;
    }
    let rail = "";
    for (let i = 0; i <= 20; i++) rail += `<line x1="${i * 20}" y1="236" x2="${i * 20}" y2="272" stroke="#1c1917" stroke-width="3"/>`;
    return `<rect width="${W}" height="${H}" fill="url(#ysSky)"/>
      <circle cx="${f1(280 + rand() * 60)}" cy="150" r="46" fill="#fcd34d"/>
      <circle cx="${f1(300)}" cy="150" r="90" fill="#fcd34d" opacity=".15"/>
      ${city}<rect y="230" width="${W}" height="${H - 230}" fill="#292524"/>
      <line x1="0" y1="236" x2="${W}" y2="236" stroke="#1c1917" stroke-width="5"/>${rail}
      <line x1="0" y1="272" x2="${W}" y2="272" stroke="#1c1917" stroke-width="5"/>
      <circle cx="70" cy="252" r="9" fill="#f9a8d4"/><circle cx="96" cy="250" r="9" fill="#fdba74"/>`;
  },
  "study-desk"(rand) {
    return `<rect width="${W}" height="${H}" fill="#0f0d1f"/>
      <rect x="40" y="30" width="150" height="120" rx="4" fill="#1e1b4b" stroke="#312e81" stroke-width="6"/>
      ${stars(rand, 18, 150, 120).replace(/cx="([\d.]+)" cy="([\d.]+)"/g, (_, a, b) => `cx="${f1(40 + Number(a))}" cy="${f1(30 + Number(b))}"`)}
      <circle cx="${f1(80 + rand() * 60)}" cy="70" r="16" fill="#fef3c7"/>
      <path d="M300 60 L330 120 H270 Z" fill="#fbbf24"/>
      <path d="M270 120 L180 230 H420 L330 120Z" fill="#fde68a" opacity=".18"/>
      <line x1="300" y1="60" x2="300" y2="30" stroke="#444" stroke-width="4"/><line x1="300" y1="120" x2="300" y2="210" stroke="#444" stroke-width="5"/>
      <rect y="210" width="${W}" height="${H - 210}" fill="#3b2a20"/>
      <rect x="60" y="182" width="90" height="14" rx="2" fill="#7c3aed"/><rect x="66" y="168" width="80" height="14" rx="2" fill="#4f46e5"/><rect x="58" y="196" width="96" height="14" rx="2" fill="#db2777"/>
      <rect x="180" y="190" width="110" height="20" rx="3" fill="#e7e5e4"/>
      <path d="M200 186 a26 26 0 0 1 52 0" fill="none" stroke="#a78bfa" stroke-width="6"/><rect x="194" y="182" width="12" height="14" rx="4" fill="#a78bfa"/><rect x="246" y="182" width="12" height="14" rx="4" fill="#a78bfa"/>`;
  },
  "beach-bonfire"(rand) {
    let waves = "";
    for (let i = 0; i < 4; i++) {
      const y = 170 + i * 14;
      waves += `<path d="M0 ${y} Q50 ${y - 6} 100 ${y} T200 ${y} T300 ${y} T400 ${y}" fill="none" stroke="#93c5fd" stroke-width="2" opacity="${f1(0.5 - i * 0.1)}"/>`;
    }
    let sparks = "";
    for (let i = 0; i < 16; i++) {
      sparks += `<circle class="ys-art-spark" style="animation-delay:${f1(rand() * 2)}s" cx="${f1(200 + (rand() - 0.5) * 70)}" cy="${f1(150 + rand() * 70)}" r="${f1(1 + rand() * 2)}" fill="#fdba74"/>`;
    }
    return `<rect width="${W}" height="${H}" fill="url(#ysSky)"/>${stars(rand, 50, W, 150)}
      <circle cx="${f1(60 + rand() * 60)}" cy="60" r="20" fill="#fef3c7"/>
      <rect y="160" width="${W}" height="70" fill="#1e3a8a"/>${waves}
      <path d="M0 225 Q200 205 400 225 V300 H0Z" fill="#a16207"/>
      <ellipse cx="200" cy="258" rx="80" ry="16" fill="#fb923c" opacity=".25"/>
      <path class="ys-art-flicker" d="M170 260 Q180 210 200 190 Q220 210 230 260Z" fill="#f97316"/>
      <path class="ys-art-flicker" style="animation-delay:.3s" d="M182 260 Q192 225 200 208 Q210 225 218 260Z" fill="#fde047"/>
      <rect x="160" y="258" width="80" height="8" rx="4" fill="#57351f" transform="rotate(-8 200 262)"/>
      <rect x="160" y="258" width="80" height="8" rx="4" fill="#57351f" transform="rotate(8 200 262)"/>${sparks}`;
  },
  "forest-cabin"(rand) {
    const tree = (x, base, h, c) => `<path d="M${f1(x)} ${f1(base - h)} L${f1(x + h * 0.3)} ${f1(base)} H${f1(x - h * 0.3)}Z" fill="${c}"/>`;
    let layers = "";
    const rows = [
      [150, 70, "#4b5563"],
      [190, 95, "#1f3d2b"],
      [240, 120, "#14281c"],
    ];
    for (const [base, size, color] of rows) {
      for (let x = -20; x < W + 30; x += size * 0.38 + rand() * 18) {
        if (base === 240 && x > 150 && x < 290) continue;
        layers += tree(x, base, size * (0.7 + rand() * 0.5), color);
      }
    }
    return `<rect width="${W}" height="${H}" fill="url(#ysSky)"/>
      <circle cx="${f1(260 + rand() * 60)}" cy="70" r="26" fill="#fff7ed" opacity=".9"/>
      ${layers}
      <rect y="236" width="${W}" height="${H - 236}" fill="#1c2b1f"/>
      <rect x="170" y="180" width="110" height="70" fill="#7c4a2d"/>
      <path d="M160 184 L225 138 L290 184Z" fill="#4a2c1a"/>
      <rect x="250" y="140" width="14" height="30" fill="#4a2c1a"/>
      <path class="ys-art-steam" d="M257 136 q-10 -14 0 -28 q10 -14 0 -28" fill="none" stroke="#e5e7eb" stroke-width="5" stroke-linecap="round" opacity=".45"/>
      <rect x="190" y="200" width="24" height="20" fill="#fde68a"/><rect x="236" y="208" width="22" height="42" fill="#3b2314"/>`;
  },
  warehouse(rand) {
    let lasers = "";
    const colors = ["#a78bfa", "#f472b6", "#60a5fa", "#e879f9"];
    for (let i = 0; i < 9; i++) {
      const x2 = (i / 8) * W + (rand() - 0.5) * 40;
      lasers += `<line class="ys-art-sweep" style="animation-delay:${f1(rand() * 2)}s;transform-origin:200px 20px" x1="200" y1="20" x2="${f1(x2)}" y2="${H}" stroke="${colors[i % 4]}" stroke-width="2" opacity=".7"/>`;
    }
    return `<rect width="${W}" height="${H}" fill="#09090b"/>
      <rect x="30" y="0" width="22" height="${H}" fill="#18181b"/><rect x="348" y="0" width="22" height="${H}" fill="#18181b"/>
      <rect x="0" y="0" width="${W}" height="16" fill="#18181b"/>
      ${lasers}<circle cx="200" cy="20" r="10" fill="#fff"/>
      <ellipse cx="200" cy="270" rx="220" ry="40" fill="#7c3aed" opacity=".25"/>
      ${crowd(rand, 250, W, "#000", { count: 24, size: 18 })}`;
  },
};

const SCENE_DEFS = {
  "neon-arcade": [sky("ysSky", "#0b0420", "#3b0764"), `<linearGradient id="ysSun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde047"/><stop offset="1" stop-color="#f472b6"/></linearGradient>`],
  "basement-show": [`<linearGradient id="ysShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(0,0,0,.2)"/><stop offset="1" stop-color="rgba(0,0,0,.7)"/></linearGradient>`],
  "desert-highway": [sky("ysSky", "#7c3aed", "#fb923c")],
  rooftop: [sky("ysSky", "#5b52b6", "#fb923c")],
  "beach-bonfire": [sky("ysSky", "#020617", "#1e1b4b")],
  "forest-cabin": [sky("ysSky", "#c7d2fe", "#fef3c7")],
};

/**
 * Art for a scene.
 * @param {string} id
 * @param {string} seed
 * @param {string} label
 */
export function sceneArt(id, seed, label = "") {
  const draw = SCENE_ART[id];
  if (!draw) return "";
  const rand = seededRandom(`${seed}:${id}`);
  return svg(`0 0 ${W} ${H}`, label, draw(rand), (SCENE_DEFS[id] || []).join(""));
}
