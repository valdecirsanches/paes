# WinBakery web (Delphi → Node + React)

Fase 1: `u_diaria` (Programação diária). Fase 2: menu do sistema (Programação ▾ com abas de telas abertas) e `u_mercadorias` (Venda de mercadorias).

## Como rodar

Requisitos: Node 20+ e o MySQL do sistema Delphi acessível.

```bash
# banco: o mesmo MySQL do sistema Delphi
cd server && cp .env.example .env   # preencha DB_*
npm install && npm run dev          # API em :5071
cd ../client && npm install && npm run dev   # tela em :5173 (proxy /api → :5071)
cd ../server && npm test            # regras de negócio + validações HTTP
```

Preview sem banco (dados de exemplo): `cd client && VITE_MOCK=1 npm run build`.
Produção: `cd client && npm run build` gera `client/dist` (sirva com Nginx ou similar apontando `/api` para a porta 5071).

## Se aparecer erro ao acessar

1. Backend (`server`): ao iniciar, o terminal mostra `✓ MySQL ... banco "levpao_new"` ou `✗ Sem conexão com o banco: <motivo>`.
2. Abra `http://localhost:5071/api/health` no navegador: `ok:true` = banco conectado; senão mostra o motivo.
3. Rode `npm run check-db` em `server`: testa a conexão e confere se todas as tabelas/colunas usadas pela API existem. Se aparecer `✗`, mande a saída para ajustarmos.
4. O rodapé da tela mostra `Host: <ip>/<banco>` quando conectado.
5. Se o erro for de acesso negado, o MySQL pode não permitir o usuário a partir da máquina que roda a API (precisa de `GRANT ... TO 'sadmin'@'IP-da-máquina'`).
6. Acentos errados: troque `DB_CHARSET` para `latin1` no `.env`.

## O que foi convertido

| Delphi | Node/React |
|---|---|
| Lista de clientes + filtro "Apresentação" (`tbprs`, `rbStatus`) | `GET /api/status` + barra lateral |
| Botões Nada/Normal/Alterado/Cancelado (`btnStatus0Click`) | `PATCH /api/status/:id` |
| Programação diária: incluir/alterar/excluir/cancelar (`tbprd*`, `dsprdDataChange`) | `routes/diaria.js` + `DiariaTab.jsx` |
| Programação fixa: CRUD, Ajustar seg–sex / todos os dias, Incluir no dia seguinte | `routes/fixa.js` + `FixaTab.jsx` |
| Ativar / Desativar fixa (`btnAtivaClick`) e "para todas as empresas" | `fixa/ativar`, `fixa/desativar`, `status/fixa-todas` |
| Ativar movimento do dia, Verificar integridade de status | `status/movimento-dia`, `status/recalcular` |
| `AtualizaStatus`, `btnAjustaCobranca`, `btnAjustaPreco` / "Ajusta tudo" | `services/status.js`, `services/diaria.js` |
| Logs de operação (`tb_diaria_log`, `tb_fixa_log`) | gravados na mesma transação de cada alteração |
| Atalhos F2/F3/F4 | mantidos |

## Fase 2 – Mercadorias

| Delphi | Node/React |
|---|---|
| `d2Click` / `tbprm` (itens do dia, não produzidos, não cancelados) | `GET /api/mercadorias?data=` |
| `tbLog` (log de etiquetas do item focado) | `GET /api/mercadorias/:id/etiquetas` |
| `btnAdesivaClick` (select das etiquetas, insert em `tb_etiquetas_log`, `etiqueta_adesiva+1`) | `POST /api/mercadorias/etiquetas/dados` e `POST /api/mercadorias/etiquetas` (transação, `IN (?)` parametrizado, máx. 500) |
| Grade multisseleção, Selecionar tudo / Desfazer seleção | clique, Ctrl, Shift + botão |
| `ppListaMercadorias` (A4) e `ppAdesivas` (62×45 mm) | impressão do navegador (HTML/CSS); o layout é aproximado, o designer `.rtm` não foi migrado |
| Menu Programação: Fixa/Diária, Mercadorias | `App.jsx` (abas de telas abertas); Itinerário, Cargas e demais menus ficam desabilitados |

**Revisão (janela "Conversão de mercadorias", `u_converte_mercadoria`)**: duplo clique ou Enter na grade abre a janela (`GET/PUT /api/mercadorias/:id`). Código/descrição da mercadoria, bloco "Cobrar como:" (produto, descrição, qtde, preço unitário, total), Observações (`conversao_observacoes`), Salvar (só habilita após alterar), Cancelar e "Valor já cobrado". Regras do `dsprmDataChange`: produto não achado/vazio abre a busca; qtde cobrada = valor do item ÷ preço; total = qtde × preço (recalculado também no servidor, com log em `tb_diaria_log`). Também: navegador ✔/✘, porta de fechar, ordenação por data/hora, cores do original, menu "Alterar lay-out" (desabilitado, designer não migrado), texto "<Não há mercadorias>".
**Suposição a confirmar:** o fonte da janela não foi enviado; deduzi pela imagem que "Valor já cobrado" grava em `tb_diaria.quitado_manualmente` ('True'/'False') e que os quadros azuis mostram `id_produto` e `id_produto_conversao`. Se for outra coluna (ex.: `cobrado`), é só trocar em `server/src/routes/mercadorias.js` (`CAMPOS_CONVERSAO`).

Diferenças: o navegador não avisa se a impressão terminou, então o log é gravado ao enviar para impressão. O menu "Ações do dia" da Programação diária passou para dentro da própria tela.
Rode `npm run check-db` de novo: agora também confere `tb_etiquetas_log`, `tb_diaria.etiqueta_adesiva` e `tb_usuarios.nome`.

## Revisão da tela Programação diária (fiel ao `u_diaria.dfm`)

- Barra de botões na ordem do original: Log (ícone do usuário), Imprimir conferência, Recados, F2 Incluir, F3 Alterar, F4 Excluir, Atualizar, Salvar, Desfazer, Imprimir alterações, "Imprimir programação completa", Mostrar/Esconder item. Salvar/Desfazer só habilitam em edição; os demais, só fora dela (`dsprdDataChange`).
- Painel do item inline (`pnlDiaria`): Data, Hora, Produto (999.999 = mercadoria), descrições, Qtde/Extra/Preço/Cada/Valor total, "Anotações p/ faturamento", "Informe p/ produção"; opções de produção e painel de produção só para produto de produção; barra vermelha "Cobrar como:" só para mercadoria. Linha "*" de novo item na grade. Enter avança de campo (JvEnterTab).
- Menu do botão direito (`OpcoesDiariaF`), atalhos F2/F3/F4, Alt+F2, Alt+Shift+F2, Ctrl+Shift+F2; porta de fechar ao lado do relógio.
- Programação fixa também inline (`pnlFixa`): Log, F2/F3/F4, Salvar, Desfazer, Ativar/Desativar, Pasta (impressão), Dom–Sab; menu direito com Log, Ajustar seg–sex, Ajustar todos os dias, Incluir no dia seguinte.
- Abas Reclamações (navegador, grade, Reclamante/Reclamação/Contestação, Imprimir reclamação) e Configurações (endereço, bairro, CEP, cidade, UF, telefone, contato, 2 opções de impressão).
- Novas tabelas/colunas conferidas pelo `npm run check-db`: `tb_reclamacoes`, `tb_produtos_precos`, `tb_etiquetas_log`, endereço da `tb_unidades`.

Não convertido por falta dos fontes: `u_recados` (botão do corredor), `u_informacoes` (F12), `u_diaria_cobranca` (o item "Configurar produto a ser cobrado" foca a barra "Cobrar como"), `u_diaria_log`/`u_fixa_log` (viraram janelas de log simples), `u_localiza_produto` (busca simples), `u_conflitos`; designer de layout das etiquetas (`.rtm`).

## Fase 3 – Produção (`u_producao`)

Menu Programação ▸ Produção. Abas "Produção salgados" e "Produção especial", cada uma com a lista por horário × referência (grade grande) e o painel "Detalhamento de destino" ao lado (master/detail: a linha selecionada define os destinos).

| Delphi | Node/React |
|---|---|
| `ps` / `pe` (lista por horário e referência) | `GET /api/producao/resumo?tipo=salgados\|especiais&data=` |
| `psa` / `pea` (detalhamento, parâmetros vindos da linha mestre) | `GET /api/producao/destinos?tipo&data&turno&referencia` |
| `ents` / `ente` (entrega por destino, impressão) | `GET /api/producao/entrega?tipo&data` |
| Menus de contexto "1º/2º/3º horário" (`MenuItem1Click`, `Enviarpara1horrio1Click`) | `PUT /api/producao/turno` (transação + log em `tb_diaria_log`) |
| `btnSalgadosDia` / `btnEspeciaisDia` (recarrega e troca de aba) | botões "Salgados" / "Especiais" |
| `btnRes1` / `btnResEspec` (impressora simples) → `ppRpsr` / `ppRper` | resumo da produção (A4 retrato, um bloco por horário) |
| `btnPrg1` / `btnAEsp1` (impressora azul) → `ppEnt_sal` / `ppEnt_esp` | "Entrega para" (A4 paisagem, 2 colunas, uma página por horário, total por referência, observações em fundo preto) |
| `cxButton1` (porta) | fecha a aba |
| `grdSg/grdEspCustomDrawCell` | horário 1 amarelo, 2 verde, 3 azul, texto azul; linha selecionada vermelha com texto amarelo em negrito |
| `dProducaoSelectionChanged` | mudar a data recarrega as duas listas |

Detalhes fiéis ao original: ícones dos botões extraídos do próprio `.dfm`; coluna `id_produto` visível só no detalhamento de salgados; rodapé com a soma de Qtde (`,0.###`); detalhamento multisseleção (clique, Ctrl, Shift); ordenação padrão Hora → Destino; imprimir com data de hoje ou anterior pede confirmação ("Você pode estar cometendo erro!!!"); especiais mostra o destino como "nome  id".

**Diferenças deliberadas (bugs do Delphi corrigidos):**

| Onde | Problema no Delphi | Na versão nova |
|---|---|---|
| `pe` (lista de especiais) | `cancelado<>'True'` descarta `cancelado NULL`; o detalhe e a impressão mostravam essas linhas e o resumo não. | todas as consultas aceitam `'False'` ou `NULL` |
| `ps` × `psa/ents` | lista exige `produto_especial='False'`, detalhe usa `<>'True'`. | mesma regra nas duas (`coalesce(...)<>'True'`) |
| `psa/pea/ents/ente` | `GROUP BY` sem `data`: entregas de dias diferentes viravam uma linha com data arbitrária. | `data` entra no agrupamento |
| `ents/ente` | `obs_producao` fora do `GROUP BY` (valor arbitrário). | entra no agrupamento |
| `MenuItem1Click` / `Enviarpara1horrio1Click` | atualiza só o `id_produto` mostrado na linha, mas a linha soma todos os produtos da referência: os outros ficavam no horário antigo. Também não filtrava `producao_data`. | move todos os produtos da referência (mesma unidade, data, hora, horário atual e `producao_data`) e registra no log de cada item |
| `dProducaoSelectionChanged` | clica Salgados e depois Especiais: a aba sempre terminava em "Especial". | recarrega as duas listas e mantém a aba atual |
| `ps` | `if(:dp is null or :dp='0', producao_data='2010-09-13', …)`: data fixa de teste esquecida. | data obrigatória (422 se inválida) |
| `ppEnt_sal` | cabeçalho de grupo usa o campo `descricao`, que a consulta `ents` não tem (só `referencia_descricao`). | usa `referencia_descricao` |
| `btnRes1Click` | `c:=copy(c,1,length(c)-1)` sobre variável nunca usada. | removido |
| `ppRpsa`/`ppRpea` | relatórios detalhados existem no `.dfm`, mas nenhum botão os chama. | não migrados |

**Limites:** o layout dos 4 relatórios é aproximado (HTML/CSS, impressão do navegador; o cabeçalho "Entrega para" não se repete a cada página nem mostra "Página x de y"). O `PUT /producao/turno` é novo em comportamento (log), então vale testar com um dia de teste antes de usar com dados reais. Nada foi testado contra o MySQL real: o SQL vem do `.dfm`.

## Fase 6 – Controle de comandas (u_comandas, u_comanda_desconto, u_comanda_impressa/pronta)

Menu Faturamento → Controle de comandas. Layout do DFM: barra (Emitidas em, Pendentes/Faturadas/Todas, Atualizar, Imprimir, Selecionar tudo, Excluir Comanda, Saída, NFe, Sair), comandas da unidade + lista de unidades, itens da comanda (duplo clique = Edita/Desconto), detalhes do item e mercadorias da comanda. Rotas em `server/src/routes/comandas.js`.

- **Atualizar** lista as comandas da unidade (`tb_comandas` + itens). Pendentes = status diferente de FATURADO. "Emitidas em" filtra por `data_emissao`. Duplo clique na unidade atualiza.
- **Multisseleção** (Ctrl/Shift). Imprimir, Excluir e NFe valem para as selecionadas (sem seleção, a comanda em foco). Duplo clique na comanda abre a pré-visualização (Imprimir/Cancelar).
- **Edita/Desconto**: Aplicar faz update (qtde gravada = qtde × cada, como no Delphi), insert (após Incluir + código válido) ou delete (Excluir marcado). Correções: `cada` 0 vira 1 (antes zerava a quantidade) e `preco_total` também é atualizado no update. Comanda já faturada não pode ser alterada.
- **NFe**: uma única NF PENDENTE com as comandas selecionadas (mesmo `geraFatura` do Faturamento); exige mesma unidade/cliente, itens e nenhuma comanda já faturada.
- **Excluir Comanda** usa `DELETE /api/faturamento/comandas/:id` (devolve as quantidades à programação).
- Não migrado: `u_comandas.pas` não foi enviado, então não há `cmdITAfterPost`/`cmdITBeforeDelete`, `grMercadoriasDblClick`, pintura de células dos itens nem o botão `bSelect`/permissões (Tag=1) além do que o DFM mostra. O texto impresso reaproveita o `comandaTexto` do Faturamento.

## Fase 7 – Tributos (uTributo: "Códigos de Tributação de produtos")

Menu Faturamento → Tributos. Rotas em `server/src/routes/tributos.js`.

- **Esquerda**: produtos (código, descrição, tributo), filtro por palavras na descrição/código, "Esconder os tributados"; marque vários com Ctrl/Shift + clique. Abre listando todos os produtos (limite de 5000).
- **Direita**: tributos (`tb_tributos`, 26 colunas do DFM) com filtro ao digitar; "<=== indicar o tributo a todos os produtos marcados" grava `tb_produtos.id_tributos` do tributo em foco nos produtos marcados (após confirmação).
- **Editar** (ou duplo clique): painel "Definição de tributação" com os 23 campos do DFM e o navegador (primeiro/anterior/próximo/último, incluir, excluir, gravar, cancelar, atualizar).
- **Gerar XLS**: o Delphi abria o Excel por OLE; aqui baixa `Tributos.csv` (separador `;`, UTF-8 com BOM), que o Excel abre direto.
- Diferenças: filtros parametrizados (o Delphi montava SQL por concatenação); vírgula decimal aceita nas alíquotas; descrição obrigatória; excluir é bloqueado se o tributo estiver em uso por produtos ou itens de NF.

## Fase 8 – Cadastros (menu Cadastros: Clientes, Produtos, Funcionários)

Rotas em `/api/cadastros/*` (não conflitam com `/api/produtos` da Programação). Todas validam antes de tocar no banco e usam lista de campos permitidos.

- **Funcionários** (`u_funcionarios`): navegador, foto (botão *Imagem*: envia o arquivo ao servidor; só grava o **nome** do arquivo em `foto`, como o sistema antigo; pasta em `FUNC_IMG_DIR`, padrão `server/imagens`), *Mostrar/Esconder Inativos*. Exclusão bloqueada se o funcionário está em roteiro.
- **Clientes** (`u_clientes`): cliente no alto + abas *Lista de Clientes*, *Unidades* (etiquetas 62×45 mm, listagem) e *Produtos* (com a montagem automática da descrição da expedição ao marcar as opções, como `cbCortadoClick`). *Conectar unidades* / *Esconder unidades inativas* funcionam como no Delphi. Exclusão bloqueada se há unidades, produtos, comandas ou NFe.
- **Produtos** (`u_produtos`): lista, referências da produção e clientes; formulário completo (NCM, ingredientes, validade, tributação), *Tabela de preços* e *Exportar* (CSV).
- Código do produto novo = `<id do cliente>.<próximo número>` (`/cadastros/produtos/proximo-codigo`). Código duplicado, peso/IPI/ICMS nulos e "Cada" ≤ 0 são recusados.
- Impressões (navegador): tabela de preços, listagem de unidades, etiquetas do nutricionista / Boas Festas (logo extraída do DFM em `client/public`).

### Impressão local
Todas as impressões abrem o diálogo de impressão do navegador do PC onde o usuário está, então usam as impressoras **desse** PC. Para imprimir sem diálogo, abra o Chrome com `--kiosk-printing`. Para impressoras térmicas/etiquetas em modo bruto (ESC/POS, ZPL) é preciso um pequeno agente local em cada estação (ver conversa).

## Fase 9 – Login (u_acesso)

- Tela igual à do Delphi (abas Login/Servidor, Acessar/Sair, histórico de acesso) sobre o fundo de pães do `u_main`. Menu **Usuário**: *Login* (troca de usuário) e *Alterar senha*; *Fechar* encerra a sessão.
- `POST /api/auth/login` confere `tb_usuarios.usuario` e `senha`. A senha é comparada como o `PASSWORD()` do MySQL (`*` + SHA1(SHA1(senha))), calculado no Node, então funciona também em MySQL 8 e MariaDB. **Requisito:** a coluna `senha` guarda esse formato (como o Delphi usava).
- Sessão em cookie `HttpOnly` assinado (12 h), sem tabela nova. Defina `SESSION_SECRET` no `server/.env` (frase longa) para as sessões sobreviverem a reinícios.
- Toda rota `/api` exige sessão (exceto login e `/api/health`). O `x-user-id` deixou de valer; o usuário da sessão é quem aparece nos logs de diária/fixa.
- 5 erros seguidos (mesmo IP + usuário) bloqueiam por 60 s.
- Não convertido: a aba *Servidor* é só leitura (a conexão com o banco fica no `.env`, a senha do banco não passa pelo navegador) e o botão *Correções* (que executava `downloads\correcoes.sql` no banco) foi omitido de propósito.
- *Alterar senha*: `u_altera_senha` não foi enviado; regra mínima (senha atual + nova + confirmação).

## Fase 10 – Pesquisa, menu e toastr

- **Pesquisa ao digitar** (sem acento, várias palavras): Clientes (clientes, unidades e produtos), Funcionários, Produtos (servidor, até 5000) e a aba Clientes dele, Tributos (produtos e tributos), unidades da Diária, do Faturamento e do Controle de comandas.
- **Menu**: ícones, um menu aberto por vez (passar o mouse troca de menu), Esc/clique fora fecha, ponto verde nas telas abertas, itens futuros esmaecidos "em breve", nome do usuário na barra.
- **Mensagens e perguntas** usam **toastr** (`components/toast.jsx`): `mensagem(tipo, texto)`, `<Toast aviso>` e `<Confirma>` / `<Pergunta>` (ficam na tela até responder; Esc cancela). Com uma janela modal aberta, o toast aparece dentro dela.

## Ainda não convertido (próximas fases)

- Relatórios ReportBuilder: conferência, alterações, lista de entregas/itinerários, pasta, reclamações, etiquetas (adesiva, validade) e o designer de layout.
- "Imprimir na expedição" (escreve direto em `\\producao\producao` com códigos de impressora): precisa de um serviço de impressão no servidor.
- Utilitários de manutenção (`LMDButton1`, `LMDButton4`, `LMDButton6`, `LMDButton7`: ajuste em lote de motorista/descrição).
- Telas auxiliares que não foram enviadas: `u_localiza_produto` (substituída por uma busca simples), `u_diaria_cobranca`, `u_recados`, `u_monitor`.
- Login: hoje o usuário vem do header `x-user-id` (ponto marcado com `TODO(auth)`).

## Premissas a confirmar

O esquema do banco foi deduzido dos SQLs do `.dfm`/`.pas`. **Nada foi testado contra um MySQL real.** Confira nomes de colunas e se `tb_diaria`/`tb_fixa` têm outras colunas obrigatórias.

## Avaliação do código Delphi

### Bugs encontrados (o que o sistema antigo fazia de errado)

| Onde | Problema | Na versão nova |
|---|---|---|
| `btnAjustaPrecoClick` | O SELECT traz `preco_preco_cada` e o código lê `produto_preco` (que não existe no resultado): o botão falha. | `UPDATE … JOIN tb_produtos` único |
| `btnAtivaClick` (desativar) | `length(trim(comandas)=0)` com parêntese errado: a condição "sem comanda" não funciona e pode apagar item já cobrado. | `comandas is null or trim(comandas) = ''` |
| `Gerarparaodiaseguinte1Click` | `insert into tb_fixa 'id_cliente=…'` sem `SET` e com `)` sobrando: SQL inválido. | `INSERT … SELECT` |
| `Ajustartodososdias1Click` | `insert into tb_diaria_log` sem `SET`, e grava o id da *diária* num log da *fixa*. | log da fixa correto |
| `tbprdAfterDelete` | `'data,hora=…'` e tabela `prg_diaria_log` (a tabela é `tb_diaria_log`): SQL inválido. | log antes do delete |
| `AtualizaStatus` | Qualquer gravação sobrescreve o status 3 (Cancelada), que é manual. | status 3 preservado (decisão comentada no código) |
| Consultas `tbprd`/`tblst` | `DATE_FORMAT(producao_data,'%X')` usa ano da semana: errado perto de 31/12. | `%Y` |
| Preço total | Divisão por `divisor_basico` zerado. | divisor 0 vira 1 |
| `select max(id)` após insert | Pode pegar o id de outro usuário. | `insertId` |
| `edtHoraf`/`dsprfDataChange` | Limites de turno/carga diferem entre diária (`<=`) e fixa (`<`). | uma função só (`turnoPorHora`, `cargaPorHora`) |
| `dsprfDataChange` | `hora := hora + 1` soma 1 *dia* a um campo de hora (efeito nulo/estranho). | não replicado |

### Estrutura

- **Injeção de SQL em todo lugar**: tudo é concatenação de texto. Na API, tudo é parametrizado e o filtro "Apresentação" usa lista fechada.
- **Regra de negócio dentro de eventos de tela** (`OnDataChange`, `BeforePost`): impossível testar. Agora ficam em `rules.js` e `services/`, com testes.
- **Sem transação**: um erro no meio deixava diária, log e status inconsistentes. Agora cada operação é uma transação.
- **Estado global** (`f_main.tbusr`, `acao`): substituído por `req.userId` e por rotas sem estado.
- **Código morto** (blocos `{ }` e `//` enormes) não foi migrado.
- **Booleanos como texto** `'True'/'False'`: mantidos no banco por compatibilidade, convertidos em `rules.js`.

## Fase 4 – Faturamento (u_faturamento)

Tela `client/src/screens/Faturamento.jsx`, rotas `server/src/routes/faturamento.js`, regras de cliente em `client/src/lib/faturamento.js`, impressão em `lib/print.js` (`comandaTexto`, `demonstrativoTexto`).

Reproduzido: abas Edição/Parâmetros, dois calendários (Conectar período), grade de unidades, "Informações do cliente" (tipo de faturamento, comanda diária, quitar automaticamente), filtros Produtos/Programação/Status, Atualizar, Saída, Gerar comanda, Demonstrativo, Auditoria (baixa), caixa de valor (somente SANCHES/EDUARDO), legenda e cores de linha, rodapé com somas, painel da comanda (Imprimir, Excluir, detalhes, mercadorias).

Diferenças deliberadas em relação ao Delphi:
- Radios filtram imediatamente (Delphi só filtrava no Atualizar).
- Campos qtde cobrada/pendente/quitada são somente leitura (a baixa os sobrescreve).
- Comanda exige itens de uma única unidade; comanda sem detalhe cobrável sofre rollback.
- Exclusão de comanda bloqueada se já faturada (NF ou fechamento).
- "Gerar NFe" (porta de `geraFatura` de u_nfe_fatura, `server/src/services/geraFatura.js`): cria tb_nfe PENDENTE + tb_nfe_detalhes + tb_nfe_itens (agrupados por descrição+preço, impostos por tb_tributos), tb_receita (vencimento = saída + dias_vencto do cliente) e marca a comanda FATURADO, tudo em uma transação. Usa a data de *Saída* da tela. CFOP 5102 (SP) / 6102. Correções de bugs legados: SQL por concatenação → parâmetros; `id_pedido` (variável não inicializada) → 0; parser de alíquota que apagava ".0" ("10.05"→105); colunas duplicadas no UPDATE (volume_especie); bloqueia nova NF para comanda que já tem NF. Mantido: hora de saída = agora + 3h; peso líquido = valor/10 e bruto = valor/10 + valor/100; texto_corpo sem truncar (o comentário do Delphi falava em 148 caracteres, mas não havia código). Código do município (IBGE, 7 dígitos) vem de tabela embutida (`server/src/data/municipios-ibge.json`, 5.571 municípios) porque `nf_municipio_ibge` não existe no banco novo; cidade não encontrada recusa a NF com mensagem clara (o Delphi gravava "0"). A tela de notas (u_nfe_faturamento / u_faturamento_nfe) e a transmissão (EDS Monitor Plus/ACBr) ainda não foram migradas;
- Não testado contra MySQL real: colunas tb_comandas* inferidas — rode `npm run check-db`.

- Edição direta na grade: duplo clique numa célula (Fixa, Extra, Produto, Descrição, Preço, Cobrar como: Descrição/Qtde/Preço) edita no lugar; Enter grava, Tab grava e vai para a próxima, Esc cancela. Duplo clique nas demais células segue abrindo a aba Edição (como no Delphi). Menu Faturamento: Faturamento, Controle de comandas, NFe, Tributos, Quitação (só Faturamento implementado).


## Fase 5 – NFe (u_nfe_faturamento) com a API de NF-e

Tela `client/src/screens/NFe.jsx` ("Nota Fiscal - Eletrônica"), rotas `server/src/routes/nfe.js`, cliente da API `services/nfeApi.js`, montagem do JSON `services/nfeJson.js` (substitui o `ModeloIniNFe`/INI do ACBrMonitor). Menu Faturamento → NFe.

**Como emite.** O servidor Node monta o JSON da nota a partir de `tb_nfe` + `tb_nfe_itens` + `tb_nfe_config` (emitente) e faz `POST /api/empresas/{id}/nfe` na API (ver COMECE_AQUI.md / EMISSAO_NFE.md). A API assina com o A1 e transmite. Configure em `server/.env`: `NFE_API_URL`, `NFE_API_TOKEN` (obrigatório), e opcionalmente `NFE_EMPRESA_ID`, `NFE_XML_DIR` (veja `.env.example`; o `.env` real não vai no zip).

| Botão (Delphi) | Agora |
|---|---|
| Autorizar | valida (as mesmas regras do Delphi + exigências da API), usa `nfe_numero + 1` de `tb_nfe_config`, confere o número em `/nfe/por-numero`, envia, grava chave/protocolo/XML/PDF, status AUTORIZADA e incrementa o contador. Rejeição (422) mantém PENDENTE e mostra cStat/motivo. Lote: uma falha interrompe. Uma autorização por vez (fila). |
| Danfe | abre o PDF gravado em disco ou o da API (`/api/nfe/{id}/danfe`). |
| Cancelar | `POST /api/nfe/{docId}/cancelar` (justificativa 15–255); marca CANCELADA, devolve comandas a PROCESSADO e apaga `tb_receita`, registra evento. |
| Carta de Correção | `POST /api/nfe/{docId}/carta-correcao` (15–1000); registra evento e `nfe_carta_correcao_seq`. A sequência (1..20) é da API. |
| Inutilizar | `POST /api/empresas/{id}/inutilizacoes`; cria linhas INUTILIZADA (uma por número, até 50) com evento. |
| Duplicar | copia nota e itens como PENDENTE, entrada, sem chave/protocolo/XML (o Delphi copiava também chave/protocolo). |
| Criar / Apagar NF | igual ao Delphi (Apagar só PENDENTE). |
| Status Rec.Federal | `POST /api/status/empresa/{id}/consultar`. |
| Enviar Email, Devolução, Enviar à Contabilidade, Devolver ao estoque, Pré Danfe, Procura XML, Danfe Simples | ficam na barra (mesma ordem/posição do Delphi) e avisam "ainda não migrado". |

O id do documento na API (necessário para cancelar/carta/baixar) é obtido por `por-numero` (não foi criada coluna nova). Ambiente (`configuracao.ambiente`) vem de "Condição de emissão" (1 produção / 2 homologação) em Configurações. **Teste primeiro em homologação.** Notas autorizadas pelo ACBrMonitor antes da migração não existem na API: cancelar/baixar essas continua no sistema antigo.

Mapeamentos assumidos (confirme em homologação): CRT por texto (SIMPLES NACIONAL→1, SIMPLES EXCESSO RECEITA→2, REGIME NORMAL→3); CST do ICMS do item (`cfop_cst_icms`/`situacao_tributaria`) ou CSOSN (`tb_nfe.csosn`/`tb_nfe_config.csosn`) no Simples; CST PIS/COFINS do item ou de `tb_nfe_config.cst_pis_cofins`; `indicadorPresenca` 1; `consumidorFinal` false; pagamento único com o total; duplicatas (`tb_receita`) não vão no JSON (a API não tem grupo de cobrança). Código IBGE do município: tabela embutida. Não migrado: e-mail da NFe, devolução, Enviar à Contabilidade, Devolver ao estoque, Pré Danfe, Procura XML, Danfe Simples.

**Fidelidade da tela (revisão).** Reconstruída a partir do DFM, com as mesmas posições: filtro (FILTRAR, Emissão/Autorização/Saída, Período + botão do calendário que alterna hoje ↔ mês, status, Destinatário, NFE de/Á, Referência) e painel de log com "Ok"; painel esquerdo (navegador, placa/UF, saída/hora, Impressão direta e Confirma Email marcados, Duplicata editável — Documento/Vencto/Valor —, barra de progresso, Ativar IBSCBS); grade com as 12 colunas visíveis, cores por status (e variante selecionada) e rodapé (contagem e soma); itens com as 10 colunas e rodapé, e painel de detalhe com abas Produto/ICMS/IPI/PIS-COFINS/IBSCBS e navegador (＋ − ✔ ✖ ⟳); abas Dados do corpo (grade vertical completa, com os botões Destinatário/Salvar/Cancelar), NFe Referência (`tb_nfe_referencia`, com Novo/Salvar/Cancelar) e Eventos; aba Comanda (comandas por `id_nota_fiscal` + itens da comanda).
- Gravar item = `tbnfiBeforePost` + `CalculaProduto`: tributos recalculados de `tb_tributos` (`id_tributo`), `preco_total = preco*qtde`, e `valor_produtos`/`nf_valor_total` da nota = soma dos itens. Incluir item pelo código do produto (preenche descrição/NCM/UN/preço/tributo); excluir item recalcula a nota.
- Aba IBSCBS lê/grava **`tb_tributos`** (cst, cClassTrib, pIBS, pCBS, red_aliq, cBenef), como o DFM (`qryTrib`). Na autorização esses valores vão no JSON quando "Ativar IBSCBS" está marcado. Alterar `tb_tributos` vale para todos os itens que usam aquele tributo (igual ao legado).
- Botão Destinatário: copia endereço/entrega/frete/volume do último `tb_nfe` cuja razão social contém o texto (igual `btnDestinatarioClick`).
- Correção de bug do legado: na aba PIS/COFINS o campo à direita de COFINS estava ligado a `cst_ipi`; agora mostra `cofins_valor`.
- Filtro Destinatário lista `tb_clientes` ativos (`GET /api/nfe/clientes`).

- **Habilitar a API para emitir (aba Certificado).** Configurações → Certificado mostra o estado (`GET /api/nfe/certificado`: token, `/health`, empresa por CNPJ, `temCertificadoAtivo`) e envia o A1 (`POST /api/nfe/certificado` → `POST /api/empresas/onboarding` da API, multipart com cnpj, razaoSocial, uf, regimeTributario, ambientePadrao, senha e o .pfx). Usa CNPJ/razão/UF/CRT/ambiente de `tb_nfe_config` (grave as configurações antes). É transacional na API (senha errada, CNPJ divergente ou vencido não cria nada) e upsert por CNPJ (reenviar atualiza). A senha e o .pfx não são gravados no sistema. Sequência: 1) `.env` com NFE_API_URL e NFE_API_TOKEN; 2) preencher Dados fiscais/Endereço; 3) enviar o A1; 4) status "Pronto para emitir"; 5) testar em homologação.
- **Certificado A3 (docs/INTEGRACAO_A3.md), na mesma aba.** Cadastrar A3 envia só o `.cer` público + descrição + nome do agente (`POST /api/certificados/empresa/{id}/a3`; se a empresa não existir na API ela é cadastrada por JSON antes). O `tokenAgente` é mostrado **uma única vez** numa janela e **não é gravado** (nem PIN). O sistema guarda localmente apenas o `certificadoId` em `server/nfe-a3.json` (`NFE_A3_FILE` muda o caminho; fora do zip). Indicador online/offline do agente (`GET /api/certificados/{id}/agente`, atualiza a cada 15 s), botão Revogar agente (`DELETE .../agente/{agenteId}`) e vínculo manual pelo id do certificado (para quem cadastrou pelo painel). Ao autorizar, se o agente estiver offline a nota nem é enviada (continua PENDENTE, número não consumido, mensagem "tentar de novo"); o 503 `AgenteCertificadoException` da API recebe o mesmo tratamento. Os nomes dos campos da resposta (`certificadoId`/`id`, `agenteId`, `online`, `tokenAgente`) foram lidos de forma tolerante porque o guia não traz exemplos de resposta — confirme no primeiro cadastro real.
- Certificado A3: a emissão não muda (mesmo JSON). Se o agente da máquina do token estiver offline a API responde 503 `AgenteCertificadoException`; o sistema trata como falha temporária (nota continua PENDENTE, número não consumido, mensagem "tentar de novo"). Cadastro do A3, pareamento e revogação do agente continuam sendo feitos pelo painel/API (não há tela no sistema).


## Produção (Cloudflare Tunnel → 192.168.15.8)

- `paes.x-star.com.br` → `http://192.168.15.8:5072` (front: `client/serve.mjs` serve `client/dist` e encaminha `/api` para a API) e `paes-api.x-star.com.br` → `http://192.168.15.8:5071` (API). O front usa `/api` relativo: com o proxy do `serve.mjs`, o navegador só fala com `paes.x-star.com.br` (sem CORS). O hostname `paes-api` fica opcional — remova-o do túnel se não for usar a API diretamente.
- Unidades systemd em `deploy/` (`paes-api.service`, `paes-app.service`).
- O sistema tem login próprio (Fase 9; defina `SESSION_SECRET`). Mesmo assim, antes de expor na internet, considere proteger `paes.x-star.com.br` (e `paes-api`, se mantido) com Cloudflare Access (Zero Trust → Access → Applications). Sem isso qualquer pessoa com a URL altera o banco e emite NFe.


## Fase 11 – Impressão direta, por impressora e térmica

