using System.Text.Json.Nodes;
using HarmonyLib;
using MegaCrit.Sts2.Core.CardSelection;
using MegaCrit.Sts2.Core.Combat;
using MegaCrit.Sts2.Core.Commands;
using MegaCrit.Sts2.Core.DevConsole.ConsoleCommands;
using MegaCrit.Sts2.Core.Entities.Cards;
using MegaCrit.Sts2.Core.Entities.Creatures;
using MegaCrit.Sts2.Core.Entities.Multiplayer;
using MegaCrit.Sts2.Core.Entities.Players;
using MegaCrit.Sts2.Core.GameActions;
using MegaCrit.Sts2.Core.GameActions.Multiplayer;
using MegaCrit.Sts2.Core.Hooks;
using MegaCrit.Sts2.Core.Models;
using MegaCrit.Sts2.Core.MonsterMoves.Intents;
using MegaCrit.Sts2.Core.MonsterMoves.MonsterMoveStateMachine;
using MegaCrit.Sts2.Core.Multiplayer;
using MegaCrit.Sts2.Core.Entities.CardRewardAlternatives;
using MegaCrit.Sts2.Core.Rooms;
using MegaCrit.Sts2.Core.Runs;
using MegaCrit.Sts2.Core.TestSupport;

/// <summary>
/// One combat in the game's own engine, built from the combat simulator's input (docs/COMBAT_SIM.md, Input) and
/// stepped by its script actions. Every request starts a fresh run, so a request is a pure function of its JSON.
/// </summary>
sealed class Combat
{
    static readonly Dictionary<(Type, string), AbstractModel> Models = new();
    static readonly ScriptedSelector Selector = new();
    /// <summary>Set when an enemy starts a move during the enemy turn after the player's (reported with the kill).</summary>
    static bool _enemyActed;
    /// <summary>The player's creature and its HP as the enemy turn hands back to the player (the full block check).</summary>
    static Creature? _watched;
    static int? _hpAfterEnemyTurn;

    /// <summary>The game's own dev console commands that act on a combat; the rest (travel, rooms, UI) are left out, and so is win, which ends the combat
    /// through the reward screen (kill all ends it the same way here).</summary>
    public static readonly AbstractConsoleCmd[] ConsoleCmds =
    {
        new CardConsoleCmd(), new RemoveCardConsoleCmd(), new UpgradeCardConsoleCmd(), new AfflictConsoleCmd(), new EnchantConsoleCmd(),
        new RelicConsoleCmd(), new PotionConsoleCmd(), new ApplyPowerConsoleCmd(), new EnergyConsoleCmd(), new StarsConsoleCmd(),
        new BlockConsoleCmd(), new HealConsoleCmd(), new DamageConsoleCmd(), new KillConsoleCmd(), new DrawConsoleCmd(),
        new GodModeConsoleCmd(), new DieConsoleCmd(),
    };

    readonly Pump _pump;
    readonly Player _player;
    readonly CombatState _state;
    readonly List<Creature> _enemies;

    public static void Init(Harmony harmony)
    {
        CardSelectorStack.SetTestSelector(Selector);
        harmony.Patch(AccessTools.Method(typeof(MonsterModel), nameof(MonsterModel.PerformMove)),
            prefix: new HarmonyMethod(typeof(Combat), nameof(BeforeMonsterMove)));
        harmony.Patch(AccessTools.Method(typeof(CombatManager), "SwitchSides"),
            prefix: new HarmonyMethod(typeof(Combat), nameof(BeforeSwitchSides)));
    }

    static void BeforeSwitchSides()
    {
        if (CombatManager.Instance.DebugOnlyGetState()?.CurrentSide == CombatSide.Enemy && _watched != null)
            _hpAfterEnemyTurn = _watched.CurrentHp;
    }

    static void BeforeMonsterMove(MonsterModel __instance)
    {
        if (__instance.Creature.Side == CombatSide.Enemy) _enemyActed = true;
    }

    public static T Find<T>(string id) where T : AbstractModel
    {
        if (Models.Count == 0)
            foreach (var m in ModelDb.All)
                for (var t = m.GetType(); t != null && t != typeof(object); t = t.BaseType)
                    Models.TryAdd((t, m.Id.Entry), m);
        if (Models.TryGetValue((typeof(T), id), out var found)) return (T)found;
        // Data ids drop the _POWER suffix the engine's power ids carry.
        if (typeof(T) == typeof(PowerModel) && Models.TryGetValue((typeof(T), id + "_POWER"), out found)) return (T)found;
        throw new ArgumentException($"unknown {typeof(T).Name.Replace("Model", "").ToLowerInvariant()}: {id}");
    }

