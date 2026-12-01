import { pool } from '../db.js';
import { cpfCnpjValido } from './nfce.js';

const dig = (v) => String(v ?? '').replace(/\D/g, '');

/**
 * Nome do consumidor pelo CPF/CNPJ digitado no PDV. Ordem: vendas anteriores do PDV → cadastro de clientes (CNPJ/CPF) →
 * só para CNPJ, a BrasilAPI (dados públicos da Receita). Para CPF não há consulta pública gratuita: só o que o sistema já conhece.
 * Nunca lança erro: sem resposta, devolve { nome: '' } e a venda segue.
 */
export async function nomeDoDocumento(doc, f = fetch) {
  const d = dig(doc);
  if (![11, 14].includes(d.length) || !cpfCnpjValido(d)) return { valido: false, nome: '', fonte: null };
  try {
    const [[v]] = await pool.query("select consumidor from tb_pdv_venda where cpf = ? and consumidor is not null and consumidor <> '' order by id desc limit 1", [d]);
    if (v?.consumidor) return { valido: true, nome: v.consumidor, fonte: 'vendas anteriores' };
  } catch { /* tabela ainda não existe */ }
  try {
    const [[c]] = await pool.query("select razao_social from tb_clientes where replace(replace(replace(replace(cnpj, '.', ''), '-', ''), '/', ''), ' ', '') = ? limit 1", [d]);
    if (c?.razao_social) return { valido: true, nome: c.razao_social, fonte: 'cadastro de clientes' };
  } catch { /* sem cadastro */ }
  if (d.length === 14) {
    try {
      const r = await f(`https://brasilapi.com.br/api/cnpj/v1/${d}`, { signal: AbortSignal.timeout(6000), headers: { accept: 'application/json' } });
      if (r.ok) {
        const b = await r.json();
        const nome = String(b.razao_social || b.nome_fantasia || '').trim();
        if (nome) return { valido: true, nome, fantasia: b.nome_fantasia || '', situacao: b.descricao_situacao_cadastral || '', fonte: 'BrasilAPI (Receita)' };
      }
    } catch { /* sem internet/serviço fora: segue sem o nome */ }
  }
  return { valido: true, nome: '', fonte: null, aviso: d.length === 11 ? 'CPF: não há consulta pública gratuita; digite o nome se quiser.' : 'Não consegui consultar o CNPJ agora.' };
}
