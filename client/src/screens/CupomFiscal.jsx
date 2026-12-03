import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { confirmar, entrada, mensagem } from '../components/toast.jsx';
import { cupomHtmlComoPng } from '../lib/impressora.js';
import { juntaAbertura } from '../lib/aberturaWhatsapp.js';
import { montaCupomNfce } from '../lib/cupomNfce.js';
import { imprimeCupom, abreCupom } from '../components/NfceDialog.jsx';

const moeda = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const r2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
const num = (t) => { const v = Number(String(t ?? '').trim().replace(/\./g, '').replace(',', '.')); return Number.isFinite(v) ? v : NaN; };
const hoje = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const ELETRONICOS = ['03', '04', '17', '10', '11'];
const BANDEIRAS = { '01': 'Visa', '02': 'Mastercard', '03': 'American Express', '04': 'Sorocred', '05': 'Diners', '06': 'Elo', '07': 'Hipercard', '08': 'Aura', '09': 'Cabal', '99': 'Outros' };
const fmtDoc = (v) => { const d = String(v ?? '').replace(/\D/g, '').slice(0, 14); return d.length <= 11 ? d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2') : d.replace(/(\d{2})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1/$2').replace(/(\d{4})(\d{1,2})$/, '$1-$2'); };

/** Totais iguais aos do servidor (só para mostrar na tela; quem manda é o servidor): desconto do item e da venda no unitário líquido de 3 casas. */
function totais(itens, descVenda) {
  const base = itens.map((i) => { const u0 = Math.round(i.preco * 1000) / 1000; const bruto = r2(i.qtde * u0); const d = Math.min(bruto, r2(i.desconto || 0)); return { bruto, liq: r2(bruto - d) }; });
  const somaLiq = r2(base.reduce((s, b) => s + b.liq, 0)); const dv = Math.min(somaLiq, r2(descVenda || 0)); let resta = dv;
  const linhas = base.map((b, k) => { const rat = k === base.length - 1 ? resta : Math.min(resta, r2(dv * b.liq / (somaLiq || 1))); resta = r2(resta - rat); const liquido = Math.max(0, r2(b.liq - rat)); const q = itens[k].qtde; const unit = Math.round((liquido / q) * 1000) / 1000; return { bruto: b.bruto, valor: r2(q * unit) }; });
  const subtotal = r2(base.reduce((s, b) => s + b.bruto, 0)); const total = r2(linhas.reduce((s, l) => s + l.valor, 0));
  return { linhas, subtotal, total, desconto: r2(subtotal - total) };
}

