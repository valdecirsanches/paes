import { useEffect, useState } from 'react';

/** Faixa no topo quando o servidor está lento ou instável: o usuário sabe que deve aguardar (as telas recarregam sozinhas ao normalizar). */
export default function AvisoConexao() {
  const [estado, setEstado] = useState('ok');
  const [voltou, setVoltou] = useState(false);
  useEffect(() => {
    let t;
    const muda = (e) => setEstado(e.detail);
    const restaurada = () => { setVoltou(true); clearTimeout(t); t = setTimeout(() => setVoltou(false), 6000); };
    window.addEventListener('conexao-estado', muda);
    window.addEventListener('conexao-restaurada', restaurada);
    return () => { clearTimeout(t); window.removeEventListener('conexao-estado', muda); window.removeEventListener('conexao-restaurada', restaurada); };
  }, []);
  if (estado === 'ok' && !voltou) return null;
  if (estado === 'ok') return <div className="aviso-conexao ok" role="status">✔ Conexão normalizada. As informações foram atualizadas.</div>;
  return (
    <div className={`aviso-conexao ${estado}`} role="alert">
      {estado === 'falha'
        ? '⚠ Sem resposta do servidor neste momento (instabilidade). Aguarde: as informações podem aparecer em branco e voltam sozinhas quando normalizar — não é preciso acionar o suporte ainda.'
        : '⏳ O servidor está respondendo devagar. Aguarde alguns segundos; as informações serão carregadas.'}
    </div>
  );
}
