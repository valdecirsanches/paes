import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Toast, confirmar } from '../components/toast.jsx';
import { useJanela, ALT_LINHA } from '../components/janela.js';
import { etiquetaCarga } from '../lib/print.js';
import { cancelaImpressao, imprimirDocumento, temDestino } from '../lib/impressora.js';
import { ehFabrica } from '../lib/perfil.js';
import { useAoReativar } from '../lib/dataHoje.js';
import { bool, brData, fmtQtde, hhmm, hoje, semanaDia } from '../lib/rules.js';

const ACOMOD = [['SACARIA', 'Sacaria'], ['CAIXA BRANCA', 'Caixa branca'], ['CAIXA QUADRADA', 'Caixa quadrada'], ['CAIXA AMARELINHA', 'Caixa amarelinha']];
const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

// rgTipo, rgEmbalagem… do Delphi: [chave, título, [opções…]] — a última opção é sempre "Tudo".
const FILTROS = [
  ['tipo', 'Tipo', ['Especiais', 'Salgados', 'Mercadorias', 'Tudo'], 3],
  ['embalagem', 'Embalagem', ['Em sacaria', 'Demais embalagens', 'Tudo'], 2],
  ['modal', 'Programação', ['Normais', 'Alteradas', 'Canceladas', 'Todos'], 3],
  ['carga', 'Carga', ['1ª carga', '2ª carga', '3ª carga', 'Tudo'], 3],
  ['expedicao', 'Expedição', ['Não separados', 'Já separados', 'Todos'], 2],
  ['alterados', 'Ítens', ['Alterados', 'Não alterados', 'Todos'], 2],
  ['etiquetas', 'Etiquetas', ['Não impressas', 'Impressas', 'Alteradas após impressão', 'Todas'], 3],
];
const EXTRAS = ['Cortado', 'Margarina', 'Côco', 'Açucar', 'Emb ind plástico', 'Emb ind papel', 'Pacote plástico', 'Tudo'];
const PADRAO = { tipo: 0, embalagem: 2, modal: 3, carga: 3, extra: 7, regiao: '', expedicao: 2, alterados: 2, etiquetas: 3 }; // regiao: nome ('' = todas)

// Aba "Carga fixa": cada chip é uma caixa de seleção do Delphi (marcada = entra; desmarcada = sai da lista)
const GRUPOS_FIXA = [
  ['Tipo', [['especiais', 'Especiais'], ['salgados', 'Salgados']]],
  ['Acomodação', [['sacaria', 'Sacaria'], ['demais', 'Demais acomod.']]],
  ['Horário de produção', [['h1', '1º horário'], ['h2', '2º horário'], ['h3', '3º horário']]],
  ['Extras', [['cortado', 'Cortado'], ['margarina', 'Margarina'], ['coco', 'Côco'], ['acucar', 'Açúcar'], ['plastico', 'Emb indiv plástico'], ['papel', 'Emb indiv papel'], ['pacote', 'Pacote plástico']]],
  ['Carga', [['carga1', '1ª carga'], ['carga2', '2ª carga'], ['carga3', '3ª carga']]],
  ['Região', [['osasco', 'Osasco'], ['pinheiros', 'Pinheiros'], ['raposo', 'Raposo Tavares'], ['jaguare', 'Jaguaré'], ['lapa', 'Lapa'], ['outras', 'Outras'], ['anhanguera', 'Anhanguera'], ['pirituba', 'Pirituba'],
    ['barueri', 'Barueri'], ['alphaville', 'Alphaville'], ['tambore', 'Tamboré'], ['itapevi', 'Itapevi'], ['jandira', 'Jandira']]],
];

const qtdeTexto = (r) => `${fmtQtde(r.qtde_original)} ${Number(r.qtde_alterada) < 0 ? '-' : '+'} ${fmtQtde(Math.abs(r.qtde_alterada))} =`;
/** Situação da etiqueta (servidor: etiq_situacao): 0 nunca impressa · 1 impressa · 2 impressa e alterada depois. */
const etiqTexto = (r) => (Number(r.etiq_situacao) === 2 ? `⚠ Alterada${r.etiq_qtde_total != null ? ` (saiu ${fmtQtde(r.etiq_qtde_total)})` : ''}` : Number(r.etiq_situacao) === 1 ? '✔ Impressa' : '');
const COLS_DIARIA = [
  ['registro_alterado', 'A', (r) => (Number(r.registro_alterado) === 1 ? '✔' : ''), 'c'], ['etiqueta_adesiva', 'Etiq.', (r) => (Number(r.etiqueta_adesiva) || ''), 'c'], ['etiq_situacao', 'Situação etiqueta', etiqTexto],
  ['programacao_fixa', 'FX', (r) => (bool(r.programacao_fixa) ? '✔' : ''), 'c'], ['unidade_nome', 'Cliente'], ['xhora', 'Hora'], ['qtde', 'Qtde', qtdeTexto, 'n'],
  ['display_total', '=Total', (r) => fmtQtde(r.display_total), 'n'], ['produto_descricao_expedicao', 'Descrição do produto'], ['acomodacao_carga', 'Embalagem'],
  ['carga', 'Carga', (r) => (r.carga ? `${r.carga}ª` : ''), 'c'], ['regiao', 'Região'], ['xhorario', 'Saída'], ['motorista_apelido', 'Motorista'],
];
const COLS_FIXA = [
  ['motorista_nome', 'Motorista'], ['horario', 'Saída', (r) => hhmm(r.horario)], ['hora', 'Hora', (r) => hhmm(r.hora)], ['qtde_total', 'Qtde', (r) => fmtQtde(r.qtde_total), 'n'],
  ['produto_descricao_expedicao', 'Produto'], ['regiao', 'Região'], ['unidade_nome', 'Cliente'], ['unidade_telefone', 'Telefone'], ['acomodacao_carga', 'Embalagem'], ['carga', 'Carga', (r) => (r.carga ? `${r.carga}ª` : ''), 'c'],
];

