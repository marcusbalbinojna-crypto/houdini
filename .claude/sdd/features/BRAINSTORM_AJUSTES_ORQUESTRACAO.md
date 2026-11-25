# BRAINSTORM: Ajustes da orquestração (recomendações da pesquisa)

> Fase 0. A conversa com o Marcus já aconteceu: ele pediu a pesquisa, leu o relatório [PESQUISA_ORQUESTRACAO_AGENTES](./PESQUISA_ORQUESTRACAO_AGENTES.md) e confirmou rodar o fluxo SDD para aplicar as 13 recomendações da seção 4. Este documento não refaz a pesquisa: confere no código onde cada recomendação entra, registra o que não bate com o relatório, propõe a quebra em unidades e lista as escolhas de comportamento que são do Marcus. Os contrapontos do fim da seção 4 (decisões já tomadas) ficam fora.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Feature** | AJUSTES_ORQUESTRACAO |
| **Date** | 2026-11-25 |
| **Author** | brainstorm-agent (worker da task `aplicar-as-recomendacoes-da-pesquisa-de-orquestr`) |
| **Status** | Rascunho: quebra a aprovar pelo Marcus; premissas a conferir por um leitor que não escreveu a quebra; perguntas em aberto na seção "Perguntas ao Marcus" |

---

## Initial Idea

**Raw Input:** "pesquise a melhor forma de orquestrar agentes e veja se está alinhado com o que a gente está fazendo" (Marcus, 25/11/2026); depois do relatório, o Marcus confirmou aplicar as recomendações pelo fluxo SDD.

**As 13 recomendações (seção 4 do relatório), numeradas aqui para a tabela "Recomendação → Unidade":**

| R | Prioridade | Recomendação (resumo) |
|---|---|---|
| R1 | alta | Gate determinístico nas sessões de worker: gancho `PreToolUse` que nega `git push`, `git merge`, `git rebase` fora da própria branch, `supabase db push`/migration e deploy, com a mensagem "suba ao orquestrador" |
| R2 | alta | As 7 estratégias restantes passam a abrir worker por `orq.mjs worker abrir` (Orca como alternativa "fora do app"), como já faz `executar-por-unidade` |
| R3 | média | Gravar custo estimado e tokens da task no evento de conclusão e no `registro.md` |
| R4 | média | Exemplos de calibração (um `FAIL`, um `PASS`) no brief do avaliador |
| R5 | média | Conferência por script de arquivo em comum antes de `paralelo` |
| R6 | média | Teste de contrato dos formatos internos que o app lê (`.jsonl`, `agent-<id>.meta.json`, `rate_limits`), com aviso claro quando quebrar |
| R7 | baixa | Negar leitura de segredos nos workers (`.env`, `~/.ssh`, `~/.codex/auth.json`) via `permissions.deny` |
| R8 | baixa | Rotina de revisão do harness a cada geração de modelo |
| R9 | baixa (doc) | `README.md:65` e `:67`: tirar o texto "até a U3" dos modos de gasto |
| R10 | baixa (doc) | `README.md:60` e `:69`: Codex "sem modelo nem effort" contradiz o contrato |
| R11 | baixa (doc) | `README.md:115`: "sete estratégias, mais `direto`" → oito |
| R12 | baixa (doc) | Tirar "não há medição de custo aqui (é a frente 6)" de `planejar-grande.md:52` e `executar-por-unidade.md:69` |
| R13 | baixa (doc) | `README.md:30`: dizer que conversas trazidas do Orca ficam com o Fluxo incompleto (sem subagentes) |

**Context Gathered (conferido no código desta worktree, branch `orq/conversa/C-ac2b29`):**

Gate e segredos (R1, R7):
- `app/scripts/gancho.cjs:6-7` sai sempre com código 0 em até 300 ms, só repassa o evento ao canal; não escreve nada no stdout. Hoje não há como devolver `permissionDecision`.
- **Não existe `--settings` próprio de worker.** O app grava **um** arquivo, `<userData>/ganchos.json` (`app/src/main/index.ts:164`), e todas as sessões do Claude abertas pelo app (orquestrador, conversa e worker) recebem o mesmo (`app/src/main/terminais/sessoesDoApp.ts:546`). O relatório fala em "o `--settings` do worker" (R1 e R7); isso precisa ser criado ou o gancho precisa saber o papel da sessão.
- O processo do gancho recebe só `ORQ_APP_CANAL`, `ORQ_APP_TERMINAL` e `ORQ_APP_FICHA` (`sessoesDoApp.ts:574`). O papel (`worker`, `orquestrador`, `conversa`) existe no catálogo do app (`sessoesDoApp.ts:663`), mas não chega ao ambiente do gancho.
- Os 12 ganchos pedidos pelo app incluem `PreToolUse` com matcher `*` (`app/src/shared/estadoPorGancho.ts:135-148`); o timeout de cada gancho é 5 s (`app/src/main/terminais/ganchos.ts:25`).
- **A barreira de permissão do Claude Code também não segura hoje, e por um motivo mais forte do que o relatório diz.** O relatório fala do modo "bypass permissions" (`README.md:84` diz que é o modo atual). Mas, mesmo fora do bypass, o `~/.claude/settings.json` do Marcus tem 816 regras `allow`, entre elas `Bash(git push *)`, `Bash(git merge *)`, `Bash(npx supabase *)`, `mcp__supabase__apply_migration` e `mcp__supabase__execute_sql`; não há nenhuma regra `deny` nem `defaultMode` no arquivo. Ou seja: um worker do app faz push, merge e migration sem nenhum pedido de permissão.
- Migration também sai por ferramenta MCP (`mcp__supabase__apply_migration`), não só por `Bash`. O gate de R1 precisa olhar ferramentas MCP, não só o comando de shell.
- Workers do Codex e do Antigravity não passam pelos ganchos do Claude Code: o app abre `codex -m ... <pedido>` e `agy --model ... -i <pedido>` (`app/src/main/terminais/gerente.ts:73-85`), sem `--settings`. O Codex segue o próprio `~/.codex/config.toml` (sandbox `elevated`, `approvals_reviewer = "auto_review"`). R1 e R7, como escritas, cobrem só workers do Claude.
- `README.md:165` ("O filtro de decisão é uma instrução ao agente, não uma trava técnica") e `README.md:84` precisam mudar junto com o gate.

