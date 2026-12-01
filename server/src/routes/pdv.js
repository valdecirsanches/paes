import { Router } from 'express';
import { pool } from '../db.js';
import * as p from '../services/pdv.js';
import * as nf from '../services/nfce.js';
import { nomeDoDocumento } from '../services/consumidor.js';
import * as wa from '../services/whatsapp.js';
import { audita } from '../services/auditoria.js';

// PDV "Cupom Fiscal" (venda de balcão). O operador é o usuário logado.
const router = Router();
const op = (req) => String(req.user?.usuario ?? 'operador');

router.get('/produtos', async (req, res) => res.json(await p.buscaProdutos(req.query.q)));
router.get('/vendedores', async (_req, res) => { const [r] = await pool.query("select id, coalesce(nullif(apelido, ''), nome) as nome from tb_funcionarios where ativo = 'True' order by nome"); res.json(r); });
router.get('/consumidor/:doc', async (req, res) => res.json(await nomeDoDocumento(req.params.doc)));
router.get('/formas', async (_req, res) => { const c = await nf.getConfig(); res.json({ formas: nf.FORMAS, maquininhas: c.maquininhas ?? [], nfce_ativa: !!c.ativo, ambiente: c.ambiente, pedir_cpf: !!c.pedir_cpf, imprimir_automatico: !!c.imprimir_automatico, exigir_dados_cartao: !!c.exigir_dados_cartao }); });

router.get('/caixa', async (req, res) => { const c = await p.caixaAberto(op(req)); res.json(c ? await p.resumoCaixa(c.id) : null); });
router.post('/caixa/abrir', async (req, res) => {
  const id = await p.abrirCaixa(op(req), req.body?.valor ?? 0);
  audita(res, { efeito: `PDV: caixa ${id} aberto (R$ ${Number(req.body?.valor ?? 0).toFixed(2)})` });
  res.json(await p.resumoCaixa(id));
});
router.post('/caixa/movimento', async (req, res) => {
  const r = await p.movimento(op(req), req.body?.tipo, req.body?.valor, req.body?.motivo);
  audita(res, { efeito: `PDV: ${req.body?.tipo} de R$ ${Number(req.body?.valor).toFixed(2)}` });
  res.json(r);
});
router.post('/caixa/fechar', async (req, res) => {
  const r = await p.fecharCaixa(op(req), req.body?.contado, req.body?.observacao);
  audita(res, { efeito: `PDV: caixa ${r.caixa.id} fechado (diferença R$ ${Number(r.caixa.diferenca).toFixed(2)})` });
  res.json(r);
});
router.get('/caixas', async (req, res) => res.json(await p.listaCaixas(req.query)));
router.get('/caixas/:id', async (req, res) => res.json(await p.resumoCaixa(Number(req.params.id))));

router.post('/vendas', async (req, res) => {
  const r = await p.finalizaVenda(op(req), req.body ?? {});
  audita(res, { efeito: `PDV: venda ${r.id} R$ ${r.total.toFixed(2)} — ${r.status}${r.nfce ? ` NFC-e ${r.nfce.serie}/${r.nfce.numero}` : ''}` });
  res.json(r);
});
router.get('/vendas', async (req, res) => res.json(await p.listaVendas(req.query)));
router.get('/vendas/:id', async (req, res) => res.json(await p.detalheVenda(Number(req.params.id))));
router.post('/vendas/:id/emitir', async (req, res) => {
  const r = await p.reemiteVenda(op(req), Number(req.params.id));
  audita(res, { efeito: `PDV: NFC-e da venda ${r.id} — ${r.status}` });
  res.json(r);
});
router.post('/vendas/:id/cancelar', async (req, res) => {
  const r = await p.cancelaVenda(op(req), Number(req.params.id), req.body?.motivo);
  audita(res, { efeito: `PDV: venda ${r.id} CANCELADA` });
  res.json(r);
});
// Envia o recibo em texto e o CUPOM DA NFC-e como imagem (desenhada pelo navegador, igual ao cupom impresso). O DANFE A4 da NF-e não é enviado.
router.post('/vendas/:id/whatsapp', async (req, res) => {
  const venda = await p.detalheVenda(Number(req.params.id));
  const numero = req.body?.numero; const c = await wa.getConfig();
  const cupom = venda.id_nfce ? await nf.cupomDados(venda.id_nfce).catch(() => null) : null;
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.imagem ?? ''));
  if (m) await wa.enviarImagem(numero, Buffer.from(m[1], 'base64'), `NFC-e-${cupom?.numero ?? venda.id}.png`, wa.textoRecibo({ venda, cupom, final: c.mensagem_final }), { abertura: !req.body?.semAbertura });
  else await wa.enviarTexto(numero, wa.textoRecibo({ venda, cupom, final: c.mensagem_final }));
  audita(res, { efeito: `PDV: venda ${venda.id} enviada por WhatsApp${m ? ' com o cupom da NFC-e' : ''}` });
  res.json({ ok: true, cupom: !!m });
});
router.get('/relatorio', async (req, res) => res.json(await p.relatorio(req.query)));
export default router;
