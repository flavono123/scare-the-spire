"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import StaticImage from "@/components/ui/static-image";

const INKLET_SRC = "/images/sts2/monsters-render/inklet.webp";
const PAD = 6;
const DIM = "rgba(0,0,0,0.72)";

/**
 * One tutorial beat over the live board: everything but `target` is dimmed and blocked, so the
 * next move is the lit one, and the box beside it says what to do. Beats that wait for a move
 * advance from the game; `onNext` is the button of the ones that only explain.
 */
export function InkyCoach({
  target,
  title,
  children,
  nextLabel,
  skipLabel,
  onNext,
  onSkip,
}: {
  /** `data-inky-tour` of the lit part. */
  target: string;
  title: string;
  children: ReactNode;
  nextLabel?: string;
  skipLabel?: string;
  onNext?: () => void;
  /** Moves on without the lit move; the last beat has none. */
  onSkip?: () => void;
}) {
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    const element = document.querySelector<HTMLElement>(`[data-inky-tour="${target}"]`);
    if (!element) return;
    element.scrollIntoView({ block: "center", behavior: "smooth" });
    const measure = () => setRect(element.getBoundingClientRect());
    const frame = window.requestAnimationFrame(measure);
    // The lit part grows as it is used (keyword chips, an opened hint list).
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [target]);

  if (!rect) return null;
  const top = rect.top - PAD;
  const left = rect.left - PAD;
  const right = rect.right + PAD;
  const bottom = rect.bottom + PAD;
  // Below the lit part when there is room, above it otherwise.
  const below = bottom + 200 < window.innerHeight || top < 200;
  const blockers = [
    { left: 0, top: 0, width: "100%", height: Math.max(0, top) },
    { left: 0, top: bottom, width: "100%", bottom: 0 },
    { left: 0, top, width: Math.max(0, left), height: bottom - top },
    { left: right, top, right: 0, height: bottom - top },
  ];

  return createPortal(
    <div className="inky-coach" role="dialog" aria-label={title}>
      {blockers.map((style, i) => (
        <div key={i} className="fixed z-[90]" style={{ ...style, background: DIM }} />
      ))}
      <div
        className="pointer-events-none fixed z-[90] rounded-xl ring-2 ring-primary"
        style={{ left, top, width: right - left, height: bottom - top }}
      />
      <div
        className="fixed z-[91] w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-primary/40 bg-zinc-950/95 p-3 shadow-2xl"
        style={{
          left: Math.min(Math.max(16, left), window.innerWidth - 16 - Math.min(384, window.innerWidth - 32)),
          ...(below ? { top: bottom + 10 } : { bottom: window.innerHeight - top + 10 }),
        }}
      >
        <div className="flex items-start gap-2.5">
          <StaticImage src={INKLET_SRC} alt="" width={80} height={80} className="h-10 w-10 shrink-0 object-contain" />
          <div className="min-w-0 flex-1">
            <h2 className="font-game-title text-base text-primary">{title}</h2>
            <div className="mt-0.5 text-sm leading-6 text-zinc-200">{children}</div>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-end gap-2">
          {onSkip && (
            <button type="button" onClick={onSkip} className="px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200">
              {skipLabel}
            </button>
          )}
          {onNext && (
            <button type="button" onClick={onNext} className="rounded bg-primary px-3 py-1 text-sm font-semibold text-black hover:brightness-110">
              {nextLabel}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
