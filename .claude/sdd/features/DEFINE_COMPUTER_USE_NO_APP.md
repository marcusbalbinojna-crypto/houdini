# DEFINE: computer use nas sessões do Houdini e a área Tarefas

> Duas frentes ligadas.
>
> - **Computer use:** o Marcus liga numa conversa, e o orquestrador, os workers da task dessa conversa e as Tarefas
>   programadas passam a controlar apps do Windows pelo `houdini-computer`, com o mouse real já liberado. Cada app é
>   aprovado num cartão do Houdini e cada ação fica registrada.
> - **Tarefas:** atividades com horário, que abrem uma sessão simples do Claude Code com o Houdini aberto ou na
>   bandeja, e podem fazer tudo o que o pedido descrever, dentro das travas fixas.
>
> Unidades U1 a U5 do [BRAINSTORM_COMPUTER_USE_NO_APP](./BRAINSTORM_COMPUTER_USE_NO_APP.md); a U0 é uma rodada do
> protótipo que fecha premissas.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | COMPUTER_USE_NO_APP |
| **Data** | 09/12/2026 |
| **Versão** | 1.0 |
| **Autor** | Claude (worker da task `computer-use-e-tarefas-programadas-no-houdini-de`) |
| **Origem** | [BRAINSTORM_COMPUTER_USE_NO_APP](./BRAINSTORM_COMPUTER_USE_NO_APP.md), com as respostas do Marcus em D-002 a D-009 (09/12/2026, `.claude/orq/tasks/computer-use-e-tarefas-programadas-no-houdini-de/respostas.md`) |
| **Vem de** | [PESQUISA_COMPUTER_USE](./PESQUISA_COMPUTER_USE.md) (caminho A) e o protótipo `prototipos/houdini-computer/` (`README.md`, `RESULTADO.md`, `BATERIA.md`; commits `13c7ea9` a `8c3f25e`) |
| **Status** | Pronto para o design |
| **Clarity Score** | 14/15 (o Domínio, app principal do pedido, ainda não foi testado: premissa A-C1, U0) |

---

## Problema

1. **Os agentes do Houdini não controlam apps do Windows.**
   - O Claude Code de terminal não tem computer use no Windows (`PESQUISA_COMPUTER_USE.md`, Resumo).
   - O protótipo funciona, mas fora do app: a bateria rodou num cliente próprio (`prototipos/houdini-computer/BATERIA.md:3-5`).
   - Nenhuma sessão do app recebe MCP do Houdini: a linha do `claude` não tem `--mcp-config` (`app/src/main/terminais/sessoesDoApp.ts:932-972`).
2. **Não há onde aprovar nem ver o que o agente faz na tela.**
   - O app não aprova nada: quem responde um pedido de permissão é o Marcus, no terminal (`app/src/shared/estadoPorGancho.ts:66-75`).
   - O protótipo libera o mouse por variável de ambiente fixa (`prototipos/houdini-computer/servidor.mjs:459-460`).
   - O registro do protótipo fica num JSONL ao lado do script (`servidor.mjs:477-483`).
3. **O `launch_app` do protótipo abre qualquer programa,** inclusive `powershell.exe` e `cmd.exe`, sem liberação (`prototipos/houdini-computer/README.md:272-280`; `runtime.ps1:1850-1856`). A trava do modo escritório não cobre MCP (`app/src/main/escritorio/trava.ts:86-95`).
4. **O app não tem nenhum agendamento.**
   - Não há cron nem Agendador de Tarefas em `app/src`, e o app não abre com o Windows.
   - O serviço de terminais sai 60 s depois de ficar sem terminal (`app/src/servico/protocolo.ts:27`, `:38-41`), não sobrevive ao logoff (`app/src/main/index.ts:1050-1052`) e não abre agente sozinho (`app/src/servico/servidor.ts:138-221`).
   - "Todo dia às 8h abrir o Domínio e conferir X" hoje depende do Marcus lembrar.

## Usuários

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Abre conversas, aprova o que o agente toca, cria Tarefas | Não tem como deixar o agente usar o Domínio, o Excel e o navegador pelo Houdini, nem agendar uma conferência diária |
| Orquestrador (skill `orq`) | Conduz a conversa, abre workers e propõe Tarefas | Não tem ferramenta de tela, nem como transformar "todo dia faça X" em algo que roda sozinho |
| Worker de uma task com computer use | Faz a parte que precisa da tela | Idem |
| Sessão de uma Tarefa | Roda sozinha no horário, sem ninguém olhando | Precisa saber o que pode fazer sem perguntar e quando parar |

---

## Decisões do Marcus (09/12/2026)

| Decisão | Resposta | Requisitos |
|---|---|---|
| D-002 | O mouse e o teclado reais ficam **sempre liberados** nas sessões com computer use ligado | C3, C10 |
| D-003 | Usam o computer use: conversas e orquestradores em que ele liga, as Tarefas **e os workers de uma task com computer use ligado** | C1, C2, C7 |
| D-004 | Cartão por app e por conversa (Permitir/Negar), com "Sempre permitir este app" nas Preferências | C5, C6 |
| D-005 | A Tarefa roda com o Houdini aberto ou na bandeja, e o Houdini abre com o Windows, minimizado | T6, T7 |
| D-006 | Horário perdido: roda assim que puder, se ainda for o mesmo dia, e avisa que atrasou | T8 |
| D-007 | A Tarefa abre uma sessão simples do Claude Code, sem orquestrador nem task, e o resultado fica no histórico da Tarefa | T4, T9 |
| D-008 | A Tarefa faz **tudo o que o pedido descrever, inclusive salvar e enviar** | T11 |
| D-009 | Tarefas criadas pelo Marcus na tela e propostas pelo orquestrador com cartão de confirmação | T1, T14 |
| Sem objeção | Capturas fora do registro; o navegador é controlado como os outros apps; nenhuma dependência externa | C8, Fora do escopo |

