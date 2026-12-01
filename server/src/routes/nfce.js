import { Router } from 'express';
import { AppError, invalid } from '../errors.js';
import * as n from '../services/nfce.js';
import { pool } from '../db.js';
import { listaEmails, criaTransporte, enviaEmail } from '../services/emailNfe.js';
import * as rel from '../services/nfceRelatorio.js';
import * as wa from '../services/whatsapp.js';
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
  res.json({ itens: (await n.itensDaDiaria(id)).map((i) => ({ ...i, emitida: emit.get(i.id) ?? null })), notas: await n.listaNfce(id), consumidor: await n.consumidorDoStatus(id).catch(() => ({ documento: '', nome: '' })) });
});
router.post('/status/:id/emitir', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  const r = await n.emitirNfce({ idStatus: Number(req.params.id), ids, cpf: req.body?.cpf, nome: req.body?.nome, pagamentos: req.body?.pagamentos, usuario: req.user?.usuario });
  audita(res, { efeito: `NFC-e ${r.serie}/${r.numero} ${r.ambiente} autorizada (R$ ${r.total})` });
  res.json(r);
});
// ---- Relatório de NFC-e do período (tela, PDF, CSV e e-mail para a contabilidade) ----
const filtroRel = (q) => ({ de: q.de, ate: q.ate, ambiente: q.ambiente, status: q.status });
router.get('/relatorio', async (req, res) => res.json(await rel.relatorioNfce(filtroRel(req.query))));
router.get('/relatorio.csv', async (req, res) => {
  const r = await rel.relatorioNfce(filtroRel(req.query));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="nfce-${r.de}-a-${r.ate}.csv"`); res.send(rel.csvRelatorio(r));
});
router.get('/relatorio.pdf', async (req, res) => {
  const r = await rel.relatorioNfce(filtroRel(req.query)); const [[e]] = await pool.query('select razao, fantasia from tb_nfe_config limit 1').catch(() => [[{}]]);
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="nfce-${r.de}-a-${r.ate}.pdf"`); res.send(await rel.pdfRelatorio(r, e?.fantasia || e?.razao || ''));
});
// Destinatários propostos: PARA = e-mails da contabilidade; CC = cópia (e-mail de cópia da configuração da NF-e).
router.get('/relatorio/email', async (req, res) => {
  const [[cfg]] = await pool.query('select * from tb_nfe_config limit 1').catch(() => [[null]]);
  const c = cfg ?? {};
  const r = req.query.de && req.query.ate ? await rel.relatorioNfce(filtroRel(req.query)).catch(() => null) : null;
  const emp = c.fantasia || c.razao || '';
  res.json({ smtp: !!String(c.email_servidor ?? '').trim(), para: listaEmails(c.nfe_email_contabilidade).ok, cc: listaEmails(c.email_cc).ok,
    assunto: `Relatório de NFC-e${req.query.de ? ` ${String(req.query.de).split('-').reverse().join('/')} a ${String(req.query.ate).split('-').reverse().join('/')}` : ''}${emp ? ` - ${emp}` : ''}`,
    mensagem: `Prezados,\n\nSegue o relatório das NFC-e emitidas no período${r ? `: ${r.resumo.autorizadas.qtd} autorizada(s) no valor de ${Number(r.resumo.autorizadas.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} e ${r.resumo.canceladas.qtd} cancelada(s)` : ''}.\n\nAtenciosamente,\n${emp}`.trim() });
});
router.post('/relatorio/email', async (req, res) => {
  const b = req.body ?? {}; const para = listaEmails((b.para ?? []).join?.(';') ?? b.para); const cc = listaEmails((b.cc ?? []).join?.(';') ?? b.cc);
  if (para.invalidos.length || cc.invalidos.length) throw invalid(`E-mail inválido: ${[...para.invalidos, ...cc.invalidos].join(', ')}`);
  if (!para.ok.length) throw invalid('Informe ao menos um e-mail de destino.');
  const r = await rel.relatorioNfce(filtroRel(b)); const [[cfg]] = await pool.query('select * from tb_nfe_config limit 1');
  const transporte = criaTransporte(cfg); const nome = `nfce-${r.de}-a-${r.ate}`; const anexos = []; const avisos = [];
  if (b.anexarPdf !== false) anexos.push({ filename: `${nome}.pdf`, content: await rel.pdfRelatorio(r, cfg.fantasia || cfg.razao || ''), contentType: 'application/pdf' });
  if (b.anexarCsv) anexos.push({ filename: `${nome}.csv`, content: rel.csvRelatorio(r), contentType: 'text/csv; charset=utf-8' });
  if (b.anexarXml) { const { arqs, falhas } = await rel.xmlsDoRelatorio(r); if (arqs.length) anexos.push({ filename: `${nome}-xml.zip`, content: rel.zipArquivos(arqs), contentType: 'application/zip' }); if (falhas.length) avisos.push(`XML não obtido de: ${falhas.slice(0, 10).join('; ')}`); }
  const env = await enviaEmail(cfg, { para: para.ok, cc: cc.ok, assunto: String(b.assunto ?? '').trim() || `Relatório de NFC-e ${r.de} a ${r.ate}`, mensagem: String(b.mensagem ?? '').trim() || 'Segue o relatório de NFC-e em anexo.', anexos }, transporte);
  audita(res, { efeito: `Relatório de NFC-e ${r.de} a ${r.ate} enviado por e-mail a ${para.ok.join('; ')}` });
  res.json({ ok: true, para: para.ok, cc: cc.ok, anexos: anexos.map((a) => a.filename), avisos, ...env });
});
router.get('/:id/cupom', async (req, res) => res.json(await n.cupomDados(Number(req.params.id))));
// Envia o CUPOM da NFC-e (imagem desenhada pelo navegador) + resumo em texto por WhatsApp.
router.post('/:id/whatsapp', async (req, res) => {
  const cupom = await n.cupomDados(Number(req.params.id)); const c = await wa.getConfig();
  const texto = wa.textoRecibo({ venda: { id: null, total: cupom.total, itens: [] }, cupom, final: c.mensagem_final });
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.imagem ?? ''));
  if (m) await wa.enviarImagem(req.body?.numero, Buffer.from(m[1], 'base64'), `NFC-e-${cupom.numero}.png`, texto, { abertura: !req.body?.semAbertura }); else await wa.enviarTexto(req.body?.numero, texto);
  audita(res, { efeito: `NFC-e ${cupom.serie}/${cupom.numero} enviada por WhatsApp${m ? ' com o cupom' : ''}` });
  res.json({ ok: true, cupom: !!m });
});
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
