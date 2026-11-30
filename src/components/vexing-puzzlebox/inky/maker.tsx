"use client";

import { useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { CardTile } from "@/components/codex/card-tile";
import { DecisionsDecisionsPoolPicker } from "@/components/decisions-decisions/decisions-decisions-pool-picker";
import type { EntityInfo } from "@/components/patch-note-renderer";
import { ServiceModalFrame } from "@/components/service-modal-frame";
import { buildEntityLookupMap } from "@/lib/all-entities";
import { cardText, fragmentAt, randomFragment, textUnits, type CardText, type InkyLang } from "@/lib/blank-card";
import type { CodexCard } from "@/lib/codex-types";
import { emptyFilterDims, toggleFilterDim, type DecisionsFilterDims } from "@/lib/decisions-decisions";
import { cardKey, encodeShare, inkyBasePath } from "@/lib/inky-daily";
import { serviceMessages } from "@/messages/service";
import { HIDDEN_RUN, InkyBlankTile, useRotationTick } from "./blank-tile";
import { INKY_PRIMARY_BUTTON, INKY_SECONDARY_BUTTON } from "./buttons";

const TILE_WIDTH = 240;
/** NCardHighlight.red: Color(0.83, 0, 0.33, 0.98). */
const RED_HIGHLIGHT = "rgba(212, 0, 84, 0.98)";
const CARD_ONLY = ["card"] as const;

type PickProblem = "none" | "short" | "long" | null;

/** What an opening may show: 2–3 Hangul syllables or digits, or one English word (a number keeps the word beside it). */
function pickProblem(lang: InkyLang, picked: string[]): PickProblem {
  if (picked.length === 0) return "none";
  if (lang === "kor") return picked.length < 2 ? "short" : picked.length > 3 ? "long" : null;
  if (picked.length === 1 || (picked.length === 2 && picked.some((unit) => /^[0-9]+$/.test(unit)))) return null;
  return "long";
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
 * A custom round: pick any card (the toybox card picker, or at random) and drag, on the card's
 * own text, what the puzzle shows from the start; double-click takes a whole word. Beside it, the
 * puzzle as it will look. The link carries the card, the run and the time; custom rounds are not ranked.
 */
export function InkyMaker({ cards, lang }: { cards: CodexCard[]; lang: InkyLang }) {
  const serviceLocale = lang === "kor" ? "ko" : "en";
  const ui = serviceMessages[serviceLocale].vexingPuzzlebox.inky;
  const [card, setCard] = useState<CodexCard | null>(null);
  const [picking, setPicking] = useState(false);
  const [dims, setDims] = useState<DecisionsFilterDims>(() => emptyFilterDims());
  const text = useMemo(() => (card ? cardText(card, lang) : null), [card, lang]);
  const units = useMemo(() => (text ? textUnits(text) : []), [text]);
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const dragFrom = useRef<number | null>(null);
  /** The link once copied; `failed` keeps it on screen to copy by hand. */
  const [copied, setCopied] = useState<{ url: string; failed: boolean } | null>(null);
  const tick = useRotationTick(card !== null);

  const entities = useMemo<EntityInfo[]>(() => cards.map((item) => ({
    id: item.id,
    nameEn: item.nameEn,
    nameKo: item.name,
    imageUrl: item.imageUrl ?? item.betaImageUrl,
    color: item.color,
    type: "card" as const,
    cardData: item,
  })), [cards]);
  const entityMap = useMemo(() => buildEntityLookupMap(entities), [entities]);

  const choose = (next: CodexCard) => {
    setCard(next);
    setPicking(false);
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
  const problem = text ? pickProblem(lang, picked.map((unit) => unit.map((offset) => text.plain[offset]).join(""))) : "none";
  const ready = fragment !== null && problem === null;
  const shown = new Set(fragment?.offsets ?? []);
  const problemLine = problem === "none"
    ? ui.makeNone
    : problem === "short"
      ? ui.makeShort.replace("{count}", String(picked.length))
      : problem === "long"
        ? ui.makeLong.replace("{count}", String(picked.length))
        : ui.makeRule;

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
    url.pathname = `${inkyBasePath(url.pathname)}/${code}`;
    url.search = "";
    url.hash = "";
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied({ url: url.toString(), failed: false });
    } catch {
      setCopied({ url: url.toString(), failed: true });
    }
  };

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-4">
      <style>{`
        @keyframes inky-maker-flash { 0% { box-shadow: 0 0 20px 14px ${RED_HIGHLIGHT}; } 100% { box-shadow: 0 0 10px 7px ${RED_HIGHLIGHT}; } }
        .inky-maker-invalid { animation: inky-maker-flash 450ms cubic-bezier(0.33, 1, 0.68, 1); }
      `}</style>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setPicking(true)} className={INKY_SECONDARY_BUTTON}>{ui.pickCard}</button>
        <button type="button" onClick={() => choose(cards[Math.floor(Math.random() * cards.length)])} className={INKY_SECONDARY_BUTTON}>
          {ui.randomCard}
        </button>
        {card && (
          <button type="button" onClick={drawRandom} className={INKY_SECONDARY_BUTTON}>{ui.randomFragment}</button>
        )}
      </div>

      {card && text ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-zinc-300">{ui.makeDrag}</span>
            <span className={`text-xs ${ready ? "text-primary" : "text-red-300"}`} data-inky-maker-problem={problem ?? ""}>{problemLine}</span>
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
            <div className="flex flex-col items-center gap-1.5" data-inky-maker-valid={ready}>
              <div className="relative">
                {/* NCardHighlight.red, the band a hand card shows when it can't be played; it flashes on. */}
                <div
                  key={ready ? "ok" : `bad-${fragment?.text ?? ""}`}
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${ready ? "opacity-0" : "inky-maker-invalid opacity-100"}`}
                  style={{ borderRadius: TILE_WIDTH * 0.06, boxShadow: `0 0 10px 7px ${RED_HIGHLIGHT}`, mixBlendMode: "plus-lighter" }}
                />
                <InkyBlankTile
                  cards={cards}
                  answer={card}
                  hints={{}}
                  tick={tick}
                  width={TILE_WIDTH}
                  descriptionMask={charMask(text, (offset) => (shown.has(offset) ? "shown" : "hidden"))}
                />
              </div>
              <span className="text-xs text-zinc-500">{ui.makePreview}</span>
            </div>
          </div>
          <button type="button" onClick={copyLink} disabled={!ready} className={`${INKY_PRIMARY_BUTTON} self-center px-8`}>
            {copied && !copied.failed ? ui.shareCopied : ui.copyLink}
          </button>
          {copied?.failed && <p className="break-all text-center text-xs text-zinc-400">{copied.url}</p>}
        </>
      ) : (
        <button
          type="button"
          onClick={() => setPicking(true)}
          aria-label={ui.pickCard}
          className="mx-auto flex h-[336px] w-[240px] items-center justify-center rounded-xl border border-dashed border-zinc-700 text-sm text-zinc-500 hover:border-primary/50 hover:text-primary"
        >
          {ui.cardSlot}
        </button>
      )}

      {picking && (
        <ServiceModalFrame
          title={ui.pickCard}
          titleId="inky-maker-card-picker"
          closeLabel={ui.close}
          onClose={() => setPicking(false)}
          panelClassName="max-h-[min(92dvh,52rem)] w-full max-w-3xl"
        >
          <DecisionsDecisionsPoolPicker
            entities={entities}
            entityMap={entityMap}
            serviceLocale={serviceLocale}
            presetLabels={{}}
            showPresets={false}
            showCatalog
            searchPlacement="top"
            majors={CARD_ONLY}
            major="card"
            dims={dims}
            onMajor={() => undefined}
            onToggleDim={(dim, key) => setDims((current) => toggleFilterDim(current, dim, key))}
            onAdd={(entity) => {
              const next = cards.find((item) => item.id === entity.id);
              if (next) choose(next);
            }}
          />
        </ServiceModalFrame>
      )}
    </section>
  );
}
