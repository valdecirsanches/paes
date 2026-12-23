import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const PS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];

/** Rede: envia os bytes para host:porta (JetDirect/9100). */
export function enviaRede({ host, porta }, bytes, { timeoutMs = 8000 } = {}) {
  return new Promise((ok, falha) => {
    const s = net.connect({ host, port: porta });
    let t = setTimeout(() => { s.destroy(); falha(new Error(`Sem resposta de ${host}:${porta}.`)); }, timeoutMs); // só para CONECTAR
    s.on('error', (e) => { clearTimeout(t); falha(new Error(`Falha na impressora de rede ${host}:${porta}: ${e.code ?? e.message}`)); });
    // depois de conectado a impressora recebe no ritmo em que imprime: prazo longo para enviar tudo (antes: 8 s no total, cortava lotes grandes)
    s.on('connect', () => { clearTimeout(t); t = setTimeout(() => { s.destroy(); falha(new Error(`A impressora ${host}:${porta} parou de receber os dados.`)); }, 300_000); s.end(Buffer.from(bytes), () => { clearTimeout(t); ok(); }); });
  });
}

// ---- Windows (PowerShell). Os parâmetros vão como argumentos, nunca concatenados no script. ----
export const PS_RAW = String.raw`param([string]$Impressora,[string]$Arquivo)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class RawPrn {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)] public class DOCINFOA { [MarshalAs(UnmanagedType.LPStr)] public string pDocName; [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPStr)] public string pDataType; }
  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true)] public static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true, ExactSpelling=true)] public static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true)] public static extern bool StartDocPrinter(IntPtr h, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);
  [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true, ExactSpelling=true)] public static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true, ExactSpelling=true)] public static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true, ExactSpelling=true)] public static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true, ExactSpelling=true)] public static extern bool WritePrinter(IntPtr h, IntPtr b, Int32 c, out Int32 w);
  public static void Send(string printer, byte[] bytes) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("Impressora não encontrada: " + printer);
    DOCINFOA di = new DOCINFOA(); di.pDocName = "Sistema Paes"; di.pDataType = "RAW";
    try {
      if (!StartDocPrinter(h, 1, di)) throw new Exception("StartDocPrinter falhou");
      if (!StartPagePrinter(h)) throw new Exception("StartPagePrinter falhou");
      IntPtr p = Marshal.AllocCoTaskMem(bytes.Length); Marshal.Copy(bytes, 0, p, bytes.Length);
      int w; bool ok = WritePrinter(h, p, bytes.Length, out w); Marshal.FreeCoTaskMem(p);
      EndPagePrinter(h); EndDocPrinter(h);
      if (!ok || w != bytes.Length) throw new Exception("WritePrinter falhou");
    } finally { ClosePrinter(h); }
  }
}
"@
[RawPrn]::Send($Impressora,[System.IO.File]::ReadAllBytes($Arquivo))
`;