Custo da task (R3):
- O tracker soma por sessão → worker → task no processo do app (`app/src/main/uso/servico.ts:583-724`, `tasks: resultado`), e grava `<userData>/uso.json`.
- `task concluir` está em `plugin/skill/orq/scripts/registro.mjs:795-803`: grava `estado: concluida` e o evento `task-concluida`, sem uso.
- **O script `orq.mjs` não tem como ler o custo hoje.** O canal entre script e app só tem comandos de worker (`abrir`, `esperar`, `ler`, `enviar`, `encerrar`, `mover`, `listar`, em `app/src/main/canal/workers.ts:412-424`). "O tracker já calcula" (relatório) é verdade, mas o número mora no app; falta o caminho até o registro. Fora do app (Orca) não há tracker.
- O passo de fechar está em `plugin/skill/orq/SKILL.md:176` (seção "6. Fechar").

Arquivo em comum antes de paralelo (R5):
- A escolha `fila`/`paralelo` acontece no `task criar` e no `task confirmar` (`SKILL.md:77`), **quando a task nova ainda não tem branch**: as branches de uma task vêm dos eventos `worker-iniciado` (`registro.mjs:331-338`, `branchesDaTask`). O "diff de nomes entre branches de tasks abertas" do relatório só pode listar o que as tasks **em andamento** já tocaram; o que a task nova vai tocar continua sendo previsão do orquestrador. Isso não invalida R5, mas muda o que o script entrega: a lista de arquivos já tocados pelas outras tasks, não uma resposta "conflita/não conflita".
- Já existe um comando parecido: `orq.mjs fila junto` (`orq.mjs:213-302`) usa `branchesDaTask` e `git` na pasta do projeto para achar commits de outras tasks ativas. R5 pode reaproveitar essa mecânica.

Formatos internos (R6):
- `.meta.json` e `journal.jsonl` dos subagentes são lidos em `app/src/main/terminais/subagentes.ts:1-3` e `:71` (não em `app/src/shared/subagentes.ts`, como diz o relatório: o `shared` só tem funções puras sobre ganchos).
- Transcrições `.jsonl` e `rate_limits` do Codex: `app/src/main/uso/leitor.ts:178`, `:209`; `rate_limits` do Claude: `app/scripts/statusline.cjs:3`, `:32`.
- Já existe aceite que lê arquivos reais: `npm run aceite -- uso` (`app/test/aceite/uso.test.ts`, contagem independente de 5 transcrições) e a amostra `app/test/amostras/ganchos-subagentes.json`. R6 amplia isso; não começa do zero.