    /// <summary>"OUTBREAK+" is upgraded once, "X++" twice, "STRIKE_SILENT*5" repeats (the simulator's card list syntax).</summary>
    public static IEnumerable<(string id, int upgrades)> ParseCards(JsonNode? list)
    {
        foreach (var node in list?.AsArray() ?? new JsonArray())
        {
            var text = node!.GetValue<string>().Trim();
            int repeat = 1;
            int star = text.IndexOf('*');
            if (star >= 0) { repeat = int.Parse(text[(star + 1)..]); text = text[..star]; }
            int upgrades = text.Length - text.TrimEnd('+').Length;
            for (int i = 0; i < repeat; i++) yield return (text.TrimEnd('+'), upgrades);
        }
    }

    static (string id, decimal amount) ParsePower(string text)
    {
        int colon = text.LastIndexOf(':');
        return colon < 0 ? (text, 1m) : (text[..colon], decimal.Parse(text[(colon + 1)..]));
    }

    Combat(Pump pump, Player player, CombatState state, List<Creature> enemies)
    {
        _pump = pump;
        _player = player;
        _state = state;
        _enemies = enemies;
    }

    public static readonly System.Diagnostics.Stopwatch Clock = System.Diagnostics.Stopwatch.StartNew();
    public static void Mark(string what) { if (Environment.GetEnvironmentVariable("HARNESS_TIMING") == "1") Console.Error.WriteLine($"{Clock.ElapsedMilliseconds,6} ms {what}"); }

    public static Combat Start(Pump pump, JsonObject setup)
    {
        Mark("start");
        RunManager.Instance.CleanUp(graceful: false);
        Mark("cleaned");
        Selector.Reset();
        var character = Find<CharacterModel>(setup["character"]?.GetValue<string>() ?? "IRONCLAD");
        var player = Player.CreateForNewRun(character, MegaCrit.Sts2.Core.Unlocks.UnlockState.all, 1uL);
        if (setup["relics"] is JsonArray relics)
        {
            foreach (var r in player.Relics.ToList()) player.RemoveRelicInternal(r, silent: true);
            foreach (var r in relics) player.AddRelicInternal(Find<RelicModel>(r!.GetValue<string>()).ToMutable(), -1, silent: true);
        }
        foreach (var p in setup["potions"]?.AsArray() ?? new JsonArray())
            player.AddPotionInternal(Find<PotionModel>(p!.GetValue<string>()).ToMutable(), -1, silent: true);

        var run = RunState.CreateForTest(new[] { player }, seed: setup["seed"]?.ToString() ?? "PUZZLE",
            ascensionLevel: setup["ascension"]?.GetValue<int>() ?? 0);
        RunManager.Instance.SetUpTest(run, new NetSingleplayerGameService());
        RunManager.Instance.Launch();
        Mark("run set up");

        // The turn loop reads its encounter (music, room type), so listed monsters still get one: the setup's, or
        // the first encounter the first listed monster appears in.
        var listed = setup["monsters"] is JsonArray ids
            ? ids.Select(id => (MonsterModel)Find<MonsterModel>(id!.GetValue<string>()).ToMutable()).ToList()
            : null;
        var encounter = setup["encounter"] is JsonNode e
            ? Find<EncounterModel>(e.GetValue<string>()).ToMutable()
            : listed is { Count: > 0 }
                ? (ModelDb.All.OfType<EncounterModel>().FirstOrDefault(x => x.AllPossibleMonsters.Any(m => m.Id == listed[0].Id))
                    ?? throw new ArgumentException($"no encounter has {listed[0].Id.Entry}")).ToMutable()
                : throw new ArgumentException("encounter or monsters is required");
        var state = new CombatState(encounter, run, run.Modifiers, run.BadgeModels, run.RunModels, run.Dominion);
        state.AddPlayer(player);
        IReadOnlyList<(MonsterModel, string?)> monsters;
        if (listed != null) monsters = listed.Select(m => (m, (string?)null)).ToList();
        else
        {
            encounter.GenerateMonstersWithSlots(run);
            monsters = encounter.MonstersWithSlots;
        }
        var enemies = new List<Creature>();
        foreach (var (monster, slot) in monsters)
        {
            var creature = state.CreateCreature(monster, CombatSide.Enemy, slot);
            state.AddCreature(creature);
            enemies.Add(creature);
        }
        CombatManager.Instance.SetUpCombat(state);
        pump.Run(Hook.AfterRoomEntered(run, new CombatRoom(state)));
        CombatManager.Instance.AfterCombatRoomLoaded();
        RunManager.Instance.ActionExecutor.Unpause();
        var combat = new Combat(pump, player, state, enemies);
        _watched = player.Creature;
        Mark("combat set up");
        combat.WaitForPlayPhase();
        Mark("play phase");
        combat.Override(setup);
        Mark("overridden");
        return combat;
    }

