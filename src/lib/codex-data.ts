import fs from "fs/promises";
import path from "path";
import { readJsonFile } from "./read-json-file";
import { bakeDescription, withLibraryCalculatedVars } from "./codex-bake";
import { EVENT_CHARACTER_QUOTE_PLACEHOLDER_NAMES } from "./event-character-quotes";
import {
  gameNullableText,
  gameText,
  readGameLocalizationTable,
  type GameLocalizationTable,
} from "./game-localization";
import { isMultiplayerOnlyCardId } from "./card-multiplayer-catalog";
import { getRelicArtVariants } from "./relic-art-variants-catalog";
import {
  getGameplayCardRarityLabels,
  getGameplayCardTypeLabels,
} from "./codex-game-ui";
import { getForcedBestiaryAct, hasPlaceholderBestiaryArt } from "./bestiary-monster-policy";
import { DEFAULT_GAME_LOCALE_BY_SERVICE, type GameLocale } from "./i18n";
import { withoutNameCounterPlaceholders } from "./game-name-placeholders";
import { FUTURE_OF_POTIONS_CHOICES, FUTURE_OF_POTIONS_EVENT_ID } from "./codex-references";
import {
  BLITZ_ENTRY_TYPES,
  CHARACTERS as BLITZ_PRISMATIC_CHARACTERS,
  RARE_ENTRIES as BLITZ_RARE_ENTRIES,
  SHOP_ENCHANTMENTS as BLITZ_SHOP_ENCHANTMENTS,
  isCursed as isCursedBlitzEntry,
} from "./node-sim/blitz-merchant";
import { formatLoc } from "./node-sim/loc-format";
import { blitzEntryCategories, dominionCategory } from "./blitz-dread-service-categories";
import { blitzEntryRelated, dominionRelated } from "./blitz-dread-relations";
import {
  CodexCard,
  CodexKeyword,
  CodexModifier,
  CodexAscension,
  CodexAscensionGameModeLabels,
  CodexBlitzEntry,
  CodexDominion,
  CodexPet,
  PetAction,
  PetLookPart,
  CodexCharacter,
  CodexRelic,
  CodexPotion,
  CodexPower,
  CodexEnchantment,
  CodexAffliction,
  CodexEvent,
  CodexEpoch,
  CodexAncient,
  AncientSceneAsset,
  AncientDialogueLine,
  CodexMonster,
  CodexEncounter,
  EventOption,
  EventPage,
  EventAct,
  EpochAffiliation,
  EpochUnlockCondition,
  EpochUnlockReward,
  CardColor,
  CardTypeKo,
  CardRarityKo,
  RelicRarityKo,
  RelicPool,
  RelicIconVariant,
  PotionRarityKo,
  PotionPool,
  PowerType,
  PowerStackType,
  MonsterActionType,
  MonsterType,
  MonsterMove,
  MonsterMoveGraph,
  MonsterMoveCardApplication,
  MonsterMovePowerApplication,
  MonsterMovePowerTarget,
  MonsterSpineAsset,
  MonsterSpineEffectAsset,
  DamageValue,
  EncounterRoomType,
  EncounterMonsterRef,
  EncounterComposition,
  EncounterSceneAsset,
  CHARACTER_ORDER,
  GOOD_RUN_MODIFIER_IDS,
  BAD_RUN_MODIFIER_IDS,
  CHARACTER_CARDS_MODIFIER_IMAGE_URL,
  ASCENSION_TOKEN_IMAGE_URL,
  LocalizedFuturePotionOption,
} from "./codex-types";
import { groupAncientDialogueLines } from "./ancient-dialogue";
import gameTips from "../../data/sts2/game-tips.json";
import type { GoldTip } from "./codex-types";
import { cardServiceTags } from "./card-service-tags";
import {
  getMadSciencePreviewCard,
  getTinkerRiderDescriptionKey,
  getTinkerRiderChoiceKey,
  MAD_SCIENCE_CARD_ID,
  MAD_SCIENCE_DEFAULT_IMAGE_URL,
  MAD_SCIENCE_DEFAULT_RIDER,
  MAD_SCIENCE_DEFAULT_TYPE,
  TINKER_CARD_TYPES,
  TINKER_CARD_TYPE_TO_KO,
  TINKER_RIDER_CHOICE_LABELS,
  TINKER_RIDER_CHOICE_LABELS_EN,
  TINKER_RIDER_IDS_BY_TYPE,
  TINKER_TIME_TITLE_FALLBACK_EN,
  TINKER_TIME_TITLE_FALLBACK_KO,
  TINKER_TIME_TITLE_KEY,
} from "./tinker-time";
// Version reconstruction functions are in entity-versioning.ts (client-safe, no fs)

const DATA_DIR = path.join(process.cwd(), "data/sts2");
const DEFAULT_CODEX_GAME_LOCALE = DEFAULT_GAME_LOCALE_BY_SERVICE.ko;

type PublicImageFileIndex = Record<string, string[]>;

let publicImageFileIndexPromise: Promise<PublicImageFileIndex> | null = null;

async function readPublicImageFileIndex(): Promise<PublicImageFileIndex> {
  publicImageFileIndexPromise ??= fs
    .readFile(path.join(DATA_DIR, "public-image-files.json"), "utf-8")
    .then((raw) => JSON.parse(raw) as PublicImageFileIndex)
    .catch(() => ({}));
  return publicImageFileIndexPromise;
}

// Raw STS2 JSON card shape (snake_case from API)
interface RawCard {
  id: string;
  name: string;
  description: string;
  description_raw: string;
  vars: Record<string, number> | null;
  cost: number;
  is_x_cost: boolean | null;
  is_x_star_cost: boolean | null;
  star_cost: number | null;
  type: string;
  rarity: string;
  color: string;
  damage: number | null;
  block: number | null;
  hit_count: number | null;
  powers_applied: { power: string; amount: number }[] | null;
  keywords: string[] | null;
  tags: string[] | null;
  upgrade: Record<string, string | number> | null;
  max_upgrade_level?: number | null;
  image_url: string | null;
  beta_image_url: string | null;
  introducedInPatch?: string;
  deprecated?: boolean;
  deprecatedInPatch?: string;
}

const CARD_VAR_FALLBACKS: Record<string, Record<string, number>> = {
  BORROWED_TIME: { ExtraCost: 1 },
  DOMINATE: { VulnerablePower: 1 },
};

const CARD_UPGRADE_FALLBACKS: Record<string, Record<string, string | number>> = {
  DOMINATE: { vulnerablepower: "+1" },
};

const CARD_SPECIAL_UPGRADES: Record<string, NonNullable<CodexCard["specialUpgrade"]>> = {
  // Wither uses FakeUpgradeLevel in-game: 0 -> wither1, 1 -> wither2, 2+ -> wither3; damage rises by 3 each level.
  WITHER: {
    upgrade: { damage: "+3" },
    maxLevel: 99,
    imageUrls: [
      "/images/sts2/cards/wither1.webp",
      "/images/sts2/cards/wither2.webp",
      "/images/sts2/cards/wither3.webp",
    ],
  },
  // DingyDagger.OnUpgrade adds 3 + CurrentUpgradeLevel damage (7, 11, 16, 22...);
  // its title and portrait switch at upgrade 3 (fine) and 6 (pristine).
  DINGY_DAGGER: {
    upgrade: { damage: "+3" },
    upgradeRamp: 1,
    maxLevel: 99,
    imageUrls: [
      "/images/sts2/cards/dingy_dagger.webp",
      "/images/sts2/cards/dingy_dagger.webp",
      "/images/sts2/cards/dingy_dagger.webp",
      "/images/sts2/cards/fine_dagger.webp",
      "/images/sts2/cards/fine_dagger.webp",
      "/images/sts2/cards/fine_dagger.webp",
      "/images/sts2/cards/pristine_dagger.webp",
    ],
  },
};

const STAGED_CARD_TITLES: Record<string, { minLevel: number; stage: string }[]> = {
  DINGY_DAGGER: [
    { minLevel: 0, stage: "dingy" },
    { minLevel: 3, stage: "fine" },
    { minLevel: 6, stage: "pristine" },
  ],
};

function cardSpecialUpgrade(
  id: string,
  gameCards: GameLocalizationTable,
): CodexCard["specialUpgrade"] {
  const special = CARD_SPECIAL_UPGRADES[id];
  const stages = STAGED_CARD_TITLES[id];
  if (!special || !stages) return special;
  return {
    ...special,
    titles: stages.flatMap(({ minLevel, stage }) => {
      const name = gameCards[`${id}.title.${stage}`];
      return name ? [{ minLevel, name }] : [];
    }),
  };
}

function withCardVarFallbacks(id: string, vars: RawCard["vars"]): Record<string, number> {
  return { ...(CARD_VAR_FALLBACKS[id] ?? {}), ...(vars ?? {}) };
}

function withCardUpgradeFallbacks(
  id: string,
  upgrade: RawCard["upgrade"],
): RawCard["upgrade"] {
  const fallbacks = CARD_UPGRADE_FALLBACKS[id];
  if (!fallbacks) return upgrade;
  return { ...fallbacks, ...(upgrade ?? {}) };
}

interface RawCharacter {
  id: string;
  name: string;
  description: string;
  starting_hp: number;
  starting_gold: number;
  max_energy: number;
  orb_slots: number | null;
  starting_deck: string[];
  starting_relics: string[];
  unlocks_after: string | null;
  gender: string | null;
  color: string;
  dialogue_color: string | null;
  quotes: RawCharacterQuotes;
  dialogues: RawCharacterAncientInteraction[];
  image_url: string;
}

interface RawCharacterQuotes {
  event_death_prevention: string;
  gold_monologue: string;
  aroma_principle: string;
  banter_alive: string;
  banter_dead: string;
  unlock_text?: string | null;
  cards_modifier_title: string;
  cards_modifier_description: string;
}

interface RawCharacterAncientInteraction {
  ancient: string;
  ancient_name: string;
  lines: RawCharacterAncientDialogueLine[];
}

interface RawCharacterAncientDialogueLine {
  order: number;
  speaker: "ancient" | "char";
  text: string;
}

interface RawKeyword {
  id: string;
  name: string;
  description: string;
}

interface RawModifier {
  id: string;
  name: string;
  description: string;
}

interface RawAscension {
  id: string;
  level: number;
  name: string;
  description: string;
}

interface MonsterPhobiaModeAsset {
  id: string;
  imageUrl: string;
  partImageUrls?: Record<string, string>;
  scene?: CodexMonster["phobiaModeScene"];
  partScenes?: CodexMonster["phobiaModePartScenes"];
}

function spireCodexImageToLocal(url: string | null): string | null {
  if (!url) return null;
  // /static/images/cards/abrasive.png -> /images/sts2/cards/abrasive.webp
  // /static/images/cards/beta/abrasive.png -> /images/sts2/cards-beta/abrasive.webp
  const match = url.match(/\/static\/images\/(.+)/);
  if (!match) return null;
  const relativePath = match[1];
  // Map cards/beta/ subdirectory to cards-beta/
  const mapped = relativePath.replace(/^cards\/beta\//, "cards-beta/");
  // Convert .png extension to .webp
  return `/images/sts2/${mapped.replace(/\.png$/, ".webp")}`;
}

function cardHasCodexImage(card: RawCard): boolean {
  return Boolean(card.image_url || card.beta_image_url || card.id === MAD_SCIENCE_CARD_ID);
}

function codexCardImageUrl(card: RawCard): string | null {
  return spireCodexImageToLocal(card.image_url) ??
    (card.id === MAD_SCIENCE_CARD_ID ? MAD_SCIENCE_DEFAULT_IMAGE_URL : null);
}

const CARD_VISUAL_COLOR_OVERRIDES: Record<string, CardColor> = {
  CALTROPS: "silent",
  CLASH: "ironclad",
  DISTRACTION: "silent",
  DUAL_WIELD: "ironclad",
  ENTRENCH: "ironclad",
  HELLO_WORLD: "defect",
  OUTMANEUVER: "silent",
  REBOUND: "defect",
  RIP_AND_TEAR: "defect",
  STACK: "defect",
};

function getCardVisualColor(card: RawCard): CardColor | undefined {
  return CARD_VISUAL_COLOR_OVERRIDES[card.id];
}

function powerNameToId(powerName: string): string {
  return powerName
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
}

function getAppliedPowerIds(card: RawCard): string[] {
  const powerIds = (card.powers_applied ?? []).map((power) => powerNameToId(power.power));
  return [...new Set(powerIds)];
}

async function scanImageFilenames(relativeDir: string): Promise<Set<string>> {
  const index = await readPublicImageFileIndex();
  return new Set((index[relativeDir] ?? []).filter((file) => file.endsWith(".webp")));
}

async function scanImageSlugs(relativeDir: string): Promise<Set<string>> {
  const files = await scanImageFilenames(relativeDir);
  return new Set(Array.from(files, (file) => file.replace(/\.webp$/, "")));
}

function imageFilenameFromStaticUrl(url: string | null): string | null {
  if (!url) return null;
  const match = url.match(/\/([^/]+)\.png$/);
  return match ? `${match[1]}.webp` : null;
}

function betaFileNameFromOfficialFile(file: string | null): string | null {
  if (!file) return null;
  const match = file.match(/^(.+)\.webp$/);
  return match ? `${match[1]}_beta.webp` : null;
}

function betaImageUrlForFile(
  relativeDir: string,
  filenames: Set<string>,
  file: string | null,
  opts?: { exact?: boolean },
): string | null {
  if (!file) return null;
  if (opts?.exact !== false && filenames.has(file)) return `/images/sts2/${relativeDir}/${file}`;

  const namedBetaFile = betaFileNameFromOfficialFile(file);
  if (namedBetaFile && filenames.has(namedBetaFile)) {
    return `/images/sts2/${relativeDir}/${namedBetaFile}`;
  }

  return null;
}

function buildKeywordLabels(
  korKeywords: GameLocalizationTable,
  gameKeywords: GameLocalizationTable,
): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const [key, koLabel] of Object.entries(korKeywords)) {
    if (!key.endsWith(".title")) continue;
    labels[koLabel] = gameKeywords[key] ?? koLabel;
  }
  return labels;
}

function buildCanonicalCardKeywordLabels(
  korKeywords: GameLocalizationTable,
  engKeywords: GameLocalizationTable,
): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const [key, englishLabel] of Object.entries(engKeywords)) {
    if (!key.endsWith(".title")) continue;
    const koreanLabel = korKeywords[key];
    if (koreanLabel) labels[englishLabel] = koreanLabel;
  }
  return labels;
}

const CODEX_KEYWORD_ORDER = [
  "ETERNAL",
  "ETHEREAL",
  "EXHAUST",
  "INNATE",
  "RETAIN",
  "SLY",
  "UNPLAYABLE",
  "REPLAY",
  "TAROT",
  "WAH_MELODY",
  "CHO_MELODY",
  "KI_MELODY",
  "ARROW",
  "FORGE",
  "SUMMON_STATIC",
  "CHANNELING",
  "EVOKE",
  "FATAL",
  "STUN",
  "TRANSFORM",
  "BLOCK",
  "ENERGY",
  "COOK",
] as const;

/**
 * Compendium keywords are the tips a gold word of some game text names (or a card prints):
 * scripts/generate-game-tips.py. UI-part tips (top bar Deck, piles, map rooms) are not keywords.
 */
const GAME_TIP_KEYWORDS = new Set<string>(gameTips.keywords);
const ORB_KEYWORD_IDS = ["LIGHTNING_ORB", "FROST_ORB", "DARK_ORB", "PLASMA_ORB", "GLASS_ORB"];

// The arrow tip ends in a count slot only combat fills.
function fillStaticHoverSlots(text: string): string {
  return text.replace(/\{ShowArrowCount:[^|]*\|\}/g, "");
}

function keywordSortOrder(id: string): number {
  const index = CODEX_KEYWORD_ORDER.indexOf(id as (typeof CODEX_KEYWORD_ORDER)[number]);
  return index >= 0 ? index : CODEX_KEYWORD_ORDER.length;
}

function mapCardKeyword(
  kor: RawKeyword,
  eng: RawKeyword,
  gameKeywords: GameLocalizationTable,
  engKeywords: GameLocalizationTable,
  gameLocale: GameLocale,
): CodexKeyword | null {
  const description = gameText(
    gameKeywords,
    `${kor.id}.description`,
    gameLocale === "kor" ? kor.description : gameText(engKeywords, `${kor.id}.description`, eng.description),
  );
  const descriptionEn = gameText(engKeywords, `${eng.id}.description`, eng.description);
  if (!description && !descriptionEn) return null;

  return {
    id: kor.id,
    name: gameText(
      gameKeywords,
      `${kor.id}.title`,
      gameTitleFallback(kor.name, eng.name, gameLocale),
    ),
    nameEn: gameText(engKeywords, `${eng.id}.title`, eng.name),
    description,
    descriptionEn,
    descriptionRaw: description,
    descriptionRawEn: descriptionEn,
    source: "cardKeyword",
    sourceId: kor.id,
    imageUrl: null,
    sortOrder: keywordSortOrder(kor.id),
  };
}

// Orb glossary lives in its own game table; orbs sort after the other keywords.
async function getOrbKeywords(gameLocale: GameLocale): Promise<CodexKeyword[]> {
  const [orbs, engOrbs] = await Promise.all([
    readGameLocalizationTable(gameLocale, "orbs"),
    readGameLocalizationTable("eng", "orbs"),
  ]);
  return ORB_KEYWORD_IDS.filter((id) => GAME_TIP_KEYWORDS.has(id)).map((id, index) => {
    const description = gameText(orbs, `${id}.description`, "");
    const descriptionEn = gameText(engOrbs, `${id}.description`, description);
    return {
      id,
      name: gameText(orbs, `${id}.title`, id),
      nameEn: gameText(engOrbs, `${id}.title`, id),
      description,
      descriptionEn,
      descriptionRaw: description,
      descriptionRawEn: descriptionEn,
      source: "orb",
      sourceId: id,
      imageUrl: null,
      sortOrder: CODEX_KEYWORD_ORDER.length + index,
    };
  });
}