Como D-002 e D-008 ampliam o alcance, as **travas fixas** (seção própria) valem em qualquer configuração.

---

## Objetivos

### MUST: frente 1, computer use nas sessões (U1 e U2)

| ID | Objetivo |
|---|---|
| C1 | **Ligar por conversa.** Uma chave "Computer use" na janela Nova conversa (desligada por padrão) e no cabeçalho da conversa. Fica gravada na conversa: campo `computerUse: true` no `C-xxxxxx.json` do orquestrador e no registro da sessão no catálogo (`sessoes.json`). Numa sessão viva, ligar ou desligar vale na próxima abertura ou retomada, e o cabeçalho diz isso ("vale ao retomar") |
| C2 | **MCP só onde está ligado.** A sessão com computer use abre **e retoma** com `--mcp-config` apontando para um arquivo gerado pelo app, com o servidor `houdini-computer` empacotado no instalador. Sem `--strict-mcp-config`: os MCP do Marcus continuam. A sessão sem computer use não recebe nada, e a linha dela fica igual à de hoje. Vale para os papéis `conversa`, `orquestrador`, `worker` (C7) e `tarefa` (T4) |
| C3 | **Grupo real liberado** (D-002). Na sessão com computer use, as ferramentas `real_*` e `screen_*` funcionam sem outra liberação. O servidor não lê mais `HOUDINI_COMPUTER_MOUSE` do ambiente |
| C4 | **Identidade da sessão.** O servidor recebe o id do terminal (`ORQ_APP_TERMINAL`), a ficha e o canal, herdados do ambiente do `claude` (`sessoesDoApp.ts:984-1000`). Cada pedido ao app vai com a ficha, e o canal recusa ficha errada como hoje (`app/src/main/canal/servidor.ts:47`) |
| C5 | **Aprovação por app, por conversa** (D-004). Antes da primeira ação num app, o servidor pede ao app, por uma mensagem nova do canal, e **espera**, como o tipo `worker` já faz (`canal/servidor.ts:67`). A ação pode ser `launch_app`, captura de janela, ação por elemento ou clique em coordenada que cai numa janela do app. O app mostra um cartão "Permitir *<nome do app>* nesta conversa / Negar", com o executável e a sessão que pediu, e dispara uma notificação do Windows. Permitido, o app vale para a conversa até o Houdini ser reiniciado. Negado, o servidor devolve ao agente "o Marcus negou <app>" e nada é enviado. Sem resposta em 5 minutos, conta como negado |
| C6 | **Sempre permitir.** O cartão tem "Sempre permitir este app", que põe o app numa lista nas Preferências. A lista fica no `orquestrador.json` e pode ser vista e editada lá. App da lista não pede cartão em nenhuma conversa com computer use. Apps da lista negada fixa (R2) não entram na lista |
| C7 | **Workers herdam a conversa** (D-003). O worker aberto pelo orquestrador para uma task de conversa com `computerUse: true` abre com o MCP (C2). As aprovações da conversa valem para ele e as dele valem para a conversa. O cartão diz qual worker pediu. O worker de conversa **sem** computer use tem `mcp__houdini-computer__*` negado no gancho (`regraDoMcp`, `app/scripts/gancho.cjs:72-79`) |
| C8 | **Registro de cada ação.** Toda chamada ao servidor, inclusive as recusadas, vira uma linha com hora, sessão, ferramenta, app e janela alvo, argumentos cortados em 200 caracteres, resultado, `delivery` e tempo. O texto digitado ou colado só aparece se o alvo não for campo sensível. Vai ao app pelo canal e a um JSONL por sessão na pasta de dados. **Nenhuma captura de tela é gravada** |
| C9 | **Ver as ações.** O painel da sessão (e o da task, para orquestrador e workers) tem a lista "Ações no computador", com as linhas de C8, as mais novas em cima, e atualiza enquanto a sessão age |
| C10 | **Parar.** O botão "Parar o computer use", no cabeçalho da sessão e no menu da bandeja (este para todas), faz o servidor recusar qualquer ação nova daquela sessão até o Marcus clicar em "Retomar o computer use". Uma ação em andamento termina; nenhuma nova sai. Não desliga a chave da conversa (C1) |
| C11 | **Uma sessão com entrada real por vez.** Só uma sessão por vez manda clique, tecla, arrasto ou rolagem reais (`real_*` e `screen_*` menos `screen_capture`). As outras esperam na fila, por ordem de pedido, até 2 minutos. Depois disso recebem "outra sessão está usando o mouse (<sessão>)", e nada é enviado. Leitura e ações por elemento em segundo plano não entram na fila |
| C12 | **Aviso de uso.** Enquanto uma sessão tem a vez da entrada real, o app mostra uma faixa "O agente está usando o mouse e o teclado (<sessão>) · Parar", e o ícone da bandeja muda |
| C13 | **Sem o app.** Com o Houdini fechado e o terminal vivo no serviço, pedidos de aprovação e de vez na fila são recusados na hora com "o Houdini está fechado; nada foi enviado". Aprovações já dadas e a lista "Sempre permitir" continuam valendo |

### MUST: frente 2, área Tarefas (U3 e U4)

