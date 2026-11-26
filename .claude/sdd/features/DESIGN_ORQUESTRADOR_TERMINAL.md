# DESIGN: Orquestrador Terminal

> Desenho técnico da segunda etapa do app: sessões em terminais próprios, de verdade, com workers também dentro do app.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR_TERMINAL |
| **Data** | 23/11/2026 |
| **Autor** | Claude, em sessão com o Marcus |
| **DEFINE** | [DEFINE_ORQUESTRADOR_TERMINAL.md](./DEFINE_ORQUESTRADOR_TERMINAL.md) |
| **Etapa anterior** | [DESIGN_ORQUESTRADOR_APP.md](./DESIGN_ORQUESTRADOR_APP.md), construída e commitada em `feat/orquestrador-app` (relatório em `.claude/sdd/reports/BUILD_REPORT_ORQUESTRADOR_APP.md`) |
| **Repositório / Camada** | `orquestrador` / `app/` (processo de fundo, ponte e telas) e `plugin/skill/orq/` (skill e script) |
| **Status** | Construído (ver BUILD_REPORT) |
| **Quem faz o build** | A sessão de build configurada pelo Marcus: `/workflow:build` no modelo `claude-opus-5-5`, com revisão final no mesmo modelo. As telas ficam com a própria sessão de build (a regra `frota-ia` não tem mais o Antigravity) |

Nenhum ponto a esclarecer veio do DEFINE, e nenhum foi criado aqui.

**O que este desenho muda no anterior.** As Decisões 2 (o app fala com o Orca só pelo CLI) e 4 (a conversa vem de `agent read`) do desenho anterior passam a valer só para as sessões do Orca. As sessões abertas pelo app rodam no próprio app. Todo o resto do desenho anterior continua valendo.

---

## Visão geral

```text
┌──────────────────────────── APP ORQUESTRADOR (Electron) ────────────────────────────┐
│ TELAS (React, sem acesso ao sistema)                                                │
│   Conversas ── lista │ centro: TERMINAL (sessão do app) ou chat (sessão do Orca)    │
│   Quadro · Fluxo ── como hoje, com sessões das duas origens                         │
│          ▲ estado + bytes do terminal        │ teclas, tamanho, ações               │
│          │ (ponte estreita e tipada)         ▼                                      │
│ MOTOR (processo de fundo, Node)                                                     │
│   terminais ── node-pty: abre, escreve, redimensiona, encerra; espelho da tela      │
│   ganchos ──── recebe os eventos do Claude Code e calcula o estado de cada sessão   │
│   canal ────── pipe local: comandos do orquestrador (workers) e eventos dos ganchos │
│   sessões ──── junta sessões do app e do Orca num retrato só                        │
│   guarda ───── sessões do app em disco, para listar e retomar                       │
│   bandeja ──── segundo plano, reabrir, sair                                         │
│   (já existentes) orca · registro · avisos · estado                                 │
└───────┬───────────────────────┬──────────────────────────┬──────────────────────────┘
        │ node-pty              │ pipe local               │ orca.exe (CLI)
        ▼                       ▼                          ▼
  claude / codex          orq.mjs worker ...          ORCA (opcional)
  um processo por         chamado pelo orquestrador   sessões que já vivem lá,
  terminal do app         de dentro do terminal dele  mostradas como chat
        │
        └── ganchos do Claude Code ──▶ gancho.cjs ──▶ pipe local
```

O app passa a ser dono das sessões que ele abre. O Orca vira opcional: se estiver aberto, as sessões dele aparecem como hoje.

---

## O que o teste do design provou (23/11/2026)

| Premissa | Teste | Resultado |
|---|---|---|
| A-T1 | `node-pty` 1.1.0 carregado pelo Electron 45.4.1 do app, abrindo `claude.exe` numa pasta de rascunho | Passou: binário pronto para `win32-x64`, sem compilar. Tela em 0,8 s, com cor; pedido digitado respondido em 1,5 s; redimensionar funcionou |
| A-T4 | Sessão aberta a partir de outra sessão do Claude Code | Observado: "Transcript saving is off — inherited CLAUDE_CODE_CHILD_SESSION marker". O app precisa limpar o ambiente |
| A-T5 | Pasta nova | Observado: a tela "Is this a project you created or one you trust?" começa em "No, exit". Enter encerra o Claude Code com código 1 |
| A-T8 | `orca agent list` sem nenhuma variável `ORCA_*` | Passou: 17 sessões |
| - | Seta para baixo enviada por código na tela de confiança (`\x1b[B`) | Não moveu a seleção. Irrelevante para o app: ali quem digita é o Marcus |
| A-T2, A-T3, A-T6, A-T7 | Ganchos por `--settings`, retomada, pedido como argumento, canal a partir do shell do agente | Não testados: passo 0 do build |

