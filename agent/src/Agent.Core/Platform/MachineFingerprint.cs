using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32;

namespace TeamPulse.Agent.Core.Platform;

/// A stable, non-reversible machine id (contract §3.1). Derived from the Windows
/// MachineGuid plus the hostname, hashed — so enrollment is idempotent on the same
/// PC, and the raw identifiers never leave the device.
public static class MachineFingerprint
{
    public static string Compute()
    {
        string guid = "";
        try
        {
            using var key = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64)
                .OpenSubKey(@"SOFTWARE\Microsoft\Cryptography");
            guid = key?.GetValue("MachineGuid")?.ToString() ?? "";
        }
        catch { /* fall back to hostname alone */ }
        var material = $"{guid}|{Environment.MachineName}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(material));
        return "sha256:" + Convert.ToHexString(hash).ToLowerInvariant();
    }
}
