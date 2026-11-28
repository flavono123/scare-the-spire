"use client";

import korGameOver from "../../../../../../data/sts2/kor/game_over_screen.json";
import type { MerchantLineKind } from "@/lib/merchant-feedback";
import { useInkletLines } from "./inklet-lines-provider";

const TABLE = korGameOver as Record<string, string>;
const LOSE_BANNERS = Array.from({ length: 8 }, (_, i) => `BANNER.lose${i}`);
const QUOTES = Array.from({ length: 17 }, (_, i) => `QUOTES.${String(i).padStart(2, "0")}`);
const INKLET_KINDS: { kind: MerchantLineKind; label: string }[] = [
  { kind: "success", label: "맞는 문구" },
  { kind: "failure", label: "없는 문구 · 틀린 정답" },
  { kind: "forbidden", label: "막힌 말 (한 글자, 흔한 말)" },
];

function GameLines({ title, keys }: { title: string; keys: string[] }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs text-zinc-500">{title} · 게임 원문</h3>
      <ul className="space-y-0.5">
        {keys.map((key) => (
          <li key={key} className="flex gap-2">
            <span className="w-24 shrink-0 font-mono text-xs text-zinc-600">{key}</span>
            <span>{TABLE[key]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Every line the game can show: the Inklet's bubble (editable, one line per row) and the score board's copy. */
export function BlankCardCopyPanel({ scoreLabels }: { scoreLabels: string[] }) {
  const { lines, setLines } = useInkletLines();
  return (
    <section className="mx-auto mt-6 max-w-4xl rounded-lg border border-dashed border-zinc-700 p-4 text-sm text-zinc-300">
      <h2 className="text-base font-bold text-zinc-100">문구 모음</h2>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h3 className="text-xs text-zinc-500">잉클릿 말풍선 · 서비스 작성, 한 줄에 하나</h3>
          {INKLET_KINDS.map(({ kind, label }) => (
            <label key={kind} className="flex flex-col gap-1">
              <span>{label}</span>
              <textarea
                rows={Math.max(3, lines[kind].length + 1)}
                value={lines[kind].join("\n")}
                onChange={(event) => setLines({ ...lines, [kind]: event.target.value.split("\n").filter((line) => line.trim()) })}
                className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100 outline-none focus:border-primary"
              />
            </label>
          ))}
          <div className="flex flex-col gap-1">
            <h3 className="text-xs text-zinc-500">점수판 줄 · 서비스 작성</h3>
            <p>{scoreLabels.join(" · ")} · 점수: n</p>
            <p className="text-xs text-zinc-500">이긴 판 배너는 정답 카드 이름</p>
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <GameLines title="진 판 배너" keys={LOSE_BANNERS} />
          <GameLines title="진 판 아래 한마디" keys={QUOTES} />
        </div>
      </div>
    </section>
  );
}
