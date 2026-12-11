import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { notFound } from "next/navigation";
import { CHARACTER_SLOTS, type CharacterSlot, type DigRelic, type RelicRarity } from "./core";

export const metadata = {
  title: "삽질 월드 — DEV",
  description: "개발 전용: 같은 삽질 게임을 여러 월드 차원(2D 도트, 쿼터뷰, 저해상도 3D, 측면)으로 돌려 보는 시뮬레이션",
  robots: { index: false, follow: false },
};

const RARITIES: Record<string, RelicRarity> = { "Common Relic": "Common", "Uncommon Relic": "Uncommon", "Rare Relic": "Rare" };

type RawRelic = { id: string; name: string; rarity: string; pool: string };
type RawCharacter = { id: string; name: string };

async function readData<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(path.join(process.cwd(), "data/sts2", file), "utf8")) as T;
}

export default async function DevDigWorldsPage({
  searchParams,
}: {
  searchParams: Promise<{ world?: string; char?: string; seed?: string }>;
}) {
  // DEV_TOOLS_BUILD is inlined at build time, so production builds drop this branch.
  if (process.env.DEV_TOOLS_BUILD === "1") {
    const [{ default: DigWorldsDevPage }, eng, kor, characters, { world, char, seed }] = await Promise.all([
      import("./dig-worlds-dev-page"),
      readData<RawRelic[]>("eng/relics.json"),
      readData<RawRelic[]>("kor/relics.json"),
      readData<RawCharacter[]>("kor/characters.json"),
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
    return <DigWorldsDevPage relics={relics} names={names} world={world ?? "topdown"} slot={slot} seed={Number(seed) || 1} />;
  }
  notFound();
}
