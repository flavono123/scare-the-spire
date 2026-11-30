import { generateLocalizedStaticDetailShellParams } from "@/lib/static-detail-shell";
import { getLocalePairFromParams, type LocaleRouteParams } from "@/lib/locale-routing";
import { generateInkyMetadata, renderInkyPage } from "@/app/vexing-puzzlebox/inky/page-content";

export const dynamic = "force-static";
export const generateStaticParams = generateLocalizedStaticDetailShellParams;

type Props = { params: Promise<LocaleRouteParams<{ id: string }>> };

export async function generateMetadata({ params }: Props) {
  const { gameLocale } = await getLocalePairFromParams(params);
  return generateInkyMetadata(gameLocale);
}

export default async function LocalizedInkyPathPage({ params }: Props) {
  const { gameLocale } = await getLocalePairFromParams(params);
  return renderInkyPage(gameLocale);
}
