using System.Net;
using AppBakery.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AppBakery.Tray;

/// <summary>Janela do sistema (WebView2) no primeiro endereço que responde; mostra "sem conexão" com tentar de novo.</summary>
sealed class JanelaPrincipal : Form
{
    readonly Config _cfg;
    readonly AppBakery.Core.Monitor _monitor;
    readonly WebView2 _wv = new() { Dock = DockStyle.Fill };
    string? _base;            // endereço aberto agora
    bool _offline;            // mostrando a página de "sem conexão"
    int _falhas;              // verificações seguidas em que o endereço aberto não respondeu
    bool _forcarFechar;
    bool _pronto;

    public JanelaPrincipal(Config cfg, AppBakery.Core.Monitor monitor)
    {
        _cfg = cfg; _monitor = monitor;
        Text = "AppBakery"; Icon = Icones.Do(Nivel.Verde);
        StartPosition = FormStartPosition.CenterScreen; Size = new Size(1280, 800); WindowState = FormWindowState.Maximized;
        Controls.Add(_wv);
        Load += async (_, _) => await IniciaAsync();
        _monitor.Verificado += AoVerificar;
    }

    public void FecharDeVerdade() { _forcarFechar = true; Close(); }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!_forcarFechar && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); return; } // fecha para a bandeja
        _monitor.Verificado -= AoVerificar;
        base.OnFormClosing(e);
    }

    async Task IniciaAsync()
    {
        try
        {
            var pasta = Path.Combine(Config.PastaPadrao(), "webview");
            var env = await CoreWebView2Environment.CreateAsync(null, pasta);
            await _wv.EnsureCoreWebView2Async(env);
        }
        catch (Exception e) when (e is WebView2RuntimeNotFoundException || e is System.Runtime.InteropServices.COMException || e is InvalidOperationException)
        {
            var r = MessageBox.Show(
                "O componente WebView2 da Microsoft não foi encontrado neste computador.\n\nÉ gratuito e já vem no Windows 11 e no Edge atualizado. Abrir a página de download?\n\n(" + e.Message + ")",
                "AppBakery", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
            if (r == DialogResult.Yes) System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("https://go.microsoft.com/fwlink/p/?LinkId=2124703") { UseShellExecute = true });
            return;
        }
        _wv.ZoomFactor = _cfg.Zoom;
        _wv.CoreWebView2.NavigationCompleted += (_, a) =>
        {
            if (!a.IsSuccess && a.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled && !_offline)
                MostraOffline($"Não foi possível carregar {_base} ({a.WebErrorStatus}).");
        };
        _wv.CoreWebView2.WebMessageReceived += async (_, a) =>
        {
            if (a.TryGetWebMessageAsString() != "tentar") return;
            await _monitor.VerificarAgoraAsync();
            await NavegaAsync();
        };
        _pronto = true;
        await NavegaAsync();
    }

    async Task NavegaAsync()
    {
        if (!_pronto) return;
        var estado = _monitor.Atual ?? await _monitor.VerificarAgoraAsync();
        if (estado.Ativo is null) { MostraOffline(estado.Resumo, estado); return; }
        _offline = false; _falhas = 0; _base = estado.Ativo;
        Text = $"AppBakery — {_base}";
        _wv.CoreWebView2.Navigate(_base);
    }

    void AoVerificar(Estado e)
    {
        if (IsDisposed || !IsHandleCreated) return;
        try { BeginInvoke(new Action(() => Reavalia(e))); } catch (InvalidOperationException) { /* fechando */ }
    }

    void Reavalia(Estado e)
    {
        if (!_pronto) return;
        if (_offline) { if (e.Ativo is not null) _ = NavegaAsync(); return; }
        var atual = e.Enderecos.FirstOrDefault(x => x.Url == _base);
        if (atual is { Ok: false }) _falhas++; else _falhas = 0;
        // o endereço aberto caiu e outro responde: troca depois de 2 verificações seguidas (evita oscilação)
        if (_falhas >= 2 && e.Ativo is not null && e.Ativo != _base) _ = NavegaAsync();
        else if (_falhas >= 2 && e.Ativo is null) MostraOffline(e.Resumo, e);
    }

    void MostraOffline(string motivo, Estado? e = null)
    {
        _offline = true; Text = "AppBakery — sem conexão";
        var linhas = string.Concat((e?.Enderecos ?? Array.Empty<EstadoEndereco>()).Select(x =>
            $"<li><code>{WebUtility.HtmlEncode(x.Url)}</code> — {WebUtility.HtmlEncode(x.Erro ?? "ok")}</li>"));
        var html = $@"<!doctype html><meta charset=utf-8><body style=""font-family:Segoe UI,sans-serif;background:#f3f6fb;color:#1c2b44;display:flex;justify-content:center;padding-top:12vh"">
<div style=""max-width:640px""><h1 style=""margin:0 0 8px"">Sem conexão com o sistema</h1>
<p>{WebUtility.HtmlEncode(motivo)}</p><ul>{linhas}</ul>
<p>O programa tenta de novo sozinho a cada {_cfg.IntervaloSeg} segundos e abre o sistema assim que o servidor responder.</p>
<button onclick=""window.chrome.webview.postMessage('tentar')"" style=""font-size:16px;padding:10px 22px;border:0;border-radius:6px;background:#1664b8;color:#fff;cursor:pointer"">Tentar agora</button></div></body>";
        _wv.CoreWebView2.NavigateToString(html);
    }
}
