import { Router } from 'express';
import { AppError } from '../errors.js';
import * as w from '../services/whatsapp.js';
import { audita } from '../services/auditoria.js';

const router = Router();
const ehAdmin = (req) => String(req.user?.usuario ?? '').toUpperCase() === 'SANCHES';
const soAdmin = (req, _res, next) => (ehAdmin(req) ? next() : next(new AppError(403, 'Somente o administrador configura o WhatsApp.')));

router.get('/config', async (_req, res) => res.json(w.publica(await w.getConfig(), await w.lerImagem())));
router.put('/config', soAdmin, async (req, res) => { const c = await w.salvaConfig(req.body ?? {}); audita(res, { efeito: `Configuração do WhatsApp alterada (${c.provedor}, sessão ${c.sessao})` }); res.json(w.publica(c, await w.lerImagem())); });
// Para o ícone do topo: nunca dá erro; { ativo, estado }.
router.get('/estado', async (_req, res) => {
  const c = await w.getConfig();
  if (!c.ativo || !c.url) return res.json({ ativo: false, estado: 'desativado' });
  try { res.json({ ativo: true, estado: (await w.status({ rapido: true })).estado }); } catch { res.json({ ativo: true, estado: 'erro' }); }
});
// Imagem de abertura (enviada antes da primeira mensagem de cada envio). Só o administrador troca.
router.get('/imagem', async (_req, res) => { const i = await w.lerImagem(true); if (!i) return res.status(404).json({ error: 'Sem imagem.' }); res.setHeader('Content-Type', i.tipo); res.send(Buffer.from(i.dados)); });
router.put('/imagem', soAdmin, async (req, res) => {
  const m = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.imagem ?? ''));
  if (!m) throw new AppError(422, 'Envie uma imagem PNG ou JPEG.');
  await w.gravaImagem(Buffer.from(m[2], 'base64'), req.body?.nome, m[1]); audita(res, { efeito: `WhatsApp: imagem de abertura definida (${String(req.body?.nome ?? '').slice(0, 60)})` });
  res.json(w.publica(await w.getConfig(), await w.lerImagem()));
});
router.delete('/imagem', soAdmin, async (_req, res) => { await w.removeImagem(); audita(res, { efeito: 'WhatsApp: imagem de abertura removida' }); res.json(w.publica(await w.getConfig(), null)); });
router.get('/status', async (_req, res) => res.json(await w.status()));
router.post('/sessao', async (_req, res) => { const s = await w.criarSessao(); audita(res, { efeito: `WhatsApp: sessão criada/iniciada (${s.estado})` }); res.json(s); });
router.post('/reiniciar', async (_req, res) => { const s = await w.reiniciar(); audita(res, { efeito: `WhatsApp: sessão reiniciada (${s.estado})` }); res.json(s); });
router.post('/trocar-numero', async (_req, res) => { const s = await w.trocarNumero(); audita(res, { efeito: 'WhatsApp: número desconectado para troca (novo QR Code)' }); res.json(s); });
router.get('/qr', async (_req, res) => res.json({ qr: await w.qrCode() }));
router.post('/desconectar', async (_req, res) => { await w.desconectar(); audita(res, { efeito: 'WhatsApp desconectado' }); res.json({ ok: true }); });
router.post('/teste', async (req, res) => { const r = await w.enviarTexto(req.body?.numero, 'Teste do sistema Levpão: o WhatsApp está conectado. ✅'); audita(res, { efeito: `WhatsApp: teste enviado para ${r.numero}` }); res.json(r); });
export default router;
