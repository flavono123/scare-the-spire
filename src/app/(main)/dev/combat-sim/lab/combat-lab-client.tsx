"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { buildTimeline } from "@/lib/combat-sim/timeline";
import type { SimCard, SimResult, SimState } from "@/lib/combat-sim/types";
import { CombatStage } from "../combat-stage";
import { ORB, STAGE_H, STAGE_W, playerBox, sceneFrame } from "../stage-layout";
import { TargetingArrow } from "../targeting-arrow";
import type { CombatSimView } from "../view-types";
import type { Action, ConsoleCommand, ConsoleLine, Goal, Power, Prompt, Setup, Snapshot, Step } from "./lab-query";

/* Combat lab: the board is the shorts scene drawn from the game engine's state. In 판 구성 a click on the board
   picks what the inspector edits (the setup: the turn as it starts); in 플레이 a click plays it, and a card or
   potion that needs a target is lifted with the game's targeting arrow until an enemy takes it. The game's own dev
   console runs under the board: its lines join the setup in 판 구성 and the turn in 플레이. The URL is the whole
   state: every change navigates, and the server replays it in the engine and rebuilds the board. */

export interface LabEntry {
  id: string;
  name: string;
  imageUrl: string | null;
  group?: string;
  moves?: { id: string; name: string }[];
}

export interface LabCatalog {
  characters: { id: string; name: string }[];
  cards: LabEntry[];
  relics: LabEntry[];
  potions: LabEntry[];
  monsters: LabEntry[];
  encounters: LabEntry[];
  powers: LabEntry[];
  orbs: { id: string; name: string }[];
  commands: ConsoleCommand[];
}

interface SolveResult {
  ok: boolean;
  error?: string;
  shortest: number | null;
  explored: number;
  truncated: boolean;
  solutions: { actions: Action[]; length: number }[];
}

type PileKey = "hand" | "drawPile" | "discardPile" | "exhaustPile";
type Selection =
  | { kind: "board" }
  | { kind: "player" }
  | { kind: "energy" }
  | { kind: "pile"; pile: PileKey }
  | { kind: "relics" }
  | { kind: "potions" }
  | { kind: "monster"; index: number };
type Aim = { uid: string; action: Action } | null;

const PILE_LABELS: Record<PileKey, string> = {
  hand: "손패",
  drawPile: "뽑을 카드 더미",
  discardPile: "버린 카드 더미",
  exhaustPile: "소멸된 카드 더미",
};
const STAGE_PILE_KEYS: Record<string, PileKey> = { draw: "drawPile", discard: "discardPile", exhaust: "exhaustPile" };
/** Setup tables keyed by monster index; removing a monster shifts them. */
const MONSTER_TABLES = ["monsterHp", "monsterMaxHp", "monsterBlock", "moves", "powers"] as const;

const FRAME_W = 540;
const FRAME_SCALE = FRAME_W / STAGE_W;
const KREON = 'var(--font-kreon), "STS Kreon", serif';
const SLOT = 84;

/** The engine's ids are the game's; site data folds variants (DECIMILLIPEDE_SEGMENT_FRONT) and drops _POWER / _MOVE. */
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

/** The engine's snapshot as the shorts scene's state: one static frame, with the engine's costs and intents. */
function toSimState(state: Snapshot, view: CombatSimView): SimState {
  const cards: Record<string, SimCard> = {};
  const pile = (prefix: string, specs: string[], extra?: (index: number) => Partial<SimCard>) => specs.map((spec, index) => {
    const uid = `${prefix}${index}`;
    const [id, upgrades] = splitUpgrades(spec);
    cards[uid] = { uid, id, upgraded: upgrades > 0, affliction: null, ...extra?.(index) };
    return uid;
  });
  const hand = pile("h", state.hand.map((card) => card.id), (index) => ({
    cost: state.hand[index].cost,
    playable: state.hand[index].playable && !state.over,
  }));
  return {
    turn: state.round,
    energy: state.energy,
    maxEnergy: state.maxEnergy,
    piles: { hand, draw: pile("d", state.drawPile), discard: pile("x", state.discardPile), exhaust: pile("e", state.exhaustPile), play: [] },
    cards,
    player: { key: "player", id: state.player.id, hp: state.player.hp, maxHp: state.player.maxHp, block: state.player.block, powers: state.player.powers },
    monsters: state.monsters.map((monster, index) => ({
      key: `m${index}`,
      id: view.monsters[index]?.id ?? monster.id,
      hp: monster.hp,
      maxHp: monster.maxHp,
      block: monster.block,
      powers: monster.powers,
      slot: monster.slot,
      moveId: monster.move.replace(/_MOVE$/, ""),
      intents: monster.intents,
      alive: monster.alive,
    })),
    rng: 0,
  };
}

