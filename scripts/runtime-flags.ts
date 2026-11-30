/**
 * Reads and changes the Worker's runtime flags in D1 (`runtime_flags`), logging
 * every change in `runtime_flag_events`. Since step 7 of the Supabase exit the
 * only flag is the write kill switch:
 *
 * Usage:
 *   tsx scripts/runtime-flags.ts list --env testbed|production --remote|--local
 *   tsx scripts/runtime-flags.ts set write.paused on|off --env testbed|production --remote|--local --note "why"
 *
 * write.paused = on answers every /api/write/* with 503 write_paused and Retry-After; the browser
 * resends after that delay.
 *
 * The target must be named: wrangler 4's `d1 execute` defaults to the local
 * file, so a change that forgot --remote would "succeed" without touching
 * Cloudflare. Changing production also needs --confirm-production, and only
 * after the user approves. Workers pick a change up within about 30 s.
 */
import { spawnSync } from "node:child_process";

import { checkFlagSet, KNOWN_KEYS } from "./runtime-flag-keys";

type Target = { env: "testbed" | "production"; remote: boolean };

const DATABASES = { testbed: "slseoun-testbed", production: "slseoun-prod" } as const;

function usage(message?: string): never {
  if (message) console.error(message);
  console.error([
    "Usage:",
    "  tsx scripts/runtime-flags.ts list --env testbed|production --remote|--local",
    "  tsx scripts/runtime-flags.ts set write.paused on|off --env testbed|production --remote|--local --note \"why\" [--confirm-production]",
    `Keys: ${[...KNOWN_KEYS.keys()].join(", ")}`,
  ].join("\n"));
  process.exit(2);
}

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function execute(target: Target, sql: string): unknown {
  const args = ["exec", "wrangler", "d1", "execute", "DB", target.remote ? "--remote" : "--local", "--yes", "--json", "--command", sql];
  if (target.env === "testbed") args.push("--env", "testbed");
  const result = spawnSync("pnpm", args, { encoding: "utf8", env: { ...process.env, WRANGLER_WRITE_LOGS: "0" } });
  if (result.status !== 0) {
    console.error(result.stderr || result.stdout);
    process.exit(result.status ?? 1);
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    return result.stdout;
  }
}

function rows(output: unknown, index: number): Record<string, unknown>[] {
  if (!Array.isArray(output)) return [];
  const entry = output[index] as { results?: Record<string, unknown>[] } | undefined;
  return entry?.results ?? [];
}

function main() {
  const argv = process.argv.slice(2);
  // `pnpm flags -- set …` passes the separator through.
  if (argv[0] === "--") argv.shift();
  const [command, ...rest] = argv;
  const env = option(rest, "--env");
  if (env !== "testbed" && env !== "production") usage("--env testbed or --env production is required");
  const remote = rest.includes("--remote");
  const local = rest.includes("--local");
  if (remote === local) usage("name the target: --remote (Cloudflare) or --local (wrangler dev)");
  const target: Target = { env, remote };
  const where = `${DATABASES[env]}${remote ? " (remote)" : " (local)"}`;
  console.log(`target: ${where}`);

  if (command === "list") {
    const output = execute(
      target,
      "SELECT key, value, updated_at, note FROM runtime_flags ORDER BY key; " +
        "SELECT key, value, at, note FROM runtime_flag_events ORDER BY id DESC LIMIT 10;",
    );
    console.log(`runtime_flags in ${where}:`);
    console.table(rows(output, 0));
    console.log("last changes:");
    console.table(rows(output, 1));
    return;
  }

  if (command === "set") {
    const [key, value] = rest;
    const checked = checkFlagSet(key, value, {
      env,
      remote,
      confirmProduction: rest.includes("--confirm-production"),
    });
    if (!checked.ok) usage(checked.message);
    const note = (option(rest, "--note") ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 200);
    if (!note) usage("--note is required");
    const at = new Date().toISOString();
    execute(
      target,
      `INSERT INTO runtime_flags (key, value, updated_at, note) VALUES (${sqlString(key)}, ${sqlString(value)}, ${sqlString(at)}, ${sqlString(note)}) ` +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, note = excluded.note; " +
        `INSERT INTO runtime_flag_events (key, value, at, note) VALUES (${sqlString(key)}, ${sqlString(value)}, ${sqlString(at)}, ${sqlString(note)});`,
    );
    const readBack = rows(execute(target, `SELECT key, value, updated_at, note FROM runtime_flags WHERE key = ${sqlString(key)};`), 0)[0];
    if (readBack?.value !== value || readBack?.updated_at !== at) {
      console.error(`read-back mismatch in ${where}:`, readBack);
      process.exit(1);
    }
    console.log(`${key} = ${value} in ${where} at ${at}. Workers pick it up within about 30 s.`);
    return;
  }

  usage();
}

main();
