// Cliente do agente de impressão local (127.0.0.1:9101) + roteamento por tipo de documento.
import { imprimirHtml } from './print.js';
import { audita } from './auditoria.js';
import { cssAjustes, sincronizaLayout } from './ajustes.js';
import { bitsDeRgba, cupomEscPos, escposImagem, paraBase64, tsplImagem, zplImagem } from './rasterizar.js';

export const AGENTE = 'http://127.0.0.1:9101';
export const CHAVE = 'paes_impressoras';

/** Tipos de documento que podem ser enviados a uma impressora específica. `etiqueta` = tamanho fixo em mm. */
export const DOCS = {
  'etiqueta-item': { rotulo: 'Etiqueta adesiva do ítem (expedição)', etiqueta: true, mm: [62, 45] },
  'etiqueta-validade': { rotulo: 'Etiqueta adesiva de validade', etiqueta: true, mm: [62, 45] },
  'etiqueta-nutricionista': { rotulo: 'Etiquetas de nutricionista', etiqueta: true, mm: [62, 45] },
  // 41 mm = altura da banda do ppAdesivas no Delphi: é o passo real entre etiquetas na impressora de rolo (a página de 45 mm deixava ~10% a mais)
  'etiqueta-mercadorias': { rotulo: 'Etiquetas de mercadorias', etiqueta: true, mm: [62, 41] },
  'etiqueta-carga': { rotulo: 'Etiquetas de carga (expedição)', etiqueta: true, mm: [62, 45] },
  'comanda': { rotulo: 'Comanda e demonstrativo (faturamento)', cupom: true },
  'danfe': { rotulo: 'DANFE (NF-e) — impressão direta (2 vias)', pagina: true, mm: [210, 297], copias: 2 },
  'cupom-expedicao': { rotulo: 'Cupom da expedição (alterações)', cupom: true },
  // NFC-e é cupom de bobina: desenhado em HTML (com QR Code) e enviado como imagem; a altura vem do conteúdo
  // cortar:true — cupom fiscal sempre corta ao final, mesmo no destino que também faz etiquetas (lá "Cortar após imprimir" fica desmarcado)
  'nfce': { rotulo: 'Cupom da NFC-e (impressora térmica de cupom)', cupomHtml: true, copias: 1, cortar: true, avanco: 4 },
};

const ler = () => { try { return JSON.parse(localStorage.getItem(CHAVE) ?? '{}') || {}; } catch { return {}; } };
export const lerMapa = ler;
/** Este tipo de documento tem uma impressora do agente escolhida nesta estação? */
export const temDestino = (tipo) => Boolean(ler()[tipo]?.destino);
export function gravarMapa(m) { try { localStorage.setItem(CHAVE, JSON.stringify(m)); } catch { /* sem armazenamento: vale só nesta sessão */ } }

