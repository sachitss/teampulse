using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.Versioning;

namespace TeamPulse.Agent.Core.Platform;

/// Captures the primary screen and returns a resized JPEG. Compression runs off the UI
/// thread (callers invoke this on a worker). Never captures unless a collector has already
/// checked the policy gate.
[SupportedOSPlatform("windows")]
public static class ScreenCapture
{
    public sealed record Shot(byte[] Jpeg, int Width, int Height);

    public static Shot CapturePrimary(int maxLongEdge, int jpegQuality)
    {
        int w = Win32.GetSystemMetrics(Win32.SM_CXSCREEN);
        int h = Win32.GetSystemMetrics(Win32.SM_CYSCREEN);
        if (w <= 0 || h <= 0) { w = 1920; h = 1080; }

        using var full = new Bitmap(w, h, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(full))
            g.CopyFromScreen(0, 0, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);

        // Resize so the long edge <= maxLongEdge (keep aspect).
        double scale = Math.Min(1.0, (double)maxLongEdge / Math.Max(w, h));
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
