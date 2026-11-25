# Pesquisa: a melhor forma de orquestrar agentes, comparada com o Orquestrador

> Task `pesquisa-melhor-forma-de-orquestrar-agentes`, 25/11/2026. Pedido do Marcus: "pesquise a melhor forma de orquestrar agentes e veja se está alinhado com o que a gente está fazendo".
> Insumos: `.claude/orq/tasks/pesquisa-melhor-forma-de-orquestrar-agentes/achados-externos.md` (fontes de fora, todas abertas no dia) e `mapa-interno.md` (como fazemos hoje). As linhas das estratégias foram reconferidas nos arquivos da skill, porque o mapa trazia números de linha fora do tamanho real desses arquivos.

**Siglas de caminho usadas nas tabelas**

| Sigla | Caminho real |
|---|---|
| `orq/` | `~/.claude/skills/orq/` (skill instalada, igual a `plugin/skill/orq/` do repositório) |
| `orq/CONTRATO` | `~/.claude/skills/orq/references/contrato-worker.md` |
| `orq/FILTRO` | `~/.claude/skills/orq/references/filtro-decisao.md` |
| `orq/EST/<nome>` | `~/.claude/skills/orq/references/estrategias/<nome>.md` |
| `app/…`, `README.md`, `.claude/sdd/…` | relativos à raiz do repositório |

---

## 1. Resposta curta

**Sim, no geral estamos alinhados**, e em alguns pontos à frente do que as fontes descrevem. O Orquestrador já segue as práticas de consenso forte: orquestrador que coordena e workers com contexto próprio, brief completo com definição de pronto, verificação por quem não fez, worktree por worker, Marcus só nas ações de risco e estado gravado em arquivo, fora do contexto. Os três pontos mais importantes:

1. **Nossa maior fraqueza é que os guardrails são texto, não trava.** O filtro de decisão e "nunca faça push/merge/migration" são instruções; os ganchos do app só observam (`app/scripts/gancho.cjs` sai sempre com 0). As fontes pedem gate determinístico (hooks `PreToolUse`, testes, CI). É a recomendação de prioridade alta.
2. **Somos bons em verificação e decisão, melhores que as ferramentas parecidas**: `VERDICT`/`NOT_PROVEN`, revisor em sessão nova, filtro de decisão com fonte registrada e merge pré-autorizado só com cinco condições checadas por comando. Nenhuma ferramenta comparada tem isso.
3. **Custo é medido, mas não limitado nem usado em decisão automática.** O tracker conta tokens e cota, mas não há teto por task e a regra "cota > 90%, use a alternativa" é lida do chip na mão. Teto de orçamento e sugestão por cota estão fora por decisão registrada (D-006), então a recomendação aqui é só levar o custo ao registro da task.

---

## 2. Tabela ponto a ponto

Situação: **alinhado** (fazemos o que a referência pede), **diverge** (fazemos diferente e pior, ou só em parte), **ausente** (não temos), **à frente** (fazemos mais que a referência). Só práticas de consenso forte ou moderado contam como divergência; as controversas estão na seção 5.

