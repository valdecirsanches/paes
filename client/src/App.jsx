import { sincronizaLayout } from './lib/ajustes.js';
import Ajuda from './components/Ajuda.jsx';
import { abrirHistorico } from './components/NovaVersao.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, imagemApi } from './api.js';
import Diaria from './screens/Diaria.jsx';
import Dashboard from './screens/Dashboard.jsx';
import Conflitos from './screens/Conflitos.jsx';
import { aoPedirConflitos } from './lib/navega.js';
import Mercadorias from './screens/Mercadorias.jsx';
import Producao from './screens/Producao.jsx';
import Reclamacoes from './screens/Reclamacoes.jsx';
import Extras from './screens/Extras.jsx';
import { ligaCaixaAlta } from './lib/caixaAlta.js';
import ExtrasBaixa from './screens/ExtrasBaixa.jsx';
import RelatorioNfes from './screens/RelatorioNfes.jsx';
import Reajuste from './screens/Reajuste.jsx';
import DiferencaIcms from './screens/DiferencaIcms.jsx';
import NfsConfirmadas from './screens/NfsConfirmadas.jsx';
import Faturamento from './screens/Faturamento.jsx';
import NFe from './screens/NFe.jsx';
import { CHAVE_NFE_BUSCA, numeroNfeDaUrl } from './lib/abrirNfe.js';
import Comandas from './screens/Comandas.jsx';
import Tributos from './screens/Tributos.jsx';
import { statusAgente, lerMapa, AGENTE } from './lib/impressora.js';
import { preaquece } from './lib/mercCache.js';
import Impressoras from './screens/Impressoras.jsx';
import InstalarAgente from './screens/InstalarAgente.jsx';
import Clientes from './screens/Clientes.jsx';
import Produtos from './screens/Produtos.jsx';
import Funcionarios from './screens/Funcionarios.jsx';
import Itinerario from './screens/Itinerario.jsx';
import Cargas from './screens/Cargas.jsx';
import Login from './screens/Login.jsx';
import { setFabrica } from './lib/perfil.js';
import FabricaApp from './fabrica/FabricaApp.jsx';
import RelatorioNfce from './screens/RelatorioNfce.jsx';
import CupomFiscal from './screens/CupomFiscal.jsx';
import ConfigWhatsapp from './screens/ConfigWhatsapp.jsx';
import AcessoRemoto from './screens/AcessoRemoto.jsx';
import BackupRestauracao from './screens/BackupRestauracao.jsx';
import ConfigFiscal from './screens/ConfigFiscal.jsx';
import Auditoria from './screens/Auditoria.jsx';
import Aparencia from './screens/Aparencia.jsx';
import TemaControles from './components/TemaControles.jsx';
import { carregarTemaDoUsuario } from './lib/tema.js';
import TelaPrincipal from './screens/TelaPrincipal.jsx';
import VozAssistente from './screens/VozAssistente.jsx';
import Usuarios from './screens/Usuarios.jsx';
import Dispositivos from './screens/Dispositivos.jsx';
import DispositivoBloqueado from './screens/DispositivoBloqueado.jsx';
import AlterarSenha from './screens/AlterarSenha.jsx';