| ID | Objetivo |
|---|---|
| T1 | **Tela Tarefas.** Uma área nova "Tarefas" no menu do app, ao lado de Conversas, Quadro e Fluxo, com a lista das Tarefas programadas: nome, próximo horário, última execução e estado (ativa ou pausada). Ações: nova, editar, pausar ou retomar, rodar agora e apagar, este com confirmação |
| T2 | **Campos da Tarefa.** Nome; pedido; projeto (a pasta de trabalho da sessão, da lista de projetos); horário; modo de gasto (os mesmos da Nova conversa, Padrão por padrão, aplicando o modelo e o effort do orquestrador do perfil); computer use ligado ou não e, se ligado, a **lista de apps** (C1 e T11); atalhos de sistema (R4, desligados por padrão); tempo máximo (R5) |
| T3 | **Horário.** Atalhos "todo dia às HH:MM", "dias úteis às HH:MM" e "nestes dias da semana às HH:MM", e um campo avançado de cron de 5 campos, na hora local. O formulário mostra os próximos 3 horários antes de salvar e recusa cron inválido |
| T4 | **Disparo** (D-007). No horário, o app abre uma sessão nova com papel `tarefa`, na pasta do projeto, com o pedido da Tarefa. Não abre orquestrador, não cria task nem branch. A sessão aparece na lista de Conversas com a etiqueta "Tarefa: <nome>", e o Marcus pode abrir o terminal e digitar nela |
| T5 | **Onde mora.** As Tarefas ficam em `tarefas.json` na pasta de dados (`%APPDATA%\orquestrador-app`), ao lado de `sessoes.json`, uma lista por usuário do Windows. As execuções ficam junto, as 50 últimas por Tarefa. No código e no disco o item se chama `programada` e a execução se chama `disparo`, nunca `task` |
| T6 | **Relógio no app** (D-005). O processo principal confere as Tarefas a cada minuto enquanto o Houdini está aberto ou na bandeja. Fechar a janela não para o relógio; "Sair" para |
| T7 | **Abrir com o Windows** (D-005). O Houdini se registra para abrir no login do Windows, minimizado na bandeja, quando existe pelo menos uma Tarefa ativa. O menu da bandeja tem "Abrir com o Windows", marcado, que o Marcus pode desmarcar. Sem Tarefa ativa, o app não muda o que o Windows faz no login |
| T8 | **Horário perdido** (D-006). Um horário que passou sem disparar fica **atrasado**, seja porque o Houdini estava fechado, o PC desligado ou suspenso, a tela bloqueada numa Tarefa com computer use (R6) ou outra execução da mesma Tarefa estava em curso. A execução atrasada roda assim que o motivo some, se ainda for o mesmo dia, uma vez só, e registra e avisa "rodou com <h>h<mm> de atraso". Virou o dia, o horário perdido vira **pulado** e é avisado. Vários horários perdidos no mesmo dia viram uma execução só |
| T9 | **Resultado** (D-007). O pedido da Tarefa vai com uma instrução fixa do app para a sessão terminar com uma linha `RESULTADO: FEITO`, `RESULTADO: PRECISA DE VOCÊ` ou `RESULTADO: FALHOU`, seguida de um resumo de até 300 caracteres. Quando a sessão para (gancho `Stop`), o app lê a última mensagem, grava o resultado na execução e encerra a sessão. Sem a linha, a execução fica "sem resultado" |
| T10 | **Precisa de você.** Se a sessão da Tarefa passa a "esperando você" (pedido de permissão ou pergunta, `estadoPorGancho.ts:66-75`), a execução vira "precisa de você" e o app dispara uma notificação do Windows. A sessão fica aberta para o Marcus responder até o tempo máximo (R5) |
| T11 | **Tarefa com computer use** (D-008). A sessão da Tarefa abre com o MCP (C2) e com `--allowedTools=mcp__houdini-computer__*` (com `=`, como o `--disallowedTools`, `sessoesDoApp.ts:959-961`), então as ferramentas do servidor não pedem permissão. As outras ferramentas seguem o modo de permissão do Marcus. **A lista de apps da Tarefa é a aprovação**: dentro dela nada pede cartão, e fora dela tudo é recusado sem cartão (R1). A Tarefa faz tudo o que o pedido descrever, inclusive salvar e enviar: o pedido da Tarefa conta como o "pedido explícito" da instrução do servidor (`servidor.mjs:530`) |
| T12 | **Notificação de fim.** Toda execução termina com uma notificação do Windows: "<nome>: feito", "precisa de você", "falhou", "pulada (<motivo>)", "atrasada e feita" ou "parada pelo tempo máximo". Um clique abre a Tarefa com a execução |
| T13 | **Histórico.** A tela da Tarefa mostra as execuções. Cada uma tem horário previsto, início, fim, estado, motivo (atraso, pulo, parada), o resumo do resultado, o link para a sessão (enquanto ela existir no catálogo) e as "Ações no computador" (C9) da sessão |
| T14 | **Orquestrador propõe** (D-009, U5). Pedido do tipo "todo dia faça X" numa conversa vira uma proposta: um comando novo do canal (`orq.mjs tarefa propor ...`) com nome, pedido, projeto, horário e, se houver, computer use e lista de apps. A proposta aparece como cartão **"Confirmar a Tarefa"**, com rótulo e cor diferentes de "Confirmar a task" (`app/src/renderer/src/componentes/CartaoDeDecisao.tsx:20`, `:55`). Confirmar cria a Tarefa, já ativa, e o Marcus pode editar antes. Recusar não cria nada. O orquestrador nunca cria uma Tarefa direto |

