/**
 * Dig worlds (dev prototype): the small game the 3D world renders.
 * Pure state and rules, no DOM. Self-check: tsx scripts/dig-worlds.spec.ts
 */

export const CHARACTER_SLOTS = ["IRONCLAD", "SILENT", "DEFECT", "REGENT", "NECROBINDER", "FOOL"] as const;
export type CharacterSlot = (typeof CHARACTER_SLOTS)[number];

/** Site identity colors (.character-* in globals.css). */
export const SLOT_COLORS: Record<CharacterSlot, string> = {
  IRONCLAD: "#f87171",
  SILENT: "#34d399",
  DEFECT: "#22d3ee",
  REGENT: "#fb923c",
  NECROBINDER: "#f472b6",
  FOOL: "#fffa72",
};

export type RelicRarity = "Common" | "Uncommon" | "Rare";
export type DigRelic = { id: string; name: string; rarity: RelicRarity; pool: string; icon: string };

/** Hits that take a cell from untouched to fully dug. */
export const DIG_HITS = 2;

type DigCell = {
  /** Cannot be dug or entered (a ruin pillar, or the ground under the tent). */
  blocked: boolean;
  /** 0 untouched .. DIG_HITS fully dug. */
  hits: number;
  /** Buried relic id. Stays set after it is found so a world can keep drawing it. */
  relic: string | null;
  /** 0..3, picks a tile variant. */
  variant: number;
};

export type DigState = {
  width: number;
  height: number;
  cells: DigCell[];
  /** Relic ids in the order they were dug up. */
  found: string[];
  start: { x: number; y: number };
  /** The tent's square of cells, from its north-west one: a landmark just north of the start, its door toward it. Blocked, with no pillar and nothing buried. */
  tent: { x: number; y: number; size: number };
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** RelicFactory.RollRarity thresholds from the game code. */
export function rollRarity(roll: number): RelicRarity {
  if (roll < 0.5) return "Common";
  if (roll < 0.83) return "Uncommon";
  return "Rare";
}

/** Relics a dig can give this character: shared or own pool, and never the Shovel itself. */
export function buriedPool(relics: DigRelic[], slot: CharacterSlot): DigRelic[] {
  const own = slot.toLowerCase();
  return relics.filter((relic) => relic.id !== "SHOVEL" && (relic.pool === "shared" || relic.pool === own));
}

const RARITY_FALLBACK: Record<RelicRarity, RelicRarity[]> = {
  Common: ["Common", "Uncommon", "Rare"],
  Uncommon: ["Uncommon", "Common", "Rare"],
  Rare: ["Rare", "Uncommon", "Common"],
};

export function createDigState(opts: {
  seed: number;
  slot: CharacterSlot;
  relics: DigRelic[];
  width?: number;
  height?: number;
  buried?: number;
}): DigState {
  const { seed, slot, relics, width = 16, height = 16, buried = 30 } = opts;
  const random = mulberry32(seed);
  const start = { x: width >> 1, y: height >> 1 };
  // North of the start's 3x3, which stays free between them.
  const tent = { x: start.x - 1, y: start.y - 4, size: 3 };
  const cells: DigCell[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nearStart = Math.abs(x - start.x) <= 1 && Math.abs(y - start.y) <= 1;
      cells.push({
        blocked: !nearStart && random() < 0.08,
        hits: 0,
        relic: null,
        variant: Math.floor(random() * 4),
      });
    }
  }
  const byRarity: Record<RelicRarity, DigRelic[]> = { Common: [], Uncommon: [], Rare: [] };
  for (const relic of buriedPool(relics, slot)) byRarity[relic.rarity].push(relic);
  const free = cells
    .map((cell, index) => ({ cell, index }))
    .filter(({ cell, index }) => !cell.blocked && index !== start.y * width + start.x);
  // The tent takes its cells only now, and what the draws below bury under it moves elsewhere afterwards: around the
  // tent a seed gives the pillars and relics it gave before there was one.
  const pitched = new Set(cells.filter((_, index) => inTent({ tent }, index % width, Math.floor(index / width))));
  for (const cell of pitched) cell.blocked = true;
  const moved: string[] = [];
  for (let n = 0; n < buried && free.length > 0; n += 1) {
    const bucket = RARITY_FALLBACK[rollRarity(random())].map((rarity) => byRarity[rarity]).find((list) => list.length > 0);
    if (!bucket) break;
    const [relic] = bucket.splice(Math.floor(random() * bucket.length), 1);
    const [{ cell }] = free.splice(Math.floor(random() * free.length), 1);
    if (pitched.has(cell)) moved.push(relic.id);
    else cell.relic = relic.id;
  }
  const open = free.filter(({ cell }) => !pitched.has(cell));
  for (const id of moved.slice(0, open.length)) open.splice(Math.floor(random() * open.length), 1)[0].cell.relic = id;
  return { width, height, cells, found: [], start, tent };
}

/** True for a cell under the tent. */
export function inTent({ tent }: Pick<DigState, "tent">, x: number, y: number): boolean {
  return x >= tent.x && x < tent.x + tent.size && y >= tent.y && y < tent.y + tent.size;
}

export function cellAt(state: DigState, x: number, y: number): DigCell | null {
  if (x < 0 || y < 0 || x >= state.width || y >= state.height) return null;
  return state.cells[y * state.width + x];
}

/** True when the cell is fully dug and unblocked. */
export function isOpen(state: DigState, x: number, y: number): boolean {
  const cell = cellAt(state, x, y);
  return !!cell && !cell.blocked && cell.hits >= DIG_HITS;
}

/**
 * One shovel hit on a cell. Returns null when nothing can be dug there.
 * `relic` is set on the hit that finishes a cell holding one; it is added to `found` once.
 */
export function dig(state: DigState, x: number, y: number): { hits: number; done: boolean; relic: string | null } | null {
  const cell = cellAt(state, x, y);
  if (!cell || cell.blocked || cell.hits >= DIG_HITS) return null;
  cell.hits += 1;
  const done = cell.hits >= DIG_HITS;
  const relic = done ? cell.relic : null;
  if (relic) state.found.push(relic);
  return { hits: cell.hits, done, relic };
}

export function buriedCount(state: DigState): number {
  return state.cells.filter((cell) => cell.relic).length;
}
