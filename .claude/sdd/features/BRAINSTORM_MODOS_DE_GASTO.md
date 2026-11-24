# BRAINSTORM: Modos de gasto na nova conversa (Econômico, Padrão, All In)

> Fase 0. Mapeia o código que a feature toca, compara abordagens para o que cada modo muda e lista as perguntas que só o Marcus responde. As 16 perguntas foram respondidas em D-002 a D-008 (24/11/2026), e a D-009 (mesmo dia) mandou o trabalho mecânico do Econômico para o Codex e as premissas conferidas em `premissas.md` da task; o que está marcado "respondida" vale sobre o texto original da pergunta.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Feature** | MODOS_DE_GASTO |
| **Date** | 2026-11-24 |
| **Author** | brainstorm (worker da task `modo-de-esforco-e-gasto-na-nova-conversa`) |
| **Status** | Respondido (D-002 a D-009, 24/11/2026); premissas 2, 4, 5 e 6 conferidas. Segue para o [DEFINE](./DEFINE_MODOS_DE_GASTO.md) (U1 e U4) e para `/slice` (U3) |

---

## Initial Idea

**Raw Input:** "quero adicionar na hora de iniciar uma nova conversa o nível de esforço e de gasto. Modo econômico, Modo padrão, modo All In. Vamos rodar um SDD para essa feature." (Marcus, 24/11/2026)

**Decisões já tomadas (brief):**
- Os três modos se chamam Econômico, Padrão e All In.
- Build de código roda no `claude-opus-5-5` (regra fixa do Marcus).
- Modelos disponíveis: `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`. Effort: `low`, `medium`, `high`, `xhigh`, `max`.

**Technical Context Observed (for Define):**

| Aspect | Observation | Implication |
|--------|-------------|-------------|
| Likely Location | `app/src/renderer/src/componentes/NovaConversa.tsx` (escolha), `app/src/main/terminais/sessoesDoApp.ts` (linha do `claude` do orquestrador), `plugin/skill/orq/scripts/registro.mjs` (arquivo da conversa), `plugin/skill/orq/references/contrato-worker.md` (escolha dos workers), `app/src/main/canal/workers.ts` (se o app impuser teto) | Três áreas: tela, motor do app, texto da skill |
| Relevant KB Domains | Nenhum da KB do projeto; documentação atual do Claude Code (`--model`, `--effort`, `/model`, `/effort`, modelo de subagente) | Conferir pelo Context7, não de memória |
| IaC Patterns | N/A | N/A |

---

## Mapa do código

Lido na branch `orq/modo-de-esforco-e-gasto-na-nova-conversa/brainstorm` (commit `e54a1b3`), em 24/11/2026.

### 1. A janela Nova conversa e o arquivo `C-xxxxxx.md`

- A janela tem só dois campos: projeto (`NovaConversa.tsx:14`, `<select>` em `:77-83`) e pedido com anexos (`:17-18`, `<textarea>` em `:101-113`). Não há nenhuma escolha de modelo, effort ou modo.
- "Abrir conversa" chama `window.orq.novaConversa(projeto, pedido, anexos)` (`NovaConversa.tsx:50`), que vira o IPC `conversa.nova` (`app/src/preload/index.ts:26`). O IPC confere `projetoId` e `anexos` e repassa (`app/src/main/ipc.ts:101-107`); o tipo está em `app/src/shared/protocolo.ts:323`.
- O motor (`app/src/main/estado.ts:778-799`) confere a pasta e a skill e, com os terminais do app, chama `app.novaConversa(projeto, pedido, anexos)` (`:784-790`); sem eles, vai pelo Orca (`envio.novaConversa`, `app/src/main/orca/envio.ts:241-255`).
- No app (`app/src/main/terminais/sessoesDoApp.ts:688-718`):
  - gera o id `C-` + 6 hex (`:694`);
  - grava o pedido com `gravarPedido` (`:695`): `.claude/orq/conversas/C-xxxxxx.md` com `# Pedido do Marcus`, o texto e, se houver anexos, a seção `## Anexos` com as cópias em `conversas/C-xxxxxx/anexos/` (`envio.ts:216-238`);
  - cria a branch/worktree da conversa (`:698`) e grava `.claude/orq/conversas/C-xxxxxx.json` com `registrarConversa` (`:699`), que **mescla** os campos que receber no JSON existente (`plugin/skill/orq/scripts/registro.mjs:452-460`). Exemplo real (`C-05dd1a.json`): `agente`, `origem`, `claudeSessionId`, `terminalApp`, `branch`, `worktree`, `branchBase`. Um campo novo (o modo) cabe aqui sem mudar o formato;
  - cria a sessão no catálogo com `papel: 'orquestrador'` e **sem** `modelo` nem `effort` (`:700-712`);
  - abre o processo com `argumentosDoClaude(..., pedidoDeAbertura(...), PADRAO)` (`:714`).
- A linha que o orquestrador recebe é fixa: "Use a skill orq. Conversa C-x. Projeto em ... Leia o pedido do Marcus em .claude/orq/conversas/C-x.md e siga a skill." (`envio.ts:184-192`). É por ela, ou pelo `.md`/`.json` da conversa, que a skill poderia saber o modo.

### 2. Como o app lança o orquestrador hoje (comando, flags, modelo e effort)

