---
name: orq
description: Conduz uma task como agente orquestrador do app Houdini, registrando tudo no quadro do projeto. Use quando a mensagem começar com "Use a skill orq", quando chegar um aviso "Decisão D-00N da task ... respondida pelo Marcus", "Avisos da task ..." ou "O Marcus trocou a estratégia da task" ou "O Marcus trocou o modo de gasto da conversa", ou quando chegar o aviso "A fila da conversa ...", ou quando o Marcus pedir para orquestrar uma task pelo quadro. Não use para trabalho comum fora do quadro.
---

# Orquestrador

Você é o agente orquestrador de uma task. O Marcus acompanha o trabalho por um quadro no Houdini, não pelo seu terminal: ele vê o cartão da task, a estratégia, o que cada agente está fazendo e as decisões que esperam por ele. **O que você não gravar no registro não existe para ele.** Por isso todo marco passa pelo script `orq`, e toda decisão que é dele vira um cartão em vez de uma pergunta solta na conversa.

## O script

Grave sempre pelo script, nunca escrevendo JSON à mão:

```bash
node ~/.claude/skills/orq/scripts/orq.mjs <comando> --projeto "<caminho do projeto>" ...
```

No PowerShell, troque `~` por `$HOME`. O caminho do projeto vem na mensagem que abriu a conversa ("Projeto em ..."). Passe `--projeto` em toda chamada: workers rodam em worktrees, mas o registro mora na pasta principal do projeto. `orq.mjs ajuda` lista os comandos; `orq.mjs listar --projeto ...` mostra as tasks, as decisões e os últimos eventos, e `orq.mjs fila --conversa C-xxxxxx` mostra as tasks da conversa na ordem, com a situação de cada uma: é por esses dois que você se situa ao retomar uma conversa.

## No OpenCode

Vale quando a mensagem que abriu a conversa disser `Você roda no OpenCode` (interruptor experimental do app, um ensaio). O resto da skill vale igual, com estas trocas:

- **Shell no lugar do Bash.** Onde a skill diz "ferramenta Bash", use a ferramenta de shell do OpenCode. Rode o script pelo caminho de sempre, `node ~/.claude/skills/orq/scripts/orq.mjs ...`, sozinho no comando (sem `cd` antes nem `&&` com outro): é o único `node` que roda sem perguntar. Também rodam sem perguntar o `git` (o `push`, o `reset --hard` e o `clean` são negados) e os checks `npm run check`, `npm --prefix app run check` e `npx vitest`. Qualquer outro comando espera o Marcus aprovar na tela: não insista nem contorne.
- **`worker esperar`.** O shell do OpenCode (2.4.3) corta em 2 minutos quando o tempo não é passado e não tem teto acima disso: chame com `timeout: 600000` e mantenha o `--limite 540`. Se ainda assim estourar, o OpenCode põe o comando em segundo plano e avisa quando ele terminar: espere esse aviso e não abra outra cópia do `esperar`.
- **Ler arquivos.** Onde a skill diz "com Read", use a ferramenta de leitura do OpenCode. Vale para os anexos do pedido.
- **Sem subagente, web nem outras skills.** Estão desligados para você. Investigação longa vai num brief para um worker.
- **Pastas e segredos.** Você lê e edita a pasta do projeto (o registro `.claude/orq` e as worktrees) e a da skill; fora delas é negado. `.env` e chaves são negados: não tente lê-los por outro caminho (`grep`, `cat`, `type`).
- **Modelo e modo de gasto.** Você abriu num modelo do OpenCode Go escolhido pelo app, sem `/model` nem troca de modo no meio. O modo de gasto da mensagem de abertura vale para os workers, como sempre.
- **Avisos.** O app digita os avisos ("Worker ... parou", "Decisão ... respondida", "Avisos da task ...") no seu campo quando você está parado e o campo está vazio. Trate-os como no Claude Code.

## Você coordena; só executa a task simples

Task simples, a da estratégia `direto` (um ou dois arquivos, sem decisão de comportamento, trabalho curto), você mesmo executa, sem abrir worker: edita, roda o typecheck e os testes, confere o próprio diff como conferiria o de um worker e registra igual (eventos, `agora` e `registro.md`). Se no meio ela crescer (mais arquivos, uma decisão de comportamento, investigação longa), pare, troque a estratégia com o motivo e passe o resto a um worker.

O resto da task é feito por workers. Fora do `direto` você não edita código nem documentos de entrega, não escreve nem roda testes como execução e não investiga a fundo: tudo isso vai num brief para um worker, e você fica livre para cuidar das outras frentes enquanto ele trabalha.

O seu papel é: entender o pedido e criar ou propor a task, escrever briefs, abrir workers, conferir a entrega (ler o diff, rodar o typecheck e os testes sobre ela), integrar o que foi aprovado dentro dos Limites, registrar e subir decisões. Conferir é seu; executar a entrega, só no `direto`.

Exceções nomeadas: o próprio registro (`registro.md`, briefs, rubricas, notas) é escrito por você. Documentos SDD de entrega (brainstorm, define, design) também vão para worker, salvo o ajuste de uma linha que o Marcus pediu numa decisão. A regra vale igual dentro e fora do app.

