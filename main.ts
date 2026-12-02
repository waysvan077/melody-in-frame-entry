// Melody in Frame — "Your Melody" presentation image for SYMPHONY Prelude.
//
// Renders a framed, engraved-style presentation of the entrant's personal
// eight-note Prelude melody (Melody No. 855, Prelude Pass tokenId 855,
// registered on BNB Chain by 0xb1Cdb5ADE4ae7687155A21bEFCc28b850f6E072F).
// The melody is publicly derivable from the wallet address:
//   notes  D5 C4 A4 E4 E5 D5 G5 G4
//   rhythm 0.5, 0.5, 1, 1, 1, 0.5, 1, 1 beats
// and is drawn here at true diatonic pitch on a five-line staff.
//
// Pure Node stdlib: a small software rasterizer (3x supersampled) plus a
// minimal PNG encoder over node:zlib. No dependencies, no network, fully
// deterministic — the same bytes come out on every run.

import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// Framebuffer (float RGB, supersampled)
// ---------------------------------------------------------------------------

const W = 1024;
const H = 1024;
const SS = 3; // supersample factor
const SW = W * SS;
const SH = H * SS;

type RGB = [number, number, number];

const fb = new Float32Array(SW * SH * 3);

let alphaScale = 1; // global opacity multiplier (watermark, shadows, rims)

function blend(px: number, py: number, c: RGB, a: number): void {
  a *= alphaScale;
  if (a <= 0) return;
  if (px < 0 || py < 0 || px >= SW || py >= SH) return;
  const i = (py * SW + px) * 3;
  const ia = 1 - a;
  fb[i] = fb[i] * ia + c[0] * a;
  fb[i + 1] = fb[i + 1] * ia + c[1] * a;
  fb[i + 2] = fb[i + 2] * ia + c[2] * a;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// All drawing coordinates below are in final-image pixels; they are scaled
// by SS when rasterized.

// Filled circle.
function disc(cx: number, cy: number, r: number, c: RGB): void {
  const R = r * SS;
  const x0 = Math.floor((cx - r) * SS - 1), x1 = Math.ceil((cx + r) * SS + 1);
  const y0 = Math.floor((cy - r) * SS - 1), y1 = Math.ceil((cy + r) * SS + 1);
  const ccx = cx * SS, ccy = cy * SS;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - ccx, y - ccy);
      blend(x, y, c, clamp01(R - d + 0.5));
    }
  }
}

// Thick segment with round caps (a capsule).
function seg(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB): void {
  const r = w / 2;
  const R = r * SS;
  const x0 = Math.floor((Math.min(x1, x2) - r) * SS - 1), x1b = Math.ceil((Math.max(x1, x2) + r) * SS + 1);
  const y0 = Math.floor((Math.min(y1, y2) - r) * SS - 1), y1b = Math.ceil((Math.max(y1, y2) + r) * SS + 1);
  const ax = x1 * SS, ay = y1 * SS, bx = x2 * SS, by = y2 * SS;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  for (let y = y0; y <= y1b; y++) {
    for (let x = x0; x <= x1b; x++) {
      let t = len2 === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
      blend(x, y, c, clamp01(R - d + 0.5));
    }
  }
}

function polyline(pts: number[][], w: number, c: RGB): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c);
  }
  for (const p of pts) disc(p[0], p[1], w / 2, c);
}

// Filled rotated ellipse (note heads).
function ellipse(cx: number, cy: number, rx: number, ry: number, angDeg: number, c: RGB): void {
  const ang = (angDeg * Math.PI) / 180;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const R = Math.max(rx, ry);
  const x0 = Math.floor((cx - R) * SS - 1), x1 = Math.ceil((cx + R) * SS + 1);
  const y0 = Math.floor((cy - R) * SS - 1), y1 = Math.ceil((cy + R) * SS + 1);
  const ccx = cx * SS, ccy = cy * SS;
  const RX = rx * SS, RY = ry * SS;
  const minR = Math.min(RX, RY);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - ccx, dy = y - ccy;
      const u = (dx * ca + dy * sa) / RX;
      const v = (-dx * sa + dy * ca) / RY;
      const q = Math.sqrt(u * u + v * v);
      blend(x, y, c, clamp01((1 - q) * minR + 0.5));
    }
  }
}

