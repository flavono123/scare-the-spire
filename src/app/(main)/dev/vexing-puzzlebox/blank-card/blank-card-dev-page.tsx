import fs from "fs/promises";
import path from "path";
import sts2Meta from "../../../../../../data/sts2/meta.json";
import { MerchantFeedbackProvider } from "@/components/vexing-puzzlebox/merchant-feedback";
import { VexingPuzzleboxEffects } from "@/components/vexing-puzzlebox/vexing-puzzlebox-effects";
import { getVexingPuzzleboxGameCopy } from "@/lib/borrowed-game-copy";
import { getCodexCards, getCodexKeywords } from "@/lib/codex-data";
import { isBlankCardAnswer } from "@/lib/blank-card";
import { isGameLocale } from "@/lib/i18n";
import type { MonsterSpineAsset } from "@/lib/codex-types";
import { INKLET_LINES } from "./inklet-lines";
import BlankCardGame from "./blank-card-game";

/** A fresh seed per request: this server component renders once per round. */
function drawSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

/** `locale` stands in for the visitor's game locale (`?locale=eng`) until the game has a localized route. */
export default async function BlankCardDevPage({ cardId, locale }: { cardId?: string; locale?: string }) {
  const [cards, keywords, gameCopy, characters, inklet] = await Promise.all([
    getCodexCards({ gameLocale: "kor" }),
    getCodexKeywords({ gameLocale: "kor" }),
    getVexingPuzzleboxGameCopy("kor"),
    fs.readFile(path.join(process.cwd(), "data/sts2/kor/characters.json"), "utf-8")
      .then((raw) => JSON.parse(raw) as { id: string; name: string }[]),
    fs.readFile(path.join(process.cwd(), "data/sts2/monster-spine-assets.json"), "utf-8")
      .then((raw) => (JSON.parse(raw) as MonsterSpineAsset[]).find((asset) => asset.id === "INKLET") ?? null),
  ]);
  const pool = cards.filter(isBlankCardAnswer);
  // One server-drawn seed picks the answer and its opening fragment, so the browser hydrates the same round.
  const seed = drawSeed();
  const answerId = pool.some((card) => card.id === cardId?.toUpperCase())
    ? cardId!.toUpperCase()
    : pool[seed % pool.length].id;
  const colorLabels: Record<string, string> = {
    ...Object.fromEntries(characters.map((c) => [c.id.toLowerCase(), c.name])),
    colorless: "무색",
    curse: "저주",
    token: "토큰",
  };
  // The 짜퍼 effects give the merchant's bubble and the puzzlebox sounds.
  return (
    <VexingPuzzleboxEffects gameCopy={gameCopy}>
      <MerchantFeedbackProvider lines={INKLET_LINES} silent>
      <BlankCardGame
        inklet={inklet}
        cards={pool}
        keywords={keywords}
        colorLabels={colorLabels}
        version={sts2Meta.version}
        initialCardId={answerId}
        seed={seed}
        gameLocale={locale && isGameLocale(locale) ? locale : "kor"}
      />
      </MerchantFeedbackProvider>
    </VexingPuzzleboxEffects>
  );
}
