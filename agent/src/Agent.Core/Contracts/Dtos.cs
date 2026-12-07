// Wire models for agent-api-contract.md. Property names are PascalCase here and
// serialised to snake_case by AgentJson.Options, so "machine_fingerprint" etc.
// match the backend exactly without an attribute on every field.
namespace TeamPulse.Agent.Core.Contracts;

public sealed record DeviceInfo(string Hostname, string? Os, string AgentVersion, string MachineFingerprint);

public sealed record EnrollRequest(string EnrollmentCode, DeviceInfo Device);
public sealed record EnrollResponse(string DeviceId, string EmployeeId, string DeviceToken, string AccessToken, DateTimeOffset AccessTokenExpiresAt);

public sealed record RefreshRequest(string DeviceToken);
public sealed record RefreshResponse(string AccessToken, DateTimeOffset AccessTokenExpiresAt, string DeviceToken);

// ---- Policy (contract §4) --------------------------------------------------
public sealed class PolicyDoc
{
    public int PolicyVersion { get; set; }
    public Monitoring Monitoring { get; set; } = new();
    public PrivacyPause PrivacyPause { get; set; } = new();
}
public sealed class Monitoring
{
    public WorkSchedule WorkSchedule { get; set; } = new();
    public string SessionMode { get; set; } = "schedule+manual"; // schedule | manual | schedule+manual
    public Screenshots Screenshots { get; set; } = new();
    public FeatureToggle AppActivity { get; set; } = new();
    public WebsiteActivity WebsiteActivity { get; set; } = new();
    public InputMetricsPolicy InputMetrics { get; set; } = new();
    public IdlePolicy Idle { get; set; } = new();
    public Exclusions Exclusions { get; set; } = new();
    public bool RespectLeaveAndHolidays { get; set; } = true;
}
public sealed class WorkSchedule
{
    public string Timezone { get; set; } = "Asia/Kathmandu";
    public List<WorkWindow> Windows { get; set; } = new();
}
public sealed class WorkWindow
{
    public List<string> Days { get; set; } = new();   // "mon".."sun"
    public string Start { get; set; } = "00:00";
    public string End { get; set; } = "00:00";
}
public sealed class Screenshots
{
    public bool Enabled { get; set; }
    public int IntervalSeconds { get; set; } = 600;
    public int JitterSeconds { get; set; } = 30;
    public string ImageFormat { get; set; } = "jpeg";
    public int MaxLongEdgePx { get; set; } = 1280;
    public int JpegQuality { get; set; } = 70;
}
public sealed class FeatureToggle { public bool Enabled { get; set; } public bool CaptureWindowTitle { get; set; } }
public sealed class WebsiteActivity { public bool Enabled { get; set; } public bool CaptureFullUrl { get; set; } }
public sealed class InputMetricsPolicy { public bool Enabled { get; set; } public int WindowSeconds { get; set; } = 60; }
public sealed class IdlePolicy { public int ThresholdSeconds { get; set; } = 300; }
public sealed class Exclusions
{
    public List<string> Apps { get; set; } = new();
    public List<string> Domains { get; set; } = new();
    public List<string> Paths { get; set; } = new();
}
public sealed class PrivacyPause { public bool EmployeeCanPause { get; set; } = true; public int MaxPauseMinutes { get; set; } = 30; }

// ---- Sessions (contract §5.1) ----------------------------------------------
public sealed record SessionEvent(string SessionId, string Type, string? TaskId, DateTimeOffset RecordedAt, string? Reason);

// ---- Heartbeat (contract §5.2) ---------------------------------------------
public sealed class Heartbeat
{
    public string AgentVersion { get; set; } = "";
    public int PolicyVersion { get; set; }
    public string? ActiveSessionId { get; set; }
    public int QueueDepth { get; set; }
    public Dictionary<string, string> Capabilities { get; set; } = new();
}
public sealed class HeartbeatResponse { public int PolicyVersion { get; set; } public List<object> Commands { get; set; } = new(); }

// ---- Events (contract §6) --------------------------------------------------
public sealed class EventBatch { public string BatchId { get; set; } = ""; public List<ActivityEvent> Events { get; set; } = new(); }
public sealed class ActivityEvent
{
    public string EventId { get; set; } = "";
    public string Kind { get; set; } = "";        // app_activity | website_activity | input_metrics | idle
    public DateTimeOffset RecordedAt { get; set; }
    public DateTimeOffset? EndedAt { get; set; }
    public int? WindowSeconds { get; set; }
    public string? SessionId { get; set; }
    public string? TaskId { get; set; }
    public AppPayload? App { get; set; }
    public WebPayload? Web { get; set; }
    public MetricsPayload? Metrics { get; set; }
    public IdlePayload? Idle { get; set; }
}
public sealed record AppPayload(string Name, string? Process);
public sealed record WebPayload(string Domain);
public sealed record MetricsPayload(int KeyEvents, int MouseEvents, bool Active);
public sealed record IdlePayload(int DurationSeconds);
public sealed class EventsResponse { public List<string> AcceptedEventIds { get; set; } = new(); public List<RejectedEvent> Rejected { get; set; } = new(); }
public sealed record RejectedEvent(string EventId, string Code);

// ---- Screenshots (contract §7) ---------------------------------------------
public sealed record ImageMeta(string Format, int Width, int Height, int Bytes);
public sealed record ScreenshotRegister(string ScreenshotId, DateTimeOffset CapturedAt, string? SessionId, string? TaskId, string Reason, ImageMeta Image);
public sealed record ScreenshotRegisterResponse(string UploadUrl, DateTimeOffset ExpiresAt, string StorageKey);
public sealed class ScreenshotConfirm { public bool Uploaded { get; set; } public string? Etag { get; set; } public string? Status { get; set; } public string? Detail { get; set; } }

// ---- Diagnostics (contract §8) ---------------------------------------------
public sealed class Diagnostics
{
    public string AgentVersion { get; set; } = "";
    public Dictionary<string, string> Capabilities { get; set; } = new();
    public string? LastError { get; set; }
    public int QueueDepth { get; set; }
    public long ClockOffsetMs { get; set; }
}

// ---- Error envelope (contract §2) ------------------------------------------
public sealed class ApiError { public ApiErrorBody? Error { get; set; } }
public sealed record ApiErrorBody(string Code, string Message, bool Retryable);