// Menu "Programação" do sistema antigo. `tela` = componente já convertido; sem tela = próxima fase.
const TELAS = {
  dashboard: { titulo: 'Dashboard', Tela: Dashboard },
  conflitos: { titulo: 'Problemas da programação', Tela: Conflitos },
  diaria: { titulo: 'Programação diária', Tela: Diaria },
  mercadorias: { titulo: 'Venda de mercadorias', Tela: Mercadorias },
  producao: { titulo: 'Produção', Tela: Producao },
  itinerario: { titulo: 'Controle do itinerário', Tela: Itinerario },
  cargas: { titulo: 'Roteiro de cargas', Tela: Cargas },
  reclamacoes: { titulo: 'Reclamações', Tela: Reclamacoes },
  extras: { titulo: 'Pedidos extras', Tela: Extras }, // entrada do pedido (dispositivo só da fábrica)
  extrasbaixa: { titulo: 'Pedidos extras (baixa)', Tela: ExtrasBaixa }, // faturamento: marca os já digitados na programação
  faturamento: { titulo: 'Faturamento', Tela: Faturamento },
  comandas: { titulo: 'Controle de comandas', Tela: Comandas },
  nfe: { titulo: 'Nota Fiscal - Eletrônica', Tela: NFe },
  tributos: { titulo: 'Códigos de Tributação de produtos', Tela: Tributos },
  impressoras: { titulo: 'Configurar impressoras', Tela: Impressoras },
  instalar: { titulo: 'Instalar agente de impressão', Tela: InstalarAgente },
  clientes: { titulo: 'Cadastro de Clientes', Tela: Clientes },
  produtos: { titulo: 'Produtos', Tela: Produtos },
  dispositivos: { titulo: 'Dispositivos autorizados', Tela: Dispositivos },
  auditoria: { titulo: 'Auditoria', Tela: Auditoria },
  usuarios: { titulo: 'Cadastro de usuários', Tela: Usuarios },
  telaprincipal: { titulo: 'Imagem da tela principal', Tela: TelaPrincipal },
  vozassistente: { titulo: 'Voz do assistente', Tela: VozAssistente },
  aparencia: { titulo: 'Aparência', Tela: Aparencia },
  funcionarios: { titulo: 'Cadastro de funcionários', Tela: Funcionarios },
  relnfes: { titulo: 'Relatório de NFEs', Tela: RelatorioNfes },
  reajuste: { titulo: 'Reajuste tabela de preços', Tela: Reajuste },
  difIcms: { titulo: 'Diferença de ICMS', Tela: DiferencaIcms },
  relnfce: { titulo: 'Relatório de NFC-e', Tela: RelatorioNfce },
  cupomfiscal: { titulo: 'Cupom Fiscal (PDV)', Tela: CupomFiscal },
  configwhatsapp: { titulo: 'Configuração WhatsApp', Tela: ConfigWhatsapp },
  acessoremoto: { titulo: 'Acesso remoto', Tela: AcessoRemoto },
  backup: { titulo: 'Backup e restauração', Tela: BackupRestauracao },
  configfiscal: { titulo: 'Configuração Fiscal', Tela: ConfigFiscal },
  nfsconf: { titulo: 'Leitura de NFs confirmadas', Tela: NfsConfirmadas },
};
// Menus do sistema antigo. Itens sem tela em TELAS ainda são de próximas fases (aparecem esmaecidos).
const MENUS = [
  { id: 'prog', rotulo: 'Programação', icone: '🗓️', itens: [['dashboard', 'Dashboard', '📊'], ['diaria', 'Fixa/Diária', '📋'], ['conflitos', 'Verificar problemas de programação', '🔎'], ['mercadorias', 'Mercadorias', '🛒'], ['producao', 'Produção', '🥖'], ['itinerario', 'Itinerário', '🧭'], ['cargas', 'Cargas', '🚚'], ['reclamacoes', 'Reclamações', '💬']] },
  { id: 'fat', rotulo: 'Faturamento', icone: '💳', itens: [['faturamento', 'Faturamento', '💳'], ['comandas', 'Controle de comandas', '🧾'], ['cupomfiscal', 'Cupom Fiscal (PDV)', '🧾'], ['relnfce', 'Relatório de NFC-e', '📊'], ['nfe', 'NFe', '📑'], ['tributos', 'Tributos', '🏷️'], ['quitacao', 'Quitação', '💰']] },
  { id: 'cad', rotulo: 'Cadastros', icone: '👥', itens: [['clientes', 'Clientes', '🏢'], ['produtos', 'Produtos', '🍞'], ['funcionarios', 'Funcionários', '🧑‍🍳'], ['usuarios', 'Usuários', '🔑']] },
  { id: 'outros', rotulo: 'Outros', icone: '📦', itens: [['extrasbaixa', 'Pedidos extras', '🛍'], ['relnfes', 'Relatório de NFEs', '📊'], ['reajuste', 'Reajuste tabela de preços', '💲'], ['difIcms', 'Diferença de ICMS', '🧮'], ['nfsconf', 'Leitura de NFs confirmadas', '📥'], ['configfiscal', 'Configuração Fiscal', '⚙️'], ['configwhatsapp', 'Configuração WhatsApp', '💬'], ['acessoremoto', 'Acesso remoto', '🖥']] },
  { id: 'ferr', rotulo: 'Ferramentas', icone: '🛠️', itens: [['impressoras', 'Configurar impressoras', '🖨️'], ['instalar', 'Instalar agente de impressão', '⬇️'], ['dispositivos', 'Dispositivos autorizados', '🖥'], ['auditoria', 'Auditoria', '🕵️'], ['telaprincipal', 'Imagem da tela principal', '🖼'], ['vozassistente', 'Voz do assistente', '🔊'], ['backup', 'Backup e restauração', '💾'], ['aparencia', 'Aparência (cores)', '🎨']] },
];
// telas em que o texto digitado vai sempre em MAIÚSCULAS (Diária/Fixa e Cadastros)
const CAIXA_ALTA = new Set(['diaria', 'clientes', 'produtos', 'funcionarios']);
ligaCaixaAlta();
const MENUS_FUTUROS = [];
// Dispositivo liberado só para a fábrica (menu do sistema da fábrica): Programação, Produção, Mercadorias, Cargas, Reclamações, Pedidos extras + impressoras.
const ORDEM_FABRICA = ['diaria', 'producao', 'mercadorias', 'cargas', 'reclamacoes', 'extras']; // mesma ordem do menu do sistema da fábrica
const MENUS_FABRICA = [{ ...MENUS[0], itens: ORDEM_FABRICA.map((k) => (k === 'extras' ? ['extras', 'Pedidos extras', '🛍'] : MENUS[0].itens.find(([x]) => x === k))) }, { ...MENUS[4], itens: MENUS[4].itens.filter(([k]) => k !== 'dispositivos' && k !== 'auditoria' && k !== 'telaprincipal') }];

