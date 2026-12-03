# BRAINSTORM: Kanban de tasks por projeto (gerenciador local)

> Fase 0. Mapeia o que o app tem hoje para a tela nova, usa o kanban do Flow como referência, compara abordagens e lista as perguntas que só o Marcus responde. Nenhuma pergunta foi respondida ainda.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Feature** | KANBAN_DE_PROJETOS |
| **Date** | 2026-12-02 |
| **Author** | brainstorm (worker da task `tela-de-kanban-de-tasks-por-projeto`, conversa C-733188) |
| **Status** | Aprovado: o Marcus seguiu todas as recomendações (D-001, 02/12/2026); próximo: [DEFINE_KANBAN_DE_PROJETOS](./DEFINE_KANBAN_DE_PROJETOS.md) |

---

## Initial Idea

**Raw Input:** "Eu quero uma tela nova no orquestrador, beleza? Eu quero uma nova de tasks em que eu seleciono o projeto e eu vou criando umas tasks sem precisar que o orquestrador comece a gerar. Só cria as tasks, como se fosse um gerenciador de projeto, sabe? Onde a gente vai pontuando algumas coisas e entregando e fazendo as entregas. É como se fosse um kanban de projetos, parecido com o que a gente tem no Flow, só que aqui local." (Marcus, 02/12/2026)

**Critérios de aceite já registrados (`task.json` da task):**
- Há uma tela nova no app, acessível pela navegação, com seletor de projeto.
- Criar, editar e mover uma task entre colunas não abre orquestrador nem worker.
- As tasks ficam gravadas localmente por projeto e sobrevivem a reiniciar o app.
- `npm run check` em `app/` passa.

**Technical Context Observed (for Define):**

| Aspect | Observation | Implication |
|--------|-------------|-------------|
| Likely Location | `app/src/renderer/src/telas/` (tela nova), `app/src/shared/protocolo.ts` (tipo `Tela`, ponte), `app/src/preload/index.ts`, `app/src/main/ipc.ts`, `app/src/main/estado.ts` (motor), um módulo novo no main para ler e gravar o kanban | Só app; o `plugin/` e a skill `orq` não mudam, a não ser que a ponte com o orquestrador (pergunta 1) peça |
| Relevant KB Domains | Nenhum da KB do projeto; documentação atual do `@dnd-kit` (Context7 `/websites/dndkit`) se o arrastar usar biblioteca | Conferir a versão e o React 19 no design |
| IaC Patterns | N/A | N/A |

---

## Mapa do código

Lido na branch `orq/tela-de-kanban-de-tasks-por-projeto/brainstorm` (commit `cd7ee92`, v0.4.2), em 02/12/2026. Caminhos relativos à raiz do repositório.

### 1. Telas e navegação

- **Não há router.** A tela vem de `nav.tela`, um estado do contexto; o topo mostra abas. Tipo: `export type Tela = 'conversas' | 'quadro' | 'fluxo'` (`app/src/shared/protocolo.ts:488`); `Navegacao = { tela; sessao; task }` (`:490`), sem campo de projeto.
- As abas saem do array `TELAS` (`app/src/renderer/src/estado.tsx:220-224`), com título e tecla (Ctrl+1/2/3). A barra é `<nav className="abas">` (`app/src/renderer/src/App.tsx:403-410`); os atalhos, `App.tsx:382-397`.
- A tela é montada por condição: `{estado && nav.tela === 'quadro' && <Quadro />}` (`App.tsx:422-424`).
- O main também conhece a lista: `const TELAS: Tela[] = ['conversas', 'quadro', 'fluxo']` (`app/src/main/preferencias.ts:92`); sem o valor novo ali, `validarPreferencias` (`:148`) devolve `'conversas'` ao reabrir o app.
- **Registrar uma tela nova** toca cinco lugares: o tipo `Tela` (`protocolo.ts:488`), `TELAS` do renderer (`estado.tsx:220-224`, ganha a aba e o Ctrl+4 de graça), `TELAS` do main (`preferencias.ts:92`), o arquivo da tela em `telas/` com a linha em `App.tsx:422-424`, e o CSS em `app/src/renderer/src/estilo.css`. O e2e `app/e2e/janela.spec.ts:58-101` testa as abas por Ctrl+1..3 (fora do `check`).
- Não há barra lateral global; a lista lateral é só da tela Conversas (`app/src/renderer/src/telas/Conversas.tsx:16`). Diálogos (`novaConversaAberta`, `projetosAbertos`, …) são estado do contexto (`estado.tsx:30`, `:68`) montados em `App.tsx:427-431`.

### 2. Estado, ponte e IPC