- `agente-impressao/` (Node, sem dependências) roda em cada estação em `127.0.0.1:9101`; ver `agente-impressao/README.md` (instalação com `instalar-windows.bat`).
- No sistema: **Ferramentas > Configurar impressoras** liga cada documento (etiqueta do ítem, de validade, de nutricionista, de mercadorias, cupom da expedição) a um destino do agente, por computador (guardado no navegador). Sem destino, ou com o agente fora do ar, imprime pelo navegador (com aviso).
- Etiquetas: o layout HTML/CSS já existente (62×45 mm) é desenhado em imagem (`lib/impressora.js`) e enviado como PNG (driver do Windows, inclusive Brother) ou convertido em 1-bit para ESC/POS (`GS v 0`), ZPL (`^GFA`) ou TSPL (`BITMAP`) — `lib/rasterizar.js`, com testes. O cupom da expedição sai em texto nativo ESC/POS.
- **Não testado em hardware**: parte Windows (PowerShell/winspool), serial, polaridade TSPL (opção "inverter bits"), posições em impressora real. Faça o *Teste* em cada destino.
- Após atualizar: `cd client && npm install` (toastr/jquery) e `npm run build`.
- **Instalação pelo próprio sistema:** Ferramentas > Instalar agente de impressão baixa `instalar-agente-impressao.bat` (servido por `GET /api/agente/instalador.bat`; o pacote vem de `GET /api/agente/pacote`, público e sem segredos, de `agente-impressao/`). O .bat (leva o agente embutido, sem baixar nada do sistema; força TLS 1.2 para o Node) se eleva a administrador, instala Node.js (winget, ou MSI de nodejs.org), grava o agente em `C:\PaesAgenteImpressao`, adiciona o endereço do sistema às origens, cria a tarefa agendada (logon, oculta) e abre a página de cadastro. `remover.bat` desfaz. **Não testado em Windows real.** `AGENTE_DIR` altera a pasta do agente no servidor.

## Fase 12 – JSON da NFe alinhado e ambiente visível

- `montaJsonNfe` agora envia também `configuracao.orientacaoDanfe: "retrato"`, `dataEmissao` (Brasília, ISO com -03:00), `tipoEmissao: 1`, `finalidade: 1`, `emitente.codigoPais/nomePais` (1058/BRASIL), `gtin: "SEM GTIN"` quando o EAN não é válido (8/12/13/14 dígitos), `aliquotaIcms: 0` no Simples e `destinatario.email` (se houver `cliente_email`). `consumidorFinal` vem `true`, como no JSON da outra aplicação; defina `NFE_CONSUMIDOR_FINAL=false` no `server/.env` para revenda/B2B. **Confirme com a contabilidade qual vale para os clientes.**
- **Ambiente (Homologação/Produção):** Faturamento > NFe > Configurações > NF-e tem dois cartões de escolha. Passar para Produção exige digitar `PRODUCAO` (também validado no servidor). O ambiente aparece sempre no menu (selo âmbar HOMOLOGAÇÃO ou vermelho pulsante PRODUÇÃO, que também pinta a barra de título) e **Autorizar** em produção pede confirmação.

## Fase 13 – Desempenho da tela de NFe

- **Causa do travamento** ("a página não responde / deseja sair?"): a lista devolvia `select n.*` de até 4000 notas (todas as colunas de `tb_nfe`) e o React redesenhava todas as linhas a cada tecla/clique.
- **Correção:** `GET /api/nfe` devolve só as colunas da grade e as **1500 notas mais recentes** do filtro (aviso na tela se o limite for atingido: refine o período); a nota completa é buscada ao selecionar (`GET /api/nfe/:id`, com espera de 150 ms e descarte de respostas atrasadas); as linhas da grade são memoizadas. No teste com 1500 notas: clique ≈ 0,2 s e filtrar ≈ 0,1 s.
- **Opcional (banco):** se o filtro por período/status ainda estiver lento no MySQL real, crie índices (uma vez; ignore o erro se já existirem):
  `create index idx_nfe_emissao on tb_nfe (data_emissao, status_e);` · `create index idx_nfe_saida on tb_nfe (data_saida, status_e);` · `create index idx_nfe_numero on tb_nfe (nfe_numero);`

## Fase 14 – Tributos com rolagem virtual

- A grade de produtos/tributos desenha só as linhas visíveis (~30), então abre, rola, marca e aplica rápido mesmo com milhares de produtos (teste: 20.000 produtos, cada ação ≈ 0,1 s). Linhas têm altura fixa (texto longo é cortado com "…"). Sem dependências novas.

## Fase 15 – Cadastros remodelados (Clientes, Produtos, Funcionários)

- Formulários em cartões por seção (grade de 12 colunas, sem posições absolutas), interruptores no lugar das caixas, navegador (⏮ ◀ ▶ ⏭ ＋ － ✎ ✔ ✖ ⟳) em grupo arredondado e grades com cabeçalho fixo e rolagem virtual (`components/GradeCad.jsx`, `components/janela.js`).
- Nenhum campo de edição foi removido (exceto o caminho da imagem do funcionário, só informativo). As **grades** mostram só as colunas úteis (clientes 11, unidades 11, produtos 7 em vez de 30+); a lógica de gravação, código automático, descrição de expedição por opção, etiquetas e tabela de preços não mudou.
- Clientes: "Dados do cliente" abre na lista e recolhe sozinho nas abas Unidades/Produtos para dar espaço (clique para reabrir). "Conectar unidades"/"Esconder inativas" ficaram na aba Unidades.

## Fase 16 — Tela de NFe redesenhada
- Barra de 16 botões → 5 ações principais (Criar, Autorizar, Danfe, Duplicar, Cancelar) + menu **Mais ações** (Carta de Correção, Inutilizar, Status Receita Federal, envios, Pré Danfe/Danfe Simples/Procura XML, devoluções, Emitente/ambiente/certificado, Envio/Resposta).
- Filtro em fluxo (segmentado/chips), log recolhível (botão **Log** com contador), lateral em cartões (Transporte e saída, Duplicata, Opções, progresso).
- Cabeçalho mostra o ambiente (Homologação/Produção) e a situação da nota em foco. Todas as funções e a confirmação de produção foram mantidas.

## Fase 17 — Programação diária redesenhada
Cabeçalho com data/relógio/resumo por status e menu ⚡ Ações do dia; lateral com calendário, apresentação (chips) e lista de clientes com marcador de status; cabeçalho da empresa com status em botões segmentados e itinerário; abas em pílulas. Funções e abas (diária, fixa, reclamações, configurações) inalteradas.

## Fase 18 — Itinerário e Cargas
**Itinerário** (`u_etinerario`): horários de roteiros por motorista (incluir/alterar/excluir; exclusão bloqueada se houver empresas ou programações), empresas dentro do roteiro (ordem de entrega com Subir/Descer, tirar do roteiro) e empresas fora (colocar no roteiro; opção de incluir as que já estão em outros). Imprime o relatório "Itinerário de entregas" (uma página por motorista). API: `/api/itinerario/*`.
**Cargas** (`u_cargas`): *Carga diária* (filtros Tipo/Embalagem/Programação/Carga/Extra/Região/Expedição/Itens, cores especial/cancelado/separado, seleção múltipla, embalagem em lote, combos Embalagem/Itinerário do item, etiquetas adesivas com log `origem=CARGA`, Enter imprime, "Separar" pelo nº da etiqueta) e *Carga fixa* (dia da semana + chips de filtro, embalagem/itinerário). API: `/api/cargas/*`; filtros montados com parâmetros em `services/cargas.js` (testados).
Correções em relação ao Delphi: filtro "Carga" (1ª/2ª/3ª) agora funciona na diária; `p.extra_cortado` (alias inexistente) na carga fixa; JOIN com `tb_fixa` que duplicava linhas removido; `<>` com NULL tratado; motorista da fixa usa o roteiro do próprio item (com a distribuição como reserva).
Pontos a validar no banco real: colunas de `tb_roteiro` (só `horario`, `descricao`, `id_funcionario` são gravadas) e `tb_roteiro_distribuicao` (grava `id_cliente`, `id_unidade`, `roteiro_ordem` e `cliente_unidade` = "nome id_cliente/codigo").

## Fase 19 — Eventos fiscais da NF-e modernizados (conforme EMISSAO_NFE.md)

Menu **Mais ações** da NFe agora abre o painel `components/NfeFiscal.jsx` (abas: Cancelar, Carta de correção, Devolução, Inutilizar, Consultas, Numeração, Arquivos).

- **Cancelar**: justificativa 15–255 com contador, confirmação extra em produção, idempotente (API).
- **Carta de correção**: texto 15–1000 pré-preenchido com a carta anterior (a SEFAZ mantém só a última), sequência automática n/20, histórico.
- **Devolução** (`POST /api/nfe/:id/devolucao`): nota de entrada PENDENTE (CFOP 1202, CSOSN 900, pagto 90, CST IPI 03/PIS/COFINS 98) com a chave original em NFe Referência; a original vira DEVOLVIDO. Em transação; bloqueia dupla devolução (bug do Delphi, que copiava chave/protocolo e permitia repetir).
- **Devolver ao estoque** (`POST /api/nfe/:id/devolve-estoque`): só administrador (substitui a senha fixa `lev2020` do Delphi).
- **Inutilizar** + histórico (`GET /api/nfe/inutilizacoes`).
- **Consultas**: status do serviço, situação por número (`por-numero`) e protocolo por chave (`/nfe/consultar`).
- **Reenviar** (`POST /api/nfe/:id/reenviar`): reenvio idempotente do mesmo XML para nota PENDENTE com erro de transmissão; aplica a autorização localmente (mesma rotina da emissão, sem incrementar o contador).
- **Numeração** (`GET/PUT /api/nfe/series`): lista as séries da API, compara com o número local e inicializa o próximo número.
- **Arquivos**: DANFE, XML, PDF/XML do cancelamento, DANFE cancelada, XML de cada CC-e e retorno bruto da SEFAZ (`GET /api/nfe/:id/arquivo/:nome`).

Ainda não migrados (menu mostra "em breve"): Enviar e-mail, Enviar à Contabilidade, Pré Danfe, Danfe Simples, Procura XML.

## Fase 20 — Mercadorias rápida, etiquetas fiéis ao Delphi, impressoras editáveis

- **Mercadorias**: a grade usa linhas memoizadas e rolagem virtual (testado com 4.000 itens: cada clique responde em um quadro) e o log de etiquetas do item vem do cache na hora, com a consulta ao servidor em segundo plano (200 ms depois de parar de navegar).
- **Etiqueta de mercadorias** (`etiquetaMercadoria` em `lib/print.js`): posições e fontes do `ppAdesivas` de `u_mercadorias.dfm` (nome 24pt negrito em uma linha cortada no limite, traço, "dia - dd / mm / aaaa", hora e quantidade 16pt, descrição 12pt em até 2 linhas, "FAVOR CONFERIR A MERCADORIA" 8pt). O nome antes quebrava em duas linhas e perdia a 2ª.
- **Espaço entre etiquetas**: o envio ao agente era um trabalho de impressão por etiqueta (cada um avançava/cortava papel). Agora é um trabalho só: imagem empilhada (driver do Windows, lotes de até 580 mm), bytes concatenados (ZPL/TSPL/ESC-POS, corte só no fim). Se ainda sobrar espaço, reduza a **Altura (mm)** do destino na página do agente (o Delphi usava 45 mm).
- **Agente — editar**: botão **Editar** em cada destino (nome fixo, para não desligar o mapeamento dos documentos).
- **Agente — não perder impressoras**: (1) o config lido com BOM (gravado pelo instalador no PowerShell 5) era tratado como vazio e o próximo salvar apagava tudo — agora o BOM é aceito e o instalador grava sem BOM; (2) arquivo ilegível usa o `config.json.bak` e é guardado como `.corrompido-…`; (3) todo salvar faz backup `.bak`; (4) destino que não passa na validação fica guardado e visível ("Corrigir/Excluir") em vez de ser descartado.

### Brother QL-800 (etiqueta adesiva 62 mm)

A QL-800 não fala ZPL/ESC-POS: use o destino **Impressora do Windows + Imagem pelo driver** (na página do agente, escolha o *Modelo pronto* "Brother QL-800": 300 dpi, 62 × 45 mm). O sistema manda **um trabalho com uma página por etiqueta**, e o driver corta a cada página. No driver da Brother (Preferências de impressão): papel **62 mm contínuo** (DK-22205) ou o tamanho 62 × 45 mm, **Corte automático: a cada 1 etiqueta**, **Margem de avanço: pequena (ex.: 1 mm)**, qualidade **Dar prioridade à velocidade** desligada. Se sobrar espaço entre as etiquetas, o ajuste é a margem de avanço do driver e a *Altura (mm)* do destino.

## Fase 21 — Mercadorias imediata e agente que avisa quando não grava

- **Cache da tela** (`lib/mercCache.js`): Mercadorias abre mostrando na hora os dados da data já conhecidos (memória + sessionStorage) e confere com o servidor em segundo plano ("atualizando…"), sem piscar nem perder a seleção. Ao entrar no sistema já busca hoje, ontem e amanhã; trocar de dia vizinho é instantâneo. Depois de converter/imprimir etiquetas, recarrega direto do servidor.
- **Servidor**: conexões do MySQL com keep-alive (sem reconectar depois de ociosas), proxy do front reaproveitando conexão com a API, consulta sem ORDER BY desnecessário e com cabeçalho `Server-Timing: db;dur=…` (aba Rede do navegador) e aviso no log se passar de 1,5 s.
- **Diagnóstico do banco**: `cd server && npm run indices` mede a consulta, mostra o EXPLAIN e aponta índices que faltam (`tb_diaria(data)`, `tb_etiquetas_log(id_diaria)`); `npm run indices -- --aplicar` cria só os que faltam. É a causa mais provável de demora quando a tabela tem muitos anos de dados.
- **Agente**: ao salvar um destino, o resultado aparece colado nos botões ("✔ Salvo." / "NÃO SALVO: motivo") — antes o erro ia para o topo da página, fora da vista. Mensagem do "Imagem pelo driver" em destino de rede explica o que escolher (Brother QL-800 = Impressora do Windows).

## Fase 22 — Passo da etiqueta e Mercadorias com cache no servidor

- **Etiqueta de mercadorias mais "abaixo" a cada etiqueta**: a página era de 45 mm, mas o original (banda do `ppAdesivas`) tem **41,01 mm**; com 45 mm o passo ficava ~10% maior e o conteúdo ia descendo a cada etiqueta em relação ao original. Agora o documento usa 41 mm (`DOCS['etiqueta-mercadorias'].mm`). Em **Ferramentas > Configurar impressoras** cada etiqueta ganhou o campo **Altura mm** (por estação): diminua se ainda descer, aumente se cortar. Vale: ajuste do documento > padrão do documento > altura do destino.
- **Mercadorias**: cache no servidor (`services/mercCache.js`): fresco 8 s, velho até 2 min com atualização por trás, consultas simultâneas dividem uma só, gravações pela API esvaziam, e hoje/ontem/amanhã são reaquecidos a cada minuto. Ao subir, a API verifica com EXPLAIN se `tb_diaria` é varrida inteira e, só nesse caso, cria o índice `idx_diaria_data` (desligue com `AUTO_INDICES=0`). A tela mostra "N itens em X ms" ao lado de "Opções" (passe o mouse: tempo do banco e se veio do cache).

## Fase 23 — Formulários modernizados

- **Programação diária e fixa (inclusão/alteração):** cartão único com o **horário em destaque** (campo grande, foco inicial automático, sugestões de horários do dia em chips), campos agrupados, "pílulas" para opções e Enter como Tab. Componentes em `client/src/components/ItemForm.jsx`.
- **Edição de item de mercadoria (Conversão):** cartão "Mercadoria vendida" (somente leitura nos valores), seta "cobrar como", cartão "Produto cobrado" com foco inicial no código, selo com a diferença de valor (a mais / a menos / igual), observações, "Valor já cobrado" e Salvar/Cancelar. Regras e gravação inalteradas.

## Fase 24 — Editor de impressão, Faturamento e pesquisas

- **Editor de impressão (etiquetas):** em *Ferramentas › Configurar impressoras* (botão **📐 Editor** em cada etiqueta) e em *Venda de mercadorias* (**Ajustar etiqueta**). Pré-visualização em escala com quadriculado de 5 mm; deslocamento da página (→ / ↓), **altura da página (passo entre etiquetas)** e, para cada elemento, deslocamento X/Y em mm (passo 0,1; Shift = 0,5) e tamanho da fonte. "Imprimir amostra" envia a etiqueta de teste. Os ajustes ficam no navegador da estação (`paes_etq_ajustes`) e são aplicados como CSS por cima do layout padrão (`lib/ajustes.js`), tanto no diálogo do navegador quanto no agente/QL-800. "Restaurar padrão" volta ao original.
- **Faturamento:** Parâmetros em cartões (Período, Unidades, Cliente, filtros em pílulas, Atualizar/Saída/Gerar comanda/Demonstrativo/Auditoria, valor total); botão **Recolher filtros** (e recolhe sozinho com a comanda aberta) para a grade ganhar espaço; cores das linhas em tons suaves com barra lateral; aba **Edição** em cartões (Produto, Cobrar como, quantidades, comandas do item); painel da comanda restilizado.
- **Pesquisas:** campo de pesquisa único em todas as telas (ícone, × para limpar, Esc limpa, contador "N de M"); janela **Localizar produto** com busca ao digitar, destaque das palavras, ↑ ↓ Enter, estado "pesquisando/nenhum encontrado"; diálogos em geral com cantos arredondados e fundo claro.

## Fase 25 — NFe: Dados do corpo
Aba "Dados do corpo da NFE" em cartões por seção (Identificação, Destinatário, Valores/Pagamento, Tributos, Frete, Entrega, NF-e…) com navegação rápida por seção, campos com largura proporcional ao conteúdo, interruptores nos campos sim/não, campos somente leitura tracejados e totais em verde; barra com Destinatário/Salvar/Desfazer e aviso de alterações não salvas. A grade de notas encolhe enquanto a aba está aberta para dar espaço ao formulário. Campos repetidos no legado (IBGE duplicado, complemento de entrega no destinatário) deixaram de aparecer em duplicidade.

Atualização automática: ao gerar NFe/faturar (Faturamento, Comandas) ou qualquer alteração em /faturamento, /nfe, /comandas, a tela Nota Fiscal Eletrônica aberta recarrega a lista (evento `nfe-alterada` em `api.js`), mantendo a nota em foco e sem descartar edição em andamento.

## Fase 26 — NFe: desempenho, eventos, e-mail e ajustes de tela

- **Desempenho (travamento com muitas notas):** a nota em foco carrega com **uma única chamada** `GET /api/nfe/:id/detalhe` (nota, itens, eventos, duplicatas, referências, comandas, tributo, em paralelo), com cache e pré-carga das notas vizinhas; a grade é virtualizada (`useJanela`) e as linhas são `memo`. Índices da NFe são criados automaticamente ao subir a API (`AUTO_INDICES=0` desliga; `npm run indices` manual).
- **Campos repetidos removidos** do corpo da NFe; corrigido "IBGE do município" (estava ligado ao IBGE da UF → agora `cliente_cidade_ibge`).
- **NFe referenciada** passou a ser uma seção do corpo (poucas por nota, uso raro), não uma aba.
- **Eventos:** retornos da API agora são gravados/mostrados com homologado, código de status, protocolo, sequência e arquivo; autorização, rejeição, denegação, erro de transmissão, cancelamento, CC-e, inutilização, devolução de estoque e e-mail geram evento. CC-e usa a sequência real; inutilização guarda protocolo/data.
- **Envio por e-mail (novo):** menu *Mais ações › Enviar e-mail ao cliente / Enviar à Contabilidade*, uma ou várias notas (usa as marcadas). Anexa XML autorizado + DANFE PDF (do disco ou baixados da API). Destinatários: cliente → `cliente_email` + `tb_clientes.email_nfe` + `tb_unidades.email_nfe`, cópia para a contabilidade (se `nfe_envia_danfe_contabilidade`) e `email_cc`, Cco `email_cco`; contabilidade → `nfe_email_contabilidade`. SMTP em *Emitente e configurações › Envio de email* (porta 465 = SSL; senão STARTTLS se oferecido; Reply-To = `email_confirmacao`). Uma nota: edita Para/Cc/Cco/assunto/mensagem; várias: conferência em tabela, ou envio direto se "Confirma e-mail" estiver desmarcado. Só notas AUTORIZADAS. Marca `nfe_email_enviado`. Rotas: `POST /nfe/email/previa`, `POST /nfe/email`, `POST /nfe/config/email-teste`.
- **Tela:** *Dados do corpo* e *Eventos* viraram ícones (📋 🗓) na linha da nota, abrindo modal; botão Cancelar saiu da barra (fica em *Mais ações*); *Procura XML* removido; botão **Marcar todas / Desmarcar**.

## Fase 27 — Login e Mercadorias

- **Atualizar a página (F5):** a sessão é um cookie assinado; sem `SESSION_SECRET` o segredo era aleatório a cada reinício da API, derrubando todas as sessões. Agora, sem a variável, o segredo é gerado uma vez e guardado em `server/.session-secret` (não vai no zip; defina `SESSION_SECRET` no `.env` para fixar). No cliente, ao abrir/atualizar, só vai ao login se o servidor responder "sem sessão"; se a API ainda está subindo (rede/5xx) tenta de novo por ~18 s. Falha de rede no login mostra mensagem clara em vez de "Verifique usuário e senha".
- **Login:** botão 👁 para mostrar/ocultar a senha.
- **Mercadorias modernizada:** cabeçalho com data por extenso, calendário em cartão, resumo (itens, unidades, com etiqueta, selecionados), botões claros (Etiqueta adesiva em destaque), histórico de etiquetas do item em foco, filtro por texto, grade com caixas de seleção, etiqueta como "pílula", hora sem segundos, anotações unidas. Mantém seleção Ctrl/Shift, duplo clique para converter, impressão e editor de etiqueta.

## Fase 28 — NFe enxuta e layout de etiqueta compartilhado

- **NFe:** removida a faixa de abas "NFE / Comanda / Resposta da receita federal" (a resposta da API continua em *Envio/Resposta*). **Comandas** virou botão na barra (abre modal). **Apagar NF** virou ícone 🗑 na linha "Ítens da NFe", visível quando a nota não está autorizada/cancelada (o servidor continua recusando esses casos).
- **Ajuste de etiqueta entre estações (sem mexer no banco):** os ajustes do editor (deslocamentos, fontes, altura) agora são gravados no servidor em `server/etiquetas-layout.json` (`ETQ_LAYOUT_FILE` muda o caminho) via `GET /api/layout-etiquetas` e `PUT /api/layout-etiquetas/:tipo`. Cada estação sincroniza ao entrar, ao abrir o editor e antes de cada impressão; o localStorage vira só cache. Na primeira sincronização, se o servidor está vazio, a estação que já tinha ajustes os publica. A impressora de destino continua por estação (de propósito). Faça backup do arquivo junto com `nfe-a3.json`.

## Fase 29 — NFe: ações na linha
- **Apagar (🗑)** e **Clonar (⧉)** ficam na linha de cada nota (apagar só se não autorizada/cancelada). *Duplicar* virou *Clonar*: a cópia nasce PENDENTE, sem XML, PDF, chave, protocolo, recibo, e-mail/impressão marcados. **Danfe** vem logo após **Autorizar** na barra.

## Fase 30
- NFe: removido o seletor "Ativar IBS/CBS" (a emissão segue o padrão do servidor).
- Funcionários: botão **📷 Tirar foto** (câmera do computador/celular, exige HTTPS ou localhost): captura, pré-visualiza, "Usar esta foto" envia como JPEG (≤ 900 px) pela mesma rota da imagem.

## Fase 31 — Agente acessível pelo Linux e Controle de comandas
- **IP/token do agente agora são gravados pela tela** (antes só existiam em `server/.env` / script PowerShell): *Ferramentas › Configurar impressoras › Servidor → agente* grava IP:porta e token em `server/agente-ponte.json` (token nunca volta à tela; vazio = mantém; `AGENTE_URL/AGENTE_TOKEN` do `.env` seguem como padrão). "Salvar e testar" já conecta ao agente. Rotas `GET/PUT /api/impressao/config`.
- **Página do agente (127.0.0.1:9101) ganhou "Acesso pela rede":** liga/desliga a escuta em 0.0.0.0, mostra o IP da máquina, gera/edita/copia o token e aplica na hora (sem reiniciar). Se o servidor não conectar, rode `liberar-rede.ps1` (firewall).
- **Controle de comandas modernizado** (visual, chips de totais, status em pílula) e **filtros nas colunas da própria grade** de unidades/clientes (Unidade, Cliente, Tipo; Enter escolhe a primeira). Um clique na unidade já lista as comandas; trocar Pendentes/Faturadas/Todas atualiza sozinho.

## Fase 32 — Agente: IP/host e COM gravados em qualquer tipo
- Na página do agente, **IP/host, Porta, COM e Baud sempre aparecem e são gravados**, mesmo para destino "Impressora do Windows" (antes o agente descartava esses campos para o tipo Windows, e ao clicar em *Editar* voltavam em branco). Reinstale/atualize o agente (rodar o instalador de novo mantém as impressoras) e salve o destino uma vez.

## Fase 33
- Página do agente: comando de firewall pronto para copiar (porta 9101, só rede local). Tela "Servidor → agente": valida URL/token antes de salvar e avisa se a porta digitada for 9100 (a do agente é 9101).

## Fase 34 — Eliminar comanda sem travar e telas sincronizadas
- **Travamento ao eliminar comanda:** o DELETE/UPDATE filtrava `tb_comandas_detalhes`, `tb_comandas_mercadorias`, `tb_diaria_comandas`, `tb_diaria(id_comanda)` e `tb_diaria_log(id_diaria)` sem índice (varredura completa de tabelas grandes dentro da transação). A API cria esses índices ao subir (só se faltarem; `AUTO_INDICES=0` desliga) e o log passou a ser um único INSERT. Reinicie a API uma vez e aguarde as mensagens `✚ índice criado` no console.
- **Controle de comandas** mostra "Eliminando comanda x (n de m)…" e **recarrega sozinho** quando uma NFe é apagada/gerada/emitida (as comandas voltam a PENDENTE).
- **Faturamento** recarrega sozinho quando uma comanda é eliminada no Controle de comandas ou a NFe muda.

## Fase 35 — Botões de gravar/cancelar
- Varredura nos navegadores de registro: **Gravar** (verde) e **Cancelar** (vermelho claro) agora têm texto, cor e tamanho de botão — cadastros (Navegador de `cad.jsx`: clientes, funcionários, produtos…), reclamações, e na NFe (Transporte e saída, Duplicata, Item e Tributo). Desabilitados continuam esmaecidos. Navegação e atualizar seguem só com ícone.

## Fase 36 — Comanda e demonstrativo pelo agente de impressão
- Novo documento **"Comanda e demonstrativo (faturamento)"** em *Ferramentas › Configurar impressoras*. Faturamento (Demonstrativo e Imprimir comanda) e Controle de comandas (Imprimir, uma comanda por vez com corte, e a pré-visualização) agora imprimem pelo agente quando há destino escolhido; sem destino, continuam no navegador.
- O destino deve ser **ESC/POS** (térmica de cupom): títulos em negrito/altura dupla, itens em fonte condensada (64 colunas). Se o destino for outro tipo, avisa e abre o navegador.

## Fase 37 — Comanda/demonstrativo direto no agente
- **Qualquer tipo de destino** serve para "Comanda e demonstrativo": ESC/POS imprime texto nativo; os demais (ex.: driver do Windows) recebem o cupom desenhado como UMA imagem contínua (largura do destino, padrão 80 mm).
- Comanda/demonstrativo **não abrem mais a pré-visualização do navegador** quando o agente falha: mostram o erro. O Imprimir do Controle de comandas **pergunta e envia direto** ao agente.
- Corrigido o texto dos avisos que aparecia com `&quot;` (escape duplicado no toast).

## Fase 38 — Impressão de comanda/demonstrativo pelo agente
- Causa do erro "This page contains the following errors": `&nbsp;` não existe em XML e o parser da rasterização falhava. Agora é convertido para `&#160;`.
- `cupomComoImagem` aceita estilos desconhecidos (tratados como normais) e nunca gera altura inválida.

## Fase 39 — Faturamento: imprimir demonstrativo/comanda pergunta antes
- Demonstrativo e comanda (painel) pedem confirmação ("Imprimir ... na impressora?") e então enviam direto ao agente.

## Fase 40 — Calendário bonito em Faturamento, Produção e Mercadorias
- O calendário passa a usar o visual da Diária (laranja, cantos arredondados) em todas as telas.

## Fase 41 — Produção modernizada
- Cabeçalho, cartões, botões de impressão por tipo (Resumo / Entrega por destino), abas em pílulas, horários em selos coloridos e detalhamento em cartão. Lógica inalterada.

## Fase 42 — NFe: emitente e configurações modernizados
- Abas: Empresa (razão/fantasia + endereço + inscrições), Tributação, NF-e (numeração, veículo, ambiente, API), E-mail, Certificado. Barra fixa Gravar/Desfazer com estado.
- Redundâncias removidas: razão/fantasia fora do topo, URL/CNPJ repetidos no status do certificado, texto sobre EDSMonitor, ajuda do A3 recolhível.

## Fase 43 — NFe: itens ocupam toda a área disponível
- A grade de itens e o painel de edição do item crescem até o fim da tela (antes tinham 261 px fixos).

## Fase 44 — Menu Outros
- **Relatório de NFEs** (u_relatorio_nfes): calendários De/Até, lista de clientes com pesquisa, grade ordenável (verde = já confirmada), totais, Imprimir e Gerar planilha Excel (`GET /api/nfs/relatorio/xlsx`).
- **Leitura de NFs confirmadas** (u_nf_confirmadas_gr): envia o arquivo do cliente pelo navegador (planilha 1/2, txt 1/2), mostra a pré-visualização com avisos e só então grava; inclusão manual com sugestão de 12%. Usa a API `/api/nfs/*` já existente (grava sempre id_cliente = 10, como o sistema antigo).

## Fase 45 — Relatório de NFEs: todos os clientes
- Abre em "Todos os clientes" (coluna Cliente); clicar num cliente filtra. O "a receber" usa o desconto de cada cliente. A planilha Excel segue o mesmo filtro.

## Fase 46 — Relatório de NFEs: marcar confirmada na linha
- Ícone ✔/✖ em cada NFe: ✖ pede o valor recebido (sugestão com desconto padrão) e grava em tb_nfs_confirmadas; ✔ remove a confirmação (`DELETE /api/nfs/confirmadas/:nf`).

## Fase 47 — Programação diária: cliente permanece ao trocar a data; pesquisa sem deslocar a tela
- Ao escolher outra data a mesma unidade/cliente continua selecionada (se tiver movimento no dia); antes ia para o primeiro da lista.
- O contador "n de m" da pesquisa agora fica dentro do campo, sem empurrar o layout.

## Fase 48 — Agente: "NÃO SALVO: Failed to fetch"
- "Failed to fetch" = a página não conseguiu falar com o agente (processo parado/reiniciando). Reforços: a re-escuta ao ativar o acesso pela rede tenta de novo se a porta demorar a liberar e nunca derruba o agente; erros não tratados são registrados e o agente continua; a página tenta de novo uma vez e mostra uma mensagem clara.

## Fase 49 — Brother QL: "o rolo não corresponde ao selecionado" (29mm x 90mm)
- O trabalho caía no papel padrão do driver (29x90 mm). Agora, sem papel de tamanho exato, usa o papel contínuo da largura (ex.: "62mm") com o comprimento da etiqueta.
- Diagnóstico: `http://127.0.0.1:9101/api/papeis?impressora=Brother%20QL-800` lista os papéis do driver.

## Fase 50 — Cargas: ordenação pelos títulos
- Carga diária e fixa: clique no título (Hora, Saída, Cliente, Qtde…) ordena; 2º clique inverte; 3º volta à ordem original. A seleção por Shift acompanha a ordem exibida.

## Fase 51 — Diária: excluir lançamento; Brother: falha visível e fila limpa
- Diária: ícone 🗑 em cada linha (e botão F4 Excluir). Item fixo não é eliminado: oferece cancelar o item.
- Agente (Impressora do Windows/PNG): acompanha o trabalho na fila; se a Brother recusar (rolo diferente, sem papel, tampa aberta) ou não concluir, remove o trabalho travado e devolve a mensagem de erro ao sistema; trabalhos antigos travados do próprio agente são limpos antes de imprimir.

## Fase 52 — Etiquetas: falha mostra só o erro
- Cargas, Mercadorias, Clientes (nutricionista) e Diária (etiqueta do item, validade, cupom): com impressora configurada para o documento, se o agente falhar aparece só a mensagem de erro, sem abrir a pré-visualização do navegador. Sem impressora configurada continua usando o navegador.

## Fase 53 — Diária: ícone de excluir mais visível

## Fase 54 — Etiqueta impressa com "error on line 3 at column 13"
- A etiqueta tem `<hr>` (tag sem fechamento) e o parser XML da rasterização rejeitava o `outerHTML`. Agora usa XMLSerializer, que gera XHTML válido para qualquer etiqueta/cupom. Testado com a etiqueta de carga (2 etiquetas, texto com & e <).

## Fase 55 — Emissão: retorno da API de NF-e
- PIS/COFINS: envia baseCalculo/aliquota/valor (Pis e Cofins) para CST 01/02 (PISAliq) e para "outras operações" 49, 50–56, 60–67, 70–75, 98, 99 (PISOutr; sem valores = 0). 04–09 seguem NT; CST 03 dá erro explícito antes de enviar.
- CST do ICMS normalizado ("20.0" → "20", "0" → "00"); CST 20 envia o percentual de redução (campo `percentualReducaoBaseIcms` — alinhar o nome com o ICMS20 da API) e exige pRedBC.
- Devolução (CFOPs x20x etc.): finalidade 4 + `documentosReferenciados: [{ chaveNfe }]` com a chave de "NFe referência"; sem chave a nota não é autorizada.
- Pagamento com meio 90 (sem pagamento) vai com valor 0,00.
- Validação antes de autorizar: base de ICMS maior que o item e ICMS diferente de base × alíquota.

## Fase 56 — XSD: IE sem máscara; dhSaiEnt logo após dhEmi
- inscricaoEstadual (emitente, destinatário, transportadora) só com dígitos ("ISENTO" mantido). `dataSaidaEntrada` agora vem logo após `dataEmissao` no JSON (a ordem do XSD é dhEmi, dhSaiEnt, tpNF); se o gerador da API ordenar por conta própria, o ajuste é do lado dela. O CST "20.0" já era corrigido na fase 55.

## Fase 57 — ICMS20 (CST 20) com percentualReducaoBcIcms
- A API passou a aceitar CST 20: enviamos `percentualReducaoBcIcms` (do cadastro do tributo; sem ele, derivado da base gravada se for menor que o item). Base e valor do ICMS do item são recalculados a partir do percentual, o que corrige itens com base/ICMS copiados de outro item (caso GOMES & ANTUNES, 493.03). Se não houver percentual nem base menor que o item, a nota não é autorizada e a mensagem diz o que preencher.

## Fase 58 — Copiar mensagem de erro; devolução acha a chave sozinha
- Toasts de erro têm botão "📋 Copiar" (ficam 20 s na tela).
- Devolução sem chave referenciada: ao autorizar, o sistema procura a NF-e original pelo número citado no texto ("devolução total da NFe 69848"), grava a referência e segue; só barra se não achar a chave de 44 dígitos.

## Fase 59 — IBS/CBS obrigatório (SEFAZ 1115)
- O grupo ibsCbs agora é sempre enviado (CST de 3 dígitos e cClassTrib de 6: "1" → "000001") a partir do código de tributação do item. Item sem CST/cClassTrib no tributo é barrado antes do envio com mensagem explicando.

## Fase 60 — XML/DANFE da API, logo e orientação
- Consultar nota (por número ou chave) e imprimir/abrir DANFE ou XML agora buscam o arquivo na API de NF-e, guardam em disco e atualizam `nfe_xml_file`/`nfe_pdf_file`; sem API, usa a cópia local.
- Configuração NF-e › aba NF-e: orientação do DANFE (retrato/paisagem, enviada em `configuracao.orientacaoDanfe` e em `danfe.pdf?orientacao=`) e logo da empresa (PNG/JPG ≤ 1 MB). Guardados em `server/nfe-danfe.json` e `nfe-logo.bin` (sem mexer no banco).
- O endereço do logo na API é suposição (`PUT /api/empresas/{id}/logo`, campo `arquivo`); ajuste com `NFE_API_LOGO_PATH` / `NFE_API_LOGO_METHOD` no `server/.env` conforme a documentação.

