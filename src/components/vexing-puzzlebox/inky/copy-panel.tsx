"use client";

import korGameOver from "../../../../data/sts2/kor/game_over_screen.json";
import { RichText } from "@/components/rich-text";
import type { InkyGameCopy } from "@/lib/borrowed-game-copy-types";

const TABLE = korGameOver as Record<string, string>;
const QUOTES = Array.from({ length: 17 }, (_, i) => `QUOTES.${String(i).padStart(2, "0")}`);

function Lines({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs text-zinc-500">{title}</h3>
      <ul className="space-y-0.5">
        {lines.map((line) => (
          <li key={line} className="whitespace-pre-line"><RichText text={line} /></li>
        ))}
      </ul>
    </div>
  );
}

/** Dev: every line the game can show, the Inklet's bubble and the score board's copy. */
export function InkyCopyPanel({ copy, scoreLabels }: { copy: InkyGameCopy; scoreLabels: string[] }) {
  return (
    <section className="mx-auto mt-6 max-w-4xl rounded-lg border border-dashed border-zinc-700 p-4 text-sm text-zinc-300">
      <h2 className="text-base font-bold text-zinc-100">문구 모음</h2>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <Lines title="맞는 문구" lines={copy.successLines} />
          <Lines title="없는 문구 · 틀린 정답" lines={copy.failureLines} />
          <Lines title="막힌 말 (한 글자, 흔한 말)" lines={copy.forbiddenLines} />
          <Lines title="정답" lines={[copy.solvedLine]} />
          <div className="flex flex-col gap-1">
            <h3 className="text-xs text-zinc-500">점수판 줄</h3>
            <p>{scoreLabels.join(" · ")} · 점수: n</p>
            <p className="text-xs text-zinc-500">이긴 판 배너는 정답 카드 이름</p>
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <Lines title="진 판 배너" lines={[copy.lossBanner]} />
          <Lines title="진 판 아래 한마디 · 게임 원문" lines={QUOTES.map((key) => TABLE[key])} />
        </div>
      </div>
    </section>
  );
}