- Toda linha do `claude` sai de `argumentosDoClaude` (`sessoesDoApp.ts:434-443`): `--session-id <uuid>` ou `--resume <id>`, `--settings <ganchos>` (`:436`), os argumentos extras da preferência `argumentosDoAgente` (`:437`; vem de `app/src/main/index.ts:163`; padrão `[]` em `app/src/main/preferencias.ts:28`), depois `--model` e `--effort` da escolha (`:438-440`) e o pedido.
- Para o orquestrador a escolha é sempre `PADRAO = { modelo: null, effort: null }` (`sessoesDoApp.ts:426-428`): na abertura (`:714`), na retomada da conversa de uma task (`retomarConversa`, `:739` e `:758`) e na sessão trazida do Orca (`:794`). Já o "Retomar" genérico (`retomar`, `:722-729`) repassa `r.modelo`/`r.effort` do catálogo; para o orquestrador eles estão vazios hoje.
- Sem `--model`/`--effort`, vale a configuração do Claude Code do Marcus: `~/.claude/settings.json:843` `"model": "opus"`, `:1037` `"effortLevel": "high"` e `:1038-1044` `modelSettings` com `claude-opus-5-5` em `medium` e `claude-fable-5-2` em `high`. Na prática, **o orquestrador roda em Opus 5.5 com effort `medium`**: a transcrição da conversa `C-05dd1a` (`~/.claude/projects/...conversa-C-05dd1a/c534efe3-....jsonl`) tem 38 respostas, todas com `message.model = claude-opus-5-5` e `effort = medium`.
- O caminho do Orca (`envio.ts:247-250`) lança `orca agent launch --agent claude ... --prompt <linha>`, sem modelo nem effort.
- `--effort` não persiste no `--resume` (premissa A-M9 do `DEFINE_MODELO_POR_WORKER`); por isso as três retomadas com `PADRAO` perderiam o modo do orquestrador se ele for aplicado só na abertura.

### 3. `--modelo` / `--effort` do `worker abrir` hoje (MODELO_POR_WORKER, U1 e U2 entregues)

- Comando: `orq.mjs worker abrir ... [--modelo <4 ids>] [--effort <5 níveis>] [--motivo-modelo "<uma linha>"]` (`plugin/skill/orq/scripts/orq.mjs:46-48`); o script repassa `modelo`, `effort` e `motivoModelo` ao canal (`orq.mjs:78-80`).
- Listas fechadas em `app/src/shared/modelos.ts` (`MODELOS_DO_CLAUDE`, `NIVEIS_DE_EFFORT`, `LIMITE_DO_MOTIVO = 300`, rótulos "modelo padrão"/"effort padrão").
- Validação em `escolhaDoPedido` (`app/src/main/canal/workers.ts:117-132`): Codex com qualquer um dos três é recusado (`:107-108`, `:119`); motivo só junto de modelo ou effort (`:120`); valor fora da lista é recusado (`:121-122`). Não há nenhum teto: qualquer worker pode abrir em Fable 5.2 `max`.
- `abrir` (`workers.ts:180-242`) confere o limite de workers vivos por task (`:196-197`, `limitePorTask` vem de `deps.limiteDeWorkers()` em `sessoesDoApp.ts:571`, preferência `limiteDeWorkers`, padrão 8, entre 1 e 16, `preferencias.ts:28,37`), passa modelo e effort à linha do `claude` e grava `worker-iniciado` com `modelo`, `effort` e `motivoModelo` (`:220-230`). `ler`/`esperar`/`listar` devolvem modelo e effort (`:168-178`).
- O node do worker no Fluxo mostra "agente · modelo · effort" (`app/src/shared/fluxo.ts:78`, `:88`).

### 4. Onde a skill `orq` manda escolher modelo e effort do worker

- `plugin/skill/orq/references/contrato-worker.md:42-61` (idêntico ao instalado em `~/.claude/skills/orq/references/contrato-worker.md`, `diff -q` sem diferença). Diz "Não há tabela" (`:44`), mas dá um "critério por tipo de trabalho, como ponto de partida" (`:46-52`) que funciona como tabela do modo Padrão de hoje:
  - código de entrega / `/workflow:build`: Opus 5.5 `high`, `xhigh` em unidade de risco (`:48`);
  - julgamento (documento SDD, revisor, avaliador, leitor de premissa): Opus 5.5 `high` (`:49`);
  - levantar fatos: Sonnet 5.5 `medium`, Haiku 5.5 `low` em volume mecânico (`:50`);
  - mecânico em código com checagem: Sonnet 5.5 `medium` (`:51`);
  - Fable 5.2 só depois de duas devoluções no Opus ou na revisão final de unidade de risco (`:52`);
  - "subir o effort é a primeira alavanca antes de trocar de modelo" (`:54`).
- `SKILL.md:80` (linha do comando) e `:91` ("Todo worker do Claude abre com modelo, effort e motivo").
- Outras alavancas de gasto que a skill já fixa e que um modo poderia mexer:
  - paralelismo: "8 workers por task (preferência do app)" (`SKILL.md:93`); teto de 3 escritores ao mesmo tempo no `executar-por-unidade` (`references/estrategias/executar-por-unidade.md:33`); `planejar-grande` sem teto, "o limite é o seu critério" (`references/estrategias/planejar-grande.md:54`);
  - revisões: `avaliar-revisar` com no máximo 3 rodadas por padrão (`references/estrategias/avaliar-revisar.md:39`); `executar-por-unidade` com revisão só em unidade de risco, uma vez, e a final (`executar-por-unidade.md:57`); `direto` sem rodada de revisão (`SKILL.md:61`);
  - subagentes: o modelo do worker não controla `/workflow:build` nem subagentes com `model` no cabeçalho (`contrato-worker.md:58`).
