"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { buriedCount, CHARACTER_SLOTS, createDigState, SLOT_COLORS, type CharacterSlot, type DigLayout, type DigRelic } from "./core";
import { diggerLook, loadImage, OVERGROWTH_SRC, SHOVEL_SRC, type WorldModule } from "./shared";

/** One entry per world dimension. Each module is loaded only when its tab is open. */
const WORLDS: { key: string; label: string; layout: DigLayout; load: () => Promise<WorldModule> }[] = [
  { key: "topdown", label: "2D 도트", layout: "field", load: () => import("./world-topdown") },
  { key: "quarter", label: "쿼터뷰", layout: "field", load: () => import("./world-quarter") },
  { key: "lowres3d", label: "저해상도 3D", layout: "field", load: () => import("./world-lowres3d") },
  { key: "side", label: "측면 굴착", layout: "section", load: () => import("./world-side") },
];

type Props = { relics: DigRelic[]; names: Record<CharacterSlot, string>; world: string; slot: CharacterSlot; seed: number };

export default function DigWorldsDevPage({ relics, names, world, slot, seed }: Props) {
  const active = WORLDS.find((entry) => entry.key === world) ?? WORLDS[0];
  const href = (next: { world?: string; slot?: CharacterSlot; seed?: number }) =>
    `?world=${next.world ?? active.key}&char=${next.slot ?? slot}&seed=${next.seed ?? seed}`;
  const tab = "rounded border px-3 py-1 text-sm";
  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <h1 className="text-xl font-bold">삽질 월드</h1>
      <nav className="mt-4 flex flex-wrap gap-2" aria-label="월드 차원">
        {WORLDS.map((entry) => (
          <Link
            key={entry.key}
            href={href({ world: entry.key })}
            aria-current={entry.key === active.key ? "page" : undefined}
            className={`${tab} ${entry.key === active.key ? "border-amber-400 text-amber-300" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"}`}
          >
            {entry.label}
          </Link>
        ))}
      </nav>
      <nav className="mt-2 flex flex-wrap gap-2" aria-label="캐릭터">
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
      <DigStage key={`${active.key}:${slot}:${seed}`} world={active} relics={relics} slot={slot} seed={seed} />
    </main>
  );
}

function DigStage({ world, relics, slot, seed }: { world: (typeof WORLDS)[number]; relics: DigRelic[]; slot: CharacterSlot; seed: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state] = useState(() => createDigState({ seed, slot, relics, layout: world.layout }));
  const [, redraw] = useState(0);
  const [error, setError] = useState<string | null>(null);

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
    Promise.all([world.load(), loadImage(OVERGROWTH_SRC), loadImage(SHOVEL_SRC)])
      .then(([module, overgrowth, shovel]) => {
        if (cancelled) return;
        dispose = module.mount({
          canvas,
          state,
          slot,
          look: diggerLook(slot),
          overgrowth,
          shovel,
          relicIcon,
          onChange: () => redraw((n) => n + 1),
        });
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [world, relics, slot, state]);

  const byId = new Map(relics.map((relic) => [relic.id, relic]));
  return (
    <section className="mt-4">
      <div className="flex h-[70vh] items-center justify-center overflow-hidden rounded-lg border border-zinc-800 bg-black">
        {error ? <p className="text-sm text-red-400">{error}</p> : <canvas ref={canvasRef} data-dig-world={world.key} />}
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
    </section>
  );
}
