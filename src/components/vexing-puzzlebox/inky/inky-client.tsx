"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import StaticImage from "@/components/ui/static-image";
import { anchoredOpening, cardText, fragmentAt, replayRound, randomFragment, type InkyAnchor, type InkyLang } from "@/lib/blank-card";
import { seededRandom } from "@/lib/beta-art-quiz";
import type { InkyGameCopy } from "@/lib/borrowed-game-copy-types";
import type { CodexCard, CodexKeyword, MonsterSpineAsset } from "@/lib/codex-types";
import { switchGameLocalePath, type GameLocale } from "@/lib/i18n";
import { INKY_PRELAUNCH, cardKey, decodeShare, openPuzzleCount, puzzleDate, inkyBasePath, puzzleOfDate, puzzleSeed, type SharedPuzzle } from "@/lib/inky-daily";
import {
  markInkyTutorialSeen,
  readInkyProgress,
  readInkyTutorialSeen,
  writeInkyProgress,
  type InkyProgress,
} from "@/lib/vexing-puzzlebox-storage";
import { InkletLinesProvider } from "./inklet-lines-provider";
import InkyGame, { type InkyResult, type InkyRound } from "./inky-game";
import { InkyMaker } from "./maker";
import { INKY_PRIMARY_BUTTON, INKY_SECONDARY_BUTTON } from "./buttons";
import { useAuth } from "@/hooks/use-auth";
import { puzzleboxPlayer, submitPuzzleboxRun, type PuzzleboxSubmitResult } from "@/hooks/use-puzzlebox-scores";
import { localizeHrefWithGameLocale } from "@/lib/i18n";
import { INTERNAL_TOKEN_LINK_CLASS } from "@/lib/service-link-classes";
import { INKY_TOKEN_SRC, RANKINGS_TOKEN_SRC, VEXING_PUZZLEBOX_RANKINGS_HREF } from "@/lib/vexing-puzzlebox";
import type { InkyRun } from "@/lib/vexing-puzzlebox-score";
import { serviceMessages } from "@/messages/service";


/** The lightbulb of the game's tutorial (FTUE) popup, cut out of `ui/ftue_popup.png`: the tutorial button. */
const TUTORIAL_BULB = "/images/sts2/ui/ftue_bulb.webp";

const CAROUSEL_ARROW = "flex h-8 w-8 items-center justify-center drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)] transition-transform enabled:hover:scale-110 disabled:opacity-25";

type View =
  | { kind: "puzzle"; puzzle: number }
  | { kind: "list" }
  | { kind: "shared"; share: SharedPuzzle; code: string }
  | { kind: "make" };


/** Every view has its own path under the root: a date, `calendar`, `make`, a shared code. */
function viewPath(view: View): string {
  if (view.kind === "puzzle") return `/${puzzleDate(view.puzzle)}`;
  if (view.kind === "list") return "/calendar";
  if (view.kind === "shared") return `/${view.code}`;
  return "/make";
}

/** A puzzle's KST date ("11월 29일", "Nov 29"): puzzles open at 0시 KST everywhere. */
function formatDate(date: string, lang: InkyLang): string {
  const [, month, day] = date.split("-").map(Number);
  if (lang === "kor") return `${month}월 ${day}일`;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(Date.UTC(2026, month - 1, day));
}

function formatSharedAt(ms: number, lang: InkyLang): string {
  if (lang === "kor") {
    return new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Seoul" }).format(new Date(ms));
  }
  // KST spelled out ("GMT+9"): the puzzles' day is Korea's.
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Seoul",
    timeZoneName: "short",
  }).format(new Date(ms));
}

type PuzzleStatus = "new" | "playing" | "won" | "lost";

/** The 잉크투성이 token as a status mark: dark untouched, dim while playing, inked when solved, red when lost. */
function StatusMark({ status, labels }: { status: PuzzleStatus; labels: Record<PuzzleStatus, string> }) {
  const tone = {
    new: "opacity-25 grayscale",
    playing: "opacity-60 grayscale",
    won: "",
    lost: "[filter:sepia(1)_saturate(6)_hue-rotate(-48deg)_brightness(0.8)]",
  }[status];
  const label = labels[status];
  return (
    <span title={label} aria-label={label} role="img" className="inline-flex h-7 w-7 shrink-0">
      <StaticImage src={INKY_TOKEN_SRC} alt="" width={56} height={56} className={`h-full w-full object-contain ${tone}`} />
    </span>
  );
}

