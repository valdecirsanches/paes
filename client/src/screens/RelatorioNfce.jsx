import { useEffect, useState } from 'react';
import { api, imagemApi } from '../api.js';
import { mensagem } from '../components/toast.jsx';
import { Modal } from '../components/ui.jsx';

const moeda = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const hoje = new Date();
const dh = (d) => (d ? `${String(d).slice(8, 10)}/${String(d).slice(5, 7)}/${String(d).slice(0, 4)} ${String(d).slice(11, 16)}` : '');
const SIT = { AUTORIZADA: ['Autorizada', '#1c6b34'], CANCELADA: ['Cancelada', '#a33'], REJEITADA: ['Rejeitada', '#8a6a00'], ERRO: ['Erro', '#8a6a00'] };

/** Faturamento ▸ Relatório de NFC-e: período, totais, PDF/CSV e envio por e-mail à contabilidade (com XMLs opcionais). */
export default function RelatorioNfce() {
  const [de, setDe] = useState(iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1)));
  const [ate, setAte] = useState(iso(hoje));
  const [ambiente, setAmbiente] = useState('producao');
  const [status, setStatus] = useState('padrao');
  const [rel, setRel] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [email, setEmail] = useState(null);
  const q = `de=${de}&ate=${ate}&ambiente=${ambiente}&status=${status}`;
  const gera = () => { setCarregando(true); api.get(`/nfce/relatorio?${q}`).then(setRel).catch((e) => { setRel(null); mensagem('erro', e.message); }).finally(() => setCarregando(false)); };
  useEffect(() => { gera(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const baixa = async (ext) => {
    const url = await imagemApi(`/nfce/relatorio.${ext}?${q}`); if (!url) return mensagem('erro', `Não foi possível gerar o ${ext.toUpperCase()}.`);
    if (ext === 'pdf') window.open(url, '_blank'); else { const a = document.createElement('a'); a.href = url; a.download = `nfce-${de}-a-${ate}.csv`; a.click(); }
  };
  const abreEmail = async () => { try { const p = await api.get(`/nfce/relatorio/email?${q}`); setEmail({ ...p, para: p.para.join('; '), cc: p.cc.join('; '), pdf: true, csv: false, xml: false, enviando: false }); if (!p.smtp) mensagem('aviso', 'O servidor de e-mail (SMTP) não está configurado em Emitente e configurações › Envio de email.'); } catch (e) { mensagem('erro', e.message); } };
  const envia = async () => {
    setEmail((x) => ({ ...x, enviando: true }));
    try { const r = await api.post('/nfce/relatorio/email', { de, ate, ambiente, status, para: email.para, cc: email.cc, assunto: email.assunto, mensagem: email.mensagem, anexarPdf: email.pdf, anexarCsv: email.csv, anexarXml: email.xml });
      mensagem('ok', `Relatório enviado para ${r.para.join('; ')}${r.cc.length ? ` (cópia: ${r.cc.join('; ')})` : ''}.`); (r.avisos ?? []).forEach((a) => mensagem('aviso', a)); setEmail(null);
    } catch (e) { mensagem('erro', e.message); setEmail((x) => ({ ...x, enviando: false })); }
  };
  const L = { display: 'grid', gap: 3, fontSize: 12 };
  const r = rel?.resumo;
  return (
    <div style={{ padding: 12, display: 'grid', gap: 10, height: '100%', boxSizing: 'border-box', gridTemplateRows: 'auto auto 1fr', minHeight: 0 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <b style={{ fontSize: 16, alignSelf: 'center' }}>🧾 Relatório de NFC-e</b>
        <label style={L}>De<input type="date" value={de} onChange={(e) => setDe(e.target.value)} /></label>
        <label style={L}>Até<input type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></label>
        <label style={L}>Ambiente<select value={ambiente} onChange={(e) => setAmbiente(e.target.value)}><option value="producao">Produção</option><option value="homologacao">Homologação</option><option value="todos">Todos</option></select></label>
        <label style={L}>Situação<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="padrao">Autorizadas e canceladas</option><option value="autorizadas">Só autorizadas</option><option value="todas">Todas (com rejeições)</option></select></label>
        <button type="button" className="dr2-b prim" disabled={carregando} onClick={gera}>{carregando ? 'Buscando…' : '🔍 Gerar'}</button>
        <span style={{ flex: 1 }} />
        <button type="button" className="dr2-b" disabled={!rel?.notas.length} onClick={() => baixa('pdf')}>📄 PDF</button>
        <button type="button" className="dr2-b" disabled={!rel?.notas.length} onClick={() => baixa('csv')}>📊 CSV</button>
        <button type="button" className="dr2-b prim" disabled={!rel?.notas.length} onClick={abreEmail}>✉ Enviar por e-mail</button>
      </div>
      {r && <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 14 }}>
        <span>✅ Autorizadas: <b>{r.autorizadas.qtd}</b> ({moeda(r.autorizadas.valor)})</span><span>✖ Canceladas: <b>{r.canceladas.qtd}</b> ({moeda(r.canceladas.valor)})</span>
        {r.outras > 0 && <span>⚠ Rejeitadas/erro: <b>{r.outras}</b></span>}<span>Total líquido: <b>{moeda(r.liquido)}</b></span></div>}
      <div style={{ overflow: 'auto', minHeight: 0, background: '#fff', border: '1px solid #e2d8c5', borderRadius: 8 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr style={{ position: 'sticky', top: 0, background: '#f3ecdd', textAlign: 'left' }}>{['Emissão', 'Série/Nº', 'Situação', 'Chave de acesso', 'CPF/CNPJ', 'Origem', 'Valor'].map((h) => <th key={h} style={{ padding: '6px 8px', textAlign: h === 'Valor' ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody>
            {(rel?.notas ?? []).map((n) => { const [t, cor] = SIT[n.status] ?? [n.status, '#666']; return (
              <tr key={n.id} style={{ borderTop: '1px solid #f0e8d8', opacity: n.status === 'CANCELADA' ? .7 : 1 }}>
                <td style={{ padding: '5px 8px', whiteSpace: 'nowrap' }}>{dh(n.criado_em)}</td><td style={{ padding: '5px 8px' }}>{n.serie}/{n.numero}</td>
                <td style={{ padding: '5px 8px', color: cor, fontWeight: 600 }} title={n.cancelamento_justificativa || ''}>{t}</td>
                <td style={{ padding: '5px 8px', fontFamily: 'monospace', fontSize: 11 }}>{n.chave}</td><td style={{ padding: '5px 8px' }}>{n.cpf}</td><td style={{ padding: '5px 8px' }}>{n.origem}</td>
                <td style={{ padding: '5px 8px', textAlign: 'right', textDecoration: n.status === 'CANCELADA' ? 'line-through' : 'none' }}>{moeda(n.total)}</td></tr>); })}
            {rel && !rel.notas.length && <tr><td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#8a7a62' }}>Nenhuma NFC-e no período.</td></tr>}
          </tbody>
        </table>
      </div>
      {email && (
        <Modal titulo="✉ Enviar relatório de NFC-e por e-mail" onFechar={() => setEmail(null)}>
          <div style={{ display: 'grid', gap: 10, minWidth: 'min(520px, 88vw)' }}>
            <label style={L}>Para (contabilidade)<input value={email.para} onChange={(e) => setEmail({ ...email, para: e.target.value })} placeholder="contabilidade@exemplo.com.br; outro@…" /></label>
            <label style={L}>Cópia (CC)<input value={email.cc} onChange={(e) => setEmail({ ...email, cc: e.target.value })} /></label>
            <label style={L}>Assunto<input value={email.assunto} onChange={(e) => setEmail({ ...email, assunto: e.target.value })} /></label>
            <label style={L}>Mensagem<textarea rows={5} value={email.mensagem} onChange={(e) => setEmail({ ...email, mensagem: e.target.value })} /></label>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 13 }}>
              <label><input type="checkbox" checked={email.pdf} onChange={(e) => setEmail({ ...email, pdf: e.target.checked })} /> Relatório em PDF</label>
              <label><input type="checkbox" checked={email.csv} onChange={(e) => setEmail({ ...email, csv: e.target.checked })} /> Planilha CSV</label>
              <label><input type="checkbox" checked={email.xml} onChange={(e) => setEmail({ ...email, xml: e.target.checked })} /> XMLs autorizados (.zip)</label>
            </div>
            {!email.para.trim() && <small style={{ color: '#a33' }}>Nenhum e-mail da contabilidade configurado (Emitente e configurações › Envio de email): digite o destino.</small>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="dr2-b" onClick={() => setEmail(null)}>Cancelar</button>
              <button type="button" className="dr2-b prim" disabled={email.enviando || !email.para.trim()} onClick={envia}>{email.enviando ? 'Enviando…' : '✉ Enviar'}</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
