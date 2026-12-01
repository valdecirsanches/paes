// Cupom térmico (80 mm) da NFC-e — DANFE NFC-e simplificado, montado dos dados do XML autorizado (GET /api/nfce/:id/cupom).
import QRCode from 'qrcode';

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const moeda2 = (n) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtdTxt = (n) => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 4 });
const unitTxt = (n) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
export const chaveEmGrupos = (c) => String(c ?? '').replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');
/** Chave em duas linhas (6 + 5 grupos de 4), sem sobrar dígito sozinho. */
export const chaveEmLinhas = (c) => { const g = chaveEmGrupos(c).split(' '); return `${esc(g.slice(0, 6).join(' '))}<br>${esc(g.slice(6).join(' '))}`; };
/** '2026-11-30T22:10:05-03:00' → '30/11/2026 22:10:05' (sem converter fuso: é a hora que está no XML). */
export const dataHoraBr = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/.exec(String(iso ?? '')); return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}` : String(iso ?? ''); };
const fmtDoc = (v) => { const d = String(v ?? '').replace(/\D/g, ''); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : d; };

export const qrDataUrl = (texto) => QRCode.toDataURL(String(texto), { margin: 0, width: 320, errorCorrectionLevel: 'M' });

export const CSS_CUPOM_NFCE = `@page{size:80mm auto;margin:0}
.nf{width:100%;font-family:Arial,Helvetica,sans-serif;font-size:8.5pt;line-height:1.25;color:#000;background:#fff;padding:2mm 3mm;box-sizing:border-box}
.nf .c{text-align:center}.nf .b{font-weight:bold}.nf .g{font-size:10pt}.nf .p{font-size:7.5pt}.nf .k{letter-spacing:.3px}
.nf hr{border:0;border-top:1px dashed #000;margin:1.6mm 0}
.nf .l{display:flex;justify-content:space-between;gap:2mm}.nf .it{margin:.6mm 0}.nf .it .v{display:flex;justify-content:space-between;padding-left:4mm}
.nf .hom{border:1px solid #000;padding:1mm;margin:1.2mm 0;text-align:center;font-weight:bold;font-size:8pt}
.nf img.qr{display:block;margin:1.5mm auto;width:38mm;height:38mm}`;

/** `d` = resposta de GET /api/nfce/:id/cupom; `qrImg` = data URL do QR Code (ou '' se a SEFAZ não devolveu). */
export function htmlCupomNfce(d, qrImg = '') {
  const e = d.emitente ?? {}; const homolog = d.ambiente !== 'producao';
  const itens = (d.itens ?? []).map((i) => `<div class="it"><div>${esc(i.codigo)} ${esc(i.descricao)}</div><div class="v"><span>${qtdTxt(i.qtde)} ${esc(i.un)} x ${unitTxt(i.unitario)}</span><b>${moeda2(i.total)}</b></div></div>`).join('');
  const qtdItens = (d.itens ?? []).length;
  const pagos = (d.pagamentos ?? []).map((p) => `<div class="l"><span>${esc(p.rotulo)}</span><span>${moeda2(p.valor)}</span></div>`).join('');
  const cons = d.consumidor?.documento ? `CONSUMIDOR ${esc(fmtDoc(d.consumidor.documento))}${d.consumidor.nome && !homolog ? ` — ${esc(d.consumidor.nome)}` : ''}` : 'CONSUMIDOR NÃO IDENTIFICADO';
  const corpo = `<div class="nf">
<div class="c b g">${esc(e.nome)}</div>
<div class="c p">CNPJ ${esc(fmtDoc(e.cnpj))}${e.ie ? ` · IE ${esc(e.ie)}` : ''}<br>${esc(e.endereco)}</div>
<hr><div class="c b">DANFE NFC-e - Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica</div>
<div class="c p">Não permite aproveitamento de crédito de ICMS</div>
${homolog ? '<div class="hom">EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL</div>' : ''}
<hr>${itens}<hr>
<div class="l"><span>Qtd. total de itens</span><span>${qtdItens}</span></div>
<div class="l b g"><span>VALOR TOTAL R$</span><span>${moeda2(d.total)}</span></div>
<div class="l b"><span>FORMA DE PAGAMENTO</span><span>VALOR PAGO R$</span></div>${pagos}
${d.troco > 0 ? `<div class="l"><span>Troco</span><span>${moeda2(d.troco)}</span></div>` : ''}
<hr>${d.tributos > 0 ? `<div class="p">Tributos totais incidentes (Lei Federal 12.741/2012): R$ ${moeda2(d.tributos)}</div><hr>` : ''}
<div class="c p">Consulte pela Chave de Acesso em<br>${esc(d.urlChave || 'portal da SEFAZ do estado')}</div>
<div class="c p k">${chaveEmLinhas(d.chave)}</div>
<hr><div class="c p">${cons}</div>
<div class="c p b">NFC-e nº ${esc(d.numero)} Série ${esc(d.serie)} ${esc(dataHoraBr(d.emissao))}</div>
<div class="c p">Protocolo de autorização: ${esc(d.protocolo)}<br>Data de autorização: ${esc(dataHoraBr(d.dataAutorizacao))}</div>
${qrImg ? `<img class="qr" src="${qrImg}" alt="QR Code" />` : '<div class="c p b">QR Code indisponível — consulte pela chave de acesso.</div>'}
${d.informacoes ? `<div class="p">${esc(d.informacoes)}</div>` : ''}
<div class="c p">&#160;</div></div>`.replace(/&#160;/g, '&#160;');
  return { corpo, css: CSS_CUPOM_NFCE };
}

/** Gera o QR (se houver) e devolve { corpo, css } prontos para imprimirDocumento('nfce', …). */
export async function montaCupomNfce(d) {
  let img = '';
  if (d.qrCode) { try { img = await qrDataUrl(d.qrCode); } catch { img = ''; } }
  return htmlCupomNfce(d, img);
}
