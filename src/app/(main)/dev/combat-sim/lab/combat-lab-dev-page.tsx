import {
  getCodexCards,
  getCodexCharacters,
  getCodexEncounters,
  getCodexMonsters,
  getCodexPotions,
  getCodexPowers,
  getCodexRelics,
} from "@/lib/codex-data";
import { CombatLabClient, type LabCatalog } from "./combat-lab-client";
import { readLabQuery } from "./lab-query";

/** Names and art for the lab's pickers; ids are the game's, so they go to the engine as they are. */
export default async function CombatLabDevPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const gameLocale = "kor" as const;
  const [characters, cards, relics, potions, monsters, encounters, powers] = await Promise.all([
    getCodexCharacters({ gameLocale }),
    getCodexCards({ gameLocale }),
    getCodexRelics({ gameLocale }),
    getCodexPotions({ gameLocale }),
    getCodexMonsters({ gameLocale }),
    getCodexEncounters({ gameLocale }),
    getCodexPowers({ gameLocale, includeDeprecated: true }),
  ]);
  const catalog: LabCatalog = {
    characters: characters.map(({ id, name }) => ({ id, name })),
    cards: cards.map(({ id, name, imageUrl, color }) => ({ id, name, imageUrl, group: color })),
    relics: relics.map(({ id, name, imageUrl }) => ({ id, name, imageUrl })),
    potions: potions.map(({ id, name, imageUrl }) => ({ id, name, imageUrl })),
    monsters: monsters.map(({ id, name, imageUrl }) => ({ id, name, imageUrl })),
    encounters: encounters
      .map(({ id, name, roomType, act }) => ({ id, name, imageUrl: null, group: `${act ?? "-"} · ${roomType}` }))
      .sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name, "ko")),
    powers: powers.map(({ id, name, imageUrl }) => ({ id, name, imageUrl })),
  };
  // Read on the server so the first render matches the client's.
  return <CombatLabClient catalog={catalog} initial={readLabQuery(searchParams)} />;
}
