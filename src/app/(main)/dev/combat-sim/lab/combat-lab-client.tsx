"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* Combat lab: the situation (setup JSON, the combat simulator's input) and the turn played so far (its script
   actions) go to the game's own engine (/api/dev/combat-engine) on every change; the engine's snapshot is the
   truth shown here. Undo is dropping the last action, since every request replays from the setup. */

export interface LabEntry {
  id: string;
  name: string;
  imageUrl: string | null;
  group?: string;
}

export interface LabCatalog {
  characters: { id: string; name: string }[];
  cards: LabEntry[];
  relics: LabEntry[];
  potions: LabEntry[];
  monsters: LabEntry[];
  encounters: LabEntry[];
  powers: LabEntry[];
}

type Setup = Record<string, unknown>;

interface Action {
  do: "play" | "potion" | "endTurn";
  card?: string;
  potion?: string;
  target?: number | string | null;
  choose?: string[];
}

interface Power { id: string; amount: number }

interface Snapshot {
  round: number;
  side: string;
  over: boolean;
  won: boolean;
  energy: number;
  maxEnergy: number;
  stars: number;
  hand: { id: string; cost: number; starCost: number; target: string; playable: boolean }[];
  drawPile: string[];
  discardPile: string[];
  exhaustPile: string[];
  orbs: string[];
  relics: string[];
  potions: { id: string; target: string }[];
  player: { id: string; hp: number; maxHp: number; block: number; powers: Power[] };
  monsters: { index: number; id: string; alive: boolean; hp: number; maxHp: number; block: number; powers: Power[]; move: string; intents: string[] }[];
}

interface Prompt { options: string[]; min: number; max: number; chosen: string[] }

interface Step {
  action?: Action;
  state: Snapshot;
  error?: string;
  kill?: boolean;
  enemyActed?: boolean;
  prompts?: Prompt[];
}

interface SolveResult {
  ok: boolean;
  error?: string;
  shortest: number | null;
  explored: number;
  truncated: boolean;
  solutions: { actions: Action[]; length: number }[];
}

const DEFAULT_SETUP: Setup = {
  character: "SILENT",
  encounter: "DECIMILLIPEDE_ELITE",
  hand: ["ACCELERANT+", "OUTBREAK+", "NEUTRALIZE", "STRIKE_SILENT", "DEFEND_SILENT"],
  drawPile: [],
  energy: 4,
};

const PILES = [
  ["hand", "손패"],
  ["drawPile", "뽑을 카드 더미 (위부터)"],
  ["discardPile", "버린 카드 더미"],
  ["exhaustPile", "소멸된 카드 더미"],
] as const;

const NUMBERS = [
  ["energy", "에너지"],
  ["maxEnergy", "최대 에너지"],
  ["stars", "별"],
  ["hp", "체력"],
  ["maxHp", "최대 체력"],
  ["block", "방어도"],
  ["ascension", "승천"],
] as const;

/** The engine's ids are the game's; site data folds variants (DECIMILLIPEDE_SEGMENT_FRONT) and drops _POWER. */
function useLookup(entries: LabEntry[]) {
  return useMemo(() => {
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    return (id: string): LabEntry | undefined => {
      for (let key = id; key; key = key.includes("_") ? key.slice(0, key.lastIndexOf("_")) : "") {
        const found = byId.get(key);
        if (found) return found;
      }
      return undefined;
    };
  }, [entries]);
}

function splitUpgrades(spec: string): [string, number] {
  const base = spec.replace(/\++$/, "");
  return [base, spec.length - base.length];
}

function readQuery(): { setup: Setup; actions: Action[] } {
  if (typeof window === "undefined") return { setup: DEFAULT_SETUP, actions: [] };
  const params = new URLSearchParams(window.location.search);
  try {
    return {
      setup: params.get("setup") ? (JSON.parse(params.get("setup")!) as Setup) : DEFAULT_SETUP,
      actions: params.get("actions") ? (JSON.parse(params.get("actions")!) as Action[]) : [],
    };
  } catch {
    return { setup: DEFAULT_SETUP, actions: [] };
  }
}

