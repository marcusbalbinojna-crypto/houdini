# SLICE: MODELO_POR_WORKER 2 - A skill orq escolhe modelo e effort de cada worker

> O texto da skill `orq` passa a mandar o orquestrador abrir todo worker do Claude com modelo, effort e o motivo da escolha, com o build no Opus 5.5, e as estratégias deixam de dizer que escolher modelo "não se aplica".

## Metadata

| Attribute | Value |
|-----------|-------|
| **Épico** | [MODELO_POR_WORKER](./BRAINSTORM_MODELO_POR_WORKER.md) (unidade U2 da "Quebra em unidades") |
| **Fatia** | 2 (a fatia 1 é a U1: [DEFINE](./DEFINE_MODELO_POR_WORKER.md) e [DESIGN](./DESIGN_MODELO_POR_WORKER.md) v1.1, integrada em `feat/orquestrador-app`, `bb1f6bc`) |
| **Data** | 2026-11-24 |
| **Repo / Camada** | orquestrador / `plugin/skill/orq` (só texto: `SKILL.md` e `references/**`; nenhum código, nenhum dado novo) |
| **Status** | Entregue (falta reinstalar a skill e conferir numa task real) |

Herdado do épico (não repetir aqui): usuários, restrições, fora de escopo. Decisões do Marcus que esta fatia aplica: o orquestrador escolhe o modelo na hora, sem tabela fixa, com o Fable 5.2 disponível "se necessário" (ETAPA2, seção 2); o build roda no Opus 5.5 (ETAPA2, 3.3); Codex fica no padrão e workers fora do app ficam sem escolha (D-009, respostas 1 e 3); a skill exige o modelo, o comando não (D-009, resposta 4); o effort também é escolhido por worker e o motivo continua `--motivo-modelo` (D-011; DESIGN, Decisão 40).

---

## Objetivo

Numa task real do app, o Marcus abre o Fluxo e vê cada worker do Claude com o modelo e o effort que o orquestrador escolheu para aquele trabalho, e lê o porquê ao passar o mouse no node ou no painel da task. O worker que escreve código abre no Opus 5.5 sem ninguém precisar lembrar.

## O que existe hoje (lido em 24/11/2026)

- U1 entrega o contrato: `orq.mjs worker abrir ... [--modelo <claude-opus-5-5|claude-sonnet-5-5|claude-haiku-5-5|claude-fable-5-2>] [--effort <low|medium|high|xhigh|max>] [--motivo-modelo "<uma linha, até 300 caracteres>"]` (`plugin/skill/orq/scripts/orq.mjs:45-48`). O app recusa modelo, effort ou motivo com `--agente codex`, motivo sem modelo nem effort, valor fora da lista e motivo com quebra de linha ou mais de 300 caracteres (DESIGN, Decisão 38). Sem `--modelo`, abre no padrão e o node diz "modelo padrão".
- `worker ler`, `worker esperar` e `worker listar` devolvem `modelo` e `effort` do worker (`app/src/main/canal/workers.ts:164-174`).
- A skill instalada já é a do repositório depois de U1: `diff -q` de `~/.claude/skills/orq/SKILL.md` e `scripts/orq.mjs` contra `plugin/skill/orq` não mostra diferença, e o `orq.mjs` instalado conhece `--modelo`.
- O texto da skill não fala de modelo em lugar nenhum de `SKILL.md`. Nas referências, as linhas que contradizem a frente são (busca por modelo, model, opus, sonnet, haiku, fable, effort em `plugin/skill/orq`):
  - `references/estrategias/executar-por-unidade.md:33`: "O modelo sugerido na quebra é só sugestão até a frente 3 entregar `worker abrir --modelo`; registre na nota do worker qual sugestão não pôde ser seguida."
  - `references/estrategias/executar-por-unidade.md:69` ("O que não se aplica"): "o modelo por unidade só vira comando com a frente 3."
  - `references/estrategias/planejar-grande.md:52` ("O que não se aplica"): "Dois modelos (um forte, um barato) por faixa de preço ... não há medição de custo aqui, então não prometa economia."
  - `references/estrategias/time-especialistas.md:53` ("O que não se aplica"): "Escolher modelo por papel e montar arquivos em `/mnt/user-data`: o worker lê o projeto local."
  - `references/estrategias/conselheiro.md:49` ("O que não se aplica"): "Conselheiro com modelo mais forte lendo a conversa inteira: você não vê a sessão do worker."
  - Continuam verdadeiras e não mudam: `planejar-grande.md:28` (memória do modelo, não escolha) e `time-especialistas.md:52` (não existe `advisor` no meio do turno).
