import { reducaoIcmsNfe } from './geraFatura.js';

// Relatório SOMENTE LEITURA: o ICMS que saiu destacado no XML autorizado × o ICMS devido pela regra correta (CST 20, base reduzida),
// para o contador decidir o que fazer (nota complementar, estorno, etc.). Nada é emitido nem alterado.
const tag = (s, t) => { const m = new RegExp(`<${t}(?:\\s[^>]*)?>([^<]*)</${t}>`, 'i').exec(s ?? ''); return m ? m[1].trim() : ''; };
const bloco = (s, t) => { const m = new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'i').exec(s ?? ''); return m ? m[1] : ''; };
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Itens do XML com o que foi destacado de ICMS. */
export function itensIcmsDoXml(xml) {
  const out = [];
  for (const m of String(xml).matchAll(/<det\s[^>]*nItem="?(\d+)"?[^>]*>([\s\S]*?)<\/det>/gi)) {
    const prod = bloco(m[2], 'prod'); const icms = bloco(bloco(m[2], 'imposto'), 'ICMS');
    out.push({ item: Number(m[1]), cfop: tag(prod, 'CFOP'), codigo: tag(prod, 'cProd'), descricao: tag(prod, 'xProd'), vProd: num(tag(prod, 'vProd')), vDesc: num(tag(prod, 'vDesc')),
      cst: tag(icms, 'CST'), vBC: num(tag(icms, 'vBC')), pICMS: num(tag(icms, 'pICMS')), vICMS: num(tag(icms, 'vICMS')), pRedBC: num(tag(icms, 'pRedBC')) });
  }
  return out;
}
/** Totais de ICMS que a nota realmente declarou (ICMSTot do XML autorizado). */
export const totaisIcmsDoXml = (xml) => { const t = bloco(xml, 'ICMSTot'); return { vBC: num(tag(t, 'vBC')), vICMS: num(tag(t, 'vICMS')), vNF: num(tag(t, 'vNF')) }; };
export const cabecaDoXml = (xml) => ({ finNFe: tag(xml, 'finNFe'), tpNF: tag(xml, 'tpNF') });

/** Devido pela regra correta para um item, dado o Código de tributação (tb_tributos) do produto. null = item fora do escopo (não é CST 20 com redução). */
export function devidoDoItem(it, t) {
  if (!t || String(t.sit_trib ?? '').replace(/\D/g, '').replace(/^0+(\d)/, '$1') !== '20') return null;
  const red = Math.min(reducaoIcmsNfe(t), 99.99);
  const aliq = num(t.aliq_icms);
  if (!(red > 0) || !(aliq > 0)) return null;
  const base = r2((it.vProd - it.vDesc) * (1 - red / 100));
  return { red, aliq, base, icms: r2((base * aliq) / 100) };
}

/** Diferença por item; só entra o que foi destacado a MENOS (diferença >= 1 centavo). */
export function diferencasDoXml(xml, tributosPorCodigo, { codigos = null } = {}) {
  const cab = cabecaDoXml(xml);
  if (cab.finNFe && cab.finNFe !== '1') return { ignorada: `finalidade ${cab.finNFe}`, itens: [] };
  if (cab.tpNF && cab.tpNF !== '1') return { ignorada: 'nota de entrada', itens: [] };
  const itens = [];
  for (const it of itensIcmsDoXml(xml)) {
    if (codigos && !codigos.includes(it.codigo)) continue;
    const d = devidoDoItem(it, tributosPorCodigo.get(it.codigo));
    if (!d) continue;
    const difIcms = r2(d.icms - it.vICMS); const difBase = r2(d.base - it.vBC);
    if (difIcms >= 0.01) itens.push({ ...it, devidoBase: d.base, devidoIcms: d.icms, devidoRed: d.red, devidoAliq: d.aliq, difBase, difIcms });
  }
  return { itens };
}


const normCst = (v) => String(v ?? '').replace(/\D/g, '').replace(/^0+(\d)/, '$1'); // '00'->'0', '020'->'20'
const op3 = (cfop) => String(cfop ?? '').replace(/\D/g, '').slice(1); // ignora o 1º dígito (5 dentro / 6 fora do estado)

/** ICMS devido pelo cadastro atual (corrigido): CST 20 (base reduzida) e CST 00 (integral). Outros CSTs: null (só se compara o CST). */
export function devidoGeral(it, t) {
  const d20 = devidoDoItem(it, t); if (d20) return d20;
  if (!t || normCst(t.sit_trib) !== '0') return null;
  const aliq = num(t.aliq_icms); if (!(aliq > 0)) return null;
  const base = r2(it.vProd - it.vDesc);
  return { red: 0, aliq, base, icms: r2((base * aliq) / 100) };
}

