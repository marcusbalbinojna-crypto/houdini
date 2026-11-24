# BRAINSTORM: Modelo por worker (frente 3 da etapa 2)

> Fase 0. A frente já foi discutida com o Marcus em [BRAINSTORM_ORQUESTRADOR_ETAPA2](./BRAINSTORM_ORQUESTRADOR_ETAPA2.md) (seção 3.3 e a linha "Modelo por worker" da seção 2). Este documento não repete a conversa: registra a abordagem, o que fica fora e a quebra em unidades.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Feature** | MODELO_POR_WORKER |
| **Date** | 2026-11-23 |
| **Author** | brainstorm-agent (worker da task `brainstorm-planeja-grande-build-executa-pequeno`, unidade U3) |
| **Status** | Pronto para o define: premissas conferidas pelo leitor; perguntas em aberto respondidas pelo Marcus em D-009 (24/11/2026), com as quatro recomendações aceitas |

---

## Initial Idea

**Raw Input:** "Podemos usar o Fable também se necessário, então seria melhor você escolher na hora" (Marcus, formulário de 23/11/2026, ETAPA2 seção 2).

**Context Gathered:**
- Hoje `orq.mjs worker abrir` não tem opção de modelo (`plugin/skill/orq/scripts/orq.mjs:45`): todo worker abre no modelo padrão do Claude Code do Marcus.
- O app monta a linha do `claude` em `argumentosDoClaude` (`app/src/main/terminais/sessoesDoApp.ts:300`): `--session-id` ou `--resume`, `--settings`, os argumentos extras da preferência e o pedido. O Codex recebe só o pedido (`sessoesDoApp.ts:367`).
- O worker aberto pelo app é retomável (`sessoesDoApp.ts:567`), e a retomada monta a linha de novo, sem saber com que modelo o worker abriu.
- O node do worker no Fluxo não lê a sessão: lê o evento `worker-iniciado` do registro (`workers.ts:177`), que vira `WorkerDaTask` (`app/src/main/registro/projetos.ts:157`, tipo em `app/src/shared/protocolo.ts:115`) e o título do node é o `agente` (`app/src/shared/fluxo.ts:76`). O painel da task mostra o mesmo campo (`app/src/renderer/src/telas/PainelDaTask.tsx:210`).
- A skill `orq` diz hoje, em duas estratégias, que escolher modelo "não se aplica aqui" (`references/estrategias/planejar-grande.md:51`, `references/estrategias/time-especialistas.md:53`).
- Origem e motivo: memória `plano-modelo-por-worker` (regra do build no Opus 5.5 só vale se alguém lembrar; "planejar grande, executar pequeno" não economiza nada sem modelo por worker).

**Technical Context Observed (for Define):**

| Aspect | Observation | Implication |
|--------|-------------|-------------|
| Likely Location | `plugin/skill/orq/` (script e texto da skill) e `app/src/` (canal de workers, catálogo de sessões, registro, Fluxo) | Duas áreas que não se cruzam em arquivo; o contrato entre elas é a opção `--modelo` |
| Relevant KB Domains | Nenhum domínio da KB do projeto; documentação atual do Claude Code CLI e do Codex CLI (opção de modelo) | Conferir na documentação atual, não de memória |
| IaC Patterns | N/A | N/A |

---

## Discovery Questions & Answers

| # | Question | Answer | Impact |
|---|----------|--------|--------|
| 1 | Que modelo por papel? | Sem tabela fixa: o orquestrador escolhe na hora, entre Opus 5.5, Sonnet 5.5, Haiku 5.5 e Fable 5.2 (ETAPA2, seção 2) | A skill dá critério, não tabela; o comando aceita os quatro |
| 2 | E a regra do build no Opus 5.5? | Continua valendo como padrão do build (ETAPA2, 3.3) | A skill diz que worker de build abre no Opus 5.5 salvo motivo registrado |
| 3 | O que o Marcus vê? | O modelo no node do worker, e o motivo da escolha registrado em uma linha (ETAPA2, 3.3) | O modelo precisa chegar ao registro da task, que é de onde o Fluxo lê |
| 4 | Onde entra na ordem? | Terceira frente, "curta", sem dependência; o tracker (frente 6) depende dela para mostrar consumo por modelo (ETAPA2, seção 4) | O modelo fica gravado onde o tracker consiga ler depois |

