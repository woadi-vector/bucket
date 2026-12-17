#!/usr/bin/env node
/**
 * Builds the app and deploys it as the pilot Worker.
 *
 * The build always writes its Worker config (.output/server/wrangler.json) from wrangler.jsonc,
 * which is the public demo's. Deploying that as-is would put the pilot's code on the demo's
 * Worker and database. So after the build this swaps in the pilot's name, database and vars from
 * wrangler.pilot.jsonc, checks the swap took, and only then deploys.
 *
 *   npm run deploy:pilot
 */

import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const stripJsonc = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'])\/\/.*$/gm, "$1")
    .replace(/,(\s*[}\]])/g, "$1");

const pilot = JSON.parse(stripJsonc(readFileSync("wrangler.pilot.jsonc", "utf8")));

console.log("Building...");
execSync("npm run build", { stdio: "inherit" });

const outPath = ".output/server/wrangler.json";
const out = JSON.parse(readFileSync(outPath, "utf8"));
out.name = pilot.name;
out.vars = { ...pilot.vars };
out.d1_databases = pilot.d1_databases.map((d) => ({ ...d, migrations_dir: undefined }));
writeFileSync(outPath, JSON.stringify(out, null, 2));

const check = JSON.parse(readFileSync(outPath, "utf8"));
if (
  check.name !== "bucket-pilot" ||
  check.vars.PILOT_MODE !== "1" ||
  check.d1_databases[0].database_name !== "bucket-pilot-db"
) {
  console.error("The pilot config did not apply. Nothing was deployed.");
  process.exit(1);
}
console.log(`Deploying as ${check.name} on ${check.d1_databases[0].database_name}...`);
execSync(`npx wrangler deploy --config ${outPath}`, { stdio: "inherit" });