const WEEKDAYS: Record<InkyLang, string[]> = {
  kor: ["일", "월", "화", "수", "목", "금", "토"],
  eng: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};

/** The puzzles as month calendars, newest month first: each open day is its puzzle's status mark. */
function InkyCalendar({
  open,
  lang,
  statusOf,
  statusLabels,
  onPick,
}: {
  open: number;
  lang: InkyLang;
  statusOf: (puzzle: number) => PuzzleStatus;
  statusLabels: Record<PuzzleStatus, string>;
  onPick: (puzzle: number) => void;
}) {
  // Puzzle dates are KST calendar days, kept as "YYYY-MM-DD" and laid out in UTC so no zone shifts them.
  const byDate = new Map(Array.from({ length: open }, (_, i) => [puzzleDate(i + 1), i + 1]));
  const first = puzzleDate(1);
  const last = puzzleDate(open);
  const months: { year: number; month: number }[] = [];
  let [y, m] = last.split("-").map(Number);
  while (`${y}-${String(m).padStart(2, "0")}` >= first.slice(0, 7)) {
    months.push({ year: y, month: m });
    m -= 1;
    if (m === 0) {
      y -= 1;
      m = 12;
    }
  }
  const monthTitle = (year: number, month: number) => (lang === "kor"
    ? `${year}년 ${month}월`
    : new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(year, month - 1, 1)));
  return (
    <div className="flex flex-col gap-6" data-inky-calendar>
      {months.map(({ year, month }) => {
        const lead = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
        const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
        return (
          <section key={`${year}-${month}`}>
            <h3 className="mb-2 font-game-title text-base text-zinc-200">{monthTitle(year, month)}</h3>
            <div className="grid grid-cols-7 gap-1 text-center">
              {WEEKDAYS[lang].map((day, i) => (
                <div key={day} className={`pb-1 text-xs ${i === 0 ? "text-red-300/70" : "text-zinc-500"}`}>{day}</div>
              ))}
              {Array.from({ length: lead }, (_, i) => <div key={`lead-${i}`} />)}
              {Array.from({ length: days }, (_, i) => {
                const day = i + 1;
                const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const puzzle = byDate.get(date);
                if (!puzzle) {
                  return (
                    <div key={day} className="flex aspect-square flex-col items-center justify-start rounded-md p-1 text-xs text-zinc-700">
                      {day}
                    </div>
                  );
                }
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => onPick(puzzle)}
                    aria-label={`${date} · ${statusLabels[statusOf(puzzle)]}`}
                    className={`flex aspect-square flex-col items-center justify-between rounded-md border bg-zinc-900/70 p-1 text-xs text-zinc-200 hover:border-primary/60 ${puzzle === open ? "border-primary/70" : "border-zinc-800"}`}
                  >
                    <span className={puzzle === open ? "font-semibold text-primary" : ""}>{day}</span>
                    <StatusMark status={statusOf(puzzle)} labels={statusLabels} />
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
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
  anchors,
  copy,
  inklet,
  lang,
  gameLocale,
}: {
  cards: CodexCard[];
  keywords: CodexKeyword[];
  colorLabels: Record<string, string>;
  version: string;
  /** Card keys by puzzle number − 1, so the page source doesn't list the answers by name. */
  schedule: number[];
  /** Each daily puzzle's opening anchor, by puzzle number − 1. */
  anchors: (InkyAnchor | null)[];
  copy: InkyGameCopy;
  inklet: MonsterSpineAsset | null;
  lang: InkyLang;
  gameLocale: GameLocale;
}) {
  const messages = serviceMessages[lang === "kor" ? "ko" : "en"];
  const ui = messages.vexingPuzzlebox.inky;
  const statusLabels = { new: ui.statusNew, playing: ui.statusPlaying, won: ui.statusWon, lost: ui.statusLost };
  const date = (puzzle: number) => formatDate(puzzleDate(puzzle), lang);
  const byKey = useMemo(() => new Map(cards.map((card) => [cardKey(card.id), card])), [cards]);
  const poolTexts = useMemo(() => cards.map((card) => cardText(card, lang)), [cards, lang]);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(0);
  const [view, setView] = useState<View>({ kind: "list" });
  const [progress, setProgress] = useState<Record<string, InkyProgress>>({});
  // Bumped to run the in-game tutorial; the first visit runs it once.
  const [tutorial, setTutorial] = useState<{ game: string; run: number } | null>(null);
  const { ensureUser } = useAuth();
  const [submission, setSubmission] = useState<{ puzzle: number; pending: boolean; result: PuzzleboxSubmitResult | null } | null>(null);
  const [shared, setShared] = useState(false);
  const rankCopy = messages.vexingPuzzlebox;

  const statusOf = useCallback((puzzle: number, from: Record<string, InkyProgress>): PuzzleStatus => {
    const saved = from[puzzle];
    const card = byKey.get(schedule[puzzle - 1]);
    if (!saved || !card) return "new";
    const text = cardText(card, lang);
    const opening = anchoredOpening(text, anchors[puzzle - 1], poolTexts, seededRandom(puzzleSeed(puzzle)));
    const { status } = replayRound(text, card.id, opening, saved.proposals, saved.guesses);
    if (status !== "playing") return status;
    return saved.proposals.length + saved.guesses.length + saved.hints.length > 0 ? "playing" : "new";
  }, [byKey, schedule, anchors, poolTexts, lang]);

  // The path picks the view; the root picks for the visitor: today's puzzle until this device has
  // finished it, then the calendar.
  const resolve = useCallback((count: number, saved: Record<string, InkyProgress>): View | null => {
    const slug = window.location.pathname.slice(inkyBasePath(window.location.pathname).length).replace(/^\/+|\/+$/g, "");
    if (!slug) {
      if (count === 0) return { kind: "list" };
      return ["won", "lost"].includes(statusOf(count, saved)) ? { kind: "list" } : { kind: "puzzle", puzzle: count };
    }
    if (slug === "calendar") return { kind: "list" };
    if (slug === "make") return { kind: "make" };
    const puzzle = puzzleOfDate(slug);
    if (puzzle !== null) return puzzle <= count ? { kind: "puzzle", puzzle } : { kind: "list" };
    const share = decodeShare(slug);
    if (share && share.lang !== lang) {
      // A link counts in its own language's text: open it on that language's page.
      window.location.replace(`${switchGameLocalePath(window.location.pathname, share.lang)}${window.location.search}`);
      return null;
    }
    return share && byKey.has(share.cardKey) ? { kind: "shared", share, code: slug } : { kind: "list" };
  }, [byKey, lang, statusOf]);

  const openAt = (next: View, mode: "push" | "replace") => {
    const url = new URL(window.location.href);
    url.pathname = `${inkyBasePath(url.pathname)}${viewPath(next)}`;
    // `pnpm dev` keeps `?now=` across views.
    const keep = url.searchParams.get("now");
    url.search = keep ? `?now=${encodeURIComponent(keep)}` : "";
    if (url.toString() !== window.location.href) {
      window.history[mode === "push" ? "pushState" : "replaceState"](window.history.state, "", url.toString());
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // `pnpm dev` only: `?now=2026-12-03T09:00+09:00` stands in for the clock.
    const now = process.env.NODE_ENV === "development" && params.get("now") ? Date.parse(params.get("now")!) : Date.now();
    const count = openPuzzleCount(now, schedule.length);
    const saved = readInkyProgress(lang);
    const first = resolve(count, saved);
    if (!first) return;
    /* eslint-disable react-hooks/set-state-in-effect -- the day and the URL are only known in the browser */
    setOpen(count);
    setProgress(saved);
    setView(first);
    openAt(first, "replace");
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [schedule.length, resolve, lang]);

  // Back and forward, and the header's link to the root, change the path under a mounted page.
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  useEffect(() => {
    if (!ready || pathname === seenPath) return;
    /* eslint-disable react-hooks/set-state-in-effect -- follows the URL */
    setSeenPath(pathname);
    const saved = readInkyProgress(lang);
    const next = resolve(open, saved);
    if (!next) return;
    setProgress(saved);
    setView(next);
    setShared(false);
    /* eslint-enable react-hooks/set-state-in-effect */
    openAt(next, "replace");
  }, [pathname, ready, seenPath, open, resolve, lang]);

  const go = (next: View) => {
    setView(next);
    setShared(false);
    openAt(next, "push");
    window.scrollTo({ top: 0 });
  };


  // A first-time visitor gets the tutorial on the first round they open that is still to play.
  const [replay, setReplay] = useState(0);
  // The tutorial button is for a round under way; a finished one hides it.
  const [playing, setPlaying] = useState(true);
  const gameKey = view.kind === "puzzle" ? `p${view.puzzle}-${replay}` : view.kind === "shared" ? `s${view.share.sharedAt}` : "";
  useEffect(() => {
    if (!ready || !gameKey || readInkyTutorialSeen()) return;
    if (view.kind === "puzzle" && statusOf(view.puzzle, progress) !== "new") return;
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- the seen flag lives in the browser */
    setTutorial({ game: gameKey, run: 1 });
    markInkyTutorialSeen();
  }, [ready, gameKey, view, progress, statusOf]);

  if (!ready) return <div className="min-h-[60vh]" aria-busy="true" />;

  const helpButton = (
    <button
      type="button"
      onClick={() => setTutorial((current) => ({ game: gameKey, run: (current?.run ?? 0) + 1 }))}
      aria-label={ui.tutorial}
      title={ui.tutorial}
      className="ml-auto drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)] transition-transform hover:scale-110"
    >
      <StaticImage src={TUTORIAL_BULB} alt="" width={33} height={43} className="h-8 w-auto" />
    </button>
  );

  const listButton = (
    <button type="button" onClick={() => go({ kind: "list" })} className={INKY_SECONDARY_BUTTON}>
      {rankCopy.puzzleList}
    </button>
  );
  const makeButton = (
    <button
      type="button"
      onClick={() => go({ kind: "make" })}
      className={`${view.kind === "list" ? "ml-auto " : ""}${INKY_PRIMARY_BUTTON}`}
    >
      {ui.make}
    </button>
  );

  // A daily round ends once: its first finish is what the rankings keep.
  const submit = (puzzle: number, run: InkyRun) => {
    setSubmission({ puzzle, pending: true, result: null });
    void submitPuzzleboxRun({
      ensureUser,
      game: "inky",
      board: puzzle,
      run: { ...run, lang, locale: gameLocale },
      player: puzzleboxPlayer(messages.comments.defaultNickname),
    }).then((result) => setSubmission((current) => (current?.puzzle === puzzle ? { puzzle, pending: false, result } : current)));
  };
  const rankSlot = (puzzle: number) => (
    <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs">
      {submission?.puzzle === puzzle && submission.pending && <span className="text-muted-foreground">{rankCopy.submitting}…</span>}
      {submission?.puzzle === puzzle && submission.result && (
        <span className="font-semibold" data-puzzlebox-rank={submission.result.rank}>
          {rankCopy.rankLine.replace("{rank}", String(submission.result.rank)).replace("{players}", String(submission.result.players))}
        </span>
      )}
      <Link
        href={`${localizeHrefWithGameLocale(VEXING_PUZZLEBOX_RANKINGS_HREF, "ko", gameLocale)}?game=inky&board=${puzzle}`}
        prefetch={false}
        className={INTERNAL_TOKEN_LINK_CLASS}
      >
        <StaticImage src={RANKINGS_TOKEN_SRC} alt="" width={58} height={32} className="h-4 w-auto object-contain" />
        {rankCopy.viewRankings}
      </Link>
    </p>
  );

  // The result modal's way out: older puzzles, a custom round of this card, and the result to share.
  const resultActions = function ResultActions(result: InkyResult) {
    const share = async () => {
      const url = new URL(window.location.href);
      url.hash = "";
      url.search = "";
      const line = `${copy.title} ${heading} · ${ui.score.replace("{total}", String(result.total))}`;
      const text = `${line}\n${url.toString()}`;
      try {
        if (navigator.share) await navigator.share({ text });
        else await navigator.clipboard.writeText(text);
        setShared(true);
      } catch {
        // A closed share sheet changes nothing.
      }
    };
    const puzzle = view.kind === "puzzle" ? view.puzzle : null;
    return (
      <div className="flex flex-col gap-2">
        <button type="button" onClick={share} className={INKY_PRIMARY_BUTTON}>
          {shared ? ui.shareCopied : ui.share}
        </button>
        <div className="flex gap-2">
          <button type="button" onClick={() => go({ kind: "list" })} className={`${INKY_SECONDARY_BUTTON} flex-1`}>{ui.playMore}</button>
          <button type="button" onClick={() => go({ kind: "make" })} className={`${INKY_SECONDARY_BUTTON} flex-1`}>{ui.make}</button>
        </div>
        {process.env.NODE_ENV === "development" && puzzle !== null && (
          // `pnpm dev` only: play this puzzle again from scratch.
          <button
            type="button"
            onClick={() => {
              const empty = { proposals: [], guesses: [], hints: [] };
              writeInkyProgress(lang, puzzle, empty);
              setProgress((current) => ({ ...current, [puzzle]: empty }));
              setReplay((value) => value + 1);
            }}
            className="self-center text-xs text-muted-foreground underline hover:text-foreground"
          >
            다시 하기 (dev)
          </button>
        )}
      </div>
    );
  };

  let round: InkyRound | null = null;
  let heading = "";
  if (view.kind === "puzzle") {
    const card = byKey.get(schedule[view.puzzle - 1]);
    if (card) round = { kind: "daily", puzzle: view.puzzle, answerId: card.id, seed: puzzleSeed(view.puzzle), anchor: anchors[view.puzzle - 1] };
    heading = date(view.puzzle);
  } else if (view.kind === "shared") {
    const card = byKey.get(view.share.cardKey)!;
    const text = cardText(card, lang);
    const opening = fragmentAt(text, view.share.start, view.share.length) ?? randomFragment(text);
    round = { kind: "shared", answerId: card.id, opening };
    heading = ui.shared.replace("{date}", formatSharedAt(view.share.sharedAt, lang));
  }

  return (
    <InkletLinesProvider copy={copy}>
      {view.kind === "make" ? (
        <>
          <nav className="mb-4 flex items-center gap-2 text-sm">
            {listButton}
            <span className="font-game-title text-zinc-200">{ui.make}</span>
          </nav>
          <InkyMaker cards={cards} lang={lang} />
        </>
      ) : view.kind === "list" ? (
        <section className="mx-auto max-w-2xl">
          <div className="mb-3 flex items-center gap-2">
            {makeButton}
          </div>
          {open === 0 ? (
            <p className="text-sm text-zinc-400">{ui.firstOpens.replace("{date}", date(INKY_PRELAUNCH + 1))}</p>
          ) : (
            <InkyCalendar
              open={open}
              lang={lang}
              statusOf={(puzzle) => statusOf(puzzle, progress)}
              statusLabels={statusLabels}
              onPick={(puzzle) => go({ kind: "puzzle", puzzle })}
            />
          )}
        </section>
      ) : (
        <>
          {/* The board alone: the list, custom rounds and sharing wait in the result. */}
          <nav className="mb-4 flex items-center gap-1.5 text-sm">
            {view.kind === "puzzle" ? (
              // The Connections carousel: the day before and after, within the open puzzles.
              <>
                <button
                  type="button"
                  aria-label={rankCopy.olderPuzzle}
                  disabled={view.puzzle <= 1}
                  onClick={() => go({ kind: "puzzle", puzzle: view.puzzle - 1 })}
                  className={CAROUSEL_ARROW}
                >
                  <StaticImage src="/images/sts2/ui/settings_tiny_left_arrow.png" alt="" width={32} height={32} className="object-contain" />
                </button>
                <span className="font-game-title text-lg text-zinc-200 tabular-nums">{heading}</span>
                <button
                  type="button"
                  aria-label={rankCopy.newerPuzzle}
                  disabled={view.puzzle >= open}
                  onClick={() => go({ kind: "puzzle", puzzle: view.puzzle + 1 })}
                  className={CAROUSEL_ARROW}
                >
                  <StaticImage src="/images/sts2/ui/settings_tiny_right_arrow.png" alt="" width={32} height={32} className="object-contain" />
                </button>
              </>
            ) : (
              <span className="font-game-title text-lg text-zinc-200">{heading}</span>
            )}
            {playing && helpButton}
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
                writeInkyProgress(lang, view.puzzle, next);
                setProgress((current) => ({ ...current, [view.puzzle]: next }));
              } : undefined}
              copy={copy}
              tutorialRun={tutorial?.game === gameKey ? tutorial.run : 0}
              onFinish={view.kind === "puzzle" ? (run) => submit(view.puzzle, run) : undefined}
              rankSlot={view.kind === "puzzle" ? rankSlot(view.puzzle) : undefined}
              resultTitle={heading}
              resultActions={resultActions}
              lang={lang}
              inklet={inklet}
              onPlayingChange={setPlaying}
            />
          )}
        </>
      )}
    </InkletLinesProvider>
  );
}