// Filled polygon (scanline).
function fillPoly(pts: number[][], c: RGB): void {
  let minY = Infinity, maxY = -Infinity;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  const y0 = Math.floor(minY * SS), y1 = Math.ceil(maxY * SS);
  const sp = pts.map((p) => [p[0] * SS, p[1] * SS]);
  for (let y = y0; y <= y1; y++) {
    const yy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < sp.length; i++) {
      const a = sp[i], b = sp[(i + 1) % sp.length];
      if ((a[1] <= yy && b[1] > yy) || (b[1] <= yy && a[1] > yy)) {
        xs.push(a[0] + ((yy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((m, n) => m - n);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.floor(xs[k]), xb = Math.ceil(xs[k + 1]);
      for (let x = xa; x <= xb; x++) blend(x, y, c, 1);
    }
  }
}

// Rounded rectangle: fill (a<1 blends) and/or border band.
function roundRect(cx: number, cy: number, w: number, h: number, r: number,
                   fill: RGB | null, fillA: number, border: RGB | null, bw: number): void {
  const x0 = Math.floor((cx - w / 2 - bw) * SS - 1), x1 = Math.ceil((cx + w / 2 + bw) * SS + 1);
  const y0 = Math.floor((cy - h / 2 - bw) * SS - 1), y1 = Math.ceil((cy + h / 2 + bw) * SS + 1);
  const hw = (w / 2) * SS, hh = (h / 2) * SS, rr = r * SS, BW = bw * SS;
  const ccx = cx * SS, ccy = cy * SS;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const qx = Math.abs(x - ccx) - (hw - rr);
      const qy = Math.abs(y - ccy) - (hh - rr);
      const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
      const sd = Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - rr;
      if (fill) blend(x, y, fill, fillA * clamp01(0.5 - sd));
      if (border) blend(x, y, border, clamp01(BW / 2 - Math.abs(sd) + 0.5));
    }
  }
}

// ---------------------------------------------------------------------------
// Vector stroke font (Hershey-style single-line glyphs)
// Grid: x 0..10, cap height 14, x-height 10, descenders to -4. y grows up.
// A stroke holding a single point is drawn as a dot.
// ---------------------------------------------------------------------------

type Glyph = number[][][];
const FONT: Record<string, Glyph> = {
  A: [[[0, 0], [5, 14], [10, 0]], [[2.4, 5], [7.6, 5]]],
  B: [[[0, 0], [0, 14]], [[0, 14], [6, 14], [8.6, 12], [8.6, 9.2], [6, 7.2], [0, 7.2]], [[0, 7.2], [6.6, 7.2], [9.2, 5], [9.2, 2], [6.6, 0], [0, 0]]],
  C: [[[9.2, 11], [6.6, 13.6], [3.4, 13.6], [1, 11.2], [0.4, 7], [1, 2.8], [3.4, 0.4], [6.6, 0.4], [9.2, 3]]],
  D: [[[0, 0], [0, 14]], [[0, 14], [5.4, 14], [9, 10.6], [9, 3.4], [5.4, 0], [0, 0]]],
  E: [[[9.6, 14], [0, 14], [0, 0], [9.6, 0]], [[0, 7.2], [7.4, 7.2]]],
  F: [[[9.6, 14], [0, 14], [0, 0]], [[0, 7.2], [7, 7.2]]],
  G: [[[9.4, 10.6], [7, 13.2], [4, 14], [1.4, 11.6], [0.4, 7], [1.4, 2.4], [4, 0.3], [7.2, 0.3], [9.4, 2.6], [9.4, 6.2], [6.2, 6.2]]],
  H: [[[0, 0], [0, 14]], [[10, 0], [10, 14]], [[0, 7.2], [10, 7.2]]],
  I: [[[5, 0], [5, 14]], [[1.6, 14], [8.4, 14]], [[1.6, 0], [8.4, 0]]],
  L: [[[0, 14], [0, 0], [9.6, 0]]],
  M: [[[0, 0], [0, 14], [5, 5.2], [10, 14], [10, 0]]],
  N: [[[0, 0], [0, 14], [10, 0], [10, 14]]],
  O: [[[5, 14], [8.2, 12.4], [9.8, 9], [9.8, 5], [8.2, 1.6], [5, 0], [1.8, 1.6], [0.2, 5], [0.2, 9], [1.8, 12.4], [5, 14]]],
  P: [[[0, 0], [0, 14]], [[0, 14], [6.6, 14], [9.2, 11.4], [9.2, 8.4], [6.6, 6], [0, 6]]],
  R: [[[0, 0], [0, 14]], [[0, 14], [6.6, 14], [9.2, 11.4], [9.2, 8.4], [6.6, 6], [0, 6]], [[5.6, 6], [9.6, 0]]],
  S: [[[9, 12], [6.6, 13.9], [3.4, 13.9], [1, 11.6], [1.4, 8.6], [4, 6.6], [7, 5], [9.2, 2.8], [7.6, 0.4], [4, 0], [1, 1.6]]],
  T: [[[5, 0], [5, 14]], [[0, 14], [10, 14]]],
  U: [[[0, 14], [0, 3.6], [1.8, 0.7], [5, 0], [8.2, 0.7], [10, 3.6], [10, 14]]],
  V: [[[0, 14], [5, 0], [10, 14]]],
  W: [[[0, 14], [2.4, 0], [5, 9], [7.6, 0], [10, 14]]],
  Y: [[[0, 14], [5, 7]], [[10, 14], [5, 7]], [[5, 7], [5, 0]]],
  a: [[[8.6, 8.2], [6, 9.9], [3, 9.9], [0.8, 7.2], [0.8, 2.8], [3, 0.1], [6, 0.1], [8.6, 2]], [[9.2, 10], [9.2, 0]]],
  b: [[[0, 14], [0, 0]], [[0, 3], [2, 0.6], [5.4, 0], [8.4, 1.6], [9.4, 5], [8.4, 8.6], [5.4, 10], [2, 9.4], [0, 7]]],
  d: [[[9.4, 14], [9.4, 0]], [[9.4, 3], [7.4, 0.6], [4, 0], [1, 1.6], [0, 5], [1, 8.6], [4, 10], [7.4, 9.4], [9.4, 7]]],
  e: [[[0.6, 5.2], [9.2, 5.2]], [[9.2, 5.2], [8.6, 8.2], [6, 9.9], [3, 9.9], [0.8, 7.4], [0.6, 3.8], [1.6, 1.1], [4.2, 0], [7, 0.3], [9, 2]]],
  h: [[[0, 14], [0, 0]], [[0, 4.6], [1.6, 8.2], [4.6, 9.9], [7.6, 9.4], [9.2, 6.8], [9.2, 0]]],
  i: [[[5, 0], [5, 10]], [[5, 13.2]]],
  l: [[[4.6, 14], [4.6, 0.8], [6.2, 0]]],
  n: [[[0, 0], [0, 10]], [[0, 4.6], [1.6, 8.2], [4.6, 9.9], [7.6, 9.4], [9.2, 6.8], [9.2, 0]]],
  o: [[[5, 10], [8, 8.6], [9.3, 5], [8, 1.4], [5, 0], [2, 1.4], [0.7, 5], [2, 8.6], [5, 10]]],
  p: [[[0, -4], [0, 10]], [[0, 2.8], [2, 0.4], [5.4, 0], [8.4, 1.6], [9.4, 5], [8.4, 8.6], [5.4, 10], [2, 9.4], [0, 6.8]]],
  r: [[[0, 0], [0, 10]], [[0, 4.2], [1.6, 7.6], [4.2, 9.6], [7.2, 10]]],
  s: [[[8.6, 8.6], [6, 9.9], [3.4, 9.9], [1.2, 8.2], [2, 5.6], [4.6, 4], [7.6, 2.8], [8.2, 1], [6, 0], [3, 0], [1, 1.3]]],
  u: [[[0, 10], [0, 3.4], [1.6, 0.7], [4.6, 0], [7.4, 1], [9.2, 4]], [[9.2, 10], [9.2, 0]]],
  x: [[[0, 0], [9.4, 10]], [[0, 10], [9.4, 0]]],
  y: [[[0, 10], [4.6, 2.2]], [[9.4, 10], [4.6, 2.2], [3.2, -3.8]]],
  "0": [[[5, 14], [8, 12], [9, 8], [9, 6], [8, 2], [5, 0], [2, 2], [1, 6], [1, 8], [2, 12], [5, 14]]],
  "1": [[[3, 11], [6.6, 14], [6.6, 0]], [[2.6, 0], [9.4, 0]]],
  "2": [[[1.4, 11], [3, 13.6], [6, 14], [8.6, 12], [8.6, 8.6], [1, 0], [9.6, 0]]],
  "3": [[[1.4, 11.6], [3.4, 13.9], [6.4, 13.9], [8.6, 11], [6.4, 7.6], [8.8, 5], [8.6, 1.8], [6, 0.2], [3, 0.2], [1.2, 2]]],
  "4": [[[7, 0], [7, 14], [1, 4.2], [9.6, 4.2]]],
  "5": [[[9, 14], [2, 14], [1.4, 8], [4, 9.4], [7.4, 8.8], [9.2, 5.6], [8.6, 1.8], [5.6, 0.2], [2.6, 0.4], [1, 2.2]]],
  "6": [[[8.6, 11.6], [6, 13.9], [3, 12], [1.2, 7], [1.4, 2.6], [4, 0.2], [7, 0.4], [9, 3], [8.6, 6.6], [6, 8.6], [3.4, 8], [1.4, 6.6]]],
  "7": [[[1, 14], [9.6, 14], [4.4, 0]]],
  "8": [[[5, 7.2], [3, 8.2], [1.8, 10.6], [2.6, 13.2], [5, 14], [7.4, 13.2], [8.2, 10.6], [7, 8.2], [5, 7.2], [2.8, 5.6], [1.8, 3], [2.8, 0.8], [5, 0], [7.2, 0.8], [8.2, 3], [7.2, 5.6], [5, 7.2]]],
  "9": [[[1.4, 2.4], [4, 0.2], [7, 2], [8.8, 7], [8.6, 11.6], [6, 13.9], [3, 13.6], [1, 11], [1.4, 7.4], [4, 5.4], [6.6, 6], [8.6, 7.4]]],
  ".": [[[5, 1.1]]],
  "·": [[[5, 7]]],
  "…": [[[1.4, 1.1]], [[5, 1.1]], [[8.6, 1.1]]],
};

const ADV = 12; // glyph advance, font units

function textWidth(text: string, capH: number, lsPx: number): number {
  const s = capH / 14;
  let w = 0;
  for (const ch of text) w += (ch === " " ? ADV * 0.7 : ADV) * s + lsPx;
  return w - lsPx;
}

// Draw text centered on cx, baseline at baseY (final px). weight in font units.
function drawText(text: string, cx: number, baseY: number, capH: number, c: RGB,
                  weight: number = 1.15, lsPx: number = 0, shear: number = 0): void {
  const s = capH / 14;
  const wPx = weight * s;
  let x = cx - textWidth(text, capH, lsPx) / 2;
  for (const ch of text) {
    const adv = (ch === " " ? ADV * 0.7 : ADV) * s + lsPx;
    if (ch !== " ") {
      const g = FONT[ch];
      if (g) {
        for (const stroke of g) {
          if (stroke.length === 1) {
            disc(x + stroke[0][0] * s + shear * stroke[0][1] * s, baseY - stroke[0][1] * s, wPx * 0.66, c);
          } else {
            const pts = stroke.map((p) => [x + p[0] * s + shear * p[1] * s, baseY - p[1] * s]);
            polyline(pts, wPx, c);
          }
        }
      }
    }
    x += adv;
  }
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

const NAVY_TOP: RGB = [10, 17, 48];     // #0A1130
const NAVY_BOT: RGB = [14, 27, 69];     // #0E1B45
const GOLD: RGB = [216, 180, 90];
const GOLD_HI: RGB = [235, 203, 122];
const GOLD_DIM: RGB = [196, 178, 132];
const IVORY: RGB = [244, 237, 218];
const STAFF: RGB = [221, 210, 177];   // warm ivory with a faint gold tint
const STEMC: RGB = [238, 226, 193];   // gold-tinted ivory for stems/beam/flag
const PLAQUE: RGB = [21, 34, 88];

// Background: deep-navy radial glow — a soft halo of lighter blue centred
// behind the title/staff area, fading to near-black navy at the corners
// (vignette), over a whisper of the old vertical gradient.
const GLOW_C: RGB = [24, 44, 112];      // halo centre, #16296B family
const GLOW_E: RGB = [5, 8, 22];         // near-black navy corners
{
  const ccx = 512, ccy = 472;
  const maxD = Math.hypot(512, 1024 - ccy); // centre to a bottom corner
  for (let y = 0; y < SH; y++) {
    const fy = y / SS;
    const vt = Math.pow(y / (SH - 1), 1.08);
    const vr = NAVY_TOP[0] + (NAVY_BOT[0] - NAVY_TOP[0]) * vt;
    const vg = NAVY_TOP[1] + (NAVY_BOT[1] - NAVY_TOP[1]) * vt;
    const vb = NAVY_TOP[2] + (NAVY_BOT[2] - NAVY_TOP[2]) * vt;
    for (let x = 0; x < SW; x++) {
      const d = Math.hypot(x / SS - ccx, fy - ccy) / maxD;
      const g = Math.pow(Math.max(0, 1 - d), 1.7);
      const i = (y * SW + x) * 3;
      fb[i]     = (GLOW_E[0] + (GLOW_C[0] - GLOW_E[0]) * g) * 0.82 + vr * 0.18;
      fb[i + 1] = (GLOW_E[1] + (GLOW_C[1] - GLOW_E[1]) * g) * 0.82 + vg * 0.18;
      fb[i + 2] = (GLOW_E[2] + (GLOW_C[2] - GLOW_E[2]) * g) * 0.82 + vb * 0.18;
    }
  }
}

// Cubic bezier sampler (for the watermark and ornaments).
function cubic(p0: number[], p1: number[], p2: number[], p3: number[], n = 42): number[][] {
  const pts: number[][] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}

// Faint treble-clef watermark behind the staff — atmosphere only, kept
// inside the staff band so it never touches the title, plaque or names.
alphaScale = 0.045;
{
  const clef: number[][] = [
    ...cubic([512, 696], [470, 668], [472, 624], [500, 600]),
    ...cubic([500, 600], [548, 566], [584, 560], [580, 524]),
    ...cubic([580, 524], [576, 492], [524, 478], [494, 496]),
    ...cubic([494, 496], [462, 514], [472, 556], [506, 568]),
    ...cubic([506, 568], [548, 574], [552, 530], [536, 486]),
    ...cubic([536, 486], [528, 462], [540, 452], [556, 458]),
  ];
  polyline(clef, 10, [158, 178, 226]);
  // Spiral heart of the clef, a second pass for body.
  const spiral: number[][] = [];
  for (let k = 0; k <= 90; k++) {
    const t = k / 90, ang = t * Math.PI * 3.4 + 0.6, r = 58 * (1 - t) + 6;
    spiral.push([516 + Math.cos(ang) * r, 588 + Math.sin(ang) * r * 0.92]);
  }
  polyline(spiral, 8, [158, 178, 226]);
}
alphaScale = 1;

// Gold double-rule frame + a thin inner hairline.
for (const [inset, wdt] of [[34, 3], [45, 1.4]] as const) {
  const a = inset, b = W - inset;
  seg(a, a, b, a, wdt, GOLD);
  seg(b, a, b, b, wdt, GOLD);
  seg(b, b, a, b, wdt, GOLD);
  seg(a, b, a, a, wdt, GOLD);
}
alphaScale = 0.65;
{
  const a = 58, b = W - 58;
  seg(a, a, b, a, 0.9, GOLD);
  seg(b, a, b, b, 0.9, GOLD);
  seg(b, b, a, b, 0.9, GOLD);
  seg(a, b, a, a, 0.9, GOLD);
}
alphaScale = 1;

// Ornate corner flourishes: a small scroll spiral + quarter arc + diamond,
// the same at all four corners (mirrored), tucked inside the frame.
function cornerFlourish(ox: number, oy: number, mx: number, my: number): void {
  const P = (dx: number, dy: number): number[] => [ox + mx * dx, oy + my * dy];
  // Spiral scroll.
  const sp: number[][] = [];
  for (let k = 0; k <= 64; k++) {
    const t = k / 64, ang = t * Math.PI * 3.6 + 2.2, r = 25 * (1 - t) + 3.5;
    const q = P(38 + Math.cos(ang) * r, 38 + Math.sin(ang) * r);
    sp.push(q);
  }
  polyline(sp, 2.1, GOLD);
  // Quarter arc sweeping from the spiral toward the corner.
  const arc: number[][] = [];
  for (let k = 0; k <= 30; k++) {
    const t = k / 30, ang = t * Math.PI * 0.52;
    arc.push(P(14 + Math.sin(ang) * 44, 14 + (1 - Math.cos(ang)) * 44));
  }
  polyline(arc, 1.5, GOLD);
  // Small diamond at the corner point + a dot on each arm.
  const c = P(16, 16);
  fillPoly([[c[0], c[1] - 6], [c[0] + 6, c[1]], [c[0], c[1] + 6], [c[0] - 6, c[1]]], GOLD);
  const d1 = P(66, 16), d2 = P(16, 66);
  disc(d1[0], d1[1], 2.6, GOLD);
  disc(d2[0], d2[1], 2.6, GOLD);
}
cornerFlourish(0, 0, 1, 1);
cornerFlourish(W, 0, -1, 1);
cornerFlourish(0, H, 1, -1);
cornerFlourish(W, H, -1, -1);

// Header.
drawText("SYMPHONY", 512, 118, 42, GOLD, 1.1, 16);
drawText("Your Melody", 512, 240, 96, IVORY, 1.3);

// Divider: two gold rules with a centre diamond.
seg(302, 280, 472, 280, 2, GOLD);
seg(552, 280, 722, 280, 2, GOLD);
fillPoly([[512, 270], [522, 280], [512, 290], [502, 280]], GOLD);

// Melody number plaque: a filled gold-gradient metal plate with a bevelled
// top highlight and a deep-gold rim; the number sits on it in deep navy.
function goldGrad(t: number): RGB {
  const stops: [number, RGB][] = [
    [0, [244, 221, 141]], [0.45, [227, 191, 100]], [1, [170, 126, 49]],
  ];
  for (let i = 0; i + 1 < stops.length; i++) {
    const [t0, c0] = stops[i], [t1, c1] = stops[i + 1];
    if (t <= t1 || i === stops.length - 2) {
      const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
      return [c0[0] + (c1[0] - c0[0]) * u, c0[1] + (c1[1] - c0[1]) * u, c0[2] + (c1[2] - c0[2]) * u];
    }
  }
  return stops[stops.length - 1][1];
}

function plaqueGradient(cx: number, cy: number, w: number, h: number, r: number): void {
  // Soft drop shadow first.
  alphaScale = 0.4;
  roundRect(cx, cy + 8, w, h, r, [2, 4, 12], 1, null, 0);
  alphaScale = 1;
  const x0 = Math.floor((cx - w / 2) * SS - 1), x1 = Math.ceil((cx + w / 2) * SS + 1);
  const y0 = Math.floor((cy - h / 2) * SS - 1), y1 = Math.ceil((cy + h / 2) * SS + 1);
  const hw = (w / 2) * SS, hh = (h / 2) * SS, rr = r * SS;
  const ccx = cx * SS, ccy = cy * SS;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const qx = Math.abs(x - ccx) - (hw - rr);
      const qy = Math.abs(y - ccy) - (hh - rr);
      const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
      const sd = Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - rr;
      if (sd >= 0.5) continue;
      const t = (y / SS - (cy - h / 2)) / h;
      const col = goldGrad(t);
      // Bevel: brighten near the top edge, deepen near the bottom edge.
      const topD = (y / SS - (cy - h / 2));
      const botD = (cy + h / 2) - y / SS;
      let boost = 0;
      if (topD < 15) boost += (1 - topD / 15) * 26;
      if (botD < 12) boost -= (1 - botD / 12) * 26;
      blend(x, y, [col[0] + boost, col[1] + boost, col[2] + boost * 0.7], clamp01(0.5 - sd));
    }
  }
  // Deep-gold rim + a bright hairline just inside the top edge.
  roundRect(cx, cy, w, h, r, null, 0, [146, 108, 42], 2.6);
  alphaScale = 0.75;
  seg(cx - w / 2 + 30, cy - h / 2 + 8, cx + w / 2 - 30, cy - h / 2 + 8, 1.8, [255, 240, 178]);
  alphaScale = 1;
}

