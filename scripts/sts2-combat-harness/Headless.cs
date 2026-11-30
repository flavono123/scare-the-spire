using System.Diagnostics;
using System.Reflection;
using HarmonyLib;
using MegaCrit.Sts2.Core.Logging;
using MegaCrit.Sts2.Core.Saves;
using MegaCrit.Sts2.Core.Saves.Migrations;

/// <summary>
/// Lets sts2.dll run in a plain .NET process. Godot's native side is not loaded, so any call into it segfaults:
/// the patches below route the calls combat makes around Godot, and every other Godot entry point throws a
/// managed exception instead, so a new crash names the game code that reached it.
/// </summary>
static class HeadlessPatches
{
    const BindingFlags All = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance | BindingFlags.DeclaredOnly;

    public static Harmony Apply()
    {
        var harmony = new Harmony("scare-the-spire.combat-harness");
        HarmonyMethod Prefix(string name, int priority = Priority.Normal) => new(typeof(HeadlessPatches), name) { priority = priority };

        harmony.Patch(AccessTools.Method(typeof(Logger), "GetIsRunningFromGodotEditor"), Prefix(nameof(False)));
        harmony.Patch(AccessTools.Method(typeof(ConsoleLogPrinter), "Print"), Prefix(nameof(PrintLog)));
        harmony.Patch(AccessTools.PropertyGetter(typeof(MegaCrit.Sts2.Core.Helpers.ReflectionHelper), "ModTypes"), Prefix(nameof(NoModTypes)));
        // Some save types' migrations build Godot StringNames in their constructors; nothing is loaded from disk here.
        harmony.Patch(AccessTools.Method(typeof(MigrationRegistry), nameof(MigrationRegistry.RegisterAllMigrations)), Prefix(nameof(Skip)));
        harmony.Patch(AccessTools.Method(typeof(MegaCrit.Sts2.Core.Nodes.NGame), "GetGameVersion"), Prefix(nameof(GameVersion)));
        // The local version info reads the platform layer (Steam, or a null platform backed by Godot files).
        harmony.Patch(AccessTools.Method(typeof(MegaCrit.Sts2.Core.Multiplayer.PeerVersionInfo), "LocalDefault"), Prefix(nameof(LocalVersion)));
        // No command line: CommandLineHelper keeps the parsed args in a Godot dictionary.
        var cmd = typeof(MegaCrit.Sts2.Core.Helpers.CommandLineHelper);
        harmony.Patch(AccessTools.Method(cmd, "HasArg"), Prefix(nameof(False)));
        harmony.Patch(AccessTools.Method(cmd, "TryGetValue"), Prefix(nameof(NoArg)));
        harmony.Patch(AccessTools.Method(cmd, "GetValue"), Prefix(nameof(NullString)));
        // Card play timing reads Godot's clock.
        harmony.Patch(AccessTools.Method(typeof(Godot.Time), "GetTicksMsec"), Prefix(nameof(TicksMsec), Priority.First));
        harmony.Patch(AccessTools.Method(typeof(Godot.Time), "GetTicksUsec"), Prefix(nameof(TicksUsec), Priority.First));
        // No localization tables are loaded: text (thought bubbles, logs) shows its key.
        harmony.Patch(AccessTools.Method(typeof(MegaCrit.Sts2.Core.Localization.LocString), "GetFormattedText"), Prefix(nameof(LocKey)));

        // The scene nodes (NCombatRoom, NDebugAudioManager, ...) don't exist headless; combat reaches them through
        // static Instance properties, mostly with ?. — make every one of them null.
        foreach (var t in LoadableTypes(typeof(MegaCrit.Sts2.Core.Models.ModelDb).Assembly))
        {
            if (!typeof(Godot.GodotObject).IsAssignableFrom(t) || t.ContainsGenericParameters) continue;
            var getter = t.GetProperty("Instance", BindingFlags.Public | BindingFlags.Static | BindingFlags.DeclaredOnly)?.GetGetMethod();
            if (getter != null) harmony.Patch(getter, Prefix(nameof(NullInstance)));
        }

        var trip = Prefix(nameof(Trip));
        var handles = new HashSet<Type> { typeof(Godot.StringName), typeof(Godot.NodePath), typeof(Godot.Variant), typeof(Godot.Callable), typeof(Godot.Signal) };
        foreach (var asm in new[] { typeof(Godot.GD).Assembly, typeof(Steamworks.SteamAPI).Assembly })
            foreach (var t in LoadableTypes(asm))
            {
                string? ns;
                try { ns = t.Namespace; } catch (TypeLoadException) { continue; }
                if (t.ContainsGenericParameters || ns == "Godot.NativeInterop" || ns == "Godot.Bridge") continue;
                bool isStatic = t.IsAbstract && t.IsSealed && t != typeof(Godot.Mathf) && t.Name != "Colors"; // Mathf and Colors are plain managed code
                bool engineObject = typeof(Godot.GodotObject).IsAssignableFrom(t);
                bool handle = handles.Contains(t) || ns == "Godot.Collections";
                IEnumerable<MethodBase> targets =
                    isStatic ? t.GetMethods(All).Where(m => m.IsStatic)
                    : engineObject ? t.GetConstructors(All)
                    : handle ? t.GetConstructors(All).Cast<MethodBase>().Concat(t.GetMethods(All).Where(m => m.IsStatic))
                    : Enumerable.Empty<MethodBase>();
                foreach (var m in targets)
                {
                    if (m.IsAbstract || m.ContainsGenericParameters || m.IsConstructor && m.IsStatic) continue;
                    try { harmony.Patch(m, trip); } catch { }
                }
            }
        return harmony;
    }