async function callEngine<T>(body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/dev/combat-engine", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  return (await response.json()) as T;
}

export function CombatLabClient({ catalog }: { catalog: LabCatalog }) {
  const [initial] = useState(readQuery);
  const [setupText, setSetupText] = useState(() => JSON.stringify(initial.setup, null, 2));
  const [actions, setActions] = useState<Action[]>(initial.actions);
  const [steps, setSteps] = useState<Step[]>([]);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [aiming, setAiming] = useState<Action | null>(null);
  const [solve, setSolve] = useState<SolveResult | null>(null);
  const [solving, setSolving] = useState(false);
  const [maxActions, setMaxActions] = useState(8);

  const setup = useMemo<Setup | null>(() => {
    try {
      return JSON.parse(setupText) as Setup;
    } catch {
      return null;
    }
  }, [setupText]);

  const card = useLookup(catalog.cards);
  const monster = useLookup(catalog.monsters);
  const power = useLookup(catalog.powers);
  const relic = useLookup(catalog.relics);
  const potion = useLookup(catalog.potions);
  const cardName = useCallback((spec: string) => {
    const [base, upgrades] = splitUpgrades(spec);
    return (card(base)?.name ?? base) + "+".repeat(upgrades);
  }, [card]);

  const editSetup = (change: (draft: Setup) => void) => {
    if (!setup) return;
    const draft = structuredClone(setup);
    change(draft);
    setSetupText(JSON.stringify(draft, null, 2));
    setSolve(null);
  };

  // Every change replays the whole turn in the engine; a newer request aborts the older one's display.
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!setup) return;
    const params = new URLSearchParams({ setup: JSON.stringify(setup), actions: JSON.stringify(actions) });
    window.history.replaceState(null, "", `?${params}`);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const timer = window.setTimeout(() => {
      setPending(true);
      callEngine<{ ok: boolean; error?: string; steps?: Step[] }>({ op: "run", setup, actions }, controller.signal)
        .then((reply) => {
          if (controller.signal.aborted) return;
          setEngineError(reply.ok ? null : reply.error ?? "engine error");
          if (reply.steps) setSteps(reply.steps);
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) setEngineError(error instanceof Error ? error.message : String(error));
        })
        .finally(() => {
          if (!controller.signal.aborted) setPending(false);
        });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [setup, actions]);

  const last = steps.at(-1);
  const state = last?.state;
  // The situation panel shows the turn as it starts; the combat column shows it after the actions.
  const opening = steps[0]?.state;
  const failed = steps.find((step) => step.error);

  const act = (action: Action) => {
    setAiming(null);
    setActions((current) => [...current, action]);
  };

  const clickHandCard = (entry: Snapshot["hand"][number]) => {
    if (!entry.playable || state?.over) return;
    if (entry.target === "AnyEnemy") setAiming({ do: "play", card: entry.id });
    else act({ do: "play", card: entry.id });
  };

  const runSolve = async () => {
    if (!setup) return;
    setSolving(true);
    setSolve(null);
    try {
      setSolve(await callEngine<SolveResult>({ op: "solve", setup, maxActions, limit: 30 }));
    } catch (error) {
      setSolve({ ok: false, error: error instanceof Error ? error.message : String(error), shortest: null, explored: 0, truncated: false, solutions: [] });
    } finally {
      setSolving(false);
    }
  };

  const describe = (action: Action) => {
    if (action.do === "endTurn") return "턴 종료";
    const target = action.target === undefined || action.target === null
      ? ""
      : ` → ${state?.monsters[Number(action.target)] ? monster(state.monsters[Number(action.target)].id)?.name ?? action.target : action.target}`;
    if (action.do === "potion") return `${potion(action.potion ?? "")?.name ?? action.potion}${target}`;
    return `${cardName(action.card ?? "")}${target}`;
  };

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-6 text-zinc-200">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300/80">DEV / COMBAT LAB</p>
          <h1 className="text-2xl font-bold text-zinc-100">전투 실험실</h1>
        </div>
        <div className="flex items-center gap-3 text-xs text-zinc-400">
          <span className="rounded border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">게임 엔진 v0.113.0</span>
          {pending && <span className="text-amber-200">계산 중</span>}
          <Link className="text-sky-300 hover:underline" href="/dev/combat-sim">쇼츠 장면</Link>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <section className="flex flex-col gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-4" aria-label="상황">
          <h2 className="text-sm font-semibold text-zinc-100">상황</h2>
          {!setup && <p className="text-sm text-red-300">JSON을 읽을 수 없음</p>}
          {setup && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Field label="캐릭터">
                  <select className={inputClass} value={String(setup.character ?? "")} onChange={(e) => editSetup((d) => { d.character = e.target.value; })}>
                    {catalog.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
                <Field label="조우">
                  <select
                    className={inputClass}
                    value={typeof setup.encounter === "string" ? setup.encounter : ""}
                    onChange={(e) => editSetup((d) => {
                      if (e.target.value) { d.encounter = e.target.value; delete d.monsters; } else delete d.encounter;
                      delete d.monsterHp; delete d.monsterBlock; delete d.moves;
                      for (const key of Object.keys((d.powers as Record<string, unknown>) ?? {})) if (key !== "player") delete (d.powers as Record<string, unknown>)[key];
                    })}
                  >
                    <option value="">직접 고른 몬스터</option>
                    {catalog.encounters.map((e) => <option key={e.id} value={e.id}>{e.group} · {e.name}</option>)}
                  </select>
                </Field>
              </div>
              {typeof setup.encounter !== "string" && (
                <IdList label="몬스터" ids={(setup.monsters as string[] | undefined) ?? []} entries={catalog.monsters} lookup={monster}
                  onChange={(ids) => editSetup((d) => { d.monsters = ids; })} />
              )}
              <div className="grid grid-cols-4 gap-2">
                {NUMBERS.map(([key, label]) => (
                  <Field key={key} label={label}>
                    <input
                      className={inputClass}
                      type="number"
                      value={typeof setup[key] === "number" ? String(setup[key]) : ""}
                      onChange={(e) => editSetup((d) => { if (e.target.value === "") delete d[key]; else d[key] = Number(e.target.value); })}
                    />
                  </Field>
                ))}
              </div>
              <IdList label="유물" ids={(setup.relics as string[] | undefined) ?? opening?.relics ?? []} entries={catalog.relics} lookup={relic}
                onChange={(ids) => editSetup((d) => { d.relics = ids; })} />
              <IdList label="포션" ids={(setup.potions as string[] | undefined) ?? []} entries={catalog.potions} lookup={potion}
                onChange={(ids) => editSetup((d) => { d.potions = ids; })} />
              {PILES.map(([key, label]) => (
                <CardList key={key} label={label} specs={(setup[key] as string[] | undefined) ?? null} current={opening?.[key]}
                  entries={catalog.cards} cardName={cardName}
                  onChange={(specs) => editSetup((d) => { if (specs === null) delete d[key]; else d[key] = specs; })} />
              ))}
              <PowerField label="내 파워" value={((setup.powers as Record<string, string[]> | undefined)?.player) ?? []}
                onChange={(list) => editSetup((d) => { const powers = ((d.powers ??= {}) as Record<string, string[]>); powers.player = list; })} />
              {(opening?.monsters ?? []).map((m) => (
                <MonsterSetup key={m.index} index={m.index} name={monster(m.id)?.name ?? m.id} setup={setup} editSetup={editSetup} currentMove={m.move} />
              ))}
              <label className="flex items-center gap-2 text-xs text-zinc-300">
                <input type="checkbox" checked={setup.startPowers !== false} onChange={(e) => editSetup((d) => { if (e.target.checked) delete d.startPowers; else d.startPowers = false; })} />
                몬스터 시작 파워 유지
              </label>
            </>
          )}
          <Field label="입력 JSON">
            <textarea className={`${inputClass} h-56 font-mono text-[11px]`} value={setupText} onChange={(e) => setSetupText(e.target.value)} spellCheck={false} />
          </Field>
        </section>

        <section className="flex flex-col gap-4" aria-label="전투">
          {engineError && <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{engineError}</p>}
          {failed?.error && <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{describe(failed.action!)}: {failed.error}</p>}
          {last?.kill !== undefined && (
            <p className={`rounded-lg px-3 py-2 text-sm font-semibold ${last.kill ? "border border-emerald-400/40 bg-emerald-500/15 text-emerald-100" : "border border-zinc-500/40 bg-zinc-500/10 text-zinc-200"}`}>
              {last.kill ? `킬: 다음 내 턴 전에 적이 모두 죽음${last.enemyActed ? " (적이 먼저 행동함)" : ""}` : "킬 아님"}
            </p>
          )}
          {state && (
            <>
              <div className="flex flex-wrap gap-3">
                {state.monsters.map((m) => (
                  <button
                    key={m.index}
                    type="button"
                    disabled={!aiming || !m.alive}
                    onClick={() => aiming && act({ ...aiming, target: m.index })}
                    className={`flex w-44 flex-col gap-1 rounded-xl border p-2 text-left ${m.alive ? "border-white/10 bg-white/[0.04]" : "border-white/5 bg-black/20 opacity-50"} ${aiming && m.alive ? "ring-2 ring-red-400/70 hover:bg-red-500/10" : ""}`}
                  >
                    <div className="flex items-center gap-2">
                      <Art src={monster(m.id)?.imageUrl} className="h-10 w-10 object-contain" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-zinc-100">{monster(m.id)?.name ?? m.id}</p>
                        <p className="truncate text-[11px] text-zinc-500">#{m.index} {m.move} {m.intents.join(" ")}</p>
                      </div>
                    </div>
                    <HpBar hp={m.hp} maxHp={m.maxHp} block={m.block} />
                    <PowerChips powers={m.powers} power={power} />
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm">
                <span className="font-semibold text-zinc-100">{catalog.characters.find((c) => c.id === state.player.id)?.name ?? state.player.id}</span>
                <span className="w-40"><HpBar hp={state.player.hp} maxHp={state.player.maxHp} block={state.player.block} /></span>
                <span>에너지 {state.energy}/{state.maxEnergy}</span>
                {state.stars > 0 && <span>별 {state.stars}</span>}
                <span className="text-zinc-500">{state.round}라운드 · {state.side === "Player" ? "내 턴" : "적 턴"}</span>
                {state.orbs.length > 0 && <span className="text-zinc-400">구체 {state.orbs.join(", ")}</span>}
                <PowerChips powers={state.player.powers} power={power} />
              </div>

              <div className="flex flex-wrap gap-2">
                {state.hand.map((entry, i) => (
                  <button
                    key={`${entry.id}-${i}`}
                    type="button"
                    disabled={!entry.playable || state.over}
                    onClick={() => clickHandCard(entry)}
                    className={`flex w-28 flex-col items-center gap-1 rounded-lg border p-1.5 text-center text-xs ${entry.playable && !state.over ? "border-amber-300/40 bg-amber-500/5 hover:bg-amber-500/15" : "border-white/10 opacity-40"} ${aiming?.card === entry.id ? "ring-2 ring-red-400" : ""}`}
                  >
                    <Art src={card(splitUpgrades(entry.id)[0])?.imageUrl} className="h-16 w-full rounded object-cover" />
                    <span className="font-semibold text-zinc-100">{cardName(entry.id)}</span>
                    <span className="text-zinc-400">{entry.cost < 0 ? "X" : entry.cost}{entry.starCost > 0 ? ` · 별 ${entry.starCost}` : ""}</span>
                  </button>
                ))}
                {state.potions.map((p, i) => (
                  <button key={`${p.id}-${i}`} type="button" disabled={state.over}
                    onClick={() => (p.target === "AnyEnemy" ? setAiming({ do: "potion", potion: p.id }) : act({ do: "potion", potion: p.id }))}
                    className={`flex w-24 flex-col items-center gap-1 rounded-lg border border-sky-300/40 bg-sky-500/5 p-1.5 text-xs hover:bg-sky-500/15 ${aiming?.potion === p.id ? "ring-2 ring-red-400" : ""}`}>
                    <Art src={potion(p.id)?.imageUrl} className="h-10 w-10 object-contain" />
                    <span>{potion(p.id)?.name ?? p.id}</span>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" className={buttonClass} disabled={state.over} onClick={() => act({ do: "endTurn" })}>턴 종료</button>
                <button type="button" className={buttonClass} disabled={actions.length === 0} onClick={() => { setAiming(null); setActions((a) => a.slice(0, -1)); }}>되돌리기</button>
                <button type="button" className={buttonClass} disabled={actions.length === 0} onClick={() => { setAiming(null); setActions([]); }}>처음부터</button>
                {aiming && <button type="button" className={buttonClass} onClick={() => setAiming(null)}>대상 선택 취소</button>}
              </div>

              <div className="grid gap-2 text-xs text-zinc-400 sm:grid-cols-3">
                {(["drawPile", "discardPile", "exhaustPile"] as const).map((key) => (
                  <details key={key} className="rounded-lg border border-white/10 p-2">
                    <summary className="cursor-pointer text-zinc-300">{PILES.find(([k]) => k === key)![1]} {state[key].length}</summary>
                    <p className="mt-1 leading-relaxed">{state[key].map(cardName).join(", ") || "-"}</p>
                  </details>
                ))}
              </div>
            </>
          )}

          <ol className="flex flex-col gap-1 text-sm">
            {steps.slice(1).map((step, i) => (
              <li key={i} className="rounded-lg border border-white/10 px-3 py-2">
                <span className="text-zinc-500">{i + 1}.</span> {describe(step.action!)}
                {step.error && <span className="ml-2 text-red-300">{step.error}</span>}
                {step.prompts?.map((prompt, p) => (
                  <PromptChooser key={p} prompt={prompt} cardName={cardName}
                    onChoose={(chosen) => setActions((current) => current.map((a, k) => (k === i ? { ...a, choose: chosen } : a)))} />
                ))}
              </li>
            ))}
          </ol>

          <section className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3" aria-label="풀이">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <h2 className="font-semibold text-zinc-100">풀이</h2>
              <label className="flex items-center gap-1 text-xs text-zinc-400">
                최대 행동
                <input className={`${inputClass} w-16`} type="number" min={1} max={20} value={maxActions} onChange={(e) => setMaxActions(Number(e.target.value))} />
              </label>
              <button type="button" className={buttonClass} disabled={!setup || solving} onClick={runSolve}>{solving ? "찾는 중" : "풀이 찾기"}</button>
            </div>
            {solve && (
              <div className="flex flex-col gap-1 text-sm">
                {solve.error && <p className="text-red-300">{solve.error}</p>}
                <p className="text-zinc-400">
                  최단 {solve.shortest ?? "없음"} · 풀이 {solve.solutions.length}개 · 탐색 {solve.explored}{solve.truncated ? " (탐색 한도에서 멈춤)" : ""}
                </p>
                <ol className="flex flex-col gap-1">
                  {solve.solutions.map((solution, i) => (
                    <li key={i}>
                      <button type="button" className="text-left text-sky-300 hover:underline" onClick={() => { setAiming(null); setActions(solution.actions); }}>
                        {solution.length}수: {solution.actions.map(describe).join(" · ")}
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </section>
        </section>
      </div>

      <datalist id="lab-cards">{catalog.cards.map((c) => <option key={c.id} value={`${c.name} (${c.id})`} />)}</datalist>
    </main>
  );
}

const inputClass = "w-full rounded-md border border-white/10 bg-black/30 px-2 py-1 text-sm text-zinc-100";
const buttonClass = "rounded-md border border-white/15 bg-white/5 px-3 py-1 text-sm hover:bg-white/10 disabled:opacity-40";

/** Game art at its own size; the lab is a dev tool, so plain img. */
function Art({ src, className }: { src: string | null | undefined; className: string }) {
  if (!src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" className={className} />;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-zinc-400">
      {label}
      {children}
    </label>
  );
}

function HpBar({ hp, maxHp, block }: { hp: number; maxHp: number; block: number }) {
  return (
    <div className="flex items-center gap-1 text-[11px]">
      <div className="h-2 flex-1 overflow-hidden rounded bg-white/10">
        <div className="h-full bg-red-500" style={{ width: `${maxHp > 0 ? (100 * hp) / maxHp : 0}%` }} />
      </div>
      <span className="tabular-nums text-zinc-300">{hp}/{maxHp}</span>
      {block > 0 && <span className="text-sky-300">방어 {block}</span>}
    </div>
  );
}

function PowerChips({ powers, power }: { powers: Power[]; power: (id: string) => LabEntry | undefined }) {
  if (powers.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {powers.map((p) => (
        <span key={p.id} className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-zinc-200" title={p.id}>
          {power(p.id)?.name ?? p.id} {p.amount}
        </span>
      ))}
    </div>
  );
}

/** Picks an id from a datalist entry ("이름 (ID)") or takes a typed id as it is. */
function pickId(value: string, entries: LabEntry[]): string | null {
  const match = /\(([A-Z0-9_]+)\)\s*$/.exec(value);
  const id = match ? match[1] : value.trim().toUpperCase();
  return entries.some((e) => e.id === id) || /^[A-Z0-9_]+$/.test(id) ? id : null;
}

function IdList({ label, ids, entries, lookup, onChange }: {
  label: string;
  ids: string[];
  entries: LabEntry[];
  lookup: (id: string) => LabEntry | undefined;
  onChange: (ids: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const listId = `lab-${label}`;
  const add = () => {
    const id = pickId(draft, entries);
    if (id) onChange([...ids, id]);
    setDraft("");
  };
  return (
    <div className="flex flex-col gap-1 text-xs text-zinc-400">
      {label}
      <div className="flex flex-wrap gap-1">
        {ids.map((id, i) => (
          <span key={`${id}-${i}`} className="flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-zinc-200">
            {lookup(id)?.name ?? id}
            <button type="button" aria-label={`${lookup(id)?.name ?? id} 빼기`} className="text-zinc-500 hover:text-red-300" onClick={() => onChange(ids.filter((_, k) => k !== i))}>×</button>
          </span>
        ))}
      </div>
      <input className={inputClass} list={listId} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} onBlur={() => draft && add()} />
      <datalist id={listId}>{entries.map((e) => <option key={e.id} value={`${e.name} (${e.id})`} />)}</datalist>
    </div>
  );
}

/** A pile in the setup: null leaves the engine's own pile (the deck after the opening draw). */
function CardList({ label, specs, current, entries, cardName, onChange }: {
  label: string;
  specs: string[] | null;
  current: Snapshot["drawPile"] | Snapshot["hand"] | undefined;
  entries: LabEntry[];
  cardName: (spec: string) => string;
  onChange: (specs: string[] | null) => void;
}) {
  const [draft, setDraft] = useState("");
  const shown = specs ?? (current ?? []).map((c) => (typeof c === "string" ? c : c.id));
  const add = () => {
    const id = pickId(draft, entries);
    if (id) onChange([...shown, id]);
    setDraft("");
  };
  return (
    <div className="flex flex-col gap-1 text-xs text-zinc-400">
      <span>{label}{specs === null && <span className="ml-1 text-zinc-600">(엔진 기본)</span>}</span>
      <div className="flex flex-wrap gap-1">
        {shown.map((spec, i) => (
          <span key={`${spec}-${i}`} className="flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-zinc-100">
            {cardName(spec)}
            <button type="button" aria-label="강화" title="강화" className="text-amber-300 hover:text-amber-100"
              onClick={() => onChange(shown.map((s, k) => (k === i ? (s.endsWith("+") ? s.replace(/\+$/, "") : `${s}+`) : s)))}>+</button>
            {i > 0 && (
              <button type="button" aria-label="앞으로" className="text-zinc-500 hover:text-zinc-200"
                onClick={() => onChange(shown.map((s, k) => (k === i - 1 ? shown[i] : k === i ? shown[i - 1] : s)))}>‹</button>
            )}
            <button type="button" aria-label="빼기" className="text-zinc-500 hover:text-red-300" onClick={() => onChange(shown.filter((_, k) => k !== i))}>×</button>
          </span>
        ))}
        {specs !== null && (
          <button type="button" className="text-zinc-500 hover:text-zinc-200" onClick={() => onChange(null)}>엔진 기본으로</button>
        )}
      </div>
      <input className={inputClass} list="lab-cards" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} onBlur={() => draft && add()} />
    </div>
  );
}

/** Powers as "POISON:5, STRENGTH:2" (data ids; the engine adds _POWER). A new value remounts the input. */
function PowerField({ label, value, onChange }: { label: string; value: string[]; onChange: (list: string[]) => void }) {
  const joined = value.join(", ");
  return <PowerInput key={joined} label={label} initial={joined} onChange={onChange} />;
}

function PowerInput({ label, initial, onChange }: { label: string; initial: string; onChange: (list: string[]) => void }) {
  const [text, setText] = useState(initial);
  return (
    <Field label={label}>
      <input
        className={inputClass}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onChange(text.split(",").map((s) => s.trim()).filter(Boolean))}
        onKeyDown={(e) => { if (e.key === "Enter") onChange(text.split(",").map((s) => s.trim()).filter(Boolean)); }}
      />
    </Field>
  );
}

function MonsterSetup({ index, name, setup, editSetup, currentMove }: {
  index: number;
  name: string;
  setup: Setup;
  editSetup: (change: (draft: Setup) => void) => void;
  currentMove: string;
}) {
  const key = String(index);
  const hp = (setup.monsterHp as Record<string, number> | undefined)?.[key];
  const block = (setup.monsterBlock as Record<string, number> | undefined)?.[key];
  const move = (setup.moves as Record<string, string> | undefined)?.[key];
  const powers = (setup.powers as Record<string, string[]> | undefined)?.[key] ?? [];
  const setIn = (field: string, value: unknown) => editSetup((d) => {
    const table = ((d[field] ??= {}) as Record<string, unknown>);
    if (value === "" || value === undefined) delete table[key];
    else table[key] = value;
    if (Object.keys(table).length === 0) delete d[field];
  });
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-white/10 p-2 text-xs text-zinc-400">
      <span className="text-zinc-200">#{index} {name}</span>
      <div className="grid grid-cols-3 gap-2">
        <Field label="체력"><input className={inputClass} type="number" value={hp ?? ""} onChange={(e) => setIn("monsterHp", e.target.value === "" ? "" : Number(e.target.value))} /></Field>
        <Field label="방어도"><input className={inputClass} type="number" value={block ?? ""} onChange={(e) => setIn("monsterBlock", e.target.value === "" ? "" : Number(e.target.value))} /></Field>
        <Field label="의도"><input className={inputClass} placeholder={currentMove} value={move ?? ""} onChange={(e) => setIn("moves", e.target.value)} /></Field>
      </div>
      <PowerField label="파워" value={powers} onChange={(list) => setIn("powers", list.length ? list : "")} />
    </div>
  );
}

function PromptChooser({ prompt, cardName, onChoose }: { prompt: Prompt; cardName: (spec: string) => string; onChoose: (chosen: string[]) => void }) {
  const toggle = (option: string) => {
    const has = prompt.chosen.includes(option);
    const next = has ? prompt.chosen.filter((c) => c !== option) : [...prompt.chosen, option].slice(-Math.max(prompt.max, 1));
    onChoose(next);
  };
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
      <span className="text-zinc-500">선택 {prompt.min}~{prompt.max}</span>
      {prompt.options.map((option, i) => (
        <button key={`${option}-${i}`} type="button" onClick={() => toggle(option)}
          className={`rounded px-1.5 py-0.5 ${prompt.chosen.includes(option) ? "bg-amber-500/30 text-amber-100" : "bg-white/10 text-zinc-300"}`}>
          {cardName(option)}
        </button>
      ))}
    </div>
  );
}
