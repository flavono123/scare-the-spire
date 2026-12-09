# Combat Simulator (dev only)

`/dev/combat-sim` plays a short, deterministic combat on a 1080x1920 portrait
stage so `pnpm shorts:capture` can turn it into frames for slseoun-shorts.
It exists only on the dev server: the page renders when
`process.env.NODE_ENV === "development"` and calls `notFound()` otherwise, and
that check is inlined at build time, so production drops the dynamic import
and emits no engine or scene chunk. It is not in the sitemap, nav or search
index, and `robots` is noindex. To check a production build, grep the
emitted JS (`.next/static`, `.next/server`) for
strings such as `doormaker-grasp-0.102.0` or `data-combat-sim-stage`: they
must appear only under `.next/dev`.

- Engine (pure, no DOM): `src/lib/combat-sim/` (`engine.ts`, `timeline.ts`,
  `card-effects.ts`, `hooks.ts`; `catalog.ts` builds the per-version data on the
  server).
- Scene: `src/app/(main)/dev/combat-sim/`.
- Test: `pnpm test:combat-sim` (`scripts/combat-sim.spec.ts`, engine only).
- Assets: `python3 scripts/extract-combat-ui-assets.py --archive-version 0.102.0`
  writes `public/images/sts2/combat-ui/**` and `data/sts2/combat-ui-assets.json`
  (energy counter layers, pile buttons, block icon, archived power icons).

## Game engine and the combat lab

The TypeScript engine above ports a few cards by hand for the shorts scene. For
rules, the game's own combat engine answers instead:
`scripts/sts2-combat-harness` loads `sts2.dll` (0.113.0 by default, `GameDir` in
the csproj) in a plain .NET 9 process with the game's `TestMode` on and Godot
patched out (`Headless.cs`: node singletons are null, the Godot clock and command
line are stubbed, and every other Godot entry point throws a managed exception
naming the game code that reached it, instead of segfaulting). Every card,
relic, potion, power, orb, star, monster move and enemy turn is the game's code.

