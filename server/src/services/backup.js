import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import mysql from 'mysql2/promise';
import { dbConfig, pool } from '../db.js';
import { AppError, invalid } from '../errors.js';
import { DESTINO_PADRAO, URL_PADRAO, enviaBackup } from './uploadSky9.js';

/**
 * Backup do banco em .sql.gz feito pelo próprio Node (não precisa do mysqldump): tabelas (estrutura + dados), views, rotinas e triggers,
 * numa leitura consistente (REPEATABLE READ). Rotina agendada no servidor (dias, horários, quantos manter), igual à do Fácil-Admin:
 * o horário só "dá baixa" quando o backup CONCLUI; se falhar, tenta de novo a cada 30 min; se o servidor ficou parado, faz o atrasado ao voltar.
 * Restaurar:  gunzip < arquivo.sql.gz | mysql -u USUARIO -p BANCO   — ou pela tela Ferramentas ▸ Backup e restauração.
 */
const FUSO = 'America/Sao_Paulo';
const CHAVE = 'backup_config'; const CHAVE_HIST = 'backup_historico';
const HORA_OK = /^([01]\d|2[0-3]):[0-5]\d$/;
export const PADRAO = {
  ativo: false, pasta: '', dias: [1, 2, 3, 4, 5], horas: ['02:00'], manter: 7, ultimaData: null, ultimaOk: null,
  enviar: true, uploadUrl: URL_PADRAO, uploadDestino: DESTINO_PADRAO, partesMB: 50, // cópia externa em upload.sky9.com.br (mesmo protocolo do sky9-backup)
  envioPendente: null, // { arquivo, marca, pastaData }: backup salvo na pasta, mas o envio falhou — reenvia a cada 30 min
};

export const pastaPadrao = () => process.env.BACKUP_DIR || (fs.existsSync('/backups') ? '/backups' : path.resolve(process.cwd(), 'backups'));
const banco = () => String(process.env.DB_NAME || dbConfig.database || 'banco');
const reArquivo = () => new RegExp(`^${banco().replace(/[^\w]/g, '_')}-\\d{8}-\\d{6}\\.sql\\.gz$`);

// ───── só roda no servidor de produção ─────
/** A rotina (agendada, manual e o envio ao upload) só funciona na máquina 192.168.10.50 — outra cópia do sistema apontando para o mesmo banco não faz backup. */
export const ipPermitido = () => process.env.BACKUP_IP_PERMITIDO || '192.168.10.50';
export const ipsLocais = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal && i.family === 'IPv4').map((i) => i.address);
/** Em Docker (rede bridge) o container não enxerga o IP do servidor: declare BACKUP_IP_HOST=192.168.10.50 no server/.env desse servidor. */
export const maquinaPermitida = () => ipsLocais().includes(ipPermitido()) || process.env.BACKUP_IP_HOST === ipPermitido();
const exigeMaquina = () => { if (!maquinaPermitida()) throw new AppError(403, `A rotina de backup só funciona no servidor ${ipPermitido()}. Esta máquina (${ipsLocais().join(', ') || 'sem IP'}) não é ela. Em Docker, defina BACKUP_IP_HOST=${ipPermitido()} no server/.env desse servidor.`); };

// ───── configuração e histórico (tb_config_app) ─────
async function le(chave) {
  await pool.query('create table if not exists tb_config_app (chave varchar(60) primary key, valor text null, atualizado_em datetime null)');
  const [[r]] = await pool.query('select valor from tb_config_app where chave = ?', [chave]);
  try { return r?.valor ? JSON.parse(r.valor) : null; } catch { return null; }
}
const grava = (chave, v) => pool.query('insert into tb_config_app (chave, valor, atualizado_em) values (?, ?, now()) on duplicate key update valor = values(valor), atualizado_em = now()', [chave, JSON.stringify(v)]);
export async function getConfig() { const c = { ...PADRAO, ...((await le(CHAVE)) ?? {}) }; return { ...c, pasta: c.pasta || '' }; }
const historico = async () => (await le(CHAVE_HIST)) ?? [];
async function registra(exec) { const h = await historico(); const i = h.findIndex((x) => x.id === exec.id); if (i >= 0) h[i] = exec; else h.unshift(exec); await grava(CHAVE_HIST, h.slice(0, 40)); }