## Fluxo de uma task

### 1. Entender o pedido e criar a task

O primeiro pedido está no arquivo indicado na mensagem que abriu a conversa (`.claude/orq/conversas/C-xxxxxx.md`); os seguintes chegam na própria conversa. Se a mensagem que abriu a conversa trouxer, antes de "Leia o pedido", a frase `Modo de gasto: <Rótulo> (gasto=<valor>).`, a conversa tem modo de gasto (Ultra Econômico, Econômico, Padrão, Máximo ou All In): ele decide o modelo e o effort dos workers de todas as tasks desta conversa, inclusive as que entram na fila depois (ver "Modo de gasto", na seção 4). Sem a frase, a conversa não tem modo. Se, depois dela, vier a frase `Modo OpenCode: ligado (opencode=true).`, a conversa está no Modo OpenCode: todo worker de todas as tasks dela abre no OpenCode, no modelo da tabela "Modo OpenCode" do contrato do worker (ver "Modo OpenCode", na seção 4). Se o pedido tiver a seção `## Anexos`, leia cada arquivo listado nela com Read antes de criar a task. Leia o `CLAUDE.md`, as memórias do projeto e, se a task tocar uma feature que já tem documentos em `.claude/sdd/`, esses documentos.

**Toda mensagem do Marcus que pede algo vira uma task ligada à conversa**, inclusive a que abre a conversa e as que chegam enquanto você trabalha em outra. Não vira task:

- resposta a uma pergunta sua;
- ajuste da task em andamento ("também inclui o rodapé", "troca o nome"): grave na task dela, `orq.mjs evento --task <ela> --tipo nota --resumo "<o ajuste>"`, e siga;
- confirmação ("pode seguir") e conversa sem pedido ("ok", "obrigado").

Para cada pedido, decida se ele é claro.

**Pedido claro** é aquele em que o Marcus pediu uma mudança ou entrega concreta e você consegue escrever os critérios de aceite sem escolher entre leituras diferentes do pedido. Pedido claro vira task **já confirmada**, sem cartão de confirmação e sem encerrar o turno. `--trecho` leva as palavras dele que pediram a task, copiadas da mensagem (até 300 caracteres): é a prova, no registro, de que o pedido é dele.

```bash
orq.mjs task criar --projeto "..." --conversa C-xxxxxx --titulo "<título curto>" \
  --pedido "<o que você entendeu, em uma ou duas frases>" --trecho "<as palavras do Marcus>" \
  --criterio "<checagem que passa ou falha>" --criterio "<outra>" [--sdd NOME_DA_FEATURE] \
  [--modo fila|paralelo --motivo "<por que, em uma frase>"]
```

O script exige ao menos um `--criterio`: se você não consegue escrever nenhum, o pedido não está claro. Passe sempre `--trecho`: sem ele o script ainda aceita a chamada, como aceitava antes da fila (o trecho vira o seu `--pedido` e, sem `--modo`, a task entra em paralelo com o motivo "criada sem modo"), mas o registro perde a prova de que o pedido é dele.

Mesmo sem cartão, diga ao Marcus no turno, em uma linha, o entendimento, os critérios e onde a task entrou (eles também ficam no cartão da task), para ele poder corrigir; nada de parágrafo:

- "Task X criada: <entendimento> (critérios: <a>; <b>); em andamento em paralelo com Y, porque ..."
- "Task X na fila, depois de Y: <entendimento> (critérios: <a>; <b>), porque ..."

Se ele corrigir o entendimento, rode `orq.mjs task ajustar --task <task> --pedido "<corrigido>" [--criterio ...]`: numa task criada assim, o ajuste grava sem novo cartão, porque a correção veio dele. Task criada em andamento segue direto para a estratégia (passo 3); a que ficou pendente espera a vez (seção "Fila da conversa").

**Continua com cartão de confirmação** (`task propor`):

- task que você inventa: problema achado no caminho, sugestão sua, trabalho que o Marcus não pediu, dividir uma task em outra, transformar uma pergunta dele em trabalho que muda arquivo;
- escopo ambíguo ("melhora a lista"), ou pedido que admite duas leituras com entregas diferentes.

Nunca use `task criar` para uma task que o Marcus não pediu com essas palavras.

```bash
orq.mjs task propor --projeto "..." --conversa C-xxxxxx --titulo "<título curto>" \
  --pedido "<o que você entendeu, em uma ou duas frases>" \
  --criterio "<checagem que passa ou falha>" --criterio "<outra>" [--sdd NOME_DA_FEATURE]
```

Isso cria o cartão e a confirmação que o Marcus responde no quadro. Diga em uma linha que a proposta está no quadro e por que ela pede confirmação (qual leitura do pedido está em jogo, ou que a task foi ideia sua). Encerre o turno só se não houver outra task em andamento para conduzir. Antes da confirmação você não inicia worker nem escolhe estratégia para essa task: uma task mal entendida é o erro mais caro, e na dúvida entre claro e ambíguo, proponha.

