/**
 * The real stores behind scripts/admin/admin-writes.ts and admin-reads.ts: each env's D1 through
 * wrangler (scripts/lib/d1-remote.ts). Node only: never import it from client code.
 */
import { adminD1Mode, wranglerD1, type D1EnvName, type D1Mode, type D1Remote } from "../lib/d1-remote";
import type { AdminDeps } from "./admin-writes";

export function adminDeps(options: { mode?: D1Mode; dryRun?: boolean; log?: (line: string) => void } = {}): AdminDeps {
  const mode = options.mode ?? adminD1Mode();
  const cache = new Map<D1EnvName, D1Remote>();
  return {
    d1(env) {
      let remote = cache.get(env);
      if (!remote) {
        remote = wranglerD1(env, mode);
        cache.set(env, remote);
      }
      return remote;
    },
    dryRun: options.dryRun,
    log: options.log,
  };
}
