import { type Page, test as base, expect } from "@playwright/test";
import type { Map as FogMap } from "maplibre-gl";
import { buildCache } from "../../scripts/cache.ts";
import { line, lngLatToPixel, tracks } from "../tracks.ts";

declare global {
  interface Window {
    fogMap: FogMap;
  }
}

/** A cross of streets in Stockholm, and one far-off dot in Tokyo. */
export const CENTRE: [number, number] = [18.07, 59.33];
const [cx, cy] = lngLatToPixel(...CENTRE);
const cache = buildCache(
  tracks([
    ...line([cx - 900, cy], [cx + 900, cy], 8),
    ...line([cx, cy - 900], [cx, cy + 900], 8),
    ...line(lngLatToPixel(139.7, 35.68), lngLatToPixel(139.71, 35.68)),
  ]),
);
export const manifest = cache.manifest;

const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const positron = {
  version: 8,
  sources: { openmaptiles: { type: "vector", tiles: ["https://tiles.openfreemap.org/t/{z}/{x}/{y}.pbf"], maxzoom: 14, attribution: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" } },
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  layers: [
    { id: "background", type: "background" },
    { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water" },
    { id: "label_city", type: "symbol", source: "openmaptiles", "source-layer": "place", layout: { "text-field": "x" } },
    { id: "highway-shield-non-us", type: "symbol", source: "openmaptiles", "source-layer": "place" },
  ],
};

export interface Calls {
  topo: number;
  satellite: number;
  outside: string[];
}

/** Stands in for the map providers and the cache, so tests see only made-up tracks. */
export async function prepare(page: Page): Promise<Calls> {
  const calls: Calls = { topo: 0, satellite: 0, outside: [] };
  await page.route(/^https?:\/\/(?!localhost)/, async (route) => {
    const url = route.request().url();
    if (url.includes("opentopomap")) calls.topo++;
    else if (url.includes("arcgisonline")) calls.satellite++;
    else if (!url.includes("openfreemap")) calls.outside.push(url);
    if (url.endsWith("/positron")) await route.fulfill({ json: positron });
    else if (url.endsWith(".pbf")) await route.fulfill({ status: 204, body: "" });
    else await route.fulfill({ body: pixel, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" } });
  });
  await page.route("**/cache/**", async (route) => {
    const path = new URL(route.request().url()).pathname.split("/cache/")[1]!;
    if (path === "manifest.json") return route.fulfill({ json: cache.manifest });
    const file = cache.files.get(path);
    return file ? route.fulfill({ body: Buffer.from(file), contentType: "application/octet-stream" }) : route.fulfill({ status: 404 });
  });
  return calls;
}

export const test = base.extend<{ calls: Calls }>({
  calls: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const calls = await prepare(page);
      await use(calls);
      expect(errors).toEqual([]);
      expect(calls.outside, "only the map providers are contacted").toEqual([]);
    },
    { auto: true },
  ],
});

export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const map = window.fogMap;
    return typeof map?.getZoom === "function" && map.loaded() && map.areTilesLoaded() && !map.isMoving();
  });
  await page.waitForTimeout(150);
}

export const view = (page: Page) =>
  page.evaluate(() => {
    const { lng, lat } = window.fogMap.getCenter();
    return { lng, lat, zoom: window.fogMap.getZoom(), bearing: window.fogMap.getBearing(), pitch: window.fogMap.getPitch() };
  });

/** Colour on screen at a place. */
export async function colourAt(page: Page, at: [number, number]): Promise<[number, number, number]> {
  const { x, y } = await page.evaluate((p) => window.fogMap.project(p), at);
  const shot = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 }, scale: "css" });
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const context = new OffscreenCanvas(1, 1).getContext("2d")!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3) as [number, number, number];
  }, shot.toString("base64"));
}

export const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]!));
export { expect };
