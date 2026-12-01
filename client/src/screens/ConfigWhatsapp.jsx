import { useCallback, useEffect, useState } from 'react';
import { api, imagemApi } from '../api.js';
import { confirmar, entrada, mensagem } from '../components/toast.jsx';

const ROT = { conectado: ['✅ Conectado', '#1c6b34'], aguardando_qr: ['📱 Aguardando leitura do QR Code', '#8a6a00'], iniciando: ['⏳ Iniciando…', '#8a6a00'], parado: ['⛔ Parado / desconectado', '#a33'], inexistente: ['Sessão ainda não criada', '#a33'], erro: ['⚠ Com erro', '#a33'] };

/** Outros ▸ Configuração WhatsApp: servidor WAHA ou Evolution API, sessão "Levpao", QR Code e teste de envio. */
export default function ConfigWhatsapp() {
  const [c, setC] = useState(null);
  const [f, setF] = useState({});
  const [st, setSt] = useState(null);
  const [qr, setQr] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [previa, setPrevia] = useState(null);
  const [pareando, setPareando] = useState(false); // depois de criar/reiniciar/trocar: segue consultando até conectar
  const erro = (e) => mensagem('erro', e.message);
  const carrega = useCallback(() => api.get('/whatsapp/config').then((r) => { setC(r); setF({ ativo: r.ativo, provedor: r.provedor, url: r.url, sessao: r.sessao, mensagem_final: r.mensagem_final, apikey: '' }); }).catch(erro), []);
  const confere = useCallback(async () => { try { const s = await api.get('/whatsapp/status'); setSt(s); if (s.estado === 'conectado') { setQr(null); setPareando(false); } else if (s.estado === 'aguardando_qr' || s.estado === 'iniciando') setQr((await api.get('/whatsapp/qr')).qr); else setQr(null); return s; } catch (e) { setSt({ estado: 'erro', detalhe: e.message }); setQr(null); return null; } }, []);
  useEffect(() => { carrega(); }, [carrega]);
  useEffect(() => { let vivo = true; if (c?.imagem) imagemApi(`/whatsapp/imagem?v=${c.imagem.bytes}`).then((u) => vivo && setPrevia(u)); else setPrevia(null); return () => { vivo = false; }; }, [c?.imagem?.bytes, c?.imagem?.nome]); // eslint-disable-line react-hooks/exhaustive-deps
  const escolheImagem = (e) => {
    const arq = e.target.files?.[0]; e.target.value = ''; if (!arq) return;
    if (!['image/png', 'image/jpeg'].includes(arq.type)) return mensagem('erro', 'Use uma imagem PNG ou JPEG.');
    if (arq.size > 3 * 1024 * 1024) return mensagem('erro', 'A imagem passa de 3 MB. Reduza o tamanho.');
    const fr = new FileReader();
    fr.onload = () => exec(async () => { setC(await api.put('/whatsapp/imagem', { imagem: fr.result, nome: arq.name })); }, 'Imagem definida: será enviada no início de toda mensagem.');
    fr.readAsDataURL(arq);
  };
  const tiraImagem = () => exec(async () => { setC(await api.del('/whatsapp/imagem')); }, 'Imagem removida.');
  useEffect(() => { if (c?.url) confere(); }, [c?.url, confere]);
  useEffect(() => { if (!pareando && st?.estado !== 'aguardando_qr' && st?.estado !== 'iniciando') return undefined; const t = setInterval(confere, 4000); return () => clearInterval(t); }, [st?.estado, pareando, confere]);
  const recebe = (r) => { setSt(r); setQr(r.qr ?? null); setPareando(r.estado !== 'conectado'); if (r.aviso) mensagem('aviso', r.aviso); };
  useEffect(() => { if (st) window.dispatchEvent(new Event('whatsapp-alterado')); }, [st?.estado]); // atualiza o ícone do topo
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const exec = async (fn, ok) => { setOcupado(true); try { const r = await fn(); if (ok) mensagem('ok', ok); return r; } catch (e) { erro(e); return null; } finally { setOcupado(false); } };
  const salva = () => exec(async () => { const r = await api.put('/whatsapp/config', f); setC(r); set('apikey', ''); }, 'Configuração do WhatsApp salva.');
  const sujo = c && (f.ativo !== c.ativo || f.provedor !== c.provedor || (f.url ?? '') !== (c.url ?? '') || (f.sessao ?? '') !== (c.sessao ?? '') || (f.mensagem_final ?? '') !== (c.mensagem_final ?? '') || f.apikey);
  const cria = async () => { if (sujo) await salva(); await exec(async () => { recebe(await api.post('/whatsapp/sessao', {})); }, null); };
  const teste = async () => { const n = await entrada('Número para o teste (DDD + número):'); if (n === null) return; exec(() => api.post('/whatsapp/teste', { numero: n }), 'Mensagem de teste enviada.'); };
  const reinicia = () => exec(async () => { recebe(await api.post('/whatsapp/reiniciar', {})); }, 'Sessão reiniciada.');
  const troca = async () => { if (!(await confirmar('Trocar o número? O WhatsApp atual será desconectado e aparecerá um novo QR Code para ler com o outro celular.'))) return; exec(async () => { recebe(await api.post('/whatsapp/trocar-numero', {})); }, 'Número desconectado — leia o novo QR Code.'); };
  const desconecta = () => exec(async () => { await api.post('/whatsapp/desconectar', {}); await confere(); }, 'Sessão desconectada.');
  if (!c) return <p style={{ padding: 16 }}>Carregando…</p>;
  const [rot, cor] = ROT[st?.estado] ?? ['Sem verificação', '#666'];
  const L = { display: 'grid', gap: 3, fontSize: 13 };
  return (
    <div style={{ padding: 14, display: 'grid', gap: 12, maxWidth: 720, overflow: 'auto', height: '100%', boxSizing: 'border-box' }}>
      <h2 style={{ margin: 0 }}>💬 Configuração do WhatsApp</h2>
      <p style={{ margin: 0, fontSize: 13, opacity: .8 }}>Qualquer usuário pode conectar, reiniciar e trocar o número (QR Code); só o administrador altera servidor, chave e nome da sessão. Usa o servidor <b>WAHA</b> ou <b>Evolution API</b>. A sessão padrão se chama <b>Levpao</b>. No PDV, “📲 WhatsApp” envia o recibo e o cupom em PDF ao cliente.</p>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!f.ativo} onChange={(e) => set('ativo', e.target.checked)} /> Enviar pelo WhatsApp (ativo)</label>
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        <label style={L}>Servidor<select value={f.provedor} onChange={(e) => set('provedor', e.target.value)}><option value="waha">WAHA</option><option value="evolution">Evolution API</option></select></label>
        <label style={L}>Nome da sessão / instância<input value={f.sessao ?? ''} onChange={(e) => set('sessao', e.target.value)} placeholder="Levpao" /></label>
        <label style={{ ...L, gridColumn: '1 / -1' }}>Endereço do servidor<input value={f.url ?? ''} onChange={(e) => set('url', e.target.value)} placeholder="ex.: http://192.168.0.10:3000" /></label>
        <label style={{ ...L, gridColumn: '1 / -1' }}>Chave da API (X-Api-Key / apikey){c.tem_apikey && <small style={{ color: '#1c6b34' }}>salva — deixe em branco para manter</small>}<input type="password" autoComplete="new-password" value={f.apikey ?? ''} onChange={(e) => set('apikey', e.target.value)} /></label>
        <div style={{ ...L, gridColumn: '1 / -1' }}>
          <span>Imagem de abertura (opcional) — enviada <b>sempre no início</b> de cada mensagem (logo, cartão, promoção…)</span>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {previa && <img src={previa} alt="Imagem de abertura" style={{ maxWidth: 160, maxHeight: 120, border: '1px solid #e2d8c5', borderRadius: 8, background: '#fff' }} />}
            <label className="dr2-b" style={{ cursor: 'pointer' }}>{c.imagem ? '🖼 Trocar imagem' : '🖼 Escolher imagem'}<input type="file" accept="image/png,image/jpeg" onChange={escolheImagem} style={{ display: 'none' }} /></label>
            {c.imagem && <button type="button" className="dr2-b" disabled={ocupado} onClick={tiraImagem}>✖ Remover</button>}
            {c.imagem && <small>{c.imagem.nome} · {Math.round(c.imagem.bytes / 1024)} KB</small>}
          </div>
          <small>PNG ou JPEG de até 3 MB. Só o administrador troca a imagem; o teste de envio já mostra como fica.</small>
        </div>
        <label style={{ ...L, gridColumn: '1 / -1' }}>Mensagem no fim do recibo (opcional)<input value={f.mensagem_final ?? ''} onChange={(e) => set('mensagem_final', e.target.value)} placeholder="ex.: Obrigado pela preferência!" /></label>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="dr2-b prim" disabled={ocupado} onClick={salva}>💾 Salvar</button>
        <button type="button" className="dr2-b" disabled={ocupado || !c.url && !f.url} onClick={cria}>➕ Criar/iniciar sessão “{f.sessao || 'Levpao'}”</button>
        <button type="button" className="dr2-b" disabled={ocupado} onClick={confere}>🔄 Verificar</button>
        <button type="button" className="dr2-b" disabled={ocupado || st?.estado !== 'conectado'} onClick={teste}>✉ Enviar teste</button>
        <button type="button" className="dr2-b" disabled={ocupado || !c.url} onClick={reinicia}>↻ Reiniciar sessão</button>
        <button type="button" className="dr2-b" disabled={ocupado || !c.url} onClick={troca}>📱 Trocar número</button>
        <button type="button" className="dr2-b" disabled={ocupado || st?.estado !== 'conectado'} onClick={desconecta}>⏏ Desconectar</button>
      </div>
      <div style={{ border: '1px solid #e2d8c5', borderRadius: 8, padding: 12, background: '#fff', display: 'grid', gap: 8 }}>
        <b style={{ color: cor }}>{rot}</b>{st?.detalhe && st.estado === 'erro' && <small style={{ color: '#a33', whiteSpace: 'pre-wrap' }}>{st.detalhe}</small>}
        {st?.numero && <small>Número: {st.numero}</small>}
        {pareando && !qr && st?.estado !== 'conectado' && <small>⏳ Preparando o QR Code…</small>}
        {qr && <div style={{ display: 'grid', gap: 6, justifyItems: 'center' }}><img src={qr} alt="QR Code do WhatsApp" style={{ width: 260, height: 260, background: '#fff' }} /><small>No celular: WhatsApp ▸ Aparelhos conectados ▸ Conectar um aparelho ▸ leia este código.</small></div>}
      </div>
    </div>
  );
}