- **Onde o modo entraria na skill:** (a) na seção "Modelo e effort do worker" do `contrato-worker.md`, trocando o "ponto de partida" único por um por modo; (b) no passo 1 do `SKILL.md` ("Entender", `:30-32`), para o orquestrador ler o modo junto do pedido; (c) nas referências das estratégias que fixam teto de paralelismo e rodadas.

### 5. Tracker de uso e cota

- Está construído: `app/src/main/uso/` (`servico.ts`, `leitor.ts`, `ligacoes.ts`, `arquivos.ts`; commits `c64ac57`, `b9aa4d7`, `f93e2c7`).
- Tipos em `app/src/shared/uso.ts`: cota por conta com janela de 5 horas e semanal (`LeituraDeCota`, `:128-139`; `CotaDaConta`, `:153`), consumo por task com quebra orquestrador / workers / subagentes e por worker (`ConsumoDaTask`, `:343-358`), por modelo e com custo em preço de API (`ConsumoNaTela`, `:302-310`; tabela em `app/src/shared/precos.ts`).
- A cota já aparece na faixa de baixo (`FaixaDeStatus`, `app/src/renderer/src/App.tsx:21`, `:49`) e o consumo no painel da task.
- O modo pode usar isso de três jeitos (pergunta 12): mostrar a cota na janela Nova conversa; sugerir o Econômico quando a cota semanal está alta; e, depois, comparar o custo de tasks por modo (o consumo por task já existe, faltaria saber o modo da task).

### 6. Onde a conversa aparece hoje (cartão e Fluxo)

- Fluxo: o node do orquestrador tem título fixo "Orquestrador" e o texto é a estratégia (`fluxo.ts:239-249`); não mostra modelo nem effort, ao contrário do node do worker (`fluxo.ts:78`).
- Quadro: `CartaoTask` (`app/src/renderer/src/telas/Quadro.tsx:11`) e `CartaoSemTask` (`:72`).
- Lista de conversas: `app/src/renderer/src/componentes/lista/LinhaDaSessao.tsx`.

### 7. Choque de nome com a fila de tasks (frente 5)

- O `DEFINE_FILA_DE_TASKS.md` (M4, M10) e o `DESIGN_FILA_DE_TASKS.md` (`:63`, `:81-82`) já usam **"modo"** para `fila`/`paralelo` (`task.json` → `fila.modo`, `task confirmar --modo`). Ainda não há código (`registro.mjs` e `orq.mjs` sem nenhuma ocorrência de `fila`).
- Os campos e opções desta feature não devem se chamar `modo`/`--modo`. Sugestão: `gasto` (`economico | padrao | all-in`) na conversa e `--gasto` se um dia virar opção de comando. Na tela o nome continua "Modo econômico" etc.
- A fila também é uma alavanca de gasto (paralelo gasta mais cota por hora que fila); ver pergunta 8.

### Onde a documentação SDD diverge do código

| # | Documento | Diz | Código / máquina hoje |
|---|---|---|---|
| 1 | `BRAINSTORM_MODELO_POR_WORKER.md:134` (YAGNI) e `DEFINE_MODELO_POR_WORKER.md:129` (Fora do escopo) | Escolher modelo ou effort do orquestrador ou da conversa pelo app fica fora | Continua fora: o orquestrador abre com `PADRAO` (`sessoesDoApp.ts:714`). **Esta feature reabre exatamente esse item** |
| 2 | `BRAINSTORM_MODELO_POR_WORKER.md:136` (YAGNI) | Effort por worker: "ninguém pediu" | Entrou depois (D-011): `--effort` existe (`workers.ts:122`, `orq.mjs:47`). O `DEFINE` registra; o brainstorm ficou com o texto antigo |
| 3 | `DEFINE_MODELO_POR_WORKER.md:142` (Restrições) | A máquina tem `CLAUDE_EFFORT=medium` no ambiente | No ambiente deste worker, aberto pelo app hoje, `CLAUDE_EFFORT=high`. Variável não documentada; o effort real do orquestrador vem do `modelSettings` (`medium` para Opus 5.5, conferido na transcrição) |
| 4 | `SLICE_MODELO_POR_WORKER_2.md:26` | `ler`/`esperar`/`listar` devolvem modelo e effort em `workers.ts:164-174` | Hoje em `workers.ts:168-178` (o `mover` entrou depois) |
| 5 | `DEFINE_TRACKER_DE_USO.md` (Status) e `DESIGN_TRACKER_DE_USO.md:15` | "Pronto para o build" | O tracker está construído e com correções (`app/src/main/uso/`, commits `c64ac57`, `b9aa4d7`, `f93e2c7`); o status dos documentos não foi atualizado |
| 6 | `contrato-worker.md:44` | "Não há tabela: escolha pelo trabalho" | `:46-52` dá modelo e effort por tipo de trabalho; é uma tabela de partida, e é dela que os perfis por modo nasceriam |
| 7 | `planejar-grande.md:54` | "Não existe teto" de workers | O app tem teto de 8 vivos por task (`workers.ts:196-197`, `preferencias.ts:28`) |

---

## Sample Data Inventory