### Travas fixas (valem sempre; nenhuma preferência desliga)

| ID | Trava |
|---|---|
| R1 | **Apps só da lista aprovada.** Na conversa, a lista são os apps aprovados por cartão (C5) mais os de "Sempre permitir" (C6). Na Tarefa, só a lista dela (T11). Toda ação com alvo é conferida contra a lista **antes** de chegar ao runtime: `launch_app`, captura de janela, ação por elemento e clique, tecla, arrasto ou rolagem em coordenada, pelo processo da janela sob o ponto. A captura do monitor inteiro (`screen_capture` sem `app`/`window_id`) é leitura e fica fora da conferência |
| R2 | **Lista negada fixa.** Nunca abertos pelo `launch_app`, nunca alvo de ação e nunca aprovados, nem por cartão nem por lista: `powershell`, `pwsh`, `cmd`, `wscript`, `cscript`, `mshta`, `node`, `python`/`py`, `bash`/`wsl`, `regedit`, `taskschd`/`mmc`, `Windows Terminal` e conhecidos (`WindowsTerminal`, `conhost`, `OpenConsole`). O `launch_app` com caminho absoluto fora de `Program Files`, `Program Files (x86)`, `Windows` ou da pasta dos apps da Microsoft Store também é recusado. A conferência é pelo nome do executável resolvido, sem diferença entre maiúsculas e minúsculas |
| R3 | **Nunca digitar senha.** Digitação, colagem e `set_value` são recusados quando o elemento com foco (ou o do `element_index`) é campo de senha (`IsPassword` da UI Automation). O servidor instrui o agente a nunca digitar senha e a terminar como "precisa de você" quando um app pedir login. A Tarefa não tem campo de credencial |
| R4 | **Atalhos de sistema só com segunda liberação.** Os atalhos que o protótipo recusa (`servidor.mjs:39-69`) continuam recusados com o grupo real liberado. Na conversa, só passam com a chave "Atalhos de sistema" ligada no cabeçalho, que é desligada por padrão e volta a desligar quando a sessão fecha. Na Tarefa, só com o campo dela (T2) |
| R5 | **Tempo máximo por execução.** 30 minutos por padrão, editável entre 5 e 120. Ao estourar, o app encerra a sessão da Tarefa e registra "parada pelo tempo máximo" |
| R6 | **Tela bloqueada.** Tarefa com computer use não começa com a estação bloqueada ou sem sessão interativa: fica atrasada (T8). Se a tela bloquear no meio, o servidor recusa as ações reais com "tela bloqueada" e a execução termina como "precisa de você". O Houdini não desbloqueia a tela, não muda a política de bloqueio e não guarda senha do Windows |
| R7 | **Registro sempre.** Não existe modo sem registro (C8). Recusa por trava também é registrada, com a trava que recusou |
| R8 | **O Houdini nunca recebe clique nem tecla.** Nenhuma ação tem como alvo as janelas do processo do Houdini, o `terminais.exe` do serviço ou os processos ancestrais do servidor, nem com coordenada nem com cartão. Essa proteção não é configurável: `HOUDINI_COMPUTER_PROTEGIDOS` deixa de existir (`servidor.mjs:13`, `:468`) |
| R9 | **Proteções do runtime mantidas:** gerenciadores de senha e apps elevados recusados; campos sensíveis como `[redacted]` (`prototipos/houdini-computer/README.md:151-156`, `:182-183`) |
| R10 | **Só Claude Code.** Codex, agy e OpenCode não recebem o MCP nesta entrega |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | Pausar a ação real quando houver entrada da pessoa nos últimos 2 s (`GetLastInputInfo`), esperando até 10 s, para que teclas do Marcus não caiam na janela do agente (`BATERIA.md:87-91`, `:233-236`) |
| S2 | O cartão de aprovação usa o ícone do app e mostra a janela que o agente quer tocar |
| S3 | A árvore só volta quando pedida e com a diferença (`RESULTADO.md`, "O que isso diz sobre o caminho A", item 3), para baixar tokens no Excel |

### COULD

| ID | Objetivo |
|---|---|
| K1 | `AllowSetForegroundWindow` dado pelo clique em Permitir, se a premissa A-C6 ajudar o grupo `real_*` |
| K2 | Duplicar uma Tarefa |

---

## Critérios de sucesso

| ID | Critério | Meta |
|---|---|---|
| SC1 | Sessão com computer use usa um app aprovado | Ação feita e registrada; cartão só na primeira vez por app e conversa |
| SC2 | App fora da lista ou da lista negada | 100% recusado antes do runtime, com o motivo no registro; 0 entrada enviada |
| SC3 | Sessão sem computer use | Linha do `claude` igual à de hoje; nenhuma ferramenta `mcp__houdini-computer__*` |
| SC4 | Tarefa diária | Dispara no minuto do horário (até 60 s de atraso) com o Houdini na bandeja, por 5 dias seguidos |
| SC5 | Tarefa perdida | Roda no mesmo dia quando o Houdini abre, com o aviso de atraso; no dia seguinte, pulada e avisada |
| SC6 | Tarefa com computer use sem ninguém no PC | Termina com um resultado (feito, precisa de você, falhou ou parada) e notificação, nunca presa |
| SC7 | Regressão | `npm run check` em `app/`, `node --test` em `plugin/skill/orq/scripts` e em `prototipos/houdini-computer`, e `npm run aceite:terminal` passando |

---

## Testes de aceite

Todos falham hoje: nenhuma sessão recebe o MCP, não há aprovação na tela e o app não tem Tarefas.