Opções conferidas no `claude --help` da versão 2.1.330: `--session-id <uuid>`, `-r, --resume [id]`, `--fork-session`, `--settings <arquivo-ou-json>`, `--permission-mode <modo>`, `-n, --name`, e o pedido como argumento posicional.

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Terminais | Único ponto que usa o `node-pty`: abre, escreve, redimensiona, encerra, limpa o ambiente | `app/src/main/terminais/gerente.ts` |
| Espelho | Um terminal sem tela por sessão (`@xterm/headless`), para devolver a tela inteira ao trocar de conversa e ler o texto da tela | `app/src/main/terminais/espelho.ts` |
| Ganchos | Monta o `--settings` com os ganchos, recebe os eventos e calcula o estado | `app/src/main/terminais/ganchos.ts`, `app/scripts/gancho.cjs` |
| Sessões do app | Catálogo em disco: o que foi aberto, onde, com que id do Claude Code, se pode retomar | `app/src/main/terminais/catalogo.ts` |
| Canal local | Servidor de pipe com fichas por terminal: eventos de gancho e comandos de worker | `app/src/main/canal/servidor.ts`, `app/src/main/canal/workers.ts` |
| Worktrees | Cria e remove a worktree de um worker | `app/src/main/canal/worktrees.ts` |
| Bandeja | Ícone, menu, segundo plano, instância única, sair com confirmação | `app/src/main/bandeja.ts` |
| Sessões (junção) | Sessões do app e do Orca no mesmo retrato | `app/src/main/estado.ts` (alterado), `app/src/shared/protocolo.ts` (alterado) |
| Tela do terminal | `@xterm/xterm` no centro da conversa | `app/src/renderer/src/telas/TerminalDaSessao.tsx` |
| Script do orquestrador | Comandos `worker ...` | `plugin/skill/orq/scripts/orq.mjs`, `plugin/skill/orq/scripts/canal.mjs` |
| Skill | Instruções para abrir workers pelo app | `plugin/skill/orq/SKILL.md`, `references/contrato-worker.md` |

---

## Decisões

### Decisão 13: O app roda o agente num terminal próprio, com `node-pty` e `@xterm/xterm`

| Atributo | Valor |
|---|---|
| **Status** | Aceita (escolha do Marcus) |
| **Data** | 23/11/2026 |

**Contexto:** o Marcus quer um terminal de verdade no lugar do chat. O CLI do Orca só entrega texto; a transmissão do Orca exige pareamento e protocolo não documentado.

**Escolha:** o processo de fundo abre `claude.exe` com `node-pty` (ConPTY) e as telas desenham com `@xterm/xterm` e `@xterm/addon-fit`. Um processo por sessão. É a mesma dupla que o Orca usa.

**Motivo:** provado na máquina do Marcus, sem compilar nada; dá cor, cursor, menus e digitação direta sem interpretar a tela.

**Alternativas rejeitadas:**
1. Canal de transmissão do Orca: terminal da mesma sessão do Orca, mas com pareamento e protocolo que pode quebrar a cada atualização.
2. Tela por leitura do CLI: sem cor, com atraso de 1 s.

**Consequências:** as sessões do app não existem no Orca. Fechar o app de verdade encerra os processos (Decisões 17 e 18).

---

### Decisão 14: O estado da sessão vem dos ganchos do Claude Code

| Atributo | Valor |
|---|---|
| **Status** | Aceita, condicionada ao passo 0 |
| **Data** | 23/11/2026 |

**Contexto:** sem o Orca, ninguém informa se a sessão está trabalhando, esperando ou parada. A lista, o Quadro, o Fluxo e as notificações dependem disso.

**Escolha:** cada terminal é aberto com `--settings <arquivo>` contendo ganchos que chamam `node app/scripts/gancho.cjs`. O script lê o JSON do gancho na entrada padrão e o repassa ao canal local, com a ficha do terminal que recebeu por variável de ambiente.

| Gancho | Efeito no app |
|---|---|
| `SessionStart` | Guarda o id da sessão do Claude Code e o caminho da transcrição. Com origem `clear`, o terminal perde o vínculo com a task (AT-T14) |
| `UserPromptSubmit`, `PreToolUse`, `PostToolUse` | Estado `working` |
| `Notification` | Estado `waiting` (pedido de permissão ou menu) |
| `Stop` | Estado `done` |
| `SessionEnd` e saída do processo | Sessão encerrada |

O gancho nunca bloqueia o agente: sai com código 0 em até 300 ms, com ou sem o app respondendo.

**Motivo:** é o mecanismo oficial e o mesmo que o Orca usa; não depende de interpretar a tela.

**Alternativas rejeitadas:**
1. Ler o estado pela saída do terminal: frágil a cada mudança de desenho do Claude Code.
2. Vigiar a transcrição: não informa pedido de permissão.

**Consequências:** o passo 0 confirma, com a documentação atual e um teste real, os nomes dos ganchos, o formato de entrada e se `--settings` soma aos ganchos que o Marcus já tem. Se algum gancho não existir, o estado correspondente vem do espelho da tela (o leitor de menu que já existe em `shared/menu.ts`).

---

### Decisão 15: A tela mora no processo de fundo; a janela só desenha a sessão escolhida

| Atributo | Valor |
|---|---|
| **Status** | **Substituída** pela Decisão 92 de [DESIGN_SERVICO_DE_TERMINAIS.md](./DESIGN_SERVICO_DE_TERMINAIS.md) (feature ATUALIZAR_SEM_FECHAR, D-001): a tela mora no serviço de terminais, e o app guarda uma cópia que continua de onde o retrato parou. Marcada na U4 ([SLICE_ATUALIZAR_SEM_FECHAR_4.md](./SLICE_ATUALIZAR_SEM_FECHAR_4.md)) |
| **Data** | 23/11/2026 |

**Contexto:** o Marcus alterna entre conversas, e a janela pode estar fechada com o agente trabalhando (M4, M10).