export function CombatLabClient(props: {
  catalog: LabCatalog;
  version: string;
  setup: Setup;
  actions: Action[];
  steps: Step[];
  engineError: string | null;
  board: CombatSimView | null;
  boardError: string | null;
}) {
  const { catalog, version, steps, engineError, board, boardError } = props;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Local copies run ahead of the props while a navigation is pending, so quick edits stack.
  const [setup, setSetup] = useState(props.setup);
  const [actions, setActions] = useState(props.actions);
  const [mode, setMode] = useState<"compose" | "play">(props.actions.length > 0 ? "play" : "compose");
  const [selected, setSelected] = useState<Selection>({ kind: "board" });
  const [aim, setAim] = useState<Aim>(null);
  const [shownStep, setShownStep] = useState<number | null>(null);
  const [solve, setSolve] = useState<SolveResult | null>(null);
  const [solving, setSolving] = useState(false);
  const [maxActions, setMaxActions] = useState(8);
  const [consoleOpen, setConsoleOpen] = useState(false);

  const card = useLookup(catalog.cards);
  const monster = useLookup(catalog.monsters);
  const potion = useLookup(catalog.potions);
  const cardName = useCallback((spec: string) => {
    const [base, upgrades] = splitUpgrades(spec);
    return (card(base)?.name ?? base) + "+".repeat(upgrades);
  }, [card]);

  const go = (nextSetup: Setup, nextActions: Action[]) => {
    setSetup(nextSetup);
    setActions(nextActions);
    setAim(null);
    setShownStep(null);
    const params = new URLSearchParams({ setup: JSON.stringify(nextSetup), actions: JSON.stringify(nextActions) });
    startTransition(() => router.replace(`?${params}`, { scroll: false }));
  };
  const editSetup = (change: (draft: Setup) => void) => {
    const draft = structuredClone(setup);
    change(draft);
    setSolve(null);
    go(draft, actions);
  };
  const act = (action: Action) => go(setup, [...actions, action]);

  const opening = steps[0]?.state ?? null;
  const last = steps.at(-1);
  const failed = steps.find((step) => step.error);
  const stepIndex = mode === "compose" ? 0 : shownStep ?? steps.length - 1;
  const shown = steps[stepIndex]?.state ?? null;
  const live = mode === "play" && stepIndex === steps.length - 1 && !pending && !shown?.over;

  /** What a press on a hand card or potion plays: its action, and whether it waits for an enemy (AnyEnemy). */
  const playOf = (target: BoardTarget): { uid: string; action: Action; aimed: boolean } | null => {
    if (target.kind === "card") {
      const entry = shown?.hand[Number(target.uid.slice(1))];
      return entry?.playable ? { uid: target.uid, action: { do: "play", card: entry.id }, aimed: entry.target === "AnyEnemy" } : null;
    }
    if (target.kind === "potion") {
      const entry = shown?.potions[target.index];
      return entry ? { uid: `p${target.index}`, action: { do: "potion", potion: entry.id }, aimed: entry.target === "AnyEnemy" } : null;
    }
    return null;
  };

  /* As in the game: pressing a targeted card lifts it with the arrow, and releasing over an enemy (after a drag, or
     on a second click) plays it there; other cards and potions play on click. */
  const pointBoard = (phase: "down" | "up" | "click", target: BoardTarget) => {
    if (mode === "compose") {
      if (phase !== "click") return;
      if (target.kind === "card") setSelected({ kind: "pile", pile: "hand" });
      else if (target.kind === "creature") setSelected(target.key === "player" ? { kind: "player" } : { kind: "monster", index: Number(target.key.slice(1)) });
      else if (target.kind === "pile") setSelected({ kind: "pile", pile: target.pile });
      else if (target.kind === "potion" || target.kind === "potions") setSelected({ kind: "potions" });
      else if (target.kind === "energy" || target.kind === "relics") setSelected({ kind: target.kind });
      else setSelected({ kind: "board" });
      return;
    }
    if (!live || !shown) return;
    const play = playOf(target);
    if (phase === "down") {
      if (play?.aimed) setAim(aim?.uid === play.uid ? null : { uid: play.uid, action: play.action });
    } else if (phase === "up") {
      if (aim && target.kind === "creature" && target.key.startsWith("m")) {
        const index = Number(target.key.slice(1));
        if (shown.monsters[index]?.alive) act({ ...aim.action, target: index });
      }
    } else if (play) {
      if (!play.aimed) act(play.action);
    } else if (target.kind === "endTurn") {
      act({ do: "endTurn" });
    } else if (target.kind !== "creature") {
      setAim(null);
    }
  };

  useEffect(() => {
    if (!aim) return;
    const cancel = (event: KeyboardEvent) => { if (event.key === "Escape") setAim(null); };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [aim]);

  const runConsole = (line: string) => {
    if (mode === "compose") editSetup((d) => { d.console = [...((d.console as string[] | undefined) ?? []), line]; });
    else act({ do: "console", cmd: line });
  };

  const describe = (action: Action) => {
    if (action.do === "endTurn") return "턴 종료";
    if (action.do === "console") return `콘솔 ${action.cmd ?? ""}`;
    const index = action.target === undefined || action.target === null ? null : Number(action.target);
    const target = index === null ? "" : ` → ${opening?.monsters[index] ? monster(opening.monsters[index].id)?.name ?? "" : ""} #${index}`;
    if (action.do === "potion") return `${potion(action.potion ?? "")?.name ?? action.potion}${target}`;
    return `${cardName(action.card ?? "")}${target}`;
  };

  const runSolve = async () => {
    setSolving(true);
    setSolve(null);
    try {
      const response = await fetch("/api/dev/combat-engine", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "solve", setup, maxActions, limit: 30 }),
      });
      setSolve((await response.json()) as SolveResult);
    } catch (error) {
      setSolve({ ok: false, error: error instanceof Error ? error.message : String(error), shortest: null, explored: 0, truncated: false, solutions: [] });
    } finally {
      setSolving(false);
    }
  };

  // 괜전 is one turn: 몰살 (every enemy dead before the player's next turn) or 완막 (no HP lost until it).
  const goal = (setup.goal as Goal | undefined) ?? null;
  const ended = last?.kill !== undefined ? last : null;
  const killed = ended ? ended.kill! : !!last?.state.won;
  const blocked = ended?.fullBlock ?? false;
  const verdict = ended || killed
    ? {
        pass: goal === "kill" ? killed : goal === "block" ? blocked : killed || blocked,
        text: [
          killed ? `몰살${ended ? ": 다음 내 턴 전에 적이 모두 죽음" : ": 적이 모두 죽음"}${ended?.enemyActed ? " (적이 먼저 행동함)" : ""}` : "몰살 못함",
          ended ? (blocked ? "완막: 잃은 체력 0" : `완막 못함: 체력 ${ended.hpLost} 잃음`) : null,
        ].filter(Boolean).join(" · "),
      }
    : null;

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-4 py-6 text-zinc-200">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300/80">DEV / COMBAT LAB</p>
          <h1 className="text-2xl font-bold text-zinc-100">전투 실험실</h1>
        </div>
        <div className="flex items-center gap-3 text-xs text-zinc-400">
          <span className="rounded border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">게임 엔진 v{version}</span>
          {pending && <span className="text-amber-200">계산 중</span>}
          <Link className="text-sky-300 hover:underline" href="/dev/combat-sim">쇼츠 장면</Link>
        </div>
      </header>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <section className="flex shrink-0 flex-col gap-2" style={{ width: FRAME_W }} aria-label="판">
          <div className="flex rounded-lg border border-white/10 p-0.5 text-sm" role="tablist">
            {(["compose", "play"] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mode === key}
                className={`flex-1 rounded-md px-3 py-1.5 ${mode === key ? "bg-amber-500/20 font-semibold text-amber-100" : "text-zinc-400 hover:text-zinc-200"}`}
                onClick={() => { setMode(key); setAim(null); setShownStep(null); }}
              >
                {key === "compose" ? "판 구성" : "플레이"}
              </button>
            ))}
          </div>
          {board && shown ? (
            <LabBoard
              view={board}
              state={shown}
              mode={mode}
              selected={mode === "compose" ? selected : null}
              aimUid={aim?.uid ?? null}
              live={live}
              indices={consoleOpen}
              relicArt={(id) => catalog.relics.find((entry) => entry.id === id) ?? null}
              potionArt={(id) => potion(id) ?? null}
              orbName={(id) => catalog.orbs.find((entry) => entry.id === id)?.name ?? id}
              onPoint={pointBoard}
            />
          ) : (
            <div className="flex items-center justify-center rounded-lg border border-white/10 bg-black/40 text-sm text-zinc-500" style={{ width: FRAME_W, height: FRAME_W * (STAGE_H / STAGE_W) }}>
              {boardError ?? engineError ?? "판 없음"}
            </div>
          )}
          <ConsolePanel
            commands={catalog.commands}
            catalog={catalog}
            disabled={mode === "play" && !live}
            lines={mode === "compose" ? ((setup.console as string[] | undefined) ?? []).map((cmd, i) => ({ ...steps[0]?.console?.[i], cmd })) : []}
            onRun={runConsole}
            onRemove={(i) => editSetup((d) => {
              const next = ((d.console as string[] | undefined) ?? []).filter((_, k) => k !== i);
              if (next.length) d.console = next; else delete d.console;
            })}
            onFocusChange={setConsoleOpen}
          />
        </section>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {engineError && <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{engineError}</p>}
          {failed?.error && <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{describe(failed.action!)}: {failed.error}</p>}
          {verdict && (
            <p className={`rounded-lg px-3 py-2 text-sm font-semibold ${verdict.pass ? "border border-emerald-400/40 bg-emerald-500/15 text-emerald-100" : "border border-zinc-500/40 bg-zinc-500/10 text-zinc-200"}`}>
              <span className="mr-2">{verdict.pass ? "성공" : "실패"} ({goal === "kill" ? "목표 몰살" : goal === "block" ? "목표 완막" : "목표 몰살 또는 완막"})</span>
              <span className="font-normal">{verdict.text}</span>
            </p>
          )}

          {mode === "compose" && (
            <Inspector
              selection={selected}
              onSelect={setSelected}
              setup={setup}
              opening={opening}
              catalog={catalog}
              cardName={cardName}
              monster={monster}
              editSetup={editSetup}
              replaceSetup={(next) => { setSolve(null); go(next, actions); }}
            />
          )}

          {mode === "play" && (
            <section className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3" aria-label="진행">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto text-sm font-semibold text-zinc-100">진행</h2>
                <button type="button" className={buttonClass} disabled={!live} onClick={() => act({ do: "endTurn" })}>턴 종료</button>
                <button type="button" className={buttonClass} disabled={actions.length === 0} onClick={() => go(setup, actions.slice(0, -1))}>되돌리기</button>
                <button type="button" className={buttonClass} disabled={actions.length === 0} onClick={() => go(setup, [])}>처음부터</button>
              </div>
              <ol className="flex flex-col gap-1 text-sm">
                {steps.map((step, i) => (
                  <li key={i} className={`rounded-lg border px-3 py-2 ${i === stepIndex ? "border-amber-300/50 bg-amber-500/10" : "border-white/10"}`}>
                    <button type="button" className="text-left hover:underline" onClick={() => setShownStep(i === steps.length - 1 ? null : i)}>
                      <span className="text-zinc-500">{i}.</span> {i === 0 ? "시작" : describe(step.action!)}
                    </button>
                    {step.output && <span className="ml-2 font-mono text-xs text-zinc-500">{step.output}</span>}
                    {step.error && <span className="ml-2 text-red-300">{step.error}</span>}
                    {step.prompts?.map((prompt, p) => (
                      <PromptChooser
                        key={p}
                        prompt={prompt}
                        cardName={cardName}
                        onChoose={(chosen) => go(setup, actions.map((action, k) => (k === i - 1 ? { ...action, choose: chosen } : action)))}
                      />
                    ))}
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3" aria-label="풀이">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <h2 className="font-semibold text-zinc-100">풀이</h2>
              <label className="flex items-center gap-1 text-xs text-zinc-400">
                최대 행동
                <input className="w-16 rounded-md border border-white/10 bg-black/30 px-2 py-1 text-sm text-zinc-100" type="number" min={1} max={20} value={maxActions} onChange={(e) => setMaxActions(Number(e.target.value))} />
              </label>
              <button type="button" className={buttonClass} disabled={solving} onClick={runSolve}>{solving ? "찾는 중" : "풀이 찾기"}</button>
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
                      <button type="button" className="text-left text-sky-300 hover:underline" onClick={() => { setMode("play"); go(setup, solution.actions); }}>
                        {solution.length}수: {solution.actions.map(describe).join(" · ")}
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </section>
        </div>
      </div>

      <datalist id="lab-cards">{catalog.cards.map((c) => <option key={c.id} value={`${c.name} (${c.id})`} />)}</datalist>
      <datalist id="lab-powers">{catalog.powers.map((p) => <option key={p.id} value={`${p.name} (${p.id})`} />)}</datalist>
    </main>
  );
}

type BoardTarget =
  | { kind: "card"; uid: string }
  | { kind: "creature"; key: string }
  | { kind: "pile"; pile: PileKey }
  | { kind: "energy" }
  | { kind: "relics" }
  | { kind: "potions" }
  | { kind: "potion"; index: number }
  | { kind: "endTurn" }
  | { kind: "board" };

/** What a click on the stage hit: the scene marks its parts with data attributes. */
function boardTarget(element: HTMLElement): BoardTarget {
  const hit = (attribute: string) => element.closest(`[${attribute}]`)?.getAttribute(attribute) ?? null;
  const lab = hit("data-lab");
  if (lab === "relics" || lab === "potions" || lab === "endTurn") return { kind: lab };
  if (lab === "hand") return { kind: "pile", pile: "hand" };
  if (lab?.startsWith("potion:")) return { kind: "potion", index: Number(lab.slice(7)) };
  const cardUid = hit("data-combat-sim-card");
  if (cardUid) return { kind: "card", uid: cardUid };
  const creature = hit("data-combat-sim-creature") ?? hit("data-combat-sim-health");
  if (creature) return { kind: "creature", key: creature };
  const pile = hit("data-combat-sim-pile");
  if (pile && STAGE_PILE_KEYS[pile]) return { kind: "pile", pile: STAGE_PILE_KEYS[pile] };
  if (hit("data-combat-sim-energy")) return { kind: "energy" };
  return { kind: "board" };
}

/** CSS selector of the board part an inspector selection edits. */
function selectionSelector(selection: Selection | null): string | null {
  if (!selection) return null;
  switch (selection.kind) {
    case "player": return '[data-combat-sim-creature="player"]';
    case "monster": return `[data-combat-sim-creature="m${selection.index}"]`;
    case "energy": return "[data-combat-sim-energy]";
    case "pile": return selection.pile === "hand" ? '[data-lab="hand"]' : `[data-combat-sim-pile="${selection.pile.replace("Pile", "")}"]`;
    case "relics": return '[data-lab="relics"]';
    case "potions": return '[data-lab="potions"]';
    case "board": return null;
  }
}

/** An element's box in stage px, measured against the scaled stage. */
function stageBox(root: HTMLElement, element: Element) {
  const frame = root.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  return {
    x: (box.left - frame.left) / FRAME_SCALE,
    y: (box.top - frame.top) / FRAME_SCALE,
    width: box.width / FRAME_SCALE,
    height: box.height / FRAME_SCALE,
  };
}

const LabBoard = memo(function LabBoard({ view, state, mode, selected, aimUid, live, indices, relicArt, potionArt, orbName, onPoint }: {
  view: CombatSimView;
  state: Snapshot;
  mode: "compose" | "play";
  selected: Selection | null;
  aimUid: string | null;
  live: boolean;
  /** The console's creature indices (0 is the player), shown while it is open. */
  indices: boolean;
  relicArt: (id: string) => LabEntry | null;
  potionArt: (id: string) => LabEntry | null;
  orbName: (id: string) => string;
  onPoint: (phase: "down" | "up" | "click", target: BoardTarget) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  // The arrow runs from the lifted card (or potion) to the pointer, or to the enemy under it.
  const [arrow, setArrow] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);
  const aimSelector = aimUid ? (aimUid.startsWith("p") ? `[data-lab="potion:${aimUid.slice(1)}"]` : `[data-combat-sim-card="${aimUid}"]`) : null;
  const trackArrow = (event: React.PointerEvent) => {
    const root = rootRef.current;
    const source = aimSelector && root?.querySelector(aimSelector);
    if (!root || !source) return;
    const card = stageBox(root, source);
    const frame = root.getBoundingClientRect();
    const target = boardTarget(event.target as HTMLElement);
    const creature = target.kind === "creature" && target.key.startsWith("m") && state.monsters[Number(target.key.slice(1))]?.alive
      ? root.querySelector(`[data-combat-sim-creature="${target.key}"]`)
      : null;
    const over = creature ? stageBox(root, creature) : null;
    setArrow({
      from: { x: card.x + card.width / 2, y: card.y },
      to: over ? { x: over.x + over.width / 2, y: over.y + over.height / 2 } : { x: (event.clientX - frame.left) / FRAME_SCALE, y: (event.clientY - frame.top) / FRAME_SCALE },
    });
  };
  const result = useMemo<SimResult>(() => {
    const sim = toSimState(state, view);
    return { initial: sim, start: sim, steps: [], final: sim, warnings: [] };
  }, [state, view]);
  const timeline = useMemo(() => buildTimeline(result, view.input), [result, view.input]);
  // Idle animations, the orb's turn and the intents' bob run on a clock; the state itself is one frame.
  const [t, setT] = useState(0);
  const [pixelRatio, setPixelRatio] = useState(FRAME_SCALE);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setPixelRatio(FRAME_SCALE * (window.devicePixelRatio || 1));
      setT(still ? 0 : now - start);
      if (!still) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  const onActorStatus = useCallback(() => undefined, []);
  const player = playerBox(sceneFrame(true, true));
  const selector = selectionSelector(selected);
  const css = [
    mode === "compose"
      ? ".lab-board [data-combat-sim-creature]:hover, .lab-board [data-combat-sim-pile]:hover, .lab-board [data-combat-sim-energy]:hover, .lab-board [data-lab]:hover { outline: 6px solid rgba(251,191,36,.7); outline-offset: 6px; border-radius: 12px; cursor: pointer; }"
      : "",
    live ? ".lab-board [data-combat-sim-card]:hover { cursor: pointer; } .lab-board [data-lab^=potion]:hover, .lab-board [data-lab=endTurn]:hover { cursor: pointer; filter: brightness(1.25); }" : "",
    live && aimUid ? ".lab-board [data-combat-sim-creature^=m]:hover { outline: 6px solid rgba(248,113,113,.85); outline-offset: 6px; border-radius: 12px; cursor: crosshair; }" : "",
    aimUid ? `.lab-board [data-combat-sim-card="${aimUid}"], .lab-board [data-lab="potion:${aimUid.slice(1)}"] { outline: 8px solid #f87171; outline-offset: 2px; border-radius: 20px; }` : "",
    selector ? `.lab-board ${selector} { outline: 6px solid #38bdf8; outline-offset: 6px; border-radius: 12px; }` : "",
    indices
      ? [
          `.lab-board [data-combat-sim-creature]::after { position: absolute; left: 50%; top: -8px; transform: translateX(-50%); padding: 0 18px; border-radius: 999px; background: #0c4a6e; border: 4px solid #7dd3fc; color: #e0f2fe; font: 700 44px/64px ui-monospace, monospace; }`,
          `.lab-board [data-combat-sim-creature="player"]::after { content: "0"; }`,
          ...state.monsters.map((_, i) => `.lab-board [data-combat-sim-creature="m${i}"]::after { content: "${i + 1}"; }`),
        ].join("\n")
      : "",
  ].join("\n");

  return (
    <div
      ref={rootRef}
      className="lab-board relative shrink-0 touch-none select-none overflow-hidden rounded-lg border border-white/10"
      style={{ width: FRAME_W, height: FRAME_W * (STAGE_H / STAGE_W) }}
      // A press on card art would start the browser's image drag, which swallows the pointer moves the arrow follows.
      onDragStart={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (event.button === 0) onPoint("down", boardTarget(event.target as HTMLElement));
        setArrow(null);
      }}
      onPointerUp={(event) => { if (event.button === 0) onPoint("up", boardTarget(event.target as HTMLElement)); }}
      onPointerMove={aimUid ? trackArrow : undefined}
      onClick={(event) => onPoint("click", boardTarget(event.target as HTMLElement))}
      onContextMenu={(event) => {
        if (!aimUid) return;
        event.preventDefault();
        onPoint("click", { kind: "board" });
      }}
    >
      <style>{css}</style>
      <div className="absolute left-0 top-0" style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${FRAME_SCALE})`, transformOrigin: "0 0" }}>
        <CombatStage view={view} result={result} timeline={timeline} t={t} pixelRatio={pixelRatio} badges={false} onActorStatus={onActorStatus} />
        {aimUid && arrow && view.targetingArrow && <TargetingArrow asset={view.targetingArrow} from={arrow.from} to={arrow.to} midY={STAGE_H / 2} />}

        {/* Top bar: potion slots, then the relic row under it, as in the game. */}
        <div className="absolute flex items-center gap-2 rounded-xl bg-black/45 px-3" style={{ left: 24, top: 20, height: SLOT + 16, minWidth: 3 * (SLOT + 8) + 24, zIndex: 70 }} data-lab="potions">
          {state.potions.map((entry, index) => (
            <div key={`${entry.id}-${index}`} style={{ width: SLOT, height: SLOT }} data-lab={`potion:${index}`} title={potionArt(entry.id)?.name ?? entry.id}>
              <Art src={potionArt(entry.id)?.imageUrl} className="h-full w-full object-contain" />
            </div>
          ))}
          {state.potions.length === 0 && <span className="text-zinc-500" style={{ fontSize: 28 }}>포션 없음</span>}
        </div>
        <div className="absolute flex flex-wrap items-center gap-2 rounded-xl bg-black/35 px-3 py-2" style={{ left: 24, top: SLOT + 52, maxWidth: STAGE_W - 48, minHeight: SLOT + 16, minWidth: SLOT + 24, zIndex: 70 }} data-lab="relics">
          {state.relics.map((id, index) => (
            <div key={`${id}-${index}`} style={{ width: SLOT, height: SLOT }} title={relicArt(id)?.name ?? id}>
              <Art src={relicArt(id)?.imageUrl} className="h-full w-full object-contain" />
            </div>
          ))}
          {state.relics.length === 0 && <span className="text-zinc-500" style={{ fontSize: 28 }}>유물 없음</span>}
        </div>

        {/* What the scene does not draw: channeled orbs and the Regent's stars. */}
        {state.orbs.length > 0 && (
          <div className="absolute flex justify-center gap-2" style={{ left: player.x - 260, width: 520, top: player.y - player.height - 70, zIndex: 40 }}>
            {state.orbs.map((id, index) => (
              <span key={`${id}-${index}`} className="rounded-full border border-sky-300/60 bg-sky-950/80 px-4 py-1 text-sky-100" style={{ fontSize: 28 }}>{orbName(id)}</span>
            ))}
          </div>
        )}
        {(state.stars > 0 || state.player.id === "REGENT") && (
          <div className="absolute flex items-center justify-center rounded-full border-4 border-amber-300/80 bg-amber-950/90 text-amber-100" style={{ left: ORB.x + ORB.size / 2 - 10, top: ORB.y - ORB.size / 2 - 50, width: 76, height: 76, zIndex: 61, fontFamily: KREON, fontWeight: 700, fontSize: 36 }} title="별">
            ★{state.stars}
          </div>
        )}

        {/* The hand band: in 판 구성 an empty hand is still something to click. */}
        {mode === "compose" && (
          <div className="absolute" style={{ left: 300, width: STAGE_W - 600, top: STAGE_H - 420, height: 400, zIndex: 90 }} data-lab="hand" />
        )}
        {mode === "play" && (
          <button
            type="button"
            className="absolute rounded-2xl border-4 border-amber-300/80 bg-gradient-to-b from-sky-700 to-sky-950 text-amber-50 shadow-lg disabled:opacity-40"
            style={{ left: STAGE_W - 300, top: ORB.y - 140, width: 260, height: 96, zIndex: 80, fontFamily: KREON, fontWeight: 700, fontSize: 40 }}
            disabled={!live}
            data-lab="endTurn"
          >
            턴 종료
          </button>
        )}
      </div>
    </div>
  );
});

function Inspector({ selection, onSelect, setup, opening, catalog, cardName, monster, editSetup, replaceSetup }: {
  selection: Selection;
  onSelect: (selection: Selection) => void;
  setup: Setup;
  opening: Snapshot | null;
  catalog: LabCatalog;
  cardName: (spec: string) => string;
  monster: (id: string) => LabEntry | undefined;
  editSetup: (change: (draft: Setup) => void) => void;
  replaceSetup: (next: Setup) => void;
}) {
  const relic = useLookup(catalog.relics);
  const potion = useLookup(catalog.potions);
  const tabs: [Selection, string][] = [
    [{ kind: "board" }, "판"],
    [{ kind: "player" }, "플레이어"],
    [{ kind: "energy" }, "에너지"],
    [{ kind: "relics" }, "유물"],
    [{ kind: "potions" }, "포션"],
    ...(Object.keys(PILE_LABELS) as PileKey[]).map((pile): [Selection, string] => [{ kind: "pile", pile }, PILE_LABELS[pile]]),
    ...(opening?.monsters ?? []).map((m): [Selection, string] => [{ kind: "monster", index: m.index }, `${monster(m.id)?.name ?? m.id} #${m.index}`]),
  ];
  const same = (a: Selection, b: Selection) => JSON.stringify(a) === JSON.stringify(b);
  const number = (key: string) => (typeof setup[key] === "number" ? (setup[key] as number) : undefined);
  const setNumber = (key: string) => (value: number | undefined) => editSetup((d) => { if (value === undefined) delete d[key]; else d[key] = value; });
  const powers = (key: string) => (setup.powers as Record<string, string[]> | undefined)?.[key] ?? [];
  const setPowers = (key: string) => (list: string[]) => editSetup((d) => {
    const table = ((d.powers ??= {}) as Record<string, string[]>);
    if (list.length) table[key] = list; else delete table[key];
    if (Object.keys(table).length === 0) delete d.powers;
  });

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3" aria-label="구성">
      <nav className="flex flex-wrap gap-1 text-xs">
        {tabs.map(([tab, label]) => (
          <button
            key={label}
            type="button"
            onClick={() => onSelect(tab)}
            className={`rounded px-2 py-1 ${same(tab, selection) ? "bg-sky-500/25 text-sky-100" : "bg-white/5 text-zinc-400 hover:text-zinc-200"}`}
          >
            {label}
          </button>
        ))}
      </nav>

      {selection.kind === "board" && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2">
            <Field label="캐릭터">
              <select className={inputClass} value={String(setup.character ?? opening?.player.id ?? "")} onChange={(e) => editSetup((d) => { d.character = e.target.value; })}>
                {catalog.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="조우">
              <select
                className={inputClass}
                value={String(setup.encounter ?? opening?.encounter ?? "")}
                onChange={(e) => editSetup((d) => {
                  d.encounter = e.target.value;
                  delete d.monsters;
                  for (const table of MONSTER_TABLES) {
                    const entries = d[table] as Record<string, unknown> | undefined;
                    for (const key of Object.keys(entries ?? {})) if (key !== "player") delete entries![key];
                    if (entries && Object.keys(entries).length === 0) delete d[table];
                  }
                })}
              >
                {catalog.encounters.map((e) => <option key={e.id} value={e.id}>{e.group} · {e.name}</option>)}
              </select>
            </Field>
            <NumberField label="승천" value={number("ascension")} placeholder="0" onCommit={setNumber("ascension")} />
            <Field label="목표">
              <select className={inputClass} value={String(setup.goal ?? "")} onChange={(e) => editSetup((d) => { if (e.target.value) d.goal = e.target.value; else delete d.goal; })}>
                <option value="">몰살 또는 완막</option>
                <option value="kill">몰살</option>
                <option value="block">완막</option>
              </select>
            </Field>
          </div>
          <IdList
            label="적 (조우 구성을 바꿈)"
            ids={(setup.monsters as string[] | undefined) ?? opening?.monsters.map((m) => m.id) ?? []}
            entries={catalog.monsters}
            lookup={monster}
            onChange={(ids) => editSetup((d) => { d.monsters = ids; })}
            onReset={setup.monsters ? () => editSetup((d) => { delete d.monsters; }) : undefined}
          />
          <label className="flex items-center gap-2 text-xs text-zinc-300">
            <input type="checkbox" checked={setup.startPowers !== false} onChange={(e) => editSetup((d) => { if (e.target.checked) delete d.startPowers; else d.startPowers = false; })} />
            적 시작 파워 유지
          </label>
          <SetupJson setup={setup} onApply={replaceSetup} />
        </div>
      )}

      {selection.kind === "player" && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2">
            <NumberField label="체력" value={number("hp")} placeholder={opening?.player.hp} onCommit={setNumber("hp")} />
            <NumberField label="최대 체력" value={number("maxHp")} placeholder={opening?.player.maxHp} onCommit={setNumber("maxHp")} />
            <NumberField label="방어도" value={number("block")} placeholder={opening?.player.block} onCommit={setNumber("block")} />
          </div>
          <PowerList label="파워" specs={powers("player")} current={opening?.player.powers ?? []} powers={catalog.powers} onChange={setPowers("player")} />
        </div>
      )}

      {selection.kind === "energy" && (
        <div className="grid grid-cols-3 gap-2">
          <NumberField label="에너지" value={number("energy")} placeholder={opening?.energy} onCommit={setNumber("energy")} />
          <NumberField label="최대 에너지" value={number("maxEnergy")} placeholder={opening?.maxEnergy} onCommit={setNumber("maxEnergy")} />
          <NumberField label="별" value={number("stars")} placeholder={opening?.stars} onCommit={setNumber("stars")} />
        </div>
      )}

      {selection.kind === "relics" && (
        <IdList
          label="유물"
          ids={(setup.relics as string[] | undefined) ?? opening?.relics ?? []}
          entries={catalog.relics}
          lookup={relic}
          onChange={(ids) => editSetup((d) => { d.relics = ids; })}
          onReset={setup.relics ? () => editSetup((d) => { delete d.relics; }) : undefined}
        />
      )}

      {selection.kind === "potions" && (
        <IdList
          label="포션"
          ids={(setup.potions as string[] | undefined) ?? []}
          entries={catalog.potions}
          lookup={potion}
          onChange={(ids) => editSetup((d) => { if (ids.length) d.potions = ids; else delete d.potions; })}
        />
      )}

      {selection.kind === "pile" && (
        <CardList
          label={PILE_LABELS[selection.pile] + (selection.pile === "drawPile" ? " (위부터)" : "")}
          specs={(setup[selection.pile] as string[] | undefined) ?? null}
          current={opening ? (selection.pile === "hand" ? opening.hand.map((c) => c.id) : opening[selection.pile]) : []}
          catalog={catalog}
          cardName={cardName}
          onChange={(specs) => editSetup((d) => { if (specs === null) delete d[selection.pile]; else d[selection.pile] = specs; })}
        />
      )}

      {selection.kind === "monster" && opening?.monsters[selection.index] && (
        <MonsterInspector
          index={selection.index}
          state={opening.monsters[selection.index]}
          entry={monster(opening.monsters[selection.index].id)}
          setup={setup}
          powers={catalog.powers}
          editSetup={editSetup}
          onRemove={() => {
            editSetup((d) => {
              d.monsters = opening.monsters.map((m) => m.id).filter((_, k) => k !== selection.index);
              for (const table of MONSTER_TABLES) {
                const entries = d[table] as Record<string, unknown> | undefined;
                if (!entries) continue;
                const shifted: Record<string, unknown> = {};
                for (const [key, value] of Object.entries(entries)) {
                  const k = Number(key);
                  if (!Number.isInteger(k)) shifted[key] = value;
                  else if (k < selection.index) shifted[key] = value;
                  else if (k > selection.index) shifted[String(k - 1)] = value;
                }
                if (Object.keys(shifted).length) d[table] = shifted; else delete d[table];
              }
            });
            onSelect({ kind: "board" });
          }}
        />
      )}
    </section>
  );
}

