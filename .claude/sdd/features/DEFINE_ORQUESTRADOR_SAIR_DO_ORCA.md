# DEFINE: Orquestrador, sair do Orca

> O app passa a ter a própria lista de projetos ("Adicionar pasta") e ganha o botão "Trazer para o app", que fecha uma sessão no Orca e retoma a mesma conversa num terminal do app. Frente 2 da [etapa 2](./BRAINSTORM_ORQUESTRADOR_ETAPA2.md).

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR_SAIR_DO_ORCA |
| **Data** | 23/11/2026 |
| **Autor** | Claude (worker da task `proxima-etapa-do-app-seis-frentes`) |
| **Origem** | [BRAINSTORM_ORQUESTRADOR_ETAPA2](./BRAINSTORM_ORQUESTRADOR_ETAPA2.md), seção 3.2, e o combinado de 23/11/2026 com o Marcus (memória `proxima-etapa-sair-do-orca`) |
| **Vem de** | [ORQUESTRADOR_TERMINAL](./DEFINE_ORQUESTRADOR_TERMINAL.md), integrada em `feat/orquestrador-app` |
| **Status** | Pronto para o design (P1 a P6 decididas pelo Marcus em 23/11/2026, D-005) |
| **Clarity Score** | 14/15 |

---

## Problema

Depois da etapa ORQUESTRADOR_TERMINAL o app já abre, acompanha e retoma as próprias sessões sem o Orca. Duas coisas ainda prendem o Marcus ao Orca:

1. **A lista de projetos vem do Orca.** O motor troca a lista inteira pelo que `orca repo list` devolve a cada 60 s (`app/src/main/estado.ts:164-177`, `app/src/main/orca/sessoes.ts:124-128`). Com o Orca fechado, vale a última lista guardada (`app/src/main/estado.ts:67-68` e `89`, `app/src/main/preferencias.ts:79-80`). Uma pasta que nunca foi registrada no Orca não aparece no app, e a mensagem de erro diz isso: "Projeto desconhecido. Ele está registrado no Orca?" (`app/src/main/estado.ts:518-522`).
2. **As sessões que já vivem no Orca ficam no Orca.** O app só lê e escreve nelas pelo CLI (`app/src/main/orca/conversa.ts:22`, `app/src/main/orca/envio.ts:75-157`). O botão que existe é "Abrir no Orca" (`app/src/main/estado.ts:633-643`, `app/src/renderer/src/telas/AreaDaConversa.tsx:97-100`). Uma conversa longa aberta no Orca só sai de lá se o Marcus a abandonar.

Sem resolver as duas, não dá para usar o app como principal por uma ou duas semanas, que é o teste combinado antes de remover o Orca de vez.

## Usuário

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Único usuário, no Windows. Abre conversas em vários projetos e acompanha orquestradores e workers | Precisa abrir o Orca para cadastrar projeto e para continuar conversas que começaram lá |

---

## Objetivos

### MUST

