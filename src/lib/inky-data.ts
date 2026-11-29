// Server-side data of 잉크투성이 (짜퍼): the answer pool, keywords and the daily schedule.

import fs from "fs/promises";
import path from "path";
import schedule from "../../data/vexing-puzzlebox/inky-schedule.json";
import { isBlankCardAnswer } from "@/lib/blank-card";
import { getCodexCards, getCodexKeywords } from "@/lib/codex-data";
import type { CodexCard, CodexKeyword, MonsterSpineAsset } from "@/lib/codex-types";
import { cardKey } from "@/lib/inky-daily";

export interface InkyData {
  cards: CodexCard[];
  keywords: CodexKeyword[];
  colorLabels: Record<string, string>;
  /** Card keys by puzzle number − 1. */
  schedule: number[];
  inklet: MonsterSpineAsset | null;
}

/** The game is Korean only, so its cards and keywords are always the Korean ones. */
export async function getInkyData(): Promise<InkyData> {
  const [cards, keywords, characters, inklet] = await Promise.all([
    getCodexCards({ gameLocale: "kor" }),
    getCodexKeywords({ gameLocale: "kor" }),
    fs.readFile(path.join(process.cwd(), "data/sts2/kor/characters.json"), "utf-8")
      .then((raw) => JSON.parse(raw) as { id: string; name: string }[]),
    fs.readFile(path.join(process.cwd(), "data/sts2/monster-spine-assets.json"), "utf-8")
      .then((raw) => (JSON.parse(raw) as MonsterSpineAsset[]).find((asset) => asset.id === "INKLET") ?? null),
  ]);
  // The tile never shows an upgrade or English text, so the page carries neither.
  const pool: CodexCard[] = cards.filter(isBlankCardAnswer).map((card) => ({
    ...card,
    descriptionEn: "",
    descriptionRawEn: "",
    upgrade: null,
    specialUpgrade: undefined,
  }));
  return {
    cards: pool,
    keywords,
    colorLabels: {
      ...Object.fromEntries(characters.map((c) => [c.id.toLowerCase(), c.name])),
      colorless: "무색",
      curse: "저주",
      token: "토큰",
    },
    schedule: schedule.cards.map(cardKey),
    inklet,
  };
}
