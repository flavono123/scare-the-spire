import assert from "node:assert/strict";
import { cardKey, decodeShare, encodeShare, openPuzzleCount, puzzleDate, puzzleOfDate } from "../src/lib/inky-daily";
import { getCodexCards } from "../src/lib/codex-data";
import {
  SCORE,
  cardText,
  conflicts,
  isBlankCardAnswer,
  hintPoints,
  isRefusedProposal,
  matchProposal,
  fragmentAt,
  fragmentFromText,
  randomFragment,
  replayRound,
  scoreLines,
  totalScore,
} from "../src/lib/blank-card";

async function main() {
  const cards = await getCodexCards({ gameLocale: "kor" });
  const byId = new Map(cards.map((card) => [card.id, card]));
  const pool = cards.filter(isBlankCardAnswer);
  assert.ok(pool.some((card) => card.color === "curse"), "curses are answers");
  assert.ok(pool.some((card) => card.color === "token"), "tokens are answers");
  assert.ok(!pool.some((card) => card.rarity === "고대의 존재"), "ancient cards are left out");

  const bludgeon = cardText(byId.get("BLUDGEON")!);
  assert.equal(bludgeon.plain, "피해를 32 줍니다.");
  assert.deepEqual(matchProposal(bludgeon, "피해"), [0, 1]);
  assert.deepEqual(matchProposal(bludgeon, "방어도"), []);

  // Keyword lines and energy icons are part of the text, with their own slots.
  const adrenaline = cardText(byId.get("ADRENALINE")!);
  assert.ok(adrenaline.slots.some((slot) => slot.slot === "k:소멸"));
  assert.equal(matchProposal(adrenaline, "에너지").length, 1);
  assert.ok(matchProposal(adrenaline, "소멸").length > 0);
  // A space in a proposal also matches a written line break.
  const abundance = cardText(byId.get("ABUNDANCE") ?? pool.find((card) => card.description.includes("\n"))!);
  const [first, second] = abundance.plain.split("\n");
  const across = `${first.split(" ").at(-1)} ${second.split(" ")[0]}`;
  assert.ok(matchProposal(abundance, across).length > 0, across);

  const strike = byId.get("BLUDGEON")!;
  assert.deepEqual(conflicts(strike, bludgeon, { hints: { cost: "9" }, present: [], absent: [], wrongGuesses: [] }), ["cost"]);
  assert.deepEqual(conflicts(strike, bludgeon, { hints: {}, present: ["피해"], absent: ["방어도"], wrongGuesses: [] }), []);
  assert.deepEqual(conflicts(strike, bludgeon, { hints: {}, present: [], absent: ["피해"], wrongGuesses: ["BLUDGEON"] }), ["text", "guessed"]);

  // Unused hints are worth more the more they would have told: the character splits the pool most.
  const points = hintPoints(pool);
  assert.ok(points.color > points.cost && points.color > points.type, JSON.stringify(points));
  assert.equal(new Set(Object.values(points)).size, 4, `no two hints tie: ${JSON.stringify(points)}`);
  const best = scoreLines({ solved: true, hintsUsed: [], attempts: 0, submissions: 1, livesLeft: 3 }, points);
  assert.ok(best.some((line) => line.key === "hole-in-one"));
  assert.equal(best.find((line) => line.hint === "cost")?.label, "에너지");
  assert.equal(totalScore(best), SCORE.solved + Object.values(points).reduce((a, b) => a + b, 0) + 3 * SCORE.life + SCORE.attemptCap + SCORE.holeInOne);
  const hinted = scoreLines({ solved: true, hintsUsed: ["color"], attempts: 2, submissions: 2, livesLeft: 2 }, points);
  assert.ok(!hinted.some((line) => line.hint === "color") && !hinted.some((line) => line.key === "hole-in-one"));
  // Attempts spend a fixed allowance and stop at 0: 8 and 10 attempts both score nothing.
  const attemptLine = (attempts: number) => scoreLines({ solved: true, hintsUsed: [], attempts, submissions: 1, livesLeft: 1 }, points).find((line) => line.key === "attempts")?.value;
  assert.equal(attemptLine(3), SCORE.attemptCap - 3 * SCORE.attempt);
  assert.equal(attemptLine(8), 0);
  assert.equal(attemptLine(10), 0);
  assert.equal(totalScore(scoreLines({ solved: false, hintsUsed: [], attempts: 9, submissions: 3, livesLeft: 0 }, points)), 0);

  // One syllable and near-universal endings are refused; content words are not.
  const texts = pool.map((card) => cardText(card));
  assert.ok(isRefusedProposal("다", texts));
  assert.ok(isRefusedProposal("3", texts));
  assert.ok(isRefusedProposal("A", texts));
  assert.ok(isRefusedProposal("니다", texts));
  assert.ok(!isRefusedProposal("습니다", texts));
  assert.ok(!isRefusedProposal("피해", texts));
  // The opening fragment: 3 letters, spaces between them don't count, and saying it lights exactly those letters.
  const backflip = cardText(byId.get("BACKFLIP")!);
  for (let i = 0; i < 300; i += 1) {
    const fragment = randomFragment(backflip);
    assert.equal(fragment.offsets.length, 3, JSON.stringify(fragment));
    assert.ok(fragment.offsets.every((offset) => /[가-힣0-9]/.test(backflip.plain[offset])), JSON.stringify(fragment));
    const lit = matchProposal(backflip, fragment.text);
    assert.ok(fragment.offsets.every((offset) => lit.includes(offset)), JSON.stringify(fragment));
  }
  // "다." ends the first sentence, so its 18 letters give 14 three-letter runs; the fourth (를, 5, 얻) reaches across two spaces.
  assert.equal(randomFragment(backflip, () => 3.5 / 14).text, "를 5 얻");
  // A saved round replays to the same lives and status.
  const bText = cardText(byId.get("BLUDGEON")!);
  const opening = fragmentFromText(bText, "피해")!;
  const lostRound = replayRound(bText, "BLUDGEON", opening, ["피해", "방어도", "취약"], ["BASH", "STRIKE"]);
  assert.equal(lostRound.status, "lost");
  assert.equal(lostRound.livesLeft, 0);
  const wonRound = replayRound(bText, "BLUDGEON", opening, ["방어도"], ["BLUDGEON"]);
  assert.deepEqual([wonRound.status, wonRound.livesLeft], ["won", 2]);

  // Shared fragments round-trip through their span, and the 24-bit card keys never collide.
  assert.equal(new Set(pool.map((card) => cardKey(card.id))).size, pool.length);
  const span = { start: opening.offsets[0], length: opening.offsets.at(-1)! - opening.offsets[0] + 1 };
  assert.deepEqual(fragmentAt(bText, span.start, span.length)?.offsets, opening.offsets);
  const shared = { lang: "kor" as const, cardKey: cardKey("BLUDGEON"), start: span.start, length: span.length, sharedAt: Date.parse("2026-11-29T06:31:00Z") };
  const code = encodeShare(shared);
  assert.equal(code.length, 12);
  assert.ok(!code.includes("BLUDGEON"));
  assert.deepEqual(decodeShare(code), shared);
  assert.equal(decodeShare("AAAAAAAAAAAA"), null);
  const englishShare = { ...shared, lang: "eng" as const };
  assert.deepEqual(decodeShare(encodeShare(englishShare)), englishShare);

  // English: whole words in any case, three letters or more, numbers never inside longer ones.
  const engCards = (await getCodexCards({ gameLocale: "eng" })).filter(isBlankCardAnswer);
  const engTexts = engCards.map((card) => cardText(card, "eng"));
  const engBludgeon = cardText(engCards.find((card) => card.id === "BLUDGEON")!, "eng");
  assert.equal(engBludgeon.plain, "Deal 32 damage.");
  assert.deepEqual(matchProposal(engBludgeon, "DEAL"), [0, 1, 2, 3]);
  assert.deepEqual(matchProposal(engBludgeon, "dam"), []);
  assert.deepEqual(matchProposal(engBludgeon, "3"), []);
  assert.equal(matchProposal(engBludgeon, "32 damage").length, 8);
  assert.ok(isRefusedProposal("de", engTexts));
  assert.ok(!isRefusedProposal("Deal", engTexts));
  const engBackflip = cardText(engCards.find((card) => card.id === "BACKFLIP")!, "eng");
  for (let i = 0; i < 50; i += 1) {
    const words = randomFragment(engBackflip).text.split(" ");
    assert.equal(words.length, 1, words.join(" "));
  }

  // Launch day opens #1-#8 (the 7 days before and the day itself) at midnight KST, then one a day.
  assert.equal(openPuzzleCount(Date.parse("2026-11-28T14:59:00Z"), 656), 0);
  assert.equal(openPuzzleCount(Date.parse("2026-11-28T15:00:00Z"), 656), 8);
  assert.equal(openPuzzleCount(Date.parse("2026-11-30T15:00:00Z"), 656), 10);
  assert.equal(puzzleDate(1), "2026-11-22");
  assert.equal(puzzleDate(8), "2026-11-29");
  assert.equal(puzzleOfDate("2026-11-29"), 8);
  assert.equal(puzzleOfDate("2026-11-21"), null);
  assert.equal(puzzleOfDate("2026-02-30"), null);

  console.log(`blank-card selfcheck ok (${pool.length} answers)`);
}

main();
