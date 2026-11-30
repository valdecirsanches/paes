import { Router } from 'express';
import { AppError } from '../errors.js';
import * as n from '../services/nfce.js';
import { audita } from '../services/auditoria.js';

const router = Router();
const ehAdmin = (req) => String(req.user?.usuario ?? '').toUpperCase() === 'SANCHES';

router.get('/config', async (_req, res) => res.json({ config: n.publica(await n.getConfig()), formas: n.FORMAS }));
router.put('/config', async (req, res) => {
  if (!ehAdmin(req)) throw new AppError(403, 'Somente o administrador configura a NFC-e.');
  const c = await n.salvaConfig(req.body ?? {});
  audita(res, { efeito: 'Configuração da NFC-e alterada' });
  res.json({ config: n.publica(c) });
});
router.get('/status/:id/itens', async (req, res) => res.json({ itens: await n.itensDaDiaria(Number(req.params.id)), notas: await n.listaNfce(Number(req.params.id)) }));
router.post('/status/:id/emitir', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  const r = await n.emitirNfce({ idStatus: Number(req.params.id), ids, cpf: req.body?.cpf, forma: req.body?.forma_pagamento, usuario: req.user?.usuario });
  audita(res, { efeito: `NFC-e ${r.serie}/${r.numero} emitida (R$ ${r.total})` });
  res.json(r);
});
export default router;