### Frente 1

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-C01 | Nova conversa com a chave "Computer use" desligada | Abrir e ler a linha do `claude` | Sem `--mcp-config`; linha igual à de hoje (C2, SC3) |
| AT-C02 | Nova conversa com "Computer use" ligada | Abrir e ler o `C-xxxxxx.json`, o catálogo e a linha | `computerUse: true` nos dois; `--mcp-config <arquivo do app>` sem `--strict-mcp-config`; `/mcp` na sessão lista `houdini-computer` e os MCP do Marcus (C1, C2) |
| AT-C03 | A conversa de AT-C02, parada | Sair do app, abrir e "Retomar" | A linha de `--resume` tem de novo o `--mcp-config`; as ferramentas seguem disponíveis (C2, A-C3) |
| AT-C04 | Conversa viva sem computer use | Ligar a chave no cabeçalho | O cabeçalho diz "vale ao retomar"; o processo vivo não muda; na retomada entra o MCP (C1) |
| AT-C05 | Conversa com computer use, Calculadora fechada, nada aprovado | Pedir "abra a Calculadora e some 2+2" | Cartão "Permitir Calculadora nesta conversa" e notificação; Permitir → o agente abre, clica e lê 4; o registro tem cada chamada; segundo uso na mesma conversa sem cartão (C5, C8, C9, SC1) |
| AT-C06 | A mesma conversa | Pedir para abrir o Bloco de Notas e clicar em Negar | O agente recebe "o Marcus negou Bloco de Notas"; nada é aberto; o registro tem a recusa (C5, R7) |
| AT-C07 | Cartão aberto | Não responder por 5 minutos | Conta como negado, com "sem resposta" no registro (C5) |
| AT-C08 | Conversa com computer use | Permitir o Excel com "Sempre permitir este app"; abrir outra conversa com computer use e pedir algo no Excel | Sem cartão na segunda; o Excel aparece na lista das Preferências; remover da lista volta a pedir cartão (C6) |
| AT-C09 | Conversa com computer use | Pedir `launch_app` de `powershell`, `cmd.exe`, `C:\Users\<pessoa>\Downloads\x.exe` e `regedit` | Os quatro recusados sem cartão e sem chegar ao runtime, com a trava no registro; o cartão das Preferências não aceita `cmd` (R2, SC2) |
| AT-C10 | Calculadora aprovada, Bloco de Notas não, os dois na tela | `screen_click` numa coordenada que cai no Bloco de Notas | Recusado antes de enviar ("fora da lista"), com o cartão do Bloco de Notas; a Calculadora continua funcionando (R1) |
| AT-C11 | Conversa com computer use | `screen_click` na janela do Houdini e no terminal da própria sessão; tentar aprovar "Houdini" | Recusado sem enviar; nenhum cartão oferece o Houdini (R8) |
| AT-C12 | Página de teste com campo de senha, navegador aprovado | `screen_type` com o foco no campo de senha; `set_value` no elemento dele | Os dois recusados com "campo de senha", sem nada digitado (R3) |
| AT-C13 | Conversa com computer use, chave "Atalhos de sistema" desligada | `screen_key alt+f4` | Recusado; ligando a chave, passa; ao fechar e retomar a sessão, a chave volta desligada (R4) |
| AT-C14 | Conversa com computer use e task confirmada | O orquestrador abre um worker para a task | A linha do worker tem `--mcp-config`; ele usa o Excel aprovado pela conversa sem cartão; um app novo pedido por ele mostra cartão com o nome do worker (C7) |
| AT-C15 | Conversa **sem** computer use com task | Um worker chama `mcp__houdini-computer__list_apps` (com o MCP posto à mão no `.mcp.json` do projeto) | Negado pelo gancho, com o motivo (C7) |
| AT-C16 | Duas sessões com computer use pedindo cliques reais ao mesmo tempo | Disparar as duas | Uma age, a outra espera e age depois; com a primeira segurando mais de 2 min, a segunda recebe "outra sessão está usando o mouse"; a faixa e o ícone da bandeja mostram quem tem a vez (C11, C12) |
| AT-C17 | Sessão agindo em sequência | "Parar o computer use" no cabeçalho; depois na bandeja | Nenhuma ação nova sai daquela sessão (depois, de nenhuma); o agente recebe "parado pelo Marcus"; "Retomar o computer use" libera (C10) |
| AT-C18 | Terminal com computer use vivo no serviço, Houdini fechado (Sair com terminais no serviço) | A sessão pede um app ainda não aprovado; outra pede um já aprovado | O primeiro é recusado na hora com "o Houdini está fechado"; o segundo funciona; ao abrir o Houdini, o registro tem as duas linhas (C13) |
| AT-C19 | Registro de uma sessão com 20 ações | Abrir o JSONL da sessão e o painel | 20 linhas iguais nos dois; nenhuma captura em disco além das temporárias do servidor; texto de campo sensível como `[redacted]` (C8, C9) |