- O brainstorm citava `planejar-grande.md:51`, `time-especialistas.md:53` e `conselheiro.md:49`; os números de linha mudaram desde então e o `executar-por-unidade.md` (que não estava na lista) também fala da frente 3.

## Teste de aceite

| ID | Dado | Quando | Então |
|----|------|--------|-------|
| AT-1 | Skill reinstalada depois desta fatia; uma task real confirmada no app, com pelo menos dois workers do Claude de papéis diferentes (por exemplo um leitor e um escritor) | O orquestrador abre os workers | Todo `worker abrir` com agente Claude no registro da conversa traz `--modelo`, `--effort` e `--motivo-modelo`; no Fluxo, nenhum node de worker do Claude mostra "modelo padrão" nem fica sem o nível de effort, e a dica de cada node e o painel da task mostram um motivo que cita o trabalho daquele worker. Falha se algum worker do Claude abrir no padrão, ou se os motivos forem o mesmo texto genérico para papéis diferentes |
| AT-2 | A mesma situação, com um worker que escreve código de entrega ou roda `/workflow:build` | O orquestrador abre esse worker | O node mostra "Opus 5.5" e cada `message.model` da transcrição do worker em `~/.claude/projects/` é `claude-opus-5-5`. Falha se abrir em outro modelo sem que o motivo diga por que saiu da regra do build |
| AT-3 | Uma task em que o orquestrador abre um worker com `--agente codex` | O orquestrador abre esse worker | O worker abre: o registro não tem a recusa "o Codex fica no modelo e no effort padrão nesta etapa". Falha se o orquestrador passar modelo, effort ou motivo ao Codex |
| AT-4 | O repositório depois do build desta fatia | `grep -rn -i "frente 3\|escolher modelo por papel\|modelo mais forte lendo\|dois modelos (um forte" plugin/skill/orq` | Nenhuma linha. E toda menção a modelo que sobra em "O que não se aplica aqui" fala de outra coisa (custo, `advisor`, memória do modelo). Falha com qualquer linha |
| AT-5 | O app aberto depois do merge desta fatia, sem reinstalar | O Marcus olha o aviso da skill no app | O app avisa "A skill orq instalada é diferente da do repositório" (porque `SKILL.md` muda, e é ele que `estadoDaSkill` compara). Depois de "Instalar a skill", o aviso some e `diff -r ~/.claude/skills/orq plugin/skill/orq` não mostra diferença, inclusive em `references/`. Falha se o aviso não aparecer ou se `references/` ficar diferente depois de instalar |
| AT-6 | Skill nova instalada, mas um worker que volta de `worker listar` com `modelo` nulo logo depois de abrir com `--modelo` (simulado com um `orq.mjs` antigo apontado por `ORQ_SKILL_DIR`, ou só lendo o texto) | O orquestrador confere o worker que abriu | O texto da skill manda conferir `modelo` e `effort` em `worker listar` depois de abrir e, se vierem nulos, gravar nota pedindo ao Marcus "Instalar a skill" e não tratar a escolha como feita. Falha se a skill não tiver essa conferência |

Como o Marcus confere AT-1 a AT-3: roda uma task real pelo app depois de instalar a skill e olha o Fluxo e o painel; AT-2 pede abrir a transcrição do worker de build. AT-4 é um comando. AT-5 é o botão do app mais um `diff -r`.

---

## Manifesto

| # | Arquivo | Ação | Propósito | Agente | Depende de |
|---|---------|------|-----------|--------|------------|
| 1 | `plugin/skill/orq/references/contrato-worker.md` | Modify | Seção nova "Modelo e effort do worker": o critério de escolha (texto abaixo) | worker Claude (Opus 5.5) | - |
| 2 | `plugin/skill/orq/SKILL.md` | Modify | Linha do `worker abrir` com as três opções, a regra de sempre passar, a conferência depois de abrir e o "fora do app" | worker Claude (Opus 5.5) | 1 |
| 3 | `plugin/skill/orq/references/estrategias/executar-por-unidade.md` | Modify | Passo 4 (linha 33) e "O que não se aplica" (linha 69) | worker Claude (Opus 5.5) | 1 |
| 4 | `plugin/skill/orq/references/estrategias/planejar-grande.md` | Modify | Passo 4 (linha 31) e "O que não se aplica" (linha 52) | worker Claude (Opus 5.5) | 1 |
| 5 | `plugin/skill/orq/references/estrategias/time-especialistas.md` | Modify | Passo 4 (linha 31) e "O que não se aplica" (linha 53) | worker Claude (Opus 5.5) | 1 |
| 6 | `plugin/skill/orq/references/estrategias/conselheiro.md` | Modify | Papel do executor (linha 21) e "O que não se aplica" (linha 49) | worker Claude (Opus 5.5) | 1 |