Perguntas que a ETAPA2 não responde estão no fim, em "Perguntas em aberto para o Marcus".

---

## Sample Data Inventory

| Type | Location | Count | Notes |
|------|----------|-------|-------|
| Input files | Briefs de task reais em `.claude/orq/tasks/*/brief-*.md` | vários | Servem para abrir workers de verdade na conferência |
| Output examples | Transcrições dos workers em `~/.claude/projects/` | várias | Cada resposta do agente traz o modelo usado (premissa a conferir); é a prova de que o modelo pedido foi o usado |
| Ground truth | N/A | 0 | |
| Related code | `workers.ts`, `sessoesDoApp.ts`, `catalogo.ts`, `projetos.ts`, `fluxo.ts`, `orq.mjs`, `SKILL.md` | 7 | Ver "Context Gathered" |

**How samples will be used:**

- Conferência com dado real: abrir workers de uma task real em modelos diferentes e comparar o node do Fluxo com a transcrição de cada um.

---

## Approaches Explored

### Approach A: opção `--modelo` no `worker abrir`, escolhida pelo orquestrador a cada worker ⭐ Recommended

**Description:** `worker abrir` aceita o modelo; o app abre o agente nesse modelo, guarda o modelo junto da sessão e no evento `worker-iniciado`, e o Fluxo mostra. A skill `orq` diz como escolher e pede o motivo em uma linha.

**Pros:**
- É o que o Marcus decidiu (ETAPA2, 3.3).
- Destrava "planejar grande, executar pequeno" de verdade e a regra do build no Opus 5.5 sem depender de memória.
- Deixa o modelo gravado por worker, que o tracker (frente 6) vai usar.

**Cons:**
- O orquestrador pode escolher mal; o motivo registrado é o que permite ao Marcus corrigir.

**Why Recommended:** decisão do Marcus, e a única que varia por worker.

---

### Approach B: tabela fixa de modelo por papel na skill

**Description:** a skill traz "revisor no Sonnet, build no Opus, leitura no Haiku" e o orquestrador só aplica.

**Pros:**
- Previsível.

**Cons:**
- O Marcus recusou: quer a escolha na hora, com o Fable disponível quando precisar (ETAPA2, seção 2).

---

### Approach C: modelo pela preferência global do app (`argumentosDoAgente`)

**Description:** o Marcus põe `--model` na preferência do terminal e todos os agentes abrem nele.

**Pros:**
- Já existe (`app/src/main/preferencias.ts:9`).

**Cons:**
- Um modelo para todos os terminais, conversa e orquestrador inclusive: não resolve "modelo por worker".

---

## Selected Approach

| Attribute | Value |
|-----------|-------|
| **Chosen** | Approach A |
| **User Confirmation** | Decidido pelo Marcus no formulário de 23/11/2026 (ETAPA2, aprovada em D-002) |
| **Reasoning** | O orquestrador escolhe o modelo de cada worker na hora, sem tabela fixa |

---

## Key Decisions Made

| # | Decision | Rationale | Alternative Rejected |
|---|----------|-----------|----------------------|
| 1 | O orquestrador escolhe o modelo de cada worker ao abrir, entre Opus 5.5, Sonnet 5.5, Haiku 5.5 e Fable 5.2 (ETAPA2) | Escolha na hora, Fable quando precisar | Tabela fixa por papel |
| 2 | Build continua no Opus 5.5 como padrão (ETAPA2) | Regra do Marcus já fixada no `/workflow:build` e no agente de build | Deixar o build também à escolha livre |
| 3 | O modelo aparece no node do worker (ETAPA2) | O Marcus acompanha pelo Fluxo, não pelo terminal | Mostrar só no terminal do worker |

---

## Features Removed (YAGNI)