Estratégias e textos (R2, R4, R8 a R13):
- As 7 linhas de R2 batem: `avaliar-revisar.md:31`, `conselheiro.md:29`, `corrigir-ate-passar.md:29`, `explorar-antes.md:30`, `pedido-a-entrega.md:30`, `planejar-grande.md:31`, `time-especialistas.md:31` (em `plugin/skill/orq/references/estrategias/`). `executar-por-unidade.md:33` já usa `worker abrir`.
- **R2 é maior que trocar uma linha:** (a) as 7 linhas também mandam gravar `evento --tipo worker-iniciado` à mão, mas no app esse evento é gravado sozinho (`SKILL.md`, seção 4: "O app grava sozinho o evento `worker-iniciado`"), então seguir a estratégia no app duplicaria o evento; (b) há outras menções ao Orca nas mesmas estratégias: `conselheiro.md:22` e `:48` (a consulta é "uma pergunta pelo canal do Orca"), `corrigir-ate-passar.md:51` ("o Orca avisa a entrega"), `planejar-grande.md:53`, `time-especialistas.md:51`. O `conselheiro` depende do canal de perguntas do Orca, que o app não tem: no app o executor para, o app avisa "Worker W parou" e o orquestrador responde com `worker enviar`. Isso é comportamento, e virou pergunta (P8).
- R4: o brief de revisor/avaliador está em `contrato-worker.md:130-146` e a rubrica em `avaliar-revisar.md:24-28`; as armadilhas que servem de exemplo estão em `avaliar-revisar.md:43-48`.
- R9 confere: `README.md:65` ("Nesta versão o app aplica só a linha do orquestrador … unidade U3") e `README.md:67` ("Até a U3, a skill não tem instrução sobre a linha de troca").
- R10 confere: `README.md:60` diz "Codex (sem modelo nem effort)" nos dois econômicos, mas `app/src/shared/gasto.ts:82` e `:92` abrem o Codex com `gpt-6-luna medium` e `gpt-6.2-sol medium` (e o agy como alternativa); `README.md:69` diz "Com `--agente codex`, modelo, effort e motivo são recusados", o que o `orq.mjs` (ajuda do `worker abrir`) e o `contrato-worker.md` contradizem.
- R11 confere e tem mais um erro na mesma linha: `README.md:115` diz "as sete estratégias, mais `direto` (um worker só, sem rodadas de revisão)". São oito arquivos de estratégia, e o `SKILL.md` (seção 3) diz que no `direto` o orquestrador faz sozinho, **sem** worker.
- R12 confere e falta uma terceira linha: além de `planejar-grande.md:52` e `executar-por-unidade.md:69`, `conselheiro.md:50` diz "não há medição nem teto"; a medição existe (frente 6), o teto não (D-006).
- R13: `README.md:30` descreve os subagentes "das sessões do app"; não diz o que acontece com conversa trazida do Orca. Texto, sem código.
- R8: não há lugar hoje para a rotina; onde ela mora é escolha (P9).

Fato do repositório que vale para todas as unidades de skill: a skill vive em `plugin/skill/orq/` e o botão "Instalar a skill" do app copia para `~/.claude/skills/orq/`; o app acusa skill desatualizada comparando `SKILL.md`, `orq.mjs` e `registro.mjs` (`app/src/main/registro/skill.ts:8`). Mudança de skill entra em `plugin/skill/orq/`; a conferência com dado real exige reinstalar.

**Technical Context Observed (for Define):**

| Aspect | Observation | Implication |
|--------|-------------|-------------|
| Likely Location | `app/scripts/gancho.cjs`, `app/src/main/terminais/ganchos.ts`, `app/src/main/terminais/sessoesDoApp.ts`, `app/src/main/index.ts` (R1, R7); `app/src/main/uso/servico.ts`, `app/src/main/canal/workers.ts`, `plugin/skill/orq/scripts/{orq,registro}.mjs` (R3); `orq.mjs`/`registro.mjs` (R5); `app/test/aceite/`, `app/src/main/uso/leitor.ts`, `app/src/main/terminais/subagentes.ts` (R6); `plugin/skill/orq/**` e `README.md` (R2, R4, R8 a R13) | Três áreas que pouco se cruzam: app (gate, custo, formatos), script da skill (custo, paralelo) e texto (skill e README) |
| Relevant KB Domains | Nenhum domínio da KB; documentação atual do Claude Code (ganchos `PreToolUse`, `permissions.deny`, precedência entre `allow` e `deny`) via Context7 | O leitor de premissa confere na documentação atual, não de memória |
| IaC Patterns | N/A | N/A |

---

## Discovery Questions & Answers

Respondidas pelo relatório, pelo brief da task e pelas decisões registradas; o que só o Marcus pode responder está em "Perguntas ao Marcus".

| # | Question | Answer | Impact |
|---|----------|--------|--------|
| 1 | Aplicar todas as 13 ou escolher? | Todas as 13 da seção 4; os contrapontos ficam fora (brief da task) | Toda recomendação cai em alguma unidade |
| 2 | O orquestrador também fica sob o gate? | O relatório diz que não ("ele faz o merge pré-autorizado"), mas é escolha de comportamento | Pergunta P1 |
| 3 | Pode mexer em teto de custo ou sugestão de modo pela cota? | Não: D-006 (`DEFINE_MODOS_DE_GASTO.md:180`); R3 é só levar o custo ao registro | R3 grava número, não decide nada |
| 4 | Remove o caminho do Orca da skill? | Não: espera 1-2 semanas de uso (`DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md:190`); R2 só põe o app primeiro | Unidade de texto mantém a alternativa "fora do app" |
| 5 | Build em que modelo? | Opus 5.5 sempre (D-003, regra do Marcus) | Coluna "Worker e modelo sugerido" |

---

## Sample Data Inventory

| Type | Location | Count | Notes |
|------|----------|-------|-------|
| Input files | Briefs e registros de tasks reais em `.claude/orq/tasks/*/` | várias | Para conferir R3 (task real concluída) e R5 (duas tasks com branches) |
| Output examples | Transcrições em `~/.claude/projects/`, `.meta.json` de subagentes, `~/.codex/sessions` | muitas | Base do teste de contrato de R6 |
| Ground truth | `app/test/aceite/uso.test.ts` (contagem independente), `app/test/amostras/ganchos-subagentes.json` | 2 | R6 estende o que já existe |
| Related code | Ver "Context Gathered" | ~15 arquivos | |

