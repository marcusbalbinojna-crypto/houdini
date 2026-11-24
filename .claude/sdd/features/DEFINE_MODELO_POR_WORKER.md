# DEFINE: Modelo por worker (U1)

> `orq.mjs worker abrir --modelo --effort` abre o worker do Claude Code no modelo e no effort pedidos, e o node do worker no Fluxo e o painel da task mostram o modelo, o effort e o motivo da escolha. Unidade U1 da frente 3 da [etapa 2](./BRAINSTORM_ORQUESTRADOR_ETAPA2.md); a U2 (a skill `orq` manda escolher) vem depois, por `/slice`.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | MODELO_POR_WORKER |
| **Data** | 24/11/2026 |
| **Autor** | Claude (worker da task `proxima-etapa-do-app-seis-frentes`) |
| **Origem** | [BRAINSTORM_MODELO_POR_WORKER](./BRAINSTORM_MODELO_POR_WORKER.md), unidade U1 da "Quebra em unidades", com as premissas conferidas pelo leitor e as quatro respostas do Marcus em D-009 (24/11/2026); o effort por worker entrou depois, pela D-011 (24/11/2026), com o build já começado |
| **Vem de** | [ORQUESTRADOR_SAIR_DO_ORCA](./DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md), integrada em `feat/orquestrador-app` (commit `f448be1`) |
| **Status** | Pronto para o design (v1.1, com o effort da D-011) |
| **Clarity Score** | 15/15 |

---

## Problema

Todo worker que o orquestrador abre pelo app roda no modelo padrão do Claude Code do Marcus (`"model": "opus"` em `~/.claude/settings.json`):

1. **Não há como pedir outro modelo.** `orq.mjs worker abrir` não tem a opção (`plugin/skill/orq/scripts/orq.mjs:45`). Pior: `--modelo X` hoje não dá erro, é lido por `lerArgumentos` e descartado em silêncio pela lista fechada de `worker()` (`orq.mjs:62-72`), e o worker abre no padrão sem aviso.
2. **O app não passa modelo ao `claude`.** `argumentosDoClaude` monta `--session-id`/`--resume`, `--settings`, os argumentos extras da preferência e o pedido (`app/src/main/terminais/sessoesDoApp.ts:303-309`).
3. **O Marcus não vê o modelo.** O node do worker no Fluxo usa o `agente` como título (`app/src/shared/fluxo.ts:76`) e o painel da task mostra o mesmo campo (`app/src/renderer/src/telas/PainelDaTask.tsx:210`); nenhum dos dois sabe o modelo.
4. **Nem o effort.** O `claude` aceita `--effort <level>` com `low`, `medium`, `high`, `xhigh` e `max` (`claude --help`, versão 2.1.331), mas o app nunca passa, e o worker roda no effort que a configuração do Marcus der ao modelo: hoje `effortLevel: "high"` no geral, com `medium` no `claude-opus-5-5` e `high` no `claude-fable-5-2` por `modelSettings` (`~/.claude/settings.json`). O Marcus pediu o effort por worker junto do modelo (D-011).

Sem isso, "planejar grande, executar pequeno" não economiza nada, e o Fable 5.2 nunca é usado (memória `plano-modelo-por-worker`).

## Usuários

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Acompanha as tasks pelo Quadro e pelo Fluxo | Não vê nem controla em que modelo cada worker roda |
| Orquestrador (skill `orq`, num terminal do app) | Abre e conduz os workers | Não tem como pedir o modelo certo para cada worker |

---

## Objetivos

### MUST

