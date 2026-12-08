import { Router } from 'express';
import fs from 'node:fs';
import { AppError } from '../errors.js';
import { audita } from '../services/auditoria.js';
import * as b from '../services/backup.js';

/** Ferramentas ▸ Backup e restauração: SÓ o administrador (SANCHES). */
const router = Router();
router.use((req, _res, next) => (String(req.user?.usuario ?? '').toUpperCase() === 'SANCHES' ? next() : next(new AppError(403, 'Somente o administrador usa o backup do banco.'))));

router.get('/status', async (_req, res) => res.json({ config: await b.getConfig(), pastaPadrao: b.pastaPadrao(), saude: await b.saude(), ...b.emExecucao(), historico: await b.execucoes(), arquivos: await b.listaArquivos() }));
router.put('/config', async (req, res) => { const c = await b.salvaConfig(req.body ?? {}); audita(res, { efeito: `Backup do banco: rotina ${c.ativo ? 'ativada' : 'desativada'} (${c.pasta || 'sem pasta'}; ${c.dias.join(',')}; ${c.horas.join(',')}; manter ${c.manter})` }); res.json(c); });
router.post('/testar-pasta', (req, res) => { b.validaPasta(String(req.body?.pasta ?? '').trim()); res.json({ ok: true }); });
router.post('/executar', async (_req, res) => { const r = await b.executarRotina('manual'); audita(res, { efeito: 'Backup do banco: execução manual iniciada' }); res.json(r); });
// baixa um backup NOVO direto pelo navegador (sem gravar na pasta do servidor)
router.post('/enviar', async (req, res) => { const r = await b.enviarArquivo(String(req.body?.nome ?? '')); audita(res, { efeito: `Backup do banco: ${req.body?.nome} enviado ao upload (${r.destino})` }); res.json(r); });
router.get('/baixar-agora', async (_req, res) => {
  res.set({ 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="${b.nomeArquivo()}"` });
  audita(res, { efeito: 'Backup do banco: download imediato' });
  try { await b.copiarBanco(res); } catch (e) { console.error('[backup] download:', e.message); res.destroy(e); }
});
router.get('/arquivos/:nome', async (req, res) => { const c = await b.caminhoArquivo(req.params.nome); audita(res, { efeito: `Backup do banco: download de ${req.params.nome}` }); res.download(c, req.params.nome); });
router.delete('/arquivos/:nome', async (req, res) => { const c = await b.caminhoArquivo(req.params.nome); fs.unlinkSync(c); audita(res, { efeito: `Backup do banco: arquivo ${req.params.nome} excluído` }); res.json({ ok: true }); });
export default router;
