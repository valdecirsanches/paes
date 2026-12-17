import { CHAVE_NFE_BUSCA, CHAVE_NFE_FOCO, abrirNfeEmNovaAba } from '../lib/abrirNfe.js';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Modal } from '../components/ui.jsx';
// campos do tributo que a emissão lê, na ordem de uso, com rótulo curto: [campo, rótulo, dica]
const COMPACTOS = [['ncm', 'NCM', 'NCM (vale para o item e o produto)'], ['sit_trib', 'CST ICMS', 'Situação tributária do ICMS'], ['aliq_icms', 'Alíq. ICMS', 'Alíquota de ICMS %'], ['red_b_c_icms', 'Red. base (cálc.)', 'Redução da base do ICMS % usada no cálculo da base/valor do item'], ['red_aliq', 'Red. ICMS NF-e', 'Só vale se "Red. base (cálc.)" estiver vazia; com ela preenchida, a de cálculo é a enviada na NF-e (CST 20)'], ['cBenef', 'cBenef', 'Código de benefício fiscal'], ['cst_pis', 'CST PIS', ''], ['aliq_pis', 'Alíq. PIS', 'Alíquota de PIS %'], ['cst_cofins', 'CST COFINS', ''], ['aliq_cofins', 'Alíq. COFINS', 'Alíquota de COFINS %'], ['cst', 'CST IBS/CBS', ''], ['cClassTrib', 'cClassTrib', 'Classificação tributária IBS/CBS (6 dígitos)'], ['pIBS', 'pIBS %', ''], ['pCBS', 'pCBS %', '']];
import EnvioEmail from '../components/EnvioEmail.jsx';
import EnvioContador from '../components/EnvioContador.jsx';
import NcmCampo from '../components/NcmCampo.jsx';
import NfeFiscal, { EventosTabela, abrirArquivo } from '../components/NfeFiscal.jsx';
import { brData, hoje } from '../lib/rules.js';
import { useJanela } from '../components/janela.js';
import { audita } from '../lib/auditoria.js';
import { achaXmlNaPasta } from '../lib/achaXmlNaPasta.js';
import { imprimirPdfDireto, lerMapa, salvaXmlLegado, temDestino, trazXmlLegado } from '../lib/impressora.js';
import { CORPO_LINHAS, GRADE_COLS, GRADE_OPCIONAIS, colunasGrade, ITEM_COLS, REF_LINHAS, alternaPeriodo, corLinha, rotuloStatus, fmtBr, parseBr, temMarca, foiMarcado } from '../lib/nfeCampos.js';
import { Confirma, Toast, confirmar, copiaTexto, entrada, limpaMensagem, mensagem } from '../components/toast.jsx';

// Configurações do emitente (tb_nfe_config)
const CFG_TABS = [
  ['🏢 Empresa', [['razao', 'Razão social', 2], ['fantasia', 'Nome fantasia', 2], ['cnpj', 'CNPJ'], ['ie', 'Inscrição estadual'], ['im', 'Inscrição municipal'], ['cnae', 'CNAE'], ['endereco', 'Endereço', 3], ['endereco_numero', 'Nº'], ['endereco_complemento', 'Complemento', 2], ['bairro', 'Bairro', 2], ['cidade', 'Cidade'], ['cep', 'CEP'], ['uf', 'UF'], ['ddd', 'DDD'], ['fones', 'Fone'], ['faxddd', 'DDD (fax)'], ['fax', 'Fax'], ['site', 'Home page', 2], ['email', 'E-mail', 2]]],
  ['🧾 Tributação', [['nfe_crt', 'Regime tributário (CRT)', 2, ['', 'SIMPLES NACIONAL', 'SIMPLES EXCESSO RECEITA', 'REGIME NORMAL']], ['csosn', 'CSOSN'], ['cst_pis_cofins', 'CST PIS/COFINS'], ['aliquota_iss', '% ISS'], ['ws_ibpt', 'WebService para busca do IBPT', 3]]],
  ['📄 NF-e', [['nfe_numero', 'Última NF-e emitida', 1, 'num'], ['nfe_carta_correcao_seq', 'Última carta de correção', 1, 'num'], ['veiculo_placa', 'Veículo - placa'], ['veiculo_uf', 'UF da placa']]],
  ['✉ E-mail', [['email_servidor', 'Servidor SMTP', 2], ['email_porta', 'Porta'], ['email_codificacao', 'Codificação'], ['email_usuario', 'Usuário', 2], ['email_senha', 'Senha (em branco = manter)', 2, 'senha'], ['email_titulo', 'Título', 2], ['email_confirmacao', 'Confirmação de leitura (Replay)', 2], ['email_cc', 'CC', 2], ['email_cco', 'CCO', 2], ['nfe_email_contabilidade', 'E-mail da contabilidade', 2]]],
  ['🔐 Certificado', [['nfe_certificado_vencimento', 'Vencimento do certificado (o sistema avisa 30 dias antes)', 2, 'date']]],
];
const CFG_NFE = 2, CFG_CERT = 4; // posições das abas com blocos próprios (ambiente/API e certificados)

const LIMITE_LISTA = 1500; // igual ao servidor
const ALT_NOTA = 22; // px — altura fixa das linhas da grade de notas (rolagem virtual)
/** Ordena as linhas da grade por uma coluna (números, datas e marcas comparam pelo valor; texto, em pt-BR com números naturais). */
function ordenaLinhas(rows, ord, cols = colunasGrade(GRADE_OPCIONAIS.map((c) => c[0]))) {
  if (!ord || !rows) return rows;
  if (ord.k === 'id') return [...rows].sort((a, b) => (ord.dir === 'desc' ? b.id - a.id : a.id - b.id));
  const [k, , t] = cols.find((c) => c[0] === ord.k) ?? [];
  if (!k) return rows;
  const val = (r) => (t === 'm' ? Number(r[k]) || 0 : t === 'chk' ? (foiMarcado(r[k]) ? 1 : 0) : r[k] ?? '');
  const cmp = (a, b) => { const x = val(a); const y = val(b); return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pt-BR', { numeric: true, sensitivity: 'base' }); };
  const f = ord.dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => f * cmp(a, b) || a.id - b.id);
}
/** Texto de uma célula (o que aparece na grade) — base do filtro rápido por coluna. */
function textoCelula(r, [k, , t]) {
  if (k === 'nfe_impresso') return foiMarcado(r[k]) ? 'Impresso' : 'Não impresso';
  if (t === 'chk') return foiMarcado(r[k]) ? 'Sim' : 'Não';
  if (t === 'd') return r[k] ? brData(r[k]) : '(vazio)';
  if (t === 'm') return fmtBr(r[k], 2);
  return String(r[k] ?? '').trim() || '(vazio)';
}
function celulaGrade(r, [k, , t]) {
  if (k === 'nfe_impresso') return foiMarcado(r[k]) ? <span className="nf2-imp on" title="Já impresso">🖨️</span> : <span className="nf2-imp" title="Não impresso">—</span>;
  if (k === 'status_e') return rotuloStatus(r[k]);
  if (t === 'chk') return <input type="checkbox" checked={foiMarcado(r[k])} readOnly tabIndex={-1} />;
  if (t === 'd') return r[k] ? brData(r[k]) : '';
  if (t === 'm') return fmtBr(r[k], 2);
  return String(r[k] ?? '');
}
/** Linha da grade de notas: memoizada, para que digitar no formulário não redesenhe centenas de linhas. */
const LinhaItem = memo(function LinhaItem({ i, sel, onSel, editavel, onGravaOc }) {
  const [oc, setOc] = useState(String(i.ordem_compra ?? ''));
  useEffect(() => { setOc(String(i.ordem_compra ?? '')); }, [i.ordem_compra]);
  const grava = async (e) => {
    const tr = e.currentTarget.closest('tr');
    if (oc === String(i.ordem_compra ?? '')) { tr?.nextElementSibling?.querySelector('input.oc-edit')?.focus(); return; }
    if (await onGravaOc(i.id, oc.trim())) tr?.nextElementSibling?.querySelector('input.oc-edit')?.focus(); // Enter grava e passa para a próxima linha
  };
  return (
    <tr className={`clicavel${sel ? ' sel' : ''}`} onClick={() => onSel(i.id)}>
      <td className="ind">{sel ? '▶' : ''}</td>
      {ITEM_COLS.map(([k, , t]) => (k === 'ordem_compra' && editavel
        ? <td key={k}><input className="oc-edit" value={oc} maxLength={30} aria-label="Ord. Compra" title="Enter grava e vai para a próxima linha · Esc desfaz"
          onChange={(e) => setOc(e.target.value)} onFocus={() => onSel(i.id)} onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); grava(e); } else if (e.key === 'Escape') { setOc(String(i.ordem_compra ?? '')); } }} /></td>
        : <td key={k} className={t ? 'n' : ''}>{t === 'p' ? fmtBr(i[k], 2, 5) : t === 'q' ? fmtBr(i[k], 1, 3) : t === 'v' ? fmtBr(i[k], 5) : String(i[k] ?? '')}</td>))}
    </tr>
  );
});
const LinhaNota = memo(function LinhaNota({ cols, r, i, sel, marc, foco, onClick, onMarcar, onModal, onZap, onApagar, onEmail, onDanfe }) {
  return (
    <tr className={`clicavel${foco ? ' foco' : ''}`} style={corLinha(r.status_e, sel) ?? undefined} onClick={(e) => onClick(e, r, i)} onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}>
      <td className="ind">{foco ? '▶' : ''}</td>
      <td className="nf2-chk" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!marc} onClick={(e) => { if (e.shiftKey) { e.preventDefault(); onClick(e, r, i); } }} onChange={() => onMarcar(r, i)} aria-label={`Marcar NFe ${r.nfe_numero || r.id}`} title="Marcar para autorizar (qualquer nota, sem ordem). Shift+clique marca o lote até esta nota" /></td>
      <td className="nf2-ic"><button type="button" title="Dados do corpo da NFe" onClick={(e) => { e.stopPropagation(); onModal(r, i, 'corpo'); }}>📝</button><button type="button" title="Comandas ligadas a esta NFe" onClick={(e) => { e.stopPropagation(); onModal(r, i, 'comandas'); }}>🧾</button><button type="button" title="Eventos da NFe" onClick={(e) => { e.stopPropagation(); onModal(r, i, 'eventos'); }}>🗓</button><button type="button" title="Enviar esta NFe por WhatsApp (DANFE + XML) — traz o número do cliente" onClick={(e) => { e.stopPropagation(); onZap(r); }}>📲</button>{r.status_e === 'AUTORIZADA' && <button type="button" title={foiMarcado(r.nfe_impresso) ? 'Imprimir o DANFE novamente (já impresso)' : 'Imprimir o DANFE desta nota'} onClick={(e) => { e.stopPropagation(); onDanfe(r); }}>🖨</button>}{r.status_e && r.status_e !== 'PENDENTE' && <button type="button" title={r.status_e === 'AUTORIZADA' || r.status_e === 'DEVOLVIDO' ? 'Enviar esta NFe por e-mail ao cliente (XML + DANFE)' : `Enviar aviso desta NFe ${r.status_e.toLowerCase()} por e-mail`} onClick={(e) => { e.stopPropagation(); onEmail(r); }}>✉</button>}{!['AUTORIZADA', 'CANCELADA'].includes(r.status_e) && <button type="button" className="lx" title="Apagar esta NF (só notas não autorizadas)" onClick={(e) => { e.stopPropagation(); onApagar(r); }}>🗑</button>}</td>
      {cols.map((c) => <td key={c[0]} className={c[2] === 'm' ? 'n' : c[2] === 'chk' ? 'c' : ''}>{celulaGrade(r, c)}</td>)}
    </tr>
  );
});

