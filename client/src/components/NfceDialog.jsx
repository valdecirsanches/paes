import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const moeda = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtCpf = (v) => { const d = String(v).replace(/\D/g, '').slice(0, 11); return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2'); };

/** Programação diária ▸ 🧾 NFC-e: emite a NFC-e (modelo 65) do cliente/dia selecionado e, na aba ⚙ Configurar, define série, CSC, ambiente etc. */
export default function NfceDialog({ status, onFechar, onAviso, abrirConfig = false }) {
  const [aba, setAba] = useState(abrirConfig ? 'cfg' : 'emitir');
  const [cfg, setCfg] = useState(null);
  const [formas, setFormas] = useState({});
  const [itens, setItens] = useState(null);
  const [notas, setNotas] = useState([]);
  const [marc, setMarc] = useState(new Set());
  const [cpf, setCpf] = useState('');
  const [forma, setForma] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [rascunho, setRascunho] = useState({});
  const [csc, setCsc] = useState('');

  const carregaItens = () => api.get(`/nfce/status/${status.id}/itens`).then((r) => { setItens(r.itens); setNotas(r.notas); setMarc(new Set(r.itens.map((i) => i.id))); }).catch((e) => setErro(e.message));
  useEffect(() => { api.get('/nfce/config').then((r) => { setCfg(r.config); setFormas(r.formas); setForma(r.config.forma_pagamento); }).catch((e) => setErro(e.message)); carregaItens(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = (e) => { if (e.key === 'Escape') onFechar(); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onFechar]);

  const total = useMemo(() => (itens ?? []).filter((i) => marc.has(i.id)).reduce((s, i) => s + i.valor, 0), [itens, marc]);
  const v = { ...(cfg ?? {}), ...rascunho };
  const mud = (k, val) => setRascunho((d) => ({ ...d, [k]: val }));

  const emitir = async () => {
    if (ocupado) return;
    setErro('');
    if (!window.confirm(`Emitir a NFC-e de ${moeda(total)} (${marc.size} item(ns))${cfg?.ambiente === 2 ? ' em HOMOLOGAÇÃO' : ' em PRODUÇÃO'}?`)) return;
    setOcupado(true);
    try {
      const r = await api.post(`/nfce/status/${status.id}/emitir`, { ids: [...marc], cpf: cpf.replace(/\D/g, ''), forma_pagamento: forma });
      onAviso?.(`NFC-e ${r.serie}/${r.numero} ${r.status.toLowerCase()} — ${moeda(r.total)}.`);
      setCpf(''); await carregaItens();
    } catch (e) { setErro(e.message); } finally { setOcupado(false); }
  };
  const gravaCfg = async () => {
    setOcupado(true); setErro('');
    try {
      const r = await api.put('/nfce/config', { ...rascunho, ...(csc ? { csc } : {}) });
      setCfg(r.config); setRascunho({}); setCsc(''); setForma(r.config.forma_pagamento); onAviso?.('Configuração da NFC-e gravada.');
    } catch (e) { setErro(e.message); } finally { setOcupado(false); }
  };
  const alterna = (id) => setMarc((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const sujo = Object.keys(rascunho).length > 0 || csc !== '';

  return (
    <div onClick={onFechar} style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0,0,0,.4)', display: 'grid', placeItems: 'center' }}>
      <div role="dialog" aria-label="NFC-e" onClick={(e) => e.stopPropagation()} style={{ background: '#fff', color: '#222', padding: 16, borderRadius: 8, width: 'min(720px, 96vw)', maxHeight: '92vh', overflow: 'auto', boxShadow: '0 6px 24px rgba(0,0,0,.35)', display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <b>🧾 NFC-e — {status?.nome ?? status?.cliente_nome ?? `programação ${status?.id}`}</b>
          <span style={{ display: 'flex', gap: 6 }}>
            <button type="button" className={`trb2-btn${aba === 'emitir' ? ' on' : ''}`} onClick={() => setAba('emitir')}>Emitir</button>
            <button type="button" className={`trb2-btn${aba === 'cfg' ? ' on' : ''}`} onClick={() => setAba('cfg')}>⚙ Configurar</button>
            <button type="button" className="trb2-btn" onClick={onFechar} aria-label="Fechar">✕</button>
          </span>
        </div>
        {cfg && cfg.ativo === false && aba === 'emitir' && <span style={{ color: '#a2531b' }}>A emissão de NFC-e está desativada — ative em ⚙ Configurar.</span>}
        {erro && <span style={{ color: '#b00020' }} role="alert">{erro}</span>}

        {aba === 'emitir' && (
          <>
            <div className="rolagem" style={{ maxHeight: 280, border: '1px solid #e2d8c5', borderRadius: 6 }}>
              <table className="grade">
                <thead><tr><th /><th>Hora</th><th>Produto</th><th>Qtde</th><th>Preço</th><th>Valor</th></tr></thead>
                <tbody>
                  {(itens ?? []).map((i) => (
                    <tr key={i.id} className="clicavel" onClick={() => alterna(i.id)}>
                      <td><input type="checkbox" checked={marc.has(i.id)} onChange={() => alterna(i.id)} /></td>
                      <td>{String(i.hora).slice(0, 5)}</td><td>{i.produto_codigo} — {i.descricao}</td><td style={{ textAlign: 'right' }}>{i.qtde}</td>
                      <td style={{ textAlign: 'right' }}>{moeda(i.preco / i.cada)}</td><td style={{ textAlign: 'right' }}>{moeda(i.valor)}</td>
                    </tr>
                  ))}
                  {itens && itens.length === 0 && <tr><td colSpan={6} className="vazio">Nenhum item com quantidade e preço neste dia.</td></tr>}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
              {(cfg?.pedir_cpf ?? true) && <label style={{ display: 'grid', gap: 3 }}>CPF do consumidor (opcional)<input value={cpf} onChange={(e) => setCpf(fmtCpf(e.target.value))} placeholder="000.000.000-00" inputMode="numeric" style={{ width: 160 }} /></label>}
              <label style={{ display: 'grid', gap: 3 }}>Forma de pagamento<select value={forma} onChange={(e) => setForma(e.target.value)}>{Object.entries(formas).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></label>
              <b style={{ marginLeft: 'auto', fontSize: 18 }}>Total {moeda(total)}</b>
              <button type="button" className="trb2-btn" disabled={ocupado || !marc.size || !cfg?.ativo} onClick={emitir}>{ocupado ? 'Emitindo…' : '🧾 Emitir NFC-e'}</button>
            </div>
            {notas.length > 0 && (
              <div>
                <small><b>Já emitidas para este dia</b></small>
                <table className="grade"><thead><tr><th>Nº</th><th>Série</th><th>Status</th><th>Total</th><th>Chave / erro</th></tr></thead>
                  <tbody>{notas.map((n) => <tr key={n.id}><td>{n.numero}</td><td>{n.serie}</td><td>{n.status}{n.ambiente === 2 ? ' (homol.)' : ''}</td><td style={{ textAlign: 'right' }}>{moeda(n.total)}</td><td style={{ fontSize: 11 }}>{n.chave || n.erro || ''}</td></tr>)}</tbody></table>
              </div>
            )}
          </>
        )}

        {aba === 'cfg' && cfg && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={!!v.ativo} onChange={(e) => mud('ativo', e.target.checked)} /> Emissão de NFC-e ativa</label>
            <label style={{ display: 'grid', gap: 3 }}>Ambiente<select value={v.ambiente} onChange={(e) => mud('ambiente', Number(e.target.value))}><option value={2}>2 — Homologação</option><option value={1}>1 — Produção</option></select></label>
            <label style={{ display: 'grid', gap: 3 }}>Série<input type="number" min="1" max="999" value={v.serie} onChange={(e) => mud('serie', e.target.value)} /></label>
            <label style={{ display: 'grid', gap: 3 }}>Próximo número<input type="number" min="1" value={v.proximo_numero} onChange={(e) => mud('proximo_numero', e.target.value)} /></label>
            <label style={{ display: 'grid', gap: 3 }}>ID do token (CSC ID)<input value={v.id_token} maxLength={6} onChange={(e) => mud('id_token', e.target.value)} /></label>
            <label style={{ display: 'grid', gap: 3 }}>CSC (código de segurança){cfg.tem_csc && <small>já cadastrado — preencha só para trocar</small>}<input type="password" autoComplete="new-password" value={csc} onChange={(e) => setCsc(e.target.value)} placeholder={cfg.tem_csc ? '••••••••' : ''} /></label>
            <label style={{ display: 'grid', gap: 3 }}>CFOP<input value={v.cfop} maxLength={4} onChange={(e) => mud('cfop', e.target.value)} /></label>
            <label style={{ display: 'grid', gap: 3 }}>Forma de pagamento padrão<select value={v.forma_pagamento} onChange={(e) => mud('forma_pagamento', e.target.value)}>{Object.entries(formas).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={!!v.pedir_cpf} onChange={(e) => mud('pedir_cpf', e.target.checked)} /> Perguntar CPF do consumidor</label>
            <label style={{ display: 'grid', gap: 3, gridColumn: '1 / -1' }}>Informações adicionais (opcional)<input value={v.observacao} maxLength={200} onChange={(e) => mud('observacao', e.target.value)} /></label>
            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="trb2-btn" disabled={!sujo} onClick={() => { setRascunho({}); setCsc(''); }}>Desfazer</button>
              <button type="button" className="trb2-btn" disabled={!sujo || ocupado} onClick={gravaCfg}>✔ Gravar</button>
            </div>
            <small style={{ gridColumn: '1 / -1' }}>Somente o administrador grava. O CSC fica só no servidor (nunca volta para a tela). A emissão usa a mesma API de NF-e; o endereço da NFC-e pode ser ajustado em NFCE_API_PATH no server/.env.</small>
          </div>
        )}
      </div>
    </div>
  );
}
