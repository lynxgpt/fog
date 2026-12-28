import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Cache } from "./cache.ts";

export const CACHE_DIR = join(import.meta.dirname, "../public/cache");

/** Written beside the old cache and swapped in, so a failed run leaves the old one whole. */
export async function writeCache(cache: Cache, dir = CACHE_DIR): Promise<void> {
  const next = `${dir}.next`;
  await rm(next, { recursive: true, force: true });
  for (const [name, bytes] of cache.files) {
    const path = join(next, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  await writeFile(join(next, "manifest.json"), JSON.stringify(cache.manifest));
  await rm(dir, { recursive: true, force: true });
  await rename(next, dir);
}
