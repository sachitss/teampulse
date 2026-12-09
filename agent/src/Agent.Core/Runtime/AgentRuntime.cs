using System.Net.Http;
using Microsoft.Extensions.Logging;
using TeamPulse.Agent.Core.Collectors;
using TeamPulse.Agent.Core.Contracts;
using TeamPulse.Agent.Core.Net;
using TeamPulse.Agent.Core.Policy;
using TeamPulse.Agent.Core.Secure;
using TeamPulse.Agent.Core.Storage;

namespace TeamPulse.Agent.Core.Runtime;

/// Wires the whole agent together and runs it. Starts with everything OFF (a default
/// all-disabled policy) until the real policy is fetched, so nothing is ever collected
/// before the server says so. Exposes the session + capabilities for the tray UI.
public sealed class AgentRuntime
{
    private readonly SecureStore _store;
    private readonly SecureStore.State _state;
    private readonly HttpClient _http;
    private readonly ILoggerFactory _lf;
    private readonly string _agentVersion;

    public LocalQueue Queue { get; }
    public Capabilities Caps { get; } = new();
    public PolicyGate Gate { get; }
    public SessionManager Session { get; }

    /// The running sync engine, exposed so the tray can read sync health (LastSyncOk / ReenrollNeeded).
    /// Null until RunAsync wires it up.
    public SyncEngine? Sync { get; private set; }

    public event Action? Revoked;

    /// Raised when the stored device token is no longer valid and the machine must enroll again.
    public event Action? ReenrollRequired;

    public AgentRuntime(SecureStore store, SecureStore.State state, HttpClient http, ILoggerFactory lf, string agentVersion)
    {
        _store = store; _state = state; _http = http; _lf = lf; _agentVersion = agentVersion;
        Queue = new LocalQueue();
        Gate = new PolicyGate(new PolicyDoc());   // all features off until policy loads
        Session = new SessionManager(Gate, Queue, lf.CreateLogger("session"));
    }

    /// Clears the stored device credentials so the next start enrolls fresh. Used by the tray's
    /// re-enroll action when the server reports the device token is no longer valid.
    public void WipeCredentials() => _store.Wipe();

    public async Task RunAsync(CancellationToken ct)
    {
        var api = new ApiClient(_http, _store, _state, _lf.CreateLogger("api"));

        // Fetch the real policy before any collector does anything meaningful.
        try { Gate.Update(await api.GetPolicyAsync(ct)); }
        catch (DeviceRevokedException) { _store.Wipe(); Queue.WipeAll(); Revoked?.Invoke(); return; }
        catch (ReenrollRequiredException) { ReenrollRequired?.Invoke(); }
        catch (Exception e) { _lf.CreateLogger("runtime").LogWarning(e, "Initial policy fetch failed; starting with everything off and retrying via heartbeat."); }

        var screenshots = new ScreenshotCollector(Gate, Session, Queue, Caps, _lf.CreateLogger("shot"));
        var apps = new ForegroundAppCollector(Gate, Session, Queue, Caps);
        var web = new WebsiteCollector(Gate, Session, Queue, Caps);
        var input = new InputCollector(Gate, Session, Queue, Caps, _lf.CreateLogger("input"));
        var idle = new IdleCollector(Gate, Session, Queue, Caps);
        var sync = new SyncEngine(api, Queue, Gate, Session, Caps, _agentVersion,
            onRevoked: () => { _store.Wipe(); Revoked?.Invoke(); },
            onReenrollRequired: () => ReenrollRequired?.Invoke(), _lf.CreateLogger("sync"));
        Sync = sync;

        // Website activity: the collector sets its own capability (ok / permission_denied) at runtime.
        Caps.Set("file_activity", Capabilities.DisabledByPolicy);   // off in Lite by contract

        input.Start(ct);
        var tasks = new List<Task>
        {
            screenshots.RunAsync(ct),
            apps.RunAsync(ct),
            web.RunAsync(ct),
            idle.RunAsync(ct),
            sync.RunAsync(ct),
            SessionTickLoop(ct),
        };
        try { await Task.WhenAll(tasks); } catch (OperationCanceledException) { }
        finally { Session.Stop(); }
    }

    private async Task SessionTickLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            Session.Tick(DateTimeOffset.UtcNow);
            try { await Task.Delay(TimeSpan.FromSeconds(10), ct); } catch (OperationCanceledException) { break; }
        }
    }
}
