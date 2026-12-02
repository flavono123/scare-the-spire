import { readdirSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

// Workers platform limit: uncompressed upload size, the same on Free and Paid; gzip is not limited.
const limitKiB = Number(process.env.CLOUDFLARE_WORKER_SIZE_LIMIT_KIB ?? 64 * 1024);
// The static-only main Worker is ~tens of KiB; a jump past this budget means a
// renderer or a large dependency slipped into the Worker bundle.
const budgetKiB = Number(process.env.CLOUDFLARE_WORKER_SIZE_BUDGET_KIB ?? 256);
const outDir = process.env.CLOUDFLARE_WORKER_SIZE_OUTDIR
  ?? path.join(os.tmpdir(), `sts-worker-size-check-${process.pid}`);

if (!Number.isFinite(limitKiB) || limitKiB <= 0) {
  throw new Error(`Invalid CLOUDFLARE_WORKER_SIZE_LIMIT_KIB: ${process.env.CLOUDFLARE_WORKER_SIZE_LIMIT_KIB}`);
}
if (!Number.isFinite(budgetKiB) || budgetKiB <= 0) {
  throw new Error(`Invalid CLOUDFLARE_WORKER_SIZE_BUDGET_KIB: ${process.env.CLOUDFLARE_WORKER_SIZE_BUDGET_KIB}`);
}

rmSync(outDir, { recursive: true, force: true });

const result = spawnSync(
  "pnpm",
  [
    "exec",
    "wrangler",
    "deploy",
    "--config",
    "wrangler.jsonc",
    "--env=",
    "--dry-run",
    "--outdir",
    outDir,
  ],
  {
    encoding: "utf8",
    env: { ...process.env, WRANGLER_WRITE_LOGS: process.env.WRANGLER_WRITE_LOGS ?? "0" },
  },
);

const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
process.stdout.write(result.stdout ?? "");
process.stderr.write(result.stderr ?? "");

if (result.error) {
  throw result.error;
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const match = output.match(/Total Upload:\s*([\d.]+)\s+KiB\s*\/\s*gzip:\s*([\d.]+)\s+KiB/);
if (!match) {
  console.error("Could not parse Wrangler dry-run upload size.");
  process.exit(1);
}

const totalKiB = Number(match[1]);
const gzipKiB = Number(match[2]);
if (!Number.isFinite(totalKiB) || !Number.isFinite(gzipKiB)) {
  console.error(`Invalid Wrangler dry-run upload size: ${match[0]}`);
  process.exit(1);
}

// The same-origin API calls PostgREST with fetch; supabase-js in the Worker
// means a client module leaked into an /api import (docs/supabase-exit/STEP1_DESIGN.md 5).
const bundle = readdirSync(outDir)
  .filter((file) => /\.(?:js|mjs)$/.test(file))
  .map((file) => readFileSync(path.join(outDir, file), "utf8"))
  .join("\n");
if (/GoTrueClient|SupabaseClient|@supabase\/|realtime-js/.test(bundle)) {
  console.error("The main Worker bundle contains supabase-js. Keep @supabase/supabase-js out of workers/ imports.");
  process.exit(1);
}

console.log(`Cloudflare Worker upload size: ${totalKiB.toFixed(2)} KiB / gzip ${gzipKiB.toFixed(2)} KiB`);
console.log(`Cloudflare Worker size limit (uncompressed): ${limitKiB.toFixed(2)} KiB`);
console.log(`Cloudflare Worker gzip size budget: ${budgetKiB.toFixed(2)} KiB`);

if (totalKiB > limitKiB) {
  console.error(`Cloudflare Worker upload size exceeds the platform limit by ${(totalKiB - limitKiB).toFixed(2)} KiB.`);
  process.exit(1);
}

if (gzipKiB > budgetKiB) {
  console.error(
    `Cloudflare Worker gzip upload size exceeds the static Worker budget by ${(gzipKiB - budgetKiB).toFixed(2)} KiB. `
    + "Check what the main Worker imports, or raise CLOUDFLARE_WORKER_SIZE_BUDGET_KIB deliberately.",
  );
  process.exit(1);
}
