"use client";

import { useEffect, useMemo, useState, type SyntheticEvent } from "react";
import dynamic from "next/dynamic";
import { HistoryLastSceneErrorBoundary } from "@/components/history-course/history-last-scene-error-boundary";
import { CardRewardScreen } from "@/components/history-course/card-reward-screen";
import { CombatLootScreen } from "@/components/history-course/combat-loot-screen";
import { EventRoomArt } from "@/components/history-course/event-room-art";
import {
  GameRoomChoiceList,
  GameRoomChoicePanel,
} from "@/components/history-course/game-room-choice";
import { LastSceneDamageVignette } from "@/components/history-course/last-scene-damage-vignette";
import { LastSceneEnchantAttach } from "@/components/history-course/last-scene-enchant-attach";
import { LastSceneFocusedCard } from "@/components/history-course/last-scene-focused-card";
import { LastSceneObtainFly, relicTargetSelector } from "@/components/history-course/last-scene-obtain-vfx";
import {
  MerchantShopScreen,
  splitShopCardRows,
} from "@/components/history-course/merchant-shop-screen";
import { BlitzMerchantShopScreen } from "@/components/history-course/blitz-merchant-shop-screen";
import { RestSiteScreen } from "@/components/history-course/rest-site-screen";
import { RoomResultReceipt } from "@/components/history-course/room-result-receipt";
import { lookupHistoryCard } from "@/lib/history-card-lookup";
import {
  characterCombatArtSrc,
  restSitePrompt,
} from "@/lib/history-party";
import {
  isLanternKeyFight,
  isLanternKeyHistoryEntry,
  isSlipperyBridgeEntry,
  roomMonsterIds,
  stripReplayId,
  type LastSceneKind,
} from "@/lib/history-last-scene";
import {
  combatLootSpecs,
  lastScenePhase,
  lastSceneStepIndex,
  slipperyHoldCount,
  slipperyHoldHpLoss,
  type LastScenePhase,
} from "@/lib/history-last-scene-steps";
import {
  lastSceneBackgroundUrl,
  lastSceneMonsterSlots,
  monsterStillUrl,
  restSiteFireClassName,
  restSiteFireUrl,
} from "@/lib/history-last-scene-assets";
import { matchEncounterFormationIndex } from "@/lib/history-encounter-match";
import {
  loadHistoryLastSceneCatalog,
  lookupHistoryAncient,
  lookupHistoryCharacter,
  lookupHistoryEncounter,
  lookupHistoryEvent,
  type HistoryLastSceneCatalog,
} from "@/lib/history-last-scene-catalog";
import { historyRoomChoiceCopy, eventOpeningDescription, eventLastSceneChoices } from "@/lib/history-room-choice";
import { historyEventVfxSlug } from "@/lib/history-event-vfx";
import { getHistoryCourseCatalog } from "@/lib/history-course-catalog";
import { HistoryGameOverScreen } from "@/components/history-course/game-over-screen";
import type { GameLocale, ServiceLocale } from "@/lib/i18n";
import { useOptionalHistoryCatalogLocale } from "@/hooks/use-history-catalog-locale";
import { useServiceLocale } from "@/hooks/use-service-locale";
import { localizeGame, type GameI18nTables } from "@/lib/sts2-game-i18n";
import { prettifyId } from "@/lib/sts2-i18n";
import type { CodexCard, CodexEnchantment, CodexMonster, CodexPotion, CodexRelic, MonsterSpineAsset } from "@/lib/codex-types";
import type { ReplayChoice, ReplayHistoryEntry, ReplayRun } from "@/lib/sts2-run-replay";
import { cn } from "@/lib/utils";
import { lookupHistoryRelic } from "@/lib/history-relic-lookup";
import { resolveRelicDisplayImage } from "@/lib/relic-character-variant";
import type { HistoryLocTables } from "@/lib/history-loc-tables";

const EncounterSceneStage = dynamic(
  () => import("@/components/codex/encounter-scene-stage").then((mod) => mod.EncounterSceneStage),
  { ssr: false, loading: () => null },
);
const AncientSceneStage = dynamic(
  () => import("@/components/codex/ancient-scene-stage").then((mod) => mod.AncientSceneStage),
  { ssr: false },
);
const EventVfxStage = dynamic(
  () => import("@/components/codex/event-vfx-stage").then((mod) => mod.EventVfxStage),
  { ssr: false },
);
const MonsterSpineStage = dynamic(
  () => import("@/components/codex/monster-spine-stage").then((mod) => mod.MonsterSpineStage),
  { ssr: false, loading: () => null },
);