    void WaitForPlayPhase()
    {
        for (int i = 0; i < 2000; i++)
        {
            _pump.Drain();
            if (CombatManager.Instance.IsOverOrEnding) return;
            if (RunManager.Instance.ActionQueueSynchronizer.CombatState == ActionSynchronizerCombatState.PlayPhase
                && RunManager.Instance.ActionExecutor.CurrentlyRunningAction == null) return;
        }
        throw new TimeoutException("the player's turn never started");
    }

    Creature Enemy(string key) =>
        int.TryParse(key, out int index) ? _enemies[index]
        : _enemies.FirstOrDefault(c => c.Monster!.Id.Entry == key) ?? throw new ArgumentException($"no monster {key}");

    /// <summary>Puts the turn the setup describes over what combat start and the opening draw made.</summary>
    void Override(JsonObject setup)
    {
        var pcs = _player.PlayerCombatState!;
        void Pile(CardPile pile, string key)
        {
            if (setup[key] is not JsonArray list) return;
            pile.Clear(silent: true);
            foreach (var (id, upgrades) in ParseCards(list))
            {
                var card = _state.CreateCard(Find<CardModel>(id), _player);
                for (int i = 0; i < upgrades; i++) card.UpgradeInternal();
                pile.AddInternal(card); // not silent: the add event registers the card in the combat card database
            }
        }
        Pile(pcs.Hand, "hand");
        Pile(pcs.DrawPile, "drawPile");
        Pile(pcs.DiscardPile, "discardPile");
        Pile(pcs.ExhaustPile, "exhaustPile");
        if (setup["maxEnergy"] is JsonNode max) _player.MaxEnergy = max.GetValue<int>();
        if (setup["energy"] is JsonNode energy) pcs.Energy = energy.GetValue<int>();
        if (setup["stars"] is JsonNode stars) pcs.Stars = stars.GetValue<int>();
        var me = _player.Creature;
        if (setup["maxHp"] is JsonNode maxHp) me.SetMaxHpInternal(maxHp.GetValue<int>());
        if (setup["hp"] is JsonNode hp) { if (hp.GetValue<int>() > me.MaxHp) me.SetMaxHpInternal(hp.GetValue<int>()); me.SetCurrentHpInternal(hp.GetValue<int>()); }
        if (setup["block"] is JsonNode block) { me.LoseBlockInternal(me.Block); me.GainBlockInternal(block.GetValue<int>()); }
        foreach (var (key, value) in setup["monsterMaxHp"]?.AsObject() ?? new JsonObject())
            Enemy(key).SetMaxHpInternal(value!.GetValue<int>());
        foreach (var (key, value) in setup["monsterHp"]?.AsObject() ?? new JsonObject())
        {
            var c = Enemy(key);
            int v = value!.GetValue<int>();
            if (v > c.MaxHp) c.SetMaxHpInternal(v);
            c.SetCurrentHpInternal(v);
        }
        foreach (var (key, value) in setup["monsterBlock"]?.AsObject() ?? new JsonObject())
        {
            var c = Enemy(key);
            c.LoseBlockInternal(c.Block);
            c.GainBlockInternal(value!.GetValue<int>());
        }
        if (setup["startPowers"]?.GetValue<bool>() == false)
            foreach (var c in _enemies)
                foreach (var p in c.Powers.ToList()) c.RemovePowerInternal(p);
        var context = new ThrowingPlayerChoiceContext();
        foreach (var (key, value) in setup["powers"]?.AsObject() ?? new JsonObject())
        {
            var target = key == "player" ? me : Enemy(key);
            foreach (var p in value!.AsArray())
            {
                var (id, amount) = ParsePower(p!.GetValue<string>());
                _pump.Run(PowerCmd.Apply(context, Find<PowerModel>(id).ToMutable(), target, amount, null, null, silent: true));
            }
        }
        foreach (var (key, value) in setup["moves"]?.AsObject() ?? new JsonObject())
        {
            var monster = Enemy(key).Monster!;
            if (monster.MoveStateMachine?.States.GetValueOrDefault(value!.GetValue<string>()) is not MoveState move)
                throw new ArgumentException($"{monster.Id.Entry} has no move {value}");
            monster.SetMoveImmediate(move, forceTransition: true);
        }
        foreach (var o in setup["orbs"]?.AsArray() ?? new JsonArray())
            _pump.Run(OrbCmd.Channel(context, Find<OrbModel>(o!.GetValue<string>()).ToMutable(), _player));
        _pump.Drain();
        foreach (var line in setup["console"]?.AsArray() ?? new JsonArray())
        {
            string cmd = line!.GetValue<string>();
            // A line the game refuses is reported and skipped, so one typo leaves the rest of the board.
            try { ConsoleLog.Add(new JsonObject { ["cmd"] = cmd, ["output"] = RunConsole(cmd) }); }
            catch (ArgumentException e) { ConsoleLog.Add(new JsonObject { ["cmd"] = cmd, ["error"] = e.Message }); }
        }
    }

