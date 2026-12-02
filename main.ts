// Melody in Frame — "Your Melody" presentation image for SYMPHONY Prelude.
//
// V5 — a composite: the entrant's personal eight-note Prelude melody
// (Melody No. 855, Prelude Pass tokenId 855, registered on BNB Chain by
// 0xb1Cdb5ADE4ae7687155A21bEFCc28b850f6E072F) is drawn by this program
// over a painterly starry-night backdrop (assets/melody-bg.png, shipped
// in the repo): golden staves and ribbons of blue light swirl up the
// right side of the frame while the left stays calm for the title block.
// Our own clean five-line staff rises from the lower-left toward the
// swirl, carrying the melody at true diatonic pitch:
//   notes  D5 C4 A4 E4 E5 D5 G5 G4
//   rhythm 0.5, 0.5, 1, 1, 1, 0.5, 1, 1 beats
// (publicly derivable from the wallet address).
//
// Pure Node stdlib: the backdrop PNG is decoded in code (zlib inflate +
// unfiltering), the scene is rasterized on a 3x-supersampled float
// framebuffer, and the result is median-cut quantized to a 256-colour
// palette PNG with Floyd–Steinberg dithering so the photographic
// composite stays well under the size cap. No dependencies, no network,
// fully deterministic — the same bytes come out on every run.

import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// Minimal PNG decoder (8-bit truecolour RGB, non-interlaced — the exact
// format of the shipped backdrop asset). IDAT is inflated with node:zlib;
// scanlines are unfiltered (None/Sub/Up/Average/Paeth).
// ---------------------------------------------------------------------------

function decodePNG(buf: Buffer): { w: number; h: number; rgb: Uint8Array } {
  if (buf.length < 8 || buf[0] !== 0x89 || buf[1] !== 0x50) {
    throw new Error("backdrop: not a PNG");
  }
  let w = 0, h = 0;
  const idats: Buffer[] = [];
  let off = 8;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 2 || data[12] !== 0) {
        throw new Error("backdrop: unsupported PNG format");
      }
    } else if (type === "IDAT") {
      idats.push(Buffer.from(data));
    }
    off += 12 + len;
    if (type === "IEND") break;
  }
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const BPP = 3, RB = w * 3;
  const rgb = new Uint8Array(w * h * 3);
  let prev: Uint8Array | null = null;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (1 + RB)];
    const row = raw.subarray(y * (1 + RB) + 1, (y + 1) * (1 + RB) + 1);
    const out = rgb.subarray(y * RB, (y + 1) * RB);
    for (let i = 0; i < RB; i++) {
      const a = i >= BPP ? out[i - BPP] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= BPP ? prev[i - BPP] : 0;
      let v = row[i];
      if (f === 1) v = (v + a) & 0xff;
      else if (f === 2) v = (v + b) & 0xff;
      else if (f === 3) v = (v + ((a + b) >> 1)) & 0xff;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
      }
      out[i] = v;
    }
    prev = out;
  }
  return { w, h, rgb };
}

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

// Filled rotated ellipse with radial shading: a bright warm core (offset
// toward the light, upper-left) deepening smoothly to a darker rim —
// the painterly replacement for flat gold fills.
function ellipseShade(cx: number, cy: number, rx: number, ry: number, angDeg: number,
                      core: RGB, rim: RGB): void {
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
      if (q > 1.15) continue;
      // Shading radius measured from a centre pulled toward the light.
      const su = u + 0.30, sv = v + 0.34;
      const sq = Math.sqrt(su * su + sv * sv);
      let t = clamp01((sq - 0.12) / 1.08);
      t = t * t * (3 - 2 * t); // smoothstep
      blend(x, y, [
        core[0] + (rim[0] - core[0]) * t,
        core[1] + (rim[1] - core[1]) * t,
        core[2] + (rim[2] - core[2]) * t,
      ], clamp01((1 - q) * minR + 0.5));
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
// Light layer — a low-res ADDITIVE buffer. Glow sources (staff, note
// halos, title bloom, sparkles) are painted into it at 256x256; at
// composite time it is upscaled bilinearly and added over the base. The
// upscale IS the blur, so the drawn light diffuses softly with no hard
// edge over the painterly backdrop.
// ---------------------------------------------------------------------------

const LW = 256, LH = 256;
const lb = new Float32Array(LW * LH * 3);
const LSCALE = LW / W;

function lAdd(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= LW || y >= LH) return;
  const i = (y * LW + x) * 3;
  lb[i] += c[0] * a;
  lb[i + 1] += c[1] * a;
  lb[i + 2] += c[2] * a;
}

