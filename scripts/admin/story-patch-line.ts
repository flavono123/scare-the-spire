/**
 * The patch-note-revision skill's Step 4 (community stories that point at a drifted patch line id),
 * through scripts/admin/admin-writes.ts: both D1 databases.
 *
 *   pnpm exec tsx scripts/admin/story-patch-line.ts find --old <old-id>
 *   pnpm exec tsx scripts/admin/story-patch-line.ts relink --old <old-id> --new <new-id> --entity-type <type> --entity-id <id>
 *   options: --dry-run (relink: read write.paused, print, write nothing); --local (the wrangler dev D1)
 *
 * Exit 0 done, 1 refused or failed, 2 bad arguments.
 */
import { adminDeps } from "./admin-deps";
import { findStoriesByPatchLine, relinkStoryPatchLine } from "./admin-writes";
import { cliArgs, d1Mode, flag, option, runCli } from "./cli";

function usage(message: string): never {
  console.error(message);
  console.error([
    "Usage:",
    "  tsx scripts/admin/story-patch-line.ts find --old <old-id> [--local]",
    "  tsx scripts/admin/story-patch-line.ts relink --old <old-id> --new <new-id> --entity-type <type> --entity-id <id> [--dry-run] [--local]",
  ].join("\n"));
  process.exit(2);
}

runCli(async () => {
  const argv = cliArgs();
  const [command] = argv;
  const oldId = option(argv, "--old") ?? usage("--old is required");
  const deps = adminDeps({ mode: d1Mode(argv, usage), dryRun: flag(argv, "--dry-run"), log: (line) => console.log(line) });
  if (command === "find") {
    const rows = await findStoriesByPatchLine(deps, oldId);
    if (rows.length) console.table(rows);
    else console.log("no story points at it");
    return;
  }
  if (command === "relink") {
    const result = await relinkStoryPatchLine(deps, {
      oldId,
      newId: option(argv, "--new") ?? usage("--new is required"),
      entityType: option(argv, "--entity-type") ?? usage("--entity-type is required"),
      entityId: option(argv, "--entity-id") ?? usage("--entity-id is required"),
    });
    if (result.dryRun) {
      console.log("dry run: nothing written");
      return;
    }
    if (result.relinked.length) console.table(result.relinked);
    console.log("done");
    return;
  }
  usage("command must be find or relink");
});
