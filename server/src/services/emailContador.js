import { zipArquivos } from './nfceRelatorio.js';

/**
 * Envio das NF-e ao contador em ZIP(s): todas as notas selecionadas (XML + DANFE) compactadas e divididas em partes que cabem num e-mail.
 * Funções de acesso (arquivos da nota, envio, registro) entram por injeção — a rota passa as reais e os testes passam simuladas.
 */
export const LIMITE_PARTE = 12 * 1024 * 1024; // bytes brutos por ZIP (o e-mail leva ~33% a mais em base64; a maioria dos SMTP aceita 20–25 MB)

/** Agrupa notas em partes sem passar do limite (os arquivos de uma nota ficam na mesma parte). `notas`: [{ id, arquivos:[{nome, conteudo}] }] */
export function agrupaPartes(notas, limite = LIMITE_PARTE) {
  const partes = []; let atual = []; let bytes = 0;
  for (const n of notas) {
    const t = n.arquivos.reduce((s, a) => s + a.conteudo.length, 0);
    if (atual.length && bytes + t > limite) { partes.push(atual); atual = []; bytes = 0; }
    atual.push(n); bytes += t;
  }
  if (atual.length) partes.push(atual);
  return partes;
}

const csvCel = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
export const csvRelacao = (notas) => `﻿${['Numero;Serie;Chave;Emissao;Cliente;Valor;Status', ...notas.map((n) => [n.numero, n.serie, n.chave, n.emissao, csvCel(n.cliente), String(n.valor ?? '').replace('.', ','), n.status].join(';'))].join('\r\n')}\r\n`;

const moeda = (n) => Number(n ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (n) => Number(n.numero) || 0;

/** Monta os ZIPs (um por parte) e o texto do e-mail de cada um. */
export function montaPartes(notas, { empresa = '', periodo = '', limite = LIMITE_PARTE } = {}) {
  const partes = agrupaPartes(notas, limite); const total = partes.length;
  return partes.map((ns, i) => {
    const arqs = ns.flatMap((n) => n.arquivos);
    arqs.push({ nome: 'relacao-notas.csv', conteudo: Buffer.from(csvRelacao(ns.map((n) => n.info)), 'utf8') });
    const numeros = ns.map((n) => num(n.info)).filter(Boolean);
    const faixa = numeros.length ? `NF-e ${Math.min(...numeros)} a ${Math.max(...numeros)}` : '';
    const valor = ns.reduce((s, n) => s + Number(n.info.valor || 0), 0);
    const nome = `nfe${periodo ? `-${periodo.replace(/[^0-9a-zA-Z]+/g, '-')}` : ''}-parte-${String(i + 1).padStart(2, '0')}-de-${String(total).padStart(2, '0')}.zip`;
    const assunto = `NF-e${empresa ? ` - ${empresa}` : ''}${periodo ? ` - ${periodo}` : ''} - parte ${i + 1}/${total}`;
    const mensagem = [`Prezado(a),`, `Segue a parte ${i + 1} de ${total} das notas fiscais eletrônicas${empresa ? ` de ${empresa}` : ''}${periodo ? ` (${periodo})` : ''}.`,
      `Notas nesta parte: ${ns.length}${faixa ? ` (${faixa})` : ''}. Valor total: ${moeda(valor)}.`,
      `O arquivo ZIP traz ${[arqs.some((a) => a.nome.startsWith('XML/')) && 'os XMLs (pasta XML)', arqs.some((a) => a.nome.startsWith('DANFE/')) && 'os DANFEs em PDF (pasta DANFE)'].filter(Boolean).join(' e ')} e a relação das notas (relacao-notas.csv).`, total > 1 ? `Os demais arquivos seguem em e-mails separados.` : '', `Atenciosamente.`].filter(Boolean).join('\n\n');
    return { indice: i + 1, total, notas: ns, zip: zipArquivos(arqs), nome, assunto, mensagem };
  });
}

/** Roda com no máximo `n` tarefas ao mesmo tempo. */
export async function emParalelo(itens, n, fn) {
  let i = 0; const trab = async () => { while (i < itens.length) { const k = i++; await fn(itens[k], k); } };
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trab));
}

const jobs = new Map();
export const estadoJob = (id) => jobs.get(id) ?? null;
/** Pede para parar: não reúne mais notas nem envia as partes que faltam (e-mail já enviado não volta). */
export function cancelaJob(id) { const j = jobs.get(id); if (!j) return null; if (!j.concluido) { j.cancelado = true; j.log.push('Cancelamento pedido…'); } return j; }
let seq = 0;

/**
 * Coleta os arquivos, compacta e envia. Devolve o job na hora (andamento via estadoJob). `d` = { ids, notaDe(id) → {info, arquivos, aviso}, envia(parte), registra(parte, resultado), concorrencia, limite, empresa, periodo }
 */
export function iniciaJob(d) {
  const id = `ctd${Date.now().toString(36)}${++seq}`;
  const job = { id, fase: 'coletando', total: d.ids.length, feitos: 0, partes: 0, enviadas: 0, ignoradas: [], falhas: [], avisos: [], log: [], concluido: false };
  jobs.set(id, job); setTimeout(() => jobs.delete(id), 3 * 3600_000).unref?.();
  (async () => {
    try {
      const coletadas = [];
      await emParalelo(d.ids, d.concorrencia ?? 4, async (nid, k) => {
        if (job.cancelado) return;
        try { const r = await d.notaDe(nid); if (r.ignorar) job.ignoradas.push(r.ignorar); else { coletadas[k] = r; if (r.aviso) job.avisos.push(r.aviso); } }
        catch (e) { job.falhas.push(`NFe ${nid}: ${e.message}`); }
        job.feitos += 1;
      });
      if (job.cancelado) { job.fase = 'cancelado'; job.log.push('Cancelado: nada foi enviado.'); job.concluido = true; return; }
      const notas = coletadas.filter(Boolean);
      if (!notas.length) throw new Error('Nenhuma nota com arquivo para enviar.');
      job.fase = 'compactando';
      const partes = montaPartes(notas, { empresa: d.empresa, periodo: d.periodo, limite: d.limite });
      job.partes = partes.length; job.fase = 'enviando';
      for (const p of partes) {
        if (job.cancelado) { job.log.push(`Cancelado: ${partes.length - job.enviadas - job.falhas.filter((f) => f.startsWith('Parte')).length} parte(s) não enviada(s).`); break; }
        try { await d.envia(p); job.enviadas += 1; job.log.push(`Parte ${p.indice}/${p.total}: ${p.notas.length} nota(s), ${(p.zip.length / 1048576).toFixed(1)} MB — enviada.`); await d.registra?.(p, true); }
        catch (e) { job.falhas.push(`Parte ${p.indice}/${p.total}: ${e.message}`); await d.registra?.(p, false, e.message).catch(() => {}); }
      }
      job.fase = job.cancelado ? 'cancelado' : job.falhas.length && !job.enviadas ? 'erro' : 'concluido';
    } catch (e) { job.fase = 'erro'; job.falhas.push(e.message); }
    job.concluido = true;
  })();
  return job;
}