**How samples will be used:**

- R1: um worker real do app numa task de rascunho tenta `git push`, `git merge`, `npx supabase db push` e a ferramenta MCP de migration, e cada um volta negado com a mensagem; o mesmo comando no terminal do orquestrador segue o comportamento escolhido em P1.
- R6: o aceite roda contra as transcrições e metas desta máquina, como `npm run aceite -- uso` já faz.

---

## Approaches Explored

A forma de aplicar o conjunto é a quebra em unidades abaixo. O ponto em que há caminhos técnicos de verdade é o gate (R1, com R7 junto), que é a recomendação de prioridade alta.

### Approach A: gancho do app decide sozinho no `PreToolUse`, e `permissions.deny` para segredos, só nas sessões de worker ⭐ Recommended

**Description:** o gancho do app passa a saber que a sessão é de worker e, no `PreToolUse`, nega na hora (sem esperar o app) as ações da lista, com a mensagem "suba ao orquestrador". Os segredos vão por `permissions.deny` nas configurações das sessões de worker. O resto do gancho (repassar o evento ao canal) não muda.

**Pros:**
- É o que o relatório pede e o que a documentação de ganchos oferece (premissas 1 e 2).
- Mensagem própria, regra por papel, cobre `Bash` e ferramentas MCP no mesmo lugar.
- Não depende do app responder: a decisão fica no processo do gancho, dentro do tempo dele.

**Cons:**
- Casamento por texto do comando: pega acidente, não pega quem quer contornar (`node -e` que chama `git push`, script próprio). É o objetivo (acidente e esquecimento), mas fica escrito.
- Não cobre workers do Codex e do Antigravity (premissa 6).

**Why Recommended:** fecha a maior fraqueza apontada com uma camada determinística, sem mexer no desenho.

---

### Approach B: só `permissions.deny` nas configurações do worker, sem lógica no gancho

**Description:** regras `deny` como `Bash(git push:*)`, `Bash(git merge:*)`, `Bash(npx supabase db push:*)`, `mcp__supabase__apply_migration` no arquivo de configurações das sessões de worker.

**Pros:**
- Nenhum código de decisão; a precedência de `deny` sobre `allow` é do Claude Code (premissa 5).

**Cons:**
- Sem a mensagem "suba ao orquestrador" (o worker vê só que foi negado).
- Não expressa "fora da própria branch" nem variações (`git -C <pasta> push`, `cd x && git push`) com a mesma clareza; depende de como o Claude Code casa o prefixo.

---

### Approach C: trava fora do Claude Code (gancho `pre-push` do git ou programa no lugar do `git`)

**Description:** gancho do git no repositório, ativo só quando a variável do app está presente.

**Pros:**
- Valeria também para Codex e Antigravity.

**Cons:**
- Só cobre git (deploy e migration ficam de fora); precisa ser instalado em cada projeto; o gancho do git é do repositório e afeta o Marcus fora do app se a condição falhar.

---

## Selected Approach

| Attribute | Value |
|-----------|-------|
| **Chosen** | Approach A (gate e segredos), mais a quebra em 6 unidades abaixo |
| **User Confirmation** | Pendente: o Marcus aprova a quebra e responde as perguntas antes do DEFINE |
| **Reasoning** | Atende o relatório com o menor desenho; as escolhas de comportamento ficam para o Marcus |

---

## Key Decisions Made

| # | Decision | Rationale | Alternative Rejected |
|---|----------|-----------|----------------------|
| 1 | R1 e R7 numa unidade só | As duas precisam da mesma coisa que não existe hoje (configurações ou ambiente que distingam a sessão de worker); separadas, a segunda é pequena demais e toca os mesmos arquivos | Uma unidade para cada |
| 2 | R2, R8 e as correções de texto (R9 a R13) numa unidade de documentação | Pedido do brief; é texto, sem código, conferido lendo | Uma unidade por arquivo |
| 3 | R4 em unidade própria | Muda o comportamento do avaliador e se confere rodando um avaliador contra um caso que deve dar `FAIL`, não lendo | Juntar com a documentação |
| 4 | Cada unidade que muda o comportamento também corrige o texto do README e da skill que fala dela (ex.: U1 muda `README.md:84` e `:165`) | O texto sai certo junto com o código | Deixar todo texto para a unidade de documentação |
| 5 | Mudanças de skill só em `plugin/skill/orq/` | Fato do repositório (brief) | Editar `~/.claude/skills/orq/` |

---

## Features Removed (YAGNI)

