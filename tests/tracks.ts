/** Made-up track files in Fog of World's format. No real tracks belong in this repository. */

import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import type { TrackFile } from "../scripts/dropbox.ts";
import { BLOCK_BYTES, BLOCK_PX, countPixels, TILE_BLOCKS, WORLD_PX, WORLD_TILES } from "../src/core/fow.ts";

const TILE_PX = TILE_BLOCKS * BLOCK_PX;

export function filename(x: number, y: number): string {
  const id = String(y * WORLD_TILES + x);
  const pick = (alphabet: string, s: string) => [...s].map((d) => alphabet[Number(d)]).join("");
  return createHash("md5").update(id).digest("hex").slice(0, 4) + pick("olhwjsktri", id) + pick("eizxdwknmo", id.slice(-2));
}

/** Inflated tile holding the given pixels, as [x, y] within the tile. */
export function rawTile(pixels: Iterable<[number, number]>): Uint8Array {
  const blocks = new Map<number, Uint8Array>();
  for (const [px, py] of pixels) {
    const index = Math.floor(py / BLOCK_PX) * TILE_BLOCKS + Math.floor(px / BLOCK_PX);
    let block = blocks.get(index);
    if (!block) blocks.set(index, (block = new Uint8Array(BLOCK_BYTES)));
    block[(py % BLOCK_PX) * 8 + ((px % BLOCK_PX) >> 3)]! |= 128 >> (px & 7);
  }
  const header = TILE_BLOCKS * TILE_BLOCKS * 2;
  const out = new Uint8Array(header + blocks.size * (BLOCK_BYTES + 3));
  let n = 0;
  for (const [index, bitmap] of blocks) {
    const at = header + n * (BLOCK_BYTES + 3);
    n++;
    out[index * 2] = n & 255;
    out[index * 2 + 1] = n >> 8;
    out.set(bitmap, at);
    const check = countPixels(bitmap) * 2 + 1;
    out[at + BLOCK_BYTES + 1] = check >> 8;
    out[at + BLOCK_BYTES + 2] = check & 255;
  }
  return out;
}

/** Track files for a set of world pixels. */
export function tracks(pixels: Iterable<[number, number]>, modified = "2026-01-02T03:04:05Z"): TrackFile[] {
  const byTile = new Map<string, [number, number][]>();
  for (const [x, y] of pixels) {
    const key = `${Math.floor(x / TILE_PX)},${Math.floor(y / TILE_PX)}`;
    if (!byTile.has(key)) byTile.set(key, []);
    byTile.get(key)!.push([x % TILE_PX, y % TILE_PX]);
  }
  return [...byTile].map(([key, list]) => {
    const [x, y] = key.split(",").map(Number) as [number, number];
    return { name: filename(x, y), bytes: new Uint8Array(deflateSync(rawTile(list))), modified };
  });
}

export function lngLatToPixel(lng: number, lat: number): [number, number] {
  const r = (lat * Math.PI) / 180;
  return [
    Math.floor(((lng + 180) / 360) * WORLD_PX),
    Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * WORLD_PX),
  ];
}

/** A line of visited pixels, `wide` pixels thick. */
export function* line(from: [number, number], to: [number, number], wide = 1): Generator<[number, number]> {
  const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]), 1);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(from[0] + ((to[0] - from[0]) * i) / steps);
    const y = Math.round(from[1] + ((to[1] - from[1]) * i) / steps);
    for (let dx = 0; dx < wide; dx++) for (let dy = 0; dy < wide; dy++) yield [x + dx, y + dy];
  }
}