// Soft radial light disc (final-image coords), additive, (1-d)^2 falloff.
function lSoftDisc(cx: number, cy: number, r: number, c: RGB, peak: number): void {
  const ccx = cx * LSCALE, ccy = cy * LSCALE, R = Math.max(1, r * LSCALE);
  const x0 = Math.max(0, Math.floor(ccx - R - 1)), x1 = Math.min(LW - 1, Math.ceil(ccx + R + 1));
  const y0 = Math.max(0, Math.floor(ccy - R - 1)), y1 = Math.min(LH - 1, Math.ceil(ccy + R + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - ccx, y - ccy) / R;
      if (d >= 1) continue;
      const f = 1 - d;
      lAdd(x, y, c, peak * f * f);
    }
  }
}

// Soft thick segment (final-image coords), additive, quadratic falloff.
function lSeg(x1: number, y1: number, x2: number, y2: number, w: number,
              c: RGB, strength: number): void {
  const ax = x1 * LSCALE, ay = y1 * LSCALE, bx = x2 * LSCALE, by = y2 * LSCALE;
  const R = Math.max(0.75, (w / 2) * LSCALE);
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - R - 1)), x1b = Math.min(LW - 1, Math.ceil(Math.max(ax, bx) + R + 1));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by) - R - 1)), y1b = Math.min(LH - 1, Math.ceil(Math.max(ay, by) + R + 1));
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  for (let y = y0; y <= y1b; y++) {
    for (let x = x0; x <= x1b; x++) {
      let t = len2 === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) / R;
      if (d >= 1) continue;
      const f = 1 - d;
      lAdd(x, y, c, strength * f * f);
    }
  }
}

function lPolyline(pts: number[][], w: number, c: RGB, strength: number): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    lSeg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c, strength);
  }
}

// Bilinear sample of the light layer at final-image coords.
function sampleLight(x: number, y: number): RGB {
  const fx = x * LSCALE - 0.5, fy = y * LSCALE - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const at = (xx: number, yy: number, k: number): number =>
    lb[(Math.min(LH - 1, Math.max(0, yy)) * LW + Math.min(LW - 1, Math.max(0, xx))) * 3 + k];
  const out: RGB = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    out[k] = at(x0, y0, k) * (1 - tx) * (1 - ty) + at(x0 + 1, y0, k) * tx * (1 - ty) +
             at(x0, y0 + 1, k) * (1 - tx) * ty + at(x0 + 1, y0 + 1, k) * tx * ty;
  }
  return out;
}

// Polyline whose stroke width tapers linearly from w0 to w1.
function taperedPolyline(pts: number[][], w0: number, w1: number, c: RGB): void {
  const n = pts.length - 1;
  for (let i = 0; i < n; i++) {
    seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w0 + (w1 - w0) * (i / n), c);
  }
}

function shifted(pts: number[][], dy: number): number[][] {
  return pts.map((p) => [p[0], p[1] + dy]);
}

// Four-point starburst: two thin diamonds + a bright core + a soft halo.
function starburst(cx: number, cy: number, r: number, c: RGB, a: number): void {
  lSoftDisc(cx, cy, r * 2.4, c, 0.30 * a); // diffused halo in the light layer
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

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

const GOLD: RGB = [216, 180, 90];
const GOLD_HI: RGB = [255, 216, 120];
const GOLD_DIM: RGB = [196, 178, 132];
const IVORY: RGB = [244, 237, 218];
const LINE: RGB = [232, 199, 110];    // staff lines: bright gold
const STEMC: RGB = [240, 214, 150];   // stems / beam / flag
const HEAD_HI: RGB = [255, 230, 158]; // lit inner head
const INK: RGB = [2, 4, 10];          // near-black for washes and halos

// --- Backdrop: seed the framebuffer from the shipped painterly art ------
// The asset is resolved relative to main.ts (never the cwd), decoded in
// code, and blitted nearest-sampled into the supersampled framebuffer.
{
  const here = path.dirname(fileURLToPath(import.meta.url));
  const bg = decodePNG(fs.readFileSync(path.join(here, "assets", "melody-bg.png")));
  for (let y = 0; y < H; y++) {
    const sy = Math.min(bg.h - 1, Math.floor((y * bg.h) / H));
    for (let x = 0; x < W; x++) {
      const sx = Math.min(bg.w - 1, Math.floor((x * bg.w) / W));
      const si = (sy * bg.w + sx) * 3;
      const r = bg.rgb[si], g = bg.rgb[si + 1], b = bg.rgb[si + 2];
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const i = ((y * SS + dy) * SW + (x * SS + dx)) * 3;
          fb[i] = r; fb[i + 1] = g; fb[i + 2] = b;
        }
      }
    }
  }
}