export const PS_PNG = String.raw`param([string]$Impressora,[string]$Pasta,[double]$LarguraMm,[double]$AlturaMm,[int]$Copias=1)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
# Um trabalho só, uma página (= uma etiqueta) por PNG da pasta, em ordem: a Brother QL corta a cada página e não repete a margem de início de trabalho.
$imgs=@(Get-ChildItem -LiteralPath $Pasta -Filter *.png | Sort-Object Name | ForEach-Object { [System.Drawing.Image]::FromFile($_.FullName) })
try {
  $pd=New-Object System.Drawing.Printing.PrintDocument
  $pd.PrinterSettings.PrinterName=$Impressora
  if(-not $pd.PrinterSettings.IsValid){ throw "Impressora não encontrada: $Impressora" }
  $pd.PrinterSettings.Copies=[int16]$Copias
  # sem a janela "Preparando trabalho de impressão..." do .NET (ela aparecia na tela do terminal, ficava aberta em página A4 grande e ainda atrasava o envio)
  $pd.PrintController=New-Object System.Drawing.Printing.StandardPrintController
  $w=[int][math]::Round($LarguraMm/25.4*100); $h=[int][math]::Round($AlturaMm/25.4*100)
  # prefere um papel que o driver já tenha com este tamanho (ex.: "62mm x 45mm" da Brother); senão cria um personalizado
  $papel=$null
  foreach($p in $pd.PrinterSettings.PaperSizes){ if([math]::Abs($p.Width-$w) -le 3 -and [math]::Abs($p.Height-$h) -le 3){ $papel=$p; break } }
  # rolo contínuo (Brother QL): o driver tem um papel só pela largura (ex.: "62mm"); usa-o com o comprimento da etiqueta.
  # Sem isso o Windows cai no papel padrão do driver (29mm x 90mm) e a impressora acusa "o rolo não corresponde ao selecionado".
  if(-not $papel){
    $lw=[int][math]::Round($LarguraMm)
    foreach($p in $pd.PrinterSettings.PaperSizes){
      if([math]::Abs($p.Width-$w) -le 4 -and ($p.PaperName -match ('(?i)^\s*'+$lw+'\s*mm\s*$') -or $p.PaperName -match '(?i)continu|cont[ií]nu|endless')){
        $papel=New-Object System.Drawing.Printing.PaperSize($p.PaperName,$p.Width,$h); $papel.RawKind=$p.RawKind; break
      }
    }
  }
  if(-not $papel){ $papel=New-Object System.Drawing.Printing.PaperSize('Etiqueta',$w,$h) }
  $pd.DefaultPageSettings.PaperSize=$papel
  # orientação RETRATO sempre: o driver da Brother vinha em paisagem e girava/deslocava a página (a etiqueta saía cortada e deslocada)
  $pd.DefaultPageSettings.Landscape=$false
  $pd.DefaultPageSettings.Margins=New-Object System.Drawing.Printing.Margins(0,0,0,0)
  $pd.OriginAtMargins=$false
  $script:i=0
  $pd.add_PrintPage({ param($s,$e) $e.Graphics.PageUnit=[System.Drawing.GraphicsUnit]::Display; $e.Graphics.InterpolationMode='HighQualityBicubic'; $x=0; $y=0; $dw=$w; $dh=$h
    # página inteira (DANFE em A4): a impressora tem margem física e o Windows não imprime nela; desenhar o tamanho cheio cortava o rodapé. Encaixa a imagem na área imprimível.
    if($LarguraMm -ge 150){ $vb=$e.Graphics.VisibleClipBounds; $k=[math]::Min([math]::Min($vb.Width/$w,$vb.Height/$h),1.0); $dw=$w*$k; $dh=$h*$k; $x=$vb.X+($vb.Width-$dw)/2; $y=$vb.Y }
    $e.Graphics.DrawImage($imgs[$script:i],[single]$x,[single]$y,[single]$dw,[single]$dh); $script:i++; $e.HasMorePages=($script:i -lt $imgs.Count) })
  # remove da fila trabalhos NOSSOS que ficaram travados antes (ex.: rolo diferente do papel) para não bloquear esta impressão
  $pref='PaesEtiqueta-'
  try { Get-PrintJob -PrinterName $Impressora -ErrorAction Stop | Where-Object { $_.DocumentName -like ($pref+'*') -and [string]$_.JobStatus -match 'Error|Offline|Paper|UserIntervention|Blocked' } | Remove-PrintJob -ErrorAction SilentlyContinue } catch {}
  $nome=$pref+[guid]::NewGuid().ToString('N').Substring(0,8)
  $pd.DocumentName=$nome
  $pd.Print()
  # acompanha o trabalho na fila: se a impressora o recusar (rolo diferente do configurado, sem papel, tampa aberta...) ou não concluir, remove-o e avisa em vez de deixar travado em silêncio
  $limite=(Get-Date).AddSeconds(30+20*$imgs.Count); $falha=$null; $achou=$false
  Start-Sleep -Milliseconds 700
  while((Get-Date) -lt $limite){
    $j=$null; try { $j=@(Get-PrintJob -PrinterName $Impressora -ErrorAction Stop | Where-Object { $_.DocumentName -eq $nome }) } catch { break } # sem o módulo de impressão: não dá para acompanhar
    if($j.Count -eq 0){ break }
    $achou=$true; $st=[string]$j[0].JobStatus
    if($st -match 'Error|Offline|Paper|UserIntervention|Blocked'){ $falha=$st; break }
    Start-Sleep -Milliseconds 600
  }
  # passou do tempo mas a impressora não recusou: o trabalho segue na fila do Windows (antes era REMOVIDO e a impressão parava no meio)
  if($falha){
    try { Get-PrintJob -PrinterName $Impressora -ErrorAction Stop | Where-Object { $_.DocumentName -eq $nome } | Remove-PrintJob -ErrorAction SilentlyContinue } catch {}
    $ps=''; try { $ps=[string](Get-Printer -Name $Impressora -ErrorAction Stop).PrinterStatus } catch {}
    throw ("A impressora não aceitou a etiqueta ("+$falha+$(if($ps){'; situação: '+$ps})+"). Confira se o rolo carregado é o mesmo configurado (ex.: 62 mm contínuo), se há etiquetas e se a tampa está fechada. O trabalho foi removido da fila.")
  }
} finally { foreach($im in $imgs){ $im.Dispose() } }
`;

