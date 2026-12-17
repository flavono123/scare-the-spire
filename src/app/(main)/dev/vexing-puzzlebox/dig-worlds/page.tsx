import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { notFound } from "next/navigation";
import { CHARACTER_SLOTS, type CharacterSlot, type DigRelic, type RelicRarity } from "./core";
import type { SpineArt } from "./shared";

export const metadata = {
  title: "삽질 월드 — DEV",
  description: "개발 전용: 삽질 게임을 로우폴리 3D 월드로 돌려 보는 시뮬레이션",
  robots: { index: false, follow: false },
};

const RARITIES: Record<string, RelicRarity> = { "Common Relic": "Common", "Uncommon Relic": "Uncommon", "Rare Relic": "Rare" };

type RawRelic = { id: string; name: string; rarity: string; pool: string };
type RawCharacter = { id: string; name: string };
/** The merchant room's manifest lists each character's sharpest atlas with the combat skeleton it dresses. */
type MerchantManifest = { spine: { characters: Record<CharacterSlot, SpineArt> } };

async function readData<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(path.join(process.cwd(), "data/sts2", file), "utf8")) as T;
}

/**
 * The slot's character file as the source of a browser module. It is read here and never bundled, so a file
 * that is missing or does not parse costs only its own character, and saving one rebuilds nobody's page.
 * Node strips the types (22.13 or later); the file may import nothing but types.
 */
async function characterModule(slot: CharacterSlot): Promise<string> {
  const file = `${slot.toLowerCase()}.ts`;
  try {
    const source = await readFile(path.join(process.cwd(), "src/app/(main)/dev/vexing-puzzlebox/dig-worlds/characters", file), "utf8");
    const { stripTypeScriptTypes } = (await import("node:module")) as unknown as { stripTypeScriptTypes: (code: string) => string };
    return stripTypeScriptTypes(source);
  } catch (reason) {
    return `throw new Error(${JSON.stringify(`characters/${file}: ${reason instanceof Error ? reason.message : String(reason)}`)});`;
  }
}

export default async function DevDigWorldsPage({
  searchParams,
}: {
  searchParams: Promise<{ char?: string; seed?: string }>;
}) {
  // DEV_TOOLS_BUILD is inlined at build time, so production builds drop this branch.
  if (process.env.DEV_TOOLS_BUILD === "1") {
    const [{ default: DigWorldsDevPage }, eng, kor, characters, merchant, { char, seed }] = await Promise.all([
      import("./dig-worlds-dev-page"),
      readData<RawRelic[]>("eng/relics.json"),
      readData<RawRelic[]>("kor/relics.json"),
      readData<RawCharacter[]>("kor/characters.json"),
      readData<MerchantManifest>("blitz-merchant.json"),
      searchParams,
    ]);
    const korName = new Map(kor.map((relic) => [relic.id, relic.name]));
    const relics: DigRelic[] = eng.flatMap((relic) => {
      const rarity = RARITIES[relic.rarity];
      const icon = `/images/sts2/relics/${relic.id.toLowerCase()}.webp`;
      if (!rarity || !existsSync(path.join(process.cwd(), "public", icon))) return [];
      return [{ id: relic.id, name: korName.get(relic.id) ?? relic.name, rarity, pool: relic.pool, icon }];
    });
    const names = Object.fromEntries(characters.map((character) => [character.id, character.name])) as Record<CharacterSlot, string>;
    const slot = CHARACTER_SLOTS.find((id) => id === char) ?? "IRONCLAD";
    const { atlasUrl, binaryUrl, textureUrls } = merchant.spine.characters[slot];
    return (
      <DigWorldsDevPage relics={relics} names={names} slot={slot} seed={Number(seed) || 1} spine={{ atlasUrl, binaryUrl, textureUrls }} character={await characterModule(slot)} />
    );
  }
  notFound();
}