| ID | Objetivo |
|---|---|
| M1 | **Adicionar pasta.** O Marcus escolhe uma pasta no seletor do Windows e ela vira um projeto do app, disponível em "Nova conversa", sem o Orca aberto |
| M2 | **Lista própria e durável.** Os projetos ficam gravados na pasta de dados do app e sobrevivem a reiniciar o app e o computador. A lista do Orca deixa de substituir a do app |
| M3 | **Projetos do Orca enquanto o Orca existir** (P1). Todo projeto que o Orca lista entra na lista do app e fica nela, com o mesmo id do Orca, para as sessões do Orca continuarem ligadas ao projeto certo (`app/src/main/orca/sessoes.ts:119-122` e `155`). Se depois sumir do Orca, continua no app |
| M4 | **Remover da lista.** Tira o projeto do app sem apagar nada no disco nem no Orca. Um projeto do Orca removido no app não volta na próxima leitura do Orca. Com terminal do app vivo no projeto, a remoção é recusada; com tasks não concluídas, pede confirmação e as tasks dele saem do Quadro (P6) |
| M5 | **Trazer para o app.** Numa sessão do Claude Code que vive no Orca, o botão abre uma confirmação que diz o que vai acontecer. Confirmado, o app (a) descobre o id da sessão do Claude Code, (b) fecha o terminal dela no Orca, (c) espera o processo terminar e (d) abre um terminal do app na mesma pasta com `claude --resume <id>`, mostrando a conversa anterior |
| M6 | **Nunca dois processos na mesma sessão.** O app só abre o terminal com `--resume` depois de confirmar que o terminal no Orca fechou. Se não descobrir o id ou não conseguir fechar no Orca, não abre nada e diz por quê; a sessão no Orca fica como estava |
| M7 | **A conversa do orquestrador vem junto.** Se a sessão trazida é o orquestrador de uma conversa da skill `orq`, a conversa passa a apontar para o terminal do app (`claudeSessionId` e `terminalApp` no arquivo da conversa, como faz `app/src/main/terminais/sessoesDoApp.ts:537`). A partir daí os avisos de decisão vão para o terminal do app, não pelo Orca (`app/src/main/estado.ts:496-503`) |
| M8 | **Sessão ocupada não é trazida no meio de um turno** (P2). Sessão trabalhando ou com pedido aberto é recusada com o motivo, sem fechar nada. Antes de fechar, o app relê o estado e a tela da sessão no Orca, porque a lista do Orca atrasa (`app/src/main/orca/envio.ts:59-72`) |
| M9 | **Uma entrada só na lista.** Depois de trazida, a sessão aparece uma vez, como sessão do app, e a seleção da tela passa para ela. A entrada do Orca não fica na lista como "fechada" (hoje uma sessão que some da lista do Orca vira "fechada" por até 20 entradas: `app/src/main/estado.ts:310-322`) |
| M10 | **Nada do que funciona com o Orca quebra.** As sessões que ficam no Orca continuam com chat, envio, pedidos e "Abrir no Orca" como hoje |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | Pasta que sumiu do disco (apagada, renomeada, disco desligado) aparece marcada como "pasta não encontrada"; "Nova conversa" nela fica desativada, e as tasks já lidas não quebram a tela |
| S2 | Quando o app acha mais de uma transcrição candidata para a sessão do Orca, mostra as candidatas (data, primeira e última mensagem) e o Marcus escolhe. Nunca escolhe sozinho entre duas |
| S3 | Pasta que não é repositório git é aceita, com aviso de que workers com worktree não abrem nela |
| S4 | A faixa "O Orca não está aberto" (`app/src/renderer/src/App.tsx:50-53`) e o texto da lista vazia (`app/src/renderer/src/telas/ListaDeSessoes.tsx:84`) deixam de sugerir que o app depende do Orca: com o Orca fechado, a faixa diz só que as sessões do Orca não aparecem |

### COULD

| ID | Objetivo |
|---|---|
| C1 | Renomear o projeto na lista do app (o nome padrão é o da pasta) |
| C2 | "Trazer todas as paradas" de um projeto de uma vez |

---

## Decisões (respondidas pelo Marcus em 23/11/2026, D-005)

O Marcus aceitou as seis recomendações como estavam. As opções descartadas ficam registradas para quem reabrir o assunto.

**P1. Projetos do Orca na lista do app.**
Decidido pelo Marcus em 23/11/2026 (D-005): **união contínua.** Enquanto o Orca existir, todo projeto que o Orca lista entra na lista do app com o id do Orca e fica gravado nela, mesmo que depois suma do Orca; os removidos no app não voltam. Motivo: ele ainda pode cadastrar projetos no Orca durante as semanas de teste, e a lista gravada no app faz a remoção do Orca não perder nada. Descartadas: importar uma vez só, na primeira abertura da versão nova; não importar e adicionar cada pasta de novo.

