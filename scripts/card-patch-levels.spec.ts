/**
 * Patch note card tips play base as-is -> to-be, then upgraded as-is -> to-be, keeping only
 * the level whose card face (text, cost, keywords) the patch changed.
 * Run: npx tsx scripts/card-patch-levels.spec.ts
 */
import assert from "node:assert/strict";
import { cardPatchChangedLevels } from "../src/lib/codex-card-description";
import { getCodexCards } from "../src/lib/codex-data";
import { compareVersions, latestPatchVersion, reconstructEntityAtVersion } from "../src/lib/entity-versioning";
import { getEntityVersionDiffs, getSTS2Patches } from "../src/lib/data";

async function main() {
  const [cards, versionDiffs, patches] = await Promise.all([
    getCodexCards({ includeDeprecated: true }),
    getEntityVersionDiffs("kor"),
    getSTS2Patches(),
  ]);
  // The tip compares a patch with the build before it on the same channel, as the renderer does.
  const levels = (id: string, version: string) => {
    const patch = patches.find((item) => item.version === version)!;
    const earlier = patches.filter((item) => compareVersions(item.version, version) < 0);
    const previous = latestPatchVersion(earlier.filter((item) => item.channel === patch.channel)) || latestPatchVersion(earlier);
    const card = cards.find((item) => item.id === id)!;
    const at = (target: string) => reconstructEntityAtVersion(card, "card", target, "0.115.0", versionDiffs, patches);
    return cardPatchChangedLevels(at(previous), at(version));
  };

  // Only the upgrade moved (1 -> 2 cards).
  assert.deepEqual(levels("SCULPTING_STRIKE", "0.115.0"), [1]);
  // The base fell to 12 while the upgrade stays 14.
  assert.deepEqual(levels("HOBBLING_SHOT", "0.115.0"), [0]);
  // Both rose.
  assert.deepEqual(levels("BLIGHT_STRIKE", "0.115.0"), [0, 1]);
  // Base text changed, and the upgrade now lowers cost instead of adding energy.
  assert.deepEqual(levels("YAH", "0.115.0"), [0, 1]);
  // Cost and keywords count: Locked In now costs 0 with Exhaust; its upgrade reads as before.
  assert.deepEqual(levels("LOCKED_IN", "0.115.0"), [0]);
  // 16 -> 15 Block with the upgrade +4 -> +5: Reflect+ still reads 20.
  assert.deepEqual(levels("REFLECT", "0.107.0"), [0]);
  // A var rename with the same text (Repeat -> HitCount) shows nothing.
  assert.deepEqual(levels("PECK", "0.113.0"), []);

  console.log("card-patch-levels.spec.ts: ok");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