**Escolha:** para cada terminal, o processo de fundo mantém um espelho (`@xterm/headless`, 5.000 linhas de rolagem) alimentado pela saída do processo. Ao abrir uma conversa, a janela pede o retrato (`@xterm/addon-serialize`), escreve no `@xterm/xterm` e passa a receber só os bytes novos daquela sessão, agrupados a cada 12 ms. As demais sessões não enviam bytes à janela.

**Motivo:** a tela sobrevive à janela fechada e à troca de conversa; o tráfego para a janela é o de um terminal só.

**Alternativas rejeitadas:**
1. Manter um `xterm` vivo e escondido por sessão na janela: perde tudo se a janela for recarregada ou fechada.
2. Guardar os bytes crus e reproduzir: lento e impreciso com muita saída.

**Consequências:** o espelho também dá o texto da tela, usado para conferir a tela antes de um aviso automático e como reserva do estado.

---

### Decisão 16: Um canal local, com ficha por terminal, liga o agente ao app

| Atributo | Valor |
|---|---|
| **Status** | **Substituída** pela Decisão 98 de [DESIGN_SERVICO_DE_TERMINAIS.md](./DESIGN_SERVICO_DE_TERMINAIS.md) (D-001, eixo 2A): o pipe do canal e as fichas passam ao serviço de terminais; a tabela de papéis e "a ficha vale enquanto o terminal vive" continuam. O canal do app segue só para os terminais de dentro do app. Marcada na U4 ([SLICE_ATUALIZAR_SEM_FECHAR_4.md](./SLICE_ATUALIZAR_SEM_FECHAR_4.md)) |
| **Data** | 23/11/2026 |

**Contexto:** os ganchos precisam avisar o app, e o orquestrador precisa pedir workers ao app (M6).

**Escolha:** o processo de fundo abre um pipe nomeado, `\\.\pipe\orquestrador-app-<aleatório>`, com mensagens JSON de uma linha. Cada terminal recebe no ambiente `ORQ_APP_CANAL` (o pipe), `ORQ_APP_TERMINAL` (o id do terminal) e `ORQ_APP_FICHA` (segredo aleatório, único por terminal). O servidor liga a ficha ao terminal e ao papel dele:

| Papel do terminal | Pode |
|---|---|
| Qualquer um | Enviar os próprios eventos de gancho |
| Orquestrador com task confirmada | `worker abrir`, `enviar`, `ler`, `esperar`, `encerrar`, `listar`, só para os workers da própria task |
| Worker ou sessão comum | Nenhum comando de worker (AT-T12) |

**Motivo:** um worker não consegue abrir outros agentes nem escrever em sessões alheias, mesmo que tente; o papel é do app, não do que o agente declara.

**Alternativas rejeitadas:**
1. Servidor HTTP em porta local: qualquer processo da máquina alcança; pipe com ficha é mais restrito.
2. Arquivos de pedido numa pasta vigiada: sem resposta síncrona para `esperar`.

**Consequências:** a ficha vale enquanto o terminal vive. O canal recusa mensagem maior que 256 KB e ficha desconhecida.

---

### Decisão 17: Sessões do app ficam num catálogo e podem ser retomadas

| Atributo | Valor |
|---|---|
| **Status** | **Substituída em parte** pelas Decisões 87 e 94 de [DESIGN_SERVICO_DE_TERMINAIS.md](./DESIGN_SERVICO_DE_TERMINAIS.md) (D-001): a escolha "nada é retomado sozinho" deu lugar a reanexar o que está vivo no serviço e só depois retomar por `--resume` o que não está; a alternativa rejeitada 2 (processo separado) é a que vale agora. O catálogo, o Retomar e o `--resume` continuam, como reserva para quando o serviço não está mais lá. Marcada na U4 ([SLICE_ATUALIZAR_SEM_FECHAR_4.md](./SLICE_ATUALIZAR_SEM_FECHAR_4.md)) |
| **Data** | 23/11/2026 |

**Contexto:** o processo do agente morre quando o app sai, trava ou o computador reinicia (M5).

**Escolha:** `%APPDATA%\orquestrador-app\sessoes.json` guarda, por sessão: id do terminal, agente, projeto, pasta, id da sessão do Claude Code (o que o app passou em `--session-id` e o que os ganchos informarem depois), título, papel, task, conversa e datas. Sessão sem processo aparece como "encerrada" e ganha o botão "Retomar": novo terminal na mesma pasta com `claude --resume <id>`. Nada é retomado sozinho. O catálogo guarda as 200 mais recentes.

**Motivo:** o Claude Code já guarda a conversa; o app só precisa lembrar qual é.

**Alternativas rejeitadas:**
1. Retomar tudo ao abrir o app: abriria dezenas de processos sem o Marcus pedir.
2. Processo separado que mantém os terminais vivos com o app fechado: é o que o Orca faz com o daemon dele; complexidade que a Decisão 18 dispensa.

**Consequências:** depois de `/clear`, o id da sessão muda; o catálogo guarda os dois e "Retomar" usa o da conversa ligada à task.

---

### Decisão 18: Fechar a janela esconde o app; só "Sair" encerra

