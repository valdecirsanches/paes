using AppBakery.Core;
using Microsoft.Win32;

namespace AppBakery.Tray;

/// <summary>Ícone na bandeja: estado do servidor e do agente, abre a janela do sistema.</summary>
sealed class TrayApp : ApplicationContext
{
    const string ChaveRun = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string NomeRun = "AppBakeryTray";

    readonly Config _cfg;
    readonly string _arquivoCfg;
    readonly AppBakery.Core.Monitor _monitor;
    readonly NotifyIcon _icone;
    readonly Control _ui = new();
    readonly ToolStripMenuItem _itStatus = new("Verificando…") { Enabled = false };
    readonly ToolStripMenuItem _itAuto = new("Iniciar com o Windows") { CheckOnClick = false };
    JanelaPrincipal? _janela;

    public TrayApp(Config cfg, string arquivoCfg, bool minimizado)
    {
        _cfg = cfg; _arquivoCfg = arquivoCfg; _ui.CreateControl();
        _monitor = new AppBakery.Core.Monitor(cfg);

        var menu = new ContextMenuStrip();
        var abrir = new ToolStripMenuItem("Abrir AppBakery") { Font = new Font(SystemFonts.MenuFont!, FontStyle.Bold) };
        abrir.Click += (_, _) => AbrirJanela();
        menu.Items.Add(abrir);
        menu.Items.Add(_itStatus);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Verificar agora", null, async (_, _) => { try { await _monitor.VerificarAgoraAsync(); } catch { } });
        menu.Items.Add("Página do agente de impressão", null, (_, _) => Abre(_cfg.AgenteUrl));
        menu.Items.Add("Abrir no navegador", null, (_, _) => Abre(_monitor.Atual?.Ativo ?? _cfg.Enderecos[0]));
        menu.Items.Add("Abrir pasta da configuração", null, (_, _) => Abre(Path.GetDirectoryName(_arquivoCfg)!));
        _itAuto.Click += (_, _) => AlternaAutoInicio();
        menu.Items.Add(_itAuto);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Sair", null, (_, _) => Sair());
        menu.Opening += (_, _) => _itAuto.Checked = AutoInicioLigado();

        _icone = new NotifyIcon { Icon = Icones.Do(Nivel.Amarelo), Text = "AppBakery — verificando…", ContextMenuStrip = menu, Visible = true };
        _icone.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) AbrirJanela(); };

        _monitor.Verificado += e => Ui(() => Atualiza(e));
        _monitor.Mudou += (novo, antes) => Ui(() => Avisa(novo, antes));
        _monitor.Log += m => System.Diagnostics.Debug.WriteLine($"[AppBakeryTray] {m}");
        _monitor.Iniciar();

        if (!minimizado) AbrirJanela();
    }

    void Ui(Action a) { try { if (!_ui.IsDisposed) _ui.BeginInvoke(a); } catch (InvalidOperationException) { /* encerrando */ } }

    void Atualiza(Estado e)
    {
        _icone.Icon = Icones.Do(e.Nivel);
        var texto = $"AppBakery — {e.Resumo}";
        _icone.Text = texto.Length > 120 ? texto[..117] + "…" : texto; // limite do Windows: 127 caracteres
        _itStatus.Text = e.Resumo.Length > 90 ? e.Resumo[..87] + "…" : e.Resumo;
        _itStatus.ToolTipText = e.Resumo;
    }

    void Avisa(Estado novo, Estado? antes)
    {
        if (antes is null) return; // a primeira verificação não incomoda
        if (novo.Nivel == Nivel.Vermelho) _icone.ShowBalloonTip(6000, "AppBakery — sem conexão", novo.Resumo, ToolTipIcon.Error);
        else if (antes.Nivel == Nivel.Vermelho) _icone.ShowBalloonTip(4000, "AppBakery", "Conexão com o servidor restabelecida.", ToolTipIcon.Info);
        else if (novo.Nivel == Nivel.Amarelo && antes.Nivel == Nivel.Verde) _icone.ShowBalloonTip(6000, "AppBakery — atenção", novo.Resumo, ToolTipIcon.Warning);
    }

    void AbrirJanela()
    {
        if (_janela is null || _janela.IsDisposed) _janela = new JanelaPrincipal(_cfg, _monitor);
        if (!_janela.Visible) _janela.Show();
        if (_janela.WindowState == FormWindowState.Minimized) _janela.WindowState = FormWindowState.Normal;
        _janela.Activate();
    }

    static void Abre(string alvo)
    {
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(alvo) { UseShellExecute = true }); }
        catch (Exception e) { MessageBox.Show($"Não consegui abrir {alvo}: {e.Message}", "AppBakery", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
    }

    static bool AutoInicioLigado()
    {
        using var k = Registry.CurrentUser.OpenSubKey(ChaveRun);
        return k?.GetValue(NomeRun) is string;
    }

    void AlternaAutoInicio()
    {
        using var k = Registry.CurrentUser.CreateSubKey(ChaveRun);
        if (AutoInicioLigado()) k.DeleteValue(NomeRun, false);
        else k.SetValue(NomeRun, $"\"{Environment.ProcessPath}\" --minimizado");
    }

    void Sair()
    {
        _icone.Visible = false; _icone.Dispose();
        _janela?.FecharDeVerdade();
        _monitor.Dispose();
        ExitThread();
    }
}