**P2. "Trazer para o app" com a sessão ocupada no Orca.**
Decidido pelo Marcus em 23/11/2026 (D-005): **recusar com o motivo**, sem fechar nada: "está trabalhando; traga quando ela parar" ou "responda o pedido primeiro". Motivo: é a mais simples e não perde trabalho. Descartadas: agendar e trazer sozinho quando a sessão parar (pode vir depois, se ele sentir falta); forçar com segunda confirmação, perdendo o turno em andamento.

**P3. Sessões do Codex no Orca.**
Decidido pelo Marcus em 23/11/2026 (D-005): **ficam no Orca nesta frente.** O botão "Trazer" não aparece nelas, e a dica explica. Motivo: o Orca roda o Codex numa pasta por conta (`%APPDATA%/orca/codex-accounts`, com `homeRoute: account-home` em `codex-pane-accounts.json`, visto em 23/11/2026); o app não retoma Codex (`app/src/main/terminais/sessoesDoApp.ts:560`) e não tem ganchos para ele; hoje não há nenhuma sessão do Codex aberta no Orca (`orca agent list`, 23/11/2026: 17 sessões, todas do Claude). Descartadas: tentar `codex resume` no app achando a sessão na pasta de conta do Orca; abrir conversa nova do Codex no app com um resumo da anterior.

**P4. Orquestrador do Orca com workers ainda abertos no Orca.**
Decidido pelo Marcus em 23/11/2026 (D-005): **permitir, avisando na confirmação** que N workers continuam no Orca e que o app não avisa o orquestrador quando eles param (o aviso "Worker W parou" só existe para workers do app: `app/src/main/terminais/sessoesDoApp.ts:232-246`). Motivo: os workers novos já abrem no app, porque o terminal do app tem `ORQ_APP_CANAL` (`plugin/skill/orq/SKILL.md:85`). Descartadas: recusar até os workers do Orca terminarem; trazer os workers junto (multiplica os casos de falha).

**P5. Sessão adormecida no Orca (workspace dormindo, sem terminal vivo).**
Decidido pelo Marcus em 23/11/2026 (D-005): **permitir, com o aviso** de que acordar o workspace no Orca depois pode abrir a mesma conversa duas vezes. Motivo: o objetivo é parar de abrir o Orca; só aceitar sessões com terminal vivo obrigaria a abrir o Orca justamente para tirar a sessão de lá. Descartada: só trazer sessões com terminal vivo.

**P6. Remover da lista um projeto com coisas em andamento.**
Decidido pelo Marcus em 23/11/2026 (D-005): **recusar enquanto houver terminal do app vivo no projeto; com tasks não concluídas, pedir confirmação e esconder do Quadro as tasks dele.** Descartadas: permitir sempre e esconder tudo; só permitir projeto sem tasks nem sessões.

---

## Inventário: onde o app depende do Orca hoje

Legenda: **Resolve** = resolve nesta frente; **Continua** = continua no Orca por enquanto (sai na remoção completa, fora desta frente); **Perda** = perda ao sair do Orca, que esta frente não repõe.

### No código do app

