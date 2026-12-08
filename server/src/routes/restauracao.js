import { Router } from 'express';
import { createWriteStream, existsSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pool } from '../db.js';
import { AppError, invalid } from '../errors.js';
import { audita } from '../services/auditoria.js';
import { bloqueado, hashSenha, limpaFalhas, registraFalha } from '../services/auth.js';
import { analisa, executa } from '../services/restoreSql.js';
import { caminhoArquivo } from '../services/backup.js';

/**
 * Ferramentas ▸ Restaurar banco (.sql): SÓ o administrador (SANCHES).
 * Fluxo: enviar o arquivo → o servidor ANALISA (sem tocar no banco) → o administrador confirma (backup feito, nome do banco e senha) → restaura.
 */
const router = Router();
router.use((req, _res, next) => (String(req.user?.usuario ?? '').toUpperCase() === 'SANCHES' ? next() : next(new AppError(403, 'Somente o administrador restaura o banco de dados.'))));

const BANCO = () => process.env.DB_NAME;
const LIMITE = () => (Number(process.env.RESTORE_MAX_MB) || 4096) * 1024 * 1024;
const PREFIXO = 'paes-restore-';
let job = null; // um de cada vez

const apaga = (f) => { try { if (f && existsSync(f)) unlinkSync(f); } catch { /* já foi */ } };
const descarta = (j) => { if (j && !j.externo) apaga(j.caminho); }; // o arquivo da pasta de backup nunca é apagado aqui
// restos de uma execução interrompida (API reiniciada no meio): limpa ao subir
try { for (const f of readdirSync(tmpdir())) if (f.startsWith(PREFIXO)) apaga(path.join(tmpdir(), f)); } catch { /* sem acesso à pasta temporária */ }

const publico = () => (!job ? { fase: 'vazio', banco: BANCO() } : {
  fase: job.fase, banco: BANCO(), nome: job.nome, tamanho: job.tamanho, usuario: job.usuario, inicio: job.inicio, fim: job.fim,
  progresso: job.progresso, analise: job.analise && { ...job.analise, tabelas: job.analise.tabelas.slice(0, 400), totalTabelas: job.analise.tabelas.length },
  resultado: job.resultado, erro: job.erro,
});
const ocupada = () => job && ['enviando', 'analisando', 'restaurando'].includes(job.fase);

router.get('/status', (_req, res) => res.json(publico()));

// Envio em pedaços: o navegador manda o arquivo em partes (cada pedido < 100 MB, limite do Cloudflare à frente do site).
// POST /enviar?nome=X&seq=0..n-1&total=n  — seq 0 abre o envio, as seguintes anexam NA ORDEM; a última dispara a análise.
const OCIOSO_MS = 3 * 60 * 1000; // envio parado há mais que isso pode ser substituído
router.post('/enviar', async (req, res) => {
  const nome = String(req.query.nome ?? 'dump.sql').replace(/[^\w.\- ()]/g, '_').slice(0, 120);
  const seq = Number(req.query.seq ?? 0); const total = Number(req.query.total ?? 1);
  if (!Number.isInteger(seq) || !Number.isInteger(total) || total < 1 || total > 2000 || seq < 0 || seq >= total) throw invalid('Parte inválida.');
  if (!/\.(sql|gz)$/i.test(nome)) throw invalid('Envie um arquivo .sql ou .sql.gz.');
  const declarado = Number(req.headers['content-length'] ?? 0);
  if (seq === 0) {
    // recomeçar um envio que ficou pela metade: do mesmo usuário vale na hora; de outro, só depois de parado
    if (job?.fase === 'enviando' && (job.usuario === req.user.usuario || Date.now() - (job.atividade ?? 0) > OCIOSO_MS)) { descarta(job); job = null; }
    if (ocupada()) throw new AppError(409, 'Já existe um envio, análise ou restauração em andamento.');
    descarta(job);
    const caminho = path.join(tmpdir(), `${PREFIXO}${Date.now()}${/\.gz$/i.test(nome) ? '.sql.gz' : '.sql'}`);
    job = { fase: 'enviando', nome, tamanho: 0, caminho, usuario: req.user.usuario, inicio: new Date().toISOString(), progresso: { comandos: 0, lidos: 0 }, cancelar: false, proxima: 0, total, recebido: 0, atividade: Date.now() };
  } else if (!job || job.fase !== 'enviando' || job.nome !== nome || job.total !== total || job.proxima !== seq || job.usuario !== req.user.usuario) {
    throw new AppError(409, 'O envio foi interrompido ou as partes chegaram fora de ordem. Comece de novo.');
  }
  const meu = job; meu.atividade = Date.now();
  const conta = new Transform({ transform(c, _e, cb) { meu.recebido += c.length; if (meu.recebido > LIMITE()) cb(new AppError(413, `Arquivo maior que o limite de ${Math.round(LIMITE() / 1048576)} MB (RESTORE_MAX_MB).`)); else cb(null, c); } });
  const falha = (e) => { apaga(meu.caminho); if (job === meu) job = null; throw e instanceof AppError ? e : new AppError(400, `Envio interrompido: ${e.message}`); };
  if (declarado > LIMITE()) falha(new AppError(413, 'Arquivo maior que o limite permitido.'));
  try { await pipeline(req, conta, createWriteStream(meu.caminho, { flags: 'a' })); } catch (e) { falha(e); }
  if (job !== meu) throw new AppError(409, 'O envio foi cancelado.');
  meu.tamanho = meu.recebido; meu.proxima = seq + 1;
  if (seq < total - 1) return res.json(publico());
  if (meu.recebido === 0) falha(invalid('O arquivo está vazio.'));
  meu.fase = 'analisando';
  analisa(meu.caminho, BANCO(), (p) => { meu.progresso = p; })
    .then((a) => { meu.analise = a; meu.fase = a.proibidos.length || a.semDados ? 'bloqueado' : 'pronto'; if (a.semDados && !a.proibidos.length) meu.erro = { mensagem: 'O arquivo não tem CREATE TABLE nem INSERT: não parece um dump de dados.' }; })
    .catch((e) => { meu.fase = 'erro'; meu.erro = { mensagem: `Não consegui ler o arquivo (se enviou em partes, confira se estão todas e se são do mesmo backup): ${e.message}` }; });
  res.json(publico());
});