| ID | Objetivo |
|---|---|
| M1 | **Abrir no modelo pedido.** `worker abrir --modelo <id>` aceita os quatro ids completos `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` e `claude-fable-5-2`, e o app abre o `claude` com `--model <id>`. O `--model` do worker entra na linha **depois** dos argumentos extras da preferência `argumentosDoAgente`, para vencer um `--model` que esteja lá (com dois `--model`, vale o último: premissa 8 do brainstorm) |
| M2 | **Modelo fora da lista é recusado.** Qualquer outro valor, inclusive os apelidos (`opus`, `sonnet`, `haiku`, `fable`), ids de outras versões e texto vazio, é recusado antes de abrir terminal ou gravar evento, com uma mensagem que lista os quatro valores aceitos. Apelido fica de fora porque a transcrição grava o id completo (premissa 2) e porque `fable` não diz qual versão |
| M3 | **Codex com modelo é recusado** (D-009, resposta 1). `--modelo`, `--effort` ou `--motivo-modelo` com `--agente codex` é recusado com o motivo: "o Codex fica no modelo e no effort padrão nesta etapa; escolher os dois no Codex entra com as contas de provedor". Nada abre. (Texto ampliado na v1.1 para cobrir o effort, D-011) |
| M4 | **Sem `--modelo`, abre no padrão** (D-009, resposta 4). O comando aceita, o `claude` abre sem `--model` (vale a configuração do Claude Code do Marcus) e o worker aparece com "modelo padrão" |
| M5 | **Motivo da escolha** (D-009, resposta 2). `worker abrir` aceita `--motivo-modelo "<uma linha>"`, só junto de `--modelo` ou de `--effort` (v1.1: o mesmo motivo explica a escolha de modelo e de effort, D-011); texto de uma linha só, até 300 caracteres. O motivo é opcional no comando (a skill, em U2, é que exige) |
| M6 | **Gravado onde o Fluxo, o painel e o tracker leem.** O evento `worker-iniciado` ganha os campos de texto `modelo` e `motivoModelo`, só quando foram passados. A sessão do worker no catálogo do app (`sessoes.json`) guarda o `modelo` |
| M7 | **O Marcus vê o modelo e o motivo.** No Fluxo, o título do node do worker mostra agente e modelo (ex.: "claude · Haiku 5.5"; sem modelo, "claude · modelo padrão"), e o motivo aparece ao passar o mouse no node. No painel da task, cada worker mostra o modelo ao lado do agente e o motivo numa linha abaixo |
| M8 | **Retomar mantém o modelo.** Um worker retomado pelo app ("Retomar") continua no modelo com que abriu, e o node continua mostrando esse modelo |
| M9 | **Dados antigos continuam aparecendo.** Sessões do catálogo e eventos `worker-iniciado` gravados antes desta frente, sem modelo, continuam abrindo, retomando e aparecendo no Quadro, no painel e no Fluxo, sem erro. Worker antigo do app aparece com "modelo padrão" (era o que rodava); worker da orquestração do Orca aparece sem modelo nenhum, porque o app não sabe em que modelo o Orca o abriu (D-009, resposta 3) |
| M10 | **O script deixa de descartar.** `orq.mjs` repassa `--modelo` e `--motivo-modelo` ao app, e a ajuda (`orq.mjs:45`) mostra as duas opções |
| M11 | **Abrir no effort pedido** (D-011). `worker abrir --effort <nível>` aceita `low`, `medium`, `high`, `xhigh` e `max`, com ou sem `--modelo`, e o app abre o `claude` com `--effort <nível>`. O `--effort` do worker entra na linha **depois** dos argumentos extras da preferência `argumentosDoAgente` (e depois do `--model` do worker), para vencer um `--effort` que esteja lá |
| M12 | **Effort fora da lista é recusado.** Qualquer outro valor, inclusive `ultracode`, maiúsculas (`HIGH`), outras grafias e texto vazio, é recusado antes de abrir terminal ou gravar evento, com uma mensagem que lista os cinco valores aceitos. `--effort` com `--agente codex` é recusado como o modelo (M3) |
| M13 | **Sem `--effort`, abre no padrão.** O `claude` abre sem `--effort` (vale o effort que a configuração do Claude Code do Marcus dá ao modelo) e o worker aparece com "effort padrão" |
| M14 | **Gravado e mostrado junto do modelo.** O evento `worker-iniciado` ganha o campo de texto `effort`, só quando foi passado; a sessão do worker no catálogo guarda o `effort`. No Fluxo, o título do node ganha o nível depois do modelo quando foi escolhido (ex.: "claude · Haiku 5.5 · low") e a dica diz "effort <nível>" ou "effort padrão"; no painel da task, o worker mostra "effort <nível>" ou "effort padrão" ao lado do modelo. `worker listar`, `ler` e `esperar` devolvem `effort` (nulo no padrão) |
| M15 | **Retomar mantém o effort.** "Retomar" repassa o `--effort` gravado no catálogo, depois dos argumentos extras, como o modelo (M8). Aqui o repasse é obrigatório: pela documentação, o `--effort` vale só para a sessão e não persiste (premissa A-M9) |
| M16 | **Dados antigos e workers sem effort continuam aparecendo.** Sessões e eventos sem `effort` (de antes desta frente ou abertos pela v1.0 de U1) abrem, retomam sem `--effort` e aparecem sem erro: worker do app com "effort padrão"; worker do Orca sem modelo nem effort (como M9) |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | `worker listar`, `worker ler` e `worker esperar` devolvem o `modelo` de cada worker (nulo no padrão), para o orquestrador conferir o que abriu |
| S2 | O id completo aparece no painel (dica do modelo) além do rótulo curto, para o Marcus comparar com o `message.model` da transcrição sem traduzir |

