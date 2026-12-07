using System.Runtime.Versioning;
using Microsoft.Extensions.Logging;
using TeamPulse.Agent.Core.Contracts;
using TeamPulse.Agent.Core.Platform;
using TeamPulse.Agent.Core.Policy;
using TeamPulse.Agent.Core.Runtime;
using TeamPulse.Agent.Core.Storage;

namespace TeamPulse.Agent.Core.Collectors;

/// Input activity as COUNTS ONLY over a window (contract §6, §10). Low-level hooks read
/// the message *type* (key-down, mouse button, wheel) and increment counters — they never
/// read key codes, characters, coordinates or any content. Nothing typed is ever buffered.
[SupportedOSPlatform("windows")]
public sealed class InputCollector(PolicyGate gate, SessionManager session, LocalQueue queue, Capabilities caps, ILogger log)
{
    private const int WM_KEYDOWN = 0x100, WM_SYSKEYDOWN = 0x104;
    private const int WM_LBUTTONDOWN = 0x201, WM_RBUTTONDOWN = 0x204, WM_MBUTTONDOWN = 0x207, WM_MOUSEWHEEL = 0x20A, WM_MOUSEMOVE = 0x200;
    private const uint WM_QUIT = 0x0012;

    private long _keys, _mouse, _activity;
    private IntPtr _kbHook, _msHook;
    private Win32.HookProc? _kbProc, _msProc;   // keep delegates alive
    private uint _hookThreadId;

    public void Start(CancellationToken ct)
    {
        var t = new Thread(HookThread) { IsBackground = true, Name = "tp-input-hooks" };
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        _ = DrainLoop(ct);
        ct.Register(() => { if (_hookThreadId != 0) Win32.PostThreadMessage(_hookThreadId, WM_QUIT, IntPtr.Zero, IntPtr.Zero); });
    }

    private void HookThread()
    {
        _hookThreadId = Win32.GetCurrentThreadId();
        _kbProc = KeyboardProc; _msProc = MouseProc;
        var hMod = Win32.GetModuleHandle(null);
        _kbHook = Win32.SetWindowsHookEx(Win32.WH_KEYBOARD_LL, _kbProc, hMod, 0);
        _msHook = Win32.SetWindowsHookEx(Win32.WH_MOUSE_LL, _msProc, hMod, 0);
        if (_kbHook == IntPtr.Zero && _msHook == IntPtr.Zero) { caps.Set("input_metrics", Capabilities.PermissionDenied); return; }
        caps.Set("input_metrics", Capabilities.Ok);
        while (Win32.GetMessage(out var msg, IntPtr.Zero, 0, 0) > 0) { Win32.TranslateMessage(ref msg); Win32.DispatchMessage(ref msg); }
        if (_kbHook != IntPtr.Zero) Win32.UnhookWindowsHookEx(_kbHook);
        if (_msHook != IntPtr.Zero) Win32.UnhookWindowsHookEx(_msHook);
    }

    private IntPtr KeyboardProc(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0 && (wParam == WM_KEYDOWN || wParam == WM_SYSKEYDOWN))   // type only; lParam (the key) is never read
        { Interlocked.Increment(ref _keys); Interlocked.Increment(ref _activity); }
        return Win32.CallNextHookEx(_kbHook, nCode, wParam, lParam);
    }
    private IntPtr MouseProc(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            int m = (int)wParam;
            if (m == WM_LBUTTONDOWN || m == WM_RBUTTONDOWN || m == WM_MBUTTONDOWN || m == WM_MOUSEWHEEL)
            { Interlocked.Increment(ref _mouse); Interlocked.Increment(ref _activity); }
            else if (m == WM_MOUSEMOVE) Interlocked.Increment(ref _activity);   // activity, not counted
        }
        return Win32.CallNextHookEx(_msHook, nCode, wParam, lParam);
    }

    private async Task DrainLoop(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            int window = gate.InputWindowSeconds;
            try { await Task.Delay(TimeSpan.FromSeconds(window), ct); } catch (OperationCanceledException) { break; }

            long keys = Interlocked.Exchange(ref _keys, 0);
            long mouse = Interlocked.Exchange(ref _mouse, 0);
            long act = Interlocked.Exchange(ref _activity, 0);

            if (!gate.InputEnabled) { caps.Set("input_metrics", Capabilities.DisabledByPolicy); continue; }
            if (!session.CanCollect()) continue;

            queue.AddEvent(new ActivityEvent
            {
                EventId = Guid.NewGuid().ToString(), Kind = "input_metrics",
                RecordedAt = DateTimeOffset.UtcNow, WindowSeconds = window,
                SessionId = session.Snapshot().SessionId,
                Metrics = new MetricsPayload((int)keys, (int)mouse, act > 0),
            });
        }
    }
}
