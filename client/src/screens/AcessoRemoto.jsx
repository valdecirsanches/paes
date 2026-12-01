import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { confirmar, mensagem } from '../components/toast.jsx';

/** Outros ▸ Acesso remoto: o agente instala/configura o RustDesk na máquina do cliente (Windows ou Ubuntu) e informa o ID. */
export default function AcessoRemoto() {
  const [c, setC] = useState(null);
  const [f, setF] = useState({ servidor: '', chave: '', relay: '' });
  const [st, setSt] = useState(null);
  const [log, setLog] = useState([]);
  const [ocupado, setOcupado] = useState(false);
  const erro = (e) => mensagem('erro', e.message);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const carrega = useCallback(() => api.get('/acesso-remoto/config').then((r) => { setC(r); setF({ servidor: r.servidor, chave: r.chave, relay: r.relay }); }).catch(erro), []);
  const confere = useCallback(async () => { setOcupado(true); try { setSt(await api.get('/acesso-remoto/status')); } catch (e) { erro(e); } finally { setOcupado(false); } }, []);
  useEffect(() => { carrega(); confere(); }, [carrega, confere]);
  const exec = async (fn, ok) => { setOcupado(true); try { const r = await fn(); if (ok) mensagem('ok', ok); return r; } catch (e) { erro(e); return null; } finally { setOcupado(false); } };
  const salva = () => exec(async () => setC(await api.put('/acesso-remoto/config', f)), 'Servidor salvo.');
  const instala = async () => {
    if (!(await confirmar('O agente vai instalar/configurar o RustDesk neste computador e definir a senha de acesso. Pode levar alguns minutos. Continuar?'))) return;
    const r = await exec(() => api.post('/acesso-remoto/configurar', f), 'RustDesk configurado.');
    if (r) { setC(r.config); setLog(r.log ?? []); confere(); }
  };
  const novaSenha = async () => { if (await confirmar('Gerar uma nova senha? Depois clique em "Instalar/configurar" para aplicá-la na máquina do cliente.')) exec(async () => setC(await api.post('/acesso-remoto/nova-senha', {})), 'Nova senha gerada (aplique em Instalar/configurar).'); };
  const acessar = async () => { const r = await exec(() => api.get('/acesso-remoto/link')); if (r) { window.location.href = r.url; mensagem('aviso', `Abrindo o RustDesk… Se nada abrir, instale o RustDesk neste computador e conecte ao ID ${r.id}.`); } };
  const copia = async (t, m) => { try { await navigator.clipboard.writeText(t); mensagem('ok', m); } catch { mensagem('erro', 'Não consegui copiar.'); } };
  const copiaSenha = async () => { const r = await exec(() => api.get('/acesso-remoto/link')); if (r) copia(r.senha, 'Senha copiada.'); };
  if (!c) return <p style={{ padding: 16 }}>Carregando…</p>;
  const L = { display: 'grid', gap: 3, fontSize: 13 };
  const id = st?.id || c.id;
  return (
    <div style={{ padding: 14, display: 'grid', gap: 12, maxWidth: 720, overflow: 'auto', height: '100%', boxSizing: 'border-box' }}>
      <h2 style={{ margin: 0 }}>🖥 Acesso remoto (RustDesk)</h2>
      <p style={{ margin: 0, fontSize: 13, opacity: .8 }}>O <b>agente de impressão</b> do computador do cliente (Windows ou Ubuntu) instala e configura o RustDesk sozinho, define a senha e informa o ID. Só o administrador usa esta tela. Quem for acessar precisa ter o RustDesk instalado no próprio computador. No Ubuntu o agente precisa rodar como root (ou com sudo sem senha).</p>
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        <label style={L}>Servidor RustDesk próprio (vazio = servidores públicos)<input value={f.servidor} onChange={(e) => set('servidor', e.target.value)} placeholder="rustdesk.suaempresa.com.br" /></label>
        <label style={L}>Relay (vazio = o mesmo servidor)<input value={f.relay} onChange={(e) => set('relay', e.target.value)} /></label>
        <label style={{ ...L, gridColumn: '1 / -1' }}>Chave pública do servidor (id_ed25519.pub)<input value={f.chave} onChange={(e) => set('chave', e.target.value)} /></label>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="dr2-b" disabled={ocupado} onClick={salva}>💾 Salvar servidor</button>
        <button type="button" className="dr2-b prim" disabled={ocupado || st?.agente === false} onClick={instala}>⚙ Instalar/configurar na máquina do cliente</button>
        <button type="button" className="dr2-b" disabled={ocupado} onClick={confere}>🔄 Verificar</button>
        <button type="button" className="dr2-b" disabled={ocupado} onClick={novaSenha}>🔑 Nova senha</button>
      </div>
      <div style={{ border: '1px solid #e2d8c5', borderRadius: 8, padding: 12, background: '#fff', display: 'grid', gap: 8 }}>
        {st?.agente === false && <b style={{ color: '#a33' }}>⚠ {st.aviso}</b>}
        {st?.agente && st.suportado === false && <b style={{ color: '#a33' }}>⚠ {st.mensagem}</b>}
        {st?.agente && st.suportado && <b style={{ color: st.instalado ? '#1c6b34' : '#8a6a00' }}>{st.instalado ? '✅ RustDesk instalado na máquina do cliente' : '⏳ RustDesk ainda não instalado'}</b>}
        {id ? <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><span>ID: <b style={{ fontSize: 18 }}>{id}</b></span>
          <button type="button" className="dr2-b" onClick={() => copia(id, 'ID copiado.')}>📋 Copiar ID</button>
          <button type="button" className="dr2-b" disabled={ocupado} onClick={copiaSenha}>🔑 Copiar senha</button>
          <button type="button" className="dr2-b prim" disabled={ocupado} onClick={acessar}>🖥 Acessar</button></div> : <small>Sem ID ainda: clique em “Instalar/configurar”.</small>}
        {c.configurado_em && <small>Configurado em {new Date(c.configurado_em).toLocaleString('pt-BR')}. A senha fica guardada no banco do sistema.</small>}
        {log.length > 0 && <pre style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap' }}>{log.join('\n')}</pre>}
      </div>
    </div>
  );
}
