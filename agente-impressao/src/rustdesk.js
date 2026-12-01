// Acesso remoto: instala e configura o RustDesk nesta máquina (Windows) a pedido do sistema e informa o ID.
// O sistema manda { servidor, chave, relay, senha }; o agente instala em silêncio (se faltar), grava o servidor,
// define a senha permanente e lê o ID com `rustdesk.exe --get-id`. Tudo é devolvido como um passo a passo (log).
import { execFile } from 'node:child_process';
import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EXE = (plat) => plat === 'win32' ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'RustDesk', 'rustdesk.exe') : '/usr/bin/rustdesk';
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ID_OK = /^\d{6,12}$/;

/** ID impresso por `--get-id` (a saída pode trazer linhas extras). */
export const parseId = (saida) => String(saida ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => ID_OK.test(l)).pop() ?? '';

/** Arquivo de configuração do RustDesk (RustDesk2.toml) com o servidor próprio. Vazio = servidores públicos. */
export function montaToml({ servidor = '', chave = '', relay = '', api = '' } = {}) {
  const q = (v) => `'${String(v).replace(/'/g, '')}'`;
  if (!String(servidor).trim()) return '';
  const host = String(servidor).trim();
  return [`rendezvous_server = ${q(`${host}${/:\d+$/.test(host) ? '' : ':21116'}`)}`, 'nat_type = 1', 'serial = 0', '', '[options]',
    `custom-rendezvous-server = ${q(host.replace(/:\d+$/, ''))}`, `relay-server = ${q(String(relay || host).replace(/:\d+$/, ''))}`, `api-server = ${q(api)}`, `key = ${q(chave)}`, ''].join('\n');
}

const roda = (exe, args, { timeout = 20_000 } = {}) => new Promise((ok) => {
  execFile(exe, args, { timeout, windowsHide: true }, (erro, stdout, stderr) => ok({ erro, saida: `${stdout ?? ''}${stderr ?? ''}` }));
});

export function criaRustdesk({ plataforma = process.platform, existe = existsSync, executa = roda, baixa, escreve = writeFile, cria = mkdir, le = readFile, tmp = os.tmpdir(), esperaMs = 1000, tentativas = 90, fetchImpl = fetch } = {}) {
  const win = plataforma === 'win32';
  const suportado = win || plataforma === 'linux';
  const exe = EXE(plataforma);

  async function leId() {
    for (let i = 0; i < 6; i++) { const { saida } = await executa(exe, ['--get-id']); const id = parseId(saida); if (id) return id; await dorme(esperaMs); }
    return '';
  }

  async function status() {
    if (!suportado) return { suportado: false, instalado: false, id: '', mensagem: 'O acesso remoto por este agente só está disponível no Windows e no Linux (Ubuntu/Debian).' };
    if (!existe(exe)) return { suportado: true, instalado: false, id: '' };
    return { suportado: true, instalado: true, id: await leId() };
  }

  /** URL do instalador: o último release do RustDesk no GitHub (x86_64 .exe). */
  async function urlInstalador(fixa) {
    if (fixa) return fixa;
    const r = await fetchImpl('https://api.github.com/repos/rustdesk/rustdesk/releases/latest', { headers: { 'User-Agent': 'paes-agente', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`GitHub respondeu ${r.status} ao procurar o instalador do RustDesk.`);
    const a = (await r.json()).assets?.find((x) => (win ? /x86_64\.exe$/i.test(x.name) : /x86_64\.deb$/i.test(x.name)) && !/sciter/i.test(x.name));
    if (!a) throw new Error(`Não achei o instalador do RustDesk (${win ? 'Windows' : 'Linux .deb'} x86_64) no último release.`);
    return a.browser_download_url;
  }

  async function configura({ servidor = '', chave = '', relay = '', senha = '', instalador_url = '' } = {}) {
    const log = []; const p = (m) => log.push(m);
    if (!suportado) throw new Error('O acesso remoto por este agente só está disponível no Windows e no Linux (Ubuntu/Debian).');
    if (String(senha).length < 8) throw new Error('A senha de acesso precisa ter ao menos 8 caracteres.');
    if (!existe(exe)) {
      p('RustDesk não encontrado: baixando o instalador…');
      const url = await urlInstalador(instalador_url);
      const destino = path.join(tmp, win ? 'rustdesk-instalador.exe' : 'rustdesk-instalador.deb');
      await (baixa ?? (async (u, d) => { const r = await fetchImpl(u, { headers: { 'User-Agent': 'paes-agente' }, signal: AbortSignal.timeout(300_000) }); if (!r.ok) throw new Error(`Download do instalador falhou (HTTP ${r.status}).`); await escreve(d, Buffer.from(await r.arrayBuffer())); }))(url, destino);
      p(`Instalador baixado (${url.split('/').pop()}). Instalando em silêncio…`);
      if (win) await executa(destino, ['--silent-install'], { timeout: 180_000 });
      else {
        const root = process.getuid?.() === 0;
        const r = root ? await executa('apt-get', ['install', '-y', destino], { timeout: 300_000 }) : await executa('sudo', ['-n', 'apt-get', 'install', '-y', destino], { timeout: 300_000 });
        if (r.erro) p(`apt-get: ${String(r.saida || r.erro.message).slice(0, 200)}`);
      }
      for (let i = 0; i < tentativas && !existe(exe); i++) await dorme(esperaMs);
      if (!existe(exe)) throw new Error(`O RustDesk não apareceu em ${exe} depois da instalação. No Windows execute o agente como Administrador (conta SYSTEM); no Ubuntu rode o agente como root (ou com sudo sem senha) e tente de novo.\n${log.join('\n')}`);
      p('RustDesk instalado.');
      await rm(destino, { force: true }).catch(() => {});
    } else p('RustDesk já instalado.');
    const toml = montaToml({ servidor, chave, relay });
    if (toml) {
      const pastas = win
        ? [path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'RustDesk', 'config'), path.join(process.env.SystemRoot || 'C:\\Windows', 'ServiceProfiles', 'LocalService', 'AppData', 'Roaming', 'RustDesk', 'config')]
        : [path.join(os.homedir(), '.config', 'rustdesk'), '/root/.config/rustdesk'];
      for (const d of [...new Set(pastas)]) { try { await cria(d, { recursive: true }); await escreve(path.join(d, 'RustDesk2.toml'), toml); p(`Servidor próprio gravado em ${d}.`); } catch (e) { p(`Não consegui gravar em ${d}: ${e.message}`); } }
      if (win) { await executa('net', ['stop', 'RustDesk'], { timeout: 30_000 }); await executa('net', ['start', 'RustDesk'], { timeout: 30_000 }); }
      else await executa('systemctl', ['restart', 'rustdesk'], { timeout: 30_000 });
      p('Serviço do RustDesk reiniciado.');
    } else p('Sem servidor próprio informado: usa os servidores públicos do RustDesk.');
    const s = await executa(exe, ['--password', senha], { timeout: 30_000 });
    if (s.erro) p(`Aviso ao definir a senha: ${String(s.saida || s.erro.message).slice(0, 200)}`); else p('Senha de acesso definida.');
    const id = await leId();
    if (!id) throw new Error(`Não consegui ler o ID do RustDesk.\n${log.join('\n')}`);
    p(`ID do RustDesk: ${id}.`);
    return { ok: true, id, log };
  }
  return { status, configura, suportado };
}