| Type | Location | Count | Notes |
|------|----------|-------|-------|
| Conversas reais | `.claude/orq/conversas/C-*.json` e `.md` na pasta principal | várias | Mostram onde o modo seria gravado e o que a skill lê |
| Transcrições do orquestrador e dos workers | `~/.claude/projects/**/<claudeSessionId>.jsonl` | várias | `message.model` e `effort` de cada resposta provam o modelo e o effort usados |
| Consumo por task | Tracker (`ConsumoDaTask`) | tasks já rodadas | Permite medir quanto de uma task é orquestrador e quanto é worker antes de decidir a pergunta 1 |
| Related code | `NovaConversa.tsx`, `sessoesDoApp.ts`, `envio.ts`, `registro.mjs`, `workers.ts`, `modelos.ts`, `fluxo.ts`, `contrato-worker.md`, `SKILL.md` | 9 | Ver "Mapa do código" |

---

## Approaches Explored

Comum às três: o modo é escolhido na janela Nova conversa, gravado no `C-xxxxxx.json` (campo `gasto`) e citado na linha de abertura do orquestrador. O que muda é o alcance.

### Approach A: o modo muda só o orquestrador

**Description:** cada modo é um par modelo/effort do terminal do orquestrador (ex.: Econômico = Sonnet 5.5 `medium`, Padrão = Opus 5.5 `medium` como hoje, All In = Opus 5.5 `xhigh` ou Fable 5.2). O app passa `--model`/`--effort` na abertura e em todas as retomadas. Workers seguem o critério atual da skill.

**Pros:**
- Só app: tela, `novaConversa`, catálogo e as três retomadas com `PADRAO`. Nenhuma mudança na skill.
- Fácil de conferir: a transcrição do orquestrador mostra o modelo e o effort.

**Cons:**
- Os workers fazem o trabalho pesado (o orquestrador coordena e não executa, `SKILL.md:20-24`); mexer só no orquestrador provavelmente muda pouco o gasto total. A conferir com o tracker (premissa 6).
- Orquestrador barato decide pior (estratégia, conferência de diff, filtro de decisão), e o erro aparece nos workers.

---

### Approach B: o modo é um perfil para orquestrador e workers, com teto ⭐ Recommended

**Description:** cada modo define (1) modelo e effort do orquestrador; (2) um ponto de partida de modelo e effort por tipo de trabalho do worker, no mesmo formato do `contrato-worker.md:46-52`, um por modo; (3) um teto (modelo mais caro e effort máximo que o orquestrador pode pedir sem motivo especial); (4) paralelismo e rodadas de revisão. O orquestrador continua escolhendo na hora dentro do perfil, com o motivo. O build fica no Opus 5.5 em todos os modos; o que varia no build é o effort. O teto pode ser só texto da skill ou validado pelo app em `escolhaDoPedido` (pergunta 7).

**Pros:**
- Mexe em todas as alavancas de gasto que existem hoje (modelo, effort, paralelismo, revisões).
- Mantém a decisão do Marcus de "escolher na hora" (ETAPA2), só que dentro de limites.
- O Padrão pode ser exatamente o comportamento de hoje: nada muda para quem não escolher.

**Cons:**
- Toca app e skill; mais perguntas para fechar (o que cada modo libera).
- Teto só na skill depende do orquestrador obedecer; teto no app exige regra nova no canal e mensagem de recusa clara.

---

### Approach C: tabela fixa por modo e papel

**Description:** cada modo é uma tabela fechada: para cada papel (orquestrador, build, SDD, revisor, leitor, mecânico) um modelo e um effort exatos. O orquestrador não escolhe, aplica. O app pode até preencher `--modelo`/`--effort` sozinho a partir do papel.

**Pros:**
- Totalmente previsível; o Marcus sabe o que cada modo gasta.
- Fácil de validar no app.

**Cons:**
- Contraria a decisão do Marcus de não ter tabela fixa e de usar o Fable "quando necessário" (`BRAINSTORM_MODELO_POR_WORKER`, Approach B recusada).
- O papel do worker é texto livre (`--papel`); o app não sabe o tipo de trabalho sem um campo novo.
- Sem saída para o caso difícil (entrega devolvida duas vezes) dentro do Econômico.

---

## Selected Approach

| Attribute | Value |
|-----------|-------|
| **Chosen** | B, só com modelo e effort (D-002): o modo controla modelo e effort do orquestrador e dos workers; paralelismo, rodadas de revisão e fila/paralelo ficam como hoje |
| **User Confirmation** | D-002 (pergunta 1), D-003 (perguntas 2 a 6), D-004 (pergunta 7), 24/11/2026 |
| **Reasoning** | Os workers são 62% a 78% do custo (premissa 6): mexer só no orquestrador não economiza. O orquestrador continua escolhendo na hora, dentro do perfil, e pode subir um degrau com motivo (D-004) |

### Perfis (aceitos em D-003)

| Item | Econômico | Padrão (= hoje) | All In |
|---|---|---|---|
| Orquestrador | Opus 5.5 `low` | Opus 5.5 `medium` (hoje vem do `modelSettings`) | Opus 5.5 `high` |
| Build de código | Opus 5.5 `medium` | Opus 5.5 `high` (`xhigh` em risco) | Opus 5.5 `xhigh` |
| Julgamento (SDD, revisor, avaliador, leitor de premissa) | Sonnet 5.5 `high` | Opus 5.5 `high` | Fable 5.2 `high` |
| Levantar fatos | Haiku 5.5 `low` | Sonnet 5.5 `medium` (Haiku `low` em volume) | Sonnet 5.5 `high` |
| Mecânico com checagem | **Codex** (`--agente codex`, sem modelo nem effort; D-009) | Sonnet 5.5 `medium` (Codex opcional, a critério do orquestrador) | Sonnet 5.5 `high` (Codex opcional) |
| Fable 5.2 | Nunca, nem subindo degrau (D-004) | Só após duas devoluções ou revisão final de risco | Liberado para julgamento e revisão final |
| Sair do perfil (D-004) | Um degrau acima (um effort a mais, ou Sonnet→Opus), com motivo; regra da skill, o app não recusa | idem | idem |

