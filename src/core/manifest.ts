export interface Manifest {
  version: 1;
  /** Changes whenever any track file does; used to bust caches. */
  fingerprint: string;
  /** When Fog of World last wrote to Dropbox. */
  updated: string;
  /** Middle of the most explored area. */
  home: [number, number];
  /** "x-y" of every tile that has a file. */
  tiles: string[];
}
