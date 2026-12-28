import { CENTRE, colourAt, distance, expect, manifest, prepare, settled, test, view } from "./page.ts";

const NEAR = `#15/${CENTRE[1]}/${CENTRE[0]}`;
/** On the horizontal street, and in the block beside it. */
const STREET: [number, number] = [CENTRE[0] + 0.004, CENTRE[1] - 0.00017];
const BLOCK: [number, number] = [CENTRE[0] + 0.004, CENTRE[1] - 0.0025];

test("opens on the most explored place and says how much", async ({ page }) => {
  await page.goto("./");
  await settled(page);
  const at = await view(page);
  expect(at.lng).toBeCloseTo(CENTRE[0], 1);
  expect(at.lat).toBeCloseTo(CENTRE[1], 1);
  await expect(page.locator("#area")).toHaveText(manifest.areaKm2.toFixed(1));
  await expect(page.locator("#status")).toBeHidden();
});

for (const colorScheme of ["light", "dark"] as const) {
  for (const deviceScaleFactor of [1, 2]) {
    test(`fog sits exactly on the ground, ${colorScheme} at ${deviceScaleFactor}x`, async ({ browser }) => {
      const context = await browser.newContext({ colorScheme, deviceScaleFactor, reducedMotion: "reduce", baseURL: "http://localhost:4199/" });
      const page = await context.newPage();
      await prepare(page);
      for (const zoom of [14, 15, 16, 17, 18]) {
        await page.goto("about:blank");
        await page.goto(`./#${zoom}/${STREET[1]}/${STREET[0]}`);
        await settled(page);
        const land = colorScheme === "light" ? [250, 250, 248] : [32, 48, 62];
        expect(distance(await colourAt(page, STREET), land), `street at ${zoom}`).toBeLessThan(12);
        const beside = await page.evaluate((p) => {
          const { x, y } = window.fogMap.project(p);
          return window.fogMap.unproject([x, y + 110]).toArray();
        }, STREET);
        expect(distance(await colourAt(page, beside), land), `beside at ${zoom}`).toBeGreaterThan(20);
      }
      await context.close();
    });
  }
}

test("drags", async ({ page }) => {
  await page.goto(`./${NEAR}`);
  await settled(page);
  const before = await view(page);
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.mouse.move(440, 300, { steps: 8 });
  await page.mouse.up();
  await settled(page);
  const after = await view(page);
  expect(after.lng).toBeGreaterThan(before.lng + 0.004);
  expect(after.lat).toBeLessThan(before.lat - 0.0005);
  expect(after.zoom).toBe(before.zoom);
  expect(page.url()).toContain(after.lat.toFixed(3));
  expect(distance(await colourAt(page, BLOCK), await colourAt(page, STREET))).toBeGreaterThan(20);
});

test("zooms with the wheel, a double click and the keyboard", async ({ page }) => {
  await page.goto(`./${NEAR}`);
  await settled(page);
  await page.mouse.move(640, 360);
  await page.mouse.wheel(0, 600);
  await expect.poll(async () => (await view(page)).zoom).toBeLessThan(14.5);
  await settled(page);
  const out = (await view(page)).zoom;
  await page.mouse.dblclick(640, 360);
  await expect.poll(async () => (await view(page)).zoom).toBeCloseTo(out + 1, 1);
  await page.locator(".maplibregl-canvas").focus();
  await page.keyboard.press("-");
  await expect.poll(async () => (await view(page)).zoom).toBeLessThan(out + 0.6);
});

test("goes from the whole world to a single street", async ({ page }) => {
  await page.goto(`./${NEAR}`);
  await settled(page);
  for (const zoom of [1, 3, 6, 9, 12, 15, 18]) {
    await page.evaluate((z) => window.fogMap.jumpTo({ zoom: z }), zoom);
    await settled(page);
    expect((await view(page)).zoom).toBe(zoom);
  }
});

test("pinches on a touch screen, without tilting or turning", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, reducedMotion: "reduce", baseURL: "http://localhost:4199/" });
  const page = await context.newPage();
  await prepare(page);
  await page.goto(`./${NEAR}`);
  await settled(page);
  const cdp = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: [number, number][]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await touch("touchStart", [[170, 400], [220, 440]]);
  for (let i = 1; i <= 10; i++) await touch("touchMove", [[170 - i * 10, 400 - i * 14], [220 + i * 10, 440 + i * 4]]);
  await touch("touchEnd", []);
  await settled(page);
  const at = await view(page);
  expect(at.zoom).toBeGreaterThan(16);
  expect([at.bearing, at.pitch]).toEqual([0, 0]);
  await context.close();
});

test("switches layers, loading each only when it is shown", async ({ page, calls }) => {
  await page.goto(`./${NEAR}`);
  await settled(page);
  expect([calls.topo, calls.satellite]).toEqual([0, 0]);
  const visible = () => page.evaluate(() => ["topo", "satellite"].filter((id) => window.fogMap.getLayoutProperty(id, "visibility") !== "none"));

  await page.getByRole("button", { name: "Topo" }).click();
  await expect.poll(() => calls.topo).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Topo" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Normal" })).toHaveAttribute("aria-pressed", "false");
  expect(await visible()).toEqual(["topo"]);
  expect(calls.satellite).toBe(0);

  await page.getByRole("button", { name: "Satellite" }).click();
  await expect.poll(() => calls.satellite).toBeGreaterThan(0);
  await expect.poll(visible).toEqual(["satellite"]);

  await page.getByRole("button", { name: "Normal" }).click();
  await expect.poll(visible).toEqual([]);
});