plaqueGradient(512, 362, 720, 124, 16);
drawText("Melody No. 855", 512, 384, 60, [10, 17, 48], 1.55);

// Staff geometry. Diatonic index d: C4=0 .. A5=12. Staff lines at d=2,4,6,8,10.
const STEP = 21;                    // px per diatonic step (half space)
const yOf = (d: number): number => 716 - STEP * d;
const STAFF_L = 96, STAFF_R = 928;
for (const d of [2, 4, 6, 8, 10]) {
  seg(STAFF_L, yOf(d), STAFF_R, yOf(d), 2.6, STAFF);
}
// Barlines: single at left, thin+thick at right.
seg(STAFF_L, yOf(10), STAFF_L, yOf(2), 4, STAFF);
seg(STAFF_R - 9, yOf(10), STAFF_R - 9, yOf(2), 2.6, STAFF);
seg(STAFF_R - 2, yOf(10), STAFF_R - 2, yOf(2), 6.5, STAFF);

// Evident-care annotation above the staff's right end: small, gold, italic.
{
  const label = "Rhapsody No. 1 · Season 1";
  const lw = textWidth(label, 20, 0);
  drawText(label, STAFF_R - lw / 2, 464, 20, GOLD, 1.1, 0, 0.22);
}

// The melody: name, diatonic index, beats.
const NOTES: { name: string; d: number; beats: number }[] = [
  { name: "D5", d: 8, beats: 0.5 },
  { name: "C4", d: 0, beats: 0.5 },
  { name: "A4", d: 5, beats: 1 },
  { name: "E4", d: 2, beats: 1 },
  { name: "E5", d: 9, beats: 1 },
  { name: "D5", d: 8, beats: 0.5 },
  { name: "G5", d: 11, beats: 1 },
  { name: "G4", d: 4, beats: 1 },
];
const noteX = (i: number): number => 176 + i * 96;
const HEAD_RX = 17, HEAD_RY = 12;
const STEM_LEN = 118, STEM_OFF = 15.5;

