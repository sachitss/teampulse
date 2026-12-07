using System.Collections.Concurrent;

namespace TeamPulse.Agent.Core.Runtime;

/// Honest per-feature status (contract §8): ok | permission_denied | unsupported |
/// disabled_by_policy | error. Surfaced in the tray and the admin dashboard. A collector
/// never fabricates data for a feature it cannot run — it sets the status and stops.
public sealed class Capabilities
{
    public const string Ok = "ok", PermissionDenied = "permission_denied", Unsupported = "unsupported",
                        DisabledByPolicy = "disabled_by_policy", Error = "error";
    private readonly ConcurrentDictionary<string, string> _m = new();
    public string? LastError { get; set; }
    public void Set(string feature, string status) => _m[feature] = status;
    public string Get(string feature) => _m.TryGetValue(feature, out var v) ? v : Unsupported;
    public Dictionary<string, string> Snapshot() => new(_m);
}