// ───── utilidades ─────
export function agoraBR(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, weekday: 'short' }).formatToParts(d).map((x) => [x.type, x.value]));
  const hora = p.hour === '24' ? '00' : p.hour;
  return { data: `${p.year}-${p.month}-${p.day}`, hora: `${hora}:${p.minute}`, carimbo: `${p.year}${p.month}${p.day}-${hora}${p.minute}${p.second}`, diaSemana: { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday] };
}
export const nomeArquivo = () => `${banco().replace(/[^\w]/g, '_')}-${agoraBR().carimbo}.sql.gz`;
const escrever = (saida, texto) => new Promise((resolve, reject) => { const ok = saida.write(texto, (e) => (e ? reject(e) : null)); if (ok) resolve(); else saida.once('drain', resolve); });

/** Pasta existe (ou pode ser criada) e aceita gravação? */
export function validaPasta(pasta) {
  if (!pasta || !path.isAbsolute(pasta)) throw invalid('Informe o caminho completo da pasta (ex.: /backups ou /home/levpao/backups/paes).');
  try { fs.mkdirSync(pasta, { recursive: true }); const t = path.join(pasta, `.teste-${Date.now()}`); fs.writeFileSync(t, 'ok'); fs.unlinkSync(t); } catch (e) {
    throw invalid(`O servidor não consegue gravar em "${pasta}" (${e.code || e.message}). Em Docker, a pasta precisa estar montada no container (veja docker-compose.yml: ./backups:/backups).`);
  }
}