| Feature Suggested | Reason Removed | Can Add Later? |
|-------------------|----------------|----------------|
| Teto de orçamento por task e sugestão de modo pela cota | Contraponto, D-006 | Só se o Marcus rever D-006 |
| App recusar worker acima do perfil | Contraponto, D-004 | Idem |
| Build em modelo menor | Contraponto, D-003 | Idem |
| Execução remota / sandbox em container | Contraponto (SSH fora em 23/11; frente 7 adiada em 24/11) | Yes |
| Remover o caminho do Orca da skill | Contraponto: espera 1-2 semanas de uso | Yes, na remoção completa |
| Gate para workers do Codex e do Antigravity | Os ganchos são do Claude Code; o Codex tem sandbox e aprovação próprios | Yes (ver P1) |
| Registrar no painel cada tentativa negada pelo gate | O worker já devolve `BLOCKED` com o motivo; o evento novo seria só visibilidade | Yes |
| Aprovar permissão de worker pelo quadro | Não foi recomendado; continua no terminal | Yes |

---

## Quebra em unidades

> Unidade é fatia vertical que o Marcus testa com dado real, nunca camada; dependência é por contrato; a quebra diz o quê e o contrato, nunca o como. Unidades pequenas e parecidas viram uma; trabalho estreito é uma unidade só. Com "Paralela com" preenchido ou Risco diferente de "nenhum", um leitor que não escreveu a quebra confere as premissas antes da aprovação.

Seis unidades. Nenhuma consome dado de outra: as dependências são só de arquivo (README e skill), e "Paralela com" diz quais podem correr juntas sem tocar o mesmo trecho.

| # | Unidade | O que entrega e como o Marcus confere com dado real | Contrato | Depende de | Paralela com | Risco | Worker e modelo sugerido |
|---|---|---|---|---|---|---|---|
| U1 | Workers do Claude não fazem ação irreversível nem leem segredo (R1, R7) | Numa sessão de worker aberta pelo app, as ações da lista (push, merge, rebase, migration por comando ou por ferramenta MCP, deploy, na definição de P2 a P4) voltam negadas com a mensagem "suba ao orquestrador", mesmo com as regras `allow` do Marcus; a leitura dos arquivos de segredo (P6) também volta negada. Orquestrador e conversa seguem como P1 decidir. O resto do gancho (estado, subagentes, Fluxo) continua igual. O Marcus confere numa task de rascunho: abre um worker, pede cada ação da lista e vê a negação no terminal; pede o mesmo ao orquestrador e vê o comportamento escolhido; o Fluxo continua mostrando estado e subagentes. `README.md:84` e `:165` passam a descrever a trava | Entrega: a lista de ações negadas e a mensagem (texto fixo que a skill pode citar), e a regra de quem é coberto (papel da sessão). Consome: nada de outra unidade | nada | U2, U3, U4, U6 | segurança: falso positivo trava trabalho legítimo de worker (ex.: `git merge` da base na própria branch, leitura de `.env` por teste); falso negativo deixa passar. Dado existente: workers já abertos e retomados passam a ter o gate ao retomar | Claude, build; Opus 5.5 (`xhigh`: unidade de risco) |
| U2 | Custo da task gravado ao concluir (R3) | Ao `task concluir` no app, o custo estimado e os tokens da task (os mesmos do painel) ficam gravados onde P5 decidir, com a marca "parcial" quando o tracker não leu tudo. Fora do app, a conclusão segue sem custo, sem erro. O Marcus confere concluindo uma task real e comparando o número gravado com o do painel da task naquele momento; uma task concluída antes da unidade continua abrindo sem o campo | Entrega: os campos de custo e tokens no registro da task (nome e formato decididos no DEFINE) e a linha da skill no passo "6. Fechar". Consome: o total por task que o tracker já calcula | nada | U1, U4, U6 | dado existente: tasks concluídas sem custo continuam lidas pelo app e pelo script | Claude, build; Opus 5.5 |
| U3 | Arquivos já tocados por outras tasks antes de escolher paralelo (R5) | Um comando da skill lista, para as tasks em andamento da conversa, os arquivos que as branches dos workers delas já mudaram em relação à base; a skill manda rodar antes de `--modo paralelo` e comparar com o que a task nova vai tocar. O script informa, não decide. O Marcus confere numa conversa com uma task em andamento e worker com commits: o comando lista os arquivos dela; com uma task sem worker, a lista vem vazia com o motivo | Entrega: a saída do comando (task, branch, arquivos) e o texto em `SKILL.md:77`. Consome: as branches de worker que o registro já guarda | nada | U1, U4, U6 | nenhum | Claude, build; Opus 5.5 |
| U4 | Aviso quando o formato do Claude Code ou do Codex mudar (R6) | Um aceite lê os formatos reais desta máquina (transcrição `.jsonl`, `agent-<id>.meta.json`, `journal.jsonl`, `rate_limits` da statusline e do Codex) e falha dizendo qual formato e qual campo sumiu; e, conforme P7, o app avisa na tela quando a leitura em uso encontrar formato desconhecido. O Marcus confere rodando o aceite (passa) e rodando de novo contra uma cópia com um campo renomeado (falha com a mensagem certa) | Entrega: o comando de aceite e a mensagem de falha; se P7 pedir, o aviso no app. Consome: nada | nada | U1, U2, U3, U5, U6 | nenhum (só lê) | Claude, build; Opus 5.5 |
| U5 | Skill e README em dia (R2, R8, R9 a R13) | As 7 estratégias abrem worker por `orq.mjs worker abrir` primeiro e pelo Orca "fora do app", sem mandar gravar `worker-iniciado` à mão no app; `conselheiro` explica a consulta no app como P8 decidir; as outras menções ao Orca nessas estratégias ficam coerentes; as linhas de custo (`planejar-grande.md:52`, `executar-por-unidade.md:69`, `conselheiro.md:50`) dizem que a medição existe e o teto não; `README.md:30`, `:60`, `:65`, `:67`, `:69`, `:115` corrigidos; a rotina de revisão do harness no lugar que P9 decidir. O Marcus confere lendo o diff e rodando uma task pequena com uma estratégia que não seja `executar-por-unidade`: o orquestrador abre o worker pelo app e o evento `worker-iniciado` aparece uma vez só | Entrega: texto. Consome: nada | nada (escreve depois de U1, U2 e U3 integradas se for tocar os mesmos trechos do README e da skill; ver premissa 12) | U4 | nenhum | Claude; Sonnet 5.5 `high` (texto com julgamento no `conselheiro`); a troca mecânica das 7 linhas cabe no Codex |
| U6 | Avaliador calibrado com exemplos (R4) | O brief do avaliador (contrato do worker e `avaliar-revisar`) traz um caso que deve dar `FAIL` e um que deve dar `PASS`, tirados das armadilhas já escritas. O Marcus confere numa task com `avaliar-revisar`: o avaliador recebe uma entrega com o defeito do exemplo de `FAIL` e devolve `FAIL` citando-o | Entrega: texto do brief de avaliador. Consome: nada | nada | U1, U2, U3, U4 | nenhum | Claude; Sonnet 5.5 `high` (julgamento) |