/** Cadastro CST 20 sem "Red. base (cálc.)" cai na "Red. ICMS NF-e" (red_aliq, em geral 100) e a base some (~R$ 0,01): o "devido" calculado não vale. */
const cadastroSuspeito = (t) => normCst(t?.sit_trib) === '20' && (!(num(t.red_b_c_icms) > 0) || reducaoIcmsNfe(t) >= 90);

/** Ação sugerida para um item, comparando o XML emitido com o cadastro corrigido.
 *  O CFOP NÃO decide nada: ele é da nota (5102/6102 conforme o cliente), não do cadastro do produto (5101); só é informado. */
export function classificaItem(it, t, d) {
  const cstXml = normCst(it.cst); const cstOk = normCst(t.sit_trib);
  const cstDif = !!cstOk && cstXml !== cstOk;
  const cfopDif = !!op3(t.cfop) && !!op3(it.cfop) && op3(t.cfop) !== op3(it.cfop);
  const difIcms = d ? r2(d.icms - it.vICMS) : 0; const difBase = d ? r2(d.base - it.vBC) : 0;
  let acao = null; let motivo = '';
  if (cadastroSuspeito(t)) { acao = 'CADASTRO'; motivo = 'Cadastro do produto inconsistente: CST 20 sem "Red. base (cálc.)" (usaria a Red. ICMS NF-e = 100 e a base ficaria ~R$ 0,01). Corrija o cadastro antes de decidir.'; }
  else if (d && difIcms <= -0.01) { acao = 'A_MAIS'; motivo = 'ICMS destacado a MAIS: complementar não serve (cancelar/devolver e reemitir, ou restituição)'; }
  else if (cstDif && d && difIcms >= 0.01) { acao = 'COMPLEMENTAR_CST'; motivo = `ICMS a menos e CST emitido ${it.cst} × correto ${t.sit_trib}: complementar cobre o imposto, o CST da original segue errado (contador)`; }
  else if (cstDif) { acao = 'CONFERIR_CST'; motivo = `CST emitido ${it.cst} × correto ${t.sit_trib} com ICMS sem diferença: CC-e ou devolução/reemissão (contador)`; }
  else if (d && difIcms >= 0.01) { acao = 'COMPLEMENTAR'; motivo = 'ICMS destacado a menos com CST correto: complementar de ICMS'; }
  return acao ? { acao, motivo, idTributo: t.id ?? null, tributoDescricao: t.descricao ?? '', redBCadastro: t.red_b_c_icms ?? null, redAliqCadastro: t.red_aliq ?? null, cfopDivergente: cfopDif, cstXml: it.cst, cstCorreto: t.sit_trib ?? '', cfopXml: it.cfop, cfopCorreto: t.cfop ?? '', difIcms, difBase, devidoBase: d?.base ?? null, devidoIcms: d?.icms ?? null, devidoRed: d?.red ?? null, devidoAliq: d?.aliq ?? null } : null;
}
const PESO = { CADASTRO: 6, A_MAIS: 4, CONFERIR_CST: 3, COMPLEMENTAR_CST: 2, COMPLEMENTAR: 1 };
export const acaoDaNota = (itens, status) => (['DEVOLVIDA', 'DEVOLVIDO'].includes(status) ? 'JA_DEVOLVIDA' : itens.reduce((a, i) => (PESO[i.acao] > (PESO[a] ?? 0) ? i.acao : a), null));

/** Análise completa de uma nota: itens que divergem do cadastro corrigido (a menos, a mais, CST, CFOP). */
export function analiseDoXml(xml, tributosPorCodigo, { codigos = null } = {}) {
  const cab = cabecaDoXml(xml);
  if (cab.finNFe && cab.finNFe !== '1') return { ignorada: `finalidade ${cab.finNFe}`, itens: [] };
  if (cab.tpNF && cab.tpNF !== '1') return { ignorada: 'nota de entrada', itens: [] };
  const itens = [];
  for (const it of itensIcmsDoXml(xml)) {
    if (codigos && !codigos.includes(it.codigo)) continue;
    const t = tributosPorCodigo.get(it.codigo); if (!t) continue;
    const c = classificaItem(it, t, devidoGeral(it, t));
    if (c) itens.push({ ...it, ...c });
  }
  return { itens };
}

