import { ehFabrica } from '../lib/perfil.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gravaOrdem, lerOrdem, ordenaPor } from '../lib/ordena.js';
import { api } from '../api.js';
import {
  ACOMODACOES, EXTRAS, bool, brData, cargaPorHora, descricaoExpedicao, fmtMoeda, fmtQtde, hhmm, hoje, somaDias, turnoPorHora,
} from '../lib/rules.js';
import * as imp from '../lib/print.js';
import { imprimirDocumento, temDestino } from '../lib/impressora.js';
// com impressora configurada, falha mostra só a mensagem de erro (não abre a pré-visualização do navegador)
const imprimirDoc = (tipo, doc, aviso) => imprimirDocumento(tipo, { ...doc, semNavegador: temDestino(tipo) }, aviso);
import { BuscaProduto, Modal } from './ui.jsx';
import { Campo, HoraGrande, Pilula, TopoItem, diaDaSemana, horasDoDia } from './ItemForm.jsx';
import { confirmar, entrada, mensagem } from './toast.jsx';

const classeLinha = (i) => {
  if (Number(i.status) === 3) return 'l-bloq';
  if (Number(i.status) === 0 || bool(i.cancelado)) return 'l-canc';
  const base = bool(i.programacao_fixa) ? 'l-fixo' : 'l-avulso';
  const cor = !bool(i.produto_producao) ? 'merc' : bool(i.produto_especial) ? 'esp' : 'prod';
  return `${base} ${cor}`;
};

/* ---------- ícones da barra (traço fino, herdam a cor do botão) ---------- */
const Li = ({ children }) => <svg className="li" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const LiLog = () => <Li><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Li>;
const LiImpressora = () => <Li><path d="M7 9V3h10v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M7 14h10v7H7z" /></Li>;
const LiRecado = () => <Li><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /><path d="M8.5 11h7M8.5 14h4" /></Li>;
const LiMais = () => <Li><path d="M12 5v14M5 12h14" /></Li>;
const LiLapis = () => <Li><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" /><path d="M14.5 6.5l3 3" /></Li>;
const LiLixo = () => <Li><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Li>;
const LiAtualizar = () => <Li><path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4" /></Li>;
const LiDisco = () => <Li><path d="M5 3h11l4 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" /><path d="M8 3v5h7V3M8 21v-7h8v7" /></Li>;
const LiDesfazer = () => <Li><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></Li>;
const LiOlho = () => <Li><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></Li>;