- `estado.tsx` é um Context (`ProvedorDeEstado`, `:63`; hook `useOrq()`, `:204`) com o retrato `Estado` empurrado pelo main (`protocolo.ts:415-439`: `projetos`, `sessoes`, `tasks`, `conversas`, `uso`, …), a navegação e os avisos (`avisar`, `:91-97`). O renderer nunca altera o retrato: chama `window.orq.<ação>()`, o main grava e empurra outro retrato.
- O retrato é montado em `app/src/main/estado.ts:495-512` e reenviado a cada mudança (`'estado'`, `app/src/main/index.ts:933`).
- Ponte: `contextBridge.exposeInMainWorld('orq', ponte)` (`app/src/preload/index.ts:90`), todos os métodos por `ipcRenderer.invoke`; tipo `PonteOrq` (`protocolo.ts:573+`); handlers em `registrarPonte` (`app/src/main/ipc.ts:65`), cada um passa por `tratar()` (`:51-60`) e valida ids por regex (`:17-23`, `ID_DE_TASK = /^[a-z0-9][a-z0-9-]{0,63}$/`).
- Um IPC novo toca quatro lugares: `PonteOrq`, `preload/index.ts`, `ipc.ts` (com validação) e um método do motor em `main/estado.ts`.
- Preferências da tela são salvas com debounce de 400 ms (`estado.tsx:161-168`) e validadas no main (`preferencias.ts:144-157`); hoje não há campo de projeto escolhido por tela.

### 3. Lista de projetos

- A lista é do próprio app, em `%APPDATA%\orquestrador-app\orquestrador.json` (nome da pasta vem de `"name": "orquestrador-app"`, `app/package.json:2`), lida e gravada por `criarGuarda(app.getPath('userData'))` (`app/src/main/preferencias.ts:169-170`; chamada em `app/src/main/index.ts:341`). O arquivo guarda `{ v, janela, preferencias, projetos, projetosRemovidos, trazidasDoOrca, terminal, escritorio }` (`preferencias.ts:38-48`).
- Cada projeto: `ProjetoGuardado` (`app/src/main/projetos/lista.ts:17-26`) com `id`, `nome`, `caminho`, `origem` (`'orca' | 'app'`), `orcaId`, `adicionadoEm`, `skillsLiberadas`, `logo?`.
- **O id é aleatório** (`P-` + 8 hex, `lista.ts:121`) e é gerado de novo cada vez que a pasta é adicionada (`adicionarPasta`, `lista.ts:127-148`, `:139`). Remover e adicionar a mesma pasta dá outro id: um dado guardado pelo id do projeto fica órfão. O que identifica o projeto de forma estável é o caminho.
- Os projetos entram por "Adicionar pasta" (`main/estado.ts:1054-1069`), "Novo projeto" no modo escritório (`:1116-1136`) e mescla com o Orca a cada 60 s (`mesclarComOrca`, `lista.ts:85-107`; `estado.ts:301-310`).
- Na tela chegam como `ProjetoNaTela` (`protocolo.ts:26-37`, com `pastaExiste` e `git`), dentro do retrato (`estado.ts:506`). Não há IPC só para a lista.
- **Seletores de projeto que já existem**, todos `<select>` nativo sobre `estado.projetos`: o filtro do Quadro (`app/src/renderer/src/telas/Quadro.tsx:148`, `:166-176`, só projetos com task ou conversa, guardado em `useState`, não persiste) e o da Nova conversa (`app/src/renderer/src/componentes/NovaConversa.tsx:97-103`, com "Adicionar pasta" ao lado). Logo/iniciais: `componentes/LogoDoProjeto.tsx`.

### 4. Onde o app grava dados locais

- **Pasta do app** (`app.getPath('userData')`, `%APPDATA%\orquestrador-app`): `orquestrador.json` (projetos e preferências), `sessoes.json` (catálogo de terminais, `app/src/main/terminais/catalogo.ts:75-105`), `uso.json` (`app/src/main/uso/servico.ts:751-752`), `ganchos*.json` (`app/src/main/terminais/ganchos.ts:105`), `avisos-recusados.jsonl`, logs.
- Estratégia: JSON com escrita atômica (`.<pid>.tmp` + `renameSync`). O helper do `orquestrador.json` faz `mkdir -p`, temporário e rename (`gravarJson`, `preferencias.ts:94-99`), mas não é exportado. O registro do orq tem outro (`gravarJson`/`lerJson`, `plugin/skill/orq/scripts/registro.mjs:143-152`), que o app já importa por caminho relativo (`app/src/main/estado.ts:5`). Sem lock entre processos; falha de gravação vira o aviso `NAO_GRAVOU` (`estado.ts:109`).
- **Pasta do projeto** (`<projeto>/.claude/orq/`), escrita pelo `registro.mjs` (skill `orq`) e pelo app: `conversas/C-xxxxxx.md|.json` e `anexos/`, `tasks/<slug>/task.json`, `eventos.jsonl`, `registro.md`, `decisoes/D-00N.json`, `avisos/A-00N.json`, briefs; `quadro.orqboard` só do plugin do Orca. Caminhos por `pastaOrq`/`pastaTask` (`registro.mjs:120-129`).

