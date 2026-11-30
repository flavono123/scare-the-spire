import assert from "node:assert/strict";
import cases from "./fixtures/puzzlebox-score-cases.json";
import {
  betaQuizMaxScore,
  betaQuizSpeedBonus,
  CONNECTIONS_MAX_SCORE,
  scoreBetaQuiz,
  scoreConnections,
  type BetaQuizRun,
  type ConnectionsRun,
  INKY_HINT_KEYS,
  INKY_HINT_POINTS,
  INKY_LIVES,
  INKY_MAX_SCORE,
  inkyLivesLeft,
  scoreInky,
  type InkyRun,
} from "../src/lib/vexing-puzzlebox-score";
import { scoreLines, totalScore } from "../src/lib/blank-card";
import { puzzleboxScoreRun, PuzzleboxRunError } from "../workers/api/d1-write/puzzlebox-score";

// The same cases run against submit_puzzlebox_run's scorer in Supabase, so the page and
// the server agree on every score. Error cases are runs only the server refuses.
type ScoreCase = {
  name: string;
  game: "connections" | "beta-quiz";
  run: ConnectionsRun | BetaQuizRun;
  score?: number;
  perfect?: boolean;
  error?: boolean;
};

let checked = 0;
for (const item of cases as ScoreCase[]) {
  if (item.error) continue;
  const result = item.game === "connections"
    ? scoreConnections(item.run as ConnectionsRun)
    : scoreBetaQuiz(item.run as BetaQuizRun);
  assert.equal(result.total, item.score, `${item.name}: score`);
  assert.equal(result.perfect, item.perfect, `${item.name}: perfect`);
  assert.equal(result.total, Math.max(0, result.parts.reduce((sum, part) => sum + part.points, 0)), `${item.name}: parts add up`);
  checked += 1;
}

assert.equal(Math.max(...(cases as ScoreCase[]).filter((item) => item.game === "connections").map((item) => item.score ?? 0)), CONNECTIONS_MAX_SCORE);
// Five fast right answers with only one name shown, a streak of three, no life lost.
assert.equal(betaQuizMaxScore(5), 5 * (10 + 10 + 7) + 3 * 2 + 3 * 5);
assert.equal(CONNECTIONS_MAX_SCORE, 145);
assert.equal(betaQuizSpeedBonus(0), 10);
assert.equal(betaQuizSpeedBonus(10000), 0);
assert.equal(betaQuizSpeedBonus(Number.POSITIVE_INFINITY), 0);
for (let ms = 0; ms < 11000; ms += 37) {
  assert.ok(betaQuizSpeedBonus(ms) >= betaQuizSpeedBonus(ms + 37), `speed bonus never rises with time (${ms} ms)`);
}

// 잉크투성이: the score board's lines, the ranking total and the Worker's scorer agree on every run.
let inky = 0;
for (const hintCount of [0, 1, 2, 4]) {
  for (const words of [0, 1, 3, 8, 12]) {
    for (const misses of [0, 1, 2, 3]) {
      for (const guesses of [0, 1, 2, 3]) {
        for (const solved of [true, false]) {
          const run: InkyRun = { hints: [...INKY_HINT_KEYS].slice(0, hintCount), words, misses, guesses, solved };
          let server: ReturnType<typeof puzzleboxScoreRun> | null = null;
          try {
            server = puzzleboxScoreRun("inky", run);
          } catch (error) {
            assert.ok(error instanceof PuzzleboxRunError);
          }
          const lost = misses + guesses - (solved ? 1 : 0);
          const possible = misses <= words && (solved ? guesses >= 1 && lost < INKY_LIVES : lost === INKY_LIVES);
          assert.equal(server !== null, possible, `inky ${JSON.stringify(run)}: accepted`);
          if (!server) continue;
          const page = scoreInky(run);
          const lines = scoreLines(
            { solved, hintsUsed: run.hints, attempts: words, submissions: guesses, livesLeft: inkyLivesLeft(run) },
            INKY_HINT_POINTS,
          );
          assert.equal(page.total, totalScore(lines), `inky ${JSON.stringify(run)}: board`);
          assert.equal(server.score, page.total, `inky ${JSON.stringify(run)}: server`);
          assert.equal(server.perfect, page.perfect);
          assert.ok(page.total <= INKY_MAX_SCORE);
          inky += 1;
        }
      }
    }
  }
}
assert.equal(scoreInky({ hints: [], words: 0, misses: 0, guesses: 1, solved: true }).total, INKY_MAX_SCORE);
assert.equal(INKY_MAX_SCORE, 1300);
// Korean and English runs share a board and score the same; the language is only kept.
const english = puzzleboxScoreRun("inky", { hints: ["cost"], words: 2, misses: 1, guesses: 1, solved: true, lang: "eng" });
assert.equal(english.score, puzzleboxScoreRun("inky", { hints: ["cost"], words: 2, misses: 1, guesses: 1, solved: true }).score);
assert.equal(english.run.lang, "eng");
// The page's game locale rides along for the rankings' flag: a Japanese page plays English.
assert.equal(english.run.locale, "eng", "the locale defaults to the language");
assert.equal(puzzleboxScoreRun("inky", { hints: [], words: 1, misses: 0, guesses: 1, solved: true, lang: "eng", locale: "jpn" }).run.locale, "jpn");
for (const bad of [
  { hints: ["cost", "cost"], words: 1, misses: 0, guesses: 1, solved: true },
  { hints: ["mana"], words: 1, misses: 0, guesses: 1, solved: true },
  { hints: [], words: 1, misses: 0, guesses: 1, solved: true, lang: "jpn" },
  { hints: [], words: 1, misses: 0, guesses: 1, solved: true, lang: "kor", locale: "jpn" },
  { hints: [], words: 1, misses: 0, guesses: 1, solved: true, lang: "eng", locale: "kor" },
  { hints: [], words: 1, misses: 0, guesses: 1, solved: true, lang: "eng", locale: "xx" },
]) {
  assert.throws(() => puzzleboxScoreRun("inky", bad), PuzzleboxRunError);
}

console.log(`vexing-puzzlebox-score: ${checked} scored cases, ${inky} 잉크투성이 runs`);
