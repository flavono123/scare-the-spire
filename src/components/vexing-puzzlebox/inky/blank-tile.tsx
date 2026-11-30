"use client";

import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { CardTile } from "@/components/codex/card-tile";
import { HINT_KEYS, hintValue, type HintKey } from "@/lib/blank-card";
import type { CodexCard } from "@/lib/codex-types";

// Near-black grayscale: darker than any game frame (curse frames sit at v=0.55), so a ghost never reads as a real value.
export const GHOST_FILTER = "grayscale(1) brightness(0.3)";
export const GHOST_TEXT = "#5b5b5b";
export const GHOST_STROKE = "#151515";
export const HIDDEN_RUN = { color: "transparent", textShadow: "none" } as const;
const ROTATE_MS = 700;
export const DEFAULT_SPEED = 4;

const VALUE_ORDER: Record<HintKey, string[]> = {
  cost: ["0", "1", "2", "3", "4", "5", "6", "9", "12", "X", ""],
  color: ["ironclad", "silent", "defect", "necrobinder", "regent", "fool", "colorless", "curse", "token"],
  rarity: ["기본", "일반", "고급", "희귀", "토큰", "상태이상", "저주"],
  type: ["공격", "스킬", "파워", "상태이상", "저주"],
};
const ROTATE_OFFSET: Record<HintKey, number> = { cost: 0, color: 3, rarity: 5, type: 1 };

/** Each hint's values the pool has, in the order the blank card cycles them. */
export function hintRotation(cards: CodexCard[]): Record<HintKey, string[]> {
  const present = (key: HintKey) => new Set(cards.map((card) => hintValue(card, key)));
  return Object.fromEntries(
    HINT_KEYS.map((key) => [key, VALUE_ORDER[key].filter((value) => present(key).has(value))]),
  ) as Record<HintKey, string[]>;
}

/** The blank card's clock: one step every ROTATE_MS / speed while `running`. */
export function useRotationTick(running: boolean, speed: number = DEFAULT_SPEED): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), ROTATE_MS / speed);
    return () => window.clearInterval(timer);
  }, [running, speed]);
  return tick;
}

/**
 * The blotted card: no name or art, and every hint not yet opened (cost, character, rarity,
 * type) cycling through the pool's values in ghost tones, so the frame gives nothing away.
 */
export function InkyBlankTile({
  cards,
  answer,
  hints,
  tick,
  width,
  descriptionMask,
}: {
  cards: CodexCard[];
  answer: CodexCard;
  /** Opened hints: their real values stop the cycle. */
  hints: Partial<Record<HintKey, string>>;
  tick: number;
  width: number;
  descriptionMask: ComponentProps<typeof CardTile>["descriptionMask"];
}) {
  const rotation = useMemo(() => hintRotation(cards), [cards]);
  const labels = useMemo(() => ({
    type: new Map(cards.map((card) => [card.type as string, card.typeLabel])),
    rarity: new Map(cards.map((card) => [card.rarity as string, card.rarityLabel])),
  }), [cards]);
  const valueOf = (key: HintKey) => hints[key] ?? rotation[key][(tick + ROTATE_OFFSET[key]) % rotation[key].length];
  const color = valueOf("color") as CodexCard["color"];
  const type = valueOf("type") as CodexCard["type"];
  const rarity = valueOf("rarity") as CodexCard["rarity"];
  const cost = valueOf("cost");
  const costKnown = hints.cost !== undefined;
  const blank: CodexCard = {
    ...answer,
    // A neutral id keeps card-specific overlays (Infection) off the blank card.
    id: "BLANK_CARD",
    name: "",
    nameEn: "",
    type,
    typeLabel: labels.type.get(type) ?? type,
    color,
    visualColor: color,
    rarity,
    rarityLabel: labels.rarity.get(rarity) ?? rarity,
    cost: costKnown && cost === "" ? -1 : 0,
    isXCost: false,
    starCost: costKnown ? answer.starCost : null,
    isXStarCost: costKnown ? answer.isXStarCost : false,
    imageUrl: null,
    betaImageUrl: null,
    upgrade: null,
    specialUpgrade: undefined,
    madScienceVariant: undefined,
  };
  const costContent = costKnown && cost === "" ? undefined : (
    <span
      style={costKnown
        ? (hints.color === undefined ? { WebkitTextStrokeColor: GHOST_STROKE } : undefined)
        : { color: GHOST_TEXT, WebkitTextStrokeColor: GHOST_STROKE }}
    >
      {cost}
    </span>
  );
  return (
    <CardTile
      card={blank}
      showUpgrade={false}
      showBeta={false}
      width={width}
      interactive={false}
      titleContent=""
      artContent={<div className="h-full w-full bg-[#09090b]" />}
      costContent={costContent}
      descriptionMask={descriptionMask}
      layerFilterSuffix={{
        character: hints.color === undefined ? GHOST_FILTER : undefined,
        rarity: hints.rarity === undefined ? GHOST_FILTER : undefined,
      }}
    />
  );
}
