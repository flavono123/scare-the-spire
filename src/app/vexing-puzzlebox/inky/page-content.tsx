import type { Metadata } from "next";
import sts2Meta from "../../../../data/sts2/meta.json";
import { InkyClient } from "@/components/vexing-puzzlebox/inky/inky-client";
import { VexingPuzzleboxShell } from "@/components/vexing-puzzlebox/vexing-puzzlebox-shell";
import { getInkyGameCopy, getVexingPuzzleboxGameCopy } from "@/lib/borrowed-game-copy";
import { getServiceLocaleForGameLocale, type GameLocale } from "@/lib/i18n";
import { inkyLang } from "@/lib/blank-card";
import { getInkyData } from "@/lib/inky-data";
import { DEFAULT_ROUTE_GAME_LOCALE } from "@/lib/locale-routing";
import { INKY_PAGE_OG_IMAGE } from "@/lib/page-og-images";
import { composeToyBoxIndexOgDescription, getServiceOgMetadata } from "@/lib/service-metadata";
import { VEXING_PUZZLEBOX_INKY_HREF } from "@/lib/vexing-puzzlebox";
import { serviceMessages } from "@/messages/service";

export async function generateInkyMetadata(
  gameLocale: GameLocale = DEFAULT_ROUTE_GAME_LOCALE,
): Promise<Metadata> {
  const serviceLocale = getServiceLocaleForGameLocale(gameLocale);
  return getServiceOgMetadata({
    serviceLocale,
    title: (await getInkyGameCopy(gameLocale)).title,
    description: composeToyBoxIndexOgDescription(serviceLocale, serviceMessages[serviceLocale].vexingPuzzlebox.heroInky),
    image: INKY_PAGE_OG_IMAGE,
    canonicalPath: VEXING_PUZZLEBOX_INKY_HREF,
  });
}

export async function renderInkyPage(
  gameLocale: GameLocale = DEFAULT_ROUTE_GAME_LOCALE,
) {
  const serviceLocale = getServiceLocaleForGameLocale(gameLocale);
  // Korean pages play the Korean cards, every other locale the English ones; the lines follow the cards.
  const lang = inkyLang(gameLocale);
  const [data, gameCopy, copy] = await Promise.all([
    getInkyData(lang),
    getVexingPuzzleboxGameCopy(gameLocale),
    getInkyGameCopy(lang),
  ]);
  return (
    <VexingPuzzleboxShell active="inky" gameCopy={gameCopy} serviceLocale={serviceLocale} gameLocale={gameLocale}>
      <InkyClient
        cards={data.cards}
        keywords={data.keywords}
        colorLabels={data.colorLabels}
        version={sts2Meta.version}
        schedule={data.schedule}
        anchors={data.anchors}
        copy={copy}
        inklet={data.inklet}
        lang={lang}
        gameLocale={gameLocale}
      />
    </VexingPuzzleboxShell>
  );
}
