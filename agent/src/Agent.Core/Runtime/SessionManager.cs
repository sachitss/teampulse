using Microsoft.Extensions.Logging;
using TeamPulse.Agent.Core.Contracts;
using TeamPulse.Agent.Core.Policy;
using TeamPulse.Agent.Core.Storage;

namespace TeamPulse.Agent.Core.Runtime;

public sealed record SessionSnapshot(bool Active, string? SessionId, string? TaskId, bool Paused, bool OnBreak, DateTimeOffset? PausedUntil);

/// Owns the work-session lifecycle (prompt B, module 4). Starts/stops automatically with
/// the schedule, supports a manual start (holiday work), breaks and a privacy pause capped
/// by policy. Every transition is queued as a session event; collectors read CanCollect().
public sealed class SessionManager
{
    private readonly PolicyGate _gate;
    private readonly LocalQueue _queue;
    private readonly ILogger _log;
    private readonly object _lock = new();

    private string? _sessionId;
    private string? _taskId;
    private bool _manual;         // started by the employee rather than the schedule
    private bool _onBreak;
    private DateTimeOffset? _pausedUntil;

    public SessionManager(PolicyGate gate, LocalQueue queue, ILogger log) { _gate = gate; _queue = queue; _log = log; }

    public SessionSnapshot Snapshot()
    {
        lock (_lock)
        {
            var paused = _pausedUntil is { } u && DateTimeOffset.UtcNow < u;
            return new SessionSnapshot(_sessionId != null, _sessionId, _taskId, paused, _onBreak, _pausedUntil);
        }
    }

    /// Collection is permitted only inside an active session that is not paused or on break.
    public bool CanCollect()
    {
        var s = Snapshot();
        return s.Active && !s.Paused && !s.OnBreak;
    }

    /// Called on a timer by the runtime: align the session with the schedule.
    public void Tick(DateTimeOffset nowUtc)
    {
        // Auto-end an expired privacy pause.
        lock (_lock)
        {
            if (_pausedUntil is { } u && nowUtc >= u) { _pausedUntil = null; Emit("privacy_pause_end", nowUtc, "auto"); }
        }
        if (!_gate.ScheduleDrivesSessions) return;
        bool within = _gate.WithinWorkWindow(nowUtc);
        lock (_lock)
        {
            if (within && _sessionId == null) StartLocked(null, nowUtc, manual: false);
            else if (!within && _sessionId != null && !_manual) StopLocked(nowUtc);   // never auto-stop a manual session
        }
    }

    public void StartManual(string? taskId)
    {
        lock (_lock) { if (_sessionId == null) StartLocked(taskId, DateTimeOffset.UtcNow, manual: true); else _taskId = taskId; }
    }
    public void Stop() { lock (_lock) { if (_sessionId != null) StopLocked(DateTimeOffset.UtcNow); } }
    public void BreakStart() { lock (_lock) { if (_sessionId != null && !_onBreak) { _onBreak = true; Emit("break_start", DateTimeOffset.UtcNow, null); } } }
    public void BreakEnd() { lock (_lock) { if (_onBreak) { _onBreak = false; Emit("break_end", DateTimeOffset.UtcNow, null); } } }

    public void Pause(int minutes)
    {
        if (!_gate.EmployeeCanPause) return;
        var capped = Math.Min(minutes, _gate.MaxPauseMinutes);
        lock (_lock)
        {
            if (_sessionId == null) return;
            _pausedUntil = DateTimeOffset.UtcNow.AddMinutes(capped);
            Emit("privacy_pause_start", DateTimeOffset.UtcNow, $"{capped} min");
        }
    }
    public void Resume()
    {
        lock (_lock) { if (_pausedUntil != null) { _pausedUntil = null; Emit("privacy_pause_end", DateTimeOffset.UtcNow, "employee"); } }
    }

    // ---- internals (hold _lock) --------------------------------------------
    private void StartLocked(string? taskId, DateTimeOffset at, bool manual)
    {
        _sessionId = Guid.NewGuid().ToString();
        _taskId = taskId; _manual = manual; _onBreak = false; _pausedUntil = null;
        Emit("start", at, manual ? "manual" : "schedule");
        _log.LogInformation("Session {Id} started ({Mode})", _sessionId, manual ? "manual" : "schedule");
    }
    private void StopLocked(DateTimeOffset at)
    {
        Emit("stop", at, null);
        _log.LogInformation("Session {Id} stopped", _sessionId);
        _sessionId = null; _taskId = null; _manual = false; _onBreak = false; _pausedUntil = null;
    }
    private void Emit(string type, DateTimeOffset at, string? reason)
    {
        if (_sessionId == null && type != "start") return;
        _queue.AddSession(new SessionEvent(_sessionId!, type, _taskId, at, reason));
    }
}