    /// <summary>What the setup's console lines answered (output, or the game's error), in order.</summary>
    public JsonArray ConsoleLog { get; } = new();

    /// <summary>One line of the game's dev console, run as the game runs it (DevConsole.ProcessCommand) for this player.</summary>
    string RunConsole(string line)
    {
        var tokens = line.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (tokens.Length == 0) throw new ArgumentException("empty command");
        var cmd = ConsoleCmds.FirstOrDefault(c => c.CmdName == tokens[0].ToLowerInvariant())
            ?? throw new ArgumentException($"unknown command {tokens[0]} (commands: {string.Join(", ", ConsoleCmds.Select(c => c.CmdName))})");
        var result = cmd.Process(_player, tokens[1..]);
        if (result.task != null) _pump.Run(result.task);
        WaitForPlayPhase();
        if (!result.success) throw new ArgumentException(result.msg);
        return result.msg;
    }

    bool Won => _enemies.All(c => !c.IsAlive) && _player.Creature.IsAlive;

    /// <summary>Runs one script action and returns its step: the action, the state after it, any choice prompts.</summary>
    public JsonObject Step(JsonObject action)
    {
        var step = new JsonObject { ["action"] = action.DeepClone() };
        Selector.BeginStep(action["choose"]);
        try
        {
            string kind = action["do"]?.GetValue<string>() ?? throw new ArgumentException("action needs do");
            if (CombatManager.Instance.IsOverOrEnding) throw new InvalidOperationException("the combat is over");
            switch (kind)
            {
                case "play":
                {
                    var card = HandCard(action);
                    if (!card.CanPlay(out var reason, out _)) throw new InvalidOperationException($"can't play {card.Id.Entry}: {reason}");
                    var target = Target(action["target"], card.TargetType);
                    RunManager.Instance.ActionQueueSynchronizer.RequestEnqueue(new PlayCardAction(card, target));
                    WaitForPlayPhase();
                    if (card.Pile?.Type == PileType.Hand) throw new InvalidOperationException($"{card.Id.Entry} was not played (target?)");
                    break;
                }
                case "potion":
                {
                    string id = action["potion"]!.GetValue<string>();
                    var potion = _player.Potions.FirstOrDefault(p => p.Id.Entry == id) ?? throw new ArgumentException($"no potion {id}");
                    var target = Target(action["target"], potion.TargetType);
                    RunManager.Instance.ActionQueueSynchronizer.RequestEnqueue(new UsePotionAction(potion, target, isCombatInProgress: true));
                    WaitForPlayPhase();
                    break;
                }
                case "console":
                    step["output"] = RunConsole(action["cmd"]?.GetValue<string>() ?? throw new ArgumentException("console needs cmd"));
                    break;
                case "endTurn":
                case "end":
                {
                    _enemyActed = false;
                    _hpAfterEnemyTurn = null;
                    int hpBefore = _player.Creature.CurrentHp;
                    RunManager.Instance.ActionQueueSynchronizer.RequestEnqueue(new EndPlayerTurnAction(_player, _state.RoundNumber));
                    // The enemies' whole turn runs. A kill is every enemy dead before the player's next turn with the player
                    // alive: Doom on enemies fires as their turn ends (DoomPower.BeforeSideTurnEnd), after their moves,
                    // so enemyActed only tells whether they hit first.
                    for (int i = 0; i < 2000 && RunManager.Instance.ActionQueueSynchronizer.CombatState == ActionSynchronizerCombatState.PlayPhase; i++)
                        _pump.Drain();
                    WaitForPlayPhase();
                    step["enemyActed"] = _enemyActed;
                    step["kill"] = Won;
                    // A full block: the player lost no HP from ending the turn until it came back to them (a combat that
                    // ended in the enemy turn never handed it back, so its HP is the one it ended with).
                    int hpLost = hpBefore - (_hpAfterEnemyTurn ?? _player.Creature.CurrentHp);
                    step["hpLost"] = hpLost;
                    step["fullBlock"] = hpLost <= 0 && _player.Creature.IsAlive;
                    break;
                }
                default: throw new ArgumentException($"unknown action {kind}");
            }
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException or TimeoutException)
        {
            step["error"] = e.Message;
        }
        if (Selector.Prompts.Count > 0) step["prompts"] = new JsonArray(Selector.Prompts.ToArray());
        step["state"] = Snapshot();
        return step;
    }

