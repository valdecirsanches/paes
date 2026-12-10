export const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const STATUS = { 0: 'Nada', 1: 'Normal', 2: 'Alterado', 3: 'Cancelado' };
export const FILTROS = [
  ['todas', 'Todas'], ['normal', 'Normal'], ['normal_alt', 'Normais+Alteradas'],
  ['alt_canc', 'Alteradas+Canceladas'], ['canc', 'Canceladas'], ['nada', 'Nada'],
];
export const ACOMODACOES = [
  ['SACARIA', 'Sacaria'], ['CAIXA BRANCA', 'Caixa branca'], ['CAIXA QUADRADA', 'Caixa quadrada'],
  ['CAIXA AMARELINHA', 'Caixa amarelinha'], ['OUTROS', 'Outros'],
];
export const EXTRAS = [
  ['cortado', 'Cortado', 'CORTADO'], ['margarina', 'C/ margarina', 'C/MARGARINA'],
  ['coco', 'Cobertura côco', 'C/COCO'], ['acucar', 'Cobertura açúcar', 'C/ACUCAR'],
  ['plastico', 'Embalado individual (plástico)', 'EMB/IND/PLASTICO'],
  ['papel', 'Embalado individual (papel)', 'EMB/IND/PAPEL'],
  ['pacote', 'Embalado em pacote plástico', 'EMB/PCT/PLASTICO'],
];

export const bool = (v) => v === true || v === 1 || v === 'True' || v === 'true' || v === '1';

const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const hoje = () => iso(new Date());
export const amanha = () => iso(new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + 1)); // a produção é sempre para o dia seguinte
export const somaDias = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const semanaDia = (s) => parse(s).getDay() + 1; // Domingo = 1, como no banco
export const brData = (s) => String(s).slice(0, 10).split('-').reverse().join('/');
export const diaExtenso = (s) =>
  parse(s).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
export const hhmm = (h) => String(h ?? '').slice(0, 5);

export const fmtQtde = (n) => Number(n ?? 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
export const fmtMoeda = (n) =>
  Number(n ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const seg = (h) => { const [a = 0, b = 0, c = 0] = String(h).split(':').map(Number); return a * 3600 + b * 60 + c; };
export const turnoPorHora = (h) => (seg(h) <= 7 * 3600 ? 1 : seg(h) <= 10 * 3600 ? 2 : 3);
/** Fixa de produto ESPECIAL (de produção): 1 dia antes; domingo/segunda (semana_dia 1/2) → 2º turno; terça a sábado → 3º turno. */
export const producaoEspecialFixa = (semanaDia) => ({ producao_dias: 1, producao_turno: Number(semanaDia) === 1 || Number(semanaDia) === 2 ? 2 : 3 });
/**
 * Rascunho de item da fixa depois de uma edição `mud`: produto especial de produção segue a regra (1 dia antes; dom/seg 2º, ter–sáb 3º).
 * Mexer SÓ no select de turno ou de dia de produção marca o item como manual (não é mais sobrescrito); trocar o produto volta ao automático.
 */
export function aplicaRegraFixa(n, mud, dia) {
  const ks = Object.keys(mud); const manual = ks.length === 1 && (ks[0] === 'producao_turno' || ks[0] === 'producao_dias');
  let r = n;
  if ('id_produto' in mud && !manual) r = { ...r, turnoManual: false };
  const on = (v) => v === true || v === 'True' || v === 1 || v === '1';
  if (on(r.produto_producao) && on(r.produto_especial) && !r.turnoManual && !manual) r = { ...r, ...producaoEspecialFixa(r.semana_dia ?? dia) };
  if (manual) r = { ...r, turnoManual: true };
  return r;
}
export const cargaPorHora = (h) => (seg(h) < 8 * 3600 ? 1 : seg(h) < 11 * 3600 ? 2 : 3);

/** Descrição para expedição = referência + opções marcadas. */
export const descricaoExpedicao = (referencia, f) =>
  [referencia, ...EXTRAS.filter(([k]) => bool(f[`extra_${k}`])).map(([, , txt]) => txt)]
    .filter(Boolean).join(' ');

/** Mantém o texto digitado e troca só o "rabo" das opções: tira do FIM os textos de opção (CORTADO, C/COCO, EMB/IND/PLASTICO…) e põe os das opções marcadas. */
export const comOpcoes = (texto, f) => {
  const tokens = EXTRAS.map(([, , t]) => t);
  let base = String(texto ?? '').trim(), mudou = true;
  while (mudou) { mudou = false; for (const t of tokens) { if (base === t || base.endsWith(` ${t}`)) { base = base.slice(0, base.length - t.length).trim(); mudou = true; } } }
  return [base, ...EXTRAS.filter(([k]) => bool(f[`extra_${k}`])).map(([, , t]) => t)].filter(Boolean).join(' ');
};

export const unitario = (preco, cada) => (Number(preco) || 0) / (Number(cada) || 1);