test("survives switching layers faster than they fade", async ({ page }) => {
  await page.goto(`./${NEAR}`);
  await settled(page);
  for (const name of ["Topo", "Satellite", "Normal", "Satellite", "Topo", "Satellite"]) await page.getByRole("button", { name }).click();
  await page.waitForTimeout(1000);
  const state = await page.evaluate(() => ["topo", "satellite"].map((id) => [window.fogMap.getLayoutProperty(id, "visibility"), window.fogMap.getPaintProperty(id, "raster-opacity")]));
  expect(state).toEqual([["none", 0], ["visible", 1]]);
});

test("lifts the fog and puts it back", async ({ page }) => {
  await page.goto(`./${NEAR}`);
  await settled(page);
  const foggy = await colourAt(page, BLOCK);
  const street = await colourAt(page, STREET);
  expect(distance(foggy, street)).toBeGreaterThan(20);
  await page.getByRole("button", { name: "Fog" }).click();
  await expect.poll(async () => distance(await colourAt(page, BLOCK), street)).toBeLessThan(4);
  await page.getByRole("button", { name: "Fog" }).click();
  await expect.poll(async () => distance(await colourAt(page, BLOCK), foggy)).toBeLessThan(4);
});

test("remembers the layer, the fog and the place", async ({ page }) => {
  await page.goto(`./${NEAR}`);
  await settled(page);
  await page.getByRole("button", { name: "Satellite" }).click();
  await page.getByRole("button", { name: "Fog" }).click();
  await page.evaluate(() => window.fogMap.jumpTo({ zoom: 12 }));
  await settled(page);
  await page.reload();
  await settled(page);
  await expect(page.getByRole("button", { name: "Satellite" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Fog" })).toHaveAttribute("aria-pressed", "false");
  expect((await view(page)).zoom).toBe(12);
});

test("follows the system between light and dark while open", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto(`./${NEAR}`);
  await settled(page);
  const light = await colourAt(page, BLOCK);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await expect.poll(async () => (await colourAt(page, BLOCK))[0]).toBeLessThan(40);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await expect.poll(async () => distance(await colourAt(page, BLOCK), light)).toBeLessThan(4);
});

test("the figure flies out to everything and back", async ({ page }) => {
  await page.goto("./");
  await settled(page);
  await page.locator("#explored").click();
  await expect.poll(async () => (await view(page)).zoom).toBeLessThan(4);
  await settled(page);
  const seen = await page.evaluate(() => window.fogMap.getBounds().toArray().flat());
  expect(seen[0]).toBeLessThan(18);
  expect(seen[2]).toBeGreaterThan(139.8);
  await page.locator("#explored").click();
  await expect.poll(async () => (await view(page)).zoom).toBeCloseTo(11, 1);
});

test("flies in on arrival when motion is welcome", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("./");
  await page.waitForFunction(() => typeof window.fogMap?.getZoom === "function");
  expect((await view(page)).zoom).toBeLessThan(10.5);
  await expect.poll(async () => (await view(page)).zoom, { timeout: 20_000 }).toBeCloseTo(11, 1);
});

test("credits the map makers, then folds the credits away", async ({ page }) => {
  await page.goto(`./${NEAR}`);
  await settled(page);
  await page.getByRole("button", { name: "Satellite" }).click();
  await expect(page.locator(".maplibregl-ctrl-attrib-inner")).toContainText("Esri");
  await expect(page.locator(".maplibregl-ctrl-attrib-inner")).toBeHidden({ timeout: 10_000 });
  await page.locator(".maplibregl-ctrl-attrib-button").click();
  await expect(page.locator(".maplibregl-ctrl-attrib-inner")).toBeVisible();
});

test.describe("when something is down", () => {
  test("the street map: fog still works", async ({ page }) => {
    await page.route("**/styles/positron", (route) => route.abort());
    await page.goto(`./${NEAR}`);
    await settled(page);
    await expect(page.locator("#status")).toContainText("unavailable");
    expect(distance(await colourAt(page, BLOCK), await colourAt(page, STREET))).toBeGreaterThan(20);
    await page.getByRole("button", { name: "Satellite" }).click();
    await expect(page.getByRole("button", { name: "Satellite" })).toHaveAttribute("aria-pressed", "true");
  });

  test("the cache: says so", async ({ page }) => {
    await page.route("**/cache/manifest.json", (route) => route.fulfill({ status: 404 }));
    await page.goto("./");
    await expect(page.locator("#status")).toContainText("could not load");
  });

  test("the fog worker: says so", async ({ page }) => {
    await page.route("**/fog.worker-*.js", (route) => route.abort());
    await page.goto("./");
    await expect(page.locator("#status")).toContainText("could not load");
  });

  test("a damaged overview: says so", async ({ page }) => {
    await page.route("**/cache/overview.bin*", (route) => route.fulfill({ body: "<!doctype html>" }));
    await page.goto("./");
    await expect(page.locator("#status")).toContainText("could not load", { timeout: 15_000 });
  });

  test("one failed tile request: tries again", async ({ page }) => {
    let failed = 0;
    await page.route("**/cache/tiles/**", (route) => (failed++ < 1 ? route.abort() : route.fallback()));
    await page.goto(`./${NEAR}`);
    await settled(page);
    expect(failed).toBeGreaterThan(1);
    expect(distance(await colourAt(page, BLOCK), await colourAt(page, STREET))).toBeGreaterThan(20);
  });

  test("storage is blocked: still works", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get: () => { throw new Error("blocked"); } }));
    await page.goto(`./${NEAR}`);
    await settled(page);
    await page.getByRole("button", { name: "Topo" }).click();
    await expect(page.getByRole("button", { name: "Topo" })).toHaveAttribute("aria-pressed", "true");
  });
});