| Atributo | Valor |
|---|---|
| **Status** | **Substituída em parte** pelas Decisões 87, 89 e 96 de [DESIGN_SERVICO_DE_TERMINAIS.md](./DESIGN_SERVICO_DE_TERMINAIS.md) e pela Decisão 110 de [DESIGN_ATUALIZACAO_DO_APP.md](./DESIGN_ATUALIZACAO_DO_APP.md) (D-001, D-006 a): quem mantém os agentes vivos é o serviço de terminais, não a janela escondida; "Sair" encerra tudo, "Reiniciar o Houdini" e "Reiniciar para atualizar" mantêm os terminais; parar o `npm run dev` não encerra mais os terminais. Fechar a janela continua escondendo o app. Marcada na U4 ([SLICE_ATUALIZAR_SEM_FECHAR_4.md](./SLICE_ATUALIZAR_SEM_FECHAR_4.md)) |
| **Data** | 23/11/2026 |

**Escolha:** o evento de fechar a janela a esconde e mantém o processo de fundo. Um ícone na bandeja tem "Abrir" e "Sair". "Sair" lista quantos agentes estão trabalhando e pede confirmação. O app usa trava de instância única: abrir de novo mostra a janela existente. Com a janela escondida, o ciclo de consulta ao Orca segue no ritmo de segundo plano e as notificações continuam.

**Motivo:** é o que mantém os agentes trabalhando sem um processo separado.

**Alternativas rejeitadas:**
1. Encerrar ao fechar e retomar depois: interrompe agente no meio do trabalho.

**Consequências:** na primeira vez que a janela for escondida, uma notificação avisa que o app continua aberto. Em modo de desenvolvimento, parar o `npm run dev` encerra os terminais.

---

### Decisão 19: Workers do orquestrador rodam no app, pedidos pelo script `orq`

| Atributo | Valor |
|---|---|
| **Status** | Aceita (escolha do Marcus) |
| **Data** | 23/11/2026 |

**Contexto:** hoje a skill manda abrir workers pela orquestração do Orca. O Marcus quer os workers com terminal real dentro do app.

**Escolha:** o script ganha o comando `worker`, que fala com o canal local. A skill passa a ter dois caminhos: com `ORQ_APP_CANAL` no ambiente, usa `orq.mjs worker`; sem ela, segue pela orquestração do Orca, como hoje.

| Comando | O que faz |
|---|---|
| `worker abrir --task <t> --papel "<papel>" --brief <arquivo.md> [--agente claude\|codex] [--worktree <nome>] [--pasta <caminho>]` | Abre um terminal no app, envia "Leia o brief em `<arquivo>` e execute", grava `worker-iniciado` e devolve o id do worker |
| `worker esperar --id <w> [--limite <s>]` | Fica até o worker parar, pedir algo ao Marcus ou encerrar, ou até o limite (padrão 540 s). Devolve o estado e a última mensagem inteira |
| `worker ler --id <w>` | Estado e última mensagem inteira, sem esperar |
| `worker enviar --id <w> --texto "<t>"` | Escreve no worker. Recusado se ele não estiver parado |
| `worker encerrar --id <w> [--remover-worktree]` | Fecha o terminal; remove a worktree se pedido |
| `worker listar --task <t>` | Workers da task, com estado |

Regras do app, não da skill:
- Só abre worker para task confirmada, e no máximo 8 vivos por task (preferência do app).
- `worker enviar` é recusado quando o worker está com pedido aberto (`waiting`): permissão é do Marcus (AT-T10).
- Quando um worker para e o orquestrador não está esperando por ele, o app grava `worker-terminou` no registro e entra com um aviso fixo na fila do orquestrador, entregue só com ele parado: `Worker <id> da task <t> parou. Rode "orq.mjs worker ler --id <id>" e continue.`

**Motivo:** o orquestrador continua decidindo quantos workers usar; o app garante os limites que não podem depender de instrução.

**Alternativas rejeitadas:**
1. Workers no Orca, como hoje: funcionaria sem mudar a skill, mas sem terminal real. O Marcus escolheu o outro caminho.
2. O orquestrador abrir processos por conta própria: fora do app, sem estado, sem limite e sem o Marcus ver.

**Consequências:** a skill instalada em `~/.claude/skills/orq` precisa ser reinstalada; o app já avisa quando a cópia instalada difere da do repositório.

---

### Decisão 20: Worktree de worker em `.claude/worktrees`, criada e removida pelo app

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** worker que edita código não pode trabalhar na pasta principal. A regra do Marcus proíbe pasta irmã por feature e pede a worktree escondida em `.claude/worktrees`, removida ao fim.

**Escolha:** `worker abrir --worktree <nome>` roda `git worktree add .claude/worktrees/<task>-<nome> -b orq/<task>/<nome>` a partir do HEAD da pasta do orquestrador e abre o worker ali. `worker encerrar --remover-worktree` remove a pasta e mantém a branch, para o orquestrador conferir o diff e integrar. Antes de remover, o app desfaz uma junção `node_modules`, se houver (`cmd /c rmdir`), para não apagar o `node_modules` do repositório. Nome de worktree aceita só letras, números e hífen.

**Motivo:** aplica a regra global do Marcus sem depender de o agente lembrar dela.

**Alternativas rejeitadas:**
1. Worktree do Orca: exigiria o Orca aberto.

**Consequências:** worktree com mudança não commitada não é removida: o comando devolve o motivo e o orquestrador decide.

---

