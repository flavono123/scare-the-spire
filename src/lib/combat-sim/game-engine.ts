/**
 * Dev-only bridge to scripts/sts2-combat-harness: the game's own combat engine (sts2.dll, headless) answering the
 * combat simulator's input JSON and script actions. One harness process lives across requests (and hot reloads);
 * requests are queued because it answers one JSON line per request line, in order.
 */
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

/** The build the harness compiles against (Sts2CombatHarness.csproj GameDir); the lab draws that version's assets. */
export const ENGINE_VERSION = "0.113.0";

const PROJECT = path.join(process.cwd(), "scripts/sts2-combat-harness");
const DLL = path.join(PROJECT, "bin/Release/net9.0/Sts2CombatHarness.dll");
const REQUEST_TIMEOUT_MS = 180_000;

interface Harness {
  child: ChildProcessWithoutNullStreams;
  startedAt: number;
  waiting: ((line: string) => void)[];
  queue: Promise<unknown>;
  stderr: string[];
}

const globalStore = globalThis as typeof globalThis & { __combatHarness?: Harness };

/** The .NET 9 muxer: DOTNET_PATH, then the per-user install, then PATH. */
function dotnet(): string {
  if (process.env.DOTNET_PATH) return process.env.DOTNET_PATH;
  const user = path.join(os.homedir(), ".dotnet/dotnet");
  return existsSync(user) ? user : "dotnet";
}

function newestSource(): number {
  return Math.max(...readdirSync(PROJECT)
    .filter((name) => name.endsWith(".cs") || name.endsWith(".csproj"))
    .map((name) => statSync(path.join(PROJECT, name)).mtimeMs));
}

/** Builds the harness when its DLL is missing or older than a source file. */
function ensureBuilt() {
  if (existsSync(DLL) && statSync(DLL).mtimeMs >= newestSource()) return;
  const result = spawnSync(dotnet(), ["build", "-c", "Release", PROJECT], { encoding: "utf8", timeout: 300_000 });
  if (result.status !== 0) {
    throw new Error(`combat harness build failed:\n${(result.stdout + result.stderr).split("\n").filter((l) => /error/i.test(l)).slice(0, 10).join("\n")}`);
  }
}

function start(): Harness {
  ensureBuilt();
  const child = spawn(dotnet(), [DLL], { cwd: PROJECT, stdio: ["pipe", "pipe", "pipe"] });
  const harness: Harness = { child, startedAt: Date.now(), waiting: [], queue: Promise.resolve(), stderr: [] };
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    // The game's Sentry initializer prints one non-JSON line first.
    if (!line.startsWith("{")) return;
    harness.waiting.shift()?.(line);
  });
  child.stderr.on("data", (chunk: Buffer) => {
    harness.stderr.push(chunk.toString());
    if (harness.stderr.length > 50) harness.stderr.shift();
  });
  child.on("exit", () => {
    if (globalStore.__combatHarness === harness) globalStore.__combatHarness = undefined;
    for (const resolve of harness.waiting.splice(0)) resolve(JSON.stringify({ ok: false, error: "combat harness exited" }));
  });
  return harness;
}

function harness(): Harness {
  const running = globalStore.__combatHarness;
  // An edited harness source means a rebuild and a fresh process (idle ones only; a busy one finishes first).
  if (running && running.waiting.length === 0 && newestSource() > running.startedAt) {
    running.child.kill();
    globalStore.__combatHarness = undefined;
  }
  globalStore.__combatHarness ??= start();
  return globalStore.__combatHarness;
}

/** Sends one request ({ op: "run" | "solve" | "ping", ... }) and resolves with the harness's reply. */
export function callGameEngine(request: Record<string, unknown>): Promise<Record<string, unknown>> {
  const h = harness();
  const next = h.queue.then(
    () =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => {
          // A hung request leaves the harness mid-combat; start over.
          h.child.kill();
          reject(new Error(`combat harness timed out:\n${h.stderr.slice(-5).join("")}`));
        }, REQUEST_TIMEOUT_MS);
        h.waiting.push((line) => {
          clearTimeout(timer);
          resolve(JSON.parse(line) as Record<string, unknown>);
        });
        h.child.stdin.write(`${JSON.stringify(request)}\n`);
      }),
  );
  h.queue = next.catch(() => undefined);
  return next;
}