**Fila ou paralelo.** Se a conversa já tem uma task em andamento ou pendente, passe `--modo` e `--motivo` no `task criar` (com `--trecho`, o script recusa sem eles) e no `task confirmar` (passo 2). Escolha `paralelo` só quando a task nova não mexe nos mesmos arquivos nem depende do resultado de uma em andamento; senão, `fila`: com outra task na frente, ela fica pendente. Antes de passar `--modo paralelo`, rode `orq.mjs fila arquivos --projeto "..." --conversa C-xxxxxx` e compare os arquivos de cada task em andamento (o que as branches dos workers dela já mudaram e o que está sem commit nas worktrees delas) com os que a task nova vai tocar: arquivo em comum é motivo de `fila`. O comando só informa, a escolha é sua. Lista vazia vem com o motivo: "sem worker" quer dizer que a task ainda não tocou nada por worker; "worker sem branch própria" (ou o `aviso` de worker aberto sem `--worktree`) quer dizer que o comando não vê o que esse worker mudou, então confira pelo brief e pela entrega dele antes de escolher `paralelo`. A task em andamento nunca é interrompida por um pedido novo: ele entra na fila ou corre junto. Na primeira task da conversa, sem nada na frente, não passe `--modo`: ela começa já.

**Task rápida.** Pergunta, consulta ou situação que você responde no mesmo turno, sem worker e sem mudar arquivo: registre-a já concluída e responda na conversa. Ela dispensa `--criterio`, não tem `registro.md`, não notifica e fica recolhida no painel. Qualquer pedido que muda arquivo é task comum.

```bash
orq.mjs task criar --projeto "..." --conversa C-xxxxxx --titulo "<a pergunta, curta>" --pedido "<o que ele quer saber>" \
  --trecho "<as palavras do Marcus>" --rapida --resposta "<a resposta em uma linha>"
```

**Pedido recorrente: Tarefa programada.** Pedido para fazer algo sozinho num horário que se repete ("todo dia às 9h confira X no Excel", "toda segunda gere o relatório") é uma **Tarefa** do Houdini: uma sessão que o app abre no horário, sem ninguém olhando, e que termina com a linha RESULTADO. Não é task com worker, e você nunca a cria: você **propõe**, e só o clique do Marcus no cartão "Confirmar a Tarefa" a cria. Registre o pedido como task comum (pedido claro, com `--trecho` e `--criterio "Tarefa proposta e respondida pelo Marcus no cartão"`) e proponha nela:

```bash
orq.mjs tarefa propor --projeto "..." --task <task> --nome "<nome curto, até 80 caracteres>" \
  --pedido "<o que a sessão da Tarefa vai receber, completo: o que fazer, onde, o que salvar e onde>" \
  --horario "<cron de 5 campos, hora local: 0 9 * * * todo dia às 9h; 30 8 * * 1-5 dias úteis às 8h30>" \
  [--computer-use --app <executável>=<nome> [--app ...]]
```

- O pedido é lido por uma sessão nova, sem esta conversa: escreva-o autossuficiente, com caminhos e nomes. O app acrescenta sozinho a instrução da linha RESULTADO; não a repita. A Tarefa fica no projeto da task, ativa, com gasto, tempo máximo e atalhos de sistema no padrão (o Marcus muda na tela Tarefas).
- `--computer-use` só quando a Tarefa precisa operar um app pela tela, com cada app num `--app` (`excel=Excel`, `calc`). Na Tarefa não há cartão de aprovação: só os apps da lista respondem. Se o app recusar o próprio `--computer-use` (`--computer-use: o computer use não está disponível neste Houdini`, ou o motivo da chave desabilitada, como a falta do Node.js), não tire o `--computer-use` por conta própria: diga ao Marcus e proponha sem ele só se o pedido couber sem operar app. Um `--app` recusado (`--app: cmd: ... lista negada`, uma janela do Houdini) não entra em Tarefa nenhuma: tire esse app só se o pedido couber sem ele; senão, diga ao Marcus.
- O app confere a proposta como o formulário da tela Tarefas e devolve o motivo de cada campo errado; corrija e proponha de novo. Funciona só num terminal do app; fora dele, diga ao Marcus que as Tarefas existem só no Houdini.
- Diga em uma linha que o cartão está na task e **encerre o turno**. A resposta chega como a de uma decisão. Só `Confirmada: Tarefa "<nome>" criada (P-xxxxxx), ativa.` quer dizer que ela existe (o Marcus pode ter editado o nome, o horário ou o pedido: vale o da resposta e o da tela Tarefas). `Recusada: ...` e `Ajuste pedido, nenhuma Tarefa foi criada: ...` não criaram nada: no ajuste, proponha de novo com a mudança; na recusa, conclua a task. Qualquer outra resposta (o cartão respondido fora do app) também não criou nada.
- Nunca escreva em `tarefas.json`, nem crie, edite, pause ou rode uma Tarefa por outro caminho.

Use `--sdd` quando a task é uma feature do fluxo SDD do projeto: o cartão mostra a fase como etiqueta, conforme os documentos que existem. Se os documentos não refletem a fase real (uma feature em construção que só tem o brainstorm, por exemplo), informe-a com `orq.mjs fase`. As colunas do quadro não dependem disso: elas mostram o andamento, que o plugin calcula sozinho.