### Decisão 21: A lista junta as duas origens; o centro muda conforme a origem

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Escolha:** `Sessao` ganha `origem: 'app' | 'orca'`. Sessão do app mostra o terminal no centro, sem campo de mensagem e sem cartão de pedido (o Marcus responde no terminal). Sessão do Orca mostra o chat de hoje. Os cartões de decisão do orquestrador ficam numa faixa recolhível acima do terminal e no painel da task. "Nova conversa" abre sempre no app.

**Motivo:** nada do que existe some (M9), e o terminal não perde espaço para elementos que ele substitui.

**Consequências:** o id de uma sessão do app é o id do terminal (`T-<8 hex>`), que não muda com `/clear`; o vínculo com a task usa o id da sessão do Claude Code, que muda.

---

### Decisão 22: Ambiente limpo e comando previsível ao abrir o agente

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Escolha:** o ambiente do terminal é o do app, sem as variáveis `CLAUDECODE`, `CLAUDE_CODE_*`, `CLAUDE_PID`, `CLAUDE_EFFORT` e `ORCA_*`, mais as três do canal. O comando é o `claude.exe` encontrado em `~/.local/bin` ou no `PATH`, com `--session-id`, `--settings` e, se o passo 0 confirmar, o pedido como argumento. Senão, o app digita o pedido quando o gancho `SessionStart` chegar. Argumentos extras (por exemplo `--permission-mode`) vêm de uma preferência do app, vazia por padrão: vale a configuração do Claude Code do Marcus.

**Motivo:** o teste mostrou que herdar as marcas de outra sessão desliga a transcrição; sem transcrição não há retomada nem última mensagem.

**Consequências:** a tela "confia nesta pasta?" aparece em pasta nova e é respondida pelo Marcus no terminal. O app não responde por ele.

---

## Manifesto de arquivos

Ordem de dependência. Sem banco e sem deploy.

| # | Arquivo | Ação | Função | Agente | Depende de |
|---|---|---|---|---|---|
| 0 | (testes, sem arquivo) | Rodar | Ganchos por `--settings` (nomes, entrada, soma com os existentes); `--resume`; pedido como argumento; canal a partir do shell do agente; `@xterm/headless` com `@xterm/addon-serialize` nas versões atuais. Consultar a documentação pelo Context7 antes | (geral) | - |
| 1 | `app/package.json` | Alterar | `node-pty`, `@xterm/xterm`, `@xterm/addon-fit`, `@xterm/headless`, `@xterm/addon-serialize`; `node-pty` fora do empacotamento do processo de fundo | (geral) | 0 |
| 2 | `app/src/shared/protocolo.ts` | Alterar | `origem` na sessão; tipos de terminal, worker do app e novos métodos da ponte | (geral) | - |
| 3 | `app/src/shared/estadoPorGancho.ts` + teste | Criar | Função pura: evento de gancho → estado da sessão | (geral) | 2 |
| 4 | `app/src/main/terminais/gerente.ts` + teste | Criar | Abrir, escrever, redimensionar, encerrar; ambiente limpo; `node-pty` injetável no teste | (geral) | 2 |
| 5 | `app/src/main/terminais/espelho.ts` + teste | Criar | Espelho da tela, retrato e texto | (geral) | 4 |
| 6 | `app/src/main/terminais/catalogo.ts` + teste | Criar | Sessões do app em disco; retomada | (geral) | 2 |
| 7 | `app/src/main/canal/servidor.ts` + teste | Criar | Pipe, fichas, papéis, limites de mensagem | (geral) | 2 |
| 8 | `app/scripts/gancho.cjs` | Criar | Repassa o evento do gancho ao canal; nunca bloqueia | (geral) | 7 |
| 9 | `app/src/main/terminais/ganchos.ts` + teste | Criar | Gera o `--settings`, aplica os eventos, trata `/clear` | (geral) | 3, 7 |
| 10 | `app/src/main/canal/worktrees.ts` + teste | Criar | Criar e remover worktree de worker | (geral) | - |
| 11 | `app/src/main/canal/workers.ts` + teste | Criar | Comandos de worker, limites, aviso de worker parado | (geral) | 4, 6, 7, 9, 10 |
| 12 | `app/src/main/registro/decisoes.ts` + teste | Alterar | Aviso de decisão para orquestrador do app: digitado no terminal, com a mesma regra de "só parado" e conferência da tela pelo espelho | (geral) | 4, 5 |
| 13 | `app/src/main/estado.ts` + teste | Alterar | Juntar sessões do app e do Orca; vínculo de task pelo id do Claude Code; nova conversa no app | (geral) | 4 a 12 |
| 14 | `app/src/main/bandeja.ts`, `app/src/main/index.ts` | Criar e alterar | Segundo plano, instância única, sair com confirmação | (geral) | 13 |
| 15 | `app/src/main/ipc.ts`, `app/src/preload/index.ts`, `app/src/preload/ponte.d.ts` | Alterar | Ponte: `terminal.anexar`, `terminal.escrever`, `terminal.redimensionar`, `terminal.encerrar`, `sessao.retomar`, evento `terminal.dados`, com validação | (geral) | 13 |
| 16 | `app/src/renderer/src/telas/TerminalDaSessao.tsx` | Criar | Terminal no centro: retrato, bytes novos, teclas, ajuste de tamanho, colar imagem e arrastar arquivo | (geral) | 15 |
| 17 | `app/src/renderer/src/telas/AreaDaConversa.tsx`, `ListaDeSessoes.tsx`, `PainelDaTask.tsx`, `Fluxo.tsx`, `componentes/NovaConversa.tsx`, `estilo.css`, `util.ts` | Alterar | Centro conforme a origem; marca de origem; encerrada com "Retomar"; faixa de decisões acima do terminal; worker do app aninhado | (geral) | 16 |
| 18 | `app/src/main/preferencias.ts` | Alterar | Aparência do terminal (fonte, tamanho, tema), argumentos extras do agente, limite de workers | (geral) | - |
| 19 | `plugin/skill/orq/scripts/canal.mjs`, `orq.mjs`, `registro.mjs` + teste | Criar e alterar | Comando `worker`; eventos `worker-iniciado` com o id do worker do app e `worker-terminou` | (geral) | 7, 11 |
| 20 | `plugin/skill/orq/SKILL.md`, `references/contrato-worker.md` | Alterar | Dois caminhos para workers; como esperar, ler e encerrar; worktree pelo comando | (geral) | 19 |
| 21 | `app/test/aceite/terminal.test.ts`, `app/scripts/aceite.mjs` | Criar e alterar | Aceite AT-T01 a AT-T17 com o Claude Code real, na pasta de rascunho | (geral) | 17, 20 |
| 22 | `README.md`, `.claude/kb/orca-plugin/` | Alterar | Como funciona o terminal próprio, segundo plano e workers no app; o que se aprendeu | (geral) e @kb-architect | 21 |
| 23 | `DESIGN_ORQUESTRADOR_APP.md` | Alterar | Nota: Decisões 2 e 4 valem só para sessões do Orca | (geral) | - |

