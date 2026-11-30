"use client";

import { useMemo, useRef, useState, type PointerEvent } from "react";
import { CardTile } from "@/components/codex/card-tile";
import { RichText } from "@/components/rich-text";
import { MIN_PROPOSAL_LETTERS, cardText, fragmentAt, randomFragment, type Fragment, type InkyLang } from "@/lib/blank-card";
import type { CodexCard } from "@/lib/codex-types";
import { cardKey, encodeShare } from "@/lib/inky-daily";
import { serviceMessages } from "@/messages/service";

/** Longest opening a link can carry: the span is 6 bits. */
const MAX_SPAN = 40;
const LETTER = /[가-힣A-Za-z0-9]/;

function letterCount(text: string, fragment: Fragment): number {
  return fragment.offsets.filter((offset) => LETTER.test(text[offset])).length;
}

/**
 * A custom round: pick a card (by name or at random) and the run of its text that shows from the
 * start (dragged over the text or drawn at random), then copy a link. The link carries the card,
 * the run and the time, masked in `?s=`; custom rounds are not ranked.
 */
export function InkyMaker({
  cards,
  initialCardId,
  label,
  lang,
}: {
  cards: CodexCard[];
  initialCardId?: string;
  /** The game's "random unintelligible sentence", naming the fragment. */
  label: string;
  lang: InkyLang;
}) {
  const ui = serviceMessages[lang === "kor" ? "ko" : "en"].vexingPuzzlebox.inky;
  const [card, setCard] = useState<CodexCard | null>(() => cards.find((item) => item.id === initialCardId) ?? null);
  const [query, setQuery] = useState("");
  const text = useMemo(() => (card ? cardText(card, lang) : null), [card, lang]);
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

  const fragment = text && range ? fragmentAt(text, Math.min(range.from, range.to), Math.abs(range.to - range.from) + 1) : null;
  const span = fragment ? fragment.offsets.at(-1)! - fragment.offsets[0] + 1 : 0;
  const problem = !text || !range
    ? null
    : !fragment || letterCount(text.plain, fragment) < MIN_PROPOSAL_LETTERS[lang]
      ? ui.tooFewLetters
      : span > MAX_SPAN
        ? ui.tooLong.replace("{max}", String(MAX_SPAN))
        : null;
  const ready = fragment !== null && problem === null;

  const indexAt = (event: PointerEvent) => {
    const element = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
    const value = element?.dataset.inkyIndex;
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

  const drawRandom = () => {
    if (!text) return;
    const next = randomFragment(text);
    if (next.offsets.length) setRange({ from: next.offsets[0], to: next.offsets.at(-1)! });
    setCopied(null);
  };

  const copyLink = async () => {
    if (!card || !fragment || !ready) return;
    // eslint-disable-next-line react-hooks/purity -- a click handler, not render
    const sharedAt = Date.now();
    const code = encodeShare({ lang, cardKey: cardKey(card.id), start: fragment.offsets[0], length: span, sharedAt });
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

  const selected = new Set(fragment?.offsets ?? []);
  const low = range ? Math.min(range.from, range.to) : -1;
  const high = range ? Math.max(range.from, range.to) : -1;

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-5 md:flex-row md:items-start">
      <div className="flex flex-col items-center gap-3 md:w-56 md:shrink-0">
        {card ? (
          <CardTile card={card} showUpgrade={false} showBeta={false} width={200} interactive={false} />
        ) : (
          <div className="flex h-[280px] w-[200px] items-center justify-center rounded-xl border border-dashed border-zinc-700 text-sm text-zinc-500">
            {ui.cardSlot}
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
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

        {text && (
          <>
            <div
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="cursor-text touch-none select-none whitespace-pre-wrap rounded-lg border border-zinc-700 bg-zinc-950 p-3 font-game-text text-lg leading-relaxed text-zinc-300"
            >
              {[...text.plain].map((char, index) => {
                const icon = text.icons.energy.includes(index) ? "⚡" : text.icons.star.includes(index) ? "★" : null;
                const inRange = index >= low && index <= high;
                return (
                  <span
                    key={index}
                    data-inky-index={index}
                    className={selected.has(index) ? "rounded-sm bg-primary/30 text-primary" : inRange ? "bg-primary/10" : ""}
                  >
                    {icon ?? char}
                  </span>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-xs text-zinc-400"><RichText text={label} /></span>
              {fragment && <span className="rounded bg-primary/15 px-2 py-0.5 font-game-text text-base text-primary">{fragment.text}</span>}
              {problem && <span className="text-xs text-red-400">{problem}</span>}
              <button
                type="button"
                onClick={drawRandom}
                className="ml-auto rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:border-zinc-500"
              >
                {ui.randomFragment}
              </button>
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
        )}
      </div>
    </section>
  );
}
