# Pesquisa: computer use no Houdini

> Pesquisa de 09/12/2026 para a frente 7 da etapa 2 (`BRAINSTORM_ORQUESTRADOR_ETAPA2.md`, seção 3.7). Só pesquisa:
> nada foi implementado. Pedido do Marcus: "o mesmo que o Orca usa", ou seja, um agente que controla janelas, mouse e
> teclado do Windows quando CLI e arquivo não bastam.

## Resumo

- O computer use do Orca no Windows **não é um executável**: é um script PowerShell com C# embutido
  (`runtime.ps1`), com **licença MIT** e código no repositório público. Ele roda sozinho, sem o Orca aberto, e fala
  JSON por stdio. Dá para levar para o Houdini.
- Ele age **em segundo plano só pelo que a UI Automation alcança** (clicar num botão pelo elemento, preencher um campo,
  rolar). Clique por coordenada, atalho de teclado e arrasto tomam a janela da frente, e o script recusa essas ações
  enquanto a pessoa não autoriza.
- No Windows, o Claude Code de terminal **não tem** computer use próprio: o servidor `computer-use` embutido é só
  macOS na CLI. O app Claude Desktop tem no Windows, mas não serve aos terminais do Houdini. É por isso que o Houdini
  precisa trazer o seu.
- **Recomendação:** caminho A. O Houdini leva o `runtime.ps1` do Orca e o expõe aos agentes como um servidor MCP
  próprio, com a ficha do terminal e a aprovação por app na tela do Houdini. Começar com um protótipo de 3 dias, e
  usar o Cua Driver (caminho B) só como comparação no mesmo teste.

---

## 1. Como o Orca faz

Instalação lida: Orca **1.4.271** (`%LOCALAPPDATA%/Programs/orca/resources/app.asar.unpacked/out/package.json`;
`resources/bin/orca.exe --version` → `1.4.271`). A última release pública é a v1.4.301 (`gh repo view stablyai/orca`).
Nenhuma ação que clica ou digita foi executada. O Orca estava fechado, então a árvore de uma janela real não foi lida
(ver "Não conferido").

### 1.1 De onde vem

| Peça | O que é | Evidência |
|---|---|---|
| Provider do Windows | `runtime.ps1`, script PowerShell de 139 KB e 2.784 linhas, com C# compilado na hora (`Add-Type`, P/Invoke). Não tem `.exe` nem `.node` próprio. O handshake diz `provider = "orca-computer-use-windows"`, `providerVersion = "1.0.0"`, `protocolVersion = 1`. | `resources/computer-use-windows/runtime.ps1`, função `Get-OrcaHandshake` (linha 1848) |
| Sidecar | Processo Node que o Orca inicia. Chama `powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File runtime.ps1 -Serve`. Se a política bloquear, tenta de novo com `Bypass`. Se o modo serve falhar, roda um PowerShell por operação, passando um `operation.json`. | `resources/app.asar.unpacked/out/main/computer-sidecar.js` (achado do levantamento local, não reli) |
| CLI | `orca computer <subcomando>` fala por RPC (`computer.getAppState`, `computer.click`…) com o **app Orca aberto**. Com o Orca fechado, responde "Orca is not running". | `resources/bin/orca.exe computer --help`; `out/cli/computer/computer.js` |
| Skill | `~/.claude/skills/orca-computer-use/SKILL.md` é um stub que manda rodar `orca skills get computer-use`. O guia completo vem embutido no CLI. | `out/cli/skills/bundled-skill-guides.js` |
| macOS e Linux | Helper nativo "Orca Computer Use.app" (macOS) e `runtime.py` (Linux). Não estão instalados aqui. | Strings em `computer-sidecar.js`; repositório: `native/computer-use-linux`, `native/computer-use-macos` |

### 1.2 APIs do Windows que usa

Tudo está em `runtime.ps1`:

| Função | API | Evidência |
|---|---|---|
| Árvore de elementos e ações sem mouse | UI Automation **gerenciada** (.NET `System.Windows.Automation`, `AutomationElement::FromHandle`), com os padrões Invoke, SelectionItem, Toggle, ExpandCollapse, ScrollItem, Value, RangeValue, Text e Scroll | `Add-Type -AssemblyName UIAutomationClient/UIAutomationTypes` |
| Controles Win32 antigos | `SendMessageTimeoutW` (BM_CLICK, CB_SETCURSEL, WM_GETTEXT/WM_SETTEXT). A janela não precisa vir para a frente. `PostMessageW` está declarado, mas não achei nenhuma chamada. | linhas 201-214 |
| Entrada "real" | `SendInput` (texto com `KEYEVENTF_UNICODE`), `mouse_event` + `SetCursorPos`, `SendKeys`, área de transferência + Ctrl+V. Só depois de `SetForegroundWindow`, e o cursor volta ao lugar no fim. | linhas 187, 316-338, 503-512 |
| Captura | `PrintWindow` com `PW_RENDERFULLCONTENT` (flag 2), numa thread com tempo limite. Se a imagem sai em branco, cai para `Graphics.CopyFromScreen`. Não usa Windows.Graphics.Capture nem DXGI. | linhas 190, 408-432 |
| Proteções | Recusa alvo elevado (`target_elevated`, por causa do UIPI). Detecta janela travada (`WM_NULL` com tempo limite). Troca o valor de campos sensíveis por `[redacted]`. Bloqueia gerenciadores de senha (1Password, Bitwarden, Dashlane, LastPass, NordPass, Proton Pass). | linhas 676-677, 820, 990 |

### 1.3 Segundo plano e primeiro plano

- O handshake declara `input = @{ background = $false }` e `surfaces = @{ menus = $false; dialogs = $false }`, com o
  comentário: *"only UI Automation actions reach a background window; real mouse and key input is refused without
  restoreWindow"* (linhas 1870-1872).
- Funcionam **sem tirar o mouse nem o teclado da pessoa**:
  - clique por elemento (Invoke, Select, Toggle);
  - `set-value`;
  - `type-text` com índice de elemento;
  - rolagem por ScrollPattern;
  - ações secundárias.
- São recusados com `background_unavailable ... nothing was sent ... Ask the user before retrying with
  --restore-window` (linha 931):
  - clique por coordenada, e cliques direito, do meio, duplo ou com modificador;
  - arrasto;
  - `press-key`, `hotkey` e `paste-text`;
  - `type-text` sem índice.
- Apps WPF podem vir para a frente sozinhos. O retorno traz `action.delivery` = `background` ou `foreground`.
- O guia proíbe o agente de usar `--restore-window` por conta própria, recusa atalhos de sistema sem
  `--allow-system-shortcut` e proíbe enviar, comprar ou apagar sem pedido explícito (`orca skills get computer-use`).

### 1.4 Como o agente chama

1. A skill ensina o agente a rodar o CLI no shell: `orca computer list-apps`, `get-app-state --app <nome|pid:N>`,
   `click --element-index N`, `set-value`, `type-text`, `wait`, `scroll`, `press-key`, `hotkey` e `launch-app`, entre
   outros (`orca computer --help`).
2. O CLI chama o app Orca por RPC.
3. O app passa a chamada ao sidecar, que a manda ao `runtime.ps1 -Serve`.

Os elementos têm **índices numéricos efêmeros**, tirados da árvore em texto, e cada ação devolve a árvore nova com a
diferença (`treeDiff`). **Não há servidor MCP de computer use**: os únicos MCP do CLI são de Linear e Jira (grep em
`out/cli`).

### 1.5 Licença e reaproveitamento

- O Orca é **MIT**, `Copyright (c) 2026 Lovecast Inc.` (`gh api repos/stablyai/orca/contents/LICENSE`). O mesmo script
  está no repositório público em `native/computer-use-windows/runtime.ps1`, com commits recentes:
  - 01/12: `fix(security): enforce Windows computer-use bounds`;
  - 05/12: hotkeys;
  - 09/12: `avoid Windows Defender AMSI false positive in runtime.ps1`.
