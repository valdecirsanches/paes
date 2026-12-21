using System.Net;
using System.Text;
using AppBakery.Core;

// Versão de console do monitor (Ubuntu e Windows): mostra o mesmo estado que o ícone da bandeja.
//   appbakery-status                 acompanha, uma linha a cada verificação
//   appbakery-status --uma-vez       verifica uma vez e sai (código 0 verde, 1 amarelo, 2 vermelho)
//   appbakery-status --config x.json usa outro arquivo de configuração
//   appbakery-status --teste         autoteste com servidores de mentira (não precisa de rede)
var args2 = args.ToList();
if (args2.Contains("--teste")) return await AutoTeste.RodaAsync();

string caminho = Path.Combine(Config.PastaPadrao(), "appbakery.json");
int i = args2.IndexOf("--config"); if (i >= 0 && i + 1 < args2.Count) caminho = args2[i + 1];
Config cfg;
try { cfg = Config.Carregar(caminho); } catch (InvalidDataException e) { Console.Error.WriteLine(e.Message); return 3; }
Console.WriteLine($"Configuração: {caminho}");

if (args2.Contains("--uma-vez"))
{
    using var http = Saude.NovoCliente(cfg);
    var e = await Saude.VerificarAsync(cfg, http);
    Console.WriteLine($"[{e.Nivel}] {e.Resumo}");
    return e.Nivel switch { Nivel.Verde => 0, Nivel.Amarelo => 1, _ => 2 };
}

using var mon = new AppBakery.Core.Monitor(cfg);
mon.Log += m => Console.WriteLine($"  · {m}");
mon.Verificado += e => Console.WriteLine($"{e.Quando:HH:mm:ss} [{e.Nivel}] {e.Resumo}");
mon.Iniciar();
await Task.Delay(Timeout.Infinite);
return 0;

static class AutoTeste
{
    static int falhas;
    static void Confere(bool ok, string nome) { Console.WriteLine($"{(ok ? "OK    " : "FALHOU")} {nome}"); if (!ok) falhas++; }

