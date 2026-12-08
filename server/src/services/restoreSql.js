import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';

/**
 * Restauração de um .sql (dump do mysqldump / Workbench / phpMyAdmin) no banco configurado.
 * Lê em fluxo (o arquivo pode ter GB), separa os comandos respeitando textos, comentários e DELIMITER,
 * recusa tudo que não é "restaurar dados" (trocar de banco, GRANT, LOAD DATA, SET GLOBAL…) e executa um a um.
 */

/** Separa o SQL em comandos. `chunks` é um iterável (assíncrono) de Buffer/string. */
export async function* declaracoes(chunks) {
  let delim = ';'; let buf = ''; let modo = 'n'; // n normal · ' " ` texto · b comentário de bloco · l comentário de linha
  let carry = ''; let blocoExec = false;
  const REAPOS = { "'": /[\\']/g, '"': /[\\"]/g, '`': /`/g };
  const dec = new TextDecoder('utf-8');
  async function* linhas() {
    for await (const c of chunks) {
      carry += typeof c === 'string' ? c : dec.decode(c, { stream: true });
      let i;
      while ((i = carry.indexOf('\n')) >= 0) { yield carry.slice(0, i + 1); carry = carry.slice(i + 1); }
    }
    carry += dec.decode();
    if (carry) yield carry;
  }
  for await (const linha of linhas()) {
    let i = 0; const n = linha.length;
    if (modo === 'n' && buf.trim() === '') { // DELIMITER é do cliente mysql, não do servidor
      const m = /^\s*delimiter\s+(\S+)\s*$/i.exec(linha);
      if (m) { delim = m[1]; buf = ''; continue; }
    }
    while (i < n) {
      if (modo === 'n') {
        if (linha.startsWith(delim, i)) { const s = buf.trim(); buf = ''; i += delim.length; if (s) yield s; continue; }
        const ch = linha[i];
        if (ch === "'" || ch === '"' || ch === '`') { modo = ch; buf += ch; i += 1; continue; }
        if (ch === '#') { modo = 'l'; i += 1; continue; }
        if (ch === '-' && linha[i + 1] === '-' && (i + 2 >= n || /\s/.test(linha[i + 2]))) { modo = 'l'; i += 2; continue; }
        if (ch === '/' && linha[i + 1] === '*') { blocoExec = /^\/\*M?!/.test(linha.slice(i, i + 4)); modo = 'b'; if (blocoExec) buf += '/*'; i += 2; continue; }
        buf += ch; i += 1; continue;
      }
      if (modo === 'l') { i = n; modo = 'n'; buf += '\n'; break; } // o comentário vai até o fim da linha (a quebra de linha continua separando as palavras)
      if (modo === 'b') {
        const f = linha.indexOf('*/', i);
        if (f < 0) { if (blocoExec) buf += linha.slice(i); i = n; break; }
        buf += blocoExec ? `${linha.slice(i, f)}*/` : ' ';
        i = f + 2; modo = 'n'; blocoExec = false; continue;
      }
      // dentro de texto: procura o próximo escape ou o fechamento
      const re = REAPOS[modo]; re.lastIndex = i;
      const m = re.exec(linha);
      if (!m) { buf += linha.slice(i); i = n; break; }
      if (m[0] === '\\') { buf += linha.slice(i, m.index + 2); i = m.index + 2; continue; } // \' \\ \n …
      buf += linha.slice(i, m.index + 1); i = m.index + 1; modo = 'n';
    }
  }
  const resto = buf.trim(); if (resto) yield resto;
}

