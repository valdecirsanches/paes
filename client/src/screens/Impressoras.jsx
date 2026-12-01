import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { DOCS, AGENTE, destinosAgente, gravarMapa, lerMapa, statusAgente, testarDestino, testeLetrasCupom } from '../lib/impressora.js';
import { mensagem, confirmar } from '../components/toast.jsx';
import EditorEtiqueta from '../components/EditorEtiqueta.jsx';
import { temAjuste } from '../lib/ajustes.js';

const PASSOS = [
  ['Baixe o instalador', 'No computador das impressoras use o 1º botão (atende todos). Em um computador que imprime só para si, use o 2º. Aceite o aviso de administrador do Windows.'],
  ['Aguarde a instalação', 'Ele instala o Node.js (se faltar), o agente e a inicialização automática, e, no 1º instalador, já conecta o agente a este sistema.'],
  ['Cadastre as impressoras', 'Na página que abrir, informe cada impressora (Windows, IP ou serial) e use Teste.'],
  ['Escolha o destino', 'Volte em Ferramentas › Configurar impressoras e associe cada documento a uma impressora.'],
];

/** Passo a passo + download do instalador (.bat) que instala Node.js, o agente e a inicialização automática. */
export function CaixaInstalar() {
  return (
    <section className="imp-card imp-inst">
      <header><span className="imp-ico" aria-hidden="true">⬇️</span><div><h3>Instalar o agente neste computador</h3><p>Windows 10/11 · precisa de internet e permissão de administrador</p></div></header>
      <ol className="imp-passos">
        {PASSOS.map(([t, d], i) => <li key={t}><span className="imp-n">{i + 1}</span><div><b>{t}</b><span>{d}</span></div></li>)}
      </ol>
      <div className="imp-acoes">
        <a className="imp-btn principal" href="/api/agente/instalador.bat?conectar=1" download title="Use no computador onde ficam as impressoras: ele atende todos os computadores da loja">⬇ Instalador do computador das impressoras</a>
        <a className="imp-btn" href="/api/agente/instalador.bat" download title="Use em um computador que imprime só para si (impressora ligada nele)">⬇ Instalador só para este computador</a>
        <a className="imp-btn" href="/api/agente/remover.bat" download>Remover agente</a>
        <details className="imp-linux"><summary>Ubuntu / Linux</summary>
          <p>No computador Ubuntu: baixe, abra o terminal na pasta e rode <code>sudo bash instalar-agente-impressao.sh</code>. Instala Node.js, CUPS e o serviço que inicia sozinho. Depois cadastre a impressora com Tipo “Impressora do Linux (CUPS)”.</p>
          <a className="imp-btn principal" href="/api/agente/instalador.sh?conectar=1" download>⬇ Instalador Linux do computador das impressoras</a>
          <a className="imp-btn" href="/api/agente/instalador.sh" download>⬇ Instalador Linux só para este computador</a>
          <a className="imp-btn" href="/api/agente/remover.sh" download>Remover</a>
        </details>
      </div>
      <p className="imp-nota">Rodar o instalador de novo atualiza o agente e mantém as impressoras já cadastradas.</p>
    </section>
  );
}