**Total:** cerca de 35 arquivos, contando testes.

Defeito conhecido para corrigir junto (item 13): o Orca pode listar a mesma sessão duas vezes por um instante; o retrato deve ficar com uma entrada por id.

---

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| (geral), no modelo `claude-opus-5-5` | 0 a 23 | É a sessão de build do Marcus. Não há especialista em Electron entre os agentes do projeto. Telas ficam com a própria sessão: a regra `frota-ia` deixa UI/UX com o Claude |
| @kb-architect | parte do 22 | Manutenção de domínio de KB |
| Revisor final, `claude-opus-5-5` | (revisão) | Sem contexto do build, como o comando determina |

---

## Padrões de código

### Padrão 1: abrir o agente com ambiente limpo (`terminais/gerente.ts`)

```ts
// Único ponto que usa o node-pty. Herdar marcas de outra sessão do Claude Code desliga a transcrição (visto em teste).
const FORA = /^(CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_PID|CLAUDE_EFFORT|ORCA_.*)$/i

export function abrir(pedido: PedidoDeTerminal, deps: Deps): Terminal {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !FORA.test(k)))
  Object.assign(env, { ORQ_APP_CANAL: deps.canal, ORQ_APP_TERMINAL: pedido.id, ORQ_APP_FICHA: pedido.ficha })
  const processo = deps.pty.spawn(pedido.comando, pedido.argumentos, { cols: pedido.cols, rows: pedido.rows, cwd: pedido.pasta, env })
  processo.onData((bytes) => deps.aoProduzir(pedido.id, bytes))
  processo.onExit(({ exitCode }) => deps.aoEncerrar(pedido.id, exitCode))
  return { id: pedido.id, escrever: (t) => processo.write(t), redimensionar: (c, r) => processo.resize(c, r), encerrar: () => processo.kill() }
}
```

### Padrão 2: o gancho nunca bloqueia o agente (`scripts/gancho.cjs`)

```js
// Chamado pelo Claude Code. Repassa o evento ao app e sai com 0 em até 300 ms, com ou sem resposta.
const net = require('node:net')
const sair = () => process.exit(0)
setTimeout(sair, 300)
let entrada = ''
process.stdin.on('data', (c) => (entrada += c)).on('end', () => {
  const { ORQ_APP_CANAL: canal, ORQ_APP_TERMINAL: terminal, ORQ_APP_FICHA: ficha } = process.env
  if (!canal || !ficha) return sair()
  const socket = net.createConnection(canal, () => socket.end(`${JSON.stringify({ tipo: 'gancho', terminal, ficha, evento: JSON.parse(entrada) })}\n`, sair))
  socket.on('error', sair)
})
```

### Padrão 3: papel pela ficha, não pelo que o agente diz (`canal/servidor.ts`)

```ts
// A ficha identifica o terminal; o papel vem do app. Um worker que peça para abrir outro worker é recusado aqui.
function autorizar(mensagem: Mensagem): Terminal {
  const terminal = fichas.get(mensagem.ficha)
  if (!terminal || terminal.id !== mensagem.terminal) throw new Recusa('ficha desconhecida')
  if (mensagem.tipo === 'gancho') return terminal
  const vinculo = vinculoDe(terminal)
  if (vinculo?.papel !== 'orquestrador' || !vinculo.taskConfirmada) throw new Recusa('só o orquestrador de uma task confirmada abre workers')
  if (mensagem.task !== vinculo.task) throw new Recusa('esta task é de outro orquestrador')
  return terminal
}
```

### Padrão 4: retrato e depois só o que é novo (`telas/TerminalDaSessao.tsx`)