export const PS_SERIAL = String.raw`param([string]$Porta,[int]$Baud,[string]$Arquivo)
$ErrorActionPreference='Stop'
$b=[System.IO.File]::ReadAllBytes($Arquivo)
$p=New-Object System.IO.Ports.SerialPort $Porta,$Baud,'None',8,'One'
$p.WriteTimeout=8000
$p.Open(); try { $p.Write($b,0,$b.Length) } finally { $p.Close() }
`;

export const PS_PAPEIS = String.raw`param([string]$Impressora)
Add-Type -AssemblyName System.Drawing
$pd=New-Object System.Drawing.Printing.PrintDocument; $pd.PrinterSettings.PrinterName=$Impressora
$pd.PrinterSettings.PaperSizes | ForEach-Object { [pscustomobject]@{nome=$_.PaperName;larguraMm=[math]::Round($_.Width*25.4/100,1);alturaMm=[math]::Round($_.Height*25.4/100,1);tipo=$_.RawKind} } | ConvertTo-Json -Compress
`;

export const PS_LISTA = `Get-CimInstance Win32_Printer | Select-Object Name,DriverName,PortName,Default | ConvertTo-Json -Compress`;

async function comTemporarios(arquivos, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paes-ag-'));
  try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
async function rodaPs(dir, nomeScript, conteudo, args) {
  const script = path.join(dir, nomeScript);
  fs.writeFileSync(script, `\ufeff${conteudo}`, 'utf8'); // BOM: o PowerShell 5 lê UTF-8 com acentos
  try { return await exec('powershell.exe', [...PS, '-File', script, ...args], { timeout: 900000, windowsHide: true }); } catch (e) {
    throw new Error(String(e.stderr || e.message).split('\n').find((l) => l.trim()) ?? 'Falha ao imprimir pelo Windows.');
  }
}
const soWindows = () => { if (process.platform !== 'win32') throw new Error('Este tipo de destino só funciona no Windows.'); };

export async function enviaWindowsRaw({ impressora }, bytes) {
  soWindows();
  return comTemporarios(null, async (dir) => { const f = path.join(dir, 'dados.bin'); fs.writeFileSync(f, Buffer.from(bytes)); await rodaPs(dir, 'raw.ps1', PS_RAW, ['-Impressora', impressora, '-Arquivo', f]); });
}
export async function enviaWindowsPng({ impressora }, png, { larguraMm, alturaMm, copias = 1 }) {
  soWindows();
  const lista = Array.isArray(png) ? png : [png];
  return comTemporarios(null, async (dir) => {
    const pasta = path.join(dir, 'paginas'); fs.mkdirSync(pasta);
    lista.forEach((b, i) => fs.writeFileSync(path.join(pasta, `${String(i + 1).padStart(4, '0')}.png`), Buffer.from(b)));
    await rodaPs(dir, 'png.ps1', PS_PNG, ['-Impressora', impressora, '-Pasta', pasta, '-LarguraMm', String(larguraMm), '-AlturaMm', String(alturaMm), '-Copias', String(copias)]);
  });
}
export async function enviaSerial({ com, baud }, bytes) {
  soWindows();
  return comTemporarios(null, async (dir) => { const f = path.join(dir, 'dados.bin'); fs.writeFileSync(f, Buffer.from(bytes)); await rodaPs(dir, 'serial.ps1', PS_SERIAL, ['-Porta', com, '-Baud', String(baud), '-Arquivo', f]); });
}
export async function papeisWindows(impressora) {
  soWindows();
  return comTemporarios(null, async (dir) => {
    const { stdout } = await rodaPs(dir, 'papeis.ps1', PS_PAPEIS, ['-Impressora', impressora]);
    const j = JSON.parse(stdout || '[]'); return Array.isArray(j) ? j : [j];
  });
}
export async function listaWindows() {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await exec('powershell.exe', [...PS, '-Command', PS_LISTA], { timeout: 20000, windowsHide: true });
    const j = JSON.parse(stdout || '[]');
    return (Array.isArray(j) ? j : [j]).map((p) => ({ nome: p.Name, driver: p.DriverName, porta: p.PortName, padrao: !!p.Default }));
  } catch { return []; }
}

