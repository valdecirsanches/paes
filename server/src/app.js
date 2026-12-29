import ajudaRoutes from './routes/ajuda.js';
import express from 'express';
import cors from 'cors';
import { dbConfig, explicaErroDb, pool } from './db.js';
import statusRoutes from './routes/status.js';
import diariaRoutes from './routes/diaria.js';
import dashboardRoutes from './routes/dashboard.js';
import conflitosRoutes from './routes/conflitos.js';
import fixaRoutes from './routes/fixa.js';
import apoioRoutes from './routes/apoio.js';
import relatoriosRoutes from './routes/relatorios.js';
import reclamacoesRoutes from './routes/reclamacoes.js';
import mercadoriasRoutes from './routes/mercadorias.js';
import producaoRoutes from './routes/producao.js';
import faturamentoRoutes from './routes/faturamento.js';
import nfeRoutes from './routes/nfe.js';
import nfceRoutes from './routes/nfce.js';
import pdvRoutes from './routes/pdv.js';
import whatsappRoutes from './routes/whatsapp.js';
import acessoRemotoRoutes from './routes/acessoRemoto.js';
import restauracaoRoutes from './routes/restauracao.js';
import backupRoutes from './routes/backup.js';
import comandasRoutes from './routes/comandas.js';
import cargasRoutes from './routes/cargas.js';
import itinerarioRoutes from './routes/itinerario.js';
import tributosRoutes from './routes/tributos.js';
import reajusteRoutes from './routes/reajuste.js';
import funcionariosRoutes from './routes/funcionarios.js';
import clientesRoutes from './routes/clientes.js';
import produtosRoutes from './routes/produtos.js';
import authRoutes from './routes/auth.js';
import agenteRoutes from './routes/agente.js';
import impressaoRoutes from './routes/impressao.js';
import agenteTunelRoutes from './routes/agenteTunel.js';
import layoutEtiquetasRoutes from './routes/layoutEtiquetas.js';
import nfsConfirmadasRoutes from './routes/nfsConfirmadas.js';
import { invalidaMercadorias } from './services/mercCache.js';
import { exigeLogin } from './services/auth.js';
import { exigeDispositivo } from './services/dispositivos.js';
import auditoriaRoutes from './routes/auditoria.js';
import temaRoutes from './routes/tema.js';
import cepRoutes from './routes/cep.js';
import { auditoria } from './services/auditoria.js';
import usuariosRoutes from './routes/usuarios.js';
import telaPrincipalRoutes from './routes/telaPrincipal.js';
import extrasRoutes from './routes/extras.js';
import dispositivosAdmin, { publica as dispositivoPublico } from './routes/dispositivos.js';

export const app = express();
const origens = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: origens.length ? origens : true }));
app.use(express.json({ limit: '6mb' })); // etiquetas em PNG/base64 vão para a ponte de impressão
// Diagnóstico de instabilidade: pedido que demora mais de LENTO_MS (padrão 3 s) ou termina em 5xx vai para o log com a espera do pool do banco
app.use('/api', (req, res, next) => {
  const ini = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - ini;
    if (/^\/api\/(health|agente-tunel)/.test(req.originalUrl)) return;
    if (ms >= Number(process.env.LENTO_MS || 3000) || res.statusCode >= 500) {
      const p = pool.pool?._allConnections?.length ?? '?'; const f = pool.pool?._freeConnections?.length ?? '?'; const q = pool.pool?._connectionQueue?.length ?? '?';
      console.warn(`[lento] ${new Date().toISOString()} ${req.method} ${req.originalUrl.slice(0, 120)} → ${res.statusCode} em ${ms} ms (banco: ${p} conexões, ${f} livres, ${q} na fila)`);
    }
  });
  next();
});

