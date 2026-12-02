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
// Pure Node stdlib: a small software rasterizer (2x supersampled) plus a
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
const SS = 2; // supersample factor
const SW = W * SS;
const SH = H * SS;

type RGB = [number, number, number];

const fb = new Float32Array(SW * SH * 3);

function blend(px: number, py: number, c: RGB, a: number): void {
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
                  weight: number = 1.15, lsPx: number = 0): void {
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
            disc(x + stroke[0][0] * s, baseY - stroke[0][1] * s, wPx * 0.66, c);
          } else {
            const pts = stroke.map((p) => [x + p[0] * s, baseY - p[1] * s]);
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
const STAFF: RGB = [222, 216, 196];
const PLAQUE: RGB = [21, 34, 88];

// Background: vertical gradient.
for (let y = 0; y < SH; y++) {
  const t = Math.pow(y / (SH - 1), 1.08);
  const r = NAVY_TOP[0] + (NAVY_BOT[0] - NAVY_TOP[0]) * t;
  const g = NAVY_TOP[1] + (NAVY_BOT[1] - NAVY_TOP[1]) * t;
  const b = NAVY_TOP[2] + (NAVY_BOT[2] - NAVY_TOP[2]) * t;
  for (let x = 0; x < SW; x++) {
    const i = (y * SW + x) * 3;
    fb[i] = r; fb[i + 1] = g; fb[i + 2] = b;
  }
}

// Gold double-rule frame.
for (const [inset, wdt] of [[34, 3], [45, 1.4]] as const) {
  const a = inset, b = W - inset;
  seg(a, a, b, a, wdt, GOLD);
  seg(b, a, b, b, wdt, GOLD);
  seg(b, b, a, b, wdt, GOLD);
  seg(a, b, a, a, wdt, GOLD);
}

// Header.
drawText("SYMPHONY", 512, 120, 40, GOLD, 1.1, 16);
drawText("Your Melody", 512, 240, 84, IVORY, 1.25);

// Divider: two gold rules with a centre diamond.
seg(302, 274, 472, 274, 2, GOLD);
seg(552, 274, 722, 274, 2, GOLD);
fillPoly([[512, 264], [522, 274], [512, 284], [502, 274]], GOLD);

// Melody number plaque.
roundRect(512, 358, 720, 120, 16, PLAQUE, 0.9, GOLD, 2.4);
drawText("Melody No. 855", 512, 380, 56, GOLD_HI, 1.3);

// Staff geometry. Diatonic index d: C4=0 .. A5=12. Staff lines at d=2,4,6,8,10.
const STEP = 17;                    // px per diatonic step (half space)
const yOf = (d: number): number => 706 - STEP * d;
const STAFF_L = 118, STAFF_R = 906;
for (const d of [2, 4, 6, 8, 10]) {
  seg(STAFF_L, yOf(d), STAFF_R, yOf(d), 2.6, STAFF);
}
// Barlines: single at left, thin+thick at right.
seg(STAFF_L, yOf(10), STAFF_L, yOf(2), 4, STAFF);
seg(STAFF_R - 9, yOf(10), STAFF_R - 9, yOf(2), 2.6, STAFF);
seg(STAFF_R - 2, yOf(10), STAFF_R - 2, yOf(2), 6.5, STAFF);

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
const noteX = (i: number): number => 196 + i * 88;
const HEAD_RX = 15, HEAD_RY = 10.5;
const STEM_LEN = 106, STEM_OFF = 13.5;

// Ledger line for C4 (d=0 sits two steps below the bottom line).
seg(noteX(1) - 27, yOf(0), noteX(1) + 27, yOf(0), 3.2, STAFF);

// Stems. The beamed eighth pair (notes 1-2) shares stems-up despite the
// high D5: C4 is farther from the middle line, so the pair beams stem-up.
// The pair's beam sits at a fixed height with a modest slant (an octave
// of slant across the pair would read as a stray slash, not a beam), so
// the two stems run to the beam instead of the standard length.
const BEAM_Y1 = 444, BEAM_Y2 = 462, BEAM_T = 13;
const stemUp = [true, true, true, true, false, false, false, true];
const stemBotY: number[] = [];   // for stem-down notes: y of stem end
for (let i = 0; i < NOTES.length; i++) {
  const x = noteX(i), y = yOf(NOTES[i].d);
  if (stemUp[i]) {
    const sx = x + STEM_OFF;
    const top = i === 0 ? BEAM_Y1 + BEAM_T : i === 1 ? BEAM_Y2 + BEAM_T : y - STEM_LEN;
    seg(sx, y - 2, sx, top, 3.4, IVORY);
  } else {
    const sx = x - STEM_OFF;
    stemBotY[i] = y + STEM_LEN;
    seg(sx, y + 2, sx, stemBotY[i], 3.4, IVORY);
  }
}

// Beam joining the eighth pair (notes 1-2).
{
  const x1 = noteX(0) + STEM_OFF, x2 = noteX(1) + STEM_OFF;
  fillPoly([[x1 - 1.7, BEAM_Y1], [x2 + 1.7, BEAM_Y2],
            [x2 + 1.7, BEAM_Y2 + BEAM_T], [x1 - 1.7, BEAM_Y1 + BEAM_T]], IVORY);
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
    disc(mx, my, 5.8 * (1 - t) + 1.4, IVORY);
  }
}

// Note heads (drawn last so they sit cleanly over staff lines and stems).
for (let i = 0; i < NOTES.length; i++) {
  ellipse(noteX(i), yOf(NOTES[i].d), HEAD_RX, HEAD_RY, -18, IVORY);
}

// Note names beneath the staff, aligned under each head.
for (let i = 0; i < NOTES.length; i++) {
  drawText(NOTES[i].name, noteX(i), 782, 38, IVORY, 1.2);
}

// Footer.
drawText("Prelude Pass No. 855 · 0xb1Cd…072F · BNB Chain", 512, 946, 21, GOLD_DIM, 1.05);

// ---------------------------------------------------------------------------
// Downscale 2x2 and encode PNG (deterministic: fixed filter, zlib level 9)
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
    raw[o] = Math.round(r / (SS * SS));
    raw[o + 1] = Math.round(g / (SS * SS));
    raw[o + 2] = Math.round(b / (SS * SS));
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
