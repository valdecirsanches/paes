using System.Diagnostics;

namespace AppBakery.Core;

/// <summary>Verifica o servidor e o agente a cada IntervaloSeg e avisa quando o estado muda.</summary>
public sealed class Monitor : IDisposable
{
    readonly Config _cfg;
    readonly HttpClient _http;
    readonly CancellationTokenSource _parar = new();
    readonly SemaphoreSlim _uma = new(1, 1);
    DateTime _ultimoInicioAgente = DateTime.MinValue;
    Task? _laco;

    public Estado? Atual { get; private set; }
    /// <summary>Disparado a cada verificação concluída (em thread de fundo).</summary>
    public event Action<Estado>? Verificado;
    /// <summary>Disparado só quando o nível ou o endereço ativo muda.</summary>
    public event Action<Estado, Estado?>? Mudou;
    public event Action<string>? Log;

    public Monitor(Config cfg, HttpClient? http = null) { _cfg = cfg; _http = http ?? Saude.NovoCliente(cfg); }

    public void Iniciar() => _laco ??= Task.Run(LacoAsync);

    async Task LacoAsync()
    {
        while (!_parar.IsCancellationRequested)
        {
            try { await VerificarAgoraAsync().ConfigureAwait(false); } catch (Exception e) { Log?.Invoke($"Falha na verificação: {e.Message}"); }
            try { await Task.Delay(TimeSpan.FromSeconds(_cfg.IntervaloSeg), _parar.Token).ConfigureAwait(false); } catch (OperationCanceledException) { }
        }
    }

    public async Task<Estado> VerificarAgoraAsync()
    {
        await _uma.WaitAsync(_parar.Token).ConfigureAwait(false);
        try
        {
            var novo = await Saude.VerificarAsync(_cfg, _http, _parar.Token).ConfigureAwait(false);

            // agente parado: tenta iniciar (no máximo 1 vez por minuto)
            if (!novo.Agente.Responde && !string.IsNullOrWhiteSpace(_cfg.AgenteComando) && DateTime.Now - _ultimoInicioAgente > TimeSpan.FromSeconds(60))
            {
                _ultimoInicioAgente = DateTime.Now;
                try
                {
                    Process.Start(new ProcessStartInfo(_cfg.AgenteComando!, _cfg.AgenteArgumentos ?? "") { UseShellExecute = true, CreateNoWindow = true });
                    Log?.Invoke($"Agente parado: iniciando {_cfg.AgenteComando}");
                }
                catch (Exception e) { Log?.Invoke($"Não consegui iniciar o agente ({_cfg.AgenteComando}): {e.Message}"); }
            }
            if (await Saude.AjustarAgenteAsync(_cfg, _http, novo.Agente, _parar.Token).ConfigureAwait(false))
                Log?.Invoke($"Agente apontado para: {Saude.EnderecosParaAgente(_cfg)}");

            var antes = Atual; Atual = novo;
            Verificado?.Invoke(novo);
            if (antes is null || antes.Nivel != novo.Nivel || antes.Ativo != novo.Ativo) Mudou?.Invoke(novo, antes);
            return novo;
        }
        finally { _uma.Release(); }
    }

    public void Dispose() { _parar.Cancel(); try { _laco?.Wait(2000); } catch { /* encerrando */ } _http.Dispose(); _parar.Dispose(); }
}