/** `obterXml(nota)` devolve o XML autorizado (Buffer/texto) — do disco ou buscando na API — ou null. */
export async function relatorioDiferencaIcms(db, { inicio, fim, codigos = null, obterXml, limite = 5000, analise = false } = {}) {
  const [notas] = await db.query(
    `select id, nfe_numero, nfe_serie, nfe_chave, data_emissao, cliente_razao_social, status_e, nfe_xml_file, nfe_xml_app from tb_nfe
      where status_e in ('AUTORIZADA', 'DEVOLVIDA', 'DEVOLVIDO') and data_emissao between ? and ? order by data_emissao, id limit ?`, [inicio, fim, Math.min(Number(limite) || 5000, 20000)]);
  const [trib] = await db.query('select p.codigo, t.* from tb_produtos p join tb_tributos t on t.id = p.id_tributos');
  const mapa = new Map(trib.map((t) => [String(t.codigo), t]));
  const r = { periodo: { inicio, fim }, notasLidas: 0, semArquivo: 0, notas: [], totais: { notas: 0, itens: 0, difBase: 0, difIcms: 0, aMais: 0, porAcao: {} } };
  // complementares já geradas para estas notas (pela chave referenciada); coluna ausente = nenhuma ainda
  const compl = new Map();
  try {
    const chaves = notas.map((n) => n.nfe_chave).filter(Boolean);
    if (chaves.length) {
      const [cs] = await db.query("select r.refNFe, x.id, x.nfe_numero, x.status_e from tb_nfe_referencia r join tb_nfe x on x.id = r.id_nfe where x.nfe_finalidade = 2 and x.status_e <> 'CANCELADA' and r.refNFe in (?) order by x.id", [chaves]);
      for (const c of cs) compl.set(String(c.refNFe), { id: c.id, numero: c.nfe_numero || null, status: c.status_e });
    }
  } catch { /* sem a coluna nfe_finalidade */ }
  const LOTE = 4; // buscas em paralelo (a API é chamada quando o arquivo não está no disco)
  const xmls = new Array(notas.length);
  for (let i = 0; i < notas.length; i += LOTE) {
    await Promise.all(notas.slice(i, i + LOTE).map(async (n, k) => { try { const b = await obterXml(n); xmls[i + k] = b?.length ? String(b.toString('utf8')) : null; } catch { xmls[i + k] = null; } }));
  }
  for (const [idx, n] of notas.entries()) {
    const xml = xmls[idx];
    if (!xml) { r.semArquivo += 1; continue; }
    r.notasLidas += 1;
    const { itens } = (analise ? analiseDoXml : diferencasDoXml)(xml, mapa, { codigos });
    if (!itens.length) continue;
    // análise: "Dif." = só o que a complementar leva (itens com ICMS a menos e devido calculável); o ICMS destacado a MAIS em outros itens da mesma nota
    // não abate (complementar só soma) e aparece à parte em `aMais`. Antes a soma misturava os sinais e não batia com o DANFE da complementar.
    const compl_ = analise ? itens.filter((i) => ['COMPLEMENTAR', 'COMPLEMENTAR_CST'].includes(i.acao) && i.difIcms >= 0.01 && i.devidoIcms != null) : itens;
    const difIcms = r2(compl_.reduce((s, i) => s + i.difIcms, 0)); const difBase = r2(compl_.reduce((s, i) => s + i.difBase, 0));
    const aMais = analise ? r2(itens.filter((i) => i.acao === 'A_MAIS').reduce((s, i) => s - i.difIcms, 0)) : 0;
    r.notas.push({ id: n.id, numero: n.nfe_numero, serie: n.nfe_serie, chave: n.nfe_chave, emissao: n.data_emissao, cliente: n.cliente_razao_social, difBase, difIcms, aMais, xmlTotais: totaisIcmsDoXml(xml), complementar: compl.get(String(n.nfe_chave)) ?? null, status: n.status_e, ...(analise ? { acao: acaoDaNota(itens, n.status_e) } : {}), itens });
    if (analise) { const a = r.notas.at(-1).acao; r.totais.porAcao[a] = (r.totais.porAcao[a] ?? 0) + 1; }
    r.totais.notas += 1; r.totais.itens += itens.length; r.totais.difBase = r2(r.totais.difBase + difBase); r.totais.difIcms = r2(r.totais.difIcms + difIcms); r.totais.aMais = r2(r.totais.aMais + aMais);
  }
  return r;
}