As linhas "Escritores ao mesmo tempo", "Rodadas de revisão" e "Fila de tasks" da recomendação saíram (D-002): o modo não mexe nelas.

Por que o orquestrador fica no Opus em todos: ele confere diffs e aplica o filtro de decisão; errar ali sai mais caro que o que se economiza. A economia vem de effort e dos workers.

---

## Perguntas para o Marcus

Cada pergunta se entende sozinha. A recomendação vem marcada. Todas respondidas em 24/11/2026:

| Pergunta | Decisão | Resposta |
|---|---|---|
| 1 | D-002 | (b): orquestrador e workers, modelo e effort de todos. Paralelismo, revisões e fila/paralelo não mudam |
| 2 a 6 | D-003 | Perfis da tabela acima: 2 (a), 3 (a), 4 (a), 5 (a), 6 (a) |
| 7 | D-004 | (b): sobe só um degrau, com motivo; Fable nunca no Econômico. É regra da skill; o app não recusa (U2 sai) |
| 8 e 9 | D-002 | (c) nas duas: o modo não mexe em escritores, fila/paralelo nem rodadas |
| 10 | D-008 | (a): vale para a conversa inteira |
| 11 | D-005 | (b): seletor no painel da conversa, vale para os próximos workers; o orquestrador fica no modelo/effort em que abriu até ser retomado (e na retomada abre no modo novo). O app não digita `/model` nem `/effort` (premissa 4) |
| 12 | D-006 | (b): a janela mostra a cota de 5 horas e semanal; sem sugestão automática |
| 13 | D-007 | (a), (b) e (c): node do orquestrador no Fluxo com modelo e effort, etiqueta no cartão do Quadro, linha da conversa na lista |
| 14 | D-008 | (a): sempre Padrão |
| 15 | D-008 | (a): subagentes seguem o cabeçalho; nada de `CLAUDE_CODE_SUBAGENT_MODEL*` |
| 16 | D-008 | (b): sem modo, sem etiqueta, seguem como hoje |
| 3, opção (d) | D-009 | No Econômico, o trabalho mecânico com padrão dado e checagem vai para o Codex (`worker abrir --agente codex`, sem modelo/effort). Padrão e All In não mudam: Codex continua opcional. Origem: nenhum dos 72 workers do parecer "Avaliar o jeito atual vs o anterior" usou o Codex, e toda a carga foi para a cota do Claude |

1. **O que o modo de gasto escolhido na janela Nova conversa controla?** *(respondida: D-002, (b))*
   - (a) Só o modelo e o effort do orquestrador (o agente que coordena a conversa); os workers seguem como hoje.
   - (b) Orquestrador e workers: modelo e effort de todos. **(recomendado)**
   - (c) Como (b), e também quantos workers rodam ao mesmo tempo e quantas rodadas de revisão a task faz. **(recomendado se você quer que o Econômico economize de verdade)**
   - (d) Só os workers; o orquestrador fica sempre como hoje (Opus 5.5, effort medium).

2. **No modo Econômico, em que modelo e effort roda o orquestrador da conversa?** *(respondida: D-003, (a))* Hoje ele roda em Opus 5.5 com effort medium (vem da sua configuração do Claude Code).
   - (a) Opus 5.5 effort low. **(recomendado: continua decidindo bem, gasta menos raciocínio)**
   - (b) Sonnet 5.5 effort medium.
   - (c) Igual ao Padrão (Opus 5.5 medium): o Econômico só mexe nos workers.

3. **No modo Econômico, como ficam os workers?** *(respondida: D-003, (a); a D-009 trocou o mecânico do Sonnet 5.5 low pelo Codex, como na opção (d))* (A regra do build no Opus 5.5 vale em todos os modos.)
   - (a) Build no Opus 5.5 com effort medium; documentos SDD e revisão no Sonnet 5.5 high; levantar fatos no Haiku 5.5 low; mecânico no Sonnet 5.5 low; Fable proibido. **(recomendado)**
   - (b) Igual a (a), mas documentos SDD e revisão continuam no Opus 5.5 high (economiza só no build e no braçal).
   - (c) Tudo no Sonnet 5.5, menos o build (Opus 5.5 medium).
   - (d) Mandar o trabalho mecânico para o Codex sempre que couber, para poupar a cota do Claude.

4. **O modo Padrão é exatamente o comportamento de hoje?** *(respondida: D-003, (a))* Hoje: orquestrador em Opus 5.5 medium; workers pelo critério da skill (build Opus 5.5 high, SDD/revisão Opus 5.5 high, fatos Sonnet 5.5 medium, Fable só depois de duas devoluções); até 3 escritores ao mesmo tempo; até 3 rodadas de revisão.
   - (a) Sim, o Padrão é o de hoje. **(recomendado)**
   - (b) Sim, mas com o orquestrador em effort high.
   - (c) Não, quero ajustar (diga o quê).