// ───── a cópia ─────
/** Escreve o backup (SQL em gzip) em `destino` (arquivo ou resposta HTTP). Devolve { tabelas }. */
export async function copiarBanco(destino, aoProgredir = () => {}) {
  const conn = await mysql.createConnection({ ...dbConfig, dateStrings: true, supportBigNumbers: true, bigNumberStrings: true });
  const gzip = zlib.createGzip({ level: 6 });
  gzip.pipe(destino);
  const terminou = new Promise((resolve, reject) => { destino.on('finish', resolve); destino.on('close', resolve); destino.on('error', reject); gzip.on('error', reject); });
  const valor = (v) => {
    if (v === null || v === undefined) return 'NULL';
    if (Buffer.isBuffer(v)) return v.length ? `X'${v.toString('hex')}'` : "''";
    if (typeof v === 'object' && !(v instanceof Date)) return conn.escape(JSON.stringify(v));
    return conn.escape(v);
  };
  try {
    const a = agoraBR();
    await escrever(gzip, `-- Backup AppBakery\n-- Banco: ${banco()}\n-- Gerado em: ${a.data} ${a.hora} (Brasília)\n-- Restaurar: gunzip < arquivo.sql.gz | mysql -u USUARIO -p ${banco()}\n\nSET NAMES ${dbConfig.charset || 'utf8mb4'};\nSET FOREIGN_KEY_CHECKS=0;\nSET SQL_MODE='NO_AUTO_VALUE_ON_ZERO';\n\n`);
    await conn.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT'); // todas as tabelas no mesmo instante
    const [ts] = await conn.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
    const tabelas = ts.map((t) => Object.values(t)[0]);
    let feitas = 0;
    for (const t of tabelas) {
      aoProgredir({ tabela: t, tabelas: feitas, total: tabelas.length });
      const [[c]] = await conn.query(`SHOW CREATE TABLE \`${t}\``);
      await escrever(gzip, `-- Tabela ${t}\nDROP TABLE IF EXISTS \`${t}\`;\n${c['Create Table']};\n\n`);
      const fluxo = conn.connection.query(`SELECT * FROM \`${t}\``).stream({ highWaterMark: 200 });
      let lote = []; let bytes = 0; let cols = null;
      const despeja = async () => { if (lote.length) { await escrever(gzip, `INSERT INTO \`${t}\` (${cols}) VALUES\n${lote.join(',\n')};\n`); lote = []; bytes = 0; } };
      for await (const l of fluxo) {
        cols ??= Object.keys(l).map((k) => `\`${k}\``).join(', ');
        const v = `(${Object.values(l).map(valor).join(', ')})`; lote.push(v); bytes += v.length;
        if (lote.length >= 500 || bytes > 1_000_000) await despeja();
      }
      await despeja();
      await escrever(gzip, '\n'); feitas += 1;
    }
    aoProgredir({ tabela: 'views, rotinas e triggers', tabelas: feitas, total: tabelas.length });
    // views: das que não dependem de outra view para as que dependem
    const [vs] = await conn.query("SHOW FULL TABLES WHERE Table_type = 'VIEW'");
    const defs = []; for (const v of vs) { const n = Object.values(v)[0]; try { const [[c]] = await conn.query(`SHOW CREATE VIEW \`${n}\``); defs.push({ n, sql: c['Create View'] }); } catch (e) { await escrever(gzip, `-- view ${n} não exportada: ${e.message}\n`); } }
    const feitasV = new Set();
    while (defs.length) {
      const i = defs.findIndex((d) => !defs.some((o) => o !== d && !feitasV.has(o.n) && new RegExp(`\\b${o.n}\\b`).test(d.sql)));
      const d = defs.splice(i >= 0 ? i : 0, 1)[0]; feitasV.add(d.n);
      await escrever(gzip, `DROP VIEW IF EXISTS \`${d.n}\`;\n${d.sql};\n\n`);
    }
    const [rs] = await conn.query('SELECT ROUTINE_NAME AS n, ROUTINE_TYPE AS t FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE()');
    for (const r of rs) {
      try { const [[c]] = await conn.query(`SHOW CREATE ${r.t === 'FUNCTION' ? 'FUNCTION' : 'PROCEDURE'} \`${r.n}\``); const sql = c['Create Function'] ?? c['Create Procedure'];
        if (sql) await escrever(gzip, `DROP ${r.t} IF EXISTS \`${r.n}\`;\nDELIMITER ;;\n${sql};;\nDELIMITER ;\n\n`); } catch (e) { await escrever(gzip, `-- ${r.t} ${r.n} não exportada: ${e.message}\n`); }
    }
    const [tg] = await conn.query('SHOW TRIGGERS');
    for (const g of tg) { // por último: não disparam durante a carga dos dados
      try { const [[c]] = await conn.query(`SHOW CREATE TRIGGER \`${g.Trigger}\``); await escrever(gzip, `DROP TRIGGER IF EXISTS \`${g.Trigger}\`;\nDELIMITER ;;\n${c['SQL Original Statement']};;\nDELIMITER ;\n\n`); } catch (e) { await escrever(gzip, `-- trigger ${g.Trigger} não exportado: ${e.message}\n`); }
    }
    await escrever(gzip, 'SET FOREIGN_KEY_CHECKS=1;\n-- Fim do backup\n');
    await conn.query('ROLLBACK').catch(() => {});
    gzip.end(); await terminou;
    return { tabelas: tabelas.length };
  } catch (e) { gzip.destroy(e); throw e; } finally { await conn.end().catch(() => {}); }
}

// ───── arquivos da pasta ─────
export async function listaArquivos() {
  const { pasta } = await getConfig(); if (!pasta || !fs.existsSync(pasta)) return [];
  const re = reArquivo();
  return fs.readdirSync(pasta).filter((f) => re.test(f)).map((f) => { const s = fs.statSync(path.join(pasta, f)); return { nome: f, tamanho: s.size, data: s.mtime.toISOString() }; }).sort((a, b) => (a.data < b.data ? 1 : -1));
}
/** Caminho de um backup da pasta configurada (só o nome do arquivo; sem subpastas nem ..). */
export async function caminhoArquivo(nome) {
  const { pasta } = await getConfig();
  if (!pasta || !reArquivo().test(String(nome ?? ''))) throw new AppError(404, 'Arquivo de backup não encontrado.');
  const c = path.join(pasta, nome);
  if (!fs.existsSync(c)) throw new AppError(404, 'Arquivo de backup não encontrado.');
  return c;
}
function limpaAntigos(pasta, manter) {
  const re = reArquivo();
  const a = fs.readdirSync(pasta).filter((f) => re.test(f)).map((f) => ({ f, t: fs.statSync(path.join(pasta, f)).mtimeMs })).sort((x, y) => y.t - x.t);
  for (const { f } of a.slice(manter)) { try { fs.unlinkSync(path.join(pasta, f)); } catch { /* segue */ } }
}

