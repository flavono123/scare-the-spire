import type { HintKey } from "@/lib/blank-card";
import type { RunDisplay } from "@/lib/vexing-puzzlebox-score";

const STORAGE_KEY = "sts-vexing-puzzlebox-v1";

export type ConnectionsProgress = {
  /** Levels of each submitted group's members, in submit order. */
  guesses: number[][];
  /** Member keys of each submitted group, to refuse a repeated guess. Missing in older saves. */
  guessKeys?: string[][];
  solvedLevels: number[];
  mistakes: number;
  /** Times this puzzle was started over, which Vakuu counts. */
  retries?: number;
  /** Potion belt slots still holding a rock. Missing in older saves means a full belt. */
  potions?: boolean[];
  /** Rocks thrown at the board this run; discarded rocks do not count. */
  rocksThrown?: number;
  /** Everything put on screen since the run began, for the display bonus. */
  shown?: RunDisplay;
};

/** A 잉크투성이 round as played so far; lives, attempts and status replay from it. */
export type InkyProgress = {
  proposals: string[];
  /** Card ids submitted as the answer, the winning one included. */
  guesses: string[];
  hints: HintKey[];
};

/** The picture / game-language name / English name toggles, as last set. */
export type StoredItemDisplay = { token: boolean; local: boolean; original: boolean };

/** A board's best local score; retries never lower it. */
export type LocalBestScore = { best: number; perfect: boolean; last: number };

type VexingPuzzleboxRecord = {
  v: 1;
  connections: Record<string, ConnectionsProgress>;
  betaArtSets: Record<string, boolean[]>;
  /** Best scores by game, then board number. Missing in older saves. */
  scores?: Partial<Record<"connections" | "beta-quiz", Record<string, LocalBestScore>>>;
  /** Toggles by game locale, shared by both games and every board. Missing in older saves. */
  display?: Record<string, StoredItemDisplay>;
  /** 잉크투성이 rounds by puzzle number. Missing in older saves. */
  inky?: Record<string, InkyProgress>;
  /** English 잉크투성이 rounds: the same puzzles over other text, so their words never replay into the Korean ones. */
  inkyEng?: Record<string, InkyProgress>;
  /** The 잉크투성이 tutorial opened once on its own. */
  inkyTutorialSeen?: boolean;
};

function emptyRecord(): VexingPuzzleboxRecord {
  return { v: 1, connections: {}, betaArtSets: {} };
}

export function readLocalBestScores(game: "connections" | "beta-quiz"): Record<string, LocalBestScore> {
  return readVexingPuzzleboxRecord().scores?.[game] ?? {};
}

/** Keeps the higher score and remembers the latest one. Returns the updated scores. */
export function recordLocalScore(
  game: "connections" | "beta-quiz",
  board: number,
  score: number,
  perfect: boolean,
): Record<string, LocalBestScore> {
  let next: Record<string, LocalBestScore> = {};
  updateVexingPuzzleboxRecord((record) => {
    const scores = { ...(record.scores?.[game] ?? {}) };
    const previous = scores[board];
    scores[board] = previous && previous.best >= score
      ? { ...previous, last: score }
      : { best: score, perfect, last: score };
    record.scores = { ...record.scores, [game]: scores };
    next = scores;
  });
  return next;
}

const INKY_PROGRESS_KEY = { kor: "inky", eng: "inkyEng" } as const;

export function readInkyProgress(lang: "kor" | "eng"): Record<string, InkyProgress> {
  return readVexingPuzzleboxRecord()[INKY_PROGRESS_KEY[lang]] ?? {};
}

export function writeInkyProgress(lang: "kor" | "eng", puzzle: number, progress: InkyProgress): void {
  updateVexingPuzzleboxRecord((record) => {
    record[INKY_PROGRESS_KEY[lang]] = { ...record[INKY_PROGRESS_KEY[lang]], [puzzle]: progress };
  });
}

export function readInkyTutorialSeen(): boolean {
  return readVexingPuzzleboxRecord().inkyTutorialSeen === true;
}

export function markInkyTutorialSeen(): void {
  updateVexingPuzzleboxRecord((record) => {
    record.inkyTutorialSeen = true;
  });
}

export function readStoredItemDisplay(gameLocale: string): StoredItemDisplay | null {
  const stored = readVexingPuzzleboxRecord().display?.[gameLocale];
  if (!stored || typeof stored !== "object") return null;
  const { token, local, original } = stored;
  return typeof token === "boolean" && typeof local === "boolean" && typeof original === "boolean"
    ? { token, local, original }
    : null;
}

export function writeStoredItemDisplay(gameLocale: string, display: StoredItemDisplay): void {
  updateVexingPuzzleboxRecord((record) => {
    record.display = { ...record.display, [gameLocale]: display };
  });
}

export function readVexingPuzzleboxRecord(): VexingPuzzleboxRecord {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return emptyRecord();
    const parsed = JSON.parse(stored) as Partial<VexingPuzzleboxRecord>;
    if (parsed.v !== 1) return emptyRecord();
    return { ...emptyRecord(), ...parsed };
  } catch {
    return emptyRecord();
  }
}

export function updateVexingPuzzleboxRecord(
  update: (record: VexingPuzzleboxRecord) => void,
): void {
  try {
    const record = readVexingPuzzleboxRecord();
    update(record);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Play continues without saved progress when storage is blocked.
  }
}
