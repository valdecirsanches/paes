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
    out.push({ item: Number(m[1]), codigo: tag(prod, 'cProd'), descricao: tag(prod, 'xProd'), vProd: num(tag(prod, 'vProd')), vDesc: num(tag(prod, 'vDesc')),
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

/** `obterXml(nota)` devolve o XML autorizado (Buffer/texto) — do disco ou buscando na API — ou null. */
export async function relatorioDiferencaIcms(db, { inicio, fim, codigos = null, obterXml, limite = 5000 } = {}) {
  const [notas] = await db.query(
    `select id, nfe_numero, nfe_serie, nfe_chave, data_emissao, cliente_razao_social, nfe_xml_file, nfe_xml_app from tb_nfe
      where status_e in ('AUTORIZADA', 'DEVOLVIDA', 'DEVOLVIDO') and data_emissao between ? and ? order by data_emissao, id limit ?`, [inicio, fim, Math.min(Number(limite) || 5000, 20000)]);
  const [trib] = await db.query('select p.codigo, t.* from tb_produtos p join tb_tributos t on t.id = p.id_tributos');
  const mapa = new Map(trib.map((t) => [String(t.codigo), t]));
  const r = { periodo: { inicio, fim }, notasLidas: 0, semArquivo: 0, notas: [], totais: { notas: 0, itens: 0, difBase: 0, difIcms: 0 } };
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
    const { itens } = diferencasDoXml(xml, mapa, { codigos });
    if (!itens.length) continue;
    const difIcms = r2(itens.reduce((s, i) => s + i.difIcms, 0)); const difBase = r2(itens.reduce((s, i) => s + i.difBase, 0));
    r.notas.push({ id: n.id, numero: n.nfe_numero, serie: n.nfe_serie, chave: n.nfe_chave, emissao: n.data_emissao, cliente: n.cliente_razao_social, difBase, difIcms, xmlTotais: totaisIcmsDoXml(xml), complementar: compl.get(String(n.nfe_chave)) ?? null, itens });
    r.totais.notas += 1; r.totais.itens += itens.length; r.totais.difBase = r2(r.totais.difBase + difBase); r.totais.difIcms = r2(r.totais.difIcms + difIcms);
  }
  return r;
}