/** Cores da grade (GridPDCustomDrawCell): especial = amarelo, cancelado = prata, separado = preto/amarelo, selecionado = azul. */
const classeDiaria = (r) => `${bool(r.produto_especial) ? ' esp' : ''}${bool(r.cancelado) ? ' canc' : ''}${bool(r.separado) ? ' sep' : ''}${Number(r.etiq_situacao) === 2 ? ' ealt' : Number(r.etiq_situacao) === 1 ? ' imp' : ''}`;

const Linha = memo(function Linha({ r, cols, marc, foco, extra, onClick, onCheck }) {
  return (
    <tr className={`${marc ? 'marc' : ''}${foco ? ' foco' : ''}${extra}`} onClick={(e) => onClick(e, r.id)} onDoubleClick={() => {}}>
      <td className="trb2-ck"><input type="checkbox" checked={marc} onChange={() => {}} onClick={(e) => { e.stopPropagation(); onCheck(e, r.id); }} aria-label="Marcar linha" /></td>
      {cols.map(([k, , f, t]) => <td key={k} className={t ?? ''} title={f ? undefined : String(r[k] ?? '')}>{f ? f(r) : String(r[k] ?? '')}</td>)}
    </tr>
  );
});

/** Seleção múltipla da grade: clique simples, Ctrl alterna, Shift intervalo; a caixa alterna (como o MultiSelect do cxGrid). */
function useSelecao(rows) {
  const [marcados, setMarcados] = useState(() => new Set());
  const [foco, setFoco] = useState(null);
  const ancora = useRef(null);
  const ref = useRef(rows); ref.current = rows;
  const faixa = (id) => { const ids = ref.current.map((r) => r.id); const a = ids.indexOf(ancora.current); const b = ids.indexOf(id); return ids.slice(Math.min(a, b), Math.max(a, b) + 1); };
  const alterna = useCallback((id) => { setMarcados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); ancora.current = id; }, []);
  const clica = useCallback((e, id) => {
    setFoco(id);
    if (e.shiftKey && ancora.current != null) setMarcados(new Set(faixa(id)));
    else if (e.ctrlKey || e.metaKey) alterna(id);
    else { setMarcados(new Set([id])); ancora.current = id; }
  }, [alterna]); // eslint-disable-line react-hooks/exhaustive-deps
  const checa = useCallback((e, id) => {
    setFoco(id);
    if (e.shiftKey && ancora.current != null) setMarcados((s) => new Set([...s, ...faixa(id)])); else alterna(id);
  }, [alterna]); // eslint-disable-line react-hooks/exhaustive-deps
  const todos = rows.length > 0 && marcados.size === rows.length;
  const marcaTodos = () => setMarcados(todos ? new Set() : new Set(rows.map((r) => r.id)));
  // Setas ↑/↓ (e Home/End/PageUp/PageDown) mudam o item em foco; Shift estende a seleção; devolve o índice novo.
  const move = useCallback((delta, shift, abs) => {
    const ids = ref.current.map((r) => r.id); if (!ids.length) return -1;
    const i = ids.indexOf(foco);
    const n = abs !== undefined ? (abs < 0 ? ids.length - 1 : 0) : Math.min(ids.length - 1, Math.max(0, (i < 0 ? (delta > 0 ? -1 : ids.length) : i) + delta));
    const id = ids[n]; setFoco(id);
    if (shift && ancora.current != null) setMarcados(new Set(faixa(id))); else { setMarcados(new Set([id])); ancora.current = id; }
    return n;
  }, [foco]); // eslint-disable-line react-hooks/exhaustive-deps
  return { marcados, setMarcados, foco, setFoco, clica, checa, todos, marcaTodos, move };
}

/** Ordenação por clique no título da coluna (1º clique crescente, 2º decrescente, 3º volta à ordem original). */
const CHAVE_ORDEM = { qtde: 'qtde_original', display_total: 'display_total', registro_alterado: 'registro_alterado' };
const cmpOrdem = (a, b) => {
  const [x, y] = [a ?? '', b ?? ''];
  const [nx, ny] = [Number(x), Number(y)];
  if (x !== '' && y !== '' && Number.isFinite(nx) && Number.isFinite(ny)) return nx - ny;
  return String(x).localeCompare(String(y), 'pt-BR', { numeric: true, sensitivity: 'base' });
};
function useOrdem(brutas, inicial = null) {
  const [ord, setOrd] = useState(inicial); // [coluna, 1 | -1]
  const alternar = useCallback((k) => setOrd((o) => (o?.[0] !== k ? [k, 1] : o[1] === 1 ? [k, -1] : null)), []);
  const rows = useMemo(() => {
    if (!ord) return brutas;
    const ch = CHAVE_ORDEM[ord[0]] ?? ord[0];
    return brutas.map((r, i) => [r, i]).sort((a, b) => cmpOrdem(a[0][ch], b[0][ch]) * ord[1] || a[1] - b[1]).map((x) => x[0]);
  }, [brutas, ord]);
  return { rows, ord, alternar };
}


