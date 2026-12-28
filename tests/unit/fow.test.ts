import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  areaKm2, type Blocks, blockKey, countPixels, halve, parseFilename, pixelToLngLat, readTile, WORLD_PX,
} from "../../src/core/fow.ts";
import { packOverview, unpackOverview } from "../../src/core/overview.ts";
import { filename, lngLatToPixel, rawTile, tracks } from "../tracks.ts";

const total = (blocks: Blocks) => [...blocks.values()].reduce((n, b) => n + countPixels(b), 0);

describe("file names", () => {
  it("round-trips tiles across the map", () => {
    for (const [x, y] of [[301, 384], [0, 1], [511, 511], [150, 192], [10, 0]] as const) {
      expect(parseFilename(filename(x, y))).toEqual({ x, y });
    }
  });

  it.each([
    "manifest.json", "", ".DS_Store", "4269rikrlm", "4269rikrlmi (conflicted copy)", "4269rikrlee", "zzzzrikrlmi", "4269rrrrrroo",
  ])("rejects %j", (name) => expect(parseFilename(name)).toBeNull());
});

describe("tiles", () => {
  it("puts each pixel in the right block and bit", () => {
    const blocks = readTile(rawTile([[0, 0], [65, 130], [8191, 8191]]), { x: 2, y: 3 });
    expect([...blocks.keys()].sort((a, b) => a - b)).toEqual([blockKey(256, 384), blockKey(257, 386), blockKey(383, 511)]);
    expect(blocks.get(blockKey(256, 384))![0]).toBe(0b1000_0000);
    expect(blocks.get(blockKey(257, 386))![2 * 8]).toBe(0b0100_0000);
    expect(blocks.get(blockKey(383, 511))![511]).toBe(0b0000_0001);
  });

  it("rejects damage", () => {
    const flipped = rawTile([[5, 5]]);
    flipped[32768 + 100] = 255;
    expect(() => readTile(flipped, { x: 0, y: 0 })).toThrow(/checksum/);
    expect(() => readTile(rawTile([[5, 5]]).subarray(0, -1), { x: 0, y: 0 })).toThrow(/size/);
    expect(() => readTile(new Uint8Array(10), { x: 0, y: 0 })).toThrow(/size/);
    const pointer = rawTile([[5, 5]]);
    pointer[2] = 9;
    expect(() => readTile(pointer, { x: 0, y: 0 })).toThrow(/range/);
  });
});

describe("half resolution", () => {
  it("keeps every track, at the right place", () => {
    let seed = 1;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const pixels = Array.from({ length: 3000 }, () => [random(8192), random(8192)] as [number, number]);
    let blocks = readTile(rawTile(pixels), { x: 0, y: 0 });
    for (let level = 1; level <= 6; level++) {
      blocks = halve(blocks);
      const expected = new Set(pixels.map(([x, y]) => `${x >> level},${y >> level}`));
      const actual = new Set<string>();
      for (const [key, bitmap] of blocks) {
        for (let i = 0; i < 4096; i++) {
          if (bitmap[i >> 3]! & (128 >> (i & 7))) {
            actual.add(`${(key % 65536) * 64 + (i % 64)},${Math.floor(key / 65536) * 64 + (i >> 6)}`);
          }
        }
      }
      expect(actual).toEqual(expected);
    }
  });
});

describe("geography", () => {
  it("maps pixels to coordinates and back", () => {
    for (const [lng, lat] of [[-74, 40.74], [0, 0], [139.7, 35.7], [-21.9, 64.1], [18.4, -33.9]] as const) {
      const [a, b] = pixelToLngLat(...lngLatToPixel(lng, lat));
      expect(a).toBeCloseTo(lng, 3);
      expect(b).toBeCloseTo(lat, 3);
    }
    expect(pixelToLngLat(WORLD_PX / 2, WORLD_PX / 2)).toEqual([0, 0]);
  });

  it("measures ground area, which shrinks away from the equator", () => {
    const square = (lat: number) => {
      const [x, y] = lngLatToPixel(10, lat);
      const pixels: [number, number][] = [];
      for (let i = 0; i < 100; i++) for (let j = 0; j < 100; j++) pixels.push([x + i, y + j]);
      return tracks(pixels).reduce((sum, t) => sum + areaKm2(readTile(inflateSync(t.bytes), parseFilename(t.name)!)), 0);
    };
    expect(square(0)).toBeCloseTo((9.5546 * 100) ** 2 / 1e6, 2);
    expect(square(60) / square(0)).toBeCloseTo(0.25, 2);
  });
});

describe("overview file", () => {
  it("round-trips", () => {
    const blocks = halve(readTile(rawTile([[1, 1], [4000, 4000], [8000, 100]]), { x: 511, y: 200 }));
    expect(unpackOverview(packOverview(blocks))).toEqual(new Map([...blocks].sort((a, b) => a[0] - b[0])));
    expect(total(unpackOverview(packOverview(new Map())))).toBe(0);
  });

  it("rejects anything else", () => {
    const good = packOverview(halve(readTile(rawTile([[1, 1]]), { x: 0, y: 0 })));
    expect(() => unpackOverview(good.subarray(0, -1))).toThrow(/cut short/);
    expect(() => unpackOverview(new TextEncoder().encode("<!doctype html>"))).toThrow(/Not an overview/);
  });
});
