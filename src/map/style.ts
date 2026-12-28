/** The base map: OpenFreeMap's Positron, repainted, with topo, satellite and fog on top. */

import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import type { Fog } from "./fog.ts";
import { type Colours, type Theme, themes } from "./theme.ts";

export type Base = "normal" | "topo" | "satellite";

export const POSITRON = "https://tiles.openfreemap.org/styles/positron";
export const FADE_MS = 700;

type Paint = Record<string, unknown>;

/** Colours for one Positron layer. */
export function paintFor(layer: LayerSpecification, c: Colours): Paint {
  const { id, type } = layer;
  if (type === "background") return { "background-color": c.land };
  if (type === "fill") {
    if (id === "building") return { "fill-color": c.building, "fill-outline-color": c.roadEdge };
    if (id === "water") return { "fill-color": c.water };
    if (/park|wood/.test(id)) return { "fill-color": c.green };
    if (/residential/.test(id)) return { "fill-color": c.built };
    return { "fill-color": c.land };
  }
  if (type === "line") {
    if (id === "waterway") return { "line-color": c.water };
    if (/boundary/.test(id)) return { "line-color": c.border };
    if (/railway/.test(id)) return { "line-color": /dashline/.test(id) ? c.land : c.rail };
    if (/casing|subtle|minor|path|taxiway/.test(id)) return { "line-color": c.roadEdge };
    if (/pier/.test(id)) return { "line-color": c.land };
    return { "line-color": c.road };
  }
  if (type === "symbol" && !/shield/.test(id)) {
    return { "text-color": c.text, "text-halo-color": c.halo, "text-halo-width": 1.2, "text-halo-blur": 0.4 };
  }
  return {};
}

/** Road shields, airport codes and one-way arrows are clutter here. */
const wantedLayer = (layer: LayerSpecification): boolean =>
  !/shield|airport|oneway/.test(layer.id) && layer.type !== "raster" && layer.type !== "hillshade";

/** Names stay above the fog, or it would cut them in half. */
export const isName = (layer: LayerSpecification): boolean => layer.type === "symbol";

/** Positron stacks every name in two scripts; one is enough. */
const NAME = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];

/** Neighbourhoods and hamlets crowd the map before you are close enough to need them. */
const LATER: Record<string, number> = { label_other: 12.5, label_village: 11, "highway-name-major": 13.5 };

const TOPO: StyleSpecification["sources"][string] = {
  type: "raster",
  tiles: ["a", "b", "c"].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
  tileSize: 256,
  maxzoom: 17,
  attribution:
    'Map data © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>, SRTM · Style © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
};

const SATELLITE: StyleSpecification["sources"][string] = {
  type: "raster",
  tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
  tileSize: 256,
  maxzoom: 18,
  attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
};

export function buildStyle(positron: StyleSpecification | null, fog: Fog, theme: Theme): StyleSpecification {
  const c = themes[theme];
  const street: LayerSpecification[] = positron
    ? positron.layers.filter(wantedLayer).map((layer) => {
        const paint = { ...layer.paint, ...paintFor(layer, c) };
        const named = isName(layer) && { layout: { ...layer.layout, "text-field": NAME } };
        const later = layer.id in LATER && { minzoom: LATER[layer.id] };
        return { ...layer, ...named, ...later, paint } as LayerSpecification;
      })
    : [{ id: "background", type: "background", paint: { "background-color": c.land } }];

  const photo = (id: Base): LayerSpecification => ({
    id,
    type: "raster",
    source: id,
    layout: { visibility: "none" },
    paint: {
      "raster-opacity": 0,
      "raster-opacity-transition": { duration: FADE_MS },
      "raster-brightness-max": c.photo.brightness,
      "raster-saturation": c.photo.saturation,
      "raster-fade-duration": 250,
    },
  });

  const vector = positron?.sources.openmaptiles;
  return {
    version: 8,
    ...(positron && { glyphs: positron.glyphs, sprite: positron.sprite }),
    sources: {
      ...(vector && { openmaptiles: vector }),
      topo: TOPO,
      satellite: SATELLITE,
      fog: fog.source(theme),
    },
    layers: [
      ...street.filter((layer) => !isName(layer)),
      photo("topo"),
      photo("satellite"),
      {
        id: "fog",
        type: "raster",
        source: "fog",
        paint: {
          "raster-opacity": 1,
          "raster-opacity-transition": { duration: FADE_MS },
          "raster-fade-duration": 0,
          "raster-resampling": "linear",
        },
      },
      ...street.filter(isName),
    ],
  };
}

