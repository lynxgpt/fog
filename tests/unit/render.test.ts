import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { type Blocks, blockKey, halve, parseFilename, readTile, WORLD_PX } from "../../src/core/fow.ts";
import { type BlockSource, MAX_ZOOM, NATIVE_ZOOM, renderTile, TILE_OUT } from "../../src/core/render.ts";
import { themes } from "../../src/map/theme.ts";
import { line, tracks } from "../tracks.ts";

const palette = themes.light.palette;

function source(pixels: Iterable<[number, number]>): BlockSource {
  const levels: Blocks[] = [new Map()];
  for (const t of tracks(pixels)) {
    for (const [k, b] of readTile(inflateSync(t.bytes), parseFilename(t.name)!)) levels[0]!.set(k, b);
  }
  while (levels.length <= NATIVE_ZOOM) levels.push(halve(levels.at(-1)!));
  return (level, bx, by) => levels[level]!.get(blockKey(bx, by));
}

const alpha = (px: Uint8ClampedArray, x: number, y: number) => px[(y * TILE_OUT + x) * 4 + 3]!;
const full = Math.round(palette.fogAlpha * 255);

describe("fog tiles", () => {
  it("covers unvisited ground evenly", () => {
    const px = renderTile(() => undefined, 5, 3, 3, palette);
    expect(new Set(new Uint32Array(px.buffer)).size).toBe(1);
    expect(alpha(px, 0, 0)).toBeCloseTo(full, -1);
  });

  it("clears exactly where the track is, at every zoom that shows ground", () => {
    const [x, y] = [1_234_567, 1_580_000];
    const src = source(line([x - 600, y], [x + 600, y], 6));
    for (let z = NATIVE_ZOOM + 1; z <= MAX_ZOOM; z++) {
      const scale = (2 ** z * TILE_OUT) / WORLD_PX;
      const [ox, oy] = [(x + 0.5) * scale, (y + 3) * scale];
      const px = renderTile(src, z, Math.floor(ox / TILE_OUT), Math.floor(oy / TILE_OUT), palette);
      const [i, j] = [Math.floor(ox % TILE_OUT), Math.floor(oy % TILE_OUT)];
      expect(alpha(px, i, j), `zoom ${z}`).toBeLessThan(10);
      const away = j > TILE_OUT / 2 ? j - 12 * scale : j + 12 * scale;
      if (away >= 0 && away < TILE_OUT) expect(alpha(px, i, Math.floor(away)), `zoom ${z}`).toBeGreaterThan(full - 8);
    }
  });

  it("keeps a one-pixel track visible from space", () => {
    const [x, y] = [3_000_100, 1_500_100];
    const src = source([[x, y]]);
    for (let z = 0; z <= NATIVE_ZOOM; z++) {
      const scale = (2 ** z * TILE_OUT) / WORLD_PX;
      const [ox, oy] = [Math.floor(x * scale), Math.floor(y * scale)];
      const px = renderTile(src, z, Math.floor(ox / TILE_OUT), Math.floor(oy / TILE_OUT), palette);
      const at = ((oy % TILE_OUT) * TILE_OUT + (ox % TILE_OUT)) * 4;
      const contrast = Math.abs(px[at]! - palette.fog[0]) + Math.abs(px[at + 3]! - full);
      expect(contrast, `zoom ${z}`).toBeGreaterThan(60);
    }
  });

  it.each([3, 9, 13, 15, 17])("has no seam between neighbours at zoom %i", (z) => {
    const edge = (WORLD_PX / 2 ** z) * Math.floor(2 ** z * 0.3);
    const src = source(line([edge - 900, 1_500_000], [edge + 900, 1_500_400], 3));
    const ty = Math.floor((1_500_200 * 2 ** z) / WORLD_PX);
    const tx = Math.round((edge * 2 ** z) / WORLD_PX);
    const left = renderTile(src, z, tx - 1, ty, palette);
    const right = renderTile(src, z, tx, ty, palette);
    // Crossing the seam must look like any other step from one column to the next.
    const step = (a: Uint8ClampedArray, i: number, b: Uint8ClampedArray, k: number) => {
      let max = 0;
      for (let j = 0; j < TILE_OUT; j++) max = Math.max(max, Math.abs(alpha(a, i, j) - alpha(b, k, j)));
      return max;
    };
    const inside = Math.max(step(left, 509, left, 510), step(left, 510, left, 511), step(right, 0, right, 1), step(right, 1, right, 2));
    expect(step(left, 511, right, 0)).toBeLessThanOrEqual(inside + 40);
    expect(new Set(left).size).toBeGreaterThan(4);
  });

  it.each([9, 13, 16])("carries the glow of a track into the next tile at zoom %i", (z) => {
    const px = WORLD_PX / 2 ** z / TILE_OUT;
    const edge = (WORLD_PX / 2 ** z) * Math.floor(2 ** z * 0.3);
    const x = edge + Math.ceil(px * 6);
    const src = source(line([x, 1_500_000 - Math.ceil(300 * px)], [x, 1_500_000 + Math.ceil(300 * px)], 3));
    const ty = Math.floor((1_500_000 * 2 ** z) / WORLD_PX);
    const j = Math.floor(((1_500_000 * 2 ** z) / WORLD_PX - ty) * TILE_OUT);
    const tx = Math.round((edge * 2 ** z) / WORLD_PX);
    const left = renderTile(src, z, tx - 1, ty, palette);
    const right = renderTile(src, z, tx, ty, palette);
    const colour = (t: Uint8ClampedArray, i: number) => [...t.subarray((j * TILE_OUT + i) * 4, (j * TILE_OUT + i) * 4 + 3)];
    const gap = (a: number[], b: number[]) => Math.max(...a.map((v, k) => Math.abs(v - b[k]!)));
    expect(gap(colour(left, 511), [...palette.fog])).toBeGreaterThan(3);
    expect(gap(colour(left, 511), colour(right, 0))).toBeLessThan(25);
  });

  it("joins up across the date line", () => {
    const src = source([...line([WORLD_PX - 40, 2_000_000], [WORLD_PX - 1, 2_000_000], 4)]);
    const z = NATIVE_ZOOM;
    const j = 2_000_001 % TILE_OUT;
    const px = renderTile(src, z, 0, Math.floor(2_000_001 / TILE_OUT), palette);
    const empty = renderTile(() => undefined, z, 0, 0, palette);
    expect(px[(j * TILE_OUT) * 4]).not.toBe(empty[0]);
  });

  it("draws a busy tile fast enough to pan", () => {
    const pixels: [number, number][] = [];
    for (let k = 0; k < 40; k++) pixels.push(...line([1_000_000, 1_500_000 + k * 12], [1_000_511, 1_500_000 + k * 9]));
    const src = source(pixels);
    const start = performance.now();
    for (let n = 0; n < 10; n++) renderTile(src, 13, Math.floor(1_000_000 / 512), Math.floor(1_500_000 / 512), palette);
    expect((performance.now() - start) / 10).toBeLessThan(120);
  });
});
