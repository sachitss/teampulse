using System.Diagnostics;

namespace TeamPulse.Agent.App;

/// Keeps the agent running without any manual per-machine setup, using per-user Scheduled Tasks
/// that a standard user can create without elevation (no admin, no Windows Service install):
///
///   • "TeamPulse Agent"         — ONLOGON: starts the agent the moment the person logs in.
///   • "TeamPulse Agent Watchdog"— every few minutes: starts the agent if it isn't running, so a
///                                 crash, a kill, or a missed logon self-heals within minutes.
///
/// The agent is single-instance (a named mutex in Program.cs), so the watchdog relaunch is a
/// no-op whenever the agent is already up — it just spawns a process that sees the mutex and
/// exits. Screen/input capture needs an interactive desktop session, so a per-user logon task is
/// the right mechanism (a boot-time session-0 service could not see the screen anyway); the
/// watchdog gives the "always-on service" behaviour on top of it. All best-effort: a task that
/// can't be created never stops the agent from running now.
internal static class AutoStart
{
    private const string LogonTask = "TeamPulse Agent";
    private const string WatchdogTask = "TeamPulse Agent Watchdog";

    /// Watchdog check interval. Short enough that a crashed agent is back within a few minutes,
    /// long enough that the no-op relaunches are negligible.
    private const int WatchdogMinutes = 5;

    public static void Ensure()
    {
        var exe = Environment.ProcessPath;
        if (string.IsNullOrWhiteSpace(exe)) return;

        // ONLOGON: immediate start at login. ArgumentList handles OS-level quoting per arg; /F
        // overwrites any existing task, so this is idempotent and repairs a moved exe path.
        RunSchtasks("/Create", "/TN", LogonTask, "/TR", $"\"{exe}\"",
                    "/SC", "ONLOGON", "/RL", "LIMITED", "/F");

        // Watchdog: every WatchdogMinutes, launch the agent. Single-instance makes this a no-op
        // when it's already running, and a self-heal when it isn't.
        RunSchtasks("/Create", "/TN", WatchdogTask, "/TR", $"\"{exe}\"",
                    "/SC", "MINUTE", "/MO", WatchdogMinutes.ToString(), "/RL", "LIMITED", "/F");
    }

    private static void RunSchtasks(params string[] args)
    {
        try
        {
            var psi = new ProcessStartInfo("schtasks.exe")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            foreach (var a in args) psi.ArgumentList.Add(a);
            using var p = Process.Start(psi);
            p?.WaitForExit(10_000);
        }
        catch
        {
            // Best effort — locked-down policy, etc. The agent still runs now; it just won't
            // auto-restart until set up another way (GPO/MDM).
        }
    }
}