function MonsterInspector({ index, state, entry, setup, powers, editSetup, onRemove }: {
  index: number;
  state: Snapshot["monsters"][number];
  entry: LabEntry | undefined;
  setup: Setup;
  powers: LabEntry[];
  editSetup: (change: (draft: Setup) => void) => void;
  onRemove: () => void;
}) {
  const key = String(index);
  const value = (table: string) => (setup[table] as Record<string, unknown> | undefined)?.[key];
  const setIn = (table: string) => (next: unknown) => editSetup((d) => {
    const entries = ((d[table] ??= {}) as Record<string, unknown>);
    if (next === undefined || next === "" || (Array.isArray(next) && next.length === 0)) delete entries[key];
    else entries[key] = next;
    if (Object.keys(entries).length === 0) delete d[table];
  });
  const moveName = (move: string) => entry?.moves?.find((m) => m.id === move.replace(/_MOVE$/, ""))?.name ?? move;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Art src={entry?.imageUrl} className="h-12 w-12 object-contain" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-zinc-100">{entry?.name ?? state.id} <span className="text-zinc-500">#{index}</span></p>
          <p className="text-xs text-zinc-500">{state.id}{state.slot ? ` · ${state.slot}` : ""}</p>
        </div>
        <button type="button" className={buttonClass} onClick={onRemove}>이 적 빼기</button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <NumberField label="체력" value={value("monsterHp") as number | undefined} placeholder={state.hp} onCommit={setIn("monsterHp")} />
        <NumberField label="최대 체력" value={value("monsterMaxHp") as number | undefined} placeholder={state.maxHp} onCommit={setIn("monsterMaxHp")} />
        <NumberField label="방어도" value={value("monsterBlock") as number | undefined} placeholder={state.block} onCommit={setIn("monsterBlock")} />
      </div>
      <Field label="의도">
        <select className={inputClass} value={String(value("moves") ?? "")} onChange={(e) => setIn("moves")(e.target.value)}>
          <option value="">기본 ({moveName(state.move)})</option>
          {state.moves.map((move) => <option key={move} value={move}>{moveName(move)}</option>)}
        </select>
      </Field>
      <PowerList label="파워" specs={(value("powers") as string[] | undefined) ?? []} current={state.powers} powers={powers} onChange={setIn("powers")} />
    </div>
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

/** Commits on blur or Enter; empty leaves the engine's value (the placeholder). */
function NumberField({ label, value, placeholder, onCommit }: {
  label: string;
  value: number | undefined;
  placeholder?: number | string;
  onCommit: (value: number | undefined) => void;
}) {
  const commit = (text: string) => {
    const next = text.trim() === "" ? undefined : Number(text);
    if (next !== value && (next === undefined || Number.isFinite(next))) onCommit(next);
  };
  return (
    <Field label={label}>
      <input
        key={String(value)}
        className={inputClass}
        type="number"
        defaultValue={value ?? ""}
        placeholder={placeholder === undefined ? "" : String(placeholder)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") commit(e.currentTarget.value); }}
      />
    </Field>
  );
}

/** Picks an id from a datalist entry ("이름 (ID)") or takes a typed id as it is. */
function pickId(value: string, entries: LabEntry[]): string | null {
  const match = /\(([A-Z0-9_]+)\)\s*$/.exec(value);
  const id = match ? match[1] : value.trim().toUpperCase();
  return entries.some((e) => e.id === id) || /^[A-Z0-9_]+$/.test(id) ? id : null;
}

function IdList({ label, ids, entries, lookup, onChange, onReset }: {
  label: string;
  ids: string[];
  entries: LabEntry[];
  lookup: (id: string) => LabEntry | undefined;
  onChange: (ids: string[]) => void;
  onReset?: () => void;
}) {
  const [draft, setDraft] = useState("");
  const listId = `lab-${label}`;
  const add = () => {
    const id = pickId(draft, entries);
    if (id) onChange([...ids, id]);
    setDraft("");
  };
  return (
    <div className="flex flex-col gap-2 text-xs text-zinc-400">
      <span>{label}{onReset && <button type="button" className="ml-2 text-zinc-500 hover:text-zinc-200" onClick={onReset}>엔진 기본으로</button>}</span>
      <div className="flex flex-wrap gap-2">
        {ids.map((id, i) => (
          <span key={`${id}-${i}`} className="flex items-center gap-1 rounded-lg bg-white/10 py-1 pl-1 pr-2 text-zinc-200">
            <Art src={lookup(id)?.imageUrl} className="h-8 w-8 object-contain" />
            {lookup(id)?.name ?? id}
            <button type="button" aria-label={`${lookup(id)?.name ?? id} 빼기`} className="text-zinc-500 hover:text-red-300" onClick={() => onChange(ids.filter((_, k) => k !== i))}>×</button>
          </span>
        ))}
      </div>
      <input className={inputClass} list={listId} value={draft} placeholder="추가" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} onBlur={() => draft && add()} />
      <datalist id={listId}>{entries.map((e) => <option key={e.id} value={`${e.name} (${e.id})`} />)}</datalist>
    </div>
  );
}

/** A pile in the setup: null leaves the engine's own pile (the deck after the opening draw). */
function CardList({ label, specs, current, catalog, cardName, onChange }: {
  label: string;
  specs: string[] | null;
  current: string[];
  catalog: LabCatalog;
  cardName: (spec: string) => string;
  onChange: (specs: string[] | null) => void;
}) {
  const [draft, setDraft] = useState("");
  const shown = specs ?? current;
  const add = () => {
    const id = pickId(draft, catalog.cards);
    if (id) onChange([...shown, id]);
    setDraft("");
  };
  const art = (spec: string) => catalog.cards.find((entry) => entry.id === splitUpgrades(spec)[0])?.imageUrl;
  return (
    <div className="flex flex-col gap-2 text-xs text-zinc-400">
      <span>
        {label} {shown.length}장
        {specs === null ? <span className="ml-1 text-zinc-600">(엔진 기본)</span> : <button type="button" className="ml-2 text-zinc-500 hover:text-zinc-200" onClick={() => onChange(null)}>엔진 기본으로</button>}
      </span>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
        {shown.map((spec, i) => (
          <li key={`${spec}-${i}`} className="flex flex-col gap-1 rounded-lg border border-amber-300/25 bg-amber-500/5 p-1.5">
            <Art src={art(spec)} className="h-14 w-full rounded object-cover" />
            <span className="truncate text-sm text-zinc-100">{cardName(spec)}</span>
            <span className="flex gap-1">
              <button type="button" className="rounded bg-white/10 px-1.5 text-amber-200 hover:bg-white/20" title="강화"
                onClick={() => onChange(shown.map((s, k) => (k === i ? (s.endsWith("+") ? s.replace(/\+$/, "") : `${s}+`) : s)))}>+</button>
              <button type="button" className="rounded bg-white/10 px-1.5 hover:bg-white/20 disabled:opacity-30" title="앞으로" disabled={i === 0}
                onClick={() => onChange(shown.map((s, k) => (k === i - 1 ? shown[i] : k === i ? shown[i - 1] : s)))}>‹</button>
              <button type="button" className="rounded bg-white/10 px-1.5 hover:bg-white/20" title="복제"
                onClick={() => onChange([...shown.slice(0, i + 1), spec, ...shown.slice(i + 1)])}>⧉</button>
              <button type="button" className="ml-auto rounded bg-white/10 px-1.5 hover:bg-red-500/30" title="빼기" onClick={() => onChange(shown.filter((_, k) => k !== i))}>×</button>
            </span>
          </li>
        ))}
      </ol>
      <input className={inputClass} list="lab-cards" value={draft} placeholder="카드 추가" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} onBlur={() => draft && add()} />
    </div>
  );
}

