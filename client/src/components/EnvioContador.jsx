import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Modal } from './ui.jsx';

const FASES = { cancelado: 'Cancelado.', coletando: 'Reunindo XML e DANFE das notas…', compactando: 'Compactando…', enviando: 'Enviando os e-mails…', concluido: 'Concluído.', erro: 'Terminou com erro.' };

/** Envio das NF-e ao contador: tudo compactado em ZIP(s) (XML + DANFE), dividido em partes que cabem num e-mail. Acompanha o andamento. */
export default function EnvioContador({ ids, periodo, onFechar }) {
  const [comPdf, setComPdf] = useState(false); // abre só com XML marcado; o usuário marca o PDF se quiser
  const [comXml, setComXml] = useState(true);
  const [para, setPara] = useState(''); // e-mails a mais, digitados
  const [dest, setDest] = useState(null); // e-mails da contabilidade cadastrados: [{ email, on }]
  const [cancelando, setCancelando] = useState(false);
  const [job, setJob] = useState(null);
  const [info, setInfo] = useState(null); // { para: [...] } depois de iniciar
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearInterval(timer.current), []);
  useEffect(() => { api.get('/nfe/email/contador/destinatarios').then((r) => setDest((r.para ?? []).map((email) => ({ email, on: true })))).catch((e) => { setDest([]); setErro(e.message); }); }, []);
  const escolhidos = (dest ?? []).filter((d) => d.on).map((d) => d.email);
  const extras = para.split(/[;,\s]+/).filter((x) => x.includes('@'));
  const cancela = async () => { if (!info?.job || cancelando) return; setCancelando(true); try { setJob(await api.post(`/nfe/email/contador/${info.job}/cancelar`, {})); } catch (e) { setErro(e.message); } };

  const inicia = async () => {
    setOcupado(true); setErro('');
    try {
      const r = await api.post('/nfe/email/contador', { ids, comPdf, comXml, periodo, destinos: escolhidos, para: extras.join(';') });
      setInfo(r);
      const olha = async () => {
        try { const j = await api.get(`/nfe/email/contador/${r.job}`); setJob(j); if (j.concluido) { clearInterval(timer.current); setOcupado(false); } }
        catch (e) { clearInterval(timer.current); setErro(e.message); setOcupado(false); }
      };
      await olha(); timer.current = setInterval(olha, 1500);
    } catch (e) { setErro(e.message); setOcupado(false); }
  };
  const pct = job ? Math.round(((job.fase === 'coletando' ? job.feitos : job.total) / Math.max(job.total, 1)) * 100) : 0;

  return (
    <Modal titulo="📦 Enviar NF-e ao contador (ZIP)" onFechar={ocupado && job && !job.concluido ? () => {} : onFechar} largo>
      <div className="em">
        {erro && <p className="em-erro" role="alert">{erro}</p>}
        {!job && (<>
          <p className="em-sub"><b>{ids.length}</b> nota(s){periodo ? ` — período ${periodo}` : ''}. O sistema reúne os arquivos, compacta em ZIP e envia à contabilidade (e-mail cadastrado em Emitente › Envio de email) em <b>partes de até ~12 MB</b>, cada parte num e-mail ("parte 1/N"). Cada ZIP traz as pastas <b>XML</b> e <b>DANFE</b> e a relação das notas (<code>relacao-notas.csv</code>).</p>
          <div className="em-dest"><div className="em-dest-g"><b>Arquivos a enviar</b>
            <label className="em-dest-i"><input type="checkbox" checked={comXml} onChange={(e) => setComXml(e.target.checked)} />🧾 XML — arquivo fiscal autorizado (e do cancelamento, nas canceladas)</label>
            <label className="em-dest-i"><input type="checkbox" checked={comPdf} onChange={(e) => setComPdf(e.target.checked)} />📄 PDF — DANFE de cada nota (mais lento e gera mais e-mails)</label>
            {!comPdf && !comXml && <small style={{ color: '#a33' }}>Marque ao menos um tipo de arquivo.</small>}</div></div>
          <div className="em-dest"><div className="em-dest-g"><b>Enviar para (marque quem deve receber)</b>
            {dest === null && <small>Carregando e-mails…</small>}
            {dest?.map((d) => <label key={d.email} className="em-dest-i"><input type="checkbox" checked={d.on} onChange={() => setDest((l) => l.map((x) => (x.email === d.email ? { ...x, on: !x.on } : x)))} />{d.email}</label>)}
            {dest?.length === 0 && <small>Nenhum e-mail de contabilidade cadastrado (Emitente › Envio de email) — digite abaixo.</small>}</div></div>
          <label className="em-dest-i" style={{ display: 'grid', gap: 3 }}>Outro(s) e-mail(s) (opcional, separados por ;)<input value={para} onChange={(e) => setPara(e.target.value)} placeholder="outro@contador.com.br" /></label>
          <p className="em-sub">Notas pendentes, rejeitadas e inutilizadas não têm XML autorizado e ficam de fora. Pode levar vários minutos; dá para acompanhar aqui.</p>
          <div className="em-acoes"><button type="button" className="bt" autoFocus disabled={ocupado || (!escolhidos.length && !extras.length) || (!comPdf && !comXml)} onClick={inicia}>📦 Compactar e enviar tudo</button><button type="button" className="bt" onClick={onFechar}>Cancelar</button></div>
        </>)}
        {job && (<>
          <p className="em-sub">Para: <b>{(info?.para ?? []).join('; ')}</b></p>
          <p><b>{FASES[job.fase] ?? job.fase}</b></p>
          <div style={{ height: 10, background: '#eee', borderRadius: 6, overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', background: job.fase === 'erro' ? '#b33' : '#2a8a4a', transition: 'width .3s' }} /></div>
          <p className="em-sub">Notas reunidas: {job.feitos} de {job.total}{job.partes ? ` · e-mails enviados: ${job.enviadas} de ${job.partes}` : ''}</p>
          {job.log.length > 0 && <pre style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap' }}>{job.log.join('\n')}</pre>}
          {job.ignoradas.length > 0 && <details><summary>{job.ignoradas.length} nota(s) ignorada(s)</summary><pre style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{job.ignoradas.join('\n')}</pre></details>}
          {job.avisos.length > 0 && <details><summary>{job.avisos.length} aviso(s)</summary><pre style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{job.avisos.join('\n')}</pre></details>}
          {job.falhas.length > 0 && <p className="em-erro" role="alert">⚠ {job.falhas.length} falha(s):<br />{job.falhas.slice(0, 15).join('\n').split('\n').map((l) => <span key={l}>{l}<br /></span>)}{job.falhas.length > 15 ? '…' : ''}</p>}
          {!job.concluido && <div className="em-acoes"><button type="button" className="bt" disabled={cancelando} onClick={cancela}>{cancelando ? 'Cancelando…' : '✖ Cancelar envio'}</button></div>}
          {job.concluido && <div className="em-acoes"><button type="button" className="bt" autoFocus onClick={onFechar}>Fechar</button></div>}
        </>)}
      </div>
    </Modal>
  );
}