```tsx
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

useEffect(() => {
  const term = new Terminal({ fontFamily: aparencia.fonte, fontSize: aparencia.tamanho, theme: aparencia.tema, scrollback: 5000 })
  const ajuste = new FitAddon()
  term.loadAddon(ajuste)
  term.open(caixa.current!)
  ajuste.fit()
  let vivo = true
  void window.orq.anexarTerminal(sessao, term.cols, term.rows).then((retrato) => vivo && term.write(retrato))
  const soltar = window.orq.aoReceberDoTerminal(sessao, (bytes) => term.write(bytes))
  const teclas = term.onData((texto) => void window.orq.escreverNoTerminal(sessao, texto))
  const observador = new ResizeObserver(() => {
    ajuste.fit()
    void window.orq.redimensionarTerminal(sessao, term.cols, term.rows)
  })
  observador.observe(caixa.current!)
  return () => {
    vivo = false
    soltar()
    teclas.dispose()
    observador.disconnect()
    term.dispose()
  }
}, [sessao])
```

### Padrão 5: comando de worker no script (`plugin/skill/orq/scripts/canal.mjs`)

```js
// Fala com o app pelo canal do terminal do orquestrador. Sem as variáveis, o script diz que não está num terminal do app.
import net from 'node:net'

export function pedir(comando, dados, limiteMs = 15_000) {
  const { ORQ_APP_CANAL: canal, ORQ_APP_TERMINAL: terminal, ORQ_APP_FICHA: ficha } = process.env
  if (!canal || !ficha) throw new Error('este terminal não é do app Orquestrador: use a orquestração do Orca')
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(canal, () => socket.write(`${JSON.stringify({ tipo: 'worker', comando, terminal, ficha, ...dados })}\n`))
    let resto = ''
    socket.setEncoding('utf8').setTimeout(limiteMs, () => socket.destroy(new Error('o app não respondeu a tempo')))
    socket.on('data', (c) => (resto += c)).on('error', reject)
    socket.on('end', () => {
      const resposta = JSON.parse(resto)
      resposta.ok ? resolve(resposta.resultado) : reject(new Error(resposta.motivo))
    })
  })
}
```

---

## Fluxos

```text
NOVA CONVERSA
1. O Marcus escolhe o projeto e escreve o pedido
2. O pedido vai para .claude/orq/conversas/C-xxxxxx.md (como hoje)
3. O app gera o id do terminal, a ficha e o id da sessão; grava o --settings; abre claude.exe na pasta do projeto
4. O terminal aparece no centro; o gancho SessionStart confirma a sessão; o estado passa a vir dos ganchos
5. O orquestrador propõe a task; o cartão de confirmação aparece (como hoje)

DIGITAÇÃO
1. Tecla no xterm ─▶ ponte ─▶ gerente escreve no processo
2. Saída do processo ─▶ espelho (sempre) e janela (só a sessão aberta, a cada 12 ms)

WORKER
1. Orquestrador: orq.mjs worker abrir --task t --papel "..." --brief b.md [--worktree n]
2. Canal confere a ficha e o papel ─▶ worktree se pedida ─▶ terminal novo ─▶ evento worker-iniciado
3. Orquestrador: orq.mjs worker esperar --id w ─▶ devolve estado e última mensagem
4. Se o worker pedir permissão: lista marca "esperando você", notificação, o Marcus responde no terminal do worker
5. Orquestrador confere o diff, grava worker-entrega, encerra o worker (com ou sem remover a worktree)

FECHAR E SAIR
1. Fechar a janela ─▶ janela escondida; terminais, ganchos, canal e notificações continuam
2. "Sair" ─▶ confirmação se há agente trabalhando ─▶ terminais encerrados ─▶ catálogo marca "encerrada"
3. Reabrir ─▶ sessões encerradas na lista ─▶ "Retomar" abre claude --resume <id> na mesma pasta
```

---

## Integrações

| Sistema | Tipo | Autenticação |
|---|---|---|
| Claude Code | Processo local por terminal (`claude.exe`), com ganchos por `--settings` | Login do Marcus |
| Codex | Processo local por terminal (`codex`), sem ganchos nesta etapa | Login do Marcus |
| Canal local | Pipe nomeado com ficha por terminal | Ficha aleatória, só no ambiente do terminal |
| Orca | CLI local, opcional | Sessão local do Orca |
| Git | `git worktree` na pasta do projeto | Acesso da conta do usuário |
| Windows | Bandeja e notificações | Permissão padrão |

O app continua sem usar rede.

---

## Impacto em schema

Nenhum. Não há banco de dados.

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Tipos | App inteiro | - | `npm run typecheck` em `app/` |
| Unitário | Estado por gancho, gerente (com `node-pty` falso), espelho, catálogo, canal e papéis, workers e limites, worktrees (repositório temporário), decisões no terminal, junção de sessões | `*.test.ts` ao lado de cada módulo | `vitest` (`npm run test`) |
| Script e registro | Comando `worker` contra um canal falso; eventos novos | `plugin/skill/orq/scripts/*.test.mjs` | `node --test` |
| Aceite | AT-T01 a AT-T17 | `app/test/aceite/terminal.test.ts` | Claude Code real na pasta de rascunho `orq-probe`; fecha o que abrir |
| Regressão | Etapa anterior | os 105 testes atuais e `npm run aceite` | `vitest` |
| Visual | Terminal no centro, lista com as duas origens, sessão encerrada | - | Captura da janela (`ORQ_CAPTURA`) e leitura da imagem |
| Plugin | Garantir que nada quebrou | - | `orca plugin test plugin --json` |