/** Powers the setup applies on top of what the creature starts with (`ID:amount`, data ids; the engine adds _POWER). */
function PowerList({ label, specs, current, powers, onChange }: {
  label: string;
  specs: string[];
  current: Power[];
  powers: LabEntry[];
  onChange: (list: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [amount, setAmount] = useState(1);
  const lookup = useLookup(powers);
  const parse = (spec: string): [string, number] => {
    const [id, value] = spec.split(":");
    return [id, value === undefined ? 1 : Number(value)];
  };
  const add = () => {
    const id = pickId(draft, powers);
    if (id) onChange([...specs, `${id}:${amount}`]);
    setDraft("");
  };
  return (
    <div className="flex flex-col gap-2 text-xs text-zinc-400">
      <span>{label}</span>
      {current.length > 0 && (
        <div className="flex flex-wrap gap-1">
          <span className="text-zinc-500">시작 상태</span>
          {current.map((p) => (
            <span key={p.id} className="flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5 text-zinc-300" title={p.id}>
              <Art src={lookup(p.id)?.imageUrl} className="h-4 w-4 object-contain" />
              {lookup(p.id)?.name ?? p.id} {p.amount}
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {specs.map((spec, i) => {
          const [id, value] = parse(spec);
          return (
            <span key={`${spec}-${i}`} className="flex items-center gap-1 rounded-lg bg-white/10 py-1 pl-1 pr-2 text-zinc-100">
              <Art src={lookup(id)?.imageUrl} className="h-6 w-6 object-contain" />
              {lookup(id)?.name ?? id}
              <input
                key={value}
                className="w-12 rounded border border-white/10 bg-black/30 px-1 text-zinc-100"
                type="number"
                defaultValue={value}
                onBlur={(e) => { if (Number(e.target.value) !== value) onChange(specs.map((s, k) => (k === i ? `${id}:${Number(e.target.value)}` : s))); }}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
              />
              <button type="button" aria-label="빼기" className="text-zinc-500 hover:text-red-300" onClick={() => onChange(specs.filter((_, k) => k !== i))}>×</button>
            </span>
          );
        })}
      </div>
      <div className="flex gap-2">
        <input className={inputClass} list="lab-powers" value={draft} placeholder="파워 추가" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
        <input className="w-20 shrink-0 rounded-md border border-white/10 bg-black/30 px-2 py-1 text-sm text-zinc-100" type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} aria-label="수치" />
        <button type="button" className={`${buttonClass} shrink-0`} onClick={add}>추가</button>
      </div>
    </div>
  );
}

/** The setup as JSON, applied on blur; a parse error stays local. */
function SetupJson({ setup, onApply }: { setup: Setup; onApply: (next: Setup) => void }) {
  const text = JSON.stringify(setup, null, 2);
  return <SetupJsonInput key={text} initial={text} onApply={onApply} />;
}

function SetupJsonInput({ initial, onApply }: { initial: string; onApply: (next: Setup) => void }) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  return (
    <details className="text-xs text-zinc-400">
      <summary className="cursor-pointer">입력 JSON</summary>
      <textarea
        className={`${inputClass} mt-2 h-56 font-mono text-[11px]`}
        value={text}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text === initial) return;
          try {
            onApply(JSON.parse(text) as Setup);
            setError(null);
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        }}
      />
      {error && <p className="text-red-300">{error}</p>}
    </details>
  );
}

/** Ids a console command's first argument takes, as the game console spells them, with their names. */
function consoleIds(command: string, catalog: LabCatalog): { id: string; name: string }[] {
  switch (command) {
    case "card":
    case "remove_card": return catalog.cards;
    case "relic": return catalog.relics;
    case "potion": return catalog.potions;
    case "power": return catalog.powers.map((p) => ({ id: `${p.id}_POWER`, name: p.name }));
    default: return [];
  }
}

/**
 * The game's dev console (DevConsole), run by the engine: in 판 구성 a line joins the setup's `console` (run after
 * the rest of the setup, in order); in 플레이 it is a turn action. Commands and their arguments are the game's own.
 */
function ConsolePanel({ commands, catalog, disabled, lines, onRun, onRemove, onFocusChange }: {
  commands: ConsoleCommand[];
  catalog: LabCatalog;
  disabled: boolean;
  lines: ConsoleLine[];
  onRun: (line: string) => void;
  onRemove: (index: number) => void;
  onFocusChange: (open: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [head, ...rest] = text.trimStart().split(" ");
  const command = commands.find((c) => c.name === head.toLowerCase());
  // Whole-line suggestions: the commands, then the ids the typed command's first argument takes.
  const suggestions = command && rest.length > 0
    ? consoleIds(command.name, catalog).map((entry) => ({ value: `${command.name} ${command.name === "relic" && rest[0] === "remove" ? "remove " : ""}${entry.id}`, label: entry.name }))
    : commands.map((c) => ({ value: `${c.name} `, label: c.args }));
  const run = () => {
    const line = text.trim().replace(/\s+/g, " ");
    if (!line) return;
    onRun(line);
    setText("");
  };
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-white/10 bg-black/60 p-2 font-mono text-xs">
      {lines.map((line, i) => (
        <div key={`${line.cmd}-${i}`} className="flex items-baseline gap-2">
          <span className="text-amber-200">&gt; {line.cmd}</span>
          <span className={`min-w-0 flex-1 truncate ${line.error ? "text-red-300" : "text-zinc-500"}`} title={line.error ?? line.output}>{line.error ?? line.output}</span>
          <button type="button" aria-label={`${line.cmd} 빼기`} className="text-zinc-500 hover:text-red-300" onClick={() => onRemove(i)}>×</button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <span className="text-amber-300">&gt;</span>
        <input
          className="min-w-0 flex-1 bg-transparent text-zinc-100 outline-none placeholder:text-zinc-600 disabled:opacity-40"
          aria-label="콘솔"
          list="lab-console"
          value={text}
          disabled={disabled}
          spellCheck={false}
          autoCapitalize="off"
          placeholder={commands.map((c) => c.name).join(" · ")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") run(); }}
          onFocus={() => onFocusChange(true)}
          onBlur={() => onFocusChange(false)}
        />
      </div>
      {command && <p className="text-zinc-500">{command.name} {command.args} — {command.description}</p>}
      <datalist id="lab-console">{suggestions.map((s) => <option key={s.value} value={s.value} label={s.label} />)}</datalist>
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