// Agente de impressão (conecta de dentro para fora, autenticado pelo token do agente): antes de dispositivo/login/auditoria
app.use('/api/agente-tunel', agenteTunelRoutes);
// Auditoria: primeiro de tudo em /api, para registrar também logins, negações (dispositivo/login) e erros
app.use('/api', auditoria);
// Dispositivo habilitado: antes do login (a tela de bloqueio mostra o código). /api/dispositivo e /api/health são livres.
app.use('/api', exigeDispositivo);
app.use('/api/dispositivo', dispositivoPublico);
// Login obrigatório em /api (menos /api/auth/login e /api/health). O usuário da sessão vira req.userId (logs de diária/fixa).
app.use('/api', exigeLogin);
// qualquer gravação feita por esta API esvazia o cache de Mercadorias (o resto é conferido a cada 8 s)
app.use('/api', (req, res, next) => { if (req.method !== 'GET') res.on('finish', () => { if (res.statusCode < 400) invalidaMercadorias(); }); next(); });
app.use('/api/auth', authRoutes);
app.use('/api/dispositivos', dispositivosAdmin);
app.use('/api/auditoria', auditoriaRoutes);
app.use('/api/tema', temaRoutes);
app.use('/api/cep', cepRoutes);
app.use('/api/tela-principal', telaPrincipalRoutes);
app.use('/api/agente', agenteRoutes);
app.use('/api/ajuda', ajudaRoutes);
app.use('/api/impressao', impressaoRoutes);
app.use('/api/layout-etiquetas', layoutEtiquetasRoutes);

// Teste rápido de conexão: abra http://localhost:5071/api/health
app.get('/api/health', async (_req, res) => {
  try {
    const [[r]] = await pool.query('select version() as versao, database() as banco');
    res.json({ ok: true, host: dbConfig.host, banco: r.banco, mysql: r.versao });
  } catch (err) {
    res.status(503).json({ ok: false, host: dbConfig.host, banco: dbConfig.database, message: explicaErroDb(err), code: err.code });
  }
});

app.use('/api/status', statusRoutes);
app.use('/api/mercadorias', mercadoriasRoutes);
app.use('/api/producao', producaoRoutes);
app.use('/api/extras', extrasRoutes);
app.use('/api/faturamento', faturamentoRoutes);
app.use('/api/nfe', nfeRoutes);
app.use('/api/nfce', nfceRoutes);
app.use('/api/pdv', pdvRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/acesso-remoto', acessoRemotoRoutes);
app.use('/api/restauracao', restauracaoRoutes);
app.use('/api/backup', backupRoutes);
app.use('/api/comandas', comandasRoutes);
app.use('/api/cargas', cargasRoutes);
app.use('/api/itinerario', itinerarioRoutes);
app.use('/api/tributos', tributosRoutes);
app.use('/api/reajuste', reajusteRoutes);
app.use('/api/nfs', nfsConfirmadasRoutes);
app.use('/api/cadastros/funcionarios', funcionariosRoutes);
app.use('/api/cadastros/usuarios', usuariosRoutes);
app.use('/api/cadastros/clientes', clientesRoutes);
app.use('/api/cadastros/produtos', produtosRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/conflitos', conflitosRoutes);
app.use('/api', diariaRoutes);
app.use('/api', fixaRoutes);
app.use('/api', apoioRoutes);
app.use('/api', relatoriosRoutes);
app.use('/api', reclamacoesRoutes);

app.use((req, res) => res.status(404).json({ message: 'Rota não encontrada.' }));

// Express 5 já encaminha erros de handlers async para cá.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  // O Cloudflare troca qualquer 502/504 vindo da origem pela página "Bad gateway" e esconde a mensagem; falhas da API de NF-e saem como 424.
  if (err.status) return res.status([502, 504].includes(err.status) ? 424 : err.status).json({ message: err.message, ...err.extra });
  console.error(`[${req.method} ${req.originalUrl}]`, err);
  // Erro de banco/servidor: mostra o motivo (a rede é interna) em vez de um "erro interno" mudo.
  return res.status(500).json({ message: explicaErroDb(err), code: err.code });
});
