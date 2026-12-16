using System.Runtime.InteropServices;

namespace TeamPulse.Agent.Core.Platform;

/// Native calls the collectors need. Kept in one place, documented, so the capability
/// matrix in the README maps one-to-one to what is used here.
internal static partial class Win32
{
    // Foreground window / owning process (app activity).
    [LibraryImport("user32.dll")] internal static partial IntPtr GetForegroundWindow();
    [LibraryImport("user32.dll")] internal static partial uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

    // Idle detection.
    [StructLayout(LayoutKind.Sequential)] internal struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
    [LibraryImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)]
    internal static partial bool GetLastInputInfo(ref LASTINPUTINFO plii);

    // Screen metrics (primary monitor + whole virtual desktop spanning all monitors) for capture.
    [LibraryImport("user32.dll")] internal static partial int GetSystemMetrics(int nIndex);
    internal const int SM_CXSCREEN = 0, SM_CYSCREEN = 1;
    internal const int SM_XVIRTUALSCREEN = 76, SM_YVIRTUALSCREEN = 77,
                       SM_CXVIRTUALSCREEN = 78, SM_CYVIRTUALSCREEN = 79;

    // Low-level input hooks — used ONLY to increment counters (never content).
    internal const int WH_KEYBOARD_LL = 13, WH_MOUSE_LL = 14;
    internal delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    internal static extern IntPtr SetWindowsHookEx(int idHook, HookProc lpfn, IntPtr hMod, uint dwThreadId);
    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)] internal static extern bool UnhookWindowsHookEx(IntPtr hhk);
    [DllImport("user32.dll")] internal static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    internal static extern IntPtr GetModuleHandle(string? lpModuleName);

    // Message pump for the hook thread.
    [StructLayout(LayoutKind.Sequential)] internal struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public int ptX, ptY; }
    [DllImport("user32.dll")] internal static extern int GetMessage(out MSG msg, IntPtr hWnd, uint min, uint max);
    [DllImport("user32.dll")] internal static extern bool TranslateMessage(ref MSG msg);
    [DllImport("user32.dll")] internal static extern IntPtr DispatchMessage(ref MSG msg);
    [DllImport("user32.dll")] internal static extern void PostThreadMessage(uint idThread, uint msg, IntPtr w, IntPtr l);
    [LibraryImport("kernel32.dll")] internal static partial uint GetCurrentThreadId();
}