| Feature Suggested | Reason Removed | Can Add Later? |
|-------------------|----------------|----------------|
| Modelo no worker aberto pela orquestração do Orca (fora do app) | O Orca está saindo (frente 2); o caminho antigo de workers sai junto na remoção completa | Yes (a confirmar, pergunta 3) |
| Trocar o modelo de um worker já aberto | Worker é curto; abrir outro no modelo certo resolve | Yes |
| Escolher o modelo do próprio orquestrador ou da conversa pelo app | A frente é "modelo por worker"; o modelo da conversa já vem do Claude Code do Marcus | Yes |
| Custo e consumo por modelo | É a frente 6 (tracker de uso), que lê o modelo gravado aqui | Yes, na frente 6 |
| Esforço de raciocínio (effort) por worker | Ninguém pediu | Yes |

---

## Quebra em unidades

> Unidade é fatia vertical que o Marcus testa com dado real, nunca camada; dependência é por contrato; a quebra diz o quê e o contrato, nunca o como. Unidades pequenas e parecidas viram uma; trabalho estreito é uma unidade só. Com "Paralela com" preenchido ou Risco diferente de "nenhum", um leitor que não escreveu a quebra confere as premissas antes da aprovação.

A frente é curta. Duas unidades porque há duas coisas que o Marcus confere de jeitos diferentes: o app abrindo o worker no modelo pedido e mostrando (confere abrindo workers à mão pelo comando) e o orquestrador escolhendo e explicando (confere rodando uma task real). Quebrar mais fino, por exemplo "abrir no modelo" separado de "mostrar no Fluxo", daria uma unidade que o Marcus não consegue ver funcionando sozinha.

| # | Unidade | O que entrega e como o Marcus confere com dado real | Contrato | Depende de | Paralela com | Risco | Worker e modelo sugerido |
|---|---|---|---|---|---|---|---|
| U1 | Worker abre no modelo pedido e o Fluxo mostra | `worker abrir --modelo` abre o worker no modelo pedido e o node dele no Fluxo e o painel da task mostram o modelo; retomar o worker mantém o modelo; modelo fora da lista é recusado com motivo. O Marcus confere numa task real do app: abre um worker em Haiku 5.5 e outro em Fable 5.2, vê os dois nodes com o modelo certo, abre a transcrição de cada um e vê o mesmo modelo nas respostas, fecha o app, retoma o worker e confere que continua no mesmo modelo | Entrega: a opção `--modelo` do `worker abrir` com os quatro valores aceitos e a mensagem de recusa; o campo de modelo no evento `worker-iniciado` e no worker da task (o que o Fluxo, o painel e, depois, o tracker da frente 6 leem). Consome: nada de outra unidade | nada | nenhuma | dado existente: catálogo de sessões e eventos `worker-iniciado` já gravados sem modelo precisam continuar abrindo e aparecendo | Claude, build; Opus 5.5 |
| U2 | Orquestrador escolhe o modelo e diz por quê | A skill `orq` manda o orquestrador escolher o modelo de cada worker ao abrir, com o build no Opus 5.5 como padrão, e registrar o motivo em uma linha; as estratégias deixam de dizer que modelo "não se aplica". O Marcus confere numa task real: os workers aparecem no Fluxo com modelos escolhidos e o motivo de cada um aparece onde ele lê a task | Consome de U1: a opção `--modelo`, os valores aceitos e onde o modelo aparece. Entrega: o texto da skill e das estratégias (nenhum dado novo) | U1 | nenhuma | nenhum | Claude, build; Opus 5.5 |

**Formato de cada unidade:** U1 define + design + build; U2 `/slice`.

U2 não toca arquivo de U1 e daria para escrever o texto junto, mas só se confere com dado real depois de U1 integrada; como a frente é curta, o ganho de rodar as duas juntas é pequeno, e "Paralela com" fica vazio.

**Premissas a conferir:**