### 5. O quadro de tasks do orquestrador hoje

- **Já existe um kanban**: a tela Quadro (`app/src/renderer/src/telas/Quadro.tsx:146-201`), global, com as tasks de todos os projetos e um `<select>` que filtra por projeto. Cartões: `CartaoTask` (`:27-99`), `CartaoRapido` (`:102-116`), `CartaoSemTask` (`:118-144`), não exportados. CSS pronto: `.quadro`, `.colunas`, `.coluna-quadro`, `.cartoes`, `.cartao-task` (`estilo.css:3195-3259+`).
- **As colunas são derivadas, não gravadas**: `COLUNAS` (`app/src/shared/andamento.ts:4-12`) = A confirmar, Esperando você, Em andamento, Na fila, Parada, Concluída; `andamentoDe()` (`:28-44`) calcula a coluna pelo estado da task, pelas decisões e pelos estados do orquestrador e dos workers. Não há como "mover" um cartão do Quadro: a coluna é consequência do que os agentes estão fazendo.
- **`task.json`** (typedef em `registro.mjs:75-101`, validação em `validarTask`, `:165-181`): `v`, `id` (slug), `titulo`, `pedido`, `criterios[]`, `estado`, `estrategia`, `sdd`, `fase`, `conversa`, `criadaEm`, `agora`, `fila { ordem, origem, trecho, modo, motivo, iniciadaEm, rapida, cancelamento }`. Exemplo real: `.claude/orq/tasks/tela-de-kanban-de-tasks-por-projeto/task.json` da pasta principal.
- `estado` só aceita `proposta | confirmada | concluida | cancelada` (`registro.mjs:172`); a situação na fila (`a-confirmar | pendente | em-andamento | …`) é derivada (`registro.mjs:36`, `:304-308`). **Não existe estado "rascunho", "backlog" nem "ideia".** O app trata qualquer estado desconhecido como `proposta`, isto é, "A confirmar" (`app/src/main/registro/projetos.ts:445`).
- `listarTasks` lê toda subpasta de `tasks/` e devolve um `{ id, erro }` quando o `task.json` não valida (`registro.mjs:237-250`). Arquivos soltos em `tasks/` são ignorados (`:242`).
- **O que dispara orquestrador e worker:** só "Nova conversa" (`ipc.ts:147-160` → `main/estado.ts:1004-1034` → `app/src/main/terminais/sessoesDoApp.ts:2195-2241`, que grava a conversa, cria branch/worktree e abre o `claude` com a linha de `pedidoDeAbertura`, `app/src/main/orca/envio.ts:186-204`). Criar uma pasta ou um `task.json` não dispara nada: o vigia `fs.watch(pastaOrq, { recursive: true })` só marca o registro como sujo (`main/estado.ts:399-421`), com revarredura a cada 10 s (`:97`). Worker em task `proposta` ou pendente é recusado (`app/src/main/canal/workers.ts:192-208`).
- **Fila da conversa** (frente 5, `DEFINE_FILA_DE_TASKS.md`): ordem em `fila.ordem`; no painel, subir/descer/cancelar/seguir por botões, sem arrastar (`app/src/renderer/src/componentes/FilaDaConversa.tsx:43-53`, `:90-98`; IPC `fila.*`, `ipc.ts:119-145`). É o único "reordenar" do app hoje.

### 6. `.claude/orq` e o git

- Neste repositório, `.claude/orq/tasks/` e `.claude/orq/conversas/` estão ignorados, "fica só nesta máquina, nunca vai para o GitHub (D-021)" (`.gitignore:4-7`); `quadro.orqboard` também (`.gitignore:64-65`). **Um arquivo novo direto em `.claude/orq/` (ex.: `kanban.json`) não está coberto** e apareceria no `git status`.
- Nenhum código do app escreve no `.gitignore` ou no `.git/info/exclude` de outros projetos (só testes criam `.gitignore` falso, ex. `app/src/main/canal/worktrees.test.ts:57`). Em outro projeto, todo `.claude/orq/` aparece como não rastreado, a menos que o dono ignore à mão.

### 7. Stack de UI e arrastar

- React ^19.3.1, TypeScript ~6.0, Vite 8, electron-vite 6, Electron 45; CSS global único (`estilo.css`, 4422 linhas, variáveis em `:root`, classes em português); ícones `lucide-react`; `react-markdown` com o componente `Markdown` (`componentes/basicos.tsx`). Sem biblioteca de componentes: modal é `<div className="veu"><div className="dialogo" role="dialog">` com Esc à mão (`NovaConversa.tsx:37-44`, `:83-91`).
- **Nenhuma biblioteca de arrastar** em `app/package.json` (dependências: `@dagrejs/dagre`, `@fontsource/*`, `@xterm/*`, `@xyflow/react`, `electron-updater`, `lucide-react`, `node-pty`, `react`, `react-dom`, `react-markdown`; `grep -i "dnd|sortable|drag"` vazio). Arraste HTML5 nativo existe só para soltar arquivos (`componentes/Anexos.tsx:41-50`, `telas/TerminalDaSessao.tsx:288-308`).
- `npm run check` = `typecheck` (`tsc` em `tsconfig.node.json` e `tsconfig.web.json`, strict com `noUnusedLocals`) + `test` (`vitest run` em `src/**/*.test.ts`, ambiente node, sem teste de componente React, e `node --test scripts/*.test.mjs`). Lógica do kanban testável fica em `shared/` ou `main/`.