**Total:** 6 arquivos. Passa de ~5, mas fica como fatia: só texto, sem decisão de arquitetura nem integração nova, e os arquivos 3 a 6 trocam uma ou duas linhas cada, todas apontando para o critério que mora num lugar só (arquivo 1). As outras quatro estratégias (`avaliar-revisar`, `corrigir-ate-passar`, `explorar-antes`, `pedido-a-entrega`) não falam de modelo e não mudam: o critério do contrato do worker vale para elas pelo `SKILL.md`.

O worker é um só, em worktree própria, rodando no Opus 5.5 com effort `high` (é escrita de entrega e regra que outros agentes vão seguir).

### 1. `references/contrato-worker.md`: seção nova

Entra depois de "O brief, nesta ordem" e antes de "Ler a entrega". Texto proposto (o worker pode ajustar a redação, não o conteúdo):

```markdown
## Modelo e effort do worker

No app, todo worker do Claude abre com `--modelo`, `--effort` e `--motivo-modelo`. Não há tabela: escolha pelo trabalho que o brief pede, na hora, e escreva o porquê numa linha que o Marcus lê no painel da task e no node do Fluxo, no formato "<por que este modelo>; <por que este effort>" (até 300 caracteres, sem quebra de linha). Motivo genérico ("padrão", "melhor modelo") não serve: diga o trabalho.

Critério por tipo de trabalho, como ponto de partida:

- **Escrever código de entrega ou rodar `/workflow:build`**: `claude-opus-5-5`. É regra do Marcus; sair dela só com o motivo dizendo por quê. Effort `high`; `xhigh` em unidade de risco ou depois de uma entrega devolvida (D-013, opção A).
- **Julgamento sobre o material**: documento SDD (brainstorm, define, design, slice), revisor, avaliador, leitor de premissa. `claude-opus-5-5`, effort `high`: o erro aqui só aparece depois que outros já dependem dele.
- **Levantar fatos com fonte**: leitor do `planejar-grande`, mapear uma área no `explorar-antes`, ler logs. `claude-sonnet-5-5`, effort `medium`. Use `claude-haiku-5-5` com effort `low` quando é volume grande e mecânico (listar, contar, extrair um campo) e a sua conferência pega o erro.
- **Trabalho mecânico em código com padrão dado e checagem que pega erro**: o mesmo ajuste em vários arquivos, testes num padrão que já existe. `claude-sonnet-5-5`, effort `medium`.
- **`claude-fable-5-2`, quando for necessário**: o problema já derrubou um worker no Opus 5.5 (entrega devolvida pelo mesmo motivo duas vezes), ou a revisão final de uma unidade de risco. O motivo diz qual dos dois.

Subir o effort (`xhigh`, `max`) é a primeira alavanca antes de trocar de modelo; o motivo diz o que pediu mais.

O que o modelo do worker não controla:

- `/workflow:build` pode fixar o Opus 5.5 pelo cabeçalho do comando, e subagentes com `model` no cabeçalho rodam no modelo deles (`define-agent`, `brainstorm-agent`, `iterate-agent`, `ship-agent` em `sonnet`; `design-agent` em `opus`). O node mostra o modelo da sessão do worker, não o dos subagentes. Não abra um worker barato esperando que um comando do workflow rode barato.
- Se o worker encerrar logo depois de abrir com erro do Claude Code sobre modelo ou effort (combinação não aceita), abra de novo com outro nível ou modelo e grave uma nota com o que falhou.

Não passe nenhum dos três ao Codex (`--agente codex`): o app recusa, e o Codex fica no padrão dele nesta etapa. Fora do app (orquestração do Orca) não há escolha de modelo; se a quebra sugeria um, registre na nota do worker que a sugestão não pôde ser seguida.
```

### 2. `SKILL.md`