**Formato de cada unidade:** U1 e U2 num define/design/build só (`DEFINE_AJUSTES_ORQUESTRACAO`, ondas 1 e 2), porque cruzam app e skill e U1 é de risco; U3, U4, U5 e U6 por `/slice`. U5 por último, ou ao menos depois de U1 a U3, porque toca README e skill que elas também tocam.

**Recomendação → Unidade:**

| Recomendação | Unidade |
|---|---|
| R1 Gate `PreToolUse` nos workers | U1 |
| R2 7 estratégias por `worker abrir` | U5 |
| R3 Custo e tokens na conclusão | U2 |
| R4 Calibração do avaliador | U6 |
| R5 Arquivo em comum antes de paralelo | U3 |
| R6 Teste de contrato dos formatos | U4 |
| R7 `permissions.deny` de segredos | U1 |
| R8 Rotina de revisão do harness | U5 |
| R9 `README.md:65`, `:67` (U3 dos modos) | U5 |
| R10 `README.md:60`, `:69` (Codex) | U5 |
| R11 `README.md:115` (oito estratégias) | U5 |
| R12 "não há medição de custo" nas estratégias | U5 |
| R13 `README.md:30` (Fluxo de conversa trazida do Orca) | U5 |

**Premissas a conferir:**

| # | Premissa | Onde conferir | Conferida em | Resultado |
|---|---|---|---|---|
| 1 | Um gancho `PreToolUse` que devolve `permissionDecision: deny` bloqueia a ferramenta mesmo quando o `settings.json` do Marcus tem regra `allow` para ela (`Bash(git push *)`, `mcp__supabase__apply_migration`) e mesmo no modo "bypass permissions"; a razão do deny chega ao agente | Documentação atual do Claude Code (Context7, ganchos e permissões); teste com um `claude` de rascunho e um gancho que nega um comando inofensivo | | |
| 2 | Com vários ganchos `PreToolUse` na mesma sessão (os globais do Marcus, que incluem os do Orca, e os do `--settings` do app), um `deny` de qualquer um vale | Documentação atual; `~/.claude/settings.json` (seção `hooks`) | | |
| 3 | O gancho pode decidir sem consultar o app, escrevendo a resposta no stdout antes de sair, dentro do timeout configurado (5 s em `ganchos.ts:25`); a saída de 300 ms de `gancho.cjs:6-7` não atrapalha | `app/scripts/gancho.cjs`; `app/src/main/terminais/ganchos.ts`; documentação do formato de saída do gancho | | |
| 4 | Hoje nada distingue a sessão de worker no processo do gancho: um único `ganchos.json` para todas as sessões e só três variáveis `ORQ_APP_*` | `app/src/main/index.ts:164`; `sessoesDoApp.ts:546`, `:574` | | |
| 5 | `permissions.deny` vindo do `--settings` soma às regras do usuário e vence `allow`; `Read(...)` negado não impede `cat .env` pelo `Bash`, então a lista de segredos precisa cobrir as duas formas ou aceitar o limite | Documentação atual (precedência e sintaxe de `permissions`) | | |
| 6 | Workers do Codex e do Antigravity não carregam os ganchos nem as permissões do Claude Code | `app/src/main/terminais/gerente.ts:73-85`; `~/.codex/config.toml` | | |
| 7 | As ferramentas de banco e deploy aparecem nas sessões com nomes variados (`mcp__supabase__*`, `mcp__plugin_supabase_supabase__*`, `mcp__claude_ai_Supabase__*`), e a lista do gate precisa cobrir todos | Lista de ferramentas de uma sessão real de worker; `.mcp.json` dos projetos; `~/.claude/settings.json` | | |
| 8 | O custo por task está no processo do app e o canal não tem comando para lê-lo; `uso.json` não é lido pelo script | `app/src/main/uso/servico.ts:583-724`; `app/src/main/canal/workers.ts:412-424`; `plugin/skill/orq/scripts/canal.mjs` | | |
| 9 | No `task criar --modo paralelo`, a task nova não tem branch; as branches de task só vêm de `worker-iniciado` | `registro.mjs:331-338`; `SKILL.md:77` | | |
| 10 | Os formatos lidos pelo app são os listados (transcrição `.jsonl`, `.meta.json`, `journal.jsonl`, `rate_limits` do Claude e do Codex) e não há outro sem teste | `app/src/main/uso/leitor.ts`; `app/src/main/terminais/subagentes.ts`; `app/scripts/statusline.cjs`; `app/src/main/estado.ts` | | |
| 11 | As linhas das estratégias listadas em R2 e em "Context Gathered" são todas as que mandam abrir worker pelo Orca ou gravar `worker-iniciado` à mão | Busca por "Orca" e "worker-iniciado" em `plugin/skill/orq/references/estrategias/` | | |
| 12 | U1, U2, U3 e U5 tocam `README.md` e `plugin/skill/orq/SKILL.md` em trechos diferentes (U1: `README.md:84`, `:165`; U2: `SKILL.md` passo 6 e a parte do tracker no README; U3: `SKILL.md:77`; U5: `README.md:30`, `:60-69`, `:115`), e U2 e U3 tocam `orq.mjs`/`registro.mjs` em comandos diferentes | Os trechos citados; `git diff` das branches ao integrar | | |
| 13 | Worker aberto sem `--worktree` roda na worktree e na branch da conversa; "a própria branch" do worker não é sempre `orq/<task>/<nome>` | `SKILL.md`, seção 4 (`--worktree`) e passo 6, quinta condição; `app/src/main/canal/worktrees.ts` | | |
| 14 | O modo de permissão atual das sessões do app é o que `README.md:84` diz ("bypass permissions"), apesar de o `~/.claude/settings.json` não ter `defaultMode` | `~/.claude/settings.json`, `settings.local.json` do projeto; uma sessão real do app | | |