export default function CupomFiscal({ ativa = true }) {
  const [caixa, setCaixa] = useState(undefined); // undefined = carregando, null = fechado
  const [cfg, setCfg] = useState(null);
  const [vendedores, setVendedores] = useState([]);
  const [itens, setItens] = useState([]);
  const [busca, setBusca] = useState('');
  const [achados, setAchados] = useState([]);
  const [descVenda, setDescVenda] = useState(0);
  const [cpf, setCpf] = useState('');
  const [vendedor, setVendedor] = useState(() => { try { return localStorage.getItem('pdv:vendedor') || ''; } catch { return ''; } });
  const [qtdProx, setQtdProx] = useState(1);
  const [pagar, setPagar] = useState(false);
  const [feita, setFeita] = useState(null);
  const [vendas, setVendas] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [sel, setSel] = useState(-1);
  const [nomeCons, setNomeCons] = useState('');
  const campo = useRef(null);

  const carregaCaixa = useCallback(() => api.get('/pdv/caixa').then(setCaixa).catch((e) => { setCaixa(null); mensagem('erro', e.message); }), []);
  useEffect(() => { carregaCaixa(); api.get('/pdv/formas').then(setCfg).catch(() => {}); api.get('/pdv/vendedores').then(setVendedores).catch(() => {}); }, [carregaCaixa]);
  useEffect(() => { try { const r = JSON.parse(localStorage.getItem('pdv:venda-em-andamento') || 'null'); if (r?.itens?.length) { setItens(r.itens); setDescVenda(r.descVenda || 0); setCpf(r.cpf || ''); } } catch { /* sem rascunho */ } }, []);
  useEffect(() => { try { localStorage.setItem('pdv:venda-em-andamento', JSON.stringify(itens.length ? { itens, descVenda, cpf } : null)); } catch { /* sem armazenamento */ } }, [itens, descVenda, cpf]);
  useEffect(() => { try { localStorage.setItem('pdv:vendedor', vendedor); } catch { /* opcional */ } }, [vendedor]);
  useEffect(() => { if (ativa && caixa && !pagar && !feita && !vendas) campo.current?.focus(); }, [ativa, caixa, pagar, feita, vendas, itens.length]);

  const t = useMemo(() => totais(itens, descVenda), [itens, descVenda]);

  const adiciona = (p, q = qtdProx) => {
    const qtde = Number(q) > 0 ? Number(q) : 1;
    setSel(-1); setItens((l) => { const k = l.findIndex((i) => i.id_produto === p.id && !i.desconto && i.preco === i.preco_cadastro); if (k >= 0) return l.map((i, n) => (n === k ? { ...i, qtde: Math.round((i.qtde + qtde) * 1000) / 1000 } : i)); return [...l, { id_produto: p.id, codigo: p.codigo, descricao: p.descricao, preco: p.preco, preco_cadastro: p.preco, qtde, desconto: 0 }]; });
    setBusca(''); setAchados([]); setQtdProx(1);
  };
  const procura = async (texto) => {
    let q = texto.trim(); let qtde = qtdProx;
    const m = /^(\d+(?:[.,]\d+)?)\s*[*xX]\s*(.+)$/.exec(q); if (m) { qtde = num(m[1]); q = m[2].trim(); setQtdProx(qtde); }
    if (!q) return;
    try {
      const r = await api.get(`/pdv/produtos?q=${encodeURIComponent(q)}`);
      if (!r.length) { mensagem('aviso', `Nada encontrado para “${q}”.`); return; }
      if (r.length === 1 || r[0].exato) { if (r[0].sem_ncm) mensagem('aviso', `${r[0].descricao}: produto sem NCM/tributação — a NFC-e será recusada.`); adiciona(r[0], qtde); } else setAchados(r);
    } catch (e) { mensagem('erro', e.message); }
  };
  const abrir = async () => { const v = await entrada('Valor de abertura do caixa (troco inicial) em R$:', '0,00'); if (v === null) return; const n = num(v); if (!(n >= 0)) return mensagem('erro', 'Valor inválido.'); try { setCaixa(await api.post('/pdv/caixa/abrir', { valor: n })); mensagem('ok', 'Caixa aberto.'); } catch (e) { mensagem('erro', e.message); } };
  const mov = async (tipo) => {
    const v = await entrada(`${tipo === 'sangria' ? 'Sangria (retirada)' : 'Suprimento (reforço)'} — valor em R$:`); if (v === null) return;
    const n = num(v); if (!(n > 0)) return mensagem('erro', 'Valor inválido.');
    const motivo = await entrada('Motivo:', ''); if (motivo === null) return;
    try { setCaixa(await api.post('/pdv/caixa/movimento', { tipo, valor: n, motivo })); mensagem('ok', `${tipo === 'sangria' ? 'Sangria' : 'Suprimento'} registrado.`); } catch (e) { mensagem('erro', e.message); }
  };
  const fechar = async () => {
    if (itens.length) return mensagem('aviso', 'Há uma venda em andamento. Finalize ou limpe antes de fechar o caixa.');
    const r = caixa; const v = await entrada(`Fechamento — conte o DINHEIRO na gaveta (esperado: ${moeda(r.esperado_dinheiro)}). Valor contado em R$:`); if (v === null) return;
    const n = num(v); if (!(n >= 0)) return mensagem('erro', 'Valor inválido.');
    try { const f = await api.post('/pdv/caixa/fechar', { contado: n }); const d = Number(f.caixa.diferenca); mensagem(Math.abs(d) < 0.01 ? 'ok' : 'aviso', `Caixa fechado. ${Math.abs(d) < 0.01 ? 'Sem diferença.' : `Diferença: ${moeda(d)} (${d > 0 ? 'sobra' : 'falta'}).`}`); setCaixa(null); } catch (e) { mensagem('erro', e.message); }
  };
  const descontoItem = async (k) => { const v = await entrada(`Desconto no item ${itens[k].codigo} (R$):`, ''); if (v === null) return; const n = v === '' ? 0 : num(v); if (!(n >= 0)) return mensagem('erro', 'Valor inválido.'); setItens((l) => l.map((i, x) => (x === k ? { ...i, desconto: n } : i))); };
  const descontoVendaF = async () => { const v = await entrada('Desconto na venda (R$) — será rateado entre os itens:', ''); if (v === null) return; const n = v === '' ? 0 : num(v); if (!(n >= 0)) return mensagem('erro', 'Valor inválido.'); setDescVenda(n); };
  const cpfF = async () => {
    const v = await entrada('CPF/CNPJ do consumidor na nota (vazio = sem identificação):', fmtDoc(cpf)); if (v === null) return;
    const d = v.replace(/\D/g, ''); setCpf(d); setNomeCons('');
    if (![11, 14].includes(d.length)) { if (d) mensagem('aviso', 'CPF/CNPJ incompleto.'); return; }
    try {
      const r = await api.get(`/pdv/consumidor/${d}`);
      if (!r.valido) return mensagem('erro', 'CPF/CNPJ inválido (dígitos verificadores não conferem).');
      const aviso = r.nome ? `Encontrado em: ${r.fonte}${r.situacao && r.situacao !== 'ATIVA' ? ` — situação: ${r.situacao}` : ''}.` : (r.aviso || 'Nome não encontrado.');
      const n = await entrada(`${aviso} Confirme o nome do consumidor (pode alterar; vazio = sem nome):`, r.nome || '');
      setNomeCons(n === null ? (r.nome || '') : n.trim().toUpperCase()); // Cancelar mantém o nome encontrado
    } catch (e) { mensagem('aviso', `Não consegui buscar o nome: ${e.message}`); }
  };
  const alvo = () => (sel >= 0 && sel < itens.length ? sel : itens.length - 1);
  const precoF = async (k) => { if (k < 0) return mensagem('aviso', 'Lance um item antes de alterar o preço unitário.'); const v = await entrada(`Preço unitário de ${itens[k].codigo} (cadastro: ${moeda(itens[k].preco_cadastro ?? itens[k].preco)}) em R$:`, String(itens[k].preco).replace('.', ',')); if (v === null) return; const n = num(v); if (!(n > 0)) return mensagem('erro', 'Preço inválido.'); setItens((l) => l.map((i, x) => (x === k ? { ...i, preco: n } : i))); };
  const qtdTecla = async () => { if (!itens.length) { const v = await entrada('Quantidade do próximo item:', String(qtdProx).replace('.', ',')); if (v === null) return; const n = num(v); if (n > 0) setQtdProx(n); else mensagem('erro', 'Quantidade inválida.'); return; } qtdF(alvo()); };
  const qtdF = async (k) => { const v = await entrada('Quantidade:', String(itens[k].qtde).replace('.', ',')); if (v === null) return; const n = num(v); if (!(n > 0)) return mensagem('erro', 'Quantidade inválida.'); setItens((l) => l.map((i, x) => (x === k ? { ...i, qtde: n } : i))); };
  const limpa = async () => { if (itens.length && !(await confirmar('Cancelar a venda em andamento?'))) return; setItens([]); setDescVenda(0); setCpf(''); setNomeCons(''); setBusca(''); setAchados([]); };
  // Nova venda (F8): zera tudo e descarta, sem perguntar, a venda que estiver carregada (também fecha a tela da venda concluída)
  const novaVenda = () => {
    if (itens.length) mensagem('aviso', `Venda anterior descartada (${itens.length} ${itens.length === 1 ? 'item' : 'itens'}).`);
    setFeita(null); setItens([]); setDescVenda(0); setCpf(''); setNomeCons(''); setBusca(''); setAchados([]); setSel(-1); setQtdProx(1);
    setTimeout(() => campo.current?.focus(), 0);
  };

  const finaliza = async (pagamentos) => {
    setOcupado(true);
    try {
      const r = await api.post('/pdv/vendas', { itens: itens.map((i) => ({ id_produto: i.id_produto, qtde: i.qtde, desconto: i.desconto, preco: i.preco !== i.preco_cadastro ? i.preco : undefined })), desconto_venda: descVenda, cpf, consumidor: nomeCons || undefined, id_vendedor: vendedor || undefined, pagamentos });
      setPagar(false); setFeita(r); carregaCaixa();
      if (r.status === 'SEM_NFCE') mensagem('erro', `Venda registrada, mas a NFC-e NÃO saiu: ${r.erro}`);
      else if (r.nfce && cfg?.imprimir_automatico) imprimeCupom(r.nfce.id).catch((e) => mensagem('erro', e.message));
    } catch (e) { mensagem('erro', e.message); } finally { setOcupado(false); }
  };
  const zap = async (id, nfceId) => {
    const n = await entrada('WhatsApp do cliente (DDD + número):'); if (n === null) return;
    setOcupado(true); try {
      let imagem; let semAbertura = false; if (nfceId) { try { ({ imagem, semAbertura } = await juntaAbertura(await cupomHtmlComoPng(await montaCupomNfce(await api.get(`/nfce/${nfceId}/cupom`))))); } catch (e) { mensagem('aviso', `Não consegui desenhar o cupom (${e.message}); vai só o recibo em texto.`); } }
      const r = await api.post(`/pdv/vendas/${id}/whatsapp`, { numero: n, imagem, semAbertura }); mensagem('ok', r.cupom ? 'Cupom da NFC-e enviado por WhatsApp.' : 'Recibo enviado por WhatsApp (sem imagem do cupom).'); } catch (e) { mensagem('erro', e.message); } finally { setOcupado(false); }
  };
  const reemite = async (id) => { setOcupado(true); try { const r = await api.post(`/pdv/vendas/${id}/emitir`, {}); if (r.status === 'SEM_NFCE') mensagem('erro', `NFC-e não saiu: ${r.erro}`); else { mensagem('ok', 'NFC-e autorizada.'); if (feita?.id === id) setFeita((f) => ({ ...f, ...r })); } carregaCaixa(); if (vendas) abreVendas(); } catch (e) { mensagem('erro', e.message); } finally { setOcupado(false); } };
  const abreVendas = () => api.get(`/pdv/vendas?de=${hoje()}&ate=${hoje()}`).then(async (v) => setVendas({ lista: v, rel: await api.get(`/pdv/relatorio?de=${hoje()}&ate=${hoje()}`) })).catch((e) => mensagem('erro', e.message));
  const cancelaVenda = async (v) => {
    const comNfce = !!v.id_nfce; const m = await entrada(comNfce ? 'Cancelamento da venda e da NFC-e na SEFAZ — justificativa (15 a 255 caracteres):' : 'Motivo do cancelamento da venda:'); if (m === null) return;
    try { await api.post(`/pdv/vendas/${v.id}/cancelar`, { motivo: m }); mensagem('ok', `Venda ${v.id} cancelada.`); abreVendas(); carregaCaixa(); } catch (e) { mensagem('erro', e.message); }
  };

  useEffect(() => {
    if (!ativa || !caixa) return undefined;
    const tecla = (e) => { if (e.key === 'F8' && !pagar && !vendas) { e.preventDefault(); novaVenda(); return; } if (pagar || feita || vendas) return; if (e.key === 'F2') { e.preventDefault(); if (itens.length) setPagar(true); } else if (e.key === 'F3') { e.preventDefault(); qtdTecla(); } else if (e.key === 'F5') { e.preventDefault(); precoF(alvo()); } else if (e.key === 'F4') { e.preventDefault(); if (itens.length) descontoVendaF(); } else if (e.key === 'F6') { e.preventDefault(); cpfF(); } else if (e.key === 'Escape') { setAchados([]); } };
    window.addEventListener('keydown', tecla); return () => window.removeEventListener('keydown', tecla);
  });

  if (caixa === undefined) return <div className="pdv"><p style={{ padding: 20 }}>Carregando…</p></div>;
  if (!caixa) return (
    <div className="pdv pdv-fechado"><div className="pdv-cartao"><h2>🧾 Cupom Fiscal — venda de balcão</h2><p>O caixa está <b>fechado</b>. Abra o caixa para começar a vender.</p>
      {cfg && !cfg.nfce_ativa && <p className="pdv-aviso">A NFC-e está desativada (Outros ▸ Configuração Fiscal). As vendas serão registradas sem nota.</p>}
      <button type="button" className="dr2-b prim" onClick={abrir}>Abrir caixa</button></div></div>
  );
  const hom = (cfg?.ambiente ?? 'homologacao') !== 'producao';
  return (
    <div className="pdv">
      <header className="pdv-topo">
        <b>🧾 Cupom Fiscal</b><span>Caixa nº {caixa.caixa.id}</span><span>Vendas: {caixa.vendas} · {moeda(caixa.total_vendas)}</span>
        {cfg && <span className={`pdv-amb${hom ? ' hom' : ''}`}>{!cfg.nfce_ativa ? 'SEM NFC-e' : hom ? 'HOMOLOGAÇÃO' : 'PRODUÇÃO'}</span>}
        {caixa.sem_nfce > 0 && <span className="pdv-amb hom" title="Vendas registradas cuja NFC-e não saiu">⚠ {caixa.sem_nfce} sem NFC-e</span>}
        <span style={{ flex: 1 }} />
        <button type="button" className="dr2-b" onClick={() => mov('suprimento')}>＋ Suprimento</button><button type="button" className="dr2-b" onClick={() => mov('sangria')}>－ Sangria</button>
        <button type="button" className="dr2-b" onClick={abreVendas}>📋 Vendas do dia</button><button type="button" className="dr2-b" onClick={fechar}>🔒 Fechar caixa</button>
      </header>
      <div className="pdv-corpo">
        <section className="pdv-esq">
          <div className="pdv-busca">
            {qtdProx !== 1 && <span className="pdv-qtd">{String(qtdProx).replace('.', ',')} ×</span>}
            <input ref={campo} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Código ou nome do produto — Enter (use 3*código para a quantidade)" autoComplete="off"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); procura(busca); } }} />
            <button type="button" className="dr2-b prim" onClick={() => procura(busca)}>Buscar</button>
          </div>
          {achados.length > 0 && <ul className="pdv-achados">{achados.map((p) => <li key={p.id}><button type="button" onClick={() => adiciona(p)}><b>{p.codigo}</b> {p.descricao}<i>{moeda(p.preco)}</i></button></li>)}</ul>}
          <div className="pdv-itens">
            <table><thead><tr><th>#</th><th>Código</th><th>Descrição</th><th className="d">Qtde</th><th className="d">Unit.</th><th className="d">Desc.</th><th className="d">Total</th><th /></tr></thead>
              <tbody>{itens.length === 0 && <tr><td colSpan={8} className="pdv-vazio">Passe o produto: digite o código ou parte do nome e Enter.</td></tr>}
                {itens.map((i, k) => (
                  <tr key={`${i.id_produto}-${k}`} className={k === alvo() ? 'pdv-sel' : ''} onClick={() => setSel(k)}><td>{k + 1}</td><td>{i.codigo}</td><td>{i.descricao}</td>
                    <td className="d"><button type="button" className="pdv-lk" onClick={() => qtdF(k)}>{String(i.qtde).replace('.', ',')}</button></td><td className="d"><button type="button" className="pdv-lk" onClick={() => precoF(k)}>{moeda(i.preco)}</button></td>
                    <td className="d"><button type="button" className="pdv-lk" onClick={() => descontoItem(k)}>{i.desconto ? `−${moeda(i.desconto)}` : '％'}</button></td>
                    <td className="d"><b>{moeda(t.linhas[k]?.valor)}</b></td>
                    <td><button type="button" className="pdv-x" aria-label="Remover item" onClick={() => setItens((l) => l.filter((_, x) => x !== k))}>✕</button></td></tr>))}</tbody></table>
          </div>
        </section>
        <aside className="pdv-dir">
          <div className="pdv-total"><small>TOTAL</small><b>{moeda(t.total)}</b>{t.desconto > 0 && <small>Subtotal {moeda(t.subtotal)} · desconto {moeda(t.desconto)}</small>}</div>
          <label className="pdv-c">Vendedor<select value={vendedor} onChange={(e) => setVendedor(e.target.value)}><option value="">— sem vendedor —</option>{vendedores.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}</select></label>
          <button type="button" className="dr2-b" onClick={cpfF}>🪪 CPF/CNPJ na nota (F6){cpf ? `: ${fmtDoc(cpf)}` : ''}{nomeCons ? ` — ${nomeCons}` : ''}</button>
          <button type="button" className="dr2-b" onClick={qtdTecla}>🔢 Quantidade (F3)</button>
          <button type="button" className="dr2-b" disabled={!itens.length} onClick={() => precoF(alvo())}>💲 Preço unitário (F5)</button>
          <button type="button" className="dr2-b" disabled={!itens.length} onClick={descontoVendaF}>％ Desconto na venda (F4){descVenda ? `: ${moeda(descVenda)}` : ''}</button>
          <button type="button" className="dr2-b prim pdv-pagar" disabled={!itens.length || ocupado} onClick={() => setPagar(true)}>💵 Receber — F2</button>
          <button type="button" className="dr2-b" disabled={!itens.length} onClick={limpa}>✖ Cancelar venda</button>
          <button type="button" className="dr2-b" onClick={novaVenda}>🆕 Nova venda (F8)</button>
        </aside>
      </div>
      {pagar && <Pagamento total={t.total} cfg={cfg} ocupado={ocupado} onFechar={() => setPagar(false)} onConfirma={finaliza} />}
      {feita && (
        <div className="pdv-modal"><div className="pdv-dlg">
          <h3>{feita.status === 'SEM_NFCE' ? '⚠ Venda registrada SEM NFC-e' : '✅ Venda concluída'}</h3>
          <p className="pdv-grande">{moeda(feita.total)}</p>
          {feita.troco > 0 && <p className="pdv-troco">TROCO: <b>{moeda(feita.troco)}</b></p>}
          {feita.nfce && <p>NFC-e {feita.nfce.serie}/{feita.nfce.numero} autorizada{feita.nfce.ambiente !== 'producao' ? ' (homologação — sem valor fiscal)' : ''}.</p>}
          {feita.status === 'SEM_NFCE' && <p className="pdv-aviso">{feita.erro}</p>}
          <div className="pdv-acoes">
            {feita.nfce && <><button type="button" className="dr2-b prim" onClick={() => imprimeCupom(feita.nfce.id).catch((e) => mensagem('erro', e.message))}>🖨 Imprimir cupom</button><button type="button" className="dr2-b" onClick={() => abreCupom(feita.nfce.id).catch((e) => mensagem('erro', e.message))}>📄 Ver / PDF do cupom</button></>}
            {feita.status === 'SEM_NFCE' && <button type="button" className="dr2-b prim" disabled={ocupado} onClick={() => reemite(feita.id)}>↻ Tentar emitir a NFC-e de novo</button>}
            <button type="button" className="dr2-b" disabled={ocupado} onClick={() => zap(feita.id, feita.nfce?.id)}>📲 WhatsApp</button>
            <button type="button" className="dr2-b" onClick={novaVenda}>Nova venda (F8)</button>
          </div>
        </div></div>
      )}
      {vendas && (
        <div className="pdv-modal"><div className="pdv-dlg pdv-largo">
          <h3>📋 Vendas de hoje <button type="button" className="pdv-x" onClick={() => setVendas(null)} aria-label="Fechar">✕</button></h3>
          <p className="pdv-rel">{vendas.rel.vendas} venda(s) · {moeda(vendas.rel.total)} · ticket médio {moeda(vendas.rel.ticket_medio)} · descontos {moeda(vendas.rel.desconto)}{Object.entries(vendas.rel.por_forma).map(([k, v]) => ` · ${({ '01': 'Dinheiro', '03': 'Crédito', '04': 'Débito', '17': 'PIX' })[k] ?? `Forma ${k}`} ${moeda(v)}`).join('')}</p>
          <div className="pdv-itens"><table><thead><tr><th>Nº</th><th>Hora</th><th>Total</th><th>NFC-e</th><th>Situação</th><th /></tr></thead><tbody>
            {vendas.lista.map((v) => (
              <tr key={v.id} className={v.status === 'CANCELADA' ? 'pdv-canc' : ''}><td>{v.id}</td><td>{String(v.criado_em).slice(11, 16)}</td><td>{moeda(v.total)}</td><td>{v.nfce_numero ? `${v.nfce_serie}/${v.nfce_numero}` : '—'}</td><td>{v.status === 'SEM_NFCE' ? '⚠ sem NFC-e' : v.status === 'CANCELADA' ? 'cancelada' : 'concluída'}</td>
                <td className="pdv-bts">{v.status === 'SEM_NFCE' && <button type="button" className="dr2-b" onClick={() => reemite(v.id)}>↻ NFC-e</button>}{v.id_nfce && v.status !== 'CANCELADA' && <button type="button" className="dr2-b" title="Ver / PDF do cupom" onClick={() => abreCupom(v.id_nfce).catch((e) => mensagem('erro', e.message))}>📄</button>}{v.id_nfce && v.status !== 'CANCELADA' && <button type="button" className="dr2-b" onClick={() => imprimeCupom(v.id_nfce).catch((e) => mensagem('erro', e.message))}>🖨</button>}{v.status !== 'CANCELADA' && <button type="button" className="dr2-b" onClick={() => zap(v.id, v.id_nfce)} title="Enviar por WhatsApp">📲</button>}{v.status !== 'CANCELADA' && <button type="button" className="dr2-b" onClick={() => cancelaVenda(v)}>✖ Cancelar</button>}</td></tr>))}
            {!vendas.lista.length && <tr><td colSpan={6} className="pdv-vazio">Nenhuma venda hoje.</td></tr>}</tbody></table></div>
        </div></div>
      )}
    </div>
  );
}

