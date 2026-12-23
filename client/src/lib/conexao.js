// Saúde da conexão com o servidor, vista pelos próprios pedidos da tela (sem ruído quando tudo vai bem).
//  ok      → nada a avisar
//  lento   → algum pedido está esperando há mais de LENTO_MS
//  falha   → o último pedido falhou por rede/timeout/5xx (o servidor pode estar reiniciando ou o banco instável)
// Ao voltar de "falha" para "ok", quem usa este monitor recarrega o que ficou em branco.
export const LENTO_MS = 5000;

export function criaMonitor() {
  const pendentes = new Map(); // id -> início
  let falhou = false;
  let seq = 0;
  const estado = (agora = Date.now()) => {
    if (falhou) return 'falha';
    for (const t of pendentes.values()) if (agora - t >= LENTO_MS) return 'lento';
    return 'ok';
  };
  return {
    inicio(agora = Date.now()) { seq += 1; pendentes.set(seq, agora); return seq; },
    /** ok=true: resposta recebida (mesmo 4xx = servidor vivo). ok=false: rede, tempo esgotado ou 5xx. */
    fim(id, ok) { pendentes.delete(id); if (ok) { if (falhou) { falhou = false; return 'restaurada'; } } else falhou = true; return null; },
    marcaOk() { if (falhou) { falhou = false; return true; } return false; },
    estado,
    falhou: () => falhou,
  };
}

/** Pedido de leitura que falhou por motivo passageiro (vale repetir uma vez, sem efeito colateral). */
export const passageiro = (e) => Boolean(e?.rede) || [502, 503, 504].includes(e?.status);