| Premissa | Onde conferir | Conferida em | Resultado |
|---|---|---|---|
| U1 e U2 não tocam os mesmos arquivos: U1 fica em `app/src/**` e `plugin/skill/orq/scripts/orq.mjs` (inclusive a linha de ajuda); U2 fica em `plugin/skill/orq/SKILL.md` e `plugin/skill/orq/references/**` (inclusive a linha de uso do comando na skill) | `orq.mjs:45` (ajuda), `SKILL.md:77` (uso do comando na skill), `orq.mjs:60-75` (lista de opções repassadas ao app) |  `orq.mjs:45` (linha de ajuda do `worker abrir`); `SKILL.md:77` (uso do comando); `orq.mjs:62-72` (a lista fechada de opções fica nessas linhas, não em 60-75); `git ls-files plugin`; `app/src/main/registro/skill.ts:8` (`ARQUIVOS_CONFERIDOS` = `SKILL.md`, `orq.mjs`, `registro.mjs`); `registro.mjs:35,50` (`worker-iniciado` já é aceito com campos livres, `acrescentarEvento` grava o objeto inteiro em `:152`) | confirmada. Nenhum arquivo em comum: `registro.mjs` não precisa mudar, porque o evento aceita campos novos sem validação. Ligação indireta: o app compara a skill instalada com a do repositório (`skill.ts:15-21`) olhando `SKILL.md` e `orq.mjs` juntos, então depois de cada unidade a skill fica "desatualizada" até o Marcus usar "Instalar a skill" |
| O `claude` aceita escolher o modelo na abertura (`--model`) com os quatro modelos (Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2), por apelido ou id completo, e a conta do Marcus tem acesso ao Fable 5.2 | `claude --help`; documentação atual do Claude Code (Context7); abrir um `claude` com cada modelo na máquina do Marcus |  `claude --version` = 2.1.331; `claude --help`: "`--model <model>` Model for the current session. Use an alias for the latest model (e.g. 'fable', 'opus', or 'sonnet') or a model's full name"; Context7 `/websites/code_claude` (model-config, tabela de apelidos: na API da Anthropic `opus`, `sonnet`, `haiku` resolvem para Opus 5.5, Sonnet 5.5, Haiku 5.5; `fable` resolve para "o Fable do seu provedor"); uma chamada por modelo em pasta temporária: `claude -p --model <id> --no-session-persistence --tools "" --strict-mcp-config --output-format json "responda só ok"` com `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2` | confirmada para id completo: as quatro chamadas voltaram `"is_error":false`, `"result":"ok"` e `modelUsage` com o próprio id pedido, inclusive `claude-fable-5-2` (a conta tem acesso). Apelidos só pela ajuda e pela documentação, sem chamada (limite de uma por modelo); a documentação não diz que `fable` resolve para 5.2 especificamente. Ver "O que muda na quebra" |
| `claude --resume <id>` sem `--model` não mantém o modelo com que a sessão abriu, então o modelo do worker precisa ficar guardado junto da sessão para a retomada | `sessoesDoApp.ts:300-305` e `:567-571`; documentação atual do Claude Code; teste: abrir em Haiku, sair e retomar |  `sessoesDoApp.ts:300-305` (`argumentosDoClaude`: na retomada só `--resume <id>`, `--settings` e `argumentosExtras`) e `:567-571` (`retomar`); Context7 `/websites/code_claude`, model-config, "Which model a resumed session uses": "A session you resume with `claude --resume` or `--continue` keeps the model it was saved on", exceto com `ANTHROPIC_DEFAULT_*_MODEL`/`ANTHROPIC_DEFAULT_MODEL` definidos, modelo aposentado ou fora de `availableModels`, provedor com id próprio (Bedrock, Vertex, Foundry), ou configuração `model` igual a `haiku` ou `opusplan`; `~/.claude/settings.json:843` = `"model": "opus"`; `env` sem variável `ANTHROPIC_*`. Teste de abrir em Haiku e retomar não rodado: exigiria uma segunda chamada ao Haiku e sessão persistida | falsa: pela documentação atual, `--resume` sem `--model` mantém o modelo em que a sessão foi salva, e nenhuma das exceções vale na máquina do Marcus (configuração `opus`, sem variáveis de modelo, provedor Anthropic). O modelo ainda precisa ficar guardado para o Fluxo e o painel mostrarem, mas não é condição para a retomada funcionar. Falta a prova prática (abrir em Haiku, sair, retomar e ver o modelo na transcrição), que cabe no "como conferir" de U1 |
| O Codex aceita escolher modelo na linha de comando, e o valor passa pelo `cmd.exe` (Codex instalado pelo npm) sem cair na regra de texto inseguro | `codex --help`; `workers.ts:89-92` (`SEGURO_NA_LINHA_DE_COMANDO`); `sessoesDoApp.ts:367` (hoje o Codex recebe só o pedido) |  `codex --version` = codex-cli 0.147.0; `codex --help`: "`-m, --model <MODEL>` Model the agent should use" e `-c model="o3"`; `~/.codex/config.toml:1` = `model = "gpt-5.6-sol"`; `where codex` devolve `...\OpenAI\Codex\bin\codex.exe`, `...\npm\codex` e `...\npm\codex.cmd`; `gerente.ts:53-70` (`localizarAgente` prefere `.exe`; só `.cmd`/`.bat` passam pelo `cmd.exe`); `workers.ts:88-92` (`SEGURO_NA_LINHA_DE_COMANDO` = `/^[^"%^&\|<>!\x00-\x1f]*$/`); `sessoesDoApp.ts:367` (Codex recebe só `[novo.pedido]`) | confirmada. O Codex aceita `-m <modelo>`; nomes como `gpt-5.6-sol` só têm letras, números, ponto e hífen e passam na regra. Correção de contexto: nesta máquina o app acha primeiro o `codex.exe` nativo e o roda direto, sem `cmd.exe`; o `codex.cmd` do npm também está instalado e seria usado só se o `.exe` sumisse |
| O node do worker no Fluxo e o painel da task leem o worker do evento `worker-iniciado` do registro, não do catálogo de sessões; por isso o modelo precisa estar no evento | `workers.ts:177-184` (grava o evento); `projetos.ts:157-190` (`workersDaTask`); `protocolo.ts:115` (`WorkerDaTask`); `fluxo.ts:68-79`; `PainelDaTask.tsx:210` |  `workers.ts:177-184` (grava `worker-iniciado` com `agente`, `resumo`, `workerApp`, worktree); `projetos.ts:105-112` (dados do evento: só campos de texto, cortados em 600 caracteres); `projetos.ts:157-200` (`workersDaTask` monta cada worker a partir dos eventos; do catálogo usa só `id` e `estado` da sessão, `:179-188`); `protocolo.ts:115-126` (`WorkerDaTask` sem modelo); `fluxo.ts:68-80` (node usa `worker.agente` como título e `worker.resumo`); `PainelDaTask.tsx:210` (`w.agente`) | confirmada. Ressalva: para worker aberto pelo app, `workersDaTask` já tem a sessão do catálogo na mão (`doApp.get`, `:179`), então dava para ler o modelo de lá; o evento é o caminho que serve também ao worker do Orca e ao tracker da frente 6. O modelo precisa ser texto, porque `dados` descarta campo que não é string |
| O canal entre `orq.mjs` e o app repassa uma opção nova sem mudar o protocolo: o lado do app aceita campos quaisquer; o script tem lista fechada de opções | `canal/servidor.ts:9` (`MensagemDoCanal`); `orq.mjs:63-75` |  `canal/servidor.ts:9` (`MensagemDoCanal` com `[campo: string]: unknown`); `canal.mjs:15` (envia `{ tipo, comando, terminal, ficha, ...dados }`); `orq.mjs:62-72` (lista fechada de chaves copiadas para `dados`); `orq.mjs:84-105` (`lerArgumentos` aceita qualquer `--chave`) | confirmada. Detalhe que importa: hoje `--modelo X` não dá erro, é lido por `lerArgumentos` e descartado em silêncio pela lista de `worker()`. Com um `orq.mjs` instalado antigo, o worker abre no modelo padrão sem aviso |
| Sessões e eventos já gravados sem modelo continuam lidos sem erro quando o campo passa a existir | `terminais/catalogo.ts:40-46` (leitura do catálogo); `projetos.ts:183` (agente vem com valor padrão quando falta); o catálogo e o registro de uma task real na máquina do Marcus |  `catalogo.ts:39-50` (lê o JSON e só confere `id`; o resto entra como veio, sem validar campos); `projetos.ts:105-112` e `:183` (campo ausente no evento vira `undefined` e o código usa valor padrão); `%APPDATA%\orquestrador-app\sessoes.json` real: 25 sessões, 22 workers, nenhuma com campo `modelo`; eventos `worker-iniciado` reais em `.claude/orq/tasks/*/` (ex.: `{"tipo":"worker-iniciado","agente":"claude","resumo":"...","workerApp":"T-6a5f5248"}`, sem modelo) | confirmada: nem a leitura do catálogo nem a dos eventos quebra com campo faltando. Cuidado para o build: o catálogo é lido por coerção de tipo (`as RegistroDeSessao[]`), então o tipo dirá que `modelo` existe e em disco ele vai faltar nas 25 sessões antigas; quem usar o campo precisa tratar ausência |
| A preferência `argumentosDoAgente` do Marcus hoje não traz `--model`; se trouxer, o que o `claude` faz com dois `--model` na mesma linha | `preferencias.ts:9-23`; `main/index.ts:149`; o arquivo de preferências do app no disco do Marcus; `claude --help` |  `preferencias.ts:9,13,21` (padrão `argumentosDoAgente: []`; o validador aceita `--model` e um valor como `claude-opus-5-5`); `main/index.ts:149` (`argumentosExtras` vem da preferência); `sessoesDoApp.ts:300-305` (extras entram depois de `--session-id`/`--resume` e antes do pedido); `%APPDATA%\orquestrador-app\orquestrador.json`: `terminal.argumentosDoAgente` = `[]`; teste com dois nomes inválidos, sem gastar chamada dos quatro modelos: `claude -p --model modelo-primeiro-x --model modelo-segundo-y ...` respondeu "There's an issue with the selected model (modelo-segundo-y)" | confirmada: a preferência está vazia. Com dois `--model`, vale o último. Então a posição do `--model` do worker na linha decide quem ganha se um dia a preferência trouxer `--model` |
| A transcrição do worker em `~/.claude/projects` grava o modelo de cada resposta, o que permite ao Marcus conferir que o modelo pedido foi o usado | Um `.jsonl` de worker recente em `~/.claude/projects` (campo de modelo nas mensagens do agente) |  Transcrição de worker recente `~/.claude/projects/C--Users-<usuario>-Documents-Projetos-orquestrador--claude-worktrees-cada-conversa-numa-branch-propria-conversa/793c91bc-a944-4653-a7b6-8b2829b9a921.jsonl`: cada linha `"type":"assistant"` traz `"message":{"model":"claude-opus-5-5",...}` (244 ocorrências, todas `claude-opus-5-5`) | confirmada: o modelo fica gravado em cada resposta, em `message.model`, com o id completo. Ressalva ligada à premissa seguinte: se o worker rodar `/workflow:build`, a transcrição pode mostrar `claude-opus-5-5` naquele turno mesmo com o worker aberto em outro modelo |
| Um comando como `/workflow:build` pode trocar o modelo por conta própria (campo `model` no cabeçalho do comando ou do agente), o que faria o build rodar no Opus 5.5 mesmo num worker aberto em outro modelo, e muda o que U2 precisa dizer | `.claude/commands/workflow/build.md` e `.claude/agents/workflow/build-agent.md` (cabeçalho) no projeto e no global do Marcus; documentação atual do Claude Code sobre `model` em comandos e agentes |  Branch da worktree (commit `d59e33e`): `.claude/agents/workflow/build-agent.md:15` = `model: opus`, `.claude/commands/workflow/build.md` sem `model`. Pasta principal, com mudança não commitada (`git diff`): `build.md:4` = `model: claude-opus-5-5` e `build-agent.md:16` = `model: claude-opus-5-5`. Outros agentes do workflow: `brainstorm-agent`, `define-agent`, `iterate-agent`, `ship-agent` = `sonnet`; `design-agent` = `opus`. Global: `~/.claude/commands/workflow` e `~/.claude/agents/workflow` não existem. Context7 `/websites/code_claude`: `model` no cabeçalho de skill ou comando "applies for the rest of the current turn"; `model` no cabeçalho do subagente vence o modelo da conversa | confirmada, com um ponto a mais: a troca do `/workflow:build` para Opus 5.5 só existe na mudança não commitada da pasta principal; worktree criada a partir da branch não a tem. Valendo, o turno do `/workflow:build` roda no Opus 5.5 qualquer que seja o modelo do worker, e qualquer subagente com `model` no cabeçalho também ignora o modelo do worker |
| As únicas partes da skill `orq` que contradizem a frente são as linhas de "O que não se aplica" sobre modelo | `references/estrategias/planejar-grande.md:51`; `references/estrategias/time-especialistas.md:53`; `references/estrategias/conselheiro.md:49`; busca por "modelo" em `plugin/skill/orq` |  Busca em `plugin/skill/orq` por modelo, model, opus, sonnet, haiku e fable, sem diferenciar maiúsculas: só `conselheiro.md:49`, `planejar-grande.md:27`, `planejar-grande.md:51`, `time-especialistas.md:52`, `time-especialistas.md:53`; as linhas 49, 51 e 53 estão nas seções "O que não se aplica aqui" (`conselheiro.md:46`, `planejar-grande.md:49`, `time-especialistas.md:49`); `SKILL.md` não fala de modelo | confirmada. `planejar-grande.md:27` fala da memória do modelo, não de escolha; `time-especialistas.md:52` (não existe `advisor` no meio do turno) continua verdadeira. `planejar-grande.md:51` mistura modelo com medição de custo: a parte do custo só deixa de valer com a frente 6 |