---

## Referência: o kanban do Flow

Lido somente leitura em `C:\Users\Marcus\Documents\Projetos\axion-flow`, em 02/12/2026.

**Onde fica:** não é uma tela própria. É o modo "Kanban" do Workspace (`/workspace?view=kanban`, rota em `src/App.tsx:120`, `src/pages/Workspace.tsx` → `src/components/workspace/workspace/WorkspaceShell.tsx`), alternado com "Cards" (`ViewModeToggle.tsx:11-14`; preferência em localStorage, `src/hooks/useWorkspaceViewMode.ts`). A aba Projetos (`src/components/projetos/ProjetosTab.tsx`) é uma grade de cards com etapas, não um kanban.

| Aspecto | Como é no Flow | Arquivo |
|---|---|---|
| Colunas | Fixas no código, iguais ao `status`: Pendente, Em andamento, Concluído. `travado`/`cancelado`/`dispensado` ficam fora; Concluído mostra só os últimos 3 dias | `src/components/workspace/workspace/KanbanBoard.tsx:24`, `:30-36`, `:130-141`; `InboxBands.tsx:102-103` |
| Contador | No cabeçalho de cada coluna; 25 cartões por coluna com "Mostrar mais" | `KanbanBoard.tsx:356-358`, `:38`, `:370-380` |
| Cartão | "!" se prioritária, título truncado, cadeado se travada, cliente · período (ou "Tarefa interna"), chip de prazo ("venceu dd/MM", "hoje", "amanhã"), itens feitos/total, avatares dos responsáveis ou selo "Geral" | `KanbanCard.tsx:27-49`, `:80-158` |
| Detalhe | Página inteira (não drawer): cabeçalho com Concluir/Cronômetro/Editar/Reatribuir/Excluir, faixa de status e progresso, descrição, checklist, anexos, origem e-mail/WhatsApp, linha do tempo com comentários | `src/components/workspace/task-detail/ClientTaskDetail.tsx`, `TaskDetailLayout.tsx:45-67` |
| Campos | `title`, `description`, `status`, `due_date`, `is_priority` (booleano, sem níveis), responsáveis, itens de checklist (`order_index`), atividade, anexos, cronômetro. **Sem pontos/estimativa, sem etiquetas, sem posição na coluna** | `src/types/adHocTasks.ts:75-137`; `supabase/migrations/20260701140000_flow_unified_tasks_views.sql:18-132` |
| Arrastar | `@dnd-kit/core` ^6.3.1 (`useDraggable`/`useDroppable`/`DragOverlay`, `PointerSensor` de 8 px). Só troca de coluna; **não reordena** dentro dela | `package.json:44-46`; `KanbanBoard.tsx:2-13`, `:146-148`, `:283`, `:317`, `:401` |
| Ordem na coluna | Calculada: prioritárias primeiro, depois prazo crescente, sem prazo no fim; Concluído por data de conclusão | `KanbanBoard.tsx:65-87` |
| Regras ao soltar | Recorrente pede motivo; avulsa: soltar em Concluído conclui, voltar reabre, "Em andamento" é automático (derivado dos itens) e recusado | `KanbanBoard.tsx:223-243`; `StatusReasonDialog.tsx` |
| Gravação | Otimista, com rollback e toast; escrita pela API externa (axion-back) | `KanbanBoard.tsx:99-122`, `:150-157`; `src/lib/api/client.ts:13` |
| Filtros | Lentes por prazo (Hoje, Semana, Atrasadas…), busca textual, escopo Minhas/Gerais/Equipe, visões salvas; sem limite WIP nem raias | `InboxBands.tsx:258`, `:317-419`; `20260721240000_flow_saved_views.sql:12` |

**Trazer para o kanban local:** colunas fixas e poucas; contador por coluna; cartão enxuto com prioridade, prazo em chip e progresso das entregas (feitas/total); checklist de entregas no detalhe; arrastar com `@dnd-kit`; atualização otimista com volta e aviso se a gravação falhar.

**Não trazer:** responsáveis, pool "Geral", reatribuir e avatares (um usuário só); permissões IAM, RLS, tenant (`office_id`), tarefas privadas; realtime e notificações; cliente/CNPJ/fazenda/carteira/departamento; recorrência, templates e geração por cron; cronômetro com heartbeat; origem e-mail/WhatsApp; anexos com extração; visões salvas e lentes (cabe uma busca simples depois, se fizer falta); API e Supabase (o dado é um arquivo local).