export interface CodexIntent {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  imageUrl: string;
}

// Intent tips carry runtime slots (damage, hit count, card count) that have no value outside combat.
function fillIntentSlots(text: string): string {
  return text
    .replace(/\{IsMultiplayer:[^|]*\|([^}]*)\}/g, "$1")
    .replace(/\{Repeat:[^|]*\|(?:[^{}]|\{\})*\}/g, "")
    .replace(/\{(Damage|CardCount)\}/g, "X");
}

const INTENT_IDS = [
  "ATTACK", "DEFEND", "BUFF", "DEBUFF", "DEBUFF_STRONG", "CARD_DEBUFF", "STATUS",
  "SUMMON", "HEAL", "STUN", "SLEEP", "ESCAPE", "DEATH_BLOW", "UNKNOWN",
] as const;

export async function getCodexIntents(opts?: { gameLocale?: GameLocale }): Promise<CodexIntent[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [intents, engIntents] = await Promise.all([
    readGameLocalizationTable(gameLocale, "intents"),
    readGameLocalizationTable("eng", "intents"),
  ]);
  return INTENT_IDS.map((id) => {
    const description = fillIntentSlots(gameText(intents, `${id}.description`, ""));
    // The game names the status-card icon status_card and the hidden icon unknown.
    const icon = id === "STATUS" ? "status_card" : id === "DEBUFF_STRONG" ? "debuff" : id.toLowerCase();
    return {
      id,
      name: gameText(intents, `${id}.title`, id),
      nameEn: gameText(engIntents, `${id}.title`, id),
      description,
      descriptionEn: fillIntentSlots(gameText(engIntents, `${id}.description`, description)),
      imageUrl: `/images/sts2/intents/${icon}.png`,
    };
  });
}

function mapStaticHoverKeyword(
  id: string,
  sourceId: string,
  gameStaticHoverTips: GameLocalizationTable,
  engStaticHoverTips: GameLocalizationTable,
  gameLocale: GameLocale,
): CodexKeyword {
  const titleKey = `${sourceId}.title`;
  const descriptionKey = `${sourceId}.description`;
  const korTitleFallback = gameText(gameStaticHoverTips, titleKey, id);
  const engTitle = gameText(engStaticHoverTips, titleKey, id);
  const korDescriptionFallback = gameText(gameStaticHoverTips, descriptionKey, "");
  const engDescription = gameText(engStaticHoverTips, descriptionKey, korDescriptionFallback);

  const keyword: CodexKeyword = {
    id,
    name: gameText(
      gameStaticHoverTips,
      titleKey,
      gameTitleFallback(korTitleFallback, engTitle, gameLocale),
    ),
    nameEn: engTitle,
    description: gameText(
      gameStaticHoverTips,
      descriptionKey,
      gameLocale === "kor" ? korDescriptionFallback : engDescription,
    ),
    descriptionEn: engDescription,
    descriptionRaw: gameText(
      gameStaticHoverTips,
      descriptionKey,
      gameLocale === "kor" ? korDescriptionFallback : engDescription,
    ),
    descriptionRawEn: engDescription,
    source: "staticHoverTip",
    sourceId,
    imageUrl: null,
    sortOrder: keywordSortOrder(id),
  };
  return {
    ...keyword,
    description: fillStaticHoverSlots(keyword.description),
    descriptionEn: fillStaticHoverSlots(keyword.descriptionEn),
    descriptionRaw: fillStaticHoverSlots(keyword.descriptionRaw),
    descriptionRawEn: fillStaticHoverSlots(keyword.descriptionRawEn),
  };
}

function gameTitleFallback(korFallback: string, engFallback: string, gameLocale: GameLocale): string {
  return gameLocale === "kor" ? korFallback : engFallback;
}

function gameTitleText(
  table: GameLocalizationTable,
  key: string,
  korFallback: string,
  engFallback: string,
  gameLocale: GameLocale,
): string {
  return gameText(table, key, gameTitleFallback(korFallback, engFallback, gameLocale));
}

function stripMonsterMoveSuffix(moveId: string): string {
  return moveId.endsWith("_MOVE") ? moveId.slice(0, -"_MOVE".length) : moveId;
}

function monsterMoveTitleCandidates(moveId: string): string[] {
  const candidates: string[] = [];
  const add = (candidate: string) => {
    if (candidate && !candidates.includes(candidate)) candidates.push(candidate);
  };

  for (const seed of [moveId, stripMonsterMoveSuffix(moveId)]) {
    add(seed);

    const moveNumberMatch = seed.match(/^(.+)_MOVE_\d+$/);
    if (moveNumberMatch) add(moveNumberMatch[1]);

    const trailingNumberMatch = seed.match(/^(.+?)\d+$/);
    if (trailingNumberMatch) add(trailingNumberMatch[1]);

    const underscoreNumberMatch = seed.match(/^(.+)_\d+$/);
    if (underscoreNumberMatch) add(underscoreNumberMatch[1]);
  }

  return candidates;
}

/**
 * Moves the game's localization tables leave untitled. The Korean fallback is the
 * wording of the official patch notes; other locales keep the English move name.
 * Order of precedence: game title, this map (kor only), English name.
 */
const MONSTER_MOVE_TITLE_PATCH_NOTE_KO: Record<string, string> = {
  "NIBBIT.SLICE": "베기",
};

function monsterMoveTitleText(
  table: GameLocalizationTable,
  monsterId: string,
  moveId: string,
  fallback: string,
  gameLocale: GameLocale = "kor",
): string {
  for (const candidate of monsterMoveTitleCandidates(moveId)) {
    const title = table[`${monsterId}.moves.${candidate}.title`];
    if (title) return title;
  }
  // Moves every monster shares (STUNNED) are titled once under GENERIC.
  const genericTitle = table[`GENERIC.moves.${moveId}.title`];
  if (genericTitle) return genericTitle;
  if (gameLocale === "kor") return MONSTER_MOVE_TITLE_PATCH_NOTE_KO[`${monsterId}.${moveId}`] ?? fallback;
  return fallback;
}

function localizedGameText(
  table: GameLocalizationTable,
  englishTable: GameLocalizationTable,
  key: string,
  korFallback: string,
  engFallback: string,
  gameLocale: GameLocale,
): string {
  return gameText(
    table,
    key,
    gameLocale === "kor" ? korFallback : gameText(englishTable, key, engFallback),
  );
}

function localizedNullableGameText(
  table: GameLocalizationTable,
  englishTable: GameLocalizationTable,
  key: string,
  korFallback: string | null,
  engFallback: string | null,
  gameLocale: GameLocale,
): string | null {
  return gameNullableText(
    table,
    key,
    gameLocale === "kor" ? korFallback : gameNullableText(englishTable, key, engFallback),
  );
}

function buildMadScienceLabels(
  gameEvents: GameLocalizationTable,
  engEvents: GameLocalizationTable,
  gameLocale: GameLocale,
) {
  const riderIds = TINKER_CARD_TYPES.flatMap((cardType) => TINKER_RIDER_IDS_BY_TYPE[cardType]);
  const riderChoiceLabels = Object.fromEntries(
    riderIds.map((riderId) => [
      riderId,
      localizedGameText(
        gameEvents,
        engEvents,
        getTinkerRiderChoiceKey(riderId),
        TINKER_RIDER_CHOICE_LABELS[riderId],
        TINKER_RIDER_CHOICE_LABELS_EN[riderId],
        gameLocale,
      ),
    ]),
  );
  const riderChoiceDescriptions = Object.fromEntries(
    riderIds.map((riderId) => [
      riderId,
      localizedGameText(
        gameEvents,
        engEvents,
        getTinkerRiderDescriptionKey(riderId),
        "",
        "",
        gameLocale,
      ),
    ]),
  );

  return {
    eventTitle: localizedGameText(
      gameEvents,
      engEvents,
      TINKER_TIME_TITLE_KEY,
      TINKER_TIME_TITLE_FALLBACK_KO,
      TINKER_TIME_TITLE_FALLBACK_EN,
      gameLocale,
    ),
    riderChoiceDescriptions,
    riderChoiceLabels,
  };
}

function mapCard(
  kor: RawCard,
  eng: RawCard,
  gameCards: GameLocalizationTable,
  typeLabels: Record<CardTypeKo, string>,
  rarityLabels: Record<CardRarityKo, string>,
  keywordLabels: Record<string, string>,
  canonicalKeywordLabels: Record<string, string>,
  gameLocale: GameLocale,
): CodexCard {
  const raw = gameText(gameCards, `${kor.id}.description`, gameTitleFallback(kor.description_raw, eng.description_raw, gameLocale));
  const vars = withLibraryCalculatedVars(withCardVarFallbacks(kor.id, kor.vars), raw);
  const rawEn = eng.description_raw ?? eng.description;
  const varsEn = eng.vars ? withLibraryCalculatedVars(withCardVarFallbacks(eng.id, eng.vars), rawEn) : vars;
  const upgrade = withCardUpgradeFallbacks(kor.id, kor.upgrade);
  return {
    id: kor.id,
    name: gameTitleText(gameCards, `${kor.id}.title`, kor.name, eng.name, gameLocale),
    nameEn: eng.name,
    description: bakeDescription(raw, vars),
    descriptionEn: bakeDescription(rawEn, varsEn),
    descriptionRaw: raw,
    descriptionRawEn: rawEn,
    vars,
    cost: kor.cost,
    isXCost: kor.is_x_cost ?? false,
    isXStarCost: kor.is_x_star_cost ?? false,
    starCost: kor.star_cost,
    type: kor.type as CodexCard["type"],
    typeLabel: typeLabels[kor.type as CardTypeKo] ?? kor.type,
    rarity: kor.rarity as CodexCard["rarity"],
    rarityLabel: rarityLabels[kor.rarity as CardRarityKo] ?? kor.rarity,
    color: kor.color as CardColor,
    visualColor: getCardVisualColor(kor),
    damage: kor.damage,
    block: kor.block,
    hitCount: kor.hit_count,
    keywords: (eng.keywords ?? kor.keywords ?? []).map(
      (keyword) => canonicalKeywordLabels[keyword] ?? keyword,
    ),
    keywordLabels,
    tags: kor.tags ?? [],
    serviceTags: cardServiceTags(kor.id),
    appliedPowerIds: getAppliedPowerIds(eng),
    multiplayerOnly: isMultiplayerOnlyCardId(kor.id),
    upgrade,
    maxUpgradeLevel: kor.max_upgrade_level ?? (upgrade ? 1 : 0),
    specialUpgrade: cardSpecialUpgrade(kor.id, gameCards),
    imageUrl: codexCardImageUrl(kor),
    betaImageUrl: spireCodexImageToLocal(kor.beta_image_url),
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

function readJson<T>(relativePath: string): Promise<T> {
  return readJsonFile<T>(path.join(DATA_DIR, relativePath));
}

type GoldTips = Record<string, Record<string, GoldTip>>;

/**
 * Each element's gold words and the game tip each names, or null ("<type>:<ID>" -> word -> "<type>:<ID>"),
 * from scripts/generate-game-tips.py. Renderers draw gold words from this, never by name.
 */
function readGoldTips(gameLocale: GameLocale): Promise<GoldTips> {
  return readJson<GoldTips>(`gold-tips/${gameLocale}.json`).catch(() => readJson<GoldTips>("gold-tips/eng.json"));
}

export async function getCodexCards(opts?: {
  includeDeprecated?: boolean;
  gameLocale?: GameLocale;
}): Promise<CodexCard[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [
    korCards,
    engCards,
    gameCards,
    gameEvents,
    engEvents,
    korKeywords,
    engKeywords,
    gameKeywords,
    gameplay,
  ] = await Promise.all([
    readJson<RawCard[]>("kor/cards.json"),
    readJson<RawCard[]>("eng/cards.json"),
    readGameLocalizationTable(gameLocale, "cards"),
    readGameLocalizationTable(gameLocale, "events"),
    readGameLocalizationTable("eng", "events"),
    readGameLocalizationTable("kor", "card_keywords"),
    readGameLocalizationTable("eng", "card_keywords"),
    readGameLocalizationTable(gameLocale, "card_keywords"),
    readGameLocalizationTable(gameLocale, "gameplay_ui"),
  ]);

  const engById = new Map(engCards.map((c) => [c.id, c]));
  const keywordLabels = buildKeywordLabels(korKeywords, gameKeywords);
  const canonicalKeywordLabels = buildCanonicalCardKeywordLabels(korKeywords, engKeywords);
  const typeLabels = getGameplayCardTypeLabels(gameplay);
  const rarityLabels = getGameplayCardRarityLabels(gameplay);
  const madScienceLabels = buildMadScienceLabels(gameEvents, engEvents, gameLocale);
  const includeDeprecated = opts?.includeDeprecated ?? false;

  return korCards
    .filter((c) => cardHasCodexImage(c) && (includeDeprecated || !c.deprecated))
    .flatMap((kor) => {
      const eng = engById.get(kor.id) ?? kor;
      const card = mapCard(
        kor,
        eng,
        gameCards,
        typeLabels,
        rarityLabels,
        keywordLabels,
        canonicalKeywordLabels,
        gameLocale,
      );
      if (card.id !== MAD_SCIENCE_CARD_ID) return [card];

      // One card, as in the game; the detail page and links pick the Tinker Time variant.
      const cardType = MAD_SCIENCE_DEFAULT_TYPE;
      const riderId = MAD_SCIENCE_DEFAULT_RIDER;
      const typeKo = TINKER_CARD_TYPE_TO_KO[cardType];
      return [{
        ...getMadSciencePreviewCard(card, cardType, riderId, typeLabels[typeKo] ?? typeKo),
        id: MAD_SCIENCE_CARD_ID,
        name: card.name,
        nameEn: card.nameEn,
        madScienceLabels: {
          eventTitle: madScienceLabels.eventTitle,
          riderChoiceDescriptions: madScienceLabels.riderChoiceDescriptions,
          riderChoiceLabels: madScienceLabels.riderChoiceLabels,
          typeLabels: Object.fromEntries(TINKER_CARD_TYPES.map((type) => [
            type,
            typeLabels[TINKER_CARD_TYPE_TO_KO[type]] ?? TINKER_CARD_TYPE_TO_KO[type],
          ])),
        },
      }];
    });
}

export async function getCodexKeywords(opts?: { gameLocale?: GameLocale }): Promise<CodexKeyword[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [
    korKeywords,
    engKeywords,
    gameKeywords,
    engGameKeywords,
    gameStaticHoverTips,
    engStaticHoverTips,
  ] = await Promise.all([
    readJson<RawKeyword[]>("kor/keywords.json"),
    readJson<RawKeyword[]>("eng/keywords.json"),
    readGameLocalizationTable(gameLocale, "card_keywords"),
    readGameLocalizationTable("eng", "card_keywords"),
    readGameLocalizationTable(gameLocale, "static_hover_tips"),
    readGameLocalizationTable("eng", "static_hover_tips"),
  ]);

  const engById = new Map(engKeywords.map((keyword) => [keyword.id, keyword]));
  const cardKeywords = korKeywords.flatMap((kor) => {
    if (!GAME_TIP_KEYWORDS.has(kor.id)) return [];
    const eng = engById.get(kor.id) ?? kor;
    const keyword = mapCardKeyword(kor, eng, gameKeywords, engGameKeywords, gameLocale);
    return keyword ? [keyword] : [];
  });

  return [
    ...cardKeywords,
    mapStaticHoverKeyword("REPLAY", "REPLAY_STATIC", gameStaticHoverTips, engStaticHoverTips, gameLocale),
    // The game's glossary tips for card terms (Fool's Tarot and melodies, arrows, forge, summon, Cook ...).
    ...gameTips.keywords
      .filter((id) => id !== "REPLAY" && !ORB_KEYWORD_IDS.includes(id) && !korKeywords.some((keyword) => keyword.id === id))
      .map((id) => mapStaticHoverKeyword(id, id, gameStaticHoverTips, engStaticHoverTips, gameLocale)),
    ...(await getOrbKeywords(gameLocale)),
  ].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "ko"));
}

export async function getMadScienceBaseCard(opts?: {
  gameLocale?: GameLocale;
}): Promise<CodexCard | null> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [
    korCards,
    engCards,
    gameCards,
    korKeywords,
    engKeywords,
    gameKeywords,
    gameplay,
  ] = await Promise.all([
    readJson<RawCard[]>("kor/cards.json"),
    readJson<RawCard[]>("eng/cards.json"),
    readGameLocalizationTable(gameLocale, "cards"),
    readGameLocalizationTable("kor", "card_keywords"),
    readGameLocalizationTable("eng", "card_keywords"),
    readGameLocalizationTable(gameLocale, "card_keywords"),
    readGameLocalizationTable(gameLocale, "gameplay_ui"),
  ]);

  const kor = korCards.find((card) => card.id === MAD_SCIENCE_CARD_ID);
  if (!kor) return null;

  const engById = new Map(engCards.map((card) => [card.id, card]));
  const keywordLabels = buildKeywordLabels(korKeywords, gameKeywords);
  const canonicalKeywordLabels = buildCanonicalCardKeywordLabels(korKeywords, engKeywords);
  const typeLabels = getGameplayCardTypeLabels(gameplay);
  const rarityLabels = getGameplayCardRarityLabels(gameplay);
  return mapCard(
    kor,
    engById.get(kor.id) ?? kor,
    gameCards,
    typeLabels,
    rarityLabels,
    keywordLabels,
    canonicalKeywordLabels,
    gameLocale,
  );
}

