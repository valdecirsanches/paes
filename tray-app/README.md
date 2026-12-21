# AppBakery Tray

Programa de bandeja (Windows) que abre o AppBakery numa janela própria e mostra, no ícone, se o **servidor** e o **agente de impressão** estão respondendo — e de que lado está a falha.

- **Verde**: servidor e agente ok. **Amarelo**: servidor ok, mas o agente está parado ou sem conexão com o sistema. **Vermelho**: nenhum endereço do sistema responde (a dica do ícone lista o motivo de cada um).
- Usa o **primeiro endereço que responder** (rede local primeiro) e troca sozinho se ele cair (após 2 verificações seguidas).
- Sem conexão: mostra uma página com os motivos e o botão "Tentar agora"; abre o sistema sozinho quando o servidor voltar.
- Fechar a janela minimiza para a bandeja. Menu: abrir, verificar agora, página do agente, abrir no navegador, pasta da configuração, iniciar com o Windows, sair.
- Opcional: `ajustarAgente` grava os endereços no agente (1.9.0+), e `agenteComando` inicia o agente se ele estiver parado.

## Como obter o .exe
- **GitHub**: Actions › "AppBakeryTray (exe do Windows)" › Run workflow; baixe o artefato `AppBakeryTray`.
- **No Windows com o SDK .NET 8**: rode `publicar.bat` → `publicar\AppBakeryTray.exe` (um arquivo, não precisa instalar o .NET).
- Requer o **WebView2 Runtime** (já vem no Windows 11 e no Edge atualizado; se faltar, o programa avisa e abre a página de download).

## Configuração
`%LOCALAPPDATA%\AppBakeryTray\appbakery.json` (criado na primeira execução; veja `appbakery.exemplo.json`). Edite os `enderecos` e reinicie o programa.

## Teste sem Windows (Ubuntu)
A lógica (verificação, cores, troca de endereço, ajuste do agente, configuração) fica em `Core/` e tem versão de console:
```
cd tray-app/Cli
dotnet run -- --teste          # autoteste com servidores de mentira
dotnet run -- --uma-vez        # verifica o seu servidor e agente reais (código 0 verde, 1 amarelo, 2 vermelho)
dotnet run                     # acompanha continuamente
```
Use `--config arquivo.json` para outro arquivo. O mesmo `--uma-vez` serve para o teste de queda de internet: mostra se o servidor e o agente respondem.