/** Como chegamos ao agente: 'local' (127.0.0.1 deste computador) ou 'servidor' (ponte do servidor → agente em outra máquina). */
let via = null;
export const viaAgente = () => via;
const SEM_REDE = Symbol('sem-rede');
async function pedido(base, caminho, opc, cab) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), opc.timeout ?? 4000);
  let r;
  try { r = await fetch(base + caminho, { ...opc, signal: ctl.signal, headers: { ...cab, ...(opc.body ? { 'Content-Type': 'application/json' } : {}) } }); }
  catch (e) { throw Object.assign(new Error('Sem resposta.'), { [SEM_REDE]: true, causa: e }); }
  finally { clearTimeout(t); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || `Agente respondeu ${r.status}.`);
  return d;
}
/** Tenta o agente local; se o navegador não o alcança (ex.: Ubuntu, celular, agente só no Windows do servidor), usa a ponte do servidor. */
async function chama(caminho, opc = {}) {
  let falhaLocal;
  if (via !== 'servidor') {
    try { const d = await pedido(AGENTE, caminho, opc, { 'X-Agente': 'paes' }); via = 'local'; return d; }
    catch (e) { if (!e[SEM_REDE]) throw e; falhaLocal = e; }
  }
  try { const d = await pedido('/api/impressao', caminho, { ...opc, timeout: Math.max(opc.timeout ?? 4000, 6000) }, {}); via = 'servidor'; return d; }
  catch (e) {
    if (via === 'servidor') via = null; // na próxima, tenta o local de novo
    if (e[SEM_REDE]) throw falhaLocal ? new Error('Nenhum agente de impressão respondeu (nem neste computador, nem pelo servidor).') : e;
    throw falhaLocal ? new Error(`${e.message}`) : e;
  }
}
export const statusAgente = async () => { const s = await chama('/status', { timeout: 1500 }); if (!s?.ok) throw new Error('Resposta inesperada.'); return { ...s, via }; };
export const destinosAgente = async () => { const d = await chama('/destinos', { timeout: 1500 }); if (!Array.isArray(d)) throw new Error('Resposta inesperada.'); return d; };
/** Cancela a impressão em andamento: esvazia a fila do agente e das impressoras (Windows/CUPS). */
export const cancelaImpressao = () => chama('/cancelar-impressao', { method: 'POST', body: '{}', timeout: 25000 });
export const testarDestino = (destino) => chama('/testar', { method: 'POST', body: JSON.stringify({ destino }), timeout: 20000 });

/* ---------- HTML → canvas (uma etiqueta = um filho de primeiro nível) ---------- */
const MM = 25.4;
async function imagensEmbutidas(html) {
  const urls = [...new Set([...html.matchAll(/(?:src="|url\()([^")]+)/g)].map((m) => m[1]).filter((u) => !u.startsWith('data:')))];
  let saida = html;
  for (const u of urls) {
    try {
      const b = await (await fetch(u)).blob();
      const d = await new Promise((ok, err) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = err; f.readAsDataURL(b); });
      saida = saida.split(u).join(d);
    } catch { /* imagem indisponível: segue sem ela */ }
  }
  return saida;
}

/** Altura (mm) que o HTML ocupa numa largura de `lmm` mm — para cupom de tamanho variável. */
export function alturaHtmlMm(corpo, css, lmm) {
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-9999px;top:0;width:${lmm}mm;background:#fff;font-family:Arial`;
  host.innerHTML = `<style>*{box-sizing:border-box}${String(css).replace(/@page\s*\{[^}]*\}/g, '')}</style>${corpo}`;
  document.body.appendChild(host);
  const h = host.getBoundingClientRect().height; host.remove();
  return Math.ceil((h * MM) / 96) + 3;
}

