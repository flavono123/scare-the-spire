import Link from "next/link";
import { seededRandom } from "@/lib/beta-art-quiz";
import { anchoredOpening, cardText, inkyLang } from "@/lib/blank-card";
import { CHARACTER_COLORS } from "@/lib/codex-types";
import { isGameLocale } from "@/lib/i18n";
import { getInkyData } from "@/lib/inky-data";
import { cardKey, openPuzzleCount, puzzleDate, puzzleSeed } from "@/lib/inky-daily";

/** Per request: this server component renders once per load. */
function openNow(total: number): number {
  return openPuzzleCount(Date.now(), total);
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/**
 * Read-only: every scheduled day's answer and the opening it shows, computed the way the live
 * page does (same anchor, same seed). Days already open are dimmed.
 */
export default async function InkyScheduleDevPage({ locale }: { locale?: string }) {
  const gameLocale = locale && isGameLocale(locale) ? locale : "kor";
  const lang = inkyLang(gameLocale);
  const data = await getInkyData(lang);
  const byKey = new Map(data.cards.map((card) => [cardKey(card.id), card]));
  const poolTexts = data.cards.map((card) => cardText(card, lang));
  const open = openNow(data.schedule.length);
  const days = new Map(data.schedule.map((key, i) => {
    const puzzle = i + 1;
    const card = byKey.get(key)!;
    const opening = anchoredOpening(cardText(card, lang), data.anchors[i], poolTexts, seededRandom(puzzleSeed(puzzle)));
    return [puzzleDate(puzzle), { puzzle, card, opening: opening.text }];
  }));

  const months: { year: number; month: number }[] = [];
  let [y, m] = puzzleDate(1).split("-").map(Number);
  const last = puzzleDate(data.schedule.length).slice(0, 7);
  while (`${y}-${String(m).padStart(2, "0")}` <= last) {
    months.push({ year: y, month: m });
    m += 1;
    if (m === 13) {
      y += 1;
      m = 1;
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 text-zinc-200">
      <header className="mb-6 flex flex-wrap items-baseline gap-3">
        <h1 className="text-xl font-bold">잉크투성이 일정</h1>
        <span className="text-sm text-zinc-400">{data.schedule.length}문제 · 열린 문제 {open}개 · {lang === "kor" ? "한국어" : "English"}</span>
        <Link href={`?locale=${lang === "kor" ? "eng" : "kor"}`} className="text-sm text-primary underline">
          {lang === "kor" ? "English" : "한국어"}
        </Link>
      </header>
      <div className="flex flex-col gap-8">
        {months.map(({ year, month }) => {
          const lead = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
          const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
          return (
            <section key={`${year}-${month}`}>
              <h2 className="mb-2 font-game-title text-base">{year}년 {month}월</h2>
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAYS.map((day, i) => (
                  <div key={day} className={`pb-1 text-center text-xs ${i === 0 ? "text-red-300/70" : "text-zinc-500"}`}>{day}</div>
                ))}
                {Array.from({ length: lead }, (_, i) => <div key={`lead-${i}`} />)}
                {Array.from({ length: count }, (_, i) => {
                  const date = `${year}-${String(month).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
                  const day = days.get(date);
                  if (!day) return <div key={date} className="min-h-20 p-1 text-xs text-zinc-700">{i + 1}</div>;
                  const { puzzle, card, opening } = day;
                  return (
                    <Link
                      key={date}
                      href={`/dev/vexing-puzzlebox/blank-card?p=${puzzle}&locale=${gameLocale}`}
                      data-inky-schedule-day={date}
                      className={`flex min-h-20 flex-col gap-0.5 rounded-md bg-zinc-900/70 p-1.5 text-xs hover:bg-zinc-800 ${puzzle <= open ? "opacity-45" : ""} ${puzzle === open ? "ring-1 ring-primary/70" : ""}`}
                    >
                      <span className="flex justify-between text-zinc-500"><span>{i + 1}</span><span>#{puzzle}</span></span>
                      <span className="font-semibold" style={{ color: CHARACTER_COLORS[card.color] ?? "#d4d4d8" }}>
                        {lang === "kor" ? card.name : card.nameEn}
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        {data.colorLabels[card.color] ?? card.color} · {card.typeLabel}{card.multiplayerOnly ? " · 멀티" : ""}
                      </span>
                      <span className="mt-auto text-zinc-300">“{opening}”</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
