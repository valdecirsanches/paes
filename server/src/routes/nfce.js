import { Router } from 'express';
import { AppError } from '../errors.js';
import * as n from '../services/nfce.js';
import { audita } from '../services/auditoria.js';

const router = Router();
const ehAdmin = (req) => String(req.user?.usuario ?? '').toUpperCase() === 'SANCHES';

router.get('/config', async (_req, res) => { const c = await n.getConfig(); res.json({ config: n.publica(c), formas: n.FORMAS, pendencias: await n.pendencias(c) }); });
router.put('/config', async (req, res) => {
  if (!ehAdmin(req)) throw new AppError(403, 'Somente o administrador configura a NFC-e.');
  const antes = await n.getConfig();
  if (req.body?.ambiente === 'producao' && antes.ambiente !== 'producao' && req.body?.confirmacao !== 'PRODUCAO') throw new AppError(422, 'Para passar a NFC-e para PRODUÇÃO é preciso confirmar digitando PRODUCAO.');
  const c = await n.salvaConfig(req.body ?? {});
  audita(res, { efeito: 'Configuração da NFC-e alterada' });
  res.json({ config: n.publica(c), pendencias: await n.pendencias(c) });
});
router.get('/status/:id/itens', async (req, res) => {
  const id = Number(req.params.id); const emit = await n.itensEmitidos(id);
  res.json({ itens: (await n.itensDaDiaria(id)).map((i) => ({ ...i, emitida: emit.get(i.id) ?? null })), notas: await n.listaNfce(id) });
});
router.post('/status/:id/emitir', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  const r = await n.emitirNfce({ idStatus: Number(req.params.id), ids, cpf: req.body?.cpf, nome: req.body?.nome, pagamentos: req.body?.pagamentos, usuario: req.user?.usuario });
  audita(res, { efeito: `NFC-e ${r.serie}/${r.numero} ${r.ambiente} autorizada (R$ ${r.total})` });
  res.json(r);
});
router.get('/:id/cupom', async (req, res) => res.json(await n.cupomDados(Number(req.params.id))));
router.get('/:id/cupom.pdf', async (req, res) => {
  const pdf = await n.cupomPdf(Number(req.params.id));
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="nfce-${Number(req.params.id)}.pdf"`);
  res.send(pdf);
});
router.post('/:id/cancelar', async (req, res) => {
  const r = await n.cancelarNfce(Number(req.params.id), req.body?.justificativa, req.user?.usuario);
  audita(res, { efeito: `NFC-e ${r.serie}/${r.numero} CANCELADA (${String(req.body?.justificativa ?? '').slice(0, 80)})` });
  res.json({ ok: true, ...r, mensagem: `NFC-e ${r.serie}/${r.numero} cancelada com sucesso.` });
});
export default router;