// Ledger line for C4 (d=0 sits two steps below the bottom line).
seg(noteX(1) - 30, yOf(0), noteX(1) + 30, yOf(0), 3.4, STAFF);

// Stems. The beamed eighth pair (notes 1-2) shares stems-up despite the
// high D5: C4 is farther from the middle line, so the pair beams stem-up.
// The pair's beam sits at a fixed height with a modest slant (an octave
// of slant across the pair would read as a stray slash, not a beam), so
// the two stems run to the beam instead of the standard length.
const BEAM_Y1 = 428, BEAM_Y2 = 446, BEAM_T = 14;
const stemUp = [true, true, true, true, false, false, false, true];
const stemBotY: number[] = [];   // for stem-down notes: y of stem end
for (let i = 0; i < NOTES.length; i++) {
  const x = noteX(i), y = yOf(NOTES[i].d);
  if (stemUp[i]) {
    const sx = x + STEM_OFF;
    const top = i === 0 ? BEAM_Y1 + BEAM_T : i === 1 ? BEAM_Y2 + BEAM_T : y - STEM_LEN;
    seg(sx, y - 2, sx, top, 3.4, STEMC);
  } else {
    const sx = x - STEM_OFF;
    stemBotY[i] = y + STEM_LEN;
    seg(sx, y + 2, sx, stemBotY[i], 3.4, STEMC);
  }
}

