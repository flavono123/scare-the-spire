// Pure rules of the 빈 카드 playtest (/dev/blank-card): answer pool, card text
// matching, hints, lives and score. No React, so scripts can check it.

import type { CodexCard } from "@/lib/codex-types";
import { INKY_SCORE } from "@/lib/vexing-puzzlebox-score";
import { parseDescription } from "@/lib/codex-card-description";
import {
  getCardDisplayKeywords,
  getCardKeywordDisplayText,
  splitCardDisplayKeywords,
} from "@/lib/sts2-card-keywords";

export const LIVES = 3;
export const HINTS = 3;
/**
 * Tunable playtest scoring. Unused hints share `hints` by how much each one would have told;
 * attempts take `attempt` each off `attemptCap`, down to 0.
 */
export const SCORE = {
  solved: INKY_SCORE.solved,
  hints: 400,
  life: INKY_SCORE.life,
  attemptCap: INKY_SCORE.wordCap,
  attempt: INKY_SCORE.word,
  holeInOne: INKY_SCORE.holeInOne,
} as const;
/** Point values a round is scored with; the score calculator edits a copy. */
export type ScoreTable = { solved: number; life: number; attemptCap: number; attempt: number; holeInOne: number };
/** A proposal that this share of the answer pool says gives positions away for free ("니다"). */
export const FREE_PROPOSAL_SHARE = 0.75;

/** The language a round is played in: Korean on the Korean pages, English everywhere else. */
export type InkyLang = "kor" | "eng";
export function inkyLang(gameLocale: string): InkyLang {
  return gameLocale === "kor" ? "kor" : "eng";
}
/** Fewest letters a proposal needs: an English letter tells far less than a Hangul syllable. */
export const MIN_PROPOSAL_LETTERS: Record<InkyLang, number> = { kor: 2, eng: 3 };

export type HintKey = "cost" | "color" | "rarity" | "type";
export const HINT_KEYS: readonly HintKey[] = ["cost", "color", "rarity", "type"];
export const HINT_LABELS: Record<InkyLang, Record<HintKey, string>> = {
  kor: { cost: "에너지", color: "캐릭터", rarity: "희귀도", type: "유형" },
  eng: { cost: "Energy", color: "Character", rarity: "Rarity", type: "Type" },
};
const SCORE_LABELS: Record<InkyLang, Record<"failed" | "solved" | "lives" | "attempts" | "hole-in-one", string>> = {
  kor: { failed: "실패", solved: "정답", lives: "라이프", attempts: "시도", "hole-in-one": "홀인원" },
  eng: { failed: "Failed", solved: "Solved", lives: "Lives", attempts: "Words", "hole-in-one": "Hole in one" },
};

const ANSWER_COLORS = new Set([
  "ironclad", "silent", "defect", "necrobinder", "regent", "fool", "colorless", "curse", "token",
]);

/** Character, colorless, curse and token cards. Ancient cards use another tile layout, which would give them away. */
export function isBlankCardAnswer(card: CodexCard): boolean {
  return ANSWER_COLORS.has(card.color) && card.rarity !== "고대의 존재";
}

/** The value a hint reveals, also used to rotate the blank card. "" is a card without an energy cost. */
export function hintValue(card: CodexCard, key: HintKey): string {
  if (key === "cost") return card.isXCost ? "X" : card.cost < 0 ? "" : String(card.cost);
  if (key === "color") return card.visualColor ?? card.color;
  if (key === "rarity") return card.rarity;
  return card.type;
}

// One unmatchable character per icon keeps text offsets aligned with the slots.
const ICON_CHAR = "￼";

export interface TextSlot {
  /** CardTile descriptionMask slot ("" for a line break). */
  slot: string;
  text: string;
  start: number;
  icon?: "energy" | "star";
}

export interface CardText {
  lang: InkyLang;
  slots: TextSlot[];
  plain: string;
  /** Offsets of icon characters, by icon kind. */
  icons: Record<"energy" | "star", number[]>;
}

/** Base card text in CardTile's plain render order (keywords, description, keywords), keyed by its mask slots. */
export function cardText(card: CodexCard, lang: InkyLang = "kor"): CardText {
  const { preDescriptionKeywords: pre, postDescriptionKeywords: post } = splitCardDisplayKeywords(
    getCardDisplayKeywords(card),
  );
  const parts = parseDescription(card.description);
  const slots: TextSlot[] = [];
  const icons: CardText["icons"] = { energy: [], star: [] };
  let plain = "";
  const push = (slot: string, text: string, icon?: TextSlot["icon"]) => {
    slots.push({ slot, text, start: plain.length, icon });
    if (icon) icons[icon].push(plain.length);
    plain += text;
  };
  const keyword = (kw: string, i: number) => {
    if (i > 0) push("", "\n");
    push(`k:${kw}`, `${getCardKeywordDisplayText(card, kw)}.`);
  };
  pre.forEach(keyword);
  if (pre.length > 0 && parts.length > 0) push("", "\n");
  parts.forEach((part, i) => {
    if (part.type === "newline") push("", "\n");
    else if (part.type === "energy" || part.type === "star") push(`d${i}`, ICON_CHAR, part.type);
    else push(`d${i}`, part.text);
  });
  if (post.length > 0) push("", "\n");
  post.forEach(keyword);
  return { lang, slots, plain, icons };
}