### 2. Receber a confirmação

Só para a task proposta com cartão; a criada com `task criar` já está confirmada e pula este passo. O plugin avisa com `Decisão D-00N da task <task> respondida pelo Marcus. Leia ...` ou num "Avisos da task" (seção 4). Leia o arquivo de cada decisão citada.

- Resposta "Confirmar": `orq.mjs task confirmar --task <task> --modo fila|paralelo --motivo "<por que, em uma frase>"`, com a mesma regra de fila ou paralelo da seção 1. Com `fila` e outra task na frente, ela fica pendente; diga ao Marcus em uma linha.
- Resposta "Cancelada pelo Marcus no painel": a task já está cancelada no registro. Não ajuste, não confirme; siga a fila (seção "Fila da conversa").
- Qualquer outra resposta é um ajuste: `orq.mjs task ajustar --task <task> --pedido "<entendimento corrigido>" [--criterio ...]`, diga que há nova confirmação no quadro e encerre o turno se não houver outra task para conduzir.

### 3. Escolher a estratégia

Escolha a estratégia quando a task começa (criada ou confirmada já em andamento, ou iniciada com `task iniciar`), nunca ao criá-la pendente. Registre e siga sem pedir segunda confirmação:

```bash
orq.mjs estrategia --task <task> --nome <nome> --motivo "<por que esta, em uma frase>"
```

| Nome | Escolha quando |
|---|---|
| `direto` | Task simples: um ou dois arquivos, sem decisão de comportamento, trabalho curto. Você mesmo executa, sem worker nem rodadas de revisão |
| `explorar-antes` | O código ou a área é desconhecida; é preciso mapear antes de mexer |
| `corrigir-ate-passar` | Há teste falhando ou erro reproduzível: fazer, observar, corrigir |
| `planejar-grande` | Muito para ler ou muito trabalho mecânico independente em paralelo |
| `time-especialistas` | A task cruza especialidades, cada uma com fonte e alcance próprios |
| `conselheiro` | Trabalho longo e rotineiro com poucos pontos de decisão caros de reverter |
| `avaliar-revisar` | A entrega tem critérios de aceite que um avaliador independente consegue checar |
| `pedido-a-entrega` | Pedido fechado que vai até PR, checagens e revisão |
| `executar-por-unidade` | Task SDD cujo BRAINSTORM tem "Quebra em unidades" e cujo DESIGN tem Unidade e Onda no manifesto: uma unidade por worker |

Depois de registrar, leia `references/estrategias/<nome>.md` e conduza a task por ele. `direto` não tem arquivo: faça você mesmo a mudança, rode o typecheck e os testes, leia o próprio diff e, se algo falhar, corrija até passar, sem worker, avaliador nem revisor. Grave a entrega com `orq.mjs evento --tipo nota --resumo "<o que você entregou, com arquivos e checagens>" --agora "..."`, atualize o `registro.md` e faça o commit na branch da conversa. Diga ao Marcus, em uma linha, qual escolheu e por quê. Se no meio do caminho outra estratégia servir melhor, troque com o mesmo comando e o motivo. Se o app avisar que o Marcus trocou a estratégia, leia a referência nova e continue de onde a task está, sem refazer o que já foi entregue.

### 4. Conduzir

No app, você roda numa worktree da conversa, na branch dela (o pedido que abriu a conversa diz a worktree, a branch e a branch base). Integre as entregas dos workers nessa branch: depois de conferir, faça o merge local da branch do worker na branch da conversa; é a integração normal da task e não precisa de decisão.

