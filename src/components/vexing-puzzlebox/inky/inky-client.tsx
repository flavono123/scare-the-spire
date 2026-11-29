"use client";

import { useEffect, useMemo, useState } from "react";
import StaticImage from "@/components/ui/static-image";
import { cardText, fragmentAt, openingFragment, replayRound, randomFragment } from "@/lib/blank-card";
import { seededRandom } from "@/lib/beta-art-quiz";
import type { InkyGameCopy } from "@/lib/borrowed-game-copy-types";
import type { CodexCard, CodexKeyword, MonsterSpineAsset } from "@/lib/codex-types";
import type { GameLocale } from "@/lib/i18n";
import { INKY_PRELAUNCH, cardKey, decodeShare, openPuzzleCount, puzzleDate, puzzleSeed, type SharedPuzzle } from "@/lib/inky-daily";
import {
  markInkyTutorialSeen,
  readInkyProgress,
  readInkyTutorialSeen,
  writeInkyProgress,
  type InkyProgress,
} from "@/lib/vexing-puzzlebox-storage";
import { InkletLinesProvider } from "./inklet-lines-provider";
import InkyGame, { type InkyRound } from "./inky-game";

export const INKY_TOKEN_SRC = "/images/sts2/enchantments/inky.webp";

type View = { kind: "puzzle"; puzzle: number } | { kind: "list" } | { kind: "shared"; share: SharedPuzzle };

function formatDate(date: string): string {
  const [, month, day] = date.split("-").map(Number);
  return `${month}월 ${day}일`;
}

function formatSharedAt(ms: number): string {
  return new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" }).format(new Date(ms));
}

type PuzzleStatus = "new" | "playing" | "won" | "lost";

/** The 잉크투성이 token as a status mark: dark untouched, dim while playing, inked when solved, red when lost. */
function StatusMark({ status }: { status: PuzzleStatus }) {
  const tone = {
    new: "opacity-25 grayscale",
    playing: "opacity-60 grayscale",
    won: "",
    lost: "[filter:sepia(1)_saturate(6)_hue-rotate(-48deg)_brightness(0.8)]",
  }[status];
  const label = { new: "안 풂", playing: "푸는 중", won: "풀었음", lost: "실패" }[status];
  return (
    <span title={label} aria-label={label} role="img" className="inline-flex h-7 w-7 shrink-0">
      <StaticImage src={INKY_TOKEN_SRC} alt="" width={56} height={56} className={`h-full w-full object-contain ${tone}`} />
    </span>
  );
}

/**
 * 잉크투성이: one blotted card a day (`?p=` picks an older one, `?list` lists them), or a
 * card someone shared (`?s=`). The day only exists in the browser, so nothing renders before it.
 */
