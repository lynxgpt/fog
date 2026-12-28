/** Turns track files into the files the page loads. */

import { createHash } from "node:crypto";
import { deflateSync, inflateSync } from "node:zlib";
import {
  areaKm2,
  type Blocks,
  BLOCK_PX,
  countPixels,
  halve,
  parseFilename,
  pixelToLngLat,
  readTile,
} from "../src/core/fow.ts";
import type { Manifest } from "../src/core/manifest.ts";
import { OVERVIEW_LEVEL, packOverview } from "../src/core/overview.ts";
import type { TrackFile } from "./dropbox.ts";

export interface Cache {
  manifest: Manifest;
  files: Map<string, Uint8Array>;
  skipped: string[];
}

/** More than this share of unreadable files means something is wrong, not one bad file. */
const MAX_BAD = 0.01;

export function buildCache(tracks: TrackFile[]): Cache {
  const files = new Map<string, Uint8Array>();
  const skipped: string[] = [];
  const overview: Blocks = new Map();
  const tiles: string[] = [];
  const digest = createHash("sha256");
  let area = 0;
  let updated = "";
  let best = { pixels: 0, home: [0, 0] as [number, number] };
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];

  for (const track of [...tracks].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const tile = parseFilename(track.name);
    if (!tile) {
      skipped.push(`${track.name}: not a track file`);
      continue;
    }
    let blocks: Blocks;
    try {
      blocks = readTile(inflateSync(track.bytes), tile);
    } catch (error) {
      skipped.push(`${track.name}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (blocks.size === 0) continue;

    const id = `${tile.x}-${tile.y}`;
    tiles.push(id);
    files.set(`tiles/${id}.bin`, track.bytes);
    digest.update(track.name).update(track.bytes);
    if (track.modified > updated) updated = track.modified;
    area += areaKm2(blocks);

    let pixels = 0;
    let sx = 0;
    let sy = 0;
    for (const [key, bitmap] of blocks) {
      const bx = key % 65536;
      const by = Math.floor(key / 65536);
      const n = countPixels(bitmap);
      pixels += n;
      sx += n * (bx + 0.5);
      sy += n * (by + 0.5);
      west = Math.min(west, bx);
      east = Math.max(east, bx + 1);
      north = Math.min(north, by);
      south = Math.max(south, by + 1);
    }
    if (pixels > best.pixels) {
      best = { pixels, home: pixelToLngLat((sx / pixels) * BLOCK_PX, (sy / pixels) * BLOCK_PX) };
    }

    let small = blocks;
    for (let level = 0; level < OVERVIEW_LEVEL; level++) small = halve(small);
    for (const [key, bitmap] of small) overview.set(key, bitmap);
  }

  if (tiles.length === 0) throw new Error("No tracks found, so there is nothing to draw");
  if (skipped.length > tracks.length * MAX_BAD + 1) {
    throw new Error(`${skipped.length} of ${tracks.length} files could not be read:\n${skipped.join("\n")}`);
  }

  files.set("overview.bin", deflateSync(packOverview(overview), { level: 9 }));
  const [w, n] = pixelToLngLat(west * BLOCK_PX, north * BLOCK_PX);
  const [e, s] = pixelToLngLat(east * BLOCK_PX, south * BLOCK_PX);
  return {
    files,
    skipped,
    manifest: {
      version: 1,
      fingerprint: digest.digest("hex").slice(0, 16),
      updated,
      areaKm2: area,
      home: best.home,
      bounds: [w, s, e, n],
      tiles,
    },
  };
}
