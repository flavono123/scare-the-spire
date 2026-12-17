/** Engine-only self-check for /dev/vexing-puzzlebox/dig-worlds (no DOM): tsx scripts/dig-worlds.spec.ts */
import assert from "node:assert/strict";
import {
  buriedCount,
  buriedPool,
  cellAt,
  CHARACTER_SLOTS,
  createDigState,
  dig,
  DIG_HITS,
  inTent,
  isOpen,
  rollRarity,
  type DigRelic,
} from "../src/app/(main)/dev/vexing-puzzlebox/dig-worlds/core";

const relics: DigRelic[] = [];
for (const [rarity, count] of [["Common", 26], ["Uncommon", 32], ["Rare", 38]] as const) {
  for (let n = 0; n < count; n += 1) {
    const pool = n < count - 6 ? "shared" : CHARACTER_SLOTS[n - (count - 6)].toLowerCase();
    relics.push({ id: `${rarity}_${n}`.toUpperCase(), name: `${rarity} ${n}`, rarity, pool, icon: "" });
  }
}
relics.push({ id: "SHOVEL", name: "삽", rarity: "Rare", pool: "shared", icon: "" });

// Game thresholds: <0.5 Common, <0.83 Uncommon, else Rare.
assert.equal(rollRarity(0.49), "Common");
assert.equal(rollRarity(0.5), "Uncommon");
assert.equal(rollRarity(0.83), "Rare");

const pool = buriedPool(relics, "SILENT");
assert.ok(pool.every((relic) => relic.id !== "SHOVEL" && (relic.pool === "shared" || relic.pool === "silent")));

const a = createDigState({ seed: 7, slot: "SILENT", relics });
const b = createDigState({ seed: 7, slot: "SILENT", relics });
assert.deepEqual(a, b, "same seed, same world");
assert.equal(buriedCount(a), 30);
const buried = a.cells.filter((cell) => cell.relic).map((cell) => cell.relic);
assert.equal(new Set(buried).size, buried.length, "no relic is buried twice");
assert.ok(buried.every((id) => pool.some((relic) => relic.id === id)));
assert.ok(a.cells.every((cell) => !(cell.blocked && cell.relic)), "nothing under a pillar");
const start = cellAt(a, a.start.x, a.start.y)!;
assert.ok(!start.blocked && !start.relic);
assert.ok(!isOpen(a, a.start.x, a.start.y), "the start cell is not dug yet");

// The tent: 3x3 just north of the start's 3x3. Nothing is buried, dug or walked under it, and it is no pillar.
assert.deepEqual(a.tent, { x: a.start.x - 1, y: a.start.y - 4, size: 3 });
const under = a.cells.map((cell, at) => ({ cell, x: at % a.width, y: Math.floor(at / a.width) })).filter(({ x, y }) => inTent(a, x, y));
assert.equal(under.length, 9);
for (const { cell, x, y } of under) {
  assert.ok(cell.blocked && !cell.relic, "the tent's cells are blocked and empty");
  assert.equal(dig(a, x, y), null, "the ground under the tent cannot be dug");
  assert.ok(!isOpen(a, x, y));
}
assert.ok(!inTent(a, a.start.x, a.start.y) && !inTent(a, a.start.x, a.start.y - 1), "the tent stops short of the start's 3x3");
for (const dx of [-1, 0, 1]) assert.ok(!cellAt(a, a.start.x + dx, a.start.y - 1)!.blocked, "the row before the tent's door is free");
assert.ok(a.cells.some((cell, at) => cell.blocked && !inTent(a, at % a.width, Math.floor(at / a.width))), "pillars still stand elsewhere");

const state = createDigState({ seed: 3, slot: "IRONCLAD", relics });
const index = state.cells.findIndex((cell) => cell.relic);
const [x, y] = [index % state.width, Math.floor(index / state.width)];
assert.deepEqual(dig(state, x, y), { hits: 1, done: false, relic: null });
assert.deepEqual(dig(state, x, y), { hits: DIG_HITS, done: true, relic: state.cells[index].relic });
assert.equal(dig(state, x, y), null, "a finished cell cannot be dug again");
assert.deepEqual(state.found, [state.cells[index].relic]);
assert.ok(isOpen(state, x, y));
const blocked = state.cells.findIndex((cell) => cell.blocked);
assert.equal(dig(state, blocked % state.width, Math.floor(blocked / state.width)), null);
assert.equal(dig(state, -1, 0), null);

console.log("dig-worlds core ok");