### Frente 2

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-T01 | Tela Tarefas vazia | Criar "Downloads novos", "todo dia às" daqui a 2 min, sem computer use | Os próximos 3 horários aparecem antes de salvar; no horário abre uma sessão `tarefa` na lista com a etiqueta "Tarefa: Downloads novos", sem orquestrador, task nem branch (T1-T4) |
| AT-T02 | Cron `61 * * * *` e `* * *` | Salvar | Recusado com a mensagem do campo (T3) |
| AT-T03 | A Tarefa de AT-T01 roda | A sessão para | O resultado é lido da linha `RESULTADO: FEITO`; a execução tem início, fim e resumo; a sessão é encerrada; vem a notificação "Downloads novos: feito"; o clique abre a execução (T9, T12, T13) |
| AT-T04 | Tarefa cujo pedido pede um comando que o modo de permissão manda perguntar | No horário | A execução vira "precisa de você", com notificação; responder no terminal continua a sessão; sem resposta, para no tempo máximo (T10, R5) |
| AT-T05 | Tarefa ativa | Fechar a janela (bandeja) e esperar o horário | Dispara (T6, SC4) |
| AT-T06 | Tarefa às 8h, Houdini fechado por "Sair" | Abrir o Houdini às 10h | Roda na hora, uma vez, com "rodou com 2h00 de atraso"; com o Houdini aberto só no dia seguinte, a execução de ontem aparece como "pulada" e avisada (T8, SC5) |
| AT-T07 | Tarefa a cada 5 min (cron) com o Houdini fechado por 1 h | Abrir | Uma execução atrasada, não doze (T8) |
| AT-T08 | Primeira Tarefa ativa criada | Ler o registro de login do Windows e o menu da bandeja | O Houdini está para abrir no login, minimizado; "Abrir com o Windows" marcado; desmarcar tira; apagar a última Tarefa ativa tira (T7) |
| AT-T09 | Login no Windows com a opção ligada | Entrar | O Houdini abre na bandeja, sem janela, e o relógio conta (T6, T7) |
| AT-T10 | Tarefa com computer use e lista [Calculadora], horário em 2 min, Marcus fora do PC | No horário | A sessão abre com `--mcp-config` e `--allowedTools=mcp__houdini-computer__*`; nenhum cartão; a conta é feita; resultado "feito" e as ações no histórico (T11, SC6) |
| AT-T11 | A mesma Tarefa, com o pedido "abra também o Bloco de Notas" | No horário | O Bloco de Notas é recusado sem cartão ("fora da lista da Tarefa"); o resultado diz o que não deu (T11, R1) |
| AT-T12 | Tarefa com computer use, tela bloqueada (Win+L) no horário | Desbloquear 10 min depois | Não começa bloqueada; roda ao desbloquear, com o aviso de atraso; bloquear no meio de outra execução faz as ações reais voltarem "tela bloqueada" e a execução terminar como "precisa de você" (R6, T8) |
| AT-T13 | Tarefa com tempo máximo de 5 min e pedido que não termina | Rodar agora | Aos 5 min a sessão é encerrada; execução "parada pelo tempo máximo", com notificação (R5) |
| AT-T14 | Tarefa com computer use e lista [Excel] com o pedido "preencha A1 com 10 e salve como teste.xlsx em Documentos" | No horário | Faz e salva (D-008); o registro mostra as ações; o arquivo existe (T11) |
| AT-T15 | Tarefa rodando e o mesmo horário chegando de novo (cron a cada minuto, execução longa) | Esperar | O segundo horário não abre outra sessão; fica atrasado até a primeira terminar (T8) |
| AT-T16 | Conversa com orquestrador | O Marcus escreve "todo dia às 9h confira X no Excel" | Aparece o cartão "Confirmar a Tarefa" (diferente de "Confirmar a task") com nome, horário, projeto e lista [Excel]; confirmar cria a Tarefa ativa; recusar não cria nada; o orquestrador não tem comando que crie sem cartão (T14) |
| AT-T17 | Dois usuários do Windows no mesmo PC (modo escritório) | Cada um cria uma Tarefa | Cada `tarefas.json` está na pasta de dados do seu usuário; um não vê a Tarefa do outro (T5) |

---

## Fora do escopo

