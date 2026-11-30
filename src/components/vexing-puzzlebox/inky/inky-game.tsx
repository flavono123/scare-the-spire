"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { CardTile } from "@/components/codex/card-tile";
import {
  CARD_TYPE_FILTER_ICONS,
  COLORLESS_FILTER_ICON,
  TOKEN_FILTER_ICON,
} from "@/components/codex/codex-filter-assets";
import { GameHoverTip } from "@/components/codex/hover-tip";
import StaticImage from "@/components/ui/static-image";
import { useMerchantSay } from "@/components/vexing-puzzlebox/merchant-feedback";
import type { CodexCard, CodexKeyword, MonsterSpineAsset } from "@/lib/codex-types";
import { MonsterSpineStage } from "@/components/codex/monster-spine-stage";
import { InkyCopyPanel } from "./copy-panel";
import type { InkyGameCopy } from "@/lib/borrowed-game-copy-types";
import type { InkyProgress } from "@/lib/vexing-puzzlebox-storage";
import { serviceMessages } from "@/messages/service";
import {
  HINTS,
  HINT_KEYS,
  HINT_LABELS,
  LIVES,
  anchoredOpening,
  cardText,
  hintPoints,
  hintValue,
  isRefusedProposal,
  matchProposal,
  normalizeProposal,
  openingFragment,
  replayRound,
  scoreLines,
  totalScore,
  type Fragment,
  type HintKey,
  type InkyAnchor,
  type InkyLang,
  type ScoreLine,
} from "@/lib/blank-card";
import { seededRandom } from "@/lib/beta-art-quiz";
import { INKY_HINT_POINTS, type InkyRun } from "@/lib/vexing-puzzlebox-score";
import { playPurchaseFailedWiggle } from "@/lib/merchant-feedback";
import { matchEntities } from "@/lib/chemical-utils";
import type { EntityInfo } from "@/components/patch-note-renderer";
import { HintRoulette, type HintOption } from "./hint-roulette";
import { ServiceModalFrame } from "@/components/service-modal-frame";
import { cardKey, puzzleDate, puzzleSeed } from "@/lib/inky-daily";
import { InkyScoreCalculator } from "./score-calculator";
import { InkyScoreBoard } from "./score-board";
import { InkyCoach } from "./inky-coach";

// Near-black grayscale: darker than any game frame (curse frames sit at v=0.55), so a ghost never reads as a real value.
export const GHOST_FILTER = "grayscale(1) brightness(0.3)";
export const GHOST_TEXT = "#5b5b5b";
export const GHOST_STROKE = "#151515";
const ROTATE_MS = 700;
const SPEEDS = [1, 2, 4, 8, 16] as const;
const DEFAULT_SPEED = 4;
const CARD_WIDTH = 300;
export const HIDDEN_RUN = { color: "transparent", textShadow: "none" } as const;
const HEART_SRC = "/images/sts2/ui/topbar/top_bar_heart.png";

const VALUE_ORDER: Record<HintKey, string[]> = {
  cost: ["0", "1", "2", "3", "4", "5", "6", "9", "12", "X", ""],
  color: ["ironclad", "silent", "defect", "necrobinder", "regent", "fool", "colorless", "curse", "token"],
  rarity: ["기본", "일반", "고급", "희귀", "토큰", "상태이상", "저주"],
  type: ["공격", "스킬", "파워", "상태이상", "저주"],
};
const ROTATE_OFFSET: Record<HintKey, number> = { cost: 0, color: 3, rarity: 5, type: 1 };
const CURSE_ICON = "/images/game-assets/card-library/filter_curse.webp";
const STATUS_ICON = "/images/game-assets/card-library/filter_status.webp";
const REWARD_ICON = "/images/sts2/ui/reward-screen";
const HINT_ICON: Record<HintKey, Record<string, string>> = {
  cost: {},
  color: {
    ironclad: "/images/sts2/relics/yummy_cookie_ironclad.webp",
    silent: "/images/sts2/relics/yummy_cookie_silent.webp",
    defect: "/images/sts2/relics/yummy_cookie_defect.webp",
    necrobinder: "/images/sts2/relics/yummy_cookie_necro.webp",
    regent: "/images/sts2/relics/yummy_cookie_regent.webp",
    fool: "/images/sts2/relics/yummy_cookie_fool.webp",
    colorless: COLORLESS_FILTER_ICON,
    curse: CURSE_ICON,
    token: TOKEN_FILTER_ICON,
  },
  // The reward row icons of a guaranteed-rarity card reward; rarities without one borrow the compendium filters.
  rarity: {
    기본: `${REWARD_ICON}/reward_icon_card.webp`,
    일반: `${REWARD_ICON}/reward_icon_card.webp`,
    고급: `${REWARD_ICON}/reward_icon_uncommon.webp`,
    희귀: `${REWARD_ICON}/reward_icon_rare.webp`,
    토큰: TOKEN_FILTER_ICON,
    상태이상: STATUS_ICON,
    저주: CURSE_ICON,
  },
  type: { ...CARD_TYPE_FILTER_ICONS, 상태이상: STATUS_ICON, 저주: CURSE_ICON },
};

interface Proposal {
  text: string;
  hit: boolean;
}

/** The wipe's tunables, edited live from the 닦기 연출 panel. */
interface InkFx {
  letterMs: number;
  gapMs: number;
  settleMs: number;
  ink: string;
  glowPx: number;
  blurPx: number;
  nibPx: number;
}
/** The ink the card is blotted with. */
const INK_BLACK = "#0b0710";
const INK_FX: InkFx = { letterMs: 170, gapMs: 120, settleMs: 450, ink: INK_BLACK, glowPx: 10, blurPx: 2, nibPx: 14 };
const INKLET_FALLBACK = "/images/sts2/monsters-render/inklet.webp";
/** md: the two-column layout, where the Inklet's Spine stands under the inputs. */
const WIDE_QUERY = "(min-width: 768px)";
/** xl: room for a third column, where the Inklet stands like a monster across from the card. */
const STAGE_QUERY = "(min-width: 1280px)";
function subscribeQuery(query: string) {
  return (onChange: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  };
}
const subscribeWide = subscribeQuery(WIDE_QUERY);
const subscribeStage = subscribeQuery(STAGE_QUERY);

interface Flight {
  id: number;
  indices: Set<number>;
}

type Status = "playing" | "won" | "lost";

/** A finished round, for the result modal's share line. */
export interface InkyResult {
  solved: boolean;
  total: number;
  /** One mark per word: 🟩 found on the card, 🟥 a miss. */
  marks: string;
}

/** The tutorial bodies the dev page can proofread live. */
type CoachCopy = Record<"coachIntro" | "coachWord" | "coachHint" | "coachGuess", string>;
const COACH_KEYS: (keyof CoachCopy)[] = ["coachIntro", "coachWord", "coachHint", "coachGuess"];

/** What is being played: a daily puzzle, a shared link, or the dev page's free rounds. */
export type InkyRound =
  | { kind: "daily"; puzzle: number; answerId: string; seed: number; anchor: InkyAnchor | null }
  | { kind: "shared"; answerId: string; opening: Fragment }
  | { kind: "dev"; answerId: string; seed: number };