/** Filtro por coluna (cxGrid): cada título tem um ▼ com a lista de valores e caixas; marcados = o que entra. Vários campos se combinam (E). */
const textoCel = (c, r) => String(c[2] ? c[2](r) : r[c[0]] ?? '');
function useFiltroCol(brutas, cols) {
  const [fil, setFil] = useState({}); // coluna → Set de textos marcados
  const [ligado, setLigado] = useState(true);
  const ativos = useMemo(() => Object.entries(fil).filter(([, v]) => v.size), [fil]);
  const rows = useMemo(() => {
    if (!ligado || !ativos.length) return brutas;
    const cm = Object.fromEntries(cols.map((c) => [c[0], c]));
    return brutas.filter((r) => ativos.every(([k, v]) => cm[k] && v.has(textoCel(cm[k], r))));
  }, [brutas, cols, ativos, ligado]);
  const expr = ativos.map(([k, v]) => { const t = cols.find((c) => c[0] === k)?.[1] ?? k; return `(${[...v].map((x) => `(${t} = ${x})`).join(' or ')})`; }).join(' and ');
  // valores oferecidos no ▼ de uma coluna: só os que existem nas linhas que passam pelos DEMAIS filtros (contexto), mais os já marcados nela
  const contexto = (k) => {
    const cm = Object.fromEntries(cols.map((c) => [c[0], c]));
    const outros = ligado ? ativos.filter(([c]) => c !== k && cm[c]) : [];
    const base = outros.length ? brutas.filter((r) => outros.every(([c, v]) => v.has(textoCel(cm[c], r)))) : brutas;
    return [...new Set([...base.map((r) => textoCel(cm[k], r)), ...(fil[k] ?? [])])];
  };
  const alterna = (k, valor) => setFil((o) => { const n = new Set(o[k] ?? []); if (n.has(valor)) n.delete(valor); else n.add(valor); return { ...o, [k]: n }; });
  const limpaCol = (k) => setFil((o) => ({ ...o, [k]: new Set() }));
  const limpa = () => setFil({});
  return { rows, fil, expr, contexto, ligado, setLigado, alterna, limpaCol, limpa, temFiltro: ativos.length > 0 };
}
function ListaValores({ col, valores, marcados, pos, onAlterna, onLimpa, onFecha }) {
  return (
    <>
      <div className="cgf-veu" onClick={onFecha} />
      <div className="cgf-pop" role="listbox" aria-label={`Filtrar ${col[1]}`} style={{ left: Math.max(4, Math.min(pos.x, window.innerWidth - 330)), top: pos.y }}>
        <div className="cgf-pop-t"><b>{col[1]}</b><button type="button" onClick={onLimpa}>Limpar</button></div>
        <ul>{valores.map((v) => <li key={v} className={marcados.has(v) ? 'on' : ''}><label><input type="checkbox" checked={marcados.has(v)} onChange={() => onAlterna(v)} />{v || '(vazio)'}</label></li>)}</ul>
      </div>
    </>
  );
}

function Grade({ cols, rows, sel, classe, vazio, onKeyDown, ordem, fcol, fonte }) {
  const [pop, setPop] = useState(null); // { k, x, y }
  const j = useJanela(rows.length);
  const teclado = (e) => {
    const k = e.key; const el = e.currentTarget;
    if (e.target !== el && e.target.closest?.('input,select,textarea,button')) return onKeyDown?.(e);
    const passo = { ArrowDown: [1], ArrowUp: [-1], PageDown: [10], PageUp: [-10] }[k];
    if (passo || k === 'Home' || k === 'End') {
      e.preventDefault();
      const n = passo ? sel.move(passo[0], e.shiftKey) : sel.move(0, e.shiftKey, k === 'Home' ? 0 : -1);
      if (n >= 0) { // mantém a linha em foco visível (a lista é virtual: calcula pela altura fixa das linhas)
        const topo = n * ALT_LINHA; const cab = 34;
        if (topo < el.scrollTop) el.scrollTop = topo; else if (topo + ALT_LINHA > el.scrollTop + el.clientHeight - cab) el.scrollTop = topo + ALT_LINHA - el.clientHeight + cab;
      }
      return undefined;
    }
    return onKeyDown?.(e);
  };
  return (
    <div className="trb2-tab cg-grade" ref={j.ref} onScroll={j.onScroll} tabIndex={0} onKeyDown={teclado}>
      <table>
        <thead><tr><th className="trb2-ck"><input type="checkbox" checked={sel.todos} onChange={sel.marcaTodos} aria-label="Marcar todos" title="Marcar/desmarcar todos" /></th>{cols.map(([k, r, , t]) => <th key={k} className={`${t ?? ''} cg-ord${fcol?.fil[k]?.size ? ' filtrada' : ''}`} title="Clique para ordenar" onClick={() => ordem?.alternar(k)}>{r}{ordem?.ord?.[0] === k ? (ordem.ord[1] === 1 ? ' ⏶' : ' ⏷') : ''}{fcol && <button type="button" className="cgf-dd" title="Filtrar por valores deste campo" aria-label={`Filtrar ${r}`} onClick={(e) => { e.stopPropagation(); const b = e.currentTarget.getBoundingClientRect(); setPop({ k, x: b.left, y: b.bottom }); }}>▼</button>}</th>)}</tr></thead>
        <tbody>
          {j.acima > 0 && <tr className="trb2-esp-l" style={{ height: j.acima }}><td colSpan={cols.length + 1} /></tr>}
          {rows.slice(j.ini, j.fim).map((r) => <Linha key={r.id} r={r} cols={cols} marc={sel.marcados.has(r.id)} foco={r.id === sel.foco} extra={classe(r)} onClick={sel.clica} onCheck={sel.checa} />)}
          {j.abaixo > 0 && <tr className="trb2-esp-l" style={{ height: j.abaixo }}><td colSpan={cols.length + 1} /></tr>}
          {rows.length === 0 && <tr><td colSpan={cols.length + 1} className="trb2-vazio">{vazio}</td></tr>}
        </tbody>
      </table>
      {pop && (() => { const col = cols.find((c) => c[0] === pop.k); return <ListaValores col={col} valores={(fcol.contexto ? fcol.contexto(pop.k) : [...new Set((fonte ?? rows).map((r) => textoCel(col, r)))]).sort((a, b) => cmpOrdem(a, b))} marcados={fcol.fil[pop.k] ?? new Set()} pos={pop} onAlterna={(v) => fcol.alterna(pop.k, v)} onLimpa={() => fcol.limpaCol(pop.k)} onFecha={() => setPop(null)} />; })()}
    </div>
  );
}