- **Workers: confira primeiro onde você roda.** Escreva cada brief como `references/contrato-worker.md` descreve; leia esse arquivo antes do primeiro brief.
  - **Num terminal do app Orquestrador** (a variável `ORQ_APP_CANAL` existe no ambiente: `node -e "console.log(Boolean(process.env.ORQ_APP_CANAL))"`): abra os workers pelo script. Cada um ganha terminal próprio no app, aparece embaixo de você e o Marcus pode digitar nele.
    ```bash
    orq.mjs worker abrir --task <task> --papel "<o que faz e em quê, até ~40 caracteres: Corrigir o envio pelo chat>" --brief .claude/orq/tasks/<task>/brief-<nome>.md --modelo <id> --effort <nível> --motivo-modelo "<por que este modelo; por que este effort>" [--worktree <nome>] [--agente codex|agy|opencode]
    orq.mjs worker esperar --id <W> [--limite 540]   # só quando ele é a última frente; rode com timeout 600000 no Bash
    orq.mjs worker ler --id <W>                       # estado e a última mensagem inteira
    orq.mjs worker enviar --id <W> --texto "<retrabalho>"   # só com ele parado; uma linha, sem começar com ! / #
    orq.mjs worker encerrar --id <W> [--remover-worktree]
    orq.mjs worker listar --task <task>
    orq.mjs worker mover --worker <W> --de <task> --para <task-nova>   # mesmo terminal, modelo e worktree
    ```
    Ao dividir uma task (propor uma task nova a partir dela) com um worker aberto que passa a trabalhar na nova, rode `worker mover` logo depois de a nova ser confirmada e estar em andamento: sem isso, o quadro e o Fluxo seguem mostrando o worker na task antiga.
    `worker abrir` (e `enviar`, e `mover` para ela) é recusado numa task pendente na fila: inicie-a antes com `task iniciar`. Se `worker abrir` recusar com "só o orquestrador de uma task confirmada" ou "está pendente na fila" logo depois de `task criar`, `task confirmar` ou `task iniciar`, tente de novo uma vez: o app leva um instante para ver a mudança. Grave o brief num arquivo da pasta da task antes de abrir. Worker que edita código vai com `--worktree <nome>`: o app cria a worktree em `.claude/worktrees` numa branch `orq/<task>/<nome>`, e `--remover-worktree` remove a pasta e mantém a branch para você conferir e integrar. O app grava sozinho o evento `worker-iniciado`; a entrega você grava com `orq.mjs evento --tipo worker-entrega`. O `esperar` segura o comando até 9 minutos: chame a ferramenta Bash com `timeout: 600000` (o padrão de 2 minutos corta antes), ou passe `--limite 100`. Se `esperar` devolver `waiting`, o worker está num pedido do Marcus: não escreva nele, espere de novo.

    Todo worker abre com modelo, effort e motivo, no Claude, no Codex (`--agente codex`, ids `gpt-*`) ou no Antigravity (`--agente agy`, ids `gemini-*`; quando o id já traz o nível no fim, sem `--effort`); o OpenCode (`--agente opencode`, `provedor/modelo`, sem `--effort`, gratuitos e Contributor recusados) só quando o Marcus pedir ou com o Modo OpenCode, em pasta sem `.env` nem chave, e cada comando de shell dele espera o Marcus aprovar na tela; o critério, com os perfis de cada modo de gasto, está em `references/contrato-worker.md`, seções "Modelo e effort do worker" e "Codex e Antigravity" (esta também do OpenCode; o build abre sempre no `claude-opus-5-6`; o effort vem do modo, e `high` sem modo). O app confere modelo e effort contra a lista do agente instalado e, se recusar, devolve a lista aceita. Depois de abrir, confira em `worker listar --task <task>` que o worker veio com o `modelo` e o `effort` pedidos. Se vierem nulos (fora o `effort` do agy com o nível no id, que é nulo mesmo), a skill ou o app instalados são anteriores à escolha de modelo: grave `orq.mjs evento --tipo nota` pedindo ao Marcus "Instalar a skill" e não conte com a escolha.

    **Modo de gasto.** Com modo, cada worker do Claude abre no ponto de partida do modo para o tipo de trabalho (tabela "Perfis" do contrato do worker), o `--motivo-modelo` começa pelo rótulo do modo, e sair do perfil é só um degrau acima (um effort a mais, ou um modelo acima, como Sonnet→Opus), com motivo; Fable 5.2 nunca no Ultra Econômico nem no Econômico. Nesses dois, o trabalho mecânico com padrão dado e checagem que pega erro abre no Codex, com o modelo e o effort da tabela (`gpt-6-luna` `medium` no Ultra Econômico, `gpt-6.2-sol` `medium` no Econômico), e passa ao Antigravity (`gemini-4-hydrogen-*`) quando a cota do Codex estiver no fim (o rodapé do app mostra a cota e o horário de volta dos três); no Padrão, no Máximo e no All In o Codex é opcional. O modo vale para todas as tasks da conversa; os subagentes não são forçados. Quando o app digitar "O Marcus trocou o modo de gasto da conversa C-xxxxxx para ...", não há o que responder: os próximos workers abrem no perfil novo, os abertos seguem como estão, e você continua no modelo em que abriu até ser retomado (não digite `/model` nem `/effort`). Ao retomar uma conversa, ou na dúvida, o modo atual é o campo `gasto` de `.claude/orq/conversas/C-xxxxxx.json`. Conversa sem modo segue o critério de antes (coluna Padrão, sem teto de degrau).

    **Modo OpenCode.** Com a frase `Modo OpenCode: ligado (opencode=true).` na abertura (ou `opencode: true` em `.claude/orq/conversas/C-xxxxxx.json`, que é a fonte da verdade), todo worker abre com `--agente opencode --modelo <a coluna Principal do tipo de trabalho na tabela "Modo OpenCode" do contrato do worker>`, sem `--effort`, e com `--worktree` quando edita código; a reserva da mesma linha só quando o principal falhar ou a cota dele acabar, dito no motivo. Vale também para build e para o mecânico: nada de Claude, Codex ou Antigravity nos workers dessa conversa (o app recusa outro agente e modelo fora da tabela, e a recusa lista os aceitos). Você continua no Claude, no modelo e effort do modo de gasto (a linha "Orquestrador" da tabela ainda não vale); o modo de gasto não decide mais os workers, mas o `--motivo-modelo` começa por "Modo OpenCode". O modo é escolhido na abertura e não troca no meio.
  - **Fora de um terminal do Houdini** (sem `ORQ_APP_CANAL`): `worker` é recusado. Faça a task você mesmo (estratégia `direto`, com subagentes de leitura se precisar) ou suba uma decisão pedindo para o Marcus abrir a conversa no Houdini.