**Diferença a decidir:** o Flow não grava posição na coluna (a ordem é por prioridade e prazo). Num gerenciador pessoal, "isto vem antes daquilo" costuma importar mais que o prazo; ver pergunta 5.

---

## Sample Data Inventory

| Type | Location | Count | Notes |
|------|----------|-------|-------|
| Tasks reais do orq | `.claude/orq/tasks/*/task.json` na pasta principal | 149 (142 concluídas, 4 confirmadas, 2 canceladas, 1 sem estado válido) | Mostram por que o kanban não deve se misturar com o registro (abordagem B) |
| Lista de projetos | `%APPDATA%\orquestrador-app\orquestrador.json` | os projetos cadastrados | Seletor da tela; ids `P-` aleatórios |
| Kanban do Flow | `axion-flow/src/components/workspace/workspace/Kanban*.tsx` | 3 arquivos | Referência de cartão e arrastar |

---

## Approaches Explored

Comum às três: aba nova (sugestão de nome na pergunta 9) com seletor de projeto; nada nesta tela abre terminal, conversa, orquestrador ou worker.

### Approach A: kanban próprio, separado das tasks do orq, com ponte opcional ⭐ Recommended

**Description:** o kanban tem o seu arquivo por projeto (onde fica: pergunta 3) e o seu formato (`v`, colunas, cartões com título, descrição, coluna, ordem, campos da pergunta 4, datas). O main ganha um módulo que lê, valida e grava com escrita atômica; a tela conversa com ele por IPC próprios (`kanban.ler`, `kanban.gravar` ou operações menores), sem entrar no retrato `Estado` que é reenviado a cada mudança de terminal. Opcionalmente (pergunta 1), um botão "Mandar ao orquestrador" no cartão abre a janela Nova conversa já com o projeto e o pedido montado a partir do cartão; o cartão guarda o `C-xxxxxx` da conversa e mostra o andamento da task dela.

**Pros:**
- Cumpre o critério "não abre orquestrador nem worker" por construção: o arquivo não é lido pela skill `orq`, pelo plugin nem pelo vigia que acorda avisos.
- Liberdade de modelo: colunas e campos do jeito do Marcus, sem os obrigatórios do `task.json` (`pedido`, `criterios`, `fila`) nem slug como id.
- Não muda `registro.mjs` (que existe em três cópias: `plugin/skill/orq/scripts/`, a instalada em `~/.claude/skills/orq/` e a lida pelo plugin do Orca).
- Arrastar tem significado claro: muda a coluna gravada.

**Cons:**
- Dois lugares chamados "task" no app (o kanban e o Quadro). Mitigação: no código o item do kanban se chama `cartao`/`kanban` (o nome `task` já é do registro: `ID_DE_TASK`, `TaskCartao`); na tela, o texto que o Marcus escolher.
- A ligação com o trabalho do orquestrador é fraca: só existe se o Marcus usar o botão.

---

### Approach B: o mesmo registro `.claude/orq/tasks`, com um estado novo `rascunho`

**Description:** cada cartão é uma task do orq (`tasks/<slug>/task.json`) com `estado: 'rascunho'`, que nunca dispara nada; as colunas do kanban viram um campo novo (`coluna`). "Mandar ao orquestrador" passa a task para `proposta`/`confirmada` numa conversa.

**Pros:**
- Um registro só; a task enviada ao orquestrador é a mesma que o Marcus criou, com o histórico desde o rascunho.
- O Quadro poderia mostrar os rascunhos numa coluna "Backlog".

**Cons:**
- `validarTask` recusa estado desconhecido (`registro.mjs:172`) e o app trata o desconhecido como `proposta` (`projetos.ts:445`): até todas as cópias do `registro.mjs` e do app serem atualizadas, um rascunho aparece como "A confirmar", ou como erro no `task listar` do orquestrador (`registro.mjs:237-250`).
- O orquestrador lista e lê as tasks do projeto; rascunhos entram no contexto dele e podem ser "pegos" por engano. Exige regra nova na skill.
- O `task.json` foi feito para o fluxo do orquestrador (`pedido`, `criterios`, `fila`, `agora`, `estrategia`); o kanban usaria pouco disso e precisaria de campos que o orq não usa (coluna, ordem, entregas, prazo).
- As colunas do Quadro são derivadas (`andamento.ts:28-44`); misturar uma coluna gravada pelo Marcus com colunas calculadas confunde as duas telas.
- `tasks/` está ignorado pelo git neste repo (`.gitignore:6`); fica amarrado à decisão D-021 sem escolha.

---

### Approach C: estender a tela Quadro com colunas manuais

**Description:** sem aba nova; o Quadro ganha colunas "Ideias"/"A fazer" à esquerda das seis derivadas, com cartões manuais (gravados como em A) que o Marcus arrasta. Ao mandar ao orquestrador, o cartão some das colunas manuais e a task aparece nas derivadas.

