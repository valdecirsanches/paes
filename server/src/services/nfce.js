import { pool } from '../db.js';
import { AppError, invalid } from '../errors.js';
import { montaJsonNfe, ieLimpa, aplicaReducaoIbs } from './nfeJson.js';
import { ncmDoTributo } from './ncm.js';
import * as api from './nfeApi.js';
import { impostos } from './geraFatura.js';

/**
 * NFC-e (modelo 65) da Programação diária, modelada no app Facil (loja física): sai pela MESMA API de emissão da NF-e
 * (POST /api/empresas/{id}/nfe com modelo 65), mesmo certificado e emitente. A série e a numeração são próprias, por ambiente.
 */
const CHAVE = 'nfce_config';
export const PADRAO = {
  ativo: false, ambiente: 'homologacao', serie: 1, proximo_homologacao: 1, proximo_producao: 1,
  csc_homologacao: '', id_csc_homologacao: '', csc_producao: '', id_csc_producao: '',
  natureza: 'VENDA AO CONSUMIDOR', cfop: '5102',
  valor_exige_documento: 10000, exigir_dados_cartao: false, maquininhas: [],
  pedir_cpf: true, imprimir_automatico: false, mensagem_cupom: '',
};
export const FORMAS = { '01': 'Dinheiro', '03': 'Cartão de crédito', '04': 'Cartão de débito', '17': 'PIX', '05': 'Crédito loja', '15': 'Boleto', '99': 'Outros' };
const ELETRONICOS = ['03', '04', '17', '10', '11'];
const HOMOLOG_DESCRICAO = 'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
const HOMOLOG_NOME = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
const dig = (v) => String(v ?? '').replace(/\D/g, '');
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
/** A API grava o valor unitário com 3 casas (vUnCom=0.678 para 0,6775): o item é calculado já com o unitário de 3 casas, senão a SEFAZ rejeita (629). */
export const unit3 = (preco, cada) => Math.round(((Number(preco) || 0) / (Number(cada) > 0 ? Number(cada) : 1) + Number.EPSILON) * 1000) / 1000;

let pronta = null;
const garante = () => (pronta ??= (async () => {
  await pool.query('create table if not exists tb_config_app (chave varchar(60) primary key, valor text null, atualizado_em datetime null)');
  await pool.query(`create table if not exists tb_nfce (
    id int auto_increment primary key, id_status int null, id_unidade int null, data date null, numero int null, serie int null, ambiente varchar(12) null,
    status varchar(20) null, chave varchar(60) null, protocolo varchar(40) null, documento_id varchar(60) null, cpf varchar(14) null,
    total decimal(12,2) null, itens text null, pagamentos text null, resposta text null, erro text null, usuario varchar(60) null, criado_em datetime null, key (id_status)) engine=InnoDB`);
  // Tabela criada por fase anterior pode não ter todas as colunas: completa as que faltam.
  const COLS = { id_status: 'int null', id_venda: 'int null', id_unidade: 'int null', data: 'date null', numero: 'int null', serie: 'int null', ambiente: 'varchar(12) null', status: 'varchar(20) null', chave: 'varchar(60) null', protocolo: 'varchar(40) null', documento_id: 'varchar(60) null', cpf: 'varchar(14) null', total: 'decimal(12,2) null', itens: 'text null', pagamentos: 'text null', resposta: 'text null', erro: 'text null', usuario: 'varchar(60) null', criado_em: 'datetime null',
    cancelamento_justificativa: 'varchar(255) null', cancelamento_protocolo: 'varchar(40) null', cancelada_em: 'datetime null', cancelada_por: 'varchar(60) null' };
  const [ex] = await pool.query('show columns from tb_nfce');
  const tem = new Set(ex.map((c) => String(c.Field).toLowerCase()));
  for (const [c, t] of Object.entries(COLS)) if (!tem.has(c)) await pool.query(`alter table tb_nfce add column ${c} ${t}`);
})().catch((e) => { pronta = null; throw e; }));

export async function getConfig() {
  await garante();
  const [[r]] = await pool.query('select valor from tb_config_app where chave = ?', [CHAVE]);
  let v = {}; try { v = r?.valor ? JSON.parse(r.valor) : {}; } catch { v = {}; }
  return { ...PADRAO, ...v };
}
const cscDe = (cfg) => (cfg.ambiente === 'producao'
  ? { csc: String(cfg.csc_producao).trim(), idCsc: dig(cfg.id_csc_producao) } : { csc: String(cfg.csc_homologacao).trim(), idCsc: dig(cfg.id_csc_homologacao) });