| # | Prática de referência | Fonte (link) | O que o Orquestrador faz | Situação | Arquivo do nosso lado |
|---|---|---|---|---|---|
| 1 | Comece simples: agente único antes de multiagente (5.1, forte) | [Anthropic, Building effective agents](https://www.anthropic.com/engineering/building-effective-agents); [OpenAI, practical guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf) | Estratégia `direto`: task simples o orquestrador faz sozinho, sem worker; se crescer, troca a estratégia com motivo. Pergunta respondida vira task rápida. Mas o padrão do desenho é delegar: fora do `direto`, tudo vai para worker | alinhado | `orq/SKILL.md:20-24`, `:106` |
| 2 | Orquestrador-worker: líder decompõe, workers com contexto próprio, líder sintetiza (5.2, moderado) | [Anthropic, multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system); [Google ADK, coordinator](https://developers.googleblog.com/developers-guide-to-multi-agent-patterns-in-adk/) | É o desenho inteiro: o orquestrador entende o pedido, escreve briefs, abre workers, confere e integra; não executa fora do `direto` | alinhado | `orq/SKILL.md:20-28` |
| 3 | Padrão "manager": um agente central com o controle e o contato com o usuário (seção 3) | [OpenAI, practical guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf) | Só o orquestrador fala com o Marcus e abre worker; worker não delega nem inicia agentes | alinhado | `orq/CONTRATO:31-40`; `README.md:50` |
| 4 | Handoff descentralizado: agentes passam o controle entre si (seção 3) | [OpenAI Agents SDK, handoffs](https://openai.github.io/openai-agents-python/handoffs/); [Microsoft Agent Framework, orquestrações](https://learn.microsoft.com/en-us/agent-framework/workflows/orchestrations/) | Não existe: worker devolve ao orquestrador com `STATUS`, nunca a outro worker. É escolha coerente com a Anthropic, que viu times por papel perderem contexto a cada handoff | ausente (de propósito) | `orq/CONTRATO:31-40`, `:112-117` |
| 5 | Brief completo: objetivo, formato de saída, ferramentas, limites (5.3, forte) | [Anthropic, research system](https://www.anthropic.com/engineering/multi-agent-research-system); [Cognition, Don't build multi-agents](https://cognition.ai/blog/dont-build-multi-agents) | Brief com 8 partes fixas (encaixe, pronto como checagem, caminhos, decisões anteriores, ambiguidades resolvidas, comandos, regras) e nota 0-10 antes de enviar (abaixo de 7, ler mais ou perguntar). A nota é autoavaliação, sem checagem automática | à frente | `orq/CONTRATO:9-29` |
| 6 | Regra de esforço por complexidade (quantos agentes para quê) (5.3) | [Anthropic, research system](https://www.anthropic.com/engineering/multi-agent-research-system) | Nove estratégias nomeadas, com "quando usar / quando não usar", tetos (8 workers por task, 3 escritores ao mesmo tempo, 3 rodadas) | alinhado | `orq/SKILL.md:104-116`; `orq/EST/executar-por-unidade.md:33` |
| 7 | Avaliador independente / quem faz não julga (5.4, forte) | [Anthropic, harness design](https://www.anthropic.com/engineering/harness-design-long-running-apps); [Claude blog, multi-agent](https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them); [Google ADK, generator-critic](https://developers.googleblog.com/developers-guide-to-multi-agent-patterns-in-adk/) | `avaliar-revisar`: avaliador novo a cada rodada, só rubrica e caminho; revisor em sessão nova, nunca a do autor; `VERDICT: PASS/FAIL/NOT_PROVEN` + `NOT CHECKED`; re-revisão só do diff da correção | à frente | `orq/EST/avaliar-revisar.md:22-39`; `orq/CONTRATO:131-146` |
| 8 | Avaliador leniente: calibrar com exemplos (5.4) | [Anthropic, harness design](https://www.anthropic.com/engineering/harness-design-long-running-apps) | Rubrica exige evidência produzida pelo avaliador ("número, arquivo, prova") e a armadilha "avaliador que aprova tudo" está escrita. Não há exemplos de calibração (bom/ruim) no brief do avaliador | alinhado (parcial) | `orq/EST/avaliar-revisar.md:27-28`, `:43` |
| 9 | "Sprint contract": acordar o que é "pronto" antes de codar (seção 2) | [Anthropic, harness design](https://www.anthropic.com/engineering/harness-design-long-running-apps) | `task criar` exige ao menos um critério de aceite e o trecho do pedido; brief traz pronto como checagens que passam ou falham | alinhado | `orq/SKILL.md:44-53`; `orq/CONTRATO:18-29` |
| 10 | Roteamento por modelo: líder forte, workers menores conforme a tarefa (5.5, forte) | [Anthropic, research system](https://www.anthropic.com/engineering/multi-agent-research-system); [Claude Code, subagentes](https://code.claude.com/docs/en/sub-agents) | Cada worker abre com `--modelo`, `--effort` e motivo; 5 modos de gasto com perfil por tipo de trabalho; tabela do app e da skill presas por teste. Build sempre Opus 5.5 (regra do Marcus) | à frente | `orq/CONTRATO:44-89`; `app/src/shared/gasto.ts:75`; `scripts/perfis.test.mjs` |
| 11 | Orquestração via código para previsibilidade de custo e velocidade (seção 3) | [OpenAI Agents SDK, orquestração](https://openai.github.io/openai-agents-python/multi_agent/) | Misto: decisões são do LLM, mas o script `orq.mjs` recusa transições inválidas (task não confirmada, fila fora de ordem) e o app recusa o nono worker da task. A regra de cota (> 90%) ainda é só julgamento | alinhado (parcial) | `orq/SKILL.md:134`, `:203`; `app/src/main/terminais/sessoesDoApp.ts:691`; `orq/CONTRATO:105` |
| 12 | Isolamento por worktree/checkout próprio (5.6, forte) | [Claude Code, worktrees](https://code.claude.com/docs/en/worktrees); [claude-squad](https://github.com/smtg-ai/claude-squad) | Três níveis: worktree da conversa, worktree por worker (branch `orq/<task>/<nome>`), uma por unidade; cuidado com junção `node_modules` no Windows | alinhado | `README.md:32`, `:50`; `orq/EST/executar-por-unidade.md:33` |
| 13 | Sandbox/container e credenciais fora do alcance do agente (5.6) | [Anthropic, Managed Agents](https://www.anthropic.com/engineering/managed-agents); [Anthropic, C compiler](https://www.anthropic.com/engineering/building-c-compiler) | Isolamento só de git: o worker roda na máquina do Marcus, com o mesmo usuário, `.env` e credenciais ao alcance. Aceitável para uso local de uma pessoa, mas é mais fraco que a referência | diverge | `README.md:50`, `:84` |
| 14 | Human-in-the-loop por risco da ação, não por etapa (5.7, forte) | [OpenAI, practical guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf); [Microsoft Agent Framework](https://learn.microsoft.com/en-us/agent-framework/workflows/orchestrations/) | Filtro de decisão por categoria (`escopo`, `irreversivel`, `tecnica`, `sem-fonte`); pedido claro já vale sem cartão; permissão de worker é sempre do Marcus | à frente | `orq/FILTRO:1-70`; `orq/SKILL.md:36-75`, `:220` |
| 15 | Guardrails em camadas e gates determinísticos (5.7 e 5.14, forte) | [Claude Code, hooks](https://code.claude.com/docs/en/hooks); [OpenAI, guardrails](https://openai.github.io/openai-agents-python/guardrails/); [Anthropic, C compiler](https://www.anthropic.com/engineering/building-c-compiler) | Uma camada só, de prompt. O app registra 12 ganchos do Claude Code, mas só para observar; nada nega `git push`, merge ou migration. O próprio README admite: "instrução ao agente, não trava técnica". Gate real existe só no merge para a base (cinco condições, `npm run check`) | **diverge** | `app/scripts/gancho.cjs:6`; `app/src/main/terminais/ganchos.test.ts:14`; `README.md:165` |
| 16 | Estado fora do contexto: arquivo de progresso, git, log append-only (5.8, forte) | [Anthropic, harnesses longos](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents); [Anthropic, context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents); [Anthropic, Managed Agents](https://www.anthropic.com/engineering/managed-agents) | Registro em `.claude/orq/` gravado só por script: `task.json`, `eventos.jsonl` (append-only), `registro.md`, `decisoes/`, `avisos/`; "o registro é a ordem que vale, não a sua memória" | à frente | `README.md:175-184`; `orq/SKILL.md:12`, `:203` |
| 17 | Retomar do ponto da falha em vez de recomeçar (5.9) | [Anthropic, research system](https://www.anthropic.com/engineering/multi-agent-research-system); [LangGraph, execução durável](https://github.com/langchain-ai/langgraph) | App retoma sessões vivas ao abrir (orquestrador primeiro), trata `/bg`, guarda avisos até o orquestrador voltar; worker interrompido volta parado. Codex e Antigravity não retomam | alinhado (parcial) | `README.md:46-48`, `:79`; `orq/CONTRATO:106` |
| 18 | Tracing completo de produção (5.9, forte) | [OpenAI Agents SDK, tracing](https://openai.github.io/openai-agents-python/tracing/); [Anthropic, research system](https://www.anthropic.com/engineering/multi-agent-research-system) | Linha do tempo por task (`eventos.jsonl`), Fluxo ao vivo com subagentes, último estado por gancho. Não há trace de ferramentas por worker guardado para análise posterior; a leitura depende de formatos internos não documentados do Claude Code (`.jsonl`, `.meta.json`) | alinhado (parcial) | `app/src/shared/estadoPorGancho.ts`; `app/src/shared/subagentes.ts:1-7`; `README.md:30` |
| 19 | Medir uso por agente e controlar custo (5.10, forte) | [Claude Code, custos](https://code.claude.com/docs/en/costs); [Claude blog, multi-agent](https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them) | Tracker por sessão/worker/task, custo estimado a preço de API, cota de Claude, Codex e Antigravity no rodapé. Sem teto por task e sem uso automático da cota (fora por decisão D-006) | alinhado (medição) / ausente (teto) | `app/src/shared/uso.ts`; `app/src/main/uso/agy.ts:10`; `.claude/sdd/features/DEFINE_MODOS_DE_GASTO.md:180` |
| 20 | Paralelizar o independente, travar o que escreve (5.11, forte) | [Anthropic, C compiler](https://www.anthropic.com/engineering/building-c-compiler); [Google ADK](https://developers.googleblog.com/developers-guide-to-multi-agent-patterns-in-adk/) | Workers independentes abertos juntos antes de esperar; paralelo entre tasks só sem arquivo em comum nem dependência; teto de 3 escritores. A checagem de "arquivo em comum" é julgamento do orquestrador, sem conferência por script | alinhado | `orq/SKILL.md:77`, `:140`; `orq/EST/executar-por-unidade.md:33` |
| 21 | Estado compartilhado: uma chave por agente (5.11) | [Google ADK](https://developers.googleblog.com/developers-guide-to-multi-agent-patterns-in-adk/) | Worker escreve no próprio arquivo (`brief-<nome>.md`, entrega própria) e na própria branch; o registro só muda pelo script | alinhado | `orq/CONTRATO:20`; `orq/SKILL.md:12` |
| 22 | Decompor por contexto, não por papel (5.12, Anthropic jan/2026) | [Claude blog, multi-agent](https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them) | `executar-por-unidade` recusa quebra por camada e exige unidade vertical testável; `planejar-grande` dá uma sub-pergunta por leitor. Já `time-especialistas` e `conselheiro` são por papel | alinhado (parcial) | `orq/EST/executar-por-unidade.md:52`; `orq/EST/planejar-grande.md:28-31`; `orq/EST/time-especialistas.md:31` |
| 23 | Subagente de verificação para reduzir auto-elogio (5.4) | [Claude blog, multi-agent](https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them) | Revisor de unidade de risco, revisor da branch inteira, leitor de premissa que confere no banco real, "confira o repositório, não o relato" | à frente | `orq/EST/executar-por-unidade.md:24-38`; `orq/CONTRATO:125-128` |
| 24 | Engenharia de contexto: mínimo de tokens de alto sinal, referência por caminho (5.13, forte) | [Anthropic, context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents); [Cognition](https://cognition.ai/blog/dont-build-multi-agents) | Brief em arquivo, worker recebe só "leia o brief em …"; decisões anteriores por caminho, não coladas; worker devolve 2 linhas fixas | alinhado | `orq/CONTRATO:20`, `:31-40` |
| 25 | Verificador quase perfeito: testes/CI como juiz (5.14, forte) | [Anthropic, C compiler](https://www.anthropic.com/engineering/building-c-compiler) | `npm run check` como condição de merge quando toca `app/`; teste de perfis; `corrigir-ate-passar` reexecuta o comando e proíbe teste alterado; prova com dado real e ROLLBACK | alinhado | `orq/SKILL.md:180-199`; `orq/EST/corrigir-ate-passar.md:37`; `orq/EST/executar-por-unidade.md:40` |
| 26 | Harness fino, revisado a cada geração de modelo (5.15, moderado) | [Anthropic, Managed Agents](https://www.anthropic.com/engineering/managed-agents); [Anthropic, harness design](https://www.anthropic.com/engineering/harness-design-long-running-apps) | Estratégias têm "o que não se aplica aqui" e armadilhas datadas, mas não há rotina de revisar o harness quando muda o modelo; e há texto envelhecido (seção 4, itens baratos) | diverge | `orq/EST/*.md`; `README.md:65-69`, `:115` |
| 27 | Agent teams do Claude Code: experimentais, caros, ruins para trabalho sequencial (seção 2) | [Claude Code, agent teams](https://code.claude.com/docs/en/agent-teams) | Não usamos; workers não conversam entre si, tudo passa pelo orquestrador | alinhado | `orq/CONTRATO:31-40` |
| 28 | Subagentes nativos com `model`, `isolation: worktree`, `memory` (seção 2) | [Claude Code, subagentes](https://code.claude.com/docs/en/sub-agents) | Subagentes do Claude Code são observados no Fluxo, não controlados; o modo de gasto não força o modelo deles (D-008) | alinhado (observação) | `app/src/shared/subagentes.ts:58`; `orq/CONTRATO:89`, `:95-98` |
| 29 | Modo headless `claude -p --bare` para chamadas por script (seção 2) | [Claude Code, headless](https://code.claude.com/docs/en/headless) | Não usamos para workers: cada worker é terminal interativo, onde o Marcus pode digitar e responder permissões. É escolha de desenho, não falta | à frente (para o nosso caso) | `README.md:50`; `orq/SKILL.md:123` |
| 30 | Protocolos A2A (agente-agente) e MCP (agente-ferramenta) (seção 3) | [A2A + MCP](https://a2a-protocol.org/latest/topics/a2a-and-mcp/); [MCP spec](https://modelcontextprotocol.io/specification/latest) | Não usamos A2A; a comunicação é canal local do app + arquivos. Para agentes locais de uma pessoa, não há ganho | ausente (sem necessidade) | `app/src/main/canal/servidor.ts`; `README.md:10` |
| 31 | Pausa nativa por aprovação de ferramenta (seção 3) | [LangGraph](https://github.com/langchain-ai/langgraph); [Microsoft Agent Framework](https://learn.microsoft.com/en-us/agent-framework/workflows/orchestrations/) | Pedido de permissão aparece no terminal do worker, com notificação do Windows; `worker esperar` devolve `waiting` e o orquestrador não escreve nele. Não dá para aprovar pelo quadro | alinhado | `orq/SKILL.md:134`, `:220`; `README.md:75`, `:166` |

---

## 3. Comparação com ferramentas parecidas

Fontes: [Orca](https://github.com/stablyai/orca), [claude-squad](https://github.com/smtg-ai/claude-squad), [Conductor](https://www.conductor.build/docs), [Vibe Kanban](https://github.com/BloopAI/vibe-kanban) ([anúncio do fim da empresa](https://vibekanban.com/blog/shutdown)), [ccmanager](https://github.com/kbwo/ccmanager), [ruflo (ex-claude-flow)](https://github.com/ruvnet/ruflo), [Sculptor](https://github.com/imbue-ai/sculptor). O padrão comum do nicho é **worktree por tarefa + painel + revisão de diff antes de integrar**; nisso estamos iguais.

| Ferramenta | O que ela tem e nós não | O que nós temos e ela não |
|---|---|---|
| **Orca** (nossa base) | Terminais que sobrevivem ao app fechado, tela de diff, navegador embutido, celular, runtime remoto, worktrees pela tela (perdas L1-L9 registradas em `DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md:191`) | Filtro de decisão com fonte, registro por task, fila por conversa, modos de gasto, tracker de cota de três provedores, retomada com `/bg` |
| **claude-squad** | Revisão do diff antes de aplicar como passo de tela; leve (TUI) e multiplataforma | Orquestrador que decompõe e confere; o claude-squad só gerencia sessões que o humano conduz |
| **Conductor** | Fluxo diff → PR → merge na tela; Conductor Cloud (execução remota) | Windows (o Conductor é só macOS Apple Silicon); merge pré-autorizado com cinco condições; estratégias nomeadas |
| **Vibe Kanban** | Kanban que dispara agente direto do cartão | Projeto vivo e mantido pelo dono; o Vibe Kanban perdeu a empresa em abr/2026, o que mostra o risco de depender de ferramenta de startup |
| **ccmanager / ruflo / Sculptor** | ruflo: enxames e "meta-harness" para Claude Code e Codex (qualidade não avaliada; estrelas não validadas, ver seção 7 dos achados) | Contrato de brief, verificação independente, Marcus no circuito por risco |

Resumo: as ferramentas parecidas são **gerenciadores de sessões paralelas** em que o humano é o orquestrador. Nós temos um **agente orquestrador com regras de decisão e verificação**, que é o que as fontes da Anthropic e da OpenAI descrevem. O que elas fazem melhor é a **tela de diff e PR** e a execução remota; ambos são perdas já registradas na saída do Orca, não descuido.

---

## 4. Recomendações priorizadas

Nenhuma delas contradiz decisão registrada; onde uma fonte sugere o contrário de uma decisão, está no fim da seção como "contraponto, decisão já tomada".

| Prioridade | O que mudar | Por quê (com a fonte) | Custo | Onde mexer |
|---|---|---|---|---|
| alta | Gate determinístico nas sessões de **worker**: gancho `PreToolUse` que nega (`permissionDecision: deny`) `git push`, `git merge`, `git rebase` fora da própria branch, `supabase db push`/migration e deploy, com a mensagem "suba ao orquestrador". O orquestrador fica sem esse gate (ele faz o merge pré-autorizado) | Hoje a única barreira é o prompt, e o README admite que com "bypass permissions" nada impede a ação. As fontes pedem guardrail em camadas e verificação determinística ([Claude Code, hooks](https://code.claude.com/docs/en/hooks); [OpenAI, guardrails](https://openai.github.io/openai-agents-python/guardrails/); [Anthropic, C compiler](https://www.anthropic.com/engineering/building-c-compiler)) | M | `app/scripts/gancho.cjs`, `app/src/main/terminais/ganchos.ts` (só para sessões de worker) |
| alta | Atualizar as 7 estratégias restantes para abrir worker por `orq.mjs worker abrir` (com o caminho do Orca como alternativa "fora do app"), como já faz `executar-por-unidade` | Sete arquivos ainda dizem "inicie pela skill de orquestração do Orca", o caminho que vai ser removido; o orquestrador lê isso a cada task. Harness com suposição velha erra ([Anthropic, Managed Agents](https://www.anthropic.com/engineering/managed-agents)) | P | `orq/EST/avaliar-revisar.md:31`, `conselheiro.md:29`, `corrigir-ate-passar.md:29`, `explorar-antes.md:30`, `pedido-a-entrega.md:30`, `planejar-grande.md:31`, `time-especialistas.md:31` (e `plugin/skill/orq/` no repo) |
| média | Gravar o custo estimado e os tokens da task no evento de conclusão e no `registro.md` (o tracker já calcula) | Medição por agente e por task é requisito de primeira hora; hoje o número existe só na tela ([Claude Code, custos](https://code.claude.com/docs/en/costs); [Anthropic, research system](https://www.anthropic.com/engineering/multi-agent-research-system)). Não é teto nem sugestão de modo, então não esbarra em D-006 | P-M | `orq/SKILL.md` (passo de `task concluir`); `app/src/shared/uso.ts` |
| média | Exemplos de calibração no brief do avaliador: um caso que deve dar `FAIL` e um que deve dar `PASS`, tirados das armadilhas já escritas | Avaliador LLM tende a ser leniente; a Anthropic calibra com exemplos ([harness design](https://www.anthropic.com/engineering/harness-design-long-running-apps)) | P | `orq/CONTRATO:131-146`; `orq/EST/avaliar-revisar.md:27-28` |
| média | Conferência por script de arquivo em comum antes de `paralelo` (diff de nomes entre branches de tasks abertas) | Paralelizar escrita exige partição verificável e lock ([Anthropic, C compiler](https://www.anthropic.com/engineering/building-c-compiler); [Google ADK](https://developers.googleblog.com/developers-guide-to-multi-agent-patterns-in-adk/)). Hoje é julgamento; continua decisão do orquestrador, o script só informa | M | `orq/scripts/orq.mjs` (nova saída em `fila`); `orq/SKILL.md:77` |
| média | Teste de contrato dos formatos internos que o app lê (`.jsonl` das transcrições, `agent-<id>.meta.json`, `rate_limits`) rodando contra a versão instalada, com aviso claro quando quebrar | Tracing e tracker dependem de formato "não contrato público"; observabilidade não pode falhar calada ([OpenAI, tracing](https://openai.github.io/openai-agents-python/tracing/)) | M | `app/src/shared/subagentes.ts`, `app/src/shared/uso.ts`; `npm run aceite` |
| baixa | Regras de negação de leitura de segredos nos workers (`.env`, `~/.ssh`, `~/.codex/auth.json`) via `permissions.deny` nas configurações que o app passa ao worker | Credencial ao alcance do agente é o vetor de injeção de prompt citado pela Anthropic ([Managed Agents](https://www.anthropic.com/engineering/managed-agents)). Uso é local e de uma pessoa, por isso baixa | P | `app/src/main/terminais/ganchos.ts` (o `--settings` do worker) |
| baixa | Rotina de revisão do harness a cada geração de modelo: checar se regras de esforço, tetos (3 escritores, 3 rodadas) e armadilhas ainda valem | Suposições do harness envelhecem ([Anthropic, harness design](https://www.anthropic.com/engineering/harness-design-long-running-apps)) | P | memória do projeto ou nota em `orq/SKILL.md` |
| baixa (doc) | `README.md:65` e `:67`: tirar "nesta versão o app aplica só a linha do orquestrador … quando a skill for atualizada (U3)" e "Até a U3, a skill não tem instrução sobre a linha de troca"; a skill já tem a tabela e o teste | Texto desatualizado (mapa interno, 11.C item 16) | P | `README.md:65`, `:67` |
| baixa (doc) | `README.md:60` e `:69`: a linha "Mecânico com checagem: Codex (sem modelo nem effort)" e "Com `--agente codex`, modelo, effort e motivo são recusados" contradizem o contrato, que abre o Codex com `--modelo` e `--effort` | Mapa interno, 11.C item 16 | P | `README.md:60`, `:69` |
| baixa (doc) | `README.md:115`: "as sete estratégias, mais `direto`" → oito, mais `direto` | Mapa interno, 11.C item 17 | P | `README.md:115` |
| baixa (doc) | Tirar "não há medição de custo aqui (é a frente 6)": a frente 6 foi entregue; dizer que o custo estimado está no painel da task | Mapa interno, 11.C item 18 | P | `orq/EST/planejar-grande.md:52`; `orq/EST/executar-por-unidade.md:69` |
| baixa (doc) | `README.md:30`: dizer explicitamente que conversas trazidas do Orca ficam com o Fluxo incompleto (sem subagentes) | Mapa interno, 11.C item 20 | P | `README.md:30` |

**Contrapontos, decisões já tomadas (não proponho mudar):**

- **Orçamento em dinheiro ou tokens e sugerir modo pela cota.** As fontes tratam teto de custo como parte do projeto ([Claude blog](https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them); [Anthropic, C compiler](https://www.anthropic.com/engineering/building-c-compiler)). Está fora por decisão (D-006, `DEFINE_MODOS_DE_GASTO.md:180`). O limite que vale são os 8 workers por task e os 3 escritores.
- **App recusar worker acima do perfil.** Seria um gate por código ([OpenAI, orquestração via código](https://openai.github.io/openai-agents-python/multi_agent/)); D-004 decidiu que é regra da skill.
- **Build sempre no Opus 5.5.** A Anthropic mostra ganho com subagentes menores ([research system](https://www.anthropic.com/engineering/multi-agent-research-system)), mas isso é para leitura; build no Opus é regra do Marcus (D-003).
- **Execução remota / runtime em outra máquina** (Orca, Conductor Cloud): SSH está fora por decisão de 23/11/2026, e a frente 7 (computer use e contas por sessão) foi adiada em 24/11/2026.
- **Remoção completa do caminho Orca** na skill: espera 1-2 semanas de uso (`DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md:190`). A recomendação acima só troca a ordem do texto (app primeiro), sem remover o caminho do Orca.

---

## 5. Onde a literatura discorda (de nós ou entre si)

**5.1 "Não construa multiagente" (Cognition) x "multiagente rende" (Anthropic).** A [Cognition](https://cognition.ai/blog/dont-build-multi-agents) diz que agentes em colaboração são frágeis porque cada ação carrega decisões implícitas que o outro não vê, e prefere um agente linear. A [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system) mostra +90,2% em pesquisa, mas admite que código tem menos partes paralelizáveis. A síntese da [LangChain](https://www.langchain.com/blog/how-and-when-to-build-multi-agent-systems): sistemas que **leem** paralelizam fácil; quem **escreve** a entrega final deve ser um só. **Nossa posição:** ficamos no meio, do lado que as duas aceitam. Leitura vai em paralelo (`planejar-grande`, `explorar-antes`); a escrita de uma task vai, por padrão, para um autor só (`pedido-a-entrega`, `corrigir-ate-passar`); escrita paralela só em `executar-por-unidade`, com unidades verticais, uma worktree cada, teto de 3 e integração conferida antes de liberar a dependente. A regra da Cognition de "compartilhar contexto completo" a gente atende pelo brief em arquivo e pelas decisões anteriores por caminho, não por trace completo, e isso é menos do que ela pede.

**5.2 Paralelizar escrita de código.** A Anthropic, em fev/2026, fez 16 agentes escreverem um compilador sem orquestrador, com locks por arquivo e testes excelentes ([C compiler](https://www.anthropic.com/engineering/building-c-compiler)); a doc de [agent teams](https://code.claude.com/docs/en/agent-teams) desaconselha times para trabalho sequencial ou no mesmo arquivo. **Nossa posição:** com orquestrador, escrita paralela limitada e conferida. Nossa experiência própria (NFE_SEFAZ, EMAIL_TRIAGEM_JEV, em `orq/EST/executar-por-unidade.md:52-58`) confirma o alerta: quebra por camada falhou, quebra vertical com teste real deu certo.

**5.3 Times por papel x decomposição por contexto.** O [Google ADK](https://developers.googleblog.com/developers-guide-to-multi-agent-patterns-in-adk/) defende especialistas como "microsserviços"; a [Anthropic em jan/2026](https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them) diz que planner/executor/reviewer perdem contexto e gastam mais coordenando. **Nossa posição:** temos as duas. `time-especialistas` e `conselheiro` são por papel; o resto é por contexto. Não é divergência (o tema é controverso), mas vale observar o custo de `time-especialistas` quando for usado.

**5.4 Avaliador custa caro.** O harness com avaliador custou mais de 20x o run solo, com qualidade maior ([harness design](https://www.anthropic.com/engineering/harness-design-long-running-apps)). Nossa experiência foi a mesma em escala menor (25 revisões para 10 tarefas; 70 execuções e 28 rodadas no NFE_SEFAZ), e a resposta foi revisor só em unidade de risco, uma vez, mais a revisão final. Fica como está.

**5.5 Compaction x reset de contexto.** A Anthropic usou reset com handoff estruturado e depois disse que virou peso morto em modelos mais novos ([harness design](https://www.anthropic.com/engineering/harness-design-long-running-apps)); consenso só moderado. **Nossa posição:** não forçamos nenhum dos dois; a sessão do orquestrador segue o Claude Code e o registro em arquivo é o que garante continuidade.

**5.6 Autonomia total x humano no meio.** O experimento do compilador mostra que verificação automática boa substitui o humano no caminho ([C compiler](https://www.anthropic.com/engineering/building-c-compiler)); a OpenAI e a Microsoft põem aprovação por risco de ferramenta. **Nossa posição:** escolha consciente pelo segundo modelo, com o Marcus decidindo escopo, irreversível e técnica. Faz sentido porque nossas tarefas mexem em sistemas de cliente (dados fiscais, banco) e o verificador raramente é "quase perfeito".

**5.7 Orquestrar por LLM x por código.** A [OpenAI](https://openai.github.io/openai-agents-python/multi_agent/) diz que código é mais previsível e que dá para misturar. Nós somos majoritariamente LLM, com o script impondo a ordem do registro. A recomendação de gate em `PreToolUse` puxa um pouco para o lado do código onde o risco é maior, sem mudar o desenho.

**Ressalvas de evidência (seção 7 dos achados):** as estrelas do Orca (~136 mil) e do ruflo (~82 mil) vieram da API do GitHub e **não foram validadas**; a doc do ADK em `adk.dev` não abriu, então o ADK está citado pelo blog do Google; a página de background agents do Claude Code deu 404; o Conductor é fechado e só há a doc; os números de custo da Anthropic (15x, 3-10x, US$ 20 mil, 20x) vêm de contextos diferentes e **não são comparáveis entre si**; do guia da OpenAI só foram lidos os trechos de orquestração e guardrails, e do MAST só o resumo.

---

## 6. Fontes

Anthropic e Claude:
- https://www.anthropic.com/engineering/building-effective-agents
- https://www.anthropic.com/engineering/multi-agent-research-system
- https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
- https://www.anthropic.com/engineering/harness-design-long-running-apps
- https://www.anthropic.com/engineering/building-c-compiler
- https://www.anthropic.com/engineering/managed-agents
- https://claude.com/blog/building-multi-agent-systems-when-and-how-to-use-them
- https://code.claude.com/docs/en/sub-agents
- https://code.claude.com/docs/en/worktrees
- https://code.claude.com/docs/en/agent-teams
- https://code.claude.com/docs/en/headless
- https://code.claude.com/docs/en/hooks
- https://code.claude.com/docs/en/costs

OpenAI, Google, Microsoft e protocolos:
- https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf
- https://openai.github.io/openai-agents-python/multi_agent/
- https://openai.github.io/openai-agents-python/handoffs/
- https://openai.github.io/openai-agents-python/guardrails/
- https://openai.github.io/openai-agents-python/tracing/
- https://developers.googleblog.com/developers-guide-to-multi-agent-patterns-in-adk/
- https://a2a-protocol.org/latest/topics/a2a-and-mcp/
- https://modelcontextprotocol.io/specification/latest
- https://learn.microsoft.com/en-us/agent-framework/workflows/orchestrations/

Debate e pesquisa:
- https://cognition.ai/blog/dont-build-multi-agents
- https://www.langchain.com/blog/how-and-when-to-build-multi-agent-systems
- https://arxiv.org/abs/2503.13657 (MAST: 14 modos de falha em 3 categorias; só o resumo foi lido)

Ferramentas:
- https://github.com/langchain-ai/langgraph
- https://github.com/stablyai/orca
- https://github.com/smtg-ai/claude-squad
- https://www.conductor.build/docs
- https://github.com/BloopAI/vibe-kanban
- https://vibekanban.com/blog/shutdown
- https://github.com/kbwo/ccmanager
- https://github.com/ruvnet/ruflo
- https://github.com/imbue-ai/sculptor
