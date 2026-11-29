import type { Metadata } from "next";
import { generateInkyMetadata, renderInkyPage } from "./page-content";

export async function generateMetadata(): Promise<Metadata> {
  return generateInkyMetadata();
}

export default async function InkyPage() {
  return renderInkyPage();
}
