using System.Diagnostics;

namespace TeamPulse.Agent.App;

/// Registers the agent to start automatically at every logon, so monitoring persists
/// without any manual per-machine setup — running the agent once is enough.
///
/// We use a per-user logon Scheduled Task (schtasks /SC ONLOGON /RL LIMITED), which a
/// standard user can create without elevation. Screen/input capture requires an interactive
/// desktop session, so "at logon" is the correct trigger — a boot-time service (session 0)
/// could not see the screen. Best-effort: failures never stop the agent.
internal static class AutoStart
{
    private const string TaskName = "TeamPulse Agent";

    public static void Ensure()
    {
        try
        {
            var exe = Environment.ProcessPath;
            if (string.IsNullOrWhiteSpace(exe)) return;

            var psi = new ProcessStartInfo("schtasks.exe")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            // ArgumentList handles OS-level quoting of each argument. /F overwrites any existing
            // task, so this is idempotent and also repairs a task whose exe path changed.
            psi.ArgumentList.Add("/Create");
            psi.ArgumentList.Add("/TN"); psi.ArgumentList.Add(TaskName);
            psi.ArgumentList.Add("/TR"); psi.ArgumentList.Add($"\"{exe}\"");   // quote the path for the task's own command line
            psi.ArgumentList.Add("/SC"); psi.ArgumentList.Add("ONLOGON");
            psi.ArgumentList.Add("/RL"); psi.ArgumentList.Add("LIMITED");
            psi.ArgumentList.Add("/F");

            using var p = Process.Start(psi);
            p?.WaitForExit(10_000);
        }
        catch
        {
            // Best effort — if the task can't be created (locked-down policy, etc.) the agent
            // still runs now; it just won't auto-restart until set up another way (GPO/MDM).
        }
    }
}