- Linha 80: o bloco de comandos passa a mostrar `orq.mjs worker abrir --task <task> --papel "<o que este worker faz>" --brief .claude/orq/tasks/<task>/brief-<nome>.md --modelo <id> --effort <nível> --motivo-modelo "<por que este modelo; por que este effort>" [--worktree <nome>] [--agente codex]`.
- Depois do parágrafo da linha 87, um parágrafo curto: "Todo worker do Claude abre com modelo, effort e motivo; o critério está em `references/contrato-worker.md`, seção 'Modelo e effort do worker' (o build abre no Opus 5.5). Com `--agente codex`, nenhum dos três. Depois de abrir, confira em `worker listar --task <task>` que o worker veio com o `modelo` e o `effort` pedidos. Se vierem nulos, a skill ou o app instalados são anteriores à escolha de modelo: grave `orq.mjs evento --tipo nota` pedindo ao Marcus 'Instalar a skill' e não conte com a escolha."
- Linha 88 (fora do app): acrescentar "sem escolha de modelo; registre na nota do worker se a quebra sugeria um."

### 3. `references/estrategias/executar-por-unidade.md`

- Linha 33: troca a última frase por "O 'Worker e modelo sugerido' da quebra é o ponto de partida do `--modelo` de cada escritor (critério em `references/contrato-worker.md`, 'Modelo e effort do worker'); se escolher outro, o motivo diz por quê." e o comando da mesma linha ganha `--modelo <id> --effort <nível> --motivo-modelo "..."`.
- Linha 69: vira "Medição de custo por thread: não há medição de custo aqui (é a frente 6), então não prometa economia. O modelo por unidade existe: é o `--modelo` do passo 4."

### 4. `references/estrategias/planejar-grande.md`

- Passo 4 (linha 31): acrescentar "Leitores costumam ir em `claude-sonnet-5-5` ou `claude-haiku-5-5`; quem escreve a síntese de entrega, em `claude-opus-5-5` (critério em `references/contrato-worker.md`)."
- Linha 52: vira "Medição de custo por thread e comparação de contas: não há medição de custo aqui (é a frente 6), então não prometa economia. Os dois modelos (forte para planejar e sintetizar, barato para ler) existem: é o `--modelo` de cada worker."

### 5. `references/estrategias/time-especialistas.md`

- Passo 4 (linha 31): acrescentar "Escolha o modelo e o effort de cada papel pelo trabalho dele (`references/contrato-worker.md`)."
- Linha 53: vira "Montar arquivos em `/mnt/user-data`: o worker lê o projeto local." (sai "Escolher modelo por papel").

### 6. `references/estrategias/conselheiro.md`

- Papel do executor (linha 21): acrescentar na coluna "Quem faz" que o executor pode abrir num modelo mais barato que o seu, porque as decisões caras passam por você (o critério de trabalho mecânico do contrato do worker).
- Linha 49: vira "Conselheiro lendo a conversa inteira do executor: você não vê a sessão do worker, só a pergunta." (sai "com modelo mais forte", que agora é o próprio arranjo: executor no modelo do trabalho, conselheiro no seu).

## Decisões

Uma marcação em aberto e duas escolhas de redação sem perda.

1. **Effort do worker de build.** Decidido pelo Marcus em 24/11/2026 (D-013): opção (A), `high` como ponto de partida, subindo para `xhigh` em unidade de risco ou depois de uma entrega devolvida.
2. **Onde mora o critério:** num lugar só, `contrato-worker.md`, que a skill já manda ler antes do primeiro brief; `SKILL.md` e as estratégias só apontam para ele. Alternativa descartada: um arquivo novo `references/modelos.md`, mais uma leitura obrigatória sem ganho. Sem perda para o Marcus.
3. **`--motivo-modelo` cobre o effort?** Sim, se a skill fixar o formato "<por que este modelo>; <por que este effort>". O motivo já aparece junto do modelo e do effort na dica do node e no painel (DESIGN, Decisões 40 e 41), o limite de 300 caracteres cabe as duas metades, e a frente 6 lê um campo só. O que falta é só o texto da skill dizer que o motivo explica os dois, senão o orquestrador escreve só o do modelo. Renomear a opção para `--motivo-escolha` mexeria em código e eventos de U1, fora desta fatia (já descartado na Decisão 40).

---

## Como conferir