## Fase 61
- Autorizar NFe: o nome do usuário gravado em `usuario_autorizacao_nfe` é cortado no tamanho da coluna (lido do banco), corrigindo "Data too long".

## Fase 62
- Consulta por chave/número: se a API já tem a nota AUTORIZADA e o app ainda a vê PENDENTE (retorno perdido), o app é ajustado (status, chave, protocolo, data, XML e DANFE) e a tela informa.

## Fase 63
- Após autorizar/reenviar/ajustar pela consulta, a lista é recarregada (cor e dados novos) mantendo a nota em foco visível mesmo fora do filtro (`GET /nfe?fixa=id`), para imprimir o DANFE.

## Fase 64
- ICMS CST 20 com redução de base de 100% (a API exige percentual entre 0 e 100, exclusivo) é enviado como CST 40 (isento), sem base/alíquota/valor de ICMS, mantendo o cBenef.

## Fase 65
- Logo: o envio descobre o endereço/formato no swagger da API (fallback PUT/POST /api/empresas/{id}/logo); o erro mostra a tentativa feita.
- Consulta/ajuste: corrigido "onAjustou is not defined".
- Danfe sem XML guardado abre a tela de Consultas.
- ICMS CST 20 com redução 100% volta a ir como CST 20 (percentual 99,99, cBenef mantido), pois cBenef SP020030 é incompatível com CST 40.

## Fase 66
- SEFAZ 1033 (grupo de redução de alíquota IBS/CBS): CST 200 + classificação 200003 envia redução 100% e alíquota efetiva 0, com os nomes de campo lidos do swagger da API (`GET /api/nfe/api-schema-ibs` mostra o schema). Outras classificações reduzidas precisam do percentual em `RED_IBS` (nfeJson.js).

## Fase 67
- IBS/CBS reduzido usa os nomes documentados pela API (reducaoAliquotaIbsUf, aliquotaEfetivaIbsUf, reducaoAliquotaCbs, aliquotaEfetivaCbs), sem depender do swagger.
- Logo: tenta POST /api/empresas/{id}/logo (campos arquivo, logo, file, arquivoLogo) quando não há swagger.

## Fase 68
- Logo conforme a documentação da API: `POST /api/empresas/{id}/logo` (multipart, campo `arquivo`), conferindo depois com `GET` e `temLogo`; a tela mostra se a API confirma o logo.

## Fase 69
- Após autorizar/reenviar/consultar/abrir Danfe, o detalhe da nota em foco é relido (cache descartado), atualizando XML, PDF, chave e protocolo na tela. O botão Danfe pede o arquivo ao servidor (que busca na API se faltar) e só abre Consultas se falhar.

## Fase 70
- Itens da NFe: a ficha à direita deixou as 5 abas (Produto/ICMS/IPI/PIS-COFINS/IBSCBS) e passou a mostrar tudo agrupado: Produto, ICMS, IPI·PIS·COFINS e Código de tributação (cBenef, redução de base ICMS, CST/cClassTrib/pIBS/pCBS, id e total de tributos). CST ou CSOSN conforme o regime. Removidos os campos repetidos (pRedBC do item: a redução usada na emissão vem do código de tributação).
- Corrigido: `recarregaDetalhe` sem declaração (fase 69).

## Fase 71
- Ficha do item em pastas (Produto, ICMS, IPI/PIS/COFINS, Tributação), sem rolagem. cClassTrib com mais de 6 dígitos gera aviso específico; campos CST/cClassTrib limitados a 3/6 dígitos.

## Fase 72
- CFOP por item: usa o CFOP do item, senão o do código de tributação do produto (1º dígito ajustado ao destino), senão o da nota. A edição do CFOP/impostos na ficha do item agora grava (antes era sobrescrita pelo recálculo do código de tributação).
- CST de ICMS fora de 00/20/40/41/50 (ex.: 60) é avisado antes do envio: a API ainda não aceita.

## Fase 73
- CFOP do item: usa o do item, se houver; senão o da nota. Salvar o item não sobrescreve mais o CFOP com o do código de tributação.

## Fase 74
- Removida a trava local de CST de ICMS (a API passou a aceitar o CST 60); a API valida.

## Fase 75
- NCM: conferido na tabela oficial do Siscomex (baixada e guardada em `server/ncm-tabela.json` por 30 dias; sem ela, consulta a BrasilAPI; sem rede, não bloqueia). Cadastro de produto mostra ✔/✖ ao digitar e recusa NCM inexistente; a autorização da NFe confere os NCM dos itens antes de enviar. Rota `GET /api/cadastros/produtos/ncm/:codigo`.
- Grade de itens da NFe: setas ↑/↓/Home/End mudam de item. Aba Envio/Resposta: botão Copiar tudo.

## Fase 76
- NCM: componente `NcmCampo` (conferência ✔/✖ + pesquisa 🔍 por código ou descrição) no cadastro de produtos e na ficha do item da NFe. Rotas `GET /api/nfe/ncm?q=` e `/api/nfe/ncm/:codigo` (e `/api/cadastros/produtos/ncm`).

## Fase 77
- Lista de NFes: coluna de caixas de seleção para marcar notas em qualquer ordem (e marcar todas no cabeçalho); o botão Autorizar mostra a quantidade marcada. Ctrl+clique e Shift+clique continuam valendo.

## Fase 78
- Danfe com notas marcadas: gera um único PDF com as DANFEs das notas AUTORIZADAS marcadas (`POST /api/nfe/danfe-lote`, usa `pdf-lib`: rode `npm install` no server). Notas não autorizadas ou sem arquivo são listadas no aviso.

## Fase 79
- Logo: botão "Diagnóstico do logo" (aba NF-e da configuração) mostra o logo guardado, o que a API tem (temLogo, GET /logo) e os endpoints de logo do swagger; com botão Copiar.

## Fase 80
- Logo: envio pelo CNPJ (`/api/empresas/por-cnpj/{cnpj}/logo`, depois `/{cnpj}/logo` e `/{id}/logo`), em multipart, imagem bruta e JSON base64; o erro lista todas as tentativas. A API precisa estar com o build que tem essas rotas.

## Fase 81
- Logo: o envio não depende mais de achar o Id da empresa (a busca do Id falhava antes de qualquer envio, ex.: sem A1 ativo); usa só o CNPJ.

## Fase 82
- Consulta por número/chave: a nota do app é localizada também por chave com máscara e por número com série vazia/0, em qualquer status exceto inutilizada; nota já AUTORIZADA sem chave/protocolo (emitida em outro sistema) é completada; mensagem clara quando não há nota no app.

### Fase 83 — XML/DANFE também da pasta da API
Quando a API não devolve o XML/DANFE (ou a consulta/ajuste não consegue baixar), o app procura o arquivo na pasta onde a própria API guarda: `NFE_ARQUIVOS_DIR/<cnpj>/NFe/<data da autorização>/<NFe ou Evento>/<chave>…` (padrão `/mnt/hdbackup/API/levpao/arquivos/nfe/EDSMonitorPLUS/Arqs`). Tenta os formatos comuns de pasta de data e, se não achar, varre a pasta do CNPJ pela chave (ignorando eventos). Diagnóstico: `GET /api/nfe/:id/arquivos-diagnostico`. A pasta precisa estar montada no servidor do app e legível pelo usuário do serviço.

### Fase 84 — Logo do DANFE
Removido o botão "Diagnóstico do logo" (a rota continua no servidor). Ao abrir Configuração › NF-e, o logo mostrado é o atual da API (GET do logo da empresa pelo CNPJ), com cópia local de reserva.

### Fase 85 — Telefone no XML
Rejeição 225 (Falha no Schema XML) causada por telefone do destinatário com 16 dígitos (dois números juntos no cadastro). O telefone do emitente/destinatário só vai ao XML se tiver 6 a 14 dígitos; senão é omitido.

### Fase 86 — Cadastro de clientes › Unidades: pesquisa e paginação
Na aba Unidades há campo de pesquisa (nome, código, endereço, bairro, cidade, contato, nutricionista, região). Com "Só unidades deste cliente" marcado mostra as do cliente; desmarcado, todas as unidades. A grade é paginada (50 por página) e o navegador ◀ ▶ leva à página da unidade.

### Fase 87 — Cadastro de clientes: filtro junto ao cliente e atalho da unidade ao cliente
"Só unidades deste cliente" foi para a barra do cliente (no alto). Na ficha da unidade há o cliente dono e o botão "Ir para o cliente", que abre o cadastro dele.

### Fase 88 — E-mail da NFe
Remetente: se o usuário SMTP é um e-mail (ex.: nfe@levpao.com.br) ele é o "De"; o e-mail do emitente (ex.: sac@) vai como Responder-para. Corrige o 553 "Sender address rejected: not owned by user". Botão ✉ na linha de cada NFe autorizada (envia ao cliente, abre a tela de envio).

### Fase 89 — Envio de e-mail: todos os destinatários com checkbox
A tela de envio lista todos os e-mails (Para, Cc, Cco) de cada nota, cada um com checkbox (marcados por padrão); só os marcados recebem. Nota única permite acrescentar outros e-mails. O envio de várias notas também passa por essa tela (o interruptor "Confirma e-mail" saiu). O servidor aceita `selecao` (subconjunto dos e-mails propostos por nota).

### Fase 90 — Botões Autorizar / Danfe conforme o status
Autorizar só fica habilitado se há nota PENDENTE (em foco ou entre as marcadas; o contador mostra quantas). Danfe só fica habilitado para nota AUTORIZADA (ou CANCELADA, se for uma só), e o contador das marcadas conta só as autorizadas.

### Fase 91 — Lista de destinatários completa
Além de Para/Cc/Cco propostos, a lista do envio mostra a contabilidade (desmarcada) quando "enviar DANFE à contabilidade" está desligado; basta marcar para incluir.

### Fase 92 — Aviso de limite da lista de NFe
O aviso "Mostrando as 1500 notas mais recentes…" deixou de ser mensagem em destaque: agora é um "+" discreto ao lado do total no rodapé da grade, com a explicação ao passar o mouse.

### Fase 93 — Filtro de período
O botão 📅 (hoje ↔ mês) e a troca das datas ligam automaticamente o checkbox "Período".

### Fase 94 — Grade some ao voltar da configuração
A rolagem virtual (`janela.js`) guardava a posição/altura do elemento antigo quando a aba era trocada e a grade remontava vazia até um clique/rolagem. Agora ela mede de novo e refaz o observador sempre que o elemento muda; ao voltar para a aba NFe a nota em foco é trazida à vista. Vale para todas as grades com rolagem virtual.

### Fase 95 — XML/DANFE visíveis ao sistema antigo
Após autorizar, o XML e o DANFE ficam em `NFE_XML_DIR` e o caminho gravado em `nfe_xml_file`/`nfe_pdf_file` usa `NFE_XML_DB_PREFIXO` (como as outras máquinas veem essa pasta, ex.: `\\192.168.15.8\nfe`), para o sistema antigo imprimir o DANFE de qualquer PC. A leitura converte de volta. Se a resposta da autorização vier sem XML ou PDF, o app baixa da API na hora. Requer compartilhar a pasta `NFE_XML_DIR` na rede (Samba) com leitura para as máquinas.

### Fase 96 — Saída/Entrada no topo da edição e no clone
Novo cartão "Tipo de operação" (⬆ Saída / ⬇ Entrada, campo `movimento_es`) no topo da coluna de edição da NFe. O clone mantém o tipo da nota original (antes virava Entrada). Nota nova nasce como Saída.

### Fase 97 — Programação diária: foco após pesquisar o produto
Depois de escolher o produto na pesquisa (duplo clique no código), o foco vai para "Descrição da comanda / nota fiscal".

### Fase 98 — Enter no último campo grava (Programação diária e fixa)
Em item em edição, Enter no último campo do painel grava o item (as mesmas validações do botão Gravar).

### Fase 99 — Enter e Ctrl+Enter nos campos de texto (Programação diária)
Nos campos de anotação (faturamento/produção) Enter segue o fluxo (próximo campo; no último, grava o item) e Ctrl+Enter insere nova linha.

### Fase 100 — Enter em "Informe p/ produção" grava
O campo "Informe p/ produção" é o último do fluxo da programação diária: Enter nele grava o item (antes seguia para os campos de baixo — produção, turno, embalagem — e parecia travado).

### Fase 101 — Programação fixa: grava ao escolher o produto
Ao selecionar o produto (pesquisa ou código), se hora e quantidade já estão preenchidas o item é gravado na hora; senão o cursor vai para o que falta.

### Fase 102 — Item em edição destacado (diária e fixa)
A linha do item que está sendo alterado (ou a linha "novo") fica laranja com ✎ no indicador, até gravar ou cancelar.

