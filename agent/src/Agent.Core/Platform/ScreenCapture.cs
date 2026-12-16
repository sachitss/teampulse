using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.Versioning;

namespace TeamPulse.Agent.Core.Platform;

/// Captures the whole virtual desktop (every connected monitor) and returns a resized JPEG.
/// Compression runs off the UI thread (callers invoke this on a worker). Never captures unless
/// a collector has already checked the policy gate.
[SupportedOSPlatform("windows")]
public static class ScreenCapture
{
    public sealed record Shot(byte[] Jpeg, int Width, int Height);

    public static Shot CaptureAllScreens(int maxLongEdge, int jpegQuality)
    {
        // Full virtual screen = the bounding box of every monitor. The origin can be negative
        // when a secondary display sits to the left of / above the primary.
        int vx = Win32.GetSystemMetrics(Win32.SM_XVIRTUALSCREEN);
        int vy = Win32.GetSystemMetrics(Win32.SM_YVIRTUALSCREEN);
        int w = Win32.GetSystemMetrics(Win32.SM_CXVIRTUALSCREEN);
        int h = Win32.GetSystemMetrics(Win32.SM_CYVIRTUALSCREEN);

        // The primary monitor's size drives the scale, so each monitor keeps the same pixel
        // density as a single-monitor shot — the combined frame just gets wider for extra screens.
        int pw = Win32.GetSystemMetrics(Win32.SM_CXSCREEN);
        int ph = Win32.GetSystemMetrics(Win32.SM_CYSCREEN);

        if (w <= 0 || h <= 0) { vx = 0; vy = 0; w = pw; h = ph; }      // virtual metrics unavailable
        if (w <= 0 || h <= 0) { vx = 0; vy = 0; w = 1920; h = 1080; } // last-resort fallback
        if (pw <= 0 || ph <= 0) { pw = w; ph = h; }

        using var full = new Bitmap(w, h, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(full))
            g.CopyFromScreen(vx, vy, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);

        // Keep a single monitor's long edge <= maxLongEdge and apply that same scale to the whole
        // virtual frame, so multi-monitor shots stay legible instead of shrinking to fit.
        double scale = Math.Min(1.0, (double)maxLongEdge / Math.Max(pw, ph));
        int tw = Math.Max(1, (int)Math.Round(w * scale)), th = Math.Max(1, (int)Math.Round(h * scale));
        using var resized = new Bitmap(tw, th, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(resized))
        {
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
            g.DrawImage(full, 0, 0, tw, th);
        }

        var enc = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
        using var p = new EncoderParameters(1);
        p.Param[0] = new EncoderParameter(Encoder.Quality, (long)Math.Clamp(jpegQuality, 1, 100));
        using var ms = new MemoryStream();
        resized.Save(ms, enc, p);
        return new Shot(ms.ToArray(), tw, th);
    }
}