### COULD

| ID | Objetivo |
|---|---|
| C1 | Modelo na lista de sessões e no cabeçalho do terminal do worker. Fica fora deste build: o Marcus pediu o modelo no node e no painel |

---

## Critérios de sucesso

| ID | Critério | Meta |
|---|---|---|
| SC1 | Worker aberto com cada um dos quatro ids | 100% das respostas do agente na transcrição com `message.model` igual ao id pedido (fora turnos de comando ou subagente que fixam modelo, ver Restrições) |
| SC2 | Node e painel com o modelo depois de `worker abrir` | até 2 s depois de o worker aparecer aninhado na task |
| SC3 | Modelo ou effort fora da lista, Codex com modelo ou effort, motivo sem modelo nem effort | 0 terminais abertos e 0 eventos gravados |
| SC4 | Dados antigos | as 25 sessões do `sessoes.json` real e todos os `worker-iniciado` já gravados aparecem como antes; 0 erros |
| SC5 | Regressão | `npm run check` em `app/`, `node --test` em `plugin/skill/orq/scripts` e `npm run aceite:terminal` continuam passando |
| SC6 | Worker aberto com `--effort` (D-011) | 100% das respostas do agente na transcrição com o campo `effort` da linha igual ao nível pedido, inclusive depois de "Retomar" (fora turnos de comando ou skill que fixam effort, ver Restrições) |

---

## Testes de aceite