    CardModel HandCard(JsonObject action)
    {
        var hand = _player.PlayerCombatState!.Hand.Cards;
        if (action["hand"] is JsonNode index) return hand[index.GetValue<int>()];
        var (id, upgrades) = ParseCards(new JsonArray(action["card"]!.GetValue<string>())).Single();
        return hand.FirstOrDefault(c => c.Id.Entry == id && c.CurrentUpgradeLevel == upgrades)
            ?? throw new ArgumentException($"no {action["card"]} in hand");
    }

    Creature? Target(JsonNode? target, TargetType type)
    {
        if (target == null)
        {
            if (type is TargetType.AnyEnemy) throw new ArgumentException("this needs a target");
            return type is TargetType.AnyAlly or TargetType.AnyPlayer ? _player.Creature : null;
        }
        return target.ToString() == "player" ? _player.Creature : Enemy(target.ToString());
    }

    static string CardId(CardModel c) => c.Id.Entry + new string('+', c.CurrentUpgradeLevel);

    static JsonArray Powers(Creature c) =>
        new(c.Powers.Select(p => (JsonNode)new JsonObject { ["id"] = p.Id.Entry, ["amount"] = (int)p.Amount }).ToArray());

    /// <summary>The intents as the game shows them: class name, and for attacks the per-hit damage on the player and the hit count.</summary>
    static JsonArray Intents(Creature monster, Creature player)
    {
        var intents = new JsonArray();
        foreach (var intent in monster.Monster!.NextMove.Intents)
        {
            var entry = new JsonObject { ["type"] = intent.GetType().Name };
            if (intent is AttackIntent attack)
            {
                entry["damage"] = attack.GetSingleDamage(new[] { player }, monster);
                entry["repeat"] = Math.Max(1, attack.Repeats);
            }
            intents.Add(entry);
        }
        return intents;
    }

