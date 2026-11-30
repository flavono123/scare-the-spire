// Server-side data of 잉크투성이 (짜퍼): the answer pool, keywords, the daily schedule and its anchors.

import fs from "fs/promises";
import path from "path";
import schedule from "../../data/vexing-puzzlebox/inky-schedule.json";
import { anchorRuns, cardText, isBlankCardAnswer, matchRuns, type CardText, type InkyAnchor, type InkyLang } from "@/lib/blank-card";
import { seededRandom } from "@/lib/beta-art-quiz";
import { getCodexCards, getCodexKeywords } from "@/lib/codex-data";
import type { CodexCard, CodexKeyword, MonsterSpineAsset } from "@/lib/codex-types";
import { cardKey, puzzleSeed } from "@/lib/inky-daily";
import { getCardKeywordDisplayText } from "@/lib/sts2-card-keywords";

export interface InkyData {
  lang: InkyLang;
  cards: CodexCard[];
  keywords: CodexKeyword[];
  colorLabels: Record<string, string>;
  /** Card keys by puzzle number − 1. */
  schedule: number[];
  /** Each puzzle's opening anchor in this language, by puzzle number − 1; null when the card has none in both. */
  anchors: (InkyAnchor | null)[];
  inklet: MonsterSpineAsset | null;
}

const OTHER: Record<InkyLang, InkyLang> = { kor: "eng", eng: "kor" };
const COLOR_EXTRAS: Record<InkyLang, Record<string, string>> = {
  kor: { colorless: "무색", curse: "저주", token: "토큰" },
  eng: { colorless: "Colorless", curse: "Curse", token: "Token" },
};

type GoldTips = Record<string, Record<string, string | string[] | null>>;

function readData<T>(file: string): Promise<T> {
  return fs.readFile(path.join(process.cwd(), "data/sts2", file), "utf-8").then((raw) => JSON.parse(raw) as T);
}

/** The answer pool in one language. The tile never shows an upgrade or the other language's text. */
async function answerPool(lang: InkyLang): Promise<CodexCard[]> {
  const cards = await getCodexCards({ gameLocale: lang });
  return cards.filter(isBlankCardAnswer).map((card) => ({
    ...card,
    descriptionEn: "",
    descriptionRawEn: "",
    upgrade: null,
    specialUpgrade: undefined,
  }));
}

/**
 * What a card's text can be anchored on, keyed so the same thing in either language has one key:
 * numbers, keywords, gold words by the game tip they name, and icons.
 */
function anchorCandidates(card: CodexCard, text: CardText, gold: GoldTips): Map<string, InkyAnchor> {
  const found = new Map<string, InkyAnchor>();
  const add = (key: string, anchor: InkyAnchor) => {
    if (!found.has(key) && anchorRuns(text, anchor).length > 0) found.set(key, anchor);
  };
  for (const match of text.plain.matchAll(/(?<![0-9])[0-9]+(?![0-9])/g)) add(`n:${match[0]}`, { text: match[0] });
  for (const keyword of card.keywords) {
    const label = getCardKeywordDisplayText(card, keyword);
    if (matchRuns(text, label).length > 0) add(`k:${keyword}`, { text: label });
  }
  for (const [word, tip] of Object.entries(gold[`card:${card.id}`] ?? {})) {
    if (tip && matchRuns(text, word).length > 0) add(`g:${JSON.stringify(tip)}`, { text: word });
  }
  for (const icon of ["energy", "star"] as const) {
    if (text.icons[icon].length > 0) add(`i:${icon}`, { icon });
  }
  return found;
}

/**
 * Each puzzle's anchor: one of the things both languages' texts can open on, drawn from the
 * puzzle's seed, so a Korean and an English player start from the same part of the same card.
 */
function scheduleAnchors(lang: InkyLang, cards: CodexCard[], others: CodexCard[], gold: Record<InkyLang, GoldTips>) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const otherById = new Map(others.map((card) => [card.id, card]));
  return schedule.cards.map((id, i): InkyAnchor | null => {
    const card = byId.get(id);
    const other = otherById.get(id);
    if (!card || !other) return null;
    const mine = anchorCandidates(card, cardText(card, lang), gold[lang]);
    const theirs = anchorCandidates(other, cardText(other, OTHER[lang]), gold[OTHER[lang]]);
    const shared = [...mine.keys()].filter((key) => theirs.has(key)).sort();
    if (shared.length === 0) return null;
    const pick = shared[Math.floor(seededRandom(puzzleSeed(i + 1) ^ 0x5bd1e995)() * shared.length)];
    return mine.get(pick)!;
  });
}

/** Korean pages play the Korean cards; every other locale plays the English ones. */
export async function getInkyData(lang: InkyLang = "kor"): Promise<InkyData> {
  const [cards, others, keywords, characters, inklet, gold, otherGold] = await Promise.all([
    answerPool(lang),
    answerPool(OTHER[lang]),
    getCodexKeywords({ gameLocale: lang }),
    readData<{ id: string; name: string }[]>(`${lang}/characters.json`),
    readData<MonsterSpineAsset[]>("monster-spine-assets.json").then((assets) => assets.find((asset) => asset.id === "INKLET") ?? null),
    readData<GoldTips>(`gold-tips/${lang}.json`),
    readData<GoldTips>(`gold-tips/${OTHER[lang]}.json`),
  ]);
  return {
    lang,
    cards,
    keywords,
    colorLabels: {
      ...Object.fromEntries(characters.map((c) => [c.id.toLowerCase(), c.name])),
      ...COLOR_EXTRAS[lang],
    },
    schedule: schedule.cards.map(cardKey),
    anchors: scheduleAnchors(lang, cards, others, { [lang]: gold, [OTHER[lang]]: otherGold } as Record<InkyLang, GoldTips>),
    inklet,
  };
}