// ---- Linux (CUPS): `lp` imprime na fila instalada no computador; raw = bytes direto (ESC/POS, ZPL, TSPL), png = páginas de imagem ----
async function lp(args) {
  try { return await exec('lp', args, { timeout: 90000 }); } catch (e) {
    throw new Error(e.code === 'ENOENT' ? 'O comando "lp" não foi encontrado: instale o CUPS (sudo apt install cups cups-client).' : String(e.stderr || e.message).split('\n').find((l) => l.trim()) ?? 'Falha ao imprimir pelo CUPS.');
  }
}
/** Cancela os trabalhos que estão na fila da impressora (spooler): o que já foi mandado e ainda não saiu. */
export async function limpaFilaWindows({ impressora }) {
  if (process.platform !== 'win32') return;
  await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Get-PrintJob -PrinterName '${String(impressora).replaceAll("'", "''")}' -ErrorAction SilentlyContinue | Remove-PrintJob -ErrorAction SilentlyContinue`], { timeout: 30000, windowsHide: true }).catch(() => {});
}
export async function limpaFilaCups({ impressora }) { await exec('cancel', ['-a', impressora], { timeout: 15000 }).catch(() => {}); }
export async function enviaCupsRaw({ impressora }, bytes) {
  return comTemporarios(null, async (dir) => { const f = path.join(dir, 'dados.bin'); fs.writeFileSync(f, Buffer.from(bytes)); await lp(['-d', impressora, '-o', 'raw', f]); });
}
export async function enviaCupsPng({ impressora }, png, { larguraMm, alturaMm, copias = 1 }) {
  const lista = Array.isArray(png) ? png : [png];
  const media = larguraMm >= 150 ? 'A4' : `Custom.${Math.round(larguraMm)}x${Math.round(alturaMm)}mm`; // etiqueta/cupom com o tamanho do documento; DANFE em A4
  return comTemporarios(null, async (dir) => {
    for (let i = 0; i < lista.length; i += 1) {
      const f = path.join(dir, `${String(i + 1).padStart(4, '0')}.png`); fs.writeFileSync(f, Buffer.from(lista[i]));
      await lp(['-d', impressora, '-n', String(copias), '-o', `media=${media}`, '-o', 'fit-to-page', f]); // uma página por trabalho: a etiqueteira corta a cada página
    }
  });
}
export async function listaCups() {
  if (process.platform === 'win32') return [];
  try {
    let padrao = ''; try { padrao = (await exec('lpstat', ['-d'], { timeout: 8000 })).stdout.split(':')[1]?.trim() ?? ''; } catch { /* sem padrão */ }
    const { stdout } = await exec('lpstat', ['-e'], { timeout: 8000 });
    return stdout.split('\n').map((x) => x.trim()).filter(Boolean).map((nome) => ({ nome, driver: '', porta: '', padrao: nome === padrao }));
  } catch { return []; }
}
export const listaImpressoras = () => (process.platform === 'win32' ? listaWindows() : listaCups());

