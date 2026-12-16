using System.Runtime.Versioning;
using Microsoft.Extensions.Logging;
using TeamPulse.Agent.Core.Contracts;
using TeamPulse.Agent.Core.Platform;
using TeamPulse.Agent.Core.Policy;
using TeamPulse.Agent.Core.Runtime;
using TeamPulse.Agent.Core.Storage;

namespace TeamPulse.Agent.Core.Collectors;

/// Captures the screen every interval±jitter during an active, un-paused session when
/// policy allows. Each JPEG is queued locally; the sync engine does the 3-step upload.
[SupportedOSPlatform("windows")]
public sealed class ScreenshotCollector(PolicyGate gate, SessionManager session, LocalQueue queue, Capabilities caps, ILogger log)
{
    private readonly Random _rng = new();

    public async Task RunAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            var s = gate.Screenshots;
            int delay = Math.Max(5, s.IntervalSeconds) + _rng.Next(0, Math.Max(1, s.JitterSeconds));
            try { await Task.Delay(TimeSpan.FromSeconds(delay), ct); } catch (OperationCanceledException) { break; }

            if (!s.Enabled) { caps.Set("screenshots", Capabilities.DisabledByPolicy); continue; }
            if (!session.CanCollect()) continue;

            try
            {
                // Compression off the caller's hot path.
                var shot = await Task.Run(() => ScreenCapture.CaptureAllScreens(s.MaxLongEdgePx, s.JpegQuality), ct);
                var snap = session.Snapshot();
                var id = Guid.NewGuid().ToString();
                var reg = new ScreenshotRegister(id, DateTimeOffset.UtcNow, snap.SessionId, snap.TaskId, "scheduled",
                    new ImageMeta("jpeg", shot.Width, shot.Height, shot.Jpeg.Length));
                queue.AddScreenshot(id, reg, shot.Jpeg);
                caps.Set("screenshots", Capabilities.Ok);
            }
            catch (Exception e)
            {
                caps.Set("screenshots", Capabilities.Error);
                caps.LastError = e.Message;
                log.LogWarning(e, "Screenshot capture failed");
            }
        }
    }
}
