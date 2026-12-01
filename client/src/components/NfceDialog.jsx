import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { confirmar, entrada, mensagem } from './toast.jsx';
import { imprimirDocumento, temDestino, cupomHtmlComoPng } from '../lib/impressora.js';
import { montaCupomNfce } from '../lib/cupomNfce.js';
import { juntaAbertura } from '../lib/aberturaWhatsapp.js';

const moeda = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDoc = (v) => { const d = String(v).replace(/\D/g, '').slice(0, 14); if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2'); return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2'); };
const BANDEIRAS = { '': '—', '01': 'Visa', '02': 'Mastercard', '03': 'American Express', '04': 'Sorocred', '05': 'Diners', '06': 'Elo', '07': 'Hipercard', '08': 'Aura', '09': 'Cabal', '99': 'Outros' };
const ELETRONICOS = ['03', '04', '17', '10', '11'];
const S = { campo: { display: 'grid', gap: 3, fontSize: 13 }, sec: { border: '1px solid #e2d8c5', borderRadius: 8, padding: 12, display: 'grid', gap: 10, background: '#fff' }, h: { margin: 0, fontSize: 14 }, linha: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10 }, nota: { fontSize: 12, color: '#7a6a50' } };

/** Programação diária ▸ 🧾 NFC-e. Emitir: itens do cliente/dia + CPF/CNPJ + pagamentos. ⚙ Configurar: mesma organização do app Facil (loja física). */
/** Imprime o cupom da NFC-e (bobina 80 mm, com QR Code) na impressora definida em Ferramentas › Configurar impressoras ("Cupom da NFC-e").
 *  Sem impressora definida nesta estação, cai no diálogo do navegador com o MESMO cupom (não no DANFE em A4). */