**O que muda na quebra** (achados do leitor de premissa; quem decide é o Marcus):

- **Retomada (premissa 3, falsa).** O Claude Code já retoma a sessão no modelo em que ela foi salva. U1 não precisa repassar o modelo na retomada para ela funcionar; passar `--model` de novo na retomada vira escolha de robustez (cobre as exceções da documentação), não requisito. O contrato de U1 segue gravando o modelo no evento e no worker, porque o Fluxo e o painel precisam dele. O item "retomar o worker mantém o modelo" fica como conferência em U1 (abrir em Haiku, sair, retomar, olhar `message.model` na transcrição), já que a documentação não foi provada na prática aqui.
- **Valores aceitos (premissa 2).** Só os ids completos foram provados (`claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`), e são eles que a transcrição grava. Sugestão para o contrato de U1: a lista de valores aceitos usa os ids completos, ou o app traduz o apelido para o id antes de abrir e de gravar; apelido gravado no evento não bate com o que aparece na transcrição.
- **Ordem na linha de comando (premissa 8).** Com dois `--model`, vale o último. O contrato de U1 deve dizer que o modelo do worker vence a preferência `argumentosDoAgente` (entra depois dela na linha, ou a preferência perde o `--model` em worker).
- **`/workflow:build` fixa o modelo (premissa 10).** U2 precisa dizer ao orquestrador que o turno do `/workflow:build` roda no Opus 5.5 pelo cabeçalho do comando, e que subagentes com `model` no cabeçalho (os do workflow usam `sonnet` ou `opus`) não seguem o modelo do worker. Isso também afeta a conferência de U1: o worker de teste em Haiku e em Fable não deve rodar `/workflow:build`, senão a transcrição mostra Opus 5.5. Dependência fora das duas unidades: a mudança que põe `model: claude-opus-5-5` em `build.md` e `build-agent.md` está só na pasta principal, sem commit; até entrar na branch, worktree de worker não a tem e o `build-agent` roda no apelido `opus`.
- **Skill instalada (premissas 1 e 6).** Hoje `--modelo` é descartado em silêncio pelo `orq.mjs`. U2 depende de U1 integrada e da skill reinstalada ("Instalar a skill"), senão o orquestrador pede o modelo e o worker abre no padrão sem aviso. Vale pôr a reinstalação no "como conferir" de U2.

