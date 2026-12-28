/** Connects the fog worker to the map as a tile source. */

import { addProtocol, type RasterTileSource } from "maplibre-gl";
import type { Manifest } from "../core/manifest.ts";
import { MAX_ZOOM } from "../core/render.ts";
import type { Request, Response } from "./fog.worker.ts";
import { type Theme, themes } from "./theme.ts";

type Pending = { resolve: (bitmap: ImageBitmap) => void; reject: (error: Error) => void };

export class Fog {
  #worker = new Worker(new URL("./fog.worker.ts", import.meta.url), { type: "module" });
  #pending = new Map<number, Pending>();
  #next = 0;
  #opened: Pending | null = null;
  #broken: Error | null = null;
  /** On a sharp screen, twice the pixels go into the same space. */
  #sharp = devicePixelRatio >= 1.5;

  constructor() {
    this.#worker.addEventListener("message", ({ data }: MessageEvent<Response>) => {
      if (data.type === "opened") {
        this.#opened?.resolve(undefined as never);
      } else if (data.type === "failed" && data.id === undefined) {
        this.#opened?.reject(new Error(data.message));
      } else {
        const pending = this.#pending.get(data.id!);
        this.#pending.delete(data.id!);
        if (data.type === "drawn") {
          if (pending) pending.resolve(data.bitmap);
          else data.bitmap.close();
        } else {
          pending?.reject(new Error(data.message));
        }
      }
    });

    // The worker itself failed to load or start, possibly before anyone asked it to open.
    this.#worker.addEventListener("error", (event) => {
      this.#broken = new Error(event.message || "The fog worker could not start");
      this.#opened?.reject(this.#broken);
    });

    addProtocol("fog", async ({ url }, { signal }) => {
      const [theme, z, x, y] = url.slice("fog://".length).split("/") as [Theme, string, string, string];
      return { data: await this.#draw(theme, Number(z), Number(x), Number(y), signal) };
    });
  }

  async open(manifest: Manifest, base: string): Promise<void> {
    if (this.#broken) throw this.#broken;
    await new Promise<unknown>((resolve, reject) => {
      this.#opened = { resolve, reject };
      const { fingerprint, tiles } = manifest;
      this.#send({ type: "open", base, fingerprint, tiles });
    });
  }

  source(theme: Theme) {
    return {
      type: "raster" as const,
      tiles: this.#tiles(theme),
      tileSize: this.#sharp ? 256 : 512,
      maxzoom: MAX_ZOOM,
    };
  }

  recolour(source: RasterTileSource, theme: Theme): void {
    source.setTiles(this.#tiles(theme));
  }

  #tiles = (theme: Theme) => [`fog://${theme}/{z}/{x}/{y}`];

  #send(message: Request): void {
    this.#worker.postMessage(message);
  }

  #draw(theme: Theme, z: number, x: number, y: number, signal: AbortSignal): Promise<ImageBitmap> {
    return new Promise((resolve, reject) => {
      const id = this.#next++;
      this.#pending.set(id, { resolve, reject });
      signal.addEventListener("abort", () => {
        if (!this.#pending.delete(id)) return;
        this.#send({ type: "cancel", id });
        reject(new DOMException("Aborted", "AbortError"));
      });
      const detail = this.#sharp ? z - 1 : z;
      this.#send({ type: "draw", id, z, x, y, detail, palette: themes[theme].palette });
    });
  }
}
