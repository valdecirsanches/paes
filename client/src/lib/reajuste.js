/** Índice digitado ("5", "5,5", "-3.25") → número em % (3 casas) ou null se vazio/zero/fora de -90..500. Mesma regra do servidor. */
export function lerIndice(txt) {
  const t = String(txt ?? '').trim();
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  if (!Number.isFinite(n) || n === 0 || n < -90 || n > 500) return null;
  return Math.round(n * 1000) / 1000;
}
