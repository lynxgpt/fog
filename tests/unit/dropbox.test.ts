import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { DROPBOX_FOLDER } from "../../fog.config.ts";
import { contentHash, Dropbox, headerJson } from "../../scripts/dropbox.ts";

const text = (s: string) => new TextEncoder().encode(s);

/** A pretend Dropbox. `on` can take over any call by returning a response. */
function server(files: Record<string, Uint8Array>, on: (path: string, n: number, body: string) => Response | undefined = () => undefined) {
  const calls: { path: string; headers: Headers; body: string }[] = [];
  const waits: number[] = [];
  const entry = (name: string) => ({
    ".tag": "file", name, path_lower: `${DROPBOX_FOLDER}/${name}`.toLowerCase(),
    content_hash: contentHash(files[name]!), server_modified: "2026-01-01T00:00:00Z",
  });
  const fetcher = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const request = { path, headers: new Headers(init.headers), body: String(init.body ?? "") };
    const n = calls.filter((c) => c.path === path).length;
    calls.push(request);
    const special = on(path, n, request.body);
    if (special) return special;
    if (path === "/oauth2/token") return Response.json({ access_token: `token-${n}` });
    const names = Object.keys(files);
    if (path === "/2/files/list_folder") {
      return Response.json({ entries: [{ ".tag": "folder", name: "sub" }, ...names.slice(0, 2).map(entry)], cursor: "c", has_more: names.length > 2 });
    }
    if (path === "/2/files/list_folder/continue") {
      return Response.json({ entries: names.slice(2).map(entry), cursor: "c", has_more: false });
    }
    if (path === "/2/files/download_zip") {
      return new Response(zipSync(Object.fromEntries(names.map((name) => [`Sync/${name}`, files[name]!]))));
    }
    if (path === "/2/files/download") {
      const arg = JSON.parse(request.headers.get("Dropbox-API-Arg")!) as { path: string };
      return new Response(files[arg.path.slice(arg.path.lastIndexOf("/") + 1)]! as Uint8Array<ArrayBuffer>);
    }
    throw new Error(`Unexpected call to ${path}`);
  }) as typeof fetch;
  const dropbox = new Dropbox({ appKey: "key", refreshToken: "refresh" }, fetcher, async (ms) => void waits.push(ms));
  return { dropbox, calls, waits, count: (path: string) => calls.filter((c) => c.path === path).length };
}

const files = { a: text("alpha"), b: text("beta"), c: text("gamma") };
const read = async (dropbox: Dropbox) =>
  Object.fromEntries((await dropbox.readFolder(DROPBOX_FOLDER)).map((f) => [f.name, new TextDecoder().decode(f.bytes)]));
const all = { a: "alpha", b: "beta", c: "gamma" };

describe("Dropbox", () => {
  it("reads the whole folder, across pages, in one download", async () => {
    const { dropbox, calls, count } = server(files);
    expect(await read(dropbox)).toEqual(all);
    expect(count("/2/files/download_zip")).toBe(1);
    expect(count("/2/files/download")).toBe(0);
    expect(JSON.parse(calls.find((c) => c.path === "/2/files/list_folder")!.body).path).toBe(DROPBOX_FOLDER);
  });

  it("only ever calls endpoints that read", async () => {
    const { dropbox, calls } = server(files, (path) => (path.endsWith("zip") ? new Response("no", { status: 400 }) : undefined));
    await read(dropbox);
    expect(new Set(calls.map((c) => c.path))).toEqual(
      new Set(["/oauth2/token", "/2/files/list_folder", "/2/files/list_folder/continue", "/2/files/download_zip", "/2/files/download"]),
    );
  });

  it("sends the Chinese folder name in a form headers allow", () => {
    const header = headerJson({ path: DROPBOX_FOLDER });
    expect(header).toMatch(/^[\x20-\x7e]+$/);
    expect(JSON.parse(header)).toEqual({ path: DROPBOX_FOLDER });
  });

  it("falls back to single files when the zip fails", async () => {
    const { dropbox, count } = server(files, (path) => (path.endsWith("zip") ? new Response("no", { status: 409 }) : undefined));
    expect(await read(dropbox)).toEqual(all);
    expect(count("/2/files/download")).toBe(3);
  });

  it("fetches again any file the zip got wrong or left out", async () => {
    const { dropbox, count } = server(files, (path) =>
      path.endsWith("zip") ? new Response(zipSync({ "Sync/a": files.a, "Sync/b": text("old") })) : undefined,
    );
    expect(await read(dropbox)).toEqual(all);
    expect(count("/2/files/download")).toBe(2);
  });

  it("refuses bytes that never match", async () => {
    const { dropbox } = server(files, (path) => (/zip|download$/.test(path) ? new Response("garbage") : undefined));
    await expect(read(dropbox)).rejects.toThrow(/does not match/);
  });

  it("signs in again when the token expires", async () => {
    const { dropbox, count } = server(files, (path, n) => (path === "/2/files/list_folder" && n === 0 ? new Response("", { status: 401 }) : undefined));
    expect(await read(dropbox)).toEqual(all);
    expect(count("/oauth2/token")).toBe(2);
  });

  it("waits as long as it is told to when rate limited", async () => {
    const { dropbox, waits } = server(files, (path, n) =>
      path === "/2/files/list_folder" && n === 0 ? new Response("", { status: 429, headers: { "Retry-After": "7" } }) : undefined,
    );
    expect(await read(dropbox)).toEqual(all);
    expect(waits).toEqual([7000]);
  });

  it("gives up with the reason when Dropbox says no", async () => {
    await expect(read(server(files, (p) => (p === "/2/files/list_folder" ? new Response("path/not_found", { status: 409 }) : undefined)).dropbox)).rejects.toThrow(/not_found/);
    await expect(read(server(files, (p) => (p === "/oauth2/token" ? new Response("invalid_grant", { status: 400 }) : undefined)).dropbox)).rejects.toThrow(/invalid_grant/);
    const down = server(files, (p) => (p === "/2/files/list_folder" ? new Response("", { status: 503 }) : undefined));
    await expect(read(down.dropbox)).rejects.toThrow(/503/);
    expect(down.waits).toHaveLength(4);
  });

  it("hashes the way Dropbox does", () => {
    // Published by Dropbox's own algorithm: SHA-256 of the block digests.
    expect(contentHash(new Uint8Array())).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    const big = new Uint8Array(5 * 1024 * 1024).fill(7);
    expect(contentHash(big)).not.toBe(contentHash(big.subarray(1)));
  });
});
