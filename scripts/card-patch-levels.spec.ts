/**
 * Patch note card tips play base as-is -> to-be, then upgraded as-is -> to-be, keeping only
 * the level the patch changed, and paint the numbers it moved.
 * Run: npx tsx scripts/card-patch-tones.spec.ts
 */
import assert from "node:assert/strict";
import { cardPatchChangedLevels, cardPatchTones, renderCardDescription } from "../src/lib/codex-card-description";
import { getCodexCards } from "../src/lib/codex-data";
import { versionCodexEntity } from "../src/lib/codex-versioning";
import { getEntityVersionDiffs, getSTS2Patches } from "../src/lib/data";

const flat = (text: string) => text.replace(/\s+/g, " ");

async function main() {
  const [cards, versionDiffs, patches] = await Promise.all([getCodexCards(), getEntityVersionDiffs("kor"), getSTS2Patches()]);
  const pair = (id: string) => {
    const toBe = cards.find((item) => item.id === id)!;
    const asIs = versionCodexEntity(toBe, "card", { currentVersion: "0.115.0", versionDiffs, patches, selectedVersion: "0.114.0" })!;
    const toBeText = (level: number) => flat(renderCardDescription(toBe, { upgradeLevel: level, patchTones: cardPatchTones(asIs, toBe, level) }));
    return { levels: cardPatchChangedLevels(asIs, toBe), toBeText };
  };

  // Only the upgrade moved (1 -> 2 cards): only the upgraded pair plays.
  const sculpting = pair("SCULPTING_STRIKE");
  assert.deepEqual(sculpting.levels, [1]);
  assert.match(sculpting.toBeText(1), /카드 \[green\]2\[\/green\]장에/);

  // The base fell, the upgrade stayed: only the base pair plays, in red.
  const hobbling = pair("HOBBLING_SHOT");
  assert.deepEqual(hobbling.levels, [0]);
  assert.match(hobbling.toBeText(0), /피해를 \[red\]12\[\/red\]/);

  // Both rose: all four steps play.
  const blight = pair("BLIGHT_STRIKE");
  assert.deepEqual(blight.levels, [0, 1]);
  assert.match(blight.toBeText(0), /\[green\]9\[\/green\]/);
  assert.match(blight.toBeText(1), /\[green\]11\[\/green\]/);

  // Cost and keywords count: Locked In now costs 0 with Exhaust, its upgrade (cost 0, no Exhaust) is as before.
  assert.deepEqual(pair("LOCKED_IN").levels, [0]);

  // Unpainted cards read as before.
  const strike = cards.find((card) => card.id === "STRIKE_IRONCLAD")!;
  assert.equal(renderCardDescription(strike, { patchTones: {} }), renderCardDescription(strike));

  console.log("card-patch-tones.spec.ts: ok");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
