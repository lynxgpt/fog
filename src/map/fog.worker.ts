/** Holds the tracks and draws fog tiles off the main thread. */

import {
  type Blocks,
  blockKey,
  halve,
  readTile,
  TILE_BLOCKS,
  WORLD_TILES,
} from "../core/fow.ts";
import { OVERVIEW_LEVEL, unpackOverview } from "../core/overview.ts";
import { type BlockSource, levelFor, NATIVE_ZOOM, type Palette, renderTile, TILE_OUT } from "../core/render.ts";

export interface DrawRequest {
  type: "draw";
  id: number;
  z: number;
  x: number;
  y: number;
  detail: number;
  palette: Palette;
}

export type Request =
  | { type: "open"; base: string; fingerprint: string; tiles: string[] }
  | DrawRequest
  | { type: "cancel"; id: number };

export type Response =
  | { type: "opened" }
  | { type: "failed"; id?: number; message: string }
  | { type: "drawn"; id: number; bitmap: ImageBitmap };

/** Full-resolution tiles kept in memory; a screen needs a handful. */
const KEEP = 48;

let base = "";
let version = "";
let known = new Set<string>();
const far: Blocks[] = [];
const near = new Map<string, Promise<Blocks[]>>();
const cancelled = new Set<number>();
const waiting = new Set<number>();

const send = (message: Response, transfer: Transferable[] = []) => postMessage(message, { transfer });

async function load(path: string): Promise<Uint8Array> {
  let failure: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((done) => setTimeout(done, 400 * 3 ** attempt));
    try {
      const res = await fetch(`${base}${path}?v=${version}`);
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      const inflated = res.body!.pipeThrough(new DecompressionStream("deflate"));
      return new Uint8Array(await new globalThis.Response(inflated).arrayBuffer());
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

/** Levels 0 to 3 of one track tile. */
function nearTile(x: number, y: number): Promise<Blocks[]> {
  const id = `${x}-${y}`;
  let tile = near.get(id);
  near.delete(id);
  tile ??= load(`tiles/${id}.bin`).then((raw) => {
    const levels = [readTile(raw, { x, y })];
    while (levels.length < OVERVIEW_LEVEL) levels.push(halve(levels.at(-1)!));
    return levels;
  });
  near.set(id, tile);
  tile.catch(() => near.delete(id));
  if (near.size > KEEP) near.delete(near.keys().next().value!);
  return tile;
}

/** Everything a tile needs, fetched, as a plain lookup. */
async function sourceFor(z: number, x: number, y: number): Promise<BlockSource> {
  const level = levelFor(z);
  if (level >= OVERVIEW_LEVEL) return (l, bx, by) => far[l - OVERVIEW_LEVEL]!.get(blockKey(bx, by));

  // One output tile, plus its margin, in units of track tiles.
  const span = WORLD_TILES / 2 ** z;
  const margin = span / 8;
  const wanted = new Map<string, Promise<Blocks[]>>();
  for (let ty = Math.floor(y * span - margin); ty <= Math.floor((y + 1) * span + margin); ty++) {
    for (let tx = Math.floor(x * span - margin); tx <= Math.floor((x + 1) * span + margin); tx++) {
      const wx = (tx + WORLD_TILES) % WORLD_TILES;
      const id = `${wx}-${ty}`;
      if (known.has(id)) wanted.set(id, nearTile(wx, ty));
    }
  }
  const loaded = new Map<string, Blocks[]>();
  await Promise.all([...wanted].map(async ([id, tile]) => loaded.set(id, await tile)));
  const across = TILE_BLOCKS / 2 ** level;
  return (l, bx, by) =>
    loaded.get(`${Math.floor(bx / across)}-${Math.floor(by / across)}`)?.[l]!.get(blockKey(bx, by));
}

async function draw({ id, z, x, y, detail, palette }: DrawRequest): Promise<void> {
  waiting.add(id);
  try {
    const source = await sourceFor(z, x, y);
    // Let a cancel that arrived meanwhile be heard before spending time drawing.
    await new Promise((done) => setTimeout(done));
    if (cancelled.has(id)) return;
    const pixels = renderTile(source, z, x, y, palette, detail);
    const bitmap = await createImageBitmap(new ImageData(pixels, TILE_OUT, TILE_OUT));
    send({ type: "drawn", id, bitmap }, [bitmap]);
  } catch (error) {
    send({ type: "failed", id, message: String(error) });
  } finally {
    waiting.delete(id);
    cancelled.delete(id);
  }
}

async function open(message: Extract<Request, { type: "open" }>): Promise<void> {
  try {
    base = message.base;
    version = message.fingerprint;
    known = new Set(message.tiles);
    far[0] = unpackOverview(await load("overview.bin"));
    for (let level = OVERVIEW_LEVEL + 1; level <= NATIVE_ZOOM; level++) far.push(halve(far.at(-1)!));
    send({ type: "opened" });
  } catch (error) {
    send({ type: "failed", message: String(error) });
  }
}

addEventListener("message", ({ data }: MessageEvent<Request>) => {
  if (data.type === "open") void open(data);
  else if (data.type === "draw") void draw(data);
  else if (waiting.has(data.id)) cancelled.add(data.id);
});
