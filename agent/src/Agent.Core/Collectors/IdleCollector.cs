using System.Runtime.Versioning;
using TeamPulse.Agent.Core.Contracts;
using TeamPulse.Agent.Core.Platform;
using TeamPulse.Agent.Core.Policy;
using TeamPulse.Agent.Core.Runtime;
using TeamPulse.Agent.Core.Storage;

namespace TeamPulse.Agent.Core.Collectors;

/// Detects idle stretches via GetLastInputInfo. When the user returns from an idle stretch
/// longer than the policy threshold, one idle event is queued (resolution left 'pending' for
/// the employee to keep / break / reassign in the web app). Nothing is read about the input.
[SupportedOSPlatform("windows")]
public sealed class IdleCollector(PolicyGate gate, SessionManager session, LocalQueue queue, Capabilities caps)
{
    public async Task RunAsync(CancellationToken ct)
    {
        DateTimeOffset? idleStart = null;
        while (!ct.IsCancellationRequested)
        {
            try { await Task.Delay(TimeSpan.FromSeconds(5), ct); } catch (OperationCanceledException) { break; }

            int idleSeconds = IdleSeconds();
            if (idleSeconds < 0) { caps.Set("idle", Capabilities.Error); continue; }
            caps.Set("idle", Capabilities.Ok);
            int threshold = gate.IdleThresholdSeconds;

            if (idleSeconds >= threshold && idleStart == null && session.CanCollect())
                idleStart = DateTimeOffset.UtcNow.AddSeconds(-idleSeconds);
            else if (idleSeconds < threshold && idleStart != null)
            {
                var end = DateTimeOffset.UtcNow;
                if (session.CanCollect())
                    queue.AddEvent(new ActivityEvent
                    {
                        EventId = Guid.NewGuid().ToString(), Kind = "idle",
                        RecordedAt = idleStart.Value, EndedAt = end,
                        SessionId = session.Snapshot().SessionId,
                        Idle = new IdlePayload((int)(end - idleStart.Value).TotalSeconds),
                    });
                idleStart = null;
            }
        }
    }

    private static int IdleSeconds()
    {
        var info = new Win32.LASTINPUTINFO { cbSize = (uint)System.Runtime.InteropServices.Marshal.SizeOf<Win32.LASTINPUTINFO>() };
        if (!Win32.GetLastInputInfo(ref info)) return -1;
        return (int)((uint)Environment.TickCount - info.dwTime) / 1000;
    }
}