1. **Antes de construir:** `git diff --quiet HEAD -- plugin/skill/orq` limpo na worktree do worker e `diff -r ~/.claude/skills/orq plugin/skill/orq` sem diferença (a instalada é a de U1). Se houver diferença, alguém mexeu na skill depois de U1: parar e perguntar.
2. **Depois de construir, no repositório:** AT-4 (`grep`); ler o diff dos seis arquivos e conferir que nenhuma linha fora das listadas no manifesto mudou; nenhum marcador de esclarecimento em `plugin/skill/orq` (a marcação fica neste documento; o texto da skill sai com a opção que o Marcus escolher). Typecheck e testes não se aplicam ao texto; rodar `node --test plugin/skill/orq/scripts/` só para provar que nada fora do texto mudou.
3. **Instalar:** depois do merge na `feat/orquestrador-app`, abrir o app, ver o aviso "A skill orq instalada é diferente da do repositório" e clicar em **Instalar a skill** (AT-5). O app copia a pasta inteira (`instalarSkill`, `cpSync` recursivo), mas só compara `SKILL.md`, `scripts/orq.mjs` e `scripts/registro.mjs` (`app/src/main/registro/skill.ts:8`): o aviso aparece porque `SKILL.md` muda nesta fatia. Se um dia só `references/**` mudar, o app não avisa; fica em "Sobrou para depois". A skill só vale em conversas abertas depois da instalação: orquestrador que já está rodando leu o texto antigo.
4. **Task real (AT-1 a AT-3):** numa conversa nova do app, uma task com pelo menos um leitor e um escritor (e, se couber, um Codex). Conferir o Fluxo, a dica de cada node, o painel da task e a transcrição do worker de build.

**Dependência fora da fatia: a mudança não commitada em `.claude/commands/workflow/build.md` (`model: claude-opus-5-5` no cabeçalho, e o revisor do passo 8 com o id) e em `.claude/agents/workflow/build-agent.md` (`opus` → `claude-opus-5-5`), na pasta principal.** A fatia não depende dela:

- **Sem ela** (o que vale hoje em toda worktree, que nasce da branch): `/workflow:build` não tem `model` no cabeçalho e roda no modelo da sessão do worker. Como a skill manda abrir o worker de build em `claude-opus-5-5`, o build roda no Opus 5.5 e o node diz a verdade; AT-2 passa. O `build-agent` com o apelido `opus` também resolve para Opus 5.5 na API da Anthropic (brainstorm, premissa 2). O que se perde: se o orquestrador abrir um worker de build em outro modelo (com motivo), o build roda mesmo nesse outro modelo.
- **Com ela commitada:** o turno do `/workflow:build` roda no Opus 5.5 qualquer que seja o modelo do worker, uma rede de segurança para a regra do Marcus. Efeito colateral que o texto da skill já cobre ("O que o modelo do worker não controla"): um worker aberto em Sonnet que rode `/workflow:build` aparece como Sonnet no node e roda o build no Opus.
- Recomendação: o Marcus commita essa mudança à parte (é dele, junto com `WORKFLOW_CONTRACTS.yaml`), sem bloquear esta fatia. Nada no texto proposto precisa mudar num caso ou no outro.

---

## Log de construção

| # | Arquivo | Feito por | Desvio do manifesto |
|---|---------|-----------|---------------------|
| 1 | `references/contrato-worker.md` | worker Claude (Opus 5.5), 24/11/2026 | Effort do build escrito só com a opção (A) de D-013; acrescentada a frase "O motivo explica os dois, não só o modelo" (Decisão 3) |
| 2 | `SKILL.md` | idem | O parágrafo novo cita "effort `high`" junto do Opus 5.5 do build; ficou indentado dentro do item "Num terminal do app" |
| 3 | `references/estrategias/executar-por-unidade.md` | idem | nenhum |
| 4 | `references/estrategias/planejar-grande.md` | idem | nenhum (a frase entrou no fim do passo 4, linha 31) |
| 5 | `references/estrategias/time-especialistas.md` | idem | nenhum (a frase entrou no fim do passo 4, linha 31) |
| 6 | `references/estrategias/conselheiro.md` | idem | nenhum |

## Verificação

