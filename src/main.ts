import "./styles.css";
import { AttributionControl, Map as FogMap, type RasterTileSource, setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import mapWorker from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { Manifest } from "./core/manifest.ts";
import { MAX_ZOOM } from "./core/render.ts";
import { Fog } from "./map/fog.ts";
import { type Base, buildStyle, FADE_MS, isName, paintFor, POSITRON } from "./map/style.ts";
import { type Theme, themes } from "./map/theme.ts";

setWorkerUrl(mapWorker);

const $ = <T extends HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;
const darkMode = matchMedia("(prefers-color-scheme: dark)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const theme = (): Theme => (darkMode.matches ? "dark" : "light");
const cache = new URL("cache/", document.baseURI).href;

const statusLine = $("#status");
function say(message: string): void {
  statusLine.textContent = message;
  statusLine.hidden = !message;
}

/** Choices survive a reload. Private windows can refuse storage, which is fine. */
const memory = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(`fog.${key}`);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(`fog.${key}`, value);
    } catch {
      // Nothing to do: the choice just lasts for this visit.
    }
  },
};

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as T;
}

async function start(): Promise<void> {
  const fog = new Fog();
  const [manifest, positron] = await Promise.all([
    getJson<Manifest>(`${cache}manifest.json`).then(async (m) => {
      await fog.open(m, cache);
      return m;
    }),
    getJson<StyleSpecification>(POSITRON).catch(() => null),
  ]);

  const linked = location.hash.length > 1;
  const map = new FogMap({
    container: "map",
    style: buildStyle(positron, fog, theme()),
    center: manifest.home,
    zoom: linked || calm.matches ? 11 : 7.5,
    minZoom: 1,
    maxZoom: MAX_ZOOM + 1,
    hash: true,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    attributionControl: false,
    fadeDuration: 200,
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new AttributionControl({ compact: true }), "top-right");
  // Credits show for the first few seconds, then fold away behind the button.
  setTimeout(() => {
    const credits = $(".maplibregl-ctrl-attrib");
    credits.classList.remove("maplibregl-compact-show");
    credits.removeAttribute("open");
  }, 6000);

  await new Promise<void>((done) => map.once("style.load", () => done()));
  $("#map").classList.add("ready");
  say(positron ? "" : "The street map is unavailable right now.");

  layers(map);
  explored(map, manifest);
  darkMode.addEventListener("change", () => repaint(map, fog, positron));
  if (!linked && !calm.matches) {
    map.once("load", () => map.flyTo({ center: manifest.home, zoom: 11, duration: 3200, essential: false }));
  }
  if (import.meta.env.DEV || import.meta.env.MODE === "test") Object.assign(window, { fogMap: map });
}

function layers(map: FogMap): void {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-base]")];
  const thumb = $(".thumb");
  const labels = map.getStyle().layers.filter(isName).map((layer) => layer.id);
  const hiding = new Map<string, number>();
  let current: Base = "normal";

  const place = () => {
    const button = buttons.find((b) => b.dataset.base === current)!;
    thumb.style.width = `${button.offsetWidth}px`;
    thumb.style.translate = `${button.offsetLeft}px 0`;
  };

  const show = (base: Base) => {
    current = base;
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.base === base));
    for (const id of ["topo", "satellite"] as const) {
      clearTimeout(hiding.get(id));
      if (id === base) {
        map.setLayoutProperty(id, "visibility", "visible");
        map.setPaintProperty(id, "raster-opacity", 1);
      } else {
        map.setPaintProperty(id, "raster-opacity", 0);
        // Hidden once faded, so it stops loading tiles.
        hiding.set(id, window.setTimeout(() => map.setLayoutProperty(id, "visibility", "none"), FADE_MS));
      }
    }
    // The topo sheet prints its own names.
    for (const id of labels) map.setLayoutProperty(id, "visibility", base === "topo" ? "none" : "visible");
    memory.set("base", base);
    place();
  };

  for (const b of buttons) b.addEventListener("click", () => show(b.dataset.base as Base));
  const saved = memory.get("base");
  show(buttons.some((b) => b.dataset.base === saved) ? (saved as Base) : "normal");
  new ResizeObserver(place).observe($(".layers"));

  const toggle = $("#fog");
  const setFog = (on: boolean) => {
    toggle.setAttribute("aria-pressed", String(on));
    map.setPaintProperty("fog", "raster-opacity", on ? 1 : 0);
    $("#explored").classList.toggle("lifted", !on);
    memory.set("fog", on ? "on" : "off");
  };
  toggle.addEventListener("click", () => setFog(toggle.getAttribute("aria-pressed") !== "true"));
  setFog(memory.get("fog") !== "off");
}

/** The figure in the corner, which also flies between home and the whole map. */
function explored(map: FogMap, manifest: Manifest): void {
  const button = $("#explored");
  const { areaKm2, home, bounds } = manifest;
  $("#area").textContent = areaKm2.toLocaleString("en", { maximumFractionDigits: areaKm2 < 10 ? 1 : 0 });
  button.title = `Updated ${new Date(manifest.updated).toLocaleDateString("en", { dateStyle: "long" })}`;
  button.hidden = false;
  button.addEventListener("click", () => {
    const whole = map.cameraForBounds(bounds, { padding: 60 });
    if (whole?.zoom === undefined) return;
    if (map.getZoom() > whole.zoom + 1) map.flyTo({ ...whole, duration: 2600 });
    else map.flyTo({ center: home, zoom: 11, duration: 2600 });
  });
}

function repaint(map: FogMap, fog: Fog, positron: StyleSpecification | null): void {
  const c = themes[theme()];
  const known = new Set(map.getStyle().layers.map((layer) => layer.id));
  for (const layer of positron?.layers ?? [{ id: "background", type: "background" as const }]) {
    if (!known.has(layer.id)) continue;
    for (const [key, value] of Object.entries(paintFor(layer, c))) {
      map.setPaintProperty(layer.id, key as never, value as never);
    }
  }
  for (const id of ["topo", "satellite"]) {
    map.setPaintProperty(id, "raster-brightness-max", c.photo.brightness);
    map.setPaintProperty(id, "raster-saturation", c.photo.saturation);
  }
  fog.recolour(map.getSource<RasterTileSource>("fog")!, theme());
}

start().catch((error: unknown) => {
  console.error(error);
  say("The map could not load. Check the connection and reload.");
});