**Pros:**
- Uma visão só de "tudo o que existe" do projeto, do rascunho à entrega.
- Reaproveita o CSS e o filtro de projeto do Quadro (`Quadro.tsx:148`, `:166-176`).

**Cons:**
- Não cumpre o critério "tela nova" ao pé da letra.
- Arrastar vale só em parte das colunas (as derivadas não aceitam soltar), o que é confuso.
- O Quadro é "de todos os projetos" (`Quadro.tsx:161`); o kanban pede um projeto escolhido. Oito colunas ou mais numa tela.
- "Entregue" do kanban e "Concluída" do Quadro dizem quase a mesma coisa com fontes diferentes.

---

## Selected Approach

| Attribute | Value |
|-----------|-------|
| **Chosen** | A, com as opções recomendadas das dez perguntas: 1 (b), 2 (b), 3 (a), 4 (a)(b)(e)(f), 5 (a), 6 (a), 7 (a), 8 (a), 9 (a), 10 (a) |
| **User Confirmation** | Confirmada pelo Marcus na D-001, 02/12/2026: "Seguir com todas as recomendações" |
| **Reasoning** | É a única que garante "não abre orquestrador" sem mudar o registro, a skill nem o plugin, e deixa o Marcus montar colunas e campos de gerenciador de projeto. A ligação com o orquestrador vem por um botão explícito, que reaproveita a Nova conversa (o único gatilho que existe hoje), em vez de um estado novo que três leitores precisariam entender |

---

## Perguntas para o Marcus

Cada pergunta se entende sozinha. A recomendação vem marcada; nenhuma foi respondida.

1. **O kanban é separado das tasks do orquestrador ou é o mesmo registro?** Hoje as tasks do orquestrador ficam em `.claude/orq/tasks/` e só nascem quando você abre uma Nova conversa e o orquestrador as cria.
   - (a) Separado, sem ligação: o kanban é só seu, um gerenciador de projeto; o orquestrador nunca vê.
   - (b) Separado, com um botão "Mandar ao orquestrador" no cartão: abre a Nova conversa já com o projeto e o texto do cartão; o cartão passa a mostrar a conversa e o andamento da task. **(recomendado)**
   - (c) O mesmo registro: o cartão é uma task do orquestrador em estado "rascunho", que só começa quando você manda. Exige mudar a skill `orq`, o plugin e o app juntos.

2. **Quais são as colunas?**
   - (a) Três fixas, como no Flow: A fazer, Fazendo, Feito.
   - (b) Quatro fixas: Ideias, A fazer, Fazendo, Entregue. **(recomendado: "Ideias" guarda o que você vai pontuando sem compromisso; "Entregue" fala a sua língua)**
   - (c) Editáveis por projeto: você cria, renomeia, reordena e apaga colunas (começando pelas de (b)).