function Pagamento({ total, cfg, ocupado, onFechar, onConfirma }) {
  const formas = cfg?.formas ?? { '01': 'Dinheiro' };
  const [linhas, setLinhas] = useState([{ meio: '01', valor: String(total.toFixed(2)).replace('.', ','), maquininha_id: '', bandeira: '', autorizacao: '' }]);
  const recebido = r2(linhas.reduce((s, l) => s + (num(l.valor) || 0), 0));
  const falta = r2(total - recebido); const troco = r2(recebido - total);
  const set = (k, ch) => setLinhas((l) => l.map((x, i) => (i === k ? { ...x, ...ch } : x)));
  const confirma = () => {
    const pg = linhas.map((l) => ({ ...l, valor: num(l.valor) })).filter((l) => l.valor > 0);
    if (falta > 0.001) return mensagem('erro', `Falta receber ${moeda(falta)}.`);
    onConfirma(pg);
  };
  return (
    <div className="pdv-modal"><div className="pdv-dlg">
      <h3>💵 Pagamento <button type="button" className="pdv-x" onClick={onFechar} aria-label="Fechar">✕</button></h3>
      <p className="pdv-grande">{moeda(total)}</p>
      {linhas.map((l, k) => (
        <div key={k} className="pdv-pg">
          <select value={l.meio} onChange={(e) => set(k, { meio: e.target.value })}>{Object.entries(formas).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
          <input inputMode="decimal" value={l.valor} onChange={(e) => set(k, { valor: e.target.value })} onFocus={(e) => e.target.select()} aria-label="Valor" />
          {linhas.length > 1 && <button type="button" className="pdv-x" onClick={() => setLinhas((x) => x.filter((_, i) => i !== k))} aria-label="Remover">✕</button>}
          {ELETRONICOS.includes(l.meio) && (
            <div className="pdv-cartao-dados">
              <select value={l.maquininha_id} onChange={(e) => set(k, { maquininha_id: e.target.value })}><option value="">Maquininha…</option>{(cfg?.maquininhas ?? []).map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select>
              <select value={l.bandeira} onChange={(e) => set(k, { bandeira: e.target.value })}><option value="">Bandeira…</option>{Object.entries(BANDEIRAS).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
              <input placeholder="Autorização" value={l.autorizacao} onChange={(e) => set(k, { autorizacao: e.target.value })} />
            </div>)}
        </div>))}
      <button type="button" className="dr2-b" onClick={() => setLinhas((l) => [...l, { meio: '03', valor: falta > 0 ? String(falta.toFixed(2)).replace('.', ',') : '', maquininha_id: '', bandeira: '', autorizacao: '' }])}>＋ Outra forma</button>
      <p className={falta > 0.001 ? 'pdv-aviso' : 'pdv-troco'}>{falta > 0.001 ? `Falta ${moeda(falta)}` : troco > 0 ? `TROCO: ${moeda(troco)}` : 'Valor conferido'}</p>
      <div className="pdv-acoes"><button type="button" className="dr2-b prim" disabled={ocupado} onClick={confirma}>{ocupado ? 'Emitindo NFC-e…' : '✔ Finalizar e emitir NFC-e'}</button><button type="button" className="dr2-b" onClick={onFechar}>Voltar</button></div>
    </div></div>
  );
}