function pickAnswer(cards: CodexCard[], id?: string): CodexCard {
  return cards.find((card) => card.id === id) ?? cards[Math.floor(Math.random() * cards.length)];
}

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** CardTile layers (data-card-layer) each hint paints. */
const HINT_LAYERS: Record<HintKey, string[]> = {
  cost: ["cost", "star-cost"],
  color: ["frame", "cost"],
  rarity: ["banner", "portrait-border", "type-plaque"],
  type: ["frame", "portrait-border", "type-plaque"],
};

/** Card transform / evolution beat: the part goes white, then its real look shows through. */
function playWhiteFlash(elements: HTMLElement[]): void {
  if (reducedMotion()) return;
  for (const element of elements) {
    // Keep the layer's own tint under the flash so it ends on its real look.
    const base = element.style.filter;
    element.animate(
      [
        { filter: `${base} brightness(0) invert(1)` },
        { filter: `${base} brightness(0) invert(1)`, offset: 0.25 },
        { filter: `${base} brightness(1) invert(0)` },
      ],
      { duration: 650, easing: "ease-out" },
    );
  }
}

export default function InkyGame({
  cards,
  keywords,
  colorLabels,
  version,
  round,
  saved,
  onProgress,
  copy,
  dev = false,
  tutorialRun = 0,
  onTutorialEnd,
  onFinish,
  rankSlot,
  resultTitle,
  resultActions,
  lang,
  inklet,
  daily,
}: {
  cards: CodexCard[];
  keywords: CodexKeyword[];
  colorLabels: Record<string, string>;
  version: string;
  round: InkyRound;
  /** A daily round played earlier, replayed into place. */
  saved?: InkyProgress;
  onProgress?: (progress: InkyProgress) => void;
  copy: InkyGameCopy;
  /** The dev page: free rounds, test controls and tuning panels. */
  dev?: boolean;
  /** Bumped to run the tutorial on this round; 0 never runs it. */
  tutorialRun?: number;
  onTutorialEnd?: () => void;
  /** A round played to its end here (not one replayed finished): the counts the rankings score. */
  onFinish?: (run: InkyRun) => void;
  /** Under the score board: the rank once the server answers. */
  rankSlot?: ReactNode;
  /** The result modal's title: the puzzle's date or the shared round. */
  resultTitle?: string;
  /** The result modal's buttons: the puzzle list, a custom round, sharing. */
  resultActions?: (result: InkyResult) => ReactNode;
  /** The language of the cards and the board. */
  lang: InkyLang;
  /** The Inklet's Spine asset; null falls back to its still. */
  inklet: MonsterSpineAsset | null;
  /** Dev: the daily schedule, to play any daily puzzle exactly as the live page opens it. */
  daily?: { schedule: number[]; anchors: (InkyAnchor | null)[]; puzzle?: number };
}) {
  const say = useMerchantSay();
  const ui = serviceMessages[lang === "kor" ? "ko" : "en"].vexingPuzzlebox.inky;
  const texts = useMemo(() => new Map(cards.map((card) => [card.id, cardText(card, lang)])), [cards, lang]);
  const poolTexts = useMemo(() => [...texts.values()], [texts]);
  // Dev: which daily puzzle is on the board (null for a free round), to replay it exactly.
  const [devPuzzle, setDevPuzzle] = useState<number | null>(dev ? daily?.puzzle ?? null : null);
  // Ranked rounds score with the frozen points the server uses; the dev page's free rounds tune them from the pool.
  const tunedPoints = useMemo(() => hintPoints(cards), [cards]);
  const points = dev && devPuzzle === null ? tunedPoints : INKY_HINT_POINTS;
  const rotation = useMemo(() => {
    const present = (key: HintKey) => new Set(cards.map((card) => hintValue(card, key)));
    return Object.fromEntries(
      HINT_KEYS.map((key) => [key, VALUE_ORDER[key].filter((value) => present(key).has(value))]),
    ) as Record<HintKey, string[]>;
  }, [cards]);
  const labels = useMemo(() => {
    const typeLabels = new Map(cards.map((card) => [card.type as string, card.typeLabel]));
    const rarityLabels = new Map(cards.map((card) => [card.rarity as string, card.rarityLabel]));
    return { typeLabels, rarityLabels };
  }, [cards]);
  const valueLabel = useCallback((key: HintKey, value: string) => {
    if (key === "color") return colorLabels[value] ?? value;
    if (key === "rarity") return labels.rarityLabels.get(value) ?? value;
    if (key === "type") return labels.typeLabels.get(value) ?? value;
    return value === "" ? (lang === "kor" ? "없음" : "None") : value;
  }, [colorLabels, labels, lang]);
  const hintOptions = useMemo(() => Object.fromEntries(HINT_KEYS.map((key) => [
    key,
    rotation[key].map((value): HintOption => (key === "cost"
      ? value === ""
        ? { value, label: valueLabel(key, value), icon: "/images/game-assets/card-misc/card_unplayable_icon.png" }
        : { value, label: valueLabel(key, value), icon: "/images/game-assets/card-misc/energy_colorless.png", overlay: value }
      : {
        value,
        label: valueLabel(key, value),
        icon: HINT_ICON[key][value] ?? CURSE_ICON,
        // Basic and Common share one game look; dim Basic so the roulette tells them apart.
        filter: key === "rarity" && value === "기본" ? "brightness(0.7)" : undefined,
      })),
  ])) as Record<HintKey, HintOption[]>, [rotation, valueLabel]);
  const cardEntities = useMemo<EntityInfo[]>(
    () => cards.map((card) => ({ id: card.id, nameKo: card.name, nameEn: card.nameEn, imageUrl: card.imageUrl, color: card.color, type: "card" })),
    [cards],
  );
  const keywordNames = useMemo(
    () => keywords.map((keyword) => keyword.name).filter((name) => poolTexts.some((text) => matchProposal(text, name).length > 0)),
    [keywords, poolTexts],
  );

  const [answer, setAnswer] = useState<CodexCard>(() => pickAnswer(cards, round.answerId));
  // A 2-3 unit run of the text sits in place from the start. A daily puzzle's is the same for everyone,
  // and opens on the same anchor in either language.
  const [opening, setOpening] = useState(() => (round.kind === "shared"
    ? round.opening
    : round.kind === "daily"
      ? anchoredOpening(texts.get(answer.id)!, round.anchor, poolTexts, seededRandom(round.seed))
      : openingFragment(texts.get(answer.id)!, poolTexts, seededRandom(round.seed))));
  // A saved round replays into place, lives and all.
  const [played] = useState(() => replayRound(texts.get(answer.id)!, answer.id, opening, saved?.proposals ?? [], saved?.guesses ?? []));
  const [hints, setHints] = useState<Partial<Record<HintKey, string>>>(
    () => Object.fromEntries((saved?.hints ?? []).map((key) => [key, hintValue(answer, key)])) as Partial<Record<HintKey, string>>,
  );
  const [lives, setLives] = useState(played.livesLeft);
  const [hurt, setHurt] = useState(0);
  const [attempts, setAttempts] = useState(played.proposals.length);
  const [submissions, setSubmissions] = useState(saved?.guesses.length ?? 0);
  const [proposals, setProposals] = useState<Proposal[]>(played.proposals);
  const [wrongGuesses, setWrongGuesses] = useState<string[]>(played.wrongGuesses);
  const [guesses, setGuesses] = useState<string[]>(saved?.guesses ?? []);
  const [revealed, setRevealed] = useState<Set<number>>(() => played.revealed);
  const [landed, setLanded] = useState<Set<number>>(() => new Set(opening.offsets));
  const [flight, setFlight] = useState<Flight | null>(null);
  const [landing, setLanding] = useState<"wipe" | "fly">("wipe");
  const [inkFx, setInkFx] = useState<InkFx>(INK_FX);
  const [inkletAttack, setInkletAttack] = useState(0);
  const inkletRef = useRef<HTMLDivElement>(null);
  const inkletIconRef = useRef<HTMLDivElement>(null);
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_QUERY).matches, () => true);
  const stage = useSyncExternalStore(subscribeStage, () => window.matchMedia(STAGE_QUERY).matches, () => true);
  /** Where the Inklet is on this screen: its stage under the inputs, or its icon in the word row. */
  const inkletAnchor = () => inkletRef.current ?? inkletIconRef.current;
  const [status, setStatus] = useState<Status>(played.status);
  // The result opens over the board once a round ends (after the answer card has turned), and on a finished round.
  const [resultOpen, setResultOpen] = useState(false);
  // The tutorial: explain, then a word, then a hint, then the answer box. Each move beat waits
  // for the move or a skip; nothing forces the suggested word or a hint to be used.
  const [coach, setCoach] = useState<"intro" | "word" | "hint" | "end" | null>(null);
  const [coachRun, setCoachRun] = useState(0);
  const [devCoachRun, setDevCoachRun] = useState(0);
  if (tutorialRun + devCoachRun !== coachRun) {
    setCoachRun(tutorialRun + devCoachRun);
    setCoach(tutorialRun + devCoachRun > 0 && status === "playing" ? "intro" : null);
  }
  const [coachCopy, setCoachCopy] = useState<CoachCopy>(() => Object.fromEntries(COACH_KEYS.map((key) => [key, ui[key]])) as CoachCopy);
  const endCoach = () => {
    setCoach(null);
    onTutorialEnd?.();
  };
  const [tick, setTick] = useState(0);
  const [speed, setSpeed] = useState<number>(DEFAULT_SPEED);
  const [word, setWord] = useState("");
  const [wordFocus, setWordFocus] = useState(false);
  const [guessQuery, setGuessQuery] = useState("");
  const [pickQuery, setPickQuery] = useState("");
  const [salt] = useState(() => Math.floor(Math.random() * 1000));
  const [flash, setFlash] = useState<{ key: HintKey; n: number } | null>(null);

  const cardRef = useRef<HTMLDivElement>(null);
  const tileRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const wordInputRef = useRef<HTMLInputElement>(null);
  const flightCounter = useRef(0);
  const clones = useRef<HTMLElement[]>([]);

  const text = texts.get(answer.id)!;

  // Every proposal, answer and hint is saved as it happens.
  const save = (next: { proposals?: string[]; guesses?: string[]; hints?: HintKey[] }) => onProgress?.({
    proposals: next.proposals ?? proposals.map((p) => p.text),
    guesses: next.guesses ?? guesses,
    hints: next.hints ?? (Object.keys(hints) as HintKey[]),
  });
  // Reported once, when a round that was under way here ends.
  const reported = useRef(played.status !== "playing");
  // A round finished here waits for the answer card to turn; a finished round opens with its result.
  const [finishedOnOpen] = useState(played.status !== "playing");
  // A solve kills the Inklet (its own die clip); a solved round reopened finds it already down.
  const inkletMove = status === "won"
    ? { selectedMoveId: "die", selectedMoveNonce: 0, holdDeathPose: finishedOnOpen }
    : { selectedMoveId: inkletAttack > 0 ? "ATTACK" : null, selectedMoveNonce: inkletAttack };
  useEffect(() => {
    if (status === "playing") return;
    const timer = window.setTimeout(() => setResultOpen(true), finishedOnOpen ? 300 : 1400);
    return () => window.clearTimeout(timer);
  }, [status, finishedOnOpen]);
  useEffect(() => {
    if (status === "playing" || reported.current) return;
    reported.current = true;
    onFinish?.({
      hints: HINT_KEYS.filter((key) => hints[key] !== undefined),
      words: attempts,
      misses: proposals.filter((proposal) => !proposal.hit).length,
      guesses: submissions,
      solved: status === "won",
    });
  }, [status, hints, attempts, proposals, submissions, onFinish]);
  const slotStarts = useMemo(() => new Map(text.slots.map((slot) => [slot.slot, slot.start])), [text]);
  const hintsUsed = HINT_KEYS.filter((key) => hints[key] !== undefined);

  useEffect(() => {
    if (status !== "playing") return;
    const timer = window.setInterval(() => setTick((value) => value + 1), ROTATE_MS / speed);
    return () => window.clearInterval(timer);
  }, [status, speed]);

  const clearClones = useCallback(() => {
    clones.current.forEach((clone) => clone.remove());
    clones.current = [];
  }, []);
  useEffect(() => clearClones, [clearClones]);

  const land = useCallback((landing: Flight) => {
    setRevealed((current) => new Set([...current, ...landing.indices]));
    setLanded(new Set(landing.indices));
    setFlight((current) => (current?.id === landing.id ? null : current));
  }, []);

  // Each newly matched run reaches the exact spot the card's own layout gives it: wiped clean of its ink
  // blot (a rag scrubs along it), or flown in from the word box.
  useLayoutEffect(() => {
    if (!flight) return;
    const nodes = [...(cardRef.current?.querySelectorAll<HTMLElement>(`[data-flight="${flight.id}"]`) ?? [])];
    const from = wordInputRef.current?.getBoundingClientRect();
    if (!from || nodes.length === 0 || reducedMotion()) {
      land(flight);
      return;
    }
    let remaining = nodes.length;
    const animations: Animation[] = [];
    let writeAt = 0;
    nodes.forEach((node, i) => {
      const target = node.getBoundingClientRect();
      const own = getComputedStyle(node);
      const parent = getComputedStyle(node.parentElement ?? node);
      const clone = document.createElement("span");
      clone.textContent = node.textContent;
      Object.assign(clone.style, {
        position: "fixed",
        left: `${target.left}px`,
        top: `${target.top}px`,
        fontFamily: own.fontFamily,
        fontSize: own.fontSize,
        fontWeight: own.fontWeight,
        lineHeight: own.lineHeight,
        letterSpacing: own.letterSpacing,
        color: parent.color,
        textShadow: "0 0 8px rgba(0,0,0,0.9)",
        whiteSpace: "pre",
        pointerEvents: "none",
        zIndex: "80",
      });
      document.body.appendChild(clone);
      clones.current.push(clone);
      let animation: Animation;
      if (landing === "wipe") {
        const duration = Math.max(inkFx.letterMs, (node.textContent?.length ?? 1) * inkFx.letterMs);
        const total = duration + inkFx.settleMs;
        // The text sits smudged under the ink and clears as the rag passes.
        animation = clone.animate(
          [
            { filter: `blur(${inkFx.blurPx}px)` },
            { filter: `blur(${inkFx.blurPx}px)`, offset: (duration * 0.5) / total },
            { filter: "blur(0)" },
          ],
          { duration: total, delay: writeAt, easing: "ease-out", fill: "backwards" },
        );
        // Every matched spot is blotted at once; each blot is wiped off in turn, left to right.
        const pad = inkFx.glowPx;
        const blot = document.createElement("span");
        Object.assign(blot.style, {
          position: "fixed",
          left: `${target.left - pad / 2}px`,
          top: `${target.top - pad / 4}px`,
          width: `${target.width + pad}px`,
          height: `${target.height + pad / 2}px`,
          borderRadius: "45%",
          // A wet sheen, so the blot reads on the card's dark text box.
          background: `radial-gradient(ellipse at 35% 30%, rgba(150,120,210,0.45), transparent 55%), ${inkFx.ink}`,
          boxShadow: `0 0 ${pad}px ${pad / 2}px ${inkFx.ink}, inset 0 1px 2px rgba(255,255,255,0.3)`,
          maskImage: "linear-gradient(90deg, transparent 40%, #000 60%)",
          maskSize: "250% 100%",
          maskRepeat: "no-repeat",
          pointerEvents: "none",
          zIndex: "81",
        });
        document.body.appendChild(blot);
        clones.current.push(blot);
        const wipe = blot.animate(
          [{ maskPosition: "100% 0" }, { maskPosition: "0% 0" }],
          { duration, delay: writeAt, easing: "ease-in-out", fill: "both" },
        );
        wipe.onfinish = () => blot.remove();
        animations.push(wipe);
        // The rag scrubs up and down at the edge of the wipe.
        const rag = document.createElement("span");
        Object.assign(rag.style, {
          position: "fixed",
          left: `${target.left - inkFx.nibPx / 2}px`,
          top: `${target.top - target.height * 0.2}px`,
          width: `${inkFx.nibPx}px`,
          height: `${target.height * 1.4}px`,
          borderRadius: "40%",
          background: "linear-gradient(160deg, #f4efe2, #b9b1a0)",
          boxShadow: `0 0 ${pad / 2}px ${inkFx.ink}`,
          opacity: "0",
          pointerEvents: "none",
          zIndex: "82",
        });
        document.body.appendChild(rag);
        clones.current.push(rag);
        const strokes = Math.max(2, Math.round(target.width / (target.height * 0.8)));
        const scrub = rag.animate(
          Array.from({ length: strokes + 1 }, (_, k) => ({
            transform: `translate(${(target.width * k) / strokes}px, ${k % 2 ? -target.height * 0.15 : target.height * 0.15}px) rotate(${k % 2 ? -14 : 14}deg)`,
            opacity: k === strokes ? 0 : 1,
          })),
          { duration, delay: writeAt, easing: "ease-in-out" },
        );
        scrub.onfinish = () => rag.remove();
        animations.push(scrub);
        writeAt += duration + inkFx.gapMs;
      } else {
        const dx = from.left + from.width / 2 - (target.left + target.width / 2);
        const dy = from.top + from.height / 2 - (target.top + target.height / 2);
        animation = clone.animate(
          [
            { transform: `translate(${dx}px, ${dy}px) scale(1.9)`, opacity: 0 },
            { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 48}px) scale(1.5)`, opacity: 1, offset: 0.5 },
            { transform: "translate(0, 0) scale(1)", opacity: 1 },
          ],
          { duration: 720, delay: i * 90, easing: "cubic-bezier(0.25, 0.8, 0.3, 1)", fill: "backwards" },
        );
      }
      animation.onfinish = () => {
        clone.remove();
        clones.current = clones.current.filter((item) => item !== clone);
        remaining -= 1;
        if (remaining === 0) land(flight);
      };
      animations.push(animation);
    });
    // A new round removes the clones; cancelling keeps their landing off the next card.
    return () => animations.forEach((animation) => {
      if (animation.playState !== "finished") animation.cancel();
    });
  }, [flight, land, landing, inkFx]);

  const runState = useCallback(
    (offset: number) => {
      if (revealed.has(offset)) return landed.has(offset) ? "landed" : "shown";
      return flight?.indices.has(offset) ? "flight" : "hidden";
    },
    [revealed, landed, flight],
  );

  const descriptionMask = useMemo(() => ({
    text: (slot: string, value: string) => {
      const start = slotStarts.get(slot);
      if (start === undefined || value.length === 0) return value;
      const runs: ReactNode[] = [];
      let from = 0;
      let state = runState(start);
      for (let i = 1; i <= value.length; i += 1) {
        const next = i < value.length ? runState(start + i) : null;
        if (next === state) continue;
        const piece = value.slice(from, i);
        const key = `${slot}-${from}`;
        if (state === "hidden") runs.push(<span key={key} style={HIDDEN_RUN}>{piece}</span>);
        else if (state === "flight") runs.push(<span key={key} style={HIDDEN_RUN} data-flight={flight?.id}>{piece}</span>);
        else if (state === "landed") runs.push(<span key={key} className="blank-card-landed">{piece}</span>);
        else runs.push(<span key={key}>{piece}</span>);
        from = i;
        if (next) state = next;
      }
      return runs;
    },
    iconHidden: (slot: string) => {
      const start = slotStarts.get(slot);
      return start !== undefined && !revealed.has(start);
    },
  }), [slotStarts, runState, flight, revealed]);


  // The Inklet strikes whenever a life goes.
  const loseLife = () => {
    setInkletAttack((value) => value + 1);
    setLives(lives - 1);
    setHurt((value) => value + 1);
    if (lives - 1 <= 0) setStatus("lost");
  };

  const submitWord = (raw: string) => {
    const proposal = normalizeProposal(raw);
    const form = formRef.current;
    if (status !== "playing" || flight || !proposal || !form) return;
    if (isRefusedProposal(proposal, poolTexts)) {
      playPurchaseFailedWiggle(form);
      say("forbidden", inkletAnchor() ?? form);
      return;
    }
    if (proposals.some((p) => p.text.toLowerCase() === proposal.toLowerCase())) {
      playPurchaseFailedWiggle(form);
      return;
    }
    setAttempts((value) => value + 1);
    const hits = matchProposal(text, proposal);
    setProposals((current) => [...current, { text: proposal, hit: hits.length > 0 }]);
    save({ proposals: [...proposals.map((p) => p.text), proposal] });
    if (coach === "word") {
      // Off the word box, so its keyword chips fold before the hint beat.
      wordInputRef.current?.blur();
      setCoach("hint");
    }
    setWord("");
    if (hits.length === 0) {
      playPurchaseFailedWiggle(form);
      say("failure", inkletAnchor() ?? form);
      loseLife();
      return;
    }
    const fresh = hits.filter((offset) => !revealed.has(offset));
    if (fresh.length > 0) {
      say("success", inkletAnchor() ?? form);
      flightCounter.current += 1;
      setLanded(new Set());
      setFlight({ id: flightCounter.current, indices: new Set(fresh) });
    }
  };

  const onWordSubmit = (event: FormEvent) => {
    event.preventDefault();
    submitWord(word);
  };

  const submitAnswer = (card: CodexCard) => {
    if (status !== "playing" || wrongGuesses.includes(card.id)) return;
    setSubmissions((value) => value + 1);
    setGuesses((current) => [...current, card.id]);
    save({ guesses: [...guesses, card.id] });
    setGuessQuery("");
    if (card.id === answer.id) {
      if (tileRef.current) say("space", tileRef.current);
      setStatus("won");
      return;
    }
    // A wrong card, fitting or not, is the shop's "not enough gold" wiggle on the blank card.
    if (tileRef.current) playPurchaseFailedWiggle(tileRef.current);
    setWrongGuesses((current) => [...current, card.id]);
    const anchor = inkletAnchor();
    if (anchor) say("failure", anchor);
    loseLife();
  };

  const revealHint = (key: HintKey) => {
    if (status !== "playing") return;
    setHints((current) => ({ ...current, [key]: hintValue(answer, key) }));
    save({ hints: [...(Object.keys(hints) as HintKey[]), key] });
    if (coach === "hint") setCoach("end");
    setFlash((current) => ({ key, n: (current?.n ?? 0) + 1 }));
  };

  // After the revealed value has rendered, flash only the layers that hint paints.
  useEffect(() => {
    if (!flash || !tileRef.current) return;
    const selector = HINT_LAYERS[flash.key].map((layer) => `[data-card-layer="${layer}"]`).join(",");
    playWhiteFlash([...tileRef.current.querySelectorAll<HTMLElement>(selector)]);
  }, [flash]);

  /** Dev: a new round, or the same card and opening again (`again`), or a daily puzzle (`puzzle`). */
  const newRound = (next?: CodexCard, again?: Fragment, puzzle: number | null = null) => {
    clearClones();
    const nextAnswer = next ?? pickAnswer(cards);
    const nextOpening = again ?? openingFragment(texts.get(nextAnswer.id)!, poolTexts, Math.random);
    setAnswer(nextAnswer);
    setOpening(nextOpening);
    setHints({});
    setLives(LIVES);
    setHurt(0);
    setAttempts(0);
    setSubmissions(0);
    setProposals([]);
    setWrongGuesses([]);
    setGuesses([]);
    setRevealed(new Set(nextOpening.offsets));
    setLanded(new Set(nextOpening.offsets));
    setFlight(null);
    setStatus("playing");
    setResultOpen(false);
    setDevPuzzle(puzzle);
    reported.current = false;
    setWord("");
    setGuessQuery("");
    const url = new URL(window.location.href);
    url.searchParams.delete("card");
    url.searchParams.delete("p");
    if (puzzle !== null) url.searchParams.set("p", String(puzzle));
    else if (next) url.searchParams.set("card", next.id);
    window.history.replaceState(null, "", url);
  };
  const playDaily = (puzzle: number) => {
    const card = daily && cards.find((item) => cardKey(item.id) === daily.schedule[puzzle - 1]);
    if (!daily || !card) return;
    newRound(card, anchoredOpening(texts.get(card.id)!, daily.anchors[puzzle - 1], poolTexts, seededRandom(puzzleSeed(puzzle))), puzzle);
  };

  const valueOf = (key: HintKey) =>
    hints[key] ?? rotation[key][(tick + ROTATE_OFFSET[key]) % rotation[key].length];

  const color = valueOf("color") as CodexCard["color"];
  const type = valueOf("type") as CodexCard["type"];
  const rarity = valueOf("rarity") as CodexCard["rarity"];
  const cost = valueOf("cost");
  const costKnown = hints.cost !== undefined;
  const blank: CodexCard = {
    ...answer,
    // A neutral id keeps card-specific overlays (Infection) off the blank card.
    id: "BLANK_CARD",
    name: "",
    nameEn: "",
    type,
    typeLabel: labels.typeLabels.get(type) ?? type,
    color,
    visualColor: color,
    rarity,
    rarityLabel: labels.rarityLabels.get(rarity) ?? rarity,
    cost: costKnown && cost === "" ? -1 : 0,
    isXCost: false,
    starCost: costKnown ? answer.starCost : null,
    isXStarCost: costKnown ? answer.isXStarCost : false,
    imageUrl: null,
    betaImageUrl: null,
    upgrade: null,
    specialUpgrade: undefined,
    madScienceVariant: undefined,
  };
  const costContent = costKnown && cost === "" ? undefined : (
    <span
      style={costKnown
        ? (hints.color === undefined ? { WebkitTextStrokeColor: GHOST_STROKE } : undefined)
        : { color: GHOST_TEXT, WebkitTextStrokeColor: GHOST_STROKE }}
    >
      {cost}
    </span>
  );

  const wordQuery = normalizeProposal(word);
  const keywordSuggestions = wordFocus && status === "playing"
    ? keywordNames.filter((name) => !proposals.some((p) => p.text.toLowerCase() === name.toLowerCase())
      && (!wordQuery || name.toLowerCase().includes(wordQuery.toLowerCase())))
    : [];

  const searchCards = (query: string, limit: number) => {
    const q = normalizeProposal(query).toLowerCase();
    if (!q) return [];
    return cards.filter((card) => card.name.toLowerCase().includes(q) || card.nameEn.toLowerCase().includes(q)).slice(0, limit);
  };
  // The toybox pickers' search (prefix, 초성, then fuzzy), minus the cards already guessed.
  const answerChoices = matchEntities(
    normalizeProposal(guessQuery),
    cardEntities.filter((entity) => !wrongGuesses.includes(entity.id)),
    12,
  );

  // The coach's word: a keyword or a two-letter run the card says and the board doesn't show yet.
  const suggestion = useMemo(() => {
    if (coach !== "word") return null;
    const unseen = (word: string) => matchProposal(text, word).some((offset) => !revealed.has(offset));
    const keyword = keywordNames.find((name) => unseen(name) && !isRefusedProposal(name, poolTexts));
    if (keyword) return keyword;
    if (lang === "eng") {
      return text.plain.match(/[A-Za-z]{3,}/g)?.find((word) => unseen(word) && !isRefusedProposal(word, poolTexts)) ?? null;
    }
    for (let i = 0; i + 1 < text.plain.length; i += 1) {
      const pair = text.plain.slice(i, i + 2);
      if (/^[가-힣]{2}$/.test(pair) && unseen(pair) && !isRefusedProposal(pair, poolTexts)) return pair;
    }
    return null;
  }, [coach, text, revealed, keywordNames, poolTexts, lang]);

  const lines = status === "playing"
    ? []
    : scoreLines({ solved: status === "won", hintsUsed, attempts, submissions, livesLeft: lives }, points, undefined, lang);
  const answerOption = (key: HintKey) => hintOptions[key].find((option) => option.value === hintValue(answer, key));
  const lineIcon = (line: ScoreLine) => {
    if (line.hint) return answerOption(line.hint)?.icon ?? CURSE_ICON;
    if (line.key === "lives") return HEART_SRC;
    if (line.key === "attempts") return "/images/sts2/nav/patch_notes_icon.png";
    if (line.key === "hole-in-one") return "/images/sts2/relics/vexing_puzzlebox.webp";
    return `${REWARD_ICON}/reward_icon_card.webp`;
  };

  return (
    <div className="text-zinc-100">
      <style>{`
        @keyframes blank-card-land { 0% { text-shadow: 0 0 14px #ffe08a, 0 0 4px #fff; } 100% { text-shadow: inherit; } }
        .blank-card-landed { animation: blank-card-land 900ms ease-out; }
        @keyframes blank-card-hint-pop { 0% { transform: scale(1); } 40% { transform: scale(1.06); } 100% { transform: scale(1); } }
        .blank-card-hint-pop { animation: blank-card-hint-pop 320ms ease-out; }
        @keyframes blank-card-score-line { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        .blank-card-score-line { animation: blank-card-score-line 300ms ease-out; }
        @keyframes blank-card-inklet-jab { 0%, 100% { transform: none; } 30% { transform: translateX(10px) rotate(12deg) scale(1.15); } 60% { transform: translateX(-3px); } }
        .blank-card-inklet-jab { animation: blank-card-inklet-jab 380ms ease-out; }
      `}</style>
      <div className="mx-auto flex max-w-4xl flex-col items-center gap-8 md:flex-row md:items-start md:justify-center xl:max-w-6xl">
        <section className="flex flex-col items-center gap-3">
          <div className="flex w-full items-center justify-between text-sm">
            <span className="flex items-center gap-1" aria-label={ui.lives.replace("{count}", String(lives))} data-inky-tour="lives">
              {Array.from({ length: LIVES }, (_, i) => (
                <StaticImage
                  key={`${i}-${i === lives ? hurt : 0}`}
                  src={HEART_SRC}
                  alt=""
                  width={72}
                  height={60}
                  className={`h-[30px] w-9 object-contain ${i === lives && hurt > 0 ? "beta-quiz-life-lost" : i < lives ? "" : "opacity-35 brightness-50 grayscale"}`}
                />
              ))}
            </span>
            <span className="flex items-center gap-1.5 text-xs">
              <span className="rounded border border-zinc-600 bg-zinc-900 px-1.5 py-0.5 font-mono text-zinc-200">v{version}</span>
            </span>
          </div>
          {/* A lighter table keeps the near-black ghost readable. */}
          <div
            ref={cardRef}
            data-inky-tour="card"
            className="relative rounded-2xl px-8 py-6"
            style={{ background: "radial-gradient(circle at 50% 40%, #4a4f5c 0%, #262a33 75%)" }}
          >
            {hurt > 0 && <div key={`hurt-${hurt}`} className="beta-quiz-hurt pointer-events-none absolute inset-0 z-10 rounded-2xl" aria-hidden="true" />}
            <div ref={tileRef}>
              {status === "playing" ? (
                <CardTile
                  card={blank}
                  showUpgrade={false}
                  showBeta={false}
                  width={CARD_WIDTH}
                  interactive={false}
                  titleContent=""
                  artContent={<div className="h-full w-full bg-[#09090b]" />}
                  costContent={costContent}
                  descriptionMask={descriptionMask}
                  layerFilterSuffix={{
                    character: hints.color === undefined ? GHOST_FILTER : undefined,
                    rarity: hints.rarity === undefined ? GHOST_FILTER : undefined,
                  }}
                />
              ) : (
                <CardTile card={answer} showUpgrade={false} showBeta={false} width={CARD_WIDTH} interactive={false} />
              )}
            </div>
          </div>
          {wide && !stage && status !== "lost" && (
            // Under the card, where nothing grows (the inputs' column changes height as its lists open).
            // It talks from the empty space at its right, so the bubble never covers the card.
            <div className="pointer-events-none relative h-44 w-full" aria-hidden="true">
              <MonsterSpineStage
                asset={inklet}
                fallbackImageUrl={INKLET_FALLBACK}
                monsterName={copy.inkletName}
                {...inkletMove}
                showLoadingLabel={false}
                className="relative h-full w-[9.5rem]"
              />
              <div ref={inkletRef} className="absolute left-[9rem] top-[9.5rem] h-0 w-6" />
            </div>
          )}
        </section>

        <section className="flex w-full max-w-sm flex-col gap-5">
          {status !== "playing" ? (
            <button
              type="button"
              onClick={() => setResultOpen(true)}
              className="rounded bg-primary px-4 py-2.5 text-base font-semibold text-black hover:brightness-110"
            >
              {ui.showResult}
            </button>
          ) : (
            <>
              <form ref={formRef} onSubmit={onWordSubmit} className="flex flex-col gap-2" data-inky-tour="word">
                <label htmlFor="blank-card-word" className="text-base font-semibold text-primary">{ui.words}</label>
                <div className="flex gap-2">
                  {!wide && (
                    // Phones get the Inklet as an icon in the word row; it jabs instead of playing its Spine attack.
                    <div ref={inkletIconRef} className="flex w-10 shrink-0 items-center justify-center" aria-hidden="true">
                      <StaticImage
                        key={inkletAttack}
                        src={INKLET_FALLBACK}
                        alt=""
                        width={80}
                        height={80}
                        className={`h-10 w-10 object-contain ${inkletAttack > 0 ? "blank-card-inklet-jab" : ""}`}
                      />
                    </div>
                  )}
                  <input
                    id="blank-card-word"
                    ref={wordInputRef}
                    value={word}
                    onChange={(event) => setWord(event.target.value)}
                    onFocus={() => setWordFocus(true)}
                    onBlur={() => setWordFocus(false)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") event.currentTarget.blur();
                    }}
                    placeholder={ui.wordPlaceholder}
                    autoComplete="off"
                    className="min-w-0 flex-1 rounded border-2 border-primary/50 bg-zinc-900 px-3 py-2.5 text-lg text-zinc-100 outline-none focus:border-primary"
                  />
                  <button
                    type="submit"
                    disabled={Boolean(flight)}
                    className="rounded bg-primary px-4 text-base font-semibold text-black hover:brightness-110 disabled:opacity-40"
                  >
                    {ui.propose}
                  </button>
                </div>
                {keywordSuggestions.length > 0 && (
                  // The compendium's keyword entries, title only, as a grid so the whole list shows without scrolling.
                  // In the flow, not over the answer box: a click meant for it must not propose a keyword.
                  <ul
                    className="grid gap-0.5"
                    style={{ gridTemplateColumns: "repeat(auto-fill, minmax(5.25rem, 1fr))" }}
                  >
                    {keywordSuggestions.map((name) => (
                      <li key={name}>
                        <button
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => submitWord(name)}
                          className="block w-full text-left hover:brightness-125"
                        >
                          <GameHoverTip title={name} compact style={{ width: "100%" }} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {proposals.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5 text-sm">
                    {proposals.map((p) => (
                      <li
                        key={p.text}
                        className={`rounded px-2 py-0.5 ${p.hit ? "bg-emerald-900/50 text-emerald-200" : "bg-red-950/60 text-red-300 line-through"}`}
                      >
                        {p.text}
                      </li>
                    ))}
                  </ul>
                )}
              </form>

              <div className="flex flex-col gap-2" data-inky-tour="guess">
                <label htmlFor="blank-card-guess" className="text-base font-semibold text-zinc-400">{ui.answer}</label>
                <input
                  id="blank-card-guess"
                  value={guessQuery}
                  onChange={(event) => setGuessQuery(event.target.value)}
                  autoComplete="off"
                  className="rounded border border-zinc-800 bg-transparent px-3 py-2 text-base text-zinc-300 outline-none focus:border-zinc-500"
                />
                {answerChoices.length > 0 && (
                  // Card art and name only, like the toybox pickers' result rows.
                  <ul className="grid grid-cols-2 gap-1">
                    {answerChoices.map((entity) => (
                      <li key={entity.id}>
                        <button
                          type="button"
                          onClick={() => submitAnswer(cards.find((card) => card.id === entity.id)!)}
                          className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left transition-[transform,border-color,background-color] duration-150 hover:-translate-y-0.5 hover:border-primary/20 hover:bg-primary/10"
                        >
                          <span className="flex h-9 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black/25">
                            {entity.imageUrl && (
                              <StaticImage src={entity.imageUrl} alt="" width={96} height={72} className="h-full w-full object-cover" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{entity.nameKo}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {wrongGuesses.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5 text-sm">
                    {wrongGuesses.map((id) => (
                      <li key={id} className="rounded bg-red-950/60 px-2 py-0.5 text-red-300 line-through">
                        {cards.find((card) => card.id === id)?.name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div data-inky-tour="hints">
              <HintRoulette
                forceOpen={coach === "hint"}
                options={hintOptions}
                answer={Object.fromEntries(HINT_KEYS.map((key) => [key, hintValue(answer, key)])) as Record<HintKey, string>}
                revealed={hints}
                hintsLeft={HINTS - hintsUsed.length}
                disabled={status !== "playing"}
                labels={HINT_LABELS[lang]}
                title={ui.hints}
                leftLabel={ui.hintsLeft}
                onReveal={revealHint}
              />
              </div>
            </>
          )}

          {dev && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => newRound(answer, opening, devPuzzle)}
              className="rounded border border-zinc-600 bg-zinc-800 px-4 py-2 hover:border-zinc-400"
            >
              다시 하기
            </button>
            <button
              type="button"
              onClick={() => newRound()}
              className="rounded border border-zinc-600 bg-zinc-800 px-4 py-2 hover:border-zinc-400"
            >
              새 판
            </button>
            <button
              type="button"
              onClick={() => setDevCoachRun((value) => value + 1)}
              disabled={status !== "playing"}
              className="rounded border border-zinc-600 bg-zinc-800 px-4 py-2 hover:border-zinc-400 disabled:opacity-40"
            >
              튜토리얼
            </button>
            <span className="ml-auto flex overflow-hidden rounded border border-zinc-600">
              {(["kor", "eng"] as const).map((value) => (
                <a
                  key={value}
                  href={`?locale=${value}${devPuzzle !== null ? `&p=${devPuzzle}` : `&card=${answer.id}`}`}
                  aria-current={lang === value}
                  className={`px-3 py-2 ${lang === value ? "bg-amber-500/20 text-amber-200" : "bg-zinc-800 hover:bg-zinc-700"}`}
                >
                  {value === "kor" ? "한국어" : "English"}
                </a>
              ))}
            </span>
            {daily && (
              <label className="flex w-full items-center gap-2 text-zinc-400">
                <span>일일 문제</span>
                <select
                  value={devPuzzle ?? ""}
                  onChange={(event) => event.target.value && playDaily(Number(event.target.value))}
                  className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
                >
                  <option value="">자유 판</option>
                  {daily.schedule.map((_, i) => (
                    <option key={i} value={i + 1}>{puzzleDate(i + 1)}</option>
                  ))}
                </select>
                {devPuzzle !== null && <span className="text-xs">운영과 같은 카드·시작 조각·점수표</span>}
              </label>
            )}
          </div>
          )}

          {dev && (
          <details className="rounded border border-dashed border-zinc-700 px-3 py-2 text-sm text-zinc-400">
            <summary className="cursor-pointer">테스트</summary>
            <div className="mt-3 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <span>회전</span>
                {SPEEDS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setSpeed(value)}
                    aria-pressed={speed === value}
                    className={`rounded px-2 py-0.5 ${speed === value ? "bg-amber-500/20 text-amber-200" : "bg-zinc-800 hover:bg-zinc-700"}`}
                  >
                    ×{value}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span>문구 등장</span>
                {(["wipe", "fly"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setLanding(value)}
                    aria-pressed={landing === value}
                    className={`rounded px-2 py-0.5 ${landing === value ? "bg-amber-500/20 text-amber-200" : "bg-zinc-800 hover:bg-zinc-700"}`}
                  >
                    {value === "wipe" ? "닦기" : "날아오기"}
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="blank-card-pick">정답 고르기 · 지금 {answer.name}</label>
                <input
                  id="blank-card-pick"
                  value={pickQuery}
                  onChange={(event) => setPickQuery(event.target.value)}
                  autoComplete="off"
                  className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100 outline-none focus:border-amber-400"
                />
                <ul className="flex flex-wrap gap-1">
                  {searchCards(pickQuery, 12).map((card) => (
                    <li key={card.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setPickQuery("");
                          newRound(card);
                        }}
                        className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
                      >
                        {card.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </details>
          )}
        </section>
        {stage && (
          // Across from the card, like a monster in combat; it talks from the empty space above it.
          <section className="relative w-60 shrink-0 pt-44" aria-hidden="true">
            <div ref={inkletRef} className="absolute left-12 top-44 h-0 w-0" />
            <div className="pointer-events-none h-56 w-full">
              <MonsterSpineStage
                asset={inklet}
                fallbackImageUrl={INKLET_FALLBACK}
                monsterName={copy.inkletName}
                {...inkletMove}
                showLoadingLabel={false}
                className="relative h-full w-full"
              />
            </div>
          </section>
        )}
      </div>
      {coach && status === "playing" && (
        coach === "intro" ? (
          <InkyCoach target="card" title={copy.title} nextLabel={ui.next} skipLabel={ui.skip} onNext={() => setCoach("word")} onSkip={endCoach}>
            {coachCopy.coachIntro}
          </InkyCoach>
        ) : coach === "word" ? (
          <InkyCoach target="word" title={ui.words} skipLabel={ui.skip} onSkip={() => setCoach("hint")}>
            {coachCopy.coachWord}
            {suggestion && (
              <button
                type="button"
                onClick={() => {
                  setWord(suggestion);
                  wordInputRef.current?.focus();
                }}
                className="mt-1.5 block rounded bg-primary/15 px-2 py-0.5 font-game-text text-primary hover:bg-primary/25"
              >
                {suggestion}
              </button>
            )}
          </InkyCoach>
        ) : coach === "hint" ? (
          <InkyCoach target="hints" title={ui.hints} skipLabel={ui.skip} onSkip={() => setCoach("end")}>
            {coachCopy.coachHint}
          </InkyCoach>
        ) : (
          <InkyCoach target="guess" title={ui.answer} nextLabel={ui.start} onNext={endCoach}>
            {coachCopy.coachGuess}
          </InkyCoach>
        )
      )}
      {resultOpen && status !== "playing" && (
        <ServiceModalFrame
          title={resultTitle ?? ui.resultTitle}
          titleId="inky-result-title"
          closeLabel={ui.close}
          onClose={() => setResultOpen(false)}
          panelClassName="max-h-[90vh] max-w-md"
          bodyClassName="flex flex-col gap-3 p-4"
        >
          <InkyScoreBoard
            key={`${answer.id}-${status}`}
            solved={status === "won"}
            lossBanner={copy.lossBanner}
            answerName={answer.name}
            lines={lines}
            total={totalScore(lines)}
            totalLabel={ui.score}
            lang={lang}
            iconFor={lineIcon}
            salt={salt}
          />
          {rankSlot}
          {resultActions?.({
            solved: status === "won",
            total: totalScore(lines),
            marks: proposals.map((p) => (p.hit ? "🟩" : "🟥")).join(""),
          })}
          {dev && (
            <div className="flex gap-2 text-sm">
              <button type="button" onClick={() => newRound(answer, opening, devPuzzle)} className="flex-1 rounded border border-zinc-600 bg-zinc-800 px-3 py-2 hover:border-zinc-400">
                다시 하기
              </button>
              <button type="button" onClick={() => newRound()} className="flex-1 rounded border border-zinc-600 bg-zinc-800 px-3 py-2 hover:border-zinc-400">
                새 판
              </button>
            </div>
          )}
        </ServiceModalFrame>
      )}
      {dev && (
      <>
      <CoachCopyPanel value={coachCopy} lang={lang} onChange={setCoachCopy} onRun={() => setDevCoachRun((value) => value + 1)} />
      <InkyScoreCalculator
        answerName={answer.name}
        lossBanner={copy.lossBanner}
        points={points}
        hintLabels={HINT_LABELS[lang]}
        hintIcon={(key) => hintOptions[key][0]?.icon ?? CURSE_ICON}
        iconFor={lineIcon}
      />
      <InkFxPanel value={inkFx} onChange={setInkFx} />
      <InkyCopyPanel
        copy={copy}
        scoreLabels={[...scoreLines({ solved: true, hintsUsed: [], attempts: 0, submissions: 1, livesLeft: 1 }, points).map((line) => line.label), "실패"]}
      />
      </>
      )}
    </div>
  );
}

/** Dev: the tutorial's four bodies in both languages; this language's edits show in the next run. */
function CoachCopyPanel({ value, lang, onChange, onRun }: { value: CoachCopy; lang: InkyLang; onChange: (next: CoachCopy) => void; onRun: () => void }) {
  const other = serviceMessages[lang === "kor" ? "en" : "ko"].vexingPuzzlebox.inky;
  const own = serviceMessages[lang === "kor" ? "ko" : "en"].vexingPuzzlebox.inky;
  const [copied, setCopied] = useState(false);
  const edited = COACH_KEYS.filter((key) => value[key] !== own[key]);
  const copyEdits = async () => {
    try {
      await navigator.clipboard.writeText(edited.map((key) => `${key}: ${JSON.stringify(value[key])}`).join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <section className="mx-auto mt-6 max-w-4xl rounded-lg border border-dashed border-zinc-700 p-4 text-sm text-zinc-300">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-bold text-zinc-100">튜토리얼 문구</h2>
        <button type="button" onClick={onRun} className="ml-auto rounded bg-zinc-800 px-2 py-0.5 hover:bg-zinc-700">튜토리얼 실행</button>
        <button type="button" onClick={() => onChange(Object.fromEntries(COACH_KEYS.map((key) => [key, own[key]])) as CoachCopy)} className="rounded bg-zinc-800 px-2 py-0.5 hover:bg-zinc-700">
          되돌리기
        </button>
        <button type="button" onClick={copyEdits} disabled={edited.length === 0} className="rounded bg-zinc-800 px-2 py-0.5 hover:bg-zinc-700 disabled:opacity-40">
          {copied ? "복사함" : `고친 ${edited.length}줄 복사`}
        </button>
      </div>
      <div className="mt-3 grid gap-3">
        {COACH_KEYS.map((key, i) => (
          <div key={key} className="grid gap-1 md:grid-cols-2 md:gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-zinc-500">{i + 1}. {key} · {lang === "kor" ? "한국어" : "English"}</span>
              <textarea
                value={value[key]}
                onChange={(event) => {
                  setCopied(false);
                  onChange({ ...value, [key]: event.target.value });
                }}
                rows={3}
                className={`rounded border bg-zinc-900 px-2 py-1 text-zinc-100 outline-none focus:border-amber-400 ${value[key] !== own[key] ? "border-amber-500/60" : "border-zinc-700"}`}
              />
            </label>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-zinc-500">{lang === "kor" ? "English" : "한국어"}</span>
              <p className="rounded border border-zinc-800 px-2 py-1 text-zinc-400">{other[key]}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

const INK_FIELDS: { key: Exclude<keyof InkFx, "ink">; label: string; step: number }[] = [
  { key: "letterMs", label: "글자당 (ms)", step: 10 },
  { key: "gapMs", label: "줄 사이 (ms)", step: 10 },
  { key: "settleMs", label: "번짐 걷힘 (ms)", step: 50 },
  { key: "glowPx", label: "얼룩 (px)", step: 1 },
  { key: "blurPx", label: "흐림 (px)", step: 0.5 },
  { key: "nibPx", label: "걸레 (px)", step: 1 },
];

/** Live tunables of the wipe, below the score calculator. */
function InkFxPanel({ value, onChange }: { value: InkFx; onChange: (next: InkFx) => void }) {
  return (
    <section className="mx-auto mt-6 max-w-4xl rounded-lg border border-dashed border-zinc-700 p-4 text-sm text-zinc-300">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-zinc-100">닦기 연출</h2>
        <button type="button" onClick={() => onChange(INK_FX)} className="rounded bg-zinc-800 px-2 py-0.5 hover:bg-zinc-700">
          기본값
        </button>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 md:grid-cols-4">
        {INK_FIELDS.map(({ key, label, step }) => (
          <label key={key} className="flex items-center justify-between gap-3">
            <span>{label}</span>
            <input
              type="number"
              min={0}
              step={step}
              value={value[key]}
              onChange={(event) => onChange({ ...value, [key]: Number(event.target.value) || 0 })}
              className="w-20 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-right text-zinc-100 outline-none focus:border-amber-400"
            />
          </label>
        ))}
        <label className="flex items-center justify-between gap-3">
          <span>잉크 색</span>
          <input type="color" value={value.ink} onChange={(event) => onChange({ ...value, ink: event.target.value })} className="h-7 w-14 bg-transparent" />
        </label>
      </div>
    </section>
  );
}
