import type { Palette } from "../core/render.ts";

export interface Colours {
  palette: Palette;
  land: string;
  water: string;
  green: string;
  built: string;
  building: string;
  road: string;
  roadEdge: string;
  rail: string;
  border: string;
  text: string;
  halo: string;
  /** Photos and topo sheets are drawn for white pages; this settles them into the dark. */
  photo: Record<"topo" | "satellite", { brightness: number; saturation: number }>;
}

export const colours: Colours = {
  palette: { fog: [9, 15, 23], fogAlpha: 0.45, accent: [143, 211, 255], glow: 0.5, rim: 0.75 },
  land: "#324b60",
  water: "#0a1826",
  green: "#2e5a4c",
  built: "#374e61",
  building: "#456178",
  road: "#7a99b5",
  roadEdge: "#4e6a85",
  rail: "#4a6279",
  border: "#b9cee0",
  text: "#c3d1dd",
  halo: "rgba(9,15,23,0.85)",
  photo: { topo: { brightness: 0.62, saturation: -0.3 }, satellite: { brightness: 0.85, saturation: -0.1 } },
};
