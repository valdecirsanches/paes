import { criaMonitor, passageiro } from './lib/conexao.js';
// Número do dispositivo: cópia no armazenamento do site; vai em todo pedido (x-dispositivo) para o servidor restaurar o cookie se ele for apagado.
const CHAVE_DISP = 'paes_dispositivo';
export const guardaDispositivo = (c) => { try { if (c) localStorage.setItem(CHAVE_DISP, c); } catch { /* sem armazenamento */ } };
const lerDispositivo = () => { try { return localStorage.getItem(CHAVE_DISP) || ''; } catch { return ''; } };
try { navigator.storage?.persist?.(); } catch { /* opcional: pede ao navegador para não apagar os dados do site */ }
// Internet lenta + vários cliques: um pedido IDÊNTICO (mesmo método, caminho e corpo) ainda em andamento não é reenviado; quem clicou de novo
// recebe a mesma resposta. Assim os cliques repetidos não viram dezenas de gravações/consultas que "chegam todas de uma vez".
const emAndamento = new Map();
function req(method, path, body) {
  const chave = `${method} ${path} ${body === undefined ? '' : JSON.stringify(body)}`;
  const atual = emAndamento.get(chave);
  if (atual) return atual;
  const p = req1(method, path, body).finally(() => emAndamento.delete(chave));
  emAndamento.set(chave, p);
  return p;
}
// Saúde da conexão: pedidos lentos ou que falham por rede/5xx acendem o aviso "servidor instável" (AvisoConexao) e, quando volta, as telas recarregam.
export const conexao = criaMonitor();
let ultimoAviso = 'ok';
const avisa = () => {
  const e = conexao.estado();
  if (e !== ultimoAviso) { ultimoAviso = e; window.dispatchEvent(new CustomEvent('conexao-estado', { detail: e })); }
};
let sondando = false;
async function sondaSaude() { // com falha, pergunta ao /api/health a cada 4 s até o servidor responder
  if (sondando) return; sondando = true;
  try {
    while (conexao.falhou()) {
      await new Promise((r) => setTimeout(r, 4000));
      try {
        const c = new AbortController(); const t = setTimeout(() => c.abort(), 6000);
        const r = await fetch('/api/health', { signal: c.signal }); clearTimeout(t);
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok !== false && conexao.marcaOk()) { window.dispatchEvent(new Event('conexao-restaurada')); avisa(); }
      } catch { /* continua sondando */ }
    }
  } finally { sondando = false; }
}
if (typeof window !== 'undefined') setInterval(avisa, 1000);
const TEMPO_GET = 90000; const TEMPO_OUTROS = 180000; // evita ficar esperando para sempre: depois disso avisa em vez de deixar a tela em branco
async function req1(method, path, body) {
  for (let tentativa = 0; ; tentativa += 1) {
    try { return await req0(method, path, body); } catch (e) {
      if (method === 'GET' && tentativa === 0 && passageiro(e)) { await new Promise((r) => setTimeout(r, 1200)); continue; } // leitura: repete uma vez sozinha
      throw e;
    }
  }
}
async function req0(method, path, body) {
  let res;
  const id = conexao.inicio();
  const ctl = new AbortController();
  const limite = setTimeout(() => ctl.abort(), method === 'GET' ? TEMPO_GET : TEMPO_OUTROS);
  try {
    res = await fetch(`/api${path}`, {
      method,
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', ...(lerDispositivo() ? { 'x-dispositivo': lerDispositivo() } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    clearTimeout(limite);
    conexao.fim(id, false); avisa(); sondaSaude();
    throw Object.assign(new Error(e?.name === 'AbortError' ? 'O servidor demorou demais para responder. Aguarde um instante e tente de novo.' : 'Sem comunicação com o servidor (a API pode estar reiniciando). Tente de novo em instantes.'), { status: 0, rede: true });
  }
  clearTimeout(limite);
  const vivo = ![502, 503, 504].includes(res.status);
  if (conexao.fim(id, vivo) === 'restaurada') window.dispatchEvent(new Event('conexao-restaurada'));
  if (!vivo) sondaSaude();
  avisa();
  const data = await res.json().catch(() => ({}));
  api.ultimoTiming = res.headers.get('server-timing') || '';
  if (path === '/dispositivo' && data.codigo) guardaDispositivo(data.codigo); // guarda a cópia do número
  if (res.status === 401 && data.login) window.dispatchEvent(new Event('sessao-expirada'));
  if (res.status === 403 && data.code === 'DISPOSITIVO_NAO_HABILITADO') window.dispatchEvent(new CustomEvent('dispositivo-bloqueado', { detail: data }));
  if (!res.ok) throw Object.assign(new Error(data.message || 'Erro inesperado.'), { status: res.status, data });
  // faturar/gerar/emitir/cancelar mexem nas notas: avisa as outras telas abertas (ex.: Nota Fiscal Eletrônica) para recarregarem
  if (method !== 'GET' && /^\/(faturamento|nfe|comandas)/.test(path)) window.dispatchEvent(new CustomEvent('nfe-alterada', { detail: { path } }));
  return data;
}
/** Envia um arquivo como corpo binário (ex.: foto do funcionário). */
async function upload(path, file) {
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...(lerDispositivo() ? { 'x-dispositivo': lerDispositivo() } : {}) }, body: file });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.login) window.dispatchEvent(new Event('sessao-expirada'));
  if (!res.ok) throw Object.assign(new Error(data.message || 'Erro inesperado.'), { status: res.status, data });
  return data;
}
/** Envia um arquivo grande como corpo binário COM progresso (XMLHttpRequest; o fetch não informa o andamento do envio). */
function uploadProgresso(path, file, aoProgredir) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api${path}`);
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    const d = lerDispositivo(); if (d) x.setRequestHeader('x-dispositivo', d);
    x.upload.onprogress = (e) => { if (e.lengthComputable) aoProgredir?.(e.loaded, e.total); };
    x.onload = () => {
      let data = {}; try { data = JSON.parse(x.responseText); } catch { /* sem corpo */ }
      if (x.status === 401 && data.login) window.dispatchEvent(new Event('sessao-expirada'));
      if (x.status >= 200 && x.status < 300) resolve(data); else reject(Object.assign(new Error(data.message || 'Erro inesperado.'), { status: x.status }));
    };
    x.onerror = () => reject(new Error('Sem comunicação com o servidor durante o envio.'));
    x.send(file);
  });
}
/** Baixa uma imagem da API (com o número do dispositivo no cabeçalho, que o CSS/<img> não enviam) e devolve uma URL local; null se falhar. */
export async function imagemApi(path) {
  try {
    const res = await fetch(`/api${path}`, { headers: lerDispositivo() ? { 'x-dispositivo': lerDispositivo() } : {} });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  } catch { return null; }
}
/** POST que devolve áudio (narração): URL local do MP3, ou lança o erro da API. */
export async function audioApi(path, body) {
  const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(lerDispositivo() ? { 'x-dispositivo': lerDispositivo() } : {}) }, body: JSON.stringify(body) });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw Object.assign(new Error(d.message || 'Erro inesperado.'), { status: res.status }); }
  return URL.createObjectURL(await res.blob());
}
export const api = {
  upload,
  uploadProgresso,
  get: (p) => req('GET', p),
  post: (p, b = {}) => req('POST', p, b),
  put: (p, b) => req('PUT', p, b),
  patch: (p, b) => req('PATCH', p, b),
  del: (p) => req('DELETE', p),
};
