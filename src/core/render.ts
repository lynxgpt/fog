/** Draws one map tile of fog. Pure: blocks in, pixels out. */

import { BLOCK_PX, WORLD_PX } from "./fow.ts";

export const TILE_OUT = 512;
/** Zoom at which one output pixel is one recorded pixel. */
export const NATIVE_ZOOM = Math.log2(WORLD_PX / TILE_OUT);
export const MAX_ZOOM = NATIVE_ZOOM + 4;

/** Wide enough that the glow of a neighbouring tile's track reaches into this one. */
const PAD = 32;
const SIZE = TILE_OUT + PAD * 2;

export type RGB = readonly [number, number, number];

export interface Palette {
  fog: RGB;
  /** Opacity of unvisited ground. */
  fogAlpha: number;
  accent: RGB;
  /** How strongly the edge of the fog takes the accent colour. */
  glow: number;
  /** Opacity of the thin line along that edge. */
  rim: number;
}

/** Block at a level (0 is full resolution), or undefined if nothing there was visited. */
export type BlockSource = (level: number, bx: number, by: number) => Uint8Array | undefined;

/** Level a zoom draws from. */
export const levelFor = (z: number): number => Math.max(0, NATIVE_ZOOM - z);

const smoothstep = (lo: number, hi: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Cubic B-spline weights, which turn the square pixel grid into round, even lines. */
function spline(t: number): [number, number, number, number] {
  const u = 1 - t;
  return [
    (u * u * u) / 6,
    (3 * t * t * t - 6 * t * t + 4) / 6,
    (3 * u * u * u - 6 * u * u + 4) / 6,
    (t * t * t) / 6,
  ];
}

/** Running-sum box blur, along rows or columns. */
function blur(src: Float32Array, dst: Float32Array, radius: number, step: number, stride: number): void {
  const width = radius * 2 + 1;
  for (let line = 0; line < SIZE; line++) {
    const start = line * stride;
    let sum = 0;
    for (let i = -radius; i <= radius; i++) sum += i < 0 ? 0 : src[start + i * step]!;
    for (let i = 0; i < SIZE; i++) {
      dst[start + i * step] = sum / width;
      const add = i + radius + 1;
      const drop = i - radius;
      if (add < SIZE) sum += src[start + add * step]!;
      if (drop >= 0) sum -= src[start + drop * step]!;
    }
  }
}

/** Visited pixels of one level as 0/1, or null if the window is empty. */
function sample(source: BlockSource, level: number, x0: number, y0: number, n: number): Float32Array | null {
  const world = WORLD_PX / 2 ** level;
  const across = Math.max(1, world / BLOCK_PX);
  const out = new Float32Array(n * n);
  let any = false;
  const firstY = Math.floor(y0 / BLOCK_PX);
  const lastY = Math.floor((y0 + n - 1) / BLOCK_PX);
  const firstX = Math.floor(x0 / BLOCK_PX);
  const lastX = Math.floor((x0 + n - 1) / BLOCK_PX);
  for (let by = Math.max(0, firstY); by <= Math.min(across - 1, lastY); by++) {
    for (let bx = firstX; bx <= lastX; bx++) {
      // The world wraps east to west, but not over the poles.
      const block = source(level, ((bx % across) + across) % across, by);
      if (!block) continue;
      const ox = bx * BLOCK_PX - x0;
      const oy = by * BLOCK_PX - y0;
      for (let row = Math.max(0, -oy); row < Math.min(BLOCK_PX, n - oy); row++) {
        for (let col = Math.max(0, -ox); col < Math.min(BLOCK_PX, n - ox); col++) {
          if (block[row * 8 + (col >> 3)]! & (128 >> (col & 7))) {
            out[(oy + row) * n + ox + col] = 1;
            any = true;
          }
        }
      }
    }
  }
  return any ? out : null;
}

/** How clear each output pixel is, 0 to 1, padding included. */
function clearness(source: BlockSource, z: number, x: number, y: number): Float32Array | null {
  const level = levelFor(z);
  const up = 2 ** Math.max(0, z - NATIVE_ZOOM);
  const left = (x * TILE_OUT - PAD) / up;
  const top = (y * TILE_OUT - PAD) / up;
  const x0 = Math.floor(left) - 2;
  const y0 = Math.floor(top) - 2;
  const n = Math.ceil(SIZE / up) + 5;
  const grid = sample(source, level, x0, y0, n);
  if (!grid) return null;

  const at = new Int32Array(SIZE);
  const weights = new Float32Array(SIZE * 4);
  const axis = (origin: number, base: number) => {
    for (let i = 0; i < SIZE; i++) {
      const pos = origin + (i + 0.5) / up - 0.5 - base;
      const whole = Math.floor(pos);
      at[i] = whole - 1;
      weights.set(spline(pos - whole), i * 4);
    }
  };

  const rows = new Float32Array(SIZE * n);
  axis(left, x0);
  for (let r = 0; r < n; r++) {
    for (let i = 0; i < SIZE; i++) {
      const s = r * n + at[i]!;
      const w = i * 4;
      rows[r * SIZE + i] =
        grid[s]! * weights[w]! +
        grid[s + 1]! * weights[w + 1]! +
        grid[s + 2]! * weights[w + 2]! +
        grid[s + 3]! * weights[w + 3]!;
    }
  }
  const out = new Float32Array(SIZE * SIZE);
  axis(top, y0);
  for (let j = 0; j < SIZE; j++) {
    const s = at[j]! * SIZE;
    const w = j * 4;
    for (let i = 0; i < SIZE; i++) {
      const v =
        rows[s + i]! * weights[w]! +
        rows[s + SIZE + i]! * weights[w + 1]! +
        rows[s + SIZE * 2 + i]! * weights[w + 2]! +
        rows[s + SIZE * 3 + i]! * weights[w + 3]!;
      out[j * SIZE + i] = smoothstep(0.1, 0.42, v);
    }
  }
  return out;
}

/**
 * RGBA pixels for a tile. `detail` is the zoom the viewer sees, which on a
 * sharp screen is one less than the tile's own. Far out, a cleared line is too
 * thin to show the map through, so it is filled with the accent colour instead.
 */
export function renderTile(
  source: BlockSource,
  z: number,
  x: number,
  y: number,
  palette: Palette,
  detail = z,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(TILE_OUT * TILE_OUT * 4);
  const { fog, accent, fogAlpha, glow, rim } = palette;
  const clear = clearness(source, z, x, y);
  if (!clear) {
    for (let i = 0; i < out.length; i += 4) {
      out[i] = fog[0];
      out[i + 1] = fog[1];
      out[i + 2] = fog[2];
      out[i + 3] = fogAlpha * 255;
    }
    return out;
  }

  const halo = new Float32Array(SIZE * SIZE);
  const tmp = new Float32Array(SIZE * SIZE);
  blur(clear, tmp, 7, 1, SIZE);
  blur(tmp, halo, 7, SIZE, 1);
  blur(halo, tmp, 7, 1, SIZE);
  blur(tmp, halo, 7, SIZE, 1);

  const fill = 0.95 * (1 - smoothstep(10, 14, detail));
  for (let j = 0; j < TILE_OUT; j++) {
    for (let i = 0; i < TILE_OUT; i++) {
      const p = (j + PAD) * SIZE + i + PAD;
      const c = clear[p]!;
      const tint = Math.min(1, halo[p]! * 1.6) * glow;
      const fogA = fogAlpha * (1 - c);
      const lineA = Math.max(fill * c, rim * 4 * c * (1 - c)) * (1 - fogA);
      const alpha = fogA + lineA;
      const o = (j * TILE_OUT + i) * 4;
      for (let k = 0; k < 3; k++) {
        const mist = fog[k]! + (accent[k]! - fog[k]!) * tint;
        out[o + k] = alpha > 0 ? (mist * fogA + accent[k]! * lineA) / alpha : accent[k]!;
      }
      out[o + 3] = alpha * 255;
    }
  }
  return out;
}
