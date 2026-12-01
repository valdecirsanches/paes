import PDFDocument from 'pdfkit';
import { deflateRawSync } from 'node:zlib';
import { pool } from '../db.js';
import { AppError, invalid } from '../errors.js';
import { garante as garantePdv } from './pdv.js';
import * as nf from './nfce.js';
import * as api from './nfeApi.js';

const r2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const brl = (n) => Number(n ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (d) => String(d ?? '').slice(0, 10).split('-').reverse().join('/');
const dh = (d) => (d ? `${dataBr(d)} ${String(d).slice(11, 16)}` : '');

/** NFC-e do período (pela data de emissão). `status`: 'todas' | 'autorizadas' (padrão: autorizadas e canceladas; rejeições/erros só em 'todas'). */
export async function relatorioNfce({ de, ate, ambiente = 'todos', status = 'padrao' } = {}) {
  if (!ISO.test(de ?? '') || !ISO.test(ate ?? '')) throw invalid('Informe o período (data inicial e final).');
  if (de > ate) throw invalid('A data inicial é maior que a final.');
  await nf.getConfig(); await garantePdv();
  const onde = ['date(n.criado_em) >= ?', 'date(n.criado_em) <= ?']; const a = [de, ate];
  if (['producao', 'homologacao'].includes(ambiente)) { onde.push('n.ambiente = ?'); a.push(ambiente); }
  if (status === 'autorizadas') onde.push("n.status = 'AUTORIZADA'"); else if (status !== 'todas') onde.push("n.status in ('AUTORIZADA','CANCELADA')");
  const [linhas] = await pool.query(
    `select n.id, n.criado_em, n.serie, n.numero, n.ambiente, n.status, n.chave, n.protocolo, n.cpf, n.total, n.id_status, n.id_venda, n.documento_id,
            n.cancelada_em, n.cancelamento_justificativa, u.nome as unidade
       from tb_nfce n left join tb_unidades u on u.id = n.id_unidade where ${onde.join(' and ')} order by n.criado_em, n.id limit 5000`, a);
  const notas = linhas.map((n) => ({ ...n, total: Number(n.total), origem: n.id_venda ? `PDV — venda ${n.id_venda}` : `Programação${n.unidade ? ` — ${n.unidade}` : ''}` }));
  const soma = (st) => { const l = notas.filter((n) => n.status === st); return { qtd: l.length, valor: r2(l.reduce((s, n) => s + n.total, 0)) }; };
  const autorizadas = soma('AUTORIZADA'); const canceladas = soma('CANCELADA');
  const outras = notas.filter((n) => !['AUTORIZADA', 'CANCELADA'].includes(n.status)).length;
  return { de, ate, ambiente, notas, resumo: { autorizadas, canceladas, outras, total_notas: notas.length, liquido: autorizadas.valor } };
}

export function csvRelatorio(rel) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const l = [['Data/hora', 'Série', 'Número', 'Ambiente', 'Situação', 'Chave de acesso', 'Protocolo', 'CPF/CNPJ', 'Origem', 'Valor', 'Cancelada em', 'Justificativa do cancelamento'].map(q).join(';')];
  for (const n of rel.notas) l.push([dh(n.criado_em), n.serie, n.numero, n.ambiente === 'producao' ? 'Produção' : 'Homologação', n.status, n.chave ? `'${n.chave}` : '', n.protocolo, n.cpf, n.origem, String(n.total.toFixed(2)).replace('.', ','), dh(n.cancelada_em), n.cancelamento_justificativa].map(q).join(';'));
  l.push('', ['', '', '', '', 'Autorizadas', rel.resumo.autorizadas.qtd, '', '', '', String(rel.resumo.autorizadas.valor.toFixed(2)).replace('.', ',')].map(q).join(';'));
  l.push(['', '', '', '', 'Canceladas', rel.resumo.canceladas.qtd, '', '', '', String(rel.resumo.canceladas.valor.toFixed(2)).replace('.', ',')].map(q).join(';'));
  return Buffer.from(`﻿${l.join('\r\n')}\r\n`, 'utf8');
}