export default function App() {
  const [abertas, setAbertas] = useState([]);
  const [popUsuario, setPopUsuario] = useState(false);
  const [fundo, setFundo] = useState('/principal-paes.jpg'); // imagem da tela principal (padrão ou a escolhida em Ferramentas)
  const carregaFundo = useCallback(async () => { try { const i = await api.get('/tela-principal'); const u = i.personalizada ? await imagemApi(`/tela-principal/imagem?v=${i.versao}`) : null; setFundo(u ?? '/principal-paes.jpg'); } catch { /* fica a imagem atual */ } }, []);
  useEffect(() => { window.addEventListener('tela-principal-alterada', carregaFundo); return () => window.removeEventListener('tela-principal-alterada', carregaFundo); }, [carregaFundo]);
  const [ativa, setAtiva] = useState(null);
  // ao abrir/voltar para uma tela com lista de unidades/clientes (Diária, Comandas, Faturamento) o foco vai para a lista:
  // o usuário já começa a digitar para localizar, sem clicar antes (tenta de novo após o carregamento)
  useEffect(() => {
    if (!ativa) return undefined;
    const foca = () => {
      const a = document.activeElement;
      if (a && a.closest?.('.slot:not([hidden])') && a.matches?.('input, select, textarea')) return; // já está digitando num campo
      document.querySelector('.slot:not([hidden]) [data-foco-inicial]')?.focus({ preventScroll: true });
    };
    const t1 = setTimeout(foca, 250); const t2 = setTimeout(foca, 1200);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [ativa]);
  const [saude, setSaude] = useState(null);
  const [impr, setImpr] = useState(null); // estado do agente de impressão desta estação
  const [ambiente, setAmbiente] = useState(null); // 1 produção · 2 homologação (emissão de NFe)
  const nfeDaUrl = useRef(numeroNfeDaUrl()); // aba aberta por "Abrir nota": ?nfe=NÚMERO
  const [usuario, setUsuario] = useState(null); // null = sem sessão (tela de login)
  useEffect(() => { if (usuario) carregaFundo(); }, [usuario, carregaFundo]);
  const [verificando, setVerificando] = useState(true);
  const [codDisp, setCodDisp] = useState(''); // código deste navegador (o mesmo da tela de Dispositivos autorizados)
  const [ambas, setAmbas] = useState(false); // dispositivo liberado para Faturamento E Fábrica: pode alternar entre as duas janelas
  const [modoFab, setModoFab] = useState(() => { try { return localStorage.getItem('paes_modo_fabrica') === '1'; } catch { return false; } });
  const alterna = (v) => { setModoFab(v); try { localStorage.setItem('paes_modo_fabrica', v ? '1' : '0'); } catch { /* sem armazenamento */ } };
  const [bloqueio, setBloqueio] = useState(null); // dispositivo não habilitado: { codigo, message }
  const [trocaSenha, setTrocaSenha] = useState(false);
  const [menuAberto, setMenuAberto] = useState(null);
  const barra = useRef(null);
  useEffect(() => { // fecha o menu ao clicar fora ou com Esc
    const fora = (e) => { if (barra.current && !barra.current.contains(e.target)) setMenuAberto(null); };
    const esc = (e) => { if (e.key === 'Escape') setMenuAberto(null); };
    document.addEventListener('pointerdown', fora); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', esc); };
  }, []);
  useEffect(() => { // dispositivo habilitado? (a tela de bloqueio mostra o código; qualquer chamada barrada também aciona o evento)
    api.get('/dispositivo').then((d) => { if (d?.codigo) setCodDisp(d.codigo); if (d && d.habilitado === false) setBloqueio(d); setAmbas(Boolean(d?.exigido && d.habilitado && d.areas?.includes('fabrica') && d.areas?.includes('faturamento'))); }).catch(() => {});
    const f = (e) => setBloqueio(e.detail ?? { codigo: '' });
    window.addEventListener('dispositivo-bloqueado', f);
    return () => window.removeEventListener('dispositivo-bloqueado', f);
  }, []);
  useEffect(() => { api.get('/health').then(setSaude).catch((e) => setSaude({ ok: false, message: e.message })); }, []);
  const [popTema, setPopTema] = useState(false);
  const [versaoTema, setVersaoTema] = useState(0);
  useEffect(() => { if (usuario) carregarTemaDoUsuario(api).then(() => setVersaoTema((v) => v + 1)); }, [usuario?.usuario]); // eslint-disable-line react-hooks/exhaustive-deps -- tema do usuário vem do servidor ao entrar
  useEffect(() => { if (usuario) sincronizaLayout({ forcar: true }); }, [usuario]); // layout de etiquetas compartilhado entre estações
  useEffect(() => { if (usuario) preaquece(); }, [usuario]); // Mercadorias de hoje já na memória quando a tela for aberta
  useEffect(() => { // ao atualizar a página: só volta ao login se o servidor disser "sem sessão"; se a API ainda está subindo (rede/5xx), tenta de novo
    let vivo = true;
    (async () => {
      for (let t = 0; t < 12 && vivo; t += 1) {
        try { const u = await api.get('/auth/me'); if (vivo) setUsuario(u); break; } catch (e) {
          if (e.status === 401 || (e.status && e.status < 500 && e.status !== 408 && e.status !== 429)) { if (vivo) setUsuario(null); break; }
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      if (vivo) setVerificando(false);
    })();
    return () => { vivo = false; };
  }, []);
  useEffect(() => { // ambiente de emissão da NFe: sempre visível no menu (recarrega após gravar a configuração)
    if (!usuario || usuario.fabrica) { setAmbiente(null); return undefined; }
    const ler = () => api.get('/nfe/ambiente').then((r) => setAmbiente(r.ambiente)).catch(() => setAmbiente(0));
    ler(); window.addEventListener('ambiente-alterado', ler);
    return () => window.removeEventListener('ambiente-alterado', ler);
  }, [usuario]);
  const [zapEstado, setZapEstado] = useState(null);
  useEffect(() => { // WhatsApp: ícone no topo (verde conectado / vermelho desconectado); só aparece quando a configuração está ativa
    if (!usuario || usuario.fabrica) { setZapEstado(null); return undefined; }
    const ler = () => api.get('/whatsapp/estado').then((r) => setZapEstado(r.ativo ? r.estado : null)).catch(() => {});
    ler(); const t = setInterval(ler, 30000); window.addEventListener('whatsapp-alterado', ler);
    return () => { clearInterval(t); window.removeEventListener('whatsapp-alterado', ler); };
  }, [usuario]);
  useEffect(() => { // ambiente de impressão: agente local online/offline e quantos documentos estão ligados a ele
    if (!usuario) { setImpr(null); return undefined; }
    const ler = () => statusAgente().then((s) => setImpr({ on: true, via: s.via, destinos: s.destinos, ligados: Object.keys(lerMapa()).length })).catch(() => setImpr({ on: false, ligados: 0 }));
    ler(); const t = setInterval(ler, 30000); window.addEventListener('impressoras-alteradas', ler);
    return () => { clearInterval(t); window.removeEventListener('impressoras-alteradas', ler); };
  }, [usuario]);
  useEffect(() => { // sessão vencida no meio do uso: volta ao login (as telas abertas são descartadas)
    const f = () => { setUsuario(null); setAbertas([]); setAtiva(null); };
    window.addEventListener('sessao-expirada', f);
    return () => window.removeEventListener('sessao-expirada', f);
  }, []);
  const sair = async () => { try { await api.post('/auth/logout'); } catch { /* sem sessão mesmo */ } setUsuario(null); setAbertas([]); setAtiva(null); };

  const abrir = (k) => { setAbertas((a) => (a.includes(k) ? a : [...a, k])); setAtiva(k); };
  const fechar = (k) => {
    setAbertas((a) => {
      const n = a.filter((x) => x !== k);
      if (ativa === k) setAtiva(n[n.length - 1] ?? null);
      return n;
    });
  };
  
  useEffect(() => aoPedirConflitos(() => abrir('conflitos')), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (usuario && !usuario.fabrica) { if (nfeDaUrl.current) { try { sessionStorage.setItem(CHAVE_NFE_BUSCA, nfeDaUrl.current); } catch { /* sem storage */ } nfeDaUrl.current = ''; abrir('nfe'); } else abrir('dashboard'); } }, [usuario?.usuario]); // ao entrar, o Dashboard é a primeira tela (some só se o usuário fechar a aba)

  const naFabrica = Boolean((usuario?.fabrica || (usuario && ambas && modoFab)) && !bloqueio);
  setFabrica(naFabrica); // perfil Fábrica (só consulta, sem botões de ajuste) vale apenas na janela da Fábrica; o Faturamento fica liberado
  if (naFabrica) return <FabricaApp saude={saude} dispositivo={codDisp} onVoltar={!usuario.fabrica && ambas ? () => alterna(false) : null} />; // máquina da fábrica: janela com o visual do sistema da fábrica
  const menus = usuario?.fabrica ? MENUS_FABRICA : MENUS; // máquina só da fábrica: usuário "fabrica" automático, só os menus da fábrica
  return (
    <div className="win">
      {usuario && !bloqueio && <Ajuda tela={ativa} />}
      <div className={`titulo-janela${ambiente === 1 ? ' prod' : ''}`}>Sistema Gestor WinBakery{ativa ? ` — [${TELAS[ativa].titulo}]` : ''}{ambiente === 1 ? '  ·  ⚠ NFe em PRODUÇÃO' : ambiente === 2 ? '  ·  NFe em homologação' : ''}</div>
      <nav className="menubar" ref={barra} aria-label="Menu principal">
        <span className="menu-marca" aria-hidden="true">🥖</span>
        {menus.map((m) => {
          const aberto = menuAberto === m.id;
          return (
            <div key={m.id} className={`menu${aberto ? ' aberto' : ''}`} onPointerEnter={() => { if (menuAberto && menuAberto !== m.id) setMenuAberto(m.id); }}>
              <button type="button" className="menu-bt" aria-haspopup="menu" aria-expanded={aberto} disabled={!usuario} onClick={() => setMenuAberto(aberto ? null : m.id)}>
                <span className="mi" aria-hidden="true">{m.icone}</span>{m.rotulo}<span className="seta" aria-hidden="true">▾</span>
              </button>
              {aberto && (
                <ul role="menu">
                  {m.itens.filter(([k]) => !['dispositivos', 'usuarios', 'telaprincipal', 'vozassistente', 'backup'].includes(k) || usuario?.admin).map(([k, r, ic]) => (TELAS[k]
                    ? <li key={k} role="none"><button role="menuitem" className={abertas.includes(k) ? 'aberta' : ''} onClick={() => { setMenuAberto(null); abrir(k); }}><span className="mi" aria-hidden="true">{ic}</span><span className="rot">{r}</span>{abertas.includes(k) && <i className="ponto" title="Aberta" />}</button></li>
                    : <li key={k} role="none"><span role="menuitem" aria-disabled="true" className="desab" title="Próxima fase"><span className="mi" aria-hidden="true">{ic}</span><span className="rot">{r}</span><em>em breve</em></span></li>))}
                </ul>
              )}
            </div>
          );
        })}
        {MENUS_FUTUROS.map(([r, ic]) => <span key={r} className="menu-bt desab" title="Próximas fases"><span className="mi" aria-hidden="true">{ic}</span>{r}</span>)}
        <span className="menu-espaco" />
        {usuario && !usuario.fabrica && zapEstado && (
          <button type="button" className={`menu-bt zap-st ${zapEstado === 'conectado' ? 'on' : 'off'}`} onClick={() => abrir('configwhatsapp')}
            title={zapEstado === 'conectado' ? 'WhatsApp conectado — clique para abrir a configuração' : 'WhatsApp DESCONECTADO — clique para configurar/reconectar'} aria-label={zapEstado === 'conectado' ? 'WhatsApp conectado' : 'WhatsApp desconectado'}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.2-4.600-4-4.700-4.200-.1-.2-1.100-1.500-1.100-2.800s.7-2 1-2.300c.2-.3.500-.3.700-.3h.5c.2 0 .4 0 .6.500l.8 2c.1.200.1.400 0 .5l-.3.500-.4.400c-.1.200-.3.300-.1.600.2.300.8 1.300 1.700 2.100 1.100 1 2.100 1.300 2.400 1.500.3.100.5.100.6-.1l.9-1.100c.2-.3.400-.2.600-.1l1.900.9c.3.100.5.200.5.300.1.200.1.800-.1 1.400Z" /></svg>
          </button>)}
        {usuario && ambas && !usuario.fabrica && <button type="button" className="menu-bt" title="Abrir a janela da Fábrica (este dispositivo está liberado para Faturamento e Fábrica)" onClick={() => alterna(true)}><span className="mi" aria-hidden="true">🏭</span>Fábrica</button>}
        {usuario && ambiente !== null && (
          <button type="button" className={`amb-selo ${ambiente === 1 ? 'prod' : ambiente === 2 ? 'hom' : 'unk'}`} title="Ambiente de emissão de NFe — clique para configurar" onClick={() => abrir('nfe')}>
            <i aria-hidden="true" />{ambiente === 1 ? 'PRODUÇÃO' : ambiente === 2 ? 'HOMOLOGAÇÃO' : 'AMBIENTE ?'}
          </button>
        )}
        {usuario && impr && (
          <button type="button" className={`imp-selo-topo ${impr.on ? 'on' : 'off'}`} onClick={() => abrir('impressoras')}
            title={impr.on ? `Agente de impressão conectado · ${impr.destinos} impressora(s) cadastrada(s) · ${impr.ligados} documento(s) direcionado(s). Clique para configurar.` : 'Agente de impressão não encontrado: tudo imprime pelo navegador. Clique para configurar/instalar.'}>
            🖨️ {impr.on ? `Agente · ${impr.ligados ? `${impr.ligados} doc(s) direto` : 'sem direcionamento'}` : 'Navegador'}
          </button>
        )}
        {usuario && impr?.on && impr.via === 'local' && ( // esta é a máquina do agente: atalho para a página de administração dele
          <a className="imp-selo-topo adm" href={AGENTE} target="_blank" rel="noreferrer" title="Abrir a página de administração do agente de impressão desta máquina (impressoras, pastas de gravação, status)">⚙ Agente</a>
        )}
        {usuario && (
          <span className="menu-usuario" style={{ position: 'relative' }}>
            <button type="button" className="menu-usuario-bt" title={usuario.fabrica ? 'Usuário conectado' : 'Usuário conectado — clique para trocar a senha'} aria-haspopup="menu" aria-expanded={popUsuario} onClick={() => { if (!usuario.fabrica) setPopUsuario((x) => !x); }}>👤 {usuario.nome || usuario.usuario}</button>
            {popUsuario && (<>
              <div className="nf2-veu" onClick={() => setPopUsuario(false)} />
              <div className="menu-usuario-pop" role="menu"><button type="button" role="menuitem" onClick={() => { setPopUsuario(false); setTrocaSenha(true); }}>🔒 Trocar senha</button><button type="button" role="menuitem" onClick={() => { setPopUsuario(false); setPopTema(true); }}>🎨 Aparência</button></div>
            </>)}
            {popTema && (<>
              <div className="nf2-veu" onClick={() => setPopTema(false)} />
              <div className="menu-tema-pop" role="dialog" aria-label="Aparência"><TemaControles key={versaoTema} compacto /><button type="button" className="bt" onClick={() => { setPopTema(false); abrir('aparencia'); }}>Mais opções…</button></div>
            </>)}
          </span>
        )}
        {usuario && !usuario.fabrica && <button type="button" className="menu-bt menu-sair" title="Sair e voltar ao logon (troca de usuário)" onClick={sair}><span className="mi" aria-hidden="true">🚪</span>Sair</button>}
      </nav>

      <div className="abas-topo" role="tablist">
        {abertas.map((k) => (
          <span key={k} className={`aba-topo${ativa === k ? ' on' : ''}`}>
            <button role="tab" aria-selected={ativa === k} onClick={() => setAtiva(k)}>{TELAS[k].titulo}</button>
            {abertas.length > 1 && <button className="x" aria-label={`Fechar ${TELAS[k].titulo}`} onClick={() => fechar(k)}>×</button>}
          </span>
        ))}
      </div>

      {/* Telas abertas continuam montadas (como janelas MDI): trocar de aba não perde data/seleção. */}
      <div className="area-telas">
        {usuario && abertas.map((k) => {
          const { Tela } = TELAS[k];
          return <div key={k} className="slot" hidden={ativa !== k} data-caixa-alta={CAIXA_ALTA.has(k) ? '' : undefined}><Tela onFechar={() => fechar(k)} abrirTela={abrir} ativa={ativa === k} /></div>;
        })}
        {!ativa && (
          <div className="fundo-paes" style={{ backgroundImage: `url(${fundo})` }} role="img" aria-label="Pães franceses saindo do forno" />
        )}
      </div>

      <footer className="rodape">
        <span><b>Host:</b> {saude ? (saude.ok ? `${saude.host}/${saude.banco}` : <em className="falha">sem conexão com o banco</em>) : '…'}</span>
        <span title="Se após o deploy este texto não mudou, o navegador/Cloudflare está com a versão antiga ou o build não foi refeito"><b>Versão:</b> {typeof __VERSAO__ === 'string' ? __VERSAO__ : '1.0'} · {typeof __BUILD__ === 'string' ? __BUILD__ : ''} · <button type="button" className="lk-versao" onClick={abrirHistorico}>O que mudou</button></span>
        <span title="Código deste navegador: é o que aparece em Ferramentas → Dispositivos autorizados"><b>Dispositivo:</b> <code>{codDisp || '—'}</code></span>
        <span><b>Usuário:</b> {usuario ? usuario.nome || usuario.usuario : ''}</span>
        {saude && !saude.ok && <span className="falha">{saude.message}</span>}
      </footer>
      {bloqueio && <DispositivoBloqueado codigo={bloqueio.codigo} mensagem={bloqueio.message} />}
      {!verificando && !usuario && !bloqueio && <Login saude={saude} onEntrou={(u) => { setUsuario(u); setAbertas([]); setAtiva(null); }} />}
      {trocaSenha && usuario && <AlterarSenha onFechar={() => setTrocaSenha(false)} />}
    </div>
  );
}