/** O que falta configurar (lista vazia = pronto), como na tela do Facil. */
export async function pendencias(cfg) {
  const f = []; const amb = cfg.ambiente === 'producao' ? 'produção' : 'homologação';
  const { csc, idCsc } = cscDe(cfg);
  if (!csc) f.push(`CSC de ${amb}`);
  if (!idCsc) f.push(`ID do CSC de ${amb}`);
  if (!api.nfeApiConfigurada()) f.push('API de emissão não configurada (NFE_API_TOKEN no server/.env)');
  try {
    const [[e]] = await pool.query('select cnpj, ie, uf from tb_nfe_config limit 1');
    if (!ieLimpa(e?.ie)) f.push('Inscrição Estadual do emitente (NFe › Configurações)');
    if (dig(e?.cnpj).length !== 14) f.push('CNPJ do emitente (NFe › Configurações)');
  } catch { f.push('Dados do emitente (NFe › Configurações)'); }
  return f;
}
/** Os CSC são segredos: a tela só recebe se existem, nunca o valor. */
export const publica = ({ csc_homologacao: ch, csc_producao: cp, ...resto }) => ({ ...resto, tem_csc_homologacao: Boolean(ch), tem_csc_producao: Boolean(cp) });

export async function salvaConfig(b) {
  const n = { ...(await getConfig()) };
  const bool = (k) => { if (b[k] !== undefined) n[k] = Boolean(b[k]); };
  ['ativo', 'exigir_dados_cartao', 'pedir_cpf', 'imprimir_automatico'].forEach(bool);
  if (b.ambiente !== undefined) { if (!['homologacao', 'producao'].includes(b.ambiente)) throw invalid('Ambiente inválido.'); n.ambiente = b.ambiente; }
  if (b.serie !== undefined) { n.serie = Number(b.serie); if (!Number.isInteger(n.serie) || n.serie < 1 || n.serie > 889) throw invalid('Série inválida (1 a 889 — 890 a 999 é de uso do Fisco).'); }
  for (const k of ['proximo_homologacao', 'proximo_producao']) if (b[k] !== undefined) { n[k] = Number(b[k]); if (!Number.isInteger(n[k]) || n[k] < 1) throw invalid('Próximo número inválido.'); }
  for (const k of ['id_csc_homologacao', 'id_csc_producao']) if (b[k] !== undefined) n[k] = dig(b[k]).slice(0, 6);
  for (const k of ['csc_homologacao', 'csc_producao']) if (b[k] !== undefined && String(b[k]).trim() !== '') n[k] = String(b[k]).trim().slice(0, 64);
  if (b.natureza !== undefined) n.natureza = String(b.natureza).trim().slice(0, 60) || 'VENDA AO CONSUMIDOR';
  if (b.cfop !== undefined) { n.cfop = dig(b.cfop).slice(0, 4); if (!/^5\d{3}$/.test(n.cfop)) throw invalid('CFOP da NFC-e deve ser 5xxx (operação interna).'); }
  if (b.valor_exige_documento !== undefined) { n.valor_exige_documento = Math.max(0, Number(b.valor_exige_documento) || 0); }
  if (b.mensagem_cupom !== undefined) n.mensagem_cupom = String(b.mensagem_cupom).slice(0, 255);
  if (b.maquininhas !== undefined) {
    n.maquininhas = (Array.isArray(b.maquininhas) ? b.maquininhas : []).slice(0, 20).map((m, i) => ({ id: String(m.id || `m${i + 1}`), nome: String(m.nome ?? '').slice(0, 60), cnpj: dig(m.cnpj).slice(0, 14) })).filter((m) => m.nome || m.cnpj);
    if (n.maquininhas.some((m) => m.cnpj && m.cnpj.length !== 14)) throw invalid('O CNPJ da credenciadora deve ter 14 dígitos.');
  }
  await pool.query('insert into tb_config_app (chave, valor, atualizado_em) values (?, ?, now()) on duplicate key update valor = values(valor), atualizado_em = now()', [CHAVE, JSON.stringify(n)]);
  return n;
}