// --- Feathered dark wash over the title zone ------------------------------
// Overlapping soft near-black stamps calm the art's upper staff lines so
// the title type stays crisp; the (1-d)^2 falloff feathers every edge.
softDisc(185, 108, 175, INK, 0.34);
softDisc(205, 212, 190, INK, 0.34);
softDisc(225, 305, 200, INK, 0.36);
softDisc(430, 205, 155, INK, 0.20);
softDisc(455, 300, 150, INK, 0.20);
softDisc(520, 298, 125, INK, 0.30);
softDisc(592, 288, 95, INK, 0.28);

// --- The staff curve -------------------------------------------------------
// One gentle rising cubic: flat in the calm lower-left, climbing toward
// the lower-left edge of the backdrop's swirl.
const SC0 = [52, 742], SC1 = [250, 742], SC2 = [450, 648], SC3 = [660, 566];
const STEP = 15; // px per diatonic step along the staff normal
const staffAt = (t: number, d: number): number[] => {
  const p = cubicAt(SC0, SC1, SC2, SC3, t);
  const tg = cubicTan(SC0, SC1, SC2, SC3, t);
  const off = (d - 6) * STEP;
  return [p[0] + tg[1] * off, p[1] - tg[0] * off]; // normal (ty, -tx) points up
};

// --- Calm band under the staff ----------------------------------------------
// A thick, faint dark stroke along the staff's centre line so the gold
// lines and the names below sit on a quiet ribbon of shadow.
{
  const pts: number[][] = [];
  for (let k = 0; k <= 48; k++) pts.push(staffAt(k / 48, 6));
  alphaScale = 0.16;
  polyline(pts, 170, INK);
  alphaScale = 1;
}

