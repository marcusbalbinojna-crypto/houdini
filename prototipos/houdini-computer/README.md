# houdini-computer (protótipo)

Servidor MCP de computer use para o Windows, feito para os agentes do Houdini. Ele pega o motor do Orca
(`runtime.ps1`, UI Automation + Win32 em PowerShell com C# embutido) e o expõe como ferramentas MCP por stdio. É o
caminho A da pesquisa `.claude/sdd/features/PESQUISA_COMPUTER_USE.md`.

É um protótipo isolado: **não está ligado ao app** (`app/`) nem a nenhum agente. A versão que o app usa, com as travas
do computer use, mora em `app/scripts/houdini-computer/` (veja o `README.md` de lá).

| Arquivo | O que é |
|---|---|
| `runtime.ps1` | O motor, copiado do Orca, com uma mudança nossa (`noObserve`, abaixo) |
| `tela.ps1` | Script auxiliar nosso: captura de tela e mouse/teclado por coordenada de tela, sem árvore |
| `servidor.mjs` | O servidor MCP (JSON-RPC 2.0, uma mensagem por linha), em Node puro e sem dependência |
| `servidor.test.mjs` | Testes com `node --test`, usando `runtime-falso.mjs` no lugar do PowerShell |
| `runtime-falso.mjs` | Imita o `runtime.ps1 -Serve` e o `tela.ps1 -Serve` para os testes; não toca no Windows |
| `cliente-mcp.mjs` | Cliente MCP mínimo, usado pelo roteiro |
| `roteiro.mjs` | Roteiro contra o Windows de verdade; grava `RESULTADO.md` |
| `RESULTADO.md` | Números e conclusões da rodada de 09/12/2026 |
| `BATERIA.md` | Bateria ao vivo de 09/12/2026: 8 cenários rodados por um agente, com tempo e conferência de cada passo |
| `bateria/rodar.mjs` | Cliente da bateria: uma sessão MCP só, comandada por pipe local (`servir`, `<ferramenta> '<json>'`, `fim`) |
| `bateria/pagina.html` | Página de teste local (campo, caixa, select, botão, arrasto), sem rede |
| `log/` | Uma linha JSON por chamada de ferramenta, mais o bruto do roteiro. Fica fora do git |

## De onde veio o runtime

- **Arquivo:** `native/computer-use-windows/runtime.ps1` de <https://github.com/stablyai/orca>.
- **Commit:** `2ff1e9c70641d4929bcdc72a0ae8c77984618043`, de 09/12/2026 ("avoid Windows Defender AMSI false positive in
  runtime.ps1").
- **Como foi baixado:** `gh api "repos/stablyai/orca/contents/native/computer-use-windows/runtime.ps1?ref=2ff1e9c..."
  -H "Accept: application/vnd.github.raw"`.
- **Mudanças:** uma, em `Invoke-OrcaOperation`, logo depois de `$patternTookForeground`: se o pedido tiver
  `noObserve: true`, o runtime espera 150 ms, calcula o `delivery` como antes e devolve `{ ok, action }` **sem** reler a
  árvore (o `New-OrcaSnapshot` pós-ação). Sem `noObserve`, nada muda. O handshake ainda se apresenta como
  `orca-computer-use-windows` 1.0.0.
- **Licença:** MIT, `Copyright (c) 2026 Lovecast Inc.`. O aviso está em `THIRD_PARTY_NOTICES.md`, na raiz.

Para atualizar, baixe o arquivo de um commit novo, troque o SHA aqui e no `THIRD_PARTY_NOTICES.md`, reaplique o bloco
`noObserve` (procure "houdini-computer: noObserve") e rode os testes e o roteiro de novo.

## Como funciona

1. **Abertura do runtime.** Na primeira chamada de ferramenta, o servidor abre
   `powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File runtime.ps1 -Serve` e espera o
   `{"ready":true}`.
2. **Fila de pedidos.** Cada chamada vira uma linha NDJSON com `requestId`, uma por vez. A resposta precisa voltar com o
   mesmo `requestId`; se não voltar, o servidor derruba o runtime em vez de casar a resposta errada.
3. **Queda do runtime.** Se ele morrer ou passar do tempo limite, a chamada pendente vira erro, sem repetição
   automática, e a próxima chamada abre um runtime novo.
4. **Índices dos elementos.** Os `element_index` são os da **última árvore do mesmo `app`** (o texto passado em `app`).
   O servidor guarda o registro do elemento (com o `runtimeId`) e o manda ao runtime, como o sidecar do Orca faz.
5. **Ações leves.** Por padrão, as ações por elemento mandam `noObserve: true` e devolvem só a linha do resultado
   (`Ação: ... delivery ...`). Com `return_tree: true` a ação devolve a árvore nova, como antes, e os índices passam a
   ser os dela; com `screenshot: true` a ação devolve uma captura da janela feita pelo `tela.ps1`, sem árvore.
6. **Capturas de tela.** Pelo `screen_capture` (rápido, ver modo captura) ou por `get_app_state` com `screenshot: true`.
   Voltam como imagem MCP e não são gravadas em disco.

### Ferramentas

| Grupo | Ferramenta | O que faz |
|---|---|---|
| Segundo plano (sempre) | `list_apps` | Apps com janela e pid |
| | `list_windows` | Janela principal do app (window_id, título, posição) |
| | `get_app_state` | Árvore de UI Automation com índices; captura opcional |
| | `launch_app` | Abre um app sem tirar o foco; se já estiver aberto, devolve o existente |
| | `click` | Clique por elemento (Invoke, Select, Toggle) |
| | `perform_secondary_action` | Ação secundária listada na linha do elemento |
| | `set_value` | Troca o valor de um campo |
| | `type_text` | Insere texto num elemento (exige `element_index`) |
| | `scroll` | Rola por ScrollPattern (elemento ou ponto x,y) |
| Mouse e teclado reais (com liberação) | `real_click` | Clique por coordenada ou elemento; esquerdo, direito ou do meio; simples ou duplo; modificadores |
| | `real_drag` | Arrasto entre pontos ou elementos |
| | `real_press_key` | Uma tecla |
| | `real_hotkey` | Atalho (`ctrl+a`) |
| | `real_paste_text` | Cola pela área de transferência (restaura o conteúdo anterior) |
| | `real_type_text` | Digita no foco (SendInput) |
| Captura (sempre) | `screen_capture` | Monitor, janela ou região (zoom) em JPEG, sem árvore; devolve `capture_id` e escala |
| Modo captura (com liberação) | `screen_click` | Clique em x,y da imagem; esquerdo, direito ou do meio; 1 a 3 cliques; modificadores |
| | `screen_move` | Leva o ponteiro a x,y, sem clicar |
| | `screen_drag` | Arrasta de x,y até to_x,to_y |
| | `screen_scroll` | Roda do mouse em x,y |
| | `screen_type` | Escreve na janela do último `screen_click` (ou em `window_id`): cola por padrão, ou tecla a tecla |
| | `screen_key` | Tecla ou atalho na janela do último `screen_click` (ou em `window_id`) |

O grupo `real_*` manda `restoreWindow: true`, então o runtime traz a janela para a frente antes. Se o Windows recusar, o
runtime não manda nada e responde `window_not_focused`. Para mouse de verdade, use o modo captura.

## Modo captura (`tela.ps1`)

O jeito do Claude Desktop: `screen_capture` → o agente olha a imagem → `screen_click` em x,y **da imagem** → nova
captura (ou `screenshot: true` na própria ação). Nada de árvore de acessibilidade.

- **Processo próprio.** O servidor abre `tela.ps1 -Serve` (PowerShell com C# embutido, mesmo protocolo NDJSON com
  `requestId` do runtime) na primeira ferramenta `screen_*`. Fica separado do runtime para a captura e o clique não
  esperarem na fila atrás de uma leitura de árvore de 30 s.
- **Pixels físicos.** O `tela.ps1` liga o DPI por monitor V2 no início. Captura e clique usam pixels físicos da área de
  trabalho virtual, então batem mesmo com a escala de 150% do monitor principal (2560x1600 físicos, 1707x1067 lógicos).
- **Captura.** Monitor inteiro ou região: `BitBlt` da tela (o que está à vista, que é o que o clique atinge). Janela: se
  ela está 100% à vista (amostra de 12x12 pontos com `WindowFromPoint`), `BitBlt` da moldura do DWM; se está coberta,
  `PrintWindow` com `PW_RENDERFULLCONTENT` (pinta a janela por trás das outras), com prazo de 3 s.
- **Tamanho e escala.** A imagem é reduzida para o lado maior ≤ 1400 px e ≤ 1,15 megapixel (`max_edge` muda o lado),
  porque a API de imagens reduz o que passar disso e as coordenadas deixariam de bater. A resposta diz o tamanho, a
  escala e o `capture_id`. O servidor guarda a geometria das últimas 30 capturas e converte: `tela = origem + x / escala`.
  Numa captura de janela, o ponto vai relativo à moldura atual da janela, então ela pode ter se mexido.
- **Zoom.** `screen_capture` com `region` (em pixels de uma captura anterior) copia aquele pedaço da tela na resolução
  real. Serve para conferir detalhe pequeno (uma chave liga/desliga, um texto miúdo).
- **Texto.** `screen_type` cola por padrão (`method: "paste"`): copia a área de transferência da pessoa formato por
  formato (o objeto de `GetDataObject` é vivo e passaria a mostrar o texto novo, por isso a cópia), põe o texto com as
  marcas `CanIncludeInClipboardHistory = 0` e `CanUploadToCloudClipboard = 0` (fica fora do histórico Win+V e da nuvem),
  manda Ctrl+V, espera 400 ms para o app ler e devolve o conteúdo anterior (ou limpa, se estava vazia). A resposta diz
  se restaurou. `method: "keys"` digita caractere a caractere, como alternativa.
- **Teclado.** `screen_type` e `screen_key` vão para a janela que recebeu o último `screen_click` (ou `window_id`). Antes
  de mandar, o `tela.ps1` confere que a janela da frente é desse processo (um diálogo do mesmo app vale); se não for,
  tenta trazê-la (escada abaixo) e, se não der, não manda nada. Confere de novo a cada 20 caracteres.
- **O ponteiro não volta** para onde estava depois da ação (o runtime do Orca devolve). Voltar fecharia menus de passar
  o mouse; a pessoa vê o ponteiro onde o agente clicou.

### A regra de foreground do Windows e a escolha feita

O `real_click` falhava porque o servidor roda como filho de um terminal do Houdini, que não é o processo da frente, e o
Windows recusa `SetForegroundWindow` vindo de processo em segundo plano. O runtime do Orca pede o foco **antes** de
mandar o clique e desiste na recusa.

A escolha: **não pedir foco para clicar.** Uma pessoa não pede foco: ela clica, e o próprio clique ativa a janela. O
`SendInput` de mouse em coordenada de tela é entrada de verdade, e o Windows ativa a janela clicada sem passar pela
regra de foreground (que só vale para `SetForegroundWindow`). Então o `screen_click`:

1. converte o x,y da imagem em pixel de tela e olha o que está naquele ponto (`WindowFromPoint`, janela raiz);
2. numa captura de tela, clica no que estiver lá, como a imagem mostra;
3. numa captura de janela, se o ponto estiver coberto por outro app, sobe a janela por uma escada e confere o ponto
   depois de cada degrau: (a) `SetForegroundWindow` simples; (b) `AttachThreadInput` com a thread da janela da frente,
   `BringWindowToTop` e `SetForegroundWindow` (técnica conhecida, aceita porque a fila de entrada fica compartilhada);
   (c) só para o mouse, subir na ordem Z sem ativar (`HWND_TOPMOST` e volta, com `SWP_NOACTIVATE`), e o clique ativa.
   Se nenhum degrau descobrir o ponto, responde `janela_coberta` e não manda nada.

No teste real o Bloco de Notas novo estava 0% à vista, atrás da Steam: o degrau (a) foi recusado, o (b) trouxe a janela
e o clique entrou (`subiu: attachthreadinput`). Na Steam, que já estava na frente, nenhum degrau foi preciso.

Descartados: o truque de apertar Alt antes do `SetForegroundWindow` (a tecla solta pode abrir o menu da janela da
frente) e `AllowSetForegroundWindow`/`LockSetForegroundWindow` (só valem chamados pelo processo da frente, que é o
Houdini, fora do protótipo).

### Travas do modo captura

- **Liberação:** `screen_click`, `screen_move`, `screen_drag`, `screen_scroll`, `screen_type` e `screen_key` estão no
  grupo real e exigem `HOUDINI_COMPUTER_MOUSE=1`; sem ela, o servidor recusa e nada chega ao `tela.ps1`. O
  `screen_capture` só lê e fica fora da trava, como o `get_app_state` com captura.
- **Atalhos de sistema:** `screen_key` passa pela mesma lista do `real_hotkey`, e `modifiers` do `screen_click` pela
  mesma recusa da tecla Windows do `real_click`; ambos só passam com `HOUDINI_COMPUTER_SYSTEM_SHORTCUTS=1`.
- **Sem captura, sem clique:** `screen_*` com coordenada exige uma captura da sessão, e o ponto precisa estar dentro da
  imagem. Assim o agente não clica às cegas.
- **Alvos protegidos (no `tela.ps1`, antes de qualquer entrada):** o processo no ponto (ou a janela alvo do teclado) é
  recusado se for (1) um processo acima do servidor na árvore (o terminal que hospeda o agente; para nas cascas do
  Windows, como o `explorer`), (2) um nome de `HOUDINI_COMPUTER_PROTEGIDOS` (padrão `Houdini`, porque os terminais do
  Houdini não são filhos da janela dele: a cadeia sobe até `terminais.exe` e para), (3) um gerenciador de senhas, ou
  (4) um app com integridade maior (administrador). Sem isso, um clique por engano no Houdini faria o agente digitar no
  próprio terminal.

## Liberação do mouse real

A liberação vale **por sessão**, por variável de ambiente no início do servidor. Escolhi a variável de ambiente porque
cada terminal do Houdini já recebe o próprio `--mcp-config`, então a liberação fica junto da sessão que a pediu e morre
com ela.

| Variável | Efeito |
|---|---|
| `HOUDINI_COMPUTER_MOUSE=1` | Libera o grupo `real_*`. Sem ela, essas ferramentas respondem erro e **nada chega ao runtime** |
| `HOUDINI_COMPUTER_SYSTEM_SHORTCUTS=1` | Segunda liberação: atalhos de sistema. Só vale junto com a primeira |
| `HOUDINI_COMPUTER_SESSION` | Rótulo da sessão em cada linha do log (ex.: o id do terminal) |
| `HOUDINI_COMPUTER_LOG_DIR` | Pasta do log (padrão `log/` ao lado do servidor) |
| `HOUDINI_COMPUTER_TIMEOUT_MS` | Tempo máximo por chamada (padrão 90000) |
| `HOUDINI_COMPUTER_RUNTIME_CMD` | Troca o runtime por outro comando (array JSON); usado nos testes |
| `HOUDINI_COMPUTER_TELA_CMD` | Troca o `tela.ps1` por outro comando (array JSON); usado nos testes |
| `HOUDINI_COMPUTER_PROTEGIDOS` | Processos que nunca recebem clique nem tecla, separados por vírgula (padrão `Houdini`) |

**Atalhos de sistema** ficam recusados mesmo com o mouse liberado:

- em `real_hotkey` e `real_press_key`: qualquer combinação com a tecla Windows, Alt+F4, Alt+Tab, Alt+Esc, Alt+Espaço,
  Ctrl+Esc, Ctrl+Alt+Del e Ctrl+Shift+Esc, além das teclas de energia;
- em `real_click`: `modifiers` com a tecla Windows (`win`, `meta`, `super`, `cmd`, `command`, `lwin`, `rwin`), porque o
  runtime aperta cada modificador de verdade durante o clique.

**O runtime recusa por conta própria:** gerenciadores de senha (1Password, Bitwarden, Dashlane, LastPass, NordPass,
Proton Pass) e apps rodando como administrador. Ele também troca campos sensíveis por `[redacted]`.

**Log:** cada chamada, inclusive as recusadas, vira uma linha em `log/houdini-computer-AAAA-MM-DD.jsonl`, com data,
sessão, ferramenta, grupo, argumentos (textos cortados em 200 caracteres), resultado, `delivery` e tempo. Nas `screen_*`,
também o processo atingido, o da frente depois da ação e o degrau da escada usado (`subiu`). As imagens não vão ao log.

## Testes

```sh
node --test prototipos/houdini-computer/servidor.test.mjs
```

Os testes usam o runtime falso e cobrem:

- o handshake e o `tools/list`;
- o repasse com `requestId` e o casamento das respostas, com chamadas simultâneas;
- a resposta com `requestId` errado;
- a recusa do grupo real sem liberação, provando que nada chegou ao runtime;
- o grupo real com liberação;
- a recusa de atalho de sistema e as duas liberações;
- o erro quando o runtime morre;
- a ação por elemento sem `get_app_state` antes;
- o modo captura: `screen_capture` sem liberação, a conversão de x,y da imagem para a tela (captura de tela e de
  janela, com `capture_id`), a recusa sem captura, fora da imagem ou com `capture_id` inexistente, o alvo do teclado,
  a captura depois da ação e as recusas do grupo e dos atalhos de sistema nas `screen_*`;
- as ações leves: `noObserve` por padrão, a árvore só com `return_tree: true`, e `screenshot: true` numa ação por
  elemento.

Nas recusas, o runtime falso faz o papel dos dois processos e grava no mesmo registro, então `recebidos().length === 0`
prova que nada chegou nem ao runtime nem ao `tela.ps1`.

## Roteiro

```sh
node prototipos/houdini-computer/roteiro.mjs
```

O roteiro roda no desktop de verdade e segue estas regras:

- **Domínio e navegador:** só leitura.
- **Excel:** abre uma instância nova (`EXCEL.EXE /x`) com uma pasta em branco.
- **Bloco de Notas:** abre uma janela nova e pula a etapa se já houver um aberto.
- **Mouse real:** roda num segundo servidor, com `HOUDINI_COMPUTER_MOUSE=1`, uma vez cada ação, agrupado no fim.
- **Fechamento:** fecha o Excel e o Bloco de Notas sem salvar.

O mouse fica preso por alguns segundos no fim; não rode com alguém usando o PC sem avisar. O roteiro grava `RESULTADO.md`
e preserva o que vier abaixo da marca de análise manual.

## Como ligar num terminal do Claude Code no Houdini

Não está ligado em nenhum agente. Para testar à mão, crie um arquivo (por exemplo `houdini-computer.mcp.json`, fora do
git), troque o caminho pelo da sua cópia e rode
`claude --strict-mcp-config --mcp-config houdini-computer.mcp.json`:

```json
{
  "mcpServers": {
    "houdini-computer": {
      "type": "stdio",
      "command": "node",
      "args": ["C:/caminho/para/orquestrador/prototipos/houdini-computer/servidor.mjs"],
      "env": {
        "HOUDINI_COMPUTER_SESSION": "terminal-de-teste"
      }
    }
  }
}
```

- Para liberar o mouse real nessa sessão, acrescente `"HOUDINI_COMPUTER_MOUSE": "1"` ao `env`.
- `--strict-mcp-config` deixa só este MCP na sessão; sem ele, os outros MCPs do usuário também carregam.
- As ferramentas aparecem como `mcp__houdini-computer__get_app_state` e assim por diante.

## Limites conhecidos (detalhes em RESULTADO.md)

- **Excel:** a árvore passa de 1.200 nós e vem cortada; as células não aparecem; cada leitura leva de 7 a 9 s.
- **Chromium:** a primeira leitura vem quase vazia, porque a acessibilidade só liga depois do primeiro cliente UIA.
- **Mouse real pelo `real_*`:** só funciona se o Windows deixar a janela vir para a frente. Com outro app em primeiro
  plano, a regra de foreground recusa. O modo captura (`screen_*`) resolve isso (ver acima).
- **Digitação tecla a tecla (`method: "keys"`):** no Bloco de Notas do Windows 11 trocou caracteres, tanto no lote
  único de `KEYEVENTF_UNICODE` (o mesmo do `real_type_text` do Orca) quanto um caractere por vez com 12 ms de pausa. Por
  isso o padrão do `screen_type` é colar. Detalhes em `RESULTADO.md`.
- **Colar passa pela área de transferência da pessoa:** se ela copiar algo no meio da colagem (~0,4 s), a cópia dela
  pode ser sobrescrita pela restauração. Formatos que não se deixam ler (alguns de apps específicos) não voltam; a
  resposta lista quais.
- **`noObserve` do runtime:** testado só com o runtime falso; no desktop, o teste real usou só o modo captura.
- **Respostas com `return_tree: true`:** devolvem a árvore inteira, não só a diferença.
- **Domínio:** ainda não foi testado (não estava aberto).

## Riscos conhecidos

- **`launch_app` abre qualquer executável sem liberação.** Ela está no grupo de segundo plano, então funciona sem
  `HOUDINI_COMPUTER_MOUSE=1`. Ela aceita um nome (procurado no PATH e no App Paths) ou um caminho absoluto, sem
  argumentos, e o runtime só recusa os gerenciadores de senha. Na prática, um agente com este MCP pode iniciar
  qualquer programa da máquina, inclusive `powershell.exe`, `cmd.exe` ou um `.exe` que ele mesmo tenha gravado em disco.
  Não conferi se as ferramentas de segundo plano (`type_text` e `set_value` por elemento) alcançam uma janela de
  console. Antes de entrar no app, `launch_app` precisa de uma lista de apps permitidos ou ir para o grupo com
  liberação.