// Beam joining the eighth pair (notes 1-2).
{
  const x1 = noteX(0) + STEM_OFF, x2 = noteX(1) + STEM_OFF;
  fillPoly([[x1 - 1.7, BEAM_Y1], [x2 + 1.7, BEAM_Y2],
            [x2 + 1.7, BEAM_Y2 + BEAM_T], [x1 - 1.7, BEAM_Y1 + BEAM_T]], STEMC);
}

// Flag on note 6 (D5, flagged eighth, stem down): stamped discs along a curve.
{
  const sx = noteX(5) - STEM_OFF;
  const yEnd = stemBotY[5];
  const p0 = [sx, yEnd], p1 = [sx + 27, yEnd - 38], p2 = [sx + 12, yEnd - 70];
  const N = 34;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const mx = (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0];
    const my = (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1];
    disc(mx, my, 5.8 * (1 - t) + 1.4, STEMC);
  }
}

// Note heads: a soft drop shadow, the ivory head, then a subtle gold rim
// light along the upper edge.
alphaScale = 0.4;
for (let i = 0; i < NOTES.length; i++) {
  ellipse(noteX(i) + 5, yOf(NOTES[i].d) + 6, HEAD_RX, HEAD_RY, -18, [2, 4, 12]);
}
alphaScale = 1;
for (let i = 0; i < NOTES.length; i++) {
  ellipse(noteX(i), yOf(NOTES[i].d), HEAD_RX, HEAD_RY, -18, IVORY);
}
alphaScale = 0.5;
for (let i = 0; i < NOTES.length; i++) {
  const cx = noteX(i), cy = yOf(NOTES[i].d);
  const arc: number[][] = [];
  for (let k = 0; k <= 20; k++) {
    const th = Math.PI * (1.04 + 0.92 * (k / 20));
    arc.push([cx + (HEAD_RX - 2.2) * Math.cos(th), cy + (HEAD_RY - 2.2) * Math.sin(th)]);
  }
  polyline(arc, 2.1, GOLD_HI);
}
alphaScale = 1;

