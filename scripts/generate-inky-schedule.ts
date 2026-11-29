// Appends answer-pool cards missing from the 잉크투성이 daily schedule, in a seeded random order.
// Existing entries never move, so a past puzzle keeps its card after a patch adds cards.
// Usage: pnpm tsx scripts/generate-inky-schedule.ts

import fs from "node:fs/promises";
import path from "node:path";
import { getCodexCards } from "../src/lib/codex-data";
import { isBlankCardAnswer } from "../src/lib/blank-card";
import { seededShuffle } from "../src/lib/beta-art-quiz";

const FILE = path.join(process.cwd(), "data/vexing-puzzlebox/inky-schedule.json");

async function main() {
  const pool = (await getCodexCards({ gameLocale: "kor" })).filter(isBlankCardAnswer).map((card) => card.id).sort();
  const current: string[] = await fs.readFile(FILE, "utf-8")
    .then((raw) => (JSON.parse(raw) as { cards: string[] }).cards)
    .catch(() => []);
  const known = new Set(current);
  const added = seededShuffle(pool.filter((id) => !known.has(id)), 0x1a7c1e7 + current.length);
  const cards = [...current, ...added];
  await fs.writeFile(FILE, `${JSON.stringify({ $comment: "잉크투성이 daily answers by puzzle number - 1. Append only: scripts/generate-inky-schedule.ts.", cards }, null, 1)}\n`);
  console.log(`inky schedule: ${current.length} kept, ${added.length} added`);
}

void main();
