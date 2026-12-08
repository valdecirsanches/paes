import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { confirmar, mensagem } from '../components/toast.jsx';

/** Ferramentas ▸ Backup e restauração (só o administrador): rotina de backup agendada + cópia no upload.sky9.com.br, e restaurar um .sql. */
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const mb = (b) => `${(Number(b || 0) / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
const dh = (iso) => { try { return new Date(iso).toLocaleString('pt-BR'); } catch { return iso ?? '—'; } };
const ROT_STATUS = { concluido: '✅ Concluído', parcial: '⚠ Salvo, envio pendente', falhou: '❌ Falhou', executando: '⏳ Executando' };

export default function BackupRestauracao() {
  const [aba, setAba] = useState('backup');
  return (
    <div className="bk">
      <div className="bk-abas" role="tablist">
        <button type="button" role="tab" aria-selected={aba === 'backup'} className={aba === 'backup' ? 'on' : ''} onClick={() => setAba('backup')}>💾 Backup</button>
        <button type="button" role="tab" aria-selected={aba === 'restaurar'} className={aba === 'restaurar' ? 'on' : ''} onClick={() => setAba('restaurar')}>♻ Restaurar banco</button>
      </div>
      {aba === 'backup' ? <Backup irRestaurar={() => setAba('restaurar')} /> : <Restaurar />}
    </div>
  );
}

function Backup({ irRestaurar }) {
  const [st, setSt] = useState(null);
  const [f, setF] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const erro = (e) => mensagem('erro', e.message);
  const carrega = useCallback(async (inicial) => {
    try { const r = await api.get('/backup/status'); setSt(r); if (inicial) setF({ ...r.config, pasta: r.config.pasta || r.pastaPadrao }); } catch (e) { erro(e); }
  }, []);
  useEffect(() => { carrega(true); }, [carrega]);
  useEffect(() => { const t = setInterval(() => carrega(false), st?.executando ? 2000 : 15000); return () => clearInterval(t); }, [carrega, st?.executando]);
  const exec = async (fn, ok) => { setOcupado(true); try { const r = await fn(); if (ok) mensagem('ok', ok); await carrega(false); return r; } catch (e) { erro(e); return null; } finally { setOcupado(false); } };
  if (!st || !f) return <p style={{ padding: 16 }}>Carregando…</p>;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const m = st.saude.maquina;
  const bloqueada = !m.permitida;
  const salva = () => exec(async () => { const c = await api.put('/backup/config', f); setF({ ...c, pasta: c.pasta }); }, 'Configuração do backup salva.');
  const testa = () => exec(() => api.post('/backup/testar-pasta', { pasta: f.pasta }), 'A pasta existe e aceita gravação.');
  const agora = async () => { if (await confirmar(`Fazer o backup agora? Ele fica em ${f.pasta}${f.enviar ? ` e é enviado para ${f.uploadUrl} (${f.uploadDestino}/AAAA-MM-DD)` : ''}.`)) exec(() => api.post('/backup/executar'), 'Backup iniciado.'); };
  const alternaDia = (d) => set('dias', f.dias.includes(d) ? f.dias.filter((x) => x !== d) : [...f.dias, d].sort());
  const setHora = (i, v) => set('horas', f.horas.map((h, j) => (j === i ? v : h)));
  const exclui = async (a) => { if (await confirmar(`Excluir o backup ${a.nome} da pasta do servidor? (a cópia já enviada ao upload não é afetada)`)) exec(() => api.del(`/backup/arquivos/${encodeURIComponent(a.nome)}`), 'Arquivo excluído.'); };
  const reenvia = async (a) => { if (await confirmar(`Enviar ${a.nome} para o upload (${f.uploadDestino}/${new Date().toISOString().slice(0, 10)})?`)) exec(() => api.post('/backup/enviar', { nome: a.nome }), 'Enviado ao upload.'); };
  const restaurar = async (a) => { const r = await exec(() => api.post('/restauracao/usar-arquivo', { nome: a.nome })); if (r) irRestaurar(); };
  const p = st.progresso;
  return (
    <div className="bk-corpo">
      {bloqueada && <div className="bk-aviso erro" role="alert">🚫 Esta máquina ({m.ips.join(', ') || 'sem IP'}) não é o servidor <b>{m.ipPermitido}</b>: a rotina de backup e o envio ao upload só funcionam lá. Aqui você pode salvar a configuração (ela fica no banco) e baixar/restaurar arquivos. Em Docker, defina <code>BACKUP_IP_HOST={m.ipPermitido}</code> no <code>server/.env</code> do servidor.</div>}
      {st.saude.atrasado && !bloqueada && <div className="bk-aviso aviso" role="alert">⚠ Backup atrasado: o horário {st.saude.horarioDevido} ainda não foi concluído ({st.saude.atrasoMinutos} min).</div>}
      {st.saude.envioPendente && <div className="bk-aviso aviso">📤 O backup <b>{st.saude.envioPendente.arquivo}</b> está salvo na pasta, mas o envio ao upload falhou. O sistema reenvia a cada 30 min.</div>}
      {st.executando && <div className="bk-aviso info">⏳ Backup em andamento{p?.tabela ? `: ${p.tabela}${p.total ? ` (${p.tabelas}/${p.total} tabelas)` : ''}` : '…'}</div>}

      <section className="bk-card">
        <h3>Rotina agendada <small>último backup concluído: {st.saude.ultimaConcluida ? dh(st.saude.ultimaConcluida) : 'nenhum'}</small></h3>
        <label className="bk-chk"><input type="checkbox" checked={f.ativo} onChange={(e) => set('ativo', e.target.checked)} /> Ativar o backup automático</label>
        <label className="bk-campo">Pasta no servidor
          <span className="bk-linha"><input value={f.pasta} onChange={(e) => set('pasta', e.target.value)} placeholder={st.pastaPadrao} /><button type="button" onClick={testa} disabled={ocupado}>Testar pasta</button></span>
          <small>Em Docker use <code>/backups</code> (montada em <code>./backups</code> no servidor).</small>
        </label>
        <div className="bk-campo">Dias da semana
          <span className="bk-dias">{DIAS.map((d, i) => <button key={d} type="button" className={f.dias.includes(i) ? 'on' : ''} aria-pressed={f.dias.includes(i)} onClick={() => alternaDia(i)}>{d}</button>)}</span>
        </div>
        <div className="bk-campo">Horários
          <span className="bk-horas">{f.horas.map((h, i) => (
            <span key={i} className="bk-hora"><input type="time" value={h} onChange={(e) => setHora(i, e.target.value)} />{f.horas.length > 1 && <button type="button" title="Remover horário" aria-label="Remover horário" onClick={() => set('horas', f.horas.filter((_, j) => j !== i))}>✕</button>}</span>
          ))}{f.horas.length < 12 && <button type="button" className="bk-mais" onClick={() => set('horas', [...f.horas, '12:00'])}>＋ horário</button>}</span>
        </div>
        <label className="bk-campo">Manter os últimos <input type="number" min="1" max="365" value={f.manter} onChange={(e) => set('manter', e.target.value)} style={{ width: 70 }} /> backups na pasta</label>
        <label className="bk-chk"><input type="checkbox" checked={f.enviar} onChange={(e) => set('enviar', e.target.checked)} /> Enviar cada backup para o <b>upload.sky9.com.br</b></label>
        {f.enviar && <details className="bk-det">
          <summary>Destino do envio</summary>
          <label className="bk-campo">Endereço <input value={f.uploadUrl} onChange={(e) => set('uploadUrl', e.target.value)} /></label>
          <label className="bk-campo">Pasta no servidor de upload <input value={f.uploadDestino} onChange={(e) => set('uploadDestino', e.target.value)} /><small>Vai para <code>{f.uploadDestino}/AAAA-MM-DD</code>. Acima de {f.partesMB} MB o arquivo é dividido em partes + manifesto.</small></label>
          <label className="bk-campo">Dividir em partes de <input type="number" min="1" max="90" value={f.partesMB} onChange={(e) => set('partesMB', e.target.value)} style={{ width: 80 }} /> MB (máx. 90 — o Cloudflare recusa mais de 100 MB por envio)</label>
        </details>}
        <div className="bk-acoes">
          <button type="button" className="principal" onClick={salva} disabled={ocupado}>Salvar configuração</button>
          <button type="button" onClick={agora} disabled={ocupado || st.executando || bloqueada} title={bloqueada ? `Só funciona em ${m.ipPermitido}` : ''}>▶ Fazer backup agora</button>
          <a className="bk-btn" href="/api/backup/baixar-agora" title="Gera um backup novo e baixa direto no seu computador (não grava na pasta)">⬇ Baixar backup agora</a>
        </div>
      </section>

      <section className="bk-card">
        <h3>Backups na pasta <small>{st.arquivos.length} arquivo(s)</small></h3>
        {st.arquivos.length === 0 ? <p className="bk-vazio">Nenhum backup na pasta ainda.</p> : (
          <table className="bk-tab"><thead><tr><th>Arquivo</th><th>Tamanho</th><th>Data</th><th /></tr></thead><tbody>
            {st.arquivos.map((a) => (
              <tr key={a.nome}><td>{a.nome}</td><td>{mb(a.tamanho)}</td><td>{dh(a.data)}</td>
                <td className="bk-btns">
                  <a className="bk-btn" href={`/api/backup/arquivos/${encodeURIComponent(a.nome)}`}>⬇ Baixar</a>
                  <button type="button" onClick={() => reenvia(a)} disabled={ocupado || bloqueada} title={bloqueada ? `Só funciona em ${m.ipPermitido}` : 'Enviar ao upload.sky9.com.br'}>📤 Enviar</button>
                  <button type="button" onClick={() => restaurar(a)} disabled={ocupado}>♻ Restaurar</button>
                  <button type="button" className="perigo" onClick={() => exclui(a)} disabled={ocupado}>🗑</button>
                </td></tr>
            ))}
          </tbody></table>
        )}
      </section>

      <section className="bk-card">
        <h3>Histórico</h3>
        {st.historico.length === 0 ? <p className="bk-vazio">Sem execuções ainda.</p> : (
          <table className="bk-tab"><thead><tr><th>Início</th><th>Origem</th><th>Situação</th><th>Arquivo</th><th>Envio</th></tr></thead><tbody>
            {st.historico.map((h) => (
              <tr key={h.id}><td>{dh(h.inicio)}</td><td>{h.origem}</td><td title={h.erro || ''}>{ROT_STATUS[h.status] ?? h.status}</td>
                <td>{h.arquivo ? `${h.arquivo} (${mb(h.tamanho)})` : '—'}</td>
                <td>{h.envio ? (h.envio.ok ? `✅ ${h.envio.destino} (${h.envio.arquivos} arq.)` : `❌ ${h.envio.erro}`) : '—'}</td></tr>
            ))}
          </tbody></table>
        )}
      </section>
    </div>
  );
}

function Restaurar() {
  const [r, setR] = useState(null);
  const [pct, setPct] = useState(null);
  const [c, setC] = useState({ backupFeito: false, confirmacao: '', senha: '' });
  const [ocupado, setOcupado] = useState(false);
  const arq = useRef(null);
  const erro = (e) => mensagem('erro', e.message);
  const carrega = useCallback(async () => { try { setR(await api.get('/restauracao/status')); } catch (e) { erro(e); } }, []);
  useEffect(() => { carrega(); }, [carrega]);
  const ativo = r && ['enviando', 'analisando', 'restaurando'].includes(r.fase);
  useEffect(() => { if (!ativo) return undefined; const t = setInterval(carrega, 1500); return () => clearInterval(t); }, [ativo, carrega]);
  if (!r) return <p style={{ padding: 16 }}>Carregando…</p>;

  // Aceita 1 arquivo (.sql/.sql.gz) ou todas as partes (.part-001, .part-002… — o .manifest.txt é ignorado).
  // Cada pedido leva no máximo 50 MB (o Cloudflare recusa > 100 MB), então um arquivo grande também é enviado em pedaços.
  const PEDACO = 50 * 1024 * 1024;
  const escolhe = async (e) => {
    const lista = Array.from(e.target.files ?? []); e.target.value = ''; if (!lista.length) return;
    const arquivos = lista.filter((f) => !/\.manifest\.txt$/i.test(f.name));
    const partes = arquivos.filter((f) => /\.part-\d+$/i.test(f.name));
    let nome; let blobs;
    if (partes.length) {
      if (partes.length !== arquivos.length) { mensagem('erro', 'Misturou partes (.part-NNN) com outro arquivo. Escolha só as partes de um mesmo backup.'); return; }
      const bases = new Set(partes.map((f) => f.name.replace(/\.part-\d+$/i, '')));
      if (bases.size > 1) { mensagem('erro', 'As partes são de backups diferentes.'); return; }
      nome = [...bases][0];
      const ord = [...partes].sort((a, b) => Number(a.name.match(/(\d+)$/)[1]) - Number(b.name.match(/(\d+)$/)[1]));
      const nums = ord.map((f) => Number(f.name.match(/(\d+)$/)[1]));
      if (nums.some((n, i) => n !== i + 1)) { mensagem('erro', `Faltam partes ou há repetidas: escolhidas ${nums.join(', ')} — precisa ser 1 a ${nums.length} sem buracos.`); return; }
      blobs = ord.flatMap((f) => { const r = []; for (let o = 0; o < f.size; o += PEDACO) r.push(f.slice(o, o + PEDACO)); return r; });
    } else {
      if (arquivos.length !== 1) { mensagem('erro', 'Escolha um arquivo .sql/.sql.gz, ou todas as partes do mesmo backup de uma vez.'); return; }
      const f = arquivos[0]; nome = f.name;
      if (!/\.(sql|gz)$/i.test(nome)) { mensagem('erro', 'Escolha um arquivo .sql ou .sql.gz.'); return; }
      blobs = []; for (let o = 0; o < f.size || o === 0; o += PEDACO) blobs.push(f.slice(o, o + PEDACO));
    }
    const totalBytes = blobs.reduce((s2, b) => s2 + b.size, 0); let antes = 0;
    setOcupado(true); setPct(0);
    try {
      let ultimo;
      for (let i = 0; i < blobs.length; i++) {
        ultimo = await api.uploadProgresso(`/restauracao/enviar?nome=${encodeURIComponent(nome)}&seq=${i}&total=${blobs.length}`, blobs[i], (a) => setPct(Math.round(((antes + a) / totalBytes) * 100)));
        antes += blobs[i].size;
      }
      setR(ultimo);
    } catch (x) { erro(x); carrega(); } finally { setOcupado(false); setPct(null); }
  };
  const restaura = async () => {
    if (!(await confirmar(`ÚLTIMA CONFIRMAÇÃO: o banco "${r.banco}" será SUBSTITUÍDO pelo conteúdo de ${r.nome}. Isso não pode ser desfeito. Restaurar agora?`))) return;
    setOcupado(true);
    try { setR(await api.post('/restauracao/executar', c)); setC({ backupFeito: false, confirmacao: '', senha: '' }); } catch (x) { erro(x); } finally { setOcupado(false); }
  };
  const cancela = async () => { try { const x = await api.post('/restauracao/cancelar'); setR(x); if (x.aviso) mensagem('aviso', x.aviso); } catch (e) { erro(e); } };
  const descarta = async () => { try { setR(await api.post('/restauracao/cancelar')); } catch (e) { erro(e); } };
  const p = r.progresso ?? {}; const barra = r.tamanho ? Math.min(100, Math.round(((p.lidos ?? 0) / r.tamanho) * 100)) : 0;
  const pronto = r.fase === 'pronto';
  const liberado = c.backupFeito && c.confirmacao.trim().toLowerCase() === String(r.banco).toLowerCase() && c.senha.length > 0;

  return (
    <div className="bk-corpo">
      <div className="bk-aviso erro">⚠ <b>Restaurar substitui os dados do banco “{r.banco}”</b> pelo conteúdo do arquivo (tabelas são apagadas e recriadas). Faça um backup antes. Só o administrador vê esta tela.</div>

      {(r.fase === 'vazio' || r.fase === 'concluido' || r.fase === 'cancelado') && (
        <section className="bk-card">
          {r.fase === 'concluido' && <div className="bk-aviso ok">✅ Restauração concluída: {r.resultado?.comandos} comandos, {r.resultado?.tabelas} tabelas. <b>Reinicie a API</b> (<code>docker compose restart api</code>) e atualize a página (Ctrl+F5) para limpar caches.</div>}
          {r.fase === 'cancelado' && <div className="bk-aviso aviso">Restauração cancelada no comando {r.resultado?.comandos}. O banco pode ter ficado com parte dos dados restaurados.</div>}
          <h3>1. Escolha o arquivo</h3>
          <p>Aceita <code>.sql</code> e <code>.sql.gz</code> (dump do mysqldump, Workbench ou do backup deste sistema) e também um backup <b>em partes</b>: selecione de uma vez todos os <code>.part-001, .part-002…</code> (o <code>.manifest.txt</code> pode ir junto, é ignorado). O envio é feito em pedaços de 50 MB. Para arquivos já na pasta de backups do servidor, use “♻ Restaurar” na aba Backup.</p>
          <input ref={arq} type="file" multiple onChange={escolhe} hidden />
          <button type="button" className="principal" onClick={() => arq.current?.click()} disabled={ocupado}>📁 Escolher arquivo(s) .sql / .sql.gz / partes</button>
          {pct !== null && <div className="bk-barra" role="progressbar" aria-valuenow={pct}><i style={{ width: `${pct}%` }} /><span>Enviando… {pct}%</span></div>}
        </section>
      )}

      {r.fase === 'enviando' && <section className="bk-card"><h3>Enviando {r.nome}…</h3></section>}
      {r.fase === 'analisando' && (
        <section className="bk-card"><h3>Analisando {r.nome} <small>({mb(r.tamanho)})</small></h3>
          <p>Lendo o arquivo para conferir o que ele faz — nada é executado no banco nesta etapa.</p>
          <div className="bk-barra"><i style={{ width: `${barra}%` }} /><span>{barra}% · {p.comandos ?? 0} comandos</span></div></section>
      )}

      {(pronto || r.fase === 'bloqueado') && r.analise && (
        <section className="bk-card">
          <h3>2. Conferência <small>{r.nome} · {mb(r.tamanho)}</small></h3>
          <p><b>{r.analise.comandos}</b> comandos · <b>{r.analise.totalTabelas}</b> tabelas · <b>{r.analise.inserts}</b> comandos de inserção.</p>
          {r.analise.proibidos.length > 0 && <div className="bk-aviso erro"><b>Arquivo recusado:</b> tem comandos que não são permitidos numa restauração.<ul>{r.analise.proibidos.map((x) => <li key={x.n}>comando {x.n}: {x.motivo}</li>)}</ul></div>}
          {r.erro && !r.analise.proibidos.length && <div className="bk-aviso erro">{r.erro.mensagem}</div>}
          <details><summary>Tabelas do arquivo ({r.analise.totalTabelas})</summary><p className="bk-lista">{r.analise.tabelas.join(', ')}</p></details>
          {pronto && (
            <div className="bk-conf">
              <h3>3. Confirmação</h3>
              <label className="bk-chk"><input type="checkbox" checked={c.backupFeito} onChange={(e) => setC({ ...c, backupFeito: e.target.checked })} /> Fiz um backup do banco atual e sei que a restauração substitui os dados.</label>
              <label className="bk-campo">Digite o nome do banco (<b>{r.banco}</b>) <input value={c.confirmacao} onChange={(e) => setC({ ...c, confirmacao: e.target.value })} autoComplete="off" /></label>
              <label className="bk-campo">Sua senha <input type="password" value={c.senha} onChange={(e) => setC({ ...c, senha: e.target.value })} autoComplete="current-password" /></label>
              <div className="bk-acoes"><button type="button" className="perigo" onClick={restaura} disabled={!liberado || ocupado}>♻ Restaurar agora</button><button type="button" onClick={descarta} disabled={ocupado}>Descartar arquivo</button></div>
            </div>
          )}
          {!pronto && <div className="bk-acoes"><button type="button" onClick={descarta}>Descartar arquivo</button></div>}
        </section>
      )}

      {r.fase === 'restaurando' && (
        <section className="bk-card"><h3>Restaurando… <small>{r.nome}</small></h3>
          <div className="bk-barra"><i style={{ width: `${barra}%` }} /><span>{barra}% · {p.comandos ?? 0} comandos{p.tabela ? ` · tabela ${p.tabela}` : ''}</span></div>
          <p>Não feche a API nem desligue o servidor durante a restauração.</p>
          <button type="button" className="perigo" onClick={cancela}>Cancelar (depois do comando atual)</button></section>
      )}

      {r.fase === 'erro' && (
        <section className="bk-card"><div className="bk-aviso erro"><b>Falhou.</b> {r.erro?.mensagem}{r.erro?.trecho && <pre className="bk-trecho">{r.erro.trecho}</pre>}<p>O banco pode estar parcialmente restaurado: corrija o problema e restaure de novo o mesmo arquivo (as tabelas são recriadas).</p></div>
          <button type="button" onClick={descarta}>Fechar</button></section>
      )}
    </div>
  );
}