---

## Perguntas em aberto para o Marcus

1. **Workers no Codex.** A lista da ETAPA2 é só de modelos do Claude. Quando o orquestrador abre um worker com `--agente codex`, ele também escolhe o modelo do Codex, ou o Codex fica no modelo padrão dele? Recomendação: nesta frente o Codex fica no padrão e `--modelo` com Codex é recusado com motivo; escolher modelo do Codex entra junto com as contas de provedor (frente 7). Muda U1.
2. **Onde aparece o motivo da escolha.** A ETAPA2 pede o motivo em uma linha, mas não diz onde o Marcus o lê. Recomendação: junto do modelo, no painel da task (e no texto do node ao passar o mouse), gravado no mesmo evento de abertura do worker. Se for isso, o motivo vira parte do contrato de U1; se for só no registro da task, fica todo em U2.
3. **Workers fora do app.** Workers abertos pela orquestração do Orca ficam sem modelo nesta frente (está em YAGNI). Confirma?
4. **Worker aberto sem `--modelo`.** Recomendação: o comando aceita sem modelo e abre no padrão do Claude Code, com o node mostrando "modelo padrão"; a skill exige que o orquestrador sempre passe o modelo. A alternativa é o comando recusar sem modelo.

Decidido em D-009 (24/11/2026), uma linha por pergunta:

1. Decidido em D-009: o Codex fica no modelo padrão nesta frente; `--modelo` com `--agente codex` é recusado com o motivo; modelo do Codex entra com as contas (frente 7).
2. Decidido em D-009: o motivo aparece junto do modelo no painel da task e no node do worker no Fluxo, gravado no mesmo evento `worker-iniciado`; o motivo passa a ser parte do contrato de U1.
3. Decidido em D-009: workers abertos fora do app (orquestração do Orca) ficam sem escolha de modelo.
4. Decidido em D-009: `worker abrir` sem `--modelo` é aceito e abre no padrão, mostrando "modelo padrão"; quem exige o modelo é a skill (U2).

---

## Incremental Validations

| Section | Presented | User Feedback | Adjusted? |
|---------|-----------|---------------|-----------|
| Abordagem (A, decidida na ETAPA2) | ✅ (ETAPA2, D-002) | Aprovada | No |
| Quebra em unidades | A apresentar, depois do leitor de premissa | | |

---

## Suggested Requirements for /define

### Problem Statement (Draft)
O orquestrador abre todo worker no modelo padrão do Claude Code, então não consegue planejar num modelo forte e executar num mais barato, e a regra do build no Opus 5.5 só vale se alguém lembrar.

### Target Users (Draft)
| User | Pain Point |
|------|------------|
| Marcus | Não vê nem controla em que modelo cada worker roda |
| Orquestrador (skill `orq`) | Não tem como pedir o modelo certo para cada papel |