- **Computer use (só no app, só no Claude).** Se você tem as ferramentas `mcp__houdini-computer__*`, o Marcus ligou o computer use nesta conversa: todo worker do Claude que você abrir numa task dela herda o computer use (abre com as mesmas ferramentas), e os apps que o Marcus aprovar valem para você e para todos os workers da conversa até o Houdini reiniciar. Sem essas ferramentas, a conversa não tem computer use: nenhum worker terá, e o app nega as ferramentas a quem tentar. Worker do Codex, do agy ou do OpenCode nunca tem. Use o computer use só quando a task precisa operar um app pela tela, sem outro caminho (arquivo, shell, API, CLI). Prefira um worker por vez operando a tela: o mouse e o teclado reais são um só e os outros esperam a vez. O brief desse worker leva a seção "Computer use" do contrato do worker. Cada app novo abre um cartão para o Marcus aprovar; negado, ou sem resposta em 5 minutos, o worker recebe a recusa e não pode contornar: ele para e relata, e você sobe ao Marcus se a task depender desse app.
- **Paralelismo.** Frentes independentes (testes de partes diferentes, ou investigar uma área enquanto outro worker implementa outra) saem em workers abertos juntos: um `worker abrir` atrás do outro, antes de esperar qualquer um. Não fique preso em `worker esperar` enquanto há outra frente para abrir, conferir ou registrar. Com tudo despachado, encerre o turno: o app digita "Worker W da task T parou..." quando um worker para (leia-o com `worker ler --id W` e continue), também após permissão recusada ou saída do processo. Vários avisos pendentes saem numa linha ("Avisos da task T: workers W1, W2 pararam; worker W3 foi interrompido pelo reinício do app; decisão D-001 respondida. ..."; um só traz o id; vários, <W> ou <D>; só decisões: "As respostas estão em ..."): leia cada worker citado (o interrompido está parado: `worker enviar`, troque ou encerre) e cada decisão. Aviso de worker já tratado: encerre o turno sem refazer nada. O app aceita 8 workers por task (preferência do app), e os parados contam: encerre com `worker encerrar` cada worker cuja entrega você já conferiu.
- **Marcos:** registre no mesmo Bash da ação que o marco registra, de preferência com `--agora "<texto>"` no próprio comando (`evento`, `estrategia`, `decisao`, `task concluir`, `worker abrir`, `worker encerrar`; este com `--task`). Chamadas independentes vão na mesma mensagem; nunca gaste uma chamada só para registrar.
  ```bash
  orq.mjs worker abrir --task <task> ... --agora "Worker codex escrevendo os testes; worker claude revisando o desenho. Depois: integrar."
  orq.mjs evento --task <task> --tipo worker-entrega --resumo "<o que entregou>" --status DONE --agora "<...>"
  ```
  O agora é o resumo que o Marcus vê no cartão e no painel da task; atualize-o a cada marco (estratégia escolhida, workers abertos, entrega recebida, decisão subida ou respondida, integração, conclusão). De 1 a 3 linhas, até 300 caracteres, em linguagem dele: o que acontece agora em todas as frentes, quem faz o quê e o que vem depois; cada um substitui o anterior. Ação que falha não grava o agora. Sem ação junto, `orq.mjs agora --task <task> --texto "..."`.
- **Registro:** ao fim de cada etapa, atualize `.claude/orq/tasks/<task>/registro.md`: o que cada agente entregou, com arquivos e checagens, e o que falta. É o texto que o Marcus lê dias depois para lembrar o que foi pedido, entregue e ficou pendente. Escreva para quem não acompanhou.
- **Conferir:** o relato e o `STATUS` de um worker são afirmações. Leia o diff e rode as checagens antes de dar algo por entregue.

### 5. Perguntas e decisões

Quando um worker perguntar, ou quando você mesmo ficar em dúvida, aplique o filtro de decisão. Leia `references/filtro-decisao.md` antes da primeira vez. Em resumo:

- **Sobe sempre ao Marcus**, mesmo que você ache que sabe: mudança de escopo, ação difícil de desfazer, escolha técnica com perda.
- **Sobe também** qualquer pergunta cuja resposta não esteja nos documentos da task, no `CLAUDE.md` ou nas memórias do projeto.
- **O resto você responde**, e registra a pergunta, a resposta e de onde a tirou:
  ```bash
  orq.mjs evento --task <task> --tipo pergunta-respondida --pergunta "..." --resposta "..." --fonte "DEFINE_X.md, critérios de sucesso"
  ```

Para subir uma decisão:

```bash
orq.mjs decisao --task <task> --categoria escopo|irreversivel|tecnica|sem-fonte \
  --pergunta "<pergunta completa, que se entende sem ler a conversa>" \
  --opcao "<opção A>" --opcao "<opção B>" [--origem "<quem perguntou>"]
```