const Segmentado = ({ titulo, opcoes, valor, onMudar }) => (
  <div className="cg-gr"><span className="cg-rot">{titulo}</span>
    <div className="nf2-seg">{opcoes.map((o, i) => <label key={o} className={valor === i ? 'on' : ''}><input type="radio" checked={valor === i} onChange={() => onMudar(i)} />{o}</label>)}</div>
  </div>
);

/** Combos do item focado (RxDBComboBox + edtEtinerario + navegador): editar e gravar acomodação e itinerário. */
function EditorItem({ tabela, item, roteiros, aoGravar, notificar }) {
  const [ac, setAc] = useState(''); const [rt, setRt] = useState('');
  useEffect(() => { setAc(item?.acomodacao_carga ?? ''); setRt(String(item?.id_roteiro ?? '')); }, [item?.id, item?.acomodacao_carga, item?.id_roteiro]);
  const sujo = item && (ac !== (item.acomodacao_carga ?? '') || rt !== String(item.id_roteiro ?? ''));
  const gravar = async () => {
    try {
      const b = {};
      if (ac !== (item.acomodacao_carga ?? '') && ac) b.acomodacao_carga = ac;
      if (rt !== String(item.id_roteiro ?? '')) b.id_roteiro = Number(rt || 0);
      await api.put(`/cargas/${tabela}/${item.id}`, b); await aoGravar(); notificar('ok', 'Item gravado.');
    } catch (e) { notificar('erro', e.message); }
  };
  return (
    <div className="cg-editor">
      <span className="cg-rot">{tabela === 'diaria' ? 'Embalagem na carga' : 'Acomodação da carga'}</span>
      <select value={ac} disabled={!item} onChange={(e) => setAc(e.target.value)} aria-label="Acomodação da carga"><option value="" />{ACOMOD.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
      <span className="cg-rot">Itinerário</span>
      <select value={rt} disabled={!item} onChange={(e) => setRt(e.target.value)} aria-label="Itinerário"><option value="">(nenhum)</option>{roteiros.map((r) => <option key={r.roteiro_id} value={r.roteiro_id}>{r.chave}</option>)}</select>
      <button type="button" className="trb2-btn principal" disabled={!sujo} onClick={gravar}>✔ Gravar</button>
      <button type="button" className="trb2-btn" disabled={!sujo} onClick={() => { setAc(item.acomodacao_carga ?? ''); setRt(String(item.id_roteiro ?? '')); }}>✖ Cancelar</button>
    </div>
  );
}

function MenuAcomodacao({ tabela, sel, aoAplicar, extra, notificar }) {
  const [aberto, setAberto] = useState(false);
  const aplicar = async (valor) => {
    if (!sel.marcados.size) { notificar('erro', 'Marque ao menos uma linha.'); return; }
    try { const r = await api.post(`/cargas/${tabela}/acomodacao`, { ids: [...sel.marcados], valor }); await aoAplicar(); notificar('ok', `${r.atualizados} linha(s) alterada(s) para ${valor}.`); } catch (e) { notificar('erro', e.message); }
  };
  return (
    <div className="nf2-mais">
      <button type="button" className="trb2-btn" aria-haspopup="menu" aria-expanded={aberto} onClick={() => setAberto((x) => !x)}>📦 Embalagem das marcadas ▾</button>
      {aberto && (<>
        <div className="nf2-veu" onClick={() => setAberto(false)} />
        <div className="nf2-menu" role="menu" onClick={() => setAberto(false)}>
          <small>Definir acomodação</small>
          {ACOMOD.map(([v, r]) => <button key={v} type="button" role="menuitem" onClick={() => aplicar(v)}>{r}</button>)}
          {extra}
        </div>
      </>)}
    </div>
  );
}

/** Imprime a lista como está na tela (ordem e linhas atuais), pelo navegador. */
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
function imprimirLista(titulo, cols, rows, sub) {
  const cab = cols.map(([, r]) => `<th>${esc(r)}</th>`).join('');
  const corpo = rows.map((r) => `<tr>${cols.map(([k, , f]) => `<td>${esc(f ? f(r) : r[k])}</td>`).join('')}</tr>`).join('');
  return imprimirDocumento('lista-carga', {
    corpo: `<h2>${esc(titulo)}</h2><p>${esc(sub)} · ${rows.length} item(ns)</p><table><thead><tr>${cab}</tr></thead><tbody>${corpo}</tbody></table>`,
    css: 'body{font:11px Arial,sans-serif}h2{margin:0 0 2px}p{margin:0 0 6px;color:#555}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:2px 4px;text-align:left}th{background:#eee}@page{size:A4 landscape;margin:8mm}',
  });
}

/** Aba "Carga diária" (tb_diaria) */
function CargaDiaria({ roteiros, notificar }) {
  const [data, setData] = useState(hoje());
  const [f, setF] = useState(PADRAO);
  const [brutas, setRows] = useState([]);
  const fab = ehFabrica(); // Fábrica: layout compacto do Delphi (rádios no topo, filtro por coluna, total e expressão embaixo)
  const fcol = useFiltroCol(brutas, COLS_DIARIA);
  const ordem = useOrdem(fcol.rows, ['xhora', 1]); // a carga abre por ordem de hora
  const rows = ordem.rows;
  const [editaItem, setEditaItem] = useState(false);
  const [regioes, setRegioes] = useState([]); // regiões que constam nas entregas da data
  useEffect(() => { api.get(`/cargas/regioes?data=${data}`).then((r) => { setRegioes(r); setF((x) => (x.regiao && !r.includes(x.regiao) ? { ...x, regiao: '' } : x)); }).catch(() => setRegioes([])); }, [data]);
  const [carregando, setCarregando] = useState(false);
  const [log, setLog] = useState([]);
  const [bip, setBip] = useState('');
  const sel = useSelecao(rows);
  const item = rows.find((r) => r.id === sel.foco) ?? null;

  const carrega = useCallback(async () => {
    setCarregando(true);
    try {
      const { regiao, ...resto } = f; const qs = new URLSearchParams({ data, ...Object.fromEntries(Object.entries(resto).map(([k, v]) => [k, String(v)])), ...(regiao ? { regiao_nome: regiao } : {}) });
      const r = await api.get(`/cargas/diaria?${qs}`);
      setRows(r);
      if (marcarAoCarregar.current) { marcarAoCarregar.current = false; sel.setMarcados(new Set(r.map((x) => x.id))); if (!r.length) notificar('ok', 'Nenhuma etiqueta foi alterada depois de impressa.'); }
      else sel.setMarcados((m) => new Set([...m].filter((id) => r.some((x) => x.id === id))));
    } catch (e) { setRows([]); notificar('erro', e.message); } finally { setCarregando(false); }
  }, [data, f, notificar]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(carrega, 250); return () => clearTimeout(t); }, [carrega]);
  useEffect(() => { if (!sel.foco) { setLog([]); return; } api.get(`/cargas/diaria/${sel.foco}/etiquetas`).then(setLog).catch(() => setLog([])); }, [sel.foco]);

  // Cancelar impressão: esvazia a fila do agente e os trabalhos que já estão na fila da impressora
  const cancelaEtiquetas = async () => {
    if (!(await confirmar('Cancelar a impressão em andamento? O que ainda não saiu da impressora será descartado.'))) return;
    try { const r = await cancelaImpressao(); notificar('ok', `Impressão cancelada${r?.descartados ? ` (${r.descartados} envio(s) descartado(s))` : ''}. A etiqueta que já estava saindo pode terminar.`); }
    catch (e) { notificar('erro', `Não consegui cancelar: ${e.message}`); }
  };
  const alteradas = useMemo(() => rows.filter((r) => Number(r.etiq_situacao) === 2), [rows]);
  const impressas = useMemo(() => rows.filter((r) => Number(r.etiq_situacao) === 1).length, [rows]);
  // Conferir antes de imprimir: filtra as já impressas que mudaram depois e as deixa marcadas; a impressão é feita depois, pelo botão Etiqueta
  const marcarAoCarregar = useRef(false);
  const conferirAlteradas = () => { marcarAoCarregar.current = true; setF((x) => ({ ...x, etiquetas: 2 })); if (f.etiquetas === 2) carrega(); };
  const etiquetas = async (forcados) => {
    // Só o que está MARCADO e VISÍVEL na grade, na ordem da grade (hora). Marcas em linhas escondidas por filtro não saem.
    const lista = Array.isArray(forcados) ? forcados : null;
    const ids = lista ?? (sel.marcados.size ? rows.filter((r) => sel.marcados.has(r.id)).map((r) => r.id) : item ? [item.id] : []);
    const reimpressao = ids.length > 0 && ids.every((id) => Number(rows.find((r) => r.id === id)?.etiq_situacao) === 2); // só alteradas → é reimpressão
    const ocultas = lista ? 0 : sel.marcados.size - (sel.marcados.size ? ids.length : 0);
    if (!ids.length) { notificar('erro', sel.marcados.size ? 'Os itens marcados estão ocultos pelo filtro da grade.' : 'Selecione ao menos um item para impressão.'); return; }
    try {
      const dados0 = await api.post('/cargas/etiquetas/dados', { ids });
      const porId = new Map(dados0.map((d) => [d.id, d]));
      const dados = ids.map((id) => porId.get(id)).filter(Boolean); // mesma ordem da grade
      if (dados.length !== ids.length) notificar('erro', `Atenção: ${ids.length - dados.length} item(ns) marcado(s) não foram encontrados no servidor.`);
      if (!(await confirmar(`${reimpressao ? `Reimprimir ${dados.length} etiqueta(s) alterada(s) após a impressão, com os valores totais atuais?` : `Prosseguir com ${dados.length} etiqueta(s)?`}${ocultas > 0 ? `\n(${ocultas} marcado(s) estão ocultos pelo filtro e NÃO serão impressos.)` : ''}`))) return;
      const pecas = dados.map((d) => etiquetaCarga({ ...d, nome: d.unidade_nome }));
      const via = await imprimirDocumento('etiqueta-carga', { corpo: pecas.map((p) => p.corpo).join(''), css: `${pecas[0].css}.e{page-break-after:always}`, semNavegador: temDestino('etiqueta-carga') }, notificar);
      if (via === 'erro') return; // impressora indisponível: não registra como impressa
      await api.post('/cargas/etiquetas', { ids: dados.map((d) => d.id), reimpressao }); // o navegador não confirma a impressão: registra ao enviar (como o Delphi)
      notificar('ok', `${dados.length} etiqueta(s) ${reimpressao ? 'reimpressa(s)' : 'enviada(s) para impressão'}.`);
      await carrega();
      if (sel.foco) api.get(`/cargas/diaria/${sel.foco}/etiquetas`).then(setLog).catch(() => {});
    } catch (e) { notificar('erro', e.message); }
  };
  const teclas = (e) => {
    if (e.key !== 'Enter' || !item) return;
    e.preventDefault();
    if (bool(item.cancelado)) notificar('erro', 'Programação cancelada!'); else etiquetas();
  };
  const separar = async (e) => {
    if (e.key !== 'Enter') return;
    const id = Number(bip.trim());
    if (!Number.isInteger(id) || id <= 0) { notificar('erro', 'Número da etiqueta inválido.'); return; }
    try { await api.post('/cargas/diaria/separar', { ids: [id] }); setBip(''); await carrega(); sel.setFoco(id); notificar('ok', `Item ${id} separado.`); } catch (er) { notificar('erro', er.message); }
  };
  const separarMarcadas = async () => {
    if (!sel.marcados.size) { notificar('erro', 'Marque ao menos uma linha.'); return; }
    try { const r = await api.post('/cargas/diaria/separar', { ids: [...sel.marcados] }); await carrega(); notificar('ok', `${r.atualizados} item(ns) separado(s).`); } catch (er) { notificar('erro', er.message); }
  };

  if (fab) {
    const GRUPOS = [['tipo', 'embalagem'], ['modal', 'expedicao'], ['carga', 'alterados'], ['etiquetas']];
    const soma = rows.reduce((t, r) => t + (Number(r.display_total) || 0), 0);
    const Radios = ({ titulo, opcoes, valor, onMudar, cols = 1 }) => (
      <fieldset className="cgf-rg" style={{ '--n': cols }} aria-label={titulo}>{opcoes.map((o, i) => <label key={o}><input type="radio" name={`cgf-${titulo}`} checked={valor === i} onChange={() => onMudar(i)} />{o}</label>)}</fieldset>
    );
    return (
      <div className="cg-aba cgf">
        <section className="cgf-topo">
          {GRUPOS.map((g) => (
            <div key={g[0]} className="cgf-col">{g.map((k) => { const [, t, o] = FILTROS.find((x) => x[0] === k); return <Radios key={k} titulo={t} opcoes={o} valor={f[k]} onMudar={(i) => setF({ ...f, [k]: i })} />; })}</div>
          ))}
          <Radios titulo="Extra" opcoes={EXTRAS} valor={f.extra} onMudar={(i) => setF({ ...f, extra: i })} />
          <Radios titulo="Região" opcoes={[...regioes, 'Todos']} valor={f.regiao ? regioes.indexOf(f.regiao) : regioes.length} onMudar={(i) => setF({ ...f, regiao: regioes[i] ?? '' })} cols={regioes.length > 7 ? 2 : 1} />
          <div className="cgf-data">
            <input type="date" value={data} onChange={(e) => e.target.value && setData(e.target.value)} aria-label="Data da carga" />
            <button type="button" className="cgf-atu" onClick={carrega} disabled={carregando}>⟳ Atualizar</button>
            <div className="cgf-acoes">
              <button type="button" onClick={() => etiquetas()} title="Etiqueta adesiva do(s) item(ns) marcado(s) ou do item em foco (Enter)">🏷 Etiqueta</button>
              <button type="button" onClick={conferirAlteradas} className={f.etiquetas === 2 ? 'on' : ''} title="Filtra e marca as etiquetas que mudaram depois de impressas, para você conferir; depois use 🏷 Etiqueta (sai com o total atual)">🔎 Conferir alteradas{f.etiquetas === 2 ? ` (${alteradas.length})` : ''}</button>
              <button type="button" onClick={() => setEditaItem((x) => !x)} title="Acomodação e itinerário do item em foco" className={editaItem ? 'on' : ''}>✎ Item</button>
              <input className="cg-bip" value={bip} onChange={(e) => setBip(e.target.value.replace(/\D/g, ''))} onKeyDown={separar} placeholder="Separar: nº etiqueta + Enter" aria-label="Separar pelo número da etiqueta" />
            </div>
          </div>
        </section>
        {editaItem && <EditorItem tabela="diaria" item={item} roteiros={roteiros} aoGravar={carrega} notificar={notificar} />}
        <section className="trb2-card cg-lista cgf-lista">
          <Grade cols={COLS_DIARIA} rows={rows} sel={sel} ordem={ordem} classe={classeDiaria} vazio={carregando ? 'Carregando…' : 'Nenhum item para este filtro'} onKeyDown={teclas} fcol={fcol} fonte={brutas} />
          <div className="cgf-total"><span>{rows.length} item(ns)</span><span>🖨 Impressas: {impressas}</span><span>⚠ Alteradas após impressão: {alteradas.length}</span><span>Total de pães:</span><b>{fmtQtde(soma)}</b></div>
          <div className="cgf-expr">
            <button type="button" className="x" onClick={fcol.limpa} disabled={!fcol.temFiltro} title="Limpar o filtro">✕</button>
            <input type="checkbox" checked={fcol.ligado} onChange={(e) => fcol.setLigado(e.target.checked)} title="Filtro ligado/desligado" aria-label="Filtro ligado" />
            <span className="txt" title={fcol.expr}>{fcol.expr || 'Filtre pelo ▼ no título de qualquer coluna'}</span>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="cg-aba">
      <section className="cg-filtros">
        <div className="cg-gr"><span className="cg-rot">Data</span><span className="cg-datalin"><input type="date" value={data} onChange={(e) => e.target.value && setData(e.target.value)} aria-label="Data da carga" /><button type="button" className="trb2-btn principal cg-atu-ico" onClick={carrega} disabled={carregando} title="Atualizar" aria-label="Atualizar">⟳</button></span></div>
        <div className="cg-painel">
        {FILTROS.map(([k, t, o]) => <Segmentado key={k} titulo={t} opcoes={o} valor={f[k]} onMudar={(i) => setF({ ...f, [k]: i })} />)}
        <div className="cg-gr"><span className="cg-rot">Extra</span><select value={f.extra} onChange={(e) => setF({ ...f, extra: Number(e.target.value) })}>{EXTRAS.map((o, i) => <option key={o} value={i}>{o}</option>)}</select></div>
        <div className="cg-gr"><span className="cg-rot">Região</span><select value={f.regiao} onChange={(e) => setF({ ...f, regiao: e.target.value })}><option value="">Todos</option>{regioes.map((o) => <option key={o} value={o}>{o}</option>)}</select></div>
        </div>
      </section>

      <div className="cg-barra cg-acoes">
        <span className={`trb2-chip${sel.marcados.size ? ' on' : ''}`}>Registros marcados: {sel.marcados.size}</span>
        <button type="button" className="trb2-btn" onClick={() => sel.setMarcados(new Set(rows.map((r) => r.id)))}>Selecionar tudo</button>
        <button type="button" className="trb2-btn principal" onClick={() => etiquetas()} title="Imprime a etiqueta adesiva do(s) item(ns) marcado(s) ou do item em foco">🏷 Etiqueta do item</button>
        <button type="button" className={`trb2-btn${f.etiquetas === 2 ? ' principal' : ''}`} onClick={conferirAlteradas} title="Filtra e marca as etiquetas que mudaram depois de impressas, para você conferir; depois use 🏷 Etiqueta (sai com o total atual)">🔎 Conferir alteradas{f.etiquetas === 2 ? ` (${alteradas.length})` : ''}</button>
        <span className="trb2-chip" title="Etiquetas já impressas no filtro atual">🖨 Impressas: {impressas}</span>
        <button type="button" className="trb2-btn" onClick={cancelaEtiquetas} title="Cancela a impressão em andamento: esvazia a fila do agente e da impressora">⛔ Cancelar impressão</button>
        <button type="button" className="trb2-btn" onClick={() => imprimirLista('Roteiro de cargas — carga diária', COLS_DIARIA.filter((c) => c[0] !== 'registro_alterado'), rows, `Data ${brData(data)}`)} disabled={!rows.length} title="Imprime a lista como está na tela">🖨 Imprimir lista</button>
        <MenuAcomodacao tabela="diaria" sel={sel} aoAplicar={carrega} notificar={notificar}
          extra={<><small>Outras ações</small><button type="button" role="menuitem" onClick={() => etiquetas()}>🏷 Etiqueta adesiva</button><button type="button" role="menuitem" onClick={separarMarcadas}>✔ Marcar como separadas</button></>} />
        <span className="cg-esp" />
        <input className="cg-bip" value={bip} onChange={(e) => setBip(e.target.value.replace(/\D/g, ''))} onKeyDown={separar} placeholder="Separar: nº da etiqueta + Enter" aria-label="Separar pelo número da etiqueta" />
      </div>
      <EditorItem tabela="diaria" item={item} roteiros={roteiros} aoGravar={carrega} notificar={notificar} />

      <div className="cg-meio">
        <section className="trb2-card cg-lista">
          <Grade cols={COLS_DIARIA} rows={rows} sel={sel} ordem={ordem} classe={classeDiaria} vazio={carregando ? 'Carregando…' : 'Nenhum item para este filtro'} onKeyDown={teclas} fcol={fcol} fonte={brutas} />
          <footer>{rows.length} item(ns){rows.length >= 5000 ? ' — lista limitada; refine o filtro' : ''} '· Enter imprime a etiqueta do item'</footer>
          <div className="cgf-expr"><button type="button" className="x" onClick={fcol.limpa} disabled={!fcol.temFiltro} title="Limpar o filtro">✕</button><input type="checkbox" checked={fcol.ligado} onChange={(e) => fcol.setLigado(e.target.checked)} aria-label="Filtro ligado" title="Filtro ligado/desligado" /><span className="txt" title={fcol.expr}>{fcol.expr || 'Filtre pelo ▼ no título de qualquer coluna (Descrição do produto, Hora, Saída…)'}</span></div>
        </section>
        <aside className="trb2-card cg-log">
          <header><div><h3>Log de impressão de etiquetas</h3><p>{item ? item.unidade_nome : 'Escolha um item'}</p></div></header>
          <div className="trb2-tab">
            <table><thead><tr><th>Data e hora</th><th>Usuário</th><th>Origem</th></tr></thead>
              <tbody>{log.map((l) => <tr key={l.id}><td>{brData(String(l.data_hora))} {String(l.data_hora).slice(11, 16)}</td><td>{l.usuario}</td><td>{l.origem}</td></tr>)}
                {log.length === 0 && <tr><td colSpan={3} className="trb2-vazio">Sem impressões</td></tr>}</tbody></table>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** Aba "Carga fixa" (tb_fixa) */
function CargaFixa({ roteiros, notificar }) {
  const [dia, setDia] = useState(semanaDia(hoje()));
  const [des, setDes] = useState(() => new Set()); // chips desmarcados
  const [brutas, setRows] = useState([]);
  const fab = ehFabrica();
  const fcol = useFiltroCol(brutas, COLS_FIXA);
  const ordem = useOrdem(fcol.rows, ['hora', 1]); // a carga abre por ordem de hora
  const rows = ordem.rows;
  const [carregando, setCarregando] = useState(false);
  const [filtrosAbertos, setFiltrosAbertos] = useState(true);
  const sel = useSelecao(rows);
  const item = rows.find((r) => r.id === sel.foco) ?? null;

  const carrega = useCallback(async () => {
    setCarregando(true);
    try {
      const r = await api.get(`/cargas/fixa?dia=${dia}&desmarcados=${[...des].join(',')}`);
      setRows(r); sel.setMarcados(new Set());
    } catch (e) { setRows([]); notificar('erro', e.message); } finally { setCarregando(false); }
  }, [dia, des, notificar]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(carrega, 250); return () => clearTimeout(t); }, [carrega]);
  const alterna = (k) => setDes((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const grupo = (chaves, ligar) => setDes((s) => { const n = new Set(s); chaves.forEach((k) => (ligar ? n.delete(k) : n.add(k))); return n; });

  return (
    <div className="cg-aba">
      <section className="cg-filtros">
        <Segmentado titulo="Dia da semana" opcoes={DIAS_SEMANA} valor={dia - 1} onMudar={(i) => setDia(i + 1)} />
        <button type="button" className="trb2-btn" onClick={() => setFiltrosAbertos((x) => !x)}>{filtrosAbertos ? '▴ Esconder filtros' : `▾ Filtros${des.size ? ` (${des.size} desmarcado(s))` : ''}`}</button>
        <button type="button" className="trb2-btn principal cg-atu-ico" onClick={carrega} disabled={carregando} title="Atualizar" aria-label="Atualizar">⟳</button>
      </section>
      {filtrosAbertos && (
        <section className="cg-chipbox">
          {GRUPOS_FIXA.map(([titulo, itens]) => (
            <div key={titulo} className="cg-gr"><span className="cg-rot">{titulo} <a role="button" tabIndex={0} onClick={() => grupo(itens.map((x) => x[0]), true)} title="Marcar todos do grupo">todos</a> · <a role="button" tabIndex={0} onClick={() => grupo(itens.map((x) => x[0]), false)} title="Desmarcar todos do grupo">nenhum</a></span>
              <div className="nf2-chips">{itens.map(([k, r]) => <label key={k} className={`nf2-chip${des.has(k) ? '' : ' on'}`}><input type="checkbox" checked={!des.has(k)} onChange={() => alterna(k)} />{r}</label>)}</div>
            </div>
          ))}
        </section>
      )}
      <div className="cg-barra cg-acoes">
        <span className={`trb2-chip${sel.marcados.size ? ' on' : ''}`}>Registros marcados: {sel.marcados.size}</span>
        <button type="button" className="trb2-btn" onClick={() => sel.setMarcados(new Set(rows.map((r) => r.id)))}>Selecionar tudo</button>
        <button type="button" className="trb2-btn" onClick={() => imprimirLista('Roteiro de cargas — carga fixa', COLS_FIXA, rows, DIAS_SEMANA[dia - 1])} disabled={!rows.length} title="Imprime a lista como está na tela">🖨 Imprimir lista</button>
        <MenuAcomodacao tabela="fixa" sel={sel} aoAplicar={carrega} notificar={notificar} />
      </div>
      <EditorItem tabela="fixa" item={item} roteiros={roteiros} aoGravar={carrega} notificar={notificar} />
      <div className="cg-meio">
        <section className="trb2-card cg-lista">
          <Grade cols={COLS_FIXA} rows={rows} sel={sel} ordem={ordem} classe={() => ''} vazio={carregando ? 'Carregando…' : 'Nenhuma programação fixa para este filtro'} fcol={fcol} fonte={brutas} />
          {!fab && <footer>{rows.length} item(ns)</footer>}
          {fab && <div className="cgf-total"><span>{rows.length} item(ns)</span><span>Total de pães:</span><b>{fmtQtde(rows.reduce((t, r) => t + (Number(r.qtde_total) || 0), 0))}</b></div>}
          <div className="cgf-expr"><button type="button" className="x" onClick={fcol.limpa} disabled={!fcol.temFiltro} title="Limpar o filtro">✕</button><input type="checkbox" checked={fcol.ligado} onChange={(e) => fcol.setLigado(e.target.checked)} aria-label="Filtro ligado" title="Filtro ligado/desligado" /><span className="txt" title={fcol.expr}>{fcol.expr || 'Filtre pelo ▼ no título de qualquer coluna (Descrição do produto, Hora, Saída…)'}</span></div>
        </section>
      </div>
    </div>
  );
}

/** Roteiro de cargas (u_cargas) */
export default function Cargas({ onFechar, ativa = true }) {
  const [aba, setAba] = useState('diaria');
  const [reinicio, setReinicio] = useState(0); // muda a chave das abas: voltam à data/dia de hoje
  useAoReativar(ativa, () => setReinicio((n) => n + 1));
  const [roteiros, setRoteiros] = useState([]);
  const [aviso, setAviso] = useState(null);
  const notificar = useCallback((tipo, m) => setAviso({ tipo, m }), []);
  useEffect(() => { if (!aviso) return undefined; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => { api.get('/cargas/roteiros').then(setRoteiros).catch((e) => notificar('erro', e.message)); }, [notificar]);
  const abas = useMemo(() => [['diaria', '🚚 Carga diária'], ['fixa', '📌 Carga fixa']], []);
  return (
    <div className={`cg${ehFabrica() ? ' cg-fab' : ' cg-lado'}`}>
      <Toast aviso={aviso} />
      <header className="cg-topo">
        <div className="cg-tit"><b>🚚 Roteiro de cargas</b><small>Acomodação, itinerário e etiquetas da expedição</small></div>
        <nav className="dr2-abas" role="tablist">{abas.map(([k, r]) => <button key={k} type="button" role="tab" aria-selected={aba === k} className={aba === k ? 'on' : ''} onClick={() => setAba(k)}>{r}</button>)}</nav>
        <span className="cg-esp" />
        <button type="button" className="trb2-btn" onClick={onFechar}>Fechar</button>
      </header>
      <div className="cg-conteudo">
        {aba === 'diaria' ? <CargaDiaria key={reinicio} roteiros={roteiros} notificar={notificar} /> : <CargaFixa key={reinicio} roteiros={roteiros} notificar={notificar} />}
      </div>
    </div>
  );
}