5. **No modo All In, o que muda?** *(respondida: D-003, (a))*
   - (a) Orquestrador em Opus 5.5 high; build em Opus 5.5 xhigh; documentos SDD, revisão e avaliação no Fable 5.2 high; fatos no Sonnet 5.5 high. **(recomendado)**
   - (b) Orquestrador também no Fable 5.2 high.
   - (c) Tudo no maior effort (`max`) do modelo escolhido, inclusive o build.
   - (d) Igual a (a), mas o Fable só na revisão final.

6. **A regra "build no Opus 5.5" muda o effort conforme o modo?** *(respondida: D-003, (a))*
   - (a) Sim: Econômico medium, Padrão high, All In xhigh. **(recomendado)**
   - (b) Não: build sempre Opus 5.5 high, só os outros trabalhos mudam.
   - (c) No All In o build pode ir para o Fable 5.2 com motivo.

7. **O orquestrador pode sair do perfil do modo?** *(respondida: D-004, (b), sem validação no app)* Exemplo: no Econômico, uma entrega foi devolvida duas vezes e ele quer abrir o worker em Opus high.
   - (a) Pode, sempre com o motivo registrado no worker (como hoje); o modo é ponto de partida. 
   - (b) Pode subir só um degrau (um effort acima, ou Sonnet→Opus) com motivo; Fable nunca no Econômico. **(recomendado)**
   - (c) Não pode: o app recusa o `worker abrir` acima do teto do modo, com a mensagem dizendo o teto.
   - (d) Pode, mas sobe uma decisão para você antes.

8. **O modo muda quantos workers rodam ao mesmo tempo e se as tasks da conversa vão em fila ou em paralelo?** *(respondida: D-002, (c))*
   - (a) Sim: Econômico 1 escritor e tasks em fila; Padrão 3 escritores e o orquestrador decide fila ou paralelo; All In 5 escritores e prefere paralelo. **(recomendado)**
   - (b) Só o número de escritores; fila ou paralelo continua decisão do orquestrador.
   - (c) Não: paralelismo fica como hoje em todos os modos.

9. **O modo muda as rodadas de revisão?** *(respondida: D-002, (c))*
   - (a) Sim: Econômico 1 rodada e revisão só em unidade de risco; Padrão até 3; All In até 5 e revisor independente sempre na entrega final. **(recomendado)**
   - (b) Só o All In ganha revisão extra; Econômico e Padrão como hoje.
   - (c) Não muda.

10. **O modo vale para a conversa inteira ou para cada task?** *(respondida: D-008, (a))* Uma conversa pode cuidar de várias tasks.
    - (a) Para a conversa: todas as tasks dela seguem o modo escolhido ao abrir. **(recomendado)**
    - (b) Cada task herda o da conversa, e o orquestrador ou você podem mudar por task.

11. **Dá para trocar o modo no meio da conversa?** *(respondida: D-005, (b))*
    - (a) Não: o modo é fixo desde a abertura; para outro modo, nova conversa.
    - (b) Sim, por um seletor no painel da conversa; vale para os próximos workers e rodadas, e o orquestrador continua no modelo em que abriu até ser retomado. **(recomendado)**
    - (c) Sim, e o orquestrador também troca na hora (o app digita `/model` e `/effort` no terminal dele quando ele está parado).
    - (d) Sim, só pedindo ao orquestrador na conversa ("passa para econômico").

12. **O modo usa a cota (tracker de uso)?** *(respondida: D-006, (b))* A cota de 5 horas e a semanal já aparecem na faixa de baixo do app.
    - (a) Não, o modo é só escolha sua.
    - (b) A janela Nova conversa mostra a cota atual ao lado do seletor. **(recomendado)**
    - (c) Como (b), e o app sugere (sem trocar) o Econômico quando a cota semanal passa de um limite (ex.: 80%).
    - (d) Como (c), e o painel da task mostra o custo da task junto do modo, para comparar modos depois.

13. **Onde o modo aparece depois que a conversa abre?** *(respondida: D-007, (a), (b) e (c))* (pode marcar mais de uma)
    - (a) No node do orquestrador no Fluxo, com o modelo e o effort dele (como os workers já mostram). **(recomendado)**
    - (b) No cartão da task no Quadro, como etiqueta. **(recomendado)**
    - (c) Na linha da conversa na lista de conversas. **(recomendado)**
    - (d) Só no painel da task.

14. **Qual modo vem marcado ao abrir a janela Nova conversa?** *(respondida: D-008, (a))*
    - (a) Sempre Padrão. **(recomendado)**
    - (b) O último que você usou.
    - (c) Um padrão por projeto, guardado na lista de projetos.

15. **O modo também força o modelo dos subagentes?** *(respondida: D-008, (a))* Hoje o modelo do worker não controla `/workflow:build` nem os agentes do workflow que têm modelo no cabeçalho (define, brainstorm, iterate e ship em Sonnet; design em Opus).
    - (a) Não, os subagentes seguem os cabeçalhos; o modo vale para orquestrador e workers. **(recomendado nesta frente)**
    - (b) Sim, no Econômico os subagentes sem regra própria vão para o Sonnet (depende de o Claude Code permitir isso por variável de ambiente, a conferir).

