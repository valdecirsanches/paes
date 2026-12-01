import { Router } from 'express';
import { AppError } from '../errors.js';
import * as w from '../services/whatsapp.js';
import { audita } from '../services/auditoria.js';

const router = Router();
const ehAdmin = (req) => String(req.user?.usuario ?? '').toUpperCase() === 'SANCHES';
const soAdmin = (req, _res, next) => (ehAdmin(req) ? next() : next(new AppError(403, 'Somente o administrador configura o WhatsApp.')));

router.get('/config', async (_req, res) => res.json(w.publica(await w.getConfig())));
router.put('/config', soAdmin, async (req, res) => { const c = await w.salvaConfig(req.body ?? {}); audita(res, { efeito: `Configuração do WhatsApp alterada (${c.provedor}, sessão ${c.sessao})` }); res.json(w.publica(c)); });
// Para o ícone do topo: nunca dá erro; { ativo, estado }.
router.get('/estado', async (_req, res) => {
  const c = await w.getConfig();
  if (!c.ativo || !c.url) return res.json({ ativo: false, estado: 'desativado' });
  try { res.json({ ativo: true, estado: (await w.status()).estado }); } catch { res.json({ ativo: true, estado: 'erro' }); }
});
router.get('/status', async (_req, res) => res.json(await w.status()));
router.post('/sessao', soAdmin, async (_req, res) => { const s = await w.criarSessao(); audita(res, { efeito: `WhatsApp: sessão criada/iniciada (${s.estado})` }); res.json(s); });
router.post('/reiniciar', soAdmin, async (_req, res) => { const s = await w.reiniciar(); audita(res, { efeito: `WhatsApp: sessão reiniciada (${s.estado})` }); res.json(s); });
router.post('/trocar-numero', soAdmin, async (_req, res) => { const s = await w.trocarNumero(); audita(res, { efeito: 'WhatsApp: número desconectado para troca (novo QR Code)' }); res.json(s); });
router.get('/qr', soAdmin, async (_req, res) => res.json({ qr: await w.qrCode() }));
router.post('/desconectar', soAdmin, async (_req, res) => { await w.desconectar(); audita(res, { efeito: 'WhatsApp desconectado' }); res.json({ ok: true }); });
router.post('/teste', async (req, res) => { const r = await w.enviarTexto(req.body?.numero, 'Teste do sistema Levpão: o WhatsApp está conectado. ✅'); audita(res, { efeito: `WhatsApp: teste enviado para ${r.numero}` }); res.json(r); });
export default router;
