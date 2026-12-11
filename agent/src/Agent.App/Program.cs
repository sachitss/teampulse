using Microsoft.Extensions.Logging;
using TeamPulse.Agent.Core.Runtime;
using TeamPulse.Agent.Core.Secure;

namespace TeamPulse.Agent.App;

internal static class Program
{
    public const string Version = "1.1.1";

    [STAThread]
    private static void Main(string[] args)
    {
        bool relaunch = args.Contains(AppRestart.RelaunchFlag);

        // One agent per interactive session: if another instance is already running (e.g. the
        // logon task started it and the user also double-clicked the exe), exit quietly.
        using var singleton = new Mutex(initiallyOwned: true, @"Local\TeamPulseAgentSingleton", out bool isFirst);
        if (!isFirst)
        {
            // A re-enroll relaunch races the exiting old instance for the mutex: wait briefly for
            // it to release rather than quitting, so re-enrollment actually continues.
            if (!relaunch) return;
            try { if (!singleton.WaitOne(TimeSpan.FromSeconds(15))) return; }
            catch (AbandonedMutexException) { /* old instance died holding it — we now own it */ }
        }

        ApplicationConfiguration.Initialize();

        using var lf = LoggerFactory.Create(b => b.AddSimpleConsole(o => o.SingleLine = true).SetMinimumLevel(LogLevel.Information));
        var log = lf.CreateLogger("Agent");

        // Keep monitoring alive through a transient fault (e.g. a storage write that momentarily
        // fails): log it and carry on rather than letting WinForms show the fatal unhandled-
        // exception dialog and tear down the tray. Must be set before the first window is created.
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) =>
            log.LogError(e.Exception, "Unhandled UI-thread exception (ignored to keep the agent running)");
        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
            log.LogError(e.ExceptionObject as Exception, "Unhandled exception");

        var store = new SecureStore();
        var state = store.Load();
        if (state is null)
        {
            using var enroll = new EnrollForm();
            if (enroll.ShowDialog() != DialogResult.OK) return;   // user cancelled enrollment
            state = store.Load();
            if (state is null) return;
        }

        // Now that this machine is enrolled, make monitoring persist across reboots: register
        // (or repair) the per-user logon auto-start task. Best-effort.
        AutoStart.Ensure();

        var http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd($"TeamPulseAgent/{Version}");

        var cts = new CancellationTokenSource();
        var runtime = new AgentRuntime(store, state, http, lf, Version);

        using var tray = new TrayIcon(runtime, exit: () => { cts.Cancel(); Application.Exit(); });
        runtime.Revoked += () => tray.OnRevoked();
        runtime.ReenrollRequired += () => tray.OnReenrollRequired();

        _ = runtime.RunAsync(cts.Token);
        Application.Run();        // tray message loop
        cts.Cancel();
    }
}