/** Desenha cada etiqueta (filho direto do corpo) em um canvas de larguraMm × alturaMm a `dpi`. */
export async function htmlParaCanvas(corpo, css, larguraMm, alturaMm, dpi = 203) {
  const raiz = document.createElement('div'); raiz.innerHTML = corpo;
  const ser = new XMLSerializer();
  const partes = [...raiz.children].map((e) => ser.serializeToString(e)); // XMLSerializer gera XHTML válido (<hr/>, <br/>, entidades numéricas); outerHTML gerava <hr> e &nbsp;, que o parser XML rejeita
  const w = Math.round((larguraMm / MM) * dpi); const h = Math.round((alturaMm / MM) * dpi);
  const k = dpi / 96; // CSS usa 96 px por polegada
  const estilo = css.replace(/@page\s*\{[^}]*\}/g, '').replace(/(^|\})\s*body\s*\{/g, '$1.paes-raiz{');
  const out = [];
  for (const parte of partes.length ? partes : [corpo]) {
    const xhtml = new XMLSerializer().serializeToString(new DOMParser().parseFromString(`<div xmlns="http://www.w3.org/1999/xhtml" class="paes-raiz" style="width:${larguraMm}mm;height:${alturaMm}mm;background:#fff;font-family:Arial">${parte}</div>`, 'application/xhtml+xml').documentElement);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="${(w / k)}" height="${(h / k)}" transform="scale(${k})"><style>*{box-sizing:border-box}${estilo.replace(/</g, '\\3c ')}</style>${await imagensEmbutidas(xhtml)}</foreignObject></svg>`;
    const img = new Image();
    await new Promise((ok, err) => { img.onload = ok; img.onerror = () => err(new Error('Não foi possível desenhar a etiqueta.')); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0);
    out.push(c);
  }
  return out;
}
/** Cupom HTML (corpo + css, ex.: NFC-e 80 mm) como imagem PNG (data URL), para enviar por WhatsApp. */
export async function cupomHtmlComoPng(doc, larguraMm = 80, dpi = 250) {
  const am = alturaHtmlMm(doc.corpo, doc.css, larguraMm);
  const [c] = await htmlParaCanvas(doc.corpo, doc.css, larguraMm, am, dpi);
  return c.toDataURL('image/png');
}
const pngB64 = (c) => c.toDataURL('image/png').split(',')[1];

/** Cupom de texto (comanda/demonstrativo) desenhado como UMA imagem contínua, para destinos que não são ESC/POS (ex.: driver do Windows). */
export function cupomComoImagem(linhas, lmm) {
  const colunas = 48; // a maior linha do cupom tem 48 colunas (COLS em print.js)
  const cPt = Math.max(5, Math.min(9, (((lmm - 6) / colunas) / 0.6) / 0.3528)); // Courier: cada coluna = 0,6 em
  const pt = { c: cPt, n: cPt * 1.25, g: cPt * 1.5 };
  const L = linhas.map((l) => { const o = typeof l === 'object' && l ? l : { e: 'n', t: String(l ?? '') }; return { e: pt[o.e] ? o.e : 'n', t: o.t }; });
  const mmLinha = (e) => pt[e] * 0.3528 * 1.2;
  const altura = Math.min(600, Math.ceil(L.reduce((n, l) => n + mmLinha(l.e), 0) + 10));
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const corpo = `<div>${L.map((l) => `<div class="${l.e}">${esc(l.t) || ' '}</div>`).join('')}</div>`; // linha vazia = espaço (white-space:pre mantém a altura); &nbsp; quebraria o parser XML
  const css = `body{font-family:"Courier New",monospace;font-weight:bold;padding:3mm}.g{font-size:${pt.g}pt;white-space:pre}.n{font-size:${pt.n}pt;white-space:pre}.c{font-size:${pt.c}pt;white-space:pre}`;
  return { corpo, css, altura };
}

/* ---------- envio ---------- */
const concatena = (lista) => { const t = lista.reduce((n, b) => n + b.length, 0); const o = new Uint8Array(t); let p = 0; for (const b of lista) { o.set(b, p); p += b.length; } return o; };
const agenteAssincrono = async () => { try { return (await chama('/status', { timeout: 2500 }))?.recursos?.includes('assincrono') === true; } catch { return false; } };
const andamentoAgente = async () => { try { return (await chama('/status', { timeout: 2500 }))?.impressao ?? null; } catch { return null; } };
/** Espera o agente esvaziar a fila de impressão (acompanhando o andamento) e lança erro se algum trabalho falhou. */
async function aguardaImpressao(ini, total, aviso) {
  const base = ini ?? { feitos: 0, falhas: 0, canceladas: 0 }; const fim = Date.now() + 20 * 60_000; let avisou = false;
  await new Promise((ok) => setTimeout(ok, 800));
  while (Date.now() < fim) {
    const a = await andamentoAgente();
    if (a) {
      if (a.canceladas > (base.canceladas ?? 0)) throw new Error('Impressão cancelada.');
      if (a.falhas > base.falhas) throw new Error(`${a.ultimoErro?.mensagem ?? 'falha ao imprimir'}. Parte das ${total} etiquetas pode ter saído: confira antes de reimprimir.`);
      if (a.pendentes === 0) return;
      if (!avisou) { avisou = true; aviso('aviso', `${total} etiqueta(s) na fila de impressão; a impressora segue em segundo plano.`); }
    }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
}
async function enviar(destino, corpoReq) { return chama('/imprimir', { method: 'POST', body: JSON.stringify({ destino, ...corpoReq }), timeout: 30000 }); }

/**
 * Imprime um documento. Se o tipo estiver ligado a um destino do agente, envia para ele; caso contrário (ou se o
 * agente estiver fora do ar) cai no diálogo de impressão do navegador. `aviso(tipo, texto)` mostra o resultado.
 * `doc` = { corpo, css, linhas? (cupom), copias? }
 */
export async function imprimirDocumento(tipo, doc0, aviso = () => {}) {
  await sincronizaLayout({ espera: 2500 }); // pega o layout publicado por qualquer estação antes de desenhar
  const doc = { ...doc0, css: `${doc0.css ?? ''}${cssAjustes(tipo)}` }; // ajustes milimétricos do editor de layout
  const def = DOCS[tipo]; const cfg = lerMapa()[tipo];
  const navegador = () => imprimirHtml(doc.corpo, doc.css);
  if (!def || !cfg?.destino) { audita(`Impressão (${tipo}) pelo navegador`, { entidade: 'impressao', detalhes: { tipo } }); navegador(); return 'navegador'; }
  try {
    const destinos = await destinosAgente();
    const d = destinos.find((x) => x.nome === cfg.destino);
    if (!d) throw new Error(`Destino "${cfg.destino}" não existe mais no agente.`);
    const copias = Math.max(1, Number(doc.copias ?? cfg.copias ?? 1));
    // altura da página (= passo entre etiquetas): ajuste do documento nesta estação > padrão do documento > altura do destino
    const [lmm, amm] = [d.largura_mm ?? def.mm?.[0] ?? 62, Number(cfg.altura) > 0 ? Number(cfg.altura) : def.mm?.[1] ?? d.altura_mm ?? 45];
    const dpi = d.dpi ?? 203;
    const cupomImagem = def.cupom && !((d.linguagem === 'escpos' || d.linguagem === 'texto') && doc.linhas);
    if (cupomImagem && !doc.linhas) throw new Error('este documento não tem texto para a impressora');
    if (def.cupom && !cupomImagem) {
      await enviar(cfg.destino, { tipo: 'raw', dados_b64: paraBase64(cupomEscPos(doc.linhas, { cortar: d.cortar !== false, copias, simples: d.linguagem === 'texto', largo: cfg.largo ?? 'so' })) });
    } else {
      // Um único trabalho com várias etiquetas (antes: um trabalho por etiqueta, e cada trabalho puxava papel/corte
      // próprio da impressora — daí o espaço enorme entre as etiquetas). Etiquetas continuam separadas (uma página cada).
      let lm = lmm; let am = amm; let corpoImg = doc.corpo; let cssImg = doc.css;
      if (def.cupomHtml) { lm = d.largura_mm ?? 80; am = alturaHtmlMm(doc.corpo, doc.css, lm); }
      if (cupomImagem) { lm = d.largura_mm ?? 80; const im = cupomComoImagem(doc.linhas, lm); corpoImg = im.corpo; cssImg = im.css; am = im.altura; }
      const cs = (await htmlParaCanvas(corpoImg, cssImg, lm, am, dpi)).flatMap((c) => Array(copias).fill(c));
      if (d.linguagem === 'imagem-driver') {
        const paginas = cs;
        // um trabalho com uma PÁGINA por etiqueta (a Brother QL corta a cada página); lotes de 20 por pedido
        if (await agenteAssincrono()) {
          // agente 1.6+: manda tudo na hora (lotes de 8) e o agente imprime em segundo plano, sem prazo preso à impressora; aqui só se acompanha o andamento
          const ini = await andamentoAgente();
          for (let i = 0; i < paginas.length; i += 8) await enviar(cfg.destino, { tipo: 'png', paginas_b64: paginas.slice(i, i + 8).map(pngB64), largura_mm: lm, altura_mm: am, copias: 1, assincrono: true });
          await aguardaImpressao(ini, paginas.length, aviso);
        } else for (let i = 0; i < paginas.length; i += 20) await enviar(cfg.destino, { tipo: 'png', paginas_b64: paginas.slice(i, i + 20).map(pngB64), largura_mm: lm, altura_mm: am, copias: 1 });
      } else {
        const partes = cs.map((c, k) => {
          const im = bitsDeRgba(c.getContext('2d').getImageData(0, 0, c.width, c.height).data, c.width, c.height);
          return d.linguagem === 'zpl' ? zplImagem(im, { copias: 1 })
            : d.linguagem === 'tspl' ? tsplImagem(im, { larguraMm: lm, alturaMm: am, copias: 1, invertido: d.invertido !== false })
              : escposImagem(im, { cortar: def.cortar === true || (k === cs.length - 1 && d.cortar !== false), copias: 1, avanco: def.cortar === true || k === cs.length - 1 ? (def.avanco ?? 3) : 0 }); // cupom: corta cada via // rolo contínuo: corta/avança só ao fim do lote
        });
        for (let i = 0; i < partes.length; i += 20) await enviar(cfg.destino, { tipo: 'raw', dados_b64: paraBase64(concatena(partes.slice(i, i + 20))) });
      }
    }
    audita(`Impressão (${tipo}) no agente`, { entidade: 'impressao', detalhes: { tipo, destino: cfg.destino } });
    return 'agente';
  } catch (e) {
    audita(`Impressão (${tipo}) falhou`, { entidade: 'impressao', ok: false, erro: e.message, detalhes: { tipo, destino: cfg.destino } });
    if (doc0.semNavegador) { aviso('erro', `Impressora ${cfg.destino} indisponível: ${e.message}`); return 'erro'; } // comanda/demonstrativo: não abre a pré-visualização do navegador
    aviso('erro', `Impressora ${cfg.destino} indisponível (${e.message}). Abrindo a impressão do navegador.`);
    navegador();
    return 'navegador';
  }
}

/** PDF → páginas PNG (pdf.js carregado só quando preciso). `dpi` 150 basta para o DANFE em A4. */
export async function pdfParaPngs(buffer, dpi = 150) {
  const pdfjs = await import('pdfjs-dist/build/pdf.min.mjs');
  // worker empacotado como .js pelo Vite (o .mjs solto era servido com tipo MIME errado e o navegador recusava)
  if (!pdfjs.GlobalWorkerOptions.workerPort) pdfjs.GlobalWorkerOptions.workerPort = new (await import('pdfjs-dist/build/pdf.worker.min.mjs?worker')).default();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const out = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const pg = await pdf.getPage(n); const vp = pg.getViewport({ scale: dpi / 72 });
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: g, viewport: vp }).promise;
    out.push({ png: pngB64(c), larguraMm: (vp.width / dpi) * MM, alturaMm: (vp.height / dpi) * MM });
  }
  return out;
}

/**
 * Impressão direta do DANFE (PDF) na impressora do agente, sem pré-visualização.
 * Devolve 'agente' se imprimiu; lança Error se não há destino ou o agente falhou (o chamador mostra o preview).
 */
export async function imprimirPdfDireto(buffer) {
  const cfg = lerMapa().danfe;
  if (!cfg?.destino) throw new Error('nenhuma impressora definida para o DANFE (Ferramentas › Configurar impressoras)');
  const destinos = await destinosAgente();
  const d = destinos.find((x) => x.nome === cfg.destino);
  if (!d) throw new Error(`o destino "${cfg.destino}" não existe mais no agente`);
  if (d.tipo !== 'windows' && d.tipo !== 'cups') throw new Error(`o destino "${cfg.destino}" não é uma impressora instalada no computador (rede/serial/etiqueta não imprimem página A4)`);
  const copias = Math.max(1, Number(cfg.copias ?? DOCS.danfe.copias)); // padrão: duas vias
  const pags = await pdfParaPngs(buffer);
  let lote = []; let bytes = 0;
  const manda = async () => { if (!lote.length) return; await enviar(cfg.destino, { tipo: 'png', paginas_b64: lote.map((x) => x.png), largura_mm: Math.min(220, Math.round(lote[0].larguraMm)), altura_mm: Math.round(lote[0].alturaMm), copias }); lote = []; bytes = 0; };
  for (const p of pags) { if (bytes + p.png.length > 2.8 * 1024 * 1024) await manda(); lote.push(p); bytes += p.png.length; }
  await manda();
  return 'agente';
}

/**
 * Compatibilidade com o sistema antigo: grava o XML da nota em N:/EDSMonitorPLUS/Arqs/… NESTA máquina (pelo agente local)
 * e aponta tb_nfe.nfe_xml_file para esse caminho. Devolve o caminho gravado.
 */
export async function salvaXmlLegado(idNota, api) {
  const { destino, xml_b64: xml } = await api.get(`/nfe/${idNota}/xml-legado`);
  const r = await pedido(AGENTE, '/gravar', { method: 'POST', body: JSON.stringify({ caminho: destino, dados_b64: xml }), timeout: 15000 }, { 'X-Agente': 'paes' })
    .catch((e) => { throw new Error(e[SEM_REDE] ? 'o agente de impressão não respondeu neste computador (ele grava no N:)' : e.message); });
  await api.post(`/nfe/${idNota}/xml-legado/confirma`, {});
  return r.caminho ?? destino;
}

/**
 * Caminho inverso: o servidor (Docker) não enxerga o N:, mas esta máquina sim. Lê o XML no caminho do sistema antigo
 * pelo agente e anexa à nota (POST /nfe/:id/xml-upload, que valida chave, CNPJ e protocolo).
 */
export async function trazXmlLegado(idNota, caminho, api) {
  const r = await pedido(AGENTE, '/ler', { method: 'POST', body: JSON.stringify({ caminho }), timeout: 15000 }, { 'X-Agente': 'paes' })
    .catch((e) => { throw new Error(e[SEM_REDE] ? 'o agente de impressão não respondeu neste computador (ele lê o N:)' : e.message); });
  return api.post(`/nfe/${idNota}/xml-upload`, { xml_b64: r.dados_b64 });
}

/** Teste de letras do cupom: uma linha por código de letra larga; o usuário escolhe o número que saiu grande. */
export async function testeLetrasCupom(destino) {
  const linhas = [{ e: 'n', t: 'TESTE DE LETRAS - qual linha saiu GRANDE?' }, { e: 'n', t: '' }];
  const bytes = [];
  const cod = { 1: [[0x0e], [0x14]], 2: [[0x1b, 0x57, 1], [0x1b, 0x57, 0]], 3: [[0x1b, 0x21, 0x28], [0x1b, 0x21, 0]], 4: [[0x1d, 0x21, 0x10], [0x1d, 0x21, 0]] };
  const txt = (t) => Array.from(String(t), (c) => c.charCodeAt(0) & 0xff);
  bytes.push(0x1b, 0x40, 0x1b, 0x74, 16);
  for (const l of linhas) bytes.push(...txt(l.t), 0x0a);
  for (const [n, [on, off]] of Object.entries(cod)) bytes.push(...on, ...txt(`${n} COMANDA 601737`), ...off, 0x0a);
  bytes.push(...txt('0 (sem letra larga)'), 0x0a, 0x1b, 0x64, 4);
  await enviar(destino, { tipo: 'raw', dados_b64: paraBase64(Uint8Array.from(bytes)) });
}
