/** Daily job: read the Dropbox folder, rebuild the cache. */

import { DROPBOX_FOLDER } from "../fog.config.ts";
import { buildCache } from "./cache.ts";
import { Dropbox } from "./dropbox.ts";
import { writeCache } from "./write-cache.ts";

const appKey = process.env.DROPBOX_APP_KEY;
const refreshToken = process.env.DROPBOX_REFRESH_TOKEN;
if (!appKey || !refreshToken) {
  console.error("DROPBOX_APP_KEY and DROPBOX_REFRESH_TOKEN are not set. Run: npm run connect");
  process.exit(1);
}

const tracks = await new Dropbox({ appKey, refreshToken }).readFolder(DROPBOX_FOLDER);
const cache = buildCache(tracks);
await writeCache(cache);
for (const line of cache.skipped) console.warn(`Skipped ${line}`);
console.log(`${cache.manifest.tiles.length} tiles, last updated ${cache.manifest.updated}`);
