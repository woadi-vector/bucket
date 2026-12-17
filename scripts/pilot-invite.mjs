#!/usr/bin/env node
/**
 * Creates a pilot invite: one person, one link.
 *
 *   npm run pilot:invite -- "Missy"
 *
 * Makes a random session id and a random token, stores the person with the token's SHA-256
 * (never the token itself) in the pilot database, and prints their link. Open the link on each
 * device they use and the same budget follows them. To remove someone, delete their row.
 *
 * Add --dry-run to print the SQL without running it.
 */

import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
const name = args
  .filter((a) => a !== "--dry-run")
  .join(" ")
  .trim();
if (!name || name.length > 60 || /['"\\;]/.test(name)) {
  console.error('Usage: npm run pilot:invite -- "First name"   (letters, spaces and hyphens only)');
  process.exit(1);
}

const token = randomBytes(24).toString("base64url");
const tokenHash = createHash("sha256").update(token).digest("hex");
const sessionId = randomUUID();
const sql = `INSERT INTO pilot_people (session_id, token_hash, name, created_at) VALUES ('${sessionId}', '${tokenHash}', '${name}', ${Date.now()});`;

if (dry) {
  console.log(sql);
} else {
  // Through a file rather than --command: Windows shells split a quoted SQL argument apart.
  const file = `.pilot-invite-${sessionId}.sql`;
  writeFileSync(file, sql);
  try {
    execFileSync(
      "npx",
      [
        "wrangler",
        "d1",
        "execute",
        "bucket-pilot-db",
        "--remote",
        "--config",
        "wrangler.pilot.jsonc",
        "--file",
        file,
      ],
      { stdio: "inherit", shell: process.platform === "win32" },
    );
  } finally {
    rmSync(file, { force: true });
  }
}

console.log(
  `\nInvite for ${name}:\n\n  https://bucket-pilot.jason-wold.workers.dev/join/${token}\n`,
);
console.log("Send this link only to them. Anyone with it can open their budget.");