| # | Dependência | Onde | Situação |
|---|---|---|---|
| D1 | Executável e fila de chamadas do CLI do Orca; "Orca indisponível" | `app/src/main/orca/cli.ts:23-28`, `45-67`, `70-77` | Continua. "Trazer" e a lista de sessões do Orca usam o mesmo ponto único |
| D2 | Lista de projetos = `orca repo list`, trocada inteira a cada 60 s | `app/src/main/estado.ts:41-47` (ritmo `repos`), `164-177`; `app/src/main/orca/sessoes.ts:124-128` | **Resolve** (M1 a M4) |
| D3 | Lista lida de novo quando o Orca volta e a do app está vazia | `app/src/main/estado.ts:190` | **Resolve** |
| D4 | Última lista do Orca guardada como reserva, com o Orca fechado | `app/src/main/estado.ts:67-68`, `89`; `app/src/main/preferencias.ts:11`, `59`, `79-80`; `app/src/main/index.ts:175` | **Resolve**: vira a lista própria (M2) |
| D5 | Erro "Ele está registrado no Orca?" para projeto desconhecido | `app/src/main/estado.ts:518-522` | **Resolve** |
| D6 | Id do projeto = id do repo no Orca; sessões do Orca ligadas ao projeto pelo prefixo do `worktreeId` | `app/src/main/orca/sessoes.ts:119-122`, `155`; `app/src/main/terminais/sessoesDoApp.ts:494` | **Resolve** com cuidado: projetos do Orca mantêm o id do Orca (M3); pastas novas ganham id do app |
| D7 | Sessões do Orca na lista: `agent list` e `terminal list`, juntadas pelo painel | `app/src/main/estado.ts:179-208`, `297`; `app/src/main/orca/sessoes.ts:134-186` | Continua. A sessão trazida sai dessa lista (M9) |
| D8 | Chat das sessões do Orca (`agent read`) e texto inteiro pela transcrição | `app/src/main/orca/conversa.ts:22`; `app/src/main/estado.ts:385-414`; `app/src/main/orca/transcricao.ts:24`, `75` | Continua |
| D9 | Envio de mensagem, leitura da tela e resposta a pedido nas sessões do Orca | `app/src/main/orca/envio.ts:75-101`, `129-157`; `app/src/main/orca/pedidos.ts:20`; `app/src/main/estado.ts:243-261`, `564-587` | Continua. Para a sessão trazida, deixa de valer: ela passa a ser terminal do app |
| D10 | Aviso fixo de decisão para orquestrador que vive no Orca | `app/src/main/estado.ts:496-503`; `app/src/main/orca/envio.ts:104-111` | Continua para quem fica no Orca; **resolve** para o orquestrador trazido (M7) |
| D11 | Pista `orcaSessionId` gravada na conversa e ligação conversa → sessão do Orca | `app/src/main/estado.ts:369-383`; `app/src/main/registro/projetos.ts:118-141` | Continua. Na conversa trazida vale o `claudeSessionId`, que já tem prioridade (`app/src/main/registro/projetos.ts:124-126`) |
| D12 | Workers da orquestração do Orca (dispatch, etiqueta `[orq:...]`) | `app/src/main/estado.ts:211-237`; `app/src/main/registro/projetos.ts:149-208`; `plugin/skill/orq/SKILL.md:85`, `87` | Continua (P4) |
| D13 | Nova conversa pelo Orca (`agent launch`) quando os terminais do app não sobem | `app/src/main/estado.ts:612-631`; `app/src/main/orca/envio.ts:182-199` | Continua como reserva |
| D14 | "Abrir no Orca" | `app/src/main/estado.ts:633-643`; `app/src/main/ipc.ts:115`; `app/src/renderer/src/telas/AreaDaConversa.tsx:74-100`; `app/src/renderer/src/componentes/CartaoDePedido.tsx:51-53`, `117-119` | Continua. "Trazer para o app" fica ao lado dele |
| D15 | Versão e situação do Orca no topo, faixa de Orca fechado, texto da lista vazia | `app/src/main/estado.ts:155-162`; `app/src/renderer/src/App.tsx:19`, `50-53`; `app/src/renderer/src/telas/ListaDeSessoes.tsx:84`; `app/src/renderer/src/componentes/NovaConversa.tsx:24-28`, `86` | **Resolve** o texto (S4); o indicador continua |
| D16 | Plugin do Orca (painel do quadro dentro do Orca) | `plugin/src/`, `plugin/orca-plugin.json` | Continua (remoção completa) |

### Fora do código: o que o Orca dá e o app não