export const cpfCnpjValido = (v) => {
  const d = dig(v);
  if (!d) return true; // consumidor não identificado
  if (d.length === 11) {
    if (/^(\d)\1+$/.test(d)) return false;
    const dv = (k) => { let s = 0; for (let i = 0; i < k; i++) s += Number(d[i]) * (k + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
    return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
  }
  if (d.length === 14) {
    if (/^(\d)\1+$/.test(d)) return false;
    const dv = (k) => { let s = 0; let p = k - 7; for (let i = 0; i < k; i++) { s += Number(d[i]) * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
    return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
  }
  return false;
};

/** Itens vendáveis da diária do cliente/dia: não cancelados, com quantidade e preço. */
export async function itensDaDiaria(idStatus, c = pool) {
  const [rows] = await c.query(
    `select d.id, d.id_produto, d.produto_codigo, d.produto_descricao_expedicao as descricao, d.hora,
            (d.qtde_original + d.qtde_alterada) as qtde, d.produto_preco as preco, if(d.produto_preco_cada > 0, d.produto_preco_cada, 1) as cada,
            p.ncm, p.id_tributos
       from tb_diaria d left join tb_produtos p on p.id = d.id_produto
      where d.id_status = ? and coalesce(d.cancelado, 'False') <> 'True' order by d.hora, d.id`, [idStatus]);
  return rows.map((x) => ({ ...x, qtde: Number(x.qtde), preco: Number(x.preco), valor: r2(x.qtde * unit3(x.preco, x.cada)) })).filter((x) => x.qtde > 0 && x.preco > 0);
}

/** Itens da programação que já constam em NFC-e AUTORIZADA: Map(id do item → { id, numero, serie }). Tentativas com erro/rejeição não contam. */
export async function itensEmitidos(idStatus, c = pool) {
  await garante();
  const [rows] = await c.query("select id, numero, serie, itens from tb_nfce where id_status = ? and status = 'AUTORIZADA' order by id", [idStatus]);
  const m = new Map();
  for (const n of rows) { let ids = []; try { ids = JSON.parse(n.itens || '[]'); } catch { ids = []; } for (const i of ids) m.set(Number(i), { id: n.id, numero: n.numero, serie: n.serie }); }
  return m;
}

/** Pagamentos como o Facil envia: valores líquidos que fecham o total; cartão/PIX levam credenciadora, bandeira e autorização. */
export function normalizaPagamentos(lista, total, cfg) {
  const base = (Array.isArray(lista) && lista.length ? lista : [{ meio: '01', valor: total }]).map((p) => ({ ...p, meio: String(p.meio || '01').padStart(2, '0'), valor: r2(p.valor) }));
  if (base.some((p) => !FORMAS[p.meio] || !(p.valor > 0))) throw invalid('Forma de pagamento ou valor inválido.');
  const soma = r2(base.reduce((s, p) => s + p.valor, 0));
  if (Math.abs(soma - total) > 0.05 && soma < total) throw invalid(`Os pagamentos (R$ ${soma.toFixed(2)}) não fecham o total (R$ ${total.toFixed(2)}).`);
  base[base.length - 1].valor = r2(base[base.length - 1].valor + (total - soma)); // diferença de centavo/troco no último
  return base.map((p) => {
    const maq = (cfg.maquininhas ?? []).find((m) => m.id === p.maquininha_id);
    const eletronico = ELETRONICOS.includes(p.meio);
    if (eletronico && cfg.exigir_dados_cartao && (!maq?.cnpj || !p.bandeira || !p.autorizacao)) throw invalid('Cartão/PIX: informe maquininha, bandeira e autorização (exigido na configuração).');
    const cartao = eletronico ? { tipoIntegracao: 2, cnpjCredenciadora: maq?.cnpj || undefined, bandeira: p.bandeira || undefined, autorizacao: p.autorizacao || undefined } : null;
    return { meio: p.meio, valor: p.valor, ...(cartao ? { ...cartao, cartao } : {}), ...(p.meio === '99' ? { descricao: 'Outros' } : {}) };
  });
}

/** Corpo para a API: o mesmo da NF-e (montaJsonNfe) com os ajustes de NFC-e do Facil. */
/** Base, alíquotas e valores de ICMS/PIS/COFINS do item (mesma fórmula da NF-e); sem isso o CST 20 (redução de base) é recusado pela API. */
function impostosDoItem(i) {
  const t = i.trib; if (!t) return {};
  const x = impostos(Number(i.valor) || 0, t); const n = (v) => Number(v) || 0;
  return { red_aliq: n(t.red_aliq) > 0 ? n(t.red_aliq) : n(t.red_b_c_icms), icms_base_calculo: r2(x.bIcms), icms_aliquota: n(t.aliq_icms), icms_valor: r2(x.icms),
    valor_bc_pis_cofins: r2(x.bc), pis_aliquota: n(t.aliq_pis), pis_valor: r2(x.pis), cofins_aliquota: n(t.aliq_cofins), cofins_valor: r2(x.cofins) };
}
export function montaJsonNfce({ emi, cfg, numero, itens, cpf, nome, pagamentos, usuario, data, texto, agora = new Date() }) {
  const homolog = cfg.ambiente !== 'producao';
  const amb = homolog ? 2 : 1;
  const nfe = { nfe_serie: cfg.serie, nfe_modelo: 65, cliente_cnpj: dig(cpf), cliente_razao_social: nome || '', cliente_uf: emi.uf, cfop_codigo: cfg.cfop, cfop_descricao: cfg.natureza,
    frete_tipo: '9', forma_pagamento: pagamentos[0]?.meio ?? '01', movimento_es: '1', texto_corpo: '' };
  const its = itens.map((i) => ({ produto_codigo: i.produto_codigo, produto_descricao: i.descricao, produto_ncm: i.ncm_final, un: 'UN', qtde: i.qtde, preco: unit3(i.preco, i.cada),
    preco_total: i.valor, cfop_codigo: cfg.cfop, situacao_tributaria: i.trib?.sit_trib, cfop_cst_icms: i.trib?.sit_trib, cBenef: i.trib?.cBenef,
    cst: i.trib?.cst, cClassTrib: i.trib?.cClassTrib, pIBS: i.trib?.pIBS, pCBS: i.trib?.pCBS, ...impostosDoItem(i) }));
  const j = montaJsonNfe(nfe, its, { ...emi, nfe_configuracoes_webservice_ambiente: amb }, { numero, agora });
  j.modelo = 65; j.indicadorPresenca = 1; j.destinoOperacao = 1; j.modalidadeFrete = 9; j.consumidorFinal = true;
  for (const k of ['valorFrete', 'transportadora', 'veiculo', 'quantidadeVolumes', 'especie', 'marca', 'pesoLiquido', 'pesoBruto', 'duplicatas']) delete j[k];
  for (const it of j.itens) {
    if (/^[67]/.test(it.cfop)) it.cfop = `5${it.cfop.slice(1)}`; delete it.valorOutro;
    // SEFAZ 629: vProd = arred(qCom × vUnCom, 2) com vUnCom de 3 casas (é o que a API grava): item calculado nessa base.
    const base = itens[j.itens.indexOf(it)];
    if (base) { it.valorUnitario = unit3(base.preco, base.cada); it.valorBruto = r2(it.quantidade * it.valorUnitario); }
  }
  if (homolog && j.itens[0]) j.itens[0].descricao = HOMOLOG_DESCRICAO;
  // SEFAZ 1033: CST IBS/CBS com redução (200/210) exige o grupo de redução de alíquota — igual à NF-e.
  if (j.itens.some((i) => i.ibsCbs && ['200', '210'].includes(i.ibsCbs.cst))) aplicaReducaoIbs(j, []);
  const doc = dig(cpf);
  if (doc) j.destinatario = { documento: doc, nome: homolog ? HOMOLOG_NOME : (String(nome || '').trim() || undefined), indicadorIe: 9 }; else delete j.destinatario;
  j.pagamentos = pagamentos;
  const { csc, idCsc } = cscDe(cfg);
  j.configuracao = { ...j.configuracao, csc, idCsc, cscId: idCsc }; j.csc = csc; j.idCsc = idCsc;
  j.informacoesComplementares = [texto ?? `Programação diária ${String(data).slice(0, 10).split('-').reverse().join('/')}`, usuario ? `Operador: ${usuario}` : '', cfg.mensagem_cupom].filter(Boolean).join(' | ');
  return JSON.parse(JSON.stringify(j));
}

let fila = Promise.resolve(); // numeração sequencial: uma emissão por vez
const emFila = (fn) => { const p = fila.then(fn, fn); fila = p.catch(() => {}); return p; };
const motivoDe = (b) => b?.motivoRetorno || b?.motivo || b?.ultimoErro || b?.erro || b?.mensagem || JSON.stringify(b ?? {}).slice(0, 300);

async function proximoNumero(cfg) {
  const col = cfg.ambiente === 'producao' ? 'proximo_producao' : 'proximo_homologacao';
  const [[m]] = await pool.query("select max(numero) as n from tb_nfce where ambiente = ? and serie = ? and status in ('AUTORIZADA','CANCELADA')", [cfg.ambiente, cfg.serie]);
  return Math.max(Number(cfg[col]) || 1, (Number(m?.n) || 0) + 1);
}

/** Núcleo da emissão: valida, numera, monta o JSON e envia à API. `lista` já traz id, produto_codigo, descricao, qtde, preco, cada, valor, id_tributos e ncm. Roda dentro da fila. */
async function nucleo({ cfg, st, idStatus = null, idVenda = null, texto, lista, cpf, nome, pagamentos, usuario }) {
    const total = r2(lista.reduce((s, i) => s + i.valor, 0));
    if (cfg.valor_exige_documento > 0 && total >= cfg.valor_exige_documento && !dig(cpf)) throw invalid(`Venda a partir de R$ ${cfg.valor_exige_documento.toFixed(2)} exige CPF/CNPJ do consumidor.`);
    for (const i of lista) {
      const [[t]] = i.id_tributos ? await pool.query('select * from tb_tributos where id = ?', [i.id_tributos]) : [[null]];
      i.trib = t ?? null;
      i.ncm_final = ncmDoTributo(t) || dig(i.ncm);
      if (i.ncm_final.length !== 8) throw invalid(`O produto ${i.produto_codigo} está sem NCM válido (cadastro do produto/tributo).`);
    }
    const pags = normalizaPagamentos(pagamentos, total, cfg);
    const [[emi]] = await pool.query('select * from tb_nfe_config limit 1');
    const empId = await api.empresaId(emi.cnpj);
    let numero = await proximoNumero(cfg);
    const [cab] = await pool.query(
      `insert into tb_nfce (id_status, id_venda, id_unidade, data, numero, serie, ambiente, status, cpf, total, itens, pagamentos, usuario, criado_em) values (?,?,?,?,?,?,?,?,?,?,?,?,?,now())`,
      [idStatus, idVenda, st.id_unidade, st.data, numero, cfg.serie, cfg.ambiente, 'ENVIANDO', dig(cpf) || null, total, JSON.stringify(lista.map((i) => i.id)), JSON.stringify(pags), usuario ?? null]);
    const id = cab.insertId;
    let r; let json;
    for (let t = 0; t < 3; t++) {
      json = montaJsonNfce({ emi, cfg, numero, itens: lista, cpf, nome, pagamentos: pags, usuario, data: st.data, texto });
      try { r = await api.emitir(empId, json, `nfce-${cfg.ambiente}-${cfg.serie}-${numero}`); } catch (e) {
        await pool.query('update tb_nfce set status = ?, erro = ? where id = ?', ['ERRO', String(e.message).slice(0, 500), id]); throw e;
      }
      // número já usado na SEFAZ por outra NFC-e (204/539): avança e tenta de novo
      if (r.status === 422 && ['204', '539'].includes(String(r.body?.codigoStatusRetorno ?? '')) && t < 2) {
        numero += 1; await pool.query('update tb_nfce set numero = ? where id = ?', [numero, id]); continue;
      }
      break;
    }
    const doc = r.body ?? {};
    if (r.status === 200 && doc.autorizado !== false && doc.chaveAcesso) {
      const col = cfg.ambiente === 'producao' ? 'proximo_producao' : 'proximo_homologacao';
      await pool.query('update tb_nfce set status = ?, chave = ?, protocolo = ?, documento_id = ?, resposta = ?, erro = null where id = ?',
        ['AUTORIZADA', doc.chaveAcesso, doc.protocolo ?? null, doc.id ?? doc.documentoId ?? null, JSON.stringify({ ...doc, xmlBase64: undefined, danfePdfBase64: undefined }).slice(0, 60000), id]);
      await salvaConfig({ [col]: numero + 1 });
      return { id, numero, serie: cfg.serie, total, chave: doc.chaveAcesso, status: 'AUTORIZADA', ambiente: cfg.ambiente };
    }
    let extra = '';
    if (r.status >= 500) {
      const bruto = JSON.stringify(doc).slice(0, 600);
      const h = await api.healthApi().catch(() => ({}));
      const [ma, mi] = String(h?.versao ?? '').split('.').map((n) => parseInt(n, 10) || 0);
      extra = `\nResposta da API: ${bruto}\nVersão da API: ${h?.versao ?? 'não informada'}${h?.versao && (ma < 1 || (ma === 1 && mi < 2)) ? ' — ANTERIOR à 1.2.0, que é a que emite NFC-e (atualize o autorizador).' : ''}`;
    }
    const msg0 = r.status === 422 ? `${doc.status === 300 ? 'Denegada' : 'Rejeitada'} pela SEFAZ: ${doc.codigoStatusRetorno ?? ''} ${motivoDe(doc)}`.trim() : `Erro da API de emissão (HTTP ${r.status}): ${motivoDe(doc)}`;
    if (r.status === 422 && /^6[0-9]{2}$/.test(String(doc.codigoStatusRetorno ?? ''))) {
      extra += `\nEnviado (fase ${process.env.APP_FASE ?? '425+'}): ` + (json.itens ?? []).slice(0, 6).map((it) => `${it.codigo}: ${it.quantidade} × ${it.valorUnitario} = ${it.valorBruto}`).join(' | ');
    }
    if (r.status === 422 && /^6[0-9]{2}$/.test(String(doc.codigoStatusRetorno ?? '')) && (doc.id || doc.documentoId)) {
      try { // o que a API realmente gravou no XML (para comparar com o que enviamos)
        const rx = await api.xmlAutorizado(doc.id ?? doc.documentoId);
        if (rx.status === 200 && rx.buffer?.length) {
          const x = rx.buffer.toString('utf8');
          const dets = blocos(x, 'det').map((d) => `${tag(d, 'cProd')}: qCom=${tag(d, 'qCom')} vUnCom=${tag(d, 'vUnCom')} vProd=${tag(d, 'vProd')} qTrib=${tag(d, 'qTrib')} vUnTrib=${tag(d, 'vUnTrib')}`);
          if (dets.length) extra += `\nXML gravado pela API: ${dets.slice(0, 6).join(' | ')}`;
        }
      } catch { /* sem XML da rejeitada: segue só com o que enviamos */ }
    }
    const msg = msg0 + extra;
    const enviado = { ...json, csc: json.csc ? '***' : undefined, configuracao: { ...json.configuracao, csc: '***' } };
    await pool.query('update tb_nfce set status = ?, erro = ?, resposta = ? where id = ?', [r.status === 422 ? 'REJEITADA' : 'ERRO', msg.slice(0, 1500), JSON.stringify({ resposta: doc, enviado }).slice(0, 60000), id]);
    throw new AppError(502, msg);
}

export function emitirNfce({ idStatus, ids, cpf, nome, pagamentos, usuario }) {
  return emFila(async () => {
    const cfg = await getConfig();
    if (!cfg.ativo) throw new AppError(422, 'A emissão de NFC-e está desativada. Ative em ⚙ Configurar NFC-e.');
    const falta = await pendencias(cfg);
    if (falta.length) throw new AppError(422, `Configure antes de emitir NFC-e:\n• ${falta.join('\n• ')}`);
    if (!cpfCnpjValido(cpf)) throw invalid('CPF/CNPJ do consumidor inválido.');
    const [[st]] = await pool.query('select id, id_unidade, data from tb_status where id = ?', [idStatus]);
    if (!st) throw new AppError(404, 'Programação não encontrada.');
    const todos = await itensDaDiaria(idStatus);
    const jaEmitidos = await itensEmitidos(idStatus);
    const pedidos = ids?.length ? todos.filter((i) => ids.includes(i.id)) : todos;
    const repetido = pedidos.filter((i) => jaEmitidos.has(i.id));
    if (repetido.length) {
      const e = jaEmitidos.get(repetido[0].id);
      throw new AppError(409, `${repetido.length === 1 ? `O item ${repetido[0].produto_codigo} já consta` : `${repetido.length} itens já constam`} na NFC-e ${e.serie}/${e.numero}, que está AUTORIZADA. Não é preciso emitir de novo — use 🖨 Imprimir cupom.`, { code: 'JA_EMITIDA', id_nfce: e.id });
    }
    if (!pedidos.length) throw invalid('Não há itens com quantidade e preço para emitir a NFC-e.');
    return nucleo({ cfg, st, idStatus, lista: pedidos, cpf, nome, pagamentos, usuario });
  });
}

/** NFC-e de venda de balcão (PDV Cupom Fiscal): itens já calculados pelo PDV, sem programação diária. */
export function emitirNfceVenda({ idVenda, lista, cpf, nome, pagamentos, usuario }) {
  return emFila(async () => {
    const cfg = await getConfig();
    if (!cfg.ativo) throw new AppError(422, 'A emissão de NFC-e está desativada. Ative em Outros ▸ Configuração Fiscal.');
    const falta = await pendencias(cfg);
    if (falta.length) throw new AppError(422, `Configure antes de emitir NFC-e:\n• ${falta.join('\n• ')}`);
    if (!cpfCnpjValido(cpf)) throw invalid('CPF/CNPJ do consumidor inválido.');
    if (!lista.length) throw invalid('Venda sem itens.');
    const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    return nucleo({ cfg, st: { id_unidade: null, data: hoje }, idVenda, texto: `Venda de balcão #${idVenda}`, lista, cpf, nome, pagamentos, usuario });
  });
}

export async function listaNfce(idStatus) {
  await garante();
  const [rows] = await pool.query('select id, numero, serie, ambiente, status, chave, total, erro, criado_em, cancelamento_justificativa, if(documento_id is null or documento_id = \'\', 0, 1) as tem_pdf from tb_nfce where id_status = ? order by id desc limit 50', [idStatus]);
  return rows;
}

/** PDF do cupom (DANFE NFC-e) gerado pela API de emissão, a partir do documento autorizado. */
export async function cupomPdf(id) {
  const [[n]] = await pool.query('select status, documento_id from tb_nfce where id = ?', [id]);
  if (!n) throw new AppError(404, 'NFC-e não encontrada.');
  if (n.status !== 'AUTORIZADA' || !n.documento_id) throw new AppError(422, 'Só há cupom para NFC-e autorizada.');
  const r = await api.danfePdf(n.documento_id, 'retrato');
  if (r.status !== 200 || !r.buffer?.length) throw new AppError(502, `A API de emissão não entregou o PDF do cupom (HTTP ${r.status}).`);
  return r.buffer;
}

const xdec = (v) => String(v ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (x, t) => { const m = new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`).exec(x ?? ''); return m ? xdec(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim()) : ''; };
const blocos = (x, t) => [...String(x ?? '').matchAll(new RegExp(`<${t}(?:\\s[^>]*)?>[\\s\\S]*?</${t}>`, 'g'))].map((m) => m[0]);
const num = (v) => Number(String(v ?? '').replace(',', '.')) || 0;

/** Dados do cupom da NFC-e lidos do XML AUTORIZADO (emitente, itens, pagamentos, protocolo e o QR Code/URL que a própria SEFAZ definiu). */
export function cupomDoXml(xml) {
  const emit = (blocos(xml, 'emit')[0]) ?? ''; const ide = (blocos(xml, 'ide')[0]) ?? ''; const dest = (blocos(xml, 'dest')[0]) ?? '';
  const ender = (blocos(emit, 'enderEmit')[0]) ?? ''; const tot = (blocos(xml, 'ICMSTot')[0]) ?? ''; const pag = (blocos(xml, 'pag')[0]) ?? '';
  const chave = (/<infNFe[^>]*\sId="NFe(\d{44})"/.exec(xml) ?? [])[1] ?? tag(xml, 'chNFe');
  return {
    emitente: { nome: tag(emit, 'xNome'), fantasia: tag(emit, 'xFant'), cnpj: tag(emit, 'CNPJ'), ie: tag(emit, 'IE'),
      endereco: [tag(ender, 'xLgr'), tag(ender, 'nro'), tag(ender, 'xBairro'), `${tag(ender, 'xMun')}/${tag(ender, 'UF')}`].filter((t) => t && t !== '/').join(', ') },
    numero: tag(ide, 'nNF'), serie: tag(ide, 'serie'), emissao: tag(ide, 'dhEmi'), ambiente: tag(ide, 'tpAmb') === '1' ? 'producao' : 'homologacao',
    chave, protocolo: tag(xml, 'nProt'), dataAutorizacao: tag(xml, 'dhRecbto'),
    itens: blocos(xml, 'det').map((d) => ({ codigo: tag(d, 'cProd'), descricao: tag(d, 'xProd'), qtde: num(tag(d, 'qCom')), un: tag(d, 'uCom'), unitario: num(tag(d, 'vUnCom')), total: num(tag(d, 'vProd')) })),
    total: num(tag(tot, 'vNF')), tributos: num(tag(tot, 'vTotTrib')),
    pagamentos: blocos(pag, 'detPag').map((d) => ({ meio: tag(d, 'tPag'), rotulo: FORMAS[tag(d, 'tPag')] ?? `Forma ${tag(d, 'tPag')}`, valor: num(tag(d, 'vPag')) })), troco: num(tag(pag, 'vTroco')),
    consumidor: { documento: tag(dest, 'CPF') || tag(dest, 'CNPJ'), nome: tag(dest, 'xNome') },
    qrCode: tag(xml, 'qrCode'), urlChave: tag(xml, 'urlChave'), informacoes: tag(xml, 'infCpl'),
  };
}

/** Dados para imprimir o cupom térmico: o XML autorizado vem da API de emissão pelo documento da nota. */
export async function cupomDados(id) {
  const [[n]] = await pool.query('select status, documento_id from tb_nfce where id = ?', [id]);
  if (!n) throw new AppError(404, 'NFC-e não encontrada.');
  if (n.status !== 'AUTORIZADA' || !n.documento_id) throw new AppError(422, 'Só há cupom para NFC-e autorizada.');
  const r = await api.xmlAutorizado(n.documento_id);
  if (r.status !== 200 || !r.buffer?.length) throw new AppError(502, `A API de emissão não entregou o XML da NFC-e (HTTP ${r.status}).`);
  const d = cupomDoXml(r.buffer.toString('utf8'));
  if (!d.chave || !d.itens.length) throw new AppError(502, 'O XML devolvido pela API não parece uma NFC-e autorizada.');
  return d;
}

/** Documento e nome do cliente da programação (unidade; senão o cadastro do cliente), para vir preenchido ao emitir a NFC-e. */
export async function consumidorDoStatus(idStatus) {
  const [[r]] = await pool.query(
    `select u.cnpj as u_cnpj, u.razao_social as u_razao, u.nome as u_nome, c.cnpj as c_cnpj, c.razao_social as c_razao
       from tb_status s left join tb_unidades u on u.id = s.id_unidade left join tb_clientes c on c.id = coalesce(s.id_cliente, u.id_cliente) where s.id = ?`, [idStatus]);
  const vazio = { documento: '', nome: '' };
  if (!r) return { ...vazio, aviso: 'Programação não encontrada para buscar o cliente.' };
  const dig = (v) => String(v ?? '').replace(/\D/g, '');
  const cands = [['unidade', r.u_cnpj, r.u_razao || r.u_nome], ['cliente', r.c_cnpj, r.c_razao]];
  const achados = [];
  for (const [onde, doc, nome] of cands) {
    const d = dig(doc); if (!d) continue;
    if ([11, 14].includes(d.length) && cpfCnpjValido(d)) return { documento: d, nome: String(nome ?? '').trim().slice(0, 60), origem: onde };
    achados.push(`${onde}: ${String(doc).trim()}`);
  }
  return { ...vazio, aviso: achados.length ? `O CPF/CNPJ cadastrado é inválido (${achados.join('; ')}). Corrija no cadastro do cliente/unidade.` : 'O cliente/unidade não tem CPF/CNPJ cadastrado; digite o documento se quiser identificar o consumidor.' };
}

/** Cancela a NFC-e AUTORIZADA na SEFAZ (evento 110111, via API). Cancelada, a programação volta a ser editável e os itens podem sair em nova NFC-e. */
export async function cancelarNfce(id, justificativa, usuario) {
  await garante();
  const just = String(justificativa ?? '').trim();
  if (just.length < 15 || just.length > 255) throw invalid('A justificativa do cancelamento precisa ter de 15 a 255 caracteres.');
  const [[n]] = await pool.query('select id, status, documento_id, serie, numero from tb_nfce where id = ?', [id]);
  if (!n) throw new AppError(404, 'NFC-e não encontrada.');
  if (n.status !== 'AUTORIZADA') throw invalid('Só é possível cancelar NFC-e AUTORIZADA.');
  if (!n.documento_id) throw invalid('Esta NFC-e não tem o documento da API de emissão registrado; cancele pelo painel da API.');
  const r = await api.cancelar(n.documento_id, just);
  const b = r.body ?? {};
  if (r.status !== 200 || b.homologado === false) {
    throw new AppError(422, `Cancelamento NÃO registrado: ${b.codigoStatus ?? ''} ${motivoDe(b)}`.trim() + '\nA SEFAZ costuma aceitar o cancelamento da NFC-e só até cerca de 30 minutos depois da autorização; depois disso é preciso outro procedimento (ex.: cancelamento extemporâneo no portal da SEFAZ).', { retorno: b });
  }
  await pool.query("update tb_nfce set status = 'CANCELADA', cancelamento_justificativa = ?, cancelamento_protocolo = ?, cancelada_em = now(), cancelada_por = ? where id = ?", [just, String(b.protocoloEvento ?? '').slice(0, 40), String(usuario ?? '').slice(0, 60), id]);
  return { id, serie: n.serie, numero: n.numero, status: 'CANCELADA', protocolo: b.protocoloEvento ?? null };
}