// --- The main staff: five gold lines on the rising curve --------------------
for (const d of [2, 4, 6, 8, 10]) {
  const pts: number[][] = [];
  for (let k = 0; k <= 140; k++) pts.push(staffAt(k / 140, d));
  lPolyline(pts, 30, [255, 196, 92], 0.11);  // bloom into the light layer
  // Shaded, tapering core: a deeper pass low, a bright pass high, and a
  // thin hot centre — a lit wire of gold rather than a flat stripe.
  taperedPolyline(shifted(pts, 1.2), 3.4, 2.6, [172, 130, 52]);
  taperedPolyline(shifted(pts, -0.7), 2.6, 2.0, LINE);
  taperedPolyline(pts, 1.1, 0.9, [255, 226, 150]);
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
// Note positions: the t values are solved so the heads land at even x
// intervals — the cubic's x accelerates along its length, so even t
// steps would bunch the left-hand notes (and their names) together.
const noteT = (i: number): number => {
  const target = 100 + i * 78;
  let lo = 0, hi = 1;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (cubicAt(SC0, SC1, SC2, SC3, mid)[0] < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
};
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

// Note heads: a bloom halo in the light layer, a soft drop shadow, then
// the head itself shaded radially — bright warm core to a deep gold rim —
// with a tiny specular kiss. Painterly forms, not flat gold discs.
for (let i = 0; i < NOTES.length; i++) {
  const h = heads[i];
  const ang = (Math.atan2(tans[i][1], tans[i][0]) * 180) / Math.PI - 15;
  lSoftDisc(h[0], h[1], 48, [255, 190, 80], 0.50);
  alphaScale = 0.30;
  ellipse(h[0] + 5, h[1] + 7, HEAD_RX, HEAD_RY, ang, [0, 0, 0]);
  alphaScale = 1;
  ellipseShade(h[0], h[1], HEAD_RX, HEAD_RY, ang, HEAD_HI, [198, 130, 34]);
  alphaScale = 0.75;
  disc(h[0] - 5, h[1] - 5, 3.1, [255, 246, 214]);
  alphaScale = 1;
}

// Tiny sparkles tucked beside a few note heads.
starburst(heads[0][0] + 30, heads[0][1] - 34, 11, GOLD_HI, 0.75);
starburst(heads[4][0] - 38, heads[4][1] - 30, 10, [190, 225, 255], 0.7);
starburst(heads[6][0] + 26, heads[6][1] - 32, 12, GOLD_HI, 0.75);

// Note names directly beneath each note (horizontal), with the beat value
// in small gold under each name. Centres are de-collided left-to-right so
// neighbouring names can never touch, however the curve spaces the heads.
const nameCX: number[] = [];
for (let i = 0; i < NOTES.length; i++) {
  let cx = heads[i][0];
  if (i > 0) {
    const wPrev = textWidth(NOTES[i - 1].name, 38, 0);
    const wCur = textWidth(NOTES[i].name, 38, 0);
    cx = Math.max(cx, nameCX[i - 1] + (wPrev + wCur) / 2 + 10);
  }
  nameCX.push(cx);
}
for (let i = 0; i < NOTES.length; i++) {
  const cx = nameCX[i];
  const baseY = cubicAt(SC0, SC1, SC2, SC3, noteT(i))[1] + 162;
  // A soft dark halo behind the words keeps them crisp over the art.
  softDisc(cx, baseY + 2, 58, INK, 0.45);
  drawText(NOTES[i].name, cx, baseY, 38, IVORY, 1.25);
  alphaScale = 0.9;
  drawText(NOTES[i].beats === 0.5 ? "0.5" : "1", cx, baseY + 38, 19, GOLD, 1.15);
  alphaScale = 1;
}

// --- Title block (calm upper-left, over the feathered wash) ------------------
const TX = 64;
// Bloom behind the title block lives in the light layer — the letter
// cores drawn below stay perfectly crisp.
lSoftDisc(TX + 215, 185, 205, [150, 175, 255], 0.09);
lSoftDisc(TX + 195, 292, 195, [255, 196, 92], 0.20);
lSoftDisc(TX + 195, 292, 95, [255, 205, 100], 0.22);
drawTextLeft("SYMPHONY", TX, 118, 30, GOLD, 1.1, 13);
// "Your Melody": a whisper of cool glow behind the crisp ivory core.
alphaScale = 0.12;
drawTextLeft("Your Melody", TX, 222, 60, [200, 215, 255], 2.6);
alphaScale = 1;
drawTextLeft("Your Melody", TX, 222, 60, IVORY, 1.35);
// "Melody No. 855": the biggest gold element — soft halo, crisp core.
alphaScale = 0.13;
drawTextLeft("Melody No. 855", TX, 318, 47, GOLD_HI, 3.4);
alphaScale = 0.2;
drawTextLeft("Melody No. 855", TX, 318, 47, GOLD_HI, 2.2);
alphaScale = 1;
drawTextLeft("Melody No. 855", TX, 318, 47, GOLD_HI, 1.45);
// A thin gold flourish underline, rising gently like the staff.
{
  const w = textWidth("Melody No. 855", 47, 0);
  const fl = cubic([TX + 2, 340], [TX + w * 0.35, 342], [TX + w * 0.7, 335], [TX + w * 0.94, 330], 40);
  polyline(fl, 2.2, GOLD);
  const e = fl[fl.length - 1];
  fillPoly([[e[0] + 12, e[1] - 5], [e[0] + 17, e[1]], [e[0] + 12, e[1] + 5], [e[0] + 7, e[1]]], GOLD);
}

// --- Footer ---------------------------------------------------------------------
// A feathered dark band behind the bottom text zone (the art's own
// golden staff sweeps the bottom edge), then a small diamond divider
// and the credit line.
for (const [fy, pk] of [[918, 0.30], [940, 0.42], [962, 0.42]] as const) {
  for (let hx = 110; hx <= 790; hx += 55) softDisc(hx, fy, 62, INK, pk);
}
alphaScale = 0.8;
seg(392, 926, 492, 926, 1.6, GOLD_DIM);
seg(532, 926, 632, 926, 1.6, GOLD_DIM);
fillPoly([[512, 919], [519, 926], [512, 933], [505, 926]], GOLD_DIM);
alphaScale = 1;
drawText("Prelude Pass No. 855 · 0xb1Cd…072F · BNB Chain", 512, 966, 20, GOLD_DIM, 1.05);

// ---------------------------------------------------------------------------
// Downscale 3x3 and composite the additive light layer
// ---------------------------------------------------------------------------

const img = Buffer.alloc(H * W * 3);
for (let y = 0; y < H; y++) {
  const rowOff = y * W * 3;
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * SW + (x * SS + dx)) * 3;
        r += fb[i]; g += fb[i + 1]; b += fb[i + 2];
      }
    }
    r /= SS * SS; g /= SS * SS; b /= SS * SS;
    // Additive bloom: the upscaled light layer pours soft, diffused
    // light over the base — no hard glow edges anywhere.
    const li = sampleLight(x, y);
    r += li[0] * 0.85; g += li[1] * 0.85; b += li[2] * 0.85;
    // Gentle final vignette.
    const d = Math.hypot(x - 512, y - 512) / 724;
    const vig = 1 - 0.10 * d * d;
    r *= vig; g *= vig; b *= vig;
    const o = rowOff + x * 3;
    img[o] = Math.min(255, Math.max(0, Math.round(r)));
    img[o + 1] = Math.min(255, Math.max(0, Math.round(g)));
    img[o + 2] = Math.min(255, Math.max(0, Math.round(b)));
  }
}