// Raw STS2 JSON relic shape
interface RawRelic {
  id: string;
  name: string;
  description: string;
  description_raw: string;
  vars?: Record<string, number | string> | null;
  flavor: string;
  rarity: string;
  pool: string;
  image_url: string | null;
  introducedInPatch?: string;
  deprecated?: boolean;
  deprecatedInPatch?: string;
}

// File suffix -> RelicPool mapping for character-variant images
const VARIANT_SUFFIX_TO_POOL: Record<string, RelicPool> = {
  ironclad: "ironclad",
  silent: "silent",
  defect: "defect",
  necro: "necrobinder",
  necrobinder: "necrobinder",
  regent: "regent",
  fool: "fool",
};

type RelicIconVariantSource = Omit<RelicIconVariant, "imageUrl"> & {
  filename: string;
};

const RELIC_ICON_VARIANTS_BY_ID: Record<string, RelicIconVariantSource[]> = {
  LOOMING_FRUIT: [
    {
      id: "cornucopia",
      labelKo: "코르누코피아",
      labelEn: "Cornucopia",
      filename: "looming_fruit.webp",
    },
    {
      id: "no-cornucopia",
      labelKo: "코르누코피아 없음",
      labelEn: "No Cornucopia",
      filename: "looming_fruit_2.webp",
    },
  ],
};

function getRelicIconVariants(id: string, files: Set<string>): RelicIconVariant[] | null {
  const variants = RELIC_ICON_VARIANTS_BY_ID[id]
    ?.filter((variant) => files.has(variant.filename))
    .map(({ filename, ...variant }) => ({
      ...variant,
      imageUrl: `/images/sts2/relics/${filename}`,
    }));

  return variants && variants.length > 1 ? variants : null;
}

// String relic vars hold an enchantment name in the data's Korean and English only.
const RELIC_VAR_ENCHANTMENT_IDS: Record<string, string> = {
  PAELS_CLAW: "GOOPY",
  PAELS_GROWTH: "CLONE",
  ROYAL_STAMP: "ROYALLY_APPROVED",
};

function localizeRelicVars(
  relicId: string,
  vars: Record<string, number | string>,
  varsEn: Record<string, number | string>,
  gameEnchantments: GameLocalizationTable,
  gameLocale: GameLocale,
): Record<string, number | string> {
  if (gameLocale === "kor") return vars;
  const enchantmentId = RELIC_VAR_ENCHANTMENT_IDS[relicId];
  return Object.fromEntries(Object.entries(vars).map(([key, value]) => {
    if (typeof value !== "string") return [key, value];
    const fallback = varsEn[key] ?? value;
    return [key, enchantmentId
      ? gameText(gameEnchantments, `${enchantmentId}.title`, String(fallback))
      : fallback];
  }));
}