const PERMITIDO = /^(SET\b|DROP\s+(TABLE|VIEW|TRIGGER|PROCEDURE|FUNCTION|EVENT)\b|CREATE\s+(OR\s+REPLACE\s+)?(TEMPORARY\s+)?(TABLE|VIEW|TRIGGER|PROCEDURE|FUNCTION|EVENT|ALGORITHM|DEFINER|SQL\s+SECURITY|UNIQUE\s+INDEX|INDEX)\b|ALTER\s+(TABLE|ALGORITHM|DEFINER|SQL\s+SECURITY|VIEW)\b|INSERT\b|REPLACE\b|LOCK\s+TABLES\b|UNLOCK\s+TABLES\b|TRUNCATE\b|DELETE\b|UPDATE\b|START\s+TRANSACTION\b|BEGIN\b|COMMIT\b|ROLLBACK\b|ANALYZE\s+TABLE\b|OPTIMIZE\s+TABLE\b)/i;
const SET_PERIGOSO = /^SET\s+(PASSWORD|GLOBAL|PERSIST|PERSIST_ONLY|@@GLOBAL|@@PERSIST|DEFAULT\s+ROLE|ROLE)\b/i;
const BANCO = /^(?:CREATE\s+(?:DATABASE|SCHEMA)\s+(?:IF\s+NOT\s+EXISTS\s+)?|USE\s+)`?([^`\s;]+)`?/i;
const ARQUIVO = /\bINTO\s+(OUTFILE|DUMPFILE)\b|\bLOAD_FILE\s*\(|\bLOAD\s+DATA\b/i;
const nome = (s) => String(s ?? '').replace(/`/g, '').toLowerCase();

/** Tira os marcadores de comentário executável (/*!50003 … *​/) para enxergar o comando de dentro. */
const desembrulha = (s) => s.replace(/\/\*M?!\d*/g, ' ').replace(/\*\//g, ' ').replace(/^\s+/, '');

/** Classifica um comando: { tipo, ok, motivo, tabela? }. `banco` é o banco configurado (único que pode ser citado). */
export function classifica(sql, banco) {
  const s = desembrulha(sql.length > 4000 ? sql.slice(0, 4000) : sql);
  const mb = BANCO.exec(s);
  if (mb) return nome(mb[1]) === nome(banco) ? { tipo: 'banco', ok: true } : { tipo: 'banco', ok: false, motivo: `o arquivo troca para outro banco (${mb[1]}); só é permitido o banco ${banco}` };
  if (/^DROP\s+(DATABASE|SCHEMA)\b/i.test(s)) return { tipo: 'drop-banco', ok: false, motivo: 'DROP DATABASE não é permitido' };
  if (!PERMITIDO.test(s)) return { tipo: 'outro', ok: false, motivo: `comando não permitido na restauração: ${s.slice(0, 60).replace(/\s+/g, ' ')}` };
  if (/^SET\b/i.test(s) && SET_PERIGOSO.test(s)) return { tipo: 'set', ok: false, motivo: `ajuste global não permitido: ${s.slice(0, 60).replace(/\s+/g, ' ')}` };
  const insere = /^(INSERT|REPLACE)\b/i.test(s);
  if (!insere && sql.length < 200000 && ARQUIVO.test(sql)) return { tipo: 'arquivo', ok: false, motivo: 'comando que lê/grava arquivos do servidor não é permitido' };
  if (insere) { const t = /^(?:INSERT|REPLACE)\s+(?:LOW_PRIORITY\s+|DELAYED\s+|HIGH_PRIORITY\s+)?(?:IGNORE\s+)?(?:INTO\s+)?`?([\w$]+)`?/i.exec(s); return { tipo: 'insert', ok: true, tabela: t?.[1] }; }
  const c = /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMPORARY\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([\w$]+)`?/i.exec(s);
  if (c) return { tipo: 'create-table', ok: true, tabela: c[1] };
  if (/^DROP\s+TABLE\b/i.test(s)) return { tipo: 'drop-table', ok: true };
  return { tipo: 'outro-ok', ok: true };
}

/** O DEFINER do dump (root@localhost) costuma não existir/valer neste servidor: tira para o MySQL usar o usuário atual. */
export const semDefiner = (sql) => (sql.length < 200000 && /\bDEFINER\s*=/i.test(sql) ? sql.replace(/\bDEFINER\s*=\s*(`[^`]*`|'[^']*'|\w+)@(`[^`]*`|'[^']*'|[\w.%]+)/gi, '') : sql);