    // servidor de mentira: rota -> (status, corpo)
    sealed class Falso : IDisposable
    {
        readonly HttpListener _l = new(); readonly Dictionary<string, (int, string)> _rotas; public string Url { get; }
        public List<string> Posts { get; } = new();
        public Falso(Dictionary<string, (int, string)> rotas)
        {
            _rotas = rotas;
            var tcp = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0); tcp.Start(); int porta = ((IPEndPoint)tcp.LocalEndpoint).Port; tcp.Stop();
            Url = $"http://127.0.0.1:{porta}"; _l.Prefixes.Add(Url + "/"); _l.Start();
            _ = Task.Run(async () => { while (_l.IsListening) { try { Atende(await _l.GetContextAsync()); } catch { break; } } });
        }
        void Atende(HttpListenerContext c)
        {
            if (c.Request.HttpMethod == "POST") { using var rd = new StreamReader(c.Request.InputStream); Posts.Add($"{c.Request.Url!.AbsolutePath} {rd.ReadToEnd()} X-Agente={c.Request.Headers["X-Agente"]}"); }
            var (st, corpo) = _rotas.TryGetValue(c.Request.Url!.AbsolutePath, out var r) ? r : (404, "{}");
            var b = Encoding.UTF8.GetBytes(corpo); c.Response.StatusCode = st; c.Response.ContentType = "application/json"; c.Response.OutputStream.Write(b); c.Response.Close();
        }
        public void Dispose() => _l.Close();
    }

    public static async Task<int> RodaAsync()
    {
        using var sistemaOk = new Falso(new() { ["/api/health"] = (200, "{\"ok\":true}") });
        using var sistemaSemBanco = new Falso(new() { ["/api/health"] = (200, "{\"ok\":false,\"motivo\":\"ECONNREFUSED\"}") });
        using var agenteOk = new Falso(new() { ["/status"] = (200, "{\"ok\":true,\"versao\":\"1.9.0\"}"), ["/api/sistema"] = (200, "{\"url\":\"https://paes.x-star.com.br\",\"conectado\":true}") });
        using var agenteDesconectado = new Falso(new() { ["/status"] = (200, "{\"versao\":\"1.9.0\"}"), ["/api/sistema"] = (200, "{\"url\":\"x\",\"conectado\":false,\"ultimoErro\":\"Sem conexão com o sistema (ENOTFOUND).\"}") });
        const string morto = "http://127.0.0.1:9"; // porta fechada: recusa na hora

        var cfg = new Config { Enderecos = new[] { morto, sistemaOk.Url }, AgenteUrl = agenteOk.Url, TimeoutSeg = 2 }.Normalizar();
        using var http = Saude.NovoCliente(cfg);

        var e = await Saude.VerificarAsync(cfg, http);
        Confere(e.Ativo == sistemaOk.Url, "usa o primeiro endereço que responde (o 1º está morto)");
        Confere(e.Nivel == Nivel.Verde && e.Resumo.StartsWith("Tudo OK"), "servidor e agente ok = verde");

        cfg.AgenteUrl = agenteDesconectado.Url; e = await Saude.VerificarAsync(cfg, http);
        Confere(e.Nivel == Nivel.Amarelo && e.Resumo.Contains("ENOTFOUND"), "agente sem conexão com o sistema = amarelo, com o motivo");

        cfg.AgenteUrl = morto; e = await Saude.VerificarAsync(cfg, http);
        Confere(e.Nivel == Nivel.Amarelo && e.Resumo.Contains("Agente de impressão parado"), "agente parado = amarelo");

        cfg.Enderecos = new[] { morto }; e = await Saude.VerificarAsync(cfg, http);
        Confere(e.Nivel == Nivel.Vermelho && e.Ativo is null && e.Resumo.Contains(morto), "nenhum endereço responde = vermelho, com os motivos");

        cfg.Enderecos = new[] { sistemaSemBanco.Url }; e = await Saude.VerificarAsync(cfg, http);
        Confere(e.Nivel == Nivel.Vermelho && e.Resumo.Contains("sem banco") && e.Resumo.Contains("ECONNREFUSED"), "servidor no ar sem banco = vermelho, com o motivo do banco");

        // ajuste do agente: grava os endereços (com X-Agente) só quando AjustarAgente e quando diferem
        cfg.Enderecos = new[] { "http://192.168.10.50:5072", "https://paes.x-star.com.br" }; cfg.AgenteUrl = agenteOk.Url; cfg.AjustarAgente = false;
        var ag = await Saude.VerificarAgenteAsync(http, cfg.AgenteUrl);
        Confere(!await Saude.AjustarAgenteAsync(cfg, http, ag) && agenteOk.Posts.Count == 0, "AjustarAgente desligado não mexe no agente");
        cfg.AjustarAgente = true;
        Confere(await Saude.AjustarAgenteAsync(cfg, http, ag) && agenteOk.Posts.Count == 1
            && agenteOk.Posts[0].Contains("http://192.168.10.50:5072 https://paes.x-star.com.br") && agenteOk.Posts[0].Contains("X-Agente=paes"), "AjustarAgente grava os endereços no agente");
        Confere(!await Saude.AjustarAgenteAsync(cfg, http, ag with { UrlDoSistema = Saude.EnderecosParaAgente(cfg) }), "não regrava se o agente já usa os mesmos endereços");

        // monitor: avisa só quando o nível muda
        cfg.Enderecos = new[] { sistemaOk.Url }; cfg.AgenteUrl = agenteOk.Url; cfg.AjustarAgente = false; cfg.IntervaloSeg = 3;
        using var mon = new AppBakery.Core.Monitor(cfg); int mudancas = 0, verificacoes = 0;
        mon.Mudou += (_, _) => mudancas++; mon.Verificado += _ => verificacoes++;
        await mon.VerificarAgoraAsync(); await mon.VerificarAgoraAsync(); await mon.VerificarAgoraAsync();
        Confere(verificacoes == 3 && mudancas == 1, "monitor: 3 verificações, 1 aviso de mudança (a primeira)");

        // configuração
        var arq = Path.Combine(Path.GetTempPath(), $"appbakery-{Guid.NewGuid():N}.json");
        var c1 = Config.Carregar(arq); Confere(File.Exists(arq) && c1.Enderecos.Length == 1, "cria o arquivo de configuração padrão");
        File.WriteAllText(arq, "{ // comentário\n \"enderecos\": [\" http://a:1/ \", \"http://a:1\", \"\"], \"intervaloSeg\": 1, \"zoom\": 9 }");
        var c2 = Config.Carregar(arq); Confere(c2.Enderecos.SequenceEqual(new[] { "http://a:1" }) && c2.IntervaloSeg == 3 && c2.Zoom == 1.0, "normaliza endereços repetidos, intervalo mínimo e zoom inválido");
        File.WriteAllText(arq, "{ quebrado"); Confere(Throws(() => Config.Carregar(arq)), "JSON inválido dá erro claro");
        File.Delete(arq);

        Console.WriteLine(falhas == 0 ? "\nTodos os testes passaram." : $"\n{falhas} teste(s) falharam.");
        return falhas == 0 ? 0 : 1;
    }
    static bool Throws(Action a) { try { a(); return false; } catch (InvalidDataException) { return true; } }
}