16. **Conversas sem modo (abertas antes da feature, pelo Orca ou trazidas do Orca) contam como qual?** *(respondida: D-008, (b))*
    - (a) Padrão, e aparecem como "Padrão" na tela.
    - (b) Sem modo: aparecem sem etiqueta e seguem como hoje. **(recomendado: não inventa um dado que não foi escolhido)**

---

## Features Removed (YAGNI)

| Feature Suggested | Reason Removed | Can Add Later? |
|-------------------|----------------|----------------|
| Modo para conversa aberta pelo Orca | O Orca está saindo (frente 2); `envio.ts:247` não passa modelo | Yes |
| Modelo do Codex por modo | O app recusa modelo no Codex até as contas de provedor (frente 7), `workers.ts:107`. Usar o Codex no Econômico entrou pela D-009; escolher o modelo dele continua fora | Yes, na frente 7 |
| Orçamento em dinheiro ou em tokens por task (parar quando passar de X) | Ninguém pediu; o tracker mede, não limita | Yes |
| Quarto modo ou modo personalizado | Os três nomes estão decididos | Yes |
| Trocar o modo sozinho pela cota, ou sugerir o Econômico | D-006: a janela só mostra a cota; nem sugere | Yes |
| Teto do modo validado no app (U2) | D-004: subir um degrau é regra da skill; o app não recusa | Yes |
| Escritores ao mesmo tempo, rodadas de revisão e fila/paralelo por modo | D-002: o modo controla só modelo e effort | Yes |
| Forçar o modelo dos subagentes (`CLAUDE_CODE_SUBAGENT_MODEL*`) | D-008: subagentes seguem o cabeçalho | Yes |
| Trocar o modelo do orquestrador vivo (`/model`, `/effort` digitados) | D-005; `/effort` digitado grava no `settings.json` do Marcus (premissa 4) | Não pelo terminal |

---

## Quebra em unidades

> Fechada com as respostas de 24/11/2026. Unidade é fatia vertical que o Marcus testa com dado real, nunca camada; dependência é por contrato; a quebra diz o quê e o contrato, nunca o como. **U2 saiu** (D-004: o app não recusa; subir um degrau é regra da skill). U1 e U4 vão no [DEFINE](./DEFINE_MODOS_DE_GASTO.md) e no [DESIGN](./DESIGN_MODOS_DE_GASTO.md); U3 vai por `/slice`.

| # | Unidade | O que entrega e como o Marcus confere com dado real | Contrato | Depende de | Paralela com | Risco | Worker e modelo sugerido |
|---|---|---|---|---|---|---|---|
| U1 | Modo escolhido na janela, gravado e aplicado ao orquestrador | A janela Nova conversa tem o seletor Econômico / Padrão / All In, sempre aberta em Padrão (D-008), com a cota de 5 horas e semanal ao lado (D-006); o modo fica no `C-xxxxxx.json` e na linha de abertura; o orquestrador abre no modelo e effort do modo e, ao ser retomado, abre no modo atual da conversa; o modo aparece no node do orquestrador no Fluxo (com modelo e effort), no cartão do Quadro e na linha da lista (D-007). O Marcus abre uma conversa em cada modo, vê a etiqueta, abre a transcrição do orquestrador e confere `message.model` e `effort`; fecha o app, retoma e confere de novo | Entrega: campo `gasto` (`economico`, `padrao`, `all-in`) no `C-xxxxxx.json`; a frase do modo na linha de abertura (o que a skill lê); a tabela dos três perfis em `app/src/shared/gasto.ts`, com o modelo e o effort do orquestrador e o ponto de partida dos workers por tipo de trabalho; `gasto`/`modelo`/`effort` na sessão do orquestrador no catálogo. Consome: nada | nada | U3 | dado existente: conversas e sessões sem `gasto` (D-008); nome `modo` reservado pela fila (frente 5) | Claude, build; Opus 5.5 |
| U3 | Orquestrador segue o modo nos workers | A skill `orq` lê o modo (linha de abertura, aviso de troca, `gasto` do `C-xxxxxx.json`), usa o ponto de partida do modo em `contrato-worker.md`, sobe no máximo um degrau com motivo, nunca abre Fable no Econômico, cita o modo no motivo dos workers e, no Econômico, abre o trabalho mecânico com padrão dado e checagem com `--agente codex` (D-009). Paralelismo e revisões não mudam (D-002). O Marcus roda a mesma task pequena em Econômico e em All In e compara no Fluxo os modelos e efforts dos workers e, no painel, o consumo das duas | Consome de U1: a frase da linha de abertura, o campo `gasto` e a tabela de perfis; de U4: o texto do aviso de troca. Entrega: só texto da skill (e "Instalar a skill" no app) | U1 (e U4 para o aviso) | U4 | o texto da tabela na skill ficar diferente do `gasto.ts` | Claude, `/slice`; Opus 5.5 |
| U4 | Trocar o modo no meio da conversa | Seletor no cabeçalho da conversa do orquestrador grava o novo modo; o orquestrador recebe um aviso fixo quando estiver parado e passa a abrir os workers no perfil novo; ele mesmo continua no modelo/effort em que abriu até ser retomado (D-005). O app não digita `/model` nem `/effort`. O Marcus troca de Padrão para Econômico com uma task em andamento, vê o aviso no terminal e, depois de U3, os workers seguintes no perfil novo | Consome de U1: `gasto` no `C-xxxxxx.json`, a tabela e a retomada pelo modo atual. Entrega: os campos `gastoAvisado`/`gastoTrocadoEm` e o texto do aviso | U1 | U3 | aviso ao orquestrador só com ele parado (`digitarAviso`, `sessoesDoApp.ts:606`) | Claude, build; Opus 5.5 |