- **O script funciona fora do Orca.** O final do arquivo (linhas 2741-2784) mostra dois modos:
  - `powershell -File runtime.ps1 <operation.json>` imprime um JSON com a resposta;
  - `-Serve` escreve `{"ready":true}` e depois responde, **uma linha de JSON por pedido** (NDJSON), a pedidos como
    `{"tool":"get_app_state", ..., "requestId":N}`, devolvendo o mesmo `requestId`.
  - As ferramentas são: `handshake`, `list_apps`, `list_windows`, `launch_app`, `get_app_state`, `click`,
    `perform_secondary_action`, `scroll`, `drag`, `type_text`, `press_key`, `hotkey`, `paste_text` e `set_value`.
- O que **depende** do Orca aberto é só o CLI `orca computer`. Para reaproveitar, basta guardar o aviso de copyright
  do MIT (o Houdini é Apache-2.0 e já lista material MIT em `THIRD_PARTY_NOTICES.md`).

---

## 2. Como o Claude (e a OpenAI) fazem

### 2.1 Anthropic

| O quê | Estado em 09/12/2026 | Fonte |
|---|---|---|
| Ferramenta `computer` da API Messages | Versão atual: `computer_toolset_20260801`, sem beta header. Cada ação é uma ferramenta: `screenshot`, `zoom`, cliques, `left_click_drag`, `mouse_move`, `scroll`, `type`, `key`, `hold_key`, `wait` e outras, 17 no total. A anterior é `computer_20251124` (header `computer-use-2025-11-24`). Os modelos 5.5 e 5.2 usam o toolset. | https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool |
| Como funciona | O Claude **não se conecta à máquina**. A aplicação recebe o `tool_use`, executa a ação, devolve um `tool_result` (com a imagem, no caso de `screenshot`/`zoom`) e repete. A página recomenda 1024x768 ou 1280x720 para desktop e nada acima de 1920x1080. A imagem grande é recusada, não reduzida. | mesma página |
| Demo de referência | `computer-use-demo`, MIT: desktop Linux em Docker (Xvfb, Mutter, VNC/noVNC, Streamlit), com uma sessão por vez. Não controla o Windows de quem roda. | https://github.com/anthropics/claude-quickstarts/tree/main/computer-use-demo |
| Computer use no Claude Code | Servidor MCP **embutido** `computer-use`, desligado por padrão e ligado em `/mcp`. **Na CLI, só no macOS 14+** e em sessão interativa. Aprovação **por app e por sessão** ("Allow for this session" / "Deny"), e só uma sessão usa o computador por vez. | https://code.claude.com/docs/en/computer-use |
| App Claude Desktop | Computer use na aba Code **no macOS e no Windows** (planos Pro, Max e Ultra), ligado em Settings > Capabilities. | https://code.claude.com/docs/en/desktop |
| Claude in Chrome | Extensão oficial. No Claude Code, `claude --chrome` ou `/chrome` liga o MCP `claude-in-chrome`. Funciona no Windows, em Chrome, Edge e Chromium, mas exige login de assinatura (não aceita API key). | https://code.claude.com/docs/en/chrome |
| MCP oficial de desktop para outros clientes | Não existe. A lista de referência do MCP não tem servidor de desktop. | https://github.com/modelcontextprotocol/servers |

### 2.2 OpenAI

| O quê | Estado | Fonte |
|---|---|---|
| Responses API | Ferramenta `{type: "computer"}`. Cada `computer_call` traz `actions[]` (`click`, `double_click`, `drag`, `move`, `scroll`, `keypress`, `type`, `wait`, `screenshot`), e o cliente responde com `computer_call_output` e a captura. O antigo `computer_use_preview` virou legado. | https://developers.openai.com/api/docs/guides/tools-computer-use |
| Exemplo oficial | `openai-cua-sample-app`, MIT: agente de navegador (Playwright) e de desktop (PyAutoGUI, que **usa o mouse e o teclado reais**). É didático. | https://github.com/openai/openai-cua-sample-app |
| Codex | Computer use no **app desktop** do ChatGPT (modos Work e Codex), no macOS e no Windows. No Windows **assume o mouse e o teclado** durante a tarefa. Apps sempre liberados ficam em `$CODEX_HOME/config.toml`, `[computer_use.windows] always_allowed_app_ids`. A página não diz se o Codex CLI tem computer use. | https://learn.chatgpt.com/docs/computer-use |
| ChatGPT agent / Operator | Descontinuado. O sucessor é o ChatGPT Work, com navegador na nuvem. | https://help.openai.com/en/articles/11752874-using-cloud-browser-in-chatgpt |