    static IEnumerable<Type> LoadableTypes(Assembly asm)
    {
        try { return asm.GetTypes(); }
        catch (ReflectionTypeLoadException e) { return e.Types.OfType<Type>(); }
    }

    // The game's log goes to stderr (GD.Print is native); HARNESS_LOG=Debug shows more than warnings.
    static readonly LogLevel MinLog = Enum.TryParse<LogLevel>(Environment.GetEnvironmentVariable("HARNESS_LOG"), out var l) ? l : LogLevel.Warn;
    static bool PrintLog(LogLevel logLevel, string text)
    {
        if (logLevel >= MinLog) Console.Error.WriteLine($"[{logLevel}] {text}");
        return false;
    }
    static bool Skip() => false;
    static bool LocKey(MegaCrit.Sts2.Core.Localization.LocString __instance, ref string __result) { __result = __instance.ToString() ?? ""; return false; }
    static bool False(ref bool __result) { __result = false; return false; }
    static bool NoArg(ref bool __result, ref string? value) { value = null; __result = false; return false; }
    static bool NullString(ref string? __result) { __result = null; return false; }
    static bool NullInstance(ref object? __result) { __result = null; return false; }
    static bool NoModTypes(ref Type[] __result) { __result = Type.EmptyTypes; return false; }
    static bool GameVersion(ref string __result) { __result = "harness"; return false; }
    static bool LocalVersion(ref MegaCrit.Sts2.Core.Multiplayer.PeerVersionInfo __result) { __result = new() { version = "harness" }; return false; }
    static bool TicksMsec(ref ulong __result) { __result = (ulong)Environment.TickCount64; return false; }
    static bool TicksUsec(ref ulong __result) { __result = (ulong)Environment.TickCount64 * 1000; return false; }
    static void Trip(MethodBase __originalMethod, bool __runOriginal)
    {
        if (__runOriginal) throw new InvalidOperationException("Godot call: " + __originalMethod.DeclaringType?.Name + "." + __originalMethod.Name);
    }
}

/// <summary>
/// The game awaits on Godot's main-thread context. This one runs every continuation on the harness thread, so a
/// combat steps deterministically and "nothing left to run" is a real idle point.
/// </summary>
sealed class Pump : SynchronizationContext
{
    readonly Queue<(SendOrPostCallback, object?)> _queue = new();

    public override void Post(SendOrPostCallback d, object? state) { lock (_queue) _queue.Enqueue((d, state)); }
    public override void Send(SendOrPostCallback d, object? state) => d(state);
    public override SynchronizationContext CreateCopy() => this;

    /// <summary>Runs continuations until none is queued for a short grace period (late timer callbacks post here too).</summary>
    public void Drain()
    {
        var idle = Stopwatch.StartNew();
        while (idle.ElapsedMilliseconds < 2)
        {
            (SendOrPostCallback d, object? s) item;
            bool has;
            lock (_queue) has = _queue.TryDequeue(out item);
            if (!has) { Thread.Yield(); continue; }
            item.d(item.s);
            idle.Restart();
        }
    }

    /// <summary>Runs until the task completes, then drains what it left queued.</summary>
    public T Run<T>(Task<T> task) { Run((Task)task); return task.Result; }
    public void Run(Task task)
    {
        var limit = Stopwatch.StartNew();
        while (!task.IsCompleted)
        {
            Drain();
            if (limit.ElapsedMilliseconds > 10_000) throw new TimeoutException("the game task did not finish");
        }
        Drain();
        task.GetAwaiter().GetResult();
    }
}

// No files: every read misses and writes go nowhere.
sealed class EmptyStore : ISaveStore
{
    public string? ReadFile(string path) => null;
    public Task<string?> ReadFileAsync(string path) => Task.FromResult<string?>(null);
    public void WriteFile(string path, string content) { }
    public void WriteFile(string path, byte[] content) { }
    public Task WriteFileAsync(string path, string content) => Task.CompletedTask;
    public Task WriteFileAsync(string path, byte[] content) => Task.CompletedTask;
    public bool FileExists(string path) => false;
    public bool DirectoryExists(string path) => false;
    public void DeleteFile(string path) { }
    public void RenameFile(string sourcePath, string destinationPath) { }
    public string[] GetFilesInDirectory(string directoryPath) => Array.Empty<string>();
    public string[] GetDirectoriesInDirectory(string directoryPath) => Array.Empty<string>();
    public void CreateDirectory(string directoryPath) { }
    public void DeleteDirectory(string directoryPath) { }
    public void DeleteTemporaryFiles(string directoryPath) { }
    public DateTimeOffset GetLastModifiedTime(string path) => DateTimeOffset.UnixEpoch;
    public int GetFileSize(string path) => 0;
    public void SetLastModifiedTime(string path, DateTimeOffset time) { }
    public string GetFullPath(string filename) => filename;
}
