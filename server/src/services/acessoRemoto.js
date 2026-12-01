import crypto from 'node:crypto';
import { pool } from '../db.js';
import { AppError, invalid } from '../errors.js';
import { pedeAoAgente } from './tunelAgente.js';

/**
 * Acesso remoto à máquina do cliente pelo RustDesk. O agente (Windows ou Ubuntu) instala/configura o RustDesk e devolve o ID;
 * a configuração (servidor próprio, chave, senha, ID) fica em tb_config_app (chave rustdesk_config). A senha só sai para o administrador.
 */
const CHAVE = 'rustdesk_config';
export const PADRAO = { servidor: '', chave: '', relay: '', senha: '', id: '', configurado_em: null };

export async function getConfig() {
  await pool.query('create table if not exists tb_config_app (chave varchar(60) primary key, valor text null, atualizado_em datetime null)');
  const [[r]] = await pool.query('select valor from tb_config_app where chave = ?', [CHAVE]);
  let v = {}; try { v = r?.valor ? JSON.parse(r.valor) : {}; } catch { v = {}; }
  return { ...PADRAO, ...v };
}
const grava = (c) => pool.query('insert into tb_config_app (chave, valor, atualizado_em) values (?, ?, now()) on duplicate key update valor = values(valor), atualizado_em = now()', [CHAVE, JSON.stringify(c)]);
export const publica = ({ senha, ...c }) => ({ ...c, tem_senha: Boolean(senha) });
export const geraSenha = () => crypto.randomBytes(12).toString('base64url');

const host = (v) => String(v ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
export function validaEntrada(b = {}) {
  const servidor = host(b.servidor), relay = host(b.relay), chave = String(b.chave ?? '').trim();
  for (const [n, v] of [['Servidor', servidor], ['Relay', relay]]) if (v && !/^[A-Za-z0-9.-]+(:\d{2,5})?$/.test(v)) throw invalid(`${n} inválido. Informe só o endereço (ex.: rustdesk.suaempresa.com.br).`);
  if (chave && !/^[A-Za-z0-9+/=_-]{20,120}$/.test(chave)) throw invalid('Chave pública inválida (copie o conteúdo de id_ed25519.pub do seu servidor RustDesk).');
  if (servidor && !chave) throw invalid('Com servidor próprio é preciso informar a chave pública dele.');
  return { servidor, relay, chave };
}
export async function salva(b) {
  const atual = await getConfig(); const n = validaEntrada(b);
  const c = { ...atual, ...n }; await grava(c); return c;
}
export async function statusAgente() {
  try { return { agente: true, ...(await pedeAoAgente('GET', '/rustdesk', undefined, 25_000)) }; }
  catch (e) { return { agente: false, aviso: e.message }; }
}
/** Instala/configura no computador do agente, define a senha e guarda o ID. */
export async function configura(b = {}) {
  const c = await salva(b);
  if (!c.senha) c.senha = geraSenha();
  const r = await pedeAoAgente('POST', '/rustdesk/configurar', { servidor: c.servidor, chave: c.chave, relay: c.relay, senha: c.senha }, 420_000);
  if (!r?.id) throw new AppError(502, 'O agente não devolveu o ID do RustDesk.');
  c.id = String(r.id); c.configurado_em = new Date().toISOString(); await grava(c);
  return { config: publica(c), log: r.log ?? [] };
}
export const novaSenha = async () => { const c = await getConfig(); c.senha = geraSenha(); await grava(c); return c; };
/** Link para abrir o RustDesk do técnico já conectando (só administrador). */
export const link = (c) => (c.id ? `rustdesk://connection/new/${c.id}${c.senha ? `?password=${encodeURIComponent(c.senha)}` : ''}` : '');