```text
# Antes de construir
$ git diff --quiet HEAD -- plugin/skill/orq && echo LIMPO      -> LIMPO
$ diff -r ~/.claude/skills/orq plugin/skill/orq && echo IGUAL  -> IGUAL

# AT-4
$ grep -rn -i "frente 3\|escolher modelo por papel\|modelo mais forte lendo\|dois modelos (um forte" plugin/skill/orq
(nenhuma linha, rc=1)
Menções a modelo que sobram nas estratégias:
  executar-por-unidade.md:69  custo (frente 6); diz que o --modelo existe
  planejar-grande.md:28       memória do modelo
  planejar-grande.md:52       custo (frente 6); diz que os dois modelos existem
  time-especialistas.md:52    advisor no meio do turno

# Marcador de esclarecimento na skill
$ grep -rn "NEEDS CLARIFICATION\|a definir pela marcação" plugin/skill/orq
(nenhuma linha, rc=1)

# git diff --stat
 plugin/skill/orq/SKILL.md                                 |  6 ++++--
 plugin/skill/orq/references/contrato-worker.md            | 21 +++++++++++++++++++++
 plugin/skill/orq/references/estrategias/conselheiro.md    |  4 ++--
 .../references/estrategias/executar-por-unidade.md        |  4 ++--
 .../orq/references/estrategias/planejar-grande.md         |  4 ++--
 .../references/estrategias/time-especialistas.md          |  4 ++--
 6 files changed, 33 insertions(+), 10 deletions(-)

# npm run check (raiz, com junctions de node_modules e plugin/.orca, desfeitas no fim)
typecheck (tsc -p plugin): ok
validate (orca plugin validate plugin --json): "ok": true, "valid": true, "errors": []
test:registro + test:plugin: tests 47, pass 47, fail 0
exit 0. Nenhum .js gerado ficou na worktree (git status limpo fora dos 6 arquivos).

# diff -r depois de instalar: fica para o Marcus (AT-5)
```

| Check | Resultado |
|-------|-----------|
| Typecheck | `tsc -p plugin` ok (dentro do `npm run check`) |
| Lint | não aplicável |
| Testes | `npm run check`: 47 de 47 (inclui `canal.test.mjs` e `registro.test.mjs` da skill) |
| AT-4 | passa (grep vazio) |
| AT-1, AT-2, AT-3, AT-5, AT-6 | ficam para o Marcus, com a skill reinstalada (passo a passo abaixo) |

**Passo a passo do Marcus para os ATs que faltam:**

1. Depois do merge na `feat/orquestrador-app`, abrir o app: deve aparecer "A skill orq instalada é diferente da do repositório". Clicar em **Instalar a skill** e rodar `diff -r ~/.claude/skills/orq plugin/skill/orq` na pasta principal: sem diferença, inclusive em `references/` (AT-5).
2. AT-6 (leitura): conferir em `SKILL.md`, seção "4. Conduzir", o parágrafo que manda checar `modelo` e `effort` em `worker listar` e gravar nota pedindo "Instalar a skill" se vierem nulos.
3. Abrir uma conversa nova no app (a que já roda leu o texto antigo) com uma task que tenha pelo menos um leitor e um escritor e, se couber, um worker Codex.
4. AT-1: no registro da conversa, todo `worker abrir` do Claude traz `--modelo`, `--effort` e `--motivo-modelo`; no Fluxo nenhum node do Claude diz "modelo padrão"; a dica do node e o painel da task mostram motivos diferentes por papel.
5. AT-2: o node do escritor mostra "Opus 5.5"; na transcrição dele em `~/.claude/projects/`, todo `message.model` é `claude-opus-5-5`.
6. AT-3: o worker Codex abre sem a recusa "o Codex fica no modelo e no effort padrão nesta etapa".

---

## Entrega

| Item | Estado | Nota |
|------|--------|------|
| Merge | pendente | branch do worker na `feat/orquestrador-app` |
| Migration | nenhuma | |
| Back / Edge Function | nenhum | |
| Front | nenhum | o app não muda; a skill é reinstalada pelo botão "Instalar a skill" |
| Flag ou cron | nenhum | |

## Sobrou para depois

- O app só compara `SKILL.md`, `orq.mjs` e `registro.mjs` para dizer que a skill está desatualizada (`skill.ts:8`); mudança só em `references/**` passa sem aviso. Corrigir é código do app, fora desta fatia.
- As estratégias `planejar-grande` (passo 4), `time-especialistas` (passo 4) e `conselheiro` (passo 4) ainda mandam iniciar o worker "pela skill de orquestração do Orca" e registrar `worker-iniciado` à mão, enquanto o `SKILL.md` manda usar `worker abrir` no app. É anterior a esta frente e pertence à saída do Orca (frente 2).
- Modelo e effort do Codex: com as contas de provedor (frente 7), D-009.
- Medir se a escolha economiza: tracker de uso (frente 6), que lê `modelo`, `effort` e `motivoModelo` do evento `worker-iniciado`.