| # | Perda | Onde se vê | Situação |
|---|---|---|---|
| L1 | **Terminais que sobrevivem ao app fechado.** No Orca, um processo próprio mantém os terminais (pasta `%APPDATA%/orca/daemon`). No app, "Sair" encerra todos (`app/src/main/index.ts:201-206`, `app/src/main/terminais/sessoesDoApp.ts:646-650`); fechar a janela não encerra | Sessão trazida perde o turno em andamento se o app sair | **Perda**, atenuada pelo "Retomar" (`app/src/main/terminais/sessoesDoApp.ts:557-562`) |
| L2 | **Estado do Codex.** No app, Codex não tem ganchos: o estado vem só da tela e não há retomada (`app/src/main/terminais/sessoesDoApp.ts:91`, `263`, `560`) | Lista e notificações menos precisas para Codex | **Perda** (P3) |
| L3 | **Tela de diff** do Orca | Revisar mudanças de um worker | **Perda** |
| L4 | **Navegador embutido** do Orca | Abrir e testar páginas locais | **Perda** |
| L5 | **App de celular** (pareamento com o Orca) | Acompanhar e responder longe do PC | **Perda** |
| L6 | **Troca de contas** (`orca account add/select`; `%APPDATA%/orca/claude-accounts` e `codex-accounts`) | Sessão trazida roda com a conta padrão do `claude` da máquina, não com a conta escolhida no Orca | **Perda** até a frente 7 |
| L7 | **Computer use** do Orca | Controle de outros apps em segundo plano | **Perda** até a frente 7 |
| L8 | **Busca no texto de todas as sessões** (`orca search`) | Achar uma conversa antiga | **Perda** (pequena; as transcrições continuam em `~/.claude/projects`) |
| L9 | **Gestão de worktrees pela tela** (`orca worktree list/create/rm`) | O app só cria worktree para worker, em `.claude/worktrees` | **Perda** |

---

## Critérios de sucesso

| ID | Critério | Meta |
|---|---|---|
| SC1 | Projeto adicionado aparece em "Nova conversa" | até 1 s depois de escolher a pasta |
| SC2 | Projeto adicionado depois de reiniciar o app | presente, com o Orca fechado, em 100% das aberturas |
| SC3 | "Trazer para o app", da confirmação ao terminal do app com a conversa anterior na tela | até 10 s |
| SC4 | Sessão trazida aparece na lista | exatamente 1 entrada (0 duplicadas) |
| SC5 | Casos de recusa (ocupada, id não achado, Orca não fecha) | 0 processos do Orca fechados e 0 terminais do app abertos |
| SC6 | Regressão | todos os testes atuais de `app/` e o aceite da etapa ORQUESTRADOR_TERMINAL continuam passando |

---

## Testes de aceite

### Projetos

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-S01 | App aberto, Orca fechado, pasta `D:\teste-orq` fora do Orca | "Adicionar pasta" e escolher a pasta | O projeto `teste-orq` aparece em "Nova conversa" em até 1 s, e uma conversa nova abre nele num terminal do app |
| AT-S02 | Projeto `teste-orq` adicionado | Sair pelo ícone e abrir o app de novo, com o Orca fechado | `teste-orq` continua na lista e em "Nova conversa" |
| AT-S03 | `C:\Users\<usuario>\Documents\Projetos\orquestrador` já na lista | Adicionar `c:/users/<usuario>/documents/projetos/orquestrador/` | Recusado com "esta pasta já está na lista"; a lista não muda |
| AT-S04 | (P1) Orca aberto com o projeto `outro-projeto` registrado | Abrir o app | `outro-projeto` aparece com o id do Orca, e as sessões do Orca nele aparecem ligadas ao projeto, como hoje |
| AT-S05 | (P1) `outro-projeto` já entrou na lista do app | O projeto some do Orca (`repo hide` ou removido) e o app lê o Orca de novo | `outro-projeto` continua na lista do app, com as tasks |
| AT-S06 | (P1) Projeto vindo do Orca | "Remover da lista" no app; esperar a próxima leitura do Orca (60 s); reiniciar o app | O projeto não volta à lista; nada foi apagado no disco nem no Orca |
| AT-S07 | Projeto adicionado cuja pasta foi renomeada no Explorer | Abrir o app | O projeto aparece como "pasta não encontrada"; "Nova conversa" nele fica desativada com o motivo; o resto da tela funciona |
| AT-S08 | Pasta sem `.git` adicionada | Nova conversa nela | Abre normalmente; um worker com worktree pedido pelo orquestrador é recusado com a mensagem de que a pasta não é repositório git |
| AT-S09 | (P6) Projeto com terminal do app vivo | "Remover da lista" | Recusado com o motivo; o projeto continua |
| AT-S25 | (P6) Projeto sem terminal do app vivo, com duas tasks não concluídas | "Remover da lista" | A confirmação diz que as duas tasks saem do Quadro; confirmado, o projeto e as tasks dele somem da lista e do Quadro, e os arquivos em `.claude/orq/` continuam no disco; cancelado, nada muda |

