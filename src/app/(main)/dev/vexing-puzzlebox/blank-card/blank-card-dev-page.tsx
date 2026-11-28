import fs from "fs/promises";
import path from "path";
import sts2Meta from "../../../../../../data/sts2/meta.json";
import { VexingPuzzleboxEffects } from "@/components/vexing-puzzlebox/vexing-puzzlebox-effects";
import { getVexingPuzzleboxGameCopy } from "@/lib/borrowed-game-copy";
import { getCodexCards, getCodexKeywords } from "@/lib/codex-data";
import { isBlankCardAnswer } from "@/lib/blank-card";
import { isGameLocale } from "@/lib/i18n";
import BlankCardGame from "./blank-card-game";

/** A fresh seed per request: this server component renders once per round. */
function drawSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

/** `locale` stands in for the visitor's game locale (`?locale=eng`) until the game has a localized route. */
export default async function BlankCardDevPage({ cardId, locale }: { cardId?: string; locale?: string }) {
  const [cards, keywords, gameCopy, characters] = await Promise.all([
    getCodexCards({ gameLocale: "kor" }),
    getCodexKeywords({ gameLocale: "kor" }),
    getVexingPuzzleboxGameCopy("kor"),
    fs.readFile(path.join(process.cwd(), "data/sts2/kor/characters.json"), "utf-8")
      .then((raw) => JSON.parse(raw) as { id: string; name: string }[]),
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
      <BlankCardGame
        cards={pool}
        keywords={keywords}
        colorLabels={colorLabels}
        version={sts2Meta.version}
        initialCardId={answerId}
        seed={seed}
        gameLocale={locale && isGameLocale(locale) ? locale : "kor"}
      />
    </VexingPuzzleboxEffects>
  );
}