// ───── rotina ─────
/** Dá baixa no horário (ultimaOk) e/ou guarda o envio pendente (null limpa). */
async function marcaBaixa(marcaOk, pendente) {
  const c = await getConfig();
  await grava(CHAVE, { ...c, ultimaOk: marcaOk && marcaOk > (c.ultimaOk ?? '') ? marcaOk : c.ultimaOk, envioPendente: pendente });
}
/** Reenvia um backup que já está na pasta (botão na tela e tentativas automáticas do agendador). */
export async function enviarArquivo(nome, pastaData = agoraBR().data) {
  exigeMaquina();
  const cfg = await getConfig(); const caminho = await caminhoArquivo(nome);
  const r = await enviaBackup(caminho, { url: cfg.uploadUrl, destinoBase: cfg.uploadDestino, pastaData, partesMB: cfg.partesMB });
  if (cfg.envioPendente?.arquivo === nome) await marcaBaixa(cfg.envioPendente.marca, null);
  return r;
}
export function validaConfig(d = {}) {
  const dias = [...new Set((Array.isArray(d.dias) ? d.dias : []).map(Number).filter((x) => x >= 0 && x <= 6))].sort();
  const horas = [...new Set((Array.isArray(d.horas) ? d.horas : []).map((h) => String(h).trim()))].sort().slice(0, 12);
  if (horas.some((h) => !HORA_OK.test(h))) throw invalid('Horário inválido. Use HH:MM.');
  const manter = Math.round(Number(d.manter));
  if (!(manter >= 1 && manter <= 365)) throw invalid('Informe quantos backups manter (1 a 365).');
  const pasta = String(d.pasta ?? '').trim();
  const enviar = d.enviar !== false;
  const uploadUrl = String(d.uploadUrl ?? URL_PADRAO).trim() || URL_PADRAO;
  if (!/^https?:\/\/[^\s/]+(\/\S*)?$/i.test(uploadUrl)) throw invalid('Endereço de upload inválido (ex.: https://upload.sky9.com.br/upload/).');
  const uploadDestino = String(d.uploadDestino ?? DESTINO_PADRAO).trim().replace(/^\/+|\/+$/g, '') || DESTINO_PADRAO;
  if (!/^[\w.-]+(\/[\w.-]+)*$/.test(uploadDestino) || uploadDestino.split('/').some((x) => x === '..' || x === '.')) throw invalid('Pasta de destino do upload inválida (ex.: levpao/db).');
  let partesMB = Math.round(Number(d.partesMB ?? 50));
  if (partesMB > 90) partesMB = 90; // valor antigo (100) é reduzido: o Cloudflare do upload recusa > 100 MB
  if (!(partesMB >= 1)) throw invalid('Tamanho das partes inválido (1 a 90 MB: o Cloudflare do upload recusa mais de 100 MB por envio).');
  if (d.ativo) { if (!dias.length) throw invalid('Escolha pelo menos um dia da semana.'); if (!horas.length) throw invalid('Informe pelo menos um horário.'); }
  if (d.ativo || pasta) validaPasta(pasta);
  return { ativo: Boolean(d.ativo), pasta, dias, horas: horas.length ? horas : ['02:00'], manter, enviar, uploadUrl, uploadDestino, partesMB };
}
export async function salvaConfig(d) { const atual = await getConfig(); const n = validaConfig(d); await grava(CHAVE, { ...atual, ...n }); return getConfig(); }