### Trazer para o app

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-S10 | Sessão do Claude Code no Orca, parada, com terminal vivo, numa pasta do projeto | "Trazer para o app" e confirmar | Em até 10 s: o terminal some do Orca; um terminal do app abre na mesma pasta com a conversa anterior na tela; a lista tem uma entrada só, do app, e ela fica selecionada |
| AT-S11 | Sessão trazida em AT-S10 | O Marcus digita uma pergunta sobre algo dito antes no Orca | O agente responde com o contexto da conversa anterior (mesma sessão do Claude Code: o arquivo `.jsonl` ganha as linhas novas) |
| AT-S12 | (P2) Sessão do Orca trabalhando | "Trazer para o app" | Recusado com "está trabalhando; traga quando ela parar"; o terminal no Orca segue trabalhando; nenhum terminal do app abre |
| AT-S13 | (P2) Sessão do Orca com pedido de permissão aberto | "Trazer para o app" | Recusado com "responda o pedido primeiro"; nada fecha |
| AT-S14 | A lista do Orca diz "parada", mas a sessão acabou de receber uma mensagem e está trabalhando | "Trazer para o app" e confirmar | O app relê estado e tela antes de fechar, vê o trabalho e recusa; nada fecha |
| AT-S15 | Sessão do Orca cuja transcrição o app não acha (ou acha duas sem o Marcus escolher) | Confirmar | Recusado antes de fechar qualquer coisa, com o motivo; a sessão continua no Orca, intacta |
| AT-S16 | O Orca não fecha o terminal (erro ou mais de 15 s) | Confirmar | Nenhum terminal do app abre; o app diz que a sessão continua no Orca |
| AT-S17 | Orca fechado | Abrir uma sessão do Orca guardada como fechada | O botão "Trazer" não aparece ou aparece desativado com "o Orca precisa estar aberto para fechar a sessão lá" |
| AT-S18 | Orquestrador do Orca de uma task com decisão pendente | Trazer; depois o Marcus responde a decisão no cartão | O aviso é digitado no terminal do app, com o orquestrador parado; nada é enviado pelo Orca |
| AT-S19 | (P4) Orquestrador do Orca com dois workers abertos no Orca | "Trazer para o app" | A confirmação avisa que os dois workers continuam no Orca e que o app não avisa quando eles param; confirmado, o orquestrador vem e os workers continuam no Orca, aninhados na task como hoje |
| AT-S20 | (P3) Sessão do Codex no Orca | Abrir a sessão no app | Não há "Trazer"; a dica diz que sessões do Codex continuam no Orca nesta etapa |
| AT-S21 | Sessão trazida | Sair do app e abrir de novo | A sessão aparece como encerrada, do app; "Retomar" abre a mesma conversa (como AT-T07) |
| AT-S22 | (P5) Sessão adormecida no Orca | "Trazer para o app" | A confirmação avisa do risco de acordar o workspace no Orca; confirmado, abre no app com a conversa anterior |
| AT-S23 | Worker de uma orquestração do Orca (etiqueta `[orq:...]`) | Abrir a sessão no app | Não há "Trazer": workers terminam onde começaram |
| AT-S24 | Outras sessões do Orca abertas | Trazer uma delas | As outras continuam na lista com chat, envio e "Abrir no Orca" funcionando |