/** Agente conectado ao sistema: o agente (no computador das impressoras) conecta aqui com o token; vale para todas as estações. */
function PonteServidor({ onMudou }) {
  const [cfg, setCfg] = useState(null);
  const [res, setRes] = useState(null); // { ok, m }
  const [ocupado, setOcupado] = useState(false);
  const carrega = useCallback(() => api.get('/impressao/config').then((c) => { setCfg(c); return c; }).catch((e) => setRes({ ok: false, m: e.message })), []);
  useEffect(() => { carrega(); const t = setInterval(carrega, 5000); return () => clearInterval(t); }, [carrega]);
  const copiar = async () => { try { await navigator.clipboard.writeText(cfg.token); setRes({ ok: true, m: 'Token copiado.' }); } catch { setRes({ ok: false, m: 'Não consegui copiar; selecione o token e copie manualmente.' }); } };
  const reiniciar = async () => {
    if (!(await confirmar('Reiniciar o agente de impressão do computador das impressoras? Ele fica indisponível por alguns segundos e reconecta sozinho.'))) return;
    setOcupado(true);
    try { await api.post('/impressao/reiniciar', {}); setRes({ ok: true, m: 'Reinício enviado. O agente volta em alguns segundos (o selo acima muda para "Conectado").' }); setTimeout(() => onMudou?.(), 6000); } catch (e) { setRes({ ok: false, m: `Não consegui reiniciar: ${e.message}. Se o agente é anterior à v1.3.0, rode o instalador de novo uma vez no computador das impressoras.` }); }
    setOcupado(false);
  };
  const novo = async () => {
    if (!(await confirmar('Gerar um novo token desliga o agente atual até ele receber o novo (rode o instalador de novo ou cole o token na página do agente). Continuar?'))) return;
    setOcupado(true);
    try { setCfg(await api.post('/impressao/config/novo-token', {})); setRes({ ok: true, m: 'Novo token gerado. Atualize o agente (rode o instalador de novo).' }); onMudou?.(); } catch (e) { setRes({ ok: false, m: e.message }); } finally { setOcupado(false); }
  };
  return (
    <section className="imp-card">
      <header><span className="imp-ico" aria-hidden="true">🌐</span><div><h3>Agente conectado ao sistema</h3>
        <p>O agente do computador das impressoras conecta aqui sozinho (não precisa de IP, porta nem firewall) e atende todos os computadores da loja. Baixe o 1º instalador abaixo no computador das impressoras (só em um computador por sistema).</p></div>
        {cfg?.conectado && <button type="button" className="imp-btn" onClick={reiniciar} disabled={ocupado} title="Reinicia o agente de impressão no computador das impressoras">♻ Reiniciar agente</button>}
        {cfg && <span className={`imp-selo ${cfg.conectado ? 'ok' : 'off'}`}><i />{cfg.conectado ? `Conectado${cfg.versao ? ` · v${cfg.versao}` : ''}` : 'Nenhum agente conectado'}</span>}</header>
      {cfg?.token && (
        <form className="imp-ponte" onSubmit={(e) => e.preventDefault()}>
          <label>Token de pareamento (só o administrador vê)<input readOnly value={cfg.token} onFocus={(e) => e.target.select()} /></label>
          <button type="button" className="imp-btn" onClick={copiar}>📋 Copiar</button>
          <button type="button" className="imp-btn" onClick={novo} disabled={ocupado}>🔄 Gerar novo</button>
        </form>
      )}
      {cfg && !cfg.conectado && <p className="imp-nota">O instalador já traz o endereço e o token. Se o agente já está instalado, abra <code>http://127.0.0.1:9101</code> no computador das impressoras, em “Conexão com o sistema”, e cole o endereço deste sistema e o token.</p>}
      {res && <p className={`imp-nota ${res.ok ? 'ok' : 'er'}`} role="status">{res.m}</p>}
    </section>
  );
}

/** Ferramentas > Configurar impressoras: liga cada tipo de documento a um destino do agente (por estação). */
export default function Impressoras() {
  const [agente, setAgente] = useState(null); // null = verificando · false = fora do ar · objeto = ok
  const [destinos, setDestinos] = useState([]);
  const [mapa, setMapa] = useState(lerMapa());
  const [ocupado, setOcupado] = useState('');
  const [editor, setEditor] = useState(null);
  const fechaEditor = useCallback(() => { setEditor(null); setMapa(lerMapa()); }, []);

  const verificar = useCallback(async () => {
    setAgente(null); window.dispatchEvent(new Event('impressoras-alteradas'));
    try { const s = await statusAgente(); setAgente(s); setDestinos(await destinosAgente()); } catch { setAgente(false); setDestinos([]); }
  }, []);
  useEffect(() => { verificar(); }, [verificar]);
  // voltou da página do agente (onde se cadastram impressoras): recarrega a lista sozinho
  useEffect(() => { const f = () => { statusAgente().then((s) => { setAgente(s); return destinosAgente(); }).then(setDestinos).catch(() => {}); }; window.addEventListener('focus', f); return () => window.removeEventListener('focus', f); }, []);

  const muda = (tipo, campo, valor) => {
    const n = { ...mapa, [tipo]: { ...mapa[tipo], [campo]: valor } };
    if (!n[tipo].destino) delete n[tipo];
    setMapa(n); gravarMapa(n); window.dispatchEvent(new Event('impressoras-alteradas'));
  };
  const testar = async (tipo, nome) => {
    setOcupado(tipo);
    try { await testarDestino(nome); mensagem('ok', `Teste enviado para "${nome}".`); } catch (e) { mensagem('erro', e.message); } finally { setOcupado(''); }
  };

  const estado = agente === null ? ['verif', 'Verificando…'] : agente ? ['ok', 'Agente conectado'] : ['off', 'Agente não encontrado'];
  return (
    <div className="imp-tela">
      <section className="imp-card">
        <header>
          <span className="imp-ico" aria-hidden="true">🖨️</span>
          <div><h3>{agente?.via === 'servidor' ? 'Agente de impressão (via servidor)' : 'Agente de impressão desta estação'}</h3>
            <p>{agente ? `Versão ${agente.versao} · ${agente.plataforma} · ${agente.destinos} impressora(s) cadastrada(s)${agente.via === 'servidor' ? ' · acessado pelo servidor, não por este computador' : ''}` : agente === false ? `Nada respondendo em ${AGENTE} nem pela ponte do servidor (veja “Servidor → agente” abaixo). Enquanto isso tudo imprime pelo navegador.` : 'Procurando o agente…'}</p></div>
          <span className={`imp-selo ${estado[0]}`}><i />{estado[1]}</span>
        </header>
        <div className="imp-acoes">
          <button type="button" className="imp-btn" onClick={verificar}>↻ Atualizar impressoras</button>
          {agente && agente.via !== 'servidor' && <a className="imp-btn" href={AGENTE} target="_blank" rel="noreferrer">⚙ Cadastrar / editar impressoras</a>}
        </div>
      </section>

      <PonteServidor onMudou={verificar} />

      {agente === false && <CaixaInstalar />}
      {agente && agente.via !== 'servidor' && !(agente.recursos ?? []).includes('gravar') && (
        <section className="imp-card imp-inst">
          <header><span className="imp-ico" aria-hidden="true">⚠️</span><div><h3>Agente desatualizado (v{agente.versao}) neste computador</h3><p>A versão antiga não grava o XML da NF-e no N: (sistema antigo). Baixe e execute o instalador abaixo: ele atualiza o agente e mantém as impressoras.</p></div></header>
          <div className="imp-acoes"><a className="imp-btn principal" href="/api/agente/instalador.bat" download>⬇ Baixar instalador (atualizar)</a></div>
        </section>
      )}

      <section className="imp-card">
        <header><span className="imp-ico" aria-hidden="true">📄</span><div><h3>Onde imprimir cada documento</h3><p>Vale só para este computador</p></div></header>
        <div className="imp-lista">
          {Object.entries(DOCS).map(([tipo, d]) => {
            const c = mapa[tipo] ?? {};
            const dest = destinos.find((x) => x.nome === c.destino);
            return (
              <div className="imp-linha" key={tipo}>
                <div className="imp-doc"><b>{d.rotulo}</b><small>{d.etiqueta ? `Etiqueta ${d.mm[0]} × ${d.mm[1]} mm` : d.cupomHtml ? 'Cupom de bobina (80 mm) com QR Code' : d.pagina ? 'Página A4 (impressora do Windows, imagem pelo driver)' : 'Cupom de texto'}</small></div>
                <select value={c.destino ?? ''} disabled={agente === false && !c.destino} onChange={(e) => muda(tipo, 'destino', e.target.value)} aria-label={`Destino de ${d.rotulo}`}>
                  <option value="">Navegador (diálogo de impressão)</option>
                  {destinos.map((x) => <option key={x.nome} value={x.nome}>{x.nome} — {x.linguagem}</option>)}
                  {c.destino && !dest && <option value={c.destino}>{c.destino} (não encontrado)</option>}
                </select>
                <label className="imp-cop">Cópias<input type="number" min="1" max="99" value={c.copias ?? d.copias ?? 1} disabled={!c.destino} onChange={(e) => muda(tipo, 'copias', Math.max(1, Math.min(99, Number(e.target.value) || 1)))} /></label>
                {d.etiqueta && <label className="imp-cop" title="Altura da página = passo entre etiquetas. Se cada etiqueta sair mais abaixo que a anterior, diminua; se sair cortada/apertada, aumente.">Altura mm<input type="number" min="20" max="100" step="0.5" placeholder={String(d.mm[1])} value={c.altura ?? ''} disabled={!c.destino} onChange={(e) => muda(tipo, 'altura', e.target.value === '' ? undefined : Number(e.target.value))} /></label>}
                {d.etiqueta && <button type="button" className="imp-btn ajuste" onClick={() => setEditor(tipo)} title="Ajustar posições, fontes e altura em milímetros">📐 Editor{temAjuste(tipo) ? ' ●' : ''}</button>}
                <button type="button" className="imp-btn" disabled={!c.destino || !!ocupado} onClick={() => testar(tipo, c.destino)}>{ocupado === tipo ? 'Enviando…' : 'Teste'}</button>
                {DOCS[tipo]?.cupom && (<>
                  <button type="button" className="imp-btn" disabled={!c.destino || !!ocupado} title="Imprime 4 linhas, cada uma com um código de letra larga. Veja qual saiu grande e escolha o número ao lado." onClick={async () => { setOcupado(tipo); try { await testeLetrasCupom(c.destino); mensagem('ok', 'Teste de letras enviado: escolha ao lado o número da linha que saiu grande.'); } catch (e) { mensagem('erro', e.message); } finally { setOcupado(''); } }}>Teste de letras</button>
                  <label className="imp-cop" title="Código usado nos títulos do cupom (COMANDA, data, cliente, total)">Letra larga<select value={c.largo ?? 'so'} disabled={!c.destino} onChange={(e) => muda(tipo, 'largo', e.target.value)}><option value="nenhum">0 – sem</option><option value="so">1 – SO</option><option value="escw">2 – ESC W</option><option value="escbang">3 – ESC !</option><option value="gs">4 – GS !</option></select></label>
                </>)}
              </div>
            );
          })}
        </div>
        <div className="imp-acoes"><button type="button" className="imp-btn" onClick={verificar}>↻ Atualizar impressoras</button><small>Criou ou mudou uma impressora no agente? Clique aqui para ela aparecer nas listas acima.</small></div>
        <p className="imp-nota">Se o agente estiver fora do ar, a impressão cai automaticamente no navegador.</p>
      </section>
      {editor && <EditorEtiqueta tipo={editor} onFechar={fechaEditor} />}
    </div>
  );
}
