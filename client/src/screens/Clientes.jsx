import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { Busca, Campo, Chave, Confirma, Navegador, Secao, Txt, useBusca, useEdicao } from '../components/cad.jsx';
import GradeCad from '../components/GradeCad.jsx';
import { Modal } from '../components/ui.jsx';
import { CepCampo, IbgeCampo } from '../components/CepCampo.jsx';
import ProdutoForm from '../components/ProdutoForm.jsx';
import { imprimirDocumento, temDestino } from '../lib/impressora.js';
import { etiquetasNutricionista, imprimirHtml, listagemUnidades, tabelaPrecos } from '../lib/print.js';
import { Toast, confirmar } from '../components/toast.jsx';

const CAM = '/cadastros/clientes';
const TIPOS = ['DIARIO', 'SEMANAL', 'QUINZENAL', 'MENSAL', 'SEGUNDAS E QUINTAS'];
const REGIOES = ['OSASCO', 'RAPOSO TAVARES', 'PINHEIROS', 'JAGUARE', 'LAPA', 'ANHANGUERA', 'PIRITUBA', 'BARUERI', 'ALPHAVILLE', 'TAMBORE', 'ITAPEVI', 'JANDIRA', 'OUTRA'];

const COLS_CLI = [['codigo', 'Código'], ['razao_social', 'Nome do cliente'], ['nome_fantasia', 'Fantasia'], ['cidade', 'Cidade'], ['uf', 'UF'], ['fone', 'Telefone'], ['contato', 'Contato'], ['cnpj', 'CNPJ'], ['email', 'E-mail'], ['programacao_ativo', 'Prog.', 'chk'], ['ativo', 'Ativo', 'chk']];
const COLS_CLI_LADO = [['codigo', 'Cód.'], ['razao_social', 'Cliente']];
const COLS_UNI = [['codigo', 'Código'], ['nome', 'Unidade'], ['endereco', 'Endereço'], ['bairro', 'Bairro'], ['cidade', 'Cidade'], ['telefone', 'Telefone'], ['contato', 'Contato'], ['nutricionista_nome', 'Nutricionista'], ['regiao', 'Região'], ['emite_comanda_diaria', 'Comanda', 'chk'], ['ativo', 'Ativo', 'chk']];
const COLS_PROD = [['codigo', 'Código'], ['descricao', 'Descrição do produto'], ['descricao_expedicao', 'Descrição expedição'], ['un', 'UN'], ['preco', 'Preço', 'm'], ['divisor_basico', 'Cada'], ['produto_producao', 'Prod.', 'chk'], ['ativo', 'Ativo', 'chk']];
const COLS_REFS = [['id', 'ID'], ['codigo_referencia', 'Referência'], ['descricao', 'Descrição'], ['produto_especial', 'ESP', 'chk'], ['produto_producao', 'PRÇ', 'chk']];
const B_CLI = ['razao_social', 'nome_fantasia', 'codigo', 'cnpj', 'cidade', 'bairro', 'endereco', 'fone', 'contato', 'email'];
const B_UNI = ['nome', 'codigo', 'cnpj', 'cidade', 'bairro', 'endereco', 'telefone', 'contato', 'nutricionista_nome', 'regiao'];
const POR_PAG = 50;
const B_PROD = ['descricao', 'descricao_expedicao', 'codigo', 'ncm', 'un'];
// Cadastro de clientes (u_clientes): cliente no alto; abas Lista de Clientes / Unidades / Produtos.
export default function Clientes({ onFechar }) {
  const [clientes, setClientes] = useState([]);
  const [fCli, setFCli] = useState(null);
  const [unidades, setUnidades] = useState([]);
  const [fUni, setFUni] = useState(null);
  const [produtos, setProdutos] = useState([]);
  const [fProd, setFProd] = useState(null);
  const [referencias, setReferencias] = useState([]);
  const [tributos, setTributos] = useState([]);
  const [uniCom, setUniCom] = useState([]);
  const [aba, setAba] = useState('lista');
  const [abertoCli, setAbertoCli] = useState(true); // dados do cliente: abertos na lista, recolhidos ao editar unidades/produtos (mais espaço)
  const [abaProd, setAbaProd] = useState('lista');
  const [clienteAoLado, setClienteAoLado] = useState(() => { try { return localStorage.getItem('paes_cad_cli_lado') !== '0'; } catch { return true; } }); // lista de clientes ao lado de Unidades/Produtos
  const alternaLado = () => setClienteAoLado((v) => { try { localStorage.setItem('paes_cad_cli_lado', v ? '0' : '1'); } catch { /* ok */ } return !v; });
  const [conectar, setConectar] = useState(false);
  const [sitUni, setSitUni] = useState('ATIVO'); // filtro das unidades: ATIVO (padrão) | INATIVO | TODOS
  const [sitCli, setSitCli] = useState('ATIVO'); // filtro da lista de clientes: ATIVO (padrão) | INATIVO | TODOS
  const [aviso, setAviso] = useState(null);
  const [confirma, setConfirma] = useState(null);
  const [trocaCli, setTrocaCli] = useState(null); // { id_cliente } enquanto a janela "Mudar de cliente" está aberta
  const notificar = useCallback((tipo, m) => setAviso({ tipo, m }), []);
  useEffect(() => { if (!aviso) return undefined; const t = setTimeout(() => setAviso(null), 9000); return () => clearTimeout(t); }, [aviso]);
  const campoNomeUni = useRef(null);
  const campoRazao = useRef(null);

  const recCli = useCallback(async (id) => {
    try { const r = await api.get(CAM); setClientes(r); setFCli((f) => { const a = id ?? f; return r.some((x) => x.id === a) ? a : r[0]?.id ?? null; }); } catch (e) { notificar('erro', e.message); }
  }, [notificar]);
  useEffect(() => { recCli(); api.get('/cadastros/produtos/referencias').then(setReferencias).catch(() => {}); api.get('/tributos').then(setTributos).catch(() => {}); }, [recCli]);

  const clientesFiltrados = useMemo(() => (sitCli === 'TODOS' ? clientes : clientes.filter((c) => (String(c.ativo ?? 'ATIVO').toUpperCase() === 'INATIVO') === (sitCli === 'INATIVO'))), [clientes, sitCli]);
  const bCli = useBusca(clientesFiltrados, B_CLI, 'cad_clientes');
  useEffect(() => { if (clientesFiltrados.length && !clientesFiltrados.some((c) => c.id === fCli)) setFCli(clientesFiltrados[0].id); }, [clientesFiltrados]); // eslint-disable-line react-hooks/exhaustive-deps
  const cli0 = useEdicao({ lista: bCli.visiveis, foco: fCli, setFoco: setFCli, caminho: CAM, recarregar: recCli, aviso: notificar, confirmar: setConfirma, padrao: () => ({ ativo: 'ATIVO', programacao_ativo: 'True', pessoa: 'JURIDICA', comanda_nf: '1' }), texto: (r) => `o cliente ${r?.razao_social ?? ''}` });
  // novo cliente: o código sequencial já vem preenchido
  const cli = useMemo(() => ({
    ...cli0,
    incluir: async () => {
      const jaSujo = cli0.sujo;
      cli0.incluir();
      if (jaSujo) return;
      try { const r = await api.get(`${CAM}/proximo-codigo`); cli0.set('codigo', r.codigo); } catch (e) { notificar('erro', e.message); }
    },
  }), [cli0, notificar]); // eslint-disable-line react-hooks/exhaustive-deps

  const idCli = cli.atual?.id ?? null;
  const recUni = useCallback(async (id) => {
    try {
      const par = new URLSearchParams();
      if (conectar && idCli) par.set('cliente', idCli);
      par.set('situacao', sitUni);
      const r = await api.get(`${CAM}/unidades?${par}`);
      setUnidades(r); setFUni((f) => { const a = id ?? f; return r.some((x) => x.id === a) ? a : r[0]?.id ?? null; });
    } catch (e) { notificar('erro', e.message); }
  }, [conectar, sitUni, idCli, notificar]);
  useEffect(() => { recUni(); }, [recUni]);
  const bUni = useBusca(unidades, B_UNI, 'cad_unidades');
  const [pagUni, setPagUni] = useState(0); // grade de unidades paginada (desconectado: todas as unidades)
  const totPagUni = Math.max(1, Math.ceil(bUni.visiveis.length / POR_PAG));
  const pagUniOk = Math.min(pagUni, totPagUni - 1);
  const uniPagina = useMemo(() => bUni.visiveis.slice(pagUniOk * POR_PAG, (pagUniOk + 1) * POR_PAG), [bUni.visiveis, pagUniOk]);
  useEffect(() => { setPagUni(0); }, [bUni.termo, conectar, sitUni, idCli]); // nova pesquisa/filtro volta à 1ª página
  useEffect(() => { const i = bUni.visiveis.findIndex((x) => x.id === fUni); if (i >= 0) setPagUni(Math.floor(i / POR_PAG)); }, [fUni]); // eslint-disable-line react-hooks/exhaustive-deps -- navegador (◀ ▶) leva à página da unidade
  const uni = useEdicao({ lista: bUni.visiveis, foco: fUni, setFoco: setFUni, caminho: `${CAM}/unidades`, recarregar: recUni, aviso: notificar, confirmar: setConfirma, padrao: () => ({ ativo: 'True', id_cliente: idCli }), texto: (r) => `a unidade ${r?.nome ?? ''}` });

  const recProd = useCallback(async (id) => {
    if (!idCli) { setProdutos([]); setFProd(null); return; }
    try { const r = await api.get(`${CAM}/${idCli}/produtos`); setProdutos(r); setFProd((f) => { const a = id ?? f; return r.some((x) => x.id === a) ? a : r[0]?.id ?? null; }); } catch (e) { notificar('erro', e.message); }
  }, [idCli, notificar]);
  useEffect(() => { recProd(); }, [recProd]);
  const bProd = useBusca(produtos, B_PROD, 'cad_prod_cliente');
  const prod0 = useEdicao({ lista: bProd.visiveis, foco: fProd, setFoco: setFProd, caminho: '/cadastros/produtos', recarregar: recProd, aviso: notificar, confirmar: setConfirma, texto: (r) => `o produto ${r?.descricao ?? ''}`,
    padrao: () => ({ ativo: 'True', un: 'PC', id_cliente: idCli, id_referencia: referencias[0]?.id ?? null, pm: 'PRODUTO', peso: '0.05', peso_bruto: '0.05', divisor_basico: 1 }) });
  const refDesc = (id) => referencias.find((r) => r.id === Number(id))?.descricao ?? '';
  // (a remontagem da descrição da expedição ao marcar as opções — cbCortadoClick — agora está no ProdutoForm, para o cadastro de produtos e esta aba)
  const prod = useMemo(() => ({
    ...prod0,
    incluir: async () => {
      if (prod0.sujo) { prod0.incluir(); return; }
      prod0.incluir();
      try { const r = await api.get(`/cadastros/produtos/proximo-codigo?cliente=${idCli}`); prod0.set('codigo', r.codigo); } catch (e) { notificar('erro', e.message); }
    },
  }), [prod0, referencias, idCli, notificar]); // eslint-disable-line react-hooks/exhaustive-deps

  const idCom = uni.v('id_cliente_comandas');
  useEffect(() => { // cxDBLookupComboBox2Enter: unidades do cliente de destino das comandas
    if (!idCom) { setUniCom([]); return; }
    api.get(`${CAM}/unidades?cliente=${Number(idCom)}`).then(setUniCom).catch(() => setUniCom([]));
  }, [idCom]);

  const tabela = () => { const { corpo, css } = tabelaPrecos(cli.atual?.razao_social ?? '', produtos); imprimirHtml(corpo, css); };
  const etiquetas = async (homenagem, unica) => {
    try {
      let us;
      if (unica) { if (!uni.atual) { notificar('erro', 'Selecione uma unidade.'); return; } us = [uni.atual]; } else {
        // "todas" = unidades ATIVAS do cliente (cozinha) em referência; Boas Festas sai para todas, mesmo sem nutricionista informado
        if (!idCli) { notificar('erro', 'Selecione um cliente.'); return; }
        us = await api.get(`${CAM}/nutricionistas?cliente=${idCli}${homenagem ? '' : '&semNutri=1'}`);
      }
      if (!us.length) { notificar('erro', unica ? 'Nenhuma unidade com nutricionista informado.' : 'Nenhuma unidade ativa neste cliente para imprimir.'); return; }
      if (!unica && !(await confirmar(`Imprimir ${us.length} etiqueta(s) — unidades ativas de ${cli.atual?.razao_social ?? 'este cliente'}?`))) return;
      await imprimirDocumento('etiqueta-nutricionista', { ...etiquetasNutricionista(us, homenagem), semNavegador: temDestino('etiqueta-nutricionista') }, notificar);
    } catch (e) { notificar('erro', e.message); }
  };
  const listagem = () => { const { corpo, css } = listagemUnidades(bUni.visiveis); imprimirHtml(corpo, css); };

  const offU = !uni.atual && !uni.novo;
  const offC = !cli.atual && !cli.novo;
  const tiposU = TIPOS.includes(uni.v('tipo_faturamento')) || !uni.v('tipo_faturamento') ? TIPOS : [uni.v('tipo_faturamento'), ...TIPOS];
  const nomeCli = (c) => (c ? `${c.codigo ? `${c.codigo} · ` : ''}${c.razao_social ?? ''}` : '—'); // "código · razão social"
  const mudarCliente = async () => {
    try {
      const r = await api.post(`${CAM}/unidades/${fUni}/mudar-cliente`, { id_cliente: Number(trocaCli.id_cliente) });
      setTrocaCli(null); await recUni(fUni);
      notificar('ok', `Unidade agora é de ${r.cliente}. Atualizados: ${r.fixa} da fixa, ${r.status} dias e ${r.diaria} itens da diária (de hoje em diante).`);
    } catch (e) { notificar('erro', e.message); }
  };
  const irCliente = () => { // abre o cliente dono da unidade (limpa a pesquisa de clientes para ele aparecer)
    const id = Number(uni.v('id_cliente')); if (!id) return;
    if (uni.sujo) { notificar('erro', 'Grave ou desfaça as alterações da unidade antes de trocar de cliente.'); return; }
    bCli.setTermo('');
    if (cli.selecionar(id)) setAba('lista');
  };
  const ABAS = [['lista', 'Lista de clientes'], ['uni', 'Unidades'], ['prod', 'Produtos']];
  const BOTOES_ETQ = [['Dia do nutricionista — todas', () => etiquetas(true, false)], ['Boas Festas — todas', () => etiquetas(false, false)],
    ['Dia do nutricionista — esta unidade', () => etiquetas(true, true)], ['Boas Festas — esta unidade', () => etiquetas(false, true)], ['Listagem das unidades', listagem]];

  return (
    <div className="cd">
      <Toast aviso={aviso} />
      <div className="cd-barra">
        <Navegador ed={cli} onEditar={() => campoRazao.current?.focus()} />
        <b className="cd-titulo">{cli.novo ? cli.v('razao_social') || 'Novo cliente' : cli.atual?.razao_social}</b>
        <label className="cd-filtro" title="Ligado: a aba Unidades mostra só as unidades do cliente selecionado. Desligado: todas as unidades (paginadas)."><input type="checkbox" checked={conectar} onChange={(e) => setConectar(e.target.checked)} />Só unidades deste cliente</label>
        <button type="button" className="cd-btn" onClick={tabela}>🖨 Tabela de preços</button>
        <span className="cd-esp-barra" />
        <span className="cd-sit" role="group" aria-label="Situação dos clientes">{[['ATIVO', 'Ativos'], ['INATIVO', 'Inativos'], ['TODOS', 'Todos']].map(([k, t]) => <button type="button" key={k} className={`cd-btn${sitCli === k ? ' on' : ''}`} aria-pressed={sitCli === k} onClick={() => setSitCli(k)}>{t}</button>)}</span>
        <Busca busca={bCli} total={clientesFiltrados.length} placeholder="Pesquisar cliente (nome, código, CNPJ, cidade…)" className="larga" />
        <button type="button" className="cd-btn" title="Fechar tela de clientes" onClick={onFechar}>Fechar</button>
      </div>

      <details className="cd-cliente" open={abertoCli} onToggle={(e) => setAbertoCli(e.currentTarget.open)}>
        <summary>Dados do cliente</summary>
        <div className="cd-secoes cd-4col">
          <Secao titulo="Identificação" icone="🏢">
            <Campo rotulo="Código" span={3}><Txt ed={cli} k="codigo" /></Campo>
            <Campo rotulo="Nome" span={9}><Txt ed={cli} k="razao_social" ref={campoRazao} /></Campo>
            <Campo rotulo="CNPJ" span={6}><Txt ed={cli} k="cnpj" /></Campo>
            <Campo rotulo="Inscrição estadual" span={6}><Txt ed={cli} k="ie" /></Campo>
            <div className="cd-radios" style={{ gridColumn: 'span 12' }}>
              <b>Pessoa</b>
              {['FISICA', 'JURIDICA'].map((o) => <label key={o}><input type="radio" name="pessoa" disabled={offC} checked={cli.v('pessoa') === o} onChange={() => cli.set('pessoa', o)} />{o === 'FISICA' ? 'Física' : 'Jurídica'}</label>)}
            </div>
            <Chave ed={cli} k="ativo" rotulo="Ativo" sim="ATIVO" nao="INATIVO" span={6} />
            <Chave ed={cli} k="programacao_ativo" rotulo="Programação" span={6} />
          </Secao>
          <Secao titulo="Endereço" icone="📍">
            <Campo rotulo="Endereço" span={9}><Txt ed={cli} k="endereco" /></Campo>
            <Campo rotulo="Nº" span={3}><Txt ed={cli} k="endereco_numero" /></Campo>
            <Campo rotulo="Bairro" span={12}><Txt ed={cli} k="bairro" /></Campo>
            <Campo rotulo="CEP (🔍 busca o endereço)" span={4}><CepCampo ed={cli} campos={{ endereco: 'endereco', bairro: 'bairro', cidade: 'cidade', uf: 'uf' }} avisa={notificar} /></Campo>
            <Campo rotulo="Cidade" span={5}><Txt ed={cli} k="cidade" /></Campo>
            <Campo rotulo="UF" span={1}><Txt ed={cli} k="uf" maxLength={2} /></Campo>
            <Campo rotulo="Código IBGE" span={2}><IbgeCampo uf={cli.v('uf')} cidade={cli.v('cidade')} /></Campo>
          </Secao>
          <Secao titulo="Contato" icone="☎️">
            <Campo rotulo="Telefone" span={12}><Txt ed={cli} k="fone" /></Campo>
            <Campo rotulo="Contato" span={12}><Txt ed={cli} k="contato" /></Campo>
            <Campo rotulo="E-mail para envio de Danfe/XML (NFe)" span={12}><Txt ed={cli} k="email_nfe" data-minusculas /></Campo>
          </Secao>
          <Secao titulo="Faturamento e NFe" icone="🧾">
            <Campo rotulo="Condições de pagamento (informações adicionais)" span={12}><Txt ed={cli} k="informacoes_nf1" /></Campo>
            <Campo rotulo="Informações para o corpo da NFe" span={12}><Txt ed={cli} k="informacoes_nf2" /></Campo>
            <Campo rotulo="Dias p/ vencimento" span={4}><Txt ed={cli} k="dias_vencto" inputMode="numeric" /></Campo>
            <div className="cd-radios" style={{ gridColumn: 'span 8' }}>
              <b>Faturar</b>
              {[['0', 'Por comanda'], ['1', 'Por NF']].map(([v, r]) => <label key={v}><input type="radio" name="comanda_nf" disabled={offC} checked={String(cli.v('comanda_nf')) === v} onChange={() => cli.set('comanda_nf', v)} />{r}</label>)}
            </div>
          </Secao>
        </div>
      </details>

      <div className="cd-abas" role="tablist">
        {ABAS.map(([k, r]) => <button key={k} type="button" role="tab" aria-selected={aba === k} className={aba === k ? 'on' : ''} onClick={() => { setAba(k); setAbertoCli(k === 'lista'); }}>{r}</button>)}
        {aba !== 'lista' && <button type="button" className={`cd-lado-bt${clienteAoLado ? ' on' : ''}`} aria-pressed={clienteAoLado} onClick={alternaLado} title="Mostra a lista de clientes ao lado, para trocar de cliente sem voltar à aba Clientes">⬌ Clientes ao lado</button>}
      </div>

      {aba === 'lista' && <div className="cd-corpo cd-unico"><GradeCad cols={COLS_CLI} rows={bCli.visiveis} ordem={bCli.ordem} onOrdenar={bCli.ordenar} foco={fCli} onSel={cli.selecionar} vazio="Nenhum cliente" /></div>}

      {aba !== 'lista' && <div className={`cd-split${clienteAoLado ? ' com-cli' : ''}`}>
        {clienteAoLado && (
          <aside className="cd-cli-lado" aria-label="Clientes">
            <Busca busca={bCli} total={clientesFiltrados.length} placeholder="Pesquisar cliente…" className="larga" />
            <GradeCad cols={COLS_CLI_LADO} rows={bCli.visiveis} ordem={bCli.ordem} onOrdenar={bCli.ordenar} foco={fCli} onSel={cli.selecionar} vazio="Nenhum cliente" />
          </aside>
        )}
        <div className="cd-split-corpo">
      {aba === 'uni' && (
        <div className="cd-corpo cd-uni">
          <section className="cd-lado larga">
            <div className="cd-busca-linha cd-busca-uni">
              <Busca busca={bUni} total={unidades.length} placeholder="Pesquisar unidade (nome, código, endereço, bairro…)" />
              <span className="cd-sit" role="group" aria-label="Situação das unidades">{[['ATIVO', 'Ativas'], ['INATIVO', 'Inativas'], ['TODOS', 'Todas']].map(([k, t]) => <button type="button" key={k} className={`cd-btn${sitUni === k ? ' on' : ''}`} aria-pressed={sitUni === k} onClick={() => setSitUni(k)}>{t}</button>)}</span>
            </div>
            <GradeCad cols={COLS_UNI} rows={uniPagina} ordem={bUni.ordem} onOrdenar={bUni.ordenar} foco={fUni} onSel={uni.selecionar} onDbl={(id) => { if (uni.selecionar(id)) setTimeout(() => campoNomeUni.current?.focus(), 0); }} vazio="Nenhuma unidade" />
            <footer className="cd-rodape-lista cd-pag">
              <span>{bUni.visiveis.length} unidade(s){conectar ? ' deste cliente' : ' — todas'}</span>
              {totPagUni > 1 && <span className="cd-pag-ctl">
                <button type="button" className="cd-btn" disabled={pagUniOk === 0} onClick={() => setPagUni(0)} title="Primeira página">⏮</button>
                <button type="button" className="cd-btn" disabled={pagUniOk === 0} onClick={() => setPagUni(pagUniOk - 1)}>‹ Anterior</button>
                <b>Página {pagUniOk + 1} de {totPagUni}</b>
                <button type="button" className="cd-btn" disabled={pagUniOk >= totPagUni - 1} onClick={() => setPagUni(pagUniOk + 1)}>Próxima ›</button>
                <button type="button" className="cd-btn" disabled={pagUniOk >= totPagUni - 1} onClick={() => setPagUni(totPagUni - 1)} title="Última página">⏭</button>
              </span>}
            </footer>
          </section>
          <main className="cd-rola">
            <div className="cd-minibarra">
              <Navegador compacto ed={uni} onEditar={() => campoNomeUni.current?.focus()} />
            </div>
            <div className="cd-secoes">
              <Secao titulo="Unidade" icone="🏪">
                <Campo rotulo="Cliente dono da unidade" span={12}>
                  <span className="cd-dono">
                    <b>{nomeCli(clientes.find((c) => c.id === Number(uni.v('id_cliente'))))}</b>
                    <button type="button" className="cd-btn" disabled={!uni.v('id_cliente') || uni.novo} onClick={irCliente} title="Abre o cadastro do cliente dono desta unidade">👤 Ir para o cliente</button>
                    <button type="button" className="cd-btn" disabled={!uni.v('id_cliente') || uni.novo || uni.sujo} onClick={() => setTrocaCli({ id_cliente: '' })} title="Passa a unidade para outro cliente (o histórico fica com o cliente antigo)">🔁 Mudar de cliente</button>
                  </span>
                </Campo>
                <Campo rotulo="Código" span={3}><Txt ed={uni} k="codigo" /></Campo>
                <Campo rotulo="Nome" span={6}><Txt ed={uni} k="nome" ref={campoNomeUni} /></Campo>
                <Campo rotulo="Contato" span={3}><Txt ed={uni} k="contato" /></Campo>
                <Chave ed={uni} k="ativo" rotulo="Ativa" span={4} />
                <Chave ed={uni} k="emite_comanda_diaria" rotulo="Comanda diária" span={4} />
                <Chave ed={uni} k="quitar_automaticamente" rotulo="Quitar automaticamente" span={4} />
              </Secao>
              <Secao titulo="Endereço" icone="📍">
                <Campo rotulo="Endereço" span={7}><Txt ed={uni} k="endereco" /></Campo>
                <Campo rotulo="Nº" span={2}><Txt ed={uni} k="numero" /></Campo>
                <Campo rotulo="Complemento" span={3}><Txt ed={uni} k="complemento" /></Campo>
                <Campo rotulo="CEP (🔍 busca o endereço)" span={3}><CepCampo ed={uni} campos={{ endereco: 'endereco', bairro: 'bairro', cidade: 'cidade', uf: 'uf' }} avisa={notificar} /></Campo>
                <Campo rotulo="Bairro" span={3}><Txt ed={uni} k="bairro" /></Campo>
                <Campo rotulo="Cidade" span={3}><Txt ed={uni} k="cidade" /></Campo>
                <Campo rotulo="UF" span={1}><Txt ed={uni} k="uf" maxLength={2} /></Campo>
                <Campo rotulo="Código IBGE" span={2}><IbgeCampo uf={uni.v('uf')} cidade={uni.v('cidade')} /></Campo>
                <Campo rotulo="Telefone" span={4}><Txt ed={uni} k="telefone" /></Campo>
                <Campo rotulo="Região" span={4}><Txt ed={uni} k="regiao" list="cad-regioes" /><datalist id="cad-regioes">{REGIOES.map((r) => <option key={r} value={r} />)}</datalist></Campo>
                <Campo rotulo="Nutricionista" span={4}><Txt ed={uni} k="nutricionista_nome" /></Campo>
              </Secao>
              <Secao titulo="Fiscal e entrega" icone="🧾">
                <Campo rotulo="NFe emitida para" span={12}>
                  <label className="cad-chk"><input type="checkbox" disabled={offU} checked={String(uni.v('emite_nfe_unidade')) === 'True'} onChange={(e) => uni.set('emite_nfe_unidade', e.target.checked ? 'True' : 'False')} />Emitir a NFe em nome DESTA UNIDADE (desmarcado: emite para o cliente/cozinha, com os dados do cliente)</label>
                </Campo>
                <Campo rotulo="Razão social (NFe da unidade)" span={12}><Txt ed={uni} k="razao_social" /></Campo>
                <Campo rotulo="CNPJ" span={4}><Txt ed={uni} k="cnpj" /></Campo>
                <Campo rotulo="Inscrição estadual" span={4}><Txt ed={uni} k="ie" /></Campo>
                <Campo rotulo="Tipo de faturamento (NF)" span={4}>
                  <select disabled={offU} value={uni.v('tipo_faturamento') ?? ''} onChange={(e) => uni.set('tipo_faturamento', e.target.value)}><option value="" />{tiposU.map((t) => <option key={t}>{t}</option>)}</select>
                </Campo>
                <Campo rotulo="Placa do veículo" span={4}><Txt ed={uni} k="veiculo_placa" /></Campo>
                <Campo rotulo="UF do veículo" span={2}><Txt ed={uni} k="veiculo_uf" maxLength={2} /></Campo>
                <Campo rotulo="E-mail para Danfe/XML (NFe)" span={6}><Txt ed={uni} k="email_nfe" data-minusculas /></Campo>
              </Secao>
              <Secao titulo="Emitir comandas para outro destino" icone="🔀">
                <Campo rotulo="Cliente (código)" span={3}><Txt ed={uni} k="id_cliente_comandas" inputMode="numeric" /></Campo>
                <Campo rotulo="Cliente" span={9}>
                  <select disabled={offU} value={uni.v('id_cliente_comandas') ?? ''} onChange={(e) => uni.set('id_cliente_comandas', e.target.value === '' ? null : Number(e.target.value))}><option value="" />{clientes.map((c) => <option key={c.id} value={c.id}>{nomeCli(c)}</option>)}</select>
                </Campo>
                <Campo rotulo="Unidade (código)" span={3}><Txt ed={uni} k="id_unidade_comandas" inputMode="numeric" /></Campo>
                <Campo rotulo="Unidade" span={9}>
                  <select disabled={offU} value={uni.v('id_unidade_comandas') ?? ''} onChange={(e) => uni.set('id_unidade_comandas', e.target.value === '' ? null : Number(e.target.value))}><option value="" />{uniCom.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>
                </Campo>
              </Secao>
              <Secao titulo="Etiquetas e listagem" icone="🏷️">
                {BOTOES_ETQ.map(([r, f]) => <button key={r} type="button" className="cd-btn" style={{ gridColumn: 'span 6' }} onClick={f}>{r}</button>)}
              </Secao>
            </div>
          </main>
        </div>
      )}

      {aba === 'prod' && (
        <div className="cd-corpo cd-uni">
          <section className="cd-lado larga">
            <div className="cd-abas" role="tablist">
              {[['lista', 'Produtos do cliente'], ['refs', 'Referências']].map(([k, r]) => <button key={k} type="button" role="tab" aria-selected={abaProd === k} className={abaProd === k ? 'on' : ''} onClick={() => setAbaProd(k)}>{r}</button>)}
            </div>
            {abaProd === 'lista' && <div className="cd-busca-linha"><Busca busca={bProd} total={produtos.length} placeholder="Pesquisar produto…" /></div>}
            {abaProd === 'lista' && <GradeCad cols={COLS_PROD} rows={bProd.visiveis} ordem={bProd.ordem} onOrdenar={bProd.ordenar} foco={fProd} onSel={prod.selecionar} vazio="Nenhum produto" />}
            {abaProd === 'refs' && <GradeCad cols={COLS_REFS} rows={referencias} foco={null} onSel={() => {}} vazio="Nenhuma referência" />}
          </section>
          <main className="cd-rola">
            <div className="cd-minibarra">
              <Navegador compacto ed={prod} onEditar={() => {}} desabilitado={!idCli} />
              <button type="button" className="cd-btn" onClick={tabela}>🖨 Tabela de preços</button>
            </div>
            <ProdutoForm ed={prod} layout="cli" clientes={clientes} referencias={referencias} tributos={tributos} />
          </main>
        </div>
      )}
        </div>
      </div>}
      {trocaCli && (
        <Modal titulo="Mudar a unidade de cliente" onFechar={() => setTrocaCli(null)}>
          <div style={{ display: 'grid', gap: 10, minWidth: 340 }}>
            <p><b>{uni.atual?.nome}</b> hoje é de <b>{nomeCli(clientes.find((c) => c.id === Number(uni.v('id_cliente'))))}</b>.</p>
            <select value={trocaCli.id_cliente} onChange={(e) => setTrocaCli({ id_cliente: e.target.value })} aria-label="Novo cliente"><option value="">Escolha o novo cliente…</option>{[...clientes].filter((c) => c.id !== Number(uni.v('id_cliente'))).sort((a, b) => String(a.razao_social).localeCompare(String(b.razao_social))).map((c) => <option key={c.id} value={c.id}>{nomeCli(c)}</option>)}</select>
            <small>Passam para o novo cliente: a unidade, a programação fixa e a programação de hoje em diante. Dias passados, comandas e notas já emitidas ficam com o cliente antigo.</small>
            <div><button type="button" className="cd-btn" disabled={!trocaCli.id_cliente} onClick={mudarCliente}>Confirmar mudança</button> <button type="button" className="cd-btn" onClick={() => setTrocaCli(null)}>Cancelar</button></div>
          </div>
        </Modal>
      )}
      {confirma && <Confirma texto={confirma.texto} onSim={confirma.sim} onFechar={() => setConfirma(null)} />}
    </div>
  );
}
