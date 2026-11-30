import sts2Meta from "../../../../../../data/sts2/meta.json";
import { VexingPuzzleboxEffects } from "@/components/vexing-puzzlebox/vexing-puzzlebox-effects";
import { InkletLinesProvider } from "@/components/vexing-puzzlebox/inky/inklet-lines-provider";
import InkyGame from "@/components/vexing-puzzlebox/inky/inky-game";
import { getInkyGameCopy, getVexingPuzzleboxGameCopy } from "@/lib/borrowed-game-copy";
import { inkyLang } from "@/lib/blank-card";
import { isGameLocale } from "@/lib/i18n";
import { getInkyData } from "@/lib/inky-data";

/** A fresh seed per request: this server component renders once per round. */
function drawSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

/** `locale` picks the language played (`?locale=eng`). Free rounds with the test and tuning panels. */
export default async function BlankCardDevPage({ cardId, locale }: { cardId?: string; locale?: string }) {
  const lang = inkyLang(locale && isGameLocale(locale) ? locale : "kor");
  const [data, gameCopy, copy] = await Promise.all([
    getInkyData(lang),
    getVexingPuzzleboxGameCopy("kor"),
    getInkyGameCopy(lang),
  ]);
  const pool = data.cards;
  // One server-drawn seed picks the answer and its opening fragment, so the browser hydrates the same round.
  const seed = drawSeed();
  const answerId = pool.some((card) => card.id === cardId?.toUpperCase())
    ? cardId!.toUpperCase()
    : pool[seed % pool.length].id;
  return (
    <main className="min-h-screen bg-[#0c0d11] px-4 py-6">
      <VexingPuzzleboxEffects gameCopy={gameCopy}>
        <InkletLinesProvider copy={copy}>
          <InkyGame
            inklet={data.inklet}
            cards={pool}
            keywords={data.keywords}
            colorLabels={data.colorLabels}
            version={sts2Meta.version}
            round={{ kind: "dev", answerId, seed }}
            copy={copy}
            dev
            lang={lang}
          />
        </InkletLinesProvider>
      </VexingPuzzleboxEffects>
    </main>
  );
}