    public JsonObject Snapshot()
    {
        var pcs = _player.PlayerCombatState!;
        JsonArray Pile(CardPile pile) => new(pile.Cards.Select(c => (JsonNode)CardId(c)).ToArray());
        var me = _player.Creature;
        return new JsonObject
        {
            ["encounter"] = _state.Encounter?.Id.Entry,
            ["round"] = _state.RoundNumber,
            ["side"] = _state.CurrentSide.ToString(),
            ["over"] = CombatManager.Instance.IsOverOrEnding,
            ["won"] = Won,
            ["energy"] = pcs.Energy,
            ["maxEnergy"] = pcs.MaxEnergy,
            ["stars"] = pcs.Stars,
            ["hand"] = new JsonArray(pcs.Hand.Cards.Select(c => (JsonNode)new JsonObject
            {
                ["id"] = CardId(c),
                ["cost"] = c.EnergyCost.GetResolved(),
                ["starCost"] = c.GetStarCostWithModifiers(),
                ["target"] = c.TargetType.ToString(),
                ["playable"] = c.CanPlay(out _, out _),
            }).ToArray()),
            ["drawPile"] = Pile(pcs.DrawPile),
            ["discardPile"] = Pile(pcs.DiscardPile),
            ["exhaustPile"] = Pile(pcs.ExhaustPile),
            ["orbs"] = new JsonArray(pcs.OrbQueue.Orbs.Select(o => (JsonNode)o.Id.Entry).ToArray()),
            ["relics"] = new JsonArray(_player.Relics.Select(r => (JsonNode)r.Id.Entry).ToArray()),
            ["potions"] = new JsonArray(_player.Potions.Select(p => (JsonNode)new JsonObject { ["id"] = p.Id.Entry, ["target"] = p.TargetType.ToString() }).ToArray()),
            ["player"] = new JsonObject
            {
                ["id"] = _player.Character.Id.Entry,
                ["hp"] = me.CurrentHp, ["maxHp"] = me.MaxHp, ["block"] = me.Block,
                ["powers"] = Powers(me),
            },
            ["monsters"] = new JsonArray(_enemies.Select((c, i) => (JsonNode)new JsonObject
            {
                ["index"] = i,
                ["id"] = c.Monster!.Id.Entry,
                ["alive"] = c.IsAlive,
                ["hp"] = c.CurrentHp, ["maxHp"] = c.MaxHp, ["block"] = c.Block,
                ["powers"] = Powers(c),
                ["slot"] = c.SlotName,
                ["move"] = c.Monster.NextMove.StateId,
                ["intents"] = Intents(c, me),
                ["moves"] = new JsonArray((c.Monster.MoveStateMachine?.States ?? new Dictionary<string, MonsterState>())
                    .Where(kv => kv.Value is MoveState).Select(kv => (JsonNode)kv.Key).ToArray()),
            }).ToArray()),
        };
    }
}

/// <summary>
/// Answers the game's card choice prompts (discard, exhaust, pick one of N) from the action's "choose" list, one
/// entry per prompt; a prompt with no entry takes the first cards it must. Every prompt is reported in the step.
/// </summary>
sealed class ScriptedSelector : ICardSelector
{
    readonly Queue<List<(string id, int upgrades)>> _choices = new();
    public List<JsonNode> Prompts { get; } = new();

    public void Reset() { _choices.Clear(); Prompts.Clear(); }

    public void BeginStep(JsonNode? choose)
    {
        Reset();
        if (choose is not JsonArray list || list.Count == 0) return;
        // ["A", "B"] answers one prompt; [["A"], ["B"]] answers two.
        if (list[0] is JsonArray)
            foreach (var prompt in list) _choices.Enqueue(Combat.ParseCards(prompt).ToList());
        else _choices.Enqueue(Combat.ParseCards(list).ToList());
    }

    public Task<IEnumerable<CardModel>> GetSelectedCards(IEnumerable<CardModel> options, int minSelect, int maxSelect)
    {
        var all = options.ToList();
        var picked = new List<CardModel>();
        if (_choices.TryDequeue(out var wanted))
            foreach (var (id, upgrades) in wanted)
                if (all.FirstOrDefault(o => !picked.Contains(o) && o.Id.Entry == id && o.CurrentUpgradeLevel == upgrades) is { } card)
                    picked.Add(card);
        if (picked.Count < minSelect) picked.AddRange(all.Where(o => !picked.Contains(o)).Take(minSelect - picked.Count));
        string Id(CardModel c) => c.Id.Entry + new string('+', c.CurrentUpgradeLevel);
        Prompts.Add(new JsonObject
        {
            ["options"] = new JsonArray(all.Select(c => (JsonNode)Id(c)).ToArray()),
            ["min"] = minSelect,
            ["max"] = maxSelect,
            ["chosen"] = new JsonArray(picked.Select(c => (JsonNode)Id(c)).ToArray()),
        });
        return Task.FromResult<IEnumerable<CardModel>>(picked);
    }

    public CardRewardSelection GetSelectedCardReward(IReadOnlyList<CardCreationResult> options, IReadOnlyList<CardRewardAlternative> alternatives) =>
        new() { card = options.FirstOrDefault()?.Card };
}