export async function imprimeCupom(id) {
  const d = await api.get(`/nfce/${id}/cupom`);
  const doc = await montaCupomNfce(d);
  const como = await imprimirDocumento('nfce', { ...doc, semNavegador: false }, (t, m) => mensagem(t === 'erro' ? 'erro' : 'aviso', m));
  if (como === 'navegador' && !temDestino('nfce')) mensagem('info', 'Dica: defina a impressora térmica da NFC-e em Ferramentas › Configurar impressoras (“Cupom da NFC-e”) para imprimir direto, sem esta janela.');
  return como;
}
/** Abre o CUPOM da NFC-e (80 mm, com QR Code) numa janela para ver/imprimir/salvar em PDF — não o DANFE A4 da API. */
export const abreCupom = async (id) => {
  const w = window.open('', '_blank'); // abre já, dentro do clique, para o navegador não bloquear
  if (!w) throw new Error('O navegador bloqueou a janela do cupom. Libere pop-ups para este site.');
  try {
    const { corpo, css } = await montaCupomNfce(await api.get(`/nfce/${id}/cupom`));
    w.document.open();
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Cupom NFC-e</title><style>body{margin:0;background:#e9e9e9;font-family:Arial}.pg{width:80mm;margin:12px auto;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.3)}.bar{text-align:center;padding:10px}.bar button{font-size:15px;padding:8px 16px;cursor:pointer}@media print{body{background:#fff}.pg{margin:0;box-shadow:none}.bar{display:none}}${css}</style></head><body><div class="bar"><button onclick="print()">🖨 Imprimir / Salvar em PDF</button></div><div class="pg">${corpo}</div></body></html>`);
    w.document.close();
  } catch (e) { w.close(); throw e; }
};

/** Envia o cupom da NFC-e por WhatsApp (imagem do cupom + resumo). `rota` = POST que recebe { numero, imagem }. */
export async function enviaCupomWhatsapp(nfceId, rota, numeroInicial = '') {
  const n = await entrada('WhatsApp do cliente (DDD + número):', numeroInicial); if (n === null) return false;
  let imagem; let semAbertura = false;
  try { ({ imagem, semAbertura } = await juntaAbertura(await cupomHtmlComoPng(await montaCupomNfce(await api.get(`/nfce/${nfceId}/cupom`))))); } catch (e) { mensagem('aviso', `Não consegui desenhar o cupom (${e.message}); vai só o resumo em texto.`); }
  const r = await api.post(rota ?? `/nfce/${nfceId}/whatsapp`, { numero: n, imagem, semAbertura });
  mensagem('ok', r.cupom ? 'Cupom da NFC-e enviado por WhatsApp.' : 'Resumo enviado por WhatsApp (sem imagem do cupom).');
  return true;
}

export default function NfceDialog({ status, onFechar, onAviso, abrirConfig = false, embutido = false }) {
  const [aba, setAba] = useState(abrirConfig ? 'cfg' : 'emitir');
  const [cfg, setCfg] = useState(null);
  const [pend, setPend] = useState([]);
  const [formas, setFormas] = useState({});
  const [itens, setItens] = useState(null);
  const [notas, setNotas] = useState([]);
  const [marc, setMarc] = useState(new Set());
  const [doc, setDoc] = useState('');
  const [nome, setNome] = useState('');
  const avisouCons = useRef(false);
  const docTocado = useRef(false); // se o usuário mexeu no documento/nome, a recarga da lista não sobrescreve
  const [pags, setPags] = useState([{ meio: '01', valor: '' }]);
  const setErro = (m) => { if (m) mensagem('erro', m); };
  const [ocupado, setOcupado] = useState(false);
  const [rasc, setRasc] = useState({});
  const [cscs, setCscs] = useState({ h: '', p: '' });
  const cancelar = async (n) => {
    const just = await entrada(`CANCELAR a NFC-e ${n.serie}/${n.numero}?\nInforme a justificativa (15 a 255 caracteres):`);
    if (just === null) return;
    if (String(just).trim().length < 15) { mensagem('aviso', 'A justificativa precisa ter pelo menos 15 caracteres. Nada foi cancelado.'); return; }
    if (!(await confirmar(`Confirma o cancelamento fiscal da NFC-e ${n.serie}/${n.numero}? Não pode ser desfeito.`))) return;
    setOcupado(true);
    try {
      const r = await api.post(`/nfce/${n.id}/cancelar`, { justificativa: String(just).trim() });
      mensagem('ok', r.mensagem ?? 'NFC-e cancelada.');
      onAviso?.(r.mensagem ?? 'NFC-e cancelada.');
      await carregaItens();
    } catch (e) { mensagem('erro', e.message); } finally { setOcupado(false); }
  };
  const imprimir = async (id) => { setErro(''); try { await imprimeCupom(id); } catch (e) { setErro(e.message); } };
  const zap = async (id) => { setErro(''); try { await enviaCupomWhatsapp(id); } catch (e) { setErro(e.message); } };
  const abrir = async (id) => { setErro(''); try { await abreCupom(id); } catch (e) { setErro(e.message); } };

  const carregaItens = () => (status.id ? api.get(`/nfce/status/${status.id}/itens`).then((r) => { setItens(r.itens); setNotas(r.notas); if (r.consumidor?.documento && !docTocado.current) { setDoc(fmtDoc(r.consumidor.documento)); setNome(r.consumidor.nome ?? ''); } else if (r.consumidor?.aviso && !avisouCons.current) { avisouCons.current = true; mensagem('info', r.consumidor.aviso); } setMarc(new Set(r.itens.filter((i) => !i.emitida).map((i) => i.id))); }) : Promise.resolve()).catch((e) => setErro(e.message));
  useEffect(() => { api.get('/nfce/config').then((r) => { setCfg(r.config); setFormas(r.formas); setPend(r.pendencias); }).catch((e) => setErro(e.message)); carregaItens(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = (e) => { if (e.key === 'Escape') onFechar(); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onFechar]);

  const total = useMemo(() => (itens ?? []).filter((i) => marc.has(i.id)).reduce((s, i) => s + i.valor, 0), [itens, marc]);
  const v = { ...(cfg ?? {}), ...rasc };
  const mud = (k, val) => setRasc((d) => ({ ...d, [k]: val }));
  const prod = v.ambiente === 'producao';
  const sujo = Object.keys(rasc).length > 0 || cscs.h !== '' || cscs.p !== '';
  const autorizadas = notas.filter((n) => n.status === 'AUTORIZADA');
  const tudoEmitido = !!itens?.length && itens.every((i) => i.emitida);
  const podeEmitir = !ocupado && marc.size > 0 && !!cfg?.ativo && pend.length === 0;
  const maq = v.maquininhas ?? [];
  const setPag = (i, k, val) => setPags((l) => l.map((p, n) => (n === i ? { ...p, [k]: val } : p)));

  const emitir = async () => {
    if (ocupado) return;
    setErro('');
    const lista = pags.map((p) => ({ ...p, valor: p.valor === '' ? (pags.length === 1 ? total : 0) : Number(String(p.valor).replace(',', '.')) })).filter((p) => p.valor > 0);
    if (!(await confirmar(`Emitir a NFC-e de ${moeda(total)} (${marc.size} item(ns)) em ${cfg?.ambiente === 'producao' ? 'PRODUÇÃO (valor fiscal)' : 'HOMOLOGAÇÃO (testes)'}?`))) return;
    setOcupado(true);
    try {
      const r = await api.post(`/nfce/status/${status.id}/emitir`, { ids: [...marc], cpf: doc.replace(/\D/g, ''), nome, pagamentos: lista });
      onAviso?.(`NFC-e ${r.serie}/${r.numero} autorizada — ${moeda(r.total)}.`);
      if (cfg?.imprimir_automatico) imprimir(r.id);
      setDoc(''); setNome(''); setPags([{ meio: '01', valor: '' }]); await carregaItens();
    } catch (e) { setErro(e.message); await carregaItens(); } finally { setOcupado(false); }
  };
  const grava = async () => {
    setOcupado(true); setErro('');
    try {
      const corpo = { ...rasc, ...(cscs.h ? { csc_homologacao: cscs.h } : {}), ...(cscs.p ? { csc_producao: cscs.p } : {}) };
      if (rasc.ambiente === 'producao' && cfg.ambiente !== 'producao') {
        const c = await entrada('Em produção as NFC-e têm valor fiscal. Para confirmar, digite PRODUCAO:');
        if (c !== 'PRODUCAO') { setOcupado(false); if (c !== null) mensagem('aviso', 'Confirmação diferente de PRODUCAO: ambiente NÃO alterado.'); return; }
        corpo.confirmacao = c;
      }
      const r = await api.put('/nfce/config', corpo);
      setCfg(r.config); setPend(r.pendencias); setRasc({}); setCscs({ h: '', p: '' }); onAviso?.('Configuração da NFC-e salva.');
    } catch (e) { setErro(e.message); } finally { setOcupado(false); }
  };
  const alterna = (id) => setMarc((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const inp = (k, props = {}) => <input value={v[k] ?? ''} onChange={(e) => mud(k, e.target.value)} {...props} />;
  const chk = (k, rot, dica) => <label style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 13 }}><input type="checkbox" checked={!!v[k]} onChange={(e) => mud(k, e.target.checked)} /><span>{rot}{dica && <small style={{ display: 'block', ...S.nota }}>{dica}</small>}</span></label>;

  const hom = (cfg?.ambiente ?? 'homologacao') !== 'producao';
  return (
    <div onClick={embutido ? undefined : onFechar} style={embutido ? { height: '100%', display: 'grid' } : { position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0,0,0,.4)', display: 'grid', placeItems: 'center' }}>
      <div role="dialog" aria-label="NFC-e" className="nfd" onClick={(e) => e.stopPropagation()} style={{ background: '#faf6ee', color: '#222', width: embutido ? '100%' : 'min(900px, 97vw)', height: embutido ? '100%' : 'min(92vh, 860px)', borderRadius: 10, boxShadow: '0 8px 30px rgba(0,0,0,.4)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <header style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: '#5a3a1a', color: '#fff' }}>
          <b style={{ fontSize: 16 }}>🧾 NFC-e</b>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: .9 }}>{status?.id ? (status.unidade_nome ?? status.nome ?? `programação ${status.id}`) : 'Configuração'}</span>
          {cfg && <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10, background: hom ? '#e8c36a' : '#c0392b', color: hom ? '#4a3a00' : '#fff' }}>{hom ? 'HOMOLOGAÇÃO (testes)' : 'PRODUÇÃO'}</span>}
          <button type="button" onClick={onFechar} aria-label="Fechar" style={{ background: 'transparent', border: '1px solid rgba(255,255,255,.5)', color: '#fff', borderRadius: 6, width: 32, height: 32, cursor: 'pointer', fontSize: 16 }}>✕</button>
        </header>
        <nav style={{ flex: 'none', display: 'flex', gap: 4, padding: '8px 14px 0', borderBottom: '2px solid #e2d8c5', background: '#f3ecdd' }}>
          {[['emitir', '🧾 Emitir', !status?.id], ['cfg', '⚙ Configurar', false]].map(([k, rot, off]) => (
            <button key={k} type="button" disabled={off} onClick={async () => { if (k === 'emitir' && sujo && !(await confirmar('Há alterações não salvas na configuração. Sair sem salvar?'))) return; setAba(k); }}
              style={{ padding: '8px 16px', border: 0, borderBottom: aba === k ? '3px solid #5a3a1a' : '3px solid transparent', background: aba === k ? '#faf6ee' : 'transparent', fontWeight: aba === k ? 700 : 500, cursor: off ? 'not-allowed' : 'pointer', borderRadius: '6px 6px 0 0', marginBottom: -2, opacity: off ? .5 : 1 }}>{rot}</button>
          ))}
        </nav>
        <div className="nfd-corpo">

          {aba === 'emitir' && (
            <>
              {cfg && !cfg.ativo && <div className="nfd-alerta">A emissão de NFC-e está desativada — ative em ⚙ Configurar.</div>}
              {cfg?.ativo && pend.length > 0 && <div className="nfd-alerta"><b>Falta configurar:</b> {pend.join(' · ')} <button type="button" className="nfd-btn" onClick={() => setAba('cfg')}>Abrir configuração</button></div>}

              {autorizadas.map((n) => (
                <section key={n.id} className="nfd-hero">
                  <div className="nfd-hero-i" aria-hidden="true">✔</div>
                  <div className="nfd-hero-t">
                    <div className="nfd-hero-h">{tudoEmitido ? 'NFC-e autorizada' : 'NFC-e autorizada (parte dos itens)'}<span className="nfd-chip ok">{n.ambiente === 'homologacao' ? 'homologação' : 'produção'}</span></div>
                    <div className="nfd-hero-n">NFC-e {n.serie}/{n.numero} · <b>{moeda(n.total)}</b></div>
                    <div className="nfd-chave">{n.chave}</div>
                  </div>
                  <div className="nfd-hero-a">
                    <button type="button" className="nfd-btn pri" onClick={() => imprimir(n.id)}>🖨 Imprimir cupom</button>
                    <button type="button" className="nfd-btn" onClick={() => abrir(n.id)}>📄 Ver / PDF do cupom</button>
                    <button type="button" className="nfd-btn" onClick={() => zap(n.id)}>📲 WhatsApp</button>
                    <button type="button" className="nfd-btn perigo" disabled={ocupado} title="Cancelamento fiscal na SEFAZ (a SEFAZ costuma aceitar até ~30 min após a autorização). Libera a programação." onClick={() => cancelar(n)}>✖ Cancelar NFC-e</button>
                  </div>
                </section>
              ))}

              <section className="nfd-card">
                <div className="nfd-card-h">
                  <b>Itens da programação</b>
                  {itens?.some((i) => !i.emitida) && <label className="nfd-todos"><input type="checkbox" checked={marc.size > 0 && marc.size === itens.filter((i) => !i.emitida).length} onChange={(e) => setMarc(e.target.checked ? new Set(itens.filter((i) => !i.emitida).map((i) => i.id)) : new Set())} /> Marcar todos</label>}
                </div>
                <div className="nfd-itens">
                  {(itens ?? []).map((i) => (
                    <label key={i.id} className={`nfd-item${i.emitida ? ' feito' : ''}${marc.has(i.id) ? ' marc' : ''}`}>
                      <input type="checkbox" disabled={!!i.emitida} checked={marc.has(i.id)} onChange={() => alterna(i.id)} />
                      <span className="nfd-hora">{String(i.hora).slice(0, 5)}</span>
                      <span className="nfd-prod"><span className="nfd-nome"><b>{i.produto_codigo}</b> {i.descricao}</span>{i.emitida && <em className="nfd-chip ok">✔ NFC-e {i.emitida.serie}/{i.emitida.numero}</em>}
                        <small>{i.qtde} × {(Math.round((i.preco / i.cada) * 1000) / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 3 })}</small></span>
                      <b className="nfd-val">{moeda(i.valor)}</b>
                    </label>
                  ))}
                  {itens && itens.length === 0 && <p className="nfd-vazio">Nenhum item com quantidade e preço neste dia.</p>}
                </div>
              </section>

              {!tudoEmitido && (
                <div className="nfd-duas">
                  {(cfg?.pedir_cpf ?? true) && (
                    <section className="nfd-card">
                      <div className="nfd-card-h"><b>Consumidor</b><small>opcional</small></div>
                      <label style={S.campo}>CPF/CNPJ na nota<input value={doc} onChange={(e) => { docTocado.current = true; setDoc(fmtDoc(e.target.value)); }} placeholder="000.000.000-00" inputMode="numeric" /></label>
                      <label style={S.campo}>Nome do consumidor<input value={nome} onChange={(e) => { docTocado.current = true; setNome(e.target.value); }} maxLength={60} /></label>
                    </section>
                  )}
                  <section className="nfd-card">
                    <div className="nfd-card-h"><b>Pagamento</b><small>total {moeda(total)}</small></div>
              {pags.map((p, i) => (
                <div key={i} className="nfd-pag">
                  <label style={S.campo}>Forma<select value={p.meio} onChange={(e) => setPag(i, 'meio', e.target.value)}>{Object.entries(formas).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></label>
                  <label style={S.campo}>Valor<input value={p.valor} placeholder={pags.length === 1 ? total.toFixed(2).replace('.', ',') : ''} onChange={(e) => setPag(i, 'valor', e.target.value)} inputMode="decimal" /></label>
                  {ELETRONICOS.includes(p.meio) ? (
                    <>
                      <label style={S.campo}>Maquininha<select value={p.maquininha_id ?? ''} onChange={(e) => setPag(i, 'maquininha_id', e.target.value)}><option value="">—</option>{(cfg?.maquininhas ?? []).map((m) => <option key={m.id} value={m.id}>{m.nome || m.cnpj}</option>)}</select></label>
                      <label style={S.campo}>Bandeira<select value={p.bandeira ?? ''} onChange={(e) => setPag(i, 'bandeira', e.target.value)}>{Object.entries(BANDEIRAS).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></label>
                      <label style={S.campo}>Autorização<input value={p.autorizacao ?? ''} onChange={(e) => setPag(i, 'autorizacao', e.target.value)} /></label>
                    </>
                  ) : null}
                  {pags.length > 1 ? <button type="button" className="nfd-btn" aria-label="Remover pagamento" onClick={() => setPags((l) => l.filter((_, n) => n !== i))}>🗑</button> : null}
                </div>
              ))}
                    <button type="button" className="nfd-btn" style={{ justifySelf: 'start' }} onClick={() => setPags((l) => [...l, { meio: '01', valor: '' }])}>＋ Outra forma de pagamento</button>
                  </section>
                </div>
              )}

              {notas.length > 0 && (
                <details className="nfd-card nfd-hist">
                  <summary>Histórico de tentativas deste dia ({notas.length})</summary>
                  {notas.map((n) => (
                    <div key={n.id} className="nfd-hrow">
                      <span className={`nfd-chip ${n.status === 'AUTORIZADA' ? 'ok' : n.status === 'CANCELADA' ? 'cinza' : 'ruim'}`}>{n.status}</span>
                      <b>{n.serie}/{n.numero}</b><span>{moeda(n.total)}{n.ambiente === 'homologacao' ? ' · homol.' : ''}</span>
                      <span className="nfd-hmsg">{n.chave || n.erro || ''}</span>
                      {n.status === 'AUTORIZADA' && n.tem_pdf ? <span className="nfd-hbt"><button type="button" className="nfd-btn" onClick={() => imprimir(n.id)}>🖨</button><button type="button" className="nfd-btn" onClick={() => abrir(n.id)}>PDF</button><button type="button" className="nfd-btn" onClick={() => zap(n.id)} title="Enviar por WhatsApp">📲</button></span> : null}
                    </div>
                  ))}
                </details>
              )}
            </>
          )}

          {aba === 'cfg' && cfg && (
            <div style={{ display: 'grid', gap: 10 }}>
            {v.ativo && (pend.length
              ? <div style={{ border: '1px solid #e8c36a', background: '#fff7df', borderRadius: 8, padding: 10, fontSize: 13 }}><b>Falta configurar para a NFC-e sair:</b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{pend.map((p) => <li key={p}>{p}</li>)}</ul></div>
              : <div style={{ border: '1px solid #9ccc8a', background: '#eef8e9', borderRadius: 8, padding: 8, fontSize: 13 }}>✔ Tudo pronto para emitir NFC-e em {cfg.ambiente === 'producao' ? 'produção' : 'homologação'}.</div>)}

            <section style={S.sec}>
              <h4 style={S.h}>NFC-e</h4>
              {chk('ativo', 'Emissão de NFC-e ativa')}
              <div style={S.linha}>
                <label style={S.campo}>Ambiente<select value={v.ambiente} onChange={(e) => mud('ambiente', e.target.value)}><option value="homologacao">Homologação (testes)</option><option value="producao">Produção (valor fiscal)</option></select></label>
                <label style={S.campo}>Série<small style={S.nota}>Separada da série da NF-e.</small><input type="number" min="1" max="889" value={v.serie} onChange={(e) => mud('serie', e.target.value)} /></label>
                <label style={S.campo}>Próximo nº ({prod ? 'produção' : 'homologação'})<input type="number" min="1" value={prod ? v.proximo_producao : v.proximo_homologacao} onChange={(e) => mud(prod ? 'proximo_producao' : 'proximo_homologacao', e.target.value)} /></label>
              </div>
              <div style={{ background: '#f3efe8', borderRadius: 8, padding: 10, display: 'grid', gap: 8 }}>
                <b style={{ fontSize: 13 }}>CSC — Código de Segurança do Contribuinte</b>
                <small style={S.nota}>Gerado no site da SEFAZ do seu estado (um para homologação e outro para produção). Usado no QR Code da NFC-e. O valor fica só no servidor. O <b>ID do CSC</b> é o número (ex.: 1) que a SEFAZ mostra junto do código — o cinza no campo é só exemplo, digite o seu e clique em Salvar.</small>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,120px)', gap: 8 }} className="nfce-csc">
                  <label style={S.campo}>CSC de homologação{cfg.tem_csc_homologacao && <small style={S.nota}>já cadastrado — preencha só para trocar</small>}<input type="password" autoComplete="new-password" value={cscs.h} onChange={(e) => setCscs((c) => ({ ...c, h: e.target.value }))} placeholder={cfg.tem_csc_homologacao ? '••••••••' : ''} /></label>
                  <label style={S.campo}>ID do CSC<small style={{ ...S.nota, color: cfg.id_csc_homologacao ? '#2f6b1f' : '#a2531b' }}>{cfg.id_csc_homologacao ? `salvo: ${cfg.id_csc_homologacao}` : 'nada salvo ainda'}</small>{inp('id_csc_homologacao', { inputMode: 'numeric', placeholder: 'ex.: 1', maxLength: 6 })}</label>
                  <label style={S.campo}>CSC de produção{cfg.tem_csc_producao && <small style={S.nota}>já cadastrado — preencha só para trocar</small>}<input type="password" autoComplete="new-password" value={cscs.p} onChange={(e) => setCscs((c) => ({ ...c, p: e.target.value }))} placeholder={cfg.tem_csc_producao ? '••••••••' : ''} /></label>
                  <label style={S.campo}>ID do CSC<small style={{ ...S.nota, color: cfg.id_csc_producao ? '#2f6b1f' : '#a2531b' }}>{cfg.id_csc_producao ? `salvo: ${cfg.id_csc_producao}` : 'nada salvo ainda'}</small>{inp('id_csc_producao', { inputMode: 'numeric', placeholder: 'ex.: 1', maxLength: 6 })}</label>
                </div>
              </div>
              <div style={S.linha}>
                <label style={S.campo}>Natureza da operação{inp('natureza', { maxLength: 60 })}</label>
                <label style={S.campo}>CFOP (5xxx)<small style={S.nota}>Venda presencial: operação interna.</small>{inp('cfop', { maxLength: 4 })}</label>
              </div>
              <small style={S.nota}>Certificado, emitente e o endereço da API de emissão são os mesmos da NF-e. NCM e CST/CSOSN vêm do cadastro de cada produto/tributo.</small>
            </section>

            <section style={S.sec}>
              <h4 style={S.h}>Obrigações fiscais</h4>
              <label style={{ ...S.campo, maxWidth: 260 }}>Exigir CPF/CNPJ do consumidor a partir de (R$)<small style={S.nota}>A SEFAZ exige identificar em vendas de valor alto (em geral R$ 10.000). Use 0 para não exigir.</small><input type="number" min="0" step="0.01" value={v.valor_exige_documento} onChange={(e) => mud('valor_exige_documento', e.target.value)} /></label>
              {chk('exigir_dados_cartao', 'Exigir maquininha, bandeira e autorização em cartão e PIX', 'Alguns estados exigem vincular o pagamento eletrônico à nota (CNPJ da credenciadora e dados da transação).')}
              <b style={{ fontSize: 13 }}>Maquininhas da loja</b>
              {maq.map((m, i) => (
                <div key={m.id || i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 190px auto', gap: 6 }}>
                  <input aria-label="Nome da maquininha" placeholder="Ex.: Stone do balcão" value={m.nome} onChange={(e) => mud('maquininhas', maq.map((x, n) => (n === i ? { ...x, nome: e.target.value } : x)))} />
                  <input aria-label="CNPJ da credenciadora" placeholder="CNPJ da credenciadora" value={m.cnpj} onChange={(e) => mud('maquininhas', maq.map((x, n) => (n === i ? { ...x, cnpj: e.target.value.replace(/\D/g, '').slice(0, 14) } : x)))} />
                  <button type="button" className="trb2-btn" aria-label="Remover maquininha" onClick={() => mud('maquininhas', maq.filter((_, n) => n !== i))}>🗑</button>
                </div>
              ))}
              <button type="button" className="trb2-btn" style={{ justifySelf: 'start' }} onClick={() => mud('maquininhas', [...maq, { id: `m${Date.now()}`, nome: '', cnpj: '' }])}>＋ Adicionar maquininha</button>
              <small style={S.nota}>O CNPJ da credenciadora (Cielo, Rede, Stone, Getnet, PagBank…) está no contrato ou no comprovante da maquininha.</small>
            </section>

            <section style={S.sec}>
              <h4 style={S.h}>Caixa e cupom</h4>
              {chk('pedir_cpf', 'Mostrar o campo “CPF/CNPJ na nota” ao emitir')}
              {chk('imprimir_automatico', 'Imprimir o cupom automaticamente após a autorização')}
              <label style={S.campo}>Mensagem no fim do cupom{inp('mensagem_cupom', { maxLength: 255, placeholder: 'Ex.: Obrigado pela preferência!' })}</label>
            </section>

            </div>
          )}
        </div>
        <footer style={{ flex: 'none', display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', padding: '10px 14px', borderTop: '2px solid #e2d8c5', background: '#f3ecdd' }}>
          {aba === 'emitir' ? (
            <>
              <span style={{ fontSize: 13 }}>{tudoEmitido ? 'Todos os itens já têm NFC-e autorizada' : `${marc.size} item(ns) marcado(s)`}</span>
              <span style={{ display: 'flex', gap: 12, alignItems: 'center', marginLeft: 'auto' }}>
                {!tudoEmitido && <b style={{ fontSize: 20 }}>Total {moeda(total)}</b>}
                <button type="button" className="trb2-btn" onClick={onFechar}>Fechar</button>
                {tudoEmitido && autorizadas.length > 0
                  ? <button type="button" onClick={() => imprimir(autorizadas[autorizadas.length - 1].id)} style={{ padding: '10px 22px', fontSize: 15, fontWeight: 700, border: 0, borderRadius: 8, background: '#2f7a1f', color: '#fff', cursor: 'pointer' }}>🖨 Imprimir cupom</button>
                  : <button type="button" disabled={!podeEmitir} onClick={emitir} style={{ padding: '10px 22px', fontSize: 15, fontWeight: 700, border: 0, borderRadius: 8, background: podeEmitir ? '#2f7a1f' : '#b9b09c', color: '#fff', cursor: podeEmitir ? 'pointer' : 'not-allowed' }}>{ocupado ? 'Emitindo…' : '🧾 Emitir NFC-e'}</button>}
              </span>
            </>
          ) : (
            <>
              <small style={{ ...S.nota, color: sujo ? '#b00020' : undefined, fontWeight: sujo ? 700 : 400 }}>{sujo ? '● Há alterações NÃO salvas — clique em Salvar.' : 'Somente o administrador grava.'}</small>
              <span style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
                <button type="button" className="trb2-btn" disabled={!sujo} onClick={() => { setRasc({}); setCscs({ h: '', p: '' }); }}>Desfazer</button>
                <button type="button" className="trb2-btn" onClick={onFechar}>Fechar</button>
                <button type="button" disabled={!sujo || ocupado} onClick={grava} style={{ padding: '10px 22px', fontSize: 15, fontWeight: 700, border: 0, borderRadius: 8, background: sujo && !ocupado ? '#2f7a1f' : '#b9b09c', color: '#fff', cursor: sujo && !ocupado ? 'pointer' : 'not-allowed' }}>✔ Salvar</button>
              </span>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
