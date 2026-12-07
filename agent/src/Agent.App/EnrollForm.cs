using System.Runtime.InteropServices;
using TeamPulse.Agent.Core.Contracts;
using TeamPulse.Agent.Core.Net;
using TeamPulse.Agent.Core.Platform;
using TeamPulse.Agent.Core.Secure;

namespace TeamPulse.Agent.App;

/// One-time enrollment: the admin generates a code in the web app (Devices page); the
/// employee enters it here with the TeamPulse address. We exchange it for a device token
/// (contract §3.1) and store it encrypted. Re-running on the same PC is idempotent.
internal sealed class EnrollForm : Form
{
    private readonly TextBox _url = new() { Text = "https://teampulse.medtec24.eu", Dock = DockStyle.Top };
    private readonly TextBox _code = new() { Dock = DockStyle.Top, CharacterCasing = CharacterCasing.Upper, PlaceholderText = "XXXX-XXXX-XXXX" };
    private readonly Label _status = new() { Dock = DockStyle.Top, ForeColor = Color.Firebrick, AutoSize = false, Height = 40 };
    private readonly Button _ok = new() { Text = "Enroll", Dock = DockStyle.Bottom, Height = 32 };

    public EnrollForm()
    {
        Text = "Enroll TeamPulse monitoring";
        Width = 440; Height = 300; StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; MinimizeBox = false;

        Controls.Add(_status);
        Controls.Add(_code);
        Controls.Add(new Label { Text = "Enrollment code (from your admin):", Dock = DockStyle.Top, Height = 20 });
        Controls.Add(_url);
        Controls.Add(new Label { Text = "TeamPulse address:", Dock = DockStyle.Top, Height = 20 });
        Controls.Add(new Label
        {
            Dock = DockStyle.Top, Height = 48,
            Text = "This installs transparent work monitoring. It is not hidden — a tray icon stays visible and you control a privacy pause.",
        });
        Controls.Add(_ok);
        _ok.Click += async (_, _) => await DoEnroll();
        AcceptButton = _ok;
    }

    private async Task DoEnroll()
    {
        _status.ForeColor = Color.Firebrick; _status.Text = "";
        var baseUrl = _url.Text.Trim(); var code = _code.Text.Trim();
        if (baseUrl.Length == 0 || code.Length == 0) { _status.Text = "Enter the address and the code."; return; }
        _ok.Enabled = false; _ok.Text = "Enrolling…";
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
            var fp = MachineFingerprint.Compute();
            var req = new EnrollRequest(code, new DeviceInfo(Environment.MachineName, RuntimeInformation.OSDescription, Program.Version, fp));
            var res = await ApiClient.EnrollAsync(http, baseUrl, req, CancellationToken.None);
            new SecureStore().Save(new SecureStore.State(baseUrl, res.DeviceId, res.EmployeeId, res.DeviceToken, fp));
            _status.ForeColor = Color.Green; _status.Text = "Enrolled. Monitoring will follow your organisation’s policy.";
            DialogResult = DialogResult.OK;
            Close();
        }
        catch (ApiException ex)
        {
            _status.Text = ex.Code == "invalid_payload" ? ex.Message : $"Enrollment failed: {ex.Message}";
        }
        catch (Exception ex)
        {
            _status.Text = $"Could not reach {baseUrl}: {ex.Message}";
        }
        finally { _ok.Enabled = true; _ok.Text = "Enroll"; }
    }
}