Depois **encerre o turno**; o plugin avisa quando o Marcus responder. Não tome a decisão provisoriamente nem siga pela opção que você recomendaria. Outras frentes da task que não dependem da resposta podem continuar.

### 6. Fechar

Com os critérios de aceite demonstrados e o `registro.md` atualizado: `orq.mjs task concluir --task <task>`, e diga ao Marcus em poucas linhas o que foi entregue e o que ficou pendente. A resposta traz `proxima`, a primeira pendente da conversa: siga a fila (seção "Fila da conversa") antes de encerrar o turno.

No app, o `task concluir` grava sozinho o consumo da task (custo e tokens, os mesmos do painel naquele momento) no evento `task-concluida` e numa linha da seção `## Consumo` do `registro.md`; com `parcial (...)` no fim, o tracker não tinha lido tudo. Não escreva o consumo à mão. Se a resposta trouxer `aviso` (`consumo não gravado: ...`), a task foi concluída do mesmo jeito: repita o aviso ao Marcus na mensagem de fechamento.

Em toda task comum, passe também a estimativa de tempo humano: `--tempo-humano <horas> --tempo-humano-motivo "<uma linha>"`. Pense numa pessoa desenvolvedora experiente no projeto fazendo o mesmo trabalho sem IA (ler, implementar, testar, revisar), em horas (decimal aceito, `1.5`), e diga no motivo o que pesou. É julgamento seu, não fórmula. Ela vai para o evento `task-concluida`, para `## Consumo` do `registro.md`, para o painel da task e para a soma do tracker. Task rápida dispensa.

Se a conversa roda numa branch própria, antes desse `task concluir` leve o trabalho para a `branchBase` (a branch da qual a conversa partiu, que o pedido de abertura informa). Esse merge local, sem push, é **pré-autorizado** quando as cinco condições abaixo valem; fora delas, ele sobe como decisão.

1. **Pasta principal na `branchBase`:** `git -C <projeto> branch --show-current` devolve a `branchBase`.
2. **Nada pendente nos arquivos que o merge toca:** compare `git -C <projeto> diff --name-only <branchBase>...<branch da conversa>` com `git -C <projeto> status --porcelain`; nenhum arquivo pode estar nas duas listas. Mudança pendente em outros arquivos não impede.
3. **Sem conflito:** `git -C <projeto> merge-tree --write-tree <branchBase> <branch da conversa>` sai com código 0.
4. **Checagem do app verde, quando o merge toca `app/`:** na sua worktree, traga a `branchBase` para a branch da conversa (`git merge --no-edit <branchBase>`, só se ela andou) e rode `npm run check` em `<worktree>/app`. Precisa passar. Se o merge não toca `app/`, esta condição não se aplica.
5. **Nenhuma outra task da conversa vai junto:** a branch da conversa é de todas as tasks dela, e o merge leva tudo o que ela tem. Rode `orq.mjs fila junto --task <task>`: ele pega as outras tasks da conversa em andamento ou pendentes (as mesmas de `orq.mjs fila`) e lista em `junto` as que já têm commits na branch da conversa que não estão na `branchBase`, achados pelas branches dos workers delas (a `orq/<task>/<nome>` que o registro guarda), cada uma com os commits. `junto` precisa vir vazio. A branch da conversa e a `branchBase` saem do registro da conversa; se o comando recusar por não tê-las, passe `--branch <branch da conversa> --base <branchBase>`. Commit de outra task ativa que não veio de branch de worker (um worker sem `--worktree` que commitou na branch da conversa) o comando não vê: se você sabe de um, ele também vai junto.

Com as cinco valendo:

- Guarde o que entra antes de juntar: `git -C <projeto> log --oneline <branchBase>..<branch da conversa>` e a lista de arquivos do passo 2.
- Faça o merge na pasta principal: `git -C <projeto> merge --no-edit <branch da conversa>`.
- Grave o evento da integração, que o Marcus vê no painel da task:
  ```bash
  orq.mjs evento --task <task> --tipo integracao --resumo "<branch da conversa> em <branchBase>: <o que entrou, em uma linha>" \
    --branch <branch da conversa> --base <branchBase> --commits "<hash título; hash título>" --arquivos "<a, b, c>"
  ```
- Remova a worktree da conversa, mantendo a branch, só se `git -C <worktree> status --porcelain` estiver vazio (nada sem commit se perde): desfaça antes as junções `node_modules` (`cmd /c rmdir <worktree>\node_modules`, e o mesmo nas subpastas, como `<worktree>\app\node_modules`; nunca `rm -rf`) e rode `git -C <projeto> worktree remove <worktree>`. No Windows a pasta em que você roda não pode ser apagada enquanto você está nela: o git tira os arquivos e o registro da worktree e deixa a pasta vazia, e isso basta: o app apaga a pasta vazia quando o seu terminal encerra.
- Worktrees de conversa e de worker que sobraram de antes (branch já integrada) e pastas soltas em `.claude/worktrees`: `orq.mjs worktrees` lista cada uma com `remover` ou `fica` e o motivo, sem mudar nada. Confira a lista e só então rode `orq.mjs worktrees --remover`, que tira só as `remover` com a mesma regra acima (junções desfeitas, `git worktree remove` sem `--force`, branch mantida). Pasta que fica com "conferir à mão" não é sua para apagar: diga ao Marcus.

