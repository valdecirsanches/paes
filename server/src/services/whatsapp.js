import { pool } from '../db.js';
import { AppError, invalid } from '../errors.js';

/**
 * WhatsApp pelo WAHA ou pela Evolution API (servidor do próprio cliente). Sessão/instância padrão: "Levpao".
 * Configuração em tb_config_app (chave whatsapp_config); a chave da API nunca volta para a tela.
 */
const CHAVE = 'whatsapp_config';
export const PADRAO = { ativo: false, provedor: 'waha', url: '', apikey: '', sessao: 'Levpao', mensagem_final: '' };

export async function getConfig() {
  await pool.query('create table if not exists tb_config_app (chave varchar(60) primary key, valor text null, atualizado_em datetime null)');
  const [[r]] = await pool.query('select valor from tb_config_app where chave = ?', [CHAVE]);
  let v = {}; try { v = r?.valor ? JSON.parse(r.valor) : {}; } catch { v = {}; }
  return { ...PADRAO, ...v };
}
export const publica = ({ apikey, ...c }, img = null) => ({ ...c, tem_apikey: Boolean(apikey), imagem: img ? { nome: img.nome, tipo: img.tipo, bytes: img.bytes } : null });

// ---- imagem de abertura: enviada SEMPRE antes da primeira mensagem de cada envio (tabela própria; cabe uma figura de alguns MB) ----
const TIPOS_IMG = { 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff] };
export async function lerImagem(comDados = false) {
  await pool.query('create table if not exists tb_whatsapp_imagem (id int primary key, nome varchar(120) null, tipo varchar(30) null, dados mediumblob null, atualizado_em datetime null)');
  const [[r]] = await pool.query(`select nome, tipo, ${comDados ? 'dados,' : ''} length(dados) as bytes from tb_whatsapp_imagem where id = 1`);
  return r?.bytes ? r : null;
}
export async function gravaImagem(buffer, nome, tipo) {
  const magic = TIPOS_IMG[tipo];
  if (!magic) throw invalid('Use uma imagem PNG ou JPEG.');
  if (!magic.every((b, i) => buffer[i] === b)) throw invalid('O arquivo não parece ser uma imagem ' + (tipo === 'image/png' ? 'PNG' : 'JPEG') + '.');
  if (buffer.length > 3 * 1024 * 1024) throw invalid('A imagem passa de 3 MB. Reduza o tamanho.');
  await lerImagem();
  await pool.query('insert into tb_whatsapp_imagem (id, nome, tipo, dados, atualizado_em) values (1, ?, ?, ?, now()) on duplicate key update nome = values(nome), tipo = values(tipo), dados = values(dados), atualizado_em = now()', [String(nome ?? 'imagem').slice(0, 120), tipo, buffer]);
}
export async function removeImagem() { await lerImagem(); await pool.query('delete from tb_whatsapp_imagem where id = 1'); }

/**
 * Envia a imagem de abertura (se houver). Com `legenda` (até 1000 caracteres) ela leva o texto GRUDADO, numa mensagem só.
 * Devolve true quando a legenda já foi enviada junto. Falha na imagem não impede a mensagem principal.
 */
async function enviaAbertura(c, n, legenda = '') {
  try {
    const img = await lerImagem(true); if (!img) return false;
    const data = Buffer.from(img.dados).toString('base64'); const cap = legenda && legenda.length <= 1000 ? legenda : undefined;
    const r = c.provedor === 'waha'
      ? await chama(c, 'POST', '/api/sendImage', { session: c.sessao, chatId: `${n}@c.us`, file: { mimetype: img.tipo, filename: img.nome, data }, caption: cap })
      : await chama(c, 'POST', `/message/sendMedia/${encodeURIComponent(c.sessao)}`, { number: n, mediatype: 'image', mimetype: img.tipo, fileName: img.nome, media: data, caption: cap });
    if (r.status >= 400) { console.warn(`[WhatsApp] imagem de abertura recusada (HTTP ${r.status}): ${motivo(r)}`); return false; }
    return Boolean(cap);
  } catch (e) { console.warn(`[WhatsApp] imagem de abertura não enviada: ${e.message}`); return false; }
}
export async function salvaConfig(b) {
  const atual = await getConfig();
  const prov = ['waha', 'evolution'].includes(b.provedor) ? b.provedor : atual.provedor;
  const url = b.url !== undefined ? String(b.url).trim().replace(/\/+$/, '') : atual.url;
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw invalid('Endereço do servidor inválido (ex.: http://servidor:3000).');
  const sessao = b.sessao !== undefined ? String(b.sessao).trim() : atual.sessao;
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(sessao)) throw invalid('Nome da sessão: 2 a 40 letras, números, _ ou - (padrão: Levpao).');
  const novo = { ativo: b.ativo !== undefined ? !!b.ativo : atual.ativo, provedor: prov, url, sessao,
    apikey: b.apikey ? String(b.apikey).trim() : atual.apikey, mensagem_final: b.mensagem_final !== undefined ? String(b.mensagem_final).slice(0, 300) : atual.mensagem_final };
  await pool.query('insert into tb_config_app (chave, valor, atualizado_em) values (?,?, now()) on duplicate key update valor = values(valor), atualizado_em = now()', [CHAVE, JSON.stringify(novo)]);
  return novo;
}

