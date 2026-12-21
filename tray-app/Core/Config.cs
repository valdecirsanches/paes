using System.Text.Json;

namespace AppBakery.Core;

/// <summary>Configuração do programa de bandeja (arquivo appbakery.json, editável à mão).</summary>
public sealed class Config
{
    /// <summary>Endereços do sistema, em ordem de preferência (rede local primeiro). Usa o primeiro que responder.</summary>
    public string[] Enderecos { get; set; } = { "http://192.168.10.50:5072" };
    /// <summary>Agente de impressão deste computador.</summary>
    public string AgenteUrl { get; set; } = "http://127.0.0.1:9101";
    /// <summary>Segundos entre as verificações.</summary>
    public int IntervaloSeg { get; set; } = 10;
    /// <summary>Segundos de espera por resposta em cada verificação.</summary>
    public int TimeoutSeg { get; set; } = 3;
    /// <summary>Se verdadeiro, grava os Enderecos no agente (agente 1.9.0 ou mais novo) para ele também usar a rede local.</summary>
    public bool AjustarAgente { get; set; } = false;
    /// <summary>Programa para iniciar o agente se ele estiver parado (opcional). Ex.: C:\\AgenteImpressao\\iniciar.bat</summary>
    public string? AgenteComando { get; set; }
    public string? AgenteArgumentos { get; set; }
    /// <summary>Zoom da janela do sistema (1.0 = 100%, 0.8 = 80%).</summary>
    public double Zoom { get; set; } = 1.0;

    static readonly JsonSerializerOptions Json = new()
    {
        PropertyNameCaseInsensitive = true, WriteIndented = true, ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    };

    public static string PastaPadrao() => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AppBakeryTray");

    /// <summary>Lê o arquivo; se não existir, cria um com os valores padrão. Arquivo inválido vira erro claro.</summary>
    public static Config Carregar(string caminho)
    {
        if (!File.Exists(caminho))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(caminho))!);
            var padrao = new Config();
            File.WriteAllText(caminho, JsonSerializer.Serialize(padrao, Json));
            return padrao;
        }
        try
        {
            var c = JsonSerializer.Deserialize<Config>(File.ReadAllText(caminho), Json) ?? new Config();
            return c.Normalizar();
        }
        catch (JsonException e) { throw new InvalidDataException($"O arquivo {caminho} não está em JSON válido: {e.Message}"); }
    }

    public Config Normalizar()
    {
        Enderecos = (Enderecos ?? Array.Empty<string>()).Select(e => (e ?? "").Trim().TrimEnd('/')).Where(e => e.Length > 0).Distinct().ToArray();
        if (Enderecos.Length == 0) Enderecos = new[] { "http://192.168.10.50:5072" };
        AgenteUrl = (AgenteUrl ?? "").Trim().TrimEnd('/');
        if (IntervaloSeg < 3) IntervaloSeg = 3;
        if (TimeoutSeg < 1) TimeoutSeg = 1;
        if (Zoom < 0.25 || Zoom > 5) Zoom = 1.0;
        return this;
    }
}