// restaura um backup que já está na pasta do servidor (sem enviar o arquivo pelo navegador)
router.post('/usar-arquivo', async (req, res) => {
  if (ocupada()) throw new AppError(409, 'Já existe um envio, análise ou restauração em andamento.');
  const caminho = await caminhoArquivo(req.body?.nome);
  descarta(job);
  const meu = { fase: 'analisando', nome: path.basename(caminho), tamanho: statSync(caminho).size, caminho, externo: true, usuario: req.user.usuario, inicio: new Date().toISOString(), progresso: { comandos: 0, lidos: 0 }, cancelar: false };
  job = meu;
  analisa(caminho, BANCO(), (p) => { meu.progresso = p; })
    .then((a) => { meu.analise = a; meu.fase = a.proibidos.length || a.semDados ? 'bloqueado' : 'pronto'; })
    .catch((e) => { meu.fase = 'erro'; meu.erro = { mensagem: `Não consegui ler o arquivo: ${e.message}` }; });
  res.json(publico());
});

router.post('/executar', async (req, res) => {
  if (!job || job.fase !== 'pronto') throw new AppError(409, 'Envie e analise um arquivo antes de restaurar.');
  const { senha, confirmacao, backupFeito } = req.body ?? {};
  if (backupFeito !== true) throw invalid('Confirme que você fez um backup do banco atual.');
  if (String(confirmacao ?? '').trim().toLowerCase() !== String(BANCO()).toLowerCase()) throw invalid(`Digite exatamente o nome do banco (${BANCO()}) para confirmar.`);
  const chave = `${req.ip}|restore|${req.user.id}`;
  const espera = bloqueado(chave);
  if (espera) return res.status(429).json({ message: `Muitas tentativas. Aguarde ${espera}s.` });
  const [[u]] = await pool.query('select id from tb_usuarios where id = ? and senha = ?', [req.user.id, hashSenha(String(senha ?? ''))]);
  if (!u) { registraFalha(chave); return res.status(401).json({ message: 'Senha incorreta.' }); }
  limpaFalhas(chave);
  const meu = job; meu.fase = 'restaurando'; meu.inicio = new Date().toISOString(); meu.fim = null; meu.progresso = { comandos: 0, lidos: 0 }; meu.erro = null; meu.cancelar = false;
  audita(res, { efeito: `RESTAURAÇÃO DO BANCO ${BANCO()} iniciada com o arquivo ${meu.nome} (${meu.analise.comandos} comandos, ${meu.analise.tabelas.length} tabelas)` });
  console.warn(`[restauracao] ${req.user.usuario} iniciou a restauração de ${BANCO()} (${meu.nome}).`);
  executa({ pool, caminho: meu.caminho, banco: BANCO(), progresso: (p) => { meu.progresso = { ...meu.progresso, ...p }; }, cancelado: () => meu.cancelar })
    .then((r) => {
      meu.resultado = r; meu.fim = new Date().toISOString();
      meu.fase = r.erro ? 'erro' : r.cancelado ? 'cancelado' : 'concluido';
      if (r.erro) meu.erro = { mensagem: `Falhou no comando ${r.erro.n}: ${r.erro.mensagem}`, trecho: r.erro.trecho };
      console.warn(`[restauracao] ${meu.fase}: ${r.comandos} comandos, ${r.tabelas} tabelas${r.erro ? `; erro: ${r.erro.mensagem}` : ''}`);
    })
    .catch((e) => { meu.fase = 'erro'; meu.fim = new Date().toISOString(); meu.erro = { mensagem: e.message }; console.error('[restauracao] erro:', e.message); })
    .finally(() => descarta(meu));
  res.json(publico());
});

router.post('/cancelar', (_req, res) => {
  if (!job) return res.json(publico());
  if (job.fase === 'restaurando') { job.cancelar = true; return res.json({ ...publico(), aviso: 'Cancelando depois do comando atual. O banco pode ficar com parte dos dados restaurados.' }); }
  if (job.fase === 'analisando') throw new AppError(409, 'Aguarde o fim da análise para descartar.');
  descarta(job); job = null; res.json(publico());
});

export default router;