// ---- Impressoras compartilhadas por computadores Windows (SMB) → fila do CUPS deste Linux ----
const HOST_OK = /^[A-Za-z0-9._-]{1,253}$/; const COMPART_OK = /^[^\\/:*?"<>|\u0000-\u001f]{1,80}$/; const USUARIO_OK = /^[^\s:\\/@%]{0,60}$/;
async function semFalha(bin, args, opc = {}) {
  try { return await exec(bin, args, { timeout: 30000, ...opc }); } catch (e) {
    throw new Error(e.code === 'ENOENT' ? `O comando "${bin}" não foi encontrado: instale com sudo apt install smbclient cups-client (ou rode o instalador de novo).` : String(e.stderr || e.stdout || e.message).split('\n').find((l) => l.trim()) ?? `Falha ao executar ${bin}.`);
  }
}
/** Lista as impressoras compartilhadas de um computador Windows (smbclient -L). */
export async function procuraSmb({ host, usuario = '', senha = '' }) {
  if (!HOST_OK.test(host ?? '')) throw new Error('Informe o nome ou IP do computador (ex.: 192.168.10.47).');
  if (!USUARIO_OK.test(usuario)) throw new Error('Usuário inválido.');
  const cred = usuario ? ['-U', `${usuario}%${senha}`] : ['-N'];
  const { stdout } = await semFalha('smbclient', ['-L', `//${host}`, '-g', ...cred], { timeout: 20000 });
  return stdout.split('\n').map((l) => l.split('|')).filter((p) => p[0] === 'Printer' && p[1]).map((p) => ({ compartilhamento: p[1], comentario: p[2] ?? '' }));
}
/** Cria a fila no CUPS apontando para a impressora compartilhada (raw: o driver fica no Windows). Precisa do usuário no grupo lpadmin. */
export async function adicionaSmb({ nome, host, compartilhamento, usuario = '', senha = '' }) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,60}$/.test(nome ?? '')) throw new Error('Nome da fila inválido (letras, números, _ e -, sem espaços).');
  if (!HOST_OK.test(host ?? '')) throw new Error('Computador inválido.');
  if (!COMPART_OK.test(compartilhamento ?? '')) throw new Error('Nome do compartilhamento inválido.');
  if (!USUARIO_OK.test(usuario)) throw new Error('Usuário inválido.');
  const cred = usuario ? `${encodeURIComponent(usuario)}${senha ? `:${encodeURIComponent(senha)}` : ''}@` : '';
  await semFalha('lpadmin', ['-p', nome, '-E', '-v', `smb://${cred}${host}/${encodeURIComponent(compartilhamento)}`, '-m', 'raw']).catch((e) => {
    throw new Error(/not authorized|permission|Forbidden/i.test(e.message) ? 'Sem permissão no CUPS: o usuário do agente precisa estar no grupo lpadmin (rode o instalador Linux de novo e reinicie o serviço).' : e.message);
  });
  return nome;
}
