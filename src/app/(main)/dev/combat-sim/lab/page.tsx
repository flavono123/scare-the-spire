import { notFound } from "next/navigation";

export const metadata = {
  title: "전투 실험실 — DEV",
  description: "개발 전용: 게임 엔진으로 유물·손패·에너지·덱·적을 정해 한 턴을 돌리고 풀이를 찾는다",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function CombatLabPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // NODE_ENV is inlined at build time, so a production build drops this branch and its dynamic import.
  if (process.env.NODE_ENV === "development") {
    const { default: CombatLabDevPage } = await import("./combat-lab-dev-page");
    return <CombatLabDevPage searchParams={await searchParams} />;
  }
  notFound();
}
