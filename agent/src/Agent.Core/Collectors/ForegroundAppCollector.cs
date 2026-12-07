using System.Diagnostics;
using System.Runtime.Versioning;
using TeamPulse.Agent.Core.Contracts;
using TeamPulse.Agent.Core.Platform;
using TeamPulse.Agent.Core.Policy;
using TeamPulse.Agent.Core.Runtime;
using TeamPulse.Agent.Core.Storage;
// System.Diagnostics (imported for Process) also defines ActivityEvent — pin ours.
using ActivityEvent = TeamPulse.Agent.Core.Contracts.ActivityEvent;

namespace TeamPulse.Agent.Core.Collectors;

/// Records which application was in the foreground, as time ranges. Process image name
/// only — never window titles in Lite. Excluded apps are dropped before anything is queued.
[SupportedOSPlatform("windows")]
public sealed class ForegroundAppCollector(PolicyGate gate, SessionManager session, LocalQueue queue, Capabilities caps)
{
    private string? _currentImage;     // e.g. Code.exe
    private DateTimeOffset _since;

    public async Task RunAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { await Task.Delay(TimeSpan.FromSeconds(4), ct); } catch (OperationCanceledException) { break; }

            if (!gate.AppEnabled) { caps.Set("app_activity", Capabilities.DisabledByPolicy); Flush(ct: false); continue; }
            string? image = ForegroundImage();
            if (image != _currentImage)
            {
                Flush(ct: false);                 // close the previous interval
                _currentImage = image;
                _since = DateTimeOffset.UtcNow;
            }
            if (!session.CanCollect()) { _currentImage = image; _since = DateTimeOffset.UtcNow; }   // don't accrue across non-collecting time
        }
        Flush(ct: true);
    }

    private void Flush(bool ct)
    {
        var prev = _currentImage; var since = _since;
        if (prev == null) return;
        var now = DateTimeOffset.UtcNow;
        if (now <= since) return;
        if (!session.CanCollect() && !ct) return;
        if (gate.AppExcluded(prev)) return;        // exclusion applied before queueing
        queue.AddEvent(new ActivityEvent
        {
            EventId = Guid.NewGuid().ToString(), Kind = "app_activity",
            RecordedAt = since, EndedAt = now,
            SessionId = session.Snapshot().SessionId, TaskId = session.Snapshot().TaskId,
            App = new AppPayload(prev, Path.GetFileNameWithoutExtension(prev)),
        });
    }

    private string? ForegroundImage()
    {
        try
        {
            var hwnd = Win32.GetForegroundWindow();
            if (hwnd == IntPtr.Zero) return null;
            Win32.GetWindowThreadProcessId(hwnd, out uint pid);
            if (pid == 0) return null;
            using var p = Process.GetProcessById((int)pid);
            // ProcessName has no extension; normalise to <name>.exe to match policy exclusions.
            caps.Set("app_activity", Capabilities.Ok);
            return p.ProcessName + ".exe";
        }
        catch
        {
            // Foreground owned by a more-privileged process we cannot open.
            caps.Set("app_activity", Capabilities.PermissionDenied);
            return null;
        }
    }
}
