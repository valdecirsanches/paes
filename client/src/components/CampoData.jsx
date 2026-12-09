import { useEffect, useState } from 'react';

/**
 * <input type="date"> que só entrega a data ao pai quando ela está COMPLETA e plausível (ano de 4 dígitos, 1990–2100).
 * Enquanto se digita o ano ("2" → 0002-…, "20" → 0020-…) o navegador já devolve datas "válidas": passar isso adiante disparava a consulta
 * do relatório com o período de séculos atrás/inteiro e travava a tela. Aqui o rascunho fica local; ao sair do campo volta para a última data boa.
 */
export const dataPlausivel = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number(v.slice(0, 4)) >= 1990 && Number(v.slice(0, 4)) <= 2100;
export default function CampoData({ value, onChange, ...resto }) {
  const [rascunho, setRascunho] = useState(value);
  useEffect(() => { setRascunho(value); }, [value]);
  return <input type="date" min="1990-01-01" max="2100-12-31" {...resto} value={rascunho}
    onChange={(e) => { const v = e.target.value; setRascunho(v); if (dataPlausivel(v) && v !== value) onChange(v); }}
    onBlur={() => setRascunho(value)} />;
}
