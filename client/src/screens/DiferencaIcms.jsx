import { Fragment, useState } from 'react';
import { api } from '../api.js';
import CampoData from '../components/CampoData.jsx';
import { Toast, confirmar } from '../components/toast.jsx';
import { brData, hoje } from '../lib/rules.js';

/** Complementar já enviada à SEFAZ (autorizada/rejeitada etc.): não se gera outra. PENDENTE pode ser refeita. */
const emitida = (n) => !!n.complementar && n.complementar.status !== 'PENDENTE';
/** Gera complementar se ao menos um item tem ICMS a menos com devido calculável (CST 20 ou 00 do cadastro). Itens com cadastro inconsistente ou ICMS a mais ficam de fora. */
const podeCompl = (n) => n.itens.some((i) => ['COMPLEMENTAR', 'COMPLEMENTAR_CST'].includes(i.acao) && i.difIcms >= 0.01 && i.devidoIcms != null);
const ACOES = {
  COMPLEMENTAR: ['Emitir complementar', '#1b7a3a', 'ICMS destacado a menos, com CST e CFOP corretos: cabe NF-e complementar.'],
  COMPLEMENTAR_CST: ['Complementar + contador (CST)', '#9a6a00', 'ICMS a menos e CST errado na original: a complementar cobre o imposto (o item sai com o CST correto do cadastro), mas o CST da nota original segue errado. Combine a escrituração com o contador.'],
  CONFERIR_CST: ['CST errado: contador', '#b35c00', 'Valores de ICMS corretos, só o CST difere: complementar não serve. Contador decide entre CC-e ou devolução e reemissão.'],
  A_MAIS: ['ICMS a mais: reemitir', '#b00020', 'ICMS destacado a mais: complementar não serve. Cancelar (se no prazo) ou devolver e reemitir; ou restituição pelo contador.'],
  CADASTRO: ['Cadastro inconsistente: corrigir', '#b00020', 'O cadastro do produto está incompleto (CST 20 sem Red. base cálc.): o devido não é confiável. Corrija o cadastro e consulte de novo.'],
  JA_DEVOLVIDA: ['Já devolvida', '#666', 'A nota já foi devolvida: não gere complementar.'],
};
const moeda = (n) => Number(n ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Outros › Diferença de ICMS: ICMS destacado no XML autorizado × devido (CST 20, base reduzida). Somente leitura: nada é emitido. */
export default function DiferencaIcms({ onFechar }) {
  const [d1, setD1] = useState(() => `${hoje().slice(0, 8)}01`);
  const [d2, setD2] = useState(hoje());
  const [prod, setProd] = useState('');
  const [r, setR] = useState(null);
  const [aberta, setAberta] = useState(null);
  const [filtro, setFiltro] = useState('');
  const [sel, setSel] = useState(() => new Set()); // notas escolhidas para gerar a complementar
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const q = () => `inicio=${d1}&fim=${d2}&produtos=${encodeURIComponent(prod)}&analise=1`;
  const consultar = async () => {
    setOcupado(true); setAviso(null);
    try { setR(await api.get(`/nfe/diferenca-icms?${q()}`)); setAberta(null); setSel(new Set()); setFiltro(''); } catch (e) { setAviso({ tipo: 'erro', m: e.message }); } finally { setOcupado(false); }
  };
  const gerar = async () => {
    if (!sel.size) return;
    if (!(await confirmar(`Gerar ${sel.size} NF-e complementar(es) de ICMS como PENDENTE?\n\nNada é autorizado agora: você confere cada uma na tela NFe e autoriza por lá.\nSó as notas selecionadas; itens com cadastro inconsistente ficam fora. Notas que já têm complementar são puladas.`))) return;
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
        <div className="rn-tit"><h1>🧮 Diferença de ICMS</h1><span className="rn-sub">XML emitido × cadastro corrigido (ICMS, CST e CFOP) — somente consulta</span></div>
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
        <p style={{ margin: '8px 0', fontSize: 13 }}>Lê o XML autorizado de cada nota do período e compara o ICMS destacado com o devido pela regra correta (base reduzida). Aparecem as notas que divergem do cadastro atual (ICMS a menos ou a mais, CST ou CFOP) e a coluna <b>Ação sugerida</b> indica o caminho (complementar, ICMS a mais, CST ou cadastro a corrigir). É uma sugestão: confirme com o contador. Esta tela não emite nem altera nada: serve de base para o contador decidir a correção.</p>
        {r && (
          <>
            <div className="rn-chips" style={{ margin: '6px 0' }}>
              <span><b>{r.notasLidas}</b> XMLs lidos</span>
              {r.semArquivo > 0 && <span title="Notas sem arquivo XML localizável: não entram na conferência">⚠ <b>{r.semArquivo}</b> sem XML</span>}
              <span><b>{r.totais.notas}</b> notas com diferença</span><span><b>{sel.size}</b> selecionada(s)</span>
              <span>Dif. base <b>{moeda(r.totais.difBase)}</b></span>
              <span className="rec" title="Total que as complementares levam (só itens com ICMS a menos)">Dif. ICMS <b>{moeda(r.totais.difIcms)}</b></span>
              {r.totais.aMais > 0 && <span title="ICMS destacado a mais, que não entra nas complementares" style={{ color: '#b00020' }}>ICMS a mais <b>{moeda(r.totais.aMais)}</b></span>}
            </div>
            <div className="rn-chips" style={{ margin: '6px 0', flexWrap: 'wrap' }}>
              <button type="button" className="rn-bt" style={{ fontWeight: filtro === '' ? 700 : 400 }} onClick={() => setFiltro('')}>Todas ({r.notas.length})</button>
              {Object.entries(ACOES).filter(([k]) => r.totais.porAcao?.[k]).map(([k, [rot, cor, dica]]) => <button key={k} type="button" className="rn-bt" title={dica} style={{ fontWeight: filtro === k ? 700 : 400, color: cor }} onClick={() => setFiltro(filtro === k ? '' : k)}>{rot} ({r.totais.porAcao[k]})</button>)}
            </div>
            <div className="rn-grade">
              <table>
                <thead><tr><th><input type="checkbox" aria-label="Selecionar todas" title="Selecionar todas" checked={r.notas.some((n) => !emitida(n) && podeCompl(n)) && sel.size === r.notas.filter((n) => !emitida(n) && podeCompl(n)).length} onChange={(e) => setSel(e.target.checked ? new Set(r.notas.filter((n) => !emitida(n) && podeCompl(n)).map((n) => n.id)) : new Set())} /></th><th>NF</th><th>Emissão</th><th>Cliente</th><th className="n" title="Base e ICMS que constam no XML autorizado (totais da nota)">No XML: base</th><th className="n">No XML: ICMS</th><th className="n" title="Soma dos itens com ICMS a menos: é o que a complementar leva">Dif. base</th><th className="n" title="Soma dos itens com ICMS a menos: é o valor do ICMS da complementar. ICMS destacado a mais em outros itens NÃO abate (complementar só soma) e aparece na coluna ao lado.">Dif. ICMS</th><th className="n" title="ICMS destacado a mais nos itens da nota (não entra na complementar; tratar com o contador)">A mais</th><th>Ação sugerida</th><th>Complementar</th><th /></tr></thead>
                <tbody>
                  {r.notas.filter((n) => !filtro || n.acao === filtro).map((n) => (
                    <Fragment key={n.id}>
                      <tr><td><input type="checkbox" aria-label={`Selecionar NF ${n.numero}`} checked={sel.has(n.id)} disabled={emitida(n) || !podeCompl(n)} title={emitida(n) ? 'Complementar já emitida' : !podeCompl(n) ? 'Nenhum item desta nota é caso de complementar (veja a ação sugerida)' : n.acao === 'CADASTRO' ? 'Itens com cadastro inconsistente ficam fora da complementar' : undefined} onChange={() => setSel((a) => { const b = new Set(a); if (b.has(n.id)) b.delete(n.id); else b.add(n.id); return b; })} /></td><td>{n.numero}</td><td>{brData(String(n.emissao).slice(0, 10))}</td><td>{n.cliente}</td><td className="n">{moeda(n.xmlTotais?.vBC)}</td><td className="n">{moeda(n.xmlTotais?.vICMS)}</td><td className="n">{moeda(n.difBase)}</td><td className="n">{moeda(n.difIcms)}</td><td className="n" style={{ color: n.aMais > 0 ? '#b00020' : undefined }}>{n.aMais > 0 ? moeda(n.aMais) : '—'}</td><td>{ACOES[n.acao] ? <span title={ACOES[n.acao][2]} style={{ fontWeight: 600, color: ACOES[n.acao][1] }}>{ACOES[n.acao][0]}</span> : n.acao}</td><td>{n.complementar ? <span title={n.complementar.status === 'PENDENTE' ? 'Já gerada e ainda não autorizada: gerar de novo a refaz' : 'Já emitida: não é gerada outra'} style={{ fontWeight: 600, color: n.complementar.status === 'PENDENTE' ? '#9a6a00' : '#1b7a3a' }}>{n.complementar.status === 'PENDENTE' ? '● Gerada (pendente)' : `✔ ${n.complementar.status === 'AUTORIZADA' ? 'Autorizada' : n.complementar.status}`}{n.complementar.numero ? ` · NF ${n.complementar.numero}` : ''}</span> : <span style={{ opacity: 0.5 }}>—</span>}</td>
                        <td><button type="button" className="fs-link" onClick={() => setAberta(aberta === n.id ? null : n.id)}>{aberta === n.id ? '▴ itens' : '▾ itens'}</button></td></tr>
                      {aberta === n.id && n.itens.map((i) => <tr key={`${n.id}-${i.item}`} className="rn-vazio"><td /><td /><td>item {i.item}</td><td>{i.codigo} — {i.descricao}</td><td /><td /><td className="n">{moeda(i.vBC)} → {moeda(i.devidoBase)}</td><td className="n">{i.devidoIcms == null ? '—' : `${moeda(i.vICMS)} → ${moeda(i.devidoIcms)}`}</td><td colSpan={4} title={i.motivo} style={{ fontSize: 12, lineHeight: 1.5 }}><b title={`Cadastro de tributação usado: ${i.tributoDescricao}`}>Tributação nº {i.idTributo ?? '?'}</b> ({i.tributoDescricao}) — red. base cálc. {i.redBCadastro ?? 'vazio'} · red. ICMS NF-e {i.redAliqCadastro ?? 'vazio'}<br />XML: CST {i.cstXml} · red {i.pRedBC}% · alíq {i.pICMS}% → cadastro: CST {i.cstCorreto || '?'} · red {i.devidoRed ?? '—'}% · alíq {i.devidoAliq ?? '—'}% · CFOP da nota {i.cfopXml}</td></tr>)}
                    </Fragment>
                  ))}
                  {!r.notas.length && <tr className="rn-vazio"><td colSpan={12}>Nenhuma divergência encontrada neste período.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
