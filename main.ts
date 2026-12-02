// Melody in Frame — "Your Melody" presentation image for SYMPHONY Prelude.
//
// V3 — a flowing starry-night scene: the entrant's personal eight-note
// Prelude melody (Melody No. 855, Prelude Pass tokenId 855, registered on
// BNB Chain by 0xb1Cdb5ADE4ae7687155A21bEFCc28b850f6E072F) rides a golden
// staff that sweeps upward across a deep-blue night sky, carried on
// ribbons of blue and gold light, stars and sparkles. The melody is
// publicly derivable from the wallet address:
//   notes  D5 C4 A4 E4 E5 D5 G5 G4
//   rhythm 0.5, 0.5, 1, 1, 1, 0.5, 1, 1 beats
// and is drawn here at true diatonic pitch along the curved staff.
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

let alphaScale = 1; // global opacity multiplier (glows, decor, shadows)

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

// Soft radial glow disc: alpha peaks at the centre, (1-d)^2 falloff.
function softDisc(cx: number, cy: number, r: number, c: RGB, peak: number): void {
  const x0 = Math.floor((cx - r) * SS - 1), x1 = Math.ceil((cx + r) * SS + 1);
  const y0 = Math.floor((cy - r) * SS - 1), y1 = Math.ceil((cy + r) * SS + 1);
  const ccx = cx * SS, ccy = cy * SS, R = r * SS;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - ccx, y - ccy) / R;
      if (d >= 1) continue;
      const f = 1 - d;
      blend(x, y, c, peak * f * f);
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