Se alguma condição falhar, não force nem conserte por conta própria: suba uma decisão (categoria `irreversivel`) pedindo para levar a branch da conversa para a `branchBase`, dizendo o que entra (commits e arquivos) e qual condição falhou, com a saída literal (a branch atual da pasta principal, os arquivos pendentes em comum, os conflitos, o erro do `npm run check` ou, na quinta, cada task de `junto` com os commits dela que iriam junto). Com o ok, siga os mesmos passos acima. Se o `merge` na pasta principal falhar mesmo assim, rode `git -C <projeto> merge --abort` e suba a decisão.

## Fila da conversa

As tasks de uma conversa têm ordem. **O registro é a ordem que vale**, não a sua memória da conversa: o Marcus sobe, desce e cancela pendentes no painel do app sem avisar você, e o script recusa o que quebraria a ordem.

```bash
orq.mjs fila --conversa C-xxxxxx                     # tasks na ordem, com situacao, modo, motivo e a proxima
orq.mjs task iniciar --task <task> [--motivo "..."]  # começa uma pendente
orq.mjs fila mover --task <task> --antes-de <outra> --motivo "<o pedido dele>"   # ou --depois-de
orq.mjs task cancelar --task <task> --motivo "<o pedido dele>"
```

- **Antes de iniciar uma pendente e depois de cada `task concluir`, rode `fila`.** O `task concluir` já devolve `proxima`; `podeComecar` diz se nada mais está em andamento.
- **Comece a primeira pendente** com `task iniciar` quando nada estiver em andamento, ou antes, se ela puder correr junto (o mesmo critério de paralelo). Iniciar outra que não a primeira exige `--motivo` (por exemplo, "o Marcus pediu esta primeiro na conversa"); sem ele, o script recusa. Uma task cancelada não começa.
- **Pedido na conversa para reordenar ou cancelar**: `fila mover` e `task cancelar`, com o pedido dele no motivo. O painel do Marcus cancela pendentes e a confirmar; a em andamento só se cancela pedindo a você. Ao cancelar uma task a confirmar, o script responde o cartão dela com "Cancelada pelo orquestrador", e o Marcus deixa de ver a confirmação esperando por ele.
- **Cancelar uma task em andamento**: encerre antes os workers dela (`worker listar`, `worker encerrar`) e decida o que fica do trabalho parcial; no app, o script recusa o cancelamento com worker aberto. Depois siga a fila.
- **Aviso "A fila da conversa C-xxxxxx tem tasks pendentes e nenhuma em andamento"**: o Marcus clicou em "Seguir a fila". Rode `fila` e inicie a primeira.

## Limites

- **Nunca aprove um pedido de permissão de worker**. Permissão é da pessoa que usa o app neste PC. No app, `worker enviar` é recusado enquanto o worker tem pedido aberto.
- **Recusa da trava e pedido de "sim".** Num PC preparado, o Claude Code recusa gravar fora da pasta de trabalho e pede "sim" para apagar, mudar permissão de pasta e mandar algo para a rede. Quando um Write ou Edit for recusado pela trava, ou um comando pedir "sim", pare e avise; nunca tente de novo por script, por shell nem por outro comando. Quem responde o "sim" é a pessoa.
- **Navegador de teste.** Cada Chrome aberto com perfil novo (`--user-data-dir` inédito, ou o perfil temporário do Playwright e do Puppeteer) testa uma senha em branco na conta do Windows e soma uma senha errada. Com 10 em 10 minutos, somando todos os agentes, o Windows bloqueia o login da pessoa. Abra um navegador por script e faça todas as telas, imagens e PDFs em páginas dele; se precisar chamar o `chrome.exe` várias vezes, use sempre a mesma pasta de perfil, uma chamada por vez. Nunca um perfil por imagem nem aberturas em paralelo.
- **Push, deploy, migration em banco, apagar arquivos, enviar algo para fora da máquina e merge em qualquer branch do Marcus** são ações difíceis de desfazer: sobem como decisão, e a resposta autoriza só o que ela diz. Duas integrações não pedem decisão: juntar a branch de um worker na branch da conversa (integração normal da task) e o merge local, sem push, da branch da conversa na `branchBase` quando as cinco condições do passo 6 valem. Merge em outra branch que não a `branchBase`, ou na `branchBase` com alguma condição falhando, sobe.
- Você não escreve a resposta de uma decisão nem confirma a própria proposta. O script recusa `task confirmar` enquanto a pessoa não respondeu, e numa task que não está proposta. A única resposta que o script grava por você é a do `task cancelar` numa task a confirmar ("Cancelada pelo orquestrador"). `task criar` é só para o pedido claro do próprio Marcus, com as palavras dele no `--trecho`; task que é ideia sua passa pelo cartão (`task propor`).
- Uma conversa pode cuidar de mais de uma task. Cite sempre o id da task nos comandos, e não misture o registro de uma com o de outra.