/** PDF A4 paisagem com o resumo e a lista de notas. */
export function pdfRelatorio(rel, emitente = '') {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28 });
    const bufs = []; doc.on('data', (b) => bufs.push(b)); doc.on('end', () => resolve(Buffer.concat(bufs))); doc.on('error', reject);
    const cab = () => { doc.font('Helvetica-Bold').fontSize(14).text(`Relatório de NFC-e emitidas${emitente ? ` — ${emitente}` : ''}`); doc.font('Helvetica').fontSize(9).text(`Período: ${dataBr(rel.de)} a ${dataBr(rel.ate)} · Ambiente: ${({ producao: 'Produção', homologacao: 'Homologação' })[rel.ambiente] ?? 'Todos'} · Emitido em ${dh(new Date(Date.now() - 3 * 3600000).toISOString())}`); doc.moveDown(0.5); };
    cab();
    const r = rel.resumo;
    doc.font('Helvetica-Bold').fontSize(10).text(`Autorizadas: ${r.autorizadas.qtd} (${brl(r.autorizadas.valor)})   ·   Canceladas: ${r.canceladas.qtd} (${brl(r.canceladas.valor)})${r.outras ? `   ·   Rejeitadas/erro: ${r.outras}` : ''}   ·   Total líquido: ${brl(r.liquido)}`);
    doc.moveDown(0.6);
    const cols = [['Data/hora', 80], ['Série/Nº', 56], ['Situação', 68], ['Chave de acesso', 230], ['CPF/CNPJ', 80], ['Origem', 150], ['Valor', 70]];
    const linha = (vals, bold) => { const y = doc.y; if (y > 540) { doc.addPage(); cab(); } let x = 28; doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5); const yy = doc.y; vals.forEach((v, i) => { doc.text(String(v ?? ''), x, yy, { width: cols[i][1] - 4, lineBreak: false, ellipsis: true, align: i === 6 ? 'right' : 'left' }); x += cols[i][1]; }); doc.y = yy + 11; };
    linha(cols.map((c) => c[0]), true);
    for (const n of rel.notas) linha([dh(n.criado_em), `${n.serie}/${n.numero}`, n.status === 'CANCELADA' ? 'CANCELADA' : n.status === 'AUTORIZADA' ? 'Autorizada' : n.status, n.chave, n.cpf, n.origem, brl(n.total)]);
    doc.end();
  });
}

// ---- ZIP mínimo (sem compressão pesada, sem dependência): usado para anexar os XMLs autorizados ----
const TAB = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export const crc32 = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = TAB[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export function zipArquivos(arqs) {
  const partes = []; const central = []; let off = 0;
  for (const { nome, conteudo } of arqs) {
    const nm = Buffer.from(nome, 'utf8'); const dados = deflateRawSync(conteudo); const crc = crc32(conteudo);
    const loc = Buffer.alloc(30); loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(20, 4); loc.writeUInt16LE(0x0800, 6); loc.writeUInt16LE(8, 8); loc.writeUInt32LE(0x21000000 >>> 0, 10);
    loc.writeUInt32LE(crc, 14); loc.writeUInt32LE(dados.length, 18); loc.writeUInt32LE(conteudo.length, 22); loc.writeUInt16LE(nm.length, 26);
    const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(0x21000000 >>> 0, 12);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(dados.length, 20); cen.writeUInt32LE(conteudo.length, 24); cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(off, 42);
    partes.push(loc, nm, dados); central.push(cen, nm); off += 30 + nm.length + dados.length;
  }
  const cd = Buffer.concat(central); const fim = Buffer.alloc(22); fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arqs.length, 8); fim.writeUInt16LE(arqs.length, 10); fim.writeUInt32LE(cd.length, 12); fim.writeUInt32LE(off, 16);
  return Buffer.concat([...partes, cd, fim]);
}

/** XML autorizado de cada NFC-e AUTORIZADA do relatório (a API é consultada nota a nota; limite de 400). */
export async function xmlsDoRelatorio(rel) {
  const aut = rel.notas.filter((n) => n.status === 'AUTORIZADA' && n.documento_id);
  if (aut.length > 400) throw new AppError(422, `São ${aut.length} NFC-e: reduza o período (máximo de 400 XMLs por e-mail).`);
  const arqs = []; const falhas = [];
  for (const n of aut) {
    try { const r = await api.xmlAutorizado(n.documento_id); if (r.status === 200 && r.buffer?.length) arqs.push({ nome: `${n.chave || `NFCe-${n.serie}-${n.numero}`}-nfce.xml`, conteudo: r.buffer }); else falhas.push(`${n.serie}/${n.numero} (HTTP ${r.status})`); } catch (e) { falhas.push(`${n.serie}/${n.numero} (${e.message})`); }
  }
  return { arqs, falhas };
}