// Draw text with its left edge at x0, baseline at baseY (final px).
function drawTextLeft(text: string, x0: number, baseY: number, capH: number, c: RGB,
                      weight: number = 1.15, lsPx: number = 0, shear: number = 0): void {
  const s = capH / 14;
  const wPx = weight * s;
  let x = x0;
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

// Draw text centered on cx, baseline at baseY (final px).
function drawText(text: string, cx: number, baseY: number, capH: number, c: RGB,
                  weight: number = 1.15, lsPx: number = 0, shear: number = 0): void {
  drawTextLeft(text, cx - textWidth(text, capH, lsPx) / 2, baseY, capH, c, weight, lsPx, shear);
}

// ---------------------------------------------------------------------------
// Deterministic RNG (mulberry32) — the star field is identical every run.
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Cubic bezier sampler + tangent.
function cubic(p0: number[], p1: number[], p2: number[], p3: number[], n = 42): number[][] {
  const pts: number[][] = [];
  for (let k = 0; k <= n; k++) pts.push(cubicAt(p0, p1, p2, p3, k / n));
  return pts;
}
function cubicAt(p0: number[], p1: number[], p2: number[], p3: number[], t: number): number[] {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
}
function cubicTan(p0: number[], p1: number[], p2: number[], p3: number[], t: number): number[] {
  const u = 1 - t;
  const dx = 3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
  const dy = 3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
  const l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

const GOLD: RGB = [216, 180, 90];
const GOLD_HI: RGB = [255, 216, 120];
const GOLD_DIM: RGB = [196, 178, 132];
const IVORY: RGB = [244, 237, 218];
const LINE: RGB = [232, 199, 110];    // staff lines: bright gold
const STEMC: RGB = [240, 214, 150];   // stems / beam / flag
const HEAD: RGB = [243, 199, 94];     // melody note heads
const HEAD_HI: RGB = [255, 230, 158]; // lit inner head

// --- Background: deep navy-black gradient with a soft vignette -----------
{
  const TOP: RGB = [7, 11, 28], BOT: RGB = [3, 5, 15];
  for (let y = 0; y < SH; y++) {
    const fy = y / SS;
    const vt = Math.pow(y / (SH - 1), 1.1);
    for (let x = 0; x < SW; x++) {
      const d = Math.hypot(x / SS - 512, fy - 512) / 724;
      const vig = 1 - 0.28 * d * d;
      const i = (y * SW + x) * 3;
      fb[i]     = (TOP[0] + (BOT[0] - TOP[0]) * vt) * vig;
      fb[i + 1] = (TOP[1] + (BOT[1] - TOP[1]) * vt) * vig;
      fb[i + 2] = (TOP[2] + (BOT[2] - TOP[2]) * vt) * vig;
    }
  }
}

// --- Nebula glow patches ---------------------------------------------------
softDisc(240, 815, 330, [26, 60, 140], 0.20);
softDisc(835, 195, 285, [30, 52, 132], 0.16);
softDisc(560, 570, 370, [15, 33, 96], 0.13);
softDisc(105, 175, 230, [18, 38, 105], 0.10);
softDisc(950, 880, 260, [24, 44, 115], 0.12);

// --- The staff curve (defined early: star placement avoids its band) -----
const SC0 = [46, 642], SC1 = [350, 664], SC2 = [620, 420], SC3 = [978, 298];
const STEP = 16; // px per diatonic step along the staff normal
const staffAt = (t: number, d: number): number[] => {
  const p = cubicAt(SC0, SC1, SC2, SC3, t);
  const tg = cubicTan(SC0, SC1, SC2, SC3, t);
  const off = (d - 6) * STEP;
  return [p[0] + tg[1] * off, p[1] - tg[0] * off]; // normal (ty, -tx) points up
};
const staffCenterY = (x: number): number => {
  let best = 0, bd = Infinity;
  for (let k = 0; k <= 200; k++) {
    const p = cubicAt(SC0, SC1, SC2, SC3, k / 200);
    const dd = Math.abs(p[0] - x);
    if (dd < bd) { bd = dd; best = p[1]; }
  }
  return best;
};

// --- Star field -------------------------------------------------------------
const rand = mulberry32(855);
const STAR_TINTS: RGB[] = [[255, 255, 255], [190, 215, 255], [255, 230, 170], [170, 235, 255]];
for (let i = 0; i < 250; i++) {
  const x = rand() * W, y = rand() * H;
  const r = 0.7 + rand() * 1.3;
  const c = STAR_TINTS[Math.floor(rand() * STAR_TINTS.length)];
  let a = 0.25 + rand() * 0.6;
  if (x < 810 && y < 355) a *= 0.5; // keep the title block calm
  alphaScale = a;
  disc(x, y, r, c);
}
alphaScale = 1;

// Four-point starburst: two thin diamonds + a bright core + a soft halo.
function starburst(cx: number, cy: number, r: number, c: RGB, a: number): void {
  alphaScale = a * 0.22;
  disc(cx, cy, r * 0.55, c);
  alphaScale = a;
  const wdt = r * 0.15;
  fillPoly([[cx, cy - r], [cx + wdt, cy], [cx, cy + r], [cx - wdt, cy]], c);
  fillPoly([[cx - r, cy], [cx, cy - wdt], [cx + r, cy], [cx, cy + wdt]], c);
  alphaScale = Math.min(1, a + 0.25);
  disc(cx, cy, r * 0.16, [255, 255, 255]);
  alphaScale = 1;
}
{
  let placed = 0, guard = 0;
  while (placed < 12 && guard++ < 300) {
    const x = 30 + rand() * (W - 60), y = 30 + rand() * (H - 60);
    if (x < 820 && y < 360) continue;                    // title block
    const cy = staffCenterY(x);
    if (y > cy - 118 && y < cy + 215) continue;          // staff + name band
    if (y > 925) continue;                               // footer
    const c = STAR_TINTS[Math.floor(rand() * STAR_TINTS.length)];
    starburst(x, y, 9 + rand() * 15, c, 0.5 + rand() * 0.4);
    placed++;
  }
}

// --- Ribbons of light --------------------------------------------------------
// Layered translucent bezier strokes: wide faint washes under a bright core.
function ribbon(p0: number[], p1: number[], p2: number[], p3: number[],
                layers: [number, number, RGB][]): void {
  const pts = cubic(p0, p1, p2, p3, 110);
  for (const [w, a, c] of layers) {
    alphaScale = a;
    polyline(pts, w, c);
  }
  alphaScale = 1;
  // Stardust sprinkled along the ribbon's path.
  for (let i = 0; i < 42; i++) {
    const p = cubicAt(p0, p1, p2, p3, rand());
    alphaScale = 0.14 + rand() * 0.3;
    disc(p[0] + (rand() - 0.5) * 46, p[1] + (rand() - 0.5) * 46, 0.9 + rand() * 1.5,
         [210, 228, 255]);
  }
  alphaScale = 1;
}
// Blue ribbon: sweeps from the lower left, rising behind the staff to the
// upper right — routed low through the middle so it stays clear of the
// note-name band hanging under the staff.
ribbon([-60, 850], [250, 1020], [715, 300], [1084, 330], [
  [52, 0.045, [70, 130, 240]],
  [34, 0.06, [80, 150, 255]],
  [18, 0.09, [110, 180, 255]],
  [7, 0.16, [165, 212, 255]],
]);
// Gold ribbon: drifts along the bottom and curls up the right side.
ribbon([-60, 1010], [380, 760], [700, 1084], [1084, 560], [
  [44, 0.04, [200, 150, 60]],
  [26, 0.055, [220, 175, 80]],
  [13, 0.08, [240, 200, 110]],
  [5, 0.14, [255, 226, 150]],
]);

// --- Decorative mini notes (smaller and dimmer than the melody) -------------
function miniNote(x: number, y: number, s: number, a: number): void {
  alphaScale = a;
  ellipse(x, y, 15 * s, 10.5 * s, -18, GOLD);
  seg(x + 13.5 * s, y - 2 * s, x + 13.5 * s, y - 66 * s, 3 * s, GOLD);
  alphaScale = 1;
}
miniNote(648, 88, 0.62, 0.55);
miniNote(752, 58, 0.48, 0.42);
miniNote(520, 96, 0.44, 0.38);
miniNote(185, 872, 0.56, 0.5);
miniNote(300, 918, 0.5, 0.42);
miniNote(770, 898, 0.6, 0.5);
miniNote(892, 782, 0.55, 0.5);

// --- Treble clefs -------------------------------------------------------------
// One elegant clef shape (bezier body + spiral heart), drawn at any
// centre/scale via an affine map of its local coordinates.
function drawClef(cx: number, cy: number, s: number, c: RGB, a: number): void {
  const M = (p: number[]): number[] => [cx + p[0] * s, cy + p[1] * s];
  const body: number[][] = [
    ...cubic([-11, 122], [-53, 94], [-51, 50], [-23, 26], 26),
    ...cubic([-23, 26], [25, -8], [61, -14], [57, -50], 26),
    ...cubic([57, -50], [53, -82], [1, -96], [-29, -78], 26),
    ...cubic([-29, -78], [-61, -60], [-51, -18], [-17, -6], 26),
    ...cubic([-17, -6], [25, 0], [29, -44], [13, -88], 26),
    ...cubic([13, -88], [5, -112], [17, -122], [33, -116], 26),
  ].map(M);
  const spiral: number[][] = [];
  for (let k = 0; k <= 90; k++) {
    const t = k / 90, ang = t * Math.PI * 3.4 + 0.6, r = 58 * (1 - t) + 6;
    spiral.push(M([-7 + Math.cos(ang) * r, 14 + Math.sin(ang) * r * 0.92]));
  }
  alphaScale = a;
  polyline(body, 9 * s, c);
  polyline(spiral, 7 * s, c);
  alphaScale = 1;
}
drawClef(858, 148, 0.62, GOLD, 0.4);   // the larger one, upper right
drawClef(880, 878, 0.4, GOLD, 0.26);   // a smaller echo, lower right

// --- The main staff: five gold lines on the sweeping curve -------------------
for (const d of [2, 4, 6, 8, 10]) {
  const pts: number[][] = [];
  for (let k = 0; k <= 140; k++) pts.push(staffAt(k / 140, d));
  alphaScale = 0.3;
  polyline(pts, 5.5, [198, 158, 68]);   // glow pass
  alphaScale = 1;
  polyline(pts, 2.4, LINE);           // crisp core
}
// Barlines: single at the start, thin + thick at the end (along the normal).
{
  const a = staffAt(0, 2), b = staffAt(0, 10);
  seg(a[0], a[1], b[0], b[1], 3.6, LINE);
  const tg = cubicTan(SC0, SC1, SC2, SC3, 1);
  const a2 = staffAt(1, 2), b2 = staffAt(1, 10);
  seg(a2[0] - tg[0] * 8, a2[1] - tg[1] * 8, b2[0] - tg[0] * 8, b2[1] - tg[1] * 8, 2.4, LINE);
  seg(a2[0], a2[1], b2[0], b2[1], 6.5, LINE);
}

// --- The melody on the curved staff -------------------------------------------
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
const noteT = (i: number): number => 0.06 + i * (0.88 / 7);
const HEAD_RX = 17, HEAD_RY = 12;
const STEM_OFF = 15.5, STEM_LEN = 112;
const stemUp = [true, true, true, true, false, false, false, true];

const heads: number[][] = [];
const tans: number[][] = [];
const nors: number[][] = [];
for (let i = 0; i < NOTES.length; i++) {
  const t = noteT(i);
  heads.push(staffAt(t, NOTES[i].d));
  const tg = cubicTan(SC0, SC1, SC2, SC3, t);
  tans.push(tg);
  nors.push([tg[1], -tg[0]]);
}

// Ledger line through C4 (note 2, d=0 — two steps below the bottom line).
{
  const h = heads[1], tg = tans[1];
  seg(h[0] - tg[0] * 30, h[1] - tg[1] * 30, h[0] + tg[0] * 30, h[1] + tg[1] * 30, 3.4, LINE);
}

// Stems (the beamed pair's stems run to the beam, computed below).
const beamTop: number[][] = [];
for (let i = 0; i < NOTES.length; i++) {
  const h = heads[i], tg = tans[i], n = nors[i];
  if (i < 2) {
    const L = 108 + (NOTES[0].d - NOTES[i].d) * STEP;
    const top = [h[0] + tg[0] * STEM_OFF + n[0] * L, h[1] + tg[1] * STEM_OFF + n[1] * L];
    beamTop.push(top);
    seg(h[0] + tg[0] * STEM_OFF, h[1] + tg[1] * STEM_OFF, top[0], top[1], 3.4, STEMC);
  } else if (stemUp[i]) {
    seg(h[0] + tg[0] * STEM_OFF, h[1] + tg[1] * STEM_OFF,
        h[0] + tg[0] * STEM_OFF + n[0] * STEM_LEN, h[1] + tg[1] * STEM_OFF + n[1] * STEM_LEN,
        3.4, STEMC);
  } else {
    seg(h[0] - tg[0] * STEM_OFF, h[1] - tg[1] * STEM_OFF,
        h[0] - tg[0] * STEM_OFF - n[0] * STEM_LEN, h[1] - tg[1] * STEM_OFF - n[1] * STEM_LEN,
        3.4, STEMC);
  }
}

// Beam joining the eighth pair (notes 1-2), following the curve.
{
  const [t0, t1] = beamTop;
  const n0 = nors[0], n1 = nors[1];
  fillPoly([t0, t1,
            [t1[0] - n1[0] * 13, t1[1] - n1[1] * 13],
            [t0[0] - n0[0] * 13, t0[1] - n0[1] * 13]], STEMC);
}

// Flag on note 6 (D5, flagged eighth, stem down): stamped discs along a
// curve curling from the stem's end back up along the tangent.
{
  const i = 5, h = heads[i], tg = tans[i], n = nors[i];
  const ex = h[0] - tg[0] * STEM_OFF - n[0] * STEM_LEN;
  const ey = h[1] - tg[1] * STEM_OFF - n[1] * STEM_LEN;
  const p0 = [ex, ey];
  const p1 = [ex + tg[0] * 27 + n[0] * 38, ey + tg[1] * 27 + n[1] * 38];
  const p2 = [ex + tg[0] * 12 + n[0] * 70, ey + tg[1] * 12 + n[1] * 70];
  const N = 34;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const mx = (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0];
    const my = (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1];
    disc(mx, my, 5.8 * (1 - t) + 1.4, STEMC);
  }
}

// Note heads: a soft gold halo, the head, a lit inner core, a rim of light.
for (let i = 0; i < NOTES.length; i++) {
  const h = heads[i];
  const ang = (Math.atan2(tans[i][1], tans[i][0]) * 180) / Math.PI - 15;
  alphaScale = 0.1;
  ellipse(h[0], h[1], HEAD_RX + 14, HEAD_RY + 11, ang, [255, 205, 95]);
  alphaScale = 0.16;
  ellipse(h[0], h[1], HEAD_RX + 8, HEAD_RY + 6, ang, [255, 205, 95]);
  alphaScale = 1;
  ellipse(h[0], h[1], HEAD_RX, HEAD_RY, ang, HEAD);
  alphaScale = 0.85;
  ellipse(h[0] - 3, h[1] - 3, HEAD_RX * 0.62, HEAD_RY * 0.6, ang, HEAD_HI);
  alphaScale = 1;
}

// Tiny sparkles tucked beside a few note heads.
starburst(heads[0][0] + 30, heads[0][1] - 34, 11, GOLD_HI, 0.75);
starburst(heads[4][0] - 38, heads[4][1] - 30, 10, [190, 225, 255], 0.7);
starburst(heads[6][0] + 26, heads[6][1] - 32, 12, GOLD_HI, 0.75);

// Note names directly beneath each note (horizontal), with the beat value
// in small gold under each name.
for (let i = 0; i < NOTES.length; i++) {
  const cx = heads[i][0];
  const baseY = cubicAt(SC0, SC1, SC2, SC3, noteT(i))[1] + 162;
  // A soft dark halo behind the words keeps them crisp over the ribbons.
  softDisc(cx, baseY + 2, 58, [2, 4, 10], 0.45);
  drawText(NOTES[i].name, cx, baseY, 38, IVORY, 1.25);
  alphaScale = 0.9;
  drawText(NOTES[i].beats === 0.5 ? "0.5" : "1", cx, baseY + 38, 19, GOLD, 1.15);
  alphaScale = 1;
}

// --- Title block (calm upper-left) --------------------------------------------
const TX = 68;
drawTextLeft("SYMPHONY", TX, 104, 33, GOLD, 1.1, 15);
// "Your Melody": a whisper of cool glow behind the crisp ivory core.
alphaScale = 0.12;
drawTextLeft("Your Melody", TX, 208, 78, [200, 215, 255], 2.6);
alphaScale = 1;
drawTextLeft("Your Melody", TX, 208, 78, IVORY, 1.35);
// "Melody No. 855": the biggest gold element — soft halo, crisp core.
alphaScale = 0.13;
drawTextLeft("Melody No. 855", TX, 316, 57, GOLD_HI, 3.4);
alphaScale = 0.2;
drawTextLeft("Melody No. 855", TX, 316, 57, GOLD_HI, 2.2);
alphaScale = 1;
drawTextLeft("Melody No. 855", TX, 316, 57, GOLD_HI, 1.45);
// A thin gold flourish underline, rising gently like the staff.
{
  const w = textWidth("Melody No. 855", 57, 0);
  const fl = cubic([TX + 2, 338], [TX + w * 0.35, 340], [TX + w * 0.7, 333], [TX + w * 0.94, 328], 40);
  polyline(fl, 2.2, GOLD);
  const e = fl[fl.length - 1];
  fillPoly([[e[0] + 12, e[1] - 5], [e[0] + 17, e[1]], [e[0] + 12, e[1] + 5], [e[0] + 7, e[1]]], GOLD);
}

// --- Footer ---------------------------------------------------------------------
alphaScale = 0.8;
seg(392, 918, 492, 918, 1.6, GOLD_DIM);
seg(532, 918, 632, 918, 1.6, GOLD_DIM);
fillPoly([[512, 911], [519, 918], [512, 925], [505, 918]], GOLD_DIM);
alphaScale = 1;
drawText("Prelude Pass No. 855 · 0xb1Cd…072F · BNB Chain", 512, 964, 20, GOLD_DIM, 1.05);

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
