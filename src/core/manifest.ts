export interface Manifest {
  version: 1;
  /** Changes whenever any track file does; used to bust caches. */
  fingerprint: string;
  /** When Fog of World last wrote to Dropbox. */
  updated: string;
  areaKm2: number;
  /** Middle of the most explored area. */
  home: [number, number];
  /** West, south, east, north of everything visited. */
  bounds: [number, number, number, number];
  /** "x-y" of every tile that has a file. */
  tiles: string[];
}
