/** The whole map at 1/16 resolution in one file, for every zoom where a full tile would be waste. */

import { BLOCK_BYTES, type Blocks } from "./fow.ts";

export const OVERVIEW_LEVEL = 4;
const MAGIC = 0x31474f46; // "FOG1"

export function packOverview(blocks: Blocks): Uint8Array {
  const keys = [...blocks.keys()].sort((a, b) => a - b);
  const out = new Uint8Array(8 + keys.length * (4 + BLOCK_BYTES));
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, keys.length, true);
  keys.forEach((key, i) => {
    view.setUint32(8 + i * 4, key, true);
    out.set(blocks.get(key)!, 8 + keys.length * 4 + i * BLOCK_BYTES);
  });
  return out;
}

export function unpackOverview(bytes: Uint8Array): Blocks {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8 || view.getUint32(0, true) !== MAGIC) throw new Error("Not an overview file");
  const count = view.getUint32(4, true);
  if (bytes.length !== 8 + count * (4 + BLOCK_BYTES)) throw new Error("Overview file is cut short");
  const blocks: Blocks = new Map();
  for (let i = 0; i < count; i++) {
    const start = 8 + count * 4 + i * BLOCK_BYTES;
    blocks.set(view.getUint32(8 + i * 4, true), bytes.subarray(start, start + BLOCK_BYTES));
  }
  return blocks;
}
