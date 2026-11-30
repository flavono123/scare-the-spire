import assert from "node:assert/strict";
import { anchoredOpening, cardText } from "../src/lib/blank-card";
import { seededRandom } from "../src/lib/beta-art-quiz";
import { puzzleSeed } from "../src/lib/inky-daily";
import { getInkyData } from "../src/lib/inky-data";

// Both languages open each daily puzzle on the same anchor of the same card.
async function main() {
  const [kor, eng] = await Promise.all([getInkyData("kor"), getInkyData("eng")]);
  assert.deepEqual(kor.schedule, eng.schedule);
  const korTexts = kor.cards.map((card) => cardText(card, "kor"));
  const engTexts = eng.cards.map((card) => cardText(card, "eng"));
  const korById = new Map(kor.cards.map((card) => [card.id, card]));
  const engById = new Map(eng.cards.map((card) => [card.id, card]));
  let none = 0;
  const show = process.argv.includes("--show");
  for (let i = 0; i < kor.anchors.length; i += 1) {
    assert.equal(kor.anchors[i] === null, eng.anchors[i] === null, `puzzle ${i + 1}`);
    if (!kor.anchors[i]) none += 1;
    if (show && i < 40) {
      const id = (await import("../data/vexing-puzzlebox/inky-schedule.json")).default.cards[i];
      const k = anchoredOpening(cardText(korById.get(id)!, "kor"), kor.anchors[i], korTexts, seededRandom(puzzleSeed(i + 1)));
      const e = anchoredOpening(cardText(engById.get(id)!, "eng"), eng.anchors[i], engTexts, seededRandom(puzzleSeed(i + 1)));
      console.log(i + 1, id, JSON.stringify(kor.anchors[i]), JSON.stringify(eng.anchors[i]), `「${k.text}」`, `「${e.text}」`);
    }
  }
  assert.ok(none < kor.anchors.length * 0.1, `${none} puzzles without an anchor`);
  console.log(`inky anchors ok (${kor.anchors.length - none}/${kor.anchors.length} anchored)`);
}

main();