export interface Fragment {
  offsets: number[];
  /** The fragment as a proposal would say it ("도를 얻"). */
  text: string;
}

const LETTER = /[가-힣A-Za-z0-9]/;
const ENGLISH_WORD = /[A-Za-z0-9]+(?:['’][A-Za-z]+)*/g;

/**
 * How many units an opening shows: 3 Hangul syllables tell about as much as one English word,
 * so both languages start a daily puzzle from the same amount.
 */
export const OPENING_UNITS: Record<InkyLang, number> = { kor: 3, eng: 1 };

/** What an opening counts in: Hangul syllables (and digits) in Korean, whole words in English. Each unit is its offsets. */
export function textUnits(text: CardText): number[][] {
  if (text.lang === "eng") {
    return [...text.plain.matchAll(ENGLISH_WORD)].map((match) =>
      Array.from({ length: match[0].length }, (_, i) => (match.index ?? 0) + i));
  }
  const units: number[][] = [];
  for (let i = 0; i < text.plain.length; i += 1) {
    if (LETTER.test(text.plain[i])) units.push([i]);
  }
  return units;
}

/** Every run of `length` units with only spaces or line breaks between them; punctuation and icons end a run. */
function unitRuns(text: CardText, length: number): number[][] {
  const units = textUnits(text);
  const runs: number[][] = [];
  for (let start = 0; start + length <= units.length; start += 1) {
    const window = units.slice(start, start + length);
    if (window.every((unit, i) => i === 0 || /^\s*$/.test(text.plain.slice(window[i - 1].at(-1)! + 1, unit[0])))) {
      runs.push(window.flat());
    }
  }
  return runs;
}

export function fragmentOf(text: CardText, offsets: number[]): Fragment {
  return {
    offsets,
    text: offsets.length ? text.plain.slice(offsets[0], offsets[offsets.length - 1] + 1).replace(/\s+/g, " ") : "",
  };
}

/** Runs of the opening's length, or the longest shorter runs the text has ("소멸." alone on its line). */
function openingRuns(text: CardText, fits: (run: number[]) => boolean = () => true, longest = OPENING_UNITS[text.lang]): number[][] {
  for (let length = longest; length >= 1; length -= 1) {
    const runs = unitRuns(text, length).filter(fits);
    if (runs.length > 0) return runs;
  }
  return [];
}

/**
 * A random opening shown from the start: 3 Hangul syllables or digits in Korean ("방어도를 얻을"
 * can give "도를 얻"), one word in English ("Gain 5 Block" can give "Block").
 */
export function randomFragment(text: CardText, random: () => number = Math.random): Fragment {
  const choices = openingRuns(text);
  return fragmentOf(text, choices[Math.floor(random() * choices.length)] ?? []);
}

/**
 * A seeded opening that tells something: draws until the fragment isn't what nearly every
 * card says ("니다"), keeping the last draw if none qualifies.
 */
export function openingFragment(text: CardText, pool: CardText[], random: () => number): Fragment {
  let fragment = randomFragment(text, random);
  for (let i = 0; i < 12 && isRefusedProposal(fragment.text, pool); i += 1) fragment = randomFragment(text, random);
  return fragment;
}

/**
 * What a daily opening is built around, so both languages start from the same thing: a number,
 * a keyword or a gold word in the card's own language, or the side of an energy or star icon.
 */
export type InkyAnchor = { text: string } | { icon: "energy" | "star" };

/**
 * A daily opening: an opening-length run holding the anchor (or inside it, when the anchor is
 * longer), a shorter one when none fits, the plain seeded opening when the card has no anchor.
 */
export function anchoredOpening(text: CardText, anchor: InkyAnchor | null, pool: CardText[], random: () => number): Fragment {
  const runs = anchor ? anchorRuns(text, anchor) : [];
  if (runs.length === 0) return openingFragment(text, pool, random);
  // A run nearly every card says still beats losing the anchor the other language starts from.
  const usable = runs.filter((run) => !isRefusedProposal(fragmentOf(text, run).text, pool));
  const choices = usable.length > 0 ? usable : runs;
  return fragmentOf(text, choices[Math.floor(random() * choices.length)]);
}

/** The runs an opening around `anchor` can be: opening-length runs holding it (or inside it), else shorter ones. */
export function anchorRuns(text: CardText, anchor: InkyAnchor): number[][] {
  const units = textUnits(text);
  const occurrences = "icon" in anchor ? [] : matchRuns(text, anchor.text).map((offsets) => ({
    offsets,
    units: units.filter((unit) => unit.some((offset) => offsets.includes(offset))).length,
  }));
  const fits = (run: number[]) => {
    if ("icon" in anchor) {
      const before = text.plain.slice(0, run[0]).trimEnd().length - 1;
      const after = run.at(-1)! + 1 + (text.plain.slice(run.at(-1)! + 1).length - text.plain.slice(run.at(-1)! + 1).trimStart().length);
      return text.icons[anchor.icon].some((offset) => offset === before || offset === after);
    }
    // Whole when it fits in a run ("방어도", not "어도"), otherwise any run inside it ("Pile" of "Draw Pile").
    return occurrences.some((occurrence) => (occurrence.units <= OPENING_UNITS[text.lang]
      ? occurrence.offsets.every((offset) => run.includes(offset))
      : run.every((offset) => occurrence.offsets.includes(offset))));
  };
  // A bare number tells far less than "해를 5": an English number keeps the word beside it ("5 damage", "Deal 5").
  const longest = text.lang === "eng" && "text" in anchor && /^[0-9]+$/.test(anchor.text) ? 2 : OPENING_UNITS[text.lang];
  return openingRuns(text, fits, longest);
}

export function normalizeProposal(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/** Words that light up icons instead of text: the ENERGY keyword and the Regent's star. */
export const ICON_WORDS: Record<InkyLang, Record<"energy" | "star", string>> = {
  kor: { energy: "에너지", star: "별" },
  eng: { energy: "Energy", star: "Star" },
};

/**
 * The places the card says `query`, each as its non-space offsets; spaces also match line breaks.
 * English matches whole words, any case; a number never matches inside a longer one.
 */
export function matchRuns(text: CardText, query: string): number[][] {
  const normalized = normalizeProposal(query);
  if (!normalized) return [];
  const english = text.lang === "eng";
  const body = normalized.split(" ").map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  const edge = english ? "A-Za-z0-9" : "0-9";
  const open = english || /^[0-9]/.test(normalized) ? `(?<![${edge}])` : "";
  const close = english || /[0-9]$/.test(normalized) ? `(?![${edge}])` : "";
  const pattern = new RegExp(`${open}${body}${close}`, english ? "gi" : "g");
  return [...text.plain.matchAll(pattern)].map((match) => [...match[0]]
    .map((char, i) => (/\s/.test(char) ? -1 : (match.index ?? 0) + i))
    .filter((offset) => offset >= 0));
}

/** Every text offset a proposal reveals. Empty means the card does not say it. */
export function matchProposal(text: CardText, proposal: string): number[] {
  const query = normalizeProposal(proposal);
  if (!query) return [];
  const hits = new Set(matchRuns(text, query).flat());
  for (const icon of ["energy", "star"] as const) {
    if (query.toLowerCase() === ICON_WORDS[text.lang][icon].toLowerCase()) text.icons[icon].forEach((offset) => hits.add(offset));
  }
  return [...hits].sort((a, b) => a - b);
}

export interface Knowledge {
  hints: Partial<Record<HintKey, string>>;
  present: string[];
  absent: string[];
  wrongGuesses: string[];
}

export type ConflictReason = HintKey | "text" | "guessed";

/** Why a card cannot be the answer given what the player has learned. Empty means it still fits. */
export function conflicts(card: CodexCard, text: CardText, known: Knowledge): ConflictReason[] {
  const reasons: ConflictReason[] = [];
  for (const key of HINT_KEYS) {
    const value = known.hints[key];
    if (value !== undefined && hintValue(card, key) !== value) reasons.push(key);
  }
  if (
    known.present.some((word) => matchProposal(text, word).length === 0)
    || known.absent.some((word) => matchProposal(text, word).length > 0)
  ) reasons.push("text");
  if (known.wrongGuesses.includes(card.id)) reasons.push("guessed");
  return reasons;
}

/** Points an unused hint is worth: `SCORE.hints` split by each hint's entropy over the answer pool, in steps of 5 so no two tie. */
export function hintPoints(cards: CodexCard[]): Record<HintKey, number> {
  const entropy = (key: HintKey) => {
    const counts = new Map<string, number>();
    cards.forEach((card) => counts.set(hintValue(card, key), (counts.get(hintValue(card, key)) ?? 0) + 1));
    return [...counts.values()].reduce((sum, n) => sum - (n / cards.length) * Math.log2(n / cards.length), 0);
  };
  const bits = Object.fromEntries(HINT_KEYS.map((key) => [key, entropy(key)])) as Record<HintKey, number>;
  const total = HINT_KEYS.reduce((sum, key) => sum + bits[key], 0);
  return Object.fromEntries(
    HINT_KEYS.map((key) => [key, Math.round((SCORE.hints * bits[key]) / total / 5) * 5]),
  ) as Record<HintKey, number>;
}

/** Proposals refused without a cost: too few letters, or text nearly every answer says. */
export function isRefusedProposal(proposal: string, pool: CardText[]): boolean {
  const query = normalizeProposal(proposal);
  if ([...query.replace(/\s/g, "")].length < MIN_PROPOSAL_LETTERS[pool[0]?.lang ?? "kor"]) return true;
  const saying = pool.filter((text) => matchProposal(text, query).length > 0).length;
  return saying >= pool.length * FREE_PROPOSAL_SHARE;
}

export interface Round {
  solved: boolean;
  hintsUsed: HintKey[];
  /** 문구 시도 */
  attempts: number;
  /** 정답 제출, the winning one included */
  submissions: number;
  livesLeft: number;
}

export interface ScoreLine {
  key: string;
  label: string;
  /** Count shown beside the label (×n), when the line is per item. */
  count?: number;
  hint?: HintKey;
  value: number;
}

/** Run-end style score lines of a finished round; a failed round scores nothing. An unused hint is an attribute the player worked out, so it is named by itself. */
export function scoreLines(
  round: Round,
  points: Record<HintKey, number>,
  table: ScoreTable = SCORE,
  lang: InkyLang = "kor",
): ScoreLine[] {
  const label = SCORE_LABELS[lang];
  if (!round.solved) return [{ key: "failed", label: label.failed, value: 0 }];
  const lines: ScoreLine[] = [{ key: "solved", label: label.solved, value: table.solved }];
  for (const key of HINT_KEYS) {
    if (!round.hintsUsed.includes(key)) lines.push({ key: `hint-${key}`, label: HINT_LABELS[lang][key], hint: key, value: points[key] });
  }
  if (round.livesLeft > 0) {
    lines.push({ key: "lives", label: label.lives, count: round.livesLeft, value: round.livesLeft * table.life });
  }
  lines.push({
    key: "attempts",
    label: label.attempts,
    value: Math.max(0, table.attemptCap - round.attempts * table.attempt),
  });
  if (round.attempts === 0 && round.submissions === 1 && round.hintsUsed.length === 0) {
    lines.push({ key: "hole-in-one", label: label["hole-in-one"], value: table.holeInOne });
  }
  return lines;
}

export function totalScore(lines: ScoreLine[]): number {
  return Math.max(0, lines.reduce((sum, line) => sum + line.value, 0));
}

export interface PlayedRound {
  proposals: { text: string; hit: boolean }[];
  revealed: Set<number>;
  wrongGuesses: string[];
  livesLeft: number;
  status: "playing" | "won" | "lost";
}

/**
 * A round rebuilt from what was played: the opening fragment, the proposals and the
 * answer submissions in order. Saved rounds keep only those, so lives can't be refilled by reloading.
 */
export function replayRound(
  text: CardText,
  answerId: string,
  opening: Fragment,
  proposals: string[],
  guesses: string[],
): PlayedRound {
  const revealed = new Set(opening.offsets);
  let livesLeft = LIVES;
  let status: PlayedRound["status"] = "playing";
  const played: PlayedRound["proposals"] = [];
  for (const proposal of proposals) {
    const hits = matchProposal(text, proposal);
    played.push({ text: proposal, hit: hits.length > 0 });
    hits.forEach((offset) => revealed.add(offset));
    if (hits.length === 0) livesLeft -= 1;
  }
  const wrongGuesses: string[] = [];
  for (const guess of guesses) {
    if (guess === answerId) {
      status = "won";
      break;
    }
    wrongGuesses.push(guess);
    livesLeft -= 1;
  }
  if (status === "playing" && livesLeft <= 0) status = "lost";
  return { proposals: played, revealed, wrongGuesses, livesLeft: Math.max(0, livesLeft), status };
}

/** The fragment spanning `length` characters of the text from `start`, its spaces skipped; null when it holds no letter. */
export function fragmentAt(text: CardText, start: number, length: number): Fragment | null {
  if (start < 0 || length < 1 || start + length > text.plain.length) return null;
  const offsets: number[] = [];
  for (let i = start; i < start + length; i += 1) {
    if (!/\s/.test(text.plain[i])) offsets.push(i);
  }
  if (!offsets.some((offset) => LETTER.test(text.plain[offset]))) return null;
  return { offsets, text: text.plain.slice(start, start + length).replace(/\s+/g, " ") };
}

/** The first place the card says `query`, as a fragment; null when it doesn't. */
export function fragmentFromText(text: CardText, query: string): Fragment | null {
  const [first] = matchRuns(text, query);
  return first ? fragmentAt(text, first[0], first.at(-1)! - first[0] + 1) : null;
}
