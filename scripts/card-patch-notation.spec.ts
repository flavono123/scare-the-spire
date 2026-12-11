/**
 * Patch note card tips write numbers as base(upgraded) and paint what the patch moved.
 * Run: npx tsx scripts/card-patch-notation.spec.ts
 */
import assert from "node:assert/strict";
import { cardPatchNotationTones, renderCardDescription, renderCardPatchNotation } from "../src/lib/codex-card-description";
import { getCodexCards } from "../src/lib/codex-data";
import { versionCodexEntity } from "../src/lib/codex-versioning";
import { getEntityVersionDiffs, getSTS2Patches } from "../src/lib/data";

const flat = (text: string) => text.replace(/\s+/g, " ");

async function main() {
  const [cards, versionDiffs, patches] = await Promise.all([getCodexCards(), getEntityVersionDiffs("kor"), getSTS2Patches()]);
  const at = (id: string, version: string) => {
    const card = cards.find((item) => item.id === id)!;
    return version === "0.115.0" ? card : versionCodexEntity(card, "card", { currentVersion: "0.115.0", versionDiffs, patches, selectedVersion: version })!;
  };
  const pair = (id: string) => {
    const asIs = at(id, "0.114.0");
    const toBe = at(id, "0.115.0");
    return { asIs: flat(renderCardPatchNotation(asIs)), toBe: flat(renderCardPatchNotation(toBe, cardPatchNotationTones(asIs, toBe))) };
  };

  // Only the upgrade moved: the base card now shows it.
  const sculpting = pair("SCULPTING_STRIKE");
  assert.match(sculpting.asIs, /피해를 9\(12\) 줍니다/);
  assert.match(sculpting.asIs, /카드 1장에/);
  assert.match(sculpting.toBe, /카드 1\[green\]\(2\)\[\/green\]장에/);

  // The base fell, the upgrade stayed: only the base is red.
  const hobbling = pair("HOBBLING_SHOT");
  assert.match(hobbling.asIs, /피해를 13\(14\)/);
  assert.match(hobbling.toBe, /피해를 \[red\]12\[\/red\]\(14\)/);

  // Both rose.
  assert.match(pair("BLIGHT_STRIKE").toBe, /\[green\]9\[\/green\]\[green\]\(11\)\[\/green\]/);

  // Unchanged numbers stay plain; a card without an upgrade reads as before.
  const strike = cards.find((card) => card.id === "STRIKE_IRONCLAD")!;
  assert.match(flat(renderCardPatchNotation(strike)), /피해를 6\(9\) 줍니다/);
  const noUpgrade = cards.find((card) => !card.upgrade && card.descriptionRaw && !/IfUpgraded/.test(card.descriptionRaw))!;
  assert.equal(renderCardPatchNotation(noUpgrade), renderCardDescription(noUpgrade));

  console.log("card-patch-notation.spec.ts: ok");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
