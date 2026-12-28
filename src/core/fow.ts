/**
 * Fog of World's sync format.
 *
 * The world is a Web Mercator square, 512 x 512 tiles. Each tile is one zlib
 * file holding up to 128 x 128 blocks, each block a 64 x 64 one-bit grid. That
 * makes the whole world 2^22 pixels wide.
 *
 * Format worked out by https://github.com/CaviarChen/Fog-of-World-Data-Parser
 */

export const TILE_BLOCKS = 128;
export const BLOCK_PX = 64;
export const BLOCK_BYTES = 512;
export const WORLD_TILES = 512;
export const WORLD_PX = WORLD_TILES * TILE_BLOCKS * BLOCK_PX;

const HEADER_BYTES = TILE_BLOCKS * TILE_BLOCKS * 2;
const BLOCK_STRIDE = BLOCK_BYTES + 3;
const DIGITS = "olhwjsktri";
const SUFFIX = "eizxdwknmo";
const FILENAME = /^[0-9a-f]{4}([olhwjsktri]{1,6})([eizxdwknmo]{2})$/;

export interface TileId {
  x: number;
  y: number;
}

/** Blocks of one zoom level, keyed by {@link blockKey}. */
export type Blocks = Map<number, Uint8Array>;

export const blockKey = (bx: number, by: number): number => by * 65536 + bx;

/** Tile position from a sync file name, or null if it is not a sync file. */
export function parseFilename(name: string): TileId | null {
  const match = FILENAME.exec(name);
  if (!match) return null;
  const digits = [...match[1]!].map((c) => DIGITS.indexOf(c)).join("");
  const id = Number(digits);
  if (String(id) !== digits || id >= WORLD_TILES * WORLD_TILES) return null;
  const suffix = [...digits.slice(-2)].map((d) => SUFFIX[Number(d)]).join("");
  if (suffix !== match[2]) return null;
  return { x: id % WORLD_TILES, y: Math.floor(id / WORLD_TILES) };
}

const BITS = Uint8Array.from({ length: 256 }, (_, i) => {
  let n = 0;
  for (let v = i; v; v >>= 1) n += v & 1;
  return n;
});

export function countPixels(bitmap: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < bitmap.length; i++) n += BITS[bitmap[i]!]!;
  return n;
}

/**
 * Blocks of an inflated tile. Every block carries its own pixel count, and a
 * tile where any count disagrees is rejected whole.
 */
export function readTile(raw: Uint8Array, tile: TileId): Blocks {
  if (raw.length < HEADER_BYTES || (raw.length - HEADER_BYTES) % BLOCK_STRIDE !== 0) {
    throw new Error(`Tile ${tile.x},${tile.y}: unexpected size ${raw.length}`);
  }
  const blocks: Blocks = new Map();
  for (let i = 0; i < TILE_BLOCKS * TILE_BLOCKS; i++) {
    const index = raw[i * 2]! | (raw[i * 2 + 1]! << 8);
    if (index === 0) continue;
    const start = HEADER_BYTES + (index - 1) * BLOCK_STRIDE;
    if (start + BLOCK_STRIDE > raw.length) {
      throw new Error(`Tile ${tile.x},${tile.y}: block ${i} is out of range`);
    }
    const bitmap = raw.subarray(start, start + BLOCK_BYTES);
    const check = ((raw[start + 513]! << 8) | raw[start + 514]!) & 0x3fff;
    if (check !== countPixels(bitmap) * 2 + 1) {
      throw new Error(`Tile ${tile.x},${tile.y}: block ${i} fails its checksum`);
    }
    const bx = tile.x * TILE_BLOCKS + (i % TILE_BLOCKS);
    const by = tile.y * TILE_BLOCKS + Math.floor(i / TILE_BLOCKS);
    blocks.set(blockKey(bx, by), bitmap);
  }
  return blocks;
}

/** Byte of 8 pixels to 4, a pair being visited if either pixel is. */
const HALVE = Uint8Array.from({ length: 256 }, (_, i) => {
  let out = 0;
  for (let p = 0; p < 4; p++) if (i & (3 << (p * 2))) out |= 1 << p;
  return out;
});

/** Half resolution. A pixel is visited if any of its four was, so thin tracks survive. */
export function halve(blocks: Blocks): Blocks {
  const out: Blocks = new Map();
  for (const [key, src] of blocks) {
    const bx = key % 65536;
    const by = Math.floor(key / 65536);
    const parent = blockKey(bx >> 1, by >> 1);
    let dst = out.get(parent);
    if (!dst) out.set(parent, (dst = new Uint8Array(BLOCK_BYTES)));
    const left = (bx & 1) * 4;
    const top = (by & 1) * 32;
    for (let row = 0; row < 32; row++) {
      for (let col = 0; col < 4; col++) {
        const a = row * 16 + col * 2;
        const hi = HALVE[src[a]! | src[a + 8]!]!;
        const lo = HALVE[src[a + 1]! | src[a + 9]!]!;
        dst[(top + row) * 8 + left + col]! |= (hi << 4) | lo;
      }
    }
  }
  return out;
}

const EARTH_M = 40_075_016.686;

/** Longitude and latitude of a point given in world pixels. */
export function pixelToLngLat(px: number, py: number): [number, number] {
  const lng = (px / WORLD_PX) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / WORLD_PX))) * 180) / Math.PI;
  return [lng, lat];
}

/** Ground area of full-resolution blocks, in km². */
export function areaKm2(blocks: Blocks): number {
  let sum = 0;
  for (const [key, bitmap] of blocks) {
    const by = Math.floor(key / 65536);
    const lat = pixelToLngLat(0, (by + 0.5) * BLOCK_PX)[1];
    const side = (EARTH_M / WORLD_PX) * Math.cos((lat * Math.PI) / 180);
    sum += countPixels(bitmap) * side * side;
  }
  return sum / 1e6;
}