Os testes de aceite gastam cota do Claude Code: rodam com pedidos curtos e encerram os terminais ao fim.

---

## Tratamento de erros

| Erro | Tratamento | Tenta de novo? |
|---|---|---|
| `claude.exe` não encontrado | A conversa não abre; mensagem com o caminho procurado | Não |
| Processo do agente sai logo ao abrir (por exemplo "No, exit" na tela de confiança) | O terminal fica na tela com a saída e o código; botão "Abrir de novo" | Manual |
| Gancho não chega (app sem resposta, configuração recusada) | O agente não é afetado; o estado cai para a leitura do espelho e a sessão mostra "estado aproximado" | - |
| Canal recusa o comando de worker | O script imprime o motivo e sai com código diferente de zero; o orquestrador lê e decide | Não |
| Limite de workers atingido | Recusa com o número e o limite | Não |
| `git worktree add` falha | Recusa com a mensagem do git; nenhum terminal é aberto | Não |
| Worktree com mudança não commitada ao remover | Não remove; devolve o motivo | Manual |
| `--resume` falha (transcrição ausente) | O terminal mostra o erro do Claude Code; a sessão continua "encerrada", com a opção de abrir conversa nova no mesmo projeto | Manual |
| Aviso automático com a tela fora do esperado | Não digita; fica "na fila" com o motivo | Sim, quando a sessão parar de novo |
| App encerrado à força | Ao reabrir, sessões sem processo aparecem como encerradas | - |
| Orca fechado | Só as sessões do Orca somem (faixa de aviso, como hoje); as do app seguem | Sim, a cada ciclo |

Uma falha nunca aparece como sucesso: worker só é dado como aberto com o terminal vivo, e aviso só como entregue depois de escrito.

---

## Segurança

- **Teclas na janela vão para um terminal real.** A ponte só aceita escrever em terminal do app que esteja no catálogo como vivo; o texto dos agentes continua sendo desenhado, nunca executado pela janela.
- **Ficha por terminal.** Fica só no ambiente daquele processo. O papel é atribuído pelo app; worker e sessão comum não abrem agentes nem escrevem em outras sessões.
- **O orquestrador não aprova permissão.** `worker enviar` é recusado com pedido aberto no worker.
- **Limites fora do alcance do agente.** Task confirmada, teto de workers, nome de worktree restrito, pasta do worker dentro do projeto.
- **Sem shell.** Agente e `git` são executados com lista de argumentos. O pedido do Marcus nunca é interpolado em linha de comando: vai como um argumento ou é digitado no terminal.
- **Envio automático restrito.** Só os avisos fixos (decisão respondida, estratégia trocada, worker parado), só para sessão parada, com a tela conferida pelo espelho.
- **Ambiente limpo.** Sem marcas de outras sessões do Claude Code nem variáveis do Orca.
- **Modo de permissão.** Vale a configuração do Claude Code do Marcus; o app não força "bypass". O README repete o aviso de que o filtro de decisão da skill é instrução, não trava.
- **Escrita restrita.** `.claude/orq/` e `.claude/worktrees/` dos projetos, `%APPDATA%\orquestrador-app`, `%TEMP%\orquestrador-app` e `~/.claude/skills/orq` ao instalar a skill.

---

## Riscos e pontos ainda não testados

| Ponto | Situação | Quando resolve |
|---|---|---|
| Ganchos por `--settings`: nomes, entrada e soma com os ganchos já configurados | Não testado | Passo 0 |
| `claude --resume <id>` num terminal novo | Não testado | Passo 0 |
| Pedido inicial como argumento, em modo interativo | Não testado | Passo 0 |
| Canal alcançado a partir do shell do agente (variáveis herdadas) | Não testado | Passo 0 |
| `@xterm/headless` e `@xterm/addon-serialize` nas versões atuais, no processo de fundo | Não testado | Passo 0 |
| Estado de sessões do Codex | Sem ganchos nesta etapa; fica "aberta" | S1, depois |
| Glifos do Claude Code na fonte do terminal | Cascadia Mono está instalada na máquina do Marcus; reserva: JetBrains Mono, já no app | Captura visual |
| Muita saída de uma vez (por exemplo um `cat` grande) | Agrupamento a cada 12 ms; sem controle de fluxo | Aceite; se travar, entra controle de fluxo |
| Duas janelas ou recarga em desenvolvimento | O retrato vem do espelho; não testado | Aceite |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 23/11/2026 | Claude | Versão inicial, com o teste do `node-pty` no Electron do app |
| 1.1 | 23/11/2026 | Claude (build) | Construído. Desvios no BUILD_REPORT: o SessionStart não marca "parada"; a reserva pela tela vale também com ganchos (rodapé "esc to interrupt"); o aviso de worker parado vai ao orquestrador atual da task; `papelNoApp` no contrato; texto e papel de worker filtrados |

---

## Próximo passo

`/workflow:ship .claude/sdd/features/DEFINE_ORQUESTRADOR_TERMINAL.md`, depois do uso real (ver [BUILD_REPORT_ORQUESTRADOR_TERMINAL.md](../reports/BUILD_REPORT_ORQUESTRADOR_TERMINAL.md)).
