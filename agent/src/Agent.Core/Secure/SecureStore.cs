using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace TeamPulse.Agent.Core.Secure;

/// The one long-lived secret (the device_token) plus enrollment identity, encrypted
/// at rest with DPAPI (machine scope) under %ProgramData%\TeamPulse. Only accounts on
/// this machine can read it, and it never leaves the device in clear text.
public sealed class SecureStore
{
    public sealed record State(string BaseUrl, string DeviceId, string EmployeeId, string DeviceToken, string MachineFingerprint);

    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("TeamPulse.Agent.v1");
    private readonly string _path;

    public SecureStore(string? dir = null)
    {
        dir ??= Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "TeamPulse");
        Directory.CreateDirectory(dir);
        _path = Path.Combine(dir, "agent.dat");
    }

    public bool Exists => File.Exists(_path);

    public State? Load()
    {
        if (!File.Exists(_path)) return null;
        try
        {
            var blob = File.ReadAllBytes(_path);
            var plain = ProtectedData.Unprotect(blob, Entropy, DataProtectionScope.LocalMachine);
            return JsonSerializer.Deserialize<State>(plain);
        }
        catch { return null; }
    }

    public void Save(State state)
    {
        var plain = JsonSerializer.SerializeToUtf8Bytes(state);
        var blob = ProtectedData.Protect(plain, Entropy, DataProtectionScope.LocalMachine);
        // Atomic replace so a crash never leaves a half-written token file.
        var tmp = _path + ".tmp";
        File.WriteAllBytes(tmp, blob);
        File.Move(tmp, _path, overwrite: true);
    }

    /// Called on device_revoked: wipe the token and identity.
    public void Wipe()
    {
        try { if (File.Exists(_path)) File.Delete(_path); } catch { /* best effort */ }
    }
}