Todos podem falhar hoje: com o código atual, `--modelo` é descartado e nenhum node mostra modelo.

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-M01 | Task confirmada no app, com o orquestrador num terminal do app e um brief que pede uma resposta curta sem ferramentas (nada de `/workflow:build`) | `orq.mjs worker abrir --task <t> --papel Eco --brief <b> --modelo claude-haiku-5-5 --motivo-modelo "leitura curta, sem raciocínio"` | O node do worker no Fluxo tem o título "claude · Haiku 5.5" e mostra o motivo ao passar o mouse; o painel da task mostra "Haiku 5.5" ao lado de "claude" e o motivo abaixo; o evento `worker-iniciado` tem `modelo: claude-haiku-5-5` e o motivo; toda linha `"type":"assistant"` da transcrição do worker em `~/.claude/projects` tem `message.model` = `claude-haiku-5-5` |
| AT-M02 | A mesma task | `worker abrir ... --modelo claude-fable-5-2 --motivo-modelo "teste do Fable"` | Node "claude · Fable 5.2", painel com "Fable 5.2" e o motivo, transcrição com `message.model` = `claude-fable-5-2` |
| AT-M03 | Os quatro ids aceitos | `worker abrir` com `claude-opus-5-5` e com `claude-sonnet-5-5` | A linha de comando do `claude` tem `--model <id>` depois dos argumentos extras e antes do pedido; node e painel com "Opus 5.5" e "Sonnet 5.5" |
| AT-M04 | Task confirmada | `worker abrir ... --modelo haiku`, `--modelo claude-haiku-4-5`, `--modelo gpt-5.6-sol` e `--modelo ""` | Código de saída diferente de 0, com mensagem que lista os quatro ids aceitos; nenhum terminal novo no app; nenhum evento novo no registro da task |
| AT-M05 | Task confirmada | `worker abrir ... --agente codex --modelo claude-haiku-5-5`, e de novo com `--agente codex --motivo-modelo "x"` | Recusado com "o Codex fica no modelo e no effort padrão nesta etapa; escolher os dois no Codex entra com as contas de provedor"; nada abre, nada é gravado |
| AT-M06 | Task confirmada | `worker abrir` sem `--modelo` | O worker abre; a linha do `claude` não tem `--model`; o evento não tem `modelo`; node "claude · modelo padrão"; painel com "modelo padrão" e sem linha de motivo |
| AT-M07 | Task confirmada | `--motivo-modelo` sem `--modelo` e sem `--effort`; motivo com quebra de linha; motivo com 301 caracteres | Recusado com o motivo; nada abre, nada é gravado. (`--motivo-modelo` só com `--effort` é aceito: AT-M15) |
| AT-M08 | `sessoes.json` real do Marcus (25 sessões, nenhuma com `modelo`) e tasks com eventos `worker-iniciado` antigos, do app e do Orca | Abrir o app da versão nova | Quadro, painel e Fluxo mostram os mesmos workers de antes; os antigos do app com "modelo padrão"; os do Orca só com o agente, sem modelo; "Retomar" de um worker antigo abre sem `--model` |
| AT-M09 | Worker aberto em `claude-haiku-5-5` (AT-M01), já parado | Sair do app pelo ícone, abrir de novo, "Retomar" o worker e mandar a ele uma mensagem curta | A linha do `claude` tem `--resume <id>` e `--model claude-haiku-5-5`; a resposta nova na mesma transcrição tem `message.model` = `claude-haiku-5-5`; o node continua "claude · Haiku 5.5" |
| AT-M10 | Preferência `argumentosDoAgente` = `["--model", "claude-opus-5-5"]` | `worker abrir ... --modelo claude-haiku-5-5` | Na linha do `claude`, o `--model claude-haiku-5-5` vem depois do da preferência (vale o do worker) |
| AT-M11 | `orq.mjs` do repositório, canal falso | `worker abrir ... --modelo claude-haiku-5-5 --motivo-modelo "m"` | A mensagem que chega ao canal tem `modelo` e `motivoModelo`; `orq.mjs --help` mostra as duas opções |
| AT-M12 | App da versão nova com a skill instalada antiga | Abrir o app; depois "Instalar a skill" | A tela avisa que a skill instalada está desatualizada; depois de instalar, AT-M01 passa a partir de um orquestrador novo |
| AT-M13 | Worker aberto com modelo | `worker listar --task <t>` e `worker esperar --id <w>` | A resposta traz `modelo: claude-haiku-5-5`; para o worker sem modelo, `modelo: null` (S1) |
| AT-M14 | Task confirmada no app, orquestrador num terminal do app, brief de resposta curta sem ferramentas | `worker abrir ... --modelo claude-haiku-5-5 --effort low --motivo-modelo "leitura curta, sem raciocínio"` | Node "claude · Haiku 5.5 · low", com "effort low" e o motivo na dica; painel com "Haiku 5.5" e "effort low" ao lado de "claude" e o motivo abaixo; evento `worker-iniciado` com `modelo: claude-haiku-5-5`, `effort: low` e o motivo; toda linha `"type":"assistant"` da transcrição do worker com `effort` = `low` e `message.model` = `claude-haiku-5-5` (M11, M14) |
| AT-M15 | Os cinco níveis | `worker abrir` com cada um de `low`, `medium`, `high`, `xhigh`, `max`, com `--modelo` e também sem `--modelo` (`--effort high --motivo-modelo "m"`) | A linha do `claude` tem `--effort <nível>` depois dos argumentos extras e do `--model` (quando há) e antes do pedido; sem `--modelo`, não há `--model`, o node é "claude · modelo padrão · high" e o motivo é aceito (M5, M11) |
| AT-M16 | Task confirmada | `worker abrir ... --effort ultracode`, `--effort HIGH`, `--effort medio` e `--effort ""` | Código de saída diferente de 0, com mensagem que lista os cinco níveis; nenhum terminal novo; nenhum evento novo (M12) |
| AT-M17 | Task confirmada | `worker abrir ... --agente codex --effort high` | Recusado com o texto de M3; nada abre, nada é gravado (M12) |
| AT-M18 | Task confirmada | `worker abrir ... --modelo claude-haiku-5-5` sem `--effort` | A linha do `claude` não tem `--effort`; o evento não tem `effort`; node "claude · Haiku 5.5", com "effort padrão" na dica; painel com "effort padrão" (M13) |
| AT-M19 | Worker aberto em Haiku com `low` (AT-M14), já parado | Sair do app pelo ícone, abrir de novo, "Retomar" o worker e mandar uma mensagem curta | A linha do `claude` tem `--resume <id>`, `--model claude-haiku-5-5` e `--effort low`; a resposta nova na mesma transcrição tem `effort` = `low`; o node continua "claude · Haiku 5.5 · low" (M15) |
| AT-M20 | Preferência `argumentosDoAgente` = `["--effort", "max"]` | `worker abrir ... --effort low` | Na linha do `claude`, o `--effort low` vem depois do da preferência (vale o do worker) (M11) |
| AT-M21 | `sessoes.json` real e eventos antigos (sem `effort`), mais um worker aberto só com `--modelo` | Abrir o app da versão nova; "Retomar" um worker antigo e o worker só com modelo | Quadro, painel e Fluxo sem erro; workers do app com "effort padrão"; workers do Orca sem modelo nem effort; a retomada sai sem `--effort` (M16) |
| AT-M22 | `orq.mjs` do repositório, canal falso; worker aberto com effort | `worker abrir ... --effort low`; `orq.mjs --help`; `worker listar` e `worker esperar` | A mensagem no canal tem `effort: 'low'`; a ajuda mostra `--effort` com os cinco níveis; `listar` e `esperar` trazem `effort: low`, e `effort: null` para o worker sem effort (M10, M14) |

