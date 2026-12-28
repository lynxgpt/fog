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
  photo: { brightness: number; saturation: number };
}

export const colours: Colours = {
  palette: { fog: [9, 15, 23], fogAlpha: 0.9, accent: [143, 211, 255], glow: 0.5, rim: 0.75 },
  land: "#20303e",
  water: "#102334",
  green: "#21403a",
  built: "#233443",
  building: "#2c4052",
  road: "#4a6279",
  roadEdge: "#30434f",
  rail: "#33465a",
  border: "#4d6274",
  text: "#a9bac9",
  halo: "rgba(9,15,23,0.85)",
  photo: { brightness: 0.8, saturation: -0.15 },
};
