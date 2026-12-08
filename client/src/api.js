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
async function req1(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(lerDispositivo() ? { 'x-dispositivo': lerDispositivo() } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw Object.assign(new Error('Sem comunicação com o servidor (a API pode estar reiniciando). Tente de novo em instantes.'), { status: 0, rede: true }); }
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