### Fase 103 — Destaque mais forte do item em edição
Laranja vivo (#ff8a00) com texto escuro em negrito, bordas marcadas e o indicador ✎ pulsando (sem animação se o sistema pedir menos movimento).

### Fase 104 — Item em edição em amarelo forte
Troca o laranja por amarelo forte (#ffe600) com texto escuro em negrito.

### Fase 105 — Versão do build no rodapé
O rodapé e a tela de login mostram `fase NNN · build aaaa-mm-dd hh:mm`, para conferir se o deploy pegou. Atualizar `FASE` em `client/vite.config.js` a cada entrega.

### Fase 106 — Destaque vale já ao abrir o painel de alteração
O item aparece em amarelo forte assim que o painel "Alterando item" é aberto (F3), não só depois da primeira edição. Conferido com captura de tela no preview.

### Fase 107 — Destaque do item em edição na Programação fixa
As linhas da fixa já usam amarelo/ciano (especial/produção); o item em edição fica laranja forte com moldura escura grossa e indicador pulsando. Conferido em captura de tela.

### Fase 108 — Cliente sincronizado entre Faturamento e Controle de comandas
A unidade escolhida em uma das telas é seguida pela outra (módulo `client/src/lib/unidadeSel.js`), ao abrir e a cada troca, nos dois sentidos. Não troca se houver edição não gravada na tela que seguiria.

### Fase 109 — Sincronismo também pela linha em foco do Faturamento
Com "Conectar cliente" desligado a grade do Faturamento mistura clientes: agora a unidade da linha em foco (`id_unidade`) também é publicada, e o Controle de comandas a segue. Cada tela ignora o próprio aviso (origem 'fat'/'cmd').

### Fase 110 — Sincronismo visível: rola até a unidade e já lista as comandas
O estado já acompanhava a unidade, mas a lista (148 unidades) ficava no topo, sem mostrar a selecionada, e a grade de comandas ficava em "Clique em Atualizar". Agora a lista rola até a unidade selecionada (ao trocar e ao voltar para a aba) em Faturamento e Controle de comandas, e o Controle de comandas, ao abrir já numa unidade herdada, lista as comandas.

### Fase 111 — Dispositivos autorizados
Um site não lê o MAC da placa de rede; cada navegador recebe do servidor um código único e permanente (cookie `paes_disp`, HttpOnly, 5 anos) guardado na tabela `tb_dispositivos` (criada sozinha). Não habilitado → tela "Dispositivo não habilitado para uso do aplicativo." com o código (confere a cada 10 s e abre quando liberado) e todas as rotas da API respondem 403. O administrador (SANCHES) libera/bloqueia/nomeia/exclui em **Ferramentas › Dispositivos autorizados**. Partida segura: enquanto nenhum dispositivo estiver habilitado o controle fica desligado (todos entram e aparecem como pendentes); ao habilitar o primeiro, o controle liga. Emergência: `DISPOSITIVOS_LIVRE=1` no `server/.env`. Se o banco não permitir criar a tabela ou ficar fora do ar, o sistema não trava (deixa passar e registra no log). Limitações: limpar cookies/trocar de navegador gera novo código; quem copia o cookie de um PC liberado herda a liberação.

## Fase 112 — Área da fábrica (por máquina)
- Cada dispositivo (**Ferramentas › Dispositivos autorizados**) tem a coluna **Acessa**: *Faturamento* (sistema completo, com login) e/ou *Fábrica*. Coluna `areas` em `tb_dispositivos` (criada sozinha; dispositivos já liberados ficam só em *Faturamento*).
- Máquina só *Fábrica*: **sem login**, entra automaticamente como o usuário único **fabrica** (criado em `tb_usuarios` na primeira vez, com senha inutilizável; os logs de diária/fixa mostram "fabrica"). Vê só o menu Programação (Fixa/Diária com Reclamações, Mercadorias, Produção, Itinerário, Cargas) e Ferramentas › impressoras; **pode alterar** dentro dessas telas.
- A API barra no servidor tudo que não é da fábrica (NFe, faturamento, comandas, cadastros, dispositivos…) com 403 `AREA_NEGADA`: lista em `PREFIXOS_FABRICA` (`services/dispositivos.js`).
- Máquina só *Faturamento* funciona como antes. Com as duas marcadas, entra pelo login normal. O administrador não consegue tirar o Faturamento da própria máquina.
- Sem dispositivo habilitado (controle desligado) ninguém ganha acesso sem login.

## Fase 113 — Menu da fábrica conforme o sistema real da fábrica (fabrica.zip)
- O sistema da fábrica (u_main) tem: Programação, Produção, Mercadorias, Cargas, **Reclamações**, **Pedidos extras** (+ Tema e Atualização). Máquina só *Fábrica* agora vê exatamente isso (+ Ferramentas › impressoras); Itinerário saiu do menu da fábrica (a fábrica real não o abre).
- Nova tela **Reclamações** (período De/Até, todas as unidades; grava a justificativa) — `GET /api/reclamacoes?de=&ate=`.
- Nova tela **Pedidos extras** (`tb_extras`: novo/alterar; só os ainda não digitados; não altera pedido já digitado) — `/api/extras`, `/api/extras/opcoes`. Ambas aparecem também no menu Programação do faturamento.
- Não portados (dormentes no sistema real): Recados (`tb_mensagens_producao`, o timer não tem rotina), Funcionários e Calendário (botões ocultos). Tema/Atualização não se aplicam à web.

## Fase 114 — Janela da fábrica com o visual do sistema original
- Máquina só *Fábrica* (usuário `fabrica`) agora abre `client/src/fabrica/FabricaApp.jsx`: janela escura como a do sistema Delphi da fábrica (barra de título, botões grandes com os **ícones originais extraídos do `u_main.dfm`**, abas das telas abertas, barra de status Compilação/Host/Mensagem). Visual isolado em `fabrica/fabrica.css` (escopo `.fb-win`): o design do faturamento não muda.
- **Produção** refeita igual à original (`u_producao`): data grande com calendário (Hoje/Agora), botões Especiais/Salgados com a seta original, tamanho da fonte (padrão 16, guardado), cores do OnCustomDrawCell (horário 1 amarelo, 2 verde, 3 azul, selecionada vermelho/amarelo negrito), "Detalhamento de destino" à direita com soma, recarga a cada 2 min e ao trocar a data, "Carregando ...". Somente consulta.
- Programação, Mercadorias, Cargas, Reclamações e Pedidos extras ainda aparecem no desenho do sistema web dentro dessa janela (marcadas `claro` em `FabricaApp.jsx`) até serem refeitas igual ao original (dependem de prints das telas).

## Fase 115
- Pedidos extras: o servidor lê o tamanho real das colunas de `tb_extras` e corta os textos nesse tamanho (corrige "Data too long for column 'funcionario'").
- Menu da fábrica sem os botões Tema e Atualização.

## Fase 116
- Fundo do menu principal do faturamento refeito: a foto de pães passou a ser textura desfocada (a original, 800 px, ficava serrilhada em telas grandes) sob degradê quente, com cartão central da marca (logo + "Escolha uma opção no menu"). Só no faturamento; a janela da fábrica não muda.

## Fase 117
- Fundo do menu principal do faturamento: nova foto (pães franceses e cesta) enviada pelo usuário, sem desfoque, com cartão da marca no centro.

## Fase 118 — Número do dispositivo à prova de perda
- O número agora é guardado em dois lugares no navegador: cookie `paes_disp` e armazenamento do site (`localStorage`, enviado em todo pedido no cabeçalho `x-dispositivo`; o navegador também é instruído a não apagá-lo). Se um dos dois sumir, o servidor devolve o mesmo número e regrava o cookie. Só muda se os dois forem apagados (limpeza total dos dados do site, outro navegador/perfil, janela anônima).
- Dispositivos › linha pendente: seletor **"Assumir lugar de…"** (sugere automaticamente o dispositivo liberado com o mesmo IP e navegador): passa habilitado, áreas e descrição do número antigo para o novo e apaga o antigo — `POST /api/dispositivos/:id/assume`.

## Fase 119
- A foto do fundo do menu principal foi renomeada (`fundo-paes-v2.jpg`) para o navegador/Cloudflare não servir a versão antiga guardada em cache com o nome anterior.

## Fase 120
- Área da fábrica sem os botões de ajuste: **Ajustar etiqueta** e "Alterar lay-out" (Mercadorias), **Ajustar preços de todos os itens do dia**, ajustar preço/cobrança no menu do item e atalhos Alt+F2 / Alt+Shift+F2 / Ctrl+Shift+F2 (Programação diária) e a aba **Configurações** da unidade. Só aparecem no faturamento (`lib/perfil.js`).
- Também bloqueado no servidor para máquinas só-Fábrica (`rotaDaFabrica`): rotas `/ajusta…`, gravação em `/layout-etiquetas` e gravação em `/status/:id/unidade`.

## Fase 121
- Mercadorias na área da fábrica fica como no sistema da fábrica (só data + grade): sem Etiqueta adesiva, Imprimir lista, Selecionar tudo, Ajustar etiqueta, chips de resumo, histórico de etiquetas, coluna de seleção, duplo clique/Enter que convertem a mercadoria e menu de contexto.

## Fase 122
- Cargas (diária e fixa): setas ↑/↓ passam de um item para o outro (Shift+seta amplia a seleção; PageUp/PageDown e Home/End também), mantendo a linha visível na lista; o clique seleciona e o teclado continua dali. Vale para fábrica e faturamento.

## Fase 123
- Cargas na fábrica não imprime etiquetas: sem o botão **Etiquetas**, sem "Etiqueta adesiva" no menu, sem Enter que imprime e sem o log de impressão; o servidor também recusa `/api/cargas/etiquetas*` e `/api/mercadorias/etiquetas*` para máquinas só-Fábrica.

## Fase 124
- DANFE em modo silencioso: se a API, o disco e a pasta da API não entregam o PDF, o app busca o **XML autorizado** (disco → API → pasta da API) e gera o DANFE localmente (`services/danfeLocal.js`, biblioteca `@alexssmusica/node-pdf-nfe`, com o logo cadastrado e marca de CANCELADA). Vale para o DANFE individual, o lote, o anexo de e-mail e a sincronização; o PDF gerado é guardado no lugar do `nfe_pdf_file`. O layout é o da biblioteca, não o da API. **Rode `npm install` em `server/`.**

## Fase 125
- Tela principal do faturamento: agora mostra o cartaz Lev-Pão enviado (`public/principal-levpao.jpg`), inteiro e centralizado sobre fundo vermelho, sem o cartão central anterior.

## Fase 126
- Danfe silencioso: se o DANFE não puder ser obtido, o app não mostra mais o pop-up vermelho nem abre o painel "Eventos fiscais · Consultas"; a mensagem vai para o **Log** da tela de NF-e (e para o log do servidor). Antes de desistir, busca o XML por mais um caminho: procura pela chave (ou pelo nome do arquivo gravado no banco) nas pastas `NFE_XML_DIR` e da API (`NFE_ARQUIVOS_DIR`), e com o XML gera o DANFE localmente.

## Fase 127
- Danfe silencioso agora faz o que se faz à mão: sem o PDF/XML no disco, na API (por id) ou na pasta da API, o servidor executa em segundo plano a **Consulta de protocolo pela chave** (a mesma do painel Eventos fiscais → Consultas), ajusta a nota local, grava o XML vindo na resposta e, se ainda faltar o PDF, gera o DANFE a partir desse XML. Cache de 60 s por chave; falhas vão para o log do servidor e para o Log da tela. Não testado contra a API real.

## Fase 128
- Cadastro de clientes: o campo **Pessoa** (Física/Jurídica) voltava em branco depois de gravar. A coluna `tb_clientes.pessoa` no banco real não aceita o texto longo (provavelmente `char(1)` com 'F'/'J'), então o valor gravado não casava com o que a tela esperava. Agora o servidor descobre o formato da coluna (enum, char(1) ou texto), grava nele e sempre devolve FISICA/JURIDICA à tela, lendo também valores antigos ('F', 'J', 'Jurídica', etc.). Não testado contra o MySQL real.

## Fase 129
- Grade de NF-e: a coluna **ID** deu lugar a **CFOP** (`cfop_codigo` da nota). O id continua sendo usado internamente (seleção, ordenação), só não aparece mais.

## Fase 130
- **Impressão direta do DANFE**: com "Impressão direta" ligada na NF-e, o DANFE (individual ou das notas marcadas) vai direto para a impressora do agente, sem pré-visualização. Com ela desligada, abre o PDF no navegador como antes.
- Em Ferramentas › Configurar impressoras há um novo documento **DANFE (NF-e) — impressão direta** (escolha a impressora e as cópias). O PDF é convertido em imagens A4 no navegador (pdf.js, carregado só nessa hora) e enviado ao agente como "imagem pelo driver" — por isso o destino precisa ser uma impressora do Windows com linguagem "imagem-driver". Se não houver destino ou o agente falhar, o app abre a pré-visualização e registra o motivo no Log. **Rode `npm install` em `client/`** (nova dependência `pdfjs-dist`).
- Testado: conversão de um PDF A4 em PNG no navegador. Não testado: o envio real ao agente/impressora.

## Fase 131
- Configurar impressoras: botão **↻ Atualizar impressoras** (no topo e abaixo da lista) e atualização automática ao voltar da página do agente, para aparecerem as impressoras recém-criadas.
- DANFE direto: o destino só precisa ser uma impressora **do Windows** (antes exigia a linguagem "imagem-driver", o que recusava impressoras novas). Se a impressão falhar, aparece aviso na tela (além do Log) e abre a pré-visualização.
- Coluna **Imp** da grade de NF-e virou ícone: 🖨️ = DANFE já enviado à impressora, — = não. Marca na hora e grava em `tb_nfe.nfe_impresso` (`POST /api/nfe/impresso`). Só a impressão direta marca; abrir o PDF no navegador não marca, pois não há como saber se foi impresso. Não testado com impressora real.

## Fase 132
- Danfe: ao clicar, aparece na hora o aviso **"Processando a impressão do DANFE…"** (some ao terminar). Falhas não ficam mais mudas: se o DANFE não puder ser obtido, aparece um aviso curto "indisponível — o motivo está no Log" (sem abrir painel); se o agente falhar, aviso de erro e abre a pré-visualização.
- Cada linha **AUTORIZADA** da grade ganhou o botão 🖨 (imprime o DANFE daquela nota, direto ou em pré-visualização conforme "Impressão direta").
- Mensagens de erro com botão **Copiar** voltaram a sumir sozinhas: 12 s, e fechamento garantido 6 s depois mesmo com o mouse em cima.

## Fase 133
- Impressão direta do DANFE: corrigido "Failed to fetch dynamically imported module … pdf.worker.min-….mjs". O worker do pdf.js agora é empacotado como `.js` (Vite `?worker`), pois o `.mjs` solto era recusado pelo navegador/servidor (tipo MIME). Conversão PDF→PNG testada no navegador; envio à impressora real não testado.

## Fase 135
- **Compatibilidade (corrige a 134):** a estrutura atual de gravação voltou ao que era (pasta do servidor). O XML no padrão do sistema antigo é gravado **na máquina do cliente**, pelo agente de impressão: `N:/EDSMonitorPLUS/Arqs/<cnpj>/NFe/<ddmmaaaa da emissão>/NFe/<chave>-nfe.xml`, e `tb_nfe.nfe_xml_file` passa a apontar para esse caminho (e não é mais sobrescrito pelo app).
  - Novo no agente: `POST /gravar` (só `*-nfe.xml`, só dentro de pastas liberadas — padrão `N:/EDSMonitorPLUS/Arqs`, configurável em `pastas_gravacao` no config.json do agente; recusa `..` e conteúdo que não seja XML). **O agente precisa ser atualizado nas máquinas que autorizam notas** e a unidade N: precisa existir nelas.
  - Novo no servidor: `GET /api/nfe/:id/xml-legado` e `POST /api/nfe/:id/xml-legado/confirma`.
  - Na tela: após autorizar, o XML é gravado no N: em segundo plano (falhas no Log). Notas antigas: selecione e use **Mais ações › 💾 Gravar XML no N:**.
- **Ordenação:** clicar no cabeçalho da grade de NF-e ordena por aquela coluna (▲/▼); segundo clique inverte, terceiro volta à ordem original. A ordem se mantém ao refiltrar.
- **DANFE em duas vias:** a impressão direta envia 2 cópias por padrão (ajustável em Configurar impressoras; o campo "Cópias" do DANFE já aparece com 2). A pré-visualização do navegador não controla cópias.
- Testes do agente (`/gravar`) e do servidor passam; não testado com a unidade N: real.

## Fase 136
- Coluna **Imp** (e Email) da grade de NF-e: a impressão marcada pelo sistema antigo agora é reconhecida. O app só aceitava `True/1/S/SIM`; passou a valer qualquer valor preenchido que não seja negação (`False`, `0`, `N`, `não`, vazio, data zerada), incluindo texto como `IMPRESSO`, data/hora e bit. Se o sistema antigo usar um valor que signifique "não impresso" fora dessa lista, me diga qual. Não testado contra o banco real.

## Fase 137
- **Agente 1.1.0** (o recurso de gravar o XML no N: só existe nesta versão; a 1.0.0 não mostra nada de novo). Para atualizar: Ferramentas › Configurar impressoras › **Baixar instalador (atualizar)** e executar no computador que autoriza notas — mantém as impressoras cadastradas. A tela agora avisa "Agente desatualizado" quando a versão não tem o recurso.
- A página do agente (http://127.0.0.1:9101) ganhou **"Gravação do XML da NF-e"**: mostra as pastas liberadas (padrão `N:/EDSMonitorPLUS/Arqs`), se a máquina as enxerga (✔/✖) e permite editá-las. `/status` informa `recursos`.

## Fase 138
- Novo botão **🛠 Ajustar NFe** na barra da NF-e (nota em foco ou marcadas): consulta a API (pela chave; sem chave, pelo número), atualiza a nota local (status, chave, protocolo, XML, DANFE) e em seguida grava o XML no N: pelo agente desta máquina (`N:/EDSMonitorPLUS/Arqs/<cnpj>/NFe/<ddmmaaaa>/NFe/<chave>-nfe.xml`), apontando `nfe_xml_file` para lá. Mostra "Ajustando…" e o resumo; detalhes por nota no Log. Servidor: `POST /api/nfe/:id/ajustar`. Requer o agente 1.1.0 e a unidade N:. Não testado contra a API real.

## Fase 139
- Clonar NFe: a cópia nasce com **data de emissão e de saída do dia atual** (data do banco). Antes mantinha a emissão da nota original (e a saída era calculada em UTC). Não testado contra o MySQL real.

## Fase 140
- Clonar NFe: além de `nfe_pdf_file`/`nfe_xml_file`, **toda coluna cujo nome contenha `pdf` ou `xml`** (inclusive `nfe_fine_pdf`) é esvaziada na cópia. Se o campo que você citou tiver outro nome, me diga o nome exato da coluna. Não testado contra o MySQL real.

## Fase 141
- Grade de NF-e: ao abrir (e a cada refiltro) vem ordenada por **nº da NFe** crescente (notas ainda sem número, nº 0, ficam no topo; empate pelo id). Clicar no cabeçalho muda a ordem como antes; o terceiro clique volta à ordem por id.

## Fase 142
- **Ajustar NFe** agora esvazia `nfe_pdf_file` (e `nfe_file_pdf`, se a coluna existir) ao terminar. Obs.: ao pedir o DANFE de novo, o app busca/gera o PDF e volta a preencher o campo. Não testado contra o MySQL real.

## Fase 143
- Emissão: o JSON enviado à API agora leva as **duplicatas** da nota (`tb_receita`): `"duplicatas": [{ "vencimento": "2026-11-29", "valor": 280.93 }, …]`, em ordem de vencimento; linhas sem data válida ou com valor 0 são ignoradas, e sem duplicatas o campo não é enviado. Testado no JSON gerado; não testado contra a API real.

## Fase 144
- Pasta de arquivos da API (`NFE_ARQUIVOS_DIR`): se `<base>/<cnpj>` não existir, o app procura a pasta do CNPJ em até 4 níveis abaixo da base (ex.: base `/home/sanches/levpao/NFe` com os arquivos em `…/EDSMonitorPLUS/Arqs/<cnpj>/NFe/…`) e também aceita base que já seja a pasta do CNPJ ou que já contenha `NFe/`. Quando não acha, a mensagem lista o conteúdo da base e lembra de conferir a permissão de leitura do usuário do serviço. Não testado no servidor real.

## Fase 145
- **Auditoria**: tudo o que é feito no app é gravado em `tb_auditoria` (criada sozinha): data/hora, usuário, dispositivo, IP real (Cloudflare), método, rota, entidade, ação, nº do registro, status HTTP, duração, mensagem de erro e **os dados enviados** (senhas, tokens e arquivos/base64 são removidos ou resumidos; textos e listas longos são cortados).
  - Registra **toda gravação** (POST/PUT/PATCH/DELETE), **logins** (ok e falhos, sem a senha), **negações** (dispositivo/área/login) e erros, além de GETs sensíveis (DANFE/XML/eventos de NF-e, relatórios, NFs confirmadas) e qualquer 5xx. Não registra consultas comuns de tela (para não encher a tabela) nem a própria auditoria.
  - Ações que só acontecem no navegador também entram (`POST /api/auditoria/evento`): impressão direta do DANFE (sucesso/falha), gravação do XML no N:, impressões de etiquetas/comandas (agente ou navegador).
  - **Ferramentas › Auditoria** (só administrador, fora do menu da fábrica): filtros por período, usuário, tela, método, nº do registro, texto e "só erros"; detalhes por clique; exportar CSV.
  - `AUDITORIA=0` no `.env` desliga. Falha ao gravar a auditoria nunca derruba a operação. A tabela não é apagada pelo app; guarde/arquive conforme sua política. Observação: alterações feitas direto no banco ou pelo sistema antigo não passam por aqui. Testado: regras de sanitização/descrição/filtro; não testado contra o MySQL real.

## Fase 146
- **NF-e**: ao abrir a tela já vem filtrada pelo **dia atual (data de emissão) e só Pendentes**.
- **Cadastro de usuários** (Usuários › Cadastro de usuários, só administrador): criar, alterar nome/login, redefinir senha (gravada com `PASSWORD()` do MySQL como no login) e excluir. Bloqueios: login duplicado, espaços, usuário reservado `fabrica`, não exclui o administrador nem o próprio usuário, e usuário com histórico (FK) não é excluído. API `/api/cadastros/usuarios` (403 para não-administradores); a senha nunca volta para a tela. Tudo vai para a auditoria.
- **Menu "Usuários"**: agora tem **Cadastro de usuários** (admin) e **Sair** (volta ao logon). **Trocar senha** passou para o nome do usuário no canto superior (clique nele). Não testado contra o MySQL real.

## Fase 147
- Menu: **Usuários** (cadastro) agora fica em **Cadastros** (só administrador); o menu "Usuários" saiu. O botão **Sair** (volta ao logon) fica ao lado de **Fechar**, no canto superior direito. **Trocar senha** continua atrelado ao nome do usuário logado (clique no nome).

## Fase 148
- Tela principal: foto de pães enviada (`public/principal-paes.jpg`) ocupando toda a área, no lugar do cartaz anterior.
- **Trocar senha pelo nome do usuário**: o menu não aparecia porque o contêiner do nome tinha `overflow:hidden` e cortava o menu suspenso; corrigido. Conferido no navegador de teste: clicar no nome abre "🔒 Trocar senha" e abre a janela de troca.

## Fase 149
- **Ferramentas › Imagem da tela principal** (só administrador): escolhe a foto que aparece ao abrir o sistema, para todos os usuários. PNG/JPG/WEBP; imagens grandes são reduzidas no navegador (máx. 4 MB no servidor). **Voltar à padrão** restaura os pães.
- Servidor: `GET/PUT/DELETE /api/tela-principal` (+ `/imagem`); arquivo gravado em `tela-principal.bin/json` na pasta `NFE_DANFE_DIR` (ou pasta do servidor), ignorado pelo git.

## Fase 150
- Correção da tela branca da fase 149: o carregamento da imagem da tela principal usava `usuario` antes de ele ser declarado (erro do React ao abrir). Agora fica depois da declaração.

## Fase 151
- Imagem da tela principal escolhida não aparecia: a foto era pedida direto pelo CSS, que não envia o número do dispositivo (a API pode recusar). Agora o app baixa a imagem pela API (com o cabeçalho do dispositivo) e a exibe; se falhar, volta à imagem padrão em vez de ficar vazio.

## Fase 152
- **DANFE cortado no rodapé**: o agente (1.1.1) desenhava a página A4 no tamanho cheio, mas a impressora tem margem física e o Windows não imprime nela; o fim da folha saía cortado. Para páginas grandes (A4) a imagem agora é encaixada na área imprimível (centralizada, sem ampliar). Etiquetas continuam como antes. **É preciso reinstalar/atualizar o agente de impressão** (Ferramentas › Instalar agente) — a correção está nele, não no site.

## Fase 153
- Grade de notas (NFe): botão **☰ Colunas** para escolher colunas opcionais; por enquanto **Nome do cliente** (aparece antes de "Referência", ordenável pelo cabeçalho). A escolha fica gravada neste navegador. A lista do servidor passou a trazer `cliente_razao_social`.

## Fase 154
- Cabeçalho: removido o botão **Fechar** (fazia o mesmo que **Sair**).

## Fase 155
- Grade da NFe: "Nome do cliente" fica **depois** de "Referência"; o botão **☰** de colunas foi para o cantinho superior direito da grade.

## Fase 156
- NFe: botão **☰** (colunas) no canto esquerdo da grade, sobre a coluna dos ícones.
- Cargas (diária e fixa): **🖨 Imprimir lista** (imprime a lista como está na tela, em A4 paisagem, pelo navegador — vale também para a fábrica) e abertura **por ordem de hora**.

## Fase 157
- Cargas (diária): o botão **🏷 Etiqueta do item** agora aparece também na **área da fábrica** (como no sistema antigo): imprime a etiqueta adesiva dos itens marcados ou, sem marcação, do item em foco; Enter continua imprimindo; o log de impressão aparece para todos. O servidor deixou de recusar `/api/cargas/etiquetas*` à máquina só-Fábrica (as de **Mercadorias** continuam bloqueadas). Revoga a restrição da Fase 134 sobre Cargas.

## Fase 158
- **Etiqueta de Cargas no modelo do Delphi** (`ppAdesivas` de `u_prg_cargas`, 62 × 45 mm): nome da unidade em faixa cinza, dia por extenso centralizado (`quinta-feira - 05 / 11 / 2026`), hora e quantidades (`60 - 20 = 40`, cinza), descrição em negrito, quadro pontilhado da observação, caixa de informação com o contador `(1)` e, para produto especial, "Fabricação / Validade: 2 (Dois) dias". A etiqueta do Diária (`etiqueta-item`) não mudou.

## Fase 159
- Desfeito o **giro de 90°** da Fase 158: ele enviava uma página de 45 × 62 mm, e a Brother QL-800 (rolo contínuo 62 mm) recusava com "o rolo não corresponde ao selecionado". A etiqueta de Cargas volta a ser enviada em 62 × 45 mm (como antes de dar erro), já no modelo do Delphi.

## Fase 160
- **Etiqueta saindo em paisagem/deslocada** (Brother QL-800 pelo driver do Windows): o agente (1.1.2) agora fixa a orientação **retrato** (`Landscape=false`) em toda impressão por imagem; o driver vinha em paisagem e girava/deslocava a página de 62 × 45 mm. Tamanho do papel e posição do layout não mudaram. **Atualize o agente de impressão** no computador da etiqueta (Ferramentas › Instalar agente de impressão).

## Fase 161
- NFe: o botão **☰** (colunas) passou para uma célula própria do cabeçalho da grade (à direita do checkbox "marcar todas"), sem ficar por cima dele; o menu abre em posição fixa, fora da rolagem.

## Fase 162
- Grade da NFe: **ID** entra na lista de colunas opcionais do botão ☰ (aparece como primeira coluna; ordena crescente/decrescente pelo cabeçalho).

## Fase 163
- Cabeçalho: botão **⚙ Agente** aparece só quando o navegador alcança o agente **nesta mesma máquina** (127.0.0.1:9101); abre a página de administração do agente (impressoras, pastas de gravação, status) em nova aba. Em outras máquinas (agente via servidor) o botão não aparece.

## Fase 164
- **Ferramentas › Aparência (cores)**: escolha entre temas prontos (Padrão, Verde, Roxo, Vermelho, Grafite, Turquesa) ou ajuste duas cores — **botões de destaque** (laranja) e **barra, cabeçalhos e botões comuns** (azul). A mudança aparece **na hora** e fica salva **neste navegador** (cada computador pode ter o seu tema); "Voltar ao padrão" restaura. As cores agora são variáveis CSS (`--cor-btn`, `--azul-barra`, `--bt-*`) em `styles.css`; `lib/tema.js` deriva os tons de apoio.

## Fase 165
- Título da tela/aba/janela **Programação diária → AppBakery**.
- **Tema aplicado a todo o app**: cerca de 180 linhas de `styles.css` com azuis fixos (barra de título, cabeçalhos de grade, abas, bordas, fundos claros) passaram a derivar de `--azul-barra` via `color-mix`; o laranja dos botões de destaque usa `--cor-btn`. Cores de significado (ex.: fixo, listas verde/amarelo, produção vermelha) não mudam.
- Removido o aviso "Conflitos, etiquetas e relatórios: próximas fases" do menu **Ações do dia** (sobra da Fase 10).

## Fase 166
- **NFe: filtro rápido por coluna** (como no Delphi): cada título da grade tem um botão **▾** que lista os valores existentes naquela coluna (com a contagem), busca, **(Todos)** e marcação individual; o filtro vale na hora e o botão fica amarelo quando ativo. **Limpar todos os filtros** fica no mesmo menu. Funciona sobre as notas já carregadas (o filtro do topo — período, situação etc. — continua sendo o do servidor) e vale também para a coluna opcional Nome do cliente. Notas escondidas pelo filtro deixam de estar marcadas, para as ações em lote não as atingirem.

## Fase 167
- **Comanda e Demonstrativo: cada item em uma única linha.** O cupom usava linhas de 59 colunas; a térmica imprime 48 (fonte A de 80 mm) e o item quebrava em duas (e os tracejados também). Agora tudo cabe em **48 colunas** (`COLS` em `print.js`): comanda `Qtde(4) Descrição(24) Vr Un.(6) Vr total(9)` e demonstrativo `Data Qtde Descrição(19) Vr Un. Vr total`; tracejados e linha de assinatura também. Na impressão como imagem (driver do Windows) a fonte ficou maior (48 colunas em vez de 60).

### Fase 168 — Comanda/Demonstrativo: "Texto puro"
Novo destino de linguagem **Texto puro (cupom sem comandos)** no agente: envia só caracteres, quebras de linha e corte, sem ESC/GS (fonte, negrito, tamanho). Serve para impressora/driver que ignora os comandos e imprime "!" e "E" soltos. Exige atualizar o agente (reinstalar) e escolher essa linguagem no destino da comanda.

### Fase 169 — Programação diária/fixa, pesquisa de produtos e produto ativo/inativo
- **Topo da programação**: calendário, apresentação e "Clientes do dia" ficam numa faixa no topo (como no Delphi), com a lista bem mais ampla (várias colunas); a empresa selecionada, o status e as abas ficam abaixo.
- **Pesquisa de produtos** (Programação diária e fixa): filtra pelo cliente da empresa selecionada (e produtos sem cliente) e mostra preço e "cada".
- **Produto ativo/inativo**: nova coluna `tb_produtos.ativo` ('True'/'False'), criada sozinha pela API ao subir (todos os existentes ficam ativos). Checkbox "Produto ativo" no cadastro e coluna "Ativo" nas grades. Pesquisa e busca por código só aceitam ativos; o cadastro continua listando todos para poder reativar.

### Fase 170
Corrige o erro de compilação (chave `ativo` duplicada em Clientes.jsx; o padrão de produto novo agora é ativo). Programação: lista de clientes em UMA coluna e empresa selecionada/status/itinerário ao lado dela, na faixa do topo (sem espaço em branco).

### Fase 171
Pesquisa de produto na programação: só os produtos do cliente selecionado (sem os "sem cliente"), e a janela já abre listando todos os dele, como no Delphi. Aba "Programação diária" renomeada para "AppBakery".

### Fase 172
Programação diária: faixa do topo com calendário maior, lista de clientes mais larga e "empresa selecionada" mais estreita; Enter no último campo do item grava e FECHA o painel de edição.

### Fase 173
Programação diária/fixa: formulário do item em painéis (Item, Quantidade e preço, Anotações, Acabamento, Produção e entrega); **F5** grava, **Esc** cancela; gravar (F5/Salvar/Enter) fecha o painel de edição; Enter no campo **Extra** (diária) e na **Qtde** (fixa, quando o item está completo) grava automaticamente. Aba do app volta a "Programação diária"; título do navegador fixo em "AppBakery".

### Fase 174
Programação diária: campos do item nas posições do Delphi — bloco "Item" à esquerda (Data, Hora, Produto; descrição original, da comanda e de expedição; Qtde fixa, Extra, Preço, Cada, Valor total), painéis "Anotações p/ faturamento" e "Informe p/ produção" empilhados no meio, e "Produção" (acabamentos + data, turno, embalagem, preparação, itinerário) à direita; tudo compactado na altura do original. A ordem do Enter continua Hora → Data → Produto → … → Extra.

### Fase 175 — Agente simplificado: conecta ao sistema (sem IP, porta ou firewall)
- **O agente (v1.2.0) agora CONECTA ao sistema** (túnel reverso por long-poll, `/api/agente-tunel/*`, autenticado por token de pareamento) e busca os pedidos de impressão. Funciona igual com o servidor na mesma rede, em outra rede ou na internet; não há mais IP do agente, "Acesso pela rede", firewall nem `liberar-rede.ps1`. O agente só escuta em 127.0.0.1.
- **Duas instalações**: "Instalador do computador das impressoras" (embute endereço + token: atende todos os computadores) e "Instalador só para este computador" (imprime só para si, pelo 127.0.0.1, sem conectar). Use um agente conectado por sistema.
- Configurar impressoras: o cartão "Servidor → agente" virou "Agente conectado ao sistema" (estado, versão, token do administrador, "Gerar novo"). Página do agente: "Conexão com o sistema" (endereço + token + estado).
- Removidos: `AGENTE_URL` (o `AGENTE_TOKEN` do `.env` ainda vale como token), `PUT /api/impressao/config`, `POST /api/rede` do agente. Quem usava o modo antigo precisa reinstalar o agente do computador das impressoras com o novo instalador.

### Fase 176 — Agente para Linux (Ubuntu)
- **Instalador Ubuntu/Debian** (`/api/agente/instalador.sh[?conectar=1]`, `remover.sh`): instala Node.js 22 e CUPS (se faltarem), grava o agente em `/opt/paes-agente-impressao`, a configuração em `/etc/paes-agente-impressao/config.json` e cria o serviço systemd `paes-agente-impressao` (inicia sozinho). Rodar: `sudo bash instalar-agente-impressao.sh`. Mesmos dois modos do Windows (com `?conectar=1` o agente atende todos os computadores pelo sistema).
- **Novo tipo de destino "Impressora do Linux (CUPS)"** (`lp`/`lpstat`): ESC/POS, ZPL e TSPL em `lp -o raw`; imagem (etiqueta, cupom, DANFE A4) como PNG com `media=Custom.LxAmm`/`A4` + `fit-to-page`, uma página por trabalho. A lista de impressoras da página do agente vem de `lpstat -e`.
- Não testado em Ubuntu/impressora real: o instalador foi validado só por sintaxe (`bash -n`) e pela decodificação do pacote/config; o tamanho de papel de etiquetas (ex.: Brother QL) via CUPS pode exigir ajuste do `media`.

### Fase 177
Agente 1.2.1: se o endereço do sistema foi gravado com `https` mas o sistema só fala `http` (ex.: servidor de desenvolvimento em 127.0.0.1:5071, erro `ERR_SSL_WRONG_VERSION_NUMBER`), o agente passa para `http` sozinho e grava o endereço corrigido.

## Fase 178 — Impressoras compartilhadas do Windows no agente Linux
Na página do agente (Ubuntu) há o bloco "Impressoras compartilhadas por computadores Windows": informe IP, usuário e senha do Windows, clique em Procurar e Adicionar; a fila é criada no CUPS (raw) e aparece em Tipo "Impressora do Linux (CUPS)". O instalador Linux agora instala smbclient, liga o backend smb do CUPS e coloca o usuário no grupo lpadmin. Agente 1.2.2.

## Fase 179 — Programação diária: Enter pula a data; versão visível
- Ao editar o item, Tab/Enter vai do horário direto ao código do produto (a data não recebe foco; segue editável com o mouse). Na Fixa, Enter também ignora campos fora da ordem.
- Versão do app agora muda a cada entrega: "Versão: 1.NNN" (NNN = fase) no rodapé e na tela de login, ao lado do build.

## Fase 180 — Programação diária: campo de horário maior
O campo "Hora da entrega" do item ficou mais largo (150 px) para mostrar o horário completo; o campo Produto foi reduzido para compensar.

## Fase 181 — Programação diária: Enter também grava no campo Cada
Enter no campo **Extra** ou no campo **Cada** grava o item e fecha a edição (antes só o Extra).

## Fase 182 — Dashboard
Nova tela **Programação › Dashboard** (primeira do menu) com os resumos do dia, navegável por data (◀ ▶ Hoje Amanhã):
- Cartões: valor programado, quantidade total, itens (clientes/cancelados), alterações do dia (avulsos + fixos com extra) e % cobrado/pendente; valor, quantidade e itens comparados com ontem e com o mesmo dia da semana passada.
- Situação dos clientes (normal/alterado/cancelado/sem itens), entregas por hora, produção por turno, por acomodação, produtos e clientes de maior valor.
- Servidor: `GET /api/dashboard?data=AAAA-MM-DD` (somente leitura; itens cancelados fora dos totais). Valor = (fixa + extra) × preço ÷ "cada".

## Fase 183 — Dashboard abre ao entrar
Depois do login (computadores de acesso completo) o Dashboard abre automaticamente como primeira tela; pode ser fechado como qualquer aba. A fábrica continua sem ele.

## Fase 184/185 — Tela de NFe com mais espaço
Removidas a linha de abas ("NFe / Emitente e configurações / Envio/Resposta") e a barra de progresso do painel lateral. Os botões **⚙** (Emitente) e **📡** (Envio/Resposta) ficam no cabeçalho da grade de notas, ao lado do ☰ de escolha de colunas. Dentro de Emitente/Resposta aparece **◀ Voltar às notas**.

## Fase 186 — Cadastro de produtos: filtro por cliente
O filtro dependia de marcar a caixa "Só produtos de…" e o cliente vinha pré-selecionado (o primeiro da lista), o que dava a impressão de filtrar errado. Agora: nenhum cliente vem pré-selecionado; clicar num cliente na aba **Clientes** já marca o filtro e volta para os produtos; marcar a caixa sem cliente leva à aba Clientes; o rodapé diz "N produto(s) de <cliente>" ou "(todos os clientes)".

## Fase 187 — Setas em todas as grades; edição de item enxuta
- **Setas ↑ ↓ (e PageUp/PageDown/Home/End)** passeiam pelos registros de qualquer grade: vale para a última grade em que se clicou e age como um clique na linha vizinha (seleciona e carrega o registro). Telas com tratamento próprio (Produção, Cargas, itens da NFe) continuam como estavam; campos de formulário, janelas e calendário não são afetados. Código em `client/src/lib/setasGrade.js`.
- **Edição do item (diária e fixa):** ao entrar em edição, a faixa de calendário/apresentação/clientes recolhe para o formulário e a lista do dia caberem na tela; espaçamentos reduzidos e a linha de dicas virou "F5 salva · Esc cancela". Ao salvar/cancelar a faixa volta.

## Fase 188 — Cadastro de produtos remodelado
A edição do produto passou a usar a largura: seção "Produto" (ID, código, cliente, referência e as duas descrições em 2 linhas), "Preço e medidas", "Fiscal" e "Opções" lado a lado, e "Ingredientes e validade" em uma linha; a lista à esquerda ficou mais estreita. A aba Produtos do cliente mantém o formato enxuto. As setas ↑ ↓ passeiam pelos registros desta e de todas as grades (Fase 187).

## Fase 189 — Produtos: situação (ativos/inativos/todos) e inativar em lote
- A lista do cadastro abre só com **Ativos**; o seletor **Mostrar** (Ativos / Inativos / Todos) traz os inativos quando o usuário escolhe. O rodapé informa o que está listado.
- Nova coluna de caixas de seleção na lista (cabeçalho marca/desmarca todos os da lista) e botões **⛔ Inativar marcados (N)** e **✔ Ativar marcados**, com confirmação. Servidor: `POST /api/cadastros/produtos/ativo {ids, ativo}` e `GET /api/cadastros/produtos?situacao=ativos|inativos|todos`.

## Fase 190 — Shift/Ctrl + seta marca os produtos
Nas grades com coluna de marcação (lista de produtos), **Shift** ou **Ctrl** + ↑/↓ (e PageUp/PageDown) passeia pelos registros marcando a linha de onde saiu, as intermediárias e a de chegada. Em grades sem marcação, Shift/Ctrl continuam com o comportamento da própria tela.

## Fase 191/192 — Programação: setas trocam o cliente
↑ ↓ (e PageUp/PageDown/Home/End) trocam o cliente selecionado em qualquer ponto da tela de Programação — sem precisar clicar antes na lista; também com o foco na pesquisa (lá, Home/End movem o cursor). Não age com item em edição nem dentro de outros campos/menus. Clicar fora de uma grade solta a "grade ativa" das setas (Fase 187), para as setas não ficarem presas na última grade clicada.

## Fase 193 — Verificar possíveis problemas de programação
Convertido de `u_prg_conflitos` / `Verificarconflitosdeproduca1Click` (u_prg_diaria): menu **Programação › Verificar problemas de programação** e **Ações do dia ▸ Verificar possíveis problemas de programação** (também na janela da fábrica). Serviço `server/src/services/conflitos.js`, rota `GET /api/conflitos?de=&ate=` (até 31 dias, somente leitura), tela `client/src/screens/Conflitos.jsx`.
- **Regras do sistema antigo:** produto de produção *comum* tem que ser produzido no **mesmo dia** da entrega e o *especial* **1 dia antes** (diária: `data − producao_data`; fixa: `producao_dias`); item da fixa que **não consta na diária** (mesmo produto, hora e quantidade).
- **Conferências novas:** item sem hora, quantidade zero, sem preço, produto inativo/excluído, item duplicado, sem roteiro, produção sem turno/data, quantidade atípica (≥3× ou ≤⅓ da média dos últimos mesmos dias da semana), situação da empresa que não bate com os itens, empresa cancelada com itens, empresa ativa sem itens, fixa do dia não ativada, preço diferente do cadastro (informativo).
- Tela: período, filtros por gravidade/tipo/texto, **agrupar por empresa**, exportar CSV, imprimir; clicar na linha (ou **Abrir ▸**) abre a Programação diária na data e empresa do problema (como o clique da lista antiga).

## Fase 194 — Verificar problemas: sem roteiro opcional; "Abrir" posiciona exatamente
- "Item sem roteiro/motorista" deixou de ser conferido por padrão; marque **Incluir itens sem roteiro/motorista** na tela para ligar (a escolha fica salva no navegador). API: `&sem_roteiro=1`.
- **Abrir ▸** (ou clicar na linha) leva à Programação diária **na data e na empresa do problema** (pelo id do status), limpando o filtro de apresentação e a pesquisa de clientes e rolando a lista até a empresa; funciona também quando a tela já estava na mesma data.

## Fase 195 — Verificar problemas: "Abrir" posiciona no item
Além da data e da empresa, **Abrir ▸** (ou clicar na linha) agora seleciona e rola até o **item** da programação do problema. O serviço devolve `id_item` e `destino` em cada problema: `diaria` (aba Diária) ou `fixa` (aba Programação fixa, para "fixa fora do dia de produção"). Problemas só da empresa/situação, ou "fixa ausente da diária" (o item não existe na diária), abrem apenas a data e a empresa.

## Fase 196 — Dashboard sem valores em R$, com notas emitidas
- Removidos do painel todos os valores monetários (cartão "Valor programado" e rankings por valor). Os rankings agora são **"Produtos/Clientes com maior participação"**, em % da quantidade total do dia.
- Novo cartão **Notas emitidas** (`tb_nfe`, data de emissão = dia): quantidade de NF-e autorizadas, % autorizadas sobre as notas do dia, canceladas/devolvidas, pendentes/rejeitadas e variação vs ontem / semana passada. API: campo `notas` em `GET /api/dashboard`.

## Fase 197 — Dashboard: rolagem própria e produtos agrupados pelo nome
- O painel agora rola **dentro da área da tela** (`.db` com `overflow-y:auto`); antes crescia além da janela, a página inteira rolava e o rodapé (Host/Versão/Usuário) ficava no meio do conteúdo.
- "Produtos com maior participação" agrupa pela **descrição** (antes por código, e produtos diferentes com a mesma descrição apareciam repetidos, ex.: vários "PAO FRANCES 50GR").

## Fase 198 — Cadastro de produtos: marcar os sem uso há N meses
Botão **🕒 Marcar sem uso** com campo **Sem uso há [N] meses** (padrão 6, de 1 a 120). O botão **apenas marca** na lista os produtos ativos sem item na programação diária desde N meses atrás (a programação fixa não conta como uso); só marca os que aparecem na lista atual. Para inativar, o usuário confere e usa **Inativar marcados**. API: `POST /api/cadastros/produtos/sem-uso {meses, ids}` (confere só os ids listados na tela, com uma consulta no período; timeout de 60 s na tela). Produto recém-criado e ainda não programado também entra no critério.

Fase 200: o botão mostra "⏳ Marcando…" (desabilitado) e avisa enquanto busca.

Fase 199 (correção): o critério ignora a programação fixa — com ela, quase todo produto tinha alguma linha e nada era marcado.

Fase 201: a conferência de 'sem uso' ficou rápida — envia só os produtos da lista e consulta a diária uma vez (antes uma subconsulta por produto em toda a base travava), com limite de 60 s e mensagem de erro.

Fase 202: botão **↩ Reativar todos os inativos (N)** (aparece em Inativos/Todos): reativa de uma vez os inativos da lista atual, com confirmação — desfaz uma inativação em massa. Também dá para marcar e usar "Ativar marcados".

## Fase 203 — Aparência por usuário: modo escuro, tamanho da letra, mais temas e atalho na barra
- **Por usuário:** o tema fica em `tb_usuario_tema` (criada sozinha na primeira vez; `GET/PUT/DELETE /api/tema`) e é aplicado ao entrar, em qualquer computador. O navegador mantém uma cópia local para abrir já com as cores certas.
- **Modo claro/escuro** (inverte a página inteira; imagens, fundo e seletor de cor mantêm a cor original; na impressão sempre claro), **tamanho da letra** 90–130 % e **12 temas prontos** + cores livres (Ferramentas › Aparência).
- **Atalho 🎨** no menu do usuário (nome › Aparência, abaixo de "Trocar senha"): modo, letra e temas sem abrir a tela; "Mais opções…" abre a tela completa.
- A janela da fábrica (sem login de usuário) continua com o tema local do navegador.

Fase 204: o botão Aparência saiu da barra e foi para o menu do nome do usuário, abaixo de "Trocar senha".

## Fase 205 — Diária: quantidade fixa não é alterável
Na edição do item da diária o campo **Qtde fixa** fica sempre bloqueado e o servidor ignora `qtde_original` no `PUT /diaria/:id` (antes era editável em item vindo da programação fixa). Para mudar a quantidade do dia use **Extra** (`qtde_alterada`); a quantidade fixa só se altera na aba/tela da **Programação fixa**.

## Fase 206/207 — Programação diária: ordem escolhida pelo usuário (crescente/decrescente)
- **Clientes do dia:** botões **🕒 Entrega** (primeiro horário de entrega do dia, sem contar itens cancelados) e **Nome**; clicar de novo no botão ativo inverte (▲ crescente / ▼ decrescente). Horário mostrado antes do nome na ordem por entrega.
- **Itens do cliente:** clicar no cabeçalho **Entrega** (horário) ou **Descrição para expedição** ordena; clicar de novo inverte. Linha em edição não pula de lugar até gravar.
- Valores vazios (sem horário) ficam sempre no fim. A escolha fica salva no navegador (`lib/ordena.js`); padrão: entrega crescente. A ordenação é feita na tela, a API só entrega os dados.

## Fase 208 — NF-e à vista não envia duplicatas/fatura
Ao emitir, se **todas as duplicatas da nota vencem no dia da emissão** (cliente com 0 dia de vencimento — venda à vista), o JSON enviado à API **não leva `duplicatas`** (nem fatura); segue só a forma de pagamento. Isso evita rejeição da SEFAZ por cobrança em venda à vista. Qualquer parcela com vencimento posterior mantém a nota como a prazo (envia todas as duplicatas, como antes). As duplicatas continuam gravadas em `tb_receita` (financeiro interno). Regra em `ehAVista()` (`services/nfeJson.js`).

## Fase 209 — Demonstrativo/comanda impressos como no sistema antigo
Comanda e demonstrativo seguem o desenho da comanda do Delphi: título grande, `Responsavel:`, data por extenso grande (sem a linha "Data de Emissao:"), `Cliente:` com o nome grande, cabeçalho `Qtde / Descricao do produto / Vr Un. / Vr total` **com traço embaixo**, itens com quantidade inteira (`40`, não `40,0`) e descrição em 24 colunas (sem cortar). A coluna **Data** do demonstrativo só aparece quando as linhas são de dias diferentes. Vale para a impressão comum e para a térmica (mesmas linhas de texto).

## Fase 210 — Telas atualizam ao voltar para a aba (Auditoria e Dashboard)
As telas abertas ficam montadas (só escondidas); por isso a Auditoria mostrava o que carregou na 1ª abertura e só atualizava saindo e entrando. Agora `lib/useVisivel.js` avisa quando a aba volta a ser exibida: **Auditoria** refaz a busca (mesmos filtros e página; se virou o dia e o período era o dia aberto, passa para o dia atual) e **Dashboard** recarrega os números. Também corrigido: o "hoje" da Auditoria usava UTC e virava o dia às 21h; agora é a data local.

## Fase 211/212 — Diária: alterar item vai direto no Extra e as setas passeiam gravando
- Ao **alterar** um item já incluído (F3 / duplo clique / botão Alterar) o foco vai direto para **Extra** (item novo continua no horário).
- Com a edição aberta, **↑ ↓** passam para o item vizinho **mantendo o painel aberto**, com o foco no Extra do novo item. Se houve alteração, ela é **gravada automaticamente** antes de passar (sem perguntar); se a gravação falhar (validação), fica no item atual. Com alteração pendente as setas só passeiam a partir dos campos Extra/Cada (nos demais campos ficam com o campo). Clicar em outro item com alteração pendente continua perguntando.

## Fase 213/214 — Diária: itens mais ágeis (e correção das setas que não gravavam)
- **Gravar sem esperar:** ao gravar um item existente a tela já mostra o resultado e libera para continuar; a confirmação do servidor e a atualização da lista de clientes (pesada) acontecem em **segundo plano**, e várias gravações seguidas (passeando com as setas) são juntadas em **uma única** recarga da lista (500 ms). Item novo continua esperando o servidor (precisa do id e dos cálculos). Ações do menu (cancelar, ajustar preço…) agora recarregam itens e lista **em paralelo** em vez de uma depois da outra.
- **Correção (Fase 212):** passando de item com ↑ ↓ logo depois de digitar no Extra, o valor digitado **não era gravado** (o campo numérico só entrega o valor ao perder o foco). Agora o campo perde o foco, grava e então passa ao vizinho.
- Visual da grade/painel mantido, sem mudanças.

## Fase 215 — Campos numéricos recalculam a cada tecla
O campo numérico da Diária/Programação fixa (Extra, Preço, Cada, Qtde…) passa o valor ao formulário **enquanto se digita** (antes só ao sair do campo). Total do item, valor total e a linha da grade mudam imediatamente; o texto digitado não é mexido até sair do campo.

## Fase 216 — Diária (edição) com as cores do sistema antigo + zoom sem faixa vazia
- Painel de edição da Diária no padrão do Delphi: **vermelho** em Data, Hora, Produto, Descrição para expedição e Extra; **amarelo** em Descrição original, Descrição da comanda, Qtde fixa, Preço, Cada, Valor total, Produção data e Itinerário; texto preto em **negrito** (descrições 15 px, números 14 px). Classes `leg`, `leg-v`, `leg-a`.
- **Tamanho da letra** (Aparência): a altura da janela compensa o zoom (`--zoom`); antes, com 90 %, sobrava uma faixa vazia embaixo e o rodapé subia.

## Fase 217 — Diária: total ao abrir, fonte do Delphi e sem linha amarela de "novo item"
- **Valor total** do item aparece ao abrir (é sempre calculado de Qtde fixa + Extra × Preço ÷ Cada; antes ficava 0,00 até mexer em algum campo).
- Fonte dos campos do item no tamanho do sistema antigo (**14 pt negrito ≈ 18,7 px**); o painel cresce junto (campos de 34 px).
- A linha amarela de "novo item" (`*`) na grade só aparece enquanto se inclui um item (F2); fora disso some.

## Fase 218 — Diária: cabeçalho do dia em painel lateral; calendário e clientes sempre visíveis
- Data, relógio, situação do dia (normal/alterado/nada/cancelado), **Ações do dia** e **Fechar** saíram da faixa do topo e foram para um **painel ao lado** (entre a lista de clientes e "Empresa selecionada"): ganha-se uma linha inteira para a grade e o painel de edição. A lista de clientes ficou mais estreita para isso.
- Calendário, Apresentação e Clientes **não somem mais** durante a edição do item (antes ficavam escondidos assim que se mexia em um campo).

## Fase 219 — Diária: a edição do item continua aberta ao trocar de cliente
- O painel de edição do item **permanece aberto** ao passar de um cliente para o outro (clique ou setas), com o foco no Extra do item do novo cliente; o usuário esconde quando quiser em **Mostrar/Esconder item** (a escolha vale para os próximos clientes).
- Com alteração pendente, clicar em outro cliente **grava** o item antes de trocar (se a gravação falhar por validação, fica no cliente atual). A atualização pendente da lista é feita ao sair do cliente.

## Fase 220 — Diária: abas na lateral esquerda, na vertical
As abas **Programação diária / Programação fixa / Reclamações** saíram da linha acima da grade e ficam na **lateral esquerda, na vertical** (texto de baixo para cima, como no sistema antigo), ganhando uma linha inteira para a edição e a grade.

## Rodar com Docker
1. `cp server/.env.example server/.env` e preencha (`DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `NFE_*`, `SESSION_SECRET`). Dentro do container, `localhost` é o próprio container: use o IP do MySQL na rede (ex.: `192.168.15.10`) ou, se o MySQL estiver no mesmo servidor do Docker, `host.docker.internal`.
2. `docker compose up -d --build` — sobem **api** (5071, interna) e **app** (5072, o front + proxy `/api`). Acesse `http://<servidor>:5072`.
3. Atualizar versão: `git pull && docker compose up -d --build`. Logs: `docker compose logs -f api`.
4. Chaves, layouts, certificado A3 e XMLs ficam no volume `dados` (sobrevivem às atualizações). Para a pasta de XML/PDF usar um caminho do host, troque o volume por um *bind mount*.
5. O **agente de impressão** continua rodando no Windows (fora do Docker); aponte `AGENTE_URL`/`AGENTE_TOKEN` no `.env`. Pasta de rede dos XMLs (`NFE_ARQUIVOS_DIR`) precisa estar montada no container para a API enxergá-la.

## Fase 539 — Reajuste de preços só para clientes ativos

- Em Outros › Reajuste tabela de preços a lista mostra só clientes **ativos** (`tb_clientes.ativo <> 'INATIVO'`) e o servidor recusa aplicar/cancelar reajuste em cliente inativo.

## Fase 538 — Outros › Reajuste tabela de preços (u_reajuste)

- Tela como a do sistema antigo: clientes à esquerda (com busca), **Índice de reajuste (%)** e botões no meio, tabela do cliente à direita (código, descrição, preço, cada, un; com o índice digitado mostra a coluna **Reajustado** como prévia).
- **Aplicar o reajuste na tabela atual:** `preco = preco × (1 + índice/100)` em todos os produtos do cliente (`tb_produtos.id_cliente`), com confirmação. **Cancelar o reajuste aplicado**, **Imprimir tabela atual / com reajuste** (A4, "TABELA DE PREÇOS ATUAL" / "REAJUSTADA") e **Exportar** (Excel; com o índice digitado inclui o preço reajustado).
- **Diferença para o antigo:** cada aplicação é registrada em `tb_reajuste_precos` (criada sozinha) e o cancelamento devolve o **preço anterior exato** (só dos produtos cujo preço não mudou depois). O antigo dividia pelo índice digitado, e errava com índice de um dígito (5 → ÷1,5) e deixava centavos de diferença. Reajuste feito no sistema antigo (sem registro): o Cancelar pede o índice e divide por `1 + índice/100`.
- Aceita índice de -90% a 500% (negativo = redução), 3 casas. Todas as gravações passam pela auditoria.
- Testado com MySQL (MariaDB) de teste: aplicar, prévia, cancelar preservando alteração manual, cancelar sem registro e exportar.

## Fase 537 — Agente 1.9.1: impressão por imagem sem a janela "Preparando trabalho de impressão..."

- A impressão por imagem do driver do Windows (DANFE em A4 e etiquetas) usava o controlador padrão do .NET, que abre na tela a janela "Preparando trabalho de impressão..." com "Cancelar impressão"; no DANFE (A4, imagem grande) ela ficava aberta e atrasava o envio. Agora usa `StandardPrintController` (sem janela). O nome do trabalho na fila continua `PaesEtiqueta-xxxx` (é o mesmo para DANFE e etiquetas).
- **Atualize o agente** (1.9.1) nos computadores que imprimem (reinstale pelo sistema: Ferramentas › Instalar agente de impressão).

## Fase 536 — Aviso de servidor lento/instável e comandas que ficavam em branco

- **Causa provável:** em Faturamento, se a consulta das comandas do item falhava (API reiniciando, banco ocupado), a tela trocava a lista por "Nenhuma comanda" sem avisar; ao refazer a consulta, as comandas voltavam.
- Agora a lista **mantém o que tinha**, mostra "Não foi possível carregar as comandas agora — tentando de novo…" e repete a cada 4 s.
- Faixa no topo (`AvisoConexao`): amarela "servidor respondendo devagar" (pedido > 5 s) e vermelha "sem resposta do servidor… aguarde"; ao normalizar (checagem de `/api/health` a cada 4 s) mostra "Conexão normalizada" e a tela de Faturamento recarrega sozinha.
- `api.js`: leituras (GET) repetem uma vez sozinhas em erro de rede/502/503/504; tempo máximo de espera (90 s leitura, 180 s demais) em vez de esperar para sempre. Lógica em `lib/conexao.js` (testada).
- Servidor: pedidos com mais de 3 s (`LENTO_MS`) ou erro 5xx vão ao log como `[lento] ...` com o estado do pool do banco, para achar a causa (`docker logs paes-backend | grep lento`).

## Fase 535 — `./atualiza` no servidor com serviços `paes-backend`/`paes-frontend`

- Detecta os serviços `paes-backend`/`paes-frontend` (node em Docker, código em `~/apps/paes`) e, se existir `~/atualizar-paes`, executa esse script e confere `/api/health`. Sem o script, usa o modo systemd genérico (reinicia as unidades encontradas).

## Fase 534 — `./atualiza` também para servidor sem Docker

- `./atualiza` detecta sozinho o modo: Docker (se houver containers do projeto) ou systemd (`paes-api`/`paes-app`, node direto). No modo systemd faz `git pull`, `npm ci` no servidor e no cliente, `vite build` e só então reinicia os serviços, conferindo `/api/health`. `--systemd` e `--docker` forçam o modo; `--logs` usa o `journalctl` no modo systemd.

## Fase 533 — Script `./atualiza`

- Na raiz do projeto: `./atualiza` faz `git pull`, recompila o Docker, sobe e confere `/api/health` (avisa se o banco não conectou). `./atualiza --local` usa o `docker-compose.local.yml` (banco em 127.0.0.1 do próprio computador; `touch .modo-local` fixa esse modo), `--forcar` recompila sem cache, `--logs` mostra o log da API, `--simula` só mostra os comandos. Usa `sudo` sozinho se o usuário ainda não está no grupo `docker`.

## Fase 532 — AppBakery Tray (programa de bandeja para os terminais Windows)

- Nova pasta `tray-app/` (.NET 8): ícone na bandeja (verde/amarelo/vermelho) que monitora o servidor da rede local e o agente de impressão, explica de que lado está a falha, abre o sistema numa janela própria (WebView2) no primeiro endereço que responder e troca sozinho se ele cair. Detalhes e como gerar o `.exe`: `tray-app/README.md`. O `.exe` sai do GitHub Actions (`tray-app.yml`) ou do `publicar.bat`.
- A lógica (`Core/`) tem autoteste e versão de console que roda no Ubuntu: `cd tray-app/Cli && dotnet run -- --teste`. A janela da bandeja (`Tray/`) só compila/roda no Windows e **ainda não foi compilada nem executada**.

## Fase 531 — Agente de impressão 1.9.0: vários endereços do sistema (funciona sem internet)

- O agente se conecta ao sistema pelo endereço gravado nele (antes só um, normalmente `https://paes.x-star.com.br`, pelo túnel da Cloudflare): sem internet esse endereço não abre e as impressões vindas do sistema falham. Agora o campo **Endereço(s) do sistema** (página do agente, `http://127.0.0.1:9101`) aceita vários, separados por espaço — ex.: `http://192.168.10.50:5072 https://paes.x-star.com.br`. O agente usa o que responder e, se um cair, passa ao próximo sozinho (rede local sem internet; domínio fora da empresa). Todos entram em "Origens permitidas".
- O instalador do computador das impressoras grava o endereço pelo qual o administrador abriu o sistema: para já sair com a rede local, abra o sistema por `http://192.168.10.50:5072` antes de baixar o instalador.
- **Atualize o agente** (1.9.0) em cada computador de impressão.

## Fase 530 — Falta de internet: menos espera e como deixar o sistema 100% na intranet

- O ícone do WhatsApp (sondagem a cada 30 s por tela aberta) esperava até 25 s pelo servidor Evolution; sem internet isso empilhava conexões e consultas de DNS. Agora a sondagem espera 4 s e, se falhar, não tenta de novo por 45 s (`status({ rapido: true })`). As demais ações do WhatsApp mantêm 25 s. `UV_THREADPOOL_SIZE=16` na imagem: resoluções de DNS que demoram não seguram mais o login (hash de senha), arquivos e compressão.
- **Intranet**: sem internet, quem usa `https://paes.x-star.com.br` (túnel Cloudflare) fica sem sistema, e o agente de impressão (conexão com o sistema) também. Use o endereço do servidor na rede local (ex.: `http://192.168.10.50:5072`) nos terminais e no agente: página do agente (`http://127.0.0.1:9101`) › Conexão com o sistema › Endereço do sistema; e em Origens permitidas inclua o mesmo endereço.

## Fase 529 — Programação cancelada: seleção não vira amarelo

- Itens de uma programação cancelada (linha preta, texto vermelho) selecionados ou em edição ficavam amarelos, parecendo ativos. Agora mantêm a linha escura (preto um pouco mais claro, texto vermelho) e a seleção aparece por um contorno claro em volta da linha (e no indicador ▶/✎). Só CSS (`styles.css`).

## Fase 528 — Pasta do .env já preenchida e botões do arquivo XML reorganizados

- A pergunta do 📂 Buscar XML e o campo de Configurações › NF-e já vêm preenchidos com a pasta do servidor (`XML_ANTIGOS_DIR` do `server/.env`; sem ela, `/home/sanches/levpao`, a mesma que o compose monta). A pasta salva na tela tem prioridade. `GET /nfe/xml-pasta` devolve `{ pasta, padrao }`. O compose não sobrescreve mais `XML_ANTIGOS_DIR` (vale o `server/.env`); a montagem usa a variável do `.env` ao lado do compose ou o padrão.
- Dados da nota › Arquivo XML (sistema novo): o campo de caminho ocupa a linha inteira e os botões (Buscar XML no servidor, Anexar XML, Registrar na API, Refazer pela API) vão para uma linha logo abaixo. Texto dos botões centralizado (o "Anexar XML" ficava desalinhado por ser `label`).

## Fase 527 — Pasta principal dos XMLs no servidor (varre as subpastas, configurável)

- Substitui o botão de escolher pasta no computador (removido). **📂 Buscar XML no servidor (pasta)**: informe a pasta principal do servidor (ex.: `/home/sanches/levpao`) e o app varre ela e todas as subpastas (até 8 níveis) procurando o XML pela chave da nota; prefere o `…-nfe.xml` a eventos. Também aceita o caminho completo de um arquivo.
- **Configuração permanente**: Configurações › NF-e › "Pasta principal dos XMLs no servidor" (Salvar pasta). Guardada junto dos XMLs do app (volume do Docker), vale para sempre e tem prioridade sobre `XML_ANTIGOS_DIR`. É usada pelo botão com campo vazio e pela busca automática quando o DANFE falha. `GET/PUT /nfe/xml-pasta`.
- No Docker a pasta ainda precisa estar montada (`XML_ANTIGOS_DIR` no docker-compose, padrão `/home/sanches/levpao`).

## Fase 526 — Buscar o XML no servidor (caminho colado ou pela chave)

- Detalhe da nota › **📂 Buscar XML no servidor**: cole o caminho completo do XML (ex.: `/home/sanches/levpao/Arqs/NFe/202007/NFe/<chave>-nfe.xml`) ou deixe vazio para o app procurar pela chave da nota. O XML passa pela mesma validação do 📎 Anexar XML (chave, CNPJ, protocolo). `POST /nfe/:id/xml-caminho`.
- Só lê dentro das pastas liberadas: `XML_ANTIGOS_DIR` (padrão `/home/sanches/levpao`), a pasta da API e a do app. No Docker a pasta é montada somente leitura **no mesmo caminho** (docker-compose.yml); para outra pasta, ponha `XML_ANTIGOS_DIR=/outra/pasta` num arquivo `.env` ao lado do docker-compose.yml.
- DANFE indisponível: a busca automática agora tenta primeiro o servidor (pela chave) e só depois o N: pelo agente; informa o que achou ou, se não achou, tudo o que tentou.
- Caminho do Windows (N:\…, C:\…) não é lido pelo servidor: nesse caso use 📎 Anexar XML.

## Fase 525 — DANFE indisponível: o app procura o XML e informa

- Ao pedir o DANFE de uma nota e ele falhar, o app agora procura sozinho o XML no caminho do sistema antigo (N:), pelo agente de impressão, e informa o resultado: **achou** (anexa à nota; em impressão direta já imprime de novo, senão pede para clicar em DANFE outra vez) ou **não achou** (mostra o caminho tentado, o motivo e o que fazer: 📎 Anexar XML, pedir ao contador/cliente ou baixar na SEFAZ pela chave). Também vai para o Log e a auditoria. Notas sem caminho do sistema antigo recebem o aviso com os próximos passos. Só para DANFE de uma nota (não em lote).

## Fase 524 — Trazer o XML do N: (sistema antigo) para a nota

- Nota emitida no sistema antigo sem DANFE: o servidor roda em Docker e não enxerga o `N:`, então o XML apontado em "Arquivo XML (sistema antigo, N:)" não era lido. Novo botão **📂 Buscar deste caminho** (ao lado de Anexar XML): o agente de impressão deste computador lê o `*-nfe.xml` desse caminho (`POST /ler` no agente 1.8.0, só pastas liberadas) e o app o anexa pela mesma validação do 📎 Anexar XML (chave, CNPJ, protocolo).
- Os botões **Gravar** dos campos de caminho só habilitam quando o texto do campo é alterado (gravam o caminho, não o arquivo).
- **Reinstale/atualize o agente** (agente-impressao 1.8.0) no computador que enxerga o N:.

## Fase 523 — Motivo real dos erros da API

A API devolve `{ erro, detalhe, erros[] }` nos HTTP 500/422 (certificado, XSD, SEFAZ fora). `detalheDoErro` anexa ao log "— Detalhe: …"; antes só `erro` aparecia ("Erro interno ao emitir a NF-e.").

## Fase 522 — Diferença de ICMS: total da nota = o que a complementar leva

Na análise, `difBase/difIcms` da nota somam só os itens COMPLEMENTAR/COMPLEMENTAR_CST com ICMS a menos; o ICMS a mais (itens A_MAIS) vai em `aMais` e nos totais. Antes somava tudo com sinal (ex.: NF 71561: +26,85 −27,30 = −0,45) e não batia com o DANFE da complementar (26,85).

## Fase 521 — Auditoria dos relatórios emitidos

`GET_RELEVANTE` (services/auditoria.js) agora inclui `/api/nfce/relatorio*`, `/api/nfe/diferenca-icms*`, `/api/nfe/devolucoes/conferencia`, `/api/pdv/relatorio|caixas`, `/api/alteracoes` e qualquer `.xlsx/.pdf/.csv`; a trilha guarda `qtd_linhas/notas/itens` do relatório. No navegador: `imprimirHtml` registra "Imprimiu relatório/documento" e a exportação CSV de tributos registra "Exportou tributos (CSV)".

## Fase 520 — Complementar para cadastro CST 00 e "Complementar + contador (CST)"

`POST /nfe/complementar-icms` usa a análise da tela (`analise: true`): entram os itens COMPLEMENTAR/COMPLEMENTAR_CST com ICMS a menos (devido por `devidoGeral`: CST 20 ou 00). Item COMPLEMENTAR_CST sai com o CST correto do cadastro (CST 20 sem redução seria inválido). Antes só CST 20 gerava, então com o cadastro novo em CST 00 nada era liberado.

## Fase 519 — Andamento da autorização em lote

A tela NFe envia uma nota por requisição a `/nfe/autorizar` e mostra barra "N de M" com tempo restante estimado e um aviso fixo; a primeira falha interrompe o lote (mesma regra do servidor).

## Fase 518 — E-mail só para a cópia (contabilidade)

O botão Enviar exigia alguém marcado em "Para". Agora basta um destinatário em Para, Cc ou Cco; sem "Para", o servidor promove o Cc (ou o Cco) a destinatário (`promoveCopias`).

## Fase 517 — Complementar de nota com item inconsistente

A seleção na tela Diferença de ICMS passa a depender dos ITENS (ao menos um item COMPLEMENTAR/COMPLEMENTAR_CST com cadastro CST 20), não da ação da nota (que fica na pior ação, ex.: CADASTRO). A geração só inclui itens com ICMS a menos. Removidas as menções a homologação dos textos da tela e da mensagem.

## Fase 516 — Diferença de ICMS mostra o id da tributação

A análise devolve `idTributo`, `tributoDescricao`, `redBCadastro` e `redAliqCadastro` por item (tela e Excel).

## Fase 515 — Diferença de ICMS: corrige falsos positivos da fase 514

O CFOP não decide mais a ação (a nota usa 5102/6102 conforme o cliente; o cadastro tem 5101). Produto CST 20 sem `red_b_c_icms` (cai na `red_aliq`=100 e a base some) vira ação CADASTRO, em vez de "ICMS a mais".

## Fase 514 — Diferença de ICMS: ação sugerida por nota

`GET /nfe/diferenca-icms?analise=1` (e `/xlsx`) compara o XML autorizado com o cadastro de tributos atual: ICMS a menos/a mais (CST 20 e 00), CST e CFOP (1º dígito ignorado). Classifica cada item/nota em COMPLEMENTAR, COMPLEMENTAR_CST, CONFERIR_CST, A_MAIS, DEVOLVER ou JA_DEVOLVIDA. É só sugestão; a geração de complementares continua só para CST 20 a menos e sem `analise`.

## Fase 513 — Exportar tributos em Excel

`GET /api/tributos/exportar?formato=xlsx|xls` (todas as colunas de tb_tributos, aba "Tributos"); o botão Exportar da tela vira um menu com .xlsx, .xls (biff8) e o CSV de antes.

## Fase 512 — Coluna "Complementar" no relatório

`relatorioDiferencaIcms` devolve `complementar {id, numero, status}` (tb_nfe_referencia × tb_nfe.nfe_finalidade = 2, não cancelada). A tela mostra o estado e bloqueia a seleção das já emitidas.

## Fase 511 — Datas da complementar em horário de Brasília

O gerador usava `toISOString()` (UTC): depois das 21h de Brasília a emissão já virava o dia seguinte e a saída dois dias depois. Agora `data_emissao` = dia de Brasília em que foi gerada e `data_saida` = esse dia + 1. Complementares PENDENTES geradas antes devem ser geradas de novo (refaz a PENDENTE).

## Fase 510 — Relatório mostra o total declarado no XML

`totaisIcmsDoXml` (ICMSTot vBC/vICMS) por nota na tela e no Excel, para conferir com o DANFE e com os valores gravados no item.

## Fase 509 — Rejeição 267 evitada antes do envio

`errosAmbienteDaReferencia`: na complementar/devolução, se a chave referenciada pertence a uma nota do sistema autorizada em OUTRO ambiente (`nfe_ambiente`; vazio = produção), a autorização é barrada com a explicação, sem enviar. Chave que não existe em tb_nfe não é barrada.

## Fase 508 — Saída da complementar = emissão + 1 dia

`umDiaDepois(dhEmi)` define `dataSaidaEntrada` das notas com `nfe_finalidade = 2`; o gerador também grava `data_saida` = amanhã. As demais notas seguem com a regra da 507 (saída nunca antes da emissão).

## Fase 507 — Saída nunca antes da emissão (rejeição 506)

`saidaNaoAnteriorEmissao` em `montaJsonNfe`: se `data_saida + hora_saida` for menor que o `dhEmi` enviado, vai o `dhEmi`. A complementar copiava a hora de saída da original (ex.: 13:47) com emissão de agora (19:05).

## Fase 506 — Item mínimo na complementar

A API recusou (HTTP 400) item com quantidade/valor zero ("Item 1: quantidade deve ser maior que zero"). `montaJsonNfe` envia, na complementar, quantidade 1 e valor R$ 0,01 (vNF 0,01); base/ICMS continuam a diferença gravada. `NFE_COMPL_ITEM_ZERO=true` restaura zero se a API passar a aceitar. **Confirmar com o contador** se o R$ 0,01 é aceitável.

## Fase 505 — Detalhe dos campos no erro 400 da API

`detalhesApi(doc)` junta as listas de erros que a API devolve no HTTP 400 e acrescenta "— Campos: …" à mensagem (o corpo completo já ia no evento ERRO TRANSMISSAO).

## Fase 504 — Numeração × ambiente da API

`ocupado()` ignora o documento da API cujo ambiente (`documento.ambiente|tipoAmbiente|tpAmb`) difere do ambiente atual; se a API não informa o ambiente, continua tratando como ocupado e o erro "30 números seguidos" mostra a resposta bruta da API para diagnóstico.

## Fase 503 — Regerar complementar PENDENTE

`POST /nfe/complementar-icms` apaga e refaz a complementar PENDENTE da mesma original; só pula quando já existe emitida (autorizada/rejeitada não cancelada).

## Fase 502 — Autorização não recalcula a complementar

`autorizaUma` recalculava os itens pelo tributo (`gravaItem`) antes de validar; com qtde 0 isso zerava base/ICMS da complementar. Agora pula o recálculo quando `nfe_finalidade = 2`, e `gravaItem` também não recalcula esses itens. Complementares PENDENTES geradas antes (fases 499–501) têm o item zerado: apagar e gerar de novo.

## Fase 501 — Correção da geração da complementar

`red_aliq` não é coluna de tb_nfe_itens (vem do join com tb_tributos na leitura); a cópia do item só altera colunas existentes (`icms_red_base_calculo` etc.).

## Fase 500 — Complementar só das notas selecionadas

`POST /nfe/complementar-icms` exige `ids` (ids das notas originais, vindos do relatório) e gera apenas essas; a tela tem caixa por nota e "selecionar todas" (nada vem marcado por padrão).

## Fase 499 — NF-e complementar de ICMS (PENDENTE)

`POST /nfe/complementar-icms {inicio, fim, produtos}` (só SANCHES): para cada nota do relatório de diferença cria tb_nfe PENDENTE copiando a original (mesmo CFOP e CST), `nfe_finalidade = 2` (coluna criada sozinha), forma de pagamento 90, itens com qtde/preço/valor 0 e `icms_base_calculo`/`icms_valor` = diferença, `red_aliq` = redução devida, `tb_nfe_referencia` com a chave original e evento `COMPLEMENTAR` na original. Pula nota que já tem complementar não cancelada. `montaJsonNfe` envia `finalidade: 2` + `documentosReferenciados`; `validaParaAutorizar` dispensa qtde/valor e exige a chave. A autorização continua manual pela tela NFe — testar em HOMOLOGAÇÃO (a API e a SEFAZ podem exigir ajustes de layout).

## Fase 498 — Diferença de ICMS busca o XML na API

O relatório pegava o XML só do disco (`arqApp`+`paraLocal`) e marcava "sem XML" quando o arquivo não estava no servidor. Agora usa disco e, se faltar, `buscaArquivo` (API → pasta da API → pela chave), 4 em paralelo; a cópia baixada fica guardada.

## Fase 497 — Relatório de diferença de ICMS (base para nota complementar/estorno)

Erro de cálculo da redução de base (CST 20) destacou ICMS a menos. `services/diferencaIcms.js` lê o XML autorizado de cada nota do período e compara `vBC/vICMS` com o devido (`reducaoIcmsNfe` do tb_tributos do produto, alíquota do tributo). `GET /nfe/diferenca-icms?inicio&fim&produtos` e `/xlsx` (abas "Por nota" e "Por item"); tela Outros › Diferença de ICMS. Somente leitura. A emissão da NF-e complementar (finalidade 2) NÃO foi implementada: depende do layout do contador e do suporte da API (testar em homologação).

## Fase 496 — Abrir a nota em nova aba

"↗ Abrir nota" (eventos da NFe) abre `/?nfe=NÚMERO` em nova aba; o App tira o parâmetro da URL, abre a tela NFe e ela já pesquisa por "NFe nº" (sessão por cookie vale na nova aba). Sem número (nota pendente) usa a consulta em janela.

## Fase 495 — Abrir a nota da devolução a partir dos eventos

O evento de devolução (na original) e a autorização trazem `idNotaRef`; a tabela de eventos mostra "↗ Abrir nota", que fecha os eventos e abre a nota em consulta (somente leitura), sem mexer no filtro/lista da NFe.

## Fase 494 — Número da NF no evento de devolução

A tela de eventos troca, na leitura, "Nota de devolução 77288 gerada" por "Nota de devolução gerada: NF 71786/1 · AUTORIZADA" (ou "ainda sem número" / "nota excluída"). Vale para eventos antigos, sem alterar o banco.

## Fase 493 — Conferência de devoluções (original ↔ nota de devolução)

Diagnóstico nos dados reais: a original virava DEVOLVIDA assim que a devolução era criada (PENDENTE) e nunca voltava se a devolução fosse cancelada/excluída; o evento mostrava o id interno e não o nº da NF.
- Cancelar ou excluir a nota de devolução faz a original voltar a AUTORIZADA (se não houver outra devolução autorizada/pendente), com evento `DEVOLUCAO DESFEITA`.
- Botão "Voltar para AUTORIZADA" na nota DEVOLVIDA sem devolução autorizada/pendente (`POST /nfe/:id/desfazer-devolvida`).
- Autorização da devolução registra na original o evento "Devolução autorizada: NF nº".
- `GET /nfe/devolucoes/conferencia[?todas=1]`: situação OK / SEM_DEVOLUCAO / NAO_AUTORIZADA / VALOR_DIFERENTE / DUPLICADA / PENDENTE.

## Fase 492 — Status DEVOLVIDA no banco e na pesquisa por número

O banco passou a ter `status_e = 'DEVOLVIDA'`, mas o filtro "Devolvidas" mandava `DEVOLVIDO` e a **busca pelo Nº da NFe** só olhava autorizadas/canceladas/inutilizadas — por isso a 71591 não aparecia (mesmo existindo no DBeaver). Agora: filtro e devolução total usam `DEVOLVIDA`; todas as leituras (filtros, busca por número, dashboard, devolução/WhatsApp, relatório de NFEs) aceitam **também o nome antigo `DEVOLVIDO`** (`comDevolvida()` em routes/nfe.js), e a busca por número inclui devolvidas. Para padronizar as notas antigas: `update tb_nfe set status_e = 'DEVOLVIDA' where status_e = 'DEVOLVIDO';` (só se a coluna aceitar o valor).

## Fase 491 — "DEVOLVIDA" na tela (sem mexer no banco)

`rotuloStatus()` (client/src/lib/nfeCampos.js) mostra `DEVOLVIDO` como **DEVOLVIDA** na grade e no cabeçalho da NFe, nas listas de status e nas janelas da NFe fiscal. O valor gravado em `tb_nfe.status_e` **continua `DEVOLVIDO`**: renomear no banco exigiria migrar os dados e mexer em tudo que lê esse valor (relatórios, dashboard, devolução, o sistema antigo em Delphi se ainda ler a mesma tabela). Se for desejado, é uma fase à parte.

## Fase 490 — Relatório de NFEs: nota devolvida aparece na pesquisa por número

O relatório só listava `status_e = AUTORIZADA`; uma nota com devolução total (`DEVOLVIDO`, ex.: 71591) sumia mesmo pesquisando o número. Agora, **quando há Nº da NF-e informado**, entram também as DEVOLVIDO (grade mostra "NNNNN (DEVOLVIDA)", a receber = 0, Excel ganha a coluna "Situação da NF"). Sem número o relatório segue só com as autorizadas (devolvidas não entram na cobrança).

## Fase 489 — Cadastro de produtos: "Linha de produção" marcada por padrão

Produto novo (Incluir) já abre com `produto_producao = True`; para mercadoria o usuário desmarca. Só vale para cadastros novos — produtos existentes não mudam.

## Fase 488 — Fixa: regra do especial também ao alterar item gravado

A fase 487 só reaplicava a regra ao trocar produto ou hora; em um item já gravado (F3 Alterar) nada mudava na tela. Além disso, ao escolher o produto o `editar` recebia `producao_dias` na mesma edição e a regra era pulada. Agora `aplicaRegraFixa()` (client/src/lib/rules.js, testada) reaplica a regra em qualquer edição (produto especial e de produção → 1 dia antes e turno pelo dia da entrega), e redigitar o mesmo código também. Se o usuário escolher turno/dia de produção à mão, esse item não é mais sobrescrito (só mexer no select de turno/dia marca `turnoManual` no rascunho; não vai ao servidor; trocar o produto volta ao automático).

## Fase 487 — Programação fixa: regra de produção dos produtos especiais

Produto **especial e de produção** na fixa: `producao_dias = 1` (um dia antes) e `producao_turno` pelo dia da semana da ENTREGA — domingo e segunda → **2º turno**; terça a sábado → **3º turno** (`producaoEspecialFixa()` em rules.js do servidor e do cliente). Aplicado: ao digitar produto/hora no item da fixa (turno/dias escolhidos à mão continuam valendo); na criação pelo servidor (se o turno não vier); em "Ajustar de segunda a sexta/todos os dias" (cada dia recebe o seu turno); e em "Incluir no dia seguinte" (itens especiais do dia novo são reajustados). Itens já gravados na fixa **não** são alterados. Produtos não especiais seguem a regra antiga (mesmo dia; turno pela hora).

## Fase 486 — Relatório de NFEs: paginação

Desenhar milhares de linhas travava o navegador. A grade mostra uma página por vez (padrão 100; 50/100/200/500), com « ‹ › » e "Mostrando a–b de N"; volta à página 1 ao mudar filtro, ordem ou tamanho. Os dados continuam vindo inteiros do servidor (totais, impressão e Excel usam todas as notas); só a renderização foi limitada.

## Fase 485 — Relatório de NFEs: Nº da NF-e ignora o período

Com "Nº da NF-e" preenchido o servidor não filtra por data (`/api/nfs/relatorio?...&nfe=`), a tela avisa ("o período está sendo ignorado") e desabilita De/Até; a impressão indica "todas as datas". Limpando o número, o período volta a valer.

## Fase 484 — Campo de data que não trava ao digitar (relatórios de NFEs/NFC-e)

Ao digitar o ano num `<input type="date">`, o navegador devolve datas "válidas" a cada dígito (0002-…, 0020-…); o relatório consultava todas e renderizava milhares de linhas ("Página sem resposta"). Novo `components/CampoData.jsx`: guarda o rascunho e só avisa o pai com data completa e ano 1990–2100; ao sair do campo volta à última data boa. Usado em RelatorioNfes e RelatorioNfce (os demais campos de data do sistema ainda usam o input direto). Teste: `client/src/lib/campoData.test.js`.

## Fase 483 — Relatório de NFEs: filtro por Nº da NF-e

Campo "Nº da NF-e" no quadro Período: aceita `70731`, faixa `70731-70750` ou lista `70731, 70735`. Combina com o período, o cliente e a situação (`&nfe=` em `/api/nfs/relatorio` e no xlsx; `filtroNfe()` em services/nfsConfirmadas.js).

## Fase 482 — Relatório de NFEs: filtro por situação

Botões segmentados **Todas | ✔ Confirmadas | ✖ Não confirmadas** na barra do relatório. O filtro vai ao servidor (`/api/nfs/relatorio?...&situacao=sim|nao`), então os totais, a impressão (que indica o filtro) e o Excel acompanham.

## Fase 481 — NF-e CST 20: redução de base coerente (pão francês, carga efetiva 7%)

Problema: no tributo do pão francês (CST 20, 18%, "Red. base (cálc.)" 61,11%, cBenef SP020030) o campo "Red. ICMS NF-e" estava em 100. A montagem do JSON usava ESSE campo como `percentualReducaoBcIcms` (99,99%) e recalculava a base: DANFE com base R$ 0,10 e ICMS R$ 0,02 em vez de base 406,17 e ICMS 73,11 (7,0% de 1.044,42). Agora `reducaoIcmsNfe()` (geraFatura.js) devolve a redução de cálculo quando preenchida e só então "Red. ICMS NF-e"; vale para NF-e (consulta dos itens), NFC-e e a auditoria de tributos. Rótulos/dicas dos dois campos explicam a regra. **Notas já autorizadas com a base errada não mudam** — ver com o contador (NF-e de substituição/ajuste fiscal conforme o caso).

## Fase 480 — Leitura de NFs confirmadas: planilha de crédito (valor de face)

Segunda estrutura do banco: `Tipo do Crédito | Número | Valor de Face (em Reais) | Vencimento Crédito` (várias abas, rodapé de texto ignorado). O valor de face já é o **líquido** (nota × 0,88, conferido nas notas 71145 e 71316 da tela); o bruto vem do valor da nota no banco e o desconto é a diferença. Reconhecida pelo cabeçalho, como a de duplicatas (fase 478/479).

## Fase 479 — Leitura de NFs confirmadas: zeros à esquerda

Na planilha do banco o Nº da duplicata vem como `000070156`. Se a célula for texto, a NF agora é normalizada para `70156` (senão a nota não era localizada). Teste com NF e valores em texto BR.

## Fase 478 — Leitura de NFs confirmadas: planilha de duplicatas do banco

Formato novo `duplicatas` (Duplicata/Título, Vencimento, Valor da Duplicata, Taxa, Valor dos Juros, Valor Líquido; várias abas; linhas de rodapé ignoradas): bruto = valor da duplicata, desconto = juros, líquido = valor líquido. É escolhido sozinho quando o cabeçalho da aba é desse tipo (mesmo com outro formato selecionado). Com o formato antigo a data de vencimento virava "bruto" e os valores saíam absurdos. Testado com a planilha real de 04/12 (103 NFs, bruto − juros = líquido em todas).

## Fase 477 — Restaurar banco: envio em pedaços e backup em partes

O site também passa pelo Cloudflare (limite de 100 MB por pedido), então o envio do arquivo grande travava em 0%. Agora o navegador manda o arquivo em pedaços de 50 MB (`POST /api/restauracao/enviar?nome=&seq=&total=`, na ordem; o último dispara a análise) e a tela aceita selecionar de uma vez todas as partes `.part-001…` de um backup dividido (o `.manifest.txt` é ignorado; confere se não faltam partes). Recomeçar um envio pela metade passa a ser permitido. Teste: `server/test/restauracaoEnvio.test.js`.

## Fase 476 — Backup: envio em partes de no máximo 90 MB

O upload.sky9.com.br fica atrás do Cloudflare, que recusa requisições acima de 100 MB (HTTP 413). Antes a parte era de 100 MB + cabeçalho do multipart. Agora a parte tem no máximo 90 MB (padrão 50 MB); um 100 já salvo na configuração é reduzido sozinho e "0 = não dividir" deixou de existir.

## Fase 475 — Backup agendado (com envio ao upload.sky9.com.br) e restauração de .sql

Tela **Ferramentas ▸ 💾 Backup e restauração**, visível só ao administrador (SANCHES).

**Backup** (`server/src/services/backup.js`, rotas `/api/backup`): igual ao do Fácil — dias da semana, horários, manter os últimos N, histórico, nova tentativa em 30 min e alerta de atraso. O dump é feito em Node (sem `mysqldump`), em snapshot consistente, gzip. Cada backup é enviado ao **upload.sky9.com.br** (`levpao/db/AAAA-MM-DD`; acima de 100 MB divide em partes + manifesto); se o envio falhar, o arquivo fica salvo e só o envio é repetido. A rotina **só funciona no 192.168.10.50** (`BACKUP_IP_PERMITIDO`); em Docker o contêiner não enxerga o IP do host, então ponha `BACKUP_IP_HOST=192.168.10.50` no `server/.env`. Pasta: `BACKUP_DIR` (compose: `./backups`).

**Restaurar** (`server/src/services/restoreSql.js`, rotas `/api/restauracao`): aceita `.sql`/`.sql.gz`, analisa o arquivo antes (recusa comandos fora da lista permitida), exige marcar "fiz backup", digitar o nome do banco e a senha do usuário; executa em conexão própria, para no primeiro erro, e pode ser cancelado. Após restaurar, reinicie a API.

## Fase 474 — Faturamento: a grade não "pula" mais para outro cliente
- **Causa:** a consulta dos itens (`/faturamento/itens`) não era cancelada ao trocar de unidade. Ao passar rápido por unidades (setas ↑↓, digitar na lista, cliques seguidos) ou quando uma recarga automática (evento de NFe/comanda) chegava no meio, a resposta ATRASADA de outra unidade (ex.: Carbon Blindados) chegava depois e **sobrescrevia a grade**, e o foco ia para a primeira linha dela — com a Casa Suíça ainda marcada na lista.
- **Correção:** só a última consulta vale (`lib/ultimaResposta.js`); trocar de unidade (clique, teclado ou acompanhando o Controle de comandas) invalida as consultas em andamento. 
- Trocar de unidade com **alteração não gravada no item da grade** agora pergunta antes de descartar (antes só perguntava pelas informações do cliente e perdia a edição do item em silêncio).

## Fase 473 — Programação diária: barra de botões moderna e magra
- Botões de 26 px (antes 38), cantos arredondados, ícones de traço fino que herdam a cor (substituem os bitmaps coloridos), atalhos F2/F3/F4/F5/Esc como etiqueta pequena, grupos separados por divisores, **Salvar** em destaque, **Excluir** avisa em vermelho ao passar o mouse, e "Programação completa" virou uma pastilha que acende quando marcada. A barra inteira ganhou ~6 px de altura.

## Fase 472 — Programação diária: F5/Esc na mesma linha
- No painel lateral do item ("Alterando item"), as dicas **F5 salva** e **Esc cancela** passam a ficar na mesma linha, liberando uma linha de altura.

## Fase 471 — Programação diária: um pouco mais de respiro entre as linhas
- O espaçamento vertical das células da grade subiu de 0 para 2 px (acima e abaixo), só para descolar uma linha da outra.

## Fase 470 — Boas Festas por cliente e Programação diária compacta
- Cadastro de Clientes → Unidades: **"Boas Festas — todas"** (e "Dia do nutricionista — todas") agora imprime só as unidades **ativas do cliente em foco** (a cozinha), e não mais de todos os clientes. Boas Festas sai para todas as unidades ativas, mesmo sem nutricionista informado; o Dia do nutricionista segue exigindo o nome. Pede confirmação com a quantidade. API: `GET /cadastros/clientes/nutricionistas?cliente=ID[&semNutri=1]` (sem `cliente` mantém o comportamento antigo).
- Programação diária: linhas da grade no menor espaçamento (sem folga vertical nas células, lixeira e caixas menores) para caber mais itens.

## Fase 469 — Cargas: conferir as alteradas antes de imprimir
- O botão de reimpressão direta virou **🔎 Conferir alteradas**: não imprime; filtra *Etiquetas = alteradas após impressão* e deixa todas marcadas para conferência. A impressão sai depois, pelo botão 🏷 Etiqueta, com o total atual. Se todas as marcadas são alteradas, a confirmação diz "Reimprimir" e o log registra `CARGA-REIMPRESSAO`.

## Fase 468 — Cargas: etiquetas impressas, alteradas após a impressão e reimpressão
- A grade da carga diária marca as linhas **já impressas** (verde) e as **alteradas depois de impressas** (laranja, "⚠ Alterada (saiu N)"), com a nova coluna *Situação etiqueta*.
- Novo filtro **Etiquetas**: não impressas · impressas · alteradas após impressão · todas. Rodapé/barra mostram quantas estão impressas e quantas alteradas.
- Botão **🔁 Reimprimir alteradas (N)**: imprime só as alteradas, com o total atual (original ± alteração = total); o log registra a origem `CARGA-REIMPRESSAO`.
- Servidor: nova coluna `tb_diaria.etiq_qtde_total` (criada sozinha ao subir a API; só adiciona) guarda o total no momento da impressão — Cargas, Mercadorias e a etiqueta do item gravam. "Alterada" = total mudou desde a impressão **ou** a programação foi mexida (`registro_alterado`, que a impressão zera). Etiquetas impressas antes desta fase não têm a foto do total e só são detectadas pelo `registro_alterado`.

## Fase 467 — Cargas: ⛔ Cancelar impressão (agente 1.7.0)
Botão em Roteiro de cargas ▸ carga diária (ao lado de "Etiqueta do item"): `POST /api/impressao/cancelar-impressao` → agente `POST /cancelar-impressao` (liberada no túnel nos dois lados): sobe a "geração" da fila (trabalhos ainda na fila do agente não rodam e contam em `impressao.canceladas`, não como falha), manda `Get-PrintJob | Remove-PrintJob` para as impressoras Windows (ou `cancel -a` no CUPS) dos destinos cadastrados e responde `{descartados, filas_limpas}`. Quem estava aguardando a impressão recebe "Impressão cancelada." A etiqueta que já estava saindo pode terminar; destino de **rede** (porta 9100) não tem fila no Windows para limpar. Exige reinstalar o agente (1.7.0). Não testado com a Brother real.

## Fase 466 — Enviar ao contador abre só com XML marcado
A tela abre com **XML marcado e PDF desmarcado**; o usuário marca o PDF (DANFE) se quiser (ajuste do pedido da fase 465).

## Fase 465 — Enviar ao contador: canceladas sem XML de cancelamento na API + escolher PDF/XML
Erro "A API não devolveu o XML do cancelamento (HTTP 404)" derrubava a nota inteira (NFe 76978, 76987, 77011 — canceladas que a API não tem o `cancelamento.xml`, p.ex. canceladas fora do app). Agora, no envio ao contador, a nota cancelada vai com o XML da nota + o XML do cancelamento (API → senão o arquivo guardado em `tb_nfe_eventos.evento_xml`); se não houver nenhum, vai só o XML da nota e a tela mostra um **aviso** (não mais falha). O envio individual por e-mail (modal comum) continua exigindo o XML do cancelamento. Tela com dois checkboxes: **📄 PDF** (em destaque, marcado) e **🧾 XML** (marcado); precisa de ao menos um (`comPdf`/`comXml`). A mensagem do e-mail cita só o que foi incluído.

## Fase 464 — Enviar ao contador: escolher e-mails, cancelar; WhatsApp da NFe sem XML por padrão
`EnvioContador`: lista os e-mails da contabilidade cadastrados com checkbox (todos marcados; campo para outros e-mails) e, durante a compactação/envio, botão **✖ Cancelar envio** (`POST /api/nfe/email/contador/:job/cancelar`; para de reunir notas e de enviar as partes que faltam — o e-mail já enviado não volta; fase "cancelado"). Rotas novas: `GET /email/contador/destinatarios` e `destinos` no POST (lista marcada). No envio da NFe por WhatsApp o checkbox **XML** agora vem **desmarcado** (só texto + DANFE; marque para mandar o XML também). Não testado em navegador.

## Fase 463 — NF-e: enviar tudo ao contador compactado (ZIP em partes)
Antes o envio à contabilidade era um e-mail por nota (limite 200 por envio; ~1000 notas = ~1000 e-mails). Agora **Mais opções ▸ Envio ▸ 📦 Enviar tudo ao contador (ZIP)** (e "Enviar à Contabilidade" com mais de uma nota marcada) abre `EnvioContador`: reúne XML + DANFE (PDF opcional) de todas as notas marcadas — ou da lista, se nada estiver marcado — compacta em ZIP (pastas `XML/` e `DANFE/` + `relacao-notas.csv`) e envia em **partes de até ~12 MB**, cada uma num e-mail "parte i/N", para o e-mail da contabilidade (Emitente › Envio de email; dá para somar outros). Roda em segundo plano no servidor (`services/emailContador.js`, `POST /api/nfe/email/contador` + `GET /email/contador/:job`, andamento a cada 1,5 s, até 3000 notas, 4 downloads em paralelo). Notas pendentes/rejeitadas/inutilizadas ficam de fora; cancelada leva XML da nota + do cancelamento. Cada nota recebe evento EMAIL com a parte. Não testado com SMTP/API reais; job guardado em memória (reiniciar a API perde o acompanhamento, não os e-mails já enviados).

## Fase 462 — Controle de comandas: ordem decrescente por padrão + botão Crescente/Decrescente
A grade abria em ordem crescente (comandas antigas primeiro, a nova ficava no fim da lista de 225). Agora começa **decrescente** por número de comanda (mais recentes primeiro). Botão "⬇ Decrescente / ⬆ Crescente" ao lado de Selecionar tudo inverte a ordem da coluna ativa; o clique no título da coluna continua valendo (ao escolher a coluna Comanda, começa decrescente). Só cliente; não conferido em navegador.

## Fase 461 — PDV: Nova venda (F8)
Botão **🆕 Nova venda (F8)** no PDV (e tecla F8, inclusive na tela da venda concluída): zera itens, desconto, CPF/nome, busca e quantidade, e **descarta sem perguntar** a venda que estiver carregada, avisando "Venda anterior descartada (N itens)". Com a janela de pagamento ou a lista de vendas abertas a tecla é ignorada (para não perder venda no meio do recebimento). "Cancelar venda" continua pedindo confirmação. Não testado em navegador.

## Fase 460 — Item convertido com acréscimo: a comanda cobra SÓ o pendente (convertido pelo preço)
Caso WEENER (NFe da comanda 603107): o pão de leite saía 390 em vez de 374, porque o item convertido (fixa 70 + extra 65, já faturado 42) era cobrado de novo com a qtde cheia do campo "Cobrar como" (55). Agora, se o item já foi faturado, a comanda cobra só o pendente: **pendente** = qtde do item − o que já saiu em comandas (`tb_comandas_mercadorias`; sem registro antigo, valor já cobrado ÷ preço unitário do item) = 135 − 70 = 65, e a qtde cobrada = pendente × (preço unitário do item ÷ preço unitário do produto cobrado) = 65 × 0,41121 ÷ 0,69 = 38,7 → **39** (390 − 55 + 39 = 374). Primeira cobrança continua usando a qtde de "Cobrar como". `services/convertido.js`. Para refazer o caso: excluir a comanda errada (que apaga as mercadorias dela) e gerar de novo. Não testado contra MySQL real.

## Fase 459 — Faturamento: item com "Cobrar como" (sem o flag converter no produto) também mede o pendente em valor
Caso WEENER 02/12 (fixa 70 + extra 65 = 135; já faturado 42 pães de leite; "Cobrar como" 55): a comanda 603105 **cobrou** os 55 (CMD 603105.55.000), mas o item continuou "pendente" e a mercadoria saiu como 93 em vez de ≈65. Causa: a fase 458 só tratava produto com `converter = 'True'`; este produto não tem o flag (a conversão é do item), então valia a conta antiga `total − qtde_cobrado` = 135 − 42 = 93 (e depois 135 − 97 = 38), que mistura unidade do pão francês com a do pão de leite. Agora a regra por valor vale para qualquer item com conversão (`conversao_id_produto > 0`) já faturado: pendente = (valor do item − valor cobrado nas comandas) ÷ preço unitário do item (no caso ≈ 64,5 un antes da comanda e 0 depois). Item sem conversão não muda. Não testado contra MySQL real.

## Fase 458 — Faturamento: acréscimo de item convertido volta a ficar pendente e vai para a NFe
Antes, item de produto "converter" já faturado (qtde_cobrado > 0) tinha `qtde_pendente = 0` fixo (Delphi), então um extra pedido depois da NFe aparecia como pendente na tela mas não entrava em comanda/NFe. Agora, para item convertido já faturado, o pendente é medido em **valor** (valor do item − valor já cobrado em `tb_comandas_detalhes`); se sobrar ao menos 1 unidade do produto "Cobrar como", o item fica pendente e a próxima comanda cobra a **qtde do campo "Cobrar como"** (regra pedida: com conversão sempre usa "Cobrar como"). Item quitado manualmente ou com cobrança cancelada continua sem pendência. Não testado contra MySQL real (só sintaxe/contas conferidas à mão com o caso WEENER BRASIL: item 55,50, cobrado 42×0,69 = 28,98 → pendente ≈ 64,5 un).

## Fase 457 — Cargas: data 25% menor, painel dos filtros e Atualizar na altura da data
A data da fase 456 desalinhou a tela. Agora a fonte é 26 px (altura 52 px) em vez de 35/68; o botão ⟳ tem a mesma altura (52 px); os botões de filtro (Tipo…Itens) e os campos Extra/Região ficam num painel próprio (`.cg-painel`) à direita da data, sem quebrar para baixo dela. Só CSS/estrutura da tela; não conferido visualmente num navegador.

## Fase 456 — Cargas: data do filtro com o dobro do tamanho
Campo de data (e botão de atualizar) da tela Roteiro de cargas ampliados em 100% (fonte 17,5→35 px, altura 34→68 px; na fábrica 26→52 px). Só CSS.

## Fase 455 — Fila de impressão no agente (etiquetas de Cargas que paravam no meio)
Causa: o sistema esperava a impressora terminar cada lote de 20 etiquetas, com prazos fixos (30 s no navegador/túnel, 15 s + 4 s por etiqueta no script do Windows, que **removia o trabalho da fila** ao estourar, e 8 s no total para impressora de rede). Com 97 etiquetas só saíam ~22. Agora (agente 1.6.0): `POST /imprimir` com `assincrono:true` volta na hora e o agente imprime em segundo plano na fila do destino; o andamento sai em `GET /status › impressao` (`pendentes`, `feitos`, `falhas`, `ultimoErro`). Imagem pelo driver (Brother) vai em lotes de 8; o script do Windows não remove mais trabalho lento da fila (só se a impressora recusar); rede: 8 s só para conectar e 5 min para enviar; PowerShell até 15 min. O sistema acompanha até esvaziar e avisa com a mensagem do erro. Agente antigo (<1.6) continua pelo caminho antigo. Não testado com a Brother real (só simulação).

## Fase 454 — Acesso remoto (RustDesk) pelo próprio sistema
Outros ▸ Acesso remoto (só SANCHES). O agente de impressão (v1.5.1, Windows ou Ubuntu) baixa e instala o RustDesk em silêncio, grava o servidor próprio (opcional: servidor/relay/chave), define a senha e devolve o ID; o sistema guarda em `tb_config_app` (`rustdesk_config`) e o botão 🖥 Acessar abre `rustdesk://connection/new/<id>?password=…`. Novas rotas do túnel: `GET /rustdesk`, `POST /rustdesk/configurar`. Não testado em Windows/Ubuntu reais nem com RustDesk de verdade (só com simulação). No Ubuntu o agente precisa rodar como root (ou sudo sem senha).

## Fase 453 — WhatsApp com menos mensagens
`enviaAbertura(c, n, legenda)`: imagem + texto (≤ 1000 caracteres) numa mensagem só; texto maior vai em duas. Cupom da NFC-e: o navegador cola a abertura no topo do PNG do cupom (`lib/aberturaWhatsapp.js`) e manda `semAbertura:true`, então vai 1 imagem com a legenda. NFe passa de 4 para 3 mensagens (imagem+texto, DANFE, XML).

## Fase 452 — imagem de abertura do WhatsApp; número por unidade; calendários recolhidos
`tb_whatsapp_imagem` (id 1, mediumblob) + `GET/PUT/DELETE /api/whatsapp/imagem` (PUT/DELETE só admin; PNG/JPEG conferidos pelos bytes iniciais, ≤ 3 MB). `enviarTexto` e `enviarImagem` mandam a imagem ANTES (`abertura:false` desliga); arquivos (DANFE/XML) não repetem; falha na imagem não impede a mensagem. NFe: `numeroSugerido` — com unidade na nota: `tb_unidades.whatsapp` → telefone da unidade → fone do cliente (cadastrado); sem unidade: `tb_clientes.whatsapp` → fone; o número digitado é lembrado só na unidade (ou no cliente, se a nota não tem unidade). Valores lembrados no cliente pela fase 451 só aparecem em notas SEM unidade.

## Fase 451 — Relatório de NFEs (ativos, grade maior), NFe por WhatsApp
`GET /nfs/clientes` só `ativo = 'ATIVO'`; tela com datas compactas e calendários recolhíveis (aberto só se a janela tem > 900 px de altura). NFe: `GET/POST /api/nfe/:id/whatsapp` (texto + DANFE PDF + XML opcional; `tb_clientes.whatsapp` criada sozinha e atualizada com o número usado; sugestão = whatsapp → fone do cliente → telefone da unidade). `whatsapp.enviarArquivo` genérico. Clonar agora fica em Mais opções ▾ › Outras opções.
**Desconto no DANFE (sem alteração):** o JSON enviado ao autorizador não leva `valorDesconto` (o desconto está embutido no preço); o campo existe na API (docs/EMISSAO_NFE.md), então a coluna DESC do DANFE só aparece se o sistema o enviar.

## Fase 450 — Relatório de NFC-e por período + e-mail à contabilidade
`services/nfceRelatorio.js` e rotas em `routes/nfce.js`: `GET /api/nfce/relatorio` (+ `.csv`, `.pdf`), `GET /relatorio/email` (propõe PARA = `tb_nfe_config.nfe_email_contabilidade`, CC = `email_cc`, assunto e mensagem) e `POST /relatorio/email` (usa o SMTP de `tb_nfe_config` via `emailNfe.js`; anexos PDF/CSV/XML-zip). O ZIP é gerado sem dependência nova (deflate + CRC32) e foi conferido com `zipfile` do Python. Período pela data de emissão (`tb_nfce.criado_em`); origem = programação (unidade) ou PDV (venda). Máximo de 400 XMLs por e-mail.

## Fase 449 — consumidor da diária pelo cliente da programação
`consumidorDoStatus` agora junta o cliente por `coalesce(tb_status.id_cliente, tb_unidades.id_cliente)` e devolve `aviso` quando o documento falta ou é inválido (mostrado em toast ao abrir a emissão).

## Fase 448 — cupom no lugar do DANFE, WhatsApp na diária, consumidor pré-preenchido
`abreCupom` (NfceDialog) monta o cupom HTML 80 mm numa janela com botão Imprimir/Salvar PDF (a rota `/nfce/:id/cupom.pdf`, que devolve o DANFE A4 da API, deixou de ser usada pela tela). `POST /api/nfce/:id/whatsapp {numero, imagem}`. `consumidorDoStatus` (unidade, senão cliente; só documento válido) vem em `GET /nfce/status/:id/itens` como `consumidor`.

## Fase 447 — WhatsApp: autenticar liberado a qualquer usuário
`/sessao`, `/reiniciar`, `/trocar-numero`, `/qr` e `/desconectar` sem `soAdmin`; `PUT /config` (URL, chave, sessão) continua só do administrador. A tela só grava a configuração antes de criar a sessão se houve alteração.

## Fase 446 — consulta de CNPJ em seis bases + motivo da falha
`consultaCnpjPublico` em `services/consumidor.js`: BrasilAPI, Minha Receita, OpenCNPJ, CNPJá, CNPJ.ws e ReceitaWS em paralelo (User-Agent próprio, timeout 8 s, cache 24 h); o aviso lista o motivo de cada tentativa. O autorizador de NF-e (`nfeApi`) só tem `/api/empresas/por-cnpj` (empresas cadastradas nele), não consulta Receita.

## Fase 445 — PDV: nome do consumidor pelo CPF/CNPJ
`services/consumidor.js` (`GET /api/pdv/consumidor/:doc`): vendas anteriores → `tb_clientes` → BrasilAPI (só CNPJ; CPF não tem consulta pública gratuita). Nunca falha. A tela pede confirmação/edição do nome; Cancelar mantém o encontrado.

## Fase 444 — WhatsApp: QR Code ao trocar número/reiniciar
`preparaQr()` no servidor (até ~18 s: status + QR) e resposta `{estado, qr}`; a tela segue consultando a cada 4 s (`pareando`) até conectar. Antes o QR só era buscado se o estado já fosse "aguardando_qr", o que não ocorre logo após o logout (Evolution fica "close" até chamar connect).

## Fase 443 — WhatsApp envia o cupom da NFC-e
O navegador desenha o cupom térmico (mesmo HTML da impressão) em PNG e manda em `POST /api/pdv/vendas/:id/whatsapp {numero, imagem}`; o servidor envia com `enviarImagem` (WAHA `/api/sendImage`, Evolution `sendMedia` image). Sem imagem, vai só o texto. O DANFE A4 não é mais enviado.

## Fase 442 — Ícone de status do WhatsApp no topo
`GET /api/whatsapp/estado` (nunca falha) consultado a cada 30 s; aparece só com o WhatsApp ativo na configuração.

## Fase 441 — WhatsApp: reiniciar sessão e trocar número
`POST /api/whatsapp/reiniciar` e `/trocar-numero` (logout + start + QR novo), só administrador.

## Fase 440 — WhatsApp (WAHA/Evolution) + envio no PDV
`services/whatsapp.js` + `routes/whatsapp.js` (`/api/whatsapp/*`), configuração em `tb_config_app` (`whatsapp_config`; a chave da API nunca volta à tela). WAHA: `POST /api/sessions`, `/api/sendText`, `/api/sendFile`, `GET /api/{sessao}/auth/qr`; Evolution: `/instance/create`, `/instance/connect`, `/message/sendText|sendMedia`. Tela **Outros ▸ Configuração WhatsApp**. PDV: `POST /api/pdv/vendas/:id/whatsapp {numero}` envia texto e o PDF da NFC-e. Não testado contra um servidor real.

## Fase 439 — PDV: F3 quantidade, F5 preço unitário
Item selecionado (clique) ou o último lançado; sem itens, F3 define a quantidade do próximo. O servidor aceita `preco` por item (preço informado pelo operador) e usa o do cadastro quando não vem.

## Fase 438 — PDV Cupom Fiscal (venda de balcão)
Menu **Faturamento ▸ Cupom Fiscal (PDV)**, no modelo da loja física do Facil. Servidor: `services/pdv.js` + `routes/pdv.js` (`/api/pdv/*`; tabelas `tb_pdv_caixa`, `tb_pdv_mov`, `tb_pdv_venda` criadas sozinhas; `tb_nfce.id_venda`). Preço sempre do cadastro de produtos (preço ÷ "cada"); desconto do item/venda entra no unitário líquido de 3 casas (SEFAZ 629) e o total da venda é o da NFC-e. NFC-e pelo mesmo motor da programação (`emitirNfceVenda`); falha na SEFAZ deixa a venda "sem NFC-e" para reemitir (mesmo número) e bloqueia o fechamento do caixa. Cancelar venda com NFC-e cancela na SEFAZ. Teclas: F2 receber, F4 desconto, F6 CPF. Ainda não há: tela do cliente, IBPT, preços próprios da loja, histórico de caixas na tela (rota `/api/pdv/caixas` existe).

## Fase 437 — Configuração Fiscal
O botão ⚙ da Programação diária foi removido; a configuração da NFC-e (série, CSC, ambiente, obrigações, maquininhas, cupom) abre em **Outros ▸ Configuração Fiscal**. Próximo: PDV "Cupom Fiscal" (venda de balcão).

## Fase 436 — Janela da NFC-e modernizada, sem rolagem horizontal
Aba Emitir refeita em cartões: painel verde da nota autorizada (Imprimir cupom / PDF A4 / Cancelar, que quebram de linha em vez de sumir), itens em linhas responsivas (código, nome, chip ✔ NFC-e, qtd × unitário, valor), Consumidor e Pagamento lado a lado (empilham em tela estreita) e histórico recolhível. Corpo com overflow-x oculto e min-width:0 em tudo (também na aba Configurar). Só o cliente muda.

## Fase 435 — NFC-e emitida BLOQUEIA a programação por inteiro; cancelamento da NFC-e libera
Programação (cliente+dia) com NFC-e AUTORIZADA não aceita nenhuma mudança: incluir item, alterar, cancelar, excluir, reajustar preço (individual e lote pulam), cancelar o dia, ativar fixa (manual recusa; em lote pula) e apagar programação (preserva). Erro 409 NFCE_EMITIDA. Tela: faixa "PROGRAMAÇÃO BLOQUEADA" + 🧾🔒 na lista + grade somente-leitura. Novo cancelamento fiscal: POST /api/nfce/:id/cancelar (justificativa 15–255, API POST /api/nfe/{doc}/cancelar), botão ✖ Cancelar NFC-e na janela da NFC-e; ao cancelar a programação é liberada. tb_nfce ganhou cancelamento_justificativa/protocolo, cancelada_em/por (criadas sozinhas). Reiniciar a API.

## Fase 434 — NFC-e emitida trava a programação e é avisada na tela
Item que consta em NFC-e AUTORIZADA não pode ser alterado (PUT), excluído, cancelado, reajustado (preço, individual e em lote pula) e a programação do cliente não pode ser cancelada em bloco; apagar a programação do dia/seguintes preserva esses itens. Itens novos continuam entrando. Erro: 409 NFCE_EMITIDA. Aviso: 🧾🔒 na lista de clientes, faixa verde com "Ver / imprimir cupom" e 🔒 em cada item. Novo services/nfceTrava.js. Reiniciar a API.

## Fase 433 — NFC-e: corrige 629 de vez (a API grava o unitário com 3 casas)
Causa confirmada pelo XML gravado pela API: enviado 0,6775, gravado vUnCom=0.678 → 220×0,678≠149,05. Agora o item é calculado com unitário de 3 casas (unit3) — valor do item, total, ICMS e pagamentos saem da mesma conta (como o trunc3 da NF-e). A tela mostra o unitário com 3 casas. Reiniciar a API.

## Fase 432 — NFC-e: 629 mostra o XML gravado pela API; unitário com o mínimo de casas
Na rejeição 6xx, a mensagem inclui qCom/vUnCom/vProd/qTrib/vUnTrib que a API gravou (GET /api/nfe/{id}/xml do documento rejeitado) ao lado do que foi enviado; o valor unitário passa a usar o menor número de casas que fecha qtd × unit = valor (2,3,4,5,6,8,10). Reiniciar a API.

## Fase 431 — NFC-e: o cupom sempre corta
O cupom da NFC-e envia o comando de corte (e avança 4 linhas antes) mesmo quando o destino tem "Cortar após imprimir" desmarcado (caso da impressora compartilhada com as etiquetas). Cada via corta. Só o cliente muda.

## Fase 430 — NFC-e: cupom térmico (80 mm) com QR Code, em impressora própria
Novo documento "Cupom da NFC-e (impressora térmica de cupom)" em Ferramentas › Configurar impressoras. O botão 🖨 Imprimir cupom agora desenha o cupom (emitente, itens, pagamento, chave, protocolo e QR Code lidos do XML autorizado) e envia pelo agente à impressora escolhida (ESC/POS, rede, serial ou driver do Windows); sem impressora definida, abre o diálogo do navegador com o MESMO cupom (não mais o DANFE A4). O PDF da API ficou como "PDF (A4)". Novo GET /api/nfce/:id/cupom. **Nova dependência no cliente: qrcode — rode `npm install` em client antes do build.** Reiniciar a API.

## Fase 429 — NFC-e: nota autorizada não é emitida de novo; sem alert/confirm
Itens que já constam em NFC-e AUTORIZADA ficam travados (✔ NFC-e s/n), o servidor recusa reemissão (409 JA_EMITIDA) e, com tudo emitido, o botão principal vira 🖨 Imprimir cupom. Erros e perguntas da NFC-e usam toastr; os outros window.confirm do sistema (Fábrica senha, Impressoras, Dispositivos, Tela principal, Usuários) também. Teste novo (client/src/lib/semAlert.test.js) barra alert/confirm/prompt. Reiniciar a API.

## Fase 428 — NFC-e: tela reorganizada + impressão do cupom
Cabeçalho/abas fixos, corpo com rolagem e rodapé fixo (Total + Emitir; Salvar na configuração) — botões sempre ao alcance. Após autorizar: painel com 🖨 Imprimir cupom / Abrir PDF (e impressão automática se marcada em Configurar). Novo GET /api/nfce/:id/cupom.pdf (DANFE NFC-e baixado da API de emissão). Lista de tentativas ganhou 🖨/PDF por nota autorizada. Reiniciar a API.

## Fase 427 — NFC-e: grupo de redução de alíquota IBS/CBS (SEFAZ 1033)
A NFC-e passa a enviar reducaoAliquota/aliquotaEfetiva de IBS UF e CBS quando o CST do IBS/CBS é 200/210 (mesma regra da NF-e; tabela RED_IBS em nfeJson.js). Reiniciar a API.

## Fase 426 — NFC-e: rejeições 6xx mostram o que foi enviado
A mensagem inclui código: quantidade × unitário = valor de cada item enviado, para diagnosticar rejeições de cálculo.

## Fase 425 — NFC-e: corrige rejeição 629 (valor do produto × unitário × quantidade)
O valor unitário agora é enviado com a precisão necessária (até 10 casas) para que arred(quantidade × unitário, 2) = valor do item. Reiniciar a API.

## Fase 424 — NFC-e: envia base/alíquotas de ICMS, PIS e COFINS (CST 20)
A API recusava o item com CST 20 ("baseCalculoIcms (0) deve ser menor que o valor do item"). A NFC-e agora calcula e envia redução de base, base e valor de ICMS/PIS/COFINS pela mesma fórmula da NF-e. Reiniciar a API.

## Fase 423 — NFC-e: erro 500 da API mostra a resposta e a versão
Em HTTP 5xx a mensagem traz o corpo da resposta da API e a versão (/health; NFC-e exige 1.2.0+). O JSON enviado (CSC mascarado) fica gravado em tb_nfce.resposta para diagnóstico.

## Fase 422 — NFC-e: corrige "Unknown column 'pagamentos'"
A tabela tb_nfce criada por fase anterior não tinha todas as colunas; agora o servidor completa as que faltam (ALTER TABLE) ao iniciar a NFC-e. Reiniciar a API.

## Fase 421 — NFC-e: campo ID do CSC deixa claro que o cinza é exemplo
Placeholder passou a "ex.: 1" (antes "000001" parecia valor salvo), texto de ajuda explica o ID, e os campos do CSC não estouram mais a largura da janela.

## Fase 420 — NFC-e: indicador do que está salvo
ID do CSC salvo visível; aviso de alterações não salvas.

## Fase 419 — NFC-e no padrão do app Facil
services/nfce.js usa montaJsonNfe + ajustes de NFC-e (modelo 65) e api.emitir (mesmo endpoint da NF-e). NFCE_API_PATH deixou de existir.

## Fase 418 — Diária: mais espaço para os botões
Lista de clientes mais estreita; cartão do dia mais largo.

## Fase 417 — NFC-e na Programação diária
server/services/nfce.js + routes/nfce.js (tb_nfce, config em tb_config_app); client NfceDialog. Corpo da API provisório; caminho via NFCE_API_PATH.

## Fase 416 — Acessar a NFe gerada
Pergunta ao gerar (Faturamento/Comandas) e abre a NFe em foco (lib/abrirNfe.js + evento nfe-focar).

## Fase 415 — Faturamento com Container Queries
Grid + @container (fat/unis) em vez de depender da janela.

## Fase 414 — Faturamento: sem Recolher filtros
Filtros distribuídos na largura total.

## Fase 413 — Faturamento responsivo
Sem estouro horizontal; grade ocupa todo o espaço; Atualizar de volta ao bloco de ações.

## Fase 412 — Faturamento: Edição como no Delphi
Disposição em 3 colunas conforme a tela antiga.

## Fase 411 — Faturamento: abas na lateral e Edição compacta
Abas/Recolher/Sair na barra lateral; Edição em 3 colunas, campos menores.

## Fase 410 — Faturamento: Informações do cliente de volta
Painel ao lado da lista de unidades; Atualizar na linha dos filtros.

## Fase 409 — Faturamento: ganho de espaço
Removido o painel Informações do cliente dos Parâmetros; ações e valor total ao lado das unidades; filtros em uma linha.

## Fase 408 — Linha vermelha do aviso de duplicidade
O aviso fica fixo abaixo do item (vermelho) até salvar/cancelar, além do toast.

## Fase 407 — Trava de duplicidade no servidor
POST de diária/fixa devolve 409 DUPLICADO se o mesmo produto (por código) já consta no horário; a tela pergunta e reenvia com `confirmar_duplicado`.

## Fase 406 — Correção do aviso da fixa (diária) e etiquetas de Cargas
A consulta da fixa em `aviso-inclusao` passava o id no lugar do código (regressão da 404). Etiquetas de Cargas respeitam marcação/visibilidade/ordem e só registram impressão se enviadas.

## Fase 405 — Fixa: coluna Código e aviso de duplicidade
Grade da fixa ganhou a coluna Código; ao digitar o produto numa inclusão avisa se já consta no dia da semana (rota `/status/:id/fixa-aviso`), e confirma ao gravar no mesmo horário.

## Fase 404 — Aviso de duplicidade mais robusto
O aviso 'já consta na fixa/diária' dispara ao sair do código do produto (inclusive com o mesmo código), casa o produto por código (não só por id) e mostra mensagem se a consulta falhar.

## Fase 403 — Aviso de duplicidade: "Não" devolve o foco ao Extra

`DiariaTab.jsx` `gravarItem`: ao recusar a confirmação, `foca('extra')` (antes o foco pendente em `pedeFoco` era o da inclusão, 'hora').

## Fase 402 — Aviso do pão já existente ao digitar o produto

`GET /api/status/:id/aviso-inclusao` agora aceita sem `hora` (lista todos os horários do produto na diária do dia e na fixa do dia da semana, se a fixa ainda não foi ativada); `DiariaTab.avisaExistente` mostra um toast de aviso em `aplicarProduto` (só inclusão).

## Fase 401 — Diária: fim da inclusão duplicada e aviso de pão repetido no horário

Causa do duplicado: `gravar()` não tinha trava própria (só os botões checavam o estado `ocupado`, que muda no render seguinte); o `enterComoTab` chama `gravarRef` direto, então Enter repetido com a resposta lenta enviava 2 POSTs. Correções: `gravandoRef` (ref síncrono) em `DiariaTab.jsx`; `umaVez()` em `routes/diaria.js` (mesmo usuário/empresa/produto/data/hora/qtde/obs em 15 s → devolve o item já gravado, `repetido:true`, auditado como `duplicidade_evitada`). `services/conflitos.js` ganhou `duplicado_diaria`. `GET /api/status/:id/aviso-inclusao` (diária no horário; fixa do dia da semana se a fixa ainda não foi ativada) + confirmação na tela.

## Fase 400 — NCM digitável no item da NFe; atualizar item com o cadastro do produto

`tb_nfe_itens.ncm_manual` (coluna criada em `garanteColunasApp`); `services/ncm.js` `ncmDoItem()` (digitado ≠ tributo vale e marca manual; igual/vazio ou trocar tributo volta ao tributo); `gravaItem` usa. `POST /api/nfe/itens/:id/atualizar-do-cadastro` e `POST /api/nfe/:id/atualizar-itens` (descrição, UN, preço, id_tributo → recalcula; só PENDENTE). `NFe.jsx`: botões 📦 / 📦＋ no navegador de itens; NcmCampo habilitado.

## Fase 399 — CEP com lupa e Código IBGE no cadastro do destinatário

`services/cep.js` (ViaCEP → BrasilAPI, IBGE conferido na tabela embutida), `routes/cep.js` (`GET /api/cep/:cep`, `GET /api/cep/municipio?uf&cidade`), `components/CepCampo.jsx` (`CepCampo` + `IbgeCampo`) usados em Clientes (cliente e unidade). Não há coluna de IBGE no cadastro: o código é derivado de cidade/UF, como na geração da NFe.

## Fase 398 — NFe sem nota pela metade; Tributação na aba Produtos do cliente

`services/geraFatura.js`: validação (destinatário/IBGE) antes do 1º insert; `try/catch` com `desfazNfe` (apaga tb_receita/itens/detalhes/nfe e restaura comandas — não depende de rollback, as tabelas legadas podem ser MyISAM); campos NULL do `update` viram `''`; conferência final (status_e PENDENTE, cliente, itens, receita); avisos de dados do destinatário. `services/nfeResiduos.js`: `listaIncompletas`/`limpaIncompletas` (só sem status_e, número e chave, últimos 30 dias); `server.js` limpa ao subir e a cada 10 min (carência 15 min); `GET /api/nfe/incompletas`, `POST /api/nfe/incompletas/limpar`; aviso em `screens/NFe.jsx`. `ProdutoForm.jsx`: Tributação também no layout `cli` (Clientes passa `tributos`).

## Fase 397 — Opções do produto também na descrição da NF/comanda

`lib/rules.js` `comOpcoes()` (tira do fim os textos de opção e põe os marcados); `ProdutoForm.jsx` aplica em `descricao` e remonta `descricao_expedicao`.

## Fase 396 — Opções do produto montam a descrição da expedição (cadastro de produtos)

`components/ProdutoForm.jsx`: `edOpc.set` refaz `descricao_expedicao` = `descricaoExpedicao(referência, opções)` (cbCortadoClick do Delphi); `trocaRef` só refaz se a expedição está vazia ou ainda automática. Removida a cópia em `screens/Clientes.jsx` (aba Produtos usa o mesmo ProdutoForm).

## Fase 395 — Problemas da programação: só a lógica do sistema antigo

`services/conflitos.js` reduzido a `fixa_ausente`, `fixa_fora_producao`, `fora_producao` (3 consultas; resposta `{periodo,total,por_regra,problemas}` sem gravidade). `screens/Conflitos.jsx` reescrita como lista simples (data única, abre em amanhã). As demais conferências das fases anteriores foram removidas por serem ruído (ex.: 110 "fixa não ativada").

## Fase 394 — Produção abre no dia seguinte

`lib/rules.js` `amanha()`; `Producao.jsx` e `fabrica/FabricaProducao.jsx` iniciam em amanhã e reposicionam quando `ativa` vira true (App.jsx agora passa `ativa` às telas).

## Fase 393 — Sem destaque por passagem do mouse nas grades

Removidas as regras `tr:hover` de fundo (trb2-tab, cd-tab, merc-tab, cm2, pr-grade/-d, rn-grade, aud-tab, cf-tab, fbp-grade). Só a linha selecionada (clique) tem contraste.

## Fase 392 — Produção colorida por horário; Cobrança após a descrição

CSS `.pr-grade tr.pr-t1/2/3` (mesmas cores do `.pr2-turno`, !important para vencer o tema; selecionada mais forte). `DiariaTab.jsx`: coluna Cobrança movida para depois de Descrição e antes de Anotações (cabeçalho, linha nova e linhas).

## Fase 391 — Senha da Fábrica: campo "Senha atual" sempre visível

`SenhaFabricaDialog.jsx`: mostra o campo mesmo sem senha definida (desabilitado, "nenhuma senha definida").

## Fase 390 — Ver a senha atual da Fábrica (Itinerário)

`services/senhaFabrica.js`: além do hash (scrypt) agora guarda cópia AES-256-GCM em `tb_config_app` (`senha_itinerario_fabrica_cifrada`); chave em `SENHA_CIFRA_CHAVE` (.env) ou arquivo `server/.senha-chave` (gerado 1x, modo 600, fora do git/zip). `POST /api/itinerario/acesso/ver` (só Faturamento, cai na Auditoria). **Não** copie o banco sem a chave: sem ela a cópia não abre (defina a senha de novo).

## Fase 389 — Itinerário (grafia), pesquisa na Programação da Fábrica, Pedidos extras

Grafia única "Itinerário" (identificadores como `u_etinerario`/`ppEtinerario` mantidos por serem nomes do Delphi). `Diaria.jsx`: `<Busca>` visível só com `ehFabrica()`. `Extras.jsx`: 🗑 por linha + `confirmar`; `DELETE /api/extras/:id` (bloqueia `digitado='True'`). CSS `.fb-solo .grade tr.sel`.

## Fase 388 — Agente de impressão 1.4.0 (bandeja)

`agente-impressao/src/bandeja.ps1` (+ `bandeja.vbs`, aberto por `wscript //B`): NotifyIcon na bandeja, sobe `server.js` escondido, vigia a porta e religa; menu abrir painel / log / reiniciar / sair. Instalador (`services/agente.js`) agora registra a tarefa com `wscript.exe bandeja.vbs` e para a bandeja antes do node. Não testado em Windows real (sem PowerShell aqui).

## Fase 387 — Itinerário: contraste da seleção e sem inativos

`routes/itinerario.js`: motoristas `ativo='True'`; empresas só com unidade `ativo='True'` e cliente `ativo='ATIVO'` (dentro, fora, contagem, impressão); `PUT /roteiros/:id/ordem` compara só com as visíveis e mantém as ocultas no fim. CSS `.it .trb2-tab tr.marc`.

## Fase 386 — Senha da Fábrica no Itinerário

`components/SenhaFabricaDialog.jsx` aberto por botão em `Itinerario.jsx` (oculto com `ehFabrica()`); removidos `SenhaFabrica.jsx` e o item de menu.

## Fase 385 — Itinerário na Fábrica com senha; dedupe de cliques

`api.js`: pedidos idênticos em andamento são compartilhados. `services/senhaFabrica.js` (scrypt, `tb_config_app`) + `GET/PUT/DELETE /api/itinerario/acesso`, `POST /api/itinerario/acesso/validar` (freio de 5 tentativas/min por IP; definir/remover só fora de dispositivo Fábrica). Cliente: `SenhaFabrica.jsx` (menu Faturamento) e botão Itinerário em `FabricaProducao.jsx` (a trava é na interface; a API do itinerário continua liberada à Fábrica).

## Fase 384 — Auditoria: leitura para todos, lacunas fechadas

- `GET /api/auditoria*` aberto a qualquer usuário logado (somente leitura; sem rotas de alteração/exclusão).
- `IGNORAR_GET` em `services/auditoria.js`: só a LEITURA de `/api/impressao/(status|destinos|config)` é ignorada; POST/PUT/DELETE passam a ser registrados.
- `audita(res, efeito)`: o handler descreve o efeito em cascata, gravado em `detalhes.efeito` (usado em apagar programação e desativar unidade/cliente). Totais de operações em lote entram em `detalhes.resposta`.
- Toda gravação (POST/PUT/PATCH/DELETE) em `/api` é auditada pelo middleware global; só ficam de fora health, `/dispositivo`, `/auth/me` e a própria consulta da auditoria.

## Fase 383 — Apagar programação: dia escolhido + dias seguintes

`DELETE /api/status/:id/diaria` usa `limpaProgramacaoFutura(c, [id_unidade], user, data_do_status)`: apaga `tb_diaria` de `data >=` e os `tb_status` vazios; preserva itens cobrados e informa.

## Fase 382 — Apagar programação do dia sem itens não dá erro

`DELETE /api/status/:id/diaria` não recusa mais dia vazio: remove só o `tb_status`.

## Fase 381 — Desativar unidade/cliente limpa a programação futura

`services/desativaProgramacao.js` (`limpaProgramacaoFutura`): chamado em `PUT /cadastros/clientes/unidades/:id` (ativo=False) e `PUT /cadastros/clientes/:id` (ativo=INATIVO): apaga `tb_diaria` de hoje em diante (menos itens com `qtde_cobrado`/`comandas`) e `tb_status` sem itens; `tb_fixa` intacta. A resposta traz `_aviso`, exibido por `useEdicao`.

## Fase 380 — Apagar programação: menu do botão direito no nome da empresa

Menu `.ctx` em `Diaria.jsx` (lista Clientes do dia e cabeçalho); removido o item do menu da grade em `DiariaTab.jsx`.

## Fase 379 — Apagar programação do dia também remove a linha de tb_status

`DELETE /api/status/:id/diaria` agora apaga também o `tb_status` (a empresa sai da lista do dia).

## Fase 378 — Apagar toda a programação do dia de uma unidade

`DELETE /api/status/:id/diaria` (diaria.js): apaga todos os itens do status (dia+unidade), registra no log, zera o status e recusa (409) se houver item com `qtde_cobrado` ou `comandas`. Atalho: menu Opções (botão direito) em `DiariaTab.jsx`.

## Fase 377 — Numeração de NFe por ambiente

Causa do "buraco" ao voltar para produção: `tb_nfe_config.nfe_numero` era um só para os dois ambientes e a checagem `ocupado()` olhava todas as notas de `tb_nfe`. Agora: produção = `nfe_numero` (o sistema antigo também usa); homologação = `nfe_numero_hom` (criada no primeiro uso, começa igual à produção); `tb_nfe.nfe_ambiente` (1/2; vazio = produção) é gravado em `gravaAutorizada` e filtra `ocupado()`. `GET/PUT /nfe/config` expõem/gravam `nfe_numero` do ambiente em uso.

## Fase 376 — Agente 1.3.1: agente.log e saída silenciosa de cópia duplicada

O vigia da tarefa agendada sobe `node server.js` a cada 5 min; se o agente atual não pertence à tarefa (ex.: aberto à mão ou pelo Reiniciar), nascia uma cópia que só logava EADDRINUSE e ficava como janela aberta. Agora a cópia sai (código 0) e tudo vai para `agente.log` ao lado do `config.json`.

## Fase 375 — Validação de CEP (8 dígitos) antes de autorizar

`validaParaAutorizar` barra CEP de destinatário/entrega com ≠ 8 dígitos (causa da rejeição 225 na NF 71905: CEP `0622002`).

## Fase 374 — NFe: aba Destinatário

Aba `dest` no painel do item (NFe.jsx) usa o mesmo rascunho `draft`/`salvar` da nota. `PUT /api/nfe/:id` aceita também `cliente_razao_social`/`cliente_cnpj` e recalcula os códigos IBGE ao mudar cidade/UF (cliente e entrega).

## Fase 373 — NFe em nome da unidade; faltas viram aviso

`tb_unidades.emite_nfe_unidade` ('True'/'False', padrão 'False') e `tb_unidades.razao_social` (criadas por `services/unidadeNfe.js` no start). `destinatarioNfe(cli, uni)` (geraFatura.js) devolve o cliente (padrão) ou os dados da unidade; `geraFatura` retorna `{ id, avisos }` e as telas Faturamento/Comandas mostram os avisos. Nada bloqueia por dado faltante (só o código IBGE do município, exigido pela SEFAZ).

## Fase 372 — Endereço da unidade obrigatório na NFe

`faltasEnderecoUnidade`/`textoEntregaUnidade` (geraFatura.js): linha "Entrega:" dos dados adicionais usa os dados da unidade; faltando endereço/cidade/UF/CEP a geração é recusada com mensagem; UF obrigatória (2 letras) em POST/PUT de unidade.

## Fase 371 — Aviso de AF em nota já autorizada

As AFs entram em `informacoesComplementares` apenas na montagem do JSON de autorização (`informacoesComTudo`). Em nota autorizada a tela avisa que o DANFE não muda.

## Fase 370 — NFe: Opções no topo da lateral

O card "Opções" (Impressão direta) vai para o topo do `aside` da tela NFe.

## Fase 369 — Caixa alta nas telas de entrada

`client/src/lib/caixaAlta.js`: listener `input` em captura converte para maiúsculas (setter nativo, cursor preservado) os campos de texto dentro de `[data-caixa-alta]` (slots diaria/clientes/produtos/funcionarios e diária da Fábrica). `data-minusculas` no campo (ou ancestral) exclui (e-mail NFe).

## Fase 368 — Código sequencial automático em novo cliente

`GET /api/cadastros/clientes/proximo-codigo` devolve o maior código numérico + 1; a tela de Clientes preenche o campo Código ao incluir.

## Fase 367 — Pedidos extras: baixa no menu Outros

A tela de pedidos extras do app principal passou de Programação para **Outros** (`ExtrasBaixa.jsx`): ícone ✔ por linha, pergunta "Processado?" e, confirmando, grava digitado e o pedido sai da lista (Visualizar processados + ↶ para desfazer). Servidor: `GET /api/extras?todos=1` e `PUT /api/extras/digitado {marcar, desmarcar}`. A Fábrica mantém `Extras.jsx` (lançamento).

## Fase 366 — Abas laterais da diária contidas na altura

`.dr2-principal{overflow:hidden}`; `.dr2-abas` com `max-height:100%` e rolagem interna; botões `flex:0 0 auto`, mais compactos com `max-height:860px`. Não reproduzi no Firefox (só Chromium aqui).

## Fase 365 — Cargas: data inteira e Atualizar em ícone

Data 178px; botão ⟳ ao lado (diária e fixa).

## Fase 364 — Roteiro de cargas: data maior

Campo de data do filtro com fonte ~150% (17,5 px).

## Fase 363 — Reiniciar o agente de impressão

Agente v1.3.0: `POST /reiniciar` (também pelo túnel; rota do sistema `POST /api/impressao/reiniciar`) — responde, sobe uma cópia nova com 2 s de atraso e encerra. Botão em Impressoras.jsx. Instalador servido pelo sistema (`services/agente.js`): node direto na tarefa + gatilho AtLogOn + repetição de 5 min, `StartWhenAvailable`, `MultipleInstances IgnoreNew`. Não testado em Windows real.

## Fase 362 — Ordem do texto em informações adicionais

`geraFatura.js`: "Entrega: …" primeiro, depois `informacoes_nf1/2` do cliente; `informacoesComTudo` acrescenta as AFs ao final.

## Fase 361 — Número com milhar lido como 1

`parseBR`/`parseBr`: "1.000" (sem vírgula, grupos de 3) = 1000. Antes `Number("1.000")` = 1: o blur do campo Extra reescrevia o valor exibido e marcava o item como alterado. Teste em nfeCampos.test.js.

## Fase 360 — Localizar produto abre só com o cliente

Retirado o auto-"todos" do `BuscaProduto`; só a caixa manual amplia a pesquisa.

## Fase 359 — Aviso de pasta explicado

O aviso aparece quando `tb_unidades.verificar_pasta = True` (Configurações › "Imprimir informação de pasta alterada"). Texto agora explica e varia conforme o status do dia.

## Fase 358 — Código de produto de qualquer cliente em todas as telas

Removida a validação de dono do produto em faturamento.js (item e cobrar como), comandas.js e Faturamento.jsx; fixa.js e as buscas por código passam o cliente para preferir o dele.

## Fase 357 — Fábrica: clientes da diária 70% maiores

`.dr2-lista-fab .dr2-cli{font-size:20.4px}` (só Fábrica).

## Fase 356 — Diária aceita código de produto de qualquer cliente

`produtoPorCodigo(c, codigo, idCliente)` prefere o produto do cliente e cai para qualquer ativo; `GET /produtos/codigo/:c?cliente=`; `BuscaProduto` liga "todos" quando o cliente não tem resultado.

## Fase 355 — AFs nos dados adicionais da NFe

`informacoesComTudo` (nfeJson.js) acrescenta ao texto da nota as AFs distintas dos itens que ainda não estejam nele. Testes em nfeJson.test.js. O DANFE (PDF) é gerado pela API de NF-e: cor de cabeçalhos/fonte dos dados adicionais não são configuráveis daqui (o gerador local, DANFE_LOCAL=1, já usa títulos pretos).

## Fase 354 — NFe devolução: CFOP dos itens

`POST /nfe/:id/devolucao` grava cfop_codigo 1202 nos itens; `cfopDoItem` usa o CFOP da nota quando ela é devolução e o item não tem CFOP de devolução. Teste em nfeJson.test.js. Observação: CST/CSOSN de ICMS dos itens seguem os da original (a nota usa csosn 900) — se a SEFAZ ainda rejeitar, enviar o código/mensagem.

## Fase 353 — Fábrica sem Cobrança, endereço da unidade, reclamação

`consulta` esconde a coluna Cobrança; `GET /status` devolve endereço/numero/complemento/bairro/cidade/uf/cep da unidade (exibidos em Diaria.jsx); `reclamacoes.js` detecta a coluna do usuário em `information_schema` (id_usuario/usuario_id/…).

## Fase 352 — Cancelar item com resposta imediata

`cancelaItem` (DiariaTab) atualiza a linha de forma otimista, chama `POST /diaria/:id/cancelar`, recarrega e só depois agenda a atualização da lista de clientes. Se a lentidão persistir, verificar índices de `tb_diaria` (id_status; data+id_unidade) usados por `atualizaStatus`.

## Fase 351 — Diária: campo único Cobrança

Substitui Preço + Valor total por "Cobrança": `R$ preço/cada = R$ valor`.

## Fase 350 — Diária: Preço e Valor total na grade

Colunas Preço e Valor total (qtde × preço ÷ cada) entre o Total e a Descrição, também na linha de novo item.

## Fase 349 — Filtro por coluna em cascata

`useFiltroCol.contexto(k)`: valores do ▼ = linhas filtradas pelos outros campos (+ os já marcados no próprio).

## Fase 348 — Conversão só do pendente + filtros por coluna nas cargas

`aplicaConversao` usa `qtdePendente` (total − cobrado) × preço do item; teste em faturamento.test.js. Observação: o servidor usa na comanda o `conversao_produto_qtde` gravado no item — itens já convertidos sobre o total precisam ser reaplicados. Cargas diária/fixa (app principal) ganharam o filtro por coluna (▼) antes só da Fábrica.

## Fase 347 — Botão Cancelado cancela todos os itens

`PATCH /status/:id` com status 3 marca `cancelado=True` em todos os itens da unidade/dia; ao sair de 3 desmarca todos e recalcula o status (`atualizaStatus`). A tela recarrega a grade. Limitação: não distingue itens cancelados antes individualmente.

## Fase 346 — NFe: numeração com mais de um terminal

`autorizaUma` procura o primeiro número livre (API + tb_nfe) a partir de último+1, pula os usados e, em duplicidade 204/539 com número ocupado, avança e reenvia (3x). `nfe_numero` da configuração só cresce (`greatest`). Limite: se o outro terminal usa o sistema antigo sem consultar a API, ele ainda pode pegar o mesmo número no mesmo instante — a repetição automática cobre esse caso.

## Fase 345 — Item cancelado em cinza

Linha cancelada fica cinza também quando é a linha em edição; descancelar devolve a cor normal.

## Fase 344 — Controle de comandas: ordenar

Títulos Comanda/Emissão/Responsável/Valor/Status ordenam a lista (crescente/decrescente); seleção com Shift segue a ordem exibida.

## Fase 343 — Roteiro de cargas: abas no topo

Abas Carga diária/fixa na horizontal, no topo (como no sistema antigo), na mesma faixa do título e do Fechar.

## Fase 342 — Roteiro de cargas compacto

Tela remodelada para ganhar espaço na grade: abas Carga diária/fixa na lateral, faixa fina de título + Fechar, filtros e ações comprimidos, grade mais densa. Dados mantidos como estavam.

## Fase 341 — Produção: filtro e ordenação
Producao.jsx `BarraFiltro` (filtra sem acento, todas as palavras) + `useOrdem` com `definir/inverte`. Conferido no mock.

## Fase 340 — Produção compacta (SeletorData) e emissão liberada em REJEITADA
components/SeletorData.jsx (data grande + calendário flutuante); Producao.jsx `pr2-linha` numa faixa só. NFe: PUT aceita só datas/hora em REJEITADA e `autorizaUma` aceita REJEITADA. O campo de emissão só é bloqueado em AUTORIZADA/CANCELADA/INUTILIZADA/DEVOLVIDO (o XML já tem a data). Conferido no mock.

## Fase 339 — Produto em MAIÚSCULAS
`emMaiusculas` (cad.jsx) mantém o cursor; `Txt maiusculas`; servidor: `emMaiusculasProduto` em `validaProduto` (POST/PUT). Não testado contra MySQL real.

## Fase 338 — Produção em uma linha (e reversão da 337)
A 337 mexeu no Faturamento por engano (o pedido era a tela Produção): revertida. Producao.jsx: `pr2-linha` (calendário + grupos com "Ver produção" no lugar das abas), CSS no fim de styles.css. Conferido no mock.

## Fase 336 — NFe: data de emissão editável
Campo na ficha (NFe.jsx, ao lado de Saída); `dataEmissaoNfe` (nfeJson.js) usa `data_emissao` quando < hoje (hora de Brasília atual), senão agora. `autorizar` confirma quando há nota com data anterior a hoje. A SEFAZ pode rejeitar data muito antiga. Não testado na SEFAZ.

## Fase 335 — Produto: IPI/ICMS nulos viram 0
routes/produtos.js `validaProduto`: `aliq_ipi`/`aliq_icms` ausentes ou null → 0 (campos fora da tela; a Tributação manda). Peso continua obrigatório. Não testado contra MySQL real.

## Fase 334 — NFe: sem quebra de linha nos textos enviados (rejeição 225)
A nota 71745 foi rejeitada com cStat 225; o JSON tinha `\n` em `informacoesComplementares` (vindo de `informacoes_nf2`/texto_corpo). `txt()` em nfeJson.js agora troca controles/quebras por espaço. Causa provável, não confirmada pelo XML. Teste em test/nfe.test.js.

## Fase 333 — Hora com ":00" automático
ItemForm.jsx: `CampoHora` (texto, só dígitos; hora ≤ 23, 1º dígito do minuto ≤ 5) substitui o `input type=time` em HoraGrande (diária e fixa). Testado no mock com Playwright.

## Fase 332 — Diária: letras no Extra/Cada vão para a pesquisa de clientes
DiariaTab.jsx: no handler global de teclado, tecla não numérica com foco em Extra/Cada é redirecionada (foco + keydown sintético) para `ul.dr2-clientes` (type-ahead). Testado no mock com Playwright.

## Fase 331 — Fábrica: data de hoje ao entrar em todas as telas com data
Novo hook `useAoReativar` (lib/dataHoje.js): Mercadorias, Reclamações, Conflitos e Cargas (remonta as abas via `key`). Pedidos extras não tem filtro de data (o novo pedido já nasce com hoje). Não conferido no navegador.

## Fase 330 — Programação da Fábrica: data de hoje ao entrar
Diaria.jsx recebe `ativa` (FabricaApp) e faz `setData(hoje())` nas reativações quando `ehFabrica()`. Não conferido no navegador.

## Fase 329 — Produção da Fábrica: campo de pesquisa sempre visível
`.fbp-pesq` (input) acima da grade, `fontSize` igual ao da grade; Esc limpa, ↓/Enter vai para a grade. Não conferido no navegador.

## Fase 328 — Produção da Fábrica: linha na cor do horário
`tr.rt1/rt2/rt3` + CSS no fim de fabrica.css; contraste: texto escuro em amarelo/verde, branco no azul. Não conferido no navegador.

## Fase 327 — Produção da Fábrica: faixa do topo branca
Só CSS (fabrica.css, bloco final). Não conferido visualmente no navegador.

## Fase 326 — Produção da Fábrica: digitar filtra
`busca` (sem acento, todas as palavras) filtra `linhasM`; seleção acompanha o filtro. Não testado com dados reais.

## Fase 325 — NFe: AF para todos os itens; Faturamento: duplo clique abre a edição
NFe.jsx `transportaAf` (após gravar `ordem_compra` na grade ou na ficha; PUT item a item). Faturamento.jsx: `tdEd` virou `<td>` simples (sem edição na célula). Não testado contra MySQL real.

## Fase 324 — Diária: lista só por nome
Removido o seletor Entrega/Nome; `ordenaPor(r.nome)` fixo.

## Fase 323 — Lista do dia não filtra mais por unidade ativa
O sistema antigo mostra todo `tb_status` da data; o filtro `u.ativo='True'` escondia empresas com programação (ex.: ESC. DO FUTURO). `GET /status` exige só que a unidade exista. Não testado contra MySQL real.

## Fase 322 — Diagnóstico mostra também registros escondidos
`GET /status/ausentes` agora devolve `{total_status, ausentes, ocultos}` (ocultos = tb_status da data cuja unidade está inativa/inexistente). Não testado contra MySQL real.

## Fase 321 — Diária: diagnóstico/inclusão de empresas fora da lista
A lista do dia mostra só quem tem registro em `tb_status` na data e unidade ativa; o "Ativar movimento do dia" só cria registro se `tb_clientes.programacao_ativo='True'`. Novas rotas `GET /status/ausentes?data` (com motivo) e `POST /status/incluir` (cria o status; opcional liga a programação do cliente). Não testado contra MySQL real.

## Fase 320 — Produção da Fábrica: ordenar pelos títulos
Lista mestre ordena por Horário/Qtde/Descrição (padrão horário+referência). Não testado com dados reais.

## Fase 319 — Diária sem trava ao trocar de cliente; Produção da Fábrica clara
Diaria.jsx: `trocaClienteClique` usado também por digitação/setas na lista; falha ao gravar pergunta se descarta. FabricaProducao.jsx: cores via CSS (fundo branco), `useDigitaNaLista` na grade, `ativa` (prop de FabricaApp) → `setData(hoje())`. Não testado com dados reais.

## Fase 318 — Diária: edição do item continua aberta após gravar
Enter (último campo/Extra/Cada) e F5 gravam com `gravar(true)`; o painel só fecha com Esc. Não testado contra MySQL real.

## Fase 317 — Mercadoria: descrição digitada vai para a expedição

- `DiariaTab.jsx`: Enter no campo `produto_descricao` (e blur com expedição vazia), em item mercadoria, grava `produto_descricao_expedicao = descricaoExpedicao(texto, item)` e `referencia_descricao`. Não testado com dados reais.

## Fase 316 — Foco inicial na lista de unidades

- `useDigitaNaLista` marca o contêiner com `data-foco-inicial`; `App.jsx` foca o da aba ativa ao abrir/trocar de aba (250 ms e 1,2 s, sem roubar o foco de um campo de texto da tela).

## Fase 315 — Edita/Desconto: foco nos campos numéricos

- Causa: `Num` era um componente criado dentro do render de `EditaDesconto`; a cada tecla o React recriava o input (perdia o foco). Agora é chamado como função; Enter em Qtde/Cada vai ao Preço e Enter no Preço aplica. Mesmo ajuste em `Barra` (VozAssistente).

## Fase 314 — Comandas: editar/incluir item pela barra

- `Comandas.jsx`: botões Editar item / Incluir item; `EditaDesconto` aceita `item` nulo e `inicio='incluir'` (comanda vazia). Faturada continua bloqueada. Testado só no preview.

## Fase 313 — Ficha Tributos sem espaço vago

- Bloco calculado e botão passam a ficar colados nos campos (sem `margin-top:auto`); substitui a ancoragem no rodapé da Fase 312.

## Fase 312 — Botão Gravar tributo no fim da ficha

- `useEffect([foco])` volta a ficha do item para a aba Produto ao trocar de nota.
- Botão passa para depois do bloco de valores calculados (rodapé da ficha); ajustes de altura para não rolar. (Junto da Fase 311: Ord. Compra em nota emitida.)

## Fase 311 — Ord. Compra em nota emitida; ficha Tributos ajustada

- `PUT /api/nfe/itens/:id`: em nota não PENDENTE aceita só `ordem_compra` (update direto, sem recálculo, auditado); qualquer outro campo continua recusado. A grade deixa de exigir nota pendente para editar a Ord. Compra.
- Ficha Tributos: altura total, campos maiores, botão Gravar em uma linha, bloco "calculado" ancorado embaixo (`margin-top:auto`).

## Fase 310 — NFe: Ord. Compra editável na grade de itens

- `LinhaItem` com input em `ordem_compra` (nota PENDENTE); Enter → `PUT /api/nfe/itens/:id {ordem_compra}` e foco na próxima linha. Não testado com dados reais.

## Fase 309 — Faturamento: Saída acompanha o 2º calendário

- `clicouD2` também grava `emissao` (campo Saída). Sem teste com dados reais.

## Fase 308 — Tela Tributos enxuta

- `lib/tributoGrupos.js`: só ICMS (NCM, CST, alíq., red. base cálculo, red. ICMS NF-e = `red_aliq`, cBenef), PIS/COFINS e IBS/CBS. Removidos da tela (mantidos no banco e no CSV): cest, tipo_trib, natureza, cfop, aliq_ipi, cst_ipi, legislacao, base_legal_*. `red_aliq` só é lido como redução de ICMS (CST 20) — não é do IBS/CBS, como o rótulo antigo sugeria.
- Grade da tela: CST, ICMS, Red., PIS, COFINS, cClassTrib, IBS, CBS. `ncmLimpo` normaliza o NCM ao gravar (máscara e ".0").
- Item da NFe: sai o recolhimento "Outros campos".

## Fase 307 — Emissão só pelo tributo + aba Tributos compacta

- Conferência: o único dado fiscal que a emissão ainda tirava do produto era o NCM (`geraFatura` usava `limpaMask(pro.ncm)` de reserva; item novo nascia com `p.ncm || '19059090'`). Removido: item novo nasce com NCM '0' e `gravaItem` preenche do tributo; `geraFatura` usa só `ncmDoTributo`. Os campos fiscais de `tb_produtos` (aliq_icms, aliq_ipi, classif_fiscal, sit_tributaria) nunca foram lidos na emissão (só a validação "não pode ser nulo").
- Autorização (`routes/nfe.js`): antes de montar o JSON, todo item com `id_tributo` passa por `gravaItem(…, {})` (recalcula do tributo; CFOP/CSOSN do item preservados).
- `GET/POST /api/tributos/migrar-ncm` (só SANCHES; GET = simulação): copia o NCM dos produtos para tributos sem NCM válido; não altera quem já tem; conflito (produtos com NCMs diferentes) é listado e não gravado. Botão "NCM dos produtos → tributos" na tela Tributos.
- Ficha do item › Tributos: grade de 4 colunas, rótulos curtos, sem descrição/textos; campos não usados recolhidos.

## Fase 306 — Campos do tributo que não vão na NFe

- Levantamento no código (nfeJson, geraFatura, nfe.js): lidos na emissão = ncm, sit_trib, aliq_icms, red_b_c_icms (base calculada), red_aliq (percentualReducaoBcIcms), cst_pis/aliq_pis, cst_cofins/aliq_cofins, cst, cClassTrib, pIBS, pCBS, cBenef. NÃO lidos = cest, tipo_trib, natureza, cfop (do tributo), aliq_ipi, cst_ipi (a NFe não envia IPI), legislacao, base_legal_icms, base_legal_pis_cofins.
- `NAO_USADOS_NFE` (lib/tributoGrupos.js): fora da ficha do item (ficam em "Outros campos do cadastro") e marcados na tela Tributos. Nada removido do banco.

## Fase 305 — Item da NFe: aba Tributos = tela completa do Código de tributação

- `lib/tributoGrupos.js` (GRUPOS) compartilhado entre a tela Tributos e a ficha do item; `PUT /api/nfe/tributos/:id` passa a aceitar todos os campos (mesma validação `limpa` de `routes/tributos.js`).
- Ficha do item: sai a repetição (CST/alíquotas/NCM do item); ficam CFOP, CSOSN e os valores calculados (somente leitura). Gravar o tributo vale para todos os itens com o código; os valores gravados em itens já existentes só são recalculados quando o item é gravado de novo.
- ATENÇÃO (pendente de decisão do usuário): `red_aliq` (mostrado no Tributo como "Red. da base" do IBS/CBS) é o que a NFe envia como redução de ICMS no CST 20 (`percentualReducaoBcIcms`, limitado a 99,99), enquanto `impostos()` usa `red_b_c_icms` ("Red. base ICMS"). No tributo 197 são 100 e 61,11. Não alterado; a conferência dos XMLs mostra o que realmente saiu.

## Fase 304 — Comparação com o Código de tributação à vista

- Ficha do item (NFe.jsx, componente `DoTributo`) e NCM do `ProdutoForm`: ao lado do valor do item/produto aparece o valor do tributo (✓ igual / ⚠ diferente). Campos: NCM, CST ICMS, CST IPI/PIS/COFINS, alíquotas ICMS/PIS/COFINS e CFOP (este continua editável).

## Fase 303 — Tributo é a fonte: campos duplicados do item e do produto bloqueados

- `gravaItem`: com `id_tributo`, NCM (`ncmDoTributo`: descarta o ".0" de "19059090.0"), CST ICMS, CST IPI/PIS/COFINS, alíquotas, base e valores vêm sempre do tributo; só `cfop_codigo` e `csosn` aceitam edição na ficha. `geraFatura` também usa o NCM do tributo.
- Produto: ao salvar com tributação, `ncm` = NCM do tributo (`validaProduto`); no `ProdutoForm` o NCM fica bloqueado quando a tributação tem NCM válido.
- Ficha do item (NFe.jsx): campos acima somente leitura quando há tributo.
- Não testado com MySQL real.

## Fase 302 — NFe: abas de item unificadas e conferência dos tributos pelos XMLs

- Ficha do item: 4 abas → 2 (Produto e Tributos; ICMS, IPI/PIS/COFINS e Código de tributação ficam empilhados). Os valores de ICMS/PIS/COFINS/IPI continuam sendo recalculados no servidor a partir do tributo (`gravaItem`).
- `GET /api/nfe/auditoria-tributos?n=60` (`services/auditaTributos.js`): lê os XMLs das últimas notas AUTORIZADAS, pega o que mais saiu por código de produto e compara com `tb_tributos` (NCM, CST/alíquota ICMS, red. base, CST IPI/PIS/COFINS, alíquotas, CST IBS/CBS, cClassTrib, pIBS, pCBS, cBenef). Somente leitura; botão em Mais opções.
- Não testado com XMLs/MySQL reais (só o parser, com teste unitário).

## Fase 301 — Cadastro de clientes: lista à esquerda, edição à direita

- Abas Unidades e Produtos de `Clientes.jsx` invertidas (lista `cd-lado` primeiro, `cd-rola` depois) e grid `.cd-uni` com as colunas trocadas; busca + Ativas/Inativas/Todas da unidade movidas para acima da lista (`.cd-busca-uni`).

## Fase 300 — Faturamento: localizar já carrega os itens

- `mudarUnidade` marca `autoAtualiza`; ao trocar `uniId` a tela chama `atualizar(false)` após 250 ms (rajadas de ↑↓ só carregam a última). Não testado com dados reais.

## Fase 299 — Faturamento: produtos só do cliente do item

- Faturamento: `BuscaProduto` com `cliente` + `soCliente` (sem a opção "todos os produtos"); `resolver` confere `id_cliente`; `PUT /api/faturamento/diaria/:id` recusa `produto_codigo`/`conversao_produto_codigo` de outro cliente.
- Comandas: removida a linha de filtros por coluna (digitar/setas na grade, Fase 298).
- Não testado com o MySQL real.

## Fase 298 — Digitar direto na grade (Comandas e Diária)

- Novo `lib/digitaNaLista.js` (`useDigitaNaLista`): teclas digitadas com o foco na lista montam um texto (some após 1,8 s de pausa) e a primeira linha que contém todas as palavras (sem acento) é selecionada; Backspace apaga, Esc limpa. Campos de formulário mantêm o teclado.
- Comandas e Faturamento: grade de unidades; Diária: lista "Clientes do dia". Campos de pesquisa removidos; setas ↑↓ PgUp/PgDn Home/End navegam entre as linhas. Um selo ⌨ mostra o que foi digitado.

## Fase 297 — Comandas: produtos só do cliente da comanda

- `GET /api/comandas/produto/:codigo?comanda=ID` e `POST /api/comandas/:id/itens` passam a exigir `tb_produtos.id_cliente` = cliente da comanda; produto de outro cliente é recusado ("Produto não encontrado para este cliente").
- Não testado com o MySQL real.

## Fase 296 — Pesquisa de unidade: campo acima da lista, assume a primeira encontrada

- **Comandas**: novo campo de pesquisa geral acima da lista de unidades (procura em unidade, cliente e tipo), com foco automático; Enter assume a primeira, e após 600 ms sem digitar a primeira encontrada já vira a unidade atual.
- **Faturamento**: o campo "Pesquisar unidade/cliente…" ganhou o mesmo comportamento (Enter / pausa na digitação assume a primeira).
- Foco removido do filtro da coluna Cliente, que disputava o teclado com o campo de pesquisa.
- Testado no preview com dados simulados (digitação contínua preservada após a seleção automática); não testado com o MySQL real.

## Fase 295 — Comandas: unidade assumida ao localizar · Faturamento: Enter abre a pesquisa de produto

- **Controle de comandas:** ao digitar no filtro de Unidade/Cliente/Tipo, após ~0,3 s a **primeira unidade encontrada vira a unidade atual** e as comandas já são listadas (como se tivesse clicado). Só reage à digitação no filtro (clicar noutra linha continua valendo) e não interrompe uma comanda em edição.
- **Faturamento › Edição do item:** nos dois campos de **código de produto** (produto e conversão), **Enter com o campo vazio (ou 0) abre a pesquisa de produto**; com código, localiza o produto. Ao sair do campo só localiza se houver código (não abre mais a janela sozinha ao passar com Tab). Nova **lupa 🔎** ao lado de cada código.

## Fase 294 — Cadastro de produto: expedição automática, unidade PC e fiscal enxuto

- **Descrição → expedição:** ao digitar a descrição, a "Descrição para a expedição" é preenchida junto enquanto estiver vazia (ou ainda igual à descrição anterior, ou seja, só espelhada); depois de editada à mão, deixa de acompanhar.
- **Produto novo nasce com Un. = PC** (cadastro de produtos e aba Produtos do cliente).
- **Fiscal:** ficam só **NCM** e **Tributação**. Class. fiscal, IPI %, ICMS % e S. trib. saíram da tela (a nota usa os valores da tributação; as colunas continuam no banco, só não são mais mostradas).

## Fase 293 — Produtos: tributação e cliente com pesquisa

- **Tributação** e **Cliente** do cadastro de produtos usam a mesma lista com pesquisa da Referência (`ComboBusca`): digite parte do código/descrição (ou razão social) para filtrar; ↑/↓, Enter e Esc funcionam. Escolher um cliente continua gerando o código do produto novo.

## Fase 292 — Produtos: referência com pesquisa

- O campo **Referência** do produto era uma lista simples (não aceitava digitação). Agora é uma **lista com pesquisa** (`ComboBusca`): digite parte do código ou da descrição (sem acento/maiúsculas), ↑/↓ navegam, Enter escolhe, Esc fecha, "(nenhuma)" limpa. A aba **Referências da produção** também ganhou pesquisa.

## Fase 291 — Produtos: botões da lista dentro do painel Produtos

- Pesquisa, "Só produtos de um cliente", Mostrar (ativos/inativos/todos), Inativar marcados, Sem uso há N meses, Marcar sem uso, Reativar todos os inativos e Ativar marcados saíram da barra do topo e ficam no topo do painel **Produtos** (aba lista). A barra de cima mantém navegador/Gravar/Cancelar, Tabela de preços, Exportar e Fechar.

## Fase 290 — Produtos: referência da produção

- O cadastro de produtos engolia em silêncio a falha ao carregar `GET /api/cadastros/produtos/referencias` (campo "Referência a ser produzido" ficava sem opções). Agora a falha aparece como aviso de erro.
- Se a referência gravada no produto não estiver na lista carregada, ela aparece mesmo assim como "N - (fora da lista)" em vez de o campo ficar vazio.
- Não consegui reproduzir o problema no ambiente de teste (lista e seleção funcionam); a causa em produção depende do aviso/dado real.

## Fase 289 — NFe: número e status também no "Dados do corpo da NFe"

- No quadro **Dados do corpo da NFe** (Identificação › Número; Final › Status), o administrador (SANCHES) agora vê esses dois campos **editáveis**, cada um com **Gravar** e ↩ (mesma confirmação e mesma rota `PUT /api/nfe/:id/numero-status` da Fase 288). Para os demais usuários continuam somente leitura.

## Fase 288 — NFe: número e status editáveis (administrador)

- Novo cartão **🔧 Número e status** na lateral dos dados da NFe (aparece só para SANCHES): altera o **Nº da NF-e** e o **Status** de uma nota em **qualquer status** (a edição normal só vale para PENDENTE). Pede confirmação, mostra "de → para" e grava só o cadastro (não fala com SEFAZ nem com a API).
- `PUT /api/nfe/:id/numero-status` (403 para quem não é SANCHES; recusa número já usado na mesma série e status fora da lista). Cada alteração fica na **Auditoria** com o valor antigo e o novo.

## Fase 287 — Ferramentas › Voz do assistente (só o administrador SANCHES)

- Nova tela (menu Ferramentas, só para SANCHES): lista as vozes da conta ElevenLabs (`GET /api/ajuda/voz/vozes`), com pesquisa, ajustes de **modelo, estabilidade, semelhança e velocidade**, campo de ID para uma voz própria e **🔊 Testar voz** (ouve sem gravar). **Salvar** grava em `ajuda-voz.json` (pasta do servidor, fora do git; `AJUDA_DIR` muda o local) e vale para todos os usuários; tem prioridade sobre `ELEVENLABS_VOICE_ID` do `.env`.
- Rotas `GET/PUT /api/ajuda/voz/config`, `GET /api/ajuda/voz/vozes`, `POST /api/ajuda/voz/teste`: 403 para quem não é SANCHES. Sem voz escolhida e sem `ELEVENLABS_VOICE_ID`, a narração usa a voz do navegador.

## Fase 286 — Ajuda F1 / "?" com IA (OpenAI) e narração (ElevenLabs)

- **F1** ou o botão **?** (canto inferior direito) abre o painel de ajuda da **tela atual**: resumo, "como usar" e dicas. Funciona também na janela da Fábrica. Texto em `server/src/data/ajuda-telas.json` (fonte única; ao criar/alterar uma tela, atualize-o).
- **🔊 Ouvir** narra a explicação (ElevenLabs; sem a chave, usa a voz do navegador em pt-BR). Cada resposta do assistente também tem 🔊. Narrações repetidas ficam em cache no servidor (poupa créditos).
- **Assistente de IA** (OpenAI, `gpt-4o-mini` por padrão): responde dúvidas de uso com base no `ajuda-telas.json` e na tela atual. Instruído a não inventar; **não recebe dados de clientes, notas ou valores**. Limite de 40 perguntas/min por usuário.
- Configuração no `server/.env` (as chaves ficam só no servidor, nunca no navegador): `OPENAI_API_KEY`, `OPENAI_MODEL`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL` (padrão `eleven_multilingual_v2`). Sem as chaves a ajuda por tela continua funcionando.
- Rotas: `GET /api/ajuda/status|telas`, `POST /api/ajuda/chat|voz` (liberadas também para a Fábrica).

## Fase 285 — Link "O que mudou" e histórico de versões

- Link **O que mudou** ao lado da versão: no rodapé, na tela de login e na janela da Fábrica. Abre o **histórico de versões** (da mais nova para a mais antiga).
- O histórico usa os textos de `client/novidades.json` e, para as fases sem texto próprio, o título da nota do README (`## Fase NNN — título`), embutidos no build (`/version.json`).

## Fase 284 — Atualizações dizem o que mudou

- `client/novidades.json` guarda, por fase, o que mudou em linguagem de usuário. O build o publica em `/version.json`.
- **Aviso de versão nova** (barra azul): botão **O que mudou?** lista as novidades das fases que o usuário ainda não tem.
- **Depois de atualizar**: quadro "✨ O que mudou nesta atualização" aparece uma vez, com as novidades desde a última fase vista naquele navegador (`localStorage paes_fase_vista`). Na primeira vez num navegador só registra a fase, sem quadro.
- **A cada entrega acrescente a fase em `novidades.json`** (um teste falha se a fase do `vite.config.js` não estiver no topo da lista).

## Fase 283 — NFe: Shift+clique marca o lote

- Na lista de notas: clique numa nota, role até o fim e **Shift+clique** noutra — todas as notas entre as duas ficam marcadas (inclusive as que não estão na tela, pois a lista é rolada por janela). Funciona clicando na linha **ou na caixinha**; sem nota clicada antes, parte da nota em foco. O Shift não seleciona mais o texto da linha.

## Fase 282 — Registrar na API: rota de importação conhecida

- A API tem `POST /api/empresas/{empresaId}/nfe/importar` (multipart com o campo `xml`, um ou vários; ou o XML cru com `Content-Type: application/xml`). O botão **🔗 Registrar na API** agora usa essa rota direto (sem procurar swagger), e em seguida baixa da API o XML e o DANFE da nota. `NFE_API_IMPORTAR_XML` / `NFE_API_IMPORTAR_XML_CORPO=raw` só se for preciso mudar.
- Fluxo: nota com XML → **📎 Anexar XML** (se ainda não tiver em disco) → **🔗 Registrar na API** → DANFE do layout aceito.

## Fase 281 — /api/nfe/api-rotas mostra onde procurou o swagger

- Com `total: 0` não dava para saber por quê. Agora a resposta traz `base` (NFE_API_URL em uso) e `tentativas` (cada endereço de documentação testado e o HTTP devolvido; mais endereços de swagger/OpenAPI além dos 4 anteriores).

## Fase 280 — Caminho 1: registrar na API a nota autorizada pelo XML

- Nova ação **🔗 Registrar na API** (dados da NFe, ao lado de Anexar XML): envia o XML autorizado à API de NF-e para ela registrar a nota e gerar o DANFE no layout aceito; depois o app baixa XML/DANFE dela (`POST /api/nfe/:id/registrar-na-api`).
- A rota de importação da API ainda **não é conhecida**: o app a procura no swagger. `GET /api/nfe/api-rotas` lista as operações de escrita da API e as candidatas; se houver uma só, é usada; senão defina `NFE_API_IMPORTAR_XML="POST /api/empresas/{empresaId}/..."` (e `NFE_API_IMPORTAR_XML_CORPO=multipart|json|raw`) no `server/.env`. Se a API não tiver essa rota, a ação avisa.

## Fase 279 — DANFE de nota que a API não conhece, mas tem XML anexado

- Nas Fases 277/278 o gerador local ficou desligado e a nota com XML anexado à mão (a API não a conhece) passou a dar "não achei o XML". Agora, **só como último recurso** (a API não entregou o PDF e não há PDF antigo do sistema), o DANFE é gerado do XML — **sem guardar em disco**. Assim o layout aceito da API volta sozinho assim que ela passar a entregar o PDF, e o layout da biblioteca local nunca fica "grudado" na nota.
- Esse DANFE local tem desenho diferente do da API (canhoto no topo, blocos IBS/CBS); o conteúdo é o mesmo do XML autorizado.

## Fase 278 — DANFE: PDFs antigos do app deixam de ser usados

- Mesmo com o gerador local desligado (Fase 277), as notas que já tinham o DANFE local gravado em disco continuavam abrindo com o layout errado, porque o app lia o arquivo guardado quando a API não respondia na hora.
- Agora os PDFs guardados pelo app com o nome antigo (`<chave>.pdf`) são ignorados: o DANFE é buscado de novo na API (ou usa o PDF do sistema antigo, se existir) e passa a ser guardado como `<chave>-danfe.pdf`. Sem API e sem PDF antigo, aparece o erro.

## Fase 277 — DANFE: acabou o desenho "esporádico" (gerador local desligado)

- Causa do DANFE com layout diferente (canhoto no topo, "NF-e", blocos IBS/CBS): quando a API de NF-e não entregava o PDF (erro 502, empresa/pasta não encontrada), o app gerava o DANFE sozinho a partir do XML (biblioteca `node-pdf-nfe`, desenho próprio) e **guardava** esse PDF no campo do app — então a nota ficava com o layout errado mesmo depois da API voltar.
- Agora o gerador local fica **desligado** (só liga com `DANFE_LOCAL=1` no `server/.env`). Sem o PDF da API ou do disco, o app avisa o erro em vez de trocar o desenho.
- Notas que já guardaram o DANFE local: **Ajustar NFe** esvazia o PDF do app e busca de novo na API.

## Fase 276 — Agente de impressão sobe sozinho todo dia

- O instalador (`agente-impressao/instalar-windows.ps1`) criava a tarefa só "ao entrar um usuário": se o servidor de impressão reiniciasse (atualização do Windows, queda de energia) e ninguém fizesse login, o agente não subia. Agora a tarefa inicia **com o Windows** (conta SYSTEM, sem precisar de login), ao entrar um usuário e **a cada 5 minutos** (vigia: sobe de novo se caiu; se já está rodando, ignora).
- Se as impressoras estiverem instaladas só para o seu usuário (SYSTEM não as enxerga), execute o instalador com `-ComoUsuarioAtual`.

## Fase 275 — NF-e: e-mail de nota que não está na lista · Reclamações: gravação mais robusta

- **Enviar NF-e (e-mail)**: o diálogo podia tentar enviar uma nota que já não estava na lista (linha "em foco" de uma consulta anterior). Agora só vale a nota visível; ao recarregar a lista o foco antigo é descartado.
- O erro "Falha ao localizar a empresa na API / não achei a pasta do CNPJ …" é de configuração: o CNPJ do emitente da nota não existe na API de NF-e nem em `NFE_ARQUIVOS_DIR` (precisa conter `<CNPJ>/NFe/<aaaamm>/...`).
- **Reclamações**: a gravação não manda mais `usuario_id` nulo e preenche telefone/reclamação/contestação vazios com texto vazio (evita recusa do MySQL).

## Fase 274 — Comanda: descrição em mais de uma linha e "preço x qtde = total"

- Na comanda impressa, cada item agora tem a descrição na largura toda (43 colunas) e o que não couber vai para a linha de baixo; em seguida uma linha à direita com **preço x qtde = total** (ex.: `0,700 x 325 = 227,500`). O cabeçalho passa a ser "Qtde Descricao do produto". Resto do cupom inalterado (o demonstrativo continua como estava).
- Conferido pelo texto gerado; não impresso.

## Fase 273 — Etiqueta adesiva do item idêntica à antiga

- A etiqueta adesiva do item (expedição) usava um desenho antigo do app: "Sexta-feira" com inicial maiúscula, CANCELADO em caixa branca sobre as quantidades ("100 + (CANCELADO)"), sem quadro da observação nem caixa da informação. Agora usa o mesmo desenho do sistema antigo: nome em cinza, dia em minúsculas, quantidades "orig + alt = total", **CANCELADO em caixa preta com letra branca**, quadro pontilhado da observação, caixa da informação com o contador "(n)". Os ajustes de posição do editor de etiquetas passam a ter os mesmos campos da etiqueta de carga.
- Conferido por imagem renderizada; não impresso.

## Fase 272 — NFe: botão ✉ na linha de todas as notas processadas

- O ícone ✉ da linha só aparecia nas autorizadas; agora aparece em toda nota que não esteja PENDENTE (cancelada, inutilizada, devolvida, rejeitada), igual ao envio liberado na Fase 271.

## Fase 271 — NFe: e-mail para todas as notas, menos as pendentes

- O envio por e-mail agora vale para **todas** as situações exceto PENDENTE: autorizada e devolvida (XML + DANFE, texto padrão), cancelada (aviso de cancelamento + XML do evento), **inutilizada** (aviso com protocolo e justificativa, sem anexo) e rejeitada (aviso com o motivo, sem anexo). Como inutilizada/rejeitada costumam não ter cliente com e-mail, o destinatário pode ser digitado na janela de envio (uma nota).
- Não testado com SMTP real.

## Fase 270 — Cupom: primeira linha (COMANDA) não perde o começo

- Sem os NULs da Fase 268 a matricial perdia o início da 1ª linha logo após o reset (ESC @): "COMANDA" saía cortado e pequeno. Agora o início do cupom leva 24 NULs (ignorados) depois do reset; as demais linhas seguem como na Fase 269 (SO + texto + DC4).
- Não testado em impressora real.

## Fase 269 — Cupom: letra larga igual ao Teste de letras (só COMANDA e 1ª linha saíam grandes)

- Na foto da Fase 268 só "COMANDA" e a linha seguinte ("Responsavel") saíam grandes; data, cliente e total saíam normais. A diferença para o Teste de letras (que saiu certo) era o `ESC M`/`ESC E`/NULs antes do código de letra larga e a falta do cancelamento no fim da linha. Agora cada linha larga é exatamente **SO + texto + DC4 + quebra de linha**, e as linhas normais não levam código nenhum (só o negrito global do início). Sem NULs.
- Não testado em impressora real além dos testes automáticos.

## Fase 268 — Cupom: não perde letras da data e do cliente; nome do cliente quebra em linhas grandes

- Ao trocar para letra larga a impressora perdia os primeiros caracteres da linha (data e cliente): cada estilo agora envia 10 NULs (ignorados) depois do código para absorver a troca de modo.
- O nome do cliente na letra larga cabe em 24 colunas; nomes maiores **quebram em duas ou mais linhas grandes** (nas palavras) em vez de cortar o final. Vale para comanda e demonstrativo.
- Não testado em impressora real: se ainda faltar letra no começo, avisar quantas.

## Fase 267 — Cupom: letra larga SO por padrão e avanço de papel no final

- O Teste de letras da matricial mostrou que as linhas **1 (SO)** e **2 (ESC W)** saem grandes, 3 (ESC !) normal e 4 (GS !) imprime "!". O padrão agora é **SO**, o mesmo código do sistema antigo (#14), então COMANDA, data, cliente e "Vr total R$" saem em letra larga sem precisar configurar (a caixa Letra larga continua em Configurar impressoras).
- **Totalizador que não aparecia**: a impressora não corta e, depois da última linha, o papel só avançava 4 linhas; o "Vr total" e a assinatura ficavam dentro da impressora quando se rasgava o cupom. Agora o cupom termina com 9 linhas de avanço.
- Não testado em impressora real além do teste de letras enviado.

## Fase 266 — Cupom: letra larga escolhida por impressora (Teste de letras)

- A Fase 265 não imprimiu nada na matricial: cada impressora entende um código diferente de letra larga e eu estava chutando. Agora o **padrão não envia nenhum código de tamanho** (só ESC M / ESC E, que a impressora já aceitava — imprime tudo, títulos só em negrito).
- Em **Configurar impressoras**, nas linhas de cupom (comanda, cupom da expedição) há **Teste de letras** (imprime 4 linhas, cada uma com um código: 1 SO, 2 ESC W, 3 ESC !, 4 GS !) e a caixa **Letra larga**: escolha o número da linha que saiu grande e os títulos passam a usar esse código (24 colunas). Fica salvo nesta estação.
- Não testado em impressora real.

## Fase 265 — Comanda na matricial: sem ESC ! (volta a ESC M/ESC E + códigos da matricial)

- Depois de eu trocar para ESC ! (Fases 262–264), a impressora matricial de cupom passou a perder partes da comanda (saía só o valor total). O texto agora usa apenas **ESC M / ESC E** (como na versão que imprimia tudo) e os códigos da matricial do sistema antigo: **SO** (largo) nos títulos, **DC4/DC2** (normal) nos demais; nada de `GS !` nem `ESC !`. Itens em fonte A de 48 colunas (46 usadas).
- Não testado em impressora real; se o resultado não vier completo, enviar uma foto e o modelo da impressora.

## Fase 264 — Comanda: itens em fonte A (letra maior, papel cheio)

- A Fase 263 deixou o item em fonte B de 63 colunas e a letra ficou miúda, sobrando ~20% nas laterais. Voltei às linhas de 46 colunas (Qtde 4, Descrição 24, Vr Un. 6, Vr total 9) e agora o estilo dos itens/cabeçalhos usa a **fonte A** (48 colunas) da térmica, que é a que enche a largura do papel e dá a letra maior da comanda desejada. Título largo (largura dupla) e demais estilos como na Fase 263. Vale para comanda e demonstrativo.
- Não testado em impressora real.

## Fase 263 — Comanda: ocupa a largura toda e letra larga (códigos da matricial)

- **Largura**: as linhas condensadas tinham 46 colunas de 64 possíveis (térmica de 80 mm, fonte B), por isso a comanda ocupava só ~70% do papel. Agora têm 63 colunas (Qtde 5, Descrição 35, Vr Un. 8, Vr total 12; tracejados e assinatura acompanham). Vale para comanda e demonstrativo.
- **Letra larga**: cada estilo manda o `ESC ! n` e também o código da matricial do sistema antigo (SO largo, SI condensado, DC2 normal); a impressora usa o que entende e ignora o outro.
- Não testado em impressora real: se a letra do título não aumentar, me diga o modelo da impressora.

## Fase 262 — Comanda: estilos por ESC ! (sem GS) — corrige o "!" no começo das linhas

- A impressora do cliente ignorava o comando GS ! (tamanho do caractere) e imprimia um "!" no início de cada linha, sem aumentar a letra. O cupom agora usa só **ESC ! n** (modo de impressão): largo = largura dupla + negrito (24 colunas), normal, condensado = fonte B. Nenhum GS é enviado no texto (o corte ao final continua sendo GS V).
- Se o corte não funcionar na impressora, é o GS V: me avise o modelo.
- Não testado em impressora real.

## Fase 261 — Comanda: título em letra larga como no sistema antigo

- No cupom ESC/POS (texto nativo), o estilo "largo" (COMANDA, data por extenso, nome do cliente, "Vr total R$") saía em **altura dupla** (letra alta e estreita). Agora sai em **largura dupla** (GS ! 0x10, equivalente ao #14 da matricial), em 24 colunas, como na comanda desejada. Itens e cabeçalhos continuam condensados (fonte B) e "Responsável" em fonte normal. Vale para comanda e demonstrativo. Teste novo em `rasterizar.test.js`.
- A impressora do tipo de documento precisa estar em destino de linguagem **escpos** (texto nativo); em destinos de imagem o cupom é desenhado como figura e a letra sai condensada.
- Não testado em impressora real.

## Fase 260 — Fábrica/Produção: linha marcada inteira

- Na lista da Produção, a linha atual agora fica toda marcada (antes a célula da coluna atual voltava à cor normal e parecia "cortada"); a coluna atual ganha só um contorno. Navegando com ↑ ↓ a linha atual sempre fica visível (rola sem esconder sob o cabeçalho).
- Só build; não conferido em tela.

## Fase 259 — Cargas: Região só com as regiões da entrega

- O filtro Região da Carga diária (rádios na Fábrica, lista no Faturamento) mostra apenas as regiões que constam nas entregas da data escolhida, mais "Todos". Novo `GET /api/cargas/regioes?data=`; o filtro passa a ir pelo nome da região (`regiao_nome`), então regiões fora da lista fixa antiga também funcionam. Trocar a data refaz a lista; se a região escolhida não existir na nova data, volta para "Todos".
- A aba Carga fixa continua com seus quadradinhos de região fixos.
- Servidor: 165 testes passam; tela conferida só no preview.

## Fase 258 — Fábrica: botões Tema e Atualização

- A barra da Fábrica ganhou **Tema** (modo claro/escuro, tamanho da letra, temas prontos; abre um quadro sobre a tela e vale só neste computador, sem gravar no servidor) e **Atualização** (recarrega o sistema para pegar a versão nova), com os ícones do sistema antigo.
- Conferido só no preview.

## Fase 257 — Cargas: contraste da linha marcada

- A linha marcada/em foco usava uma mistura do azul do tema com branco, com letra branca: em alguns temas as letras sumiam. Agora a linha marcada é azul fixo (#1f5fb4) com letra branca, em qualquer tema (também sobre linhas amarelas, canceladas ou separadas); a linha só em foco ganha filetes azuis.

## Fase 256 — Fábrica/Cargas: total de pães

- Rótulo "Total de pães" no total da Carga diária (soma do =Total das linhas filtradas) e total também na Carga fixa (soma da Qtde). Acompanha o filtro por coluna.

## Fase 255 — Fábrica: Cargas no layout do sistema antigo (filtro e ordem por coluna)

- Só na janela da Fábrica (o Faturamento continua como estava): Cargas ganhou o layout compacto do Delphi — grupos de rádios no topo (Tipo/Embalagem, Programação/Expedição, Carga/Ítens, Extra, Região), data grande + **Atualizar**, abas Carga diária/fixa em formato de aba, grade ocupando o resto da tela.
- Cada título de coluna tem **▼** com a lista de valores e caixas (como o cxGrid): marque os valores que devem aparecer; vários campos se combinam. Clicar no título ordena. Embaixo: total (=Total), expressão do filtro `((Descrição = …) or (…))`, **✕** limpa e a caixa liga/desliga o filtro. Também na Carga fixa.
- Etiqueta do item, "Separar" por número e edição de acomodação/itinerário continuam disponíveis (botões compactos ao lado da data; o log de impressão lateral não aparece na Fábrica).
- Conferido só no preview com dados de exemplo.

## Fase 254 — Correção: restrições da Fábrica vazavam para o Faturamento

- O perfil "Fábrica" (só consulta, sem botões de ajuste/edição) era ligado ao carregar o módulo da Fábrica, que o App importa sempre — por isso valia também no Faturamento. Agora o App liga o perfil só enquanto mostra a janela da Fábrica; no Faturamento tudo fica liberado como antes.
- Não testado em tela real (só build).

## Fase 253 — Fábrica/Produção: descrição dos Especiais

- A aba Especiais mostrava a coluna "Descrição do produto" vazia: a tela lia `referencia_descricao`, campo que o resumo da produção não devolve (ele devolve `descricao`). Agora lê `descricao` nas duas abas.
- Não testado com dados reais (só build).

## Fase 252 — Fábrica: Programação só consulta; setas no detalhamento da Produção

- **Fábrica, Programação diária e fixa**: só consulta/pesquisa. Sem barra de botões (Incluir, Alterar, Excluir, Salvar…), sem tela de edição de itens, sem menu do botão direito, sem lixeira nas linhas, sem "Ações do dia" e sem trocar status. No servidor, a máquina só-Fábrica também é barrada (403) em qualquer gravação em `/diaria` e `/fixa` (a etiqueta do item continua liberada).
- **Fábrica, Produção**: no Detalhamento de destino, ↑ ↓ (Home/End) navegam entre os clientes, com a linha atual em vermelho/amarelo; → na lista vai ao detalhamento e ← volta; clique também seleciona.
- Testes do servidor atualizados (165 passam). Não testado em tela real.

## Fase 251 — Código do dispositivo no rodapé

- O rodapé do sistema (e a barra de status da janela da Fábrica) mostra **Dispositivo: código**, o mesmo da tela Dispositivos autorizados, para o usuário informar ao administrador sem precisar ser bloqueado.
- Não testado em tela real (só build).

## Fase 250 — NFe: bloqueio de itens com valor zerado

- Autorizar (individual e em lote) agora recusa item com quantidade, preço ou valor total do item zerado ou negativo (antes só quantidade/preço igual a zero). A mensagem aponta o item. Teste novo em `nfe.test.js`.
- Não testado contra SEFAZ/MySQL reais.

## Fase 249 — Fábrica/Produção: detalhamento de destino maior e redimensionável

- O painel "Detalhamento de destino" (cliente, hora, qtde, entrega…) abre mais largo (520 px) para mostrar todas as colunas sem rolar, e há uma barra entre a lista e o painel: arrastar aumenta ou diminui. A largura fica lembrada no navegador.
- Não testado em tela real (só build).

## Fase 248 — E-mail de NF cancelada, pesquisa em Dispositivos, janela da Fábrica

- **NFe cancelada por e-mail**: o envio agora aceita notas CANCELADAS. Assunto e texto próprios (chave, protocolo e data do cancelamento, justificativa) e anexos: XML da nota, XML do evento de cancelamento e PDF do cancelamento (o PDF é opcional; sem o XML do cancelamento o envio é recusado).
- **Dispositivos autorizados**: campo de pesquisa (código, descrição, usuário, IP, navegador).
- **Fábrica + Faturamento**: dispositivo liberado para as duas áreas entra no sistema completo e não mostrava a janela da Fábrica. Agora há o botão **🏭 Fábrica** na barra (e **↩ Faturamento** para voltar); a escolha fica lembrada no navegador.
- Não testado: SMTP/API de NF-e reais, MySQL real.

## Fase 247 — Correção: itens da NFe sumiam atrás do cabeçalho

- Na 246 dei à tabela de itens a classe `nfe-itens`, que já era a do bloco inteiro (altura mínima 261 px): o cabeçalho ficou gigante e cobriu as linhas. Agora a classe é `tb-itens-nfe` (o alinhamento à direita continua).

## Fase 246 — NFe: itens alinhados à direita

- Grade de itens da NFe: títulos e valores de **Preço unitário, Qtde. e Valor do item** (e o total do rodapé) alinhados à direita.

## Fase 245 — NFe: valor alinhado à direita

- Coluna "Valor da NF" da grade: título e valores alinhados à direita (dígitos de largura fixa).

## Fase 244 — NFe: ícone dos dados da nota

- O ícone da linha que abre os dados da NFe passou de 📋 para **📝** (folha com lápis).

## Fase 243 — NFe: ícone de comandas na linha; barra mais enxuta

- Cada linha da grade ganhou o ícone **🧾** (comandas ligadas à nota). O botão **Comandas** passou para **⋯ Mais opções**. O botão **＋ Criar** também foi para **Mais opções**. O botão **Marcar todas/Desmarcar** saiu da barra: fica só a caixa do cabeçalho da grade.

## Fase 242 — NFe: Ajustar e Pastas XML no menu "Mais opções"

- Os botões **🛠 Ajustar NFe** e **📁 Pastas XML** saíram da barra e foram para o menu **⋯ Mais opções** (antes "Mais ações"). Mesmas funções.

## Fase 241 — NFe: anexar o XML autorizado manualmente

- Em Dados da NFe, ao lado de "Arquivo XML (sistema novo)": **📎 Anexar XML** (rota `POST /api/nfe/:id/xml-upload`). Para nota que a API não conhece (404) e cujo XML só existe no sistema antigo. Valida: XML de NF-e com `<protNFe>` (autorizado), emitente = CNPJ da empresa, chave/número iguais aos da nota. Guarda no campo do app, preenche a chave se faltava e esvazia o PDF do app (DANFE sai do XML). Registrado na Auditoria.

## Fase 240 — XML: pasta do mês (aaaamm), não do dia

- O XML no padrão do sistema antigo passa a ir para `…/<cnpj>/NFe/<aaaamm>/NFe/<chave>-nfe.xml` (ex.: 202611), e não mais `<ddmmaaaa>` (11112026). Notas já gravadas com dia continuam sendo lidas pelo caminho que está no banco.
- Botão **📁 Pastas XML** (NFe): simula, pergunta e então move os arquivos que ESTE servidor enxerga para a pasta do mês e corrige `nfe_xml_file`/`nfe_xml_app` (rota `POST /api/nfe/migrar-pastas-xml`, `?simular=1` só conta). Arquivos que só existem no N: da máquina do cliente (gravados pelo agente) não são vistos pelo servidor: ficam como estão (aparecem como "fora deste servidor"); para esses, use Ajustar NFe, que regrava pelo agente na pasta nova. O agente antigo não precisa mudar (grava no caminho que recebe).

## Fase 239 — Correção: DANFE de nota do sistema antigo (XML em N:/)

- Regressão da fase 238: ao ler o arquivo, o app ignorava o caminho N:/ do sistema antigo (que `paraLocal` converte para a pasta local) e, com a API devolvendo 404, não achava o XML. Agora a leitura tenta o campo do app e, se o arquivo não existir em disco, o campo do sistema antigo; a gravação continua só nos campos do app.

## Fase 238 — NFe: campos próprios do sistema novo para XML/DANFE

- Novas colunas `tb_nfe.nfe_xml_app` e `nfe_pdf_app` (criadas sozinhas, `varchar(500)`). O app novo lê/grava **só nelas**; `nfe_xml_file`/`nfe_pdf_file` ficam para o sistema antigo (N:/…) — "Ajustar", o agente do N: e quem editar o caminho antigo não afetam mais o DANFE do app. Notas antigas: sem valor em `_app`, o app usa o campo antigo se **não** for N:/, senão baixa da API e preenche o campo novo.
- Emissão nova grava nos dois pares. "Ajustar" esvazia só o PDF do app. Nova rota `POST /api/nfe/:id/refazer-arquivos` (botão **♻ Refazer pela API** em Dados da NFe): baixa XML/DANFE de novo para os campos do app; se falhar, devolve o que havia.
- Os quatro caminhos são editáveis em Dados da NFe (rota `PUT /:id/arquivos`), com o valor anterior na Auditoria. Não testado em MySQL real (o `alter table` roda no primeiro acesso a /api/nfe; o usuário do banco precisa ter permissão de ALTER).

## Fase 237 — NFe: editar o caminho do XML/PDF

- Em "Dados do corpo da NFe", **Arquivo XML** e **Arquivo PDF** ficam editáveis em qualquer situação da nota (botão Gravar / ↩), para corrigir o apontamento quando o DANFE não imprime depois de "Ajustar". Rota `PUT /api/nfe/:id/arquivos` (máx. 500 caracteres); o valor anterior vai para a Auditoria. Vazio no XML faz o sistema buscar o XML de novo na API quando o DANFE for pedido.

## Fase 236 — Ícone "impresso" atualiza entre terminais

- O app grava `nfe_impresso` no servidor, mas outro terminal só via o ícone ao recarregar a lista. Agora a tela de NFe consulta `GET /api/nfe/impressos?ids=…` a cada 12 s (janela visível) e atualiza o 🖨️ das notas da lista (também desmarca se alguém desmarcar). Pode levar até ~12 s.

## Fase 235 — DANFE de várias notas: vias juntas, nota por nota

- Na impressão direta (agente) de notas marcadas, cada nota sai com as suas vias seguidas (70238, 70238, depois a próxima), em vez de um PDF único com todas as notas. Cada nota é baixada e enviada ao agente uma a uma; notas que não têm DANFE (não autorizadas) são puladas e anotadas no Log. Sem impressão direta (pré-visualização), continua o PDF único. Não testado com impressora real: depende de o agente repetir o job `copias` vezes de forma agrupada (uma nota de 1 página sai A, A).

## Fase 234 — Diária: campos da edição com as cores do tema

- Os campos que eram vermelho (hora, produto, descrição p/ expedição, extra) e amarelo (data, descrições, qtde fixa, preço, cada, total) agora usam o tema: vermelho → tom claro da cor dos botões; amarelo → tom claro da cor da barra (`--leg-v`/`--leg-a` em lib/tema.js). Texto continua preto e negrito, mesmo tamanho. Com o tema Padrão (laranja/azul) o visual deixa de ser vermelho/amarelo; para parecer com o antigo, escolha botões vermelhos e barra amarela em Aparência.

## Fase 233 — Cadastro de clientes: lista de clientes ao lado de Unidades e Produtos

- Nas abas Unidades e Produtos, a lista de clientes fica à esquerda (300 px, com busca e ordenação); clicar em outro cliente troca as unidades/produtos sem voltar à aba Clientes. Botão **⬌ Clientes ao lado** liga/desliga (lembrado no navegador). A aba "Lista de clientes" continua como estava.

## Fase 232 — Cadastros: ordenar clicando no título da coluna

- Clientes, Unidades e Produtos (e a lista de clientes/produtos dentro de Produtos): clique no título para ordenar crescente (▲), de novo decrescente (▼), de novo volta à ordem original. A escolha fica lembrada por navegador (`useBusca(lista, campos, nome)` + `GradeCad ordem/onOrdenar`). Em Unidades a ordem vale para todas as páginas, não só a visível.

## Fase 231 — Busca de produto: mais resultados e aviso

- A janela "Localizar produto" cortava em 50 sem avisar. Agora mostra até 300 e, se houver mais, avisa para digitar mais letras.

## Fase 230 — Unidade: cliente com código

- Em Unidades, o "Cliente dono da unidade" e a lista de "Mudar de cliente" mostram `código · razão social`.

## Fase 229 — Unidade: mudar de cliente

- Cadastro de unidades › **🔁 Mudar de cliente** (rota `POST /cadastros/clientes/unidades/:id/mudar-cliente`, numa transação). Passam para o novo cliente: a unidade, a programação fixa (`tb_fixa`) e `tb_status`/`tb_diaria` de hoje em diante. Dias passados, comandas e notas ficam com o cliente antigo. Produtos não mudam (continuam do cliente a que pertencem). SQL só testado com stub (sem MySQL real).

## Fase 228 — Diária: cliente no painel do item; busca de produto com "todos os produtos"

- O painel lateral do item mostra o **nome do cliente** (razão social) acima da unidade (o texto que já aparecia é o da unidade).
- A janela "Localizar produto do cliente" ganhou a opção **Pesquisar em todos os produtos** e, quando o cliente não tem produto ativo, explica o motivo em vez de só "Nenhum produto encontrado". A causa de o cliente BENASSI vir vazio (produtos com `id_cliente` diferente, ou inativos) não foi confirmada: depende dos dados reais.

## Fase 227 — Diária: F2 Incluir não fica mais "morto"

- O botão/atalho **F2 Incluir** ficava desabilitado (sem aviso) enquanto houvesse alteração pendente em outro item. Agora grava a alteração pendente e abre o item novo; se não der para gravar, mostra o motivo. Sem cliente selecionado, avisa. Testado no preview (mock); a causa relatada pelo usuário em produção não foi reproduzida — se persistir, anotar a mensagem exibida.

## Fase 226 — Aviso de nova versão

- O build publica `/version.json`; o app confere a cada 2 min e ao voltar para a aba. Se mudou, mostra a faixa "Nova versão disponível" com **Atualizar agora** (recarrega) e **Depois**. Não recarrega sozinho, para não perder digitação (ex.: Programação diária). Vale a partir desta versão: quem estiver numa versão anterior precisa de um Ctrl+F5 uma vez. O servidor web precisa servir `version.json` sem cache longo (o app pede com `no-store`).

## Fase 225 — Listagem de unidades com quadros para anotações

- A impressão "Listagem das unidades" ganhou 4 quadros em branco por unidade (cabeçalho cinza, linhas mais altas para escrever). Não conferido em impressora.

## Fase 224 — Cadastro de unidades: filtro por situação

- Substitui "Esconder inativas" por **Ativas / Inativas / Todas** (padrão: ativas), igual ao de clientes. A rota `GET /cadastros/clientes/unidades` aceita `situacao=ATIVO|INATIVO|TODOS` ("ativa" = unidade ativa **e** cliente ativo, como o filtro antigo; `esconder=1` continua valendo). SQL não testado em MySQL real.

## Fase 223 — Cadastro de clientes: filtro por situação

- A lista abre só com clientes **ativos**; botões **Ativos / Inativos / Todos** na barra. Trocar o filtro leva o foco ao primeiro cliente da lista filtrada. Filtro no cliente (a rota não mudou). Não testado em tela real.

## Fase 222 — Devolução: acesso e conferência da NF-e referenciada

- Na seção "NFe referenciada" da devolução: para cada chave, resumo da nota original (nº/série, emissão, cliente, situação), botão **🔍 Ver nota original** (janela somente leitura com itens e total) e sugestão das notas do mesmo cliente.
- Conferências: chave de 44 dígitos com DV, mesmo destinatário, original não cancelada/autorizada (bloqueiam a autorização); avisos para produto fora da original, quantidade maior e devolução duplicada.
- Na nota **original** (ex.: DEVOLVIDO) aparece o cartão **↩ Devolução gerada** com o botão **🔍 Ver devolução** (notas cuja referência é a chave desta nota).
- Rota `GET /api/nfe/:id/referencia-analise` (devolve também `devolucoes`). Não testado contra MySQL/SEFAZ reais.

## Fase 221 — Diária: painel do item mais enxuto
- A linha do topo do painel ("Alterando item · cliente · data · F5 salva · Esc cancela") virou um **painel na lateral direita** do próprio formulário (badge, cliente, data, "não salvo" e as teclas F5/Esc): ganha-se uma linha.
- **Memos** (Anotações p/ faturamento e Informe p/ produção) bem mais estreitos e baixos; campos de 32 px, espaçamentos e margens reduzidos — o painel ficou menor sem mexer na fonte do sistema antigo.