- Input: the same JSON as [Input](#input) (`character`, `encounter` or `monsters`,
  `relics` replacing the starting ones, `potions`, `hand`/`drawPile`/`discardPile`/`exhaustPile`
  with `+` and `*N`, `energy`, `maxEnergy`, `stars`, `hp`, `maxHp`, `block`, `monsterHp`,
  `monsterMaxHp`, `monsterBlock`, `powers` (`POISON:5` or `POISON_POWER:5`), `startPowers`, `moves`,
  `orbs`, `ascension`, `seed`, `console`, `goal`). Combat starts as the game starts it (relics' combat
  start such as Lantern's energy, the opening draw), then the input overrides what it names, then
  `console` lines run in order. Listed monsters run in the first encounter they appear in.
- Console: the game's own dev console commands (`DevConsole`, `AbstractConsoleCmd.Process`) that act
  on a combat: `card`, `remove_card`, `upgrade`, `afflict`, `enchant`, `relic`, `potion`, `power`,
  `energy`, `stars`, `block`, `heal`, `damage`, `kill`, `draw`, `godmode`, `die` (`op: commands`
  lists them with the game's args). Ids are the game's (`power POISON_POWER 5 1`), and target
  indices are the console's: creatures with 0 for the player for `power`, `block`, `damage` and
  `heal`, enemies from 0 for `kill`. A setup line the game refuses is reported and skipped.
- Actions: `play` (`card` or `hand` index, `target` monster index, `choose` for
  card prompts: `["X"]` for one prompt, `[["X"], ["Y"]]` for two; without it a
  prompt takes the first cards it must), `potion`, `console` (`cmd`, one console line), `endTurn`.
- Reply: a snapshot per step (encounter, piles, energy, stars, orbs, relics, potions,
  player and monster HP, block, powers, slot, move, the move list, and intents with
  the game's damage on the player), the prompts a step met, and on
  `endTurn` `kill`: every enemy dead before the player's next turn, player alive.
  Poison fires as the enemy turn starts and Doom on enemies as it ends
  (`DoomPower.BeforeSideTurnEnd`), after their moves; `enemyActed` says whether
  they moved first. `hpLost` is the HP the player lost from ending the turn until
  it came back (`CombatManager.SwitchSides`), and `fullBlock` is none lost.
  A console step carries the game's `output`; the opening step lists the setup's.
- `op: solve` searches one turn breadth-first (every playable card and target,
  potions, end turn), replaying each path in a fresh combat, and lists the
  lines that meet the setup's `goal` shortest first (`kill`, `block` for a full
  block, or either when absent; about 20 ms a node). Prompts take their default
  pick there.
- Check: `~/.dotnet/dotnet run -c Release --project scripts/sts2-combat-harness -- --check`
  (with Lantern's 4 energy, Accelerant+ then Outbreak+ kills the Decimillipede in 3 actions).
- Dev server: `/api/dev/combat-engine` (development only) keeps one harness
  process (`src/lib/combat-sim/game-engine.ts`, built on first use and after a
  source edit).
- Combat lab, `/dev/combat-sim/lab`: the board is the shorts scene (`CombatStage`)
  drawn from the engine's snapshot (its costs, playability, intents and deaths
  override the TypeScript engine's), with potions, relics, orbs and stars on top.
  The URL (setup and actions) is the whole state: the page replays it in the
  engine on the server and builds the board for what any step shows
  (`lab/lab-board.ts`). 판 구성: a click on a creature, the orb, a pile, the hand
  or the top bar opens its editor (the setup, so the turn as it starts), and the
  판 tab sets the goal. 플레이: click cards and potions; one that needs a target
  lifts with the game's targeting arrow (`TargetingArrow`) until a press is
  released over an enemy, by drag or by a second click (Escape or right click
  cancels); end the turn; the step log shows any step, answers card prompts, and
  undoes. The console under the board adds setup lines in 판 구성 and turn actions
  in 플레이, and while it has focus the board shows the creature indices. The
  verdict reads 몰살 and 완막 against the goal. The solver loads a line into 플레이.
  Monsters summoned mid-turn are not drawn (the snapshot lists the setup's).

## Input

One object of top-level axes, given as `?json=<url-encoded JSON>`, as
`?preset=<name>` (`src/lib/combat-sim/scenarios.ts`), or as query keys. Query
keys override the preset and JSON.

| Key | JSON | Query | Notes |
| --- | --- | --- | --- |
| version | `"0.102.0"` | `version=0.102.0` | Values and text via `getVersionedEntity`; card TargetType, move intents the versioned monster lost, and GRASP_POWER/WEIGHTED text come from `~/sts2-builds/<version>/canonical`. |
| character | `"SILENT"` | `character=SILENT` | HP and max energy from character data. Optional; required by the `player` and `cards` parts. |
| parts | `["player", "cards"]` | `parts=player,cards`, `parts=none` | What the stage shows and the server loads. The encounter (background, monsters, intents, monster HP) is always there; `player` adds the character and its HP bar, `cards` the hand, piles, energy orb and card play. Default: both with a character, none without (encounter only). Without `cards`, no card data, affliction text, energy counter, card trail or energy VFX is loaded and card actions are skipped. |
| speed | `"fast"` | `speed=fast` | Game speed (FastMode): `normal` (default), `fast`, `instant`. Changes only how long the game waits and how long some tweens run; steps and final state are the same in every mode (see [Speed](#speed-fastmode)). |
| encounter | `"DOORMAKER_BOSS"` | `encounter=AXEBOTS_NORMAL` | Composition from the archived `Encounters/<Name>.cs`, else site data. Required unless `monsters` is given. |
| monsters | `["ASSASSIN_RUBY_RAIDER", "BYRDONIS"]` | `monsters=ASSASSIN_RUBY_RAIDER,BYRDONIS,TRACKER_RUBY_RAIDER` | The monsters on stage, in order, whatever encounter they come from. Each takes its bounds, visual position and scale from any encounter scene that has it (`data/sts2/encounter-scene-assets.json`); the background comes from `encounter` when given, else from the first encounter whose scene has the first monster. Three or more are shrunk (the monsters only) to fit the monster region, as in the game's auto layout. |
| composition | `2` | `composition=1` | Which of the site's compositions (`encounters.json` `compositions[N]`) the monsters come from, when `monsters` is not given. Without it the archived source's list is used when it is the whole encounter, else `compositions[0]` (with a warning: BOWLBUGS_WEAK builds a random Egg or Nectar, the source does not name them, so it is Rock + Egg). `window.__sim.state()` carries `composition` (null: archived source or `monsters=`), `compositionCount` and `encounter`. |
| ascension | `9` | `ascension=9` | Ascension 0..10. From 8 (ToughEnemies) the monsters' higher HP range, from 9 (DeadlyEnemies) their higher damage, repeat counts and start power amounts (the site data's two columns). HP is rolled inside `MinInitialHp..MaxInitialHp` with `seed` (its own stream per monster: the game's RNG order is not reproduced) and the roll is the max HP. `__sim.state()` carries `ascension`. |
| dread | `true` | `dread=1` | Dread run. Applies the act's boss dominion to the encounter (below); a boss room gets none (`RemoveDominionIfRoomIsBoss`) and its monsters read `IsDread()` values instead. |
| dominion | `"KAISER_CRAB"` | `dominion=KAISER_CRAB` | Whose dominion: a dominion or boss id (`KAISER_CRAB`, `KAISER_CRAB_BOSS`, `the_kin`). A run rolls one of the act's bosses; without it the first boss in the act's `BossDiscoveryOrder` is used, with a warning that lists the others. `__sim.state()` carries `dread` and `dominion`. |
| startPowers | `false` | `startPowers=0` | The monsters' `AfterAddedToRoom` power applications (Plating, Artifact, Hard To Kill, Imbalanced, ...) are applied at setup before `powers`; `0` leaves only `powers` (add it where `powers=` already supplies them by hand). |
| monsterHp | `{ "BYRDONIS": 33 }` | `monsterHp=BYRDONIS=33,1=20` | Current HP per monster (id or index); max HP stays the monster's own (raised to the value when it is higher). A scene that must end in a kill sets the HP the card can take. |
| energy, maxEnergy | `3`, `3` | `energy=3/3` | |
| hp | `70` | `hp=40` | Player current HP. `hp=0` is not an input: it is the view option that hides the health bars (see below). |
| hand, drawPile, discardPile, exhaustPile | `["PREPARED+", "STRIKE_SILENT*5"]` | `hand=ACROBATICS,PREPARED+`, `draw=…`, `discard=…`, `exhaust=…` | `+` is upgraded, `*N` repeats. Order is kept; draws take `drawPile[0]` first. |
| powers | `{ "DOORMAKER": ["GRASP_POWER:1"], "player": [] }` | `powers=DOORMAKER=GRASP_POWER:1` | Key: `player`, a monster id, or a monster index. Applied at setup, so `AfterApplied` runs. |
| moves | `{ "DOORMAKER": "GRASP" }` | `moves=DOORMAKER=GRASP` | Current move (intent); default is the move graph's initial move. |
| relics | `[]` | — | Accepted, ignored. |
| seed | `1` | `seed=7` | Only used to reshuffle the discard pile into an empty draw pile. |
| script | see below | `script=wait:600,play:ACROBATICS,…` | |

Script actions:

| JSON | Query token | Effect |
| --- | --- | --- |
| `{ "do": "play", "card": "PREPARED+", "target": 0, "choose": ["STRIKE_SILENT"] }` | `play:PREPARED+@0>STRIKE_SILENT\|STRIKE_SILENT` | Play the first hand card with that id and upgrade state. `choose` names the cards a discard prompt picks (from the right of the hand); without it the rightmost cards are discarded. |
| `{ "do": "endTurn" }` | `end`, `end_turn` | The player's turn ends: hand to discard (Retain stays, Ethereal exhausts), then the player-side turn-end powers run (Lagavulin Matriarch's dominion: -1 Strength and Dexterity, then it is gone). Works without the `cards` part. |
| `{ "do": "monsterTurn" }` | `monsters` | The enemies' turn: Plating counts down (after round 1), each monster runs its current move's attack intents and follows its move graph, then Plating gives block again and Weak, Vulnerable and Frail tick down. Plating block shows after this step, not after `end`. |
| `{ "do": "startTurn" }` | `start` | Block clears, energy refills, draw 5 (the turn number still advances without the `cards` part). |
| `{ "do": "addCard", "card": "SHIV", "pile": "hand" }` | `add:SHIV@hand` | A card enters combat; runs `AfterCardEnteredCombat`. |
| `{ "do": "wait", "ms": 600 }` | `wait:600` | |

Encounter-only scenes (e.g. `preset=axebots-0.103.2` vs `axebots-0.104.0`,
or `?version=0.103.2&encounter=AXEBOTS_NORMAL&script=wait:2000`) move the
encounter down, give the monsters the full width and grow the background.

View options (not part of the input): `t=<ms>|end` starts paused there,
`autoplay=1`, `frame=<css width>` (default 360), `badges=1` shows
unimplemented/rejected tags in the frame (the dev panel log always lists them).

| Key | Effect |
| --- | --- |
| `hp=0` | Hides the health bars and the power row under them (any other `hp=N` is the player's HP). |
| `intents=0` | Hides the intent icons. |
| `ui=card` | Card-only interface: no hand, energy orb or piles; only the card being played (from hover on) with its glow and trail is drawn. The card lands where the game puts it, (960, 440) on the 1920x1080 screen: the stage center in x, and in y the game's 300 px above the creatures' feet (`enemyBaselineY` 740) times 1.15. The scene takes the card-less band (feet y 1240, background 1560 high) unless the next two say otherwise. |
| `bgHeight=<px>`, `feetY=<px>` | The scene band: how high the background is and where the creatures' feet stand (stage px, top of the stage is 0). |
| `crop=<px>` | The stage is only that tall (default 1920), so a PNG of the stage is exactly the window. |
| `layer=scene\|vfx\|card` | Draws that layer alone on a transparent stage (`scene`: background, creatures, bars, intents; `vfx`: hit VFX and damage numbers; `card`: the cards, glow, trail and targeting arrow). The screen shake moves every layer the same, so they register. `shorts:capture --layers scene,vfx,card` saves each on its own PNG. |
| `layout=shorts` | `ui=card`, `hp=0`, `intents=0`, `bgHeight=1050`, `feetY=840`, `crop=1050`: the scene for a title-less shorts window (1080x1050). Any key above overrides it. Hand, orb and piles are not drawn, so nothing sits in the bottom 576 px or the right 130 px that the shorts UI covers. |

## Rules implemented

Read from the archived build source (`~/sts2-builds/<version>/src`), checked
against 0.102.0:

- Card play order (`PlayCardAction`, `CardModel.OnPlayWrapper`, read from the
  async state machine's await numbering): `CanPlay` (Unplayable keyword,
  energy), pay energy, hand -> play (`AddDuringManualCardPlay`), then
  `BeforeCardPlayed`, the card's `OnPlay`, enchantment `OnPlay` (not
  simulated), affliction `OnPlay`, `AfterCardPlayed`,
  `CustomScaledWait(0.15, 0.3)` minus the time since the card reached the play
  pile, then the result pile: Power is removed, Exhaust keyword exhausts,
  otherwise discard. The `CustomScaledWait(0.25, 0.35)` in `OnPlayWrapper` is
  on the auto-play path only. Attacks trigger the attacker's "Attack"
  animation inside `DamageCmd.Attack`; skills trigger none.
- Draw (`CardPileCmd.Draw`): one at a time from the top, stops at 10 cards in
  hand; an empty draw pile takes the discard pile shuffled (seeded RNG, not the
  game's `Rng.Shuffle` order).
- `PlayerCmd.LoseEnergy`: clamps at 0.
- Damage removes block first, then HP. Strength/Weak/Vulnerable and
  Dexterity/Frail are not applied; when present the step is tagged unimplemented.

### Card presentation (any card)

A card with no hand-written recipe below still shows what the game shows when it is played. `scripts/extract-card-presentation.py`
reads every `Cards/<Card>.cs` `OnPlay` from the archived source into `data/sts2/card-presentation.json`: in source order
the owner's `TriggerAnim` (Cast, PowerUp, Attack; the delay is the character's `CastAnimDelay`, `PowerUpAnimDelay`, `AttackAnimDelay`),
dedicated VFX nodes (`N...Vfx.Create`) with their `Cmd.Wait`, `DamageCmd.Attack` chains (`WithHitCount`, `WithNoAttackerAnim`,
`WithAttackerAnim`, `WithHitFx`, targeting) and `GainBlock`. The engine replays them (`runPresentation`): the animation, the VFX at
the target, the wait (not scaled by Fast, skipped on Instant), then the damage number and the monster's hit or death. The commands it
does not replay (`PowerCmd.Apply`, `CardPileCmd.Draw`, ...) are listed as unimplemented. Comet is Cast, the 50b598 missile at the bottom
of the target's hitbox, a 0.2 s wait and 33 damage, then "미구현: 혜성: PowerCmd.Apply". The data is the 0.113.0 source's; a run on another
version warns that the animations and VFX may differ. Recipe cards (Strike, Defend, ...) get their hit VFX from the same data.

### Hit VFX, screen shake and the targeting arrow

- `scripts/extract-hit-vfx.py` renders the `WithHitFx` scenes (and the dedicated nodes it has a port for) from the game package with
  MegaDot (`~/Applications/MegaDot.app`) on a transparent 1920x1080 frame at 30 fps and packs each into one WebP sheet:
  `public/images/sts2/vfx/hit/*.webp`, `data/sts2/hit-vfx-assets.json` (frame size, columns, the target point inside a frame, duration).
  `scripts/godot/hit-vfx/main.gd` does what the shared C# players do (MegaDot does not load C# scripts): NVfxParticleSystem turns every
  particle node on, NSpriteAnimator shows its frames in turn; `NSmallMagicMissileVfx` is ported from its source. A MegaDot window opens
  for about a second per scene (it does not draw headless), is kept on top (an occluded window repeats frames) and a frozen render is
  retried. Rendered: `vfx_attack_slash`, `attack_blunt`, `giant_horizontal_slash`, `dramatic_stab`, `rock_shatter`, `bloody_impact`,
  `molten_fist`, `coin_explosion_regular`, `thrash`, and Comet's missile. Not rendered, because their root is a dedicated C# or Spine node
  that has to be ported one by one: `heavy_blunt` (NHeavyBluntVfx), `starry_impact`, `flying_slash`, `bite`, and every other `N...Vfx` a card creates.
  The slash's random rotation is baked at the middle of its range. The sheet plays once at the `vfx` event, at the target's center
  (default), base (`WithHitVfxSpawnedAtBase`) or the bottom of its hitbox, scaled with the creature.
- Screen shake (`screen-shake.ts`): `CreatureCmd.Damage` calls `NGame.ScreenShake` with Weak / Medium / Strong by the damage that got
  through (under 6 / under 11 / more; a fully blocked hit is Weak), Short (0.3 s), as a `ScreenPunchInstance`. The angle is seeded by
  the step; the multiplier is 1 (the game's setting default is not mapped). It moves all layers.
- Targeting arrow (`targeting-arrow.tsx`, textures from `scripts/extract-targeting-arrow.py`): while a single-target card is lifted
  (the `select` beat) 19 segments and a head run along `NTargetingArrow`'s Bezier from the card to the target, tinted E61E1B.

Card effects (`card-effects.ts`; numbers come from the versioned card vars):

| Op | Cards |
| --- | --- |
| draw N, then discard N chosen | ACROBATICS (draw Cards, discard 1), PREPARED (draw/discard Cards) |
| block | DEFEND_* (all five), SURVIVOR (then discard 1) |
| damage to target | STRIKE_* (all five), NEUTRALIZE (Weak tagged unimplemented) |

Any other card pays its cost and goes to its result pile; its effect is shown
as "미구현: <card> 효과".

Power and affliction hooks (`hooks.ts`):

| Id | Hook | Rule | Checked builds |
| --- | --- | --- | --- |
| GRASP_POWER | AfterApplied | Afflict every player card without an affliction with WEIGHTED(Amount) | 0.102.0–0.104.0 |
| GRASP_POWER | AfterCardEnteredCombat | Same, for the entering card | 0.102.0–0.104.0 |
| GRASP_POWER | AfterRemoved | Clear WEIGHTED from every card | 0.102.0–0.104.0 |
| WEIGHTED | affliction OnPlay | `PlayerCmd.LoseEnergy(Amount)` | 0.102.0–0.104.0 |

Other hook points (`beforeCardPlayed`, `afterCardPlayed`) are wired but no power
uses them yet. A rule used outside its checked builds adds a warning.

Monster turn: single and multi attack intents deal `damageValues[key].normal`
x repeat; every other intent (buff, debuff, summon, phase power swaps) is
tagged unimplemented.

## Ascension, Dread and what a monster starts with

Everything here is read from the build archive (`~/sts2-builds/<version>`: `src` and the site data of that version), and
`scripts/combat-sim.spec.ts` pins it for 0.113.0.

- **Values** (`csharp-values.ts`): HP, damage and repeat counts come from the site data's normal and ascension columns. Dread (and an HP the
  data leaves empty, like Test Subject's `FirstFormHp`) reads the monster class's own expressions: the properties of
  `Monsters/<Monster>.cs` (`MinInitialHp`, `<Key>Damage`, `<Power>Amount`, `repeat_expression`) over `GetValueIfAscension`,
  `HasAscension`, `IsDread`, `?:`, `+ - * /`, comparisons and the class's other properties. Anything outside that (state fields like
  `_respawns`, other classes, `IsDread` inside a move body such as Queen's strength) is not read: the site data's value is kept.
  Dread never changes which moves a boss has, only these numbers.
- **Move graph**: the first move can be a branch state (`INIT_MOVE`, `RAND`); it is resolved to a real move. A conditional takes the first
  branch whose condition holds (only `base.Creature.SlotName == "first"` can be evaluated: Exoskeletons, Mytes; with `monsters=` the slot is
  first, second, ... by position), any other condition takes the first branch and warns; a random branch is a weighted draw that skips the previous
  move when the branch says `cannot_repeat`. Cooldowns and conditions on combat state (`IsOffBalance`, `CanFabricate`) are not evaluated.
- **Start powers**: `initial_power_applications` of the monster data, on itself (Artifact, Hard To Kill) or on the player (Rocket's Surrounded). Plating
  also starts round 1 with its block (`PlatingPower.BeforeSideTurnStart`).
- **Dominions** (`dread.ts`, 0.113.0 source, checked against the archived class by the spec): Aeonglass (player Aeonglass Dominion 1), Ceremonial
  Beast (enemy Ritual 1), Insatiable (player Insatiable Dominion 1), Kaiser Crab (enemy Plating 7), Kin (player Weak 2 and Frail 2), Knowledge
  Demon (a choose-a-card screen, Sloth or Amnesia, before the first draw; the sim shows it for 2 s and takes the first card, its `OnChosen` effect is
  listed as unimplemented), Lagavulin Matriarch (player power that turns into -1 Strength and Dexterity at the end of turn 1), Queen (player You Are Mine 3),
  Soul Fysh (a Beckon at a random place of the draw pile), Test Subject (enemy Strength 3), Vantom (enemy Slippery 2 in an elite room, else 1),
  Waterfall Giant (enemy Explosive: 3 for several monsters, 4 weak, 7 elite, else 5). The players' powers show on the player's bar (`parts=player`);
  the cards need `parts=cards`. A power's own effect runs only if it is one of the hooked powers below; the others are on the bar and are
  listed once as "턴 효과" when a turn ends.
- **Powers change numbers** (`modifiers.ts`): the intent number and the real hit use Strength (additive), the attacker's Weak (x0.75) and the target's
  Vulnerable (x1.5), rounded down, so Test Subject's Strength 3 shows in the intents and in the damage; the player's cards use the same; block uses
  Dexterity and Frail (x0.75). Relics, enchantments, Vigor, Intangible and the like are not applied, and the game's final rounding was not read.
- **Turn-end powers** (`SIDE_TURN_HOOKS` in `hooks.ts`): Plating (block at the end of its side's turn, one less each round after the first), Lagavulin
  Matriarch's dominion power, and Weak, Vulnerable and Frail ticking down after the enemies' turn. Any other power whose class overrides a side-turn hook
  is reported, not run.

## Speed (FastMode)

`speed` follows the game's FastMode setting (`PrefsSave.FastMode`). Values are
read from the 0.102.0 build source: every `Cmd.CustomScaledWait(fast,
standard)` the simulated commands reach and every `FastMode` branch in them
(`Cmd`, `CardPileCmd`, `NCard`, `NCreature`, `NCreatureStateDisplay`,
`NHealthBar`, `Neutralize`). `CustomScaledWait` waits `fast` on Fast,
`standard` on Normal and nothing on Instant; tweens keep the game's Instant
durations (0.01 s) instead of 0. NCardFlyVfx (discard flights), the hand
holder lerps and the hand layout have no FastMode branch, so they are the
same in every mode. Rows marked "일반 값 유지" were not checked per mode and
keep the Normal value in every mode.

| What | Game source | Normal | Fast | Instant |
| --- | --- | --- | --- | --- |
| Draw, card entering combat (awaited pile tween) | `CardPileCmd.AppendPileLerpTween` | 0.25 s | 0.1 s | 0.01 s |
| Played card to the play position (position tween; awaited only for Power cards) | `AddDuringManualCardPlay` | 0.25 s | 0.1 s | 0.01 s |
| Played card scale to 0.8 | same | 0.25 s | 0.25 s | 0.25 s |
| Wait after the card's effects (minus time since the play move) | `OnPlayWrapper`: `CustomScaledWait(0.15, 0.3)` | 0.3 s | 0.15 s | 0 |
| Attack animation wait (card attack, monster attack) | `CreatureCmd.TriggerAnim`: `CustomScaledWait(min(delay / 2, 0.25), delay)` | delay | min(delay / 2, 0.25 s) | 0 |
| Neutralize's attack delay | `Neutralize.OnPlay`: `AttackAnimDelay + 0.2` on Normal only | Silent 0.15 + 0.2 s | 0.15 s | 0.15 s |
| After damage | `CreatureCmd.Damage`: `CustomScaledWait(0.1, 0.2)` | 0.2 s | 0.1 s | 0 |
| After block | `CreatureCmd.GainBlock`: `CustomScaledWait(0.1, 0.25)` | 0.25 s | 0.1 s | 0 |
| After a power is applied during an action | `PowerCmd.Apply`: `CustomScaledWait(0.1, 0.25)` | 0.25 s | 0.1 s | 0 |
| Exhaust fade (from hand or play) | `CardPileCmd`: `Fast ? 0.2 : 0.3` | 0.3 s | 0.2 s | 0.3 s |
| Discard / result pile / end-of-turn discard | `NCardFlyVfx`, not awaited | ~1 frame | ~1 frame | ~1 frame |
| Reshuffle, after the cards | `CardPileCmd.Shuffle`: `CustomScaledWait(0.2, 0.5)` | 0.5 s | 0.2 s | 0 |
| Reshuffle, per-card stagger | `NCardFlyShuffleVfx` | 0.045 s | 일반 값 유지 | 일반 값 유지 |
| Power card leaving play | `PlayPowerCardFlyVfx` | 0.4 s | 일반 값 유지 | 일반 값 유지 |
| End of turn, before the hand is discarded | `CombatManager`: `CustomScaledWait(0.3, 0.6)` | 0.6 s | 0.3 s | 0 (placement before the discards 일반 값 유지) |
| Enemy turn start | `CombatManager`: `CustomScaledWait(0.5, 0.8)` | 0.8 s | 0.5 s | 0 |
| Each monster's intent | `NCreature.PerformIntent`: `CustomScaledWait(0.25, 0.4)`, skipped on Instant | 0.4 s | 0.25 s | 0 |
| Block icon appear animation | `NHealthBar.AnimateInBlock`, skipped on Instant | animated | animated | appears at once |

Not affected by `speed`: the `select` stand-in (0.3 s, player input), script
`wait` actions, rejected tags and the scene's own VFX clocks (card trail,
energy gain, damage numbers). Not simulated, so not timed per mode:
`AnimMultiCardPlay` (Fast 0.1 / 0.2 s interval), exhausting from the draw or
discard pile (Instant 0.01 / Fast 0.2 / Normal 0.5 s interval),
`StartCombatInternal`, `DramaticOpenMove`, `PowerCmd.Remove` /
`ModifyAmount`, heals, health bar fade-in and monster death.

For `preset=doormaker-grasp-0.102.0` (600 ms and 1500 ms script waits and two
0.3 s `select` stand-ins included):

| speed | duration | action ends (ms) | frames at 30 fps |
| --- | --- | --- | --- |
| normal | 4033 ms | 600, 1683, 2533, 4033 | 122 |
| fast | 3283 ms | 600, 1233, 1783, 3283 | 99 |
| instant | 2833 ms | 600, 963, 1333, 2833 | 86 |

## Scene and capture

Everything on the stage follows the 0.102.0 node code and scenes; the only
deliberate departures are for the 9:16 frame and are marked "9:16" below.

- Layout (`stage-layout.ts`): game UI geometry times `UI_SCALE` (1.15), pinned
  to the same screen corners: draw / discard / exhaust piles and their 80x80
  buttons, the hand anchored at the bottom center with the game's per-count
  slot table (x, y, angle) and scale 0.8. 9:16: hand x offsets are squeezed when
  a slot would leave the 1080-wide stage, the energy orb is raised to clear the
  hand, and the play position sits between the creatures and the hand instead
  of the screen center.
- Timeline (`timeline.ts`): beat lengths are what the game awaits for the
  chosen speed (see [Speed](#speed-fastmode)): draws await the pile tween, the
  play move is awaited only for Power cards, discards take about a frame since
  the flight is not awaited, energy changes are instant. `select` is the
  simulator's stand-in for the player lifting the card (hover pose, 0.3 s).
- Card motion (`card-motion.ts`): NHandCardHolder lerps (k 7 / 8 / 10) for
  every hand change; draws spawn at the draw pile at scale 1; the played card
  tweens to the play position at scale 0.8 (Cubic Out); discards and the result
  pile fly on NCardFlyVfx arcs (seeded speed, acceleration, duration, arc),
  darkening and shrinking, then pile counts rise on arrival with the button
  bump (1.25 -> 1, 0.5 s Expo Out). Exhaust fades the card over 0.3 s.
- VFX (`vfx-layer.tsx`): the character's card trail (both Line2D trails with
  width curves, gradients and the texture's cross profile; silhouette sprites;
  BigSparks / LittleSparks), and the energy gain glow and polar ring with their
  curves. NDamageNumVfx damage numbers. Particle randomness is seeded per event.
- Cards: CardTile, with the Weighted overlay (a CPU port of
  `devoured.gdshader` with `weighted.tscn` uniforms) in the tile's affliction
  slot, the slot card.tscn's OverlayContainer occupies: above the frame and
  portrait border, below banner, plaque and cost. Checked against 0.103.x
  gameplay footage (crimson frame, ragged crimson edge in the description box,
  clean art, title and cost). Playable cards get the teal highlight (on 0.5 s
  Cubic Out, off 0.5 s Linear); unplayable costs turn #FF5555 / #501717.
- Energy orb: the counter scene's layers; rotation layers turn
  `(i + 1) * 30 deg/s` (5 at 0 energy); at 0 the layers dim (`energy_orb_dark`)
  and the label turns red. Spending energy has no animation in the game
  (NEnergyCounter only refreshes the label); gains restart the back/front VFX.
- Health bar (`health_bar.tscn`): nine-patch background, block outline and
  fill textures with their modulate colors, the clipping mask, the lagging
  middleground (holds 1 s, then 1 s Expo Out), Kreon Bold 24 label with glyph
  spacing 1 and outline 16 (#900000, #1B3045 with block), block icon and label.
- Monster death (NCreature.StartDeathAnim / AnimDie, NMonsterDeathVfx): a damage that takes a
  monster to 0 HP starts its `die` animation (no wait: `CreatureCmd.Kill` does not
  await it) and the body keeps the last frame. The health bar and power row fade from 0.5 s after
  the death over 0.5 s (Expo Out; Instant hides them at once), the intent fades linearly over
  0.5 s, and 0.5 s after the death animation ends the body dissolves over
  `min(bounds width x 1.2 / 192 x 2.5, 2.5)` s (Sine Out). The dissolve shader is drawn as a plain
  fade; on Instant the body just disappears. Still-art monsters fade as soon as they die.
- Spine actors (`spine-actor.tsx`) rebuild their pose from the cue list on
  every `t` (physics reset, not simulated). Doormaker and other still-art
  monsters use `monster-static-art.ts` by current move.
- `window.__sim`: `ready()`, `seek(t)`, `step()`, `play()`, `pause()`,
  `state()`, `frameTimes(fps)`, `duration`, `actionEnds`, `input`.

```bash
# Three listed monsters, a card-only shorts window, Comet, each layer on its own transparent PNG at 30 fps
pnpm shorts:capture --url "/dev/combat-sim?version=0.113.0&character=REGENT&monsters=ASSASSIN_RUBY_RAIDER,BYRDONIS,TRACKER_RUBY_RAIDER&monsterHp=ASSASSIN_RUBY_RAIDER=20,BYRDONIS=20,TRACKER_RUBY_RAIDER=20&hand=COMET&script=play:COMET@1,wait:2500&layout=shorts" --frames --fps 30 --layers scene,vfx,card --out ~/P/slseoun-shorts/<dir>/comet
pnpm shorts:capture --url "/dev/combat-sim?preset=doormaker-grasp-0.102.0" --t 3190 --out ~/P/slseoun-shorts/<dir>/grasp.png
pnpm shorts:capture --url "/dev/combat-sim?preset=doormaker-grasp-0.102.0" --frames --fps 30 --out ~/P/slseoun-shorts/<dir>/frames
pnpm shorts:capture --url "/dev/combat-sim?preset=doormaker-grasp-0.102.0&speed=fast" --frames --fps 30 --out ~/P/slseoun-shorts/<dir>/frames-fast
```

The capture opens combat simulator pages with `frame=1080` at device scale 1,
so the 1080x1920 stage maps 1:1 to the PNG. A frame sequence writes
`0000.png...` and `frames.json` (times, input with `speed`, final state). Same
input and time give byte-identical PNGs, whether the frame comes from a
sequence or a single `--t` capture:

- 2D effects (Weighted overlay, card trail, energy gain) are drawn into
  offscreen canvases and shown as `<img>` (`canvas-image.tsx`); a `<canvas>`
  in the page is a composited layer and makes the cards over it composited
  too. `seek()` waits for those images to decode.
- The stage is drawn at exactly 1:1. The page's default (360 CSS px wide) at
  device scale 3 is a `scale(0.333…)` times 3, not exactly 1, and rotated
  card edges then came out a few levels different depending on the frames
  before.
- The capture rasterizes combat simulator pages in software on one thread
  without checker-imaging or partial raster (`--disable-gpu-rasterization
  --num-raster-threads=1 --disable-checker-imaging --disable-partial-raster`).
  Before every seek it takes the stage off screen, drops decoded images
  (simulated critical memory pressure, then a few frames for it to arrive)
  and brings the stage back. Otherwise Chrome keeps unchanged tiles and draws
  a scaled-down image from a larger decode cached in an earlier frame or made
  by a raster task that happened to run first, so the same frame could differ
  from run to run.
- Screenshots of the stage do not use `omitBackground` (the stage is opaque):
  it repaints the page for each shot and brought the raster race back.
- The first seek after a page load rasterizes differently from later ones,
  so the capture first seeks a fresh page to the end.

## Spine render paths: one or two (review, no pixel comparison made)

Two paths draw a Spine actor today. The site's `spine-player` (WebGL in the page: `spine-actor.tsx`, the Compendium stages,
`shorts:capture`) and MegaDot with the game's own spine-godot GDExtension (what the shorts repo uses, and what
`scripts/extract-hit-vfx.py` uses for VFX only). Read from the code, not measured:

- The simulator has to give the same pixels for the same time on every run and rebuild the pose from the cue list at any `t`
  (`poseAt`), in a page that `shorts:capture` seeks. MegaDot plays a scene forward in real time with a window; it cannot seek or
  drive that. A Godot render of the whole combat would mean porting the engine, the timeline and the card layer to GDScript.
- spine-godot is what shows the game's skins, meshes and blend modes. The site's runtime takes skins from `defaultSkinCombination`
  (`load` in `spine-actor.tsx`), draws with `premultipliedAlpha: false` and resets physics instead of simulating it; whether the
  result differs from the game for a given monster has not been compared here.
- Recommendation: keep `spine-player` for creatures in the simulator and use MegaDot only where the game's own particles or nodes
  are needed (the VFX sheets above). A scene that must have a creature and a VFX in one Godot render stays on the shorts repo's
  MegaDot path. Before switching any monster, render its idle and its attack in both and diff them; `scripts/godot/hit-vfx` is the
  place to add a `kind=creature` render for that.

## Not simulated or not ported

- Shorts requests not done (0.113 Fool, pets and overlays): the Fool's own creature VFX (`NFoolVfx` events, arrows that stick in
  enemies and are recalled, `ArrowCmd.ShootArrowAtTarget`), Wah/Cho/Ki melody state and symbols (the images are extracted,
  `data/sts2/fool-ui-assets.json`, but nothing draws them), sorrow/joy, stretching, Tarot; pet creatures (Byrdpip, Byrdine,
  Wuppy) and `TalkCmd` speech bubbles; the rest-site Evolve choice and `NByrdEvolutionVfx`, dread enemy empowerment. (The Blitz
  merchant is a node scene: [NODE_SIM.md](NODE_SIM.md).) A Fool card still plays what the data above covers (its animation, hit VFX, damage) and lists the rest as unimplemented.
  Hit VFX not rendered: `heavy_blunt`, `starry_impact`, `flying_slash`, `bite` and every dedicated `N...Vfx` a card creates except
  Comet's missile.
- A card's `OnPlay` reads from the 0.113.0 source only (`card-presentation.json`); `FOOL` and the new cards play on that version.


- Rules: relics, potions, rewards, most enemy AI, damage modifiers, card
  generation by effects.
- UI: the hand's discard-selection mode (the simulator picks and discards
  without the selection screen), the "not enough energy" thought bubble, the
  card highlight's SDF ripple (a soft band stands in), the card shadow, the
  exhaust ash particles, the reshuffle's silhouette-only flight (cards fly like
  discards), the energy gain ribbons / specks / flipbooks (listed per character
  in `combat-ui-assets.json` `notExported`), and NDamageBlockedVfx.