export function InkyClient({
  cards,
  keywords,
  colorLabels,
  version,
  schedule,
  copy,
  inklet,
  gameLocale,
}: {
  cards: CodexCard[];
  keywords: CodexKeyword[];
  colorLabels: Record<string, string>;
  version: string;
  /** Card keys by puzzle number − 1, so the page source doesn't list the answers by name. */
  schedule: number[];
  copy: InkyGameCopy;
  inklet: MonsterSpineAsset | null;
  gameLocale: GameLocale;
}) {
  const byKey = useMemo(() => new Map(cards.map((card) => [cardKey(card.id), card])), [cards]);
  const poolTexts = useMemo(() => cards.map(cardText), [cards]);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(0);
  const [view, setView] = useState<View>({ kind: "list" });
  const [progress, setProgress] = useState<Record<string, InkyProgress>>({});
  // Bumped to run the in-game tutorial; the first visit runs it once.
  const [tutorial, setTutorial] = useState<{ game: string; run: number } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // `pnpm dev` only: `?now=2026-12-03T09:00+09:00` stands in for the clock.
    const now = process.env.NODE_ENV === "development" && params.get("now") ? Date.parse(params.get("now")!) : Date.now();
    const count = openPuzzleCount(now, schedule.length);
    const share = params.get("s") ? decodeShare(params.get("s")!) : null;
    const requested = Number(params.get("p"));
    /* eslint-disable react-hooks/set-state-in-effect -- the day and the URL are only known in the browser */
    setOpen(count);
    setProgress(readInkyProgress());
    if (share && byKey.has(share.cardKey)) setView({ kind: "shared", share });
    else if (params.has("list")) setView({ kind: "list" });
    else if (requested >= 1 && requested <= count) setView({ kind: "puzzle", puzzle: requested });
    else if (count > 0) setView({ kind: "puzzle", puzzle: count });
    if (!readInkyTutorialSeen() && count > 0 && !share && !params.has("list")) {
      // The tutorial runs on the round the visitor lands on, and on no other.
      const puzzle = requested >= 1 && requested <= count ? requested : count;
      setTutorial({ game: `p${puzzle}`, run: 1 });
      markInkyTutorialSeen();
    }
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [schedule.length, byKey]);

  const go = (next: View) => {
    setView(next);
    const url = new URL(window.location.href);
    const keep = url.searchParams.get("now");
    url.search = "";
    if (keep) url.searchParams.set("now", keep);
    if (next.kind === "list") url.searchParams.set("list", "");
    if (next.kind === "puzzle" && next.puzzle !== open) url.searchParams.set("p", String(next.puzzle));
    window.history.replaceState(window.history.state, "", url.toString().replace("list=", "list"));
    window.scrollTo({ top: 0 });
  };

  const statusOf = (puzzle: number): PuzzleStatus => {
    const saved = progress[puzzle];
    const card = byKey.get(schedule[puzzle - 1]);
    if (!saved || !card) return "new";
    const text = cardText(card);
    const opening = openingFragment(text, poolTexts, seededRandom(puzzleSeed(puzzle)));
    const { status } = replayRound(text, card.id, opening, saved.proposals, saved.guesses);
    if (status !== "playing") return status;
    return saved.proposals.length + saved.guesses.length + saved.hints.length > 0 ? "playing" : "new";
  };

  if (!ready) return <div className="min-h-[60vh]" aria-busy="true" />;

  const gameKey = view.kind === "puzzle" ? `p${view.puzzle}` : view.kind === "shared" ? `s${view.share.sharedAt}` : "";
  const helpButton = (
    <button
      type="button"
      onClick={() => setTutorial((current) => ({ game: gameKey, run: (current?.run ?? 0) + 1 }))}
      aria-label="튜토리얼"
      className="ml-auto flex h-8 w-8 items-center justify-center rounded-full border border-zinc-600 text-sm font-bold text-zinc-300 hover:border-primary hover:text-primary"
    >
      ?
    </button>
  );

  let round: InkyRound | null = null;
  let heading = "";
  if (view.kind === "puzzle") {
    const card = byKey.get(schedule[view.puzzle - 1]);
    if (card) round = { kind: "daily", puzzle: view.puzzle, answerId: card.id, seed: puzzleSeed(view.puzzle) };
    heading = `#${view.puzzle} · ${formatDate(puzzleDate(view.puzzle))}`;
  } else if (view.kind === "shared") {
    const card = byKey.get(view.share.cardKey)!;
    const text = cardText(card);
    const opening = fragmentAt(text, view.share.start, view.share.length) ?? randomFragment(text);
    round = { kind: "shared", answerId: card.id, opening };
    heading = `공유된 문제 · ${formatSharedAt(view.share.sharedAt)}`;
  }

  return (
    <InkletLinesProvider copy={copy}>
      {view.kind === "list" ? (
        <section className="mx-auto max-w-2xl">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="font-game-title text-lg text-zinc-200">문제 목록</h2>
          </div>
          {open === 0 ? (
            <p className="text-sm text-zinc-400">{formatDate(puzzleDate(INKY_PRELAUNCH + 1))} 0시에 첫 문제가 드러납니다.</p>
          ) : (
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {Array.from({ length: open }, (_, i) => open - i).map((puzzle) => (
                <li key={puzzle}>
                  <button
                    type="button"
                    onClick={() => go({ kind: "puzzle", puzzle })}
                    className="flex w-full items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-left hover:border-primary/40"
                  >
                    <StatusMark status={statusOf(puzzle)} />
                    <span className="font-game-title text-zinc-100">#{puzzle}</span>
                    <span className="text-sm text-zinc-400">{formatDate(puzzleDate(puzzle))}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <>
          <nav className="mb-4 flex items-center gap-2 text-sm">
            <button type="button" onClick={() => go({ kind: "list" })} className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-300 hover:border-zinc-500">
              문제 목록
            </button>
            {view.kind === "puzzle" && (
              <>
                <button
                  type="button"
                  disabled={view.puzzle <= 1}
                  onClick={() => go({ kind: "puzzle", puzzle: view.puzzle - 1 })}
                  aria-label="이전 문제"
                  className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-300 hover:border-zinc-500 disabled:opacity-30"
                >
                  ←
                </button>
                <button
                  type="button"
                  disabled={view.puzzle >= open}
                  onClick={() => go({ kind: "puzzle", puzzle: view.puzzle + 1 })}
                  aria-label="다음 문제"
                  className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-300 hover:border-zinc-500 disabled:opacity-30"
                >
                  →
                </button>
              </>
            )}
            <span className="font-game-title text-zinc-200">{heading}</span>
            {helpButton}
          </nav>
          {round && (
            <InkyGame
              key={gameKey}
              cards={cards}
              keywords={keywords}
              colorLabels={colorLabels}
              version={version}
              round={round}
              saved={view.kind === "puzzle" ? progress[view.puzzle] : undefined}
              onProgress={view.kind === "puzzle" ? (next) => {
                writeInkyProgress(view.puzzle, next);
                setProgress((current) => ({ ...current, [view.puzzle]: next }));
              } : undefined}
              copy={copy}
              tutorialRun={tutorial?.game === gameKey ? tutorial.run : 0}
              gameLocale={gameLocale}
              inklet={inklet}
            />
          )}
        </>
      )}
    </InkletLinesProvider>
  );
}
