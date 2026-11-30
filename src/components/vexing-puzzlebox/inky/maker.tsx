"use client";

import { useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { CardTile } from "@/components/codex/card-tile";
import { cardText, fragmentAt, randomFragment, textUnits, type CardText, type InkyLang } from "@/lib/blank-card";
import type { CodexCard } from "@/lib/codex-types";
import { cardKey, encodeShare } from "@/lib/inky-daily";
import { serviceMessages } from "@/messages/service";
import { GHOST_FILTER, GHOST_STROKE, GHOST_TEXT, HIDDEN_RUN } from "./inky-game";

const TILE_WIDTH = 240;
/** What an opening may show: 2–3 Hangul syllables or digits, or one English word (a number keeps the word beside it). */
function followsRule(lang: InkyLang, picked: string[]): boolean {
  if (lang === "kor") return picked.length >= 2 && picked.length <= 3;
  return picked.length === 1 || (picked.length === 2 && picked.some((unit) => /^[0-9]+$/.test(unit)));
}

/** CardTile's descriptionMask, one span per character so a drag can read the offset under the pointer. */
function charMask(text: CardText, style: (offset: number) => "shown" | "dim" | "hidden") {
  const starts = new Map(text.slots.map((slot) => [slot.slot, slot.start]));
  return {
    text: (slot: string, value: string): ReactNode => {
      const start = starts.get(slot);
      if (start === undefined) return value;
      return [...value].map((char, i) => {
        const state = style(start + i);
        return (
          <span
            key={i}
            data-inky-index={start + i}
            style={state === "hidden" ? HIDDEN_RUN : state === "dim" ? { opacity: 0.28 } : undefined}
          >
            {char}
          </span>
        );
      });
    },
    iconHidden: (slot: string) => style(starts.get(slot) ?? -1) === "hidden",
  };
}

/**
 * A custom round: pick a card (by name or at random) and drag, on the card's own text, what the
 * puzzle shows from the start; double-click takes a whole word. Beside it, the puzzle as it will
 * look. The link carries the card, the run and the time, masked in `?s=`; custom rounds are not ranked.
 */
export function InkyMaker({
  cards,
  initialCardId,
  lang,
}: {
  cards: CodexCard[];
  initialCardId?: string;
  lang: InkyLang;
}) {
  const ui = serviceMessages[lang === "kor" ? "ko" : "en"].vexingPuzzlebox.inky;
  const [card, setCard] = useState<CodexCard | null>(() => cards.find((item) => item.id === initialCardId) ?? null);
  const [query, setQuery] = useState("");
  const text = useMemo(() => (card ? cardText(card, lang) : null), [card, lang]);
  const units = useMemo(() => (text ? textUnits(text) : []), [text]);
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const dragFrom = useRef<number | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return cards.filter((item) => item.name.toLowerCase().includes(needle) || item.nameEn.toLowerCase().includes(needle)).slice(0, 8);
  }, [cards, query]);

  const choose = (next: CodexCard) => {
    setCard(next);
    setQuery("");
    setCopied(null);
    setRange(null);
  };

  // A drag takes every unit it touches, so an English drag snaps to whole words.
  const low = range ? Math.min(range.from, range.to) : -1;
  const high = range ? Math.max(range.from, range.to) : -1;
  const picked = range ? units.filter((unit) => unit.some((offset) => offset >= low && offset <= high)) : [];
  const first = picked[0]?.[0];
  const last = picked.at(-1)?.at(-1);
  const fragment = text && first !== undefined && last !== undefined ? fragmentAt(text, first, last - first + 1) : null;
  const ready = fragment !== null && text !== null && followsRule(lang, picked.map((unit) => unit.map((offset) => text.plain[offset]).join("")));
  const shown = new Set(fragment?.offsets ?? []);

  const indexAt = (event: { clientX: number; clientY: number }) => {
    const element = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
    const value = element?.closest<HTMLElement>("[data-inky-index]")?.dataset.inkyIndex;
    return value === undefined ? null : Number(value);
  };
  const onPointerDown = (event: PointerEvent) => {
    const index = indexAt(event);
    if (index === null) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragFrom.current = index;
    setRange({ from: index, to: index });
    setCopied(null);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (dragFrom.current === null) return;
    const index = indexAt(event);
    if (index !== null) setRange({ from: dragFrom.current, to: index });
  };
  const endDrag = () => {
    dragFrom.current = null;
  };
  // Double-click: the word between spaces under the pointer.
  const onDoubleClick = (event: MouseEvent) => {
    const index = indexAt(event);
    if (!text || index === null || /\s/.test(text.plain[index])) return;
    let from = index;
    let to = index;
    while (from > 0 && !/\s/.test(text.plain[from - 1])) from -= 1;
    while (to + 1 < text.plain.length && !/\s/.test(text.plain[to + 1])) to += 1;
    setRange({ from, to });
    setCopied(null);
  };

  const drawRandom = () => {
    if (!text) return;
    const next = randomFragment(text);
    if (next.offsets.length) setRange({ from: next.offsets[0], to: next.offsets.at(-1)! });
    setCopied(null);
  };

  const copyLink = async () => {
    if (!card || !fragment || !ready) return;
    const sharedAt = Date.now();
    const start = fragment.offsets[0];
    const code = encodeShare({ lang, cardKey: cardKey(card.id), start, length: fragment.offsets.at(-1)! - start + 1, sharedAt });
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "";
    url.searchParams.set("s", code);
    try {
      await navigator.clipboard.writeText(url.toString());
    } catch {
      // The link is still shown to copy by hand.
    }
    setCopied(url.toString());
  };

  const blank: CodexCard | null = card && {
    ...card,
    id: "BLANK_CARD",
    name: "",
    nameEn: "",
    cost: 0,
    isXCost: false,
    starCost: null,
    isXStarCost: false,
    imageUrl: null,
    betaImageUrl: null,
    upgrade: null,
    specialUpgrade: undefined,
    madScienceVariant: undefined,
  };

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-4">
      <style>{`
        @keyframes inky-maker-invalid { 0%, 100% { box-shadow: 0 0 0 2px rgba(248,113,113,0.75), 0 0 22px 6px rgba(239,68,68,0.45); } 50% { box-shadow: 0 0 0 2px rgba(254,202,202,0.95), 0 0 34px 10px rgba(239,68,68,0.7); } }
        .inky-maker-invalid { animation: inky-maker-invalid 1.4s ease-in-out infinite; }
        .inky-maker-invalid::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; background: linear-gradient(160deg, rgba(255,255,255,0.18), transparent 40%, rgba(239,68,68,0.12)); }
      `}</style>
      <div className="flex flex-col gap-2">
        <div className="flex gap-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={ui.cardName}
            placeholder={ui.cardName}
            autoComplete="off"
            className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-zinc-100 outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => choose(cards[Math.floor(Math.random() * cards.length)])}
            className="shrink-0 rounded border border-zinc-700 px-3 text-sm text-zinc-300 hover:border-zinc-500"
          >
            {ui.randomCard}
          </button>
        </div>
        {matches.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {matches.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => choose(item)}
                  className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-200 hover:border-primary/60"
                >
                  {item.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {card && text && blank ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-zinc-300">{ui.makeDrag}</span>
            <span className={`rounded px-2 py-0.5 text-xs ${ready ? "bg-primary/15 text-primary" : "bg-red-950/70 text-red-300"}`}>{ui.makeRule}</span>
            <button
              type="button"
              onClick={drawRandom}
              className="ml-auto rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:border-zinc-500"
            >
              {ui.randomFragment}
            </button>
          </div>
          <div className="grid justify-items-center gap-5 sm:grid-cols-2">
            <div
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onDoubleClick={onDoubleClick}
              className="cursor-text touch-none select-none"
            >
              <CardTile
                card={card}
                showUpgrade={false}
                showBeta={false}
                width={TILE_WIDTH}
                interactive={false}
                descriptionMask={charMask(text, (offset) => (shown.has(offset) ? "shown" : "dim"))}
              />
            </div>
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={`relative rounded-2xl px-5 py-4 ${ready ? "" : "inky-maker-invalid"}`}
                style={{ background: "radial-gradient(circle at 50% 40%, #4a4f5c 0%, #262a33 75%)" }}
                data-inky-maker-valid={ready}
              >
                <CardTile
                  card={blank}
                  showUpgrade={false}
                  showBeta={false}
                  width={TILE_WIDTH - 40}
                  interactive={false}
                  titleContent=""
                  artContent={<div className="h-full w-full bg-[#09090b]" />}
                  costContent={<span style={{ color: GHOST_TEXT, WebkitTextStrokeColor: GHOST_STROKE }}>?</span>}
                  descriptionMask={charMask(text, (offset) => (shown.has(offset) ? "shown" : "hidden"))}
                  layerFilterSuffix={{ character: GHOST_FILTER, rarity: GHOST_FILTER }}
                />
              </div>
              <span className="text-xs text-zinc-500">{ui.makePreview}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={copyLink}
            disabled={!ready}
            className="rounded bg-primary px-3 py-2 font-semibold text-black hover:brightness-110 disabled:opacity-40"
          >
            {ui.copyLink}
          </button>
          {copied && <p className="break-all text-xs text-zinc-400">{ui.copied.replace("{url}", copied)}</p>}
        </>
      ) : (
        <div className="mx-auto flex h-[336px] w-[240px] items-center justify-center rounded-xl border border-dashed border-zinc-700 text-sm text-zinc-500">
          {ui.cardSlot}
        </div>
      )}
    </section>
  );
}