/** Número como o WhatsApp espera: só dígitos, com DDI 55 quando vier com DDD (10 ou 11 dígitos). */
export function normalizaNumero(v) {
  let d = String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (!/^\d{12,15}$/.test(d)) throw invalid('Número de WhatsApp inválido. Informe DDD + número (ex.: 11 91234-5678).');
  return d;
}

async function chama(c, method, path, body, extra = {}, timeoutMs = 25000) {
  if (!c.url) throw new AppError(422, 'Informe o endereço do servidor do WhatsApp na configuração.');
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', ...(c.apikey ? (c.provedor === 'waha' ? { 'X-Api-Key': c.apikey } : { apikey: c.apikey }) : {}), ...extra };
  let res;
  try { res = await fetch(`${c.url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) }); } catch (e) {
    throw new AppError(502, `Não consegui falar com o servidor do WhatsApp (${c.url}): ${e.name === 'TimeoutError' ? 'tempo esgotado' : e.message}`);
  }
  const txt = await res.text(); let b; try { b = JSON.parse(txt); } catch { b = { texto: txt.slice(0, 300) }; }
  return { status: res.status, body: b };
}
const motivo = (r) => r.body?.message ?? r.body?.error ?? r.body?.response?.message ?? r.body?.texto ?? JSON.stringify(r.body).slice(0, 200);
const exige = async () => { const c = await getConfig(); if (!c.ativo) throw new AppError(422, 'O WhatsApp está desativado. Ative em Outros ▸ Configuração WhatsApp.'); return c; };

const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
/** Espera a sessão ficar pronta para parear e devolve { estado, qr }: pede o QR até sair (a Evolution só o gera ao "conectar"; o WAHA leva alguns segundos). */
async function preparaQr(tentativas = 12) {
  let s = null;
  for (let i = 0; i < tentativas; i++) {
    s = await status().catch(() => null);
    if (s?.estado === 'conectado') return { ...s, qr: null };
    const qr = await qrCode().catch(() => null);
    if (qr) return { ...(s ?? {}), estado: 'aguardando_qr', qr };
    await dorme(1500);
  }
  return { ...(s ?? { estado: 'erro' }), qr: null, aviso: 'A sessão iniciou, mas o servidor ainda não entregou o QR Code. Clique em “Verificar” em alguns segundos.' };
}

/** Cria a sessão (WAHA) ou instância (Evolution) com o nome configurado, inicia e devolve o QR Code para parear; se já existir, só inicia. */
export async function criarSessao() {
  const c = await getConfig();
  if (c.provedor === 'waha') {
    const r = await chama(c, 'POST', '/api/sessions', { name: c.sessao, start: true });
    if (r.status >= 400) { // já existe: inicia
      const s = await chama(c, 'POST', `/api/sessions/${encodeURIComponent(c.sessao)}/start`, {});
      if (s.status >= 400 && s.status !== 422) throw new AppError(502, `WAHA recusou criar/iniciar a sessão (HTTP ${r.status}): ${motivo(r)}`);
    }
  } else {
    const r = await chama(c, 'POST', '/instance/create', { instanceName: c.sessao, integration: 'WHATSAPP-BAILEYS', qrcode: true });
    if (r.status >= 400 && ![403, 409].includes(r.status)) throw new AppError(502, `Evolution recusou criar a instância (HTTP ${r.status}): ${motivo(r)}`);
  }
  return preparaQr();
}

/** { estado: 'conectado'|'aguardando_qr'|'iniciando'|'parado'|'inexistente'|'erro', bruto } */
async function statusReal(timeoutMs) {
  const c = await getConfig();
  if (c.provedor === 'waha') {
    const r = await chama(c, 'GET', `/api/sessions/${encodeURIComponent(c.sessao)}`, undefined, {}, timeoutMs);
    if (r.status === 404) return { estado: 'inexistente', provedor: c.provedor, sessao: c.sessao };
    if (r.status >= 400) throw new AppError(502, `WAHA respondeu HTTP ${r.status}: ${motivo(r)}`);
    const st = String(r.body?.status ?? '').toUpperCase();
    return { estado: ({ WORKING: 'conectado', SCAN_QR_CODE: 'aguardando_qr', STARTING: 'iniciando', STOPPED: 'parado', FAILED: 'erro' })[st] ?? 'erro', detalhe: st, provedor: c.provedor, sessao: c.sessao, numero: r.body?.me?.id ?? null };
  }
  const r = await chama(c, 'GET', `/instance/connectionState/${encodeURIComponent(c.sessao)}`, undefined, {}, timeoutMs);
  if (r.status === 404) return { estado: 'inexistente', provedor: c.provedor, sessao: c.sessao };
  if (r.status >= 400) throw new AppError(502, `Evolution respondeu HTTP ${r.status}: ${motivo(r)}`);
  const st = String(r.body?.instance?.state ?? r.body?.state ?? '').toLowerCase();
  return { estado: ({ open: 'conectado', connecting: 'aguardando_qr', close: 'parado' })[st] ?? 'erro', detalhe: st, provedor: c.provedor, sessao: c.sessao };
}

// Sondagem automática do ícone do topo (a cada 30 s por tela aberta): espera pouco e, se a rede caiu, não insiste por 45 s —
// antes cada sondagem esperava até 25 s sem internet e empilhava conexões/consultas de DNS no servidor.
let zapSemRedeEm = 0;
export async function status({ rapido = false } = {}) {
  if (!rapido) return statusReal(25000);
  if (Date.now() - zapSemRedeEm < 45000) throw new AppError(502, 'WhatsApp sem resposta (nova tentativa em instantes).');
  try { return await statusReal(4000); } catch (e) { zapSemRedeEm = Date.now(); throw e; }
}

/** QR Code para ler no celular (data URL de imagem) ou null se já estiver conectado. */
export async function qrCode() {
  const c = await getConfig();
  if (c.provedor === 'waha') {
    const r = await chama(c, 'GET', `/api/${encodeURIComponent(c.sessao)}/auth/qr`);
    if (r.status >= 400) return null;
    return r.body?.data ? `data:${r.body.mimetype || 'image/png'};base64,${r.body.data}` : null;
  }
  const r = await chama(c, 'GET', `/instance/connect/${encodeURIComponent(c.sessao)}`);
  if (r.status >= 400) throw new AppError(502, `Evolution não entregou o QR Code (HTTP ${r.status}): ${motivo(r)}`);
  const b64 = r.body?.base64; return b64 ? (String(b64).startsWith('data:') ? b64 : `data:image/png;base64,${b64}`) : null;
}

export async function desconectar() {
  const c = await getConfig();
  const r = c.provedor === 'waha' ? await chama(c, 'POST', `/api/sessions/${encodeURIComponent(c.sessao)}/logout`, {}) : await chama(c, 'DELETE', `/instance/logout/${encodeURIComponent(c.sessao)}`);
  if (r.status >= 400) throw new AppError(502, `Não foi possível desconectar (HTTP ${r.status}): ${motivo(r)}`);
}

/** Reinicia a sessão (WAHA: restart; Evolution: restart da instância) sem apagar o pareamento. */
export async function reiniciar() {
  const c = await getConfig(); const n = encodeURIComponent(c.sessao);
  const r = c.provedor === 'waha' ? await chama(c, 'POST', `/api/sessions/${n}/restart`, {}) : await chama(c, 'PUT', `/instance/restart/${n}`, {});
  if (r.status === 404) return criarSessao();
  if (r.status >= 400) throw new AppError(502, `Não foi possível reiniciar a sessão (HTTP ${r.status}): ${motivo(r)}`);
  return preparaQr();
}

/** Trocar o número: desloga o WhatsApp atual, reinicia a sessão e devolve o QR Code novo. */
export async function trocarNumero() {
  const c = await getConfig(); const n = encodeURIComponent(c.sessao);
  const r = c.provedor === 'waha' ? await chama(c, 'POST', `/api/sessions/${n}/logout`, {}) : await chama(c, 'DELETE', `/instance/logout/${n}`);
  if (r.status >= 500) throw new AppError(502, `Não foi possível desconectar o número atual (HTTP ${r.status}): ${motivo(r)}`);
  if (c.provedor === 'waha') { // após o logout a sessão fica parada (ou deixa de existir): inicia, ou cria se preciso
    const st = await chama(c, 'POST', `/api/sessions/${n}/start`, {});
    if (st.status >= 400 && st.status !== 422) return criarSessao();
  }
  return c.provedor === 'waha' ? preparaQr() : criarSessao();
}

export async function enviarTexto(numero, texto, { abertura = true } = {}) {
  const c = await exige(); const n = normalizaNumero(numero);
  if (abertura && await enviaAbertura(c, n, texto)) return { ok: true, numero: n, junto: true }; // imagem + texto numa mensagem só
  const r = c.provedor === 'waha' ? await chama(c, 'POST', '/api/sendText', { session: c.sessao, chatId: `${n}@c.us`, text: texto })
    : await chama(c, 'POST', `/message/sendText/${encodeURIComponent(c.sessao)}`, { number: n, text: texto });
  if (r.status >= 400) throw new AppError(502, `O WhatsApp recusou a mensagem (HTTP ${r.status}): ${motivo(r)}`);
  return { ok: true, numero: n };
}

export async function enviarArquivo(numero, buffer, nomeArquivo, mimetype, legenda) {
  const c = await exige(); const n = normalizaNumero(numero); const data = buffer.toString('base64');
  const r = c.provedor === 'waha'
    ? await chama(c, 'POST', '/api/sendFile', { session: c.sessao, chatId: `${n}@c.us`, file: { mimetype, filename: nomeArquivo, data }, caption: legenda })
    : await chama(c, 'POST', `/message/sendMedia/${encodeURIComponent(c.sessao)}`, { number: n, mediatype: 'document', mimetype, fileName: nomeArquivo, caption: legenda, media: data });
  if (r.status >= 400) throw new AppError(502, `O WhatsApp recusou o arquivo (HTTP ${r.status}): ${motivo(r)}`);
  return { ok: true, numero: n };
}
export const enviarPdf = (numero, buffer, nomeArquivo, legenda) => enviarArquivo(numero, buffer, nomeArquivo, 'application/pdf', legenda);

/** Imagem PNG (ex.: o cupom da NFC-e desenhado no navegador). */
export async function enviarImagem(numero, buffer, nomeArquivo, legenda, { abertura = true } = {}) {
  const c = await exige(); const n = normalizaNumero(numero); const data = buffer.toString('base64');
  if (abertura) await enviaAbertura(c, n);
  const r = c.provedor === 'waha'
    ? await chama(c, 'POST', '/api/sendImage', { session: c.sessao, chatId: `${n}@c.us`, file: { mimetype: 'image/png', filename: nomeArquivo, data }, caption: legenda })
    : await chama(c, 'POST', `/message/sendMedia/${encodeURIComponent(c.sessao)}`, { number: n, mediatype: 'image', mimetype: 'image/png', fileName: nomeArquivo, caption: legenda, media: data });
  if (r.status >= 400) throw new AppError(502, `O WhatsApp recusou a imagem (HTTP ${r.status}): ${motivo(r)}`);
  return { ok: true, numero: n };
}

const moeda = (v) => `R$ ${Number(v || 0).toFixed(2).replace('.', ',')}`;
/** Texto do recibo da venda (usa os dados da NFC-e autorizada quando houver; senão, os itens da venda). */
export function textoRecibo({ venda, cupom, final }) {
  const itens = cupom?.itens?.length ? cupom.itens.map((i) => ({ d: i.descricao, q: i.qtde, v: i.total })) : venda.itens.map((i) => ({ d: i.descricao, q: i.qtde, v: i.valor }));
  const l = [`*${cupom?.emitente?.fantasia || cupom?.emitente?.nome || 'Levpão'}*`, venda.id ? `Venda nº ${venda.id}` : 'Cupom fiscal (NFC-e)', ''];
  for (const i of itens) l.push(`${String(i.q).replace('.', ',')} × ${i.d} — ${moeda(i.v)}`);
  l.push('', `*Total: ${moeda(cupom?.total ?? venda.total)}*`);
  if (cupom?.numero) l.push(`NFC-e ${cupom.serie}/${cupom.numero}${cupom.ambiente === 'homologacao' ? ' (homologação — sem valor fiscal)' : ''}`);
  if (cupom?.urlChave) l.push(`Consulte: ${cupom.urlChave}`);
  if (final) l.push('', final);
  return l.join('\n');
}