let executando = false; let desde = 0; let progresso = null;
export const emExecucao = () => ({ executando, desde, progresso });

export async function executarRotina(origem = 'agendado', marca = null) {
  exigeMaquina();
  if (executando) throw new AppError(409, 'Já existe um backup em andamento. Aguarde terminar.');
  const cfg = await getConfig();
  const registraFalhaInicio = async (motivo) => registra({ id: Date.now(), origem, inicio: new Date().toISOString(), fim: new Date().toISOString(), status: 'falhou', erro: motivo });
  try { validaPasta(cfg.pasta); } catch (e) { await registraFalhaInicio(e.message); throw e; }
  executando = true; desde = Date.now(); progresso = { tabela: '', tabelas: 0, total: 0 };
  const exec = { id: Date.now(), origem, inicio: new Date().toISOString(), status: 'executando' };
  await registra(exec).catch(() => {});
  (async () => {
    const arquivo = path.join(cfg.pasta, nomeArquivo()); const temp = `${arquivo}.parcial`;
    try {
      const saida = fs.createWriteStream(temp);
      let t; const limite = new Promise((_, rej) => { t = setTimeout(() => { saida.destroy(new Error('tempo esgotado')); rej(new Error('tempo esgotado (3 h) copiando o banco')); }, 3 * 3600_000); });
      const r = await Promise.race([copiarBanco(saida, (p) => { progresso = p; }), limite]).finally(() => clearTimeout(t));
      fs.renameSync(temp, arquivo); limpaAntigos(cfg.pasta, cfg.manter);
      Object.assign(exec, { status: 'concluido', fim: new Date().toISOString(), arquivo: path.basename(arquivo), tamanho: fs.statSync(arquivo).size, tabelas: r.tabelas });
      const marcaOk = marca || (cfg.ativo ? ultimoHorarioDevido(cfg) : null);
      console.log(`[backup] ${origem}: ${path.basename(arquivo)} (${(exec.tamanho / 1048576).toFixed(1)} MB, ${r.tabelas} tabelas)`);
      if (cfg.enviar) { // cópia externa: o horário só dá baixa depois do envio; se falhar, o arquivo fica pendente e é reenviado
        progresso = { tabela: 'enviando para o upload', tabelas: r.tabelas, total: r.tabelas };
        const pastaData = agoraBR().data;
        try { Object.assign(exec, { envio: { ok: true, ...(await enviaBackup(arquivo, { url: cfg.uploadUrl, destinoBase: cfg.uploadDestino, pastaData, partesMB: cfg.partesMB })) } }); await marcaBaixa(marcaOk, null); }
        catch (e) { Object.assign(exec, { status: 'parcial', envio: { ok: false, erro: e.message }, erro: `Backup salvo na pasta, mas o envio ao upload falhou: ${e.message}. Será reenviado a cada 30 min.` }); await marcaBaixa(null, { arquivo: path.basename(arquivo), marca: marcaOk, pastaData }); console.error(`[backup] envio falhou: ${e.message}`); }
      } else await marcaBaixa(marcaOk, null);
    } catch (e) {
      Object.assign(exec, { status: 'falhou', fim: new Date().toISOString(), erro: e.message }); console.error(`[backup] falhou: ${e.message}`);
      try { fs.unlinkSync(temp); } catch { /* nem criou */ }
    } finally { await registra(exec).catch(() => {}); executando = false; desde = 0; progresso = null; }
  })();
  return { id: exec.id };
}

/** Horário agendado mais recente que já chegou (até 7 dias atrás), como "AAAA-MM-DD HH:MM". */
export function ultimoHorarioDevido(cfg, agora = new Date()) {
  if (!cfg.dias.length || !cfg.horas.length) return null;
  for (let volta = 0; volta < 8; volta++) {
    const p = agoraBR(new Date(agora.getTime() - volta * 86400000));
    if (!cfg.dias.includes(p.diaSemana)) continue;
    const horas = cfg.horas.filter((h) => volta > 0 || h <= p.hora);
    if (horas.length) return `${p.data} ${horas[horas.length - 1]}`;
  }
  return null;
}
const minutosDesde = (m) => (m ? (Date.now() - new Date(`${m.replace(' ', 'T')}:00-03:00`).getTime()) / 60000 : Infinity);