/* ---------- campo numérico com vírgula (pt-BR) ---------- */
const fmt = (n, [min, max]) => (n === '' || n === null || n === undefined || Number.isNaN(Number(n)) ? '' : Number(n).toLocaleString('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max }));
export const parseBR = (t) => {
  const s = String(t).trim();
  if (!s) return null;
  // "1.000" (como o campo mostra) é mil, não 1: ponto sem vírgula só é separador de milhar quando vem em grupos de 3 dígitos
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s);
  return Number.isFinite(n) ? n : null;
};
export function Num({ value, onChange, casas = [0, 3], className = '', disabled, readOnly, inputRef, ...rest }) {
  const [txt, setTxt] = useState(() => fmt(value, casas));
  const foco = useRef(false);
  useEffect(() => { if (!foco.current) setTxt(fmt(value, casas)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input ref={inputRef} inputMode="decimal" className={className} disabled={disabled} readOnly={readOnly} value={txt} {...rest}
      onFocus={(e) => { foco.current = true; e.target.select(); }}
      onChange={(e) => { // recalcula a cada tecla (total, valor, grade) sem mexer no texto que o usuário está digitando
        setTxt(e.target.value); const n = parseBR(e.target.value); if (n !== null && n !== Number(value)) onChange(n);
      }}
      onBlur={() => { foco.current = false; const n = parseBR(txt); setTxt(fmt(n ?? value, casas)); if (n !== null && n !== Number(value)) onChange(n); }} />
  );
}

const hidratar = (i) => ({
  ...i, hora: hhmm(i.hora), data: String(i.data).slice(0, 10), producao_data: String(i.producao_data ?? '').slice(0, 10),
  preco_total: Math.round((((Number(i.qtde_original) || 0) + (Number(i.qtde_alterada) || 0)) * ((Number(i.produto_preco) || 0) / (Number(i.produto_preco_cada) || 1))) * 100) / 100, // sempre calculado: não depende de ter mexido em algum campo
});
/** Coluna "Cobrança": "R$ 13,57/33 = R$ 4,11" (preço / cada = valor do item); o "/cada" só aparece quando cada ≠ 1. */
const cobranca = (r) => {
  const preco = Number(r.produto_preco) || 0; if (!preco) return '';
  const cada = Number(r.produto_preco_cada) || 1;
  return `${fmtMoeda(preco)}${cada !== 1 ? `/${fmtQtde(cada)}` : ''} = ${fmtMoeda(total(r))}`;
};
const total = (r) => ((Number(r.qtde_original) || 0) + (Number(r.qtde_alterada) || 0)) * ((Number(r.produto_preco) || 0) / (Number(r.produto_preco_cada) || 1));
// Inclusão com trava do servidor: se o mesmo pão já consta no horário (409 DUPLICADO), pergunta e reenvia confirmando.
export async function postConfirmandoDuplicado(caminho, corpo) {
  try { return await api.post(caminho, corpo); } catch (e) {
    if (e.status === 409 && e.data?.code === 'DUPLICADO') {
      if (!(await confirmar(`⚠ ${e.message}\n\nIncluir mesmo assim?`))) { const c = new Error('Inclusão cancelada.'); c.cancelada = true; throw c; }
      return api.post(caminho, { ...corpo, confirmar_duplicado: true });
    }
    throw e;
  }
}

const novoItem = (status) => ({
  data: status.data, hora: '', produto_codigo: '', produto_descricao: '', produto_descricao_original: '', produto_descricao_expedicao: '',
  referencia_descricao: '', qtde_original: 0, qtde_alterada: 0, produto_preco: 0, produto_preco_cada: 1, preco_total: 0,
  programacao_fixa: 'False', cancelado: 'False', produto_producao: 'False', produto_especial: 'False', obs: '', obs_producao: '',
  id_roteiro: 0, carga: '', producao_turno: '', acomodacao_carga: 'SACARIA', producao_data: '',
  ...Object.fromEntries(EXTRAS.map(([k]) => [`extra_${k}`, 'False'])),
});

/** Regras do dsprdDataChange: campos derivados quando um campo muda. */
function derivar(r, chaves) {
  let n = r;
  if (chaves.some((k) => ['qtde_alterada', 'produto_preco', 'produto_preco_cada'].includes(k))) n = { ...n, preco_total: total(n) };
  if (chaves.includes('hora') && n.hora) n = { ...n, producao_turno: turnoPorHora(n.hora), carga: cargaPorHora(n.hora) };
  if (chaves.some((k) => k.startsWith('extra_'))) n = { ...n, produto_descricao_expedicao: descricaoExpedicao(n.referencia_descricao, n) };
  if (chaves.some((k) => ['conversao_produto_qtde', 'conversao_produto_preco'].includes(k))) {
    n = { ...n, conversao_produto_valor: (Number(n.conversao_produto_qtde) || 0) * (Number(n.conversao_produto_preco) || 0) };
  }
  if (chaves.includes('conversao_produto_descricao')) n = { ...n, produto_descricao: n.conversao_produto_descricao };
  return n;
}

export default function DiariaTab({ status, data, filtro, roteiros, onChanged, notify, onEditando, alvo, recarga, painelInicial = false, onPainel, registraGravar }) {
  const [itensRaw, setItens] = useState([]);
  const [ordItem, setOrdItem] = useState(() => lerOrdem('itens', { campo: 'hora', dir: 1 })); // o usuário escolhe horário ou descrição, crescente ou decrescente
  const itens = useMemo(() => ordenaPor(itensRaw, ordItem.campo === 'descricao' ? (x) => x.produto_descricao_expedicao : (x) => x.hora, ordItem.dir), [itensRaw, ordItem]);
  const ordenar = (campo) => setOrdItem((o) => { const n = { campo, dir: o.campo === campo ? -o.dir : 1 }; gravaOrdem('itens', n); return n; });
  const seta = (campo) => (ordItem.campo === campo ? (ordItem.dir > 0 ? ' ▲' : ' ▼') : '');
  const [selId, setSelId] = useState(null);
  const [draft, setDraft] = useState(null); // registro em edição/inclusão (state dsedit/dsinsert do Delphi)
  const [painel, setPainel] = useState(painelInicial); // pnlDiaria — herda o estado ao trocar de cliente (a tela de edição continua aberta; o usuário esconde quando quiser)
  useEffect(() => { onPainel?.(painel); }, [painel]); // eslint-disable-line react-hooks/exhaustive-deps
  const [completa, setCompleta] = useState(false);
  const [menu, setMenu] = useState(null);
  const [modal, setModal] = useState(null); // {tipo, ...}
  const [ocupado, setOcupado] = useState(false);
  const refs = useRef({});
  const ultimoCodigo = useRef('');
  const painelRef = useRef(null);

  const carregar = useCallback(async () => {
    if (!status) { setItens([]); return; }
    const rows = await api.get(`/status/${status.id}/diaria`);
    setItens(rows);
    const a = alvo?.current; // veio de "Verificar problemas": seleciona o item do problema
    if (a?.tipo === 'diaria' && rows.some((r) => r.id === a.id)) {
      alvo.current = null; setSelId(a.id);
      requestAnimationFrame(() => document.querySelector('.dr2-conteudo tr.sel')?.scrollIntoView({ block: 'center' }));
      return;
    }
    setSelId((id) => (rows.some((r) => r.id === id) ? id : rows[0]?.id ?? null));
  }, [status?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { carregar().catch((e) => notify.erro(e.message)); }, [carregar, recarga]); // eslint-disable-line react-hooks/exhaustive-deps

  const item = itens.find((i) => i.id === selId) || null;
  const novo = !!draft && !draft.id;
  const consulta = ehFabrica(); // Fábrica: só consulta (sem botões, sem tela de edição, sem gravar)
  const travada = !!status?.nfce_emitidas?.length; // NFC-e autorizada: programação BLOQUEADA (só cancelando a NFC-e libera)
  const somenteLeitura = consulta || travada;
  const editando = !!draft;
  useEffect(() => { onEditando?.(editando); return () => onEditando?.(false); }, [editando]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = draft ?? (item ? hidratar(item) : null);
  const mostrarPainel = !somenteLeitura && painel && (!!v);
  const mercadoria = v && !bool(v.produto_producao);
  // Mercadoria (999.999): o que foi digitado em "Descrição da comanda / nota fiscal" vai, no Enter, para "Descrição para expedição" (junto das opções marcadas)
  const transportaMercadoria = (texto) => {
    const t = String(texto ?? '').trim();
    if (!t) return;
    editar({ produto_descricao: t, referencia_descricao: t, produto_descricao_expedicao: descricaoExpedicao(t, v) });
  };

  useEffect(() => { ultimoCodigo.current = draft ? draft.produto_codigo ?? '' : item?.produto_codigo ?? ''; }, [draft?.id, novo, item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A lista de clientes (à esquerda) é pesada e não precisa estar pronta para o usuário seguir digitando: atualiza em segundo plano e junta
  // várias gravações seguidas (ex.: passeando com as setas) numa única recarga.
  const tempoLista = useRef(null);
  const atualizaLista = () => { clearTimeout(tempoLista.current); tempoLista.current = setTimeout(() => { tempoLista.current = null; Promise.resolve(onChanged?.()).catch(() => {}); }, 500); };
  // saiu da tela (trocou de cliente) com a atualização da lista pendente: faz agora
  useEffect(() => () => { if (tempoLista.current) { clearTimeout(tempoLista.current); Promise.resolve(onChanged?.()).catch(() => {}); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const atualizar = async () => { await carregar(); atualizaLista(); };
  // cancelar / desfazer cancelamento: a linha muda de cor NA HORA (otimista) e depois confirma com o servidor; se falhar, volta ao que era
  const cancelaItem = async (alvo, cancelar, ok) => {
    setItens((l) => l.map((r) => (r.id === alvo.id ? { ...r, cancelado: cancelar ? 'True' : 'False', registro_alterado: 1 } : r)));
    try { await api.post(`/diaria/${alvo.id}/cancelar`, { cancelado: cancelar }); if (ok) notify.ok(ok); } catch (e) { notify.erro(e.message); }
    try { await carregar(); } catch (e) { notify.erro(e.message); }
    atualizaLista();
  };
  const rodar = async (fn, ok) => {
    try { await fn(); await atualizar(); if (ok) notify.ok(ok); } catch (e) { notify.erro(e.message); }
  };
  // foco: pede o campo e o efeito abaixo foca assim que ele existir na tela (não depende de tempo)
  const pedeFoco = useRef(null);
  const aplicaFoco = () => { const n = pedeFoco.current; const el = n && refs.current[n]; if (el) { pedeFoco.current = null; el.focus(); el.select?.(); } };
  const foca = (nome) => { pedeFoco.current = nome; setTimeout(aplicaFoco, 30); };
  useEffect(aplicaFoco);

  /* ----- edição ----- */
  const editar = (mud) => setDraft((d) => {
    const base = d ?? (item ? hidratar(item) : null);
    return base ? derivar({ ...base, ...mud }, Object.keys(mud)) : d;
  });

  // Assim que o produto é digitado numa INCLUSÃO: informa se ele já consta hoje nesta empresa (diária e/ou programação FIXA ainda não ativada), com os horários.
  const [avisoDup, setAvisoDup] = useState('');
  useEffect(() => { if (!draft) setAvisoDup(''); }, [draft]); // some ao salvar/cancelar
  const avisaExistente = async (p) => {
    try {
      const d = draft;
      const av = await api.get(`/status/${status.id}/aviso-inclusao?data=${d?.data ?? data}&produto_codigo=${encodeURIComponent(p.codigo)}`);
      const marca = (h) => (d?.hora && String(h).slice(0, 5) === String(d.hora).slice(0, 5) ? ' ◀ MESMO HORÁRIO!' : '');
      const partes = [];
      if (av.fixa?.length) partes.push(`FIXA (ainda NÃO ativada neste dia): ${av.fixa.map((x) => `${x.hora} → ${Number(x.qtde)}${marca(x.hora)}`).join(' · ')}`);
      if (av.diaria?.length) partes.push(`DIÁRIA: ${av.diaria.map((x) => `${x.hora} → ${Number(x.qtde)} (${x.programacao_fixa === 'True' ? 'fixo' : 'extra'})${marca(x.hora)}`).join(' · ')}`);
      setAvisoDup(partes.length ? `⚠ "${p.descricao}" já consta em ${imp.nomeDiaMaiusculo(av.data)}: ${partes.join(' | ')}` : '');
      if (partes.length) mensagem('aviso', `⚠ "${p.descricao}" já consta em ${imp.nomeDiaMaiusculo(av.data)}: ${partes.join(' | ')}`, { id: 'aviso-produto', timeOut: 25000 });
    } catch (e) { console.warn('aviso-inclusao falhou:', e); mensagem('info', `Não foi possível verificar se "${p.descricao}" já consta na fixa/diária: ${e.message ?? e}`, { id: 'aviso-produto' }); }
  };
  const aplicarProduto = (p, alvo) => {
    const especial = bool(p.produto_especial);
    setDraft((d) => {
      const base = d ?? (item ? hidratar(item) : null);
      if (!base) return d;
      const prodData = especial ? somaDias(base.data, -1) : base.data;
      if (alvo === 'conv') {
        return derivar({
          ...base, producao_data: prodData, conversao_id_produto: p.id, conversao_produto_codigo: p.codigo,
          conversao_produto_preco: p.preco, conversao_produto_preco_cada: p.divisor_basico,
          conversao_produto_qtde: p.preco ? (Number(base.preco_total) || 0) / p.preco : 0,
          acomodacao_carga: especial ? 'CAIXA AMARELINHA' : 'SACARIA', conversao_produto_descricao: p.descricao,
        }, ['conversao_produto_descricao', 'conversao_produto_qtde', 'conversao_produto_preco']);
      }
      const extras = Object.fromEntries(EXTRAS.map(([k]) => [`extra_${k}`, p[`extra_${k}`] ?? 'False']));
      return derivar({
        ...base, produto_codigo: p.codigo, id_produto: p.id, producao_data: prodData,
        produto_descricao_original: p.descricao, produto_descricao: p.descricao,
        produto_descricao_expedicao: p.descricao_expedicao || p.descricao, referencia_descricao: p.referencia_descricao,
        produto_especial: p.produto_especial, produto_producao: p.produto_producao,
        produto_preco: p.preco, produto_preco_cada: p.divisor_basico, acomodacao_carga: especial ? 'CAIXA AMARELINHA' : 'SACARIA', ...extras,
      }, ['produto_preco']);
    });
    ultimoCodigo.current = p.codigo;
    if (alvo !== 'conv' && novo) avisaExistente(p);
    if (alvo !== 'conv' && ['999.999', '99999'].includes(String(p.codigo))) foca('nf');
  };

  const resolverCodigo = async (codigo, alvo = 'prod') => {
    const c = String(codigo ?? '').trim();
    if (!c || c === '0') { setModal({ tipo: 'busca', alvo }); return; }
    if (alvo === 'prod' && c === ultimoCodigo.current) { if (novo) avisaExistente({ codigo: c, descricao: draft?.produto_descricao || c }); return true; }
    try { aplicarProduto(await api.get(`/produtos/codigo/${encodeURIComponent(c)}${status?.id_cliente ? `?cliente=${status.id_cliente}` : ''}`), alvo); return true; } catch {
      notify.erro('Produto não encontrado!!!');
      foca(alvo === 'conv' ? 'conv' : 'codigo');
      return false;
    }
  };

  /* ----- ações da barra ----- */
  const incluir = async () => {
    if (somenteLeitura) return;
    if (ocupado) return;
    if (!status) { notify.erro('Selecione um cliente/unidade na lista "Clientes do dia" para incluir um item.'); return; }
    if (novo) { setPainel(true); foca('hora'); return; } // já está incluindo: só devolve o foco
    if (draft && !(await gravar())) return; // alteração pendente de outro item: grava antes (se não der, avisa e para)
    setPainel(true); setDraft(novoItem(status)); setSelId(null);
    foca('hora');
  };
  const alterar = () => {
    if (editando || somenteLeitura) return;
    if (!itens.length) { notify.erro('Não há itens para o procedimento.'); return; }
    setPainel((p) => !p);
    if (!painel) foca('extra'); // item já incluído: o foco vai direto para a quantidade Extra
  };
  // alvo = item da linha (ícone 🗑) ou, sem argumento, o item selecionado (F4)
  const excluir = async (alvo = item) => {
    if (editando || somenteLeitura) return;
    if (!itens.length || !alvo) { notify.erro('Não há itens para o procedimento.'); return; }
    if (bool(alvo.programacao_fixa)) { // item fixo não se elimina: oferece cancelar (o cancelamento pode ser desfeito)
      if (bool(alvo.cancelado)) { notify.erro('Este item fixo já está cancelado.'); return; }
      if (await confirmar(`"${alvo.produto_descricao_expedicao}" é item da programação FIXA e não pode ser eliminado.\nDeseja CANCELAR o item nesta data?`)) cancelaItem(alvo, true, 'Item cancelado.');
      return;
    }
    if ((await confirmar(`Eliminar o item programado?\n${hhmm(alvo.hora)} — ${alvo.produto_descricao_expedicao}`))) rodar(() => api.del(`/diaria/${alvo.id}`), 'Item excluído.');
  };
  const desfazer = () => { setDraft(null); };

  // TRAVA contra gravação dupla: Enter/F5/clique repetidos (internet lenta) disparavam um 2º envio antes da resposta do 1º e o item era incluído 2x (produção em dobro).
  // É um ref (síncrono), não estado: o estado `ocupado` só muda no próximo render e não segurava o 2º disparo.
  const gravandoRef = useRef(false);
  const gravar = async (manterPainel = false) => {
    if (gravandoRef.current) return false;
    gravandoRef.current = true;
    try { return await gravarItem(manterPainel); } finally { gravandoRef.current = false; }
  };
  const gravarItem = async (manterPainel = false) => { // manterPainel: grava sem fechar a edição (passagem de um item para outro com as setas)
    const r = draft;
    if (!r) return true;
    const qtde = (Number(r.qtde_original) || 0) + (Number(r.qtde_alterada) || 0);
    if (!String(r.produto_codigo ?? '').length || qtde === 0 || !String(r.produto_descricao ?? '').length) {
      notify.erro('Registro inconsistente para gravação. "Verifique o código do produto, qtdes e a descrição do item na Comanda!"');
      return false;
    }
    if (!r.hora) { notify.erro('Informe a hora da entrega.'); foca('hora'); return false; }
    const corpo = {
      data: r.data, hora: r.hora, produto_codigo: r.produto_codigo, produto_descricao: r.produto_descricao,
      qtde_alterada: Number(r.qtde_alterada) || 0, obs: r.obs ?? '', obs_producao: r.obs_producao ?? '',
      produto_descricao_expedicao: r.produto_descricao_expedicao,
      produto_preco: Number(r.produto_preco) || 0, produto_preco_cada: Number(r.produto_preco_cada) || 1,
      id_roteiro: Number(r.id_roteiro) || 0, acomodacao_carga: r.acomodacao_carga,
      ...(r.carga ? { carga: Number(r.carga) } : {}),
      ...(r.producao_turno ? { producao_turno: Number(r.producao_turno) } : {}),
      ...(r.producao_data ? { producao_data: String(r.producao_data).slice(0, 10) } : {}),
      ...Object.fromEntries(EXTRAS.map(([k]) => [`extra_${k}`, r[`extra_${k}`] ?? 'False'])),
      ...(r.conversao_produto_codigo ? {
        conversao_id_produto: r.conversao_id_produto, conversao_produto_codigo: r.conversao_produto_codigo,
        conversao_produto_descricao: r.conversao_produto_descricao, conversao_produto_preco: Number(r.conversao_produto_preco) || 0,
        conversao_produto_preco_cada: Number(r.conversao_produto_preco_cada) || 1,
        conversao_produto_qtde: Number(r.conversao_produto_qtde) || 0, conversao_produto_valor: Number(r.conversao_produto_valor) || 0,
      } : {}),
    };
    setOcupado(true);
    try {
      let id = r.id;
      if (novo) ({ id } = await postConfirmandoDuplicado(`/status/${status.id}/diaria`, corpo));
      else await api.put(`/diaria/${r.id}`, corpo);
      setDraft(null); if (!manterPainel) setPainel(false);
      if (novo) { // item novo: precisa do que o servidor calculou (id, preços, produção)
        await carregar(); setSelId(id);
      } else { // item existente: a tela já mostra o resultado na hora; o servidor confirma em segundo plano
        setItens((rows) => rows.map((x) => (x.id === id ? { ...x, ...corpo, qtde_alterada: corpo.qtde_alterada, registro_alterado: 1 } : x)));
        carregar().catch((e) => notify.erro(e.message));
      }
      atualizaLista();
      notify.ok('Item gravado.');
      return true;
    } catch (e) { if (e.cancelada) { foca('extra'); return false; } notify.erro(e.message); return false; } finally { setOcupado(false); }
  };

  /** Trocar de linha com registro em edição: o Delphi gravava sozinho; aqui pergunta antes. */
  // trocou o item com o painel de alteração aberto (setas ou clique na grade): mantém o painel aberto e põe o foco no Extra
  useEffect(() => { if (painel && selId != null && !draft) foca('extra'); }, [selId]); // eslint-disable-line react-hooks/exhaustive-deps
  const escolher = async (id) => {
    if (id === selId) return;
    if (editando) {
      if (!(await confirmar('Há alterações não gravadas neste item. Gravar agora?'))) return;
      if (!(await gravar())) return;
    }
    setSelId(id);
  };

  /* ----- impressões ----- */
  const imprimirConferencia = () => {
    if (!status || !itens.length) { notify.erro('Não há itens para imprimir.'); return; }
    const { corpo, css } = imp.conferencia(status.unidade_nome, itens);
    imp.imprimirHtml(corpo, css);
  };
  const imprimirAlteracoes = async () => {
    if (data !== somaDias(hoje(), 1)
      && !(await confirmar(`\n${imp.nomeDiaMaiusculo(data)}\n\nA data que deseja\n\nestá correta?`))) return;
    try {
      const linhas = await api.get(`/alteracoes?data=${data}&filtro=${filtro}${completa ? '&completa=1' : ''}`);
      if (!linhas.length) { notify.erro('Nenhuma alteração para imprimir neste dia.'); return; }
      const { corpo, css } = imp.alteracoes(data, linhas);
      imp.imprimirHtml(corpo, css);
    } catch (e) { notify.erro(e.message); }
  };
  const etiquetaItem = async () => {
    if (!item) return;
    if (Number(item.etiqueta_adesiva) > 0
      && !(await confirmar(`Já impressa(s) ${item.etiqueta_adesiva} etiqueta(s).\nDeseja imprimir mais?`))) return;
    await imprimirDoc('etiqueta-item', imp.etiquetaItem(item, status.unidade_nome), (t, m) => notify.erro(m));
    await rodar(() => api.post(`/diaria/${item.id}/etiqueta`), null);
  };
  const etiquetaValidade = async () => {
    const n = Number.parseInt(await entrada('Digite a qtde', '1'), 10);
    if (!Number.isInteger(n) || n < 1 || n > 200) return;
    const { corpo, css } = imp.etiquetaValidade(item);
    await imprimirDoc('etiqueta-validade', { corpo: corpo.repeat(n), css }, (t, m) => notify.erro(m));
  };
  const cupom = () => imprimirDoc('cupom-expedicao', imp.cupomExpedicao(item, status.unidade_nome), (t, m) => notify.erro(m));
  const verLogItem = async () => {
    try { setModal({ tipo: 'log', titulo: 'Log de operações', linhas: await api.get(`/diaria/${item.id}/log`) }); } catch (e) { notify.erro(e.message); }
  };
  const verLogDia = async () => {
    if (!status) return;
    try { setModal({ tipo: 'log', titulo: `Log de operações — ${status.unidade_nome}`, dia: true, linhas: await api.get(`/status/${status.id}/diaria-log`) }); } catch (e) { notify.erro(e.message); }
  };
  const alternarCancelamento = () => item && cancelaItem(item, !bool(item.cancelado), bool(item.cancelado) ? 'Cancelamento desfeito.' : 'Item cancelado.');
  const ajustaPreco = () => item && rodar(() => api.post(`/diaria/${item.id}/ajusta-preco`), 'Preço atualizado.');
  const ajustaTudo = async () => (await confirmar('Trazer o preço atual do cadastro para todos os itens do dia?'))
    && rodar(() => api.post('/diaria/ajusta-preco-lote', { data }), 'Preços do dia atualizados.');
  const ajustaCobranca = () => item && rodar(() => api.post(`/diaria/${item.id}/ajusta-cobranca`), 'Cobrança recalculada.');

  /* ----- teclado: F2/F3/F4 e Alt+F2, Alt+Shift+F2, Ctrl+Shift+F2 (FormKeyDown) ----- */
  useEffect(() => {
    const tecla = (e) => {
      if (modal || somenteLeitura) return;
      // Extra/Cada só aceitam número: ao digitar uma letra/texto ali, a digitação vai para a pesquisa na lista de clientes (type-ahead)
      if (e.key.length === 1 && /[^\d.,\-+\s]/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && !e._redirecionada
        && (e.target === refs.current.extra || e.target === refs.current.cada)) {
        const lista = document.querySelector('ul.dr2-clientes');
        if (lista) {
          e.preventDefault(); e.target.blur?.(); lista.focus();
          const ev = new KeyboardEvent('keydown', { key: e.key, bubbles: true, cancelable: true }); ev._redirecionada = true;
          lista.dispatchEvent(ev);
          return;
        }
      }
      // painel de alteração aberto: ↑ ↓ passam para o item vizinho, GRAVAM a alteração feita (se houver) e a edição continua aberta no Extra.
      // Sem mudanças, vale em qualquer campo do painel; com mudanças, só nos campos Extra e Cada (nos demais as setas ficam com o campo).
      if (painel && !ocupado && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && !document.querySelector('dialog[open]')) {
        const t = e.target;
        const noPainel = t === document.body || painelRef.current?.contains(t);
        const livre = !t?.closest || !t.closest('select, textarea, [role=listbox], [role=menu], [contenteditable=true]');
        const campoQtde = t === refs.current.extra || t === refs.current.cada;
        if (noPainel && livre && (!editando || campoQtde) && !novo) {
          const i = itens.findIndex((x) => x.id === selId);
          const v = itens[i + (e.key === 'ArrowDown' ? 1 : -1)];
          e.preventDefault();
          if (i >= 0 && v) { // tira o foco antes (o campo numérico só entrega o valor digitado ao sair dele), grava e então passa
            t.blur?.();
            setTimeout(async () => { if (!(await gravarRef.current?.(true))) return; setSelId(v.id); }, 60);
          }
          return;
        }
      }
      if (e.key === 'F5') { e.preventDefault(); if (editando && !ocupado) gravarRef.current?.(true); return; } // F5 grava e mantém a edição aberta
      if (e.key === 'Escape' && (editando || painel) && !document.querySelector('dialog[open]')) { e.preventDefault(); setDraft(null); setPainel(false); return; } // Esc cancela e fecha a edição
      if (ehFabrica() && e.key === 'F2' && (e.altKey || e.ctrlKey)) return; // fábrica não ajusta preço
      if (e.key === 'F2' && e.altKey && e.shiftKey) { e.preventDefault(); ajustaTudo(); return; }
      if (e.key === 'F2' && e.altKey) { e.preventDefault(); ajustaPreco(); return; }
      if (e.key === 'F2' && e.ctrlKey && e.shiftKey) { e.preventDefault(); rodar(async () => { for (const i of itens) await api.post(`/diaria/${i.id}/ajusta-preco`); }, 'Preços do item ajustados.'); return; }
      if (e.key === 'F2') { e.preventDefault(); incluir(); }
      if (e.key === 'F3') { e.preventDefault(); alterar(); }
      if (e.key === 'F4') { e.preventDefault(); excluir(); }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  });
  useEffect(() => {
    if (!menu) return undefined;
    const fecha = (e) => { if (e.type === 'keydown' && e.key !== 'Escape') return; setMenu(null); };
    window.addEventListener('click', fecha); window.addEventListener('keydown', fecha); window.addEventListener('scroll', fecha, true);
    return () => { window.removeEventListener('click', fecha); window.removeEventListener('keydown', fecha); window.removeEventListener('scroll', fecha, true); };
  }, [menu]);

  // JvEnterTab: Enter passa para o próximo campo do painel.
  const enterComoTab = (e) => {
    if (e.key !== 'Enter' || e.target.tagName === 'BUTTON') return;
    e.preventDefault();
    if (e.target.tagName === 'TEXTAREA' && (e.ctrlKey || e.metaKey)) { // Ctrl+Enter = nova linha no texto
      const t = e.target; t.setRangeText('\n', t.selectionStart, t.selectionEnd, 'end');
      t.dispatchEvent(new Event('input', { bubbles: true })); return;
    }
    const campos = [...e.currentTarget.querySelectorAll('input:not([disabled]):not([readonly]):not([tabindex="-1"]), select, textarea')];
    if (e.currentTarget === painelRef.current && editando && (e.target === refs.current.extra || e.target === refs.current.cada)) { // Enter no campo Extra ou Cada grava o item (e fecha a edição)
      e.target.blur(); setTimeout(() => gravarRef.current?.(true), 60); return;
    }
    const prox = e.target.dataset.ultimo ? null : campos[campos.indexOf(e.target) + 1]; // "Informe p/ produção" é o último campo do fluxo: grava
    e.target.blur();
    if (prox) setTimeout(() => prox.focus(), 0);
    else if (e.currentTarget === painelRef.current && editando) setTimeout(() => gravarRef.current?.(true), 60); // Enter no último campo grava o item
  };
  const gravarRef = useRef(null); gravarRef.current = gravar;
  useEffect(() => { registraGravar?.(() => gravarRef.current?.(true)); return () => registraGravar?.(null); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const ref = (nome) => (el) => { refs.current[nome] = el; };
  const set = (k) => (e) => editar({ [k]: e.target.value });
  const marcaExtra = (k) => (e) => editar({ [`extra_${k}`]: e.target.checked ? 'True' : 'False' });
  const roteiroOpcoes = roteiros.map((r) => <option key={r.id_roteiro} value={r.id_roteiro}>{r.horario} {r.nome}</option>);
  const linhaNova = novo ? v : {};

  return (
    <section className="diaria">
      {/* ---------- barra de botões (cxTabControl1) ---------- */}
      {!somenteLeitura && <div className="tb tb2">
        <button type="button" className="tb2-b ic" title="Log de operações da programação diária" aria-label="Log de operações" onClick={verLogDia} disabled={!status}><LiLog /></button>
        <button type="button" className="tb2-b ic" title="Imprime lista para conferência" aria-label="Imprimir conferência" onClick={imprimirConferencia} disabled={!status}><LiImpressora /></button>
        <button type="button" className="tb2-b ic" title="Atalho para tela de recados" aria-label="Recados" onClick={() => setModal({ tipo: 'recados' })}><LiRecado /></button>
        <span className="tb2-sep" />
        <button type="button" className="tb2-b" onClick={incluir} disabled={ocupado || !status}><LiMais />Incluir<kbd>F2</kbd></button>
        <button type="button" className="tb2-b" onClick={alterar} disabled={editando || !status}><LiLapis />Alterar<kbd>F3</kbd></button>
        <button type="button" className="tb2-b perigo" onClick={() => excluir()} disabled={editando || !status}><LiLixo />Excluir<kbd>F4</kbd></button>
        <button type="button" className="tb2-b" onClick={atualizar} disabled={editando || !status}><LiAtualizar />Atualizar</button>
        <span className="tb2-sep" />
        <button type="button" className="tb2-b principal" onClick={gravar} disabled={!editando || ocupado} title="F5"><LiDisco />Salvar<kbd>F5</kbd></button>
        <button type="button" className="tb2-b" onClick={() => { desfazer(); setPainel(false); }} disabled={!editando} title="Esc"><LiDesfazer />Cancelar<kbd>Esc</kbd></button>
        <span className="tb2-sep" />
        <button type="button" className="tb2-b" onClick={imprimirAlteracoes}><LiImpressora />Imprimir alterações</button>
        <label className="tb2-chk" title="Marcado: imprime a programação completa do dia, não só as alterações"><input type="checkbox" checked={completa} onChange={(e) => setCompleta(e.target.checked)} />Programação completa</label>
        <span className="tb2-sep" />
        <button type="button" className="tb2-b" onClick={alterar} disabled={!status || editando}><LiOlho />Mostrar/Esconder item</button>
      </div>}

      {/* ---------- painel do item (pnlDiaria) ---------- */}
      {mostrarPainel && (
        <div className={`if${novo ? ' novo' : ''}`} ref={painelRef} onKeyDown={enterComoTab}>
          <div className="if-corpo dp">
            {/* posições do formulário do Delphi: bloco do item | anotações | acabamento | produção */}
            <fieldset className="if-pn dp-a leg"><legend>Item</legend>
              <div className="dp-r1">
                <HoraGrande refHora={ref('hora')} valor={v.hora} onChange={(h) => editar({ hora: h })} sugestoes={horasDoDia(itens)} />
                <Campo rotulo="Data" className="if-data leg-v"><input type="date" tabIndex={-1} ref={ref('data')} value={v.data ?? ''} onChange={set('data')} /></Campo>
                <Campo rotulo="Produto" className="if-cod leg-v"><input ref={ref('codigo')} value={v.produto_codigo ?? ''} onChange={set('produto_codigo')} placeholder="999.999 = mercadoria"
                  onBlur={(e) => resolverCodigo(e.target.value)} onDoubleClick={() => setModal({ tipo: 'busca', alvo: 'prod' })} title="Duplo clique pesquisa o produto" /></Campo>
              </div>
              <Campo rotulo="Descrição original do produto" className="if-orig leg-a"><input readOnly tabIndex={-1} value={v.produto_descricao_original ?? ''} /></Campo>
              <Campo rotulo="Descrição da comanda / nota fiscal" className="leg-a"><input ref={ref('nf')} value={v.produto_descricao ?? ''} onChange={set('produto_descricao')}
                onKeyDown={(e) => { if (e.key === 'Enter' && mercadoria) transportaMercadoria(e.currentTarget.value); }}
                onBlur={(e) => { if (mercadoria && !String(v.produto_descricao_expedicao ?? '').trim()) transportaMercadoria(e.currentTarget.value); }} /></Campo>
              <Campo rotulo="Descrição para expedição" className="if-destaque leg-v"><input value={v.produto_descricao_expedicao ?? ''} onChange={set('produto_descricao_expedicao')} /></Campo>
              <div className="if-nums">
                <Campo rotulo="Qtde fixa" className="leg-a"><Num className="if-n" casas={[1, 3]} disabled title="A quantidade fixa vem da Programação fixa e não pode ser alterada na diária; use Extra" value={v.qtde_original} onChange={() => {}} /></Campo>
                <Campo rotulo="Extra" className="if-destaque leg-v"><Num className="if-n centro" inputRef={ref('extra')} casas={[0, 3]} value={v.qtde_alterada} onChange={(n) => editar({ qtde_alterada: n })} /></Campo>
                <Campo rotulo="Preço" className="leg-a"><Num className="if-n" casas={[2, 3]} value={v.produto_preco} onChange={(n) => editar({ produto_preco: n })} /></Campo>
                <Campo rotulo="Cada" className="leg-a"><Num className="if-n centro" inputRef={ref('cada')} casas={[0, 3]} value={v.produto_preco_cada} onChange={(n) => editar({ produto_preco_cada: n })} /></Campo>
                <Campo rotulo="Valor total" className="if-total leg-a"><Num className="if-n" readOnly tabIndex={-1} casas={[2, 2]} value={v.preco_total} onChange={() => {}} /></Campo>
              </div>
            </fieldset>
            <div className="dp-b">
              <fieldset className="if-pn"><legend>Anotações p/ faturamento</legend><textarea value={v.obs ?? ''} onChange={set('obs')} /></fieldset>
              <fieldset className="if-pn"><legend>Informe p/ produção</legend><textarea data-ultimo value={v.obs_producao ?? ''} onChange={set('obs_producao')} /></fieldset>
            </div>
            {!mercadoria && (
              <fieldset className="if-pn dp-c"><legend>Produção</legend>
                <div className="if-pills">
                  {[['cortado', 'Cortado'], ['margarina', 'C/ margarina'], ['coco', 'Cobertura côco'], ['acucar', 'Cobertura açúcar'],
                    ['plastico', 'Embalado individual (plástico)'], ['papel', 'Embalado individual (papel)'], ['pacote', 'Em pacote plástico']].map(([k, r]) => (
                      <Pilula key={k} marcado={bool(v[`extra_${k}`])} onChange={marcaExtra(k)}>{r}</Pilula>
                  ))}
                </div>
                <div className="if-prodsel">
                  <Campo rotulo="Produção data" className="leg-a"><input type="date" value={String(v.producao_data ?? '').slice(0, 10)} onChange={set('producao_data')} /></Campo>
                  <Campo rotulo="Turno"><select value={v.producao_turno ?? ''} onChange={set('producao_turno')}><option value="" />{[1, 2, 3].map((n) => <option key={n} value={n}>{n}º horário</option>)}</select></Campo>
                  <Campo rotulo="Embalagem da carga"><select value={v.acomodacao_carga ?? ''} onChange={set('acomodacao_carga')}>{ACOMODACOES.map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select></Campo>
                  <Campo rotulo="Preparação da carga"><select value={v.carga ?? ''} onChange={set('carga')}><option value="" />{[1, 2, 3].map((n) => <option key={n} value={n}>{n}ª carga</option>)}</select></Campo>
                  <Campo rotulo="Itinerário" className="leg-a"><select value={v.id_roteiro ?? 0} onChange={set('id_roteiro')}><option value={0} />{roteiroOpcoes}</select></Campo>
                </div>
              </fieldset>
            )}
            <TopoItem lateral novo={novo} sujo={editando} cliente={status?.cliente_nome ?? ''} contexto={status?.unidade_nome ?? ''} data={v.data ? `${diaDaSemana(v.data)}, ${brData(v.data)}` : ''} />
          </div>
          {avisoDup && <div className="aviso-dup" role="alert">{avisoDup}</div>}
        </div>
      )}

      {/* ---------- grade (GridPrd) ---------- */}
      <div className="rolagem diaria-grade" onContextMenu={(e) => { if (!item || somenteLeitura) return; e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}>
        <table className="grade">
          <thead>
            <tr><th className="ind" /><th className="c" title="Registro alterado">A</th><th className="c" title="Programação fixa">Fx</th>
              <th className="ord" onClick={() => ordenar('hora')} title="Ordenar por horário de entrega (clique de novo para inverter)">Entrega{seta('hora')}</th><th>Fixo + Extra = Total</th><th className="ord" onClick={() => ordenar('descricao')} title="Ordenar por descrição (clique de novo para inverter)">Descrição para expedição{seta('descricao')}</th>{!consulta && <th className="n" title="Preço / Cada = Valor total do item">Cobrança</th>}<th>Anotações</th>
              <th>Produção</th><th>Comandas</th><th className="c" />
            </tr>
          </thead>
          <tbody>
            {status && novo && ( // a linha amarela de "novo item" só aparece enquanto se inclui um item (F2)
              <tr className={`l-novo${novo ? ' sel edit' : ''}`} onClick={() => !editando && !somenteLeitura && status && incluir()} title="Clique para incluir um item (F2)">
                <td className="ind">*</td><td className="c"><input type="checkbox" readOnly disabled /></td><td className="c"><input type="checkbox" readOnly disabled /></td>
                <td className="num">{linhaNova.hora}</td>
                <td className="qtd">{novo && <><span>{fmtQtde(linhaNova.qtde_original)}</span> + <span>{fmtQtde(linhaNova.qtde_alterada)}</span> = <span>{fmtQtde((Number(linhaNova.qtde_original) || 0) + (Number(linhaNova.qtde_alterada) || 0))}</span></>}</td>
                <td>{linhaNova.produto_descricao_expedicao}</td>{!consulta && <td className="n">{novo ? cobranca(linhaNova) : ''}</td>}<td>{linhaNova.obs}</td><td /><td />
              </tr>
            )}
            {itens.map((i) => {
              const ed = draft && draft.id === i.id ? draft : i;
              return (
                <tr key={i.id} className={`clicavel ${classeLinha(i)}${i.id === selId ? ' sel' : ''}${(painel && i.id === selId) ? ' edit' : ''}`}
                  onClick={() => escolher(i.id)} onDoubleClick={alterar}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); escolher(i.id); if (!somenteLeitura) setMenu({ x: e.clientX, y: e.clientY }); }}>
                  <td className="ind">{(painel && i.id === selId) ? '✎' : i.id === selId ? '▶' : ''}</td>
                  <td className="c"><input type="checkbox" readOnly checked={!!Number(i.registro_alterado)} tabIndex={-1} /></td>
                  <td className="c"><input type="checkbox" readOnly checked={bool(i.programacao_fixa)} tabIndex={-1} /></td>
                  <td className="num">{hhmm(ed.hora)}</td>
                  <td className="qtd">
                    <span>{fmtQtde(ed.qtde_original)}</span> {Number(ed.qtde_alterada) < 0 ? '−' : '+'} <span>{fmtQtde(Math.abs(ed.qtde_alterada))}</span> = <span>{fmtQtde((Number(ed.qtde_original) || 0) + (Number(ed.qtde_alterada) || 0))}</span>
                  </td>
                  <td>{i.nfce_emitida && <span className="nfce-lock" title={`NFC-e ${i.nfce_emitida} já emitida: item travado`}>🔒 </span>}{ed.produto_descricao_expedicao}</td>
                  {!consulta && <td className="n">{cobranca(ed)}</td>}
                  <td>{ed.obs}</td>
                  <td className="num">{i.producao_esquema}</td>
                  <td className="num">{i.comandas}</td>
                  <td className="c dx-lixo">{!somenteLeitura && <button type="button" className="dx-del" title={i.nfce_emitida ? `🔒 NFC-e ${i.nfce_emitida} já emitida: item travado` : bool(i.programacao_fixa) ? 'Item fixo: oferece cancelar' : 'Excluir este lançamento'} aria-label="Excluir lançamento" disabled={editando || !!i.nfce_emitida} onClick={(e) => { e.stopPropagation(); escolher(i.id); excluir(i); }}>🗑</button>}</td>
                </tr>
              );
            })}
            {itens.length === 0 && !novo && <tr className="semlinha"><td colSpan={consulta ? 10 : 11} className="vazio">&lt; Não há ítens para entrega &gt;</td></tr>}
          </tbody>
        </table>
      </div>

      {/* ---------- barra "Cobrar como:" (pnlConverte) ---------- */}
      {v && mercadoria && (itens.length > 0 || novo) && (
        <div className="converte" onKeyDown={enterComoTab}>
          <span className="rot">Cobrar como:</span>
          <input className="cv-cod" ref={ref('conv')} value={v.conversao_produto_codigo ?? ''} onChange={set('conversao_produto_codigo')}
            onBlur={(e) => (e.target.value !== (item?.conversao_produto_codigo ?? '') || draft) && e.target.value !== '' && resolverCodigo(e.target.value, 'conv')}
            onDoubleClick={() => setModal({ tipo: 'busca', alvo: 'conv' })} />
          <input className="cv-desc" value={v.conversao_produto_descricao ?? ''} onChange={set('conversao_produto_descricao')} />
          <span className="rot">Qtde</span>
          <Num className="cv-n1" casas={[0, 3]} value={v.conversao_produto_qtde} onChange={(n) => editar({ conversao_produto_qtde: n })} />
          <span className="rot">Preço</span>
          <Num className="cv-n2" casas={[2, 3]} value={v.conversao_produto_preco} onChange={(n) => editar({ conversao_produto_preco: n })} />
          <span className="rot">Preço total</span>
          <Num className="cv-n3" casas={[2, 2]} value={v.conversao_produto_valor} onChange={(n) => editar({ conversao_produto_valor: n })} />
        </div>
      )}

      {/* ---------- menu do botão direito (OpcoesDiariaF) ---------- */}
      {menu && item && (
        <ul className="ctx" style={{ left: Math.min(menu.x, window.innerWidth - 290), top: Math.min(menu.y, window.innerHeight - 330) }} onClick={(e) => e.stopPropagation()}>
          {[
            ['Configurar produto a ser cobrado', () => { setPainel(true); if (!editando) setDraft(hidratar(item)); foca('conv'); }, mercadoria ? false : 'Só para mercadorias'],
            ['-'],
            ['Etiqueta adesiva do ítem (expedição)', etiquetaItem],
            ['Etiqueta adesiva de validade', etiquetaValidade],
            ['Imprimir na expedição', cupom],
            ['-'],
            [bool(item.cancelado) ? 'Desfazer cancelamento' : 'Cancelar ítem', alternarCancelamento],
            ['-'],
            ['Log de operações', verLogItem],
            ['Lay-out etiqueta adesiva', null, 'Designer do ReportBuilder: não migrado'],
            ...(ehFabrica() ? [] : [['-'],
            ['Ajustar preço do item\tAlt+F2', ajustaPreco],
            ['Ajustar preço de todos os itens do dia\tAlt+Shift+F2', ajustaTudo],
            ['Ajustar cobrança (comandas) do item', ajustaCobranca]]),
          ].map(([r, fn, off], n) => (r === '-' ? <li key={n} className="sep-h" /> : (
            <li key={r}><button disabled={!fn || !!off} title={off || ''} onClick={() => { setMenu(null); fn(); }}>{r.split('\t')[0]}{r.includes('\t') && <kbd>{r.split('\t')[1]}</kbd>}</button></li>
          )))}
        </ul>
      )}

      {modal?.tipo === 'log' && (
        <Modal titulo={modal.titulo} largo onFechar={() => setModal(null)}>
          <div className="rolagem curta">
            {modal.linhas.map((l) => (
              <article key={l.id} className="log"><h4>{String(l.data).slice(0, 10)} {l.hora} · {l.usuario ?? 'sem usuário'}{modal.dia ? ` · ${l.produto_descricao_expedicao ?? ''}` : ''}</h4><pre>{l.log}</pre></article>
            ))}
            {modal.linhas.length === 0 && <p className="vazio">Nenhum registro.</p>}
          </div>
        </Modal>
      )}
      {modal?.tipo === 'busca' && (
        <BuscaProduto cliente={status?.id_cliente} onFechar={() => setModal(null)}
          onEscolher={(codigo) => { const alvo = modal.alvo; setModal(null); if (alvo === 'prod') editar({ produto_codigo: codigo }); else editar({ conversao_produto_codigo: codigo }); Promise.resolve(resolverCodigo(codigo, alvo)).then((ok) => { if (ok && alvo === 'prod') { foca('nf'); setTimeout(() => foca('nf'), 120); } }); }} />
      )}
      {modal?.tipo === 'recados' && (
        <Modal titulo="Recados" onFechar={() => setModal(null)}>
          <p>A tela de recados (<code>u_recados</code>) não foi enviada, então este atalho será ligado quando ela for convertida.</p>
          <footer className="rodape-form"><button className="primario" onClick={() => setModal(null)}>OK</button></footer>
        </Modal>
      )}
    </section>
  );
}
