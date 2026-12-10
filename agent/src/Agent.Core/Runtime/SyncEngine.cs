using Microsoft.Extensions.Logging;
using TeamPulse.Agent.Core.Contracts;
using TeamPulse.Agent.Core.Net;
using TeamPulse.Agent.Core.Policy;
using TeamPulse.Agent.Core.Storage;

namespace TeamPulse.Agent.Core.Runtime;

/// Drains the local queue to the backend (contract §9): sessions in order, events in
/// batches, screenshots via the 3-step upload, plus heartbeat. Items leave the queue only
/// after a confirmed accept. Exponential backoff + jitter on failure; device_revoked stops
/// everything and wipes local state via the supplied callback.
public sealed class SyncEngine(
    ApiClient api, LocalQueue queue, PolicyGate gate, SessionManager session, Capabilities caps,
    string agentVersion, Action onRevoked, Action onReenrollRequired, ILogger log)
{
    private static readonly TimeSpan MaxBackoff = TimeSpan.FromMinutes(5);
    private readonly Random _rng = new();
    private DateTimeOffset _lastHeartbeat = DateTimeOffset.MinValue;

    /// When the last sync cycle completed cleanly (sessions/events/screenshots all flushed,
    /// heartbeat current). The tray uses this to show "not syncing" instead of a silent backlog.
    public DateTimeOffset LastSyncOk { get; private set; } = DateTimeOffset.MinValue;

    /// Set once the server reports the stored device token is no longer valid. Sync has stopped
    /// and the only way forward is to enroll again — the tray surfaces this and offers re-enroll.
    public bool ReenrollNeeded { get; private set; }

    public async Task RunAsync(CancellationToken ct)
    {
        var backoff = TimeSpan.FromSeconds(2);
        while (!ct.IsCancellationRequested)
        {
            bool progressed = false;
            try
            {
                progressed |= await FlushSessions(ct);
                progressed |= await FlushEvents(ct);
                progressed |= await FlushScreenshots(ct);
                if (DateTimeOffset.UtcNow - _lastHeartbeat >= TimeSpan.FromSeconds(60)) { await Heartbeat(ct); _lastHeartbeat = DateTimeOffset.UtcNow; }
                backoff = TimeSpan.FromSeconds(2);   // reset after a clean cycle
                LastSyncOk = DateTimeOffset.UtcNow;
                caps.LastError = null;
            }
            catch (DeviceRevokedException)
            {
                log.LogWarning("Device revoked — stopping and wiping local state.");
                queue.WipeAll();
                onRevoked();
                return;
            }
            catch (ReenrollRequiredException)
            {
                // The device token is dead (machine retired + re-created server-side). Retrying is
                // pointless and would silently pile up a backlog — stop and tell the host so the
                // employee can re-enroll. The queue is kept; it flushes once a new token is in place.
                log.LogWarning("Device token no longer valid — re-enrollment required; sync stopped.");
                ReenrollNeeded = true;
                caps.LastError = "Re-enrollment required";
                onReenrollRequired();
                return;
            }
            catch (OperationCanceledException) { break; }
            catch (Exception e)
            {
                caps.LastError = e.Message;
                backoff = TimeSpan.FromMilliseconds(Math.Min(MaxBackoff.TotalMilliseconds, backoff.TotalMilliseconds * 2) + _rng.Next(0, 1000));
                log.LogDebug(e, "Sync cycle failed; backing off {Backoff}s", (int)backoff.TotalSeconds);
            }

            var idle = queue.Depth() == 0 && !progressed;
            try { await Task.Delay(idle ? TimeSpan.FromSeconds(15) : backoff, ct); } catch (OperationCanceledException) { break; }
        }
    }

    private async Task<bool> FlushSessions(CancellationToken ct)
    {
        var items = queue.TakeSessions(50);
        bool any = false;
        foreach (var (seq, ev) in items)
        {
            await api.PostSessionAsync(ev, ct);   // 202; retried next cycle on failure
            queue.RemoveSession(seq);
            any = true;
        }
        return any;
    }

    private async Task<bool> FlushEvents(CancellationToken ct)
    {
        var events = queue.TakeEvents(200);
        if (events.Count == 0) return false;
        var batch = new EventBatch { BatchId = Guid.NewGuid().ToString(), Events = events };
        try
        {
            var resp = await api.PostEventsAsync(batch, ct);
            // Remove everything the server accepted or explicitly rejected (dropping malformed items).
            var remove = new HashSet<string>(resp.AcceptedEventIds);
            foreach (var r in resp.Rejected) remove.Add(r.EventId);
            queue.RemoveEvents(remove);
        }
        catch (ApiException ex) when (ex.Status == 403)
        {
            // Not consented / notice not confirmed: nothing may be stored for this person yet.
            // Keep the items queued; they will flow once consent is in place. Mark the capability.
            caps.Set("events", Capabilities.DisabledByPolicy);
            throw;
        }
        return true;
    }

    private async Task<bool> FlushScreenshots(CancellationToken ct)
    {
        var shots = queue.TakeShots(10);
        bool any = false;
        foreach (var (id, meta, jpeg, _, _) in shots)
        {
            try
            {
                var slot = await api.RegisterScreenshotAsync(meta, ct);       // idempotent on screenshot_id
                await api.UploadScreenshotBytesAsync(slot.UploadUrl, jpeg, ct);
                await api.ConfirmScreenshotAsync(id, new ScreenshotConfirm { Uploaded = true }, ct);
                queue.RemoveShot(id);
                any = true;
            }
            catch (ApiException ex) when (ex.Status == 403)
            {
                queue.RemoveShot(id);   // policy forbids screenshots for this person — drop it
            }
            catch (ApiException ex) when (ex.Status == 409)
            {
                queue.RemoveShot(id);   // already stored
            }
            // network / 5xx: leave in queue, retry next cycle (handled by the outer catch)
        }
        return any;
    }

    private async Task Heartbeat(CancellationToken ct)
    {
        var snap = session.Snapshot();
        var hb = new Heartbeat
        {
            AgentVersion = agentVersion, PolicyVersion = gate.Version,
            ActiveSessionId = snap.SessionId, QueueDepth = queue.Depth(), Capabilities = caps.Snapshot(),
        };
        var resp = await api.HeartbeatAsync(hb, ct);
        if (resp.PolicyVersion > gate.Version)
        {
            var p = await api.GetPolicyAsync(ct);
            gate.Update(p);
            log.LogInformation("Policy updated to v{V}", p.PolicyVersion);
        }
    }
}