function mapRelic(
  kor: RawRelic,
  eng: RawRelic,
  variantMap: Partial<Record<RelicPool, string>> | null,
  iconVariants: RelicIconVariant[] | null,
  betaImageUrl: string | null,
  gameRelics: GameLocalizationTable,
  gameEnchantments: GameLocalizationTable,
  gameLocale: GameLocale,
): CodexRelic {
  const baseUrl = spireCodexImageToLocal(kor.image_url);
  const korVars = kor.vars ?? {};
  const varsEn = eng.vars ?? korVars;
  const vars = localizeRelicVars(kor.id, korVars, varsEn, gameEnchantments, gameLocale);
  const raw = gameText(
    gameRelics,
    `${kor.id}.description`,
    kor.description_raw ?? kor.description,
  );
  const rawEn = eng.description_raw ?? eng.description;
  const eventRaw = gameNullableText(gameRelics, `${kor.id}.eventDescription`, null);
  return {
    id: kor.id,
    name: gameTitleText(gameRelics, `${kor.id}.title`, kor.name, eng.name, gameLocale),
    nameEn: eng.name,
    description: bakeDescription(raw, vars),
    descriptionEn: bakeDescription(rawEn, varsEn),
    descriptionRaw: raw,
    descriptionRawEn: rawEn,
    eventDescription: eventRaw ? bakeDescription(eventRaw, vars) : null,
    vars,
    flavor: gameText(gameRelics, `${kor.id}.flavor`, gameTitleFallback(kor.flavor, eng.flavor, gameLocale)),
    rarity: kor.rarity as RelicRarityKo,
    pool: kor.pool as RelicPool,
    imageUrl: variantMap ? null : baseUrl,
    betaImageUrl,
    variantImageUrls: variantMap,
    iconVariants,
    artVariants: getRelicArtVariants(kor.id),
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

/**
 * Scan the relics image directory for character-variant files.
 * Returns a map: base name -> { pool -> local image url }.
 * e.g. "yummy_cookie" -> { ironclad: "/images/sts2/relics/yummy_cookie_ironclad.webp", ... }
 */
async function scanRelicVariants(): Promise<Map<string, Partial<Record<RelicPool, string>>>> {
  const files = await scanImageFilenames("relics");

  const variants = new Map<string, Partial<Record<RelicPool, string>>>();

  for (const file of files) {
    const match = file.match(/^(.+?)_(ironclad|silent|defect|necro|necrobinder|regent|fool)\.webp$/);
    if (!match) continue;
    const [, baseName, suffix] = match;
    const pool = VARIANT_SUFFIX_TO_POOL[suffix];
    if (!pool) continue;

    let map = variants.get(baseName);
    if (!map) {
      map = {};
      variants.set(baseName, map);
    }
    map[pool] = `/images/sts2/relics/${file}`;
  }

  // Only keep entries with 2+ variants (single suffix is just a character-specific relic)
  for (const [key, map] of variants) {
    if (Object.keys(map).length < 2) {
      variants.delete(key);
    }
  }

  return variants;
}

export async function getCodexRelics(opts?: { gameLocale?: GameLocale }): Promise<CodexRelic[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [
    korRelics,
    engRelics,
    variantsByBase,
    betaImageFiles,
    officialImageFiles,
    gameRelics,
    gameEnchantments,
  ] = await Promise.all([
    readJson<RawRelic[]>("kor/relics.json"),
    readJson<RawRelic[]>("eng/relics.json"),
    scanRelicVariants(),
    scanImageFilenames("relics-beta"),
    scanImageFilenames("relics"),
    readGameLocalizationTable(gameLocale, "relics"),
    readGameLocalizationTable(gameLocale, "enchantments"),
  ]);
  const goldTips = await readGoldTips(gameLocale);

  const engById = new Map(engRelics.map((r) => [r.id, r]));

  return korRelics.map((kor) => {
    const eng = engById.get(kor.id) ?? kor;
    // Extract base name from image_url to match against variants
    const baseMatch = kor.image_url?.match(/\/([^/]+)\.png$/);
    const baseName = baseMatch?.[1] ?? null;
    const variantMap = baseName ? variantsByBase.get(baseName) ?? null : null;
    const iconVariants = getRelicIconVariants(kor.id, officialImageFiles);
    const imageFile = imageFilenameFromStaticUrl(kor.image_url);
    const betaImageUrl = betaImageUrlForFile(
      "relics-beta",
      betaImageFiles,
      imageFile,
    ) ?? betaImageUrlForFile("relics", officialImageFiles, imageFile, { exact: false });
    const relic = { ...mapRelic(kor, eng, variantMap, iconVariants, betaImageUrl, gameRelics, gameEnchantments, gameLocale), goldTips: goldTips[`relic:${kor.id}`] };
    // New relics can ship with beta art only (v0.113.0); show it until official art lands.
    return relic.imageUrl && imageFile && !officialImageFiles.has(imageFile) && betaImageUrl
      ? { ...relic, imageUrl: betaImageUrl }
      : relic;
  });
}

// Raw STS2 JSON potion shape
interface RawPotion {
  id: string;
  name: string;
  description: string;
  description_raw: string;
  vars?: Record<string, number | string> | null;
  rarity: string;
  pool: string;
  image_url: string;
  introducedInPatch?: string;
  deprecated?: boolean;
  deprecatedInPatch?: string;
}

function mapPotion(
  kor: RawPotion,
  eng: RawPotion,
  gamePotions: GameLocalizationTable,
  gameLocale: GameLocale,
): CodexPotion {
  const vars = kor.vars ?? {};
  const varsEn = eng.vars ?? vars;
  const raw = gameText(
    gamePotions,
    `${kor.id}.description`,
    kor.description_raw ?? kor.description,
  );
  const rawEn = eng.description_raw ?? eng.description;
  return {
    id: kor.id,
    name: gameTitleText(gamePotions, `${kor.id}.title`, kor.name, eng.name, gameLocale),
    nameEn: eng.name,
    description: bakeDescription(raw, vars),
    descriptionEn: bakeDescription(rawEn, varsEn),
    descriptionRaw: raw,
    descriptionRawEn: rawEn,
    vars,
    rarity: kor.rarity as PotionRarityKo,
    pool: kor.pool as PotionPool,
    imageUrl: spireCodexImageToLocal(kor.image_url) ?? "",
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

export async function getCodexPotions(opts?: { gameLocale?: GameLocale }): Promise<CodexPotion[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [korPotions, engPotions, gamePotions] = await Promise.all([
    readJson<RawPotion[]>("kor/potions.json"),
    readJson<RawPotion[]>("eng/potions.json"),
    readGameLocalizationTable(gameLocale, "potions"),
  ]);

  const engById = new Map(engPotions.map((p) => [p.id, p]));

  return korPotions.map((kor) => {
    const eng = engById.get(kor.id) ?? kor;
    return mapPotion(kor, eng, gamePotions, gameLocale);
  });
}

// Game select order used by the Compendium.
const CHARACTER_SLUGS: Record<string, string> = {
  IRONCLAD: "ironclad",
  SILENT: "silent",
  REGENT: "regent",
  NECROBINDER: "necrobinder",
  DEFECT: "defect",
  FOOL: "fool",
};
const CHARACTER_SELECT_BACKGROUNDS: Record<string, string> = {
  SILENT: "/images/sts2/character-select/character_select_silent_bg.webp",
  NECROBINDER: "/images/sts2/character-select/character_select_necrobinder_bg.webp",
  FOOL: "/images/sts2/character-select/character_select_fool_bg.webp",
};
const CHARACTER_SELECT_VFX_IMAGES: Record<string, string[]> = {
  NECROBINDER: [
    "/images/sts2/character-select/necro_character_select_fire_shape.webp",
    "/images/sts2/character-select/osty_character_select_fire_shape.webp",
  ],
};

export async function getCodexCharacters(opts?: { gameLocale?: GameLocale }): Promise<CodexCharacter[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [raw, engCharacters, spineAssets, characterSelectSpineAssets, gameCharacters, gameAncients] = await Promise.all([
    readJson<RawCharacter[]>("kor/characters.json"),
    readJson<RawCharacter[]>("eng/characters.json"),
    getCodexCharacterSpineAssets(),
    getCodexCharacterSelectSpineAssets(),
    readGameLocalizationTable(gameLocale, "characters"),
    readGameLocalizationTable(gameLocale, "ancients"),
  ]);
  const engById = new Map(engCharacters.map((character) => [character.id, character]));
  const spineById = new Map(spineAssets.map((asset) => [asset.id, asset]));
  const characterSelectSpineById = new Map(characterSelectSpineAssets.map((asset) => [asset.id, asset]));

  const mapped = raw.map((character) => {
    const eng = engById.get(character.id) ?? character;
    const slug = CHARACTER_SLUGS[character.id] ?? character.id.toLowerCase();
    const imageUrl = spireCodexImageToLocal(character.image_url) ?? `/images/sts2/characters/char_select_${slug}.webp`;

    return {
      id: character.id,
      name: gameTitleText(gameCharacters, `${character.id}.title`, character.name, eng.name, gameLocale),
      nameEn: eng.name,
      description: gameText(
        gameCharacters,
        `${character.id}.description`,
        gameLocale === "kor" ? character.description : eng.description,
      ),
      descriptionEn: eng.description,
      startingHp: character.starting_hp,
      startingGold: character.starting_gold,
      maxEnergy: character.max_energy,
      orbSlots: character.orb_slots,
      startingDeckIds: character.starting_deck,
      startingRelicIds: character.starting_relics,
      unlocksAfter: character.unlocks_after,
      gender: character.gender,
      color: character.color as CodexCharacter["color"],
      dialogueColor: character.dialogue_color,
      quotes: mapCharacterQuotes(character, eng, gameCharacters, gameLocale),
      ancientInteractions: mapCharacterAncientInteractions(
        gameLocale === "kor" ? character : eng,
        gameAncients,
      ),
      imageUrl,
      iconUrl: `/images/sts2/characters/character_icon_${slug}.webp`,
      iconOutlineUrl: `/images/sts2/characters/character_icon_${slug}_outline.webp`,
      selectImageUrl: `/images/sts2/characters/select_${slug}.webp`,
      selectBackgroundImageUrl: CHARACTER_SELECT_BACKGROUNDS[character.id] ?? null,
      selectVfxImageUrls: CHARACTER_SELECT_VFX_IMAGES[character.id] ?? [],
      combatImageUrl: `/images/sts2/characters/combat_${slug}.webp`,
      restImageUrl: `/images/sts2/characters/rest_${slug}.webp`,
      characterSelectSpineAsset: characterSelectSpineById.get(character.id) ?? null,
      spineAsset: spineById.get(character.id) ?? null,
    };
  });

  // Sort by game order
  mapped.sort((a, b) => {
    const ai = CHARACTER_ORDER.indexOf(a.id);
    const bi = CHARACTER_ORDER.indexOf(b.id);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  return mapped;
}

function mapCharacterQuotes(
  character: RawCharacter,
  eng: RawCharacter,
  gameCharacters: GameLocalizationTable,
  gameLocale: GameLocale,
): CodexCharacter["quotes"] {
  const quoteFallback = <K extends keyof RawCharacterQuotes>(key: K): string => {
    const selected = gameLocale === "kor" ? character.quotes[key] : eng.quotes[key];
    const fallback = selected ?? character.quotes[key] ?? eng.quotes[key] ?? "";
    return String(fallback);
  };
  // The game ships "TODO" for quotes it has not written yet (The Fool, v0.113.0).
  const quoteText = (key: string, fallback: string): string => {
    const text = gameText(gameCharacters, `${character.id}.${key}`, fallback);
    return text === "TODO" ? "" : text;
  };

  return {
    eventDeathPrevention: quoteText("eventDeathPrevention", quoteFallback("event_death_prevention")),
    goldMonologue: quoteText("goldMonologue", quoteFallback("gold_monologue")),
    aromaPrinciple: quoteText("aromaPrinciple", quoteFallback("aroma_principle")),
    banterAlive: quoteText("banter.alive.endTurnPing", quoteFallback("banter_alive")),
    banterDead: quoteText("banter.dead.endTurnPing", quoteFallback("banter_dead")),
    unlockText: quoteText("unlockText", quoteFallback("unlock_text")) || null,
    cardsModifierTitle: quoteText("cardsModifierTitle", quoteFallback("cards_modifier_title")),
    cardsModifierDescription: quoteText("cardsModifierDescription", quoteFallback("cards_modifier_description")),
  };
}

function mapCharacterAncientInteractions(
  character: RawCharacter,
  gameAncients: GameLocalizationTable,
): CodexCharacter["ancientInteractions"] {
  const counts = new Map<string, number>();
  return character.dialogues.map((interaction) => {
    const count = (counts.get(interaction.ancient) ?? 0) + 1;
    counts.set(interaction.ancient, count);

    return {
      id: `${interaction.ancient}:${count}`,
      ancientId: interaction.ancient,
      ancientName: gameAncients[`${interaction.ancient}.title`] ?? interaction.ancient_name,
      lines: interaction.lines.map((line) => {
        // Talk keys are <ANCIENT>.talk.<CHAR>.<variant>-<line>[r].<speaker>; dialogues list variants in order.
        const key = `${interaction.ancient}.talk.${character.id}.${count - 1}-${line.order}`;
        return {
          order: line.order,
          speaker: line.speaker === "char" ? "character" : "ancient",
          text: gameAncients[`${key}.${line.speaker}`] ?? gameAncients[`${key}r.${line.speaker}`] ?? line.text,
        };
      }),
    };
  });
}

export async function getCodexCharacterSpineAssets(): Promise<MonsterSpineAsset[]> {
  return readJson<MonsterSpineAsset[]>("character-spine-assets.json").catch(() => []);
}

export async function getCodexCharacterSelectSpineAssets(): Promise<MonsterSpineAsset[]> {
  return readJson<MonsterSpineAsset[]>("character-select-spine-assets.json").catch(() => []);
}

export async function getCodexAncientSpineAssets(): Promise<MonsterSpineAsset[]> {
  return readJson<MonsterSpineAsset[]>("ancient-spine-assets.json").catch(() => []);
}

export async function getCodexSpineVfxAssets(): Promise<MonsterSpineEffectAsset[]> {
  return readJson<MonsterSpineEffectAsset[]>("spine-vfx-assets.json").catch(() => []);
}

// Raw STS2 JSON power shape
interface RawPower {
  id: string;
  name: string;
  description: string;
  description_raw: string | null;
  vars?: Record<string, number | string> | null;
  type: string;
  stack_type: string | null;
  allow_negative: boolean | null;
  image_url: string | null;
  introducedInPatch?: string;
  deprecated?: boolean;
  deprecatedInPatch?: string;
}

function powerLocalizationBase(gamePowers: GameLocalizationTable, id: string): string {
  const powerKey = `${id}_POWER`;
  return `${powerKey}.title` in gamePowers || `${powerKey}.smartDescription` in gamePowers
    ? powerKey
    : id;
}

function hasPowerLocalizationTitle(gamePowers: GameLocalizationTable, id: string): boolean {
  return `${powerLocalizationBase(gamePowers, id)}.title` in gamePowers;
}

function powerDescriptionText(
  gamePowers: GameLocalizationTable,
  l10nBase: string,
  fallbackRaw: string | null,
  fallbackDescription: string,
  vars: Record<string, number | string>,
  /** The game shows English for a key the locale lacks (LocManager), e.g. v0.115.0 kor COMPOST_POWER. */
  gamePowersEn: GameLocalizationTable = gamePowers,
): { raw: string; description: string } {
  const description = gameText(gamePowers, `${l10nBase}.description`, gamePowersEn[`${l10nBase}.description`] ?? fallbackDescription);
  const smartDescription = (gamePowers[`${l10nBase}.smartDescription`] ?? gamePowersEn[`${l10nBase}.smartDescription`])?.replace("{OwnerName}'s[/gold]의", "{OwnerName}[/gold]의");
  // The stored raw text only helps when it names the owner; one with the same {OwnerName} is just an older copy.
  if (smartDescription && (!smartDescription.includes("{OwnerName}") || vars.OwnerName || !fallbackRaw || fallbackRaw.includes("{OwnerName}"))) {
    return { raw: smartDescription, description: bakeDescription(description, vars) };
  }

  return { raw: fallbackRaw ?? description, description: bakeDescription(description, vars) };
}

function mapPower(
  kor: RawPower,
  eng: RawPower,
  betaImageUrl: string | null,
  gamePowers: GameLocalizationTable,
  gamePowersEn: GameLocalizationTable,
  gameLocale: GameLocale,
): CodexPower {
  const vars = { ...(kor.vars ?? {}) };
  const varsEn = { ...(eng.vars ?? {}) };
  if (gameLocale === "eng" && eng.vars) Object.assign(vars, eng.vars);
  if (gameLocale !== "kor" && gameLocale !== "eng") delete vars.OwnerName;
  const l10nBase = powerLocalizationBase(gamePowers, kor.id);
  const l10nBaseEn = powerLocalizationBase(gamePowersEn, eng.id);
  const fallbackPower = gameLocale === "eng" ? eng : kor;
  const powerText = powerDescriptionText(
    gamePowers,
    l10nBase,
    fallbackPower.description_raw ?? fallbackPower.description,
    fallbackPower.description,
    vars,
    gamePowersEn,
  );
  const powerTextEn = powerDescriptionText(
    gamePowersEn,
    l10nBaseEn,
    eng.description_raw ?? eng.description,
    eng.description,
    varsEn,
  );
  return {
    id: kor.id,
    name: gameTitleText(gamePowers, `${l10nBase}.title`, kor.name, eng.name, gameLocale),
    nameEn: eng.name,
    description: powerText.description,
    descriptionEn: powerTextEn.description,
    descriptionRaw: powerText.raw,
    descriptionRawEn: powerTextEn.raw,
    vars,
    type: kor.type as PowerType,
    stackType: (kor.stack_type ?? "None") as PowerStackType,
    allowNegative: kor.allow_negative ?? false,
    imageUrl: spireCodexImageToLocal(kor.image_url),
    betaImageUrl,
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

export async function getCodexPowers(opts?: { gameLocale?: GameLocale; includeDeprecated?: boolean }): Promise<CodexPower[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [korPowers, engPowers, betaImageFiles, officialImageFiles, gamePowers, gamePowersEn] = await Promise.all([
    readJson<RawPower[]>("kor/powers.json"),
    readJson<RawPower[]>("eng/powers.json"),
    scanImageFilenames("powers-beta"),
    scanImageFilenames("powers"),
    readGameLocalizationTable(gameLocale, "powers"),
    readGameLocalizationTable("eng", "powers"),
  ]);

  const engById = new Map(engPowers.map((p) => [p.id, p]));
  const includeDeprecated = opts?.includeDeprecated ?? false;

  return korPowers
    .filter((p) => (
      (includeDeprecated || !p.deprecated) &&
      (hasPowerLocalizationTitle(gamePowers, p.id) || (includeDeprecated && Boolean(p.deprecated))) &&
      !(p.type === "None" && !p.description)
    ))
    .map((kor) => {
      const eng = engById.get(kor.id) ?? kor;
      const imageFile = imageFilenameFromStaticUrl(kor.image_url);
      const betaImageUrl = betaImageUrlForFile(
        "powers-beta",
        betaImageFiles,
        imageFile,
      ) ?? betaImageUrlForFile("powers", officialImageFiles, imageFile, { exact: false });
      const power = mapPower(kor, eng, betaImageUrl, gamePowers, gamePowersEn, gameLocale);
      // New powers can ship with beta icons only (v0.113.0); show them until official art lands.
      return power.imageUrl && imageFile && !officialImageFiles.has(imageFile) && betaImageUrl
        ? { ...power, imageUrl: betaImageUrl }
        : power;
    });
}

// Raw STS2 JSON enchantment shape
interface RawEnchantment {
  id: string;
  name: string;
  description: string;
  description_raw: string | null;
  extra_card_text: string | null;
  vars?: Record<string, number> | null;
  card_type: string | null;
  is_stackable: boolean;
  image_url: string | null;
  introducedInPatch?: string;
  deprecated?: boolean;
  deprecatedInPatch?: string;
}

function mapEnchantment(
  kor: RawEnchantment,
  eng: RawEnchantment,
  gameEnchantments: GameLocalizationTable,
  gameLocale: GameLocale,
): CodexEnchantment {
  const vars = kor.vars ?? {};
  const varsEn = eng.vars ?? vars;
  const raw = gameNullableText(gameEnchantments, `${kor.id}.description`, kor.description_raw);
  const rawEn = eng.description_raw;
  const extraRaw = gameNullableText(gameEnchantments, `${kor.id}.extraCardText`, kor.extra_card_text);
  const extraRawEn = eng.extra_card_text;
  return {
    id: kor.id,
    name: gameTitleText(gameEnchantments, `${kor.id}.title`, kor.name, eng.name, gameLocale),
    nameEn: eng.name,
    description: bakeDescription(raw ?? kor.description, vars),
    descriptionEn: bakeDescription(rawEn ?? eng.description, varsEn),
    descriptionRaw: raw,
    descriptionRawEn: rawEn,
    extraCardText: extraRaw ? bakeDescription(extraRaw, vars) : extraRaw,
    extraCardTextEn: extraRawEn ? bakeDescription(extraRawEn, varsEn) : extraRawEn,
    vars,
    cardType: (kor.card_type as "Attack" | "Skill" | null),
    isStackable: kor.is_stackable,
    imageUrl: kor.image_url,
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

export async function getCodexEnchantments(opts?: { gameLocale?: GameLocale }): Promise<CodexEnchantment[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [korEnchantments, engEnchantments, gameEnchantments] = await Promise.all([
    readJson<RawEnchantment[]>("kor/enchantments.json"),
    readJson<RawEnchantment[]>("eng/enchantments.json"),
    readGameLocalizationTable(gameLocale, "enchantments"),
  ]);

  const engById = new Map(engEnchantments.map((e) => [e.id, e]));
  const goldTips = await readGoldTips(gameLocale);

  return korEnchantments.map((kor) => {
    const eng = engById.get(kor.id) ?? kor;
    return { ...mapEnchantment(kor, eng, gameEnchantments, gameLocale), goldTips: goldTips[`enchantment:${kor.id}`] };
  });
}

const AFFLICTION_IMAGE_URLS: Record<string, string> = {
  BOUND: "/images/sts2/powers/chains_of_binding_power.webp",
  ENTANGLED: "/images/sts2/powers/tangled_power.webp",
  GALVANIZED: "/images/sts2/powers/galvanic_power.webp",
  HEXED: "/images/sts2/powers/hex_power.webp",
  RINGING: "/images/sts2/powers/ringing_power.webp",
  SMOG: "/images/sts2/powers/smoggy_power.webp",
  TAINTED: "/images/sts2/powers/tainted_power.webp",
};

// Raw STS2 JSON affliction shape
interface RawAffliction {
  id: string;
  name: string;
  description: string;
  description_raw?: string | null;
  extra_card_text: string | null;
  is_stackable: boolean;
  introducedInPatch?: string;
  deprecated?: boolean;
  deprecatedInPatch?: string;
}

function mapAffliction(
  kor: RawAffliction,
  eng: RawAffliction,
  gameAfflictions: GameLocalizationTable,
  gameLocale: GameLocale,
): CodexAffliction {
  const raw = gameNullableText(gameAfflictions, `${kor.id}.description`, kor.description_raw ?? kor.description);
  const rawEn = eng.description_raw ?? eng.description;
  const extraRaw = gameNullableText(gameAfflictions, `${kor.id}.extraCardText`, kor.extra_card_text);
  const extraRawEn = eng.extra_card_text;
  return {
    id: kor.id,
    name: gameTitleText(gameAfflictions, `${kor.id}.title`, kor.name, eng.name, gameLocale),
    nameEn: eng.name,
    description: bakeDescription(raw ?? kor.description, {}),
    descriptionEn: bakeDescription(rawEn ?? "", {}),
    descriptionRaw: raw,
    descriptionRawEn: rawEn,
    extraCardText: extraRaw ? bakeDescription(extraRaw, {}) : extraRaw,
    extraCardTextEn: extraRawEn ? bakeDescription(extraRawEn, {}) : extraRawEn,
    isStackable: kor.is_stackable,
    imageUrl: AFFLICTION_IMAGE_URLS[kor.id] ?? null,
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

export async function getCodexAfflictions(opts?: { gameLocale?: GameLocale }): Promise<CodexAffliction[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [korAfflictions, engAfflictions, gameAfflictions] = await Promise.all([
    readJson<RawAffliction[]>("kor/afflictions.json"),
    readJson<RawAffliction[]>("eng/afflictions.json"),
    readGameLocalizationTable(gameLocale, "afflictions"),
  ]);

  const engById = new Map(engAfflictions.map((a) => [a.id, a]));
  const goldTips = await readGoldTips(gameLocale);

  return korAfflictions
    .filter((a) => !a.id.startsWith("MOCK_"))
    .map((kor) => {
      const eng = engById.get(kor.id) ?? kor;
      return { ...mapAffliction(kor, eng, gameAfflictions, gameLocale), goldTips: goldTips[`affliction:${kor.id}`] };
    });
}

// Raw STS2 JSON event shape
interface RawEventOption {
  id: string;
  title: string;
  description: string;
}

interface RawEventPage {
  id: string;
  description: string | null;
  options: RawEventOption[] | null;
}

interface RawDialogueLine {
  order: string;
  speaker: string;
  text: string;
}

interface RawEvent {
  id: string;
  name: string;
  type: string;
  act: string | null;
  acts?: string[] | null;
  description: string;
  options: RawEventOption[] | null;
  pages: RawEventPage[] | null;
  dialogue: Record<string, RawDialogueLine[]> | null;
  epithet: string | null;
  image_url: string | null;
  relics: string[] | null;
  introducedInPatch?: string;
  deprecated?: boolean;
  deprecatedInPatch?: string;
}

interface RawEpoch {
  id: string;
  title: string;
  description: string;
  era: string;
  era_name: string | null;
  era_year: string | null;
  era_position: number;
  sort_order: number;
  story_id: string | null;
  unlock_info: string;
  unlock_text: string | null;
  unlocks_cards: string[];
  unlocks_relics: string[];
  unlocks_potions: string[];
  expands_timeline: string[];
  introducedInPatch?: string;
  deprecated?: boolean;
  deprecatedInPatch?: string;
}

const EVENT_STATIC_SMART_TEMPLATE_RE = new RegExp(
  `\\{(?!(?:${EVENT_CHARACTER_QUOTE_PLACEHOLDER_NAMES.join("|")})\\})[^}]+\\}`,
);

function hasEventSmartTemplate(text: string | null | undefined): boolean {
  return Boolean(text && EVENT_STATIC_SMART_TEMPLATE_RE.test(text));
}

function normalizeEventMarkup(text: string): string {
  return text.replace(/\[sine\]([^\[]+?)\[\/rainbow\]\[\/sine\]/g, "[sine][rainbow]$1[/rainbow][/sine]");
}

function normalizeEpochMarkup(text: string): string {
  return text.replace(/\[sine\]([^\[]+?)\[\/rainbow\]\[\/sine\]/g, "[sine][rainbow]$1[/rainbow][/sine]");
}

function renderEpochUnlockInfo(text: string): string {
  return normalizeEpochMarkup(bakeDescription(text, { IsRevealed: 0 }));
}

interface EpochUnlockNameMaps {
  potions: Map<string, string>;
  events: Map<string, string>;
}

function buildEpochUnlockVars(kor: RawEpoch, names: EpochUnlockNameMaps): Record<string, string> {
  const vars: Record<string, string> = {};

  kor.unlocks_potions.forEach((potionId, index) => {
    vars[`Potion${index + 1}`] = names.potions.get(potionId) ?? potionId;
  });

  const eventId = EPOCH_UNLOCK_EVENT_IDS[kor.id];
  if (eventId) vars.Event = names.events.get(eventId) ?? eventId;

  return vars;
}

function renderEpochUnlockText(
  text: string,
  kor: RawEpoch,
  names: EpochUnlockNameMaps,
): string {
  return normalizeEpochMarkup(bakeDescription(text, buildEpochUnlockVars(kor, names)));
}

function stripCodexMarkup(text: string): string {
  return text.replace(/\[\/?\w+(?::?\w*)*\]/g, " ");
}

function epochEraGroup(era: string): string {
  return era.match(/^[A-Za-z]+/)?.[0] ?? era;
}

const EPOCH_CHARACTER_STORY_IDS: Record<string, EpochAffiliation> = {
  Ironclad: "ironclad",
  Silent: "silent",
  Defect: "defect",
  Necrobinder: "necrobinder",
  Regent: "regent",
  Fool: "fool",
};

const EPOCH_ANCIENT_AFFILIATIONS = [
  { affiliation: "neow", id: "NEOW", names: ["Neow", "니오우"] },
  { affiliation: "darv", id: "DARV", names: ["Darv", "다브"] },
  { affiliation: "orobas", id: "OROBAS", names: ["Orobas", "오로바스"] },
  { affiliation: "pael", id: "PAEL", names: ["Pael", "파엘"] },
  { affiliation: "tanx", id: "TANX", names: ["Tanx", "탄스"] },
  { affiliation: "tezcatara", id: "TEZCATARA", names: ["Tezcatara", "테즈카타라"] },
  { affiliation: "nonupeipe", id: "NONUPEIPE", names: ["Nonupeipe", "노누파이페"] },
  { affiliation: "vakuu", id: "VAKUU", names: ["Vakuu", "바쿠"] },
] as const satisfies readonly {
  affiliation: EpochAffiliation;
  id: string;
  names: readonly string[];
}[];

const GENERAL_ANCIENTS_EPOCH_IDS = new Set(["RELIC2_EPOCH"]);

const EPOCH_UNLOCK_EVENT_IDS: Partial<Record<string, string>> = {
  EVENT1_EPOCH: "TRASH_HEAP",
  EVENT2_EPOCH: "REFLECTIONS",
  EVENT3_EPOCH: "COLORFUL_PHILOSOPHERS",
};

function inferEpochPrimaryAffiliation(kor: RawEpoch): EpochAffiliation {
  const storyAffiliation = kor.story_id ? EPOCH_CHARACTER_STORY_IDS[kor.story_id] : undefined;
  if (storyAffiliation) return storyAffiliation;

  if (kor.story_id === "Magnum_Opus") return "world";
  if (kor.story_id === "Reopening") return "reopening";
  if (kor.story_id === "Tales_From_The_Spire") return "spire";
  return "unknown";
}

function inferEpochAffiliations(kor: RawEpoch, eng: RawEpoch): EpochAffiliation[] {
  const affiliations = new Set<EpochAffiliation>([inferEpochPrimaryAffiliation(kor)]);
  const source = [
    kor.id,
    kor.title,
    kor.description,
    kor.unlock_info,
    kor.unlock_text,
    eng.id,
    eng.title,
    eng.description,
    eng.unlock_info,
    eng.unlock_text,
  ].filter(Boolean).join(" ").toLowerCase();

  for (const ancient of EPOCH_ANCIENT_AFFILIATIONS) {
    if (
      GENERAL_ANCIENTS_EPOCH_IDS.has(kor.id) ||
      ancient.id === kor.id.replace(/_EPOCH$/, "") ||
      ancient.names.some((name) => source.includes(name.toLowerCase()))
    ) {
      affiliations.add(ancient.affiliation);
    }
  }

  return Array.from(affiliations);
}

function inferEpochUnlockConditions(kor: RawEpoch, eng: RawEpoch): EpochUnlockCondition[] {
  const conditions = new Set<EpochUnlockCondition>();
  const source = [kor.unlock_info, eng.unlock_info].filter(Boolean).join(" ").toLowerCase();
  const plainSource = stripCodexMarkup(source);

  if (plainSource.includes("accumulating score") || plainSource.includes("점수")) conditions.add("score");
  if (/play (a|one|single) run/.test(plainSource) || plainSource.includes("도전")) conditions.add("play_run");
  if (
    plainSource.includes("every character") ||
    plainSource.includes("all characters") ||
    plainSource.includes("모든 캐릭터")
  ) {
    conditions.add("all_characters");
  }
  if (/act\s*1|1막/.test(plainSource)) conditions.add("beat_act1");
  if (/act\s*2|2막/.test(plainSource)) conditions.add("beat_act2");
  if (/act\s*3|3막/.test(plainSource)) conditions.add("beat_act3");
  if (plainSource.includes("elites") || plainSource.includes("엘리트")) conditions.add("kill_elites");
  if (plainSource.includes("bosses") || plainSource.includes("보스")) conditions.add("kill_bosses");
  if (plainSource.includes("ascension") || plainSource.includes("승천")) conditions.add("ascension");
  if (plainSource.includes("all other") && plainSource.includes("ancients")) conditions.add("encounter_ancients");

  return Array.from(conditions);
}

function inferEpochUnlockRewards(kor: RawEpoch, eng: RawEpoch): EpochUnlockReward[] {
  const rewards = new Set<EpochUnlockReward>();
  if (kor.unlocks_cards.length > 0) rewards.add("card");
  if (kor.unlocks_relics.length > 0) rewards.add("relic");
  if (kor.unlocks_potions.length > 0) rewards.add("potion");
  if (kor.expands_timeline.length > 0) rewards.add("timeline");

  const source = [
    kor.unlock_text,
    eng.unlock_text,
  ].filter(Boolean).join(" ").toLowerCase();

  if (source.includes("플레이 가능한 캐릭터") || source.includes("playable character")) rewards.add("character");
  if (source.includes("고대의 존재 해금") || source.includes("unlocked ancient")) rewards.add("ancient");
  if (source.includes("이벤트 해금") || source.includes("unlocked event")) rewards.add("event");
  if (source.includes("게임 모드 해금") || source.includes("unlocked game mode")) rewards.add("mode");
  if (source.includes("교체되는 1막") || source.includes("location") || source.includes("act")) rewards.add("act");
  if (source.includes("승천") || source.includes("ascension")) rewards.add("ascension");
  if (source.includes("아직 알 수 없습니다") || source.includes("not yet known")) rewards.add("unknown");
  if (rewards.size === 0) rewards.add("none");

  return Array.from(rewards);
}

function mapEpoch(
  kor: RawEpoch,
  eng: RawEpoch,
  selected: RawEpoch,
  eraMeta: Map<string, { name: string | null; year: string | null }>,
  unlockNames: EpochUnlockNameMaps,
  englishUnlockNames: EpochUnlockNameMaps,
  imageFiles: Set<string>,
  betaImageFiles: Set<string>,
): CodexEpoch {
  const group = epochEraGroup(kor.era);
  const meta = eraMeta.get(group);
  const imageKey = kor.id.toLowerCase();
  return {
    id: kor.id,
    name: selected.title,
    nameEn: eng.title,
    description: normalizeEpochMarkup(selected.description),
    descriptionEn: normalizeEpochMarkup(eng.description),
    era: kor.era,
    eraGroup: group,
    eraName: selected.era_name ?? meta?.name ?? null,
    eraYear: selected.era_year ?? meta?.year ?? null,
    eraPosition: kor.era_position,
    sortOrder: kor.sort_order,
    storyId: kor.story_id,
    affiliation: inferEpochPrimaryAffiliation(kor),
    affiliations: inferEpochAffiliations(kor, eng),
    unlockInfo: renderEpochUnlockInfo(selected.unlock_info),
    unlockInfoEn: renderEpochUnlockInfo(eng.unlock_info),
    unlockText: selected.unlock_text ? renderEpochUnlockText(selected.unlock_text, kor, unlockNames) : null,
    unlockTextEn: eng.unlock_text ? renderEpochUnlockText(eng.unlock_text, kor, englishUnlockNames) : null,
    unlockConditions: inferEpochUnlockConditions(kor, eng),
    unlockRewards: inferEpochUnlockRewards(kor, eng),
    unlocksCards: kor.unlocks_cards ?? [],
    unlocksRelics: kor.unlocks_relics ?? [],
    unlocksPotions: kor.unlocks_potions ?? [],
    expandsTimeline: kor.expands_timeline ?? [],
    // New epochs can ship with placeholder art only (v0.113.0); show it until official art lands.
    imageUrl: imageFiles.has(imageKey)
      ? `/images/sts2/epochs/${imageKey}.webp`
      : betaImageFiles.has(imageKey) ? `/images/sts2/epochs-beta/${imageKey}.webp` : null,
    betaImageUrl: betaImageFiles.has(imageKey) ? `/images/sts2/epochs-beta/${imageKey}.webp` : null,
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

function localizedEpoch(
  kor: RawEpoch,
  eng: RawEpoch,
  epochText: GameLocalizationTable,
  englishEpochText: GameLocalizationTable,
  eraText: GameLocalizationTable,
  englishEraText: GameLocalizationTable,
  gameLocale: GameLocale,
): RawEpoch {
  const id = kor.id;
  const base = gameLocale === "kor" ? kor : eng;
  const eraKey = `${epochEraGroup(kor.era).toUpperCase()}0`;

  return {
    ...base,
    id,
    title: localizedGameText(
      epochText,
      englishEpochText,
      `${id}.title`,
      kor.title,
      eng.title,
      gameLocale,
    ),
    description: localizedGameText(
      epochText,
      englishEpochText,
      `${id}.description`,
      kor.description,
      eng.description,
      gameLocale,
    ),
    era_name: localizedNullableGameText(
      eraText,
      englishEraText,
      `${eraKey}.name`,
      kor.era_name,
      eng.era_name,
      gameLocale,
    ),
    era_year: localizedNullableGameText(
      eraText,
      englishEraText,
      `${eraKey}.year`,
      kor.era_year,
      eng.era_year,
      gameLocale,
    ),
    unlock_info: localizedGameText(
      epochText,
      englishEpochText,
      `${id}.unlockInfo`,
      kor.unlock_info,
      eng.unlock_info,
      gameLocale,
    ),
    unlock_text: localizedNullableGameText(
      epochText,
      englishEpochText,
      `${id}.unlockText`,
      kor.unlock_text,
      eng.unlock_text,
      gameLocale,
    ),
  };
}

function buildEpochUnlockNameMaps(
  korPotions: RawPotion[],
  engPotions: RawPotion[],
  korEvents: RawEvent[],
  engEvents: RawEvent[],
  potionText: GameLocalizationTable,
  englishPotionText: GameLocalizationTable,
  eventText: GameLocalizationTable,
  englishEventText: GameLocalizationTable,
  gameLocale: GameLocale,
): EpochUnlockNameMaps {
  const engPotionById = new Map(engPotions.map((potion) => [potion.id, potion]));
  const potions = new Map<string, string>();
  for (const kor of korPotions) {
    const eng = engPotionById.get(kor.id) ?? kor;
    potions.set(
      kor.id,
      localizedGameText(
        potionText,
        englishPotionText,
        `${kor.id}.title`,
        kor.name,
        eng.name,
        gameLocale,
      ),
    );
  }

  const korEventById = new Map(korEvents.map((event) => [event.id, event]));
  const engEventById = new Map(engEvents.map((event) => [event.id, event]));
  const events = new Map<string, string>();
  for (const eventId of Object.values(EPOCH_UNLOCK_EVENT_IDS).filter((id): id is string => Boolean(id))) {
    const kor = korEventById.get(eventId);
    const eng = engEventById.get(eventId) ?? kor;
    events.set(
      eventId,
      localizedGameText(
        eventText,
        englishEventText,
        `${eventId}.title`,
        kor?.name ?? eng?.name ?? eventId,
        eng?.name ?? kor?.name ?? eventId,
        gameLocale,
      ),
    );
  }

  return { potions, events };
}

export async function getCodexEpochs(opts?: { gameLocale?: GameLocale }): Promise<CodexEpoch[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [
    korEpochs,
    engEpochs,
    korPotions,
    engPotions,
    korEvents,
    engEvents,
    epochText,
    englishEpochText,
    eraText,
    englishEraText,
    potionText,
    englishPotionText,
    eventText,
    englishEventText,
    imageFiles,
    betaImageFiles,
  ] = await Promise.all([
    readJson<RawEpoch[]>("kor/epochs.json"),
    readJson<RawEpoch[]>("eng/epochs.json"),
    readJson<RawPotion[]>("kor/potions.json"),
    readJson<RawPotion[]>("eng/potions.json"),
    readJson<RawEvent[]>("kor/events.json"),
    readJson<RawEvent[]>("eng/events.json"),
    readGameLocalizationTable(gameLocale, "epochs"),
    readGameLocalizationTable("eng", "epochs"),
    readGameLocalizationTable(gameLocale, "eras"),
    readGameLocalizationTable("eng", "eras"),
    readGameLocalizationTable(gameLocale, "potions"),
    readGameLocalizationTable("eng", "potions"),
    readGameLocalizationTable(gameLocale, "events"),
    readGameLocalizationTable("eng", "events"),
    scanImageSlugs("epochs"),
    scanImageSlugs("epochs-beta"),
  ]);

  const engById = new Map(engEpochs.map((epoch) => [epoch.id, epoch]));
  const selectedEpochs = korEpochs.map((kor) => {
    const eng = engById.get(kor.id) ?? kor;
    return localizedEpoch(kor, eng, epochText, englishEpochText, eraText, englishEraText, gameLocale);
  });
  const selectedById = new Map(selectedEpochs.map((epoch) => [epoch.id, epoch]));
  const eraMeta = new Map<string, { name: string | null; year: string | null }>();
  for (const epoch of selectedEpochs) {
    const group = epochEraGroup(epoch.era);
    const current = eraMeta.get(group);
    eraMeta.set(group, {
      name: current?.name ?? epoch.era_name ?? null,
      year: current?.year ?? epoch.era_year ?? null,
    });
  }
  const unlockNames = buildEpochUnlockNameMaps(
    korPotions,
    engPotions,
    korEvents,
    engEvents,
    potionText,
    englishPotionText,
    eventText,
    englishEventText,
    gameLocale,
  );
  const englishUnlockNames = buildEpochUnlockNameMaps(
    korPotions,
    engPotions,
    korEvents,
    engEvents,
    englishPotionText,
    englishPotionText,
    englishEventText,
    englishEventText,
    "eng",
  );

  return korEpochs
    .map((kor) => {
      const eng = engById.get(kor.id) ?? kor;
      const selected = selectedById.get(kor.id) ?? localizedEpoch(
        kor,
        eng,
        epochText,
        englishEpochText,
        eraText,
        englishEraText,
        gameLocale,
      );
      return mapEpoch(kor, eng, selected, eraMeta, unlockNames, englishUnlockNames, imageFiles, betaImageFiles);
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

type EventDisplayVars = Record<string, string | number>;

function localizedEventPlaceholder(gameLocale: GameLocale, ko: string, en: string): string {
  return gameLocale === "kor" ? ko : en;
}

function eventDisplayVars(eventId: string, gameLocale: GameLocale, relics?: GameLocalizationTable): EventDisplayVars {
  // RelicModel.DynamicEventDescription: `eventDescription`, else `description`, with the relic's vars baked.
  const relicEventText = (relicId: string, relicVars: EventDisplayVars) => relics
    ? bakeDescription(gameText(relics, `${relicId}.eventDescription`, gameText(relics, `${relicId}.description`, "")), relicVars)
    : "";
  const randomRelic = localizedEventPlaceholder(gameLocale, "무작위 유물", "a random Relic");
  const randomPotion = localizedEventPlaceholder(gameLocale, "무작위 포션", "a random Potion");

  switch (eventId) {
    case "BATTLEWORN_DUMMY":
      return {
        Setting1Hp: 75,
        Setting2Hp: 150,
        Setting3Hp: 300,
      };
    case "DOLL_ROOM":
      return {
        TakeTimeHpLoss: 5,
        ExamineHpLoss: 15,
        RelicName: localizedEventPlaceholder(gameLocale, "인형 유물", "a Doll Relic"),
      };
    case "MORPHIC_GROVE":
      return {
        IsMultiplayer: 0,
        MaxHp: 5,
      };
    case "RANWID_THE_ELDER":
      return {
        Gold: 100,
        Potion: localizedEventPlaceholder(gameLocale, "포션", "Potion"),
        Relic: localizedEventPlaceholder(gameLocale, "유물", "Relic"),
      };
    case "RELIC_TRADER":
      return {
        TopRelicOwned: localizedEventPlaceholder(gameLocale, "보유 유물", "one of your Relics"),
        TopRelicNew: randomRelic,
        MiddleRelicOwned: localizedEventPlaceholder(gameLocale, "보유 유물", "one of your Relics"),
        MiddleRelicNew: randomRelic,
        BottomRelicOwned: localizedEventPlaceholder(gameLocale, "보유 유물", "one of your Relics"),
        BottomRelicNew: randomRelic,
      };
    case "STONE_OF_ALL_TIME":
      return {
        DrinkRandomPotion: randomPotion,
        DrinkMaxHpGain: 10,
        PushHpLoss: 6,
        PushVigorousAmount: 8,
      };
    case "MUSEUM_OF_TORTURE":
      // Rolls one of Obsidian Vice / Thumbscrew / Tormentous Collar; the option hover lists all three.
      return {
        MaxHp: 10,
        Relic: localizedEventPlaceholder(gameLocale, "고문 도구", "a torture device"),
      };
    case "THERMAE_NONUPEIPE":
      // Rolls one of Nonupeipe's relics (except Looming Fruit); the option hover lists them.
      return {
        ThermalBathsCost: 88,
        DrinkHpLoss: 31,
        DrinkGuiltyCount: 3,
        BathTowelDescription: relicEventText("BATH_TOWEL", { Heal: 8 }),
        BathRobesDescription: relicEventText("BATH_ROBES", {}),
        DrinkRelicName: localizedEventPlaceholder(gameLocale, "노누파이페의 유물", "a Nonupeipe Relic"),
      };
    case "WUPPY_IN_TROUBLE":
      // HpLoss = 5% of current HP (WuppyInTrouble.GetHpLoss).
      return {
        ImmediateWuppyHp: 60,
        CautiousWuppyHp: 30,
        HpLoss: localizedEventPlaceholder(gameLocale, "현재의 5%", "5% of current"),
      };
    case "TABLET_OF_TRUTH":
      return {
        SmashHPGain: 20,
        DecipherMaxHpLoss: 3,
      };
    case "TRIAL":
      return {
        EntrantNumber: "???",
      };
    case "WHISPERING_HOLLOW":
      return {
        Gold: 35,
        HpLoss: 9,
      };
    case "WATERLOGGED_SCRIPTORIUM":
      return {
        Gold: 55,
        PricklySpongeGold: 120, // v0.113.0: 99 -> 120
        Cards: 2,
      };
    case "WELCOME_TO_WONGOS":
      return {
        BargainBinCost: 100,
        FeaturedItemCost: 200,
        MysteryBoxCost: 300,
        MysteryBoxCombatCount: 5,
        MysteryBoxRelicCount: 3,
        RandomRelic: randomRelic,
        WongoPointAmount: 0,
        RemainingWongoPointAmount: 0,
        TotalWongoBadgeAmount: 0,
      };
    default:
      return {};
  }
}

function resolveEventText(localized: string, renderedFallback: string, vars: EventDisplayVars = {}): string {
  // Pre-rendered data/sts2/*/events.json leaves runtime-rolled vars as [Name] (locales without event text fall back to it).
  const fillRolled = (text: string) => text.replace(/\[([A-Z][a-z]\w*)\]/g, (m, key: string) => (key in vars ? String(vars[key]) : m));
  const normalized = fillRolled(normalizeEventMarkup(localized));
  const fallback = fillRolled(normalizeEventMarkup(renderedFallback));
  if (
    hasEventSmartTemplate(normalized) &&
    Object.keys(vars).length === 0 &&
    fallback &&
    !hasEventSmartTemplate(fallback)
  ) {
    return fallback;
  }
  return bakeDescription(normalized, vars);
}

const FUTURE_POTION_RARITY_KEYS: Record<string, string> = {
  일반: "COMMON",
  고급: "UNCOMMON",
  희귀: "RARE",
  이벤트: "EVENT",
  토큰: "TOKEN",
};

const FUTURE_POTION_CARD_TYPE_KEYS: Record<string, string> = {
  공격: "ATTACK",
  스킬: "SKILL",
  파워: "POWER",
};

// The game has one POTION option and fills in the rarity and type at runtime.
// The Compendium lists every combination, in the words of the page's locale.
function buildFuturePotionOptions(
  gameEvents: GameLocalizationTable,
  gameplay: GameLocalizationTable,
): LocalizedFuturePotionOption[] {
  const baseKey = "THE_FUTURE_OF_POTIONS.pages.INITIAL.options.POTION";
  const title = gameText(gameEvents, `${baseKey}.title`, "");
  const description = gameText(gameEvents, `${baseKey}.description`, "");
  return FUTURE_OF_POTIONS_CHOICES.map((choice) => {
    const potionKey = FUTURE_POTION_RARITY_KEYS[choice.potionRarity];
    const cardRarity = gameText(gameplay, `CARD_RARITY.${FUTURE_POTION_RARITY_KEYS[choice.cardRarity]}`, choice.cardRarity);
    const cardType = gameText(gameplay, `CARD_TYPE.${FUTURE_POTION_CARD_TYPE_KEYS[choice.cardType]}`, choice.cardType);
    const potionRarity = gameText(gameplay, `CARD_RARITY.${potionKey}`, choice.potionRarity);
    return {
      id: choice.id,
      title: `${bakeDescription(title, { Rarity: potionRarity })}: ${cardType}`,
      description: bakeDescription(description, { Potion: "{Potion}", Rarity: cardRarity, Type: cardType }),
      potionLabel: gameText(gameplay, `POTION_RARITY.${potionKey}`, choice.potionRarity),
    };
  });
}

function mapEventOptions(
  eventId: string,
  pageId: string,
  opts: RawEventOption[] | null,
  fallbackOpts: RawEventOption[] | null,
  gameEvents: GameLocalizationTable,
  vars: EventDisplayVars,
): EventOption[] | null {
  if (!opts || opts.length === 0) return null;
  const fallbackById = new Map((fallbackOpts ?? []).map((o) => [o.id, o]));
  return opts.map((o) => {
    const fallback = fallbackById.get(o.id) ?? o;
    const baseKey = `${eventId}.pages.${pageId}.options.${o.id}`;
    const title = gameText(gameEvents, `${baseKey}.title`, fallback.title);
    const description = gameText(gameEvents, `${baseKey}.description`, fallback.description);
    return {
      id: o.id,
      title: resolveEventText(title, fallback.title, vars),
      description: resolveEventText(description, fallback.description, vars),
    };
  });
}

function mapEventPages(
  eventId: string,
  pages: RawEventPage[] | null,
  fallbackPages: RawEventPage[] | null,
  gameEvents: GameLocalizationTable,
  vars: EventDisplayVars,
): EventPage[] | null {
  if (!pages || pages.length === 0) return null;
  const fallbackById = new Map((fallbackPages ?? []).map((p) => [p.id, p]));
  return pages.map((p) => {
    const fallback = fallbackById.get(p.id) ?? p;
    const description = gameNullableText(
      gameEvents,
      `${eventId}.pages.${p.id}.description`,
      fallback.description,
    );
    return {
      id: p.id,
      description: description === null
        ? null
        : resolveEventText(description, fallback.description ?? description, vars),
      options: mapEventOptions(eventId, p.id, p.options, fallback.options, gameEvents, vars),
    };
  });
}

function mapEvent(
  kor: RawEvent,
  eng: RawEvent,
  imageFiles: Set<string>,
  gameEvents: GameLocalizationTable,
  gameLocale: GameLocale,
  gameRelics?: GameLocalizationTable,
  engRelics?: GameLocalizationTable,
): CodexEvent {
  const key = kor.id.toLowerCase();
  const imageUrl = imageFiles.has(key) ? `/images/sts2/events/${key}.webp` : null;
  const fallbackEvent = gameLocale === "kor" ? kor : eng;
  const fallbackInitialPage = fallbackEvent.pages?.find((p) => p.id === "INITIAL") ?? null;
  const fallbackDescription = fallbackInitialPage?.description ?? fallbackEvent.description;
  const engInitialPage = eng.pages?.find((p) => p.id === "INITIAL") ?? null;
  const fallbackDescriptionEn = engInitialPage?.description ?? eng.description;
  const localizedDescription = gameText(
    gameEvents,
    `${kor.id}.pages.INITIAL.description`,
    gameText(gameEvents, `${kor.id}.description`, fallbackDescription),
  );
  const vars = eventDisplayVars(kor.id, gameLocale, gameRelics);
  const varsEn = eventDisplayVars(kor.id, "eng", engRelics);
  return {
    id: kor.id,
    name: gameTitleText(gameEvents, `${kor.id}.title`, kor.name, eng.name, gameLocale),
    nameEn: eng.name,
    description: resolveEventText(localizedDescription, fallbackDescription, vars),
    descriptionEn: resolveEventText(fallbackDescriptionEn, fallbackDescriptionEn, varsEn),
    act: (kor.act as EventAct | null),
    acts: (kor.acts as EventAct[] | null | undefined) ?? null,
    options: mapEventOptions(kor.id, "INITIAL", kor.options, fallbackInitialPage?.options ?? fallbackEvent.options, gameEvents, vars),
    pages: mapEventPages(kor.id, kor.pages, fallbackEvent.pages, gameEvents, vars),
    imageUrl,
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

export async function getCodexEvents(opts?: { gameLocale?: GameLocale }): Promise<CodexEvent[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [korEvents, engEvents, imgFiles, gameEvents, gameplay, gameRelics, engRelics] = await Promise.all([
    readJson<RawEvent[]>("kor/events.json"),
    readJson<RawEvent[]>("eng/events.json"),
    scanImageSlugs("events"),
    readGameLocalizationTable(gameLocale, "events"),
    readGameLocalizationTable(gameLocale, "gameplay_ui"),
    readGameLocalizationTable(gameLocale, "relics"),
    readGameLocalizationTable("eng", "relics"),
  ]);

  const engById = new Map(engEvents.map((e) => [e.id, e]));

  return korEvents
    .filter((e) => {
      // Exclude ancients (have image_url pointing to ancients assets)
      if (e.image_url?.includes("/ancients/")) return false;
      // Exclude placeholder events with no description
      if (!e.description) return false;
      return true;
    })
    .map((kor) => {
      const eng = engById.get(kor.id) ?? kor;
      const event = mapEvent(kor, eng, imgFiles, gameEvents, gameLocale, gameRelics, engRelics);
      return kor.id === FUTURE_OF_POTIONS_EVENT_ID && gameLocale !== "kor"
        ? { ...event, futurePotionOptions: buildFuturePotionOptions(gameEvents, gameplay) }
        : event;
    });
}

function ancientTalkGroup(group: string): string {
  if (group === "Returning") return "ANY";
  if (group === "First Visit") return "firstVisitEver";
  return group.toUpperCase();
}

function ancientTalkSpeaker(speaker: "ancient" | "character"): string {
  return speaker === "character" ? "char" : "ancient";
}

function ancientCharacterGender(group: string): string {
  switch (group) {
    case "Silent":
    case "Necrobinder":
      return "feminine";
    case "Defect":
    // The Fool is CharacterGender.Tree; speakers default to the neutral guess.
    case "Fool":
    case "First Visit":
    case "Returning":
      return "neutral";
    case "Ironclad":
    case "Regent":
    default:
      return "masculine";
  }
}

function renderAncientText(text: string, group: string): string {
  return bakeDescription(text, { characterGender: ancientCharacterGender(group) })
    .replace(/\[\/?font_size(?:=[^\]]*)?\]/g, "");
}

function mapAncient(
  kor: RawEvent,
  eng: RawEvent,
  gameAncients: GameLocalizationTable,
  gameLocale: GameLocale,
  sceneAsset: AncientSceneAsset,
  spineAsset: MonsterSpineAsset | null,
): CodexAncient {
  const key = kor.id.toLowerCase();
  const imageUrl = `/images/sts2/ancients/${key}.webp`;

  const dialogue: CodexAncient["dialogue"] = {};
  if (kor.dialogue) {
    for (const [charKey, lines] of Object.entries(kor.dialogue)) {
      const group = ancientTalkGroup(charKey);
      const localizedLines: AncientDialogueLine[] = (lines as RawDialogueLine[]).map((l) => {
        const nextLabel = gameAncients[`${kor.id}.talk.${group}.${l.order}.next`];
        return {
          order: l.order,
          speaker: l.speaker as "ancient" | "character",
          text: renderAncientText(
            gameText(
              gameAncients,
              `${kor.id}.talk.${group}.${l.order}.${ancientTalkSpeaker(l.speaker as "ancient" | "character")}`,
              l.text,
            ),
            charKey,
          ),
          ...(nextLabel ? { nextLabel: renderAncientText(nextLabel, charKey) } : {}),
        };
      });
      dialogue[charKey] = groupAncientDialogueLines(localizedLines);
    }
  }

  return {
    id: kor.id,
    name: gameTitleText(gameAncients, `${kor.id}.title`, kor.name, eng.name, gameLocale),
    nameEn: eng.name,
    epithet: gameText(gameAncients, `${kor.id}.epithet`, kor.epithet ?? ""),
    epithetEn: eng.epithet ?? "",
    description: renderAncientText(
      gameText(
        gameAncients,
        `${kor.id}.talk.firstVisitEver.0-0.ancient`,
        kor.description,
      ),
      "First Visit",
    ),
    descriptionEn: renderAncientText(eng.description, "First Visit"),
    act: (kor.act as EventAct) ?? null,
    relicIds: kor.relics ?? [],
    dialogue,
    imageUrl,
    sceneAsset,
    spineAsset,
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

export async function getCodexAncients(opts?: { gameLocale?: GameLocale }): Promise<CodexAncient[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [korEvents, engEvents, gameAncients, sceneAssets, spineAssets] = await Promise.all([
    readJson<RawEvent[]>("kor/events.json"),
    readJson<RawEvent[]>("eng/events.json"),
    readGameLocalizationTable(gameLocale, "ancients"),
    readJson<AncientSceneAsset[]>("ancient-scene-assets.json"),
    getCodexAncientSpineAssets(),
  ]);

  const engById = new Map(engEvents.map((e) => [e.id, e]));
  const sceneAssetById = new Map(sceneAssets.map((asset) => [asset.id, asset]));
  const spineAssetById = new Map(spineAssets.map((asset) => [asset.id, asset]));

  return korEvents
    .filter((e) => e.type === "Ancient")
    .map((kor) => {
      const eng = engById.get(kor.id) ?? kor;
      const sceneAsset = sceneAssetById.get(kor.id);
      if (!sceneAsset) throw new Error(`Missing Ancient scene asset: ${kor.id}`);
      return mapAncient(kor, eng, gameAncients, gameLocale, sceneAsset, spineAssetById.get(kor.id) ?? null);
    });
}

// Raw STS2 JSON monster shape
interface RawMonsterMove {
  id: string;
  name: string;
  action_types?: MonsterActionType[];
  intents?: string[];
  intent_details?: RawMonsterMoveIntentDetail[];
  power_applications?: RawMonsterMovePowerApplication[];
  card_applications?: RawMonsterMoveCardApplication[];
}

interface RawMonsterMoveIntentDetail {
  type: string;
  damage_key?: string | null;
  block_key?: string | null;
  repeat?: RawDamageValue | null;
  repeat_expression?: string | null;
}

interface RawMonsterMovePowerApplication {
  power_id: string;
  target: MonsterMovePowerTarget;
  amount: RawDamageValue | null;
}

interface RawMonsterMoveCardApplication {
  card_id: string;
  amount: RawDamageValue | null;
}

interface RawDamageValue {
  normal: number | null;
  ascension: number | null;
}

interface RawMonster {
  id: string;
  name: string;
  type: string;
  min_hp: number | null;
  max_hp: number | null;
  min_hp_ascension: number | null;
  max_hp_ascension: number | null;
  show_in_compendium?: boolean;
  moves: RawMonsterMove[];
  bestiary_moves?: RawMonsterMove[];
  initial_power_applications?: RawMonsterMovePowerApplication[];
  move_graph?: MonsterMoveGraph | null;
  damage_values: Record<string, RawDamageValue> | null;
  block_values: Record<string, RawDamageValue> | null;
  image_url: string | null;
  introducedInPatch?: string;
  deprecated?: boolean;
  deprecatedInPatch?: string;
}

type MonsterPowerDisplay = Pick<MonsterMovePowerApplication, "powerId" | "powerName" | "powerNameEn" | "powerType" | "imageUrl">;
type MonsterCardDisplay = Pick<MonsterMoveCardApplication, "cardId" | "cardName" | "cardNameEn" | "cardType" | "cardRarity" | "cardColor" | "imageUrl">;

const MONSTER_IMAGE_OVERRIDES: Record<string, string> = {
  FAKE_MERCHANT_MONSTER: "/images/sts2/npcs/fake_merchant.webp",
  DECIMILLIPEDE_SEGMENT: "/images/sts2/monsters-render/decimillipede.webp",
};

function buildMonsterPowerDisplays(korPowers: RawPower[], engPowers: RawPower[]): Map<string, MonsterPowerDisplay> {
  const engById = new Map(engPowers.map((power) => [power.id, power]));

  return new Map(
    korPowers.map((power) => {
      const eng = engById.get(power.id) ?? power;
      return [
        power.id,
        {
          powerId: power.id,
          powerName: power.name,
          powerNameEn: eng.name,
          powerType: power.type as MonsterPowerDisplay["powerType"],
          imageUrl: spireCodexImageToLocal(power.image_url),
        },
      ];
    }),
  );
}

function buildMonsterCardDisplays(korCards: RawCard[], engCards: RawCard[]): Map<string, MonsterCardDisplay> {
  const engById = new Map(engCards.map((card) => [card.id, card]));

  return new Map(
    korCards.map((card) => {
      const eng = engById.get(card.id) ?? card;
      return [
        card.id,
        {
          cardId: card.id,
          cardName: card.name,
          cardNameEn: eng.name,
          cardType: card.type as CardTypeKo,
          cardRarity: card.rarity as CardRarityKo,
          cardColor: card.color as CardColor,
          imageUrl: spireCodexImageToLocal(card.image_url),
        },
      ];
    }),
  );
}

function getMonsterCardApplicationKind(
  monsterId: string,
  moveId: string,
  cardId: string,
): MonsterMoveCardApplication["applicationKind"] {
  if (monsterId === "AEONGLASS" && moveId === "INCREASING_INTENSITY" && cardId === "WITHER") {
    return "upgrade";
  }
  return "add";
}

function mapMonster(
  kor: RawMonster,
  eng: RawMonster,
  monsterImages: Set<string>,
  bossImages: Set<string>,
  gameMonsters: GameLocalizationTable,
  gameBestiary: GameLocalizationTable,
  engBestiary: GameLocalizationTable,
  gameLocale: GameLocale,
  spineAssets: Map<string, MonsterSpineAsset>,
  phobiaModeAssets: Map<string, MonsterPhobiaModeAsset>,
  powerDisplays: Map<string, MonsterPowerDisplay>,
  cardDisplays: Map<string, MonsterCardDisplay>,
): CodexMonster {
  const placeholderArt = hasPlaceholderBestiaryArt(kor.id);
  const spineAsset = placeholderArt ? null : (spineAssets.get(kor.id) ?? null);
  const phobiaModeAsset = phobiaModeAssets.get(kor.id) ?? null;
  const phobiaModeImageUrl = phobiaModeAsset?.imageUrl ?? null;
  // Bestiary-only moves (STUNNED, WAKE_UP) have their English names only in
  // eng bestiary_moves; combat moves win when an id is in both.
  const engMovesById = new Map(
    [...(eng.bestiary_moves ?? []), ...eng.moves].map((move) => [move.id, move]),
  );
  const mapPowerApplications = (applications: RawMonsterMovePowerApplication[] | undefined): MonsterMovePowerApplication[] =>
    (applications ?? []).map((application) => {
      const display = powerDisplays.get(application.power_id);
      return {
        powerId: application.power_id,
        powerName: display?.powerName ?? application.power_id,
        powerNameEn: display?.powerNameEn ?? application.power_id,
        powerType: display?.powerType ?? "None",
        target: application.target,
        amount: application.amount,
        imageUrl: display?.imageUrl ?? `/images/sts2/powers/${application.power_id.toLowerCase()}_power.webp`,
      };
    });
  const mapMoves = (rawMoves: RawMonsterMove[]): MonsterMove[] => rawMoves.map((km) => {
    const em = engMovesById.get(km.id);
    return {
      id: km.id,
      name: monsterMoveTitleText(
        gameMonsters,
        kor.id,
        km.id,
        gameTitleFallback(km.name, em?.name ?? km.name, gameLocale),
        gameLocale,
      ),
      nameEn: em?.name ?? km.name,
      kind: "move",
      actionTypes: km.action_types ?? [],
      intents: km.intents ?? [],
      intentDetails: (km.intent_details ?? []).map((intent) => ({
        type: intent.type,
        damageKey: intent.damage_key ?? null,
        blockKey: intent.block_key ?? null,
        repeat: intent.repeat ?? null,
        repeatExpression: intent.repeat_expression ?? null,
      })),
      powerApplications: mapPowerApplications(km.power_applications),
      cardApplications: (km.card_applications ?? []).map((application) => {
        const display = cardDisplays.get(application.card_id);
        return {
          cardId: application.card_id,
          cardName: display?.cardName ?? application.card_id,
          cardNameEn: display?.cardNameEn ?? application.card_id,
          cardType: display?.cardType ?? "상태이상",
          cardRarity: display?.cardRarity ?? "상태이상",
          cardColor: display?.cardColor ?? "status",
          applicationKind: getMonsterCardApplicationKind(kor.id, km.id, application.card_id),
          amount: application.amount,
          imageUrl: display?.imageUrl ?? `/images/sts2/cards/${application.card_id.toLowerCase()}.webp`,
        };
      }),
    };
  });

  const moves = mapMoves(kor.moves);
  const bestiaryMoves = [
    ...mapMoves(kor.bestiary_moves ?? kor.moves),
    ...buildBestiaryAnimationMoves(spineAsset, gameBestiary, engBestiary),
  ];
  const initialPowerApplications = mapPowerApplications(kor.initial_power_applications);

  // Map damage values
  const damageValues: Record<string, DamageValue> | null = kor.damage_values
    ? Object.fromEntries(
        Object.entries(kor.damage_values).map(([k, v]) => [
          k,
          { normal: v.normal, ascension: v.ascension },
        ]),
      )
    : null;

  // Resolve images separately:
  // imageUrl = Spine render (512x512 portrait) from monsters-render/ dir
  // bossImageUrl = boss encounter token icon from bosses/ dir
  const idLower = kor.id.toLowerCase();
  const imageSlug = resolveMonsterRenderSlug(idLower, kor.image_url, monsterImages);
  const imageUrl = !placeholderArt
    ? MONSTER_IMAGE_OVERRIDES[kor.id] ?? (imageSlug ? `/images/sts2/monsters-render/${imageSlug}.webp` : null)
    : null;
  const bossImageUrl = bossImages.has(`${idLower}_boss`)
    ? `/images/sts2/bosses/${idLower}_boss.webp`
    : null;

  return {
    id: kor.id,
    name: gameTitleText(gameMonsters, `${kor.id}.name`, kor.name, eng.name, gameLocale),
    nameEn: eng.name,
    type: kor.type as MonsterType,
    showInCompendium: (kor.show_in_compendium ?? true) || getForcedBestiaryAct(kor.id) !== null,
    minHp: kor.min_hp,
    maxHp: kor.max_hp,
    minHpAscension: kor.min_hp_ascension,
    maxHpAscension: kor.max_hp_ascension,
    moves,
    bestiaryMoves,
    initialPowerApplications,
    moveGraph: kor.move_graph ?? null,
    damageValues: damageValues,
    blockValues: kor.block_values,
    imageUrl,
    bossImageUrl,
    phobiaModeImageUrl,
    phobiaModePartImageUrls: phobiaModeAsset?.partImageUrls ?? null,
    phobiaModeScene: phobiaModeAsset?.scene ?? null,
    phobiaModePartScenes: phobiaModeAsset?.partScenes ?? null,
    spineAsset,
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

function resolveMonsterRenderSlug(
  idLower: string,
  rawImageUrl: string | null,
  monsterImages: Set<string>,
): string | null {
  if (monsterImages.has(idLower)) return idLower;

  const rawSlug = rawImageUrl?.split("/").pop()?.replace(/\.png$/, "") ?? null;
  if (rawSlug && monsterImages.has(rawSlug)) return rawSlug;

  return null;
}

function buildBestiaryAnimationMoves(
  spineAsset: MonsterSpineAsset | null,
  gameBestiary: GameLocalizationTable,
  engBestiary: GameLocalizationTable,
): MonsterMove[] {
  if (!spineAsset) return [];

  return spineAsset.bestiaryAnimations.map((animationId) => ({
    id: animationId,
    name: gameText(gameBestiary, `ACTION_NAME.${animationId}`, animationId),
    nameEn: gameText(engBestiary, `ACTION_NAME.${animationId}`, animationId),
    kind: "animation",
    animationId,
    actionTypes: [],
    intents: [],
    intentDetails: [],
    powerApplications: [],
    cardApplications: [],
  }));
}

export async function getCodexMonsters(opts?: { gameLocale?: GameLocale }): Promise<CodexMonster[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [
    korMonsters,
    engMonsters,
    korPowers,
    engPowers,
    korCards,
    engCards,
    spineAssetList,
    phobiaModeAssetList,
    monsterFiles,
    bossFiles,
    gameMonsters,
    gameBestiary,
    engBestiary,
  ] = await Promise.all([
    readJson<RawMonster[]>("kor/monsters.json").then(withoutNameCounterPlaceholders),
    readJson<RawMonster[]>("eng/monsters.json").then(withoutNameCounterPlaceholders),
    readJson<RawPower[]>("kor/powers.json"),
    readJson<RawPower[]>("eng/powers.json"),
    readJson<RawCard[]>("kor/cards.json"),
    readJson<RawCard[]>("eng/cards.json"),
    readJson<MonsterSpineAsset[]>("monster-spine-assets.json").catch(() => []),
    readJson<MonsterPhobiaModeAsset[]>("monster-phobia-assets.json").catch(() => []),
    scanImageSlugs("monsters-render"),
    scanImageSlugs("bosses"),
    readGameLocalizationTable(gameLocale, "monsters"),
    readGameLocalizationTable(gameLocale, "bestiary"),
    readGameLocalizationTable("eng", "bestiary"),
  ]);

  const engById = new Map(engMonsters.map((m) => [m.id, m]));
  const spineAssets = new Map(spineAssetList.map((asset) => [asset.id, asset]));
  const phobiaModeAssets = new Map(phobiaModeAssetList.map((asset) => [asset.id, asset]));
  const powerDisplays = buildMonsterPowerDisplays(korPowers, engPowers);
  const cardDisplays = buildMonsterCardDisplays(korCards, engCards);

  return korMonsters.map((kor) => {
    const eng = engById.get(kor.id) ?? kor;
    return mapMonster(kor, eng, monsterFiles, bossFiles, gameMonsters, gameBestiary, engBestiary, gameLocale, spineAssets, phobiaModeAssets, powerDisplays, cardDisplays);
  });
}

// Raw STS2 JSON encounter shape
interface RawEncounterMonster {
  id: string;
  name: string;
}

interface RawEncounterComposition {
  id: string;
  weight: number;
  slots: string[][];
  slot_names?: Array<string | null>;
}

interface RawEncounter {
  id: string;
  name: string;
  room_type: string;
  is_weak: boolean;
  act: string | null;
  tags: string[] | null;
  monsters: RawEncounterMonster[];
  compositions?: RawEncounterComposition[];
  loss_text: string;
  introducedInPatch?: string;
  deprecated?: boolean;
  deprecatedInPatch?: string;
}

const ENCOUNTER_IMAGE_OVERRIDES: Record<string, string> = {
  DECIMILLIPEDE_ELITE: "/images/sts2/encounters-render/decimillipede_elite.webp",
  KAISER_CRAB_BOSS: "/images/sts2/monsters-render/kaiser_crab.webp",
};

const ENCOUNTER_MONSTER_REF_OVERRIDES: Record<string, string> = {
  DECIMILLIPEDE_SEGMENT_BACK: "DECIMILLIPEDE_SEGMENT",
  DECIMILLIPEDE_SEGMENT_FRONT: "DECIMILLIPEDE_SEGMENT",
  DECIMILLIPEDE_SEGMENT_MIDDLE: "DECIMILLIPEDE_SEGMENT",
};

function mapEncounter(
  kor: RawEncounter,
  eng: RawEncounter,
  bossImages: Set<string>,
  gameEncounters: GameLocalizationTable,
  gameMonsters: GameLocalizationTable,
  engGameMonsters: GameLocalizationTable,
  gameLocale: GameLocale,
  scene: EncounterSceneAsset | null,
): CodexEncounter {
  const korMonsterNames = new Map(kor.monsters.map((monster) => [monster.id, monster.name]));
  const engMonsterNames = new Map(eng.monsters.map((monster) => [monster.id, monster.name]));
  const monsterRef = (monsterId: string): EncounterMonsterRef => {
    const displayId = ENCOUNTER_MONSTER_REF_OVERRIDES[monsterId] ?? monsterId;
    const nameEn = gameText(
      engGameMonsters,
      `${displayId}.name`,
      engMonsterNames.get(monsterId) ?? korMonsterNames.get(monsterId) ?? monsterId,
    );
    return {
      id: displayId,
      name: gameText(
        gameMonsters,
        `${displayId}.name`,
        gameTitleFallback(korMonsterNames.get(monsterId) ?? nameEn, nameEn, gameLocale),
      ),
      nameEn,
    };
  };
  const monsters = kor.monsters.map((monster) => monsterRef(monster.id));
  const compositions: EncounterComposition[] | null = kor.compositions?.map((composition) => ({
    id: composition.id,
    weight: composition.weight,
    slots: composition.slots.map((slot) => slot.map(monsterRef)),
    slotNames: composition.slot_names ?? composition.slots.map(() => null),
  })) ?? null;

  // Check for boss encounter image
  let imageUrl: string | null = ENCOUNTER_IMAGE_OVERRIDES[kor.id] ?? null;
  const idLower = kor.id.toLowerCase();
  if (!imageUrl && bossImages.has(idLower)) {
    imageUrl = `/images/sts2/bosses/${idLower}.webp`;
  }

  return {
    id: kor.id,
    name: gameTitleText(gameEncounters, `${kor.id}.title`, kor.name, eng.name, gameLocale),
    nameEn: eng.name,
    roomType: kor.room_type as EncounterRoomType,
    isWeak: kor.is_weak,
    act: (kor.act as EventAct | null),
    tags: kor.tags,
    monsters,
    compositions,
    lossText: gameText(gameEncounters, `${kor.id}.loss`, gameTitleFallback(kor.loss_text, eng.loss_text, gameLocale)),
    imageUrl,
    scene,
    introducedInPatch: kor.introducedInPatch,
    deprecated: kor.deprecated,
    deprecatedInPatch: kor.deprecatedInPatch,
  };
}

export async function getCodexEncounters(opts?: { gameLocale?: GameLocale }): Promise<CodexEncounter[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [
    korEncounters,
    engEncounters,
    sceneAssets,
    bossFiles,
    gameEncounters,
    gameMonsters,
    engGameMonsters,
  ] = await Promise.all([
    readJson<RawEncounter[]>("kor/encounters.json").then(withoutNameCounterPlaceholders),
    readJson<RawEncounter[]>("eng/encounters.json").then(withoutNameCounterPlaceholders),
    readJson<EncounterSceneAsset[]>("encounter-scene-assets.json").catch(() => []),
    scanImageSlugs("bosses"),
    readGameLocalizationTable(gameLocale, "encounters"),
    readGameLocalizationTable(gameLocale, "monsters"),
    readGameLocalizationTable("eng", "monsters"),
  ]);

  const engById = new Map(engEncounters.map((e) => [e.id, e]));
  const sceneById = new Map(sceneAssets.map((scene) => [scene.id, scene]));

  return korEncounters.map((kor) => {
    const eng = engById.get(kor.id) ?? kor;
    return mapEncounter(
      kor,
      eng,
      bossFiles,
      gameEncounters,
      gameMonsters,
      engGameMonsters,
      gameLocale,
      sceneById.get(kor.id) ?? null,
    );
  });
}

function modifierImageUrl(id: string): string {
  return `/images/sts2/modifiers/${id.toLowerCase()}.webp`;
}

function characterCardsModifierId(characterId: string): string {
  return `CHARACTER_CARDS_${characterId}`;
}

export async function getCodexModifiers(opts?: { gameLocale?: GameLocale }): Promise<CodexModifier[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [
    korModifiers,
    engModifiers,
    gameModifiers,
    engGameModifiers,
    characters,
    englishCharacters,
  ] = await Promise.all([
    readJson<RawModifier[]>("kor/modifiers.json"),
    readJson<RawModifier[]>("eng/modifiers.json"),
    readGameLocalizationTable(gameLocale, "modifiers"),
    readGameLocalizationTable("eng", "modifiers"),
    getCodexCharacters({ gameLocale }),
    gameLocale === "eng" ? Promise.resolve(null) : getCodexCharacters({ gameLocale: "eng" }),
  ]);

  const korById = new Map(korModifiers.map((modifier) => [modifier.id, modifier]));
  const engById = new Map(engModifiers.map((modifier) => [modifier.id, modifier]));
  const englishCharacterById = new Map((englishCharacters ?? characters).map((character) => [character.id, character]));
  const modifiers: CodexModifier[] = [];
  const historicalModifierAliases: Record<string, { ko: string[]; en: string[] }> = {
    SEALED_DECK: { ko: ["봉인된 덱"], en: [] },
    NIGHT_TERRORS: { ko: ["야간 공포"], en: [] },
    MURDEROUS: { ko: ["살인마"], en: [] },
  };

  const pushRunModifier = (id: string, polarity: CodexModifier["polarity"], sortOrder: number) => {
    const kor = korById.get(id);
    const eng = engById.get(id) ?? kor;
    if (!kor || !eng) return;
    const aliases = historicalModifierAliases[id];
    modifiers.push({
      id,
      name: gameText(gameModifiers, `${id}.title`, gameTitleFallback(kor.name, eng.name, gameLocale)),
      nameEn: gameText(engGameModifiers, `${id}.title`, eng.name),
      description: gameText(gameModifiers, `${id}.description`, gameTitleFallback(kor.description, eng.description, gameLocale)),
      descriptionEn: gameText(engGameModifiers, `${id}.description`, eng.description),
      polarity,
      source: "run",
      characterId: null,
      imageUrl: modifierImageUrl(id),
      sortOrder,
      aliasesKo: aliases?.ko,
      aliasesEn: aliases?.en,
    });
  };

  GOOD_RUN_MODIFIER_IDS.forEach((id, index) => pushRunModifier(id, "good", index));
  characters.forEach((character, index) => {
    const englishCharacter = englishCharacterById.get(character.id) ?? character;
    modifiers.push({
      id: characterCardsModifierId(character.id),
      name: character.quotes.cardsModifierTitle,
      nameEn: englishCharacter.quotes.cardsModifierTitle,
      description: character.quotes.cardsModifierDescription,
      descriptionEn: englishCharacter.quotes.cardsModifierDescription,
      polarity: "good",
      source: "characterCards",
      characterId: character.id,
      imageUrl: CHARACTER_CARDS_MODIFIER_IMAGE_URL,
      sortOrder: GOOD_RUN_MODIFIER_IDS.length + index,
    });
  });
  BAD_RUN_MODIFIER_IDS.forEach((id, index) => {
    pushRunModifier(id, "bad", GOOD_RUN_MODIFIER_IDS.length + characters.length + index);
  });

  return modifiers;
}

/** EnchantmentModel.ShowAmount: the enchantments whose shop line names the amount. */
const BLITZ_ENCHANT_SHOWS_AMOUNT = new Set(["SHARP", "NIMBLE", "ADROIT", "SWIFT", "VIGOROUS"]);

/** Template words for a ware whose title is only a placeholder; the shop fills in one value. */
// shortcut: Korean and English words only (game-only locales get English), until those locales need their own.
const BLITZ_TEMPLATE_WORDS: Record<"kor" | "eng", Record<"Enchantment" | "Character", string>> = {
  kor: { Enchantment: "〈인챈트〉", Character: "〈캐릭터〉" },
  eng: { Enchantment: "⟨Enchantment⟩", Character: "⟨Character⟩" },
};

export async function getCodexBlitzEntries(opts?: { gameLocale?: GameLocale }): Promise<CodexBlitzEntry[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [merchant, engMerchant, enchantments, engEnchantments, characters, engCharacters] = await Promise.all([
    readGameLocalizationTable(gameLocale, "merchant_room"),
    readGameLocalizationTable("eng", "merchant_room"),
    readGameLocalizationTable(gameLocale, "enchantments"),
    readGameLocalizationTable("eng", "enchantments"),
    readGameLocalizationTable(gameLocale, "characters"),
    readGameLocalizationTable("eng", "characters"),
  ]);
  // shortcut: plural follows English (one vs other) outside Korean; per-culture rules if a locale needs them.
  const lang = gameLocale === "kor" ? "kor" : "eng";
  const enchantName = (table: GameLocalizationTable, enchantment: string) =>
    table[`${enchantment}.title`] ?? engEnchantments[`${enchantment}.title`] ?? enchantment;
  const characterName = (table: GameLocalizationTable, character: string) =>
    table[`${character}.shortTitle`] ?? engCharacters[`${character}.shortTitle`] ?? character;

  return BLITZ_ENTRY_TYPES.map((type, sortOrder) => {
    const key = type.replace(/(?<!^)(?=[A-Z])/g, "_").toLowerCase();
    const line = (table: GameLocalizationTable, part: "title" | "description") =>
      table[`MERCHANT.blitz.${key}_entry.${part}`] ?? engMerchant[`MERCHANT.blitz.${key}_entry.${part}`] ?? "";
    const text = (vars: Record<string, string | number>, engVars: Record<string, string | number>) => ({
      name: formatLoc(line(merchant, "title"), vars, lang),
      nameEn: formatLoc(line(engMerchant, "title"), engVars, "eng"),
      description: formatLoc(line(merchant, "description"), vars, lang),
      descriptionEn: formatLoc(line(engMerchant, "description"), engVars, "eng"),
    });
    let base: ReturnType<typeof text> | null = null;
    let link: CodexBlitzEntry["link"] = null;
    let variants: CodexBlitzEntry["variants"] = [];

    if (type === "CardEnchant") {
      // BlitzRunModel.shopEnchantmentOptions: the shop shows one enchantment and amount.
      base = text({ ...BLITZ_TEMPLATE_WORDS[lang], Amount: 1 }, { ...BLITZ_TEMPLATE_WORDS.eng, Amount: 1 });
      variants = BLITZ_SHOP_ENCHANTMENTS.map(([enchantment, amount]) => {
        const shown = BLITZ_ENCHANT_SHOWS_AMOUNT.has(enchantment) ? amount : 1;
        return {
          id: enchantment,
          label: enchantName(enchantments, enchantment),
          ...text(
            { Enchantment: enchantName(enchantments, enchantment), Amount: shown },
            { Enchantment: enchantName(engEnchantments, enchantment), Amount: shown },
          ),
          iconUrl: `/images/sts2/blitz-merchant/enchantments/${enchantment.toLowerCase()}.webp`,
          link: { type: "enchantment", id: enchantment },
        };
      });
    } else if (type === "Glam") {
      base = text(
        { Enchantment: enchantName(enchantments, "GLAM"), Amount: 1 },
        { Enchantment: enchantName(engEnchantments, "GLAM"), Amount: 1 },
      );
      link = { type: "enchantment", id: "GLAM", name: enchantName(enchantments, "GLAM") };
    } else if (type === "PrismaticCardReward") {
      // A card reward of another character's pool; the shop shows one character.
      base = text(BLITZ_TEMPLATE_WORDS[lang], BLITZ_TEMPLATE_WORDS.eng);
      variants = BLITZ_PRISMATIC_CHARACTERS.map((character) => ({
        id: character,
        label: characterName(characters, character),
        ...text({ Character: characterName(characters, character) }, { Character: characterName(engCharacters, character) }),
        iconUrl: `/images/sts2/characters/character_icon_${character.toLowerCase()}.webp`,
        link: { type: "character", id: character },
      }));
    }

    return {
      id: key.toUpperCase(),
      type,
      ...(base ?? text({}, {})),
      imageUrl: `/images/sts2/blitz-merchant/entries/entry_${key}.webp`,
      cursed: isCursedBlitzEntry(type),
      rare: BLITZ_RARE_ENTRIES.includes(type),
      categories: blitzEntryCategories(type),
      link,
      variants,
      related: blitzEntryRelated(type),
      sortOrder,
    };
  });
}

/** Boss encounter -> its DominionModel (EncounterModel.GetDominion overrides). */
const DOMINION_ENCOUNTERS: Record<string, string> = {
  AEONGLASS: "AEONGLASS_BOSS",
  CEREMONIAL_BEAST: "CEREMONIAL_BEAST_BOSS",
  INSATIABLE: "THE_INSATIABLE_BOSS",
  KAISER_CRAB: "KAISER_CRAB_BOSS",
  KIN: "THE_KIN_BOSS",
  KNOWLEDGE_DEMON: "KNOWLEDGE_DEMON_BOSS",
  LAGAVULIN_MATRIARCH: "LAGAVULIN_MATRIARCH_BOSS",
  QUEEN: "QUEEN_BOSS",
  SOUL_FYSH: "SOUL_FYSH_BOSS",
  TEST_SUBJECT: "TEST_SUBJECT_BOSS",
  VANTOM: "VANTOM_BOSS",
  WATERFALL_GIANT: "WATERFALL_GIANT_BOSS",
};

/** Single-player values each DominionModel.Description adds to its text (v0.114 KaiserCrabDominion, VantomDominion). */
const DOMINION_DESCRIPTION_VARS: Record<string, Record<string, number>> = {
  KAISER_CRAB: { Plating: 7 },
  VANTOM: { NormalSlippery: 1, EliteSlippery: 2 },
};

function fillDominionVars(id: string, text: string): string {
  const vars = DOMINION_DESCRIPTION_VARS[id] ?? {};
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

const DOMINION_ACT_ORDER: (EventAct | null)[] = ["Act 1 - Overgrowth", "Underdocks", "Act 2 - Hive", "Act 3 - Glory", null];

/** The Dread mode rules from the character select portrait (DREAD_RULE_01...). */
export async function getCodexDominions(opts?: { gameLocale?: GameLocale }): Promise<CodexDominion[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [ascension, engAscension, encounters, engEncounters] = await Promise.all([
    readGameLocalizationTable(gameLocale, "ascension"),
    readGameLocalizationTable("eng", "ascension"),
    getCodexEncounters({ gameLocale }),
    gameLocale === "eng" ? Promise.resolve(null) : getCodexEncounters({ gameLocale: "eng" }),
  ]);
  const encounterById = new Map(encounters.map((encounter) => [encounter.id, encounter]));
  const engEncounterById = new Map((engEncounters ?? encounters).map((encounter) => [encounter.id, encounter]));
  const goldTips = await readGoldTips(gameLocale);
  const title = ascension["DREAD.title"] ?? engAscension["DREAD.title"] ?? "{BossName}";
  const engTitle = engAscension["DREAD.title"] ?? "{BossName}";

  return Object.entries(DOMINION_ENCOUNTERS)
    .flatMap(([id, encounterId]) => {
      const encounter = encounterById.get(encounterId);
      const engEncounter = engEncounterById.get(encounterId) ?? encounter;
      if (!encounter || !engEncounter) return [];
      const key = `DREAD.${id}.description`;
      return [{
        id,
        encounterId,
        encounterName: encounter.name,
        category: dominionCategory(id),
        related: {
          encounter: [encounterId],
          monster: encounter.monsters.map((monster) => monster.id),
          ...dominionRelated(id),
        },
        name: title.replace("{BossName}", encounter.name),
        nameEn: engTitle.replace("{BossName}", engEncounter.nameEn),
        description: fillDominionVars(id, ascension[key] ?? engAscension[key] ?? ""),
        descriptionEn: fillDominionVars(id, engAscension[key] ?? ""),
        goldTips: goldTips[`dominion:${id}`],
        // The boss icon of the map and top bar, where the game shows the dominion.
        imageUrl: `/images/sts2/bosses/${encounterId.toLowerCase()}.webp`,
        act: encounter.act,
      }];
    })
    .sort((left, right) => DOMINION_ACT_ORDER.indexOf(left.act) - DOMINION_ACT_ORDER.indexOf(right.act)
      || left.encounterId.localeCompare(right.encounterId))
    .map((dominion, sortOrder) => ({ ...dominion, sortOrder }));
}

/**
 * Every creature `PlayerCmd.AddPet` puts on the player's side in 0.113: the relics with `AddsPet => true`
 * and Osty (`OstyCmd.Summon`). `terms` are the gold words that tie other game text to the pet.
 */
const PET_DEFS: Array<{
  id: string;
  monsterId: string;
  source: NonNullable<CodexPet["source"]>["type"] | null;
  sourceId: string | null;
  terms: string[];
  /** Cards its relic touches on pickup (Byrdpip transforms Byrdonis Egg into Byrd Swoop). */
  cards?: string[];
  /** Skins per appearance part, the game's default first; an eye names the character whose eye it is. */
  looks?: Array<{ id: PetLookPart; skins: string[] }>;
  actions: PetAction[];
  /**
   * Fixed Spine frame (skeleton units) holding the idle pose and the actions that stay in place, so every action
   * plays in one frame like the combat camera; attacks leave it toward the enemy. Sampled from the 0.113 skeletons.
   */
  frame: [x: number, y: number, width: number, height: number];
}> = [
  { id: "OSTY", monsterId: "OSTY", source: "character", sourceId: "NECROBINDER", terms: ["Osty", "Summon"], actions: ["attack", "attack_poke", "hurt", "die", "revive"], frame: [-782, -264, 1284, 1178] },
  { id: "WUPPY", monsterId: "WUPPY", source: "event", sourceId: "WUPPY_IN_TROUBLE", terms: ["Wuppy"], actions: ["hurt", "die"], frame: [-1280, -45, 1955, 1578] },
  // Byrdonis Nest gives Byrdonis Egg; a rest site hatches it into the Byrdpip relic (HatchRestSiteOption).
  { id: "BYRDPIP", monsterId: "BYRDPIP", source: "event", sourceId: "BYRDONIS_NEST", terms: ["Byrdpip"], cards: ["BYRDONIS_EGG", "BYRD_SWOOP"],
    looks: [{ id: "hair", skins: ["version1", "version2", "version3", "version4"] }], actions: ["attack"], frame: [-290, -66, 597, 642] },
  // Only from Byrdpip at a rest site (EvolveRestSiteOption), so its source is the evolution.
  { id: "BYRDINE", monsterId: "BYRDINE_MONSTER", source: null, sourceId: null, terms: ["Byrdine"], cards: ["BYRD_SWOOP", "GOD_BYRD"],
    // Byrdine.HairOptions; the eye is "eye/" + the owner's character (ByrdineMonster.SetupSkins). be_born plays in NByrdEvolutionVfx.
    looks: [
      { id: "hair", skins: ["hair/v1", "hair/v2", "hair/v3", "hair/v4"] },
      { id: "eye", skins: ["eye/ironclad", "eye/silent", "eye/regent", "eye/necro", "eye/defect"] },
    ],
    actions: ["attack", "be_born"], frame: [-423, -43, 876, 777] },
  { id: "PAELS_LEGION", monsterId: "PAELS_LEGION", source: "ancient", sourceId: "PAEL", terms: ["Pael's Legion"],
    // PaelsLegion.SkinOptions picks one; the skeleton names "wings" as "wing".
    looks: [{ id: "look", skins: ["eyes", "horns", "spikes", "wing"] }], actions: ["block", "sleep", "wake_up"], frame: [-535, -53, 854, 818] },
];

const EYE_CHARACTERS: Record<string, string> = {
  "eye/ironclad": "IRONCLAD",
  "eye/silent": "SILENT",
  "eye/regent": "REGENT",
  "eye/necro": "NECROBINDER",
  "eye/defect": "DEFECT",
};

export async function getCodexPets(opts?: { gameLocale?: GameLocale }): Promise<CodexPet[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [monsters, engMonsters, tips, engTips, relicText, engRelicText, relics, cards, powers, potions, events, characters, ancients, spineAssets] = await Promise.all([
    readGameLocalizationTable(gameLocale, "monsters"),
    readGameLocalizationTable("eng", "monsters"),
    readGameLocalizationTable(gameLocale, "static_hover_tips"),
    readGameLocalizationTable("eng", "static_hover_tips"),
    readGameLocalizationTable(gameLocale, "relics"),
    readGameLocalizationTable("eng", "relics"),
    getCodexRelics({ gameLocale }),
    getCodexCards({ gameLocale }),
    getCodexPowers({ gameLocale }),
    getCodexPotions({ gameLocale }),
    getCodexEvents({ gameLocale }),
    getCodexCharacters({ gameLocale }),
    getCodexAncients({ gameLocale }),
    readJson<MonsterSpineAsset[]>("monster-spine-assets.json").catch(() => []),
  ]);
  const relicById = new Map(relics.map((relic) => [relic.id, relic]));
  const sourceName = (type: NonNullable<CodexPet["source"]>["type"], id: string) => (
    (type === "character" ? characters : type === "event" ? events : ancients).find((item) => item.id === id)?.name ?? id
  );
  const mentions = <T extends { id: string; descriptionEn: string }>(items: T[], terms: string[]) => items
    .filter((item) => terms.some((term) => item.descriptionEn.includes(`[gold]${term}[/gold]`) || item.descriptionEn.includes(`[gold]${term}'s[/gold]`)))
    .map((item) => item.id);

  return PET_DEFS.flatMap((def, sortOrder) => {
    const relic = relicById.get(def.id);
    const name = monsters[`${def.monsterId}.name`] ?? engMonsters[`${def.monsterId}.name`];
    if (!name || (def.id !== "OSTY" && !relic)) return [];
    // Wuppy's description reads its live HP ({CurrentHp}/{MaxHp}); the event text is the one without it.
    const description = def.id === "OSTY"
      ? [tips["SUMMON_STATIC.description"], engTips["SUMMON_STATIC.description"]]
      : relicText[`${def.id}.eventDescription`]
        ? [relicText[`${def.id}.eventDescription`], engRelicText[`${def.id}.eventDescription`]]
        : [relic!.description, relic!.descriptionEn];
    const relatedRelics = [...new Set([...(relic ? [def.id] : []), ...mentions(relics, def.terms)])];
    const related: CodexPet["related"] = {
      ...(def.source === "character" ? { character: [def.sourceId!] } : {}),
      ...(def.source === "event" ? { event: [def.sourceId!] } : {}),
      ...(def.source === "ancient" ? { ancient: [def.sourceId!] } : {}),
      relic: relatedRelics,
      card: [...new Set([...(def.cards ?? []), ...mentions(cards, def.terms)])],
      power: mentions(powers, def.terms),
      potion: mentions(potions, def.terms),
    };
    for (const event of mentions(events, def.terms)) related.event = [...new Set([...(related.event ?? []), event])];
    const spineAsset = spineAssets.find((asset) => asset.id === def.monsterId) ?? null;
    // Spine folder ("byrdine" for BYRDINE_MONSTER), where the look tokens are written too.
    const spineFolder = spineAsset?.atlasUrl.split("/").at(-2) ?? def.monsterId.toLowerCase();
    return [{
      id: def.id,
      monsterId: def.monsterId,
      name,
      nameEn: engMonsters[`${def.monsterId}.name`] ?? name,
      description: description[0] ?? description[1] ?? "",
      descriptionEn: description[1] ?? "",
      imageUrl: `/images/sts2/monsters-render/${def.monsterId.toLowerCase()}.webp`,
      spineAsset,
      actionFrame: { x: def.frame[0], y: def.frame[1], width: def.frame[2], height: def.frame[3], padLeft: "6%", padRight: "6%", padTop: "6%", padBottom: "4%" },
      looks: (def.looks ?? []).map((part) => ({
        id: part.id,
        options: part.skins.map((skin) => {
          const character = EYE_CHARACTERS[skin];
          return {
            skin,
            tokenUrl: character
              ? `/images/sts2/relics/yummy_cookie_${skin.slice("eye/".length)}.webp`
              : `/images/sts2/pets/${spineFolder}/${skin.replace("/", "_")}.webp`,
            character: character ? sourceName("character", character) : null,
          };
        }),
      })),
      actions: def.actions,
      source: def.source && def.sourceId ? { type: def.source, id: def.sourceId, name: sourceName(def.source, def.sourceId) } : null,
      related: Object.fromEntries(Object.entries(related).filter(([, ids]) => ids && ids.length > 0)),
      sortOrder,
    }];
  });
}

const ASCENSION_HISTORICAL_ALIASES: Record<string, { ko: string[]; en: string[] }> = {
  // A6 was reworked from Gloom to Inflation; keep both names for patch matching.
  LEVEL_06: {
    ko: ["비관"],
    en: ["Gloom"],
  },
};

// AscensionHelper.GetLevelForBlitz: Blitz ascension N reuses this standard level (index = N).
const BLITZ_ASCENSION_STANDARD_LEVELS = [0, 2, 4, 8, 9, 5];

export async function getCodexAscensionGameModeLabels(gameLocale: GameLocale = DEFAULT_CODEX_GAME_LOCALE): Promise<CodexAscensionGameModeLabels> {
  const ascension = await readGameLocalizationTable(gameLocale, "ascension");
  const plain = (key: string, fallback: string) => stripCodexMarkup(gameText(ascension, key, fallback)).trim();
  return {
    title: plain("PORTRAIT_GAME_MODE", "게임 모드: {gameMode}").replace(/[:：]?\s*\{gameMode\}/, "").trim(),
    standard: plain("PORTRAIT_GAME_MODE.standard", "기본"),
    blitz: plain("PORTRAIT_GAME_MODE.blitz", "블리츠"),
  };
}

export interface CodexAchievement {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  /** The game has no icon for 11 achievements; those get the NOPE tile. */
  imageUrl: string;
  hasGameArt: boolean;
}

export async function getCodexAchievements(opts?: {
  gameLocale?: GameLocale;
}): Promise<{ title: string; achievements: CodexAchievement[] }> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [kor, eng, game, engGame, stats] = await Promise.all([
    readJson<Array<{ id: string; name: string; description: string }>>("kor/achievements.json"),
    readJson<Array<{ id: string; name: string; description: string }>>("eng/achievements.json"),
    readGameLocalizationTable(gameLocale, "achievements"),
    readGameLocalizationTable("eng", "achievements"),
    readGameLocalizationTable(gameLocale, "stats_screen"),
  ]);
  const engById = new Map(eng.map((item) => [item.id, item]));
  return {
    title: gameText(stats, "TAB_ACHIEVEMENT.header", "업적"),
    achievements: kor.map((item) => {
      const en = engById.get(item.id) ?? item;
      const slug = item.id.toLowerCase();
      const hasGameArt = !ACHIEVEMENTS_WITHOUT_GAME_ART.has(item.id);
      return {
        id: item.id,
        name: gameText(game, `${item.id}.title`, gameLocale === "kor" ? item.name : en.name),
        nameEn: gameText(engGame, `${item.id}.title`, en.name),
        description: gameText(game, `${item.id}.description`, gameLocale === "kor" ? item.description : en.description),
        descriptionEn: gameText(engGame, `${item.id}.description`, en.description),
        imageUrl: `/images/sts2/achievements/${hasGameArt ? slug : "nope"}.webp`,
        hasGameArt,
      };
    }),
  };
}

const ACHIEVEMENTS_WITHOUT_GAME_ART = new Set([
  "ALL_OTHER_ACHIEVEMENTS", "COMPLETE_ACT4", "COMPLETE_TIMELINE", "DEFECT_ASCENSION10",
  "DISCOVER_ALL_CARDS", "DISCOVER_ALL_EVENTS", "DISCOVER_ALL_RELICS", "IRONCLAD_ASCENSION10",
  "NECROBINDER_ASCENSION10", "REGENT_ASCENSION10", "SILENT_ASCENSION10",
]);

export async function getCodexAscensions(opts?: { gameLocale?: GameLocale }): Promise<CodexAscension[]> {
  const gameLocale = opts?.gameLocale ?? DEFAULT_CODEX_GAME_LOCALE;
  const [korAscensions, engAscensions, gameAscension, engGameAscension] = await Promise.all([
    readJson<RawAscension[]>("kor/ascensions.json"),
    readJson<RawAscension[]>("eng/ascensions.json"),
    readGameLocalizationTable(gameLocale, "ascension"),
    readGameLocalizationTable("eng", "ascension"),
  ]);

  const engById = new Map(engAscensions.map((ascension) => [ascension.id, ascension]));
  return korAscensions
    .slice()
    .sort((left, right) => left.level - right.level)
    .map((kor) => {
      const eng = engById.get(kor.id) ?? kor;
      const name = gameText(gameAscension, `${kor.id}.title`, gameTitleFallback(kor.name, eng.name, gameLocale));
      const nameEn = gameText(engGameAscension, `${kor.id}.title`, eng.name);
      const historical = ASCENSION_HISTORICAL_ALIASES[kor.id];
      const blitzIndex = BLITZ_ASCENSION_STANDARD_LEVELS.indexOf(kor.level);
      const blitzLevel = blitzIndex >= 0 ? blitzIndex : null;
      const aliasesKo = [
        ...(kor.level > 0 ? [`승천 ${kor.level}`, `A${kor.level}`] : []),
        ...(blitzLevel ? [`블리츠 승천 ${blitzLevel}`] : []),
        ...(historical?.ko ?? []),
      ].filter((alias) => alias !== name);
      const aliasesEn = [
        ...(kor.level > 0 ? [`Ascension ${kor.level}`, `A${kor.level}`] : []),
        ...(blitzLevel ? [`Blitz Ascension ${blitzLevel}`] : []),
        ...(historical?.en ?? []),
      ].filter((alias) => alias !== nameEn);

      return {
        id: kor.id,
        level: kor.level,
        blitzLevel,
        name,
        nameEn,
        description: gameText(gameAscension, `${kor.id}.description`, gameTitleFallback(kor.description, eng.description, gameLocale)),
        descriptionEn: gameText(engGameAscension, `${kor.id}.description`, eng.description),
        aliasesKo,
        aliasesEn,
        imageUrl: ASCENSION_TOKEN_IMAGE_URL,
        sortOrder: kor.level,
      };
    });
}
