/** The lab's URL state (setup and actions as JSON), read on the server so the first render matches. */

export type Setup = Record<string, unknown>;

export interface Action {
  do: "play" | "potion" | "endTurn";
  card?: string;
  potion?: string;
  target?: number | string | null;
  choose?: string[];
}

export interface Power { id: string; amount: number }

export interface EngineIntent { type: string; damage?: number; repeat?: number }

/** One state as the game engine reports it (scripts/sts2-combat-harness Combat.Snapshot); ids are the game's. */
export interface Snapshot {
  encounter: string | null;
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
  monsters: {
    index: number;
    id: string;
    alive: boolean;
    hp: number;
    maxHp: number;
    block: number;
    powers: Power[];
    slot: string | null;
    move: string;
    intents: EngineIntent[];
    moves: string[];
  }[];
}

export interface Prompt { options: string[]; min: number; max: number; chosen: string[] }

export interface Step {
  action?: Action;
  state: Snapshot;
  error?: string;
  kill?: boolean;
  enemyActed?: boolean;
  prompts?: Prompt[];
}

export const DEFAULT_SETUP: Setup = {
  character: "SILENT",
  encounter: "DECIMILLIPEDE_ELITE",
  hand: ["ACCELERANT+", "OUTBREAK+", "NEUTRALIZE", "STRIKE_SILENT", "DEFEND_SILENT"],
  drawPile: [],
  energy: 4,
};

export function readLabQuery(params: Record<string, string | string[] | undefined>): { setup: Setup; actions: Action[] } {
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : null);
  try {
    return {
      setup: one("setup") ? (JSON.parse(one("setup")!) as Setup) : DEFAULT_SETUP,
      actions: one("actions") ? (JSON.parse(one("actions")!) as Action[]) : [],
    };
  } catch {
    return { setup: DEFAULT_SETUP, actions: [] };
  }
}
