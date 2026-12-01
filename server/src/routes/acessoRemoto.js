import { Router } from 'express';
import { AppError } from '../errors.js';
import * as a from '../services/acessoRemoto.js';
import { audita } from '../services/auditoria.js';

const router = Router();
const soAdmin = (req, _res, next) => (String(req.user?.usuario ?? '').toUpperCase() === 'SANCHES' ? next() : next(new AppError(403, 'Somente o administrador usa o acesso remoto.')));
router.use(soAdmin);

router.get('/config', async (_req, res) => res.json(a.publica(await a.getConfig())));
router.put('/config', async (req, res) => { const c = await a.salva(req.body ?? {}); audita(res, { efeito: 'Acesso remoto: servidor RustDesk alterado' }); res.json(a.publica(c)); });
router.get('/status', async (_req, res) => res.json(await a.statusAgente()));
router.post('/configurar', async (req, res) => { const r = await a.configura(req.body ?? {}); audita(res, { efeito: `Acesso remoto: RustDesk configurado na máquina do agente (ID ${r.config.id})` }); res.json(r); });
router.post('/nova-senha', async (_req, res) => { await a.novaSenha(); audita(res, { efeito: 'Acesso remoto: nova senha gerada (aplique em "Instalar/configurar")' }); res.json(a.publica(await a.getConfig())); });
router.get('/link', async (_req, res) => {
  const c = await a.getConfig(); if (!c.id) throw new AppError(422, 'O RustDesk ainda não foi configurado na máquina do cliente.');
  audita(res, { efeito: `Acesso remoto: conexão aberta ao ID ${c.id}` }); res.json({ id: c.id, senha: c.senha, url: a.link(c) });
});
export default router;
