"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { buriedCount, CHARACTER_SLOTS, createDigState, SLOT_COLORS, type CharacterSlot, type DigRelic } from "./core";
import { loadImage, OVERGROWTH_SRC, SHOVEL_SRC, TENT_SRC, type SheetEntry, type SpineArt } from "./shared";

type Props = { relics: DigRelic[]; names: Record<CharacterSlot, string>; slot: CharacterSlot; seed: number; spine: SpineArt; character: string };

export default function DigWorldsDevPage({ relics, names, slot, seed, spine, character }: Props) {
  const href = (next: { slot?: CharacterSlot; seed?: number }) => `?char=${next.slot ?? slot}&seed=${next.seed ?? seed}`;
  const tab = "rounded border px-3 py-1 text-sm";
  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <h1 className="text-xl font-bold">삽질 월드</h1>
      <nav className="mt-4 flex flex-wrap gap-2" aria-label="캐릭터">
        {CHARACTER_SLOTS.map((id) => (
          <Link
            key={id}
            href={href({ slot: id })}
            aria-current={id === slot ? "true" : undefined}
            className={`${tab} flex items-center gap-2 ${id === slot ? "border-amber-400" : "border-zinc-700 hover:border-zinc-500"}`}
          >
            <span className="h-3 w-3 rounded-sm" style={{ background: SLOT_COLORS[id] }} />
            {names[id] ?? id}
          </Link>
        ))}
        <Link href={href({ seed: seed + 1 })} className={`${tab} ml-auto border-zinc-700 text-zinc-300 hover:border-zinc-500`}>
          새 땅
        </Link>
      </nav>
      <DigStage key={`${slot}:${seed}`} relics={relics} slot={slot} seed={seed} spine={spine} character={character} />
    </main>
  );
}

function DigStage({ relics, slot, seed, spine, character }: Omit<Props, "names">) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state] = useState(() => createDigState({ seed, slot, relics }));
  const [, redraw] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sheets, setSheets] = useState<SheetEntry[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let dispose: (() => void) | null = null;
    let cancelled = false;
    const icons = new Map<string, HTMLImageElement | null>();
    const iconSrc = new Map(relics.map((relic) => [relic.id, relic.icon]));
    const relicIcon = (id: string) => {
      if (!icons.has(id)) {
        icons.set(id, null);
        const src = iconSrc.get(id);
        if (src) void loadImage(src).then((image) => icons.set(id, image), () => {});
      }
      return icons.get(id) ?? null;
    };
    for (const cell of state.cells) if (cell.relic) relicIcon(cell.relic);
    // Loaded here, not imported above: that keeps three out of the page bundle.
    Promise.all([import("./world-lowpoly3d"), loadImage(OVERGROWTH_SRC), loadImage(SHOVEL_SRC), loadImage(TENT_SRC)])
      .then(([module, overgrowth, shovel, tent]) => {
        if (cancelled) return;
        dispose = module.mount({
          canvas,
          state,
          slot,
          spine,
          character,
          overgrowth,
          shovel,
          tent,
          relicIcon,
          onChange: () => redraw((n) => n + 1),
          // A model keeps its row when its sheet arrives later, so the character's stays the first.
          onSheet: (entry) => setSheets((list) => (list.some((other) => other.key === entry.key) ? list.map((other) => (other.key === entry.key ? entry : other)) : [...list, entry])),
        });
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [character, relics, slot, spine, state]);

  const byId = new Map(relics.map((relic) => [relic.id, relic]));
  return (
    <section className="mt-4">
      <div className="flex aspect-video items-center justify-center overflow-hidden rounded-lg border border-zinc-800 bg-black">
        {error ? <p className="text-sm text-red-400">{error}</p> : <canvas ref={canvasRef} data-dig-world="lowpoly3d" className="h-full w-full" />}
      </div>
      <div className="mt-3 flex min-h-12 flex-wrap items-center gap-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={SHOVEL_SRC} alt="삽" className="h-10 w-10 object-contain" />
        <span className="mr-2 text-sm tabular-nums text-zinc-300" data-dig-found>
          {state.found.length} / {buriedCount(state)}
        </span>
        {state.found.map((id) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={id} src={byId.get(id)?.icon} alt={byId.get(id)?.name ?? id} title={byId.get(id)?.name ?? id} className="h-10 w-10 object-contain" />
        ))}
      </div>
      {/* Each model's original sheets beside the dig sheet baked from them, texel for texel. */}
      <div className="mt-6 grid grid-cols-2 gap-3 text-sm text-zinc-400">
        <h2>원본 시트</h2>
        <h2>삽질 월드 시트</h2>
        {sheets.map((sheet) => (
          <div key={sheet.key} data-dig-sheet={sheet.key} className="col-span-2 grid grid-cols-subgrid items-start">
            <div className="flex flex-col items-start gap-2 bg-zinc-600 p-2">
              {sheet.source.map((src) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={src} src={src} alt="" className="max-w-full" />
              ))}
            </div>
            <div className="bg-zinc-600 p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {sheet.baked ? <img src={sheet.baked} alt="" className="w-full max-w-lg [image-rendering:pixelated]" /> : null}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
