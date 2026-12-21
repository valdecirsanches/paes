using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using AppBakery.Core;

namespace AppBakery.Tray;

/// <summary>Ícones da bandeja desenhados em código (verde, amarelo, vermelho).</summary>
static class Icones
{
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr h);

    static readonly Dictionary<Nivel, Icon> Cache = new();

    public static Icon Do(Nivel n)
    {
        if (Cache.TryGetValue(n, out var ic)) return ic;
        var cor = n switch { Nivel.Verde => Color.FromArgb(34, 160, 80), Nivel.Amarelo => Color.FromArgb(235, 170, 20), _ => Color.FromArgb(205, 45, 45) };
        return Cache[n] = Faz(cor);
    }

    static Icon Faz(Color cor)
    {
        using var bmp = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
            g.Clear(Color.Transparent);
            using var pincel = new SolidBrush(cor);
            g.FillEllipse(pincel, 2, 2, 28, 28);
            using var borda = new Pen(Color.FromArgb(230, 255, 255, 255), 2);
            g.DrawEllipse(borda, 2, 2, 28, 28);
            using var fonte = new Font("Segoe UI", 17, FontStyle.Bold, GraphicsUnit.Pixel);
            var tam = g.MeasureString("B", fonte);
            g.DrawString("B", fonte, Brushes.White, (32 - tam.Width) / 2f, (32 - tam.Height) / 2f);
        }
        var h = bmp.GetHicon();
        try { using var tmp = Icon.FromHandle(h); return (Icon)tmp.Clone(); }
        finally { DestroyIcon(h); }
    }
}
