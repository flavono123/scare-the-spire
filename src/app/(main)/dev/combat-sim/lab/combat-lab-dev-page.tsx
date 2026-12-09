import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  getCodexCards,
  getCodexCharacters,
  getCodexEncounters,
  getCodexMonsters,
  getCodexPotions,
  getCodexPowers,
  getCodexRelics,
} from "@/lib/codex-data";
import { callGameEngine, ENGINE_VERSION } from "@/lib/combat-sim/game-engine";
import type { CombatSimView } from "../view-types";
import { CombatLabClient, type LabCatalog } from "./combat-lab-client";
import { buildLabBoard } from "./lab-board";
import { readLabQuery, type ConsoleCommand, type Step } from "./lab-query";

/**
 * The URL (setup and actions) is the lab's whole state: the server replays it in the game engine and builds the
 * board for what the engine reports, so every change is one navigation and the board never draws a guess.
 */
export default async function CombatLabDevPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const gameLocale = "kor" as const;
  const { setup, actions } = readLabQuery(searchParams);
  const [characters, cards, relics, potions, monsters, encounters, powers, orbs, reply, commandReply] = await Promise.all([
    getCodexCharacters({ gameLocale }),
    getCodexCards({ gameLocale }),
    getCodexRelics({ gameLocale }),
    getCodexPotions({ gameLocale }),
    getCodexMonsters({ gameLocale }),
    getCodexEncounters({ gameLocale }),
    getCodexPowers({ gameLocale, includeDeprecated: true }),
    readFile(path.join(process.cwd(), "data/sts2/kor/orbs.json"), "utf8").then((text) => JSON.parse(text) as { id: string; name: string }[]),
    callGameEngine({ op: "run", setup, actions }).catch((error: unknown) => ({ ok: false, error: error instanceof Error ? error.message : String(error) })),
    callGameEngine({ op: "commands" }).catch(() => ({ ok: false })),
  ]);
  const steps = ((reply as { steps?: Step[] }).steps ?? []);
  const engineError = reply.ok ? null : String((reply as { error?: unknown }).error ?? "engine error");

  let board: CombatSimView | null = null;
  let boardError: string | null = null;
  try {
    board = await buildLabBoard(setup, steps, monsters, powers);
  } catch (error) {
    boardError = error instanceof Error ? error.message : String(error);
  }

  const catalog: LabCatalog = {
    characters: characters.map(({ id, name }) => ({ id, name })),
    cards: cards.map(({ id, name, imageUrl, color }) => ({ id, name, imageUrl, group: color })),
    relics: relics.map(({ id, name, imageUrl }) => ({ id, name, imageUrl })),
    potions: potions.map(({ id, name, imageUrl }) => ({ id, name, imageUrl })),
    monsters: monsters.map(({ id, name, imageUrl, moves }) => ({ id, name, imageUrl, moves: moves.map((move) => ({ id: move.id, name: move.name ?? move.id })) })),
    encounters: encounters
      .map(({ id, name, roomType, act }) => ({ id, name, imageUrl: null, group: `${act ?? "-"} · ${roomType}` }))
      .sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name, "ko")),
    powers: powers.map(({ id, name, imageUrl }) => ({ id, name, imageUrl })),
    orbs: orbs.map(({ id, name }) => ({ id, name })),
    commands: (commandReply as { commands?: ConsoleCommand[] }).commands ?? [],
  };
  return (
    <CombatLabClient
      catalog={catalog}
      version={ENGINE_VERSION}
      setup={setup}
      actions={actions}
      steps={steps}
      engineError={engineError}
      board={board}
      boardError={boardError}
    />
  );
}
