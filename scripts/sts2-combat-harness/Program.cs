// The game's own combat engine, run headless, as ground truth for the combat simulator (docs/COMBAT_SIM.md).
// Usage (needs the .NET 9 SDK; GameDir defaults to ~/sts2-builds/0.113.0/...data_sts2_macos_arm64):
//   dotnet run -c Release --project scripts/sts2-combat-harness            JSON lines on stdin, one reply line each
//   dotnet run -c Release --project scripts/sts2-combat-harness -- --check  the Decimillipede lethal must hold
// Requests:
//   {"op":"run","setup":{...},"actions":[...]}   setup is the simulator's input JSON, actions its script actions
//   {"op":"solve","setup":{...},"maxActions":8,"limit":20,"budget":3000}   setup.goal: "kill", "block" or either
//   {"op":"commands"}                            the game's dev console commands the "console" action and setup.console take
// sts2.dll runs in TestMode with Godot patched out (Headless.cs); every request starts a fresh run.
using System.Text.Json.Nodes;
using MegaCrit.Sts2.Core.Models;
using MegaCrit.Sts2.Core.Multiplayer.Serialization;
using MegaCrit.Sts2.Core.Saves;
using MegaCrit.Sts2.Core.TestSupport;

var harmony = HeadlessPatches.Apply();
TestMode.IsOn = true;
// The game reads prefs and progress through SaveManager.Instance; an empty in-memory store keeps Godot file IO out.
var saves = new SaveManager(new EmptyStore(), forceSynchronous: true);
SaveManager.MockInstanceForTesting(saves);
saves.InitPrefsDataForTest(); // cards read prefs (FastMode) while they play
saves.PrefsSave.FastMode = MegaCrit.Sts2.Core.Settings.FastModeType.Instant;
MegaCrit.Sts2.Core.Modding.AssemblyInfo.Init();
ModelDb.Init();
ModelIdSerializationCache.Init();
ModelDb.InitIds();
var pump = new Pump();
SynchronizationContext.SetSynchronizationContext(pump);
Combat.Init(harmony);
var stdout = Console.Out;
Console.SetOut(TextWriter.Null); // the game's Log writes to stdout; keep it out of the JSON lines

JsonObject Run(JsonObject request)
{
    var combat = Combat.Start(pump, request["setup"]!.AsObject());
    var steps = new JsonArray { new JsonObject { ["state"] = combat.Snapshot(), ["console"] = combat.ConsoleLog.DeepClone() } };
    foreach (var action in request["actions"]?.AsArray() ?? new JsonArray())
    {
        var step = combat.Step(action!.AsObject());
        steps.Add(step);
        if (step["error"] != null) break;
    }
    return new JsonObject { ["ok"] = true, ["steps"] = steps };
}

JsonObject Handle(JsonObject request) => request["op"]?.GetValue<string>() switch
{
    "run" => Run(request),
    "solve" => Solver.Solve(pump, request["setup"]!.AsObject(),
        request["maxActions"]?.GetValue<int>() ?? 8, request["limit"]?.GetValue<int>() ?? 20, request["budget"]?.GetValue<int>() ?? 3000),
    "ping" => new JsonObject { ["ok"] = true },
    "commands" => new JsonObject
    {
        ["ok"] = true,
        ["commands"] = new JsonArray(Combat.ConsoleCmds.Select(c => (JsonNode)new JsonObject { ["name"] = c.CmdName, ["args"] = c.Args, ["description"] = c.Description }).ToArray()),
    },
    var op => throw new ArgumentException($"unknown op {op}"),
};

if (args.Contains("--check"))
{
    // The lethal from the 4번 brainstorm (docs/designs/vexing-puzzlebox-lethal-puzzle/idea_review.md): Accelerant+ and
    // Outbreak+ leave every Decimillipede segment poisoned, and they all die to Poison as the enemy turn starts.
    var setup = JsonNode.Parse("""{"character":"SILENT","encounter":"DECIMILLIPEDE_ELITE","relics":["RING_OF_THE_SNAKE","LANTERN"],"hand":["ACCELERANT+","OUTBREAK+"],"drawPile":[]}""")!.AsObject();
    var run = Run(new JsonObject { ["setup"] = setup.DeepClone(), ["actions"] = JsonNode.Parse("""[{"do":"play","card":"ACCELERANT+"},{"do":"play","card":"OUTBREAK+"},{"do":"endTurn"}]""") });
    var last = run["steps"]!.AsArray()[^1]!;
    var solve = Handle(new JsonObject { ["op"] = "solve", ["setup"] = setup });
    stdout.WriteLine(new JsonObject { ["kill"] = last["kill"]?.DeepClone(), ["error"] = last["error"]?.DeepClone(), ["shortest"] = solve["shortest"]?.DeepClone(), ["solutions"] = solve["solutions"]!.AsArray().Count, ["explored"] = solve["explored"]?.DeepClone() }.ToJsonString());
    bool ok = last["kill"]?.GetValue<bool>() == true && last["enemyActed"]?.GetValue<bool>() == false && solve["shortest"]?.GetValue<int>() == 3;
    return ok ? 0 : 1;
}

for (string? line; (line = Console.In.ReadLine()) != null;)
{
    if (string.IsNullOrWhiteSpace(line)) continue;
    JsonObject reply;
    try { reply = Handle(JsonNode.Parse(line)!.AsObject()); }
    catch (Exception e) { reply = new JsonObject { ["ok"] = false, ["error"] = (e.InnerException ?? e).Message }; }
    stdout.WriteLine(reply.ToJsonString());
    stdout.Flush();
}
return 0;