---

## Fora do escopo

- **U2: a skill `orq` escolher o modelo e registrar o motivo** (`plugin/skill/orq/SKILL.md`, `references/**`). Vem por `/slice` depois de U1 integrada; inclui avisar que `/workflow:build` e subagentes com `model` no cabeçalho ignoram o modelo do worker.
- **Modelo e effort do Codex** (D-009, resposta 1; D-011): entram com as contas de provedor, na frente 7.
- **`ultracode`** como valor de `--effort`: a documentação o lista, mas o `claude --help` da máquina do Marcus (2.1.331) mostra só os cinco níveis, e ele liga um modo de trabalho, não só o esforço (M12).
- **Recusar combinação de modelo e effort.** A documentação diz que os níveis disponíveis dependem do modelo; o app não mantém essa tabela e deixa o Claude Code decidir (ver Restrições e o DESIGN).
- **Modelo em workers da orquestração do Orca** (D-009, resposta 3).
- **Tracker de uso e custo por modelo**: frente 6, que vai ler o `modelo` gravado aqui.
- **Trocar o modelo ou o effort de um worker já aberto**, escolher o modelo ou o effort do orquestrador ou da conversa pelo app (YAGNI do brainstorm). O effort por worker, que o brainstorm deixava fora, entrou pela D-011.
- **Apelidos** (`opus`, `haiku`, `fable`) como valor aceito (M2).

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | Texto que vai à linha de comando do agente segue a regra `SEGURO_NA_LINHA_DE_COMANDO` (`app/src/main/canal/workers.ts:88-92`) | O modelo só sai de uma lista fixa, então é seguro por construção; o motivo **não** vai à linha de comando, só ao evento |
| Técnica | `dados` do evento só guarda campos de texto, cortados em 600 caracteres (`app/src/main/registro/projetos.ts:104-109`) | `modelo` e `motivoModelo` são strings; o motivo tem limite de 300 |
| Técnica | O catálogo é lido por coerção de tipo (`as RegistroDeSessao[]`, `app/src/main/terminais/catalogo.ts:44`) | O campo `modelo` é opcional no tipo; todo uso trata ausência |
| Técnica | `/workflow:build` fixa o modelo do turno pelo cabeçalho do comando (mudança ainda não commitada na pasta principal: `build.md:4`), e subagentes com `model` no cabeçalho ignoram o modelo da sessão (premissa 10 do brainstorm) | Os workers dos aceites AT-M01, M02 e M09 usam brief de resposta curta, sem comando nem subagente; senão a transcrição mostra outro modelo naquele turno |
| Técnica | O effort também é fixado por fora da linha de comando: `effortLevel` e `modelSettings` no `settings.json`, a variável `CLAUDE_CODE_EFFORT_LEVEL`, `/effort` e o cabeçalho de comandos e skills. Numa transcrição real do Marcus o `effort` das respostas muda de `high` para `medium` no meio da sessão | O aceite de effort (AT-M14, M19) usa brief de resposta curta, sem comando nem skill. A máquina do Marcus tem `CLAUDE_EFFORT=medium` no ambiente, que não é a variável documentada; o `--effort` na linha vence o `effortLevel` pela documentação, e o aceite confere |
| Técnica | Os níveis disponíveis dependem do modelo (documentação do `--effort`) | O app aceita os cinco para qualquer modelo; uma combinação que o Claude Code não aceite aparece no aceite ou como worker encerrado (ver DESIGN, Decisão 39) |
| Processo | Depois do build, a skill instalada (`~/.claude/skills/orq`) fica diferente da do repositório, porque `orq.mjs` muda (`app/src/main/registro/skill.ts:8`, `15-21`) | Até o Marcus clicar em "Instalar a skill", o `orq.mjs` instalado continua descartando `--modelo` em silêncio (AT-M12) |
| Processo | Build no `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e passo a passo de como conferir no app | - |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | App Electron com React em `app/`; script da skill em `plugin/skill/orq/scripts/` |
| **Camadas** | Script `orq.mjs` (opções) → canal local → `app/src/main/canal/workers.ts` (validação, evento) → `app/src/main/terminais/sessoesDoApp.ts` (linha do `claude`, catálogo, retomada) → `app/src/main/registro/projetos.ts` (`workersDaTask`) → `app/src/shared/fluxo.ts` e `PainelDaTask.tsx` (exibição) | O canal já aceita campos novos (`app/src/main/canal/servidor.ts:9`) |
| **KB** | Nenhum domínio do projeto; documentação atual do Claude Code (Context7 `/websites/code_claude`, model-config), conferida pelo leitor de premissa | - |
| **Banco** | Nenhum | Campos novos no `sessoes.json` do app e no `eventos.jsonl` da task |
| **Ordem de entrega** | Uma entrega só (app local + script da skill) | - |
| **Dependências novas** | Nenhuma | - |

---

## Contrato de dados

### Inventário de origem

| Origem | Onde | Situação hoje |
|---|---|---|
| Opções do comando | `orq.mjs worker abrir` | `--modelo` lido e descartado |
| Catálogo de sessões | `%APPDATA%\orquestrador-app\sessoes.json` | 25 sessões, 22 workers, nenhuma com `modelo` |
| Eventos da task | `.claude/orq/tasks/<task>/eventos.jsonl` | `worker-iniciado` sem `modelo` |
| Transcrição do worker | `~/.claude/projects/<pasta>/<claudeSessionId>.jsonl` | `message.model` com o id completo em cada resposta (premissa 9) e, na raiz de cada linha `"type":"assistant"`, o campo `effort` com o nível usado (A-M10) |

### Contrato (entregue a U2 e à frente 6)

| Campo | Onde | Tipo | Valores |
|---|---|---|---|
| `--modelo` | `orq.mjs worker abrir` | opção | `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`; ausente = padrão |
| `--motivo-modelo` | `orq.mjs worker abrir` | opção | uma linha, até 300 caracteres; só com `--modelo` |
| `modelo` | evento `worker-iniciado` | texto, opcional | um dos quatro ids; ausente = padrão (worker do app) ou desconhecido (worker do Orca) |
| `motivoModelo` | evento `worker-iniciado` | texto, opcional | o motivo, como veio |
| `modelo` | sessão do catálogo | texto ou nulo, opcional | um dos quatro ids; ausente ou nulo = padrão |
| `--effort` | `orq.mjs worker abrir` | opção | `low`, `medium`, `high`, `xhigh`, `max`; ausente = padrão (D-011) |
| `effort` | evento `worker-iniciado` | texto, opcional | um dos cinco níveis; ausente = padrão (worker do app) ou desconhecido (worker do Orca) |
| `effort` | sessão do catálogo | texto ou nulo, opcional | um dos cinco níveis; ausente ou nulo = padrão |

O `motivoModelo` (opção `--motivo-modelo`) passa a explicar a escolha de modelo **e** de effort. O nome fica: o effort é como o modelo roda, a frente 6 lê um campo só, e o build já começado não precisa renomear nada (Decisão 40 do DESIGN).

### Atualidade, completude e linhagem

O modelo é gravado uma vez, na abertura, no mesmo evento que liga o worker à task. Nenhum campo é preenchido para trás: dados antigos ficam sem modelo (M9). A linhagem é o próprio evento: o tracker (frente 6) cruza o `workerApp` do evento com a transcrição para conferir o modelo de fato usado.

---

## Premissas

Conferidas pelo leitor de premissa do brainstorm (tabela "Premissas a conferir", com arquivo e linha).

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-M1 | `claude --model <id>` abre nos quatro ids completos, e a conta do Marcus tem o Fable 5.2 | M1 cai para o modelo que faltar | [x] Quatro chamadas `claude -p --model <id>` voltaram com o próprio id em `modelUsage` (`claude` 2.1.331) |
| A-M2 | Com dois `--model` na linha, vale o último | M1 não vence a preferência | [x] Teste com dois nomes inválidos: o erro citou o segundo |
| A-M3 | `--resume` sem `--model` mantém o modelo salvo na sessão | Retomada troca de modelo | [x] Pela documentação atual, sem exceção que valha na máquina do Marcus; sem prova prática. O desenho repassa `--model` na retomada de qualquer jeito (ver DESIGN), e AT-M09 prova |
| A-M4 | O node e o painel leem o worker do evento `worker-iniciado` | O modelo precisaria vir do catálogo | [x] `projetos.ts:157-200`, `fluxo.ts:68-80`, `PainelDaTask.tsx:210` |
| A-M5 | O canal repassa campos novos sem mudar o protocolo | Seria preciso mudar o canal | [x] `servidor.ts:9`, `canal.mjs:15` |
| A-M6 | Sessões e eventos sem o campo continuam lidos | Dados antigos quebram | [x] `catalogo.ts:39-50`, `projetos.ts:104-112` |
| A-M7 | A transcrição grava o modelo em cada resposta (`message.model`) | Não há como provar SC1 | [x] 244 linhas de uma transcrição real, todas com o id completo |
| A-M8 | `claude --effort <nível>` aceita `low`, `medium`, `high`, `xhigh`, `max` | M11 cai | [x] `claude --help` (2.1.331): "Effort level for the current session (low, medium, high, xhigh, max)" |
| A-M9 | `--resume` **não** mantém o effort dado por `--effort` | Repassar seria só reforço | [x] Pela documentação (Context7 `/websites/code_claude`, `cli-reference`): o `--effort` vale "for this session and doesn't persist"; e `sessions` ("What a resumed session restores") só promete restaurar o modelo. Sem prova prática. Por isso M15 repassa sempre, e AT-M19 prova |
| A-M10 | A transcrição grava o effort de cada resposta | Não há como provar SC6 | [x] Não documentado; observado em três transcrições reais do Marcus (2.1.331): toda linha `"type":"assistant"` tem `effort` na raiz (`high`/`medium`), fora a `<synthetic>`; o pedido à API (`api-request`) traz `output_config.effort`. Campo interno, pode mudar com a versão |
| A-M11 | Com dois `--effort` na linha, vale o último | M11 não vence a preferência | [ ] Não conferido (o brief proíbe abrir sessão de agente para testar). O desenho põe o do worker por último, como no `--model`, e AT-M20 prova no build |
| A-M12 | Os quatro modelos aceitam os cinco níveis | Uma combinação falha ou cai para outro nível | [ ] Não conferido: a documentação só diz que os níveis dependem do modelo. AT-M14 prova `low` no Haiku; o resto fica no risco do DESIGN |

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Três lacunas concretas, com arquivo e linha |
| Usuários | 3 | Marcus e o orquestrador, com o que cada um faz |
| Objetivos | 3 | As quatro perguntas abertas foram fechadas em D-009 |
| Sucesso | 3 | Conferível na transcrição, com metas |
| Escopo | 3 | U2, Codex, Orca e tracker explicitamente fora |
| **Total** | **15/15** | |

---

## Perguntas abertas

Nenhuma. As quatro perguntas do brainstorm foram respondidas em D-009 e estão em M3, M4, M5/M7 e M9. O effort da D-011 segue o caminho que o Marcus pediu (o mesmo do modelo); as escolhas técnicas dele (não validar combinação com modelo, manter o nome do motivo) não perdem nada pedido e estão no DESIGN. Não há marcador de esclarecimento neste documento.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 24/11/2026 | Claude (worker) | Versão inicial de U1, a partir do brainstorm conferido e das respostas de D-009 |
| 1.1 | 24/11/2026 | Claude (worker) | Effort por worker (D-011, com o build já começado): problema 4, M11 a M16, SC6, AT-M14 a AT-M22, premissas A-M8 a A-M12 (documentação via Context7 e transcrições reais); M3, M5, AT-M05 e AT-M07 ajustados para o effort; `--motivo-modelo` mantém o nome e passa a cobrir modelo e effort |

## Próximo passo

`/workflow:design .claude/sdd/features/DEFINE_MODELO_POR_WORKER.md` (o DESIGN foi escrito junto: [DESIGN_MODELO_POR_WORKER](./DESIGN_MODELO_POR_WORKER.md)).
