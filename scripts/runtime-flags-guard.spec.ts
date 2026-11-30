/**
 * Step 7 (docs/SUPABASE_EXIT_PLAN.md 7.3): the flags CLI takes only the write kill switch, and the
 * Worker config carries none of the migration vars or the 1-minute cron.
 *
 * The CLI checks never reach wrangler: every spawned command leaves out --note, which the script
 * checks before any `d1 execute`, and names --local.
 *
 * Run: pnpm exec tsx scripts/runtime-flags-guard.spec.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { WRITE_PAUSED_KEY } from "../src/lib/write-source-flags";
import { checkFlagSet, KNOWN_KEYS, type FlagSetCheck } from "./runtime-flag-keys";

let checks = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    checks += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const TESTBED_REMOTE = { env: "testbed", remote: true, confirmProduction: false } as const;
const TESTBED_LOCAL = { env: "testbed", remote: false, confirmProduction: false } as const;

function message(result: FlagSetCheck): string {
  return result.ok ? "" : result.message;
}

/** Runs the flags CLI without --note, so it exits before any wrangler call. */
function cli(args: string[]) {
  const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/runtime-flags.ts", ...args], {
    encoding: "utf8",
    env: { ...process.env, WRANGLER_WRITE_LOGS: "0" },
  });
  return { status: result.status, stderr: result.stderr, stdout: result.stdout };
}

function main() {
  check("wrangler.jsonc: no migration vars, crons emptied, in production and testbed", () => {
    const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, ""));
    for (const [name, env] of [["production", config], ["testbed", config.env?.testbed]] as const) {
      for (const key of ["API_RUNTIME_FLAGS", "API_PATH_DEFAULT", "API_WRITE_MODE_DEFAULT", "API_WRITE_SOURCE_DEFAULT", "API_IDENTITY_MODE_DEFAULT"]) {
        assert.equal(env?.vars?.[key], undefined, `${name}: ${key}`);
      }
      // An empty list removes the deployed 1-minute trigger; a missing key would keep it.
      assert.deepEqual(env?.triggers, { crons: [] }, `${name}: triggers`);
    }
  });

  check("write.paused takes on and off; production needs the confirmation", () => {
    assert.deepEqual([...KNOWN_KEYS.keys()], [WRITE_PAUSED_KEY]);
    for (const value of ["on", "off"]) {
      assert.deepEqual(checkFlagSet(WRITE_PAUSED_KEY, value, TESTBED_REMOTE), { ok: true });
      assert.deepEqual(checkFlagSet(WRITE_PAUSED_KEY, value, TESTBED_LOCAL), { ok: true });
      assert.deepEqual(checkFlagSet(WRITE_PAUSED_KEY, value, { env: "production", remote: true, confirmProduction: true }), { ok: true });
    }
    const production = checkFlagSet(WRITE_PAUSED_KEY, "on", { env: "production", remote: true, confirmProduction: false });
    assert.match(message(production), /--confirm-production/);
    assert.equal(message(checkFlagSet(WRITE_PAUSED_KEY, "bogus", TESTBED_REMOTE)), "value for write.paused must be off, on");
  });

  check("the migration keys are unknown now", () => {
    for (const key of ["path.nav", "shadow.comments", "read.stories", "sync.enabled", "identity.mode", "write.comments", "source.comments", "mirror.enabled"]) {
      assert.equal(message(checkFlagSet(key, "on", TESTBED_REMOTE)), `unknown key: ${key}`);
    }
  });

  check("CLI: an unknown key stops before wrangler; write.paused reaches the note check", () => {
    const refused = cli(["set", "path.comments", "api", "--env", "testbed", "--local"]);
    assert.equal(refused.status, 2, refused.stderr);
    assert.match(refused.stderr, /unknown key: path\.comments/);
    const taken = cli(["set", WRITE_PAUSED_KEY, "on", "--env", "testbed", "--local"]);
    assert.equal(taken.status, 2, taken.stderr);
    assert.match(taken.stderr, /--note is required/);
  });

  console.log(`runtime-flags-guard spec passed (${checks} checks)`);
}

main();
