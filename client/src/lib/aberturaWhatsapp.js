import { imagemApi } from '../api.js';

/**
 * Cola a imagem de abertura do WhatsApp no TOPO do cupom (uma imagem só, em vez de duas mensagens).
 * Devolve { imagem, semAbertura }: semAbertura=true avisa o servidor para não enviar a abertura de novo.
 * Sem imagem configurada (ou falha ao desenhar), devolve o cupom como veio e o servidor manda a abertura em separado.
 */
export async function juntaAbertura(cupomPng) {
  try {
    const url = await imagemApi('/whatsapp/imagem');
    if (!url) return { imagem: cupomPng, semAbertura: false };
    const carrega = (src) => new Promise((ok, err) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => err(new Error('imagem')); i.src = src; });
    const [topo, cupom] = await Promise.all([carrega(url), carrega(cupomPng)]);
    const w = cupom.width; const h = Math.round(topo.height * (w / topo.width));
    const c = document.createElement('canvas'); c.width = w; c.height = h + cupom.height;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(topo, 0, 0, w, h); g.drawImage(cupom, 0, h);
    return { imagem: c.toDataURL('image/png'), semAbertura: true };
  } catch { return { imagem: cupomPng, semAbertura: false }; }
}