const LANTERN_KNIGHT_SPINE: MonsterSpineAsset = {
  id: "MYSTERIOUS_KNIGHT",
  source: "animations/monsters/flail_knight/flailknight",
  renderStatus: "spine",
  renderTags: ["event-background"],
  atlasUrl: "/spine/sts2/monsters/flail_knight/flailknight.atlas",
  binaryUrl: "/spine/sts2/monsters/flail_knight/flailknight.skel",
  textureUrls: ["/spine/sts2/monsters/flail_knight/flailknight.png"],
  skin: null,
  skins: ["default"],
  animations: [
    "attack_breaker",
    "attack_flail",
    "attack_ram",
    "buff",
    "die",
    "hurt",
    "idle_loop",
  ],
  bestiaryAnimations: ["hurt", "die"],
  idleAnimation: "idle_loop",
  moveAnimations: {},
  moveEffects: {},
};
const FakeMerchantSpineStage = dynamic(
  () => import("@/components/codex/fake-merchant-spine-stage").then((mod) => mod.FakeMerchantSpineStage),
  { ssr: false },
);
const TreasureRoomStage = dynamic(
  () => import("@/components/history-course/treasure-room-stage").then((mod) => mod.TreasureRoomStage),
  { ssr: false },
);
const RestSiteCharacterStage = dynamic(
  () => import("@/components/history-course/rest-site-character-stage").then((mod) => mod.RestSiteCharacterStage),
  { ssr: false },
);

const MERCHANT = "/images/sts2/npcs/merchant.webp";
const SKULL = "/images/sts2/ui/emote/skull.png";
const CONFIRM_POPUP = "/images/sts2/ui/confirm/popup_vertical.png";

function hideBrokenImage(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.style.visibility = "hidden";
}

