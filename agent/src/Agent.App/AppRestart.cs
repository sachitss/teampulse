using System.Diagnostics;

namespace TeamPulse.Agent.App;

/// Relaunches the agent executable. Used by the re-enroll flow: the current instance wipes its
/// dead credentials and exits, and a fresh instance starts the enrollment dialog. The new
/// instance is passed --relaunch so it waits for this one to release the single-instance mutex
/// instead of quitting on contention.
internal static class AppRestart
{
    public const string RelaunchFlag = "--relaunch";

    /// Starts a new copy of this executable with the relaunch flag. Best-effort: returns true if
    /// the new process was started, false if it could not be (the caller stays running on false).
    public static bool Start()
    {
        try
        {
            var exe = Environment.ProcessPath;
            if (string.IsNullOrEmpty(exe)) return false;
            Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true, Arguments = RelaunchFlag });
            return true;
        }
        catch { return false; }
    }
}
