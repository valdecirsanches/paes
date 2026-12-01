import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const moeda = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDoc = (v) => { const d = String(v).replace(/\D/g, '').slice(0, 14); if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2'); return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2'); };
const BANDEIRAS = { '': '—', '01': 'Visa', '02': 'Mastercard', '03': 'American Express', '04': 'Sorocred', '05': 'Diners', '06': 'Elo', '07': 'Hipercard', '08': 'Aura', '09': 'Cabal', '99': 'Outros' };
const ELETRONICOS = ['03', '04', '17', '10', '11'];
const S = { campo: { display: 'grid', gap: 3, fontSize: 13 }, sec: { border: '1px solid #e2d8c5', borderRadius: 8, padding: 12, display: 'grid', gap: 10, background: '#fff' }, h: { margin: 0, fontSize: 14 }, linha: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10 }, nota: { fontSize: 12, color: '#7a6a50' } };

/** Programação diária ▸ 🧾 NFC-e. Emitir: itens do cliente/dia + CPF/CNPJ + pagamentos. ⚙ Configurar: mesma organização do app Facil (loja física). */
export default function NfceDialog({ status, onFechar, onAviso, abrirConfig = false }) {
  const [aba, setAba] = useState(abrirConfig ? 'cfg' : 'emitir');
  const [cfg, setCfg] = useState(null);
  const [pend, setPend] = useState([]);
  const [formas, setFormas] = useState({});
  const [itens, setItens] = useState(null);
  const [notas, setNotas] = useState([]);
  const [marc, setMarc] = useState(new Set());
  const [doc, setDoc] = useState('');
  const [nome, setNome] = useState('');
  const [pags, setPags] = useState([{ meio: '01', valor: '' }]);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [rasc, setRasc] = useState({});
  const [cscs, setCscs] = useState({ h: '', p: '' });

  const carregaItens = () => (status.id ? api.get(`/nfce/status/${status.id}/itens`).then((r) => { setItens(r.itens); setNotas(r.notas); setMarc(new Set(r.itens.map((i) => i.id))); }) : Promise.resolve()).catch((e) => setErro(e.message));
  useEffect(() => { api.get('/nfce/config').then((r) => { setCfg(r.config); setFormas(r.formas); setPend(r.pendencias); }).catch((e) => setErro(e.message)); carregaItens(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = (e) => { if (e.key === 'Escape') onFechar(); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onFechar]);

  const total = useMemo(() => (itens ?? []).filter((i) => marc.has(i.id)).reduce((s, i) => s + i.valor, 0), [itens, marc]);
  const v = { ...(cfg ?? {}), ...rasc };
  const mud = (k, val) => setRasc((d) => ({ ...d, [k]: val }));
  const prod = v.ambiente === 'producao';
  const sujo = Object.keys(rasc).length > 0 || cscs.h !== '' || cscs.p !== '';
  const maq = v.maquininhas ?? [];
  const setPag = (i, k, val) => setPags((l) => l.map((p, n) => (n === i ? { ...p, [k]: val } : p)));

  const emitir = async () => {
    if (ocupado) return;
    setErro('');
    const lista = pags.map((p) => ({ ...p, valor: p.valor === '' ? (pags.length === 1 ? total : 0) : Number(String(p.valor).replace(',', '.')) })).filter((p) => p.valor > 0);
    if (!window.confirm(`Emitir a NFC-e de ${moeda(total)} (${marc.size} item(ns)) em ${cfg?.ambiente === 'producao' ? 'PRODUÇÃO (valor fiscal)' : 'HOMOLOGAÇÃO (testes)'}?`)) return;
    setOcupado(true);
    try {
      const r = await api.post(`/nfce/status/${status.id}/emitir`, { ids: [...marc], cpf: doc.replace(/\D/g, ''), nome, pagamentos: lista });
      onAviso?.(`NFC-e ${r.serie}/${r.numero} autorizada — ${moeda(r.total)}.`);
      setDoc(''); setNome(''); setPags([{ meio: '01', valor: '' }]); await carregaItens();
    } catch (e) { setErro(e.message); await carregaItens(); } finally { setOcupado(false); }
  };
  const grava = async () => {
    setOcupado(true); setErro('');
    try {
      const corpo = { ...rasc, ...(cscs.h ? { csc_homologacao: cscs.h } : {}), ...(cscs.p ? { csc_producao: cscs.p } : {}) };
      if (rasc.ambiente === 'producao' && cfg.ambiente !== 'producao') {
        const c = window.prompt('Em produção as NFC-e têm valor fiscal. Para confirmar, digite PRODUCAO:');
        if (c !== 'PRODUCAO') { setOcupado(false); return; }
        corpo.confirmacao = c;
      }
      const r = await api.put('/nfce/config', corpo);
      setCfg(r.config); setPend(r.pendencias); setRasc({}); setCscs({ h: '', p: '' }); onAviso?.('Configuração da NFC-e salva.');
    } catch (e) { setErro(e.message); } finally { setOcupado(false); }
  };
  const alterna = (id) => setMarc((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const inp = (k, props = {}) => <input value={v[k] ?? ''} onChange={(e) => mud(k, e.target.value)} {...props} />;
  const chk = (k, rot, dica) => <label style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 13 }}><input type="checkbox" checked={!!v[k]} onChange={(e) => mud(k, e.target.checked)} /><span>{rot}{dica && <small style={{ display: 'block', ...S.nota }}>{dica}</small>}</span></label>;

  return (
    <div onClick={onFechar} style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0,0,0,.4)', display: 'grid', placeItems: 'center' }}>
      <div role="dialog" aria-label="NFC-e" onClick={(e) => e.stopPropagation()} style={{ background: '#faf6ee', color: '#222', padding: 16, borderRadius: 8, width: 'min(760px, 96vw)', maxHeight: '92vh', overflow: 'auto', boxShadow: '0 6px 24px rgba(0,0,0,.35)', display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <b>🧾 NFC-e{status?.id ? ` — ${status.unidade_nome ?? status.nome ?? `programação ${status.id}`}` : ''}</b>
          <span style={{ display: 'flex', gap: 6 }}>
            <button type="button" className={`trb2-btn${aba === 'emitir' ? ' on' : ''}`} disabled={!status?.id} onClick={() => { if (sujo && !window.confirm('Há alterações não salvas na configuração. Sair sem salvar?')) return; setAba('emitir'); }}>Emitir</button>
            <button type="button" className={`trb2-btn${aba === 'cfg' ? ' on' : ''}`} onClick={() => setAba('cfg')}>⚙ Configurar</button>
            <button type="button" className="trb2-btn" onClick={onFechar} aria-label="Fechar">✕</button>
          </span>
        </div>
        {erro && <span style={{ color: '#b00020', whiteSpace: 'pre-line' }} role="alert">{erro}</span>}

        {aba === 'emitir' && (
          <>
            {cfg && !cfg.ativo && <span style={{ color: '#a2531b' }}>A emissão de NFC-e está desativada — ative em ⚙ Configurar.</span>}
            {cfg?.ativo && pend.length > 0 && <span style={{ color: '#a2531b', whiteSpace: 'pre-line' }}>Falta configurar:{'\n'}• {pend.join('\n• ')}</span>}
            <div className="rolagem" style={{ maxHeight: 220, border: '1px solid #e2d8c5', borderRadius: 6, background: '#fff' }}>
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
            {(cfg?.pedir_cpf ?? true) && (
              <div style={S.linha}>
                <label style={S.campo}>CPF/CNPJ na nota (opcional)<input value={doc} onChange={(e) => setDoc(fmtDoc(e.target.value))} placeholder="000.000.000-00" inputMode="numeric" /></label>
                <label style={S.campo}>Nome do consumidor (opcional)<input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} /></label>
              </div>
            )}
            <div style={S.sec}>
              <b style={S.h}>Pagamento</b>
              {pags.map((p, i) => (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px,1fr) 110px minmax(120px,1fr) minmax(100px,.8fr) minmax(90px,.8fr) auto', gap: 6, alignItems: 'end' }}>
                  <label style={S.campo}>Forma<select value={p.meio} onChange={(e) => setPag(i, 'meio', e.target.value)}>{Object.entries(formas).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></label>
                  <label style={S.campo}>Valor<input value={p.valor} placeholder={pags.length === 1 ? total.toFixed(2).replace('.', ',') : ''} onChange={(e) => setPag(i, 'valor', e.target.value)} inputMode="decimal" /></label>
                  {ELETRONICOS.includes(p.meio) ? (
                    <>
                      <label style={S.campo}>Maquininha<select value={p.maquininha_id ?? ''} onChange={(e) => setPag(i, 'maquininha_id', e.target.value)}><option value="">—</option>{(cfg?.maquininhas ?? []).map((m) => <option key={m.id} value={m.id}>{m.nome || m.cnpj}</option>)}</select></label>
                      <label style={S.campo}>Bandeira<select value={p.bandeira ?? ''} onChange={(e) => setPag(i, 'bandeira', e.target.value)}>{Object.entries(BANDEIRAS).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></label>
                      <label style={S.campo}>Autorização<input value={p.autorizacao ?? ''} onChange={(e) => setPag(i, 'autorizacao', e.target.value)} /></label>
                    </>
                  ) : <><span /><span /><span /></>}
                  {pags.length > 1 ? <button type="button" className="trb2-btn" aria-label="Remover pagamento" onClick={() => setPags((l) => l.filter((_, n) => n !== i))}>🗑</button> : <span />}
                </div>
              ))}
              <button type="button" className="trb2-btn" style={{ justifySelf: 'start' }} onClick={() => setPags((l) => [...l, { meio: '01', valor: '' }])}>＋ Outra forma de pagamento</button>
            </div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'flex-end' }}>
              <b style={{ fontSize: 18 }}>Total {moeda(total)}</b>
              <button type="button" className="trb2-btn" disabled={ocupado || !marc.size || !cfg?.ativo || pend.length > 0} onClick={emitir}>{ocupado ? 'Emitindo…' : '🧾 Emitir NFC-e'}</button>
            </div>
            {notas.length > 0 && (
              <div style={{ background: '#fff', borderRadius: 6 }}>
                <small><b>Tentativas e notas deste dia</b></small>
                <table className="grade"><thead><tr><th>Nº</th><th>Série</th><th>Situação</th><th>Total</th><th>Chave / motivo</th></tr></thead>
                  <tbody>{notas.map((n) => <tr key={n.id}><td>{n.numero}</td><td>{n.serie}</td><td>{n.status}{n.ambiente === 'homologacao' ? ' (homol.)' : ''}</td><td style={{ textAlign: 'right' }}>{moeda(n.total)}</td><td style={{ fontSize: 11 }}>{n.chave || n.erro || ''}</td></tr>)}</tbody></table>
              </div>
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

            <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
              <small style={{ ...S.nota, color: sujo ? '#b00020' : undefined, fontWeight: sujo ? 700 : 400 }}>{sujo ? '● Há alterações NÃO salvas — clique em Salvar.' : 'Somente o administrador grava.'}</small>
              <span style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="trb2-btn" disabled={!sujo} onClick={() => { setRasc({}); setCscs({ h: '', p: '' }); }}>Desfazer</button>
                <button type="button" className="trb2-btn" disabled={!sujo || ocupado} onClick={grava}>✔ Salvar</button>
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
