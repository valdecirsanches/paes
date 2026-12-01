import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlCupomNfce, chaveEmGrupos, chaveEmLinhas, dataHoraBr, qrDataUrl } from './cupomNfce.js';

const base = { emitente: { nome: 'LEVPAO & CIA', cnpj: '03707154000106', ie: '123', endereco: 'AV X, 1, OSASCO/SP' }, numero: '1', serie: '1', emissao: '2026-11-30T22:10:05-03:00', ambiente: 'homologacao',
  chave: '35261103707154000106650010000000011140569245', protocolo: '135', dataAutorizacao: '2026-11-30T22:10:06-03:00', total: 169.79, tributos: 0, troco: 0,
  itens: [{ codigo: '10.04', descricao: 'PAO <FRANCES>', qtde: 235, un: 'UN', unitario: 0.722511, total: 169.79 }], pagamentos: [{ rotulo: 'Dinheiro', valor: 169.79 }],
  consumidor: { documento: '52998224725', nome: 'NEIDE' }, urlChave: 'https://www.nfce.fazenda.sp.gov.br/consulta', informacoes: 'Volte sempre' };

test('chave em grupos de 4 e data/hora do XML sem converter fuso', () => {
  assert.equal(chaveEmGrupos('3526 1103'), '3526 1103'); assert.match(chaveEmGrupos(base.chave), /^3526 1103 7071 5400 0106 6500 1000 0000 0111 4056 9245$/);
  assert.equal(dataHoraBr('2026-11-30T22:10:05-03:00'), '30/11/2026 22:10:05');
});
test('chave em duas linhas', () => { assert.equal(chaveEmLinhas(base.chave), '3526 1103 7071 5400 0106 6500<br>1000 0000 0111 4056 9245'); });
test('cupom: homologação, escapes, itens, pagamento, QR e consumidor', () => {
  const { corpo, css } = htmlCupomNfce(base, 'data:image/png;base64,AAA');
  assert.match(corpo, /SEM VALOR FISCAL/); assert.match(corpo, /LEVPAO &amp; CIA/); assert.match(corpo, /PAO &lt;FRANCES&gt;/);
  assert.match(corpo, /235 UN x 0,7225/); assert.match(corpo, /VALOR TOTAL R\$<\/span><span>169,79/); assert.match(corpo, /Dinheiro/);
  assert.match(corpo, /<img class="qr" src="data:image\/png/); assert.match(corpo, /CONSUMIDOR 529\.982\.247-25/); assert.match(css, /80mm/);
  assert.equal(corpo.startsWith('<div class="nf">'), true); // um único filho: vira uma só imagem na impressora
});
test('cupom: produção sem aviso de homologação, sem QR avisa, consumidor não identificado', () => {
  const { corpo } = htmlCupomNfce({ ...base, ambiente: 'producao', consumidor: {}, tributos: 12.3, troco: 5 });
  assert.doesNotMatch(corpo, /SEM VALOR FISCAL/); assert.match(corpo, /QR Code indisponível/); assert.match(corpo, /NÃO IDENTIFICADO/); assert.match(corpo, /12\.741/); assert.match(corpo, /Troco/);
});
test('qr code: gera imagem PNG em data URL', async () => {
  const u = await qrDataUrl('https://www.nfce.fazenda.sp.gov.br/qrcode?p=1|2|3');
  assert.match(u, /^data:image\/png;base64,/);
});