**Formato de cada unidade:** U1 e U4 num define/design/build só (ondas 1 e 2 do DESIGN); U3 `/slice` depois de U1 e U4 integradas.

**Premissas:** conferidas em 24/11/2026 (`.claude/orq/tasks/modo-de-esforco-e-gasto-na-nova-conversa/premissas.md`, documentação via Context7 `/websites/code_claude` e transcrições reais).

| # | Premissa | Onde conferir | Conferida em | Resultado |
|---|---|---|---|---|
| 1 | O orquestrador aceita `--model`/`--effort` pela mesma `argumentosDoClaude` dos workers, sem mudar a linha de outra forma | `sessoesDoApp.ts:434-443`, `:714` | `sessoesDoApp.ts:434-443` | Confirmada no código; falta a prova na transcrição (aceite de U1) |
| 2 | `--effort` na linha vence o `modelSettings` do `settings.json` (hoje `medium` para Opus 5.5) | Documentação do Claude Code | `premissas.md`, P2 | **Confirmada.** Ordem de resolução: `CLAUDE_CODE_EFFORT_LEVEL` > nível escolhido na sessão (`/effort`) > `--effort` > `modelSettings`/`effortLevel` > padrão do modelo. A variável não chega aos terminais do app: `ambienteLimpo` tira `CLAUDE_CODE_.*` e `CLAUDE_EFFORT` (`gerente.ts:42`) |
| 3 | Sem repassar, a retomada perde o effort do orquestrador (`--effort` não persiste) | `DEFINE_MODELO_POR_WORKER` A-M9; `sessoesDoApp.ts:739`, `:758`, `:794` | código lido | As três retomadas usam `PADRAO`; U1 repassa o perfil do modo atual |
| 4 | `/model` e `/effort` digitados no terminal trocam o modelo e o effort da sessão em curso | Documentação do Claude Code | `premissas.md`, P4 | **Confirmada, com efeito colateral:** `/effort <nível>` digitado numa sessão interativa grava o nível como padrão do modelo no `settings.json` do Marcus (v2.1.251+). Por isso a troca no meio não digita nada (D-005) |
| 5 | Existe variável de ambiente do Claude Code que fixa o modelo dos subagentes | Documentação do Claude Code | `premissas.md`, P5 | **Confirmada, sem uso:** `CLAUDE_CODE_SUBAGENT_MODEL` não vence o `model` do cabeçalho nem o parâmetro da chamada; `_FORCE` existe. D-008 manda não usar nenhuma |
| 6 | Numa task real, a maior parte do consumo é dos workers, não do orquestrador | Transcrições ligadas no `uso.json`, atribuição do `servico.ts` | `premissas.md`, P6 | **Confirmada:** workers são 62% a 78% do custo em 5 tasks recentes; o orquestrador, 22% a 38% |
| 7 | O campo `gasto` não colide com nada no `C-xxxxxx.json` nem no `task.json` da fila | `registro.mjs:452-460`; `DESIGN_FILA_DE_TASKS.md:63` | lido | Sem colisão; `modo` está reservado pela fila. `grep gasto` em `app/src` e `plugin/` só acha texto de estratégia |

---

## Suggested Requirements for /define

### Problem Statement (Draft)
O Marcus não tem como dizer, ao abrir uma conversa, quanto quer gastar nela: o orquestrador abre sempre no padrão do Claude Code (Opus 5.5 medium) e os workers seguem um único critério, então uma tarefa simples gasta como uma crítica e uma crítica não ganha o reforço que merece.

### Target Users (Draft)
| User | Pain Point |
|------|------------|
| Marcus | Controla o gasto só pedindo na conversa, e não vê em que modo cada conversa roda |
| Orquestrador (skill `orq`) | Tem um ponto de partida só para modelo e effort dos workers |

### Success Criteria (Draft)
- [ ] Uma conversa aberta em cada modo tem o orquestrador no modelo e effort do modo (conferido na transcrição), também depois de retomada.
- [ ] Numa task real, os workers abrem conforme o perfil do modo e o motivo cita o modo.
- [ ] O modo aparece no node do orquestrador no Fluxo, no cartão do Quadro e na linha da lista (D-007).
- [ ] Conversas e tasks de antes da feature continuam abrindo e aparecendo.

### Constraints Identified
- Build no Opus 5.5 em todos os modos (regra do Marcus).
- Nada de `modo`/`--modo` como nome de campo ou opção (reservado pela fila, frente 5).
- Codex continua sem modelo e effort até a frente 7.

### Out of Scope (Confirmed)
- Ver "Features Removed (YAGNI)".

---

## Session Summary

| Metric | Value |
|--------|-------|
| Questions Asked | 16, respondidas em D-002 a D-008 |
| Approaches Explored | 3 |
| Features Removed (YAGNI) | 9 |
| Validations Completed | 7 premissas (2, 4, 5 e 6 pelo leitor de premissa) |
| Duration | Uma sessão de worker |

---

## Next Step

**Ready for:** [DEFINE_MODOS_DE_GASTO](./DEFINE_MODOS_DE_GASTO.md) e [DESIGN_MODOS_DE_GASTO](./DESIGN_MODOS_DE_GASTO.md) (U1 e U4), escritos em 24/11/2026; depois do build, `/slice` para U3.