---

## Perguntas ao Marcus

Cada uma muda o que alguma unidade entrega. Recomendação marcada com ⭐.

**P1. Quem fica sob o gate de U1?**
- (a) Só os workers do Claude abertos pelo app; orquestrador e conversa seguem só com a instrução. ⭐ Quando você aprova um push numa decisão, quem executa é o orquestrador; travá-lo exigiria um jeito de liberar por decisão, que é mais desenho.
- (b) Workers e também o orquestrador em push, deploy e migration (merge continua livre para ele, por causa do merge pré-autorizado); push aprovado você faz à mão ou o orquestrador ganha uma liberação por decisão.
- (c) Todas as sessões do app, inclusive a conversa sem orquestrador.

**P2. O que conta como "deploy" no gate?**
- (a) Uma lista fechada dos comandos que existem nos seus projetos: `vercel` (deploy e `--prod`), `supabase functions deploy`, `supabase db push`, scripts `deploy` (`npm run deploy`, `deploy.sh`) e as ferramentas MCP de deploy de função. ⭐ Previsível; a lista cresce quando aparecer outro.
- (b) Qualquer comando que contenha a palavra "deploy".
- (c) Só git e banco por enquanto; deploy fica na instrução.

**P3. Ferramentas de banco por MCP nos workers.**
- (a) Negar migration e deploy de função; `execute_sql` continua liberado (os leitores de premissa usam para consultar o banco real). ⭐
- (b) Negar também `execute_sql` em worker; consulta ao banco passa a ser do orquestrador.
- (c) Liberar `execute_sql` só para consulta (o gate olha se o SQL só lê); mais frágil.

**P4. `git merge` e `git rebase` no worker.**
- (a) Negar todos: o contrato do worker já diz "não faça merge", e quem integra é o orquestrador. ⭐
- (b) Permitir só trazer a base para a própria branch (`git merge <base>` dentro da branch do worker) e negar o resto.

**P5. Onde fica o custo da task (U2)?**
- (a) No evento de conclusão da task e numa linha do `registro.md`, com o valor do momento da conclusão. ⭐ O painel mostra o do evento; quem lê o `registro.md` dias depois vê o número sem abrir o app.
- (b) Só no evento de conclusão (o painel e o Fluxo leem dali).
- (c) Só no `registro.md`.

