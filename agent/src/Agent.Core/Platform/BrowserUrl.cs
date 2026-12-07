using System.Diagnostics;
using System.Runtime.Versioning;
using System.Windows.Automation;

namespace TeamPulse.Agent.Core.Platform;

/// Reads the *domain only* of the foreground browser's active tab via UI Automation.
/// Never the full URL, path or query — Lite policy forbids it, and we never even build one.
/// Localisation-safe: we don't match the address bar by its (translated) name; we read the
/// value of edit controls and keep the first that parses to a real host.
[SupportedOSPlatform("windows")]
public static class BrowserUrl
{
    public enum Probe { NotBrowser, Ok, NoUrl, Error }

    // Chromium family + Firefox. Image names are lowercased before comparison.
    private static readonly HashSet<string> Browsers = new(StringComparer.OrdinalIgnoreCase)
    {
        "chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe",
        "opera_gx.exe", "vivaldi.exe", "chromium.exe", "arc.exe",
    };

    public static (Probe status, string? domain) ForegroundDomain()
    {
        IntPtr hwnd = Win32.GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return (Probe.NotBrowser, null);
        Win32.GetWindowThreadProcessId(hwnd, out uint pid);
        if (pid == 0) return (Probe.NotBrowser, null);

        try
        {
            using var p = Process.GetProcessById((int)pid);
            if (!Browsers.Contains(p.ProcessName + ".exe")) return (Probe.NotBrowser, null);
        }
        catch { return (Probe.NotBrowser, null); }

        try
        {
            var root = AutomationElement.FromHandle(hwnd);
            if (root is null) return (Probe.Error, null);

            var edits = root.FindAll(TreeScope.Descendants,
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit));

            // Few edits exist in a browser chrome; scan in tree order (omnibox comes first).
            int scanned = 0;
            foreach (AutomationElement e in edits)
            {
                if (++scanned > 12) break;           // bound the cross-process walk
                string? value = ReadValue(e);
                var host = ExtractHost(value);
                if (host is not null) return (Probe.Ok, host);
            }
            // A browser is focused but it's on a new tab, settings, a local page, or the
            // address bar held a search term — nothing to record, but the feature works.
            return (Probe.NoUrl, null);
        }
        catch
        {
            return (Probe.Error, null);
        }
    }

    private static string? ReadValue(AutomationElement e)
    {
        try
        {
            if (e.TryGetCurrentPattern(ValuePattern.Pattern, out var patt))
                return ((ValuePattern)patt).Current.Value;
        }
        catch { /* element went away or pattern unavailable */ }
        return null;
    }

    /// Turn whatever the address bar shows into a bare host, or null if it isn't a web address.
    internal static string? ExtractHost(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        raw = raw.Trim();
        if (raw.Contains(' ')) return null;                       // a search term, not a URL
        if (raw.StartsWith("about:", StringComparison.OrdinalIgnoreCase)) return null;
        if (raw.StartsWith("file:", StringComparison.OrdinalIgnoreCase)) return null;

        string candidate = raw.Contains("://") ? raw : "https://" + raw;
        if (!Uri.TryCreate(candidate, UriKind.Absolute, out var uri)) return null;

        string host = uri.Host.ToLowerInvariant();
        if (host.StartsWith("www.")) host = host[4..];
        if (host.Length == 0 || host.Length > 253) return null;
        if (!host.Contains('.')) return null;                     // localhost, newtab, intranet host
        foreach (char c in host)
            if (!(char.IsAsciiLetterOrDigit(c) || c == '.' || c == '-')) return null;   // matches server's domain rule
        return host;
    }
}