3. **Onde o kanban fica gravado?**
   - (a) Na pasta do projeto, em `.claude/orq/kanban/` (fora do git): fica junto do registro do orquestrador, no mesmo espírito do D-021 ("só nesta máquina"); neste repo entra uma linha no `.gitignore`; em outros projetos a pasta aparece como não rastreada, como já acontece com `.claude/orq/`. **(recomendado)**
   - (b) Na pasta do projeto e versionado pelo git (ex.: `.claude/kanban.json` ou `KANBAN.md`): vai para o GitHub e para outras máquinas, mas cada mexida vira mudança a commitar e pode dar conflito entre branches.
   - (c) Na pasta de dados do app (`%APPDATA%\orquestrador-app\kanban\`): não toca no projeto nem no git; fica preso a esta máquina e precisa ser ligado ao projeto pelo caminho da pasta (o id do projeto muda se você remover e adicionar a pasta de novo, `lista.ts:121`).

4. **Que campos o cartão tem?** Título e descrição entram sempre; a descrição aceita markdown. Marque os outros (pode marcar mais de um):
   - (a) Entregas: uma lista de itens que você marca como feitos; o cartão mostra "2/5". **(recomendado: é o "fazendo as entregas")**
   - (b) Prioridade: alta, média, baixa. **(recomendado)**
   - (c) Prioridade só como marca "urgente", igual ao "!" do Flow.
   - (d) Pontos de esforço (1, 2, 3, 5, 8), com a soma por coluna.
   - (e) Etiquetas livres (ex.: "bug", "tela", "cliente X"). **(recomendado)**
   - (f) Prazo (data), com o chip "venceu / hoje / amanhã" como no Flow. **(recomendado)**

5. **Quando você falou em "ir pontuando coisas", era isso?**
   - (a) Ir anotando itens (pontos de atenção, ideias) que depois viram entregas: coberto pela coluna "Ideias" e pelas entregas do cartão. **(recomendado: é a leitura que este documento assumiu)**
   - (b) Pontos de esforço, como em scrum (vira o campo (d) da pergunta 4).
   - (c) Outra coisa (diga qual).

6. **Como os cartões se ordenam dentro de uma coluna?**
   - (a) Você arrasta para cima e para baixo e a ordem fica gravada. **(recomendado)**
   - (b) Automática, como no Flow: prioridade, depois prazo; arrastar só muda de coluna.

7. **Como mover os cartões?**
   - (a) Arrastar com a biblioteca `@dnd-kit` (a mesma família do Flow, na versão nova `@dnd-kit/react`), com teclado, e também um "Mover para…" no cartão. **(recomendado)**
   - (b) Arrasto nativo do navegador, sem biblioteca nova (mais simples, sem teclado e com reordenar mais trabalhoso), mais o "Mover para…".
   - (c) Sem arrastar: só botões e "Mover para…", como a fila da conversa hoje.

8. **Se o cartão foi mandado ao orquestrador (pergunta 1 (b)), ele se move sozinho?**
   - (a) Não: o cartão só mostra a etiqueta com o andamento da task (Em andamento, Esperando você, Concluída); a coluna é sua. **(recomendado)**
   - (b) Sim: ao mandar vai para "Fazendo", e quando a task conclui vai para "Entregue".

9. **Como a aba se chama?** "Quadro" já é a tela das tasks do orquestrador e "Projetos" é o diálogo de cadastro de pastas.
   - (a) "Kanban". **(recomendado: curto e sem choque)**
   - (b) "Planejamento".
   - (c) "Backlog".
   - (d) Outro nome.

10. **O que acontece com os cartões entregues antigos?**
    - (a) Ficam na coluna para sempre; o contador mostra quantos são. **(recomendado para começar)**
    - (b) A coluna mostra só os entregues dos últimos 14 dias, com "ver todos".
    - (c) Botão "Arquivar" no cartão; arquivados somem do quadro e ficam numa lista à parte.

---

## Features Removed (YAGNI)

| Feature Suggested | Reason Removed | Can Add Later? |
|-------------------|----------------|----------------|
| Responsáveis, avatares, pool "Geral" | Um usuário só, na máquina dele | Não faz sentido local |
| Comentários e linha do tempo no cartão | A descrição em markdown e as entregas cobrem o uso pessoal | Yes |
| Anexos no cartão | Ninguém pediu; o caminho do arquivo pode ir na descrição | Yes |
| Recorrência e templates | Específico do Flow (checklists de clientes) | Yes |
| Lentes por prazo, visões salvas, filtros avançados | Um projeto por vez cabe na tela; busca simples só se fizer falta | Yes |
| Kanban de todos os projetos ao mesmo tempo | O pedido é "seleciono o projeto" | Yes |
| Sincronizar com o Flow ou com o GitHub Issues | O pedido é "aqui local" | Yes |
| Limite WIP por coluna | Nem o Flow tem | Yes |
| Criar cartões pela conversa com o orquestrador | Inverte o pedido ("sem precisar que o orquestrador comece") | Yes, depois da ponte |

---

## Quebra em unidades

> Sugestão para o build, a fechar com as respostas. Unidade é fatia vertical que o Marcus testa com dado real; dependência é por contrato; a quebra diz o quê e o contrato, não o como. Escrita assumindo as recomendações (A, perguntas 2 (b), 3 (a), 4 (a)(b)(e)(f), 6 (a), 7 (a), 8 (a)).

| # | Unidade | O que entrega e como o Marcus confere | Contrato | Depende de | Paralela com | Risco |
|---|---|---|---|---|---|---|
| U1 | Aba Kanban com seletor e cartões básicos | Aba nova (Ctrl+4) com o seletor de todos os projetos cadastrados, lembrando o último escolhido; colunas fixas com contador; criar, editar (título, descrição em markdown) e excluir cartão, e mover pelo "Mover para…". Gravado na pasta do projeto, linha no `.gitignore` deste repo. O Marcus cria três cartões em dois projetos, move um, fecha e reabre o app e encontra tudo; confere que nenhum terminal abriu e que o `git status` do repo continua limpo | Entrega: formato do arquivo (`v: 1`, colunas, cartões com `id`, `titulo`, `descricao`, `coluna`, `ordem`, `criadoEm`, `movidoEm`), módulo do main que lê/valida/grava atômico, IPC do kanban, valor novo em `Tela` (protocolo, renderer e main) e campo do projeto escolhido nas preferências. Testes vitest do formato e das operações | nada | nada | arquivo inválido ou gravação falha (aviso, sem perder o que está na tela); `janela.spec.ts` com a aba nova |
| U2 | Arrastar entre colunas e reordenar | Arrastar com mouse e teclado muda a coluna e a ordem, com atualização otimista e volta se a gravação falhar. O Marcus arrasta cartões entre e dentro das colunas, reinicia e confere a ordem | Consome de U1: operação de mover (coluna + posição) no IPC. Entrega: dependência nova no `app/package.json` | U1 | U3 | compatibilidade da biblioteca com React 19 e Electron 45 (premissa 1) |
| U3 | Campos do gerenciador | Entregas (checklist com feitas/total no cartão), prioridade, etiquetas e prazo com chip; detalhe do cartão em diálogo. O Marcus monta um cartão com cinco entregas, marca duas e vê "2/5"; põe prazo de ontem e vê "venceu" | Consome de U1: o formato, que ganha campos opcionais sem mudar `v` (cartões de U1 continuam válidos) | U1 | U2 | nenhum relevante |
| U4 | Mandar ao orquestrador (só se pergunta 1 = (b)) | Botão no cartão abre a Nova conversa com o projeto e o pedido montados do cartão (título, descrição, entregas); depois de aberta, o cartão mostra a conversa e o andamento da task dela, sem se mover sozinho (pergunta 8 (a)). O Marcus manda um cartão, vê a conversa abrir só depois de confirmar na janela, e acompanha a etiqueta mudar | Consome de U1: `id` do cartão. Entrega: campo `conversa` no cartão; a Nova conversa passa a aceitar projeto e pedido iniciais (hoje são estado local, `NovaConversa.tsx:15-18`) e devolver o `C-xxxxxx` aberto | U1 (U3 para levar as entregas) | — | é a única unidade que abre orquestrador, e só por clique explícito no botão da janela; ligar a conversa à task depende de `TaskCartao.conversa` |

**Formato sugerido:** U1 a U3 num define/design/build só (a tela nova é uma feature); U4 pode ir por `/slice` depois, se a pergunta 1 for (b).

**Premissas a conferir no design:**

| # | Premissa | Onde conferir |
|---|---|---|
| 1 | A biblioteca de arrastar escolhida funciona com React 19 e no Electron 45; para `@dnd-kit`, a versão nova (`@dnd-kit/react` + `@dnd-kit/helpers`, com `useSortable` e grupos por coluna) substitui `@dnd-kit/core`/`sortable` usados no Flow | Context7 `/websites/dndkit` (guias "Multiple sortable lists" e "Migration"); `npm view` da versão |
| 2 | Gravar em `.claude/orq/kanban/` acorda o vigia do registro (`main/estado.ts:399-421`) e faz um `recalcular` a mais por gravação, sem efeito visível | Medir no build; se pesar, o vigia ignora a subpasta `kanban` |
| 3 | A Nova conversa pode ser aberta com projeto e pedido preenchidos sem mudar o que ela grava | `NovaConversa.tsx`, `estado.tsx:68` |

---

## Suggested Requirements for /define

### Problem Statement (Draft)
O Marcus não tem onde anotar e acompanhar o trabalho de um projeto sem acionar o orquestrador: toda task do app nasce de uma conversa e gasta agente. Falta um gerenciador local, por projeto, para ir anotando, organizando e marcando entregas, e só depois, se quiser, mandar ao orquestrador.

### Target Users (Draft)
| User | Pain Point |
|------|------------|
| Marcus | Planeja fora do app (ou no Flow, que é do escritório e multiusuário) e perde a ligação com o projeto local |

### Success Criteria (Draft)
- [ ] A aba nova lista os projetos cadastrados e mostra o kanban do projeto escolhido.
- [ ] Criar, editar, mover e excluir cartões não abre terminal, conversa, orquestrador nem worker.
- [ ] Os cartões sobrevivem a reiniciar o app e ficam separados por projeto.
- [ ] O `git status` do projeto não muda por usar o kanban (se a pergunta 3 for (a) ou (c)).
- [ ] `npm run check` em `app/` passa.

### Constraints Identified
- Nada nesta tela chama `novaConversa` sem clique explícito na janela Nova conversa.
- No código, o item do kanban não se chama `task` (nome do registro do orq).
- O dado do kanban não entra no retrato `Estado` reenviado a cada mudança.

### Out of Scope (Confirmed)
- Ver "Features Removed (YAGNI)".

---

## Session Summary

| Metric | Value |
|--------|-------|
| Questions Asked | 10, nenhuma respondida |
| Approaches Explored | 3 |
| Features Removed (YAGNI) | 9 |
| Validations Completed | Achados que sustentam a recomendação conferidos no código (`protocolo.ts:488`, `estado.tsx:220-224`, `preferencias.ts:92-99`, `registro.mjs:165-181` e `:237-250`, `projetos.ts:445`, `andamento.ts:4-44`, `.gitignore:4-7`, `Quadro.tsx:146-201`, `lista.ts:121-148`, `estado.ts:399-421`, `app/package.json`; Flow `KanbanBoard.tsx:22-87`, `package.json:44-46`) e documentação do `@dnd-kit` pelo Context7 |
| Duration | Uma sessão de worker |

---

## Next Step

**Ready for:** as respostas do Marcus às perguntas 1 a 10; depois, `DEFINE_KANBAN_DE_PROJETOS.md`.
