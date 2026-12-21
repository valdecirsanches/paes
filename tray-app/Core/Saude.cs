using System.Diagnostics;
using System.Text;
using System.Text.Json;

namespace AppBakery.Core;

public enum Nivel { Verde, Amarelo, Vermelho }

public sealed record EstadoEndereco(string Url, bool Ok, int Ms, string? Erro);

public sealed record EstadoAgente(bool Responde, string? Versao, bool ConectadoAoSistema, string? UrlDoSistema, string? Erro);

public sealed record Estado(DateTime Quando, IReadOnlyList<EstadoEndereco> Enderecos, string? Ativo, EstadoAgente Agente)
{
    public Nivel Nivel => Ativo is null ? Nivel.Vermelho : (Agente.Responde && Agente.ConectadoAoSistema ? Nivel.Verde : Nivel.Amarelo);

    /// <summary>Frase curta (cabe na dica do ícone): diz de que lado está a falha.</summary>
    public string Resumo
    {
        get
        {
            if (Ativo is null)
            {
                var motivos = string.Join("; ", Enderecos.Select(e => $"{e.Url}: {e.Erro ?? "sem resposta"}"));
                return $"Servidor não responde — {motivos}";
            }
            if (!Agente.Responde) return $"Servidor OK ({Ativo}). Agente de impressão parado ou inacessível.";
            if (!Agente.ConectadoAoSistema)
                return $"Servidor OK. Agente sem conexão com o sistema{(string.IsNullOrEmpty(Agente.Erro) ? "" : $" ({Agente.Erro})")}.";
            return $"Tudo OK — servidor {Ativo}; agente {Agente.Versao}.";
        }
    }
}

public static class Saude
{
    public static HttpClient NovoCliente(Config cfg) => new() { Timeout = TimeSpan.FromSeconds(cfg.TimeoutSeg) };

    /// <summary>Endereço responde? GET /api/health (HTTP 200; se vier {"ok":false,"motivo"...} conta como falha com o motivo).</summary>
    public static async Task<EstadoEndereco> VerificarEnderecoAsync(HttpClient http, string url, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        try
        {
            using var r = await http.GetAsync($"{url}/api/health", ct).ConfigureAwait(false);
            var corpo = await r.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            if (!r.IsSuccessStatusCode) return new(url, false, (int)sw.ElapsedMilliseconds, $"HTTP {(int)r.StatusCode}");
            try
            {
                using var doc = JsonDocument.Parse(corpo);
                if (doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("ok", out var ok) && ok.ValueKind == JsonValueKind.False)
                {
                    var motivo = doc.RootElement.TryGetProperty("motivo", out var m) ? m.GetString() : doc.RootElement.TryGetProperty("message", out var m2) ? m2.GetString() : null;
                    return new(url, false, (int)sw.ElapsedMilliseconds, $"servidor no ar, mas sem banco ({motivo ?? "motivo não informado"})");
                }
            }
            catch (JsonException) { /* resposta que não é JSON (ex.: página do proxy): HTTP 200 basta */ }
            return new(url, true, (int)sw.ElapsedMilliseconds, null);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return new(url, false, (int)sw.ElapsedMilliseconds, "tempo esgotado"); }
        catch (HttpRequestException e) { return new(url, false, (int)sw.ElapsedMilliseconds, Simplifica(e)); }
    }

    static string Simplifica(HttpRequestException e) => e.InnerException?.Message is { Length: > 0 } m ? m : e.Message;

    /// <summary>Agente local: /status (versão) e /api/sistema (conectado ao sistema?).</summary>
    public static async Task<EstadoAgente> VerificarAgenteAsync(HttpClient http, string agenteUrl, CancellationToken ct = default)
    {
        string? versao;
        try
        {
            using var r = await http.GetAsync($"{agenteUrl}/status", ct).ConfigureAwait(false);
            if (!r.IsSuccessStatusCode) return new(false, null, false, null, $"HTTP {(int)r.StatusCode}");
            using var doc = JsonDocument.Parse(await r.Content.ReadAsStringAsync(ct).ConfigureAwait(false));
            versao = doc.RootElement.TryGetProperty("versao", out var v) ? v.GetString() : null;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return new(false, null, false, null, "tempo esgotado"); }
        catch (Exception e) when (e is HttpRequestException or JsonException) { return new(false, null, false, null, e.Message); }

        try
        {
            using var r = await http.GetAsync($"{agenteUrl}/api/sistema", ct).ConfigureAwait(false);
            if (!r.IsSuccessStatusCode) return new(true, versao, false, null, $"HTTP {(int)r.StatusCode}");
            using var doc = JsonDocument.Parse(await r.Content.ReadAsStringAsync(ct).ConfigureAwait(false));
            var raiz = doc.RootElement;
            bool conectado = raiz.TryGetProperty("conectado", out var c) && c.ValueKind == JsonValueKind.True;
            string? url = raiz.TryGetProperty("url", out var u) ? u.GetString() : null;
            string? erro = raiz.TryGetProperty("ultimoErro", out var e) ? e.GetString() : null;
            return new(true, versao, conectado, url, erro);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return new(true, versao, false, null, "tempo esgotado"); }
        catch (Exception e) when (e is HttpRequestException or JsonException) { return new(true, versao, false, null, e.Message); }
    }

    /// <summary>Verifica tudo em paralelo. Ativo = primeiro endereço (na ordem da configuração) que respondeu.</summary>
    public static async Task<Estado> VerificarAsync(Config cfg, HttpClient http, CancellationToken ct = default)
    {
        var enderecos = await Task.WhenAll(cfg.Enderecos.Select(e => VerificarEnderecoAsync(http, e, ct))).ConfigureAwait(false);
        var agente = await VerificarAgenteAsync(http, cfg.AgenteUrl, ct).ConfigureAwait(false);
        return new Estado(DateTime.Now, enderecos, enderecos.FirstOrDefault(e => e.Ok)?.Url, agente);
    }

    /// <summary>Texto a gravar no agente (endereços separados por espaço) — mesmo formato do agente 1.9.0.</summary>
    public static string EnderecosParaAgente(Config cfg) => string.Join(' ', cfg.Enderecos);

    /// <summary>Grava os endereços no agente quando ele ainda usa outros (só com AjustarAgente). Devolve true se alterou.</summary>
    public static async Task<bool> AjustarAgenteAsync(Config cfg, HttpClient http, EstadoAgente ag, CancellationToken ct = default)
    {
        if (!cfg.AjustarAgente || !ag.Responde) return false;
        var desejado = EnderecosParaAgente(cfg);
        if (string.Equals((ag.UrlDoSistema ?? "").Trim(), desejado, StringComparison.OrdinalIgnoreCase)) return false;
        using var req = new HttpRequestMessage(HttpMethod.Post, $"{cfg.AgenteUrl}/api/sistema")
        { Content = new StringContent(JsonSerializer.Serialize(new { url = desejado }), Encoding.UTF8, "application/json") };
        req.Headers.Add("X-Agente", "paes");
        try { using var r = await http.SendAsync(req, ct).ConfigureAwait(false); return r.IsSuccessStatusCode; }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException) { return false; }
    }
}