// ---------------------------------------------------------------------------
// Median-cut quantization to a <=256-colour palette + Floyd–Steinberg
// dithering. The photographic composite would overflow the size cap as a
// truecolour PNG; as a palette PNG it lands far under it. Everything is
// deterministic: fixed histogram bins, fixed tie-breaking, fixed scan.
// ---------------------------------------------------------------------------

const hist = new Uint32Array(32768);
for (let i = 0; i < W * H; i++) {
  const r = img[i * 3] >> 3, g = img[i * 3 + 1] >> 3, b = img[i * 3 + 2] >> 3;
  hist[(r << 10) | (g << 5) | b]++;
}

interface QBox { bins: number[]; count: number }
function boxRange(bins: number[]): number[] {
  let rmin = 31, gmin = 31, bmin = 31, rmax = 0, gmax = 0, bmax = 0;
  for (const bi of bins) {
    const r = (bi >> 10) & 31, g = (bi >> 5) & 31, b = bi & 31;
    if (r < rmin) rmin = r; if (r > rmax) rmax = r;
    if (g < gmin) gmin = g; if (g > gmax) gmax = g;
    if (b < bmin) bmin = b; if (b > bmax) bmax = b;
  }
  return [rmax - rmin, gmax - gmin, bmax - bmin];
}

const palette: number[][] = (() => {
  const all: number[] = [];
  let total = 0;
  for (let i = 0; i < 32768; i++) if (hist[i] > 0) { all.push(i); total += hist[i]; }
  const boxes: QBox[] = [{ bins: all, count: total }];
  while (boxes.length < 256) {
    let bi = -1, bRange = -1, bCount = -1;
    const ranges = boxes.map((b) => boxRange(b.bins));
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].bins.length < 2) continue;
      const rg = Math.max(ranges[i][0], ranges[i][1], ranges[i][2]);
      if (rg === 0) continue;
      if (rg > bRange || (rg === bRange && boxes[i].count > bCount)) {
        bi = i; bRange = rg; bCount = boxes[i].count;
      }
    }
    if (bi < 0) break;
    const box = boxes[bi];
    const rg = ranges[bi];
    let ch = 0;
    if (rg[1] > rg[ch]) ch = 1;
    if (rg[2] > rg[ch]) ch = 2;
    const shift = ch === 0 ? 10 : ch === 1 ? 5 : 0;
    const sorted = [...box.bins].sort((a, b) => ((a >> shift) & 31) - ((b >> shift) & 31));
    let acc = 0;
    const half = box.count / 2;
    let cut = 0;
    for (let i = 0; i < sorted.length; i++) {
      acc += hist[sorted[i]];
      if (acc >= half) { cut = i; break; }
    }
    if (cut >= sorted.length - 1) cut = sorted.length - 2;
    const left = sorted.slice(0, cut + 1);
    const right = sorted.slice(cut + 1);
    const lc = left.reduce((s, x) => s + hist[x], 0);
    boxes.splice(bi, 1, { bins: left, count: lc }, { bins: right, count: box.count - lc });
  }
  return boxes.map((b) => {
    let r = 0, g = 0, bl = 0;
    for (const bi of b.bins) {
      const c = hist[bi];
      r += (((bi >> 10) & 31) * 8 + 4) * c;
      g += (((bi >> 5) & 31) * 8 + 4) * c;
      bl += ((bi & 31) * 8 + 4) * c;
    }
    return [Math.round(r / b.count), Math.round(g / b.count), Math.round(bl / b.count)];
  });
})();