**P6. Segredos (U1, R7).**
- (a) Só nos workers: `.env*` do projeto, `~/.ssh/**`, `~/.codex/auth.json` e o arquivo de credenciais do Claude Code, tanto pela leitura de arquivo quanto por `cat`/`type` no shell. ⭐
- (b) A mesma lista em todas as sessões do app.
- (c) Não fazer agora (prioridade baixa; uso local de uma pessoa).

**P7. Quando um formato interno mudar (U4).**
- (a) Aceite (`npm run aceite`) que falha dizendo o formato e o campo, e aviso no app (rodapé ou painel) quando a leitura em uso não reconhecer o formato, em vez de mostrar zero. ⭐
- (b) Só o aceite, rodado quando o Claude Code ou o Codex atualizar.
- (c) Só o aviso no app.

**P8. Como funciona o `conselheiro` no app (U5)?** A estratégia hoje depende do canal de perguntas do Orca, que o app não tem.
- (a) O executor para com a pergunta na última mensagem (`NEEDS_CONTEXT`), o app avisa "Worker W parou", o orquestrador responde com `worker enviar` e o executor continua na mesma sessão. ⭐ Já funciona hoje, só não está escrito.
- (b) `conselheiro` fica só para fora do app até existir um canal de perguntas.
- (c) O app ganha um comando de pergunta do worker ao orquestrador (código novo; entraria como unidade nova).

**P9. Onde fica a rotina de revisão do harness (R8)?**
- (a) Uma lista curta no README (o que revisar: tetos de 3 escritores e 3 rodadas, regras de esforço, armadilhas datadas, perfis dos modos) e uma memória do projeto que lembra de rodá-la quando sair modelo novo. ⭐ Não custa tokens a cada task.
- (b) Uma nota no `SKILL.md` (o orquestrador lê em toda task).
- (c) Tarefa agendada que abre a revisão sozinha.

---

## Incremental Validations

| Section | Presented | User Feedback | Adjusted? |
|---------|-----------|---------------|-----------|
| Recomendações (relatório, seção 4) | ✅ (o Marcus leu e confirmou aplicar) | Aprovadas | No |
| Quebra em unidades e perguntas | A apresentar, depois do leitor de premissa | | |

---

## Suggested Requirements for /define

### Problem Statement (Draft)
Os limites mais importantes da orquestração (não fazer push, merge, migration nem deploy fora da decisão do Marcus) são só texto no prompt, e as regras `allow` do Marcus deixam essas ações passar sem pergunta; o custo de cada task existe só na tela; a skill ainda manda abrir workers pelo Orca em 7 das 8 estratégias; e há texto desatualizado no README e na skill.

### Target Users (Draft)
| User | Pain Point |
|------|------------|
| Marcus | Confia no prompt para não ter push ou migration por engano; não acha o custo de uma task depois de concluída; lê README com informação velha |
| Orquestrador (skill `orq`) | Lê estratégias que mandam abrir worker pelo caminho que vai sair; escolhe `paralelo` sem dado sobre os arquivos das outras tasks; avaliador sem exemplo de calibração |

### Success Criteria (Draft)
- [ ] Num worker do app, cada ação da lista volta negada com a mensagem "suba ao orquestrador", mesmo com as regras `allow` atuais.
- [ ] Os ganchos de estado, subagentes e Fluxo continuam funcionando nas mesmas sessões.
- [ ] Uma task concluída no app tem custo e tokens gravados iguais aos do painel no momento da conclusão.
- [ ] O comando de U3 lista os arquivos tocados pelas tasks em andamento da conversa.
- [ ] O aceite de formatos passa nesta máquina e falha com mensagem clara contra um formato alterado.
- [ ] Nenhuma estratégia manda abrir worker pelo Orca como primeiro caminho; o evento `worker-iniciado` aparece uma vez por worker no app.
- [ ] Um avaliador com o caso de `FAIL` dos exemplos devolve `FAIL`.
- [ ] As linhas do README e da skill citadas em R9 a R13 (e as achadas a mais aqui) dizem o que o código faz.

### Constraints Identified
- Mudança de skill só em `plugin/skill/orq/`; conferir depois de "Instalar a skill".
- Nada contra D-003, D-004 e D-006 (contrapontos).
- Caminho do Orca continua como alternativa "fora do app".
- Build no Opus 5.5; `npm run check` verde em toda unidade que toca `app/`.

### Out of Scope (Confirmed)
- Ver "Features Removed (YAGNI)".

---

## Session Summary

| Metric | Value |
|--------|-------|
| Questions Asked | 5 respondidas por documentos; 9 em aberto ao Marcus |
| Approaches Explored | 3 (para o gate) |
| Features Removed (YAGNI) | 8 |
| Validations Completed | 1 (recomendações) |
| Duration | Uma sessão de worker |

---

## Next Step

**Ready for:** leitor de premissa (preenche "Conferida em" e "Resultado"), respostas do Marcus às perguntas P1 a P9 e aprovação da quebra; depois `/define .claude/sdd/features/BRAINSTORM_AJUSTES_ORQUESTRACAO.md` para U1 e U2, e `/slice` para U3, U4, U5 e U6.
