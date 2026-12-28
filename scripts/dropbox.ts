/** Read-only Dropbox access. Nothing here can write, move or delete. */

import { createHash } from "node:crypto";
import { unzipSync } from "fflate";

const API = "https://api.dropboxapi.com";
const CONTENT = "https://content.dropboxapi.com";
const HASH_BLOCK = 4 * 1024 * 1024;

export interface RemoteFile {
  name: string;
  path: string;
  hash: string;
  modified: string;
}

export interface TrackFile {
  name: string;
  bytes: Uint8Array;
  modified: string;
}

export interface Credentials {
  appKey: string;
  refreshToken: string;
}

type Fetch = typeof fetch;

/** HTTP headers are ASCII only, and the folder name is not. */
export const headerJson = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );

/** Dropbox's content hash: SHA-256 over the SHA-256 of each 4 MB block. */
export function contentHash(bytes: Uint8Array): string {
  const outer = createHash("sha256");
  for (let i = 0; i < bytes.length; i += HASH_BLOCK) {
    outer.update(createHash("sha256").update(bytes.subarray(i, i + HASH_BLOCK)).digest());
  }
  return outer.digest("hex");
}

export class Dropbox {
  #credentials: Credentials;
  #fetch: Fetch;
  #wait: (ms: number) => Promise<void>;
  #token = "";

  constructor(
    credentials: Credentials,
    fetcher: Fetch = fetch,
    wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  ) {
    this.#credentials = credentials;
    this.#fetch = fetcher;
    this.#wait = wait;
  }

  async #signIn(): Promise<void> {
    const res = await this.#fetch(`${API}/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: this.#credentials.refreshToken,
        client_id: this.#credentials.appKey,
      }),
    });
    if (!res.ok) throw new Error(`Dropbox sign-in failed (${res.status}): ${await res.text()}`);
    this.#token = ((await res.json()) as { access_token: string }).access_token;
  }

  async #post(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      if (!this.#token) await this.#signIn();
      let res: Response;
      try {
        res = await this.#fetch(url, {
          ...init,
          method: "POST",
          headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${this.#token}` },
        });
      } catch (error) {
        if (attempt >= 4) throw error;
        await this.#wait(1000 * 2 ** attempt);
        continue;
      }
      if (res.ok) return res;
      if (attempt < 4 && res.status === 401) {
        this.#token = "";
      } else if (attempt < 4 && (res.status === 429 || res.status >= 500)) {
        await this.#wait(1000 * Math.max(Number(res.headers.get("Retry-After")) || 0, 2 ** attempt));
      } else {
        throw new Error(`Dropbox ${new URL(url).pathname} failed (${res.status}): ${await res.text()}`);
      }
    }
  }

  async list(folder: string): Promise<RemoteFile[]> {
    interface Page {
      entries: { ".tag": string; name: string; path_lower: string; content_hash: string; server_modified: string }[];
      cursor: string;
      has_more: boolean;
    }
    const call = async (path: string, body: unknown): Promise<Page> => {
      const res = await this.#post(`${API}/2/files/${path}`, {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return (await res.json()) as Page;
    };
    const files: RemoteFile[] = [];
    let page = await call("list_folder", { path: folder, limit: 2000 });
    for (;;) {
      for (const e of page.entries) {
        if (e[".tag"] !== "file") continue;
        files.push({ name: e.name, path: e.path_lower, hash: e.content_hash, modified: e.server_modified });
      }
      if (!page.has_more) return files;
      page = await call("list_folder/continue", { cursor: page.cursor });
    }
  }

  async #content(endpoint: string, path: string): Promise<Uint8Array> {
    const res = await this.#post(`${CONTENT}/2/files/${endpoint}`, {
      headers: { "Dropbox-API-Arg": headerJson({ path }) },
    });
    return new Uint8Array(await res.arrayBuffer());
  }

  /**
   * Every file in the folder, each checked against the hash Dropbox lists for
   * it. The folder comes down as one zip; anything the zip got wrong or that
   * changed meanwhile is fetched again on its own.
   */
  async readFolder(folder: string): Promise<TrackFile[]> {
    const listed = await this.list(folder);
    const zipped = new Map<string, Uint8Array>();
    try {
      for (const [path, bytes] of Object.entries(unzipSync(await this.#content("download_zip", folder)))) {
        zipped.set(path.slice(path.lastIndexOf("/") + 1), bytes);
      }
    } catch (error) {
      console.warn(`Folder zip unavailable, reading files one by one: ${String(error)}`);
    }

    const out: TrackFile[] = [];
    const queue = listed.values();
    const worker = async () => {
      for (const file of queue) {
        let bytes = zipped.get(file.name);
        if (!bytes || contentHash(bytes) !== file.hash) {
          bytes = await this.#content("download", file.path);
          if (contentHash(bytes) !== file.hash) {
            // Rewritten since it was listed. Trust it only if Dropbox still agrees.
            const now = (await this.list(folder)).find((f) => f.name === file.name);
            if (contentHash(bytes) !== now?.hash) throw new Error(`${file.name} does not match Dropbox`);
            file.modified = now.modified;
          }
        }
        out.push({ name: file.name, bytes, modified: file.modified });
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return out;
  }
}