### Success Criteria (Draft)
- [ ] Um worker aberto com cada um dos quatro modelos roda nesse modelo (conferido na transcrição dele).
- [ ] O node do worker no Fluxo e o painel da task mostram o modelo.
- [ ] Um worker retomado continua no modelo com que abriu.
- [ ] Sessões e tasks gravadas antes da frente continuam abrindo e aparecendo.
- [ ] Numa task real, o orquestrador escolhe o modelo de cada worker e o motivo fica registrado em uma linha.

### Constraints Identified
- Build no Opus 5.5 como padrão (regra do Marcus).
- Typecheck e passo a passo de como conferir no app em cada unidade (ETAPA2, seção 4).
- Texto que vai na linha de comando do agente segue a regra de texto seguro do Codex no `cmd.exe` (`workers.ts:89-92`).

### Out of Scope (Confirmed)
- Ver "Features Removed (YAGNI)"; o item do Orca espera a pergunta 3.

---

## Session Summary

| Metric | Value |
|--------|-------|
| Questions Asked | 4 respondidas na ETAPA2; 4 em aberto |
| Approaches Explored | 3 |
| Features Removed (YAGNI) | 5 |
| Validations Completed | 1 (abordagem, na ETAPA2) |
| Duration | Uma sessão de worker |

---

## Next Step

**Ready for:** leitor de premissa (confere a tabela "Premissas a conferir"), respostas do Marcus às perguntas em aberto e aprovação da quebra; depois `/define .claude/sdd/features/BRAINSTORM_MODELO_POR_WORKER.md` para U1 e `/slice` para U2.
