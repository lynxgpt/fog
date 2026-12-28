/**
 * One-time Dropbox sign-in, read-only.
 *
 *   npm run connect -- <app key>            prints a link to approve
 *   npm run connect -- <app key> <code>     stores the result as repository secrets
 */

import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";

const [appKey, code] = process.argv.slice(2);
const pending = ".connect";

function setSecret(name: string, value: string): void {
  // Passed on stdin so it never shows up in a process list or a log.
  const { status } = spawnSync("gh", ["secret", "set", name], { input: value, stdio: ["pipe", "inherit", "inherit"] });
  if (status !== 0) throw new Error(`Could not store ${name}. Is gh signed in for this repository?`);
}

if (!appKey) {
  console.error("Usage: npm run connect -- <app key> [code]");
  process.exit(1);
} else if (!code) {
  const verifier = randomBytes(48).toString("base64url");
  await writeFile(pending, verifier, { mode: 0o600 });
  const url = new URL("https://www.dropbox.com/oauth2/authorize");
  url.search = new URLSearchParams({
    client_id: appKey,
    response_type: "code",
    token_access_type: "offline",
    scope: "files.metadata.read files.content.read",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  console.log(url.href);
} else {
  const res = await fetch("https://api.dropboxapi.com/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: appKey,
      code_verifier: await readFile(pending, "utf8"),
    }),
  });
  if (!res.ok) throw new Error(`Dropbox refused the code (${res.status}): ${await res.text()}`);
  const { refresh_token } = (await res.json()) as { refresh_token: string };
  setSecret("DROPBOX_APP_KEY", appKey);
  setSecret("DROPBOX_REFRESH_TOKEN", refresh_token);
  await rm(pending);
  console.log("Connected.");
}
