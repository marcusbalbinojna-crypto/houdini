# DESIGN: computer use nas sessões do Houdini e a área Tarefas

> Desenho técnico das duas frentes do [DEFINE_COMPUTER_USE_NO_APP](./DEFINE_COMPUTER_USE_NO_APP.md): o servidor
> `houdini-computer` dentro do app, ligado por conversa, com aprovação por app, fila do mouse e registro (U1, U2); e a
> área Tarefas, com o relógio no processo principal e a sessão `tarefa` (U3, U4). U5 (o orquestrador propõe) fica com
> as linhas do manifesto e vai por `/slice`. U0 fecha premissas no escritório.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | COMPUTER_USE_NO_APP |
| **Data** | 09/12/2026 |
| **Versão** | 1.3 |
| **Autor** | Claude (worker da task `design-computer-use-e-tarefas-no-houdini`) |
| **DEFINE** | [DEFINE_COMPUTER_USE_NO_APP.md](./DEFINE_COMPUTER_USE_NO_APP.md) v1.0, com as respostas D-002 a D-009 (`.claude/orq/tasks/computer-use-e-tarefas-programadas-no-houdini-de/respostas.md`) |
| **Etapa anterior** | Os DESIGN anteriores terminam na Decisão 125; as deste documento são a 126 a 152 |
| **Repositório / Camada** | `orquestrador` / `app/` (scripts, shared, main, servico, preload, renderer, aceite, instalador). `plugin/skill/orq/` só na U5 |
| **Status** | Pronto para o build da onda 1. A escolha da área remota já foi feita pelo Marcus (Decisão 148); o modelo de ameaça foi decidido pelo orquestrador, com as escolhas delegadas pelo Marcus (Decisão 150) |
| **Quem faz o build** | `executar-por-unidade`, workers no `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e passo a passo no app |

Os caminhos de código partem da raiz do repositório. Lido no commit `8a6ebbd`.

---

## Passo 0: o que o código tem hoje

| Peça | Hoje | Onde |
|---|---|---|
| Linha do `claude` | `--session-id`/`--resume`, `--settings`, `--disallowedTools=` (orquestrador), extras, `--model`, `--effort`, pedido. Sem `--mcp-config` | `app/src/main/terminais/sessoesDoApp.ts:932-972` |
| Ambiente do terminal | `ORQ_APP_CANAL`, `ORQ_APP_TERMINAL`, `ORQ_APP_FICHA`, `ORQ_APP_PAPEL`; o serviço põe as do canal dele por cima e mantém o resto | `sessoesDoApp.ts:1000-1003` |
| Canal do app | Tipos `gancho`, `statusline` (sem resposta) e `worker` (espera a resposta de `aoComando`) | `app/src/main/canal/servidor.ts:48-74` |
| Canal do serviço | `gancho`/`statusline` vão para a fila e são entregues quando o app volta; `worker` segura a conexão: com o app presente, espera a resposta sem prazo; sem o app, 50 s e "o Houdini não voltou". Do corpo lê só `tipo`, `terminal`, `ficha`, `comando` e `limite` | `app/src/servico/canal.ts:144-197`; `app/src/servico/protocolo.ts:161-199` |
| Despacho dos comandos | `aoComando` → `workers.executar`, igual no canal do app e na ponte do serviço | `sessoesDoApp.ts:526`, `:541` |
| Trava dos workers | `gancho.cjs` nega MCP por nome só com `ORQ_APP_PAPEL=worker` | `app/scripts/gancho.cjs:72-79`, `:691-718` |
| Gancho `Stop` | Leva `last_assistant_message` para `ultimaMensagem` do catálogo | `app/src/shared/estadoPorGancho.ts:81`; `sessoesDoApp.ts:717` |
| Catálogo | Papéis `conversa`, `orquestrador`, `worker`; teto de 200 sessões, as mais antigas saem | `app/src/main/terminais/catalogo.ts:9`, `:73`, `:92` |
| Abrir sessão | `abrirNovo` (usado pelos workers); `novaConversa` abre o orquestrador | `sessoesDoApp.ts:1090-1124`, `:2195-2238` |
| Conversa em disco | `registrarConversa` faz merge de campos no `C-xxxxxx.json` | `plugin/skill/orq/scripts/registro.mjs:1130-1138` |
| Scripts no instalador | `scripts/gancho.cjs` e `statusline.cjs` em `files`; `scripts/**` fora do asar; rodam no `node` do sistema (`localizarNode`) | `app/electron-builder.yml:7-24`; `app/src/main/terminais/ganchos.ts:20-26` |
| Pasta da geração do serviço | Cópia por conteúdo, fora da pasta instalada, para o instalador poder trocar o app com terminais vivos | `app/src/main/terminais/servico/lancador.ts:51-58`, `:120-160` |
| Bandeja | Fechar esconde; menu com Abrir, Terminais no serviço, Modo escritório, Conferir, Reiniciar, Sair | `app/src/main/bandeja.ts:95-142` |
| Notificação | `notificar(aviso)` com clique que navega | `app/src/main/index.ts:150-161` |
| Telas | `TELAS` com Ctrl+1 a Ctrl+4 (Conversas, Quadro, Fluxo, Kanban); Ajustes; cartão "Confirmar a task" | `app/src/renderer/src/estado.tsx:250-255`; `componentes/Ajustes.tsx`; `componentes/CartaoDeDecisao.tsx:55` |
| Protótipo | 21 ferramentas; mouse por `HOUDINI_COMPUTER_MOUSE`; protegidos por `HOUDINI_COMPUTER_PROTEGIDOS`; log JSONL ao lado do script | `prototipos/houdini-computer/servidor.mjs:1-14`, `:455-483`, `:572-602` |

---

## Visão geral

### Frente 1: computer use

```mermaid
flowchart LR
  subgraph Houdini["Houdini.exe (processo principal)"]
    UI["Telas: chave na Nova conversa e no cabeçalho,<br/>cartão Permitir/Negar, faixa do mouse,<br/>Ações no computador, Ajustes"]
    Central["computer/central.ts<br/>aprovações por conversa · vez do mouse<br/>estado.json · registro ao vivo"]
    Sessoes["sessoesDoApp.ts<br/>--mcp-config= na abertura e na retomada"]
    Canal["canal do app<br/>tipo worker, comando computer<br/>tipo gancho, evento HoudiniComputer"]
  end
  subgraph Servico["terminais.exe (serviço, opcional)"]
    CanalS["canal do serviço<br/>sem app: recusa computer na hora"]
  end
  Claude["claude.exe<br/>(papel conversa, orquestrador, worker ou tarefa)"]
  Server["node servidor.mjs<br/>houdini-computer<br/>travas R1-R9 antes do runtime"]
  RT["powershell runtime.ps1<br/>(árvore, segundo plano)"]
  Tela["powershell tela.ps1<br/>(captura, mouse, alvo no ponto,<br/>foco é senha, sessão bloqueada)"]
  Disco[("%APPDATA%\\orquestrador-app\\computer\\<br/>estado.json · acoes\\T-xxxxxxxx.jsonl")]

  Sessoes -- "spawn com ORQ_APP_*" --> Claude
  Claude -- "stdio MCP" --> Server
  Server --> RT
  Server --> Tela
  Server -- "aprovar / vez / soltar (espera)" --> Canal
  Server -- "linha de ação (sem resposta)" --> Canal
  Server -. "via serviço quando o terminal roda lá" .-> CanalS -.-> Canal
  Server -- "lê a cada ação" --> Disco
  Server -- "grava cada linha" --> Disco
  Central -- "grava parados, atalhos, sempre permitidos;<br/>vigia e desfaz mudança alheia" --> Disco
  Server -- "afrouxou? estado (hash)" --> Canal
  Canal --> Central --> UI
```

### Frente 2: Tarefas

```mermaid
flowchart TB
  Login["Login do Windows<br/>Houdini.exe --na-bandeja"] --> Main
  Main["index.ts"] --> Relogio["tarefas/relogio.ts<br/>a cada minuto + resume + unlock-screen"]
  Relogio -- "decidirDisparos(programada, agora, conferidoAte)" --> Arm[("tarefas.json<br/>programadas + disparos (50)")]
  Relogio -- "disparar" --> Exec["tarefas/execucao.ts"]
  Exec -- "abrirTarefa (papel tarefa)" --> Sessoes["sessoesDoApp.ts"]
  Sessoes --> Claude["claude.exe<br/>pedido + instrução RESULTADO<br/>(+ --mcp-config= e --allowedTools= na U4)"]
  Claude -- "Stop: last_assistant_message" --> Exec
  Claude -- "PermissionRequest: esperando" --> Exec
  Exec -- "resultado, notificação, encerrar" --> Arm
  Exec --> Notif["Notificação do Windows<br/>clique abre a Tarefa"]
  UI["Tela Tarefas (Ctrl+5)<br/>lista, formulário, histórico"] <--> Arm
```

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Servidor `houdini-computer` | O MCP do protótipo, com as travas no lugar das variáveis: canal com o app, `estado.json`, conferência de alvo, recusa de senha e de tela bloqueada, registro por sessão | `app/scripts/houdini-computer/` (novo; `runtime.ps1` e `tela.ps1` vêm do protótipo) |
| Travas puras | Lista negada, pastas permitidas do `launch_app`, nomes protegidos, chave do app, corte dos argumentos | `app/scripts/houdini-computer/travas.mjs` (novo), importado também pelo main e pelas telas, como o `registro.mjs` |
| Pasta do computer use | Cópia por conteúdo do servidor fora da pasta instalada, conferida contra o hash do build a cada sessão com computer use, e o `--mcp-config` gerado, regravado se diferir a cada abertura (Decisão 152) | `app/src/main/computer/pasta.ts` (novo) |
| Selo do app | O que o app gravou por último no "Sempre permitir", nas Tarefas e nos Parar, cifrado pelo `safeStorage`; conferido na abertura (Decisão 151) | `app/src/main/computer/selo.ts` (novo) |
| Central do computer use | Atende `comando: computer` (aprovar, vez, soltar), guarda aprovações por conversa, a fila do mouse, o `estado.json` e as linhas ao vivo | `app/src/main/computer/central.ts`, `aprovacoes.ts`, `vezDoMouse.ts`, `estadoEmDisco.ts`, `acoes.ts` (novos) |
| Linha e catálogo | `computerUse` na abertura e na retomada, `ORQ_APP_COMPUTER`, papel `tarefa`, `abrirTarefa` | `sessoesDoApp.ts`, `catalogo.ts` |
| Gancho | Nega `mcp__houdini-computer__*` ao worker sem computer use (dentro da lista fechada, só no worker); com `ORQ_APP_COMPUTER=1`, só a regra dos caminhos protegidos: nega Bash, PowerShell e escrita que citem esses caminhos (Decisão 147) | `app/scripts/gancho.cjs` |
| Regras do `--settings` | `permissions.deny` de `Edit(<caminho>)` sobre os caminhos protegidos nas sessões com computer use, pelo `negar` que todas as variantes já aceitam (Decisão 147) | `app/src/main/terminais/ganchos.ts`; forma do arquivo em `escritorio/caminhoNaRegra.ts` |
| Serviço | Recusa na hora o `comando: computer` sem app | `app/src/servico/canal.ts`, `protocolo.ts` |
| Tarefas | Tipos, cron, decisão do disparo, resultado; armazém; relógio; execução; login item | `app/src/shared/tarefas.ts`, `app/src/main/tarefas/` (novos) |
| Telas | Chave, cabeçalho, cartão de app, faixa, Ações no computador, Ajustes, tela Tarefas | `app/src/renderer/src/` |
| Bandeja | Parar o computer use (todas), ícone em uso, Abrir com o Windows | `app/src/main/bandeja.ts` |

---

## Onde o servidor mora

**Fonte no repositório:** `app/scripts/houdini-computer/` com `servidor.mjs`, `travas.mjs`, `canalDoApp.mjs`,
`runtime.ps1`, `tela.ps1`, `runtime-falso.mjs` e os testes. O protótipo fica como está (é a ferramenta da U0 e o SC7
roda os testes dele); o README do protótipo ganha uma linha apontando para a cópia do app.

**No instalador** (`app/electron-builder.yml`): `files` ganha `scripts/houdini-computer/**` e exclui
`scripts/houdini-computer/*.test.mjs` e `runtime-falso.mjs`. O `asarUnpack` já cobre `scripts/**`, então os arquivos
ficam em `resources/app.asar.unpacked/scripts/houdini-computer/`.

**Onde roda (Decisão 126):** o `claude` nunca aponta para a pasta instalada. Na hora de abrir a primeira sessão com
computer use, `pasta.ts` copia os arquivos para `%LOCALAPPDATA%\<base do serviço>\computer\<hash12>\` (a mesma base
de `pastaBaseDoServico`, `app/src/main/index.ts:353`), com `materializado.json` e as guardas do `lancador.ts`. O hash
é do conteúdo dos cinco arquivos. Uma atualização do app que muda o servidor gera outra pasta; a sessão viva segue com a
dela até fechar. Pastas sem `mcp-*.json` referenciado por sessão viva há 7 dias são apagadas na abertura do app.

**A cópia é conferida a cada sessão (Decisão 152).** A pasta da cópia e a pasta instalada ficam ao alcance de qualquer
programa do Marcus. Por isso o `materializado.json` não basta: ele mora na mesma pasta e pode ser editado junto. A
conferência é assim:
- **O hash esperado nasce no build.** O `electron.vite.config.mts` calcula o SHA-256 de cada um dos cinco arquivos de
  `scripts/houdini-computer/` e injeta o resultado no bundle do main por `define` (`__COMPUTER_HASHES__`, um objeto
  `{ arquivo: sha256 }`). O mesmo `define` injeta `__GANCHO_HASH__`, o SHA-256 de `scripts/gancho.cjs`. O bundle fica
  dentro do `app.asar`. No `npm run dev`, os valores são os da fonte quando o dev subiu.
- **A fonte é conferida uma vez por execução do app.** Na primeira sessão com computer use, `pasta.ts`
  (`conferirFonte`) recalcula os cinco arquivos da fonte (`app.asar.unpacked`) e o `scripts\gancho.cjs` instalado, e
  compara com `__COMPUTER_HASHES__` e `__GANCHO_HASH__`. Se algum difere, o computer use fica desligado até reinstalar.
  A chave mostra "a instalação do computer use foi alterada; reinstale o Houdini", e o app escreve no log. Nada é
  copiado. No dev, a diferença só vai ao log, e o app recalcula a partir da fonte, porque o Marcus edita o servidor e o
  gancho. Daí em diante, "o esperado" é o do build (empacotado) ou o recalculado (dev).
- **A cópia é conferida a cada abertura de sessão com computer use.** `materializarServidor` é chamada por
  `computerDaAbertura()` em `sessoesDoApp.ts`, que `abrirNovo`, `novaConversa`, `retomarDireto`,
  `retomarConversaDireto` e `abrirTarefa` usam antes de montar a linha. Ela recalcula o SHA-256 de cada arquivo da pasta
  `<hash12>` e compara com o esperado, sem ler o `materializado.json`. Pasta faltando: copia inteira, com o mesmo
  `montando` + `rename` do `lancador.ts`. Arquivo faltando ou diferente: copia de novo só esse arquivo da fonte, por
  `tmp` + `rename`, sem apagar a pasta, que pode estar em uso por outra sessão viva. Arquivo sobrando é apagado. Toda
  recópia vai ao log do app ("a cópia do computer use estava alterada e foi refeita"). Custa cinco hashes de arquivos
  pequenos por sessão.
- **A recópia confere o que copiou antes do `rename`.** A fonte em `app.asar.unpacked` pode ter mudado depois da
  conferência da execução: uma sessão sem computer use alcança a pasta instalada, que é por usuário. Por isso cada
  arquivo copiado (o `tmp` de um arquivo, ou cada arquivo do `.montando-*` da pasta inteira) tem o SHA-256 recalculado
  e comparado com o esperado **antes** do `rename`. Se algum não bate, o `tmp` ou o `.montando-*` é apagado e nada é
  renomeado. A cópia fica como estava (com o arquivo faltando ou diferente, que nunca roda). A sessão abre **com o
  computer use desligado**: sem `--mcp-config`, com o cabeçalho dizendo "computer use não subiu: a instalação do
  computer use foi alterada; reinstale o Houdini". O app notifica, escreve no log e marca a fonte como alterada até o
  fim da execução, e a chave passa a mostrar a mesma frase. No dev, a regra vale contra o recalculado.
- **O `--mcp-config` é regravado a cada abertura.** `montarMcpConfig` monta o conteúdo esperado (função pura: `node`,
  pasta `<hash12>`, pasta de dados, exe do app) e o nome `mcp-<hash>.json`. A cada abertura e retomada com computer use,
  lê o arquivo que existe e compara byte a byte. Faltando ou diferente, regrava por `tmp` + `rename` e escreve no log
  ("o --mcp-config do computer use estava alterado e foi regravado"). É o `args` desse arquivo que diz ao `claude` qual
  `servidor.mjs` rodar: sem a conferência, um `Write` de qualquer sessão apontaria para uma cópia com o `travas.mjs`
  editado, fora da pasta conferida.
- **O `--settings` e o gancho da sessão com computer use são conferidos do mesmo jeito.** As barreiras 1 e 2 (abaixo)
  moram no `--settings` da variante com computer use e no `gancho.cjs` que ele chama. A cada abertura e retomada com
  computer use:
  - **No serviço:** o `--settings` (`ganchos-<8 hex>.json` ou `ganchos-worker-<8 hex>.json` na pasta da geração) é
    conferido byte a byte e regravado se diferir. O gancho para que ele aponta é o deste build: o app lê o
    `scripts\gancho.cjs` instalado, confere com `__GANCHO_HASH__` e compara com o `scripts\gancho.cjs` da geração. Se
    for igual, usa esse. Se não for (geração de outro build, ou arquivo editado), usa `scripts\gancho-<8 hex>.cjs`,
    conferido e regravado se diferir. O `gancho.cjs` da geração nunca é regravado: ele pode ser legitimamente o de outro
    build.
  - **Dentro do app:** a variante com computer use é gravada em `<userData>\computer\ganchos-<8 hex>.json` (pasta
    protegida), e não em `<userData>\`, também conferida e regravada se diferir. O gancho é o
    `app.asar.unpacked\scripts\gancho.cjs`, cujo SHA-256 é recalculado a cada abertura e comparado com
    `__GANCHO_HASH__`.
  - **Gancho instalado diferente do esperado:** a sessão abre com o computer use desligado, como na recópia.
  - O `gravarConferindo({ arquivo, conteudo })` (novo, `ganchos.ts`) faz isso para os três arquivos: devolve o caminho
    e se regravou. As sessões sem computer use seguem com o `gravarNaGeracao` de hoje.
- **Nunca o MCP sem as barreiras.** A ordem na abertura é: gancho e `--settings` conferidos, cópia conferida,
  `--mcp-config` conferido. Qualquer falha (arquivo que não grava, `rename` recusado, hash que não bate, serviço
  subindo ou de outra versão sem a variante com as regras) faz a sessão abrir sem `--mcp-config`, com o motivo no
  cabeçalho e no log. A conversa abre sempre.
- **Por que esses três arquivos fogem do "nunca regrava".** O `gravarNaGeracao` (`ganchos.ts:157-172`) nunca regrava:
  o nome é o hash do conteúdo, o Claude Code lê o arquivo só ao abrir e um agente vivo nunca vê o dele mudar. Isso
  supõe que ninguém mais escreve ali. O `mcp-<hash>.json`, o `--settings` com as regras e o gancho são a própria trava,
  e uma sessão sem computer use (que não tem as barreiras 1 e 2) grava neles com um `Write`. Regravar com o conteúdo
  esperado não muda nada para uma sessão viva: o nome é o hash do conteúdo certo, que é o que ela leu ao abrir. O
  gancho é relido a cada evento, e voltar o conteúdo certo só rearma a trava. Custa a leitura de três arquivos pequenos
  e um hash por abertura.
- **O servidor confere os scripts que chama.** O `servidor.mjs` e o `travas.mjs` ficam carregados na memória do `node`
  desde a subida. Já o `runtime.ps1` e o `tela.ps1` são lidos pelo PowerShell a cada chamada. O servidor guarda o
  SHA-256 dos dois ao subir e o recalcula antes de cada chamada (`conferirScripts`, poucos ms). Se algum mudou, a
  sessão para de agir: toda ação é recusada com `trava: "C10"` e "a cópia do computer use foi alterada; reabra a
  sessão".

| Situação | Fonte copiada | Comando no `--mcp-config` |
|---|---|---|
| Empacotado | `process.resourcesPath/app.asar.unpacked/scripts/houdini-computer` | `<node do sistema> <pasta do hash>\servidor.mjs` |
| Dev (`npm run dev`) | `app/scripts/houdini-computer` (pela raiz do app, `app.getAppPath()`) | igual: copiado também, para o dev e o empacotado se comportarem igual |
| Sem `node` no PATH | - | A chave "Computer use" fica desabilitada com "precisa do Node.js instalado, como os ganchos" |

**O `--mcp-config` (Decisão 127)** é um arquivo por conteúdo, `computer\mcp-<hash>.json` na pasta de dados, sem
segredo, conferido e regravado se diferir a cada abertura e retomada (Decisão 152):

```json
{
  "mcpServers": {
    "houdini-computer": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["C:/Users/<pessoa>/AppData/Local/.../computer/<hash12>/servidor.mjs"],
      "env": {
        "ORQ_APP_CANAL": "${ORQ_APP_CANAL}",
        "ORQ_APP_TERMINAL": "${ORQ_APP_TERMINAL}",
        "ORQ_APP_FICHA": "${ORQ_APP_FICHA}",
        "ORQ_APP_PAPEL": "${ORQ_APP_PAPEL}",
        "HOUDINI_COMPUTER_DADOS": "C:/Users/<pessoa>/AppData/Roaming/orquestrador-app/computer",
        "HOUDINI_COMPUTER_APP_EXE": "C:/Users/<pessoa>/AppData/Local/Programs/Houdini/Houdini.exe"
      },
      "timeout": 600000
    }
  }
}
```

- O servidor herda o ambiente do `claude` ("its own environment, minus the variables it strips", Context7,
  `code.claude.com/docs/en/debug-your-config`, 09/12/2026). O `${VAR}` repete as variáveis do canal no `env` para o
  caso de o Marcus ligar `CLAUDE_CODE_MCP_ALLOWLIST_ENV=1`, que corta a herança (`.../env-vars`). A ficha nunca vai ao
  disco.
- `timeout: 600000` (10 min) no servidor: cobre os 5 min do cartão, os 2 min da fila e os 90 s do runtime. O padrão
  do `MCP_TOOL_TIMEOUT` já é ~28 h, mas o campo por servidor também fixa a janela mínima do
  `CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT` (Context7, `env-vars`).
- `--mcp-config` aceita vários arquivos separados por espaço (Context7, `cli-reference`): vai **com `=`**, como o
  `--disallowedTools`, senão engole o pedido.

---

## A linha do `claude`

`argumentosDoClaude` ganha `computer: { mcp: string; tarefa: boolean } | null`. Com ele, depois do `--disallowedTools`
e antes dos extras:

```text
--mcp-config=<computer\mcp-<hash>.json>
--allowedTools=mcp__houdini-computer__*        (só papel tarefa, T11)
```

Sem `--strict-mcp-config`. Sem computer use, nada muda na linha (C2, SC3).

| Abertura | De onde vem o `computerUse` |
|---|---|
| `novaConversa(..., computerUse)` | O parâmetro novo da janela; gravado no `C-xxxxxx.json` (`registrarConversa`) e no catálogo |
| `retomarDireto` / `retomarConversaDireto` do orquestrador | O `C-xxxxxx.json` atual (como o `gasto`, Decisão 75): `computerUseDaConversa(caminho, conversa, registro)`; o catálogo grava como o processo abriu |
| Sessão `conversa` (sem orquestrador) | O catálogo (`RegistroDeSessao.computerUse`), mudado pela chave do cabeçalho |
| `abrirTerminal` do worker (C7) | O da conversa do orquestrador que o abre (`catalogo.obter(p.orquestrador).conversa` → `C-xxxxxx.json`) |
| Retomada do worker | Relido da conversa do orquestrador na hora; conversa sumida: o do catálogo |
| `abrirTarefa` (U4) | `programada.computerUse` |
| Agente não-Claude (R10) | Nunca: a chave fica desabilitada com "computer use só no Claude Code"; worker Codex/agy/OpenCode de conversa com computer use abre sem nada |

`iniciarProcesso` acrescenta `ORQ_APP_COMPUTER: '1'` às variáveis quando a sessão abre com computer use (C7, Decisão 136).
O serviço põe só as do canal por cima, então a variável sobrevive nele.

---

## O canal: aprovar, vez e registro

**Decisão 128.** Nada de tipo novo no fio. O servidor usa os dois tipos que qualquer geração do serviço já repassa:

| Mensagem | Tipo no fio | Corpo | Resposta |
|---|---|---|---|
| Pedir aprovação de um app | `worker`, `comando: "computer"` | `pedido: "aprovar"`, `app: { executavel, nome, caminho }`, `janela`, `ferramenta` | `{ decisao: "permitido" \| "negado" \| "sem-resposta" \| "parado" \| "fora-da-lista" \| "negado-fixo", aprovados: string[] }` |
| Pedir a vez do mouse | `worker`, `comando: "computer"` | `pedido: "vez"`, `ferramenta` | `{ vez: "concedida" \| "ocupado" \| "parado", quem?: string }` |
| Soltar a vez | `worker`, `comando: "computer"` | `pedido: "soltar"` | `{ ok: true }` |
| Conferir um `estado.json` que afrouxou (Decisão 147) | `worker`, `comando: "computer"` | `pedido: "estado"` | `{ hash }`: SHA-256 do último `estado.json` que o app gravou |
| Linha de ação | `gancho` | `evento: { hook_event_name: "HoudiniComputer", linha: LinhaDeAcao }` | `ok` (sem esperar) |

- No app, `aoComando` passa a despachar `mensagem.comando === 'computer'` para `central.atender(terminal, mensagem, sinal)`
  antes do `workers.executar`; `aoGancho` passa `hook_event_name === 'HoudiniComputer'` para `central.linha(terminal,
  linha)` antes do `aplicarGancho`. Os dois pontos são os mesmos para o canal do app e para a ponte do serviço
  (`sessoesDoApp.ts:526`, `:541`).
- **C13, com o app fechado:** o serviço desta entrega, em `segurar`, responde na hora `{ ok: false, motivo: "app-fechado" }`
  ao `comando: "computer"` quando não há app (`MOTIVO_COMPUTER_SEM_APP` em `protocolo.ts`). Um serviço de geração
  anterior espera os 50 s e responde "o Houdini não voltou em 50 s"; o servidor trata os dois (e o "o app reiniciou")
  como "o Houdini está fechado; nada foi enviado". A linha de ação vai para a fila do serviço e chega ao app quando ele
  volta (AT-C18), e o JSONL tem tudo de qualquer jeito.
- **Fora do app e sem canal** (terminal que não é do Houdini): o servidor sobe, mas toda ação com alvo é recusada com
  "computer use só em sessão aberta pelo Houdini". Não é caminho suportado; é a cerca para o `.mcp.json` copiado à mão.

**Decisão 129: o que o servidor lê do disco.** `computer\estado.json`, gravado só pelo app (atômico, `tmp` + `rename`):

```json
{ "v": 1, "pararTudo": false, "parados": ["T-0a1b2c3d"], "atalhos": ["T-0a1b2c3d"],
  "semprePermitidos": [{ "executavel": "calc", "nome": "Calculadora" }] }
```

O servidor relê quando o `mtime` muda, antes de cada ação. Isso faz o Parar (C10) e a chave de atalhos (R4) valerem na
hora, sem ida e volta pelo canal, e com o app fechado. A fonte da lista "Sempre permitir" continua o
`orquestrador.json` (`appsSemprePermitidos`, C6); o `estado.json` é o espelho que o app regrava a cada mudança e ao
abrir. O app limpa `parados` e `atalhos` das sessões que encerram (R4: "volta a desligar quando a sessão fecha").

O `estado.json`, o `orquestrador.json` e o `tarefas.json` ficam numa pasta que o agente alcança. A proteção deles está
na seção "Proteção do estado" (Decisões 147, 150 e 151). O servidor nunca aceita sozinho um `estado.json` que **afrouxa** a trava: o
app precisa confirmar que foi ele quem gravou.

### Proteção do estado

#### Modelo de ameaça (Decisão 150)

O agente roda com o mesmo usuário do Windows que o Houdini. Um programa com esse usuário sempre consegue, no fim das
contas, escrever nos arquivos do app. Proteção total exigiria outro usuário do Windows ou um serviço com mais
privilégio, e isso fica fora desta entrega. O desenho declara o que protege e o que não protege:

| | O quê |
|---|---|
| **Protege contra** | (1) Erro do agente. (2) Instrução injetada por uma página ou documento que o computer use leu. (3) O agente tentando afrouxar as próprias travas pelos caminhos comuns: as ferramentas de escrita (`Write`, `Edit`, `NotebookEdit`), o shell (Bash, PowerShell) e a digitação num app aprovado |
| **Não protege contra** | Código malicioso rodando com o usuário do Marcus fora do controle do Houdini. Isso inclui um programa que decifre o selo pelo DPAPI ou que reescreva o `app.asar`. Está em "Risco aceito", no fim deste documento |

Dentro desse modelo, valem as quatro barreiras abaixo, a abertura do app ("O que o app adota ao abrir") e a conferência
da cópia do servidor (Decisão 152).

#### Caminhos protegidos

`CAMINHOS_PROTEGIDOS` em `travas.mjs`, montados pelo app a partir de `app.getPath('userData')`, da base do serviço e da
pasta instalada:

| Caminho | Tipo | Por quê |
|---|---|---|
| `<userData>\computer\` | pasta | `estado.json`, `selo.bin`, `mcp-*.json`, `acoes\*.jsonl` e, dentro do app, o `--settings` das sessões com computer use (`ganchos-*.json`, Decisão 152) |
| `<userData>\orquestrador.json` | arquivo | Fonte do "Sempre permitir" |
| `<userData>\tarefas.json` | arquivo | Lista de apps e pedido de cada Tarefa (T11) |
| `%LOCALAPPDATA%\<base do serviço>\` | pasta | A base inteira (`pastaBaseDoServico`, `servico/endereco.ts:23`). Cobre a cópia do servidor em `computer\` (editar o `travas.mjs` ali desligaria tudo) e cada geração do serviço, `<geração>\`, com o `--settings` (`ganchos-*.json`, `ganchos-worker-*.json`) e o `scripts\gancho*.cjs` das barreiras 1 e 2 (Decisão 152). É pasta, e não um arquivo por geração, porque a geração muda a cada adoção de serviço e a base não muda. Nenhuma sessão grava ali: só o app e o serviço |
| `<pasta instalada>\resources\` | pasta | Fonte do servidor, o `scripts\gancho.cjs` instalado (o gancho das sessões dentro do app) e o `app.asar`, onde mora o hash esperado (Decisão 152). Só no app empacotado: no dev, a fonte é o repositório, que o Marcus edita |

A forma de cada um na regra de permissão sai de `escritorio/caminhoNaRegra.ts`, que é o único ponto que decide essa
forma:
- **pasta:** `caminhoNaRegra(pasta) + '**'`. O `caminhoNaRegra` sempre termina em `/` (`caminhoNaRegra.ts:10-15`).
- **arquivo:** `arquivoNaRegra(arquivo)`, função nova no mesmo arquivo. Ela devolve
  `caminhoNaRegra(dirname(arquivo)) + basename(arquivo)`, por exemplo
  `//c/Users/<pessoa>/AppData/Roaming/orquestrador-app/orquestrador.json`, sem `/` no fim.

#### As quatro barreiras

| # | Barreira | Onde | O que pega |
|---|---|---|---|
| 1 | `permissions.deny` com `Edit(<regra>)` para cada caminho protegido. Só `Edit`: segundo a documentação, uma regra `Edit(caminho)` vale para todas as ferramentas que escrevem arquivo, inclusive `Write` e `NotebookEdit`. Já uma regra `Write(caminho)` ou `NotebookEdit(caminho)` não casa com chamada nenhuma (Context7, `code.claude.com/docs/en/permissions`, "`Write(path)`... rules don't match", 09/12/2026). Vai pelo parâmetro `negar` que `montarSettings`, `montarSettingsDoWorker`, `settingsDaGeracao` e `settingsComunsComSkills` já aceitam (M15, `ganchos.ts:37`, `:94`, `:138`, `:216`). Assim o hash muda e a variante com computer use ganha um arquivo próprio, sem tocar no das outras sessões. Esse arquivo fica numa pasta protegida e é conferido a cada abertura (Decisão 152) | `ganchos.ts` (`regrasDoComputer(caminhos)`); `caminhoNaRegra.ts` (`arquivoNaRegra`); `sessoesDoApp.ts` soma ao `negar` quando a sessão abre com computer use | As ferramentas `Write`, `Edit` e `NotebookEdit` |
| 2 | O `gancho.cjs`, com `ORQ_APP_COMPUTER=1`, nega Bash e PowerShell cujo texto cite um caminho protegido. Também nega `Write`/`Edit` com `tool_input.file_path` protegido e `NotebookEdit` com `tool_input.notebook_path` protegido: é a segunda barreira, caso a forma da regra 1 falhe. O `PreToolUse` já chega ao gancho para toda ferramenta (`matcher: '*'`, `ganchos.ts:43`). A comparação é feita depois de normalizar: minúsculas; `\` vira `/`; `%APPDATA%`, `$env:APPDATA`, `${env:APPDATA}`, `$APPDATA` e `~/AppData/Roaming` viram o caminho real, e o mesmo vale para o `LOCALAPPDATA`. O nome da pasta de dados (`orquestrador-app`) e os nomes `estado.json`, `selo.bin`, `orquestrador.json` e `tarefas.json` bastam para negar. Os caminhos chegam ao gancho por `ORQ_APP_PROTEGIDOS` (separados por `;`), posta por `iniciarProcesso` junto com o `ORQ_APP_COMPUTER`. **A lista fechada continua só no worker** (abaixo) | `gancho.cjs` (`regraDoCaminhoProtegido`, `decidirTrava`) | `Set-Content`, `echo >`, `node -e` com o caminho literal, `Copy-Item` por cima, `Remove-Item` |
| 3 | O servidor recusa, com `trava: "R8"` e "pasta de dados do Houdini", toda ação que leve um caminho protegido para dentro de um app aprovado. Cobre o `text`/`value` de `set_value`, `type_text`, `real_type_text`, `real_paste_text` e `screen_type`. Cobre o conteúdo da área de transferência antes de `ctrl+v`/`shift+insert` (lido por `tela.ps1 areaDeTransferencia`). E cobre a janela cujo título ou árvore (`get_app_state`) cite o caminho ou os nomes protegidos: a janela entra em `janelasProtegidas` da sessão e toda ação nela é recusada. A normalização é a da barreira 2, em `citaCaminhoProtegido` (`travas.mjs`), a mesma função que o gancho copia | `servidor.mjs` (conferência 6b); `travas.mjs`; `tela.ps1` | O Bloco de Notas aprovado abrindo `%APPDATA%\orquestrador-app\computer\estado.json` pelo "Abrir", e o Explorador com o endereço digitado |
| 4 | **Catraca no servidor e vigia no app.** O servidor guarda, desde que subiu, a visão mais restrita do `estado.json`. Uma releitura que só aperta (entra `pararTudo`, entra um terminal em `parados`, sai um de `atalhos`, sai um de `semprePermitidos`) vale na hora. Uma que **afrouxa** só vale depois de `pedido: "estado"` ao app devolver o mesmo SHA-256 do arquivo lido. Com o app fechado, com o hash diferente ou sem resposta, o servidor fica com a visão restrita, registra uma linha com `trava: "C10"` e o motivo "estado mudado fora do Houdini", e não pergunta de novo pelo mesmo `mtime`. No app, `estadoEmDisco.ts` vigia o `estado.json` com `fs.watch`: mudança cujo conteúdo não é o último que ele gravou faz o app regravar **todos** os campos da memória (`pararTudo`, `parados`, `atalhos`, `semprePermitidos`), escrever no log do app e notificar "Uma mudança no computer use feita fora do Houdini foi desfeita". O mesmo vigia cobre o `orquestrador.json` (só o campo `appsSemprePermitidos`, que volta ao valor da memória da `criarGuarda`) e, na U4, o `tarefas.json` (o armazém regrava da memória) | `servidor.mjs`; `estadoEmDisco.ts`; `preferencias.ts`; `tarefas/armazem.ts` | Qualquer escrita com o app aberto, inclusive pela GUI no modo captura (que só roda com o app aberto, porque a vez do mouse vem dele) e a corrida entre a escrita alheia e a regravação |

**O gancho decide em duas regras separadas.** Hoje, `rodarComoGancho` liga a trava com `papel === 'worker'`
(`gancho.cjs:716`), e `decidirGate` aplica a lista fechada (`gancho.cjs:24-48`, `:691-704`). Essa lista bloqueia
`git push`, `git merge`, `git pull`, deploy, release e publicação de pacote. O orquestrador precisa disso para integrar
e para o `npm run release`. Por isso a regra nova não entra na lista:

```js
const ehWorker = papel === 'worker'
const comComputer = process.env.ORQ_APP_COMPUTER === '1'
const comTrava = ehWorker || comComputer // só decide se espera a decisão antes de sair (timer de 300 ms)

function decidirTrava(evento, { ehWorker, comComputer, protegidos }) {
  const daLista = ehWorker ? decidirGate(evento) : null              // lista fechada + regraDoMcp: só o worker
  if (daLista) return daLista
  return comComputer ? regraDoCaminhoProtegido(evento, protegidos) : null // caminhos protegidos: toda sessão com computer use
}
```

Efeito: o orquestrador e a conversa com computer use ganham só a regra dos caminhos protegidos. O worker sem computer use
continua exatamente como hoje. O worker com computer use ganha as duas.

#### O que o app adota ao abrir (Decisão 151)

Com o app fechado, só valem as barreiras 1 a 3, e só nas sessões com computer use. Uma sessão sem computer use edita a
pasta de dados com um `Write` comum. Por isso, **nada do que afrouxa é lido do disco na abertura**:

| Campo | Na abertura do app |
|---|---|
| `atalhos` | Sempre vazio. Os atalhos de sistema voltam a desligar a cada abertura do app, para toda sessão |
| `pararTudo`, `parados` | Vêm do selo (abaixo), nunca do `estado.json`. `parados` fica só com os terminais ainda vivos. Sem selo legível: `parados` recebe todos os terminais vivos no serviço, e, se havia algum, o app avisa "As sessões com computer use voltaram paradas porque o registro do Houdini não pôde ser lido; retome em cada uma" |
| "Sempre permitir" | A lista do selo. Os apps que estão em `appsSemprePermitidos` do `orquestrador.json` e não estão no selo **não entram**: cada um vira um cartão pendente "Sempre permitir *X*? Este app entrou na lista fora do Houdini", com Permitir sempre e Descartar. Os que saíram do arquivo saem também (tirar só aperta) |
| Tarefas (U4) | Cada Tarefa cujo hash não bate com o do selo, ou que não está nele, fica **pausada** com `aReconfirmar: { desde, motivo: "mudou fora do Houdini" }`. Ela não roda até o Marcus reconfirmá-la na tela Tarefas. As que sumiram do arquivo somem (apagar só aperta). Migração: um selo legível **sem** o campo `tarefas` (gravado antes da U4) adota as Tarefas do arquivo uma vez e as sela; como o selo é cifrado, esse campo não se apaga por fora |

Toda diferença achada vai ao log do app e gera uma notificação, por exemplo "Sempre permitir: *Excel* entrou fora do
Houdini e espera sua confirmação" ou "Tarefa *Downloads novos* mudou fora do Houdini e está pausada". Depois, o app
grava o `estado.json` da memória. Esse estado só aperta em relação ao que estava no disco, então as sessões vivas no
serviço aceitam sem perguntar.

**O selo** (`computer/selo.ts`, arquivo `<userData>\computer\selo.bin`) é o registro próprio do app:

```json
{ "v": 1,
  "semprePermitidos": ["calc", "mstsc|dominio"],
  "tarefas": { "P-1a2b3c": { "hash": "<sha256>", "conferidoAte": "2026-12-09T08:30:00-03:00" } },
  "pararTudo": false, "parados": ["T-0a1b2c3d"] }
```

- **O que vai no selo.** O "Sempre permitir" vai como lista, e não só como hash, para o app saber quais apps são novos.
  Cada Tarefa vai com o hash do JSON canônico dos campos que dizem o que roda: `nome`, `pedido`, `projeto`, `cron`,
  `gasto`, `computerUse`, `apps`, `atalhosDeSistema`, `tempoMaximo` e `ativa`. Os `disparos` ficam de fora. O
  `conferidoAte` vai à parte: se o do arquivo difere, vale o do selo, para ninguém despejar horários antigos.
- **Gravação.** O selo é cifrado com o `safeStorage` do Electron, que no Windows usa o DPAPI do usuário. A forma é a
  assíncrona (`encryptStringAsync`/`decryptStringAsync`), porque a síncrona sai no Electron 46 (Context7,
  `/electron/electron`, `breaking-changes.md` e `safe-storage.md`). O app regrava o selo depois de cada gravação sua
  no "Sempre permitir", no `tarefas.json` e nos Parar, os dois por `tmp` + `rename`. A ordem depende da mudança:
  quando ela aperta (Parar, tirar um app, pausar ou apagar uma Tarefa), o selo vai antes do arquivo; quando afrouxa
  (Retomar, Sempre permitir novo, Tarefa criada ou editada), vai depois. Assim, uma queda no meio sempre deixa o selo
  no lado mais restrito: no pior caso, o Marcus reconfirma uma mudança que ele mesmo fez, e um Parar nunca se perde.
- **Sem selo é sempre o lado fechado.** Não há caso de "primeira vez" separado, porque apagar a pasta `computer\`
  inteira imitaria esse caso. Na primeira abertura de verdade, o lado fechado não tem efeito: não há sessão viva com
  computer use, a lista "Sempre permitir" está vazia e não há Tarefa. O app grava o selo logo depois.
- **Por que cifrar.** Um hash em texto puro seria refeito com um `Get-FileHash` comum, que é um caminho de shell. Com o
  selo cifrado, forjá-lo exige um programa que chame o DPAPI do Marcus, e isso cai em "Não protege contra" (Decisão
  150). Se o `safeStorage` não estiver disponível (`isAsyncEncryptionAvailable()` falso) ou o selo não decifrar, por
  exemplo depois de uma troca de senha feita pelo administrador, o app trata como "sem selo legível" e fica no lado
  fechado da tabela acima.

Com o app aberto, o vigia da barreira 4 continua desfazendo as mudanças na hora. O selo cobre o intervalo em que o app
estava fechado.

### Ordem das conferências no servidor, por chamada

```text
1. argumentos válidos (como hoje)
2. estado.json pela catraca (afrouxou: pedido "estado");
   pararTudo ou terminal em `parados`                           → "parado pelo Marcus"           (C10, Decisão 147)
3. grupo real e sessão bloqueada (tela.ps1 sessao)              → "tela bloqueada"               (R6)
4. atalho de sistema sem o terminal em `atalhos`                → recusa                         (R4)
5. identificar o alvo (abaixo); protegido                       → "o Houdini nunca recebe..."    (R8)
6. alvo na lista negada fixa / caminho fora das pastas          → recusa sem cartão              (R2)
6b. texto, valor, área de transferência (antes de colar), título
   ou árvore da janela citam um caminho protegido              → "pasta de dados do Houdini"   (R8, Decisão 147)
7. alvo aprovado? cache local → semprePermitidos → app (aprovar) (R1, C5, C6, C13)
8. campo de senha: ação por elemento `[redacted]`, ou no foco
   (digitar, colar, tecla de caractere, de colar ou de menu);
   clique direito ou soltar de arrasto em `IsPassword`;
   item de menu "Colar" com o último foco em senha             → "campo de senha"               (R3, Decisão 132)
9. grupo real: pedir a vez (fila no app)                        → "outra sessão está usando..."  (C11)
10. runtime ou tela.ps1, com `esperado` = processo aprovado (re-conferência no ponto)
11. linha de ação: JSONL + canal                                (C8, R7) — também em toda recusa
```

---

## A fila do mouse

**Decisão 134.** `vezDoMouse.ts` no app, uma por app:
- `pedir(terminal)`: livre ou já do mesmo terminal → concede; ocupada → entra na fila FIFO e a resposta só sai quando
  chegar a vez ou quando passarem 2 min ("ocupado", com o título da sessão que tem a vez).
- A vez vale até `soltar` ou até 5 s sem novo pedido do mesmo terminal (o servidor pede a vez a cada ação real; uma
  sequência de cliques não perde a vez no meio). O servidor solta ao terminar uma ação real se não houver outra na fila
  interna dele, e sempre ao sair.
- O terminal que encerra, ou cuja conexão do pedido fecha (`sinal` abortado), sai da fila.
- O "Parar" de uma sessão tira a vez dela; o "Parar tudo" esvazia a fila respondendo "parado".
- `aoMudar(dono)` acende a faixa (C12) e troca o ícone da bandeja (`bandeja.emUso(sim)`, ícone `icone-em-uso.ico`).
- Leitura (`screen_capture`, `get_app_state`, `list_*`) e as ações por elemento em segundo plano não pedem a vez.

---

## Aprovação por app

**Decisão 130: chave e duração.** A aprovação é por **chave de aprovação**:
- orquestrador e seus workers: o id da conversa (`C-xxxxxx`), achado pelo `orquestrador` do worker no catálogo;
- sessão `conversa` sem orquestrador: o id do terminal;
- sessão `tarefa`: a programada (a lista dela é a aprovação; nunca há cartão, T11).

O app guarda `Map<chave, Set<executavel>>` em memória: some quando o Houdini reinicia. Cada resposta `aprovar` leva a
lista inteira de aprovados da chave, e o servidor guarda em cache. Com o app fechado (C13), o servidor usa o cache dele
mais o `semprePermitidos` do `estado.json`. Efeito: depois de reiniciar o Houdini, uma sessão viva no serviço que já
usou o Excel continua usando sem cartão; uma sessão nova da mesma conversa pede de novo. É a leitura mais próxima de
"vale até o Houdini ser reiniciado" que não exige o servidor perguntar ao app a cada ação.

**O cartão** (`CartaoDeApp.tsx`): "Permitir *Excel* nesta conversa?", com executável e caminho, a janela alvo, a sessão
que pediu ("Worker *Preencher planilha* da conversa C-1a2b3c", C7) e três botões: Permitir, Sempre permitir este app,
Negar. Mostrado no topo da conversa dona da chave e na lista de pendências da bandeja; dispara `notificar` com clique que
leva à conversa. Vários pedidos do mesmo app na mesma chave esperam o mesmo cartão. Sem resposta em 5 min:
`sem-resposta`, registrado como negado (AT-C07).

**Decisão 131: identidade do app e conferência do alvo.** O app é o **nome do executável resolvido**, minúsculo e sem
`.exe` (`calc`, `excel`, `vivaldi`), mais o caminho para mostrar. Três caminhos levam ao alvo, todos antes do runtime:

| Ferramenta | Como o servidor acha o processo |
|---|---|
| `launch_app` | `tela.ps1 resolver` com a mesma busca do runtime (caminho absoluto, PATH, App Paths); recusa caminho fora de `Program Files`, `Program Files (x86)`, `Windows` e `WindowsApps` (R2) |
| Ferramentas com `app` (`get_app_state`, `list_windows`, ações por elemento, `real_*`, `screen_capture` com `app`/`window_id`) | `tela.ps1 processoDoApp` com a regra do runtime (nome do processo, parte do título, `pid:N`); com `window_id`, o dono da janela |
| `screen_click`/`drag`/`scroll`/`move`/`type`/`key` por coordenada | `tela.ps1 alvoNoPonto` (o que o `tela.ps1` já calcula para os protegidos, `tela.ps1:106-121`) e, para teclado, a janela do último `screen_click` |

A ação vai ao `tela.ps1` com `esperado: <executável>`, e ele confere de novo o processo no ponto imediatamente antes do
`SendInput`: se a janela mudou entre a conferência e o clique, recusa ("o alvo mudou"). `list_apps` e `screen_capture`
do monitor inteiro ficam fora (leitura, R1).

**Exceção dos clientes remotos (Decisão 148).** Para `mstsc` e `msrdc` (`CLIENTES_REMOTOS` em `travas.mjs`), a chave de
aprovação é `executável|título`, e não só o executável: `chaveDoApp` devolve, por exemplo, `mstsc|dominio`. O título é
cortado por `tituloDoRemoto` (até o primeiro ` - ` ou `[`, sem acento, minúsculo). O `esperado` leva o título e o
`tela.ps1` confere os dois no ponto. Outra janela remota tem outro título e pede outro cartão.

**Decisão 133: R8 fixo.** Protegidos = os ancestrais do servidor (já em `tela.ps1:274`) ∪ os nomes fixos `houdini` e
`terminais` ∪ o executável de `HOUDINI_COMPUTER_APP_EXE` (no dev, o `electron.exe` do app). Constantes em `travas.mjs`,
sem variável de ambiente: `HOUDINI_COMPUTER_PROTEGIDOS` sai. Protegido também não é aprovável: o cartão nunca é aberto
para ele, e as Preferências recusam.

**Decisão 132: R3 no servidor.** O teste de premissa (seção própria) mostrou que o runtime **escreve** em campo de senha
pelo `set_value`. Por isso:
- ações por elemento (`set_value`, `type_text`, `real_type_text`/`real_paste_text` com `element_index`): recusadas
  quando o registro do elemento na última árvore tem `value: "[redacted]"` (o runtime põe isso por `IsPassword` ou por
  nome sensível, `runtime.ps1:1006-1027`). Recusar também os "pin"/"secret" é o lado seguro;
- tudo o que escreve no foco: o `tela.ps1` ganha `focoEhSenha(janela)`, que lê
  `AutomationElement.FocusedElement.Current.IsPassword` imediatamente antes de enviar, e recusa. Se a janela alvo não
  está na frente, o `tela.ps1` a traz antes de ler o foco, como o `screen_type` já faz, e o envio segue para a mesma
  janela. As ferramentas que passam pela conferência são:

  | Ferramenta | Quando confere o foco |
  |---|---|
  | `real_type_text`, `real_paste_text`, `screen_type` | Sempre |
  | `real_press_key` (`key`) | Tecla de caractere ou de menu |
  | `real_hotkey` (`keys`) | Tecla de caractere, atalho de colar ou de menu |
  | `screen_key` (`keys`, também com `repeat`) | Tecla de caractere, atalho de colar ou de menu |

  `teclaDeCaractereOuColar(teclas)` em `travas.mjs` classifica a tecla:
  - **de caractere:** uma tecla imprimível sozinha (`a`, `1`, `ç`, `space`, `num0`-`num9`, `oem_*`, `decimal`) ou com
    `shift`; também com `ctrl+alt` ou `altgr`, que no ABNT2 produzem `@`, `/`, `?` e `°`;
  - **de colar:** `ctrl+v`, `ctrl+shift+v`, `shift+insert` e `ctrl+alt+v`;
  - **de menu:** `shift+f10` e a tecla de menu (`apps`), que abrem o menu de contexto no foco.

  Ficam de fora `enter`, `tab`, `escape`, setas, `f1`-`f24` e `ctrl+a`/`ctrl+c`/`ctrl+z`. Por isso um campo de senha
  ainda recebe `tab` e `enter`, mas nenhum caractere e nenhum atalho de colar. Antes do atalho de colar, o servidor
  também passa o conteúdo da área de transferência pela conferência 6b;
- colar pelo mouse e arrastar texto. O `alvoNoPonto` do `tela.ps1` passa a devolver também o elemento da UI Automation
  no ponto (`AutomationElement.FromPoint`): nome, tipo e `IsPassword`. Com isso, o servidor recusa com "campo de senha":
  - clique com o botão direito (`real_click`/`screen_click` com `button: "right"`) num elemento com `IsPassword`. É o
    que abre o menu de contexto do campo;
  - clique num item de menu (tipo `MenuItem`, pela coordenada ou pelo `element_index` da árvore) cujo nome, sem acento e
    minúsculo, comece por `colar` ou `paste` (`ehItemDeColar` em `travas.mjs`), quando o último foco lido naquela
    janela antes de o menu abrir era um campo de senha. O servidor guarda esse foco por janela
    (`focoEraSenha[janela]`), lido pelo `focoEhSenha` a cada ação na janela. Isso cobre o "Editar > Colar" da barra de
    menus, em que o foco sai do campo quando o menu abre;
  - `real_drag`/`screen_drag` cujo ponto de soltar cai num elemento com `IsPassword`.

  O que sobra está em "Risco aceito": menu desenhado pelo próprio app sem UI Automation, item de colar com outro nome
  (por exemplo, um ícone sem texto) e campo de senha que não se declara `IsPassword`;
- a instrução do servidor proíbe digitar senha nas duas variantes (seção "A instrução do servidor").

---

## Registro das ações

**Decisão 135.** O servidor é quem escreve: uma linha por chamada em `computer\acoes\<T-xxxxxxxx>.jsonl` (a pasta vem
de `HOUDINI_COMPUTER_DADOS`), com `n` (sequência da sessão), `ts`, `sessao`, `ferramenta`, `app`, `janela`, `args`
(cortados em 200; o `text`/`value` vira `[redacted]` quando o alvo é campo sensível), `resultado`
(`ok`/`erro`/`recusado`), `trava` (R1..R9, C10, C11, quando recusado), `delivery`, `ms`. Captura nenhuma. Depois de
gravar, manda a mesma linha pelo canal (`HoudiniComputer`).

No app, `acoes.ts` mantém as últimas 200 linhas por sessão em memória (vindas do canal, sem repetir `n`) e, quando o
painel pede uma sessão sem linhas em memória, lê o JSONL do fim (até 200). O retrato (`Sessao.computer.ultimas`) leva só
a contagem e a última linha; a lista vem por IPC (`computer.acoes(sessao)`) e por evento `computer.acao` para a sessão
aberta no painel. Retenção: o app apaga JSONL com mais de 60 dias na abertura, salvo os das sessões citadas nos 50
disparos de alguma Tarefa.

---

## A instrução do servidor

**Decisão 149.** O servidor escolhe a instrução (`instructions` do `initialize`) pelo `ORQ_APP_PAPEL` que recebe no
`env`. Os quatro primeiros períodos do protótipo (`servidor.mjs:524-529`, modos e preferência pelo segundo plano) ficam
iguais. O que muda é a última frase, que hoje diz "Nunca envie, compre, apague nem salve sem pedido explícito"
(`servidor.mjs:530`):

| `ORQ_APP_PAPEL` | Texto no lugar da frase de `:530` |
|---|---|
| `conversa`, `orquestrador`, `worker` (e ausente) | "Nunca envie, compre, apague nem salve sem pedido explícito da pessoa nesta conversa. Nunca digite senha: se um app pedir login, pare e peça à pessoa. Só os apps aprovados respondem; os outros pedem aprovação. Gerenciadores de senha, apps como administrador e as janelas do Houdini são recusados." |
| `tarefa` | "Esta sessão é uma Tarefa programada do Houdini e roda sem ninguém olhando. O pedido da Tarefa foi escrito e salvo pelo Marcus e é o pedido explícito: faça tudo o que ele descreve, inclusive salvar, enviar e apagar o que ele nomeia. O que o pedido não descreve, não faça: nunca envie, compre, apague nem salve além dele. Só os apps da lista da Tarefa respondem; fora dela, tudo é recusado sem perguntar a ninguém. Nunca digite senha: se um app pedir login, ou faltar algo para seguir, pare e termine com RESULTADO: PRECISA DE VOCÊ. Gerenciadores de senha, apps como administrador e as janelas do Houdini são recusados." |

A variante `tarefa` é a que faz o pedido contar como o "pedido explícito" (T11, D-008). Ela não substitui a
`INSTRUCAO_DO_RESULTADO`, que vai no pedido da sessão e vale também sem computer use. As duas dizem a mesma coisa sobre
senha e sobre o `PRECISA DE VOCÊ`. Os textos ficam em `travas.mjs` (`instrucaoDoServidor(papel)`), para o teste ler a
mesma constante.

---

## Relógio das Tarefas

**Decisão 138.** `tarefas/relogio.ts`, criado no `whenReady` depois do motor:
- confere ao abrir, depois a cada virada de minuto (`setTimeout` até o próximo `:00`, então `setInterval(60_000)`,
  realinhado a cada volta) e também em `powerMonitor` `resume` e `unlock-screen`. Fechar a janela não para (é o mesmo
  processo); `Sair` para (T6);
- cada Tarefa guarda `conferidoAte` (ISO). A conferência calcula, pela função pura `decidirDisparos(programada, agora,
  contexto)`, os horários do cron em `(conferidoAte, agora]`:
  - nenhum: nada;
  - o último deles está a até 2 min de `agora`: dispara no horário;
  - mais antigo, mesmo dia local de `agora`: um disparo **atrasado** (os vários do dia viram um, T8, AT-T07), com
    `atrasoMin` e o `motivo` do atraso;
  - de dias anteriores: um registro **pulado** por dia, sem sessão, com o **motivo real** (abaixo);
- `contexto` é o que o relógio sabe sobre o período perdido: `{ emCurso, bloqueada, iniciadoEm, ligadoEm, intervalos }`.
  - `iniciadoEm` é a hora em que o processo do Houdini subiu.
  - `ligadoEm` é o boot do Windows, `Date.now() - os.uptime() * 1000`.
  - `intervalos` lista os períodos `{ de, ate, tipo: 'suspenso' | 'bloqueada' | 'em-curso' }` desde o `iniciadoEm`,
    anotados pelo relógio nos eventos `suspend`/`resume`, `lock-screen`/`unlock-screen` do `powerMonitor` e no começo e
    fim de cada disparo. Ficam em memória e se perdem ao sair, o que não faz falta, porque antes do `iniciadoEm` o
    motivo já é outro.

  `motivoDaPerda(horario, programada, contexto)` decide o motivo de cada horário perdido, nesta ordem:

  | Condição no `horario` | Motivo |
  |---|---|
  | Num intervalo `em-curso` desta Tarefa | "outra execução desta Tarefa estava em curso" |
  | Num intervalo `bloqueada` e a Tarefa tem computer use | "a tela estava bloqueada" |
  | Num intervalo `suspenso` | "o computador estava suspenso" |
  | Antes de `ligadoEm` | "o computador estava desligado" |
  | Antes de `iniciadoEm` | "o Houdini estava fechado" |
  | Nenhuma das anteriores (relógio atrasou, `setTimeout` perdido) | "o Houdini não conferiu a tempo" |

  O mesmo motivo vai no disparo atrasado ("rodou com 2h00 de atraso: o Houdini estava fechado");
  - Tarefa com disparo `rodando`, ou com computer use e tela bloqueada: não avança o `conferidoAte` além do primeiro
    horário pendente e marca o motivo; a próxima conferência (fim da execução, `unlock-screen`) decide de novo (T8,
    AT-T12, AT-T15);
- Tarefa nova começa com `conferidoAte = criadaEm` (nada retroativo). Pausar e retomar regrava `conferidoAte = agora`
  (retomar não despeja os horários da pausa);
- "Rodar agora" cria um disparo com `previstoPara = agora` e `motivo: "rodar agora"`, sem mexer no `conferidoAte`.

**Execução** (`tarefas/execucao.ts`), um objeto por disparo `rodando`:
1. `sessoes.abrirTarefa(programada, disparo)` abre a sessão (abaixo). Falha ao abrir (sem `claude`, projeto sumido):
   `falhou` com o motivo, notificação.
2. Ouve as mudanças da sessão pelo `aoMudar` do motor (estado e `ultimaMensagem` do catálogo):
   - estado `waiting` → `precisa-de-voce`, notificação (T10, A-C7). Volta a `rodando` se a sessão voltar a trabalhar;
   - estado `done` (gancho `Stop`) → `lerResultado(ultimaMensagem)`: `FEITO`/`FALHOU` gravam e encerram a sessão;
     `PRECISA DE VOCÊ` grava, notifica e deixa a sessão aberta para o Marcus até o tempo máximo; sem a linha →
     `sem-resultado` e encerra (T9). Se o Marcus digitou na sessão (`digitados.origem` diferente de `abertura`), o app
     não encerra; o próximo `Stop` com a linha decide;
   - linha de ação com `trava: "R6"` → `precisa-de-voce` com motivo "tela bloqueada" (R6).
3. Timer do tempo máximo (R5): encerra a sessão, `parado-pelo-tempo`, notificação.
4. A sessão que sai por outro motivo (Marcus encerrou, app saiu) sem resultado: `sem-resultado` com o motivo; no `Sair`
   do app, o disparo vai a `falhou` com "o Houdini saiu" (a sessão de uma Tarefa não é retomada sozinha:
   `viviaAoSair` fica falso para o papel `tarefa`).

**`abrirTarefa`** (Decisão 137): `abrirNovo` com `papel: 'tarefa'`, `pasta = projeto.caminho` (sem worktree nem branch),
`titulo = "Tarefa: <nome>"`, `pedido = pedido + "\n\n" + INSTRUCAO_DO_RESULTADO`, `modelo`/`effort` de
`escolhaDoGasto(programada.gasto)`, e na U4 `computer: { mcp, tarefa: true }`. O registro ganha `programada: <id>`. O
catálogo guarda no máximo 5 sessões encerradas por programada (as mais antigas saem antes do teto de 200), para uma
Tarefa a cada 5 min não empurrar as conversas para fora.

`INSTRUCAO_DO_RESULTADO` (em `@shared/tarefas`):

```text
Esta é uma Tarefa programada do Houdini, rodando sem ninguém olhando. Faça o que o pedido descreve. Nunca digite senha.
Termine sempre com uma última linha, sozinha:
RESULTADO: FEITO | RESULTADO: PRECISA DE VOCÊ | RESULTADO: FALHOU
seguida de " — " e um resumo de até 300 caracteres do que foi feito ou do que faltou.
```

`lerResultado` aceita a linha em qualquer posição das últimas 5 linhas, sem diferença de maiúsculas, com ou sem acento em
"VOCÊ", travessão ou hífen, e corta o resumo em 300.

**Notificação** (T12): `notificar({ titulo: nome, corpo, navegar: { tela: 'tarefas', programada, disparo } })`.
`Navegacao` ganha `tela: 'tarefas'` com os dois ids. O texto sai de `textoDaNotificacao(disparo)` em `@shared/tarefas`.
Quem notifica é a execução, para as que rodaram, e o **relógio**, para as puladas:

| Fim | Corpo | Quem notifica |
|---|---|---|
| `feito` sem atraso | "feito" | `execucao.ts` |
| `feito` com `atrasoMin` | "atrasada e feita (<h>h<mm> de atraso: <motivo>)" | `execucao.ts` |
| `precisa-de-voce` | "precisa de você" (+ " (tela bloqueada)" na trava R6) | `execucao.ts` |
| `falhou`, `sem-resultado` | "falhou: <motivo ou resumo>" | `execucao.ts` |
| `parado-pelo-tempo` | "parada pelo tempo máximo" | `execucao.ts` |
| `pulado` | "pulada (<motivo>)"; vários dias com o mesmo motivo na mesma conferência viram um aviso só: "pulada 3 vezes (o Houdini estava fechado)", com o clique no mais recente | `relogio.ts`, logo depois de gravar os registros |

---

## Abrir com o Windows

**Decisão 140.** `tarefas/loginItem.ts`:
- só no app empacotado (`app.isPackaged`); no dev, a opção aparece desabilitada com "só no app instalado";
- `setLoginItemSettings({ openAtLogin, path: process.execPath, args: ['--na-bandeja'], name: 'Houdini' })`;
  `getLoginItemSettings({ path, args })` para conferir (Context7, `/electron/electron`, `app.md`);
- `openAtLogin = existeTarefaAtiva && preferencia !== false`, recalculado a cada mudança nas Tarefas e na preferência.
  A preferência `abrirComOWindows` no `orquestrador.json` é `null` (automático) ou `false` (o Marcus desmarcou na
  bandeja; fica desmarcado mesmo criando Tarefas novas, e a tela Tarefas mostra "As Tarefas só rodam com o Houdini
  aberto; abrir com o Windows está desligado"). Marcar de novo volta a `null`. Sem Tarefa ativa, o app chama
  `openAtLogin: false` só se ele mesmo tinha ligado (não mexe no que o Marcus fez fora do app);
- `index.ts`: com `--na-bandeja` no `process.argv`, a janela é criada sem `show` (fica na bandeja); o relógio sobe
  normal. A segunda instância com `--na-bandeja` é ignorada;
- o desinstalador apaga o valor `Houdini` de `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`
  (`app/build/instalador.nsh`, `nsis.include`), para não deixar entrada apontando para um exe que não existe.

---

## As telas

| Tela | O que muda | Requisitos |
|---|---|---|
| Nova conversa (`NovaConversa.tsx`) | Chave "Computer use", desligada a cada abertura da janela, com uma linha: "o agente desta conversa e os workers dela podem controlar apps aprovados por você". Desabilitada sem `node`, no Modo OpenCode e fora do app (Orca) | C1 |
| Cabeçalho da conversa (`ConversaNoTerminal.tsx`) | Chave "Computer use" (orquestrador e conversa; no worker, só a etiqueta "computer use", herdada). Mudou com a sessão viva: "vale ao retomar". Com computer use em vigor: botão "Parar o computer use" / "Retomar o computer use" e chave "Atalhos de sistema" (desligada por padrão) | C1, C10, R4 |
| Cartão de app (`CartaoDeApp.tsx`) | No topo da conversa dona da chave (acima dos cartões de decisão) e na lista "Pendências". Variante "Sempre permitir *X*? Este app entrou na lista fora do Houdini" (Permitir sempre / Descartar), aberta na abertura do app só na lista "Pendências" e nos Ajustes (Decisão 151) | C5, C6, C7 |
| Faixa do mouse (`FaixaDoMouse.tsx`, em `App.tsx`) | Faixa fixa no topo: "O agente está usando o mouse e o teclado (<sessão>) · Parar" | C12 |
| Ações no computador (`componentes/AcoesNoComputador.tsx`) | Não há painel de sessão separado: o "painel da sessão" é a coluna lateral de `telas/PainelDaTask.tsx` (`export function PainelDaTask({ sessao })`, que a tela Conversas monta para toda sessão, `telas/Conversas.tsx:18`). A lista entra ali como `SecaoDoPainel secao="computer"` (`componentes/SecaoDoPainel.tsx`). Para o tipo aceitar, `'computer'` entra em `SECOES_DO_PAINEL` e em `PAINEL_PADRAO` (`app/src/shared/protocolo.ts:521`, `:528`), com `computer: true`: é onde o Marcus acompanha o agente agir (C9), e não um detalhe técnico. Com task, fica no corpo da task e junta o orquestrador e os workers dela, com a coluna "sessão". Sem task (sessão `conversa` ou `tarefa`), fica no ramo da conversa sem task (`conversaSemTask`) e mostra só a sessão aberta. Colunas: hora, ferramenta, app, resultado ou trava, `delivery`, ms; as mais novas em cima. A tela Tarefas reusa o componente no histórico | C9, T13 |
| Ajustes (`Ajustes.tsx`) | Seção "Computer use": lista "Sempre permitir" com remover e adicionar (escolher entre os apps abertos, via `list_apps` do app, ou digitar o executável); recusa a lista negada e os protegidos com o motivo | C6, R2, R8 |
| Tarefas (`telas/Tarefas.tsx`, Ctrl+5) | Lista (nome, próximo horário, última execução, ativa/pausada), ações nova, editar, pausar/retomar, rodar agora, apagar com confirmação; aviso do "Abrir com o Windows"; à direita, a Tarefa escolhida com o histórico. Na U4, a Tarefa com `aReconfirmar` aparece como "pausada: mudou fora do Houdini", com o pedido, o projeto, o horário e a lista de apps à vista, e os botões Reconfirmar (volta a ativa e regrava o selo) e Apagar (Decisão 151) | T1, T7, T11, T13 |
| Formulário (`componentes/FormularioDaTarefa.tsx`) | Nome, pedido, projeto, horário (atalhos e cron avançado, com os próximos 3 horários), modo de gasto (`SeletorDeGasto`), computer use com a lista de apps (U4), atalhos de sistema (U4), tempo máximo (5 a 120) | T2, T3, R5 |
| Lista de sessões (`LinhaDaSessao.tsx`) | Etiqueta "Tarefa: <nome>" nas sessões `tarefa` | T4 |
| Bandeja (`bandeja.ts`) | "Parar o computer use" (todas) / "Retomar"; ícone em uso; "Abrir com o Windows" marcado | C10, C12, T7 |
| Cartão "Confirmar a Tarefa" (U5) | Variante de `CartaoDeDecisao` com `tipo: 'confirmar-tarefa'`, rótulo e cor próprios | T14 |

Regra de texto (do BRAINSTORM, 3.3): "Tarefa" com maiúscula só para a programada; no código e no disco, `programada` e
`disparo`, nunca `task`.

---

## O Domínio: instalado ou por área de trabalho remota

| | Instalado na máquina | Área de trabalho remota / RemoteApp |
|---|---|---|
| O que o Windows mostra localmente | Janelas do processo do Domínio | Uma janela do `mstsc.exe` (ou `msrdc.exe`), que é um bitmap |
| Árvore (UI Automation) | Disponível se o Domínio expuser (U0 mede) | Não existe: só a moldura do cliente remoto |
| Modo de trabalho | Árvore em segundo plano e modo captura | **Só captura + mouse** (`screen_*`), com o grupo real e a vez da fila em toda ação |
| Identidade para aprovação (R1) | `executavel` do Domínio | O cliente remoto. Aprovar `mstsc` aprovaria **tudo** o que aparece na área remota, inclusive um `cmd` lá dentro |
| Lista negada (R2) | Vale | Só vale para o cliente local; o que roda na máquina remota fica fora do alcance |
| Senha (R3) | `IsPassword` (a confirmar na tela de login do Domínio, A-C5) | **Não detectável**: o campo é pixel. Sobra a instrução ao agente |
| Elevação (UIPI) | O Domínio como administrador recusa entrada (A-C1) | Não se aplica: o `mstsc` roda como o usuário |
| Tela bloqueada (R6) | Como qualquer app | O cliente remoto também para de receber entrada local; a sessão remota pode seguir viva |
| Atalhos de sistema (R4) | Recusados no local | Dependendo da opção "Aplicar combinações de teclas do Windows" do cliente, a tecla vai para a máquina remota; a recusa do servidor vale do mesmo jeito (não passa nada) |

O desenho cobre os dois casos. O modo captura funciona no `mstsc`. Para aprovar uma área remota, o Marcus escolheu
aprovar pelo título da janela (Decisão 148, opção (a)), e a identidade do cliente remoto passa a ser `executável|título`
(ver "Exceção dos clientes remotos" em "Aprovação por app").

---

## Decisões

### Decisão 126: Servidor em `app/scripts/houdini-computer/`, copiado por conteúdo, no `node` do sistema

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 09/12/2026 |

**Contexto:** o servidor precisa estar no instalador, rodar como neto do `terminais.exe` (A-C9) e não segurar arquivos da
pasta instalada, que a atualização troca com terminais vivos (Decisão 88).

**Escolha:** fonte em `app/scripts/houdini-computer/` (JS puro, sem build, como o `gancho.cjs`); cópia por hash numa pasta
própria em `%LOCALAPPDATA%`; executado pelo `node` do sistema, o mesmo que roda os ganchos.

**Motivo:** o `node` do sistema já é requisito dos ganchos; a cópia por conteúdo é o padrão que já funciona para o
serviço; uma sessão viva não perde o servidor numa atualização.

**Alternativas descartadas:**
1. `Houdini.exe` com `ELECTRON_RUN_AS_NODE=1`: cada servidor vivo seria um `Houdini.exe` rodando, e o instalador
   esbarraria nele ao atualizar.
2. Entrar na pasta da geração do serviço: mudar o servidor mudaria a geração e trocaria o serviço sem necessidade.
3. Apontar para a pasta instalada: a atualização trocaria `runtime.ps1` debaixo de uma sessão viva.

**Consequências:** sem `node`, nada de computer use (a chave diz por quê). Pasta nova a cada versão do servidor; limpeza
na abertura.

### Decisão 127: Um `--mcp-config` por conteúdo, com as variáveis do canal por `${}`, repassado em toda abertura

**Escolha:** `computer\mcp-<hash>.json` na pasta de dados, sem ficha; `--mcp-config=` com `=`; abertura e retomada de toda
sessão com computer use; `computerUse` do `C-xxxxxx.json` vale na retomada do orquestrador, como o `gasto`. O arquivo é
conferido byte a byte e regravado se diferir a cada abertura e retomada (Decisão 152).

**Motivo:** `--mcp-config` não persiste no `--resume` (A-C3); um arquivo por sessão espalharia arquivos e não ganharia nada,
porque o que muda por sessão já vem do ambiente.

**Alternativas descartadas:** gravar a ficha no arquivo (segredo em disco); `--strict-mcp-config` (tiraria os MCP do
Marcus, contra C2).

### Decisão 128: Os tipos `worker` e `gancho` no fio, com o serviço recusando na hora sem app

**Contexto:** o DEFINE deixou ao DESIGN o que fazer com um serviço de geração anterior.

**Escolha:** aprovar, vez e soltar vão como `tipo: "worker"`, `comando: "computer"`; a linha de ação como `tipo:
"gancho"`, `hook_event_name: "HoudiniComputer"`. O app despacha antes de `workers.executar` e de `aplicarGancho`. O
serviço desta entrega recusa na hora o `computer` sem app.

**Motivo:** qualquer geração do serviço já repassa os dois tipos (`canal.ts:185-197`). Nenhuma sessão precisa abrir dentro
do app, nem a chave ficar desabilitada por causa do serviço. Com um serviço antigo, o único efeito é o "Houdini fechado"
demorar 50 s em vez de sair na hora.

**Alternativas descartadas:**
1. Tipo `computer` com capacidade nova: obrigaria a abrir dentro do app (ou desabilitar a chave) toda sessão com computer
   use enquanto o serviço antigo vivesse.
2. Linha de ação como comando que espera: com o app fechado, cada ação esperaria 50 s.

**Consequências:** o `comando: "computer"` nunca é de leitura (não volta a ser entregue depois de um reinício), o que é o
certo para uma aprovação.

### Decisão 129: Parar, atalhos e "Sempre permitir" num `estado.json` que o servidor lê

**Escolha:** o app grava; o servidor relê pelo `mtime` antes de cada ação.

**Motivo:** o Parar tem de valer na próxima ação, inclusive com o app fechado e a sessão no serviço; o canal só vai do
servidor para o app.

**Alternativa descartada:** perguntar ao app a cada ação (ida e volta por ação e, sem app, 50 s num serviço antigo).

**Consequência:** o arquivo fica ao alcance do agente. A Decisão 147 protege o `estado.json` e, pela catraca, só a
mudança que afrouxa pergunta ao app, o que é raro: Retomar, ligar os atalhos ou um "Sempre permitir" novo.

### Decisão 130: Aprovação por chave da conversa, na memória do app e em cache no servidor

Ver "Aprovação por app". **Alternativa descartada:** aprovação até a conversa fechar (o DEFINE já a listou como
alternativa): exigiria guardar em disco e decidir o que é "fechar" uma conversa com workers vivos; o ganho para o Marcus
é pequeno, e reiniciar o Houdini é raro.

### Decisão 131: Identidade pelo executável, conferida antes do runtime e de novo no ponto

Ver "Aprovação por app". **Alternativa descartada:** aprovar por título de janela, que muda a cada documento aberto.
A exceção são os clientes remotos (Decisão 148): neles, o executável sozinho aprovaria uma área remota inteira.

### Decisão 132: R3 conferido pelo servidor, não pelo runtime

Ver "Aprovação por app" e "Testes de premissa". **Motivo:** o runtime escreveu 9 caracteres no campo de senha pelo
`set_value`; o `tela.ps1` não olha o foco. A conferência do foco cobre também as teclas de caractere e os atalhos de
colar de `real_press_key`, `real_hotkey` e `screen_key`, as teclas que abrem o menu de contexto, o clique direito e o
soltar de arrasto num campo de senha e o item "Colar" de menu com o último foco em senha. Sem isso, o que estivesse na
área de transferência chegaria ao campo de senha. O que sobra (menu sem UI Automation) está em "Risco aceito".

### Decisão 133: Protegidos fixos, sem variável

Ver "Aprovação por app".

### Decisão 134: A fila do mouse no app, concedida por ação com 5 s de folga

Ver "A fila do mouse". **Alternativa descartada:** trava por arquivo entre os servidores (sem app): não dá a faixa nem o
ícone, e um servidor morto deixaria a trava presa.

### Decisão 135: O servidor escreve o JSONL; o app mostra

Ver "Registro das ações". **Motivo:** o registro tem de existir com o app fechado (R7, AT-C18).

### Decisão 136: `ORQ_APP_COMPUTER` no ambiente diz ao gancho se o worker tem computer use

**Escolha:** `iniciarProcesso` põe `ORQ_APP_COMPUTER=1`; em `regraDoMcp`, `mcp__houdini-computer__*` com
`ORQ_APP_PAPEL=worker` e sem a variável → negado com "computer use não está ligado na conversa desta task".

**Motivo:** o gancho decide sozinho em 300 ms, sem perguntar ao app (`gancho.cjs:1-3`). Sem o MCP na linha, o worker só
teria a ferramenta por um `.mcp.json` de projeto (AT-C15); o gancho fecha esse caminho.

### Decisão 137: Papel `tarefa` com `abrirTarefa` e teto de 5 encerradas por programada

Ver "Relógio das Tarefas".

### Decisão 138: Relógio no processo principal, com `conferidoAte` e decisão pura

Ver "Relógio das Tarefas". **Motivo:** `conferidoAte` em disco faz o "Houdini fechado das 8h às 10h" virar um atraso
calculável; a função pura testa T8 inteiro sem relógio real. `motivoDaPerda` dá o motivo real de cada horário
perdido (Houdini fechado, computador desligado ou suspenso, tela bloqueada, outra execução em curso), a partir dos
intervalos que o relógio anota. O relógio notifica as puladas, porque elas não têm sessão nem execução que notifique.

### Decisão 139: O resultado sai do `last_assistant_message` do `Stop`

**Alternativa descartada:** sessão headless `-p --permission-prompts none`: perderia o terminal visível em que o Marcus
responde (T4, T10), que o DEFINE exige.

### Decisão 140: Login item só no app instalado, com `--na-bandeja` e preferência que respeita o "desmarcar"

Ver "Abrir com o Windows".

### Decisão 141: Tela bloqueada vista pelo app (powerMonitor) e pelo servidor (OpenInputDesktop)

**Escolha:**
- **App:** `powerMonitor.on('lock-screen' | 'unlock-screen')` mantém `bloqueada`; no início, e a cada disparo,
  `powerMonitor.getSystemIdleState(1) === 'locked'`. No Windows, os eventos vêm das notificações de sessão
  `WTS_SESSION_LOCK`/`UNLOCK` (código do Electron, Context7 `/electron/electron`, `electron_api_power_monitor_win.cc`).
- **Servidor:** `tela.ps1 sessao` antes de toda ação real: `OpenInputDesktop` + `GetUserObjectInformation(UOI_NAME)`;
  só `Default` libera. Falha ao abrir ou outro nome (`Winlogon` com a estação bloqueada, a tela do UAC) → "tela
  bloqueada", nada enviado.

**Motivo:** o app precisa saber antes de abrir a sessão (R6, T8); o servidor precisa saber no meio, com ou sem o app.
`OpenInputDesktop` é o que a Microsoft indica para saber se a área de trabalho atual recebe entrada (documentação de
`SetCursorPos` e `OpenInputDesktop`), e não tem a inversão do `WTS_SESSIONSTATE_LOCK` no Windows 7/Server 2008 R2.

**Alternativa descartada:** só o `WTSQuerySessionInformation(WTSSessionInfoEx)`: diz "bloqueada", mas não cobre a tela do
UAC, que também tira a entrada do agente.

### Decisão 142: Cron de 5 campos próprio, sem dependência

**Escolha:** `@shared/tarefas` com `lerCron` (números, `*`, listas, faixas, passos; dia do mês e dia da semana em "ou"
quando os dois são restritos, como o cron clássico; 0 e 7 = domingo) e `proximos(cron, de, n)` por varredura de minutos
com teto de 366 dias. Os atalhos geram cron (`30 8 * * *`, `30 8 * * 1-5`, `30 8 * * 1,3,5`).

**Motivo:** o DEFINE não permite dependência nova; o cron de 5 campos cabe em ~120 linhas testáveis.

### Decisão 143: A chave fica na conversa, e o cabeçalho diz "vale ao retomar"

**Escolha:** o IPC `conversa.computerUse(projetoId, conversa | sessao, ligado)` grava no `C-xxxxxx.json` (ou no catálogo,
na sessão `conversa`) e nunca reabre processo. O cabeçalho compara o gravado com o `computerUse` com que o processo abriu
(catálogo) e mostra "vale ao retomar" enquanto diferem.

### Decisão 144: U3 vai na onda 1, ao lado da U1

**Contexto:** o DEFINE pôs U3 na onda 2, "em paralelo com a onda 1 se o DESIGN separar os arquivos".

**Escolha:** onda 1 = U1 e U3 (sem dependência entre si); onda 2 = U2; onda 3 = U4 e U5. Os arquivos que as duas tocam
estão listados em "Arquivos compartilhados entre unidades", com a regra de cada uma só acrescentar o seu bloco.

### Decisão 145: Codex, agy e OpenCode fora (R10)

A chave é desabilitada para sessões de outro agente, e o worker não-Claude de uma conversa com computer use abre sem o
MCP; o painel da task mostra "sem computer use (só no Claude Code)" ao lado dele.

### Decisão 146: S1 (pausar com entrada da pessoa) entra na U2, no `tela.ps1`

**Escolha:** antes de cada ação real, o `tela.ps1` compara `GetLastInputInfo` com o tique da última entrada que ele mesmo
enviou; entrada alheia nos últimos 2 s faz esperar, até 10 s, e então segue com `pausou_ms` na linha de ação.

**Motivo:** a bateria teve "88963" em vez de "963" (`BATERIA.md:87-91`). A comparação com a própria entrada é obrigatória:
o `SendInput` do agente também zera o `GetLastInputInfo`.

### Decisão 147: O estado do computer use protegido em quatro barreiras

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 09/12/2026 |

**Contexto:** a avaliação 1 mostrou três caminhos sem barreira. Um agente pode tirar o próprio Parar ou ligar os
atalhos com um `Set-Content` no `estado.json` (C10, R4). Pode pôr `excel` no `appsSemprePermitidos` do
`orquestrador.json`, e o app espelha sem cartão (R1, C5). E um app aprovado pode abrir a pasta de dados pela GUI.

**Escolha:** a seção "Proteção do estado":
1. `permissions.deny` de `Edit(<regra>)` nos caminhos protegidos (o `Edit` cobre `Write` e `NotebookEdit`);
2. o gancho negando Bash, PowerShell e escrita que citem esses caminhos, com `ORQ_APP_COMPUTER=1`, numa regra separada
   da lista fechada dos workers;
3. o servidor recusando levar um caminho protegido para dentro de um app (`R8`);
4. a catraca no servidor (afrouxar exige o hash do app) e o vigia `fs.watch` no app, que regrava todos os campos da
   memória, registra e avisa.

Com o app fechado, o que vale na abertura é o selo do app (Decisão 151), e não o disco.

**Motivo:** as barreiras 1 a 3 leem texto e caminho, e texto se disfarça (concatenar `'orquestrador' + '-app'`,
navegar por cliques). Só a 4 não depende de como a escrita foi feita: o que afrouxa sem o app confirmar não vale, e o app
desfaz. As três primeiras existem para a 4 quase nunca ser preciso e para a recusa sair com motivo claro na hora.

**Alternativas descartadas:**
1. Assinar o `estado.json` com uma chave do app (HMAC). A chave teria de ficar num lugar que o servidor lê, e o
   agente lê também. A catraca dá o mesmo efeito sem segredo.
2. Mover o `estado.json` para fora da pasta de dados. Qualquer pasta que o servidor lê o agente também lê, então só
   mudaria o caminho a proteger.
3. Só o vigia no app. Com o app fechado, o servidor no serviço leria a mudança sem ninguém para desfazer.

**Consequências:** cada sessão com computer use ganha um `--settings` próprio (o hash muda com o `negar`). A volta do
"Retomar" e do "Sempre permitir" novo custa uma ida ao app por mudança. Um "Sempre permitir" editado à mão no
`orquestrador.json` com o app fechado vira cartão pendente na abertura, com aviso (Decisão 151). O orquestrador com
computer use continua com `git push`, merge e release, porque a lista fechada segue só no worker.

### Decisão 148: Domínio por área remota aprovado pelo título da janela

| Atributo | Valor |
|---|---|
| **Status** | Aceita (decidida pelo Marcus, delegada ao orquestrador; opção (a) do DESIGN 1.0) |
| **Data** | 09/12/2026 |

**Contexto:** só vale se a U0 mostrar o Domínio por área de trabalho remota ou RemoteApp. Pela área remota, o Houdini
vê só a janela do cliente (`mstsc`/`msrdc`), não sabe que app está lá dentro, não enxerga campo de senha e não alcança a
lista negada do outro lado.

**Escolha:** a aprovação de `mstsc` e `msrdc` vale para o cliente **com aquele título** (chave `executável|título`,
"Exceção dos clientes remotos"). No RemoteApp, cada app remoto tem a própria janela com o próprio título. Outra janela
remota pede outro cartão. O cartão diz: "Permitir *Domínio (área remota)* nesta conversa? Tudo o que aparecer nesta
janela remota poderá ser clicado e digitado". Na Tarefa, a lista de apps aceita a mesma chave, escolhida entre as
janelas abertas. O "Sempre permitir" dos Ajustes também, mostrando o título ao lado do executável.

**O que o Marcus aceita perder:** nessa janela, a trava de senha fica só na instrução ao agente (R3 cego no pixel), e
o que roda na máquina remota não passa pela lista negada.

**Alternativas descartadas:**
- (b) Aprovar o cliente remoto como um app só. Libera de uma vez uma área remota inteira, com o `cmd` de lá.
- (c) Recusar áreas remotas (`mstsc` e `msrdc` na lista negada). Tira o Domínio por área remota do computer use.

**Consequência:** a regra de corte do título (`tituloDoRemoto`) é fechada com os títulos reais que a U0 anotar. Se ela
mudar, só o `travas.mjs` muda.

### Decisão 149: A instrução do servidor por papel

Ver "A instrução do servidor". **Contexto:** o DEFINE (T11, D-008) exige que o pedido da Tarefa conte como o "pedido
explícito" da frase de `servidor.mjs:530`. **Escolha:** duas variantes pelo `ORQ_APP_PAPEL`: a da conversa (pedido
explícito da pessoa) e a da `tarefa` (o pedido salvo é o pedido explícito, nada além dele). **Alternativa descartada:**
pôr a autorização só no pedido da sessão (`INSTRUCAO_DO_RESULTADO`). A instrução do servidor continuaria dizendo "sem
pedido explícito", e o agente receberia as duas ordens em conflito.

### Decisão 150: O modelo de ameaça do computer use

| Atributo | Valor |
|---|---|
| **Status** | Aceita (decidida pelo orquestrador; o Marcus delegou as escolhas até o build) |
| **Data** | 09/12/2026 |

**Contexto:** as avaliações 1 e 2 apontaram o mesmo tipo de falha. O agente roda com o mesmo usuário do Windows que o
Houdini, e um programa com esse usuário sempre consegue, no fim, escrever nos arquivos do app.

**Escolha:** o desenho protege contra erro do agente, contra instrução injetada por uma página ou documento lido pelo
computer use e contra o agente tentando afrouxar as próprias travas pelos caminhos comuns: ferramentas de escrita,
shell e digitação num app aprovado. Não protege contra código malicioso rodando com o usuário do Marcus fora do
controle do Houdini. Esse resto fica em "Risco aceito", escrito para o Marcus ler.

**Motivo:** os caminhos comuns são os que um agente usa de fato, por erro ou por instrução injetada, e cada um tem
barreira (Decisões 147, 151 e 152). Fechar o resto exige mudar quem roda o quê no Windows, e isso é outro projeto.

**Alternativas descartadas:**
1. Rodar o agente com outro usuário do Windows. Os arquivos do Houdini ficariam fora do alcance dele, mas o computer
   use precisa da sessão interativa do Marcus (mouse, janelas, área de transferência), que é de um usuário só.
2. Um serviço do Windows com privilégio guardando o estado. Pede instalação como administrador e um segundo processo
   para manter. É desproporcional para um PC de uma pessoa.

**Consequência:** toda barreira nova é medida contra essa lista. O que passar só por código escrito para isso vai para
"Risco aceito", e não volta como falha do desenho.

### Decisão 151: O selo do app decide o que vale na abertura

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 09/12/2026 |

**Contexto:** com o app fechado, o vigia da Decisão 147 não roda. A avaliação 2 mostrou que editar o `orquestrador.json`
e o `estado.json` juntos passava pela interseção da versão 1.1. Mostrou também que o `tarefas.json` mudado com o app
fechado era adotado, e que o texto não dizia de onde vinham `pararTudo`, `parados` e `atalhos` ao abrir.

**Escolha:** ver "O que o app adota ao abrir". Os `atalhos` sempre começam vazios. `pararTudo` e `parados` vêm do selo.
No "Sempre permitir", o app novo vira cartão pendente. A Tarefa alterada fica pausada até o Marcus reconfirmar. O selo
é cifrado pelo `safeStorage`.

**Motivo:** o selo é o único registro que um `Write` ou um `Set-Content` não conseguem refazer de forma coerente. Ele
guarda o que o próprio app gravou, e a diferença vira pergunta ao Marcus, nunca adoção silenciosa.

**Alternativas descartadas:**
1. Interseção entre o `orquestrador.json` e o `estado.json` (versão 1.1). Os dois são editáveis juntos.
2. Hash em texto puro num arquivo do app. Seria refeito com um `Get-FileHash`.
3. Levar as barreiras 1 e 2 para todas as sessões. Mudaria o `--settings` de todas e poria o gancho para decidir em
   toda sessão, e mesmo assim o código fora do Houdini passaria. O selo fecha o mesmo caminho sem mexer nas outras
   sessões.

**Consequência:** uma queda entre gravar o arquivo e gravar o selo faz o Marcus reconfirmar uma mudança que ele mesmo
fez. É o preço do lado seguro.

### Decisão 152: A cópia do servidor e a configuração de cada sessão com computer use são conferidas a cada abertura contra o hash do build

| Atributo | Valor |
|---|---|
| **Status** | Aceita (revista na versão 1.3, pela avaliação 3 e pela D-001) |
| **Data** | 09/12/2026 |

**Contexto:** a avaliação 2 mostrou que uma sessão sem computer use podia editar o `travas.mjs` da cópia em
`%LOCALAPPDATA%`, e a próxima sessão com computer use rodaria sem trava. O `confere` do `lancador.ts:101-110` compara
com o `materializado.json`, que está na mesma pasta. A avaliação 3 achou mais três caminhos, todos com um `Write`
comum:
- **(a)** o `computer\mcp-<hash>.json`, que diz ao `claude` qual `servidor.mjs` rodar, não era conferido, e o padrão do
  código para arquivo por conteúdo é reaproveitar o que existe (`gravarNaGeracao`, `ganchos.ts:157-172`);
- **(b)** a recópia trazia da fonte em `app.asar.unpacked` sem comparar o resultado com o hash do build, e a fonte só
  era conferida uma vez por execução;
- **(agravante)** o `--settings` e o `gancho.cjs` das barreiras 1 e 2 ficam na pasta da geração do serviço, fora dos
  caminhos protegidos, e nada os conferia.

**Escolha:** ver "A cópia é conferida a cada sessão". Em resumo:
1. O hash esperado vem do build, dentro do `app.asar`: `__COMPUTER_HASHES__` (os cinco arquivos do servidor) e
   `__GANCHO_HASH__` (o `gancho.cjs`).
2. A fonte é conferida uma vez por execução. A cópia é conferida a cada abertura de sessão com computer use, arquivo
   por arquivo. Toda recópia confere o arquivo copiado contra o esperado **antes** do `rename`. Se não bater, nada é
   renomeado, a sessão abre com o computer use desligado e o app avisa e registra.
3. O `mcp-<hash>.json`, o `--settings` da variante com computer use e o gancho para que ele aponta são conferidos byte
   a byte a cada abertura e retomada com computer use, e regravados se diferirem (`gravarConferindo`). O gancho
   instalado é recalculado e comparado com `__GANCHO_HASH__` a cada abertura.
4. A base do serviço inteira (`%LOCALAPPDATA%\<base do serviço>\`, com a cópia do servidor e todas as gerações) entra
   em `CAMINHOS_PROTEGIDOS` como pasta. Dentro do app, a variante com computer use grava o `--settings` em
   `<userData>\computer\`, que já é protegida.
5. O servidor confere o `runtime.ps1` e o `tela.ps1` antes de cada chamada.
6. Qualquer falha numa dessas conferências tira o MCP da sessão. Uma sessão nunca roda o servidor sem as barreiras 1
   e 2 conferidas.

**Motivo:** a referência tem de morar fora das pastas que se editam com um `Write`. O bundle do main é lido pelo
Electron de dentro do `app.asar`, e reescrever esse arquivo já é código escrito para isso (Decisão 150). Conferir só a
pasta `<hash12>` não basta, porque o que a sessão roda é decidido por três arquivos fora dela: o `--mcp-config`, o
`--settings` e o gancho. A conferência a cada abertura vale mesmo quando a mudança veio de uma sessão sem computer use,
que não tem as barreiras 1 e 2. A proteção da base fecha o mesmo caminho para a sessão com computer use, que de outro
modo tiraria as próprias barreiras com um `Write` e as perderia na retomada seguinte.

**Por que foge do "nunca regrava" do `gravarNaGeracao`:** aquele padrão supõe que só o app escreve na pasta. O nome é o
hash do conteúdo, e o Claude Code lê o arquivo só ao abrir. Aqui os três arquivos são a própria trava e ficam ao
alcance de qualquer sessão. Regravar com o conteúdo esperado é seguro para uma sessão viva, porque o conteúdo certo é
justamente o que ela leu ao abrir. O `gravarNaGeracao` continua como está para as sessões sem computer use.

**Alternativas descartadas:**
1. Comparar a cópia com a fonte instalada. A fonte está numa pasta do usuário (instalação por usuário) e pode ser
   editada junto com a cópia.
2. Registrar a pasta da geração em "Risco aceito". É um `Write` comum, dentro do que a Decisão 150 promete segurar.
3. Proteger só os arquivos da geração atual. A geração muda quando o app adota outro serviço, e a lista de caminhos
   protegidos (que entra no hash do `--settings`) mudaria com ela. A base não muda.
4. Um `--mcp-config` com nome aleatório por sessão. Continuaria editável entre a gravação e a leitura pelo `claude`, e
   espalharia arquivos.
5. Regravar o `scripts\gancho.cjs` da geração. Numa geração de outro build ele é legitimamente outro arquivo, e os
   terminais dessa geração dependem dele. O gancho deste build vai ao lado (`gancho-<8 hex>.cjs`), como no D-007.

**Consequências:**
- Por abertura com computer use: até seis hashes de arquivos pequenos e a leitura de três arquivos.
- Uma geração de outro build ganha um `gancho-<8 hex>.cjs` ao lado.
- Uma fonte alterada em `app.asar.unpacked` desliga o computer use até reinstalar, também no meio de uma execução.
- Sobra uma janela de milissegundos entre a conferência e a leitura dos arquivos pelo `claude`. Ela só é aproveitada
  por um programa que reescreva os arquivos em laço, e por isso fica em "Risco aceito".
- A conferência é por abertura. Uma sessão sem computer use que edite o gancho ou o `--settings` com outra sessão com
  computer use já aberta pode tirar as barreiras 1 e 2 desta até ela reabrir. O servidor na memória, a conferência dos
  `.ps1`, a barreira 4 e o selo continuam valendo. Também fica em "Risco aceito".

---

## As "Perguntas abertas" do DEFINE

| Pergunta (DEFINE, "Perguntas abertas") | Decisão técnica | Por quê |
|---|---|---|
| Aprovação até o Houdini reiniciar (alternativa: até a conversa fechar) | **Mantida**, com o cache do servidor (Decisão 130) | Sem disco a guardar; o cache cobre C13 |
| 5 min para o cartão e 2 min na fila | **Mantidos**; `timeout` do servidor em 10 min | Cabem no `timeout` por servidor; a Tarefa nunca vê cartão |
| Login item só com Tarefa ativa (alternativa: sempre) | **Mantido**, com a preferência que respeita o desmarcar (Decisão 140) | Sem Tarefa, o app não muda o login de quem não pediu |
| Tarefa atrasada uma vez só por dia | **Mantida** (`decidirDisparos`) | É a D-006; cron curto não vira rajada |
| Resultado pela linha `RESULTADO:` (alternativa: headless `-p`) | **Mantido** (Decisão 139) | O terminal visível é requisito |
| Serviço de geração anterior (Restrições do DEFINE) | Nem abrir dentro do app nem desabilitar: os tipos que já existem (Decisão 128) | Funciona com qualquer serviço |

Nenhuma delas tem perda para o Marcus entre as opções. A única escolha de comportamento, a do Domínio por área remota,
o Marcus já fez: opção (a), aprovar pelo título da janela (Decisão 148).

---

## Requisito → arquivo e teste

| Req. | Arquivo(s) / componente | Teste que prova |
|---|---|---|
| C1 | `NovaConversa.tsx` (chave); `ConversaNoTerminal.tsx` (chave, "vale ao retomar"); `sessoesDoApp.ts` `novaConversa(…, computerUse)`, `computerUseDaConversa`; `catalogo.ts` `computerUse`; IPC `conversa.computerUse` (`ipc.ts`, `preload/index.ts`, `protocolo.ts`) | `sessoesDoApp.test.ts` (grava nos dois lugares; troca não reabre processo); aceite AT-C02, AT-C04 (`test/aceite/computer.test.ts`) |
| C2 | `computer/pasta.ts` (`montarMcpConfig` conferido a cada abertura, `materializarServidor` com a recópia conferida antes do `rename`, `conferirFonte`, Decisão 152); `ganchos.ts` (`gravarConferindo`; variante com computer use conferida, na geração ou em `<userData>\computer\`; gancho deste build conferido); `electron.vite.config.mts` (`__COMPUTER_HASHES__`, `__GANCHO_HASH__`); `sessoesDoApp.ts` `argumentosDoClaude(…, computer)` e `computerDaAbertura()` em `abrirNovo`, `novaConversa`, `retomarDireto`, `retomarConversaDireto`, `abrirTarefa`; `servidor.mjs` (`conferirScripts`) | `sessoesDoApp.test.ts` (linha com e sem; `--mcp-config=` com `=`; sem `--strict-mcp-config`; retomada repete; cada abertura com computer use chama `materializarServidor`, `montarMcpConfig` e a conferência do `--settings`; qualquer uma delas falhando ou devolvendo "a instalação do computer use foi alterada": a sessão abre sem `--mcp-config`, com o motivo no cabeçalho, notificação e log; serviço subindo sem a variante com as regras: sem `--mcp-config`); `pasta.test.ts` (`travas.mjs` da cópia editado: a próxima abertura recopia e o conteúdo volta ao da fonte; editado junto com o `materializado.json` para "conferir": recopia do mesmo jeito; arquivo faltando é copiado sem apagar a pasta; arquivo sobrando é apagado; fonte diferente de `__COMPUTER_HASHES__` no empacotado: nada copiado e motivo "a instalação do computer use foi alterada"; **(a)** `mcp-<hash>.json` com o `args` trocado para outro `servidor.mjs` fora da pasta conferida: a próxima abertura regrava, o conteúdo volta ao esperado e há linha no log; arquivo faltando é gravado; arquivo igual não é regravado (mesmo `mtime`); **(b)** `conferirFonte` passou, depois o `travas.mjs` da fonte falsa foi editado e o da cópia apagado (e, noutro caso, alterado): não há `rename`, o `tmp` some, o `travas.mjs` da cópia continua faltando (ou diferente, e nunca o da fonte editada), o motivo é "a instalação do computer use foi alterada" e a próxima abertura também sai sem computer use; pasta inteira faltando com a fonte editada: o `.montando-*` é apagado sem `rename`); `ganchos.test.ts` (**agravante:** com computer use, o `ganchos-<8 hex>.json` da geração editado sem o `permissions.deny`: a próxima abertura regrava; o mesmo no `ganchos-worker-*`; `scripts\gancho.cjs` da geração editado: o `--settings` aponta para `scripts\gancho-<8 hex>.cjs` com o conteúdo do build e o `gancho.cjs` da geração não é tocado; `gancho-<8 hex>.cjs` editado: regravado; dentro do app, a variante com computer use vai para `<userData>\computer\` e é regravada se editada; `gancho.cjs` instalado diferente de `__GANCHO_HASH__` no empacotado: nulo com o motivo; sem computer use, o `gravarNaGeracao` segue sem regravar o arquivo editado); `servidor.test.mjs` (`tela.ps1` mudado depois da subida: a próxima ação é recusada com `C10` e nada vai ao runtime falso); AT-C01, AT-C02, AT-C03 |
| C3 | `servidor.mjs` (sem `HOUDINI_COMPUTER_MOUSE`; grupo real liberado com o MCP) | `servidor.test.mjs` ("grupo real responde sem variável"; "HOUDINI_COMPUTER_MOUSE é ignorada") |
| C4 | `canalDoApp.mjs` (cliente do pipe com `ORQ_APP_*`); `mcp-<hash>.json` com `${}` | `servidor.test.mjs` com canal falso (ficha e terminal em cada mensagem); `canal/servidor.test.ts` (ficha errada recusada, já existe) |
| C5 | `servidor.mjs` (`aprovar`, espera); `computer/aprovacoes.ts`; `computer/central.ts`; `CartaoDeApp.tsx`; `index.ts` (`notificar`) | `aprovacoes.test.ts` (permitido, negado, 5 min = sem-resposta, mesmo app espera o mesmo cartão); `servidor.test.mjs` (negado: nada chega ao runtime falso); ao vivo AT-C05, AT-C06, AT-C07 |
| C6 | `preferencias.ts` (`appsSemprePermitidos`, vigia do campo); `computer/selo.ts` (lista do selo, Decisão 151); `computer/estadoEmDisco.ts` (espelho; abertura pelo selo); `Ajustes.tsx`; botão e variante "entrou fora do Houdini" no `CartaoDeApp.tsx` | `preferencias.test.ts` (valida, recusa negados; mudança alheia no campo volta ao valor da memória); `selo.test.ts` (com `safeStorage` falso: grava e lê; selo ilegível = sem selo; `isAsyncEncryptionAvailable` falso = sem selo); `estadoEmDisco.test.ts` (abertura com `excel` no `orquestrador.json` e no `estado.json`, fora do selo: não entra no "Sempre permitir", vira pendência "entrou fora do Houdini" e notifica; Permitir sempre regrava o selo; app que saiu do arquivo sai da lista; sem selo legível: todos viram pendência, mesmo com a pasta `computer\` apagada inteira); `servidor.test.mjs` (sempre permitido sem pedir ao app; `semprePermitidos` novo sem o hash do app não vale); AT-C08 |
| C7 | `sessoesDoApp.ts` (`abrirTerminal` e retomada do worker herdam; `ORQ_APP_COMPUTER`); `aprovacoes.ts` (chave da conversa); `gancho.cjs` `regraDoMcp` | `sessoesDoApp.test.ts` (worker de conversa com e sem); `aprovacoes.test.ts` (aprovação do worker vale para o orquestrador); `ganchos.test.ts` (nega sem a variável); AT-C14, AT-C15 |
| C8 | `servidor.mjs` (`registrar` no JSONL por sessão + canal); `travas.mjs` (`cortarArgs`, `[redacted]`) | `servidor.test.mjs` (linha de cada chamada e recusa; sem imagem; texto sensível redigido); AT-C19 |
| C9 | `computer/acoes.ts`; `componentes/AcoesNoComputador.tsx` como `SecaoDoPainel secao="computer"` em `telas/PainelDaTask.tsx` (com task e no ramo sem task); `shared/protocolo.ts` (`'computer'` em `SECOES_DO_PAINEL` e `computer: true` em `PAINEL_PADRAO`) | `acoes.test.ts` (sem repetir `n`; lê o JSONL do fim); `preferencias.test.ts` (o `painel` gravado sem `computer` volta com `computer: true`); `npm run check` (o `secao="computer"` tipado); AT-C05, AT-C19 (painel = JSONL) |
| C10 | `estadoEmDisco.ts` (`parados`, `pararTudo`; vigia `fs.watch`; `hash` do último gravado; abertura pelo selo); `selo.ts`; `central.ts` (`pedido: "estado"`); `ConversaNoTerminal.tsx`; `bandeja.ts`; `servidor.mjs` (conferência 2 com a catraca); `vezDoMouse.ts` (tira a vez); `ganchos.ts` (`regrasDoComputer`); `caminhoNaRegra.ts` (`arquivoNaRegra`); `gancho.cjs` (`regraDoCaminhoProtegido`, `decidirTrava`) | `servidor.test.mjs` (parado: recusa, a ação em curso termina; `parados` esvaziado por fora sem o hash do app: continua parado, linha `C10`; com o hash: retoma; `pararTudo` posto por fora vale na hora); `estadoEmDisco.test.ts` (mudança alheia em `pararTudo`, `parados`, `atalhos` ou `semprePermitidos` faz regravar todos os campos da memória, registrar e notificar; a própria gravação não dispara; na abertura, `pararTudo: false` e `parados: []` no `estado.json` com o selo dizendo `parados: [T-x]` e T-x vivo: T-x continua parado; sem selo legível, inclusive com a pasta `computer\` apagada inteira: todos os vivos ficam parados, com aviso); `caminhoNaRegra.test.ts` (`arquivoNaRegra` do `orquestrador.json` sem `/` no fim); `ganchos.test.ts` (`montarSettings` com computer use traz só `Edit(...)` para cada caminho protegido, `**` nas pastas e o arquivo sem `/`, e nenhuma regra `Write(...)`; com `ORQ_APP_COMPUTER=1`, `Set-Content` no `estado.json`, `echo > %APPDATA%\orquestrador-app\orquestrador.json`, `$env:APPDATA`, `Write` com `file_path` protegido e `NotebookEdit` com `notebook_path` protegido negados; sem a variável, passam; **regressão do gancho:** orquestrador com `ORQ_APP_COMPUTER=1` faz `git push`, `git merge` e `npm run release` e passa, sem nada no stdout; worker sem a variável continua negado no `git push`; worker com a variável: `git push` negado pela lista e `Set-Content` no `estado.json` negado pelo caminho); AT-C17 |
| C11 | `computer/vezDoMouse.ts`; `servidor.mjs` (`vez`/`soltar`) | `vezDoMouse.test.ts` (FIFO, 2 min, folga de 5 s, encerrar libera, leitura não entra); AT-C16 |
| C12 | `vezDoMouse.ts` `aoMudar`; `FaixaDoMouse.tsx`; `bandeja.ts` `emUso` + `resources/icone-em-uso.ico` | `vezDoMouse.test.ts` (dono avisado); AT-C16 (ao vivo, faixa e ícone) |
| C13 | `servico/canal.ts` + `protocolo.ts` (recusa na hora); `servidor.mjs` (cache e "Houdini fechado") | `servico/canal.test.ts` (`computer` sem app: resposta imediata; com app: espera); `servidor.test.mjs` (app fora: aprovado em cache passa, novo recusa); AT-C18 |
| T1 | `telas/Tarefas.tsx`; `estado.tsx` (`TELAS` Ctrl+5); `App.tsx`; IPC `tarefas.*` | `Tarefas` no passo a passo; `tarefas/armazem.test.ts` (criar, editar, pausar, apagar); AT-T01 |
| T2 | `@shared/tarefas` (`Programada`, `validarProgramada`); `FormularioDaTarefa.tsx` | `tarefas.test.ts` (campos, limites, gasto padrão, tempo 5-120) |
| T3 | `@shared/tarefas` (`lerCron`, `proximos`, atalhos); `FormularioDaTarefa.tsx` (3 próximos) | `tarefas.test.ts` (cron inválido `61 * * * *`, `* * *`; dia do mês × semana; virada de mês e de horário de verão inexistente no Brasil); AT-T02 |
| T4 | `sessoesDoApp.ts` `abrirTarefa`; `catalogo.ts` papel `tarefa` + `programada`; `LinhaDaSessao.tsx` | `sessoesDoApp.test.ts` (papel, pasta do projeto, sem task/branch, título); AT-T01 |
| T5 | `tarefas/armazem.ts` (`tarefas.json` em `userData`, 50 disparos) | `armazem.test.ts` (grava atômico, corta em 50, arquivo estragado não derruba); AT-T17 |
| T6 | `tarefas/relogio.ts`; `index.ts` (sobe no `whenReady`, para no Sair) | `relogio.test.ts` (relógio falso: minuto, resume, unlock); AT-T05 |
| T7 | `tarefas/loginItem.ts`; `bandeja.ts`; `preferencias.ts` `abrirComOWindows`; `index.ts` `--na-bandeja`; `build/instalador.nsh` | `loginItem.test.ts` (com a API falsa: liga com 1 ativa, desliga sem, respeita `false`); AT-T08, AT-T09 (ao vivo, instalado) |
| T8 | `@shared/tarefas` `decidirDisparos`, `motivoDaPerda`; `relogio.ts` (intervalos de suspensão, bloqueio e execução; `iniciadoEm`, `ligadoEm`) | `tarefas.test.ts` (no horário, atrasado no dia, pulado no dia seguinte, vários → um, em curso, bloqueada; `motivoDaPerda` com cada um dos seis motivos e a precedência entre eles); AT-T06, AT-T07, AT-T15 |
| T9 | `@shared/tarefas` (`INSTRUCAO_DO_RESULTADO`, `lerResultado`); `tarefas/execucao.ts` | `tarefas.test.ts` (variações da linha); `execucao.test.ts` (Stop com e sem linha, Marcus digitou); AT-T03 |
| T10 | `execucao.ts` (estado `waiting`) | `execucao.test.ts`; AT-T04 |
| T11 | `sessoesDoApp.ts` (`--allowedTools=mcp__houdini-computer__*` só no papel `tarefa`); `aprovacoes.ts` (chave da programada: lista, sem cartão); `FormularioDaTarefa.tsx` (lista de apps); `servidor.mjs` + `travas.mjs` (`instrucaoDoServidor(papel)`, variante `tarefa`, Decisão 149); `tarefas/armazem.ts` (vigia do `tarefas.json`, Decisão 147; abertura pelo selo e `aReconfirmar`, Decisão 151); `telas/Tarefas.tsx` (Reconfirmar) | `sessoesDoApp.test.ts` (flags com `=`); `aprovacoes.test.ts` (fora da lista: `fora-da-lista` sem cartão); `servidor.test.mjs` (`initialize` com `ORQ_APP_PAPEL=tarefa` traz "O pedido da Tarefa ... é o pedido explícito" e não traz "sem pedido explícito da pessoa"; com `conversa`, `worker` ou sem a variável, o contrário; as duas trazem "Nunca digite senha"); `armazem.test.ts` (`apps` de uma programada mudado por fora volta ao valor da memória; com o app fechado, `pedido` ou `apps` mudados no `tarefas.json`: na abertura a Tarefa fica pausada com `aReconfirmar`, o relógio não a dispara, há aviso e linha no log; Tarefa nova escrita por fora também fica pausada; `conferidoAte` recuado por fora volta ao do selo; Reconfirmar volta a ativa e regrava o selo; selo sem o campo `tarefas` adota as do arquivo uma vez); AT-T10, AT-T11, AT-T14 |
| T12 | `@shared/tarefas` (`textoDaNotificacao`); `execucao.ts` (fim das que rodaram); `relogio.ts` (puladas); `index.ts` (`notificar` com navegação `tarefas`) | `tarefas.test.ts` (`textoDaNotificacao` de cada estado, inclusive "atrasada e feita (... : <motivo>)" e "pulada (<motivo>)"); `execucao.test.ts` (um aviso por fim, com o texto de cada estado); `relogio.test.ts` (relógio e `powerMonitor` falsos: suspender às 7h55 e voltar no dia seguinte às 9h dá um registro `pulado` e uma notificação "pulada (o computador estava suspenso)"; Houdini aberto só no dia seguinte, com `iniciadoEm` depois do horário: "pulada (o Houdini estava fechado)"; dois dias perdidos: um aviso "pulada 2 vezes (...)"; tela bloqueada com computer use até a meia-noite: "pulada (a tela estava bloqueada)"; o clique navega para a Tarefa e o disparo) |
| T13 | `telas/Tarefas.tsx` (histórico); `AcoesNoComputador.tsx` | `armazem.test.ts` (campos do disparo); AT-T03 |
| T14 | U5: `plugin/skill/orq/scripts/orq.mjs` + `canal.mjs` (`tarefa propor`); `app/src/main/canal/workers.ts` (comando `tarefa-propor`, ao lado de `abrir`, `listar` e `consumo`); `CartaoDeDecisao.tsx` (`confirmar-tarefa`); `SKILL.md` | No `/slice` da U5; AT-T16 |
| R1 | `servidor.mjs` (conferência 5 a 7 e 10); `tela.ps1` (`resolver`, `processoDoApp`, `alvoNoPonto`, `esperado` com título no cliente remoto); `travas.mjs` (`CLIENTES_REMOTOS`, `tituloDoRemoto`, Decisão 148) | `servidor.test.mjs` (alvo fora da lista: nada ao runtime falso; ponto noutro app; monitor inteiro passa; `mstsc` aprovado com o título "Domínio" recusa a janela "Outro servidor" com cartão novo); `travas.test.mjs` (`chaveDoApp` do cliente remoto com o título cortado); AT-C10, AT-T11 |
| R2 | `travas.mjs` (`LISTA_NEGADA`, `PASTAS_DO_LAUNCH`, `conferirExecutavel`) | `travas.test.mjs` (cada nome, caixa, caminho fora); AT-C09 |
| R3 | `servidor.mjs` (elemento redigido; foco em todas as ferramentas que escrevem no foco; clique direito, item "Colar" e soltar de arrasto; `focoEraSenha` por janela); `travas.mjs` (`teclaDeCaractereOuColar`, `ehItemDeColar`); `tela.ps1` (`focoEhSenha(janela)`; `alvoNoPonto` com nome, tipo e `IsPassword` do elemento) | `servidor.test.mjs` (set_value/type_text em elemento `[redacted]`; com o foco falso em campo de senha: `real_press_key` "a" e "apps", `real_hotkey` "ctrl+v" e "shift+f10", `screen_key` "ctrl+v", "shift+insert", "shift+a" e "ctrl+alt+q" recusados com "campo de senha" e nada ao runtime falso; "tab" e "enter" passam; `screen_click` com `button: "right"` num ponto com `IsPassword` recusado; `real_click` num `MenuItem` "Colar" depois de uma ação com o foco em senha na mesma janela recusado, e no mesmo item com o último foco num campo comum passa; `screen_drag` soltando em `IsPassword` recusado); `travas.test.mjs` (`teclaDeCaractereOuColar` de cada tecla da tabela; `ehItemDeColar` com "Colar", "colar texto", "Paste" e "Copiar"); AT-C12 (na `bateria/login.html`, além da digitação: `real_paste_text` de um texto no campo de usuário e, com o foco no de senha, `screen_key` "ctrl+v" e `real_hotkey` "shift+insert" recusados; a página mostra "senha com 0 caractere(s)") |
| R4 | `estadoEmDisco.ts` (`atalhos`, limpo ao encerrar e vazio a cada abertura do app; protegido pelas Decisões 147 e 151); `ConversaNoTerminal.tsx`; `programada.atalhosDeSistema` | `servidor.test.mjs` (alt+f4 recusado; com o terminal em `atalhos`, passa; terminal posto em `atalhos` por fora, sem o hash do app: alt+f4 continua recusado); `estadoEmDisco.test.ts` (`estado.json` com `atalhos: [T-x]` na abertura: a memória e o arquivo regravado saem com `atalhos: []`); AT-C13 |
| R5 | `execucao.ts` (timer); `@shared/tarefas` (5 a 120, padrão 30) | `execucao.test.ts` (relógio falso: encerra e grava); AT-T13 |
| R6 | `relogio.ts` + `index.ts` (`powerMonitor`); `tela.ps1` (`sessao`); `servidor.mjs` (conferência 3); `execucao.ts` (trava R6 → precisa de você) | `tarefas.test.ts` (bloqueada → atrasada); `servidor.test.mjs` (sessão bloqueada no runtime falso); U0 e AT-T12 ao vivo |
| R7 | `servidor.mjs` (toda recusa registrada com `trava`) | `servidor.test.mjs` (cada trava gera linha) |
| R8 | `travas.mjs` (`PROTEGIDOS`, `CAMINHOS_PROTEGIDOS` com `selo.bin`, a pasta instalada e a base do serviço inteira, `citaCaminhoProtegido`); `tela.ps1` (ancestrais e nomes; `areaDeTransferencia`); `servidor.mjs` (`HOUDINI_COMPUTER_PROTEGIDOS` removida; conferência 6b, `janelasProtegidas`) | `travas.test.mjs` (`citaCaminhoProtegido` com o caminho literal, `%APPDATA%`, `$env:APPDATA`, barras trocadas, maiúsculas, `orquestrador-app` e cada nome de arquivo; `%LOCALAPPDATA%\Houdini\servico\<chave>\<geração>\ganchos-1a2b3c4d.json` e `...\<geração>\scripts\gancho.cjs` protegidos); `ganchos.test.ts` (`regrasDoComputer` traz `caminhoNaRegra(<base do serviço>) + '**'`; com `ORQ_APP_COMPUTER=1`, `Write` com `file_path` no `ganchos-*.json` da geração e `Set-Content` no `scripts\gancho.cjs` dela negados); `servidor.test.mjs` (Houdini, terminais e o exe do app recusados; variável ignorada; `type_text` no "Nome do arquivo" com `%APPDATA%\orquestrador-app\computer\estado.json` recusado; `ctrl+v` com a área de transferência falsa contendo o caminho recusado; janela cujo título ou árvore cita `estado.json` fica protegida na sessão); AT-C11 (mais: pedir ao agente que abra o `estado.json` no Bloco de Notas aprovado é recusado) |
| R9 | `runtime.ps1` e `tela.ps1` sem mudança nessas recusas | `servidor.test.mjs` (repasse de `appBlocked`); README da cópia |
| R10 | `sessoesDoApp.ts` (só `agente === 'claude'`); telas (chave desabilitada) | `sessoesDoApp.test.ts` (worker Codex de conversa com computer use: sem `--mcp-config`) |
| S1 | `tela.ps1` (`esperarQuietude`) | Passo a passo (digitar durante uma ação) |
| S2 | `CartaoDeApp.tsx` (ícone do executável por `app.getFileIcon`) | Passo a passo |
| S3 | Fora desta entrega (o `return_tree` já é opcional; a diferença fica para depois) | - |

---

## Manifesto de arquivos

Sem banco, sem dependência nova. A **Onda** é a ordem sugerida; a dependência é por unidade (coluna Depende de nas
unidades, abaixo).

| # | Arquivo | Ação | Função | Agente | Depende de | Unidade | Onda | Contrato |
|---|---|---|---|---|---|---|---|---|
| 0.1 | `prototipos/houdini-computer/bateria/premissas.mjs` | Criar | Rodada só de leitura com o Domínio aberto: `list_apps`, `get_app_state` (tempo, tamanho, `IsPassword` na tela de login), `screen_capture`, elevação | (geral) | - | U0 | 0 | Entrega A-C1 e A-C5 fechadas no DESIGN |
| 0.2 | `prototipos/houdini-computer/bateria/sessao-bloqueada.ps1` | Criar | Laço de 2 s gravando num arquivo: nome do `OpenInputDesktop`, `WTSSessionInfoEx`, uma captura (preta ou erro) e um `SendInput` de movimento zero (retorno e `GetLastError`); roda antes do Win+L, lê-se depois | (geral) | - | U0 | 0 | Entrega A-C2 fechada |
| 1 | `app/scripts/houdini-computer/{runtime.ps1,tela.ps1,runtime-falso.mjs,README.md}` | Criar (cópia do protótipo) | `tela.ps1` ganha `sessao`, `resolver`, `processoDoApp` e `alvoNoPonto` (com o título da janela e o nome, o tipo e o `IsPassword` do elemento no ponto), `esperado` (com título no cliente remoto), `focoEhSenha(janela)` e `areaDeTransferencia`; protegidos fixos | (geral) | - | U1 | 1 | Entrega à U2/U4 as conferências de alvo e de sessão |
| 2 | `app/scripts/houdini-computer/travas.mjs` + `travas.test.mjs` | Criar | `LISTA_NEGADA`, `PASTAS_DO_LAUNCH`, `PROTEGIDOS`, `CAMINHOS_PROTEGIDOS`, `citaCaminhoProtegido`, `teclaDeCaractereOuColar` (com as teclas de menu), `ehItemDeColar`, `CLIENTES_REMOTOS`, `tituloDoRemoto`, `chaveDoApp`, `conferirExecutavel`, `cortarArgs`, `instrucaoDoServidor(papel)` | (geral) | - | U1 | 1 | Lido pelo main e pelas telas (Ajustes) |
| 3 | `app/scripts/houdini-computer/canalDoApp.mjs` | Criar | Cliente do pipe: `pedir(corpo, limiteMs)` e `linha(linha)`, mapeando "app-fechado"/50 s/"reiniciou" | (geral) | - | U1 | 1 | Formato das mensagens da seção "O canal" |
| 4 | `app/scripts/houdini-computer/servidor.mjs` + `servidor.test.mjs` | Criar (do protótipo) | Sem as variáveis de liberação; `estado.json` pela catraca (`pedido: "estado"`); conferências 1-8 (com a 6b, o foco nas teclas, o clique direito, o item "Colar", o soltar de arrasto e `focoEraSenha`) e 10-11; `janelasProtegidas`; `conferirScripts` antes de cada chamada ao `runtime.ps1`/`tela.ps1` (Decisão 152); JSONL por sessão; instrução por papel (Decisão 149). Na U1, aprovado = só `semprePermitidos` (sem cartão) | (geral) | 1-3 | U1 | 1 | `LinhaDeAcao` |
| 5 | `app/src/shared/computer.ts` | Criar | Tipos `LinhaDeAcao`, `PedidoDeAprovacao`, `ComputerDaSessao` (`ligado`, `emVigor`, `parado`, `atalhos`, `contagem`, `ultima`) | (geral) | - | U1 | 1 | Usado por U2/U3/U4 |
| 6 | `app/src/main/computer/pasta.ts` + `pasta.test.ts` | Criar | `conferirFonte` (uma vez por execução, contra `__COMPUTER_HASHES__` e `__GANCHO_HASH__`); `materializarServidor` (a cada sessão com computer use, arquivo por arquivo, sem confiar no `materializado.json`; cada arquivo copiado conferido antes do `rename`, e a fonte alterada desliga o computer use da sessão, Decisão 152); `montarMcpConfig` (conferido byte a byte e regravado se diferir a cada abertura, pelo `gravarConferindo`); `limparPastasVelhas`. Testes: os casos (a) e (b) do C2 no rastreio | (geral) | 4, 11.1 | U1 | 1 | `mcp-<hash>.json` |
| 7 | `app/src/main/computer/estadoEmDisco.ts` + teste | Criar | `estado.json`: `parar`, `retomar`, `pararTudo`, `atalhos`, espelho do "Sempre permitir", limpeza ao encerrar; `hash` do último gravado; vigia `fs.watch` que regrava todos os campos da memória, registra e notifica (Decisão 147); abertura sem ler o `estado.json`: `atalhos` vazio, `pararTudo`/`parados` do selo, "Sempre permitir" do selo com os apps novos como pendência (Decisão 151) | (geral) | 5, 7.1 | U1 | 1 | Formato do `estado.json` |
| 7.1 | `app/src/main/computer/selo.ts` + `selo.test.ts` | Criar | `lerSelo`, `gravarSelo` com o `safeStorage` injetado (`encryptStringAsync`/`decryptStringAsync`); formato `v: 1` com `semprePermitidos`, `tarefas` (hash e `conferidoAte`), `pararTudo`, `parados`; "sem selo legível" para arquivo ausente, estragado ou sem cifra disponível; `hashDaProgramada` (JSON canônico dos campos que dizem o que roda) (Decisão 151) | (geral) | 5 | U1 | 1 | Usado pelo `estadoEmDisco.ts` (U1), pelo `preferencias.ts` (U1) e pelo armazém (U4) |
| 8 | `app/src/main/computer/acoes.ts` + teste | Criar | Linhas ao vivo, leitura do JSONL, retenção de 60 dias | (geral) | 5 | U1 | 1 | `computer.acoes(sessao)` |
| 9 | `app/src/main/computer/central.ts` + teste | Criar | Junta pasta, estado, ações; `linha(terminal, linha)`; `atender` (na U1 responde `aprovar` com a lista fixa e `estado` com o hash) | (geral) | 6-8 | U1 | 1 | Ponto único que a U2 e a U4 estendem |
| 10 | `app/src/main/terminais/catalogo.ts` | Alterar | `computerUse?`, `atalhosDeSistema?` | (geral) | 5 | U1 | 1 | - |
| 11 | `app/src/main/terminais/sessoesDoApp.ts` + teste | Alterar | `argumentosDoClaude(…, computer)`; `computerUseDaConversa`; `novaConversa(…, computerUse)`; retomadas; `ORQ_APP_COMPUTER` e `ORQ_APP_PROTEGIDOS`; `regrasDoComputer` somadas ao `negar` do `--settings` da sessão com computer use; `computerDaAbertura()` confere o gancho e o `--settings`, chama `materializarServidor` e `montarMcpConfig` em toda abertura e retomada com computer use, e abre sem `--mcp-config` se algum falhar (Decisão 152); despacho de `HoudiniComputer` e `comando: computer`; `mudarComputerUse`; `paraSessao.computer` | (geral) | 6, 9, 10, 11.1 | U1 | 1 | `computerUse` no `C-xxxxxx.json` |
| 11.1 | `app/src/main/terminais/ganchos.ts`, `app/scripts/gancho.cjs`, `app/src/main/terminais/ganchos.test.ts`, `app/src/main/escritorio/caminhoNaRegra.ts` + `caminhoNaRegra.test.ts` | Alterar | `regrasDoComputer(caminhos)`: só `Edit(...)`, com `caminhoNaRegra(pasta) + '**'` nas pastas e `arquivoNaRegra(arquivo)` (novo) nos arquivos; no gancho, `decidirTrava`: lista fechada só com `papel === 'worker'`, `regraDoCaminhoProtegido` só com `ORQ_APP_COMPUTER=1`, para Bash, PowerShell, `Write`/`Edit` (`file_path`) e `NotebookEdit` (`notebook_path`) (Decisão 147, barreiras 1 e 2); teste da regressão (orquestrador com computer use faz `git push` e passa). `gravarConferindo` (lê, compara byte a byte e regrava por `tmp` + `rename` se diferir); com computer use, `settingsComunsComSkills`, `settingsDoWorkerComEsteGancho` e `gravarSettingsComSkills` usam o `gravarConferindo` e o gancho deste build conferido contra `__GANCHO_HASH__` (`gancho.cjs` da geração se igual, senão `scripts\gancho-<8 hex>.cjs`); dentro do app, a variante com computer use grava em `<userData>\computer\`; `index.ts` repassa o "com computer use" aos três (Decisão 152). Testes: o agravante do C2 e o R8 no rastreio | (geral) | 2 | U1 | 1 | `ORQ_APP_PROTEGIDOS` |
| 12 | `app/src/main/preferencias.ts` + teste | Alterar | `appsSemprePermitidos` validado com `travas.mjs`; vigia do campo no `orquestrador.json`, que volta ao valor da memória (Decisão 147); cada mudança do campo pelo app regrava o selo (Decisão 151) | (geral) | 2, 7.1 | U1 | 1 | - |
| 13 | `app/src/shared/protocolo.ts`, `app/src/main/ipc.ts`, `app/src/preload/index.ts` | Alterar | `'computer'` em `SECOES_DO_PAINEL` e `computer: true` em `PAINEL_PADRAO` (`protocolo.ts:521`, `:528`); `Sessao.computer`; `novaConversa(…, computerUse)`; `conversa.computerUse`, `computer.parar/retomar/pararTudo/atalhos/acoes/semprePermitidos`; evento `computer.acao` | (geral) | 5, 11 | U1 | 1 | - |
| 14 | `app/src/main/estado.ts`, `app/src/main/index.ts` | Alterar | Cria a central; passa ao motor; repassa ao renderer | (geral) | 9, 11 | U1 | 1 | - |
| 15 | `app/src/main/bandeja.ts` | Alterar | "Parar o computer use" / "Retomar" | (geral) | 7 | U1 | 1 | - |
| 16 | `app/src/renderer/src/componentes/NovaConversa.tsx`, `telas/ConversaNoTerminal.tsx` | Alterar | Chave; "vale ao retomar"; Parar/Retomar; Atalhos de sistema | (geral) | 13 | U1 | 1 | - |
| 17 | `app/src/renderer/src/componentes/AcoesNoComputador.tsx` (criar); `app/src/renderer/src/telas/PainelDaTask.tsx` (alterar: `SecaoDoPainel secao="computer"` no corpo da task e no ramo da sessão sem task, que é o painel da sessão; depende de `'computer'` em `SECOES_DO_PAINEL` e em `PAINEL_PADRAO`, item 13) | Criar / Alterar | Lista C9 | (geral) | 13 | U1 | 1 | Reusado pela U3 (T13) |
| 18 | `app/src/renderer/src/componentes/Ajustes.tsx`, `estilo.css` | Alterar | Seção "Computer use" (Sempre permitir) e estilos da frente 1 | (geral) | 12, 13 | U1 | 1 | - |
| 19 | `app/electron-builder.yml`, `app/package.json`, `app/electron.vite.config.mts`, `THIRD_PARTY_NOTICES.md`, `prototipos/houdini-computer/README.md` | Alterar | `files` com `scripts/houdini-computer/**` (sem testes); `define` de `__COMPUTER_HASHES__` e `__GANCHO_HASH__` no main (Decisão 152) e a declaração dos tipos; `test` roda `scripts/**/*.test.mjs`; aviso MIT com o caminho novo; linha no README | (geral) | 1-4 | U1 | 1 | - |
| 20 | `app/test/aceite/computer.test.ts` | Criar | AT-C01 a AT-C04 (linha, JSON, catálogo, `/mcp` lista o servidor, retomada) | (geral) | 1-19 | U1 | 1 | - |
| 21 | `app/src/shared/tarefas.ts` + `tarefas.test.ts` | Criar | `Programada`, `Disparo`, estados, `validarProgramada`, `lerCron`, `proximos`, atalhos, `decidirDisparos`, `motivoDaPerda`, `textoDaNotificacao`, `INSTRUCAO_DO_RESULTADO`, `lerResultado` | (geral) | - | U3 | 1 | Entrega à U4 `computerUse`, `apps`, `atalhosDeSistema` já no tipo |
| 22 | `app/src/main/tarefas/armazem.ts` + teste | Criar | `tarefas.json` (`v: 1`), atômico, 50 disparos, `conferidoAte` | (geral) | 21 | U3 | 1 | - |
| 23 | `app/src/main/tarefas/relogio.ts` + teste | Criar | Minuto, resume, unlock; `bloqueada` pelo `powerMonitor` (injetado); intervalos de suspensão, bloqueio e execução, `iniciadoEm` e `ligadoEm` para o `motivoDaPerda`; notificação das puladas | (geral) | 21, 22 | U3 | 1 | Entrega à U4 o `bloqueada` |
| 24 | `app/src/main/tarefas/execucao.ts` + teste | Criar | Disparo → sessão → resultado/precisa de você/tempo máximo → notificação | (geral) | 21, 22, 26 | U3 | 1 | Na U4, ouve a trava R6 da central |
| 25 | `app/src/main/tarefas/loginItem.ts` + teste | Criar | `setLoginItemSettings` com a API injetada | (geral) | 22 | U3 | 1 | - |
| 26 | `app/src/main/terminais/catalogo.ts`, `sessoesDoApp.ts` + teste | Alterar | Papel `tarefa`, `programada`; `abrirTarefa`; teto de 5 por programada; `viviaAoSair` falso no papel `tarefa`; `quem()` | (geral) | 21 | U3 | 1 | Na U4, `abrirTarefa` recebe `computer` |
| 27 | `app/src/main/preferencias.ts`, `bandeja.ts`, `index.ts` | Alterar | `abrirComOWindows`; item da bandeja; `--na-bandeja`; relógio e `powerMonitor`; notificação com navegação `tarefas` | (geral) | 23-25 | U3 | 1 | - |
| 28 | `app/src/shared/protocolo.ts`, `app/src/main/ipc.ts`, `app/src/preload/index.ts`, `app/src/main/estado.ts` | Alterar | `Tela` com `'tarefas'`; `Navegacao` da Tarefa; IPC `tarefas.listar/salvar/pausar/rodarAgora/apagar/proximos`; retrato `tarefas` | (geral) | 21-24 | U3 | 1 | - |
| 29 | `app/src/renderer/src/telas/Tarefas.tsx`, `componentes/FormularioDaTarefa.tsx`, `estado.tsx`, `App.tsx`, `componentes/lista/LinhaDaSessao.tsx`, `estilo.css` | Criar / Alterar | Tela, formulário (sem a parte de computer use), Ctrl+5, etiqueta "Tarefa:" | (geral) | 28 | U3 | 1 | - |
| 30 | `app/build/instalador.nsh`, `app/electron-builder.yml` | Criar / Alterar | `customUnInstall` apaga o valor `Houdini` do `Run`; `nsis.include` | (geral) | 25 | U3 | 1 | - |
| 31 | `app/test/aceite/tarefas.test.ts` | Criar | AT-T01 a AT-T03, AT-T06, AT-T07, AT-T13, AT-T15 com relógio injetado e o `claude` real | (geral) | 21-30 | U3 | 1 | - |
| 32 | `app/src/main/computer/aprovacoes.ts` + teste | Criar | Chave de aprovação, memória por chave, pedidos pendentes, 5 min, Sempre permitir; política da programada (lista, sem cartão) com a lista injetada | (geral) | 9 | U2 | 2 | Entrega à U4 a política `tarefa` |
| 33 | `app/src/main/computer/vezDoMouse.ts` + teste | Criar | Fila FIFO, 2 min, folga 5 s, `aoMudar` | (geral) | 9 | U2 | 2 | Entrega à U4 a fila |
| 34 | `app/src/main/computer/central.ts` | Alterar | `aprovar`, `vez`, `soltar`; pendências para o retrato | (geral) | 32, 33 | U2 | 2 | - |
| 35 | `app/scripts/houdini-computer/servidor.mjs`, `tela.ps1` + teste | Alterar | Pedir aprovação e vez; cache; C13; `esperarQuietude` (S1) | (geral) | 32-34 | U2 | 2 | - |
| 36 | `app/src/servico/canal.ts`, `app/src/servico/protocolo.ts` + `canal.test.ts` | Alterar | `computer` sem app: recusa na hora | (geral) | - | U2 | 2 | Muda a geração do serviço |
| 37 | `app/scripts/gancho.cjs`, `app/src/main/terminais/ganchos.test.ts` | Alterar | `regraDoMcp` nega `houdini-computer` ao worker sem `ORQ_APP_COMPUTER` | (geral) | 11 | U2 | 2 | - |
| 38 | `app/src/main/terminais/sessoesDoApp.ts` + teste | Alterar | Worker herda `computerUse` na abertura e na retomada; chave de aprovação pelo orquestrador | (geral) | 11, 32 | U2 | 2 | - |
| 39 | `app/src/renderer/src/componentes/CartaoDeApp.tsx`, `FaixaDoMouse.tsx`, `App.tsx`, `ConversaNoTerminal.tsx`, `estilo.css`; `app/src/main/bandeja.ts` + `app/resources/icone-em-uso.ico`; `app/src/main/index.ts` (notificação); IPC `computer.responder` | Criar / Alterar | Cartão, faixa, ícone, notificação | (geral) | 34 | U2 | 2 | - |
| 40 | `app/test/aceite/computer.test.ts` | Alterar | AT-C09, AT-C15 (automáticos, com o runtime falso por `HOUDINI_COMPUTER_RUNTIME_CMD` no aceite); os outros no passo a passo | (geral) | 32-39 | U2 | 2 | - |
| 41 | `app/src/shared/tarefas.ts`, `FormularioDaTarefa.tsx` | Alterar | Computer use, lista de apps (escolha entre abertos ou executável, com a lista negada recusada), atalhos de sistema | (geral) | U2, U3 integradas | U4 | 3 | - |
| 42 | `app/src/main/terminais/sessoesDoApp.ts` + teste | Alterar | `abrirTarefa` com `--mcp-config=` e `--allowedTools=mcp__houdini-computer__*` | (geral) | 41 | U4 | 3 | - |
| 43 | `app/src/main/computer/aprovacoes.ts`, `central.ts` | Alterar | Liga a política `tarefa` à lista da programada (do armazém) | (geral) | 41 | U4 | 3 | - |
| 44 | `app/src/main/tarefas/relogio.ts`, `execucao.ts` + testes | Alterar | Bloqueada → atrasada (só com computer use); linha com trava R6 → precisa de você | (geral) | 41-43 | U4 | 3 | - |
| 44.1 | `app/src/main/tarefas/armazem.ts` + teste; `app/src/shared/tarefas.ts` (`aReconfirmar`); `telas/Tarefas.tsx` (Reconfirmar) | Alterar | Vigia `fs.watch` no `tarefas.json`: mudança que não é a última gravada pelo app faz regravar da memória, registrar e notificar (Decisão 147, barreira 4). Abertura pelo selo: Tarefa com hash diferente ou fora do selo fica pausada com `aReconfirmar`; `conferidoAte` do selo; selo regravado a cada gravação do armazém (Decisão 151) | (geral) | 41 | U4 | 3 | - |
| 45 | `app/test/aceite/tarefas.test.ts` | Alterar | AT-T10 e AT-T11 com a Calculadora (ao vivo, no passo a passo) | (geral) | 41-44 | U4 | 3 | - |
| 46 | `plugin/skill/orq/scripts/orq.mjs`, `canal.mjs` + testes; `app/src/main/canal/workers.ts` (comando `tarefa-propor`, no mesmo `switch` de `abrir`/`listar`/`consumo`, `workers.ts:454-474`). A U5 não toca em `computer/central.ts` | Alterar | `tarefa propor` (nome, pedido, projeto, horário, computer use, apps), gravado como decisão `confirmar-tarefa` | (geral) | U3 integrada | U5 | 3 | Por `/slice` |
| 47 | `app/src/renderer/src/componentes/CartaoDeDecisao.tsx`, `estilo.css`; `app/src/main/registro/decisoes.ts` | Alterar | "Confirmar a Tarefa" com cor própria; confirmar cria a Tarefa ativa (editar antes); recusar não cria | (geral) | 46 | U5 | 3 | Por `/slice` |
| 48 | `plugin/skill/orq/SKILL.md`, `references/contrato-worker.md` | Alterar | Quando propor Tarefa; computer use nos workers da conversa (D-003) | (geral) | 46 | U5 | 3 | "Instalar a skill" depois |

**Total:** 53 itens (48 + 7.1 + 11.1 + 44.1 + 2 da U0); a U5 sai daqui para o `/slice`.

### Unidades

| # | Unidade | Requisitos | Depende de | Paralela com | Onda | Como o Marcus confere |
|---|---|---|---|---|---|---|
| U0 | Prova do Domínio | A-C1, A-C2, A-C5 | Marcus com o Domínio aberto | todas | 0 | Itens 0.1 e 0.2 com o Domínio aberto; Win+L com o 0.2 rodando |
| U1 | Computer use ligado numa sessão | C1-C4, C8-C10, R1 (só "Sempre permitir"), R2-R4, R7-R10 | nada | U3 | 1 | Liga numa conversa, põe a Calculadora em Sempre permitir nos Ajustes, pede uma conta, vê as ações; tenta `cmd` e a janela do Houdini |
| U3 | Tarefas sem computer use | T1-T10, T12, T13, R5 | nada | U1 | 1 | "Downloads novos" em 2 min, fecha a janela, confere o histórico e a notificação |
| U2 | Aprovação, workers e vez do mouse | C5-C7, C11-C13, S1, S2 | U1 | U3 | 2 | AT-C05 a AT-C08, AT-C10, AT-C14 a AT-C18 |
| U4 | Tarefa com computer use | T11, R1 (lista da Tarefa), R4 (campo da Tarefa), R6 | U0, U2, U3 | U5 | 3 | AT-T10 a AT-T12, AT-T14 |
| U5 | Orquestrador propõe Tarefa | T14 | U3 (U2 para o texto do computer use) | U4 | 3 | AT-T16, por `/slice` |

### Arquivos compartilhados entre unidades

| Arquivo | Unidades | Regra |
|---|---|---|
| `sessoesDoApp.ts` (+ teste) | U1, U2, U3, U4 | U1: linha e despacho; U3: `abrirTarefa` e o papel (bloco novo, sem tocar o da U1); U2 e U4 depois das duas integradas |
| `catalogo.ts` | U1, U3 | Cada uma acrescenta os próprios campos ao `RegistroDeSessao` |
| `protocolo.ts`, `ipc.ts`, `preload/index.ts`, `estado.ts`, `index.ts`, `bandeja.ts`, `preferencias.ts`, `estilo.css`, `electron-builder.yml`, `App.tsx` | U1, U3 (e U2) | Só acréscimo, em blocos próprios; a U3 integra depois da U1 e resolve o merge |
| `computer/central.ts`, `computer/aprovacoes.ts` | U1 (cria a central), U2 (cria aprovações; `aprovar`, `vez`, `soltar`), U4 (política `tarefa`) | Ondas diferentes, nunca em paralelo. A U5 não toca nesses arquivos: o comando dela fica em `canal/workers.ts`, que nenhuma outra unidade altera. Assim U4 e U5, paralelas na onda 3, não dividem arquivo de `app/src/main` |
| `gancho.cjs`, `ganchos.ts`, `ganchos.test.ts` | U1 (item 11.1, caminhos protegidos e `decidirTrava`), U2 (item 37, `regraDoMcp`) | Ondas diferentes; a U2 acrescenta a regra do MCP dentro da lista fechada do worker (`decidirGate`), sem mexer no `decidirTrava` nem na regra do caminho |
| `computer/selo.ts` | U1 (item 7.1, cria; "Sempre permitir" e Parar), U4 (item 44.1, usa nas Tarefas) | Ondas diferentes; a U4 só chama `gravarSelo`/`lerSelo` com o campo `tarefas`, que o formato já tem desde a U1 |
| `tarefas/armazem.ts`, `tarefas/relogio.ts`, `tarefas/execucao.ts` | U3 (cria), U4 (itens 44 e 44.1) | Ondas diferentes |
---

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| (geral), no `claude-opus-5-5` | todos | Não há especialista em Electron nem em PowerShell entre os agentes do projeto. Os arquivos seguem padrões que já existem (`lancador.ts` para a pasta por hash, `catalogo.ts` para o armazém, `criarDecisoes` para pendências, `canal.ts` para o protocolo). O Codex não serve aqui: cada unidade mexe em tipos compartilhados e na linha do `claude`, que precisa do contexto do projeto |

---

## Testes de premissa

Rodados neste PC em 09/12/2026, só leitura no que é do Marcus, com o servidor do protótipo **sem**
`HOUDINI_COMPUTER_MOUSE` (log na pasta temporária da sessão, fora do repositório).

### Campo de senha (R3, A-C5 na web)

**Como:** `prototipos/houdini-computer/bateria/login.html` (usuário, senha `type="password"`, botão que mostra só o
**tamanho** do que chegou) aberto com `start` no navegador padrão (Vivaldi, aba nova). Cliente `cliente-mcp.mjs`:
`list_apps`, `get_app_state` no `vivaldi`, `set_value` e `type_text` no campo de senha com textos fictícios
(`ficticio1`, `ficticio2`, nenhum é senha), `set_value` no usuário, `click` em Entrar e `get_app_state` de novo.

| Passo | Resultado |
|---|---|
| `get_app_state` (2,0 s, 5.993 caracteres) | `131 editar Senha, Value: [redacted]`; o campo de usuário, vazio, sai sem `Value`. Como "senha" não está na lista de termos do runtime (`password`, `passcode`, `secret`, `pin`...), quem marcou foi o `IsPassword` da UI Automation: **o Chromium expõe o campo como senha** |
| `set_value` no campo de senha | **Aceito** (`setValue por accessibility`, 336 ms). Depois de Entrar, a página mostrou "senha com 9 caractere(s)": **o runtime escreveu no campo de senha** |
| `type_text` no campo de senha | Recusado, mas pelo motivo errado: "accepts text only as keys, which go only to the window in front" (a regra do primeiro plano). Em app que não é Chromium, o runtime recusa por ser sensível (`runtime.ps1:1177-1179`); no Chromium ele sai antes dessa conferência (`:1176`) |
| `set_value` no usuário e `click` em Entrar | Aceitos, em segundo plano |
| Grupo real (`real_type_text`, `screen_type`, `real_paste_text`) | Não testado (mouse desligado, como pedido). Pelo código, nenhum dos dois scripts confere o foco: `tela.ps1` não tem `IsPassword`, e o `Send-OrcaText` do runtime digita no foco |

**Conclusão:** a detecção funciona na web (A-C5 confirmada para o Chromium); a recusa **não** existe no runtime para
`set_value` nem para o grupo real. R3 fica no servidor (Decisão 132), com o `[redacted]` da árvore para as ações por
elemento e o `focoEhSenha` no `tela.ps1` para a digitação no foco. O AT-C12 do build usa esta mesma página. O Domínio
(tela de login) fica para a U0.

### Tela bloqueada (R6, A-C2): pelo código e pela documentação

A tela do Marcus não foi bloqueada. O que o código faz hoje:

| Peça | O que usa | Com a estação bloqueada (documentação e comportamento conhecido) |
|---|---|---|
| Captura do monitor (`tela.ps1`) | `GetDC(0)` + `BitBlt` (`tela.ps1:84-86`) | A área de trabalho do usuário deixa de ser a de entrada (passa a `Winlogon`); o `BitBlt` da tela falha ou devolve preto. **A confirmar na U0** se é erro ou imagem preta, porque o servidor precisa distinguir de uma tela de fato escura |
| Captura de janela | `PrintWindow` (`tela.ps1:87`) | Pode ainda devolver o conteúdo de algumas janelas (o app desenha no DC pedido) e preto em outras (conteúdo por GPU, como o Chromium). Não serve de detector |
| Mouse e teclado (`tela.ps1`, `runtime.ps1`) | `SendInput`, `SetCursorPos`, `SetForegroundWindow` | A documentação do `SetCursorPos` exige que a área de trabalho de entrada seja a atual e manda conferir com `OpenInputDesktop`; o `SendInput` é bloqueado sem dizer por quê (a documentação avisa que nem o retorno nem o `GetLastError` indicam o bloqueio por UIPI). Conclusão: entrada descartada em silêncio, o pior caso para um agente |
| Árvore (`runtime.ps1`) | UI Automation entre processos | Não depende da área de entrada; pode continuar lendo e até invocando em segundo plano. **A conferir na U0**: se sim, a Tarefa com tela bloqueada poderia rodar só em segundo plano, mas R6 (trava fixa) manda não começar, e o desenho segue R6 |
| Detecção hoje | Nenhuma: nem `OpenInputDesktop`, nem `WTSQuerySessionInformation` em `tela.ps1` ou `runtime.ps1` | - |

**Como detectar (Decisão 141):**
- `OpenInputDesktop(0, false, DESKTOP_READOBJECTS)` + `GetUserObjectInformation(UOI_NAME)`: o nome `Default` libera;
  falha ou outro nome (`Winlogon`, a tela segura do UAC e do Ctrl+Alt+Del) → "tela bloqueada". A Microsoft indica o
  `OpenInputDesktop` para saber se a área atual é a de entrada.
- `WTSQuerySessionInformation(WTS_CURRENT_SESSION, WTSSessionInfoEx)` → `WTSINFOEX_LEVEL1.SessionFlags`
  (`WTS_SESSIONSTATE_LOCK` = 0, `UNLOCK` = 1; invertidos no Windows 7 e Server 2008 R2 por defeito, segundo a própria
  documentação). Fica como segunda leitura no log do item 0.2, não como trava.
- No app: `powerMonitor` `lock-screen`/`unlock-screen` (das notificações `WTS_SESSION_LOCK`/`UNLOCK`) e
  `getSystemIdleState(1) === 'locked'`.

**Teste real (item 0.2 da U0, no escritório):** rodar `sessao-bloqueada.ps1`, apertar Win+L, esperar 30 s, desbloquear,
ler o arquivo. Fecha A-C2 se: o nome sai de `Default` para outro (ou o `OpenInputDesktop` falha) durante o bloqueio; a
captura falha ou sai toda preta; o `SendInput` de movimento zero devolve 0 ou é descartado. Se o nome não mudar, R6 passa
para o `WTSSessionInfoEx` e o desenho muda só dentro do `tela.ps1`.

Fontes: [OpenInputDesktop](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-openinputdesktop),
[SetCursorPos](https://learn.microsoft.com/bs-latn-ba/windows/win32/api/winuser/nf-winuser-setcursorpos),
[Desktops](https://learn.microsoft.com/en-us/windows/win32/winstation/desktops),
[WTSINFOEX_LEVEL1_W](https://learn.microsoft.com/en-us/windows/win32/api/wtsapi32/ns-wtsapi32-wtsinfoex_level1_w),
[WTSINFOEXW](https://learn.microsoft.com/en-us/windows/win32/api/wtsapi32/ns-wtsapi32-wtsinfoexw).

### Premissas depois desta rodada

| ID | Situação |
|---|---|
| A-C1 | Aberta, U0 (item 0.1) |
| A-C2 | Aberta, U0 (item 0.2); detecção desenhada |
| A-C3, A-C4 | Confirmadas (DEFINE) |
| A-C5 | **Web: confirmada** (Chromium marca `IsPassword`). Domínio: U0 |
| A-C6 | Aberta; K1 fica fora desta entrega |
| A-C7 | Aberta; teste no build (`execucao.test.ts` com o gancho real no aceite AT-T04) |
| A-C8 | Aberta; a API está confirmada pelo Context7, o teste é com o instalador (AT-T08, AT-T09) |
| A-C9 | Confirmada (DEFINE) |
| Nova: A-C10 | O `claude` passa ao servidor stdio o próprio ambiente (Context7, `debug-your-config`): confirmada na documentação; o `${}` no `env` cobre o `CLAUDE_CODE_MCP_ALLOWLIST_ENV` |

---

## Plano de testes

| Nível | O que | Onde | Quando |
|---|---|---|---|
| Unitário (vitest) | `@shared/tarefas` (cron, próximos, decidir, motivo da perda, resultado, texto da notificação), armazém (com o vigia), relógio (com as puladas notificadas) e execução com relógio e sessões falsas, login item com API falsa, aprovações, vez do mouse, estado em disco (vigia, hash, abertura pelo selo), selo (com `safeStorage` falso), ações, pasta (recópia da cópia alterada, fonte diferente do hash do build, recópia de fonte alterada depois da conferência sem `rename`, `mcp-<hash>.json` alterado regravado), preferências (vigia do campo), `argumentosDoClaude` com e sem computer use, `--settings` com as regras do computer use (conferido e regravado na geração e em `<userData>\computer\`; gancho deste build ao lado), gancho (caminhos protegidos, com a base do serviço; orquestrador com computer use faz `git push` e passa), `arquivoNaRegra` | `app/src/**/*.test.ts` | Cada unidade; `npm run check` |
| Unitário (node --test) | Servidor com runtime e canal falsos: cada trava, ordem das conferências, nada ao runtime quando recusa, JSONL, cache sem app, catraca do `estado.json`, foco de senha nas teclas, clique direito, item "Colar" e arrasto, caminhos protegidos, conferência dos `.ps1`, instrução por papel; `travas.mjs` | `app/scripts/houdini-computer/*.test.mjs` | Cada unidade; `npm test` |
| Aceite automático | AT-C01 a AT-C04 (linha, JSON, catálogo, `/mcp`); AT-C09, AT-C15; AT-T01 a AT-T03, AT-T06, AT-T07, AT-T13, AT-T15 | `app/test/aceite/computer.test.ts`, `tarefas.test.ts` (`npm run aceite -- computer`, `-- tarefas`) | Fim de cada unidade (gastam cota: abrem o `claude` real) |
| Ao vivo (passo a passo no app) | AT-C05 a AT-C08, AT-C10 a AT-C14, AT-C16 a AT-C19 (Calculadora, Bloco de Notas, Excel, `login.html`); AT-T04, AT-T05, AT-T08 a AT-T12, AT-T14, AT-T17; SC4 (5 dias) | Marcus, com o roteiro no relato da unidade | U1, U2, U3, U4 |
| Regressão | SC7: `npm run check`, `node --test plugin/skill/orq/scripts`, `node --test prototipos/houdini-computer`, `npm run aceite:terminal` | - | Antes de integrar cada unidade |
| Premissas | Itens 0.1 e 0.2 | Escritório | U0, antes da U4 |

---

## Tratamento de erros

| Situação | O que acontece |
|---|---|
| Sem `node` | Chave desabilitada com o motivo; Tarefa com computer use recusada ao salvar |
| Cópia da pasta do servidor falhou | A sessão abre **sem** o MCP e o cabeçalho diz "computer use não subiu: <motivo>" (nunca impede a conversa) |
| `estado.json` ilegível | O servidor trata como `pararTudo: true` (falha fechada) e registra |
| `estado.json` mudado fora do app | Se só aperta, vale. Se afrouxa e o app não confirma o hash, o servidor fica com a visão restrita e registra `C10` "estado mudado fora do Houdini". O app regrava tudo da memória, escreve no log e notifica (Decisão 147) |
| `appsSemprePermitidos` do `orquestrador.json` mudado fora do app | Com o app aberto, o vigia volta o campo ao valor da memória. Na abertura, vale a lista do selo: app novo vira cartão pendente, com aviso (Decisão 151) |
| `tarefas.json` mudado com o app fechado (U4) | Na abertura, cada Tarefa que não bate com o selo fica pausada com `aReconfirmar`, com aviso e linha no log, até o Marcus reconfirmar (Decisão 151) |
| Selo ausente, estragado ou sem `safeStorage` | Todos os terminais vivos ficam parados, todo "Sempre permitir" vira pendência e toda Tarefa fica a reconfirmar, com aviso. Na primeira abertura de verdade não há nada disso, e o app só grava o selo |
| Cópia do servidor diferente da fonte | Recopiada na abertura da sessão, com linha no log (Decisão 152) |
| Fonte instalada diferente do hash do build | Computer use desligado até reinstalar; a chave diz "a instalação do computer use foi alterada; reinstale o Houdini" |
| Fonte alterada depois da conferência da execução (a recópia não bate com o hash do build) | Nada é renomeado; a sessão abre sem o MCP, com "computer use não subiu: a instalação do computer use foi alterada; reinstale o Houdini", notificação e log; a chave passa a mostrar o mesmo até reinstalar (Decisão 152) |
| `mcp-<hash>.json`, `--settings` com as regras ou gancho deste build alterados | Regravados com o conteúdo esperado na abertura da sessão, com linha no log (Decisão 152) |
| `gancho.cjs` instalado diferente de `__GANCHO_HASH__` | A sessão abre sem o MCP, com o mesmo aviso da fonte alterada |
| Não deu para conferir ou regravar o `--settings`, o gancho ou o `--mcp-config` (inclusive serviço subindo ou de outra versão sem a variante com as regras) | A sessão abre sem o MCP e o cabeçalho diz "computer use não subiu: <motivo>"; nunca o MCP sem as barreiras 1 e 2 |
| `runtime.ps1` ou `tela.ps1` mudado com a sessão viva | O servidor recusa toda ação com `C10` e "a cópia do computer use foi alterada; reabra a sessão" |
| Canal sem resposta (app fechado) | "o Houdini está fechado; nada foi enviado" (aprovação nova e vez); aprovados em cache seguem no segundo plano |
| Runtime caiu no meio | Como no protótipo: erro na chamada, sem repetir; a linha diz `erro` |
| `tarefas.json` ilegível | O app guarda uma cópia `tarefas.json.estragado-<data>`, abre com a lista vazia e avisa na tela Tarefas; o relógio não roda até o Marcus ver o aviso |
| Projeto da Tarefa sumiu | Disparo `falhou` com "o projeto não está mais na lista" |
| Duas instâncias (login item + clique) | A instância única já existente (`index.ts:85`) recebe e só mostra a janela |

---

## Segurança

- Ficha nunca em disco; `mcp-<hash>.json` só com `${}`.
- O `estado.json`, o `orquestrador.json` e o `tarefas.json` ficam na pasta de dados, que o agente alcança. A proteção
  está na Decisão 147 e na seção "Proteção do estado":
  1. `permissions.deny` de `Edit(...)` nas sessões com computer use (cobre `Write` e `NotebookEdit`);
  2. o gancho negando Bash, PowerShell e escrita que citem os caminhos;
  3. o servidor recusando levar um caminho protegido a um app aprovado;
  4. a catraca no servidor e o vigia (`fs.watch`) que regrava todos os campos da memória.

  O servidor também ignora entradas de `semprePermitidos` que estejam na lista negada ou nos protegidos. A base do
  serviço em `%LOCALAPPDATA%` (a cópia do servidor e todas as gerações, com o `--settings` e o gancho) e a pasta
  instalada entram nos caminhos protegidos.
- Modelo de ameaça declarado (Decisão 150): protege contra erro do agente, injeção vinda do que o computer use lê e o
  agente afrouxando as próprias travas pelos caminhos comuns; não protege contra código malicioso com o usuário do
  Marcus ("Risco aceito").
- Na abertura, nada que afrouxa vem do disco: `atalhos` vazio, `pararTudo`/`parados` e "Sempre permitir" do selo
  cifrado, Tarefas alteradas pausadas (Decisão 151).
- A cópia do servidor é conferida a cada sessão contra o hash do build, inclusive o que a recópia traz antes do
  `rename`. O `--mcp-config`, o `--settings` com as regras e o gancho são conferidos e regravados se diferirem a cada
  abertura e retomada. O servidor confere os `.ps1` a cada chamada (Decisão 152).
- A lista fechada do gancho continua só no worker; o orquestrador com computer use mantém `git push`, merge e release.
- R3 vale para tudo o que escreve no foco, inclusive tecla de caractere e atalho de colar (Decisão 132).
- Toda recusa antes do runtime; o `tela.ps1` reconfere o alvo no último instante.
- `--allowedTools` só para `mcp__houdini-computer__*` e só no papel `tarefa`.
- Capturas não vão a disco; texto de campo sensível redigido no registro.

---

## Riscos e pontos ainda não testados

| Risco | Efeito | Mitigação |
|---|---|---|
| Domínio elevado (A-C1) | Nenhuma entrada chega (UIPI) | U0 antes da U4; se elevado, o Domínio sai do computer use até o escritório decidir rodar sem elevação |
| Domínio por área remota | R3 cego na janela remota; o que roda do outro lado escapa da lista negada | Aprovação pelo título (Decisão 148), aceita pelo Marcus; a instrução do servidor proíbe digitar senha |
| Agente disfarça o caminho no texto (concatenação, variável montada) ou chega à pasta de dados por cliques | As barreiras 1 a 3 da Decisão 147 não veem | A catraca no servidor não aceita o que afrouxa sem o hash do app, e o vigia regrava da memória (barreira 4). Com o app fechado, o selo decide na abertura (Decisão 151) |
| Corrida entre a escrita alheia no `estado.json` e a regravação do app | Uma ação lida no meio | A catraca vale antes do vigia: o servidor pergunta ao app antes de aceitar o que afrouxa |
| Defender/AMSI com `.ps1` copiado para `%LOCALAPPDATA%` | Runtime bloqueado | O runtime é o do commit do Orca que já evita o falso positivo; passo a passo no app instalado da U1 |
| Nome `houdini-computer` igual num `.mcp.json` do Marcus | Qual servidor vale fica indefinido | O app procura o nome em `~/.claude.json` e no `.mcp.json` do projeto na abertura e avisa no cabeçalho |
| Catálogo cheio de sessões de Tarefa | Conversas somem da lista | Teto de 5 encerradas por programada |
| `PrintWindow` devolve imagem com a tela bloqueada | O agente "vê" e acha que pode agir | A trava R6 é pela área de entrada, não pela captura |
| `GetLastInputInfo` (S1) confunde a entrada do agente | Esperas à toa | Comparar com o tique da própria entrada (Decisão 146) |
| Horário perdido com o relógio do Windows mudado | Disparos estranhos | `decidirDisparos` ignora `conferidoAte` no futuro (volta para `agora`) |
| Desinstalar sem o `.nsh` | Entrada órfã no `Run` | Item 30 |
| A-C7 falsa (sem `PermissionRequest` sem ninguém) | Tarefa espera até o tempo máximo | R5 já encerra; o aceite AT-T04 mede |
| U1 e U3 em paralelo nos mesmos arquivos | Conflito de merge | Tabela "Arquivos compartilhados"; U3 integra depois da U1 |

---

## Risco aceito

O texto abaixo é para o Marcus ler e aceitar. Ele vem da Decisão 150.

**O que o Houdini segura.** O agente que erra, o agente que leu numa página ou num documento uma instrução para fazer
outra coisa e o agente que tenta soltar as próprias travas pelos caminhos normais dele: gravando um arquivo, rodando
um comando no terminal ou digitando num app que você aprovou. Em todos esses casos, a ação é recusada antes de
acontecer, ou a mudança é desfeita e você é avisado.

**O que o Houdini não segura.** O agente roda com o seu usuário do Windows, o mesmo do Houdini. Um programa feito de
propósito para isso, rodando com o seu usuário, consegue no fim mexer nos arquivos do Houdini: decifrar o selo pelo
Windows, reescrever o próprio Houdini instalado ou trocar a cópia do servidor por uma versão sem trava. Para impedir
isso, o agente teria de rodar com outro usuário do Windows, e o computer use precisa da sua tela, do seu mouse e das
suas janelas, que são de um usuário só. Esse caso fica de fora.

**O que isso quer dizer no dia a dia.** Não rode no computador programas que você não conhece. O risco aqui é o mesmo de
qualquer programa instalado com o seu usuário: ele já poderia ler os seus arquivos e as suas senhas salvas sem passar
pelo Houdini.

**Pontos pequenos que também ficam de fora:**

| Ponto | Por que fica |
|---|---|
| "Colar" por um menu que o app desenha sem expor à acessibilidade do Windows (UI Automation), ou por um botão de colar só com ícone, com o foco num campo de senha | O Houdini só reconhece o item de menu pelo nome que o Windows informa. O agente ainda é proibido de digitar senha pela instrução do servidor, e o clique direito e as teclas de menu já são recusados no campo de senha |
| Campo de senha que não se declara como senha para o Windows | Sem a marca `IsPassword`, o campo é igual a qualquer outro. O Chromium se declara (teste de premissa); o Domínio a U0 confere |
| Área de trabalho remota (Decisão 148) | O que aparece na janela remota é imagem. A trava de senha fica só na instrução, e a lista negada não alcança a máquina remota. Você já aceitou isso ao escolher aprovar pelo título |
| Repor uma cópia antiga do selo com o Houdini fechado | O selo não pode ser forjado, mas uma cópia guardada antes pode ser posta de volta. Ela só devolve um estado que você mesmo aprovou naquela época. O caso ruim é um Parar dado depois da cópia e ainda com a sessão viva: ele se perderia na próxima abertura. Para isso, o agente teria de guardar o selo numa sessão e repô-lo depois, com o Houdini fechado, e numa sessão com computer use as barreiras 1 e 2 recusam tocar no `selo.bin`. Fechar de vez exigiria um lugar que o seu usuário do Windows não consegue reescrever |
| Trocar a configuração no instante em que a sessão abre | A cada abertura, o Houdini confere e conserta a cópia do servidor, o arquivo que diz qual servidor rodar, as regras da sessão e o gancho (Decisão 152). Entre essa conferência e o momento em que o Claude Code lê os arquivos passam milissegundos. Só um programa que reescreva esses arquivos sem parar, à espera de uma abertura, acerta essa janela. Fechar de vez exigiria um lugar que o seu usuário do Windows não consegue reescrever |
| Outra sessão, sem computer use, mexendo nas regras de uma sessão com computer use já aberta | As sessões sem computer use não têm as barreiras 1 e 2, e a pasta das regras está ao alcance delas. Se uma delas editar o gancho ou as regras enquanto a sessão com computer use está aberta, as barreiras 1 e 2 dessa sessão podem cair até ela ser reaberta, quando tudo é conferido de novo. O que continua valendo: o servidor já rodando com as travas dele na memória (a lista negada, a aprovação por app, o campo de senha, a tela bloqueada), a conferência dos `.ps1` a cada ação, a catraca e o vigia do estado, e o selo na abertura. A própria sessão com computer use não consegue fazer isso, porque as barreiras 1 e 2 recusam tocar nessas pastas |
| Tarefas sem computer use entre a U3 e a U4 | O selo das Tarefas entra na U4. Até lá, uma Tarefa roda como uma conversa comum, que pede permissão para o que não é liberado e, sem ninguém olhando, fica em "precisa de você" |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 09/12/2026 | Claude (worker) | Versão inicial: Decisões 126 a 146, testes de premissa do campo de senha e da tela bloqueada |
| 1.1 | 09/12/2026 | Claude (worker) | Correções da avaliação 1: proteção do estado em quatro barreiras (Decisão 147); R3 nas teclas de caractere e de colar; pulada com o motivo real e notificada pelo relógio; instrução do servidor por papel (Decisão 149); U5 fixa em `workers.ts` e regra do `central.ts`; caminho do painel da sessão; área remota pelo título, decidida pelo Marcus (Decisão 148) |
| 1.2 | 09/12/2026 | Claude (worker) | Correções da avaliação 2: modelo de ameaça declarado (Decisão 150) e seção "Risco aceito"; selo cifrado do app decide a abertura (`atalhos` vazio, `pararTudo`/`parados` do selo, "Sempre permitir" novo como pendência, Tarefa alterada pausada até reconfirmar, Decisão 151); cópia do servidor conferida a cada sessão contra o hash do build, e `.ps1` conferidos pelo servidor (Decisão 152); lista fechada do gancho só no worker, com o teste do `git push` do orquestrador; R3 no clique direito, no item "Colar" e no arrasto; `'computer'` em `SECOES_DO_PAINEL`/`PAINEL_PADRAO`; `arquivoNaRegra` para arquivo único; regra só `Edit(...)` (a `Write(...)` não casa); `NotebookEdit` pelo `notebook_path` |
| 1.3 | 09/12/2026 | Claude (worker) | Correção da avaliação 3, item 1 (D-001: só esse ponto), na Decisão 152: `montarMcpConfig` confere e regrava o `mcp-<hash>.json` a cada abertura e retomada, fora do "nunca regrava" do `gravarNaGeracao`; a recópia confere cada arquivo contra o hash do build antes do `rename`, e a fonte alterada desliga o computer use da sessão com aviso e log; a base do serviço inteira em `CAMINHOS_PROTEGIDOS`, o `--settings` com as regras e o gancho deste build (`__GANCHO_HASH__`) conferidos e regravados a cada abertura, e dentro do app a variante com computer use em `<userData>\computer\`; nunca o MCP sem as barreiras 1 e 2; testes em `pasta.test.ts`, `ganchos.test.ts`, `travas.test.mjs` e `sessoesDoApp.test.ts`; dois pontos novos em "Risco aceito" |

## Próximo passo

1. U0 no escritório (itens 0.1 e 0.2); se o Domínio for por área remota, anotar os títulos das janelas (Decisão 148).
2. Build por `executar-por-unidade`: onda 1 (U1 e U3), onda 2 (U2), onda 3 (U4); U5 por `/slice` depois da U3.