/** Envio da NFe por WhatsApp: traz o número lembrado do cliente (ou o fone do cadastro, ou em branco) e lembra o digitado. */
function EnvioWhatsapp({ id, onFechar, onFim }) {
  const [info, setInfo] = useState(null);
  const [numero, setNumero] = useState('');
  const [xml, setXml] = useState(false); // XML vem desmarcado: por padrão só o texto e o DANFE em PDF
  const [env, setEnv] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => { api.get(`/nfe/${id}/whatsapp`).then((r) => { setInfo(r); setNumero(r.numero ? fmtFone(r.numero) : ''); }).catch((e) => setErro(e.message)); }, [id]);
  const enviar = async () => { setEnv(true); setErro(''); try { const r = await api.post(`/nfe/${id}/whatsapp`, { numero, enviarXml: xml }); onFim(`NFe enviada por WhatsApp para ${fmtFone(r.numero)}.`); } catch (e) { setErro(e.message); setEnv(false); } };
  return (
    <Modal titulo="📲 Enviar NFe por WhatsApp" onFechar={onFechar}>
      <div className="nfe-entrada" style={{ minWidth: 'min(420px, 86vw)' }}>
        {!info && !erro && <p>Carregando…</p>}
        {info && <>
          <p style={{ margin: 0 }}>NFe <b>{info.nota.numero}</b>{info.nota.cliente ? ` — ${info.nota.cliente}` : ''}</p>
          {!info.pode && <p style={{ color: '#a33', margin: 0 }}>Só NFe AUTORIZADA pode ser enviada.</p>}
          {!info.ativo && <p style={{ color: '#a33', margin: 0 }}>O WhatsApp está desativado (Outros ▸ Configuração WhatsApp).</p>}
          <label className="campo"><span>WhatsApp do cliente (DDD + número)</span><input value={numero} onChange={(e) => setNumero(fmtFone(e.target.value))} placeholder="(11) 91234-5678" inputMode="tel" autoFocus /></label>
          <small>{info.origem ? `Número vindo do ${info.origem}.` : 'Este cliente ainda não tem número: digite — ele fica lembrado para as próximas vezes.'}</small>
          <label><input type="checkbox" checked={xml} onChange={(e) => setXml(e.target.checked)} /> Enviar também o XML (o DANFE em PDF sempre vai)</label>
        </>}
        {erro && <p style={{ color: '#a33', margin: 0, whiteSpace: 'pre-wrap' }}>{erro}</p>}
        <div className="rodape-modal"><button type="button" className="bt" disabled={env || !info?.pode || !info?.ativo || numero.replace(/\D/g, '').length < 10} onClick={enviar}>{env ? 'Enviando…' : '📲 Enviar'}</button><button type="button" className="bt sec" onClick={onFechar}>Cancelar</button></div>
      </div>
    </Modal>
  );
}
const fmtFone = (v) => { const d = String(v ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11); return d.length <= 2 ? d : d.length <= 6 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : d.length <= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`; };

function Entrada({ titulo, campos, onOk, onFechar }) {
  const [v, setV] = useState(() => Object.fromEntries(campos.map((c) => [c.k, c.valor ?? ''])));
  const erro = campos.map((c) => (c.min && String(v[c.k]).trim().length < c.min ? `${c.rotulo}: mínimo de ${c.min} caracteres.` : null)).find(Boolean);
  return (
    <Modal titulo={titulo} onFechar={onFechar}>
      <div className="nfe-entrada">
        {campos.map((c) => (
          <label key={c.k} className="campo"><span>{c.rotulo}</span>
            {c.area ? <textarea rows={4} value={v[c.k]} maxLength={c.max} onChange={(e) => setV({ ...v, [c.k]: e.target.value })} />
              : <input type={c.tipo ?? 'text'} value={v[c.k]} maxLength={c.max} onChange={(e) => setV({ ...v, [c.k]: e.target.value })} />}
            {c.min ? <small>{String(v[c.k]).trim().length}/{c.max}</small> : null}
          </label>
        ))}
        <div className="rodape-modal">
          <button type="button" className="bt" disabled={Boolean(erro)} title={erro ?? ''} onClick={() => { onFechar(); onOk(v); }}>Ok</button>
          <button type="button" className="bt" onClick={onFechar}>Cancelar</button>
        </div>
      </div>
    </Modal>
  );
}


const at = (l, t, w, h) => ({ left: l, top: t, ...(w ? { width: w } : {}), ...(h ? { height: h } : {}) });

/** Campo genérico (texto/data/hora); `ro` = somente leitura */
function Campo({ rotulo, valor, onMudar, tipo, ro }) {
  const v = valor ?? '';
  return (
    <label className="nfe-campo"><span>{rotulo}</span>
      <input type={tipo === 'date' ? 'date' : 'text'} readOnly={ro} value={tipo === 'date' ? String(v).slice(0, 10) : v} onChange={(e) => onMudar?.(e.target.value)} />
    </label>
  );
}

/** cxDBCurrencyEdit: formatado quando fora de foco, texto livre (vírgula decimal) quando em edição. */
const ICONES_CORPO = { Identificação: '🧾', 'Dados do Destinatário': '👤', 'Valores/Pagamento': '💵', Tributos: '🏷️', 'Tributos Substituição': '🔁', 'Frete/Transportadora': '🚚', 'Informações fiscais': '📋', 'Dados complementares': '📝', 'Endereço de entrega': '📍', 'NF-e': '📑', Final: '✅' };
/** Quebra CORPO_LINHAS em seções (cada '#' abre uma; o início é "Identificação"). */
function agrupaCorpo() {
  const gs = [{ titulo: 'Identificação', campos: [] }];
  for (const l of CORPO_LINHAS) {
    if (l[0] === '#') { gs.push({ titulo: l[1], campos: [] }); continue; }
    const g = gs.at(-1);
    if (g.campos.some((c) => c[0] === l[0]) || (l[0] === 'entrega_complemento' && g.titulo === 'Dados do Destinatário')) continue; // o legado repetia campos no mesmo bloco
    g.campos.push(l);
  }
  return gs.filter((g) => g.campos.length).map((g, i) => ({ ...g, id: String(i), icone: ICONES_CORPO[g.titulo] ?? '▫️' }));
}
/** Colunas (de 12) que cada campo ocupa no cartão. */
function larguraCampo(k, r, t) {
  if (t === 'memo' || t === 'memo-ro' || /chave|extenso/i.test(r)) return 12;
  if (/^UF|IBGE|^DDD|^Número$|^Série$|^Modelo$|Placa|^Pessoa$|^Cep$|^ICMS$|Hora/i.test(r)) return 2;
  if (/Razão|Endereço|Descrição|^Nome|Justificativa|Arquivo|Informações|Condição/i.test(r)) return 8;
  return 4;
}
function Num({ valor, onMudar, ro, dec = 2, max, sufixo = '', className = '', style }) {
  const [txt, setTxt] = useState(null);
  const mostrado = txt ?? (valor === null || valor === undefined || valor === '' ? '' : fmtBr(valor, dec, max ?? dec) + sufixo);
  return (
    <input className={`num ${className}`} style={style} readOnly={ro} value={mostrado}
      onFocus={(e) => { if (!ro) { setTxt(valor === null || valor === undefined ? '' : String(valor).replace('.', ',')); setTimeout(() => e.target.select(), 0); } }}
      onChange={(e) => setTxt(e.target.value)}
      onBlur={() => { if (txt === null) return; const n = parseBr(txt); setTxt(null); if (!Number.isNaN(n) && String(n ?? '') !== String(valor ?? '')) onMudar?.(n); }} />
  );
}

/** Mini cxDBNavigator: [{k, ic, dica, on, off}] */
function Nav({ botoes, info }) {
  return (
    <div className="nfe-nav" role="toolbar">
      {botoes.map((b) => <button key={b.k} type="button" className={b.k === 'post' ? 'gr' : b.k === 'cancel' ? 'cc' : ''} title={b.dica} aria-label={b.dica} disabled={b.off} onClick={b.on}>{b.ic}{b.k === 'post' ? <span> Gravar</span> : b.k === 'cancel' ? <span> Cancelar</span> : null}</button>)}
      {info != null && <span className="info">{info}</span>}
    </div>
  );
}

const UFS = ['', 'RO', 'AC', 'AM', 'RR', 'PA', 'AP', 'TO', 'MA', 'PI', 'CE', 'RN', 'PB', 'PE', 'AL', 'SE', 'BA', 'MG', 'ES', 'RJ', 'SP', 'PR', 'SC', 'RS', 'MS', 'MT', 'GO', 'DF'];
const ST = [['AUTORIZADA', 'Autorizadas'], ['CANCELADA', 'Canceladas'], ['PENDENTE', 'Pendentes'], ['INUTILIZADA', 'Inutilizadas'], ['DEVOLVIDA', 'Devolvidas']];
const ST_INICIAL = { PENDENTE: true, AUTORIZADA: false, CANCELADA: false, INUTILIZADA: false, DEVOLVIDA: false };

/** Valor do Código de tributação para comparar com o do item: mostra "Tributo: x" e destaca quando difere. */
const igualTrib = (a, b) => { const na = Number(String(a ?? '').replace(',', '.')); const nb = Number(String(b ?? '').replace(',', '.')); return String(a ?? '').trim() !== '' && String(b ?? '').trim() !== '' && Number.isFinite(na) && Number.isFinite(nb) ? Math.abs(na - nb) < 0.005 : String(a ?? '').trim() === String(b ?? '').trim(); };
const ncmTrib8 = (v) => { const t = String(v ?? '').trim(); const d = (/^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/.test(t) ? t.replace(/\./g, '').slice(0, 8) : t.split('.')[0]).replace(/\D/g, ''); return d.length === 8 ? d : ''; };
function DoTributo({ atual, trib, valor, norm = (x) => x, liberado = false }) {
  if (!trib) return null;
  const t = norm(valor); const a = norm(atual);
  const dif = !igualTrib(a, t);
  return <small className={`fi-trib${dif ? ' dif' : ''}`} title={liberado ? 'NCM no Código de tributação. O NCM digitado no item é o que vale; digite o mesmo do tributo para voltar ao dele.' : 'Valor no Código de tributação (é ele que vale)'}>{dif ? (liberado ? '✎ digitado · ' : '⚠ ') : '✓ '}Tributo: {String(t ?? '') === '' ? '—' : String(t)}</small>;
}

export default function NFe({ onFechar }) {
  const [f, setF] = useState(() => {
    let busca = ''; try { busca = sessionStorage.getItem(CHAVE_NFE_BUSCA) || ''; sessionStorage.removeItem(CHAVE_NFE_BUSCA); } catch { /* sem storage */ } // aba aberta por "Abrir nota": já pesquisa pelo número
    return { periodo: true, campo: 'emissao', d1: hoje(), d2: hoje(), cli: false, cliente: '', st: ST_INICIAL, nfe1: busca, nfe2: '', ref: '' };
  });
  const [clientes, setClientes] = useState([]);
  const [extras, setExtras] = useState(() => { try { return JSON.parse(localStorage.getItem('nfe_colunas_extras') || '[]'); } catch { return []; } }); // colunas opcionais da grade escolhidas pelo usuário
  const [menuCols, setMenuCols] = useState(null); // { x, y } do menu de colunas (posição fixa, fora da rolagem)
  const cols = useMemo(() => colunasGrade(extras), [extras]);
  const alternaCol = (k) => setExtras((e) => { const n = e.includes(k) ? e.filter((x) => x !== k) : [...e, k]; try { localStorage.setItem('nfe_colunas_extras', JSON.stringify(n)); } catch { /* sem armazenamento */ } return n; });
  const [linhasAll, setLinhas] = useState(null); // versão leve (colunas da grade), todas as notas do filtro do servidor
  const [filtrosCol, setFiltrosCol] = useState({}); // filtro rápido por coluna (estilo Delphi): { coluna: Set de textos permitidos }
  const [menuFiltro, setMenuFiltro] = useState(null); // { k, x, y, busca }
  const linhas = useMemo(() => {
    if (!linhasAll) return linhasAll;
    const ativos = cols.filter(([k]) => filtrosCol[k]);
    return ativos.length ? linhasAll.filter((r) => ativos.every((c) => filtrosCol[c[0]].has(textoCelula(r, c)))) : linhasAll;
  }, [linhasAll, filtrosCol, cols]);
  const [ordem, setOrdem] = useState({ k: 'nfe_numero', dir: 'asc' }); // { k, dir } da coluna clicada no cabeçalho; null = ordem do banco
  const ordemRef = useRef({ k: 'nfe_numero', dir: 'asc' }); // ao abrir, a grade vem por nº da NFe
  const ordenaPor = (k) => { const n = ordemRef.current?.k === k ? (ordemRef.current.dir === 'asc' ? { k, dir: 'desc' } : null) : { k, dir: 'asc' }; ordemRef.current = n; setOrdem(n); setLinhas((ls) => (n ? ordenaLinhas(ls, n) : ordenaLinhas(ls, { k: 'id', dir: 'asc' }))); };
  const [completa, setCompleta] = useState(null); // nota em foco, completa (GET /nfe/:id)
  const [foco, setFoco] = useState(null);
  const focoRef = useRef(null);
  const recarregaDetalhe = useRef(null); // preenchido adiante (usa o cache de detalhes)
  const [marcados, setMarcados] = useState(new Set());
  const [itens, setItens] = useState([]);
  const [itemSel, setItemSel] = useState(null);
  const [itemTab, setItemTab] = useState('produto');
  const [audit, setAudit] = useState(null); // conferência dos últimos XMLs × código de tributação (somente leitura)
  const conferirTributos = async () => {
    setAudit({ carregando: true });
    try { setAudit(await api.get('/nfe/auditoria-tributos?n=60')); } catch (e) { setAudit(null); notificar('erro', e.message); }
  };
  const txt1 = (x) => String(x ?? '').trim();
  const [trib, setTrib] = useState(null);
  const [tribDraft, setTribDraft] = useState({});
  const [eventos, setEventos] = useState([]);
  const [dups, setDups] = useState([]);
  const [dupIdx, setDupIdx] = useState(0);
  const [dupDraft, setDupDraft] = useState({});
  const [refs, setRefs] = useState([]);
  const [arqDraft, setArqDraft] = useState({}); // caminhos do XML/PDF em edição (valem em qualquer situação da nota)
  const [origem, setOrigem] = useState(null); // NF-e original aberta para consulta (somente leitura)
  const [analise, setAnalise] = useState(null); // conferência da(s) NF-e referenciada(s) (devolução)
  const [refIdx, setRefIdx] = useState(0);
  const [refDraft, setRefDraft] = useState({});
  const [comandas, setComandas] = useState([]);
  const [comandaSel, setComandaSel] = useState(null);
  const [comandaItens, setComandaItens] = useState([]);
  const [cfg, setCfg] = useState(null);
  const simplesNota = /simples/i.test(String(cfg?.nfe_crt ?? ''));
  const [cfgDraft, setCfgDraft] = useState({});
  const [draft, setDraft] = useState({});
  const [itemDraft, setItemDraft] = useState({});
  const [aba, setAba] = useState('nfe'); // nfe | cfg | resp
  const [subNfe, setSubNfe] = useState('nfe'); // nfe | comanda | rf
  const [sub, setSub] = useState('itens'); // itens | corpo | ref (seção do corpo)
  const [modalNota, setModalNota] = useState(null); // 'corpo' | 'eventos' (modais abertos pelos ícones da linha)
  const gruposCorpo = useMemo(agrupaCorpo, []);
  const [cfgTab, setCfgTab] = useState(0);
  const [log, setLog] = useState([]);
  const [logAberto, setLogAberto] = useState(false);
  const [maisAberto, setMaisAberto] = useState(false);
  const [resposta, setResposta] = useState('');
  const [impDireta, setImpDireta] = useState(true);
  const [emailEnvio, setEmailEnvio] = useState(null);
  const [contadorEnvio, setContadorEnvio] = useState(null);
  const [, setProgresso] = useState(4);
  const [lote, setLote] = useState(null); // andamento da autorização em lote: { feitas, total, numero, restante, fim }
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [dialogo, setDialogo] = useState(null);
  const [confirma, setConfirma] = useState(null);
  const [altGrade, setAltGrade] = useState(255);
  const [cert, setCert] = useState(null);
  const [certSenha, setCertSenha] = useState('');
  const [certArq, setCertArq] = useState(null); // { nome, base64 }
  const [a3Arq, setA3Arq] = useState(null);
  const [a3Desc, setA3Desc] = useState('');
  const [a3Agente, setA3Agente] = useState('');
  const [a3Id, setA3Id] = useState('');
  const [a3Token, setA3Token] = useState(null); // mostrado uma única vez
  const ancora = useRef(null);

  focoRef.current = foco;
  const nota = useMemo(() => {
    const leve = (linhas ?? []).find((r) => r.id === foco) ?? null;
    return leve && completa?.id === leve.id ? { ...leve, ...completa } : leve;
  }, [linhas, foco, completa]);
  useEffect(() => { setArqDraft({}); }, [nota?.id]);
  const v = { ...(nota ?? {}), ...draft };
  const pendente = nota?.status_e === 'PENDENTE';
  const sujo = Object.keys(draft).length > 0;
  const notificar = useCallback((tipo, m) => setAviso({ tipo, m }), []);
  useEffect(() => { if (!aviso) return undefined; const t = setTimeout(() => setAviso(null), 6000); return () => clearTimeout(t); }, [aviso]);

  const carregarCfg = useCallback(() => api.get('/nfe/config').then((c) => { setCfg(c); setCfgDraft({}); }).catch((e) => notificar('erro', e.message)), [notificar]);
  // notas que ficaram pela metade na geração (sem status: não aparecem na grade). O sistema as limpa sozinho depois de 15 min; aqui dá para ver e apagar na hora
  const [incompletas, setIncompletas] = useState([]);
  const verIncompletas = useCallback(() => api.get('/nfe/incompletas').then(setIncompletas).catch(() => setIncompletas([])), []);
  useEffect(() => { verIncompletas(); const t = setInterval(verIncompletas, 60000); window.addEventListener('nfe-alterada', verIncompletas); return () => { clearInterval(t); window.removeEventListener('nfe-alterada', verIncompletas); }; }, [verIncompletas]);
  useEffect(() => { carregarCfg(); api.get('/nfe/clientes').then(setClientes).catch(() => {}); }, [carregarCfg]);

  // bFiltroClick
  const seqFiltro = useRef(0);
  const focarRef = useRef(null);
  const filtrar = useCallback(async (manter, fixa) => {
    const q = new URLSearchParams();
    const fx = fixa ?? (manter ? focoRef.current : null);
    if (fx) q.set('fixa', fx);
    q.set('status', Object.entries(f.st).filter(([, on]) => on).map(([k]) => k).join(','));
    if (Number(f.nfe1) > 0) { q.set('nfe1', f.nfe1); if (f.nfe2) q.set('nfe2', f.nfe2); } else {
      if (f.periodo) { q.set('inicio', f.d1); q.set('fim', f.d2); q.set('campo', f.campo); }
      if (f.cli && f.cliente) q.set('cliente', f.cliente);
      if (f.ref) q.set('ref', f.ref);
    }
    const minha = ++seqFiltro.current;
    setOcupado(true);
    try {
      const rows = await api.get(`/nfe?${q}`);
      if (minha !== seqFiltro.current) return; // resposta velha: o filtro já mudou
      recarregaDetalhe.current?.(manter || fixa ? (fixa ?? focoRef.current) : null);
      setLinhas(ordenaLinhas(rows, ordemRef.current)); setMarcados(new Set()); setDraft({}); setSubNfe('nfe');
      const alvo = focarRef.current && rows.some((r) => r.id === focarRef.current) ? focarRef.current : null;
      if (alvo) focarRef.current = null;
      setFoco((a) => (alvo ? alvo : fixa && rows.some((r) => r.id === fixa) ? fixa : manter && rows.some((r) => r.id === a) ? a : rows.at(-1)?.id ?? null));
    } catch (e) { if (minha === seqFiltro.current) notificar('erro', e.message); } finally { if (minha === seqFiltro.current) setOcupado(false); }
  }, [f, notificar]);
  // O filtro vale a cada alteração (sem botão Filtrar); espera 350 ms de pausa na digitação para não consultar a cada tecla.
  useEffect(() => { const t = setTimeout(() => filtrar(false), 350); return () => clearTimeout(t); }, [filtrar]);
  // outra tela (Faturamento, Comandas) gerou/alterou notas: recarrega a lista mantendo a nota em foco — sem descartar edição em andamento
  // Faturamento/Comandas pedem para abrir a nota recém-gerada: mostra pendentes sem outros filtros e deixa a nota em foco
  useEffect(() => {
    const focar = (id) => { if (!id) return; focarRef.current = id; setF((x) => ({ ...x, periodo: false, cli: false, cliente: '', nfe1: '', nfe2: '', ref: '', st: { ...ST_INICIAL } })); setTimeout(() => recarga.current.filtrar(false, id), 400); };
    let pend = null; try { pend = Number(sessionStorage.getItem(CHAVE_NFE_FOCO)) || null; sessionStorage.removeItem(CHAVE_NFE_FOCO); } catch { /* sem storage */ }
    if (pend) focar(pend);
    const ev = (e) => { try { sessionStorage.removeItem(CHAVE_NFE_FOCO); } catch { /* ok */ } focar(e.detail?.id); };
    window.addEventListener('nfe-focar', ev);
    return () => window.removeEventListener('nfe-focar', ev);
  }, []);
  const recarga = useRef({});
  recarga.current = { filtrar, sujo: Object.keys(draft).length > 0 };
  useEffect(() => {
    let t;
    const aoAlterar = (ev) => { if (!/^\/(faturamento|comandas)/.test(ev.detail?.path ?? '')) return; /* as alterações feitas aqui mesmo já se atualizam */ clearTimeout(t); t = setTimeout(() => { if (!recarga.current.sujo) recarga.current.filtrar(true); }, 400); };
    window.addEventListener('nfe-alterada', aoAlterar);
    return () => { window.removeEventListener('nfe-alterada', aoAlterar); clearTimeout(t); };
  }, []);

  // Cada recarga individual (após gravar um item, uma duplicata…) continua existindo; a troca de nota usa UMA chamada só (/detalhe).
  const carregarItens = useCallback((idNota, manterSel) => api.get(`/nfe/${idNota}/itens`).then((i) => { setItens(i); setItemSel((a) => (manterSel && i.some((x) => x.id === a) ? a : i[0]?.id ?? null)); }), []);
  const carregarDups = useCallback((idNota) => api.get(`/nfe/${idNota}/duplicatas`).then((d) => { setDups(d); setDupIdx((i) => Math.min(i, Math.max(0, d.length - 1))); setDupDraft({}); }), []);
  const carregarRefs = useCallback((idNota) => api.get(`/nfe/${idNota}/referencias`).then((r) => { setRefs(r); setRefIdx((i) => Math.min(i, Math.max(0, r.length - 1))); setRefDraft({}); }), []);

  // cache por nota (some quando qualquer coisa de NFe/faturamento muda): voltar a uma nota já vista é instantâneo
  const cacheDet = useRef(new Map());
  const preCarregado = useRef({ trib: null, comanda: null }); // o /detalhe já trouxe o tributo e os itens da 1ª comanda
  useEffect(() => { const limpa = () => cacheDet.current.clear(); window.addEventListener('nfe-alterada', limpa); return () => window.removeEventListener('nfe-alterada', limpa); }, []);
  const buscaDetalhe = useCallback(async (id) => {
    const c = cacheDet.current.get(id);
    if (c && Date.now() - c.t < 60000) return c.d;
    const d = await api.get(`/nfe/${id}/detalhe`);
    cacheDet.current.set(id, { t: Date.now(), d });
    if (cacheDet.current.size > 60) cacheDet.current.delete(cacheDet.current.keys().next().value);
    return d;
  }, []);
  const aplicaDetalhe = useCallback((d) => { // tudo de uma vez: um único redesenho
    preCarregado.current = { trib: d.itens[0]?.id_tributo ?? null, comanda: d.comandas[0]?.id ?? null };
    setCompleta(d.nota); setItens(d.itens); setItemSel(d.itens[0]?.id ?? null); setEventos(d.eventos);
    setDups(d.duplicatas); setDupIdx(0); setRefs(d.referencias); setRefIdx(0);
    setComandas(d.comandas); setComandaSel(d.comandas[0]?.id ?? null); setComandaItens(d.comandas_itens); setTrib(d.tributo);
  }, []);

  // depois de autorizar/consultar/reenviar a nota mudou no banco (xml, pdf, chave, protocolo): descarta o cache e relê a nota em foco
  recarregaDetalhe.current = (id) => {
    cacheDet.current.clear();
    if (id) buscaDetalhe(id).then((d) => { if (focoRef.current === id || !focoRef.current) aplicaDetalhe(d); }).catch(() => {});
  };

  // tbnfeAfterScroll: detalhes da nota em foco
  useEffect(() => {
    setDraft({}); setItemDraft({}); setDupDraft({}); setRefDraft({});
    if (!foco) { setItens([]); setEventos([]); setDups([]); setComandas([]); setRefs([]); setItemSel(null); setCompleta(null); return undefined; }
    let cancelado = false; // navegação rápida: espera 120 ms e ignora respostas de notas que já saíram do foco
    const cache = cacheDet.current.get(foco);
    const t = setTimeout(() => {
      buscaDetalhe(foco).then((d) => { if (!cancelado) aplicaDetalhe(d); }).catch((e) => { if (!cancelado) notificar('erro', e.message); });
    }, cache ? 0 : 120);
    return () => { cancelado = true; clearTimeout(t); };
  }, [foco, notificar, buscaDetalhe, aplicaDetalhe]);
  // adianta a nota vizinha (setas/PgDn): quando o usuário chegar nela, já está no cache
  useEffect(() => {
    const i = (linhasRef.current ?? []).findIndex((r) => r.id === foco); if (i < 0 || !foco) return undefined;
    const t = setTimeout(() => { for (const k of [i + 1, i - 1]) { const r = linhasRef.current[k]; if (r && !cacheDet.current.has(r.id)) buscaDetalhe(r.id).catch(() => {}); } }, 600);
    return () => clearTimeout(t);
  }, [foco, buscaDetalhe]);

  // tbnfiAfterScroll: tributo (tb_tributos) do item em foco — aba IBSCBS
  const item = itens.find((i) => i.id === itemSel);
  useEffect(() => {
    setItemDraft({}); setTribDraft({});
    if (!item?.id_tributo) { setTrib(null); return; }
    if (preCarregado.current.trib === item.id_tributo) { preCarregado.current.trib = null; return; } // veio no /detalhe
    api.get(`/nfe/tributos/${item.id_tributo}`).then(setTrib).catch(() => setTrib(null));
  }, [itemSel, item?.id_tributo]); // eslint-disable-line react-hooks/exhaustive-deps

  // pgnfeChange: itens da comanda em foco
  useEffect(() => {
    if (!comandaSel) { setComandaItens([]); return; }
    if (preCarregado.current.comanda === comandaSel) { preCarregado.current.comanda = null; return; } // veio no /detalhe
    api.get(`/nfe/comandas/${comandaSel}/itens`).then(setComandaItens).catch(() => setComandaItens([]));
  }, [comandaSel]);

  const linhasRef = useRef(linhas); linhasRef.current = linhas;
  useEffect(() => { if (linhas && foco && !linhas.some((r) => r.id === foco)) setFoco(null); }, [linhas]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const ids = new Set((linhas ?? []).map((r) => r.id)); setMarcados((m) => { const n = new Set([...m].filter((x) => ids.has(x))); return n.size === m.size ? m : n; }); }, [linhas]); // filtro por coluna: o que ficou escondido deixa de estar marcado
  const clicar = useCallback((e, r, i) => {
    if (e.shiftKey && ancora.current == null) { const k = linhasRef.current.findIndex((x) => x.id === focoRef.current); if (k >= 0) ancora.current = k; } // sem âncora: começa na nota em foco
    setFoco(r.id);
    setMarcados((s) => {
      if (e.shiftKey && ancora.current != null) { const [a, b] = [Math.min(ancora.current, i), Math.max(ancora.current, i)]; return new Set(linhasRef.current.slice(a, b + 1).map((x) => x.id)); }
      ancora.current = i;
      if (e.ctrlKey || e.metaKey) { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; }
      return new Set([r.id]);
    });
  }, []);
  const marcar = useCallback((r, i) => { ancora.current = i; setMarcados((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; }); }, []);
  const abreModal = useCallback((r, i, qual) => { setFoco(r.id); setMarcados(new Set([r.id])); ancora.current = i; if (qual === 'comandas') setSubNfe('comanda'); else setModalNota(qual); }, []);
  const todosMarcados = (linhas?.length ?? 0) > 0 && marcados.size === linhas.length;
  const marcarTodas = () => setMarcados(todosMarcados ? new Set(foco ? [foco] : []) : new Set(linhas.map((r) => r.id)));
  const irPara = (i) => { const r = linhas?.[i]; if (r) { setFoco(r.id); setMarcados(new Set([r.id])); ancora.current = i; } };
  // só vale o que está na lista: um foco antigo (nota que saiu da lista ao mudar o filtro) não pode ser enviado/autorizado sem a pessoa ver
  const idsVisiveis = useMemo(() => new Set((linhas ?? []).map((r) => r.id)), [linhas]);
  const alvo = marcados.size ? marcados : new Set(foco && idsVisiveis.has(foco) ? [foco] : []);
  // Autorizar só vale para PENDENTE; Danfe só para AUTORIZADA (ou CANCELADA, no caso de uma nota). Com notas marcadas, vale se ao menos uma serve.
  const statusDe = (id) => (id === foco && nota ? nota.status_e : (linhas ?? []).find((r) => r.id === id)?.status_e);
  const nPendentes = [...alvo].filter((id) => statusDe(id) === 'PENDENTE').length;
  const nComDanfe = [...alvo].filter((id) => ['AUTORIZADA', ...(marcados.size ? [] : ['CANCELADA'])].includes(statusDe(id))).length;
  const posFoco = (linhas ?? []).findIndex((r) => r.id === foco);
  const jn = useJanela((linhas ?? []).length, ALT_NOTA); // só as linhas visíveis existem no DOM
  useEffect(() => { // navegação por botões/teclado: mantém a nota em foco à vista (a linha pode nem existir no DOM)
    const el = jn.ref.current; if (!el || posFoco < 0) return;
    const topo = posFoco * ALT_NOTA; const base = topo + ALT_NOTA + 48; // 48 = cabeçalho + rodapé fixos
    if (topo < el.scrollTop) el.scrollTop = topo; else if (base > el.scrollTop + el.clientHeight) el.scrollTop = base - el.clientHeight;
  }, [posFoco, aba]); // eslint-disable-line react-hooks/exhaustive-deps -- aba: ao voltar à grade, a nota em foco volta à vista

  const acao = async (fn) => { setOcupado(true); try { await fn(); } catch (e) { notificar('erro', e.message); setLog([e.message]); } finally { setOcupado(false); } };

  /** XML no padrão do sistema antigo, gravado nesta máquina (N:/EDSMonitorPLUS/Arqs/…) pelo agente. Falhas vão para o Log. */
  const gravaNoN = async (ids, avisar = false) => {
    let ok = 0;
    for (const id of ids) {
      try { const c = await salvaXmlLegado(id, api); audita('XML gravado no N:', { entidade: 'nfe', idRegistro: id, tela: 'NFe', detalhes: { caminho: c } }); ok += 1; } catch (e) { audita('XML não gravado no N:', { entidade: 'nfe', idRegistro: id, ok: false, erro: e.message, tela: 'NFe' }); registraLog(`XML da nota ${id} não gravado no N: — ${e.message}`); }
    }
    if (avisar) notificar(ok === ids.length ? 'ok' : 'aviso', `XML gravado no N: (${ok} de ${ids.length}).${ok < ids.length ? ' Veja o Log.' : ''}`);
  };
  /** Corrige XML gravado em pasta com dia (11112026) → pasta do mês (202611): simula, mostra o resultado e só então move. */
  const migrarPastas = () => acao(async () => {
    const sim = await api.post('/nfe/migrar-pastas-xml?simular=1', {});
    const resumo = `${sim.aMover} para mover, ${sim.soBanco} só acertar no banco, ${sim.invisiveis} fora deste servidor (ficam como estão).`;
    if (!sim.aMover && !sim.soBanco) { notificar('ok', `Nada a corrigir neste servidor. ${resumo}`); return; }
    setConfirma({ texto: `Pastas de XML por dia → por mês (ex.: 11112026 → 202611): ${resumo} Executar agora?`, ok: () => acao(async () => {
      const r = await api.post('/nfe/migrar-pastas-xml', {});
      registraLog(`Pastas de XML: ${r.movidos} movidos, ${r.soBanco} acertados no banco, ${r.invisiveis} fora do servidor${r.erros?.length ? `; erros: ${r.erros.join(' | ')}` : ''}.`);
      notificar(r.erros?.length ? 'aviso' : 'ok', `Pastas de XML corrigidas: ${r.movidos} movidos, ${r.soBanco} só no banco.${r.erros?.length ? ` ${r.erros.length} erro(s): veja o Log.` : ''}`);
    }) });
  });
  /** Ajustar NFe: busca na API (status, chave, protocolo, XML, DANFE), atualiza a nota e grava o XML no N: (sistema antigo) por esta máquina. */
  const ajustarNfe = async () => {
    const ids = [...alvo].filter((id) => ['AUTORIZADA', 'CANCELADA', 'PENDENTE'].includes(statusDe(id)));
    if (!ids.length) { notificar('aviso', 'Selecione a NFe a ajustar.'); return; }
    mensagem('info', `Ajustando ${ids.length} NFe (busca na API e gravação no N:)…`, { timeOut: 120000, extendedTimeOut: 0, id: 'nfe-ajusta' });
    let ok = 0; const gravar = [];
    for (const id of ids) {
      try { const r = await api.post(`/nfe/${id}/ajustar`, {}); registraLog(`NFe ${r.numero || id}: ajustada pela API (${r.status}).`); if (['AUTORIZADA', 'CANCELADA'].includes(r.status)) gravar.push(r.id ?? id); ok += 1; }
      catch (e) { registraLog(`NFe ${lin0(id)}: não ajustada — ${e.message}`); }
    }
    let gravadas = 0;
    for (const id of gravar) { try { await salvaXmlLegado(id, api); gravadas += 1; } catch (e) { registraLog(`NFe ${lin0(id)}: XML não gravado no N: — ${e.message}`); } }
    limpaMensagem('nfe-ajusta');
    notificar(ok === ids.length && gravadas === gravar.length ? 'ok' : 'aviso', `Ajuste: ${ok} de ${ids.length} nota(s) atualizadas pela API; XML gravado no N: em ${gravadas}.${ok < ids.length || gravadas < gravar.length ? ' Veja o Log.' : ''}`);
    cacheDet.current.clear(); await filtrar(true);
  };
  const lin0 = (id) => (linhas ?? []).find((r) => r.id === id)?.nfe_numero || id;
  // ----- ações da barra
  const ambienteAtual = Number(cfg?.nfe_configuracoes_webservice_ambiente) === 1 ? 1 : 2;
  const autorizar = async () => {
    const ids = [...alvo].filter((id) => ['PENDENTE', 'REJEITADA'].includes(statusDe(id)));
    if (ids.length === 0) { notificar('erro', 'Selecione uma NFe PENDENTE.'); return; }
    const dataOutra = ids.map((id) => (linhas ?? []).find((r) => r.id === id)).filter((r) => r?.data_emissao && String(r.data_emissao).slice(0, 10) < hoje());
    if (dataOutra.length && !(await confirmar(`A data de emissão de ${dataOutra.length === 1 ? 'esta nota é' : 'estas notas é'} ANTERIOR a hoje:\n${dataOutra.map((r) => `NF ${r.nfe_numero || r.id}: ${brData(r.data_emissao)}`).join('\n')}\n\nA NF-e será emitida com essa data. Continuar?`))) return;
    if (ambienteAtual === 1 && !(await confirmar(`⚠ AMBIENTE DE PRODUÇÃO\n\n${ids.length} nota(s) serão autorizadas na SEFAZ com VALOR FISCAL REAL.\n\nDeseja continuar?`))) return;
    return acao(async () => {
      setLog([]); setSubNfe('nfe'); setProgresso(4);
      try {
        // uma nota por requisição: a barra e o aviso mostram "N de M" (e a falha interrompe o lote, como antes no servidor)
        const r = { resultados: [] }; const t0 = Date.now(); const total = ids.length;
        for (const [i, id] of ids.entries()) {
          setProgresso(Math.max(4, Math.round((i / total) * 100)));
          if (total > 1) setLote({ feitas: i, total, numero: lin0(id), restante: i ? Math.round(((Date.now() - t0) / i) * (total - i) / 1000) : null, fim: false });
          if (total > 1) mensagem('info', `Autorizando NFe ${lin0(id)} — ${i + 1} de ${total}${i ? ` · ${Math.round(((Date.now() - t0) / i) * (total - i) / 1000)}s restantes` : ''}`, { timeOut: 0, extendedTimeOut: 0, id: 'nfe-autoriza' });
          let x;
          try { x = (await api.post('/nfe/autorizar', { ids: [id] })).resultados[0]; } catch (e) { x = { id, ok: false, log: [e.message] }; }
          r.resultados.push(x);
          setLog(r.resultados.flatMap((y) => [`— Nota ${lin0(y.id)}`, ...y.log]));
          if (!x.ok && total > 1) break; // uma falha interrompe o lote
        }
        limpaMensagem('nfe-autoriza');
        setProgresso(100);
        if (total > 1) setLote({ feitas: r.resultados.filter((y) => y.ok).length, total, numero: '', restante: 0, fim: true });
        if (total > 1) { const okN = r.resultados.filter((y) => y.ok).length; if (okN < total) notificar('aviso', `${okN} de ${total} nota(s) autorizada(s)${okN < r.resultados.length ? ` — parou na NFe ${lin0(r.resultados.at(-1).id)}` : ''}.`); }
        const ult = r.resultados.at(-1);
        setResposta(JSON.stringify(ult?.resumo ?? {}, null, 2));
        if (r.resultados.every((x) => x.ok)) notificar('ok', ids.length > 1 ? `${ids.length} NFe autorizadas!` : 'A U T O R I Z A D A !'); else notificar('erro', ult?.temporario ? 'Agente do certificado A3 offline: tente de novo quando a máquina do token estiver ligada.' : ult?.log?.[0] ?? 'Não foi possível autorizar.');
        await filtrar(true);
        gravaNoN(r.resultados.filter((x) => x.ok).map((x) => x.id)); // cópia no padrão do sistema antigo (N:), em segundo plano
      } finally { limpaMensagem('nfe-autoriza'); setTimeout(() => { setProgresso(4); setLote(null); }, 6000); }
    });
  };
  const registraLog = (msg) => setLog((l) => [...(Array.isArray(l) ? l : []), `${new Date().toLocaleTimeString('pt-BR')} ${msg}`]);
  const danfeRef = useRef(null);
  /** DANFE de uma ou mais notas (ids): impressão direta no agente se ligada e configurada; senão, pré-visualização. */
  /**
   * DANFE indisponível: procura o XML no caminho do sistema antigo (N:) pelo agente deste computador e anexa à nota.
   * Informa o que achou ou por que não deu, com o que fazer em seguida. Devolve true se o XML foi anexado.
   */
  const buscaXmlAntigo = async (id, rot, motivo) => {
    const longo = { timeOut: 30000, extendedTimeOut: 10000 };
    const motivos = [];
    // 1) no servidor, pela chave (pasta dos XMLs antigos, da API e do app)
    try {
      const r = await api.post(`/nfe/${id}/xml-caminho`, {});
      audita('XML achado pela chave no servidor', { entidade: 'nfe', idRegistro: id, tela: 'NFe', detalhes: { arquivo: r.arquivo, motivoDanfe: motivo } });
      registraLog(`DANFE ${rot}: XML achado no servidor e anexado (${r.arquivo}).`); cacheDet.current.clear();
      return true;
    } catch (e) { motivos.push(`no servidor: ${e.message}`); }
    // 2) no caminho do sistema antigo (N:), por este computador (agente de impressão), se a nota tiver esse caminho
    let cam = ''; try { cam = String((await api.get(`/nfe/${id}`)).nfe_xml_file ?? '').trim(); } catch { /* segue */ }
    if (/-nfe\.xml$/i.test(cam)) {
      try {
        await trazXmlLegado(id, cam, api);
        audita('XML trazido do N: (sistema antigo)', { entidade: 'nfe', idRegistro: id, tela: 'NFe', detalhes: { caminho: cam, motivoDanfe: motivo } });
        registraLog(`DANFE ${rot}: XML achado em ${cam} e anexado à nota.`); cacheDet.current.clear();
        return true;
      } catch (e) { motivos.push(`em ${cam} (neste computador): ${e.message}`); }
    }
    audita('XML não encontrado', { entidade: 'nfe', idRegistro: id, ok: false, erro: motivos.join(' | '), tela: 'NFe' });
    registraLog(`DANFE ${rot}: ${motivo}. Busca do XML: ${motivos.join(' | ')}`);
    mensagem('erro', `DANFE ${rot} indisponível (${motivo}). Procurei o XML e não achei — ${motivos.join('; ')}. O que fazer: no detalhe da nota use 📂 Buscar XML no servidor (cole o caminho completo do arquivo) ou 📎 Anexar XML; se não tem o arquivo, peça ao contador/cliente ou baixe na SEFAZ pela chave.`, longo);
    return false;
  };
  const danfeDe = async (ids0, repetido = false) => {
    const ids = ids0.filter(Boolean); if (!ids.length) return;
    const lote = ids.length > 1;
    const lin = (id) => (linhasRef.current ?? []).find((r) => r.id === id);
    const rot = lote ? `${ids.length} notas` : `NF ${lin(ids[0])?.nfe_numero ?? ids[0]}`;
    const direto = impDireta && temDestino('danfe'); // impressão direta: vai para a impressora do agente, sem pré-visualização
    if (impDireta && !direto) registraLog('Impressão direta ligada, mas não há impressora do DANFE definida (Ferramentas › Configurar impressoras): abrindo a pré-visualização.');
    const aba = direto ? null : window.open('', '_blank'); // abre já (clique do usuário) para o bloqueador de pop-up não barrar
    const proc = direto ? mensagem('info', `Processando a impressão do DANFE (${rot})…`, { timeOut: 60000, extendedTimeOut: 0, id: 'danfe-proc' }) : null;
    const fimProc = () => { if (proc !== null) limpaMensagem('danfe-proc'); };
    const entrega = async (blob) => {
      if (direto) {
        try {
          await imprimirPdfDireto(await blob.arrayBuffer()); audita('DANFE impresso no agente', { entidade: 'nfe', idRegistro: ids.join(','), tela: 'NFe', detalhes: { notas: rot, destino: lerMapa().danfe?.destino, copias: lerMapa().danfe?.copias ?? 2 } }); fimProc(); notificar('ok', `DANFE enviado à impressora (${rot}).`);
          setLinhas((ls) => ls?.map((r) => (ids.includes(r.id) ? { ...r, nfe_impresso: 'True' } : r))); // ícone "impresso" na hora
          api.post('/nfe/impresso', { ids }).catch((e) => registraLog(`Não consegui marcar como impresso: ${e.message}`));
          return;
        } catch (e) { audita('DANFE: impressão direta falhou', { entidade: 'nfe', idRegistro: ids.join(','), ok: false, erro: e.message, tela: 'NFe' }); fimProc(); notificar('erro', `Impressão direta do DANFE falhou: ${e.message}. Abrindo a pré-visualização.`); registraLog(`Impressão direta do DANFE falhou (${e.message}).`); }
      }
      const url = URL.createObjectURL(blob);
      const w = aba ?? window.open('', '_blank');
      if (w) w.location.href = url; else window.open(url, '_blank');
    };
    if (direto && lote) { // várias notas: uma por vez, com as duas vias juntas (70238, 70238, depois a próxima) — não o PDF único intercalado
      const feitas = []; const ign = [];
      try {
        for (const id of ids) {
          const r = await fetch(`/api/nfe/${id}/danfe`, { credentials: 'same-origin' });
          if (!r.ok) { const j = await r.json().catch(() => ({})); ign.push(`${lin(id)?.nfe_numero ?? id}: ${j.message || `HTTP ${r.status}`}`); continue; }
          await imprimirPdfDireto(await (await r.blob()).arrayBuffer());
          feitas.push(id);
        }
        fimProc();
        if (feitas.length) {
          audita('DANFE impresso no agente', { entidade: 'nfe', idRegistro: feitas.join(','), tela: 'NFe', detalhes: { notas: `${feitas.length} notas, uma a uma`, destino: lerMapa().danfe?.destino, copias: lerMapa().danfe?.copias ?? 2 } });
          setLinhas((ls) => ls?.map((x) => (feitas.includes(x.id) ? { ...x, nfe_impresso: 'True' } : x)));
          api.post('/nfe/impresso', { ids: feitas }).catch((e) => registraLog(`Não consegui marcar como impresso: ${e.message}`));
          cacheDet.current.clear();
          notificar('ok', `DANFE enviado à impressora (${feitas.length} nota${feitas.length > 1 ? 's' : ''}, cada uma com suas vias juntas).`);
        }
        if (ign.length) { registraLog(`DANFE não impresso: ${ign.join('; ')}`); if (!feitas.length) notificar('aviso', 'Nenhuma DANFE impressa — o motivo está no Log.'); }
      } catch (e) {
        fimProc(); audita('DANFE: impressão direta falhou', { entidade: 'nfe', idRegistro: ids.join(','), ok: false, erro: e.message, tela: 'NFe' });
        if (feitas.length) { setLinhas((ls) => ls?.map((x) => (feitas.includes(x.id) ? { ...x, nfe_impresso: 'True' } : x))); api.post('/nfe/impresso', { ids: feitas }).catch(() => {}); }
        notificar('erro', `Impressão direta do DANFE falhou: ${e.message}.${feitas.length ? ` Já impressas: ${feitas.length}.` : ''}`);
      }
      return;
    }
    try {
      const r = lote
        ? await fetch('/api/nfe/danfe-lote', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) })
        : await fetch(`/api/nfe/${ids[0]}/danfe`, { credentials: 'same-origin' });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.message || `HTTP ${r.status}`); }
      const ign = decodeURIComponent(r.headers.get('X-Danfe-Ignoradas') || '');
      await entrega(await r.blob());
      if (ign) registraLog(`DANFE não incluída: ${ign}`);
      if (lote) cacheDet.current.clear(); else recarregaDetalhe.current?.(ids[0]); // o servidor guardou XML/PDF vindos da API
    } catch (e) {
      aba?.close(); fimProc(); registraLog(`Danfe (${rot}): ${e.message}`);
      if (lote || repetido) { notificar('aviso', `DANFE ${rot} indisponível — o motivo está no Log.`); return; }
      const achou = await buscaXmlAntigo(ids[0], rot, e.message);
      if (!achou) return;
      if (direto) { notificar('ok', `XML de ${rot} achado e anexado. Imprimindo o DANFE…`); await danfeDe(ids, true); } // impressão direta não abre janela: pode repetir sozinha
      else { notificar('ok', `XML de ${rot} achado e anexado à nota. Clique em DANFE de novo.`); recarregaDetalhe.current?.(ids[0]); }
    }
  };
  const danfe = () => {
    const lote = marcados.size > 1 || (marcados.size === 1 && !marcados.has(foco));
    if (!nota && !lote) return;
    danfeDe(lote ? [...marcados] : [nota.id]);
  };
  danfeRef.current = (r) => danfeDe([r.id]);
  const danfeLinha = useCallback((r) => danfeRef.current(r), []);
  const [fiscal, setFiscal] = useState(null); // aba aberta do painel de eventos fiscais
  const abreFiscal = (aba) => () => { if (!nota && aba !== 'inutilizar' && aba !== 'consultas' && aba !== 'numeracao') { setLog(['Selecione a NFe desejada.']); return; } setFiscal(aba); };
  const reenviar = () => nota && setConfirma({ texto: `Reenviar a NFe ${nota.nfe_numero} à SEFAZ (mesmo XML)?`, ok: () => acao(async () => {
    const r = await api.post(`/nfe/${nota.id}/reenviar`, {}); setLog(r.log ?? ['Reenviada.']); notificar('ok', 'NFe autorizada.'); await filtrar(true);
  }) });
  const clonar = (r0) => setConfirma({ texto: `Clonar a NFe ${r0.nfe_numero || r0.id}? A cópia nasce PENDENTE, sem XML, PDF, chave, protocolo e recibo.`, ok: () => acao(async () => {
    const r = await api.post(`/nfe/${r0.id}/duplicar`); setF((x) => ({ ...x, st: { ...x.st, PENDENTE: true }, nfe1: '', nfe2: '' })); await filtrar(false); setFoco(r.id);
  }) });
  const criar = () => acao(async () => { const r = await api.post('/nfe'); setF((x) => ({ ...x, periodo: false, cli: false, nfe1: '', nfe2: '', st: ST_INICIAL })); await filtrar(false); setFoco(r.id); });
  const apagar = (r0) => setConfirma({ texto: `Deseja realmente apagar a NF ${r0.nfe_numero || r0.id}?`, ok: () => acao(async () => { await api.del(`/nfe/${r0.id}`); await filtrar(false); }) });
  const acoesLinha = useRef({}); acoesLinha.current = { clonar, apagar };
  const clonarLinha = useCallback((r) => acoesLinha.current.clonar(r), []);
  const [zapEnvio, setZapEnvio] = useState(null);
  const zapLinha = useCallback((r) => setZapEnvio({ id: r.id }), []);
  const apagarLinha = useCallback((r) => acoesLinha.current.apagar(r), []);
  const enviaEmail = (destino) => () => {
    const ids = [...alvo]; if (!ids.length) { setLog(['Selecione a NFe desejada.']); return; }
    if (destino === 'contabilidade' && ids.length > 1) { setContadorEnvio({ ids }); return; } // várias notas à contabilidade: tudo compactado em ZIP(s)
    setEmailEnvio({ ids, destino });
  };
  // Contador: todas as notas marcadas (ou, sem marcação, todas as da lista) em ZIP, em partes
  const enviaContador = () => {
    const ids = marcados.size ? [...marcados] : [...idsVisiveis]; if (!ids.length) { setLog(['Nenhuma nota na lista.']); return; }
    setContadorEnvio({ ids });
  };
  const emailLinha = useCallback((r) => setEmailEnvio({ ids: [r.id], destino: 'cliente' }), []);
  const naoMigrado = (t) => () => notificar('erro', `${t}: ainda não migrado.`);

  // ----- gravação (tbnfe.post / cancel)
  const salvar = () => acao(async () => {
    const novo = await api.put(`/nfe/${nota.id}`, draft);
    setLinhas((ls) => ls.map((r) => (r.id === novo.id ? { ...r, ...novo } : r))); setCompleta(novo); setDraft({}); notificar('ok', 'Nota gravada.');
  });
  const ed = (k, val) => setDraft((d) => ({ ...d, [k]: val }));
  // ----- número e status (qualquer status; só o administrador)
  const [admin, setAdmin] = useState(false);
  const [ns, setNs] = useState({ numero: '', status: '' });
  useEffect(() => { api.get('/auth/me').then((u) => setAdmin(Boolean(u.admin))).catch(() => {}); }, []);
  useEffect(() => { setNs({ numero: nota?.nfe_numero ?? '', status: nota?.status_e ?? '' }); }, [nota?.id, nota?.nfe_numero, nota?.status_e]);
  const nsMudou = nota && (String(ns.numero) !== String(nota.nfe_numero ?? '') || ns.status !== (nota.status_e ?? ''));
  const gravarNumStatus = () => setConfirma({
    texto: `Alterar manualmente a NFe ${nota.nfe_numero || nota.id}: número ${nota.nfe_numero ?? '—'} → ${ns.numero}, status ${nota.status_e} → ${ns.status}? Isso não conversa com a SEFAZ nem com a API: só corrige o cadastro.`,
    ok: () => acao(async () => {
      const novo = await api.put(`/nfe/${nota.id}/numero-status`, { nfe_numero: Number(ns.numero), status_e: ns.status });
      setLinhas((ls) => ls.map((r) => (r.id === novo.id ? { ...r, ...novo } : r))); setCompleta(novo); notificar('ok', 'Número e status gravados.');
    }),
  });
  const destinatario = () => {
    if (!pendente) { notificar('erro', 'Só é possível alterar notas PENDENTES.'); return; }
    setDialogo({ titulo: 'Razao social do destinatário', campos: [{ k: 'razao_social', rotulo: 'Digite:', valor: v.cliente_razao_social ?? '' }],
      ok: (d) => acao(async () => {
        const novo = await api.post(`/nfe/${nota.id}/destinatario`, d);
        setLinhas((ls) => ls.map((r) => (r.id === novo.id ? { ...r, ...novo } : r))); setCompleta(novo); setDraft({}); notificar('ok', 'Destinatário copiado.');
      }) });
  };

  // ----- itens (tbnfi)
  useEffect(() => { setItemTab('produto'); }, [foco]); // ao carregar outra NFe a ficha do item volta para a pasta Produto
  const iv = { ...(item ?? {}), ...itemDraft };
  const edi = (k, val) => setItemDraft((d) => ({ ...d, [k]: val }));
  const itemSujo = Object.keys(itemDraft).length > 0;
  const aplicaNota = (n) => { if (!n) return; setLinhas((ls) => ls.map((r) => (r.id === foco ? { ...r, valor_produtos: n.valor_produtos, nf_valor_total: n.nf_valor_total } : r))); setCompleta((c) => (c?.id === foco ? { ...c, valor_produtos: n.valor_produtos, nf_valor_total: n.nf_valor_total } : c)); };
  // em nota já emitida o XML/DANFE autorizado não muda: a AF só vai para os dados adicionais se for digitada ANTES de autorizar
  const avisaAfEmitida = () => { if (nota && String(nota.status_e).toUpperCase() !== 'PENDENTE') notificar('aviso', 'Nota já autorizada: a AF fica só no cadastro do item; o DANFE/XML emitido não muda. Digite a AF antes de autorizar para sair nos dados adicionais.'); };
  // AF (Nº do acordo / ordem de compra) digitada: oferece levar o mesmo número para os demais itens da nota
  const transportaAf = async (idOrigem, valor) => {
    const af = String(valor ?? '').trim();
    const outros = itens.filter((x) => x.id !== idOrigem && String(x.ordem_compra ?? '') !== af);
    if (!af || !outros.length) return;
    if (!(await confirmar(`Transportar a AF "${af}" para todos os itens da nota?\n(${outros.length} outro(s) item(ns) serão alterados)`))) return;
    try {
      let nota2 = null;
      for (const x of outros) { const { _nota } = await api.put(`/nfe/itens/${x.id}`, { ordem_compra: af }); nota2 = _nota ?? nota2; }
      setItens((is) => is.map((i) => ({ ...i, ordem_compra: af }))); aplicaNota(nota2); notificar('ok', `AF ${af} aplicada a todos os itens.`);
    } catch (e) { notificar('erro', e.message); }
  };
  const salvarItem = () => acao(async () => {
    const { _nota, ...novo } = await api.put(`/nfe/itens/${itemSel}`, itemDraft);
    const mudouAf = 'ordem_compra' in itemDraft;
    setItens((is) => is.map((i) => (i.id === novo.id ? { ...i, ...novo } : i))); setItemDraft({}); aplicaNota(_nota); notificar('ok', 'Item gravado.');
    if (mudouAf) { avisaAfEmitida(); await transportaAf(novo.id, novo.ordem_compra); }
  });
  // Alterou o cadastro do produto? Puxa para o item da nota: descrição, UN, PREÇO e Código de tributação (NCM, CSTs, alíquotas). A quantidade não muda.
  const atualizaItemCadastro = () => acao(async () => {
    if (!(await confirmar('Atualizar ESTE item com o cadastro do produto?\n\nMuda: descrição, UN, preço e código de tributação (NCM, CSTs, alíquotas e valores).\nNão muda: quantidade.'))) return;
    const { _nota, ...novo } = await api.post(`/nfe/itens/${itemSel}/atualizar-do-cadastro`, {});
    setItens((is) => is.map((i) => (i.id === novo.id ? { ...i, ...novo } : i))); setItemDraft({}); aplicaNota(_nota); notificar('ok', 'Item atualizado com o cadastro do produto.');
  });
  const atualizaTodosCadastro = () => acao(async () => {
    if (!(await confirmar(`Atualizar TODOS os ${itens.length} itens desta nota com o cadastro dos produtos?\n\nMuda: descrição, UN, preço e código de tributação (NCM, CSTs, alíquotas e valores).\nNão muda: quantidade.`))) return;
    const r = await api.post(`/nfe/${nota.id}/atualizar-itens`, {});
    await carregarItens(nota.id, true); setItemDraft({}); aplicaNota(r.nota); notificar('ok', `${r.atualizados} item(ns) atualizado(s) com o cadastro.`);
  });
  // grade de itens: Ord. Compra editável direto, mesmo em nota emitida; Enter grava
  const gravaOc = async (id, valor) => {
    try {
      const { _nota, ...novo } = await api.put(`/nfe/itens/${id}`, { ordem_compra: valor });
      setItens((is) => is.map((i) => (i.id === novo.id ? { ...i, ...novo } : i))); aplicaNota(_nota); notificar('ok', 'Ord. compra gravada.'); avisaAfEmitida(); await transportaAf(id, novo.ordem_compra); return true;
    } catch (e) { notificar('erro', e.message); return false; }
  };
  const novoItem = () => {
    if (!pendente) { notificar('erro', 'Só é possível incluir itens em notas PENDENTES.'); return; }
    setDialogo({ titulo: 'Novo item', campos: [{ k: 'produto_codigo', rotulo: 'Produto (código)' }, { k: 'qtde', rotulo: 'Qtde', valor: '1', tipo: 'number' }],
      ok: (d) => acao(async () => {
        const novo = await api.post(`/nfe/${nota.id}/itens`, d);
        await carregarItens(nota.id, false); setItemSel(novo.id); await filtrar(true);
      }) });
  };
  const excluirItem = () => item && pendente && setConfirma({ texto: 'Excluir o item selecionado?', ok: () => acao(async () => { await api.del(`/nfe/itens/${item.id}`); await carregarItens(nota.id, false); await filtrar(true); }) });
  const salvarTrib = () => acao(async () => { const t = await api.put(`/nfe/tributos/${trib.id}`, tribDraft); setTrib(t); setTribDraft({}); notificar('ok', 'Tributo gravado.'); });
  const tv = { ...(trib ?? {}), ...tribDraft };

  // ----- duplicata (tbDup)
  const dup = dups[dupIdx];
  const dv = { ...(dup ?? {}), ...dupDraft };
  const salvarDup = () => acao(async () => { const d = await api.put(`/nfe/duplicatas/${dup.id}`, dupDraft); setDups((ds) => ds.map((x) => (x.id === d.id ? d : x))); setDupDraft({}); notificar('ok', 'Duplicata gravada.'); });

  // ----- NFe referência (tbNRef)
  // segurança da devolução: confere a referência (chave válida, mesmo cliente, original não cancelada…) e sugere as notas do cliente
  useEffect(() => {
    if (!nota?.id) { setAnalise(null); return undefined; }
    let vivo = true;
    api.get(`/nfe/${nota.id}/referencia-analise`).then((a) => { if (vivo) setAnalise(a); }).catch(() => { if (vivo) setAnalise(null); });
    return () => { vivo = false; };
  }, [nota?.id, nota?.cfop_codigo, refs]); // eslint-disable-line react-hooks/exhaustive-deps
  const chaveRef = (r) => String(r?.refNFE ?? r?.refNFe ?? '').replace(/\D/g, '');
  const devSemRef = !!analise?.devolucao && !refs.some((r) => chaveRef(r).length === 44);
  const devComErro = !!analise?.analises?.some((a) => a.erros.length);
  const verOriginal = (id) => acao(async () => { setOrigem(await api.get(`/nfe/${id}/detalhe`)); });
  const usarCandidata = (c) => acao(async () => {
    const vazia = refs.find((r) => !chaveRef(r));
    if (vazia) await api.put(`/nfe/referencias/${vazia.id}`, { refNFE: c.chave });
    else await api.post(`/nfe/${nota.id}/referencias`, { refNFE: c.chave });
    await carregarRefs(nota.id); notificar('ok', `Referência definida: NF ${c.numero}.`);
  });
  const ref = refs[refIdx];
  const rv = { ...(ref ?? {}), ...refDraft };
  const refEditando = Object.keys(refDraft).length > 0;
  const novaRef = () => acao(async () => { const r = await api.post(`/nfe/${nota.id}/referencias`, {}); await carregarRefs(nota.id); setRefIdx(refs.length); notificar('ok', `Referência ${r.id} incluída.`); });
  const apagarRef = () => acao(async () => { await api.del(`/nfe/referencias/${ref.id}`); await carregarRefs(nota.id); notificar('ok', 'Referência excluída.'); });
  const salvarRef = () => acao(async () => { const r = await api.put(`/nfe/referencias/${ref.id}`, refDraft); setRefs((rs) => rs.map((x) => (x.id === r.id ? r : x))); setRefDraft({}); notificar('ok', 'Referência gravada.'); });

  // outro terminal pode ter impresso o DANFE: confere o ícone 🖨️ das notas da lista a cada 12 s (só com a janela visível)
  useEffect(() => {
    const t = setInterval(async () => {
      const ls = linhasRef.current; if (!ls?.length || document.visibilityState !== 'visible') return;
      try {
        const { impressos } = await api.get(`/nfe/impressos?ids=${ls.slice(0, 500).map((r) => r.id).join(',')}`);
        const on = new Set(impressos);
        if (ls.slice(0, 500).some((r) => foiMarcado(r.nfe_impresso) !== on.has(r.id))) setLinhas((x) => x?.map((r) => (foiMarcado(r.nfe_impresso) === on.has(r.id) ? r : { ...r, nfe_impresso: on.has(r.id) ? 'True' : null })));
      } catch { /* sem rede: tenta no próximo ciclo */ }
    }, 12000);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const carregarCert = useCallback(() => api.get('/nfe/certificado').then(setCert).catch((e) => setCert({ situacao: 'erro', mensagem: e.message })), []);
  useEffect(() => {
    if (aba !== 'cfg' || cfgTab !== CFG_CERT) return undefined;
    carregarCert();
    const t = setInterval(carregarCert, 15000); // indicador online/offline do agente A3
    return () => clearInterval(t);
  }, [aba, cfgTab, carregarCert]);
  const [danfeCfg, setDanfeCfg] = useState(null);
  const [logoV, setLogoV] = useState(0); // força recarregar a miniatura do logo
  useEffect(() => { if (aba === 'cfg' && cfgTab === CFG_NFE) api.get('/nfe/danfe-config').then(setDanfeCfg).catch(() => setDanfeCfg({ orientacao: 'retrato', logoNome: '' })); }, [aba, cfgTab]);
  const orientacaoDanfe = (o) => acao(async () => { setDanfeCfg(await api.put('/nfe/danfe-config', { orientacao: o })); notificar('ok', `DANFE em ${o}.`); });
  const escolheLogo = (e) => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => acao(async () => {
      try { setDanfeCfg(await api.post('/nfe/danfe-logo', { nomeArquivo: f.name, arquivoBase64: String(rd.result).split(',')[1] ?? '' })); notificar('ok', 'Logo enviado à API de NF-e.'); }
      finally { api.get('/nfe/danfe-config').then(setDanfeCfg).catch(() => {}); setLogoV((v) => v + 1); }
    });
    rd.readAsDataURL(f);
  };
  const tiraLogo = () => setConfirma({ texto: 'Remover o logo do DANFE?', ok: () => acao(async () => { const r = await api.del('/nfe/danfe-logo'); setDanfeCfg(r); setLogoV((v) => v + 1); notificar(r.aviso ? 'erro' : 'ok', r.aviso || 'Logo removido.'); }) });
  const escolheA3 = (e) => {
    const f = e.target.files?.[0]; if (!f) { setA3Arq(null); return; }
    const rd = new FileReader();
    rd.onload = () => setA3Arq({ nome: f.name, base64: String(rd.result).split(',')[1] ?? '' });
    rd.readAsDataURL(f);
  };
  const cadastrarA3 = () => acao(async () => {
    const r = await api.post('/nfe/certificado/a3', { nomeArquivo: a3Arq?.nome, arquivoBase64: a3Arq?.base64, descricao: a3Desc, nomeAgente: a3Agente });
    setA3Arq(null); setA3Token(r.tokenAgente ? { token: r.tokenAgente, agente: a3Agente } : { token: '', agente: a3Agente, aviso: 'A API não devolveu o token no formato esperado: confira a resposta no painel da API.' });
    notificar('ok', r.mensagem); await carregarCert();
  });
  const revogarA3 = () => cert?.a3?.agenteId && setConfirma({ texto: 'Revogar o agente do certificado A3? A emissão com A3 para até um novo cadastro e pareamento.', ok: () => acao(async () => { const r = await api.del(`/nfe/certificado/a3/agente/${cert.a3.agenteId}`); notificar('ok', r?.mensagem ?? 'Agente revogado.'); await carregarCert(); }) });
  const salvarA3Id = () => acao(async () => { await api.put('/nfe/certificado/a3/id', { certificadoId: a3Id.trim() }); setA3Id(''); await carregarCert(); });
  const escolheArquivo = (e) => {
    const f = e.target.files?.[0]; if (!f) { setCertArq(null); return; }
    const rd = new FileReader();
    rd.onload = () => setCertArq({ nome: f.name, base64: String(rd.result).split(',')[1] ?? '' });
    rd.readAsDataURL(f);
  };
  const enviarCert = () => acao(async () => {
    const r = await api.post('/nfe/certificado', { senha: certSenha, nomeArquivo: certArq?.nome, arquivoBase64: certArq?.base64 });
    setCertSenha(''); setCertArq(null); notificar('ok', r.mensagem); await carregarCert();
  });
  const salvarCfg = () => acao(async () => { await api.put('/nfe/config', cfgDraft); await carregarCfg(); window.dispatchEvent(new Event('ambiente-alterado')); notificar('ok', 'Configurações gravadas.'); });
  const escolheAmbiente = async (novo) => {
    const atual = cfgDraft.nfe_configuracoes_webservice_ambiente ?? cfg.nfe_configuracoes_webservice_ambiente;
    if (Number(atual) === novo) return;
    if (novo === 1) {
      const r = await entrada('⚠ PASSAR PARA PRODUÇÃO\n\nAs notas passarão a ser autorizadas na SEFAZ com valor fiscal real.\nDigite PRODUCAO para confirmar:', '');
      if (r?.trim().toUpperCase() !== 'PRODUCAO') { if (r !== null) notificar('erro', 'Confirmação incorreta: o ambiente não foi alterado.'); return; }
      setCfgDraft({ ...cfgDraft, nfe_configuracoes_webservice_ambiente: 1, confirmacao: 'PRODUCAO' });
    } else {
      const { confirmacao: _c, ...resto } = cfgDraft; // eslint-disable-line no-unused-vars
      setCfgDraft({ ...resto, nfe_configuracoes_webservice_ambiente: 2 });
    }
  };

  const totalNF = (linhas ?? []).reduce((s, r) => s + Number(r.nf_valor_total || 0), 0);
  const totalItens = itens.reduce((s, i) => s + Number(i.preco_total || 0), 0);
  const ro = !pendente;

  return (
    <div className="tela nfe nf2">
      <header className="nf2-topo">
        <div className="nf2-id">
          <b>📑 Nota Fiscal Eletrônica</b>
          <span className={`nf2-amb ${ambienteAtual === 1 ? 'prod' : 'hom'}`}>{ambienteAtual === 1 ? '🔴 PRODUÇÃO' : '🟢 Homologação'}</span>
          {nota && <span className="nf2-nota">NF {nota.nfe_numero || '—'} · <i className={`nf2-st ${nota.status_e}`}>{rotuloStatus(nota.status_e)}</i></span>}
        </div>
        <div className="nf2-acoes">
          <button type="button" className="nf2-b prim" onClick={autorizar} disabled={ocupado || nPendentes === 0} title={nPendentes === 0 ? 'Nada a autorizar: só notas PENDENTES' : 'Autorizar NFe'}>✔ Autorizar{marcados.size > 0 ? ` (${nPendentes})` : ''}</button>
          <button type="button" className="nf2-b" onClick={danfe} disabled={nComDanfe === 0} title={nComDanfe === 0 ? 'Danfe só de notas AUTORIZADAS' : 'Imprimir o DANFE'}>🖨 Danfe{marcados.size > 0 ? ` (${nComDanfe})` : ''}</button>
          <div className="nf2-mais">
            <button type="button" className="nf2-b" aria-haspopup="menu" aria-expanded={maisAberto} onClick={() => setMaisAberto((x) => !x)}>⋯ Mais opções ▾</button>
            {maisAberto && (
              <>
                <div className="nf2-veu" onClick={() => setMaisAberto(false)} />
                <div className="nf2-menu" role="menu" onClick={() => setMaisAberto(false)}>
                  <small>Eventos fiscais</small>
                  <button type="button" role="menuitem" className="perigo" onClick={abreFiscal('cancelar')} disabled={ocupado || nota?.status_e !== 'AUTORIZADA'}>✖ Cancelar NFe</button>
                  <button type="button" role="menuitem" onClick={abreFiscal('carta')} disabled={ocupado || nota?.status_e !== 'AUTORIZADA'}>✎ Carta de Correção</button>
                  <button type="button" role="menuitem" onClick={abreFiscal('inutilizar')} disabled={ocupado}>∅ Inutilizar numeração</button>
                  <button type="button" role="menuitem" onClick={abreFiscal('numeracao')} disabled={ocupado}># Numeração das séries</button>
                  <button type="button" role="menuitem" onClick={reenviar} disabled={ocupado || nota?.status_e !== 'PENDENTE' || !nota?.nfe_numero}>↻ Reenviar à SEFAZ</button>
                  <button type="button" role="menuitem" onClick={abreFiscal('consultas')} disabled={ocupado}>🏛 Consultas e status Receita</button>
                  <button type="button" role="menuitem" onClick={abreFiscal('arquivos')} disabled={!nota}>📄 Arquivos e retornos</button>
                  <button type="button" role="menuitem" onClick={() => { const ids = [...alvo].filter((id) => ['AUTORIZADA', 'CANCELADA'].includes(statusDe(id))); if (ids.length) gravaNoN(ids, true); else notificar('aviso', 'Selecione notas autorizadas.'); }}>💾 Gravar XML no N: (sistema antigo)</button>
                  <button type="button" role="menuitem" title="Busca a nota na API, atualiza o cadastro e grava o XML no N: para o sistema antigo" onClick={ajustarNfe} disabled={ocupado || (!nota && marcados.size === 0)}>🛠 Ajustar NFe</button>
                  <button type="button" role="menuitem" title="Lê os XMLs das últimas notas autorizadas e compara com o Código de tributação de cada produto (não altera nada)" onClick={conferirTributos} disabled={ocupado}>🔍 Conferir tributos × últimos XMLs</button>
                  <button type="button" role="menuitem" title="XML gravado em pasta com dia (11112026) passa para a pasta do mês (202611), e o caminho é corrigido na nota" onClick={migrarPastas} disabled={ocupado}>📁 Pastas XML (dia → mês)</button>
                  <button type="button" role="menuitem" onClick={() => setSubNfe('comanda')} disabled={!nota} title="Comandas ligadas à nota">🧾 Comandas{comandas.length ? ` (${comandas.length})` : ''}</button>
                  <button type="button" role="menuitem" onClick={criar} disabled={ocupado} title="Cria uma nova NFe">＋ Criar NFe</button>
                  <small>Envio</small>
                  <button type="button" role="menuitem" onClick={enviaEmail('cliente')}>✉ Enviar e-mail ao cliente</button>
                  <button type="button" role="menuitem" onClick={enviaEmail('contabilidade')}>📧 Enviar à Contabilidade</button>
                  <button type="button" role="menuitem" onClick={enviaContador} title="Compacta todas as notas marcadas (ou da lista) em ZIP e envia ao contador em partes">📦 Enviar tudo ao contador (ZIP)</button>
                  <button type="button" role="menuitem" onClick={() => (nota ? setZapEnvio({ id: nota.id }) : setLog(['Selecione a NFe desejada.']))}>📲 Enviar por WhatsApp</button>
                  <small>Outras opções</small>
                  <button type="button" role="menuitem" onClick={() => (nota ? clonar(nota) : setLog(['Selecione a NFe a clonar.']))} disabled={ocupado} title="Cria uma cópia PENDENTE da nota selecionada, sem XML, PDF, chave, protocolo e recibo">⧉ Clonar NFe selecionada</button>
                  <small>Documento</small>
                  <button type="button" role="menuitem" onClick={naoMigrado('Pré Danfe')}>👁 Pré Danfe <em>em breve</em></button>
                  <button type="button" role="menuitem" onClick={naoMigrado('Danfe Simples')}>🖨 Danfe Simples <em>em breve</em></button>
                  <small>Estoque / devolução</small>
                  <button type="button" role="menuitem" onClick={abreFiscal('devolucao')} disabled={ocupado || !nota}>↩ Devolução</button>
                  <button type="button" role="menuitem" onClick={abreFiscal('devolucao')} disabled={ocupado || !nota}>📦 Devolver ao estoque</button>
                  <small>Configuração</small>
                  <button type="button" role="menuitem" onClick={() => setAba('cfg')}>⚙ Emitente, ambiente e certificado</button>
                  <button type="button" role="menuitem" onClick={() => setAba('resp')}>📡 Última requisição/resposta da API</button>
                </div>
              </>
            )}
          </div>
          <button type="button" className={`nf2-b${logAberto ? ' on' : ''}`} onClick={() => setLogAberto((x) => !x)} title="Log da NFe">📜 Log{log.length ? <i className="nf2-cnt">{log.length}</i> : null}</button>
          <button type="button" className="nf2-b" onClick={onFechar}>Fechar</button>
        </div>
      </header>
      {lote && (
        <div role="progressbar" aria-valuemin={0} aria-valuemax={lote.total} aria-valuenow={lote.feitas} style={{ margin: '6px 12px', padding: '6px 10px', border: '1px solid #b9c3d1', borderRadius: 6, background: '#f4f7fb' }}>
          <div style={{ fontSize: 13, marginBottom: 4 }}>
            {lote.fim ? <b>{lote.feitas === lote.total ? `✔ ${lote.total} NFe autorizadas.` : `${lote.feitas} de ${lote.total} NFe autorizadas — o lote parou numa falha (veja o Log).`}</b>
              : <>Autorizando NFe <b>{lote.numero}</b> — <b>{lote.feitas + 1}</b> de {lote.total}{lote.restante != null ? ` · faltam ~${lote.restante}s` : ''}</>}
          </div>
          <div style={{ height: 10, background: '#dfe6ee', borderRadius: 5, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.round((lote.feitas / lote.total) * 100)}%`, background: lote.fim && lote.feitas < lote.total ? '#b35c00' : '#1b7a3a', transition: 'width .3s' }} />
          </div>
        </div>
      )}
      {incompletas.length > 0 && (
        <div className="nf2-incompleta" role="alert">
          ⚠ {incompletas.length === 1 ? 'Uma nota ficou' : `${incompletas.length} notas ficaram`} pela metade na geração (nº interno {incompletas.map((x) => x.id).join(', ')}) e não aparece(m) na grade. As comandas voltam a ficar disponíveis para faturar.
          <button type="button" className="nf2-b" onClick={() => acao(async () => { const r = await api.post('/nfe/incompletas/limpar', {}); notificar('ok', `${r.removidas} nota(s) incompleta(s) apagada(s).`); await verIncompletas(); filtrar(true); })}>Apagar agora</button>
        </div>
      )}
      <Toast aviso={aviso} />
      {logAberto && (
        <div className="nf2-log">
          <textarea readOnly value={log.join('\n')} aria-label="Log da NFe" placeholder="(sem mensagens)" />
          <button type="button" className="nf2-b" onClick={() => setLog([])}>Limpar</button>
        </div>
      )}

      {/* tabPesquisa */}
      <section className="nf2-filtro" role="group" aria-label="Filtro">
        <span className={`nf2-aplica${ocupado ? ' on' : ''}`} title="O filtro é aplicado automaticamente">{ocupado ? '⏳ Filtrando…' : '✓ Filtro aplicado'}</span>
        <div className="nf2-gr">
          <span className="nf2-rot">Data por</span>
          <div className="nf2-seg">
            {[['emissao', 'Emissão'], ['autorizacao', 'Autorização'], ['saida', 'Saída']].map(([k, r]) => <label key={k} className={f.campo === k ? 'on' : ''}><input type="radio" name="nfe-campo" checked={f.campo === k} onChange={() => setF({ ...f, campo: k })} />{r}</label>)}
          </div>
        </div>
        <div className="nf2-gr">
          <label className="nf2-rot"><input type="checkbox" checked={f.periodo} onChange={(e) => setF({ ...f, periodo: e.target.checked })} />Período</label>
          <div className="nf2-lin">
            <input type="date" value={f.d1} onChange={(e) => e.target.value && setF({ ...f, d1: e.target.value, periodo: true })} aria-label="Período inicial" />
            <span>até</span>
            <input type="date" value={f.d2} onChange={(e) => e.target.value && setF({ ...f, d2: e.target.value, periodo: true })} aria-label="Período final" />
            <button type="button" className="nf2-b mini" title="Alterna entre hoje e o mês corrente" onClick={() => { const [a, b] = alternaPeriodo(f.d1, f.d2, hoje()); setF({ ...f, d1: a, d2: b, periodo: true }); }}>📅</button>
          </div>
        </div>
        <div className="nf2-gr">
          <span className="nf2-rot">Situação</span>
          <div className="nf2-chips">
            {ST.map(([k, r]) => <label key={k} className={`nf2-chip ${k}${f.st[k] ? ' on' : ''}`}><input type="checkbox" checked={f.st[k]} onChange={(e) => setF({ ...f, st: { ...f.st, [k]: e.target.checked } })} />{r}</label>)}
          </div>
        </div>
        <div className="nf2-gr">
          <label className="nf2-rot"><input type="checkbox" checked={f.cli} onChange={(e) => setF({ ...f, cli: e.target.checked })} aria-label="Filtrar por cliente" />Destinatário</label>
          <select value={f.cliente} onChange={(e) => setF({ ...f, cliente: e.target.value, cli: e.target.value ? true : f.cli })} aria-label="Destinatário">
            <option value="">Todos os destinatários…</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.razao_social || c.nome_fantasia}</option>)}
          </select>
        </div>
        <div className="nf2-gr">
          <span className="nf2-rot">NFe nº</span>
          <div className="nf2-lin">
            <input type="number" min="0" className="curto" value={f.nfe1} onChange={(e) => setF({ ...f, nfe1: e.target.value, nfe2: e.target.value })} aria-label="NFe inicial" />
            <span>à</span>
            <input type="number" min="0" className="curto" value={f.nfe2} onChange={(e) => setF({ ...f, nfe2: e.target.value })} aria-label="NFe final" />
          </div>
        </div>
        <div className="nf2-gr">
          <span className="nf2-rot">Referência</span>
          <input value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} aria-label="Referência" />
        </div>
      </section>
      <div className="nfe-geral">
        {/* cxTabControl5: painel da esquerda */}
        <aside className="nf2-lat">
          <div className="nf2-card">
            <div className="nf2-card-t">⚙ Opções</div>
            <label className="nf2-sw"><input type="checkbox" checked={impDireta} onChange={(e) => setImpDireta(e.target.checked)} />Impressão direta</label>
          </div>
          {admin && nota && (
            <div className="nf2-card nf2-ns">
              <div className="nf2-card-t">🔧 Número e status <small>(administrador)</small></div>
              <label className="nf2-c"><span>Nº da NF-e</span><input type="number" min="0" value={ns.numero} onChange={(e) => setNs({ ...ns, numero: e.target.value })} aria-label="Número da NFe" /></label>
              <label className="nf2-c"><span>Status</span>
                <select value={ns.status} onChange={(e) => setNs({ ...ns, status: e.target.value })} aria-label="Status da NFe">
                  {['PENDENTE', 'AUTORIZADA', 'CANCELADA', 'INUTILIZADA', 'DEVOLVIDA', 'REJEITADA'].map((x) => <option key={x} value={x}>{rotuloStatus(x)}</option>)}
                </select></label>
              <button type="button" className="bt" disabled={ocupado || !nsMudou || ns.numero === ''} onClick={gravarNumStatus}>💾 Gravar número/status</button>
            </div>
          )}
          <div className="nf2-card nf2-es">
            <div className="nf2-card-t">↔ Tipo de operação</div>
            <div className="dnf-orient" role="radiogroup" aria-label="Saída ou entrada">
              {[['1', '⬆ Saída'], ['0', '⬇ Entrada']].map(([k, r]) => {
                const atual = String(v.movimento_es ?? '1') === '0' ? '0' : '1';
                return <button key={k} type="button" role="radio" aria-checked={atual === k} className={`dnf-op${atual === k ? ' on' : ''}`} disabled={ro || !nota} onClick={() => ed('movimento_es', k)}>{r}</button>;
              })}
            </div>
          </div>
          <div className="nf2-card">
            <div className="nf2-card-t">🚚 Transporte e saída
              <Nav botoes={[
                { k: 'post', ic: '✔', dica: 'Gravar', on: salvar, off: !sujo || ocupado },
                { k: 'cancel', ic: '✖', dica: 'Cancelar edição', on: () => setDraft({}), off: !sujo },
                { k: 'refresh', ic: '⟳', dica: 'Atualizar', on: () => filtrar(true) },
              ]} />
            </div>
            <label className="nf2-c"><span>Placa / veículo</span>
              <div className="nf2-lin"><input value={v.transportadora_veiculo_placa ?? ''} readOnly={ro} onChange={(e) => ed('transportadora_veiculo_placa', e.target.value)} aria-label="Placa" />
                <select className="uf" value={v.transportadora_veiculo_uf ?? ''} disabled={ro} onChange={(e) => ed('transportadora_veiculo_uf', e.target.value)} aria-label="UF do veículo">{UFS.map((u) => <option key={u} value={u}>{u}</option>)}</select></div>
            </label>
            <label className="nf2-c"><span>Data de emissão</span>
              <input type="date" value={String(v.data_emissao ?? '').slice(0, 10)} readOnly={ro && nota?.status_e !== 'REJEITADA'} onChange={(e) => ed('data_emissao', e.target.value)} aria-label="Data de emissão" title="Data que vai na NF-e. Passada: vale a data escolhida com a hora atual. Hoje ou futura: usa o momento da emissão." /></label>
            <label className="nf2-c"><span>Saída da mercadoria</span>
              <input type="date" value={String(v.data_saida ?? '').slice(0, 10)} readOnly={ro} onChange={(e) => ed('data_saida', e.target.value)} aria-label="Saída da mercadoria" /></label>
            <label className="nf2-c"><span>Hora da saída</span>
              <div className="nf2-lin"><input type="time" step="1" value={String(v.hora_saida ?? '').slice(0, 8)} readOnly={ro} onChange={(e) => ed('hora_saida', e.target.value)} aria-label="Hora da saída" />
                <button type="button" className="nf2-b mini" disabled={ro} title="Hora atual" onClick={() => ed('hora_saida', new Date().toTimeString().slice(0, 8))}>⏱</button></div></label>
          </div>
          <div className="nf2-card">
            <div className="nf2-card-t">💵 Duplicata</div>
            <label className="nf2-c"><span>Documento</span><input value={dv.documento ?? ''} readOnly={ro || !dup} onChange={(e) => setDupDraft({ ...dupDraft, documento: e.target.value })} aria-label="Documento" /></label>
            <label className="nf2-c"><span>Vencimento</span><input type="date" value={String(dv.vencto ?? '').slice(0, 10)} readOnly={ro || !dup} onChange={(e) => setDupDraft({ ...dupDraft, vencto: e.target.value })} aria-label="Vencimento" /></label>
            <label className="nf2-c"><span>Valor da duplicata</span><Num valor={dv.valor} ro={ro || !dup} onMudar={(n) => setDupDraft({ ...dupDraft, valor: n })} max={2} /></label>
            <div className="nfe-nav">
              <button type="button" title="Anterior" disabled={dupIdx <= 0} onClick={() => { setDupIdx(dupIdx - 1); setDupDraft({}); }}>◀</button>
              <button type="button" title="Próxima" disabled={dupIdx >= dups.length - 1} onClick={() => { setDupIdx(dupIdx + 1); setDupDraft({}); }}>▶</button>
              <button type="button" className="gr" title="Gravar" disabled={!Object.keys(dupDraft).length || ocupado} onClick={salvarDup}>✔ <span>Gravar</span></button>
              <button type="button" className="cc" title="Cancelar edição" disabled={!Object.keys(dupDraft).length} onClick={() => setDupDraft({})}>✖ <span>Cancelar</span></button>
              <button type="button" title="Atualizar" disabled={!nota} onClick={() => nota && carregarDups(nota.id)}>⟳</button>
              <span className="info">{dups.length ? `${dupIdx + 1}/${dups.length}` : '0/0'}</span>
            </div>
          </div>
        </aside>

        <div className="nfe-direita">

          {aba !== 'nfe' && <div className="nf2-volta"><button type="button" className="nf2-b" onClick={() => setAba('nfe')}>◀ Voltar às notas</button><b>{aba === 'cfg' ? '⚙ Emitente, ambiente e certificado' : '📡 Envio/Resposta da API'}</b></div>}
          {aba === 'nfe' && (
            <div className="nfe-centro">

              {(
                <>
                  <div className="nf2-gwrap">
                    {menuFiltro && (() => {
                      const col = cols.find((c) => c[0] === menuFiltro.k); if (!col) return null;
                      const k = col[0]; const contagem = new Map();
                      for (const r of linhasAll ?? []) { const t = textoCelula(r, col); contagem.set(t, (contagem.get(t) ?? 0) + 1); }
                      const bruto = col[2] === 'm' ? [...contagem.keys()].sort((a, b) => Number(a.replace(/\./g, '').replace(',', '.')) - Number(b.replace(/\./g, '').replace(',', '.'))) : [...contagem.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
                      const q = menuFiltro.busca.trim().toLowerCase(); const vals = q ? bruto.filter((t) => t.toLowerCase().includes(q)) : bruto;
                      const marc = filtrosCol[k]; const todos = !marc;
                      const aplica = (set) => setFiltrosCol((f) => { const n = { ...f }; if (!set || set.size === bruto.length) delete n[k]; else n[k] = set; return n; });
                      return (
                        <div className="nf2-fc-pop" style={{ position: 'fixed', left: menuFiltro.x, top: menuFiltro.y }}>
                          <input autoFocus placeholder="Buscar valor…" value={menuFiltro.busca} onChange={(e) => setMenuFiltro((m) => ({ ...m, busca: e.target.value }))} />
                          <label className="todos"><input type="checkbox" checked={todos} onChange={() => aplica(todos ? new Set() : null)} /> (Todos)</label>
                          <div className="nf2-fc-lista">
                            {vals.slice(0, 300).map((t) => <label key={t}><input type="checkbox" checked={todos || marc.has(t)} onChange={() => { const base = new Set(todos ? bruto : marc); if (base.has(t)) base.delete(t); else base.add(t); aplica(base); }} /> <span>{t}</span> <em>{contagem.get(t)}</em></label>)}
                            {vals.length > 300 && <small>…mais {vals.length - 300}; use a busca</small>}
                            {!vals.length && <small>Nenhum valor</small>}
                          </div>
                          <div className="nf2-fc-bt"><button type="button" onClick={() => { if (q) aplica(new Set(vals)); setMenuFiltro(null); }}>{q ? 'Só os encontrados' : 'Fechar'}</button><button type="button" onClick={() => { setFiltrosCol({}); setMenuFiltro(null); }} disabled={!Object.keys(filtrosCol).length}>Limpar todos os filtros</button></div>
                        </div>
                      );
                    })()}
                    {menuFiltro && <div className="nf2-veu" onClick={() => setMenuFiltro(null)} style={{ background: 'transparent' }} />}
                    {menuCols && <div className="nf2-cols-pop" style={{ position: 'fixed', left: menuCols.x, top: menuCols.y }} onMouseLeave={() => setMenuCols(null)}>{GRADE_OPCIONAIS.map(([k, r]) => <label key={k}><input type="checkbox" checked={extras.includes(k)} onChange={() => alternaCol(k)} /> {r}</label>)}</div>}
                  <div className="nfe-grade rolagem" ref={jn.ref} onScroll={jn.onScroll} style={{ height: altGrade }}>
                    <table className="grade">
                      <thead><tr><th className="ind" /><th className="nf2-chk"><input type="checkbox" checked={todosMarcados} onChange={marcarTodas} disabled={!linhas?.length} aria-label="Marcar todas" title="Marcar / desmarcar todas" /></th><th className="nf2-ic"><button type="button" className="nf2-colbt" title="Escolher as colunas da grade" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenuCols((m) => (m ? null : { x: r.left, y: r.bottom + 2 })); }}>☰</button><button type="button" className={`nf2-colbt${aba === 'cfg' ? ' on' : ''}`} title="Emitente, ambiente e certificado (clique de novo para voltar às notas)" onClick={() => setAba(aba === 'cfg' ? 'nfe' : 'cfg')}>⚙</button><button type="button" className={`nf2-colbt${aba === 'resp' ? ' on' : ''}`} title="Última requisição/resposta da API (clique de novo para voltar às notas)" onClick={() => setAba(aba === 'resp' ? 'nfe' : 'resp')}>📡</button></th>{cols.map(([k, r, t, w]) => <th key={k} style={{ minWidth: w }} className={t === 'm' ? 'ord n' : 'ord'} aria-sort={ordem?.k === k ? (ordem.dir === 'asc' ? 'ascending' : 'descending') : 'none'} title="Clique para ordenar (clique de novo inverte; terceiro clique volta à ordem original)" onClick={() => ordenaPor(k)}>{r}{ordem?.k === k ? (ordem.dir === 'asc' ? ' ▲' : ' ▼') : ''}<button type="button" className={`nf2-fc${filtrosCol[k] ? ' on' : ''}`} title={filtrosCol[k] ? 'Filtro ativo nesta coluna' : 'Filtro rápido: escolher os valores desta coluna'} onClick={(e) => { e.stopPropagation(); const b = e.currentTarget.getBoundingClientRect(); setMenuFiltro((m) => (m?.k === k ? null : { k, x: Math.min(b.left, window.innerWidth - 260), y: b.bottom + 2, busca: '' })); }}>▾</button></th>)}</tr></thead>
                      <tbody>
                        {jn.acima > 0 && <tr className="cd-esp" style={{ height: jn.acima }}><td colSpan={cols.length + 2} /></tr>}
                        {(linhas ?? []).slice(jn.ini, jn.fim).map((r, k) => <LinhaNota key={r.id} cols={cols} r={r} i={jn.ini + k} sel={marcados.has(r.id) || foco === r.id} marc={marcados.has(r.id)} foco={foco === r.id} onClick={clicar} onMarcar={marcar} onModal={abreModal} onZap={zapLinha} onApagar={apagarLinha} onEmail={emailLinha} onDanfe={danfeLinha} />)}
                        {jn.abaixo > 0 && <tr className="cd-esp" style={{ height: jn.abaixo }}><td colSpan={cols.length + 2} /></tr>}
                        {linhas && linhas.length === 0 && <tr className="semlinha"><td colSpan={cols.length + 3} className="vazio">&lt;Não há notas para este filtro&gt;</td></tr>}
                      </tbody>
                      <tfoot><tr>
                        <td className="ind" /><td /><td />{cols.map(([k, , t]) => <td key={k} className={t === 'm' ? 'n' : ''}>{k === 'status_e' ? <><b>{linhas?.length ?? 0}</b>{(linhas?.length ?? 0) >= LIMITE_LISTA && <span className="nf2-lim" title={`Mostrando as ${LIMITE_LISTA} notas mais recentes do filtro. Refine o período para ver as demais.`}>+</span>}</> : k === 'nf_valor_total' ? <b>{fmtBr(totalNF, 2)}</b> : ''}</td>)}
                      </tr></tfoot>
                    </table>
                  </div>
                  </div>
                  <div className="nfe-split" role="separator" aria-orientation="horizontal" title="Arraste para redimensionar"
                    onMouseDown={(e) => { const y0 = e.clientY; const h0 = altGrade; const mv = (m) => setAltGrade(Math.max(80, Math.min(600, h0 + m.clientY - y0))); const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); }; window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up); }} />
                  <div className="nfe-sub inferior" role="tablist">
                    <button role="tab" aria-selected className="on">Ítens da NFe</button>
                  </div>

                  {sub === 'itens' && (
                    <div className="nfe-itens">
                      <div className="rolagem nfe-itens-grade" tabIndex={0} onKeyDown={(e) => {
                        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || !itens.length) return;
                        e.preventDefault();
                        const i0 = Math.max(0, itens.findIndex((x) => x.id === itemSel));
                        const j = e.key === 'ArrowDown' ? Math.min(itens.length - 1, i0 + 1) : e.key === 'ArrowUp' ? Math.max(0, i0 - 1) : e.key === 'Home' ? 0 : itens.length - 1;
                        setItemSel(itens[j].id);
                        const tr = e.currentTarget.querySelectorAll('tbody tr')[j]; tr?.scrollIntoView({ block: 'nearest' });
                      }}>
                        <table className="grade tb-itens-nfe">
                          <thead><tr><th className="ind" />{ITEM_COLS.map(([k, r, t, w]) => <th key={k} style={{ minWidth: w }} className={t ? 'n' : ''}>{r}</th>)}</tr></thead>
                          <tbody>
                            {itens.map((i) => <LinhaItem key={i.id} i={i} sel={itemSel === i.id} onSel={setItemSel} editavel={!!nota && !ocupado} onGravaOc={gravaOc} />)}
                            {itens.length === 0 && <tr className="semlinha"><td colSpan={ITEM_COLS.length + 1} className="vazio">&lt;Sem itens&gt;</td></tr>}
                          </tbody>
                          <tfoot><tr><td className="ind" />{ITEM_COLS.map(([k]) => <td key={k} className={k === 'preco_total' ? 'n' : ''}>{k === 'preco_total' ? <b>{fmtBr(totalItens, 2)}</b> : ''}</td>)}</tr></tfoot>
                        </table>
                      </div>

                      {/* Ficha do item: tudo à vista, agrupado por assunto (antes: 5 abas com campos posicionados e repetidos) */}
                      <div className="nfe-p5 fi">
                        <div className="nfe-p5-tabs" role="tablist">
                          {[['produto', '📦 Produto'], ['trib', '🏷 Tributos'], ['dest', '👤 Destinatário']].map(([k, r]) => <button key={k} role="tab" aria-selected={itemTab === k} className={itemTab === k ? 'on' : ''} onClick={() => setItemTab(k)}>{r}</button>)}
                        </div>
                        <div className="fi-rolagem">
                          {itemTab === 'dest' && <section className="fi-sec">
                            <h5>👤 Dados do destinatário <small>{ro ? '(nota já emitida: somente leitura)' : '(grave no ✔ Gravar abaixo)'}</small></h5>
                            <div className="fi-grid">
                              <label className="fi-c s2"><span>Razão social / Nome</span><input value={v.cliente_razao_social ?? ''} readOnly={ro} onChange={(e) => ed('cliente_razao_social', e.target.value)} /></label>
                              <label className="fi-c"><span>CNPJ / CPF</span><input value={v.cliente_cnpj ?? ''} readOnly={ro} onChange={(e) => ed('cliente_cnpj', e.target.value)} /></label>
                              <label className="fi-c"><span>Inscrição estadual</span><input value={v.cliente_ie ?? ''} readOnly={ro} onChange={(e) => ed('cliente_ie', e.target.value)} /></label>
                              <label className="fi-c s2"><span>Endereço</span><input value={v.cliente_endereco ?? ''} readOnly={ro} onChange={(e) => ed('cliente_endereco', e.target.value)} /></label>
                              <label className="fi-c"><span>Nº</span><input value={v.cliente_endereco_numero ?? ''} readOnly={ro} onChange={(e) => ed('cliente_endereco_numero', e.target.value)} /></label>
                              <label className="fi-c"><span>Bairro</span><input value={v.cliente_bairro ?? ''} readOnly={ro} onChange={(e) => ed('cliente_bairro', e.target.value)} /></label>
                              <label className="fi-c"><span>Cidade</span><input value={v.cliente_cidade ?? ''} readOnly={ro} onChange={(e) => ed('cliente_cidade', e.target.value)} /></label>
                              <label className="fi-c"><span>UF</span><input value={v.cliente_uf ?? ''} maxLength={2} readOnly={ro} onChange={(e) => ed('cliente_uf', e.target.value)} /></label>
                              <label className="fi-c"><span>CEP</span><input value={v.cliente_cep ?? ''} readOnly={ro} onChange={(e) => ed('cliente_cep', e.target.value)} /></label>
                              <label className="fi-c"><span>Telefone</span><input value={v.cliente_fone ?? ''} readOnly={ro} onChange={(e) => ed('cliente_fone', e.target.value)} /></label>
                            </div>
                            <h5>📍 Local de entrega</h5>
                            <div className="fi-grid">
                              <label className="fi-c s2"><span>Endereço</span><input value={v.entrega_endereco ?? ''} readOnly={ro} onChange={(e) => ed('entrega_endereco', e.target.value)} /></label>
                              <label className="fi-c"><span>Nº</span><input value={v.entrega_numero ?? ''} readOnly={ro} onChange={(e) => ed('entrega_numero', e.target.value)} /></label>
                              <label className="fi-c"><span>Bairro</span><input value={v.entrega_bairro ?? ''} readOnly={ro} onChange={(e) => ed('entrega_bairro', e.target.value)} /></label>
                              <label className="fi-c"><span>Cidade</span><input value={v.entrega_cidade ?? ''} readOnly={ro} onChange={(e) => ed('entrega_cidade', e.target.value)} /></label>
                              <label className="fi-c"><span>UF</span><input value={v.entrega_uf ?? ''} maxLength={2} readOnly={ro} onChange={(e) => ed('entrega_uf', e.target.value)} /></label>
                              <label className="fi-c"><span>CEP</span><input value={v.entrega_cep ?? ''} readOnly={ro} onChange={(e) => ed('entrega_cep', e.target.value)} /></label>
                            </div>
                            {!ro && <div className="fi-acoes"><button type="button" className="bt prim" disabled={!sujo || ocupado} onClick={salvar}>✔ Gravar destinatário</button> <button type="button" className="bt" disabled={!sujo} onClick={() => setDraft({})}>✖ Cancelar</button></div>}
                          </section>}
                          {!item && itemTab !== 'dest' && <p className="vazio">Sem item.</p>}
                          {item && (<>
                            {itemTab === 'produto' && <section className="fi-sec">
                              <h5>📦 Produto <small>{iv.produto_codigo ?? ''}</small></h5>
                              <div className="fi-grid">
                                <label className="fi-c s2"><span>Descrição</span><input value={iv.produto_descricao ?? ''} readOnly={ro} onChange={(e) => edi('produto_descricao', e.target.value)} /></label>
                                <div className="fi-c"><span>NCM</span><NcmCampo valor={iv.produto_ncm} aoMudar={(x) => edi('produto_ncm', x)} desabilitado={ro} /><DoTributo atual={iv.produto_ncm} trib={trib} valor={trib?.ncm} norm={ncmTrib8} liberado /></div>
                                <label className="fi-c"><span>UN</span><input value={iv.un ?? ''} readOnly={ro} onChange={(e) => edi('un', e.target.value)} /></label>
                                <label className="fi-c s2"><span>EAN</span><input value={iv.produto_ean ?? ''} readOnly={ro} onChange={(e) => edi('produto_ean', e.target.value)} /></label>
                                <label className="fi-c"><span>Qtde</span><Num valor={iv.qtde} dec={3} ro={ro} onMudar={(n) => edi('qtde', n)} /></label>
                                <label className="fi-c"><span>Preço unit.</span><Num valor={iv.preco} dec={2} max={5} ro={ro} onMudar={(n) => edi('preco', n)} /></label>
                                <label className="fi-c"><span>Preço total</span><Num valor={itemDraft.qtde !== undefined || itemDraft.preco !== undefined ? Math.round(Number(iv.qtde) * Number(iv.preco) * 100) / 100 : iv.preco_total} ro /></label>
                                <label className="fi-c"><span>Nº AF (acordo)</span><input value={iv.ordem_compra ?? ''} readOnly={ro} onChange={(e) => edi('ordem_compra', e.target.value)} /></label>
                                <label className="fi-c"><span>Nº item</span><input value={iv.item ?? ''} readOnly={ro} onChange={(e) => edi('item', e.target.value)} /></label>
                              </div>
                            </section>}
                            {itemTab === 'trib' && <section className="fi-sec fi-trib fi-compacto">
                              {!trib && <p className="vazio">Item sem código de tributação (id_tributo): a nota não poderá ser autorizada.</p>}
                              <div className="fi-grid">
                                <label className="fi-c" title="id_tributo (tb_tributos) — vale para todos os itens com este código"><span>Tributo (id)</span><input value={iv.id_tributo ?? ''} readOnly={ro} onChange={(e) => edi('id_tributo', e.target.value)} /></label>
                                {trib && COMPACTOS.map(([k, rot, dica]) => <label key={k} className="fi-c" title={dica}><span>{rot}</span><input value={tv[k] ?? ''} onChange={(e) => setTribDraft({ ...tribDraft, [k]: e.target.value })} /></label>)}
                              </div>
                              <div className="fi-grid fi-calc" title="Calculado a partir do tributo; recalculado ao gravar o item e na autorização">
                                <label className="fi-c"><span>CFOP item</span><input value={iv.cfop_codigo ?? ''} readOnly={ro} onChange={(e) => edi('cfop_codigo', e.target.value)} title="Pode diferir do CFOP do tributo conforme a operação" /></label>
                                {(simplesNota || txt1(iv.csosn)) && <label className="fi-c"><span>CSOSN</span><input value={iv.csosn ?? ''} readOnly={ro} onChange={(e) => edi('csosn', e.target.value)} /></label>}
                                <label className="fi-c"><span>vBC ICMS</span><Num valor={iv.icms_base_calculo} ro /></label>
                                <label className="fi-c"><span>vICMS</span><Num valor={iv.icms_valor} ro /></label>
                                <label className="fi-c"><span>vPIS</span><Num valor={iv.pis_valor} ro /></label>
                                <label className="fi-c"><span>vCOFINS</span><Num valor={iv.cofins_valor} ro /></label>
                                <label className="fi-c"><span>Tot. tributos</span><Num valor={iv.valor_trib_prod} ro /></label>
                              </div>
                              {trib && <button type="button" className="bt fi-grava" title="Vale para todos os itens que usam este código de tributação" disabled={!Object.keys(tribDraft).length || ocupado} onClick={salvarTrib}>✔ Gravar tributo</button>}
                            </section>}
                          </>)}
                        </div>
                        <Nav info={itens.length ? `Item ${itens.findIndex((i) => i.id === itemSel) + 1} de ${itens.length}` : 'Item 0 de 0'} botoes={[
                          { k: 'add', ic: '＋', dica: 'Novo item', on: novoItem, off: !pendente || ocupado },
                          { k: 'del', ic: '−', dica: 'Excluir item', on: excluirItem, off: !pendente || !item || ocupado },
                          { k: 'post', ic: '✔', dica: 'Gravar item', on: salvarItem, off: !itemSujo || ocupado },
                          { k: 'cancel', ic: '✖', dica: 'Cancelar edição do item', on: () => setItemDraft({}), off: !itemSujo },
                          { k: 'refresh', ic: '⟳', dica: 'Recarregar itens', on: () => nota && carregarItens(nota.id, true), off: !nota },
                          { k: 'doprod', ic: '📦', dica: 'Atualizar ESTE item com o cadastro do produto (descrição, UN, preço e tributação)', on: atualizaItemCadastro, off: !pendente || !item || ocupado },
                          { k: 'doprodt', ic: '📦＋', dica: 'Atualizar TODOS os itens da nota com o cadastro dos produtos', on: atualizaTodosCadastro, off: !pendente || !itens.length || ocupado },
                        ]} />
                      </div>
                    </div>
                  )}

                  {modalNota === 'corpo' && nota && (
                    <Modal titulo={`Dados do corpo da NFe ${nota.nfe_numero || ''}${refs.length ? ` · ${refs.length} ref.` : ''}`} onFechar={() => setModalNota(null)} largo>
                    <div className="nc">
                      <div className="nc-barra">
                        <div className="nc-acoes">
                          <button type="button" className="nc-b" title="Destinatário: copia os dados de um cliente já faturado" disabled={!pendente || ocupado} onClick={destinatario}>👤 Destinatário</button>
                          <button type="button" className="nc-b prim" disabled={!sujo || ocupado} onClick={salvar}>💾 Salvar</button>
                          <button type="button" className="nc-b" disabled={!sujo} onClick={() => setDraft({})}>↩ Desfazer</button>
                          {sujo && <span className="nc-sujo">● alterações não salvas</span>}
                        </div>
                        {nota && <nav className="nc-nav" aria-label="Seções">{[...gruposCorpo, { id: 'ref', icone: '🔗', titulo: `${devSemRef || devComErro ? '⚠ ' : ''}NFe referenciada${refs.length ? ` (${refs.length})` : ''}` }].map((g) => <button type="button" key={g.id} onClick={(e) => { const c = e.currentTarget.closest('.nc').querySelector('.nc-corpo'); const el = c.querySelector(`#nc-${g.id}`); if (el) c.scrollTo({ top: el.offsetTop - c.offsetTop - 6, behavior: 'smooth' }); }}>{g.icone} {g.titulo}</button>)}</nav>}
                      </div>
                      <div className="nc-corpo">
                        {!nota && <p className="vazio">Selecione uma nota.</p>}
                        {nota && gruposCorpo.map((g) => (
                          <section className="nc-sec" id={`nc-${g.id}`} key={g.id}>
                            <h4><i aria-hidden="true">{g.icone}</i>{g.titulo}</h4>
                            <div className="nc-grid">
                              {g.campos.map(([k, r, t], i) => {
                                const somenteLeitura = ro || t === 'ro' || t === 'rom' || t === 'memo-ro';
                                const val = v[k];
                                const cls = `nc-c${somenteLeitura ? ' ro' : ''}${t === 'rom' ? ' total' : ''}`;
                                if (t === 'chk') return (
                                  <label key={i} className="nc-chave" style={{ gridColumn: 'span 4' }}>
                                    <input type="checkbox" checked={temMarca(val)} disabled={somenteLeitura} onChange={(e) => ed(k, e.target.checked ? 'True' : 'False')} /><i aria-hidden="true" />{r}
                                  </label>
                                );
                                if (admin && (k === 'nfe_numero' || k === 'status_e')) { // administrador: corrige número/status em qualquer status (grava na hora, com confirmação)
                                  const campoNs = k === 'nfe_numero' ? 'numero' : 'status';
                                  return (
                                    <label key={i} className="nc-c" style={{ gridColumn: k === 'nfe_numero' ? 'span 4' : 'span 12' }}><span>{r} <small>(administrador)</small></span>
                                      <span style={{ display: 'flex', gap: 6 }}>
                                        {k === 'nfe_numero'
                                          ? <input type="number" min="0" style={{ flex: 1 }} value={ns.numero} onChange={(e) => setNs({ ...ns, numero: e.target.value })} />
                                          : <select style={{ flex: 1 }} value={ns.status} onChange={(e) => setNs({ ...ns, status: e.target.value })}>{['PENDENTE', 'AUTORIZADA', 'CANCELADA', 'INUTILIZADA', 'DEVOLVIDA', 'REJEITADA'].map((x) => <option key={x} value={x}>{rotuloStatus(x)}</option>)}</select>}
                                        <button type="button" className="nc-b prim" disabled={!nsMudou || ocupado || ns.numero === ''} title="Grava o número e o status mostrados" onClick={gravarNumStatus}>Gravar</button>
                                        <button type="button" className="nc-b" disabled={!nsMudou} onClick={() => setNs({ numero: nota.nfe_numero ?? '', status: nota.status_e ?? '' })}>↩</button>
                                      </span>
                                    </label>
                                  );
                                }
                                if (k === 'nfe_xml_file' || k === 'nfe_pdf_file' || k === 'nfe_xml_app' || k === 'nfe_pdf_app') { // editável sempre: corrige o apontamento quando o DANFE não imprime
                                  const atual = nota[k] ?? ''; const val2 = arqDraft[k] ?? atual; const mudou = val2 !== atual;
                                  return (
                                    <label key={i} className="nc-c" style={{ gridColumn: 'span 12' }}><span>{r} <small>{k.endsWith('_app') ? '(usado pelo app novo)' : '(só o sistema antigo usa)'}</small></span>
                                      <span style={{ display: 'flex', gap: 6 }}>
                                        <input type="text" style={{ flex: 1 }} value={val2} onChange={(e) => setArqDraft((d) => ({ ...d, [k]: e.target.value }))} />
                                        <button type="button" className="nc-b prim" disabled={!mudou || ocupado} onClick={() => acao(async () => { await api.put(`/nfe/${nota.id}/arquivos`, { [k]: val2 }); setArqDraft((d) => { const n2 = { ...d }; delete n2[k]; return n2; }); cacheDet.current.clear(); recarregaDetalhe.current?.(nota.id); notificar('ok', 'Caminho gravado. O valor anterior ficou na Auditoria.'); })}>Gravar</button>
                                        <button type="button" className="nc-b" disabled={!mudou} onClick={() => setArqDraft((d) => { const n2 = { ...d }; delete n2[k]; return n2; })}>↩</button>
                                        {k === 'nfe_xml_app' && <label className="nc-b" style={{ cursor: 'pointer' }} title="Escolha a PASTA onde estão os XMLs neste computador (ex.: …/Arqs/NFe/202007): o app procura a chave desta nota e anexa só esse arquivo">📁 Escolher pasta e buscar pela chave<input type="file" hidden webkitdirectory="" directory="" multiple onChange={(e) => {
                                          const fs = Array.from(e.target.files ?? []); e.target.value = ''; if (!fs.length) return;
                                          const pasta = (fs[0].webkitRelativePath || '').split('/')[0] || 'pasta escolhida';
                                          acao(async () => {
                                            const r = await achaXmlNaPasta(fs, nota.nfe_chave);
                                            if (r.erro) { mensagem('erro', r.erro, { timeOut: 20000 }); return; }
                                            if (!r.arquivo) { mensagem('erro', `Não achei a chave ${nota.nfe_chave} na pasta "${pasta}": olhei ${r.vistos} arquivos (${r.xmls} .xml${r.lidos ? `, ${r.lidos} abertos para conferir o conteúdo` : ''}). Confira se escolheu a pasta do mês certo (a data da emissão é ${String(nota.data_emissao ?? '').slice(0, 10)}) — o XML fica em …/NFe/aaaamm/NFe — ou escolha uma pasta acima (ex.: …/Arqs/NFe) para varrer todos os meses.`, { timeOut: 30000, extendedTimeOut: 10000 }); return; }
                                            const b64 = await new Promise((ok, ko) => { const rd = new FileReader(); rd.onload = () => ok(String(rd.result).split(',')[1] ?? ''); rd.onerror = () => ko(new Error('Não consegui ler o arquivo.')); rd.readAsDataURL(r.arquivo); });
                                            await api.post(`/nfe/${nota.id}/xml-upload`, { xml_b64: b64 });
                                            audita('XML achado em pasta do computador e anexado', { entidade: 'nfe', idRegistro: nota.id, tela: 'NFe', detalhes: { arquivo: r.arquivo.name, como: r.como, pasta } });
                                            cacheDet.current.clear(); recarregaDetalhe.current?.(nota.id);
                                            notificar('ok', `Achei ${r.arquivo.name} (${r.como}) e anexei à nota. Tente imprimir o DANFE de novo.`);
                                          });
                                        }} /></label>}
                                        {k === 'nfe_xml_app' && <button type="button" className="nc-b" disabled={ocupado} title="Procura o XML no servidor: cole o caminho completo ou deixe vazio para procurar pela chave da nota" onClick={async () => {
                                          const c = await entrada('Caminho completo do XML no servidor (ex.: /home/sanches/levpao/Arqs/NFe/202007/NFe/<chave>-nfe.xml). Deixe vazio para procurar pela chave da nota nas pastas do servidor:', ''); if (c === null) return;
                                          acao(async () => { const r = await api.post(`/nfe/${nota.id}/xml-caminho`, { caminho: c.trim() }); audita('XML buscado no servidor', { entidade: 'nfe', idRegistro: nota.id, tela: 'NFe', detalhes: { caminho: c.trim() || '(pela chave)' } }); cacheDet.current.clear(); recarregaDetalhe.current?.(nota.id); notificar('ok', `XML achado${c.trim() ? '' : ' pela chave'} e anexado. Tente imprimir o DANFE de novo.`); });
                                        }}>📂 Buscar XML no servidor</button>}
                                        {k === 'nfe_xml_app' && <label className="nc-b" style={{ cursor: 'pointer' }} title="Escolha o XML autorizado (…-nfe.xml) no seu computador: o DANFE passa a sair dele quando a API não tem a nota">📎 Anexar XML<input type="file" accept=".xml,text/xml" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const rd = new FileReader(); rd.onload = () => acao(async () => { await api.post(`/nfe/${nota.id}/xml-upload`, { xml_b64: String(rd.result).split(',')[1] ?? '' }); cacheDet.current.clear(); recarregaDetalhe.current?.(nota.id); notificar('ok', 'XML anexado. Tente imprimir o DANFE de novo.'); }); rd.readAsDataURL(f); }} /></label>}
                                        {k === 'nfe_xml_app' && ['AUTORIZADA', 'CANCELADA'].includes(nota.status_e) && <button type="button" className="nc-b" disabled={ocupado} title="Envia o XML autorizado à API para ela registrar a nota e gerar o DANFE no layout aceito" onClick={() => acao(async () => { const r = await api.post(`/nfe/${nota.id}/registrar-na-api`, {}); cacheDet.current.clear(); recarregaDetalhe.current?.(nota.id); notificar(r.ok ? 'ok' : 'aviso', r.ok ? 'Nota registrada na API e DANFE atualizado.' : `A API recebeu o XML mas não entregou o DANFE (${r.arquivos?.pdf}).`); })}>🔗 Registrar na API</button>}
                                        {k === 'nfe_xml_app' && ['AUTORIZADA', 'CANCELADA'].includes(nota.status_e) && <button type="button" className="nc-b" disabled={ocupado} title="Baixa de novo o XML e o DANFE da API para os campos do sistema novo, sem mexer no N: do sistema antigo" onClick={() => acao(async () => { const r = await api.post(`/nfe/${nota.id}/refazer-arquivos`, {}); cacheDet.current.clear(); recarregaDetalhe.current?.(nota.id); notificar(r.ok ? 'ok' : 'aviso', r.ok ? 'Arquivos do app refeitos a partir da API.' : `Não consegui refazer tudo (xml: ${r.arquivos?.xml}; pdf: ${r.arquivos?.pdf}). O que havia foi mantido.`); })}>♻ Refazer pela API</button>}
                                      </span>
                                    </label>
                                  );
                                }
                                let ctl;
                                if (t === 'num') ctl = <Num valor={val} ro={somenteLeitura} onMudar={(n) => ed(k, n)} />;
                                else if (t === 'rom') ctl = <Num valor={val} ro dec={2} />;
                                else if (t === 'memo' || t === 'memo-ro') ctl = <textarea rows={2} readOnly={somenteLeitura} value={val ?? ''} onChange={(e) => ed(k, e.target.value)} />;
                                else if (t === 'mov') ctl = <select disabled={somenteLeitura} value={String(val ?? '1')} onChange={(e) => ed(k, e.target.value)}><option value="0">Entrada</option><option value="1">Saída</option></select>;
                                else ctl = <input type={t === 'date' ? 'date' : t === 'time' ? 'time' : 'text'} step={t === 'time' ? 1 : undefined} readOnly={somenteLeitura} value={t === 'date' ? String(val ?? '').slice(0, 10) : t === 'time' ? String(val ?? '').slice(0, 8) : val ?? ''} onChange={(e) => ed(k, e.target.value)} />;
                                return <label key={i} className={cls} style={{ gridColumn: `span ${larguraCampo(k, r, t)}` }}><span>{r}</span>{ctl}</label>;
                              })}
                            </div>
                          </section>
                        ))}
                        {nota && (
                          <section className="nc-sec" id="nc-ref">
                            <h4><i aria-hidden="true">🔗</i>NFe referenciada <small>({refs.length})</small>
                              <span className="nc-ref-acoes">
                                {!refEditando && <button type="button" className="nc-b" disabled={!pendente || ocupado} onClick={novaRef}>＋ Nova</button>}
                                {refEditando && <button type="button" className="nc-b prim" disabled={ocupado} onClick={salvarRef}>💾 Salvar referência</button>}
                                {refEditando && <button type="button" className="nc-b" onClick={() => setRefDraft({})}>↩ Desfazer</button>}
                                {ref && !refEditando && <button type="button" className="nc-b perigo" disabled={!pendente || ocupado} onClick={apagarRef}>🗑 Excluir</button>}
                              </span>
                            </h4>
                            {['DEVOLVIDA', 'DEVOLVIDO'].includes(nota.status_e) && analise && !analise.devolucoes.some((d) => ['AUTORIZADA', 'PENDENTE'].includes(d.status)) && (
                              <div className="nc-dev" role="group" aria-label="Nota devolvida sem devolução">
                                <div className="nc-dev-card erro">
                                  <b>⚠ Marcada como DEVOLVIDA, mas sem nota de devolução autorizada</b>
                                  <button type="button" className="nc-b" style={{ marginLeft: 8 }} disabled={ocupado} onClick={() => acao(async () => { if (!(await confirmar('Esta nota não tem devolução autorizada nem pendente.\n\nVoltar o status para AUTORIZADA?'))) return; await api.post(`/nfe/${nota.id}/desfazer-devolvida`, {}); cacheDet.current.clear(); recarregaDetalhe.current?.(nota.id); notificar('ok', 'Nota voltou a AUTORIZADA.'); })}>↩ Voltar para AUTORIZADA</button>
                                </div>
                              </div>
                            )}
                            {analise?.devolucoes?.length > 0 && (
                              <div className="nc-dev" role="group" aria-label="Devoluções desta nota">
                                {analise.devolucoes.map((d) => (
                                  <div key={d.id} className="nc-dev-card aviso">
                                    <b>↩ Devolução gerada</b> <span>NF {d.numero || `interna ${d.id}`}{d.serie ? `/${d.serie}` : ''} · {d.emissao} · {d.status}</span>
                                    <button type="button" className="nc-b" style={{ marginLeft: 8 }} disabled={ocupado} onClick={() => verOriginal(d.id)}>🔍 Ver devolução</button>
                                  </div>
                                ))}
                              </div>
                            )}
                            {analise?.devolucao && (
                              <div className="nc-dev" role="group" aria-label="Conferência da NF-e original">
                                {devSemRef && <p className="nc-dev-erro">⛔ Devolução sem NFe referenciada: a SEFAZ rejeita. Escolha abaixo a nota original do cliente (ou use ＋ Nova e digite a chave).</p>}
                                {analise.analises.map((a) => (
                                  <div key={a.chave} className={`nc-dev-card ${a.erros.length ? 'erro' : a.avisos.length ? 'aviso' : 'ok'}`}>
                                    <b>{a.erros.length ? '✖' : a.avisos.length ? '⚠' : '✔'} …{a.chave.slice(-9)}</b>
                                    {a.original ? <span> NF {a.original.numero}{a.original.serie ? `/${a.original.serie}` : ''} · {a.original.emissao} · {a.original.cliente} · {a.original.status}</span> : <span> não localizada na base</span>}
                                    {a.original && <button type="button" className="nc-b" style={{ marginLeft: 8 }} disabled={ocupado} onClick={() => verOriginal(a.original.id)}>🔍 Ver nota original</button>}
                                    {a.erros.map((e) => <div key={e} className="nc-dev-erro">⛔ {e}</div>)}
                                    {a.avisos.map((e) => <div key={e} className="nc-dev-aviso">⚠ {e}</div>)}
                                  </div>
                                ))}
                                {pendente && analise.candidatas.length > 0 && (
                                  <details className="nc-outros" open={devSemRef}><summary>Notas do mesmo cliente ({analise.candidatas.length}) — escolher a original</summary>
                                    <ul className="nc-dev-cand">
                                      {analise.candidatas.map((c) => (
                                        <li key={c.id}><span>NF {c.numero}{c.serie ? `/${c.serie}` : ''} · {c.emissao} · {c.status}</span>
                                          <button type="button" className="nc-b" disabled={ocupado || refs.some((r) => chaveRef(r) === c.chave)} onClick={() => usarCandidata(c)}>{refs.some((r) => chaveRef(r) === c.chave) ? '✔ em uso' : 'Usar como referência'}</button></li>
                                      ))}
                                    </ul>
                                  </details>
                                )}
                              </div>
                            )}
                            {!ref ? <p className="nc-vazio">Nenhuma NFe referenciada. Use <b>＋ Nova</b> quando a nota referenciar outra (devolução, complementar, ajuste).</p> : (
                              <>
                                {refs.length > 1 && <div className="nc-refchips" role="tablist">{refs.map((r, i) => <button key={r.id} type="button" role="tab" aria-selected={i === refIdx} className={i === refIdx ? 'on' : ''} disabled={refEditando} onClick={() => setRefIdx(i)}>{r.refNFE ? `…${String(r.refNFE).slice(-9)}` : `Referência ${i + 1}`}</button>)}</div>}
                                <div className="nc-grid">
                                  <label className="nc-c" style={{ gridColumn: 'span 12' }}><span>Chave da NF-e referenciada (44 dígitos)</span><input readOnly={!pendente} maxLength={44} value={rv.refNFE ?? ''} onChange={(e) => setRefDraft({ ...refDraft, refNFE: e.target.value.replace(/\D/g, '') })} /></label>
                                </div>
                                <details className="nc-outros"><summary>Outros tipos de referência (NF modelo 1/1A, produtor rural, CT-e, cupom fiscal)</summary>
                                  <div className="nc-grid">
                                    {REF_LINHAS.filter(([k]) => k !== 'refNFE').map(([k, r]) => <label key={k} className="nc-c" style={{ gridColumn: `span ${['refCTe'].includes(k) ? 12 : 3}` }}><span>{r}</span><input readOnly={!pendente} value={rv[k] ?? ''} onChange={(e) => setRefDraft({ ...refDraft, [k]: e.target.value })} /></label>)}
                                  </div>
                                </details>
                              </>
                            )}
                          </section>
                        )}
                        {nota && !pendente && <p className="nfe-nota">🔒 Só notas PENDENTES podem ser editadas.</p>}
                      </div>
                    </div>
                    </Modal>
                  )}

                  {audit && <Modal titulo="Conferência dos tributos × últimos XMLs autorizados" onFechar={() => setAudit(null)} largo>
                    {audit.carregando ? <p>Lendo os XMLs…</p> : (<div className="nf2-audit">
                      <p><b>{audit.lidas}</b> XML(s) lidos de {audit.notas} nota(s) autorizada(s) · {audit.itens} itens · <b>{audit.ok}</b> produto(s) conferem com o código de tributação{audit.semArquivo ? ` · ${audit.semArquivo} nota(s) sem arquivo visível neste servidor` : ''}.</p>
                      {audit.produtos.length === 0 && audit.semTributo.length === 0 && <p>✔ Nenhuma divergência: o que foi transmitido bate com os códigos de tributação.</p>}
                      {audit.produtos.length > 0 && <table className="grade"><thead><tr><th>Produto</th><th>Trib.</th><th>Notas</th><th>Campo</th><th>Saiu no XML</th><th>No cadastro</th></tr></thead><tbody>
                        {audit.produtos.flatMap((p) => p.diferencas.map((d, i) => <tr key={`${p.codigo}-${d.campo}`}>{i === 0 && <><td rowSpan={p.diferencas.length}><b>{p.codigo}</b><br /><small>{p.descricao}</small></td><td rowSpan={p.diferencas.length}>{p.id_tributo}</td><td rowSpan={p.diferencas.length}>{p.notas}{p.variantes > 1 ? ` (${p.variantes} variações)` : ''}</td></>}<td>{d.campo}</td><td>{String(d.xml) || '—'}</td><td>{String(d.tributo) || '—'}</td></tr>))}
                      </tbody></table>}
                      {audit.semTributo.length > 0 && <p><b>Sem código de tributação:</b> {audit.semTributo.map((x) => `${x.codigo} (${x.motivo})`).join(', ')}</p>}
                    </div>)}
                  </Modal>}
                  {origem && <Modal titulo={`NFe ${origem.nota?.nfe_numero || ''} — ${rotuloStatus(origem.nota?.status_e)} (somente leitura)`} onFechar={() => setOrigem(null)} largo>
                    <div className="rolagem">
                      <p><b>{origem.nota?.cliente_razao_social}</b> · {origem.nota?.cliente_cnpj} · {rotuloStatus(origem.nota?.status_e)} · CFOP {origem.nota?.cfop_codigo}</p>
                      <p style={{ wordBreak: 'break-all' }}>Chave: {origem.nota?.nfe_chave || '—'}</p>
                      <table className="tabela"><thead><tr><th>Produto</th><th>Descrição</th><th>Qtde</th><th>Preço</th></tr></thead>
                        <tbody>{(origem.itens || []).map((i) => <tr key={i.id}><td>{i.produto_codigo}</td><td>{i.produto_descricao}</td><td>{i.qtde}</td><td>{i.preco ?? i.valor_unitario}</td></tr>)}</tbody></table>
                      <p><b>Total: {origem.nota?.nf_valor_total}</b></p>
                    </div>
                  </Modal>}
                  {modalNota === 'eventos' && nota && <Modal titulo={`Eventos da NFe ${nota.nfe_numero || ''}`} onFechar={() => setModalNota(null)} largo><div className="nfe-eventos rolagem"><EventosTabela eventos={eventos} nota={nota} onArquivo={(url) => abrirArquivo(url).catch((e) => notificar('erro', e.message))} onVerNota={(id, numero) => { if (numero) { abrirNfeEmNovaAba(numero); return; } setModalNota(null); verOriginal(id); }} /></div></Modal>}
                </>
              )}

              {subNfe === 'comanda' && (
                <Modal titulo={`Comandas da NFe ${nota?.nfe_numero || ''}`} onFechar={() => setSubNfe('nfe')} largo>
                <div className="nfe-comandas">
                  <div className="rolagem nfe-cmd-cab">
                    <table className="grade">
                      <thead><tr><th className="ind" /><th>Comanda</th><th>Status</th><th>Emissão</th><th>Usuário</th><th>Valor</th></tr></thead>
                      <tbody>
                        {comandas.map((c) => (
                          <tr key={c.id} className={`clicavel${comandaSel === c.id ? ' sel' : ''}`} onClick={() => setComandaSel(c.id)}>
                            <td className="ind">{comandaSel === c.id ? '▶' : ''}</td><td>{c.id}</td><td>{c.status}</td><td>{c.data_emissao ? brData(c.data_emissao) : ''}</td><td>{c.usuario}</td><td className="n">{fmtBr(c.vr_comanda, 2, 3)}</td>
                          </tr>
                        ))}
                        {comandas.length === 0 && <tr className="semlinha"><td colSpan={6} className="vazio">&lt;Nenhuma comanda ligada a esta nota&gt;</td></tr>}
                      </tbody>
                    </table>
                  </div>
                  <div className="rolagem nfe-cmd-itens">
                    <table className="grade">
                      <thead><tr><th>Produto</th><th>Qtde</th><th>Unitário</th><th>Total</th></tr></thead>
                      <tbody>
                        {comandaItens.map((i) => <tr key={i.id}><td>{i.descricao_generica}</td><td className="n">{fmtBr(i.new_qtde, 3)}</td><td className="n">{fmtBr(i.preco, 2, 3)}</td><td className="n">{fmtBr(i.vr_item, 2, 3)}</td></tr>)}
                        {comandaItens.length === 0 && <tr className="semlinha"><td colSpan={4} className="vazio">&lt;Sem itens&gt;</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>
                </Modal>
              )}
            </div>
          )}

          {aba === 'cfg' && cfg && (
            <div className="nfe-cfg nfe-cfg2">
              <div className="cf2-barra">
                <div className="cf2-tabs" role="tablist">{CFG_TABS.map(([r], i) => <button key={r} role="tab" aria-selected={cfgTab === i} className={cfgTab === i ? 'on' : ''} onClick={() => setCfgTab(i)}>{r}</button>)}</div>
                <span className={`cf2-estado${Object.keys(cfgDraft).length ? ' sujo' : ''}`}>{Object.keys(cfgDraft).length ? '● Alterações não gravadas' : '✔ Tudo gravado'}</span>
                <button type="button" className="bt cf2-gravar" disabled={!Object.keys(cfgDraft).length || ocupado} onClick={salvarCfg}>✔ Gravar</button>
                <button type="button" className="bt" disabled={!Object.keys(cfgDraft).length} onClick={() => setCfgDraft({})}>Desfazer</button>
              </div>
              {cfgTab === CFG_NFE && (() => {
                const amb = Number(cfgDraft.nfe_configuracoes_webservice_ambiente ?? cfg.nfe_configuracoes_webservice_ambiente) === 1 ? 1 : 2;
                const mudou = cfgDraft.nfe_configuracoes_webservice_ambiente !== undefined;
                return (
                  <div className="amb-escolha" role="radiogroup" aria-label="Ambiente de emissão">
                    <button type="button" role="radio" aria-checked={amb === 2} className={`amb-card hom${amb === 2 ? ' on' : ''}`} onClick={() => escolheAmbiente(2)}>
                      <b>🧪 HOMOLOGAÇÃO</b><span>Ambiente de testes. As notas não têm valor fiscal.</span>
                    </button>
                    <button type="button" role="radio" aria-checked={amb === 1} className={`amb-card prod${amb === 1 ? ' on' : ''}`} onClick={() => escolheAmbiente(1)}>
                      <b>🔴 PRODUÇÃO</b><span>Notas reais, autorizadas na SEFAZ, com valor fiscal.</span>
                    </button>
                    {mudou && <p className="amb-aviso">Ambiente alterado — clique em <b>Gravar</b> (acima) para valer.</p>}
                  </div>
                );
              })()}
              <div className="nfe-cfg-form">
                {CFG_TABS[cfgTab][1].map(([k, r, larg = 1, extra]) => {
                  const val = cfgDraft[k] ?? (k === 'email_senha' ? '' : cfg[k]) ?? '';
                  const set = (x) => setCfgDraft({ ...cfgDraft, [k]: x });
                  return (
                    <label key={k} className="nfe-campo" style={{ gridColumn: `span ${larg}` }}><span>{r}</span>
                      {Array.isArray(extra) ? (
                        <select value={String(val)} onChange={(e) => set(e.target.value)}>{extra.map((o) => { const [a, b] = o.split('|'); return <option key={o} value={a}>{b ?? a}</option>; })}</select>
                      ) : <input type={extra === 'date' ? 'date' : extra === 'senha' ? 'password' : extra === 'num' ? 'number' : 'text'} value={extra === 'date' ? String(val).slice(0, 10) : val} onChange={(e) => set(e.target.value)} />}
                    </label>
                  );
                })}
                {cfgTab === CFG_CERT && (
                  <div className="nfe-api nfe-cert">
                    <b>Certificado A1 e cadastro da empresa na API de NF-e</b>
                    <div className={`nfe-cert-st ${cert?.situacao ?? ''}`}>
                      {!cert && 'Consultando a API…'}
                      {cert && (<><strong>{{ ok: '✔ Pronto para emitir', sem_certificado: '⚠ Sem certificado A1 ativo', sem_empresa: '⚠ Empresa não cadastrada na API', sem_token: '✖ Token não configurado', api_fora: '✖ API inacessível', sem_cnpj: '⚠ CNPJ não informado', a3_offline: '✖ Agente A3 OFFLINE', erro: '✖ Erro' }[cert.situacao] ?? cert.situacao}</strong> — {cert.mensagem}</>)}
                      {cert?.empresa && <small>Empresa na API: {cert.empresa.razaoSocial} · CNPJ {cert.empresa.cnpj} · ambiente padrão {cert.empresa.ambientePadrao === 1 ? 'produção' : 'homologação'}</small>}
                    </div>
                    <div className="nfe-cert-form">
                      <label className="nfe-campo"><span>Arquivo do certificado A1 (.pfx / .p12)</span><input type="file" accept=".pfx,.p12" onChange={escolheArquivo} /></label>
                      <label className="nfe-campo"><span>Senha do certificado</span><input type="password" autoComplete="new-password" value={certSenha} onChange={(e) => setCertSenha(e.target.value)} /></label>
                      <button type="button" className="bt" disabled={ocupado || !certArq || !certSenha || Object.keys(cfgDraft).length > 0} title={Object.keys(cfgDraft).length ? 'Grave as configurações antes de enviar' : ''} onClick={enviarCert}>Enviar certificado</button>
                      <button type="button" className="bt" disabled={ocupado} onClick={carregarCert}>Atualizar status</button>
                    </div>
                    <small>Cadastra a empresa com os dados da aba Empresa e envia o A1 numa única chamada; certificado inválido não cria nada. Reenviar atualiza.</small>
                    <b className="nfe-a3-t">Certificado A3 (token/cartão) — assinatura pelo agente da máquina do token</b>
                    <div className={`nfe-a3-st ${cert?.a3?.certificadoId ? (cert.a3.online === true ? 'on' : cert.a3.online === false ? 'off' : 'nd') : 'nd'}`}>
                      <span className="led" />
                      {!cert?.a3?.certificadoId && <span>Nenhum A3 cadastrado neste sistema.</span>}
                      {cert?.a3?.certificadoId && <span><strong>{cert.a3.online === true ? 'Agente ONLINE' : cert.a3.online === false ? 'Agente OFFLINE' : 'Estado do agente desconhecido'}</strong>{cert.a3.nomeAgente ? ` · ${cert.a3.nomeAgente}` : ''}{cert.a3.ultimoContato ? ` · último contato ${String(cert.a3.ultimoContato).replace('T', ' ').slice(0, 19)}` : ''}{cert.a3.erro ? ` · ${cert.a3.erro}` : ''} <small>(certificado {cert.a3.certificadoId})</small></span>}
                      {cert?.a3?.agenteId && <button type="button" className="bt" disabled={ocupado} onClick={revogarA3}>Revogar agente</button>}
                    </div>
                    <div className="nfe-cert-form a3">
                      <label className="nfe-campo"><span>Certificado PÚBLICO do A3 (.cer — nunca .pfx nem PIN)</span><input type="file" accept=".cer,.crt,.pem" onChange={escolheA3} /></label>
                      <label className="nfe-campo"><span>Descrição</span><input value={a3Desc} onChange={(e) => setA3Desc(e.target.value)} placeholder="Ex.: A3 LEVPAO 2026" /></label>
                      <label className="nfe-campo"><span>Nome do agente (máquina do token)</span><input value={a3Agente} onChange={(e) => setA3Agente(e.target.value)} placeholder="Ex.: PC-FISCAL" /></label>
                      <button type="button" className="bt" disabled={ocupado || !a3Arq || !a3Desc.trim() || !a3Agente.trim() || Object.keys(cfgDraft).length > 0} onClick={cadastrarA3}>Cadastrar A3</button>
                    </div>
                    {!cert?.a3?.certificadoId && (
                      <div className="nfe-cert-form id">
                        <label className="nfe-campo"><span>Já cadastrou o A3 antes (pelo painel)? Informe o id do certificado</span><input value={a3Id} onChange={(e) => setA3Id(e.target.value)} placeholder="GUID do certificado" /></label>
                        <button type="button" className="bt" disabled={ocupado || !a3Id.trim()} onClick={salvarA3Id}>Vincular</button>
                      </div>
                    )}
                    <details className="cf2-ajuda"><summary>Como parear o agente A3</summary><small>Pareamento (na máquina do token, uma vez): <code>NFeAgenteA3 configurar</code> e depois <code>NFeAgenteA3 instalar</code>; o PIN fica cifrado na máquina e nunca vai para a API nem para este sistema. A máquina precisa estar ligada, com o token plugado e o agente rodando em toda emissão; com o agente offline a nota continua PENDENTE e nenhum número é consumido. Cada certificado tem um único agente; cadastrar de novo revoga os anteriores; renovar o certificado exige novo cadastro e pareamento.</small></details>
                  </div>
                )}
                {cfgTab === CFG_NFE && (
                  <div className="nfe-api nfe-danfe">
                    <b>DANFE — orientação e logo</b>
                    <div className="dnf-orient" role="radiogroup" aria-label="Orientação do DANFE">
                      {[['retrato', '▯ Retrato'], ['paisagem', '▭ Paisagem']].map(([o, r]) => (
                        <button key={o} type="button" role="radio" aria-checked={(danfeCfg?.orientacao ?? 'retrato') === o} className={`dnf-op${(danfeCfg?.orientacao ?? 'retrato') === o ? ' on' : ''}`} disabled={ocupado || !danfeCfg} onClick={() => orientacaoDanfe(o)}>{r}</button>
                      ))}
                    </div>
                    <div className="dnf-logo">
                      {danfeCfg?.logoNome ? <img key={logoV} src={`/api/nfe/danfe-logo?v=${logoV}`} alt="Logo da empresa" /> : <span className="dnf-sem">Sem logo</span>}
                      <label className="bt dnf-up">{danfeCfg?.logoNome ? 'Trocar logo' : 'Enviar logo'}<input type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" hidden disabled={ocupado} onChange={escolheLogo} /></label>
                      {danfeCfg?.logoNome && <button type="button" className="bt" disabled={ocupado} onClick={tiraLogo}>Remover</button>}
                    </div>
                    <small>A orientação vale para as próximas notas e para os DANFEs baixados. O logo (PNG/JPG, até 1 MB) é enviado à API de NF-e e aparece no DANFE. {danfeCfg?.apiTemLogo === true ? '✔ A API confirma que a empresa tem logo.' : danfeCfg?.apiTemLogo === false ? '⚠ A API informa que a empresa NÃO tem logo — envie novamente.' : ''}</small>
                  </div>
                )}
                {cfgTab === CFG_NFE && (
                  <div className="nfe-api">
                    <b>API de NF-e</b>
                    <span>URL: {cfg.api?.url}</span>
                    <span className={cfg.api?.configurada ? 'ok' : 'erro'}>{cfg.api?.configurada ? 'Token configurado (NFE_API_TOKEN)' : 'Token NÃO configurado — defina NFE_API_TOKEN no server/.env'}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {aba === 'resp' && (
            <div className="nfe-resp-aba">
              <b>Última requisição/resposta da API</b>
              <button type="button" className="bt" disabled={!resposta} onClick={() => copiaTexto(resposta).then(() => notificar('ok', 'Requisição e resposta copiadas.'), () => notificar('erro', 'Não foi possível copiar.'))}>📋 Copiar tudo</button>
              <pre className="nfe-resp">{resposta || '(nenhuma autorização nesta sessão)'}</pre>
            </div>
          )}
        </div>
      </div>

      {a3Token && (
        <Modal titulo="Token do agente A3 — anote agora" onFechar={() => setA3Token(null)}>
          <div className="nfe-entrada">
            {a3Token.aviso && <p>{a3Token.aviso}</p>}
            {a3Token.token && (<>
              <p>Este token <b>não será mostrado de novo</b> (a API guarda só o hash) e <b>não é gravado</b> neste sistema. Use-o na máquina <b>{a3Token.agente}</b> ao rodar <code>NFeAgenteA3 configurar</code>.</p>
              <textarea readOnly rows={3} value={a3Token.token} onFocus={(e) => e.target.select()} />
              <div className="rodape-modal"><button type="button" className="bt" onClick={() => navigator.clipboard?.writeText(a3Token.token).catch(() => {})}>Copiar</button><button type="button" className="bt" onClick={() => setA3Token(null)}>Já anotei</button></div>
            </>)}
          </div>
        </Modal>
      )}
      {fiscal && <NfeFiscal nota={nota} eventos={eventos} aba={fiscal} ambiente={cfg?.nfe_configuracoes_webservice_ambiente} notificar={notificar} setLog={setLog}
        onFechar={() => setFiscal(null)} onAjustou={(id) => filtrar(true, id)} onMudou={async (idNovo) => { if (idNovo) { setF((x) => ({ ...x, st: { ...x.st, PENDENTE: true }, nfe1: '', nfe2: '' })); await filtrar(false); setFoco(idNovo); } else await filtrar(true); }} />}
      {zapEnvio && <EnvioWhatsapp id={zapEnvio.id} onFechar={() => setZapEnvio(null)} onFim={(m) => { notificar('ok', m); setZapEnvio(null); }} />}
      {contadorEnvio && <EnvioContador ids={contadorEnvio.ids} periodo={f.periodo ? `${brData(f.d1)} a ${brData(f.d2)}` : ''} onFechar={() => setContadorEnvio(null)} />}
      {emailEnvio && <EnvioEmail ids={emailEnvio.ids} destino={emailEnvio.destino} onFechar={() => setEmailEnvio(null)}
        onEnviado={async (r) => { setLog(r.resultados.map((x) => x.log)); if (r.enviadas) notificar('ok', `${r.enviadas} e-mail(s) enviado(s).`); await filtrar(true); }} />}
      {dialogo && <Entrada {...dialogo} onOk={dialogo.ok} onFechar={() => setDialogo(null)} />}
      {confirma && <Confirma texto={confirma.texto} onSim={confirma.ok} onFechar={() => setConfirma(null)} />}
    </div>
  );
}
