using System.Runtime.Versioning;
using TeamPulse.Agent.Core.Contracts;
using TeamPulse.Agent.Core.Platform;
using TeamPulse.Agent.Core.Policy;
using TeamPulse.Agent.Core.Runtime;
using TeamPulse.Agent.Core.Storage;

namespace TeamPulse.Agent.Core.Collectors;

/// Records the active browser tab's domain as time ranges. Domain only — never the full URL,
/// path or query (Lite forbids it and BrowserUrl never builds one). Excluded domains are
/// dropped before anything is queued. Non-browser foreground time is simply not recorded.
[SupportedOSPlatform("windows")]
public sealed class WebsiteCollector(PolicyGate gate, SessionManager session, LocalQueue queue, Capabilities caps)
{
    private string? _currentDomain;
    private DateTimeOffset _since;

    public async Task RunAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { await Task.Delay(TimeSpan.FromSeconds(5), ct); } catch (OperationCanceledException) { break; }

            if (!gate.WebEnabled) { caps.Set("website_activity", Capabilities.DisabledByPolicy); Flush(ended: false); continue; }

            // Only read the user's browsing domain while actually in a collecting session
            // (in-hours, consented, not paused). Off-session we report the feature as on but
            // never look at their browser.
            if (!session.CanCollect())
            {
                caps.Set("website_activity", Capabilities.Ok);
                _currentDomain = null; _since = DateTimeOffset.UtcNow;
                continue;
            }

            var (status, domain) = BrowserUrl.ForegroundDomain();
            switch (status)
            {
                case BrowserUrl.Probe.Ok:        caps.Set("website_activity", Capabilities.Ok); break;
                case BrowserUrl.Probe.NoUrl:     caps.Set("website_activity", Capabilities.Ok); domain = null; break;
                case BrowserUrl.Probe.Error:     caps.Set("website_activity", Capabilities.PermissionDenied); domain = null; break;
                case BrowserUrl.Probe.NotBrowser: domain = null; break;   // leave status as last known
            }

            if (domain != _currentDomain)
            {
                Flush(ended: false);                 // close the previous interval
                _currentDomain = domain;
                _since = DateTimeOffset.UtcNow;
            }
        }
        Flush(ended: true);
    }

    private void Flush(bool ended)
    {
        var prev = _currentDomain; var since = _since;
        if (prev == null) return;
        var now = DateTimeOffset.UtcNow;
        if (now <= since) return;
        if (!session.CanCollect() && !ended) return;
        if (gate.DomainExcluded(prev)) return;        // exclusion applied before queueing
        queue.AddEvent(new ActivityEvent
        {
            EventId = Guid.NewGuid().ToString(), Kind = "website_activity",
            RecordedAt = since, EndedAt = now,
            SessionId = session.Snapshot().SessionId, TaskId = session.Snapshot().TaskId,
            Web = new WebPayload(prev),
        });
    }
}
