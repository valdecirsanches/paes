import { Fragment, useState } from 'react';
import { api } from '../api.js';
import CampoData from '../components/CampoData.jsx';
import { Toast, confirmar } from '../components/toast.jsx';
import { brData, hoje } from '../lib/rules.js';

/** Complementar já enviada à SEFAZ (autorizada/rejeitada etc.): não se gera outra. PENDENTE pode ser refeita. */
const emitida = (n) => !!n.complementar && n.complementar.status !== 'PENDENTE';
const moeda = (n) => Number(n ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Outros › Diferença de ICMS: ICMS destacado no XML autorizado × devido (CST 20, base reduzida). Somente leitura: nada é emitido. */
export default function DiferencaIcms({ onFechar }) {
  const [d1, setD1] = useState(() => `${hoje().slice(0, 8)}01`);
  const [d2, setD2] = useState(hoje());
  const [prod, setProd] = useState('');
  const [r, setR] = useState(null);
  const [aberta, setAberta] = useState(null);
  const [sel, setSel] = useState(() => new Set()); // notas escolhidas para gerar a complementar
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const q = () => `inicio=${d1}&fim=${d2}&produtos=${encodeURIComponent(prod)}`;
  const consultar = async () => {
    setOcupado(true); setAviso(null);
    try { setR(await api.get(`/nfe/diferenca-icms?${q()}`)); setAberta(null); setSel(new Set()); } catch (e) { setAviso({ tipo: 'erro', m: e.message }); } finally { setOcupado(false); }
  };
  const gerar = async () => {
    if (!sel.size) return;
    if (!(await confirmar(`Gerar ${sel.size} NF-e complementar(es) de ICMS como PENDENTE?\n\nNada é autorizado agora: você confere cada uma na tela NFe e autoriza em HOMOLOGAÇÃO antes de produção.\nSó as notas selecionadas. Notas que já têm complementar são puladas.`))) return;
    setOcupado(true);
    try { const x = await api.post('/nfe/complementar-icms', { inicio: d1, fim: d2, produtos: prod, ids: [...sel] }); setAviso({ tipo: x.puladas?.length ? 'aviso' : 'ok', m: `${x.mensagem}${x.puladas?.length ? ` Puladas: ${x.puladas.map((p) => `NF ${p.original} (${p.motivo})`).join('; ')}` : ''}` }); }
    catch (e) { setAviso({ tipo: 'erro', m: e.message }); } finally { setOcupado(false); }
  };
  const excel = async () => {
    setOcupado(true);
    try {
      const res = await fetch(`/api/nfe/diferenca-icms/xlsx?${q()}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Falha ao gerar a planilha.');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a'); a.href = url; a.download = `diferenca_icms_${d1}_${d2}.xlsx`; a.click(); URL.revokeObjectURL(url);
    } catch (e) { setAviso({ tipo: 'erro', m: e.message }); } finally { setOcupado(false); }
  };
  return (
    <div className="tela rn">
      <Toast aviso={aviso} />
      <header className="rn-topo">
        <div className="rn-tit"><h1>🧮 Diferença de ICMS</h1><span className="rn-sub">destacado no XML × devido (CST 20) — somente consulta</span></div>
        <button type="button" className="rn-x" onClick={() => onFechar?.()}>✕ Fechar</button>
      </header>
      <div className="rn-main" style={{ padding: 12 }}>
        <div className="rn-barra" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'end' }}>
          <label>De<CampoData value={d1} onChange={setD1} /></label>
          <label>Até<CampoData value={d2} onChange={setD2} /></label>
          <label>Códigos dos produtos (opcional)<input value={prod} onChange={(e) => setProd(e.target.value)} placeholder="ex.: 12, 15 — vazio = todos com CST 20" style={{ minWidth: 260 }} /></label>
          <button type="button" className="rn-bt prim" disabled={ocupado} onClick={consultar}>{ocupado ? 'Lendo os XMLs…' : '↻ Consultar'}</button>
          <button type="button" className="rn-bt" disabled={ocupado || !r?.notas?.length} onClick={excel}>📗 Gerar planilha Excel</button>
          <button type="button" className="rn-bt" disabled={ocupado || !sel.size} onClick={gerar} title="Cria uma NF-e complementar PENDENTE para cada nota SELECIONADA (só administrador). Não autoriza nada.">🧾 Gerar complementares das selecionadas ({sel.size})</button>
        </div>
        <p style={{ margin: '8px 0', fontSize: 13 }}>Lê o XML autorizado de cada nota do período e compara o ICMS destacado com o devido pela regra correta (base reduzida). Só aparecem notas destacadas <b>a menos</b>. Esta tela não emite nem altera nada: serve de base para o contador decidir a correção.</p>
        {r && (
          <>
            <div className="rn-chips" style={{ margin: '6px 0' }}>
              <span><b>{r.notasLidas}</b> XMLs lidos</span>
              {r.semArquivo > 0 && <span title="Notas sem arquivo XML localizável: não entram na conferência">⚠ <b>{r.semArquivo}</b> sem XML</span>}
              <span><b>{r.totais.notas}</b> notas com diferença</span><span><b>{sel.size}</b> selecionada(s)</span>
              <span>Dif. base <b>{moeda(r.totais.difBase)}</b></span>
              <span className="rec">Dif. ICMS <b>{moeda(r.totais.difIcms)}</b></span>
            </div>
            <div className="rn-grade">
              <table>
                <thead><tr><th><input type="checkbox" aria-label="Selecionar todas" title="Selecionar todas" checked={r.notas.some((n) => !emitida(n)) && sel.size === r.notas.filter((n) => !emitida(n)).length} onChange={(e) => setSel(e.target.checked ? new Set(r.notas.filter((n) => !emitida(n)).map((n) => n.id)) : new Set())} /></th><th>NF</th><th>Emissão</th><th>Cliente</th><th className="n" title="Base e ICMS que constam no XML autorizado (totais da nota)">No XML: base</th><th className="n">No XML: ICMS</th><th className="n">Dif. base</th><th className="n">Dif. ICMS</th><th>Complementar</th><th /></tr></thead>
                <tbody>
                  {r.notas.map((n) => (
                    <Fragment key={n.id}>
                      <tr><td><input type="checkbox" aria-label={`Selecionar NF ${n.numero}`} checked={sel.has(n.id)} disabled={emitida(n)} title={emitida(n) ? 'Complementar já emitida' : undefined} onChange={() => setSel((a) => { const b = new Set(a); if (b.has(n.id)) b.delete(n.id); else b.add(n.id); return b; })} /></td><td>{n.numero}</td><td>{brData(String(n.emissao).slice(0, 10))}</td><td>{n.cliente}</td><td className="n">{moeda(n.xmlTotais?.vBC)}</td><td className="n">{moeda(n.xmlTotais?.vICMS)}</td><td className="n">{moeda(n.difBase)}</td><td className="n">{moeda(n.difIcms)}</td><td>{n.complementar ? <span title={n.complementar.status === 'PENDENTE' ? 'Já gerada e ainda não autorizada: gerar de novo a refaz' : 'Já emitida: não é gerada outra'} style={{ fontWeight: 600, color: n.complementar.status === 'PENDENTE' ? '#9a6a00' : '#1b7a3a' }}>{n.complementar.status === 'PENDENTE' ? '● Gerada (pendente)' : `✔ ${n.complementar.status === 'AUTORIZADA' ? 'Autorizada' : n.complementar.status}`}{n.complementar.numero ? ` · NF ${n.complementar.numero}` : ''}</span> : <span style={{ opacity: 0.5 }}>—</span>}</td>
                        <td><button type="button" className="fs-link" onClick={() => setAberta(aberta === n.id ? null : n.id)}>{aberta === n.id ? '▴ itens' : '▾ itens'}</button></td></tr>
                      {aberta === n.id && n.itens.map((i) => <tr key={`${n.id}-${i.item}`} className="rn-vazio"><td /><td /><td>item {i.item}</td><td>{i.codigo} — {i.descricao}</td><td /><td /><td className="n">{moeda(i.vBC)} → {moeda(i.devidoBase)}</td><td className="n">{moeda(i.vICMS)} → {moeda(i.devidoIcms)}</td><td /><td /></tr>)}
                    </Fragment>
                  ))}
                  {!r.notas.length && <tr className="rn-vazio"><td colSpan={10}>Nenhuma nota com ICMS destacado a menos neste período.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
