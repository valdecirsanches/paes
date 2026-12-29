import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { Toast, confirmar, mensagem } from '../components/toast.jsx';
import { tabelaPrecos, imprimirHtml } from '../lib/print.js';
import { brData } from '../lib/rules.js';
import { lerIndice } from '../lib/reajuste.js';

const m4 = (v) => Number(v ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Outros › Reajuste tabela de preços (u_reajuste): índice em %, aplicar/cancelar no cliente escolhido, imprimir atual/reajustada e exportar. */
export default function Reajuste({ onFechar }) {
  const [clientes, setClientes] = useState([]);
  const [busca, setBusca] = useState('');
  const [sel, setSel] = useState(null);
  const [tab, setTab] = useState({ cliente: null, produtos: [], ultimo: null });
  const [txtIndice, setTxtIndice] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState(null);
  const indice = useMemo(() => lerIndice(txtIndice), [txtIndice]);

  useEffect(() => { api.get('/reajuste/clientes').then(setClientes).catch((e) => mensagem('erro', e.message)); }, []);
  const carregar = useCallback(async (id) => {
    if (!id) { setTab({ cliente: null, produtos: [], ultimo: null }); return; }
    try { setTab(await api.get(`/reajuste/clientes/${id}/tabela${indice ? `?indice=${indice}` : ''}`)); } catch (e) { mensagem('erro', e.message); }
  }, [indice]);
  useEffect(() => { carregar(sel); }, [sel, carregar]);
  useEffect(() => { if (!aviso) return undefined; const t = setTimeout(() => setAviso(null), 8000); return () => clearTimeout(t); }, [aviso]);

  const lista = useMemo(() => {
    const ps = norm(busca).split(/\s+/).filter(Boolean);
    return clientes.filter((c) => { const t = norm(`${c.codigo} ${c.razao_social}`); return ps.every((p) => t.includes(p)); });
  }, [clientes, busca]);
  const cli = tab.cliente;
  const temProdutos = tab.produtos.length > 0;

  const aplicar = async () => {
    if (!sel || !indice) return;
    if (!(await confirmar(`R E A J U S T E\n\nAplicar ${m4(indice)}% em ${tab.produtos.length} produto(s) da tabela de "${cli?.razao_social}"?\n\nO reajuste fica registrado e pode ser cancelado depois (botão "Cancelar o reajuste aplicado").`))) return;
    setOcupado(true);
    try { const r = await api.post(`/reajuste/clientes/${sel}/aplicar`, { indice }); await carregar(sel); mensagem('ok', `Reajuste aplicado! (${r.itens} produtos, ${m4(r.indice)}%)`); } catch (e) { mensagem('erro', e.message); } finally { setOcupado(false); }
  };
  const cancelar = async () => {
    if (!sel) return;
    const u = tab.ultimo;
    if (u && !(await confirmar(`C A N C E L A R\n\nDesfazer o último reajuste deste cliente (${m4(u.indice)}%, de ${brData(String(u.criado_em).slice(0, 10))}${u.usuario ? ` por ${u.usuario}` : ''})?\n\nOs preços voltam aos valores de antes do reajuste.`))) return;
    setOcupado(true);
    try {
      let r;
      try { r = await api.post(`/reajuste/clientes/${sel}/cancelar`, {}); } catch (e) {
        if (e.data?.code !== 'SEM_REGISTRO') throw e;
        if (!indice) { mensagem('aviso', `${e.message}\n\nDigite o índice no campo "Índice de reajuste" e clique de novo em Cancelar.`, { timeOut: 12000 }); return; }
        if (!(await confirmar(`C A N C E L A R\n\nNão há reajuste registrado para este cliente (feito no sistema antigo).\n\nDividir todos os preços por ${m4(1 + indice / 100)} (índice ${m4(indice)}%)?`))) return;
        r = await api.post(`/reajuste/clientes/${sel}/cancelar`, { forcar: true, indice });
      }
      await carregar(sel);
      mensagem(r.ignorados ? 'aviso' : 'ok', r.ignorados ? `Reajuste cancelado em ${r.restaurados} produto(s). ${r.ignorados} não foram alterados porque o preço mudou depois do reajuste.` : `Reajuste cancelado! (${r.restaurados} produtos)`, { timeOut: r.ignorados ? 12000 : undefined });
    } catch (e) { mensagem('erro', e.message); } finally { setOcupado(false); }
  };
  const imprimir = (reaj) => {
    if (!cli) return;
    const prods = reaj ? tab.produtos.map((p) => ({ ...p, preco: p.preco_reajustado })) : tab.produtos;
    const { corpo, css } = tabelaPrecos(cli.razao_social, prods, { titulo: reaj ? 'TABELA DE PREÇOS REAJUSTADA' : 'TABELA DE PREÇOS ATUAL' });
    imprimirHtml(corpo, css);
  };
  const exportar = async () => {
    if (!sel) return;
    try {
      const res = await fetch(`/api/reajuste/clientes/${sel}/exportar${indice ? `?indice=${indice}` : ''}`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'Falha ao gerar a planilha.');
      const nome = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'tabela_de_precos.xlsx';
      const a = document.createElement('a'); a.href = URL.createObjectURL(await res.blob()); a.download = nome; document.body.appendChild(a); a.click(); a.remove();
      mensagem('ok', `Arquivo gerado (${nome}).`);
    } catch (e) { mensagem('erro', e.message); }
  };

  return (
    <div className="rj">
      <Toast aviso={aviso} />
      <section className="rj-cli">
        <input className="rj-busca" placeholder="Buscar cliente (código ou nome)" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="rj-rol">
          <table className="grade">
            <thead><tr><th style={{ width: 48 }}>Código</th><th>Cliente</th></tr></thead>
            <tbody>
              {lista.map((c) => (
                <tr key={c.id} className={`clicavel${sel === c.id ? ' sel' : ''}`} onClick={() => setSel(c.id)}><td>{c.codigo}</td><td>{c.razao_social}</td></tr>))}
              {!lista.length && <tr className="semlinha"><td colSpan={2} className="vazio">Nenhum cliente</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <section className="rj-meio">
        <label className="rj-ind">Índice de reajuste (%)
          <input inputMode="decimal" placeholder="0" value={txtIndice} onChange={(e) => setTxtIndice(e.target.value.replace(/[^\d,.-]/g, ''))} />
        </label>
        {txtIndice && !indice && <small className="rj-erro">Índice inválido (de -90 a 500, diferente de zero).</small>}
        <button type="button" className="bt prim" disabled={!sel || !indice || !temProdutos || ocupado} onClick={aplicar}>Aplicar o reajuste na tabela atual</button>
        <button type="button" className="bt" disabled={!sel || ocupado} onClick={cancelar}>Cancelar o reajuste aplicado</button>
        {tab.ultimo && <small className="rj-ult">Último reajuste registrado: <b>{m4(tab.ultimo.indice)}%</b> em {brData(String(tab.ultimo.criado_em).slice(0, 10))}{tab.ultimo.usuario ? ` (${tab.ultimo.usuario})` : ''}</small>}
        <hr />
        <button type="button" className="bt" disabled={!sel || !temProdutos} onClick={() => imprimir(false)}>Imprimir tabela atual</button>
        <button type="button" className="bt" disabled={!sel || !temProdutos || !indice} title={indice ? '' : 'Digite o índice de reajuste'} onClick={() => imprimir(true)}>Imprimir tabela com reajuste</button>
        <hr />
        <button type="button" className="bt rj-exp" disabled={!sel || !temProdutos} title={indice ? 'Inclui a coluna com o preço reajustado' : ''} onClick={exportar}>📊 Exportar (Excel)</button>
        <button type="button" className="bt rj-fechar" onClick={() => onFechar?.()}>✕ Fechar</button>
      </section>
      <section className="rj-tab">
        <div className="rj-tit">{cli ? `Tabela de preços — ${cli.razao_social}` : 'Escolha um cliente'}{indice && cli ? ` · prévia com ${m4(indice)}%` : ''}</div>
        <div className="rj-rol">
          <table className="grade">
            <thead><tr><th>Código</th><th>Descrição do produto</th><th className="d">Preço</th>{indice && cli ? <th className="d">Reajustado</th> : null}<th>Cada</th><th>UN</th></tr></thead>
            <tbody>
              {tab.produtos.map((p) => (
                <tr key={p.id}><td>{p.codigo}</td><td>{p.descricao}</td><td className="d">{m4(p.preco)}</td>{indice && cli ? <td className="d rj-novo">{m4(p.preco_reajustado)}</td> : null}<td>{p.divisor_basico}</td><td>{p.un}</td></tr>))}
              {cli && !temProdutos && <tr className="semlinha"><td colSpan={6} className="vazio">Este cliente não tem produtos</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