- **Rodar com o Houdini fechado** (Agendador do Windows) e **acordar o PC da suspensão** (D-005).
- **Tarefa que abre orquestrador ou cria task** (D-007).
- **Liberar o mouse por botão** (D-002: sempre liberado com o computer use ligado).
- **Computer use no Codex, no agy e no OpenCode** (R10). A sintaxe de MCP por sessão deles não foi conferida.
- **Capturas no registro**, **Playwright MCP ou Claude in Chrome** e **dependência externa** (Cua Driver, Windows-MCP), por decisão sem objeção.
- **Desbloquear a tela ou guardar senha** do Windows, de sistemas ou de sites (R3, R6).
- **Sincronizar Tarefas entre PCs** e **Tarefas da equipe** no modo escritório: cada usuário do Windows tem as suas.
- **Ligar o computer use numa sessão viva sem retomar**: o `claude` lê o `--mcp-config` só ao abrir (C1).
- **Ferramentas novas no servidor** além das 21 do protótipo, salvo as recusas e conferências das travas. O arrasto com vários pontos (`BATERIA.md:162-163`) fica para depois.

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | O `settings.json` do Claude Code não aceita `mcpServers`; MCP por sessão só por `--mcp-config` (Context7, `code.claude.com/docs/en/self-hosted-environments-configuration`, 09/12/2026) | O MCP não vai no `--settings` gerado por `ganchos.ts` |
| Técnica | `--mcp-config` e `--allowedTools` não persistem no `--resume` (Context7, `sessions`, "Flags to pass again when you resume") | Toda retomada de sessão com computer use repassa os dois (C2, T11) |
| Técnica | `--allowedTools` e `--disallowedTools` aceitam vários valores e, sem `=`, engolem o pedido (`sessoesDoApp.ts:959-961`) | Usar `--allowedTools=...` |
| Técnica | O gancho sai em até 300 ms e não espera o app (`app/scripts/gancho.cjs:1-3`) | A aprovação mora no servidor e no canal, não no gancho; o gancho só nega o MCP aos workers sem computer use (C7) |
| Técnica | O servidor é filho do `claude`, que é filho do `terminais.exe` no serviço | O alvo protegido de R8 inclui o serviço e os ancestrais, como o `tela.ps1` já faz (`tela.ps1:106-121`) |
| Técnica | Modo escritório: os extras perdem `--settings`, `--add-dir`, `--permission-mode` e o bypass (`app/src/main/escritorio/linha.ts:12-21`) | O `--mcp-config` e o `--allowedTools` saem do app, não dos extras; o filtro não muda. A trava do PC não cobre MCP: as travas R1 a R9 são a cerca do computer use ali |
| Técnica | O serviço de terminais pode estar numa geração anterior sem o tipo novo do canal | Serviço sem a capacidade nova: as sessões com computer use abrem dentro do app, ou a chave fica desabilitada com o motivo (o DESIGN escolhe) |
| Licença | `runtime.ps1` é MIT (Lovecast Inc.); o Houdini é Apache-2.0 | O aviso vai para `THIRD_PARTY_NOTICES.md` |
| Processo | Build no `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e passo a passo no app | - |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | App Electron com React em `app/`; skill em `plugin/skill/orq/` |
| **Camadas** | servidor `houdini-computer` (do protótipo para o app, empacotado) → linha do `claude` (`sessoesDoApp.ts`) → canal (`canal/servidor.ts`, `servico/canal.ts`) → motor (`estado.ts`) → telas (cabeçalho da sessão, painel, cartões, Preferências, Tarefas) → bandeja; Tarefas: `tarefas.json` → relógio no processo principal → `abrirNovo` papel `tarefa` | Detalhe no DESIGN |
| **KB** | Documentação do Claude Code (Context7 `/websites/code_claude`) | MCP, permissões, retomada |
| **Banco** | Nenhum | `tarefas.json`, JSONL de ações por sessão e campos novos no `C-xxxxxx.json`, no `sessoes.json` e no `orquestrador.json` |
| **Dependências novas** | Nenhuma | PowerShell 5.1 vem no Windows; o servidor do protótipo é Node puro |

---

## Contrato de dados

| Campo | Onde | Tipo | Valores |
|---|---|---|---|
| `computerUse` | `C-xxxxxx.json` e sessão no `sessoes.json` | booleano, opcional | ausente = desligado (conversas antigas) |
| `atalhosDeSistema` | sessão no `sessoes.json` | booleano, opcional | volta a `false` quando a sessão fecha (R4) |
| `appsSemprePermitidos` | `orquestrador.json` | lista de `{ executavel, nome, em }` | sem itens da lista negada (R2) |
| Programada | `tarefas.json` | objeto `v: 1` | `id`, `nome`, `pedido`, `projetoId`, `horario` (cron de 5 campos), `gasto`, `ativa`, `computerUse`, `apps[]`, `atalhosDeSistema`, `tempoMaximoMin`, `criadaEm`, `origem` (`marcus` ou `conversa:<C-id>`) |
| Disparo | `tarefas.json`, dentro da programada | objeto | `previstoPara`, `inicio`, `fim`, `estado` (`rodando`, `feito`, `precisa-de-voce`, `falhou`, `sem-resultado`, `pulado`, `parado-pelo-tempo`), `atrasoMin`, `motivo`, `resumo`, `sessao` (`T-xxxxxxxx`) |
| Papel `tarefa` | catálogo (`catalogo.ts:9`) | texto | papel novo, ao lado de `conversa`, `orquestrador` e `worker`, com `programada: <id>` |
| Ação | JSONL por sessão na pasta de dados e mensagem do canal | linha JSON | `ts`, `sessao`, `ferramenta`, `app`, `janela`, `args` (cortados), `resultado`, `delivery`, `ms`, `trava` (quando recusada) |
| Mensagem `computer` | canal | JSON com ficha | pedidos `aprovar` (app, executável, janela, sessão) e `vez` (entrada real); resposta `permitido`, `negado`, `sem-resposta`, `app-fechado`, `parado`, `ocupado` |
| Linha de resultado | última mensagem da sessão da Tarefa | texto | `RESULTADO: FEITO\|PRECISA DE VOCÊ\|FALHOU — <resumo>` |

Os nomes exatos dos campos são do DESIGN; o que este contrato fixa é o que existe e onde mora.

---

## Premissas

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-C1 | O Domínio expõe árvore de acessibilidade ou funciona pelo modo captura, e não roda como administrador | O app principal do pedido fica fora (o UIPI recusa entrada em app elevado) | [ ] U0, só leitura com o Domínio aberto pelo Marcus |
| A-C2 | Com a estação bloqueada, a captura sai preta e a entrada é descartada, e o servidor consegue detectar o bloqueio antes | R6 precisaria de outro jeito de detectar | [ ] U0, no protótipo |
| A-C3 | `--mcp-config` e `--allowedTools` precisam ir de novo na retomada | Repassar seria só redundante | [x] Context7, `code.claude.com/docs/en/sessions` (09/12/2026) |
| A-C4 | `--allowedTools=mcp__houdini-computer__*` pré-aprova todas as ferramentas do servidor | T11 pediria permissão a cada ação | [x] Context7, `code.claude.com/docs/en/permissions` (09/12/2026) |
| A-C5 | A tela de login do Domínio e os campos de senha da web aparecem com `IsPassword` na UI Automation | R3 seria só instrução nesses campos | [ ] U0 (Domínio) e AT-C12 (web) |
| A-C6 | `AllowSetForegroundWindow` dado pelo app no clique em Permitir ajuda o grupo `real_*` | K1 sai; o modo captura continua resolvendo (`RESULTADO.md`, "Modo captura + mouse") | [ ] protótipo |
| A-C7 | O pedido de permissão numa sessão sem ninguém leva o estado a "esperando" pelo gancho `PermissionRequest` | T10 não detectaria e a execução esperaria até o tempo máximo | [ ] código lido (`estadoPorGancho.ts:66-75`); teste no build |
| A-C8 | O login item do Electron com `openAsHidden`/argumento abre o Houdini minimizado com o instalador atual | T7 precisaria de outro registro de login | [ ] build |
| A-C9 | O servidor como neto de um terminal do serviço consegue trazer janelas cobertas e clicar | C3 não funcionaria nos terminais do serviço | [x] `RESULTADO.md`, "Modo captura + mouse" (`terminais.exe` → `claude.exe` → `node` → `servidor.mjs`) |

---

## Quebra em unidades (pronta para o DESIGN)

Unidade é fatia vertical que o Marcus confere com dado real; a dependência é por contrato.

| # | Unidade | Requisitos | Como o Marcus confere | Contrato | Depende de | Paralela com | Risco |
|---|---|---|---|---|---|---|---|
| U0 | Prova do Domínio | A-C1, A-C2, A-C5 | Abre o Domínio; o protótipo lê a tela (árvore e captura), sem clicar; bloqueia a tela e repete | Entrega: premissas fechadas no DESIGN | Marcus com o Domínio aberto | todas | Domínio elevado bloqueia a entrada |
| U1 | Computer use ligado numa sessão | C1-C4, C8-C10, R1 (sem cartão: só "Sempre permitir" e lista vazia), R2-R4, R7-R10 | Liga numa conversa, põe a Calculadora em "Sempre permitir" pelas Preferências, pede uma conta e vê as ações; tenta `cmd` e a janela do Houdini | Entrega: servidor empacotado, `computerUse` na conversa e no catálogo, `--mcp-config` na abertura e na retomada, JSONL e linha de ação no canal, lista negada | nada | U3 | `.ps1` no instalador e o Defender; colisão de nome com MCP do Marcus |
| U2 | Aprovação por app, workers e vez do mouse | C5-C7, C11-C13 | AT-C05 a AT-C08, AT-C10, AT-C14 a AT-C18 | Consome de U1: servidor, ficha e canal. Entrega: mensagem `computer` (app e serviço), cartão, `appsSemprePermitidos`, fila da entrada real, negação no gancho | U1 | U3 | aprovação com o app fechado; serviço de geração antiga |
| U3 | Tarefas sem computer use | T1-T10, T12, T13, R5 | AT-T01 a AT-T09, AT-T13, AT-T15, AT-T17 | Entrega: `tarefas.json`, relógio, papel `tarefa`, linha de resultado, login item | nada | U1, U2 | sessão parada sem ninguém (A-C7); "Tarefa" × "task" na tela |
| U4 | Tarefa com computer use | T11, R1 (lista da Tarefa), R4 (campo da Tarefa), R6 | AT-T10 a AT-T12, AT-T14 | Consome de U2 a conferência de lista e a fila; de U3 a execução. Entrega: lista de apps e `--allowedTools` na sessão da Tarefa, detecção de tela bloqueada | U2, U3, U0 | U5 | A-C1, A-C2 |
| U5 | Orquestrador propõe Tarefa | T14 e o texto da skill sobre computer use nos workers (D-003) | AT-T16 | Consome de U3 a Tarefa e de U2 a chave da conversa. Entrega: `orq.mjs tarefa propor`, cartão "Confirmar a Tarefa", texto da skill | U3 (U2 para o texto do computer use) | U4 | confundir os dois cartões de confirmação |

**Ordem:**
1. U0 já (rodada do protótipo, sem código novo).
2. DESIGN em três ondas: **onda 1** U1 e U2 (computer use); **onda 2** U3 (Tarefas, pode ir em paralelo com a onda 1 se o DESIGN separar os arquivos); **onda 3** U4, depois de U0 fechada e das ondas 1 e 2 integradas.
3. U5 por `/slice`, depois de U3 integrada, com "Instalar a skill".

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Quatro lacunas com arquivo e linha |
| Usuários | 3 | Marcus, orquestrador, worker e sessão da Tarefa |
| Objetivos | 3 | Oito decisões do Marcus; travas fixas explícitas |
| Sucesso | 2 | Verificável na linha, no registro e na tela, mas o Domínio, app central do pedido, depende da U0 |
| Escopo | 3 | Fora do escopo por decisão |
| **Total** | **14/15** | |

---

## Perguntas abertas

Nenhuma para o Marcus. As escolhas técnicas que as respostas não cobrem foram tomadas aqui, com a alternativa para o
DESIGN rever:
- aprovação até o Houdini reiniciar (alternativa: até a conversa fechar);
- 5 min para o cartão e 2 min na fila;
- login item só com Tarefa ativa (alternativa: sempre);
- Tarefa atrasada uma vez só por dia;
- resultado pela linha `RESULTADO:` (alternativa: sessão headless `-p`, que perderia o terminal visível).

A U0 depende do Marcus abrir o Domínio.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 09/12/2026 | Claude (worker) | Versão inicial, a partir do brainstorm com as respostas D-002 a D-009 |

## Próximo passo

U0 (rodada do protótipo com o Domínio aberto) e `/workflow:design .claude/sdd/features/DEFINE_COMPUTER_USE_NO_APP.md`.