/** Abre o arquivo (detecta .gz pelo cabeçalho) e devolve o fluxo de texto + o contador de bytes lidos do arquivo. */
export async function abreArquivo(caminho) {
  const fh = await open(caminho, 'r'); const b = Buffer.alloc(2); await fh.read(b, 0, 2, 0); await fh.close();
  const gz = b[0] === 0x1f && b[1] === 0x8b;
  const o = { lidos: 0 };
  const raw = createReadStream(caminho, { highWaterMark: 1 << 20 });
  raw.on('data', (c) => { o.lidos += c.length; });
  o.fluxo = gz ? raw.pipe(createGunzip()) : raw;
  raw.on('error', (e) => o.fluxo.destroy(e));
  o.gz = gz; o.destroi = () => { raw.destroy(); o.fluxo.destroy?.(); };
  return o;
}

/** Só LÊ o arquivo: conta, lista as tabelas e aponta o que não pode. Não toca no banco. */
export async function analisa(caminho, banco, progresso = () => {}) {
  const a = await abreArquivo(caminho);
  const r = { comandos: 0, inserts: 0, tabelas: [], proibidos: [], semDados: false };
  const vistas = new Set();
  try {
    for await (const s of declaracoes(a.fluxo)) {
      r.comandos += 1;
      const c = classifica(s, banco);
      if (!c.ok) { if (r.proibidos.length < 20) r.proibidos.push({ n: r.comandos, motivo: c.motivo, trecho: s.slice(0, 120) }); continue; }
      if (c.tipo === 'create-table' && c.tabela && !vistas.has(c.tabela)) { vistas.add(c.tabela); r.tabelas.push(c.tabela); }
      if (c.tipo === 'insert') r.inserts += 1;
      if (r.comandos % 500 === 0) progresso({ comandos: r.comandos, lidos: a.lidos });
    }
  } finally { a.destroi(); }
  r.semDados = r.tabelas.length === 0 && r.inserts === 0;
  progresso({ comandos: r.comandos, lidos: a.lidos });
  return r;
}

/**
 * Executa o arquivo numa conexão própria (descartada no fim, para não deixar FOREIGN_KEY_CHECKS/sql_mode vazarem para o pool).
 * Para no primeiro erro (como o cliente mysql) e informa o comando. `cancelado()` é consultado entre os comandos.
 */
export async function executa({ pool, caminho, banco, progresso = () => {}, cancelado = () => false }) {
  const a = await abreArquivo(caminho);
  const c = await pool.getConnection();
  const r = { comandos: 0, inserts: 0, tabelas: 0, erro: null, cancelado: false };
  try {
    for await (const bruto of declaracoes(a.fluxo)) {
      if (cancelado()) { r.cancelado = true; break; }
      const cl = classifica(bruto, banco);
      r.comandos += 1;
      if (!cl.ok) { r.erro = { n: r.comandos, mensagem: cl.motivo, trecho: bruto.slice(0, 160) }; break; }
      try { await c.query(semDefiner(bruto)); } catch (e) { r.erro = { n: r.comandos, mensagem: e.sqlMessage || e.message, trecho: bruto.slice(0, 160) }; break; }
      if (cl.tipo === 'insert') r.inserts += 1;
      if (cl.tipo === 'create-table') { r.tabelas += 1; progresso({ comandos: r.comandos, lidos: a.lidos, tabela: cl.tabela }); }
      else if (r.comandos % 25 === 0) progresso({ comandos: r.comandos, lidos: a.lidos });
    }
    try { await c.query('SET FOREIGN_KEY_CHECKS=1'); await c.query('UNLOCK TABLES'); } catch { /* conexão caiu */ }
  } finally { a.destroi(); c.destroy(); }
  progresso({ comandos: r.comandos, lidos: a.lidos });
  return r;
}
