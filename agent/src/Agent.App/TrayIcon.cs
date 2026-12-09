using System.Text;
using TeamPulse.Agent.Core.Runtime;

namespace TeamPulse.Agent.App;

/// The always-visible monitoring indicator (contract §10: no covert mode). Shows status,
/// lets the employee start/stop work, take a break, use a privacy pause, and read a plain
/// list of what is being collected. The icon cannot be hidden by the agent.
internal sealed class TrayIcon : IDisposable
{
    // How long sync can be stalled with a backlog before the tray says so, rather than showing a
    // silent "N to sync" that never clears.
    private static readonly TimeSpan StaleAfter = TimeSpan.FromMinutes(3);

    private readonly AgentRuntime _rt;
    private readonly Action _exit;
    private readonly NotifyIcon _icon;
    private readonly System.Windows.Forms.Timer _timer;
    private readonly DateTimeOffset _started = DateTimeOffset.UtcNow;
    private bool _reenrollNotified;

    public TrayIcon(AgentRuntime rt, Action exit)
    {
        _rt = rt; _exit = exit;
        _icon = new NotifyIcon
        {
            Visible = true,
            Icon = SystemIcons.Shield,   // TODO: replace with branded TeamPulse .ico (see installer)
            Text = "TeamPulse monitoring",
        };
        _icon.ContextMenuStrip = new ContextMenuStrip();
        _icon.ContextMenuStrip.Opening += (_, _) => BuildMenu();
        _icon.DoubleClick += (_, _) => ShowWhatIsCollected();

        _timer = new System.Windows.Forms.Timer { Interval = 2000 };
        _timer.Tick += (_, _) => Refresh();
        _timer.Start();
        Refresh();
    }

    private void Refresh()
    {
        int q = _rt.Queue.Depth();

        // Sync problems take priority over the work-session state: a stuck agent that still says
        // "Monitoring" is exactly the silent failure we're fixing.
        if (_rt.Sync?.ReenrollNeeded == true)
        {
            _icon.Text = Clip($"TeamPulse — ⚠ Re-enrollment needed" + (q > 0 ? $" · {q} not synced" : ""));
            return;
        }
        if (q > 0 && IsSyncStale())
        {
            _icon.Text = Clip($"TeamPulse — ⚠ Not syncing · {q} queued");
            return;
        }

        var s = _rt.Session.Snapshot();
        string state = s.Paused ? "Paused" : s.OnBreak ? "On break" : s.Active ? "Monitoring (working)" : "Idle — not in a work session";
        _icon.Text = Clip($"TeamPulse — {state}" + (q > 0 ? $" · {q} to sync" : ""));
    }

    // True when there is a backlog that is not clearing: the last clean sync (or, if there has
    // never been one, startup) was more than StaleAfter ago.
    private bool IsSyncStale()
    {
        var last = _rt.Sync?.LastSyncOk ?? DateTimeOffset.MinValue;
        var since = last == DateTimeOffset.MinValue ? _started : last;
        return DateTimeOffset.UtcNow - since > StaleAfter;
    }

    // NotifyIcon.Text throws above 127 chars; keep well under.
    private static string Clip(string t) => t.Length <= 127 ? t : t[..127];

    private void BuildMenu()
    {
        var m = _icon.ContextMenuStrip!;
        m.Items.Clear();
        var s = _rt.Session.Snapshot();

        // When the server has invalidated this device's token, re-enrollment is the only way to get
        // monitoring working again — put it first and clearly flagged.
        if (_rt.Sync?.ReenrollNeeded == true)
        {
            m.Items.Add(new ToolStripMenuItem("⚠ Re-enroll this computer…", null, (_, _) => ReEnroll())
            { Font = new Font(m.Font, FontStyle.Bold) });
            m.Items.Add(new ToolStripSeparator());
        }

        m.Items.Add(new ToolStripMenuItem(s.Active ? "Stop work" : "Start work", null, (_, _) =>
        { if (s.Active) _rt.Session.Stop(); else _rt.Session.StartManual(null); }));

        if (s.Active)
        {
            m.Items.Add(new ToolStripMenuItem(s.OnBreak ? "End break" : "Take a break", null, (_, _) =>
            { if (s.OnBreak) _rt.Session.BreakEnd(); else _rt.Session.BreakStart(); }));

            if (_rt.Gate.EmployeeCanPause)
            {
                if (s.Paused)
                    m.Items.Add(new ToolStripMenuItem("Resume monitoring", null, (_, _) => _rt.Session.Resume()));
                else
                {
                    int max = _rt.Gate.MaxPauseMinutes;
                    var pause = new ToolStripMenuItem($"Privacy pause (max {max} min)");
                    foreach (var mins in new[] { 5, 15, 30 }.Where(x => x <= max).DefaultIfEmpty(max))
                        pause.DropDownItems.Add(new ToolStripMenuItem($"{mins} minutes", null, (_, _) => _rt.Session.Pause(mins)));
                    m.Items.Add(pause);
                }
            }
        }

        m.Items.Add(new ToolStripSeparator());
        m.Items.Add(new ToolStripMenuItem("What’s being collected…", null, (_, _) => ShowWhatIsCollected()));
        m.Items.Add(new ToolStripSeparator());
        m.Items.Add(new ToolStripMenuItem("Exit", null, (_, _) => ConfirmExit()));
    }