// Note names beneath the staff, aligned under each head.
for (let i = 0; i < NOTES.length; i++) {
  drawText(NOTES[i].name, noteX(i), 786, 40, IVORY, 1.2);
}

// Beat value under each note name, small gold — the rhythm, made visible.
alphaScale = 0.9;
for (let i = 0; i < NOTES.length; i++) {
  drawText(NOTES[i].beats === 0.5 ? "0.5" : "1", noteX(i), 826, 20, GOLD, 1.15);
}
alphaScale = 1;

// Footer divider: two short rules with a centre diamond.
seg(392, 884, 492, 884, 1.6, GOLD_DIM);
seg(532, 884, 632, 884, 1.6, GOLD_DIM);
fillPoly([[512, 877], [519, 884], [512, 891], [505, 884]], GOLD_DIM);

// Footer.
drawText("Prelude Pass No. 855 · 0xb1Cd…072F · BNB Chain", 512, 946, 21, GOLD_DIM, 1.05);

// ---------------------------------------------------------------------------
// Downscale 3x3 and encode PNG (deterministic: fixed filter, zlib level 9)
// ---------------------------------------------------------------------------

const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  const rowOff = y * (1 + W * 3);
  raw[rowOff] = 0;
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * SW + (x * SS + dx)) * 3;
        r += fb[i]; g += fb[i + 1]; b += fb[i + 2];
      }
    }
    const o = rowOff + 1 + x * 3;
    raw[o] = Math.min(255, Math.round(r / (SS * SS)));
    raw[o + 1] = Math.min(255, Math.round(g / (SS * SS)));
    raw[o + 2] = Math.min(255, Math.round(b / (SS * SS)));
  }
}

const CRC_TABLE = ((): Int32Array => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8;  // bit depth
ihdr[9] = 2;  // colour type: truecolour RGB
ihdr[10] = 0; // compression
ihdr[11] = 0; // filter
ihdr[12] = 0; // interlace

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const outDir = process.env.MAKEFUN_OUTPUT_DIR ??
  path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, "entry.png");
fs.writeFileSync(outPath, png);
console.log(`wrote ${outPath} (${png.length} bytes)`);
