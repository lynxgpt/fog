/** Daily job: read the Dropbox folder, rebuild the cache. */

import { DROPBOX_APP_KEY, DROPBOX_FOLDER } from "../fog.config.ts";
import { buildCache } from "./cache.ts";
import { Dropbox } from "./dropbox.ts";
import { writeCache } from "./write-cache.ts";

const saved = process.env.DROPBOX_REFRESH_TOKEN ?? "";
const refreshToken = saved.trim();
if (!refreshToken) {
  console.error("DROPBOX_REFRESH_TOKEN is not set. Run: npm run connect");
  process.exit(1);
}

const tracks = await new Dropbox({ appKey: DROPBOX_APP_KEY, refreshToken }).readFolder(DROPBOX_FOLDER).catch((error: Error) => {
  // Only the size is logged. The one-time code Dropbox shows has about 43 characters, a refresh token about 64.
  if (/invalid_grant/.test(error.message)) {
    console.error(`DROPBOX_REFRESH_TOKEN was refused. It has ${refreshToken.length} characters (${saved.length} before trimming).`);
  }
  throw error;
});
const cache = buildCache(tracks);
await writeCache(cache);
for (const line of cache.skipped) console.warn(`Skipped ${line}`);
console.log(`${cache.manifest.tiles.length} tiles, last updated ${cache.manifest.updated}`);
