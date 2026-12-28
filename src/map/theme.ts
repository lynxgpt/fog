import type { Palette } from "../core/render.ts";

export type Theme = "light" | "dark";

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
  /** Photos and topo sheets are drawn for white pages; this settles them into each theme. */
  photo: { brightness: number; saturation: number };
}

export const themes: Record<Theme, Colours> = {
  light: {
    palette: { fog: [221, 228, 234], fogAlpha: 0.88, accent: [62, 166, 224], glow: 0.55, rim: 0.45 },
    land: "#fafaf8",
    water: "#c4dbe8",
    green: "#deebdc",
    built: "#f4f4f1",
    building: "#e7e8e6",
    road: "#ffffff",
    roadEdge: "#c9d0d6",
    rail: "#d3d8dc",
    border: "#a9b4bd",
    text: "#51606d",
    halo: "rgba(250,251,252,0.9)",
    photo: { brightness: 1, saturation: 0 },
  },
  dark: {
    palette: { fog: [9, 15, 23], fogAlpha: 0.84, accent: [143, 211, 255], glow: 0.5, rim: 0.75 },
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
  },
};
