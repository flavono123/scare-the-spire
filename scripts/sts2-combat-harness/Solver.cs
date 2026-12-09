using System.Text.Json.Nodes;

/// <summary>
/// Breadth-first search over one turn: every playable hand card (each target for targeted ones), every potion, and
/// ending the turn. Each node replays the setup and its path in a fresh combat, so the search is exactly the game.
/// A path is a solution when it meets the setup's goal: "kill" (every enemy dead after it, or it ends the turn and they
/// all die before the player's next turn: Poison as their turn starts, Doom as it ends), "block" (it ends the turn and
/// the player loses no HP before their next turn), or either when the setup names none.
/// Paths that reach a mid-turn state already seen are dropped (other orders of the same plays), so solutions
/// come shortest first, one per distinct line.
/// shortcut: card choice prompts take their default pick (the first cards they must), so a line that needs a
/// specific discard or pick is missed; branch on prompts when a puzzle needs one.
/// </summary>
static class Solver
{
    public static JsonObject Solve(Pump pump, JsonObject setup, int maxActions, int limit, int budget)
    {
        var solutions = new JsonArray();
        var seen = new HashSet<string>();
        var queue = new Queue<JsonArray>();
        queue.Enqueue(new JsonArray());
        string goal = setup["goal"]?.GetValue<string>() ?? "any";
        int explored = 0;
        int? shortest = null;
        bool truncated = false;
        while (queue.Count > 0 && solutions.Count < limit)
        {
            if (explored >= budget) { truncated = true; break; }
            var path = queue.Dequeue();
            var combat = Combat.Start(pump, setup);
            JsonObject? last = null;
            foreach (var action in path)
            {
                last = combat.Step(action!.AsObject());
                if (last["error"] != null) break;
            }
            explored++;
            if (last?["error"] != null) continue;
            var state = (last?["state"] ?? combat.Snapshot()).AsObject();
            bool ended = last?["action"]?["do"]?.GetValue<string>() is "endTurn" or "end";
            // Every won end state looks alike (all enemies dead), so solutions are checked before states are merged.
            bool kill = ended ? last!["kill"]!.GetValue<bool>() : state["won"]!.GetValue<bool>();
            bool block = ended && last!["fullBlock"]!.GetValue<bool>();
            if (path.Count > 0 && goal switch { "kill" => kill, "block" => block, _ => kill || block })
            {
                shortest ??= path.Count;
                solutions.Add(new JsonObject { ["actions"] = path.DeepClone(), ["length"] = path.Count });
                continue;
            }
            if (!seen.Add(state.ToJsonString())) continue;
            if (ended || state["over"]!.GetValue<bool>() || path.Count >= maxActions) continue;
            foreach (var next in Moves(state))
            {
                var child = path.DeepClone().AsArray();
                child.Add(next);
                queue.Enqueue(child);
            }
        }
        return new JsonObject
        {
            ["ok"] = true,
            ["shortest"] = shortest,
            ["solutions"] = solutions,
            ["explored"] = explored,
            ["truncated"] = truncated,
        };
    }

    static IEnumerable<JsonObject> Moves(JsonObject state)
    {
        var living = state["monsters"]!.AsArray().Where(m => m!["alive"]!.GetValue<bool>()).Select(m => m!["index"]!.GetValue<int>()).ToList();
        IEnumerable<JsonNode?> Targets(string? type) =>
            type == "AnyEnemy" ? living.Select(i => (JsonNode?)i) : new JsonNode?[] { null };
        foreach (var card in state["hand"]!.AsArray().Where(c => c!["playable"]!.GetValue<bool>()).DistinctBy(c => c!["id"]!.GetValue<string>()))
            foreach (var target in Targets(card!["target"]!.GetValue<string>()))
                yield return new JsonObject { ["do"] = "play", ["card"] = card["id"]!.GetValue<string>(), ["target"] = target?.DeepClone() };
        foreach (var potion in state["potions"]!.AsArray().DistinctBy(p => p!["id"]!.GetValue<string>()))
            foreach (var target in Targets(potion!["target"]!.GetValue<string>()))
                yield return new JsonObject { ["do"] = "potion", ["potion"] = potion["id"]!.GetValue<string>(), ["target"] = target?.DeepClone() };
        yield return new JsonObject { ["do"] = "endTurn" };
    }
}