---

## Fora do escopo

- **Remoção completa do Orca**: plugin (`plugin/`), chat lido do Orca (`app/src/main/orca/conversa.ts`, `transcricao.ts`), envio e pedidos pelo Orca (`envio.ts`, `pedidos.ts`), "Abrir no Orca", caminho antigo de workers na skill `orq` (`plugin/skill/orq/SKILL.md:85`, `87`) e regra `frota-ia`. Fica para depois de uma ou duas semanas de uso do app como principal.
- **Repor as perdas L1 a L9** (terminais que sobrevivem ao app, diff, navegador, celular, busca, worktrees pela tela). Elas ficam registradas aqui para o Marcus avaliar no uso.
- **Contas de provedor e computer use**: frente 7.
- **Mandar uma sessão do app de volta para o Orca.**
- **Trazer workers da orquestração do Orca** (descartado em P4).
- **Sessões de outras máquinas** (`hostId` diferente de `local`; o app já as ignora em `app/src/main/orca/sessoes.ts:147`) e SSH (fora da etapa).
- **As outras frentes da etapa**: modelo por worker, subagentes no Fluxo, fila de tasks, tracker de uso.

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | Nunca dois processos na mesma sessão do Claude Code (M6). A ordem é: achar o id, conferir estado e tela, fechar no Orca, confirmar que fechou e só então `--resume` | O desenho precisa de um passo "esperar o fechamento" (`orca terminal wait` ou ausência no `terminal list`) |
| Técnica | O Orca só é chamado pelo ponto único `app/src/main/orca/cli.ts`, com lista de argumentos e `--json`, nunca por shell | "Trazer" usa `terminal close --terminal <handle>`, que existe no CLI (`orca terminal close --help`, 23/11/2026) |
| Técnica | Projetos que vêm do Orca mantêm o id do Orca (D6) | Sem isso, sessões do Orca e registros antigos de `sessoes.json` (que guardam `projetoId`) perdem o projeto |
| Técnica | A skill `orq` continua funcionando dentro do Orca, do jeito antigo | Nada muda no plugin nem na skill nesta frente |
| Processo | Build no Opus 5.5, em `feat/orquestrador-app`, com typecheck e o passo a passo de como conferir no app | - |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | App Electron com React em `app/` |
| **Camadas** | Processo de fundo (`app/src/main`: motor, registro de projetos, sessões do app, CLI do Orca), ponte (`ipc.ts`, preload) e telas (`NovaConversa`, `AreaDaConversa`, lista de sessões, um lugar para gerir projetos) | Seletor de pasta pelo diálogo nativo do Electron |
| **KB** | `orca-plugin` (CLI do Orca), `genai` | `.claude/kb/_index.yaml` |
| **Banco** | Nenhum | Lista de projetos no `orquestrador.json` da pasta de dados do app, que já tem o campo `projetos` (`app/src/main/preferencias.ts:11`). Pode ganhar origem do projeto e lista de removidos |
| **Ordem de entrega** | Uma entrega só (app local) | - |
| **Dependências novas** | Nenhuma prevista | - |

---

