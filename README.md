# fog

A map of everywhere I have been, drawn from [Fog of World](https://fogofworld.app). Unvisited ground is under fog; visited ground is clear.

The tracks live in Dropbox and nowhere else. Once a day a read-only job rebuilds the site's cache from that folder. Nothing is written back to Dropbox, and no track is committed here.

```
Dropbox  ──daily──▶  scripts/build-cache.ts  ──▶  public/cache  ──▶  GitHub Pages
```

## Commands

| | |
|---|---|
| `npm run cache` | rebuild the cache from Dropbox |
| `npm run dev` | run the page locally |
| `npm run check` | types, unit tests, build, browser tests |
| `npm run connect -- <app key>` | one-time Dropbox sign-in, see below |

## Connecting Dropbox

1. Create an app at <https://www.dropbox.com/developers/apps>: scoped access, full Dropbox. Under Permissions tick `files.metadata.read` and `files.content.read`, nothing else.
2. `npm run connect -- <app key>` prints a link. Approve it and copy the code.
3. `npm run connect -- <app key> <code>` stores `DROPBOX_APP_KEY` and `DROPBOX_REFRESH_TOKEN` as repository secrets.

The folder is set in `fog.config.ts`.

## How it draws

Fog of World stores the world as a one-bit grid 2²² pixels wide, about 9.5 m per pixel at the equator. `src/core/fow.ts` reads it and checks every block against its own checksum. `src/core/render.ts` turns it into map tiles in a web worker: full tiles near the ground, one small overview file further out.

Map data: [OpenFreeMap](https://openfreemap.org), [OpenTopoMap](https://opentopomap.org), Esri World Imagery. File format worked out by [Fog-of-World-Data-Parser](https://github.com/CaviarChen/Fog-of-World-Data-Parser).