### 2.3 O que isso significa para o Houdini

- A ferramenta `computer` das APIs é **o protocolo do modelo**: quem executa é o cliente. O Houdini não chama a API
  Messages; ele abre CLIs (Claude Code, Codex, Antigravity, OpenCode) que têm o próprio laço. Usar a ferramenta da API
  exigiria um agente próprio dentro do Houdini, fora do que o app é hoje.
- O caminho natural é dar aos agentes do Houdini **um servidor MCP** (ou um comando de shell, como o Orca faz). O
  Claude Code carrega um MCP por sessão com `--mcp-config <arquivo|json>`, e `--strict-mcp-config` ignora os outros
  (https://code.claude.com/docs/en/cli-reference). O Houdini já monta um `--settings` próprio por sessão
  (`app/src/main/terminais/ganchos.ts`), então caberia ao lado.
- O modelo que a Anthropic usa no Claude Code e no Desktop (aprovação por app e por sessão, uma sessão por vez) é uma
  boa referência para a permissão no Houdini.

---

## 3. GitHub

Dados de `gh repo view` em 09/12/2026. As capacidades vêm do README ou da documentação de cada projeto. Legenda: A11y
= lê a árvore de acessibilidade; 2º plano = age sem tomar o mouse da pessoa; Tela = captura; MCP = servidor MCP
pronto; Win = roda nativo no Windows.

| Projeto | Licença | Linguagem | Último push / release | ★ | A11y | 2º plano | Tela | MCP | Win | Nota |
|---|---|---|---|---|---|---|---|---|---|---|
| [Orca: computer-use-windows](https://github.com/stablyai/orca/tree/main/native/computer-use-windows) | MIT | PowerShell + C# | 09/12/2026 / v1.4.301 (09/12) | ~169k (o Orca inteiro) | S | **S por elemento**; o resto é recusado | S | N (CLI) | S | Conferido no arquivo: autocontido, NDJSON por stdio, proteções de senha e de alvo elevado |
| [trycua/cua (Cua Driver)](https://github.com/trycua/cua) | MIT | Rust | 09/12/2026 / cua-spaces-v0.41.68 (09/12) | ~35k | S (UIA) | **S**, por UIA e mensagens de janela; alguns gestos do Chromium e alvos elevados recusam | S | **S** (`cua-driver mcp`) | S | Conferido na doc: Windows "Supported", cobrindo Electron, WPF, WinUI 3 e WebView2. Instala por `irm https://cua.ai/driver/install.ps1 \| iex`. Modo `standard` libera clicar e digitar **sem perguntar**; `bounded` exige manifesto. Muda muito rápido |
| [CursorTouch/Windows-MCP](https://github.com/CursorTouch/Windows-MCP) | MIT | Python | 08/12/2026 / v0.9.1 (02/12) | ~12,7k | S (UIA + DOM) | Parcial: ler é em 2º plano; clicar e digitar usam SendInput, com "posse do desktop" e borda âmbar | S | **S** (stdio/SSE/HTTP) | S | O MCP mais popular. Exige Python 3.14+ e `uv`, tem telemetria ligada por padrão e traz ferramentas de PowerShell e Registro |
| [microsoft/UFO](https://github.com/microsoft/UFO) | MIT | Python | 30/10/2026 / v3.0.10 (22/09) | ~10,3k | S (UIA, Win32, COM + visão) | Parcial: o padrão `click_input` move o mouse; o desktop isolado ainda é "planned" | S | Parcial (consome MCP, não é servidor) | S | Framework de agente completo e pesado; vale como referência |
| [pywinauto](https://github.com/pywinauto/pywinauto) | BSD-3 | Python | 08/11/2026 / 0.6.9 (06/01/2025) | ~6,5k | S | S com ressalvas: `invoke()`/`set_edit_text` sem cursor; `click_input`/`type_keys` tomam o mouse | S | N | S | Biblioteca de base (o UFO usa), com releases raras |
| [FlaUI](https://github.com/FlaUI/FlaUI) | MIT | C# | 13/08/2026 / v5.0.0 (25/02/2025) | ~3,2k | S (UIA2/UIA3) | S pelos patterns; a classe `Mouse` é entrada real | S | N | S | Madura; exige .NET. Seria a base de um backend do zero |
| [Python-UIAutomation-for-Windows](https://github.com/yinkaisheng/Python-UIAutomation-for-Windows) | Apache-2.0 | Python | 02/06/2026 / PyPI 2.0.29 (08/2025) | ~3,6k | S | S pelos patterns; `Click()` move o cursor | S | N | S | Wrapper fino de UIA |
| [nut-tree/nut.js](https://github.com/nut-tree/nut.js) | não detectada | TypeScript | 01/05/2024 / v4.2.0 (04/2024) | ~2,9k | N | N | S | N | S | **Descartar**: os pacotes públicos saíram do npm e o repositório está parado |
| [microsoft/playwright-mcp](https://github.com/microsoft/playwright-mcp) | Apache-2.0 | TypeScript | 09/12/2026 / v0.0.86 (18/11) | ~41k | S (snapshot do DOM) | S (navegador próprio) | S | **S** | S | Só navegador. É o mais maduro para web |
| [browser-use](https://github.com/browser-use/browser-use) | MIT | Python | 09/12/2026 / 1.0.12 (08/12) | ~123k | Parcial | S (CDP) | S | S (`--mcp`) | S | Só navegador; executa Python arbitrário e abre a porta CDP sem autenticação |
| [claude-quickstarts / computer-use-demo](https://github.com/anthropics/claude-quickstarts/tree/main/computer-use-demo) | MIT | Python | 09/12/2026 / sem release | ~22k | N | N (é um container) | S | N | N (Docker Linux) | Referência do laço do agente, não controla o host |
| [microsoft/OmniParser](https://github.com/microsoft/OmniParser) | CC-BY-4.0 (o README diz MIT) | Python | 25/11/2026 / v.2.0.1 (09/2025) | ~25,7k | N (visão) | não se aplica | entrada | N | VM | Camada de visão para app sem acessibilidade; precisa de GPU |
| [openai-cua-sample-app](https://github.com/openai/openai-cua-sample-app) | MIT | TypeScript | 19/10/2026 / sem release | ~1,9k | Parcial | N no desktop (PyAutoGUI) | S | N | Parcial | Didático |
| [simular-ai/Agent-S](https://github.com/simular-ai/Agent-S) | Apache-2.0 | Swift + Python | 09/12/2026 / v0.3.18 (09/12) | ~13k | não confirmado | N/parcial | S | não confirmado | S | Agente completo por visão; ruim de embutir |
| [bytebot-ai/bytebot](https://github.com/bytebot-ai/bytebot) | Apache-2.0 | TypeScript | **arquivado** (12/09/2025) | ~11k | N | N | S | não confirmado | N | Morto |
| [kupakupar/phantom-win](https://github.com/kupakupar/phantom-win) | MIT | C# (.NET 10) | 02/12/2026 / v1.0.0 (01/12) | 6 | S | S declarado (UIA, depois SendMessage) | S | S | S | Desenho em camadas interessante, mas com uma semana de vida |

Fora da tabela, por serem imaturos:
- `locomorange/uiautomation-mcp` (C#, 28★) e `dividduang/uiautomation_mcp` (Python, 22★);
- os pacotes Node nativos `node-winautomation` (6★, uma release) e `fast-win-automator` (sem repositório público).

**Conclusões:**

- **Só UIA dá segundo plano de verdade.** Agir sem tomar o mouse funciona pelos patterns (Invoke, Value, Toggle,
  Scroll) ou por mensagens Win32. Quem clica por coordenada move o cursor.
- **Quem leva isso a sério:** o Orca e o Cua Driver recusam a ação em vez de tomar o mouse, e o Windows-MCP disputa o
  controle com a pessoa.
- **Limites que valem para todos:** um app elevado (rodando como administrador) recusa entrada por causa do UIPI; um
  app desenhado em canvas, ou sem acessibilidade, fica sem árvore; e uma árvore grande pesa no contexto.

---

## 4. Caminhos para o Houdini

Em todos, o agente chama a ferramenta pelo **MCP** que o Houdini passa à sessão (`--mcp-config` no Claude Code). O
Codex, o Antigravity e o OpenCode precisam da configuração MCP de cada um (ver "Não conferido"). A ordem vai do
recomendado ao menos indicado.

### A. Trazer o `runtime.ps1` do Orca para dentro do Houdini (recomendado)

- **Como fica:**
  - O Houdini empacota o `runtime.ps1` (de um commit fixo do repositório do Orca, com o aviso MIT em
    `THIRD_PARTY_NOTICES.md`).
  - Um servidor MCP pequeno em Node, `houdini-computer`, roda junto do serviço de terminais. Ele abre
    `powershell -File runtime.ps1 -Serve` uma vez e traduz as ferramentas MCP em linhas NDJSON.
  - Cada sessão que tem a permissão recebe o MCP por `--mcp-config`, e o servidor confere a **ficha do terminal**
    (`ORQ_APP_FICHA`, a mesma do canal) antes de agir.
- **Prós:**
  - É exatamente "o mesmo que o Orca usa", sem depender do Orca aberto, o que bate com a frente "Sair do Orca".
  - Não precisa de exe, de Python nem de .NET além do que vem no Windows.
  - Já traz o modelo de segundo plano estrito, a recusa de alvo elevado, a ocultação de campos sensíveis e o bloqueio
    de gerenciadores de senha.
  - O Houdini controla tudo: o que expõe, quem aprova e o registro.
- **Contras:**
  - O Houdini passa a manter o script, ou a acompanhar o do Orca: houve 3 correções só entre 01 e 09/12.
  - O PowerShell com `Add-Type` pode ser barrado pelo Defender (AMSI), justamente o que o commit de 09/12 corrigiu.
  - O Orca roda o script com `-ExecutionPolicy RemoteSigned` e cai para `Bypass` se a política bloquear.
  - Sem menus nem diálogos em segundo plano (`menus = $false; dialogs = $false`).
  - Leva uns segundos na primeira chamada, para compilar o C#.
- **Esforço:** M. O servidor MCP e o processo de longa duração levam de 2 a 3 dias, e a tela de aprovação e o
  registro na task, de 2 a 3 dias.
- **Dependências:** PowerShell 5.1 (vem no Windows) e o pacote MCP do Node (`@modelcontextprotocol/sdk`). Nada para o
  Marcus instalar.
- **Segurança:** o Houdini decide a política, descrita na seção 4.1.

### B. Adotar o Cua Driver como MCP pronto

- **Como fica:**
  - O Houdini instala o `cua-driver` (`irm https://cua.ai/driver/install.ps1 | iex`) ou confere que ele já existe.
  - Passa `cua-driver mcp` no `--mcp-config` das sessões autorizadas, com `CUA_DRIVER_PERMISSION_MODE=bounded` e um
    manifesto de capacidades por sessão (`CUA_DRIVER_CAPABILITY_MANIFEST_FILE`).
- **Prós:**
  - É o projeto aberto mais completo em segundo plano no Windows, com cobertura documentada de Electron, WPF, WinUI 3,
    WebView2, Chrome e Edge (clique confiável em segundo plano).
  - Tem MCP pronto e licença MIT.
  - Tem camadas de permissão (política, modo, manifesto) que um agente não muda pela ferramenta.
- **Contras:**
  - É uma dependência externa grande, que muda todo dia (release em 09/12) e se instala por um script remoto.
  - O modo `standard` libera clicar e digitar sem perguntar, então o Houdini **precisa** usar o `bounded` e gerar o
    manifesto.
  - A política de telemetria não foi conferida.
  - Mais uma coisa para o README de instalação e para os PCs do escritório.
- **Esforço:** P para ligar, M para ligar com permissão por sessão e manifesto.
- **Dependências:** o binário do Cua Driver em cada PC.
- **Segurança:** o controle fica dividido entre o Houdini (quem recebe o MCP) e o Cua (o que pode). Um erro no
  manifesto vira acesso amplo.

### C. Adotar o Windows-MCP

- **Como fica:** `uvx windows-mcp` no `--mcp-config`, com `ANONYMIZED_TELEMETRY=false` e as ferramentas de PowerShell
  e Registro negadas no `--settings`.
- **Prós:** é popular e ativo, tem a melhor leitura (árvore UIA e DOM do navegador), e ler a tela funciona em segundo
  plano.
- **Contras:**
  - Clicar e digitar **tomam o mouse e o teclado** (SendInput), com "posse do desktop" e retomada pelo Marcus, ou
    seja, o oposto do "em segundo plano" do Orca.
  - Exige Python 3.14+ e `uv`.
  - A telemetria vem ligada.
  - Traz ferramentas perigosas (shell, Registro) que é preciso tirar.
- **Esforço:** P.
- **Dependências:** Python e `uv` em cada PC.
- **Segurança:** a mais fraca das opções, porque as ferramentas de shell e Registro dão acesso que passa por fora da
  trava do Houdini.

### D. Backend próprio do zero (UI Automation em .NET/FlaUI ou addon Node)

- **Como fica:** um processo auxiliar em C#/FlaUI (ou um addon N-API) com protocolo e MCP próprios.
- **Prós:** controle total e sem herança.
- **Contras:**
  - Refaz o que o `runtime.ps1` já resolve: índices, diff da árvore, travamento, alvo elevado, campos sensíveis.
  - .NET ou toolchain C++ no build, e um binário que precisaria de assinatura para não assustar o Defender.
- **Esforço:** G.
- **Segurança:** igual à de A, mas com mais código novo para errar.

**Descartados:**
- **Chamar `orca computer` direto:** exige o Orca aberto, contra a frente "Sair do Orca".
- **Ferramenta `computer` da API com capturas:** exige um laço de agente próprio (seção 2.3), e por captura e
  coordenada toma o mouse.
- **nut.js:** saiu do npm.

### 4.1 Segurança, para qualquer caminho

A trava atual do Houdini **não cobre MCP** (`app/src/main/escritorio/trava.ts`, `TEXTO_DO_LIMITE`: "não para shell,
MCP, ganchos nem outro programa"). Por isso a permissão precisa morar no servidor de computer use:

| Risco | Proposta |
|---|---|
| Um agente controlar a máquina sem o Marcus saber | O MCP só entra na sessão que o Marcus ligou. A ficha do terminal identifica quem chama. Uma sessão por vez, como no Claude Code. |
| Agir num app que não devia | Aprovação **por app, por sessão**, na tela do Houdini ("Permitir nesta sessão" / "Negar"), como no Claude Code e no Desktop. A aprovação expira quando a sessão fecha. |
| Tomar o mouse no meio do trabalho do Marcus | Só segundo plano por padrão. Primeiro plano (`--restore-window`) só com um clique do Marcus, por ação ou por app. |
| Prompt injection pela tela (texto num site ou num e-mail mandando o agente fazer algo) | Mostrar no registro da task cada ação (app, elemento, texto digitado), com botão de parar. Negar atalhos de sistema e enviar, comprar ou apagar sem pedido explícito (regra da skill). |
| Senhas e dados sensíveis | Manter o bloqueio de gerenciadores de senha e o `[redacted]` do `runtime.ps1`. Não gravar capturas no registro por padrão. |
| Codex e Antigravity fora da trava | Só dar o MCP aos agentes cujo laço o Houdini consegue limitar. Começar pelo Claude Code. |

---

## 5. Recomendação

**Caminho A.** É literalmente o que o Marcus pediu ("o mesmo que o Orca usa"), é MIT, não depende do Orca aberto, não
exige nada instalado e já traz o modelo de segundo plano estrito e as proteções de senha e de alvo elevado. O Cua Driver
(B) é o melhor plano B e vale como comparação; o Windows-MCP (C) briga pelo mouse e traz shell e Registro.

**Próximo passo concreto: protótipo de 3 dias, numa branch de spike, fora do app instalado (`npm run dev:isolado`).**

1. **Dia 1:**
   - Copiar o `runtime.ps1` de um commit fixo do `stablyai/orca`.
   - Escrever `houdini-computer`, um MCP stdio em Node que abre o `-Serve` e expõe 5 ferramentas: `list_windows`,
     `get_app_state`, `click` (só por elemento), `set_value` e `type_text` (só por elemento).
   - Rodar contra o Bloco de Notas e a Calculadora.
2. **Dia 2:**
   - Ligar num worker do Claude Code por `--mcp-config`, com a conferência da ficha.
   - Testar nos 2 ou 3 apps que o Marcus mais quer controlar (pergunta 1).
   - Medir: quanto a árvore cobre, o tempo da primeira chamada, os tokens por `get_app_state` e se o Defender reclama.
3. **Dia 3:**
   - Rodar o mesmo roteiro com o Cua Driver em modo `bounded` (meio dia).
   - Escrever a comparação.
   - Desenhar a tela de aprovação por app para o DEFINE.

O protótipo responde à única dúvida que decide entre A e B: se os apps que o Marcus usa expõem UI Automation o bastante
para o segundo plano estrito.

### Perguntas para o Marcus antes do DEFINE

1. **Quais apps e tarefas** você quer que o agente faça pela tela? Por exemplo: Domínio, Excel, navegador,
   instaladores, sistemas de órgão público. Isso decide se a UI Automation basta.
2. **Só em segundo plano**, ou você aceita que o agente tome a frente da tela (mouse e teclado) quando precisar,
   pedindo antes a cada vez?
3. **Quem pode usar:** só o orquestrador, também os workers, e quais agentes (só Claude Code, ou também o Codex)?
4. **Como aprovar:** por app e por sessão (como o Claude Desktop), por task, ou uma lista fixa de apps sempre
   liberados? E quando a aprovação expira?
5. **Navegador:** controlar o Chrome/Edge que você já usa, logado, pela tela, ou usar um navegador separado (Playwright
   MCP ou Claude in Chrome) e deixar o computer use para os apps do Windows?
6. **Onde roda:** só no seu PC, ou também nos PCs do escritório, onde cada pessoa tem a própria conta?
7. **Registro:** gravar as capturas de tela no registro da task, ou só a lista de ações?
8. **Dependência externa:** se o protótipo mostrar o Cua Driver bem melhor, você aceita instalar um programa de
   terceiros em cada PC, ou prefere só o que vem dentro do Houdini?

---

## 6. Não conferido

- **A árvore de uma janela real pelo `runtime.ps1`:** o Orca estava fechado, e eu não rodei o script direto para não
  executar código fora do combinado. O formato da saída de `get_app_state`, a cobertura em apps reais e o tempo da
  primeira chamada ficam para o protótipo.
- **O `computer-sidecar.js` e as linhas de SendInput, mouse_event e área de transferência além das que citei:** vêm do
  levantamento local. Reli `runtime.ps1` nas linhas 1-12, 187-212, 316-338, 408-432, 503-512, 676-677, 820, 931, 990,
  1848-1876 e 2741-2784.
- **Se a cópia instalada (22/11) é igual à do repositório:** não é, porque houve 3 commits depois. Não comparei as
  duas.
- **MCP no Codex CLI, no Antigravity e no OpenCode:** não conferi a sintaxe de cada um para carregar um servidor por
  sessão. Também não conferi se o Codex CLI tem computer use próprio; a página oficial não diz.
- **Cua Driver:** não conferi a telemetria, o que o `install.ps1` faz na máquina, nem a cobertura real em apps que não
  sejam os da doc.
- **Windows-MCP:** não confirmei se alguma ferramenta clica por InvokePattern sem cursor; o README fala em entrada
  real.
- **OmniParser:** a licença diverge entre a API do GitHub (CC-BY-4.0) e o README (MIT).
- **Claude in Chrome:** o status (beta ou geral) e a lista oficial de sistemas.
- **Computer use do Claude Desktop no Windows:** se roda em segundo plano; a doc só fala disso no macOS 15+.
- **Datas do Operator e do ChatGPT agent:** vi só em resultado de busca.
- **Projetos pequenos:** phantom-win, uiautomation-mcp e node-winautomation foram avaliados só pelo README.
