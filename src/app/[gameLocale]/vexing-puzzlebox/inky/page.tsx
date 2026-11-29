import { generateInkyMetadata, renderInkyPage } from "@/app/vexing-puzzlebox/inky/page-content";
import { getLocalePairFromParams, type LocaleRouteParams } from "@/lib/locale-routing";

type Props = {
  params: Promise<LocaleRouteParams>;
};

export async function generateMetadata({ params }: Props) {
  const { gameLocale } = await getLocalePairFromParams(params);
  return generateInkyMetadata(gameLocale);
}

export default async function LocalizedInkyPage({ params }: Props) {
  const { gameLocale } = await getLocalePairFromParams(params);
  return renderInkyPage(gameLocale);
}
