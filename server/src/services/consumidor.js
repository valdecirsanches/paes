import { pool } from '../db.js';
import { cpfCnpjValido } from './nfce.js';

const dig = (v) => String(v ?? '').replace(/\D/g, '');

/**
 * Nome do consumidor pelo CPF/CNPJ digitado no PDV. Ordem: vendas anteriores do PDV → cadastro de clientes (CNPJ/CPF) →
 * só para CNPJ, a BrasilAPI (dados públicos da Receita). Para CPF não há consulta pública gratuita: só o que o sistema já conhece.
 * Nunca lança erro: sem resposta, devolve { nome: '' } e a venda segue.
 */
export async function nomeDoDocumento(doc, f = fetch) {
  const d = dig(doc);
  if (![11, 14].includes(d.length) || !cpfCnpjValido(d)) return { valido: false, nome: '', fonte: null };
  try {
    const [[v]] = await pool.query("select consumidor from tb_pdv_venda where cpf = ? and consumidor is not null and consumidor <> '' order by id desc limit 1", [d]);
    if (v?.consumidor) return { valido: true, nome: v.consumidor, fonte: 'vendas anteriores' };
  } catch { /* tabela ainda não existe */ }
  try {
    const [[c]] = await pool.query("select razao_social from tb_clientes where replace(replace(replace(replace(cnpj, '.', ''), '-', ''), '/', ''), ' ', '') = ? limit 1", [d]);
    if (c?.razao_social) return { valido: true, nome: c.razao_social, fonte: 'cadastro de clientes' };
  } catch { /* sem cadastro */ }
  let falhas = [];
  if (d.length === 14) {
    const r = await consultaCnpjPublico(d, f);
    if (r.nome) return { valido: true, nome: r.nome, fantasia: r.fantasia, situacao: r.situacao, fonte: r.fonte };
    falhas = r.tentativas;
  }
  return { valido: true, nome: '', fonte: null, aviso: d.length === 11 ? 'CPF: não há consulta pública gratuita; digite o nome se quiser.' : `Não consegui consultar o CNPJ — ${falhas.join(' | ') || 'sem resposta'}.`, falhas };
}

const TIMEOUT_MS = 8000;
const CACHE_MS = 24 * 60 * 60 * 1000;
const cache = new Map();
const up = (v) => String(v ?? '').trim().toUpperCase();
const doBrasil = (x) => ({ nome: x.razao_social, fantasia: x.nome_fantasia, situacao: up(x.descricao_situacao_cadastral) });
const FONTES = [
  ['BrasilAPI', (c) => `https://brasilapi.com.br/api/cnpj/v1/${c}`, doBrasil],
  ['Minha Receita', (c) => `https://minhareceita.org/${c}`, doBrasil],
  ['OpenCNPJ', (c) => `https://api.opencnpj.org/${c}`, (x) => ({ nome: x.razao_social, fantasia: x.nome_fantasia, situacao: up(x.situacao_cadastral) })],
  ['CNPJá', (c) => `https://open.cnpja.com/office/${c}`, (x) => ({ nome: x.company?.name, fantasia: x.alias, situacao: up(x.status?.text) })],
  ['CNPJ.ws', (c) => `https://publica.cnpj.ws/cnpj/${c}`, (x) => ({ nome: x.razao_social, fantasia: x.estabelecimento?.nome_fantasia, situacao: up(x.estabelecimento?.situacao_cadastral) })],
  ['ReceitaWS', (c) => `https://receitaws.com.br/v1/cnpj/${c}`, (x) => (String(x.status).toUpperCase() === 'ERROR' ? { erro: x.message || 'recusado' } : { nome: x.nome, fantasia: x.fantasia, situacao: up(x.situacao) })],
];

/** Consulta as seis bases públicas AO MESMO TEMPO e usa a primeira que responder com nome (cache de 24 h). Devolve o motivo de cada tentativa. */
export async function consultaCnpjPublico(cnpj, f = fetch) {
  const em = cache.get(cnpj); if (em && Date.now() - em.t < CACHE_MS) return em.v;
  const tentativas = [];
  const r = await new Promise((resolve) => {
    let pend = FONTES.length; let feito = false;
    for (const [nome, url, le] of FONTES) {
      (async () => {
        const res = await f(url(cnpj), { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/json', 'User-Agent': 'LevpaoAdmin/1.0' } });
        if (res.status === 404) { tentativas.push(`${nome}: CNPJ não encontrado`); return; }
        if (res.status === 429) { tentativas.push(`${nome}: limite de consultas`); return; }
        if (!res.ok) { tentativas.push(`${nome}: HTTP ${res.status}`); return; }
        const x = le(await res.json());
        if (x.erro) { tentativas.push(`${nome}: ${x.erro}`); return; }
        if (!String(x.nome ?? '').trim()) { tentativas.push(`${nome}: resposta sem nome`); return; }
        tentativas.push(`${nome}: ok`);
        if (!feito) { feito = true; resolve({ nome: String(x.nome).trim(), fantasia: x.fantasia || '', situacao: x.situacao || '', fonte: nome }); }
      })().catch((e) => {
        const causa = e.cause?.code || e.code || (e.name === 'TimeoutError' ? `sem resposta em ${TIMEOUT_MS / 1000}s` : e.message);
        tentativas.push(`${nome}: ${/ENOTFOUND|EAI_AGAIN/.test(causa) ? 'servidor sem acesso à internet/DNS' : causa}`);
      }).finally(() => { pend -= 1; if (!pend && !feito) { feito = true; resolve(null); } });
    }
  });
  const v = r ? { ...r, tentativas } : { nome: '', tentativas };
  if (r) cache.set(cnpj, { t: Date.now(), v });
  return v;
}