    private void ShowWhatIsCollected()
    {
        var g = _rt.Gate; var caps = _rt.Caps.Snapshot();
        var sb = new StringBuilder();
        sb.AppendLine("TeamPulse records work activity during your scheduled hours, only while you are in a work session and not paused.\n");
        sb.AppendLine("What is recorded (per your organisation’s policy):");
        sb.AppendLine($"  • Activities: {(g.Screenshots.Enabled ? "at regular intervals" : "off")}  [{caps.GetValueOrDefault("screenshots", "—")}]");
        sb.AppendLine($"  • Active application name: {(g.AppEnabled ? "yes" : "off")}  [{caps.GetValueOrDefault("app_activity", "—")}]");
        sb.AppendLine($"  • Website domain: {(g.WebEnabled ? "yes" : "off")}  [{caps.GetValueOrDefault("website_activity", "—")}]");
        sb.AppendLine($"  • Keyboard/mouse counts (never what you type): {(g.InputEnabled ? "yes" : "off")}  [{caps.GetValueOrDefault("input_metrics", "—")}]");
        sb.AppendLine($"  • Idle time: yes  [{caps.GetValueOrDefault("idle", "—")}]");
        sb.AppendLine("\nNever collected: what you type, messages, camera, microphone, window titles, full web addresses, or anything outside working hours.");
        sb.AppendLine("\nYou can see your own data in the TeamPulse app at any time. Questions: HR / Administration.");
        MessageBox.Show(sb.ToString(), "TeamPulse — what’s being collected", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    // Exit stops all monitoring, so it is deliberately hard to do by accident: two
    // confirmations, both defaulting to "No", and a nudge toward break / privacy pause.
    private void ConfirmExit()
    {
        // During office hours monitoring must not be switched off. The privacy pause (max 30 min)
        // is the sanctioned way to get a moment of privacy; exit is only allowed off-hours.
        if (_rt.Gate.WithinWorkWindow(DateTimeOffset.UtcNow))
        {
            MessageBox.Show(
                "TeamPulse can’t be closed during office hours.\n\n" +
                "If you need privacy for a few minutes, use “Privacy pause” or “Take a break” — " +
                "monitoring stops for that time and then resumes on its own.",
                "TeamPulse — active during office hours",
                MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        var r1 = MessageBox.Show(
            "Exit TeamPulse and stop monitoring on this computer?\n\n" +
            "If you only need some privacy, use “Take a break” or “Privacy pause” instead — " +
            "those keep the agent set up and running.",
            "TeamPulse — stop monitoring?",
            MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
        if (r1 != DialogResult.Yes) return;

        var r2 = MessageBox.Show(
            "Are you sure? Monitoring will stop until the agent runs again.\n" +
            "It will start again automatically the next time you log in.\n\n" +
            "Exit now anyway?",
            "TeamPulse — confirm exit",
            MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2);
        if (r2 != DialogResult.Yes) return;

        _exit();
    }

    // Raised when the server reports this device's token is no longer valid. Notify the employee
    // once and point them at the re-enroll action; the tray tooltip keeps showing the warning.
    public void OnReenrollRequired()
    {
        if (_reenrollNotified) return;
        _reenrollNotified = true;
        try
        {
            _icon.BalloonTipTitle = "TeamPulse — action needed";
            _icon.BalloonTipText =
                "This computer needs to be re-enrolled to keep syncing. Right-click the TeamPulse icon " +
                "and choose “Re-enroll this computer…”. Ask HR / Administration for a fresh enrollment code.";
            _icon.ShowBalloonTip(10000);
        }
        catch { }
        Refresh();
    }

    // Wipe the dead credentials and relaunch into the enrollment dialog. Allowed regardless of the
    // work window: monitoring is already broken, so this is a repair, not a way to switch it off.
    private void ReEnroll()
    {
        var r = MessageBox.Show(
            "Re-enroll this computer with TeamPulse?\n\n" +
            "Monitoring has stopped syncing because this device’s registration is no longer valid " +
            "(it may have been re-issued by your administrator).\n\n" +
            "You’ll need a fresh enrollment code from HR / Administration. TeamPulse will restart and " +
            "ask for it.",
            "TeamPulse — re-enroll",
            MessageBoxButtons.OKCancel, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button1);
        if (r != DialogResult.OK) return;

        _rt.WipeCredentials();
        if (!AppRestart.Start())
        {
            MessageBox.Show(
                "Couldn’t restart automatically. Please close TeamPulse and start it again — " +
                "it will ask for the enrollment code.",
                "TeamPulse", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        _exit();
    }

    public void OnRevoked()
    {
        try
        {
            _icon.BalloonTipTitle = "TeamPulse";
            _icon.BalloonTipText = "Monitoring on this computer was turned off by your administrator.";
            _icon.ShowBalloonTip(5000);
        }
        catch { }
        _exit();
    }

    public void Dispose() { _timer.Dispose(); _icon.Visible = false; _icon.Dispose(); }
}
