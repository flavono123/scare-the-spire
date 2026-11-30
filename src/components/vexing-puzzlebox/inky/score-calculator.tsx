"use client";

import { useState } from "react";
import StaticImage from "@/components/ui/static-image";
import {
  HINT_KEYS,
  LIVES,
  SCORE,
  scoreLines,
  totalScore,
  type HintKey,
  type ScoreLine,
  type ScoreTable,
} from "@/lib/blank-card";
import { InkyScoreBoard } from "./score-board";

const NUMBER_CLASS = "w-16 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-right text-zinc-100 outline-none focus:border-amber-400";

function NumberField({ label, value, min, onChange }: { label: string; value: number; min?: number; onChange: (value: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <input
        type="number"
        value={value}
        min={min}
        onChange={(event) => onChange(Number(event.target.value) || 0)}
        className={NUMBER_CLASS}
      />
    </label>
  );
}

/**
 * Builds a score screen without playing: the round's counts on one side, the point
 * values on the other, and the game-over board they make.
 */
export function InkyScoreCalculator({
  answerName,
  lossBanner,
  points: defaultPoints,
  hintLabels,
  hintIcon,
  iconFor,
}: {
  answerName: string;
  lossBanner: string;
  points: Record<HintKey, number>;
  hintLabels: Record<HintKey, string>;
  hintIcon: (key: HintKey) => string;
  iconFor: (line: ScoreLine) => string;
}) {
  const [solved, setSolved] = useState(true);
  const [hintsUsed, setHintsUsed] = useState<HintKey[]>([]);
  const [livesLeft, setLivesLeft] = useState(LIVES);
  const [attempts, setAttempts] = useState(3);
  const [submissions, setSubmissions] = useState(1);
  const [table, setTable] = useState<ScoreTable>({
    solved: SCORE.solved,
    life: SCORE.life,
    attemptCap: SCORE.attemptCap,
    attempt: SCORE.attempt,
    holeInOne: SCORE.holeInOne,
  });
  const [points, setPoints] = useState(defaultPoints);
  const [replay, setReplay] = useState(0);

  const lines = scoreLines({ solved, hintsUsed, attempts, submissions, livesLeft }, points, table);
  const setTableValue = (key: keyof ScoreTable) => (value: number) => setTable((current) => ({ ...current, [key]: value }));

  return (
    <section className="mx-auto mt-10 max-w-4xl rounded-lg border border-dashed border-zinc-700 p-4 text-sm text-zinc-300">
      <h2 className="text-base font-bold text-zinc-100">점수 계산기</h2>
      <div className="mt-4 grid gap-6 md:grid-cols-3">
        <div className="flex flex-col gap-2">
          <h3 className="text-xs text-zinc-500">판 결과</h3>
          <div className="flex gap-2">
            {[true, false].map((value) => (
              <button
                key={String(value)}
                type="button"
                onClick={() => setSolved(value)}
                aria-pressed={solved === value}
                className={`rounded px-3 py-1 ${solved === value ? "bg-amber-500/20 text-amber-200" : "bg-zinc-800 hover:bg-zinc-700"}`}
              >
                {value ? "정답" : "실패"}
              </button>
            ))}
          </div>
          <span className="mt-1 text-xs text-zinc-500">쓴 힌트</span>
          <div className="flex gap-2">
            {HINT_KEYS.map((key) => {
              const used = hintsUsed.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  title={hintLabels[key]}
                  aria-label={hintLabels[key]}
                  aria-pressed={used}
                  onClick={() => setHintsUsed((current) => (used ? current.filter((k) => k !== key) : [...current, key]))}
                  className={`rounded-md p-1 ${used ? "bg-amber-500/25 ring-1 ring-amber-400" : "bg-zinc-800 opacity-60 hover:opacity-100"}`}
                >
                  <StaticImage src={hintIcon(key)} alt="" width={56} height={56} className="h-7 w-7 object-contain" />
                </button>
              );
            })}
          </div>
          <NumberField label="라이프" value={livesLeft} min={0} onChange={setLivesLeft} />
          <NumberField label="시도" value={attempts} min={0} onChange={setAttempts} />
          <NumberField label="정답 제출" value={submissions} min={0} onChange={setSubmissions} />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-xs text-zinc-500">점수 요소</h3>
          <NumberField label="정답" value={table.solved} onChange={setTableValue("solved")} />
          {HINT_KEYS.map((key) => (
            <NumberField
              key={key}
              label={hintLabels[key]}
              value={points[key]}
              onChange={(value) => setPoints((current) => ({ ...current, [key]: value }))}
            />
          ))}
          <NumberField label="라이프 1개당" value={table.life} onChange={setTableValue("life")} />
          <NumberField label="시도 상한" value={table.attemptCap} onChange={setTableValue("attemptCap")} />
          <NumberField label="시도 1번당 (−)" value={table.attempt} onChange={setTableValue("attempt")} />
          <NumberField label="홀인원" value={table.holeInOne} onChange={setTableValue("holeInOne")} />
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs text-zinc-500">점수 화면</h3>
            <button type="button" onClick={() => setReplay((value) => value + 1)} className="rounded bg-zinc-800 px-2 py-0.5 hover:bg-zinc-700">
              다시 보기
            </button>
          </div>
          <InkyScoreBoard
            lossBanner={lossBanner}
            key={replay}
            solved={solved}
            answerName={answerName}
            lines={lines}
            total={totalScore(lines)}
            iconFor={iconFor}
            salt={replay}
            totalLabel="점수: {total}"
            lang="kor"
          />
        </div>
      </div>
    </section>
  );
}