export async function saude() {
  const cfg = await getConfig(); const h = await historico();
  const ultima = h.find((x) => x.status === 'concluido');
  const devido = cfg.ativo ? ultimoHorarioDevido(cfg) : null;
  const atrasado = Boolean(cfg.ativo && devido && (!cfg.ultimaOk || cfg.ultimaOk < devido) && minutosDesde(devido) > 30);
  return { maquina: { permitida: maquinaPermitida(), ipPermitido: ipPermitido(), ips: ipsLocais() }, ativo: cfg.ativo, pasta: cfg.pasta, executando, envioPendente: cfg.envioPendente, ultimaConcluida: ultima ? ultima.fim : null, horarioDevido: devido, atrasado, atrasoMinutos: atrasado ? Math.round(minutosDesde(devido)) : 0 };
}
export const execucoes = async () => (await historico()).slice(0, 20);

/** Confere a cada minuto se há horário sem backup concluído e roda. */
export function iniciaAgendador() {
  let ultimaTentativa = 0; let seguidas = 0;
  const verifica = async () => {
    try {
      if (executando && desde && Date.now() - desde > 4 * 3600_000) { console.error('[backup] rotina travada há mais de 4 h; liberando.'); executando = false; desde = 0; }
      const cfg = await getConfig(); if (!cfg.ativo || executando) return;
      if (!maquinaPermitida()) return; // outra máquina: não faz backup (a configuração fica no banco, mas só o 192.168.10.50 executa)
      if (cfg.envioPendente) { // backup salvo, envio falhou: só reenvia (não refaz o dump)
        if (Date.now() - ultimaTentativa < 30 * 60_000) return;
        ultimaTentativa = Date.now();
        try { await enviarArquivo(cfg.envioPendente.arquivo, cfg.envioPendente.pastaData); console.log(`[backup] reenvio de ${cfg.envioPendente.arquivo} concluído`); } catch (e) { console.error(`[backup] ALERTA: reenvio de ${cfg.envioPendente.arquivo} falhou: ${e.message}`); }
        return;
      }
      const devido = ultimoHorarioDevido(cfg);
      if (!devido || (cfg.ultimaOk && cfg.ultimaOk >= devido)) { seguidas = 0; return; }
      if (cfg.ultimaData === devido && Date.now() - ultimaTentativa < 30 * 60_000) return; // depois de falhar: a cada 30 min
      ultimaTentativa = Date.now();
      await grava(CHAVE, { ...cfg, ultimaData: devido });
      try { await executarRotina('agendado', devido); seguidas = 0; } catch (e) { seguidas += 1; console.error(`[backup] ALERTA: a rotina de ${devido} não começou: ${e.message}`); }
    } catch (e) { console.error('[backup] agendador:', e.message); }
  };
  if (!maquinaPermitida()) console.warn(`[backup] rotina DESLIGADA nesta máquina (${ipsLocais().join(', ') || 'sem IP'}): só roda em ${ipPermitido()}.`);
  (async () => { // rotinas "em andamento" quando a API parou ficaram pela metade
    if (!maquinaPermitida()) return; // outra cópia não mexe no histórico
    try { const h = await historico(); let mudou = false; for (const x of h) if (x.status === 'executando') { x.status = 'falhou'; x.fim = new Date().toISOString(); x.erro = 'Interrompido: a API foi reiniciada durante o backup. É refeito automaticamente.'; mudou = true; }
      if (mudou) await grava(CHAVE_HIST, h);
      const s = await saude(); if (s.ativo) console.log(`[backup] último concluído: ${s.ultimaConcluida || 'nenhum'}${s.atrasado ? ` — ATRASADO desde ${s.horarioDevido}, executando agora` : ''}`);
    } catch (e) { console.error('[backup] verificação inicial:', e.message); }
  })();
  setTimeout(verifica, 30000).unref(); setInterval(verifica, 60000).unref();
}