## Premissas

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-S1 | `claude --resume <id>` acha a sessão a partir de qualquer pasta | O app precisa abrir na pasta exata da sessão | [x] A documentação atual do Claude Code diz que, desde a v2.1.223, a busca vai da pasta atual para os outros projetos da máquina; instalada: 2.1.331. Mesmo assim, o app abre na pasta da sessão (parte do `worktreeId` depois de `::`, como em `app/src/main/estado.ts:387`) |
| A-S2 | As transcrições das sessões do Orca ficam em `~/.claude/projects`, onde o `claude` do app as acha | `--resume` responde "No conversation found" | [x] O perfil do Claude que o Orca usa (`%APPDATA%/orca/claude-profiles/<conta>/home`) tem `projects` como junção para `C:\Users\<usuario>\.claude\projects` (visto em 23/11/2026) |
| A-S3 | O app consegue descobrir o id da sessão do Claude Code de uma sessão do Orca | **M5 cai**: não há "Trazer" | [ ] **Risco principal.** O `orcaSessionId` não é o id do Claude Code: nenhum dos 17 ids listados em 23/11/2026 tem arquivo `.jsonl` com esse nome, nem no formato `claude_<uuid>` (o que contraria o comentário em `app/src/main/registro/projetos.ts:107`). `agent show` e `terminal list` não trazem o id (o campo `agentIdentity` vale só `claude`). Exemplo: a sessão do Orca `dded29a7…` é a `62504849…` do Claude Code, achada pelo texto da última mensagem. A ligação só aparece nos bancos internos do Orca (`%APPDATA%/orca/agent-hooks/agent-identities.db`). Caminhos para o design: (1) procurar a transcrição pelo texto da última mensagem ou do título, na pasta da sessão, como já faz `app/src/main/orca/transcricao.ts`, com escolha do Marcus quando houver mais de uma (S2); (2) o `sessionId` que o plugin recebe nos eventos do Orca (`plugin/src/agentes.ts:145`), se for o do Claude Code; (3) ler o banco interno do Orca (frágil). Precisa de um teste no passo 0 do design |
| A-S4 | `orca terminal close --terminal <handle>` encerra o processo do Claude Code e a transcrição fica completa antes de o app retomar | Conversa retomada sem o último turno, ou arquivo disputado | [ ] Passo 0 |
| A-S5 | Depois de `terminal close`, o Orca não reabre aquela sessão sozinho (no fechamento de um terminal; o "Sleep" do workspace é que guarda para retomar, segundo `orca terminal close --help`) | Conversa duplicada se o Orca reabrir | [ ] Passo 0 |
| A-S6 | A sessão trazida roda com a conta padrão do `claude` da máquina, que é a mesma do Orca | Conversa continua em outra conta | [x] O Orca tem uma conta do Claude só (`%APPDATA%/orca/claude-accounts`, um id, 23/11/2026); vale a ressalva L6 |

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Duas dependências concretas, com o código que as sustenta |
| Usuário | 3 | Um usuário, com uso conhecido |
| Objetivos | 3 | Claros; M3, M4 e M8 fechados pelas decisões P1, P6 e P2 |
| Sucesso | 2 | Metas com números; A-S3 pode derrubar M5 |
| Escopo | 3 | Fronteira com a remoção completa explícita; Codex, workers do Orca e sessões adormecidas decididos (P3, P4, P5) |
| **Total** | **14/15** | |

---

## Perguntas abertas

Nenhuma decisão do Marcus pendente. Fica só a premissa A-S3 (como achar o id da sessão do Claude Code), com A-S4 e A-S5, a confirmar por teste no passo 0 do design.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 23/11/2026 | Claude (worker) | Versão inicial, a partir do brainstorm da etapa 2 e da leitura do código |
| 1.1 | 23/11/2026 | Claude (worker) | P1 a P6 fechadas com as recomendações, aceitas pelo Marcus na D-005. M3, M4 e M8 reescritos como decisão; AT-S25 (remover projeto com tasks abertas) acrescentado por P6; clareza de 12 para 14 |

## Próximo passo

`/workflow:design .claude/sdd/features/DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md`, começando pelo teste das premissas A-S3, A-S4 e A-S5.
