/** The lab's URL state (setup and actions as JSON), read on the server so the first render matches. */

export type Setup = Record<string, unknown>;

export interface Action {
  do: "play" | "potion" | "endTurn" | "console";
  card?: string;
  potion?: string;
  /** A line of the game's dev console ("power POISON_POWER 5 1"). */
  cmd?: string;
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

export interface ConsoleLine { cmd: string; output?: string; error?: string }

/** A dev console command as the game describes it. */
export interface ConsoleCommand { name: string; args: string; description: string }

export interface Step {
  action?: Action;
  state: Snapshot;
  error?: string;
  /** End turn only: every enemy died before the player's next turn (몰살). */
  kill?: boolean;
  enemyActed?: boolean;
  /** End turn only: HP the player lost until the turn came back, and whether that was none (완막). */
  hpLost?: number;
  fullBlock?: boolean;
  /** A console action's answer. */
  output?: string;
  /** The opening step: what the setup's console lines answered. */
  console?: ConsoleLine[];
  prompts?: Prompt[];
}

/** 괜전's goal for a stage; the setup's `goal`, either when absent. */
export type Goal = "kill" | "block";

/** The 4번 example: Lantern's first-turn energy makes 4, and Accelerant+ then Outbreak+ kill the Decimillipede. */
export const DEFAULT_SETUP: Setup = {
  character: "SILENT",
  encounter: "DECIMILLIPEDE_ELITE",
  relics: ["RING_OF_THE_SNAKE", "LANTERN"],
  hand: ["ACCELERANT+", "OUTBREAK+", "NEUTRALIZE", "STRIKE_SILENT", "DEFEND_SILENT"],
  drawPile: [],
  goal: "kill",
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
