import type { Metadata } from "next";
import { generateStaticDetailShellParams } from "@/lib/static-detail-shell";
import { generateInkyMetadata, renderInkyPage } from "../page-content";

// One shell for every 잉크투성이 path (a date, `calendar`, `make`, a shared code): the client reads it.
export const dynamic = "force-static";
export const generateStaticParams = generateStaticDetailShellParams;

export async function generateMetadata(): Promise<Metadata> {
  return generateInkyMetadata();
}

export default async function InkyPathPage() {
  return renderInkyPage();
}
