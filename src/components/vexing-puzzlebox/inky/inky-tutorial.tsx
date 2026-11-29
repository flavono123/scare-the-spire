"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import StaticImage from "@/components/ui/static-image";

/** Each step lights one part of the board (`data-inky-tour`) and says what it does. */
const STEPS: { target: string; title: string; body: string }[] = [
  {
    target: "card",
    title: "잉크투성이",
    body: "잉클릿이 이 카드의 색과 문구를 지워버렸습니다. 처음에는 카드 글 몇 글자만 남아 있습니다.",
  },
  {
    target: "word",
    title: "문구",
    body: "카드에 있을 만한 말을 두 글자 이상 제안합니다. 카드에 있는 말이면 그 자리마다 다시 써지고, 없는 말이면 라이프를 하나 잃습니다. 한 글자나 거의 모든 카드에 있는 말은 받지 않습니다.",
  },
  {
    target: "hints",
    title: "힌트",
    body: "에너지·캐릭터·희귀도·유형 가운데 3개를 열어 볼 수 있습니다. 열지 않은 힌트는 점수로 돌아옵니다.",
  },
  {
    target: "guess",
    title: "정답",
    body: "카드 이름을 찾아 고르면 정답을 냅니다. 틀린 카드를 고르면 라이프를 하나 잃습니다.",
  },
  {
    target: "lives",
    title: "라이프",
    body: "라이프 3개를 다 잃으면 실패입니다. 문제는 매일 0시에 하나씩 드러납니다.",
  },
];

const INKLET_SRC = "/images/sts2/monsters-render/inklet.webp";

export function InkyTutorial({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const current = STEPS[step];

  useLayoutEffect(() => {
    const element = document.querySelector<HTMLElement>(`[data-inky-tour="${current.target}"]`);
    element?.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
    const measure = () => setRect(element ? element.getBoundingClientRect() : null);
    const frame = window.requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [current.target]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const last = step === STEPS.length - 1;
  // On body: an ancestor's isolation or transform would clip the dimmed backdrop.
  return createPortal(
    <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-label={current.title}>
      {rect ? (
        <div
          className="pointer-events-none fixed rounded-xl ring-2 ring-primary"
          style={{
            left: rect.left - 6,
            top: rect.top - 6,
            width: rect.width + 12,
            height: rect.height + 12,
            boxShadow: "0 0 0 9999px rgba(0,0,0,0.72)",
          }}
        />
      ) : (
        <div className="fixed inset-0 bg-black/70" />
      )}
      {/* The box sits on the half of the screen away from the lit part. */}
      <div className={`fixed inset-x-4 ${rect && rect.top + rect.height / 2 > window.innerHeight / 2 ? "top-16" : "bottom-4"} mx-auto max-w-md rounded-xl border border-primary/40 bg-zinc-950/95 p-4 shadow-2xl`}>
        <div className="flex items-start gap-3">
          <StaticImage src={INKLET_SRC} alt="" width={96} height={96} className="h-12 w-12 shrink-0 object-contain" />
          <div className="min-w-0">
            <h2 className="font-game-title text-lg text-primary">{current.title}</h2>
            <p className="mt-1 text-sm leading-6 text-zinc-200">{current.body}</p>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span className="flex gap-1" aria-label={`${step + 1} / ${STEPS.length}`}>
            {STEPS.map((item, i) => (
              <span key={item.target} className={`h-1.5 w-1.5 rounded-full ${i === step ? "bg-primary" : "bg-zinc-600"}`} />
            ))}
          </span>
          <button type="button" onClick={onClose} className="ml-auto px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200">
            닫기
          </button>
          {step > 0 && (
            <button type="button" onClick={() => setStep(step - 1)} className="rounded border border-zinc-700 px-3 py-1 text-sm hover:border-zinc-500">
              이전
            </button>
          )}
          <button
            type="button"
            onClick={() => (last ? onClose() : setStep(step + 1))}
            className="rounded bg-primary px-3 py-1 text-sm font-semibold text-black hover:brightness-110"
          >
            {last ? "시작" : "다음"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
