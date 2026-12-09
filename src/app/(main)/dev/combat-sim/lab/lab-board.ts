import type { CodexMonster, CodexPower } from "@/lib/codex-types";
import { ENGINE_VERSION } from "@/lib/combat-sim/game-engine";
import type { CombatSimInput } from "@/lib/combat-sim/types";
import { buildView } from "../combat-sim-dev-page";
import type { CombatSimViewOptions } from "../query-input";
import type { CombatSimView } from "../view-types";
import type { Setup, Step } from "./lab-query";

const BOARD_OPTIONS: CombatSimViewOptions = {
  t: 0,
  autoplay: false,
  frame: 540,
  badges: false,
  hpBars: true,
  intents: true,
  ui: "full",
  bgHeight: null,
  feetY: null,
  crop: null,
  layer: "all",
};

/** The engine's ids are the game's; site data folds variants (DECIMILLIPEDE_SEGMENT_FRONT) and drops _POWER / _MOVE. */
export function siteId(id: string, known: Set<string>): string {
  for (let key = id; key; key = key.includes("_") ? key.slice(0, key.lastIndexOf("_")) : "") {
    if (known.has(key)) return key;
  }
  return id;
}

const baseCard = (spec: string) => spec.replace(/\++$/, "").replace(/\*\d+$/, "");

/**
 * The shorts scene's board (background, Spine actors, bars, intents, hand, orb, piles) for what the engine played:
 * its monsters in its slots, and every card and power any step shows, so the client can draw each step.
 */
export async function buildLabBoard(setup: Setup, steps: Step[], monsters: CodexMonster[], powers: CodexPower[]): Promise<CombatSimView> {
  const opening = steps[0]?.state;
  const monsterIds = new Set(monsters.map((monster) => monster.id));
  const cards = new Set<string>();
  for (const pile of ["hand", "drawPile", "discardPile", "exhaustPile"]) {
    for (const spec of (setup[pile] as string[] | undefined) ?? []) cards.add(baseCard(spec));
  }
  for (const { state } of steps) {
    for (const spec of [...state.hand.map((card) => card.id), ...state.drawPile, ...state.discardPile, ...state.exhaustPile]) cards.add(baseCard(spec));
  }
  const listed = opening?.monsters.map((monster) => siteId(monster.id, monsterIds))
    ?? (setup.monsters as string[] | undefined)?.map((id) => siteId(id, monsterIds));
  const input: CombatSimInput = {
    version: ENGINE_VERSION,
    character: opening?.player.id ?? (setup.character as string | undefined) ?? "IRONCLAD",
    encounter: opening?.encounter ?? (setup.encounter as string | undefined),
    monsters: listed,
    hand: [...cards],
    ascension: typeof setup.ascension === "number" ? setup.ascension : 0,
    startPowers: false,
    speed: "instant",
  };
  const view = await buildView(input, { input, preset: null, options: BOARD_OPTIONS, errors: [] });
  // Listed monsters lose the encounter's slots in the catalog; the engine knows which slot each one took.
  opening?.monsters.forEach((monster, index) => {
    const slot = view.monsterSlots.find((entry) => entry.slotName === monster.slot);
    if (view.monsters[index] && slot) view.monsters[index].slotPosition = slot.sourcePosition;
  });
  // Every power, under the engine's id too (POISON_POWER), so any step's powers have an icon and a name.
  for (const power of powers) {
    for (const key of [power.id, `${power.id}_POWER`]) {
      view.powerIcons[key] ??= power.imageUrl;
      view.catalog.powers[key] ??= { id: key, name: power.name, description: power.description };
    }
  }
  return view;
}
