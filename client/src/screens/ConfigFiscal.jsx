import NfceDialog from '../components/NfceDialog.jsx';
import { mensagem } from '../components/toast.jsx';

/** Outros ▸ Configuração Fiscal: série, CSC, ambiente, obrigações fiscais, maquininhas e cupom da NFC-e (antes ficava na Programação diária). */
export default function ConfigFiscal({ onFechar }) {
  return (
    <div style={{ height: '100%', minHeight: 0, padding: 8, boxSizing: 'border-box' }}>
      <NfceDialog embutido status={{ id: 0 }} abrirConfig onFechar={onFechar} onAviso={(m) => mensagem('ok', m)} />
    </div>
  );
}
