using AppBakery.Core;

namespace AppBakery.Tray;

static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        using var mutex = new Mutex(true, @"Local\AppBakeryTray", out bool primeira);
        if (!primeira) return; // já está rodando: o ícone da bandeja é o mesmo

        ApplicationConfiguration.Initialize();
        var caminho = Path.Combine(Config.PastaPadrao(), "appbakery.json");
        Config cfg;
        try { cfg = Config.Carregar(caminho); }
        catch (Exception e)
        {
            MessageBox.Show(e.Message, "AppBakery", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }
        bool minimizado = args.Any(a => string.Equals(a, "--minimizado", StringComparison.OrdinalIgnoreCase));
        Application.Run(new TrayApp(cfg, caminho, minimizado));
    }
}
