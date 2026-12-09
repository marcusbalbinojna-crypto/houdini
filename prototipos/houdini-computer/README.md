# houdini-computer (protótipo)

Servidor MCP de computer use para o Windows, feito para os agentes do Houdini. Ele pega o motor do Orca
(`runtime.ps1`, UI Automation + Win32 em PowerShell com C# embutido) e o expõe como ferramentas MCP por stdio. É o
caminho A da pesquisa `.claude/sdd/features/PESQUISA_COMPUTER_USE.md`.

É um protótipo isolado: **não está ligado ao app** (`app/`) nem a nenhum agente.

| Arquivo | O que é |
|---|---|
| `runtime.ps1` | O motor, copiado do Orca sem mudanças |
| `servidor.mjs` | O servidor MCP (JSON-RPC 2.0, uma mensagem por linha), em Node puro e sem dependência |
| `servidor.test.mjs` | Testes com `node --test`, usando `runtime-falso.mjs` no lugar do PowerShell |
| `runtime-falso.mjs` | Imita o `runtime.ps1 -Serve` para os testes; não toca no Windows |
| `cliente-mcp.mjs` | Cliente MCP mínimo, usado pelo roteiro |
| `roteiro.mjs` | Roteiro contra o Windows de verdade; grava `RESULTADO.md` |
| `RESULTADO.md` | Números e conclusões da rodada de 09/12/2026 |
| `log/` | Uma linha JSON por chamada de ferramenta, mais o bruto do roteiro. Fica fora do git |

## De onde veio o runtime

- **Arquivo:** `native/computer-use-windows/runtime.ps1` de <https://github.com/stablyai/orca>.
- **Commit:** `2ff1e9c70641d4929bcdc72a0ae8c77984618043`, de 09/12/2026 ("avoid Windows Defender AMSI false positive in
  runtime.ps1").
- **Como foi baixado:** `gh api "repos/stablyai/orca/contents/native/computer-use-windows/runtime.ps1?ref=2ff1e9c..."
  -H "Accept: application/vnd.github.raw"`.
- **Mudanças:** nenhuma. O handshake ainda se apresenta como `orca-computer-use-windows` 1.0.0.
- **Licença:** MIT, `Copyright (c) 2026 Lovecast Inc.`. O aviso está em `THIRD_PARTY_NOTICES.md`, na raiz.

Para atualizar, baixe o arquivo de um commit novo, troque o SHA aqui e no `THIRD_PARTY_NOTICES.md`, e rode os testes e o
roteiro de novo.

## Como funciona

1. **Abertura do runtime.** Na primeira chamada de ferramenta, o servidor abre
   `powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File runtime.ps1 -Serve` e espera o
   `{"ready":true}`.
2. **Fila de pedidos.** Cada chamada vira uma linha NDJSON com `requestId`, uma por vez. A resposta precisa voltar com o
   mesmo `requestId`; se não voltar, o servidor derruba o runtime em vez de casar a resposta errada.
3. **Queda do runtime.** Se ele morrer ou passar do tempo limite, a chamada pendente vira erro, sem repetição
   automática, e a próxima chamada abre um runtime novo.
4. **Índices dos elementos.** Os `element_index` são os da **última árvore do mesmo `app`** (o texto passado em `app`),
   e cada ação devolve a árvore nova. O servidor guarda o registro do elemento (com o `runtimeId`) e o manda ao runtime,
   como o sidecar do Orca faz.
5. **Capturas de tela.** Só com `get_app_state` e `screenshot: true`. Voltam como imagem MCP e não são gravadas em disco.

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

O grupo real manda `restoreWindow: true`, então o runtime traz a janela para a frente antes. Se o Windows recusar, o
runtime não manda nada e responde `window_not_focused`.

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

**Atalhos de sistema** ficam recusados mesmo com o mouse liberado:

- em `real_hotkey` e `real_press_key`: qualquer combinação com a tecla Windows, Alt+F4, Alt+Tab, Alt+Esc, Alt+Espaço,
  Ctrl+Esc, Ctrl+Alt+Del e Ctrl+Shift+Esc, além das teclas de energia;
- em `real_click`: `modifiers` com a tecla Windows (`win`, `meta`, `super`, `cmd`, `command`, `lwin`, `rwin`), porque o
  runtime aperta cada modificador de verdade durante o clique.

**O runtime recusa por conta própria:** gerenciadores de senha (1Password, Bitwarden, Dashlane, LastPass, NordPass,
Proton Pass) e apps rodando como administrador. Ele também troca campos sensíveis por `[redacted]`.

**Log:** cada chamada, inclusive as recusadas, vira uma linha em `log/houdini-computer-AAAA-MM-DD.jsonl`, com data,
sessão, ferramenta, grupo, argumentos (textos cortados em 200 caracteres), resultado, `delivery` e tempo.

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
- a ação por elemento sem `get_app_state` antes.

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
- **Mouse real:** só funciona se o Windows deixar a janela vir para a frente. Com outro app em primeiro plano, a regra de
  foreground recusa.
- **Respostas das ações:** cada ação devolve a árvore inteira, não só a diferença.
- **Domínio:** ainda não foi testado (não estava aberto).

## Riscos conhecidos

- **`launch_app` abre qualquer executável sem liberação.** Ela está no grupo de segundo plano, então funciona sem
  `HOUDINI_COMPUTER_MOUSE=1`. Ela aceita um nome (procurado no PATH e no App Paths) ou um caminho absoluto, sem
  argumentos, e o runtime só recusa os gerenciadores de senha. Na prática, um agente com este MCP pode iniciar
  qualquer programa da máquina, inclusive `powershell.exe`, `cmd.exe` ou um `.exe` que ele mesmo tenha gravado em disco.
  Não conferi se as ferramentas de segundo plano (`type_text` e `set_value` por elemento) alcançam uma janela de
  console. Antes de entrar no app, `launch_app` precisa de uma lista de apps permitidos ou ir para o grupo com
  liberação.
