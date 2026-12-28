import { CENTRE, expect, settled, test } from "./page.ts";

const screens = [
  ["small phone", 320, 568], ["phone", 390, 844], ["phone on its side", 844, 390], ["small phone on its side", 568, 320],
  ["iPad mini", 744, 1133], ["iPad mini on its side", 1133, 744], ["laptop", 1280, 800], ["desktop", 2560, 1440],
] as const;

for (const [name, width, height] of screens) {
  test(`fits a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`./#14/${CENTRE[1]}/${CENTRE[0]}`);
    await settled(page);
    // Topo has the longest credits.
    await page.getByRole("button", { name: "Topo" }).click();
    // The figure is at its widest with the fog lifted.
    await page.getByRole("button", { name: "Fog" }).click();
    await expect(page.locator(".maplibregl-ctrl-attrib")).toContainText("SRTM");
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    const parts = { figure: await box("#explored"), bar: await box(".layers"), credits: await box(".maplibregl-ctrl-attrib") };
    for (const [part, b] of Object.entries(parts)) {
      expect(b.x, part).toBeGreaterThanOrEqual(0);
      expect(b.y, part).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, part).toBeLessThanOrEqual(width);
      expect(b.y + b.height, part).toBeLessThanOrEqual(height);
    }
    const list = Object.entries(parts);
    for (const [i, [a, p]] of list.entries()) {
      for (const [b, q] of list.slice(i + 1)) {
        const apart = p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y;
        expect(apart, `${a} and ${b} overlap`).toBe(true);
      }
    }
    expect(Math.abs(parts.bar.x + parts.bar.width / 2 - width / 2)).toBeLessThan(1.5);
    for (const button of await page.locator(".layers button").all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(36);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const canvas = await box(".maplibregl-canvas");
    expect([canvas.width, canvas.height]).toEqual([width, height]);
  });
}

test("the marker sits on the chosen layer, also after turning the device", async ({ page }) => {
  await page.goto(`./#14/${CENTRE[1]}/${CENTRE[0]}`);
  await settled(page);
  for (const [name, size] of [["Topo", [1280, 800]], ["Satellite", [390, 844]], ["Normal", [844, 390]]] as const) {
    await page.setViewportSize({ width: size[0], height: size[1] });
    const button = page.getByRole("button", { name });
    await button.click();
    await expect
      .poll(async () => {
        const [a, b] = [(await page.locator(".thumb").boundingBox())!, (await button.boundingBox())!];
        return Math.max(Math.abs(a.x - b.x), Math.abs(a.width - b.width), Math.abs(a.y - b.y));
      })
      .toBeLessThan(1.5);
  }
});

test("works by keyboard alone", async ({ page }) => {
  await page.goto(`./#14/${CENTRE[1]}/${CENTRE[0]}`);
  await settled(page);
  await page.getByRole("button", { name: "Normal" }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Topo" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Fog" })).toHaveAttribute("aria-pressed", "false");
});
