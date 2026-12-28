import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildCache } from "../../scripts/cache.ts";
import { writeCache } from "../../scripts/write-cache.ts";
import { countPixels } from "../../src/core/fow.ts";
import { unpackOverview } from "../../src/core/overview.ts";
import { filename, line, lngLatToPixel, tracks } from "../tracks.ts";

const city = lngLatToPixel(18.07, 59.33);
const far = lngLatToPixel(139.7, 35.68);
const visited = () => [
  ...line(city, [city[0] + 500, city[1] + 300], 5),
  ...line(far, [far[0] + 40, far[1]]),
];

describe("building the cache", () => {
  it("describes what it holds", () => {
    const files = tracks(visited());
    files[0]!.modified = "2026-05-06T00:00:00Z";
    const { manifest, files: out, skipped } = buildCache(files);
    expect(skipped).toEqual([]);
    expect(out.size).toBe(files.length + 1);
    expect(manifest.tiles).toHaveLength(files.length);
    expect(manifest.updated).toBe("2026-05-06T00:00:00Z");
    expect(manifest.home[0]).toBeCloseTo(18.1, 1);
    expect(manifest.home[1]).toBeCloseTo(59.3, 1);
    const [w, s, e, n] = manifest.bounds;
    expect(w).toBeLessThanOrEqual(18.07);
    expect(e).toBeGreaterThan(139.7);
    expect(s).toBeLessThan(35.69);
    expect(n).toBeGreaterThan(59.3);
    expect(manifest.areaKm2).toBeGreaterThan(0);
  });

  it("passes track files through untouched", () => {
    const files = tracks(visited());
    const out = buildCache(files).files;
    for (const f of files) expect([...out.values()]).toContain(f.bytes);
  });

  it("keeps every place in the overview", () => {
    const overview = unpackOverview(inflateSync(buildCache(tracks(visited())).files.get("overview.bin")!));
    expect([...overview.values()].reduce((n, b) => n + countPixels(b), 0)).toBeGreaterThan(30);
  });

  it("changes its fingerprint only when tracks change", () => {
    const print = (pixels: [number, number][]) => buildCache(tracks(pixels)).manifest.fingerprint;
    expect(print(visited())).toBe(print(visited()));
    expect(print([...visited(), [city[0] + 900, city[1]]])).not.toBe(print(visited()));
    expect(buildCache(tracks(visited()).reverse()).manifest.fingerprint).toBe(print(visited()));
  });

  it("skips one bad file and says which", () => {
    const files = tracks(visited());
    files.push({ name: filename(9, 9), bytes: new Uint8Array([1, 2, 3]), modified: "" });
    const { manifest, skipped } = buildCache(files);
    expect(manifest.tiles).toHaveLength(files.length - 1);
    expect(skipped[0]).toContain(filename(9, 9));
  });

  it("refuses to publish an empty or mostly broken map", () => {
    expect(() => buildCache([])).toThrow(/No tracks/);
    const broken = Array.from({ length: 4 }, (_, i) => ({ name: filename(9, i + 9), bytes: new Uint8Array(4), modified: "" }));
    expect(() => buildCache([...tracks(visited()), ...broken])).toThrow(/could not be read/);
  });

  it("replaces the old cache whole", async () => {
    const dir = join(await mkdtemp(join(tmpdir(), "fog-")), "cache");
    await writeCache(buildCache(tracks(visited())), dir);
    await writeCache(buildCache(tracks(line(far, [far[0] + 9, far[1]]))), dir);
    expect(await readdir(join(dir, "tiles"))).toHaveLength(1);
    expect(JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")).tiles).toHaveLength(1);
    await rm(join(dir, ".."), { recursive: true });
  });
});
