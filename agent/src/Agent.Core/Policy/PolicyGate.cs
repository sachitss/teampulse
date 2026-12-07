using TeamPulse.Agent.Core.Contracts;

namespace TeamPulse.Agent.Core.Policy;

/// The single "is X allowed right now?" authority (prompt B, module 3). Every collector
/// asks this before every capture. It answers from fetched policy only — nothing is ever
/// collected for a disabled feature, outside the work window, or against an exclusion.
public sealed class PolicyGate
{
    private volatile PolicyDoc _policy;
    public PolicyGate(PolicyDoc policy) => _policy = policy;
    public PolicyDoc Policy => _policy;
    public int Version => _policy.PolicyVersion;
    public void Update(PolicyDoc p) => _policy = p;

    private static readonly string[] DayKeys = { "sun", "mon", "tue", "wed", "thu", "fri", "sat" };

    /// True when the clock is inside a scheduled work window in the policy timezone.
    public bool WithinWorkWindow(DateTimeOffset nowUtc)
    {
        var m = _policy.Monitoring;
        TimeZoneInfo tz;
        try { tz = TimeZoneInfo.FindSystemTimeZoneById(m.WorkSchedule.Timezone); }
        catch { tz = TimeZoneInfo.Local; }
        var local = TimeZoneInfo.ConvertTime(nowUtc, tz);
        var dayKey = DayKeys[(int)local.DayOfWeek];
        var t = local.TimeOfDay;
        foreach (var w in m.WorkSchedule.Windows)
        {
            if (!w.Days.Contains(dayKey, StringComparer.OrdinalIgnoreCase)) continue;
            if (TimeSpan.TryParse(w.Start, out var s) && TimeSpan.TryParse(w.End, out var e) && t >= s && t < e) return true;
        }
        return false;
    }

    /// Whether the schedule should auto-start/stop a session (schedule or schedule+manual mode).
    public bool ScheduleDrivesSessions =>
        _policy.Monitoring.SessionMode is "schedule" or "schedule+manual";
    public bool ManualSessionsAllowed =>
        _policy.Monitoring.SessionMode is "manual" or "schedule+manual";

    public Screenshots Screenshots => _policy.Monitoring.Screenshots;
    public bool AppEnabled => _policy.Monitoring.AppActivity.Enabled;
    public bool CaptureWindowTitle => _policy.Monitoring.AppActivity.CaptureWindowTitle;   // false in Lite
    public bool WebEnabled => _policy.Monitoring.WebsiteActivity.Enabled;
    public bool CaptureFullUrl => _policy.Monitoring.WebsiteActivity.CaptureFullUrl;         // false in Lite
    public bool InputEnabled => _policy.Monitoring.InputMetrics.Enabled;
    public int InputWindowSeconds => Math.Clamp(_policy.Monitoring.InputMetrics.WindowSeconds, 10, 600);
    public int IdleThresholdSeconds => Math.Max(30, _policy.Monitoring.Idle.ThresholdSeconds);
    public int MaxPauseMinutes => Math.Clamp(_policy.PrivacyPause.MaxPauseMinutes, 1, 60);
    public bool EmployeeCanPause => _policy.PrivacyPause.EmployeeCanPause;

    // Exclusions are matched before anything is recorded or queued (prompt B, module 6).
    public bool AppExcluded(string? processImageName)
    {
        if (string.IsNullOrEmpty(processImageName)) return false;
        var name = Path.GetFileName(processImageName);
        foreach (var ex in _policy.Monitoring.Exclusions.Apps)
            if (string.Equals(ex, name, StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    public bool DomainExcluded(string? domain)
    {
        if (string.IsNullOrEmpty(domain)) return false;
        foreach (var ex in _policy.Monitoring.Exclusions.Domains)
        {
            if (ex.StartsWith("*."))
            {
                var suffix = ex[1..]; // ".example.com"
                if (domain.EndsWith(suffix, StringComparison.OrdinalIgnoreCase) ||
                    domain.Equals(ex[2..], StringComparison.OrdinalIgnoreCase)) return true;
            }
            else if (string.Equals(ex, domain, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }
}