function SceneArt({
  src,
  alt = "",
  className,
  hideOnError = true,
}: {
  src: string;
  alt?: string;
  className?: string;
  hideOnError?: boolean;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={className}
      onError={hideOnError ? hideBrokenImage : undefined}
    />
  );
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function HudSafe({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-x-0 bottom-20 top-24 z-20 flex flex-col items-center justify-end px-4">
      {children}
    </div>
  );
}

export function NodeLastScene({
  kind,
  entry,
  run,
  sceneLocalMs,
  sceneDurationMs,
  tables,
  gameLocale,
  leftoverGoldLabel,
  deathLabel,
  hidden,
  actId,
  character,
  cardsById,
  relicsById,
  potionsById,
  playerId,
  gameOverLocalMs,
}: {
  kind: LastSceneKind;
  entry: ReplayHistoryEntry;
  run: ReplayRun;
  sceneLocalMs: number;
  sceneDurationMs: number;
  tables: GameI18nTables;
  gameLocale: GameLocale;
  leftoverGoldLabel: string;
  deathLabel: string;
  hidden?: boolean;
  actId: string;
  character: string;
  cardsById?: Record<string, CodexCard>;
  relicsById?: Record<string, CodexRelic>;
  potionsById?: Record<string, CodexPotion>;
  /** The focused player, whose score and badges the game-over screen shows. */
  playerId?: number;
  /** Scene-local ms since a won run's last fight ended: the game-over screen then covers it. */
  gameOverLocalMs?: number;
}) {
  const serviceLocale = useServiceLocale();
  const locTables = useOptionalHistoryCatalogLocale()?.locTables ?? null;
  const [sceneCatalog, setSceneCatalog] = useState<HistoryLastSceneCatalog | null>(null);
  const catalogResources = useMemo(() => getHistoryCourseCatalog(), []);
  const monsters = catalogResources.allMonsters;
  const enchantments = catalogResources.allEnchantments;

  useEffect(() => {
    let cancelled = false;
    void loadHistoryLastSceneCatalog().then((catalog) => {
      if (!cancelled) setSceneCatalog(catalog);
    }).catch((error: unknown) => {
      console.warn("[history-course] last-scene catalog failed", error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (kind === "stack" || hidden) return null;
  void leftoverGoldLabel;
  const t = clamp01(sceneLocalMs / Math.max(1, sceneDurationMs));
  const phase = lastScenePhase(kind, entry, sceneLocalMs);
  const modelId = entry.rooms?.[0]?.model_id;
  const backgroundUrl = lastSceneBackgroundUrl({ kind, modelId, actId });

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-0 z-[18] overflow-visible bg-black",
      )}
      aria-hidden
      data-history-last-scene={kind}
      data-history-last-scene-phase={phase.kind}
      data-progress={t.toFixed(2)}
    >
      {kind === "combat" ? (
        <CombatScene
          entry={entry}
          gameLocale={gameLocale}
          phase={phase}
          character={character}
          cardsById={cardsById}
          relicsById={relicsById}
          potionsById={potionsById}
          serviceLocale={serviceLocale}
          catalog={sceneCatalog}
          locTables={locTables}
          monsters={monsters}
          backgroundUrl={backgroundUrl}
        />
      ) : null}
      {kind === "shop" ? (
        <ShopScene
          entry={entry}
          phase={phase}
          cardsById={cardsById}
          relicsById={relicsById}
          potionsById={potionsById}
          serviceLocale={serviceLocale}
          gameLocale={gameLocale}
          locTables={locTables}
          backgroundUrl={backgroundUrl}
        />
      ) : null}
      {kind === "event" ? (
        <EventScene
          entry={entry}
          tables={tables}
          phase={phase}
          character={character}
          sceneLocalMs={sceneLocalMs}
          cardsById={cardsById}
          relicsById={relicsById}
          potionsById={potionsById}
          enchantments={enchantments}
          serviceLocale={serviceLocale}
          gameLocale={gameLocale}
          catalog={sceneCatalog}
          locTables={locTables}
          monsters={monsters}
          backgroundUrl={backgroundUrl}
        />
      ) : null}
      {kind === "ancient" ? (
        <AncientScene
          entry={entry}
          tables={tables}
          phase={phase}
          cardsById={cardsById}
          relicsById={relicsById}
          potionsById={potionsById}
          enchantments={enchantments}
          catalog={sceneCatalog}
          locTables={locTables}
          backgroundUrl={backgroundUrl}
          serviceLocale={serviceLocale}
          gameLocale={gameLocale}
        />
      ) : null}
      {kind === "treasure" ? (
        <TreasureScene
          entry={entry}
          gameLocale={gameLocale}
          phase={phase}
          cardsById={cardsById}
          relicsById={relicsById}
          potionsById={potionsById}
          serviceLocale={serviceLocale}
          locTables={locTables}
          actId={actId}
        />
      ) : null}
      {kind === "rest" ? (
        <RestScene
          entry={entry}
          gameLocale={gameLocale}
          phase={phase}
          character={character}
          cardsById={cardsById}
          relicsById={relicsById}
          potionsById={potionsById}
          serviceLocale={serviceLocale}
          backgroundUrl={backgroundUrl}
          actId={actId}
        />
      ) : null}
      {kind === "death" ? (
        <DeathScene
          entry={entry}
          run={run}
          tables={tables}
          gameLocale={gameLocale}
          serviceLocale={serviceLocale}
          deathLabel={deathLabel}
          character={character}
          playerId={playerId}
          sceneLocalMs={sceneLocalMs}
          backgroundUrl={backgroundUrl}
        />
      ) : null}
      {gameOverLocalMs !== undefined && gameOverLocalMs >= 0 ? (
        <div className="absolute inset-0 bg-black/70" data-history-game-over-overlay>
          <GameOverPanel>
            <HistoryGameOverScreen
              run={run}
              playerId={playerId}
              localMs={gameOverLocalMs}
              salt={run.seed.length}
              gameLocale={gameLocale}
              serviceLocale={serviceLocale}
            />
          </GameOverPanel>
        </div>
      ) : null}
    </div>
  );
}

function lastSceneMonsterFallbackUrl(monster: CodexMonster): string {
  return monster.imageUrl ?? monster.bossImageUrl ?? monsterStillUrl(monster.id);
}

function CombatScene({
  entry,
  gameLocale,
  phase,
  character,
  cardsById,
  relicsById,
  potionsById,
  serviceLocale,
  catalog,
  locTables,
  monsters,
  backgroundUrl,
}: {
  entry: ReplayHistoryEntry;
  gameLocale: GameLocale;
  phase: LastScenePhase;
  character: string;
  cardsById?: Record<string, CodexCard>;
  relicsById?: Record<string, CodexRelic>;
  potionsById?: Record<string, CodexPotion>;
  serviceLocale: ServiceLocale;
  catalog: HistoryLastSceneCatalog | null;
  locTables: HistoryLocTables | null;
  monsters: ReturnType<typeof getHistoryCourseCatalog>["allMonsters"];
  backgroundUrl: string;
}) {
  const encounter = catalog
    ? lookupHistoryEncounter(catalog.encounters, entry.rooms?.[0]?.model_id)
      ?? (stripReplayId(entry.rooms?.[0]?.model_id ?? "").toUpperCase() === "THE_LANTERN_KEY"
        ? lookupHistoryEncounter(catalog.encounters, "MYSTERIOUS_KNIGHT_EVENT_ENCOUNTER")
        : undefined)
    : undefined;
  const characterRow = catalog
    ? lookupHistoryCharacter(catalog.characters, character)
    : undefined;
  const roomMonsters = roomMonsterIds(entry);
  const overlayEncounter = Boolean(encounter?.scene && characterRow);
  const formationIndex = encounter
    ? matchEncounterFormationIndex(encounter, roomMonsters)
    : 0;
  const dead = phase.kind !== "alive";
  const loot = combatLootSpecs(entry);
  const cards = entry.card_choices ?? [];
  const skippedCards = cards.length > 0 && !cards.some((choice) => choice.picked);

  return (
    <div className="absolute inset-0">
      <CombatStillFallback
        entry={entry}
        character={character}
        dead={dead}
        backgroundUrl={backgroundUrl}
      />
      {overlayEncounter && encounter && characterRow ? (
        <HistoryLastSceneErrorBoundary key={encounter.id} fallback={null}>
          <div className="absolute inset-0">
            <EncounterSceneStage
              encounter={encounter}
              character={characterRow}
              monsters={monsters}
              serviceLocale={serviceLocale}
              interactive={false}
              showCharacter
              fill
              lockedFormationIndex={formationIndex}
              selectedMoveId={dead ? "DEAD" : null}
              loopSelectedMove={false}
              holdDeathPose={dead && phase.kind !== "dying"}
              keepFallbackUntilPlayed
              monsterFallbackUrl={lastSceneMonsterFallbackUrl}
            />
          </div>
        </HistoryLastSceneErrorBoundary>
      ) : null}
      {phase.kind === "loot" ? (
        <CombatLootScreen
          items={loot}
          resolvedCount={phase.resolvedCount}
          beatProgress={phase.beatProgress}
          entry={entry}
          gameLocale={gameLocale}
          locTables={locTables}
          relicsById={relicsById}
          potionsById={potionsById}
          cardsById={cardsById}
          serviceLocale={serviceLocale}
        />
      ) : null}
      {phase.kind === "cards" ? (
        <CardRewardScreen
          choices={cards}
          cardsById={cardsById}
          gameLocale={gameLocale}
          serviceLocale={serviceLocale}
          locTables={locTables}
          skipped={skippedCards}
          beatProgress={phase.beatProgress}
          enchantedCards={entry.cards_enchanted}
        />
      ) : null}
    </div>
  );
}

function CombatStillFallback({
  entry,
  character,
  dead,
  backgroundUrl,
}: {
  entry: ReplayHistoryEntry;
  character: string;
  dead: boolean;
  backgroundUrl: string;
}) {
  const roomIds = roomMonsterIds(entry);
  const slots = lastSceneMonsterSlots(entry.rooms?.[0]?.model_id);
  return (
    <div className="absolute inset-0">
      <SceneArt src={backgroundUrl} hideOnError={false} className="absolute inset-0 h-full w-full object-cover" />
      <SceneArt
        src={characterCombatArtSrc(character)}
        className="absolute bottom-[8%] left-[6%] h-[62%] w-[22%] object-contain object-bottom drop-shadow-[0_12px_18px_rgba(0,0,0,0.65)]"
      />
      {roomIds.map((id, index) => {
        const slot = slots[index];
        const count = Math.max(roomIds.length, 1);
        const style = slot
          ? {
              left: `${slot.leftPct}%`,
              top: `${slot.topPct}%`,
              opacity: 1,
              transform: dead
                ? "translate(-50%, -100%) scale(0.94)"
                : "translate(-50%, -100%)",
            }
          : {
              left: `${48 + (index * 38) / count}%`,
              bottom: "10%",
              opacity: 1,
              transform: dead ? "scale(0.94)" : "none",
            };
        return (
          <div
            key={`${id}-${index}`}
            className={cn(
              "absolute h-[52%] w-[20%] transition-all duration-500",
              dead && "grayscale contrast-125",
            )}
            style={style}
          >
            <SceneArt
              src={monsterStillUrl(id)}
              alt={prettifyId(stripReplayId(id))}
              className="h-full w-full object-contain object-bottom drop-shadow-[0_12px_18px_rgba(0,0,0,0.7)]"
            />
          </div>
        );
      })}
    </div>
  );
}

function ShopScene({
  entry,
  phase,
  cardsById,
  relicsById,
  potionsById,
  serviceLocale,
  gameLocale,
  locTables,
  backgroundUrl,
}: {
  entry: ReplayHistoryEntry;
  phase: LastScenePhase;
  cardsById?: Record<string, CodexCard>;
  relicsById?: Record<string, CodexRelic>;
  potionsById?: Record<string, CodexPotion>;
  serviceLocale: ServiceLocale;
  gameLocale: GameLocale;
  locTables: HistoryLocTables | null;
  backgroundUrl: string;
}) {
  const rows = splitShopCardRows(entry.card_choices ?? [], cardsById);
  const beatProgress = phase.kind === "shop" ? phase.beatProgress : 1;
  const step = phase.kind === "shop" ? phase.step : 0;
  return (
    <div className="absolute inset-0">
      <SceneArt src={backgroundUrl} hideOnError={false} className="absolute inset-0 h-full w-full object-cover" />
      <SceneArt
        src={MERCHANT}
        className="absolute bottom-[4%] right-[2%] h-[82%] w-[42%] object-contain object-bottom drop-shadow-[0_12px_20px_rgba(0,0,0,0.7)]"
      />
      {entry.blitz_merchant_choices?.length ? (
        <BlitzMerchantShopScreen
          entry={entry}
          step={step}
          beatProgress={beatProgress}
          cardsById={cardsById}
          relicsById={relicsById}
          potionsById={potionsById}
          serviceLocale={serviceLocale}
          gameLocale={gameLocale}
          locTables={locTables}
        />
      ) : (
      <MerchantShopScreen
        characterCards={rows.characterCards}
        colorlessCards={rows.colorlessCards}
        relics={(entry.relic_choices ?? []).filter((choice) => choice.id)}
        potions={(entry.potion_choices ?? []).filter((choice) => choice.id)}
        removalUsed={(entry.cards_removed ?? []).some((card) => card.id)}
        cardsById={cardsById}
        relicsById={relicsById}
        potionsById={potionsById}
        serviceLocale={serviceLocale}
        entry={entry}
        beatProgress={beatProgress}
        step={step}
      />
      )}
    </div>
  );
}

function EventScene({
  entry,
  tables,
  phase,
  character,
  sceneLocalMs,
  cardsById,
  relicsById,
  potionsById,
  enchantments,
  serviceLocale,
  gameLocale,
  catalog,
  locTables,
  backgroundUrl,
}: {
  entry: ReplayHistoryEntry;
  tables: GameI18nTables;
  phase: LastScenePhase;
  character: string;
  sceneLocalMs: number;
  cardsById?: Record<string, CodexCard>;
  relicsById?: Record<string, CodexRelic>;
  potionsById?: Record<string, CodexPotion>;
  enchantments?: CodexEnchantment[];
  serviceLocale: ServiceLocale;
  gameLocale: GameLocale;
  catalog: HistoryLastSceneCatalog | null;
  locTables: HistoryLocTables | null;
  monsters: CodexMonster[];
  backgroundUrl: string;
}) {
  const modelId = entry.rooms?.[0]?.model_id;
  const event = catalog ? lookupHistoryEvent(catalog.events, modelId) : undefined;
  const title =
    event?.name
    ?? localizeGame(tables, "events", modelId)
    ?? prettifyId(stripReplayId(modelId ?? "event"));
  const art = event?.imageUrl ?? backgroundUrl;
  const vfxSlug = historyEventVfxSlug(event?.id);
  const fakeMerchant = event?.id === "FAKE_MERCHANT";
  const lanternEvent = isLanternKeyHistoryEntry(entry);
  const lanternFight = isLanternKeyFight(entry);
  const lanternEncounter = catalog
    ? lookupHistoryEncounter(catalog.encounters, "MYSTERIOUS_KNIGHT_EVENT_ENCOUNTER")
    : undefined;
  const revealed = phase.kind === "receipt" || phase.kind === "dying" || phase.kind === "dead"
    || phase.kind === "loot" || phase.kind === "cards" || phase.kind === "upgrade";
  const showChoices = lanternFight
    ? phase.kind === "choice"
    : phase.kind === "choice" || phase.kind === "receipt";
  const beatProgress = phase.kind === "choice" || phase.kind === "receipt" || phase.kind === "upgrade" || phase.kind === "cards" || phase.kind === "loot"
    ? phase.beatProgress
    : 1;
  const choices = eventLastSceneChoices(event, entry.event_choices, entry);
  const slippery = isSlipperyBridgeEntry(entry);
  const holdCount = slipperyHoldCount(entry);
  const sceneStep = lastSceneStepIndex(sceneLocalMs);
  const slipperyChoices = slippery
    ? choices.map((choice) => {
      const optionId = stripReplayId(choice.id).toUpperCase();
      const holding = sceneStep < holdCount;
      return {
        ...choice,
        picked: holding ? optionId.includes("HOLD_ON") : optionId === "OVERCOME",
        locVars: {
          ...choice.locVars,
          HpLoss: slipperyHoldHpLoss(Math.min(sceneStep, Math.max(0, holdCount))),
        },
      };
    })
    : choices;
  const displayedChoices = slippery ? slipperyChoices : choices;
  const enchanted = entry.cards_enchanted?.[0];
  const enchantment = enchanted
    ? enchantments?.find((row) => row.id.toUpperCase() === stripReplayId(enchanted.enchantmentId).toUpperCase())
    : undefined;
  const enchantedCard = enchanted && cardsById
    ? lookupHistoryCard(cardsById, enchanted.cardId)
    : undefined;
  const upgradedId = entry.upgraded_cards?.[0];
  const upgradedCard = upgradedId && cardsById ? lookupHistoryCard(cardsById, upgradedId) : undefined;
  const pickedRelic = (entry.relic_choices ?? []).find((choice) => choice.picked && choice.id);
  const relic = pickedRelic ? lookupHistoryRelic(relicsById, pickedRelic.id) : undefined;
  const relicIcon = relic ? resolveRelicDisplayImage(relic, relic.pool) : null;
  const pickedOption = displayedChoices.find((choice) => choice.picked);
  const removedCardId = entry.cards_removed?.find((card) => card.id)?.id;
  const removedCard = removedCardId && cardsById ? lookupHistoryCard(cardsById, removedCardId) : undefined;
  const loot = combatLootSpecs(entry);
  const cards = entry.card_choices ?? [];
  const skippedCards = cards.length > 0 && !cards.some((choice) => choice.picked);
  const knightDead = lanternFight && phase.kind !== "choice";
  const choiceOverlay = showChoices ? (
    <GameRoomChoicePanel title={title} body={eventOpeningDescription(event)}>
      <GameRoomChoiceList
        choices={displayedChoices}
        revealed={revealed}
        copyFor={(choice) =>
          historyRoomChoiceCopy(choice, tables, "events", {
            choiceLoc: catalog?.choiceLoc,
            locTables,
            event,
            cardsById,
            relicsById,
            potionsById,
            enchantments,
          })
        }
      />
    </GameRoomChoicePanel>
  ) : null;
  const followUps = (
    <>
      <LastSceneDamageVignette
        active={revealed && (entry.damage_taken ?? 0) > 0 && phase.kind !== "loot" && phase.kind !== "cards"}
        progress={beatProgress}
      />
      {phase.kind === "receipt" && enchantedCard && enchantment ? (
        <LastSceneEnchantAttach
          card={enchantedCard}
          enchantment={enchantment}
          progress={beatProgress}
          serviceLocale={serviceLocale}
        />
      ) : null}
      {phase.kind === "receipt" && pickedRelic && relicIcon ? (
        <LastSceneObtainFly
          active
          progress={beatProgress}
          sourceSelector={`[data-history-last-scene-pick="${pickedOption?.id ?? pickedRelic.id}"]`}
          targetSelector={relicTargetSelector(pickedRelic.id)}
          iconUrl={relicIcon}
          kind="relic"
        />
      ) : null}
      {phase.kind === "upgrade" && upgradedCard ? (
        <LastSceneFocusedCard
          card={upgradedCard}
          progress={beatProgress}
          serviceLocale={serviceLocale}
          gameLocale={gameLocale}
          upgradeLevel={1}
          burst
          appearFromZero
        />
      ) : null}
      {phase.kind === "receipt" && slippery && removedCard ? (
        <LastSceneFocusedCard
          card={removedCard}
          progress={beatProgress}
          serviceLocale={serviceLocale}
          gameLocale={gameLocale}
          removed
        />
      ) : null}
      {phase.kind === "loot" ? (
        <CombatLootScreen
          items={loot}
          resolvedCount={phase.resolvedCount}
          beatProgress={phase.beatProgress}
          entry={entry}
          gameLocale={gameLocale}
          locTables={locTables}
          relicsById={relicsById}
          potionsById={potionsById}
          cardsById={cardsById}
          serviceLocale={serviceLocale}
        />
      ) : null}
      {phase.kind === "cards" ? (
        <CardRewardScreen
          choices={cards}
          cardsById={cardsById}
          gameLocale={gameLocale}
          serviceLocale={serviceLocale}
          locTables={locTables}
          skipped={skippedCards}
          beatProgress={phase.beatProgress}
          enchantedCards={entry.cards_enchanted}
        />
      ) : null}
    </>
  );

  if (lanternEvent) {
    return (
      <div className="absolute inset-0" data-history-lantern-key>
        <CombatStillFallback
          entry={entry}
          character={character}
          dead={knightDead}
          backgroundUrl={lanternEncounter?.scene?.backgroundUrl ?? backgroundUrl}
        />
        <div className="pointer-events-none absolute left-[5%] top-[9%] z-10 h-[84%] w-[44%] opacity-95 drop-shadow-[0_24px_34px_rgba(0,0,0,0.62)]">
          <MonsterSpineStage
            asset={LANTERN_KNIGHT_SPINE}
            fallbackImageUrl="/images/sts2/monsters-render/flail_knight.webp"
            fallbackImageClassName="absolute inset-0 z-10 h-full w-full object-contain drop-shadow-2xl"
            imagePriority={false}
            monsterName="철퇴 기사"
            selectedMoveId={knightDead ? "DEAD" : null}
            loopSelectedMove={false}
            holdDeathPose={knightDead && phase.kind !== "dying"}
            keepFallbackUntilPlayed
            showLoadingLabel={false}
            viewportTransitionTime={0}
            className="relative h-full w-full"
          />
        </div>
        {choiceOverlay}
        {followUps}
      </div>
    );
  }

  return (
    <EventRoomArt
      src={art}
      name={title}
      portrait={fakeMerchant ? (
        <div className="absolute inset-0">
          <FakeMerchantSpineStage fallbackImageUrl={art} />
        </div>
      ) : undefined}
      viewportOverlay={vfxSlug ? <EventVfxStage sceneSlug={vfxSlug} /> : null}
    >
      {choiceOverlay}
      {followUps}
    </EventRoomArt>
  );
}

function AncientScene({
  entry,
  tables,
  phase,
  cardsById,
  relicsById,
  potionsById,
  enchantments,
  catalog,
  locTables,
  backgroundUrl,
  serviceLocale,
  gameLocale,
}: {
  entry: ReplayHistoryEntry;
  tables: GameI18nTables;
  phase: LastScenePhase;
  cardsById?: Record<string, CodexCard>;
  relicsById?: Record<string, CodexRelic>;
  potionsById?: Record<string, CodexPotion>;
  enchantments?: CodexEnchantment[];
  catalog: HistoryLastSceneCatalog | null;
  locTables: HistoryLocTables | null;
  backgroundUrl: string;
  serviceLocale: ServiceLocale;
  gameLocale: GameLocale;
}) {
  if (!catalog) {
    return <div className="absolute inset-0 bg-black" data-history-last-scene-loading="ancient" />;
  }

  const modelId = entry.rooms?.[0]?.model_id;
  const ancient = lookupHistoryAncient(catalog.ancients, modelId);
  const title =
    ancient?.name
    ?? localizeGame(tables, "ancients", modelId)
    ?? localizeGame(tables, "events", modelId)
    ?? prettifyId(stripReplayId(modelId ?? "ancient"));
  const choices = entry.ancient_choice ?? [];
  const copyFor = (choice: ReplayChoice) =>
    historyRoomChoiceCopy(choice, tables, "ancients", {
      choiceLoc: catalog?.choiceLoc,
      locTables,
      cardsById,
      relicsById,
      potionsById,
      enchantments,
    });
  const pickedAncientRelic = choices.find((choice) => choice.picked && choice.id);
  const ancientRelic = pickedAncientRelic
    ? lookupHistoryRelic(relicsById, pickedAncientRelic.id)
    : undefined;
  const ancientRelicIcon = ancientRelic
    ? resolveRelicDisplayImage(ancientRelic, ancientRelic.pool)
    : null;
  const upgradedId = entry.upgraded_cards?.[0];
  const upgradedCard = upgradedId && cardsById ? lookupHistoryCard(cardsById, upgradedId) : undefined;
  const overlay = (
    <>
      <GameRoomChoicePanel title={title}>
        <GameRoomChoiceList choices={choices} revealed copyFor={copyFor} />
      </GameRoomChoicePanel>
      {phase.kind === "receipt" && pickedAncientRelic && ancientRelicIcon ? (
        <LastSceneObtainFly
          active
          progress={phase.beatProgress}
          sourceSelector={`[data-history-last-scene-pick="${pickedAncientRelic.id}"]`}
          targetSelector={relicTargetSelector(pickedAncientRelic.id)}
          iconUrl={ancientRelicIcon}
          kind="relic"
        />
      ) : null}
      {phase.kind === "upgrade" && upgradedCard ? (
        <LastSceneFocusedCard
          card={upgradedCard}
          progress={phase.beatProgress}
          serviceLocale={serviceLocale}
          gameLocale={gameLocale}
          upgradeLevel={1}
          burst
          appearFromZero
        />
      ) : null}
    </>
  );

  if (ancient) {
    return (
      <AncientSceneStage ancient={ancient} fill>
        {overlay}
      </AncientSceneStage>
    );
  }

  return (
    <div className="absolute inset-0">
      <SceneArt src={backgroundUrl} hideOnError={false} className="absolute inset-0 h-full w-full object-cover" />
      {overlay}
    </div>
  );
}

function TreasureScene({
  entry,
  gameLocale,
  phase,
  cardsById,
  relicsById,
  potionsById,
  serviceLocale,
  locTables,
  actId,
}: {
  entry: ReplayHistoryEntry;
  gameLocale: GameLocale;
  phase: LastScenePhase;
  cardsById?: Record<string, CodexCard>;
  relicsById?: Record<string, CodexRelic>;
  potionsById?: Record<string, CodexPotion>;
  serviceLocale: ServiceLocale;
  locTables: HistoryLocTables | null;
  actId: string;
}) {
  const open = phase.kind !== "chest";
  const loot = combatLootSpecs(entry);
  const cards = entry.card_choices ?? [];
  const skippedCards = cards.length > 0 && !cards.some((choice) => choice.picked);
  return (
    <div className="absolute inset-0 bg-black">
      <TreasureRoomStage actId={actId} open={open} />
      {phase.kind === "loot" ? (
        <CombatLootScreen
          items={loot}
          resolvedCount={phase.resolvedCount}
          beatProgress={phase.beatProgress}
          entry={entry}
          gameLocale={gameLocale}
          locTables={locTables}
          relicsById={relicsById}
          potionsById={potionsById}
          cardsById={cardsById}
          serviceLocale={serviceLocale}
        />
      ) : null}
      {phase.kind === "cards" ? (
        <CardRewardScreen
          choices={cards}
          cardsById={cardsById}
          gameLocale={gameLocale}
          serviceLocale={serviceLocale}
          locTables={locTables}
          skipped={skippedCards}
          beatProgress={phase.beatProgress}
          enchantedCards={entry.cards_enchanted}
        />
      ) : null}
    </div>
  );
}

function RestScene({
  entry,
  gameLocale,
  phase,
  character,
  cardsById,
  relicsById,
  potionsById,
  serviceLocale,
  backgroundUrl,
  actId,
}: {
  entry: ReplayHistoryEntry;
  gameLocale: GameLocale;
  phase: LastScenePhase;
  character: string;
  cardsById?: Record<string, CodexCard>;
  relicsById?: Record<string, CodexRelic>;
  potionsById?: Record<string, CodexPotion>;
  serviceLocale: ServiceLocale;
  backgroundUrl: string;
  actId: string;
}) {
  const fireUrl = restSiteFireUrl(actId);
  return (
    <div className="absolute inset-0">
      <SceneArt src={backgroundUrl} hideOnError={false} className="absolute inset-0 h-full w-full object-cover" />
      <RestSiteCharacterStage character={character} actId={actId} />
      <SceneArt
        src={fireUrl}
        className={restSiteFireClassName(actId)}
      />
      {phase.kind === "choice" || phase.kind === "receipt" ? (
        <RestSiteScreen
          entry={entry}
          gameLocale={gameLocale}
          revealed={phase.kind === "receipt"}
          prompt={restSitePrompt(gameLocale)}
        />
      ) : null}
      {phase.kind === "receipt" ? (
        <RoomResultReceipt
          entry={entry}
          gameLocale={gameLocale}
          serviceLocale={serviceLocale}
          cardsById={cardsById}
          relicsById={relicsById}
          potionsById={potionsById}
        />
      ) : null}
    </div>
  );
}

function DeathScene({
  entry,
  run,
  tables,
  gameLocale,
  serviceLocale,
  deathLabel,
  character,
  playerId,
  sceneLocalMs,
  backgroundUrl,
}: {
  entry: ReplayHistoryEntry;
  run: ReplayRun;
  tables: GameI18nTables;
  gameLocale: GameLocale;
  serviceLocale: ServiceLocale;
  deathLabel: string;
  character: string;
  playerId?: number;
  sceneLocalMs: number;
  backgroundUrl: string;
}) {
  const salt = Math.round((entry.current_hp ?? 0) + (entry.damage_taken ?? 0) + run.seed.length);
  const causeId = run.killed_by_encounter ?? run.killed_by_event ?? entry.rooms?.[0]?.model_id;
  const cause =
    localizeGame(tables, "encounters", causeId)
    ?? localizeGame(tables, "events", causeId)
    ?? (causeId ? prettifyId(stripReplayId(causeId)) : deathLabel);
  return (
    <div className="absolute inset-0">
      <SceneArt src={backgroundUrl} hideOnError={false} className="absolute inset-0 h-full w-full object-cover" />
      <SceneArt
        src={characterCombatArtSrc(character)}
        className="rich-jitter absolute bottom-[8%] left-[8%] h-[55%] w-[22%] object-contain object-bottom opacity-80"
      />
      <GameOverPanel>
        <SceneArt src={SKULL} className="h-10 w-10 object-contain" />
        <HistoryGameOverScreen
          run={run}
          playerId={playerId}
          localMs={sceneLocalMs}
          cause={cause}
          salt={salt}
          gameLocale={gameLocale}
          serviceLocale={serviceLocale}
        />
      </GameOverPanel>
    </div>
  );
}

function GameOverPanel({ children }: { children: React.ReactNode }) {
  return (
    <HudSafe>
      {/* Game chrome: a .dark island, so light mode's ink tokens never paint onto the popup art. */}
      <div
        className="dark relative flex w-full max-w-sm flex-col items-center gap-2 px-8 py-8"
        style={{ backgroundImage: `url(${CONFIRM_POPUP})`, backgroundSize: "100% 100%" }}
      >
        {children}
      </div>
    </HudSafe>
  );
}
