import { notFound } from "next/navigation";

export const metadata = {
  title: "잉크투성이 일정 — DEV",
  description: "개발 전용: 잉크투성이 날짜별 정답 카드와 처음 보이는 문구",
  robots: { index: false, follow: false },
};

export default async function DevInkySchedulePage({ searchParams }: { searchParams: Promise<{ locale?: string }> }) {
  // DEV_TOOLS_BUILD is inlined at build time, so production builds drop this branch.
  if (process.env.DEV_TOOLS_BUILD === "1") {
    const { default: InkyScheduleDevPage } = await import("./inky-schedule-dev-page");
    const { locale } = await searchParams;
    return <InkyScheduleDevPage locale={locale} />;
  }
  notFound();
}