// Nearest-palette LUT over the 15-bit colour space (luminance-weighted).
const lut = new Uint8Array(32768);
for (let i = 0; i < 32768; i++) {
  const r = ((i >> 10) & 31) * 8 + 4, g = ((i >> 5) & 31) * 8 + 4, b = (i & 31) * 8 + 4;
  let best = 0, bd = Infinity;
  for (let p = 0; p < palette.length; p++) {
    const dr = r - palette[p][0], dg = g - palette[p][1], db = b - palette[p][2];
    const d = dr * dr * 3 + dg * dg * 6 + db * db;
    if (d < bd) { bd = d; best = p; }
  }
  lut[i] = best;
}

// Floyd–Steinberg dithering onto the palette.
const pidx = Buffer.alloc(W * H);
{
  const errC = new Float32Array((W + 2) * 3);
  const errN = new Float32Array((W + 2) * 3);
  for (let y = 0; y < H; y++) {
    errN.fill(0);
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 3, ei = (x + 1) * 3;
      let vr = img[o] + errC[ei];
      let vg = img[o + 1] + errC[ei + 1];
      let vb = img[o + 2] + errC[ei + 2];
      vr = vr < 0 ? 0 : vr > 255 ? 255 : vr;
      vg = vg < 0 ? 0 : vg > 255 ? 255 : vg;
      vb = vb < 0 ? 0 : vb > 255 ? 255 : vb;
      const bin = (((vr >> 3) & 31) << 10) | (((vg >> 3) & 31) << 5) | ((vb >> 3) & 31);
      const p = lut[bin];
      pidx[y * W + x] = p;
      const er = vr - palette[p][0], eg = vg - palette[p][1], eb = vb - palette[p][2];
      errC[ei + 3] += (er * 7) / 16; errC[ei + 4] += (eg * 7) / 16; errC[ei + 5] += (eb * 7) / 16;
      errN[ei - 3] += (er * 3) / 16; errN[ei - 2] += (eg * 3) / 16; errN[ei - 1] += (eb * 3) / 16;
      errN[ei] += (er * 5) / 16; errN[ei + 1] += (eg * 5) / 16; errN[ei + 2] += (eb * 5) / 16;
      errN[ei + 3] += er / 16; errN[ei + 4] += eg / 16; errN[ei + 5] += eb / 16;
    }
    errC.set(errN);
  }
}

// ---------------------------------------------------------------------------
// Palette PNG encoding (colour type 3) with per-row adaptive filtering
// (Sub/Up/Average/Paeth scored by absolute signed residuals), zlib level 9.
// ---------------------------------------------------------------------------

const raw = Buffer.alloc(H * (1 + W));
{
  const BPP = 1, RB = W;
  const cand = Buffer.alloc(RB);
  for (let y = 0; y < H; y++) {
    const row = pidx.subarray(y * RB, (y + 1) * RB);
    const prev = y > 0 ? pidx.subarray((y - 1) * RB, y * RB) : null;
    let bestType = 0, bestScore = Infinity, bestBuf: Buffer | null = null;
    for (let type = 1; type <= 4; type++) {
      let score = 0;
      for (let i = 0; i < RB; i++) {
        const a = i >= BPP ? row[i - BPP] : 0;
        const b = prev ? prev[i] : 0;
        const c = prev && i >= BPP ? prev[i - BPP] : 0;
        let pred = 0;
        if (type === 1) pred = a;
        else if (type === 2) pred = b;
        else if (type === 3) pred = (a + b) >> 1;
        else {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        const v = (row[i] - pred) & 0xff;
        cand[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score; bestType = type;
        bestBuf = Buffer.from(cand);
      }
    }
    const o = y * (1 + RB);
    raw[o] = bestType;
    bestBuf!.copy(raw, o + 1);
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
ihdr[9] = 3;  // colour type: indexed (palette)
ihdr[10] = 0; // compression
ihdr[11] = 0; // filter
ihdr[12] = 0; // interlace

const plte = Buffer.alloc(palette.length * 3);
for (let i = 0; i < palette.length; i++) {
  plte[i * 3] = palette[i][0];
  plte[i * 3 + 1] = palette[i][1];
  plte[i * 3 + 2] = palette[i][2];
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("PLTE", plte),
  chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const outDir = process.env.MAKEFUN_OUTPUT_DIR ??
  path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, "entry.png");
fs.writeFileSync(outPath, png);
console.log(`wrote ${outPath} (${png.length} bytes)`);
