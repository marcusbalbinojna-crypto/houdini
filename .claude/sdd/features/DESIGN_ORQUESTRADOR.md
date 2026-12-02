# DESIGN: Orquestrador

> Desenho técnico do plugin do Orca que mostra tasks por fase do SDD, o que cada agente faz e o que espera decisão do Marcus.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR |
| **Data** | 23/11/2026 |
| **Autor** | Claude, em sessão com o Marcus |
| **DEFINE** | [DEFINE_ORQUESTRADOR.md](./DEFINE_ORQUESTRADOR.md) |
| **Repositório / Camada** | `orquestrador` / plugin do Orca em TypeScript (worker Node + aba de quadro) + skill de orquestração |
| **Status** | Pronto para o Build |
| **Orca de referência** | 1.4.271 (API de plugin 1.10) |

Nenhum ponto a esclarecer veio do DEFINE, e nenhum foi criado aqui.

---

## Visão geral

```text
┌────────────────────────────────── ORCA ──────────────────────────────────┐
│                                                                           │
│  ABA "QUADRO" (editor de .orqboard)        WORKER DO PLUGIN (Node)        │
│  ┌───────────────┬───────────────────┐     ┌───────────────────────────┐  │
│  │ Agentes agora │ Brainstorm│Define │     │ agentes   estado + última │  │
│  │ (todos os     │ Design │Build│Ship│◄───►│           ferramenta      │  │
│  │  projetos)    │ cartões + resposta│ pede│ tarefas   lê as pastas    │  │
│  └───────────────┴───────────────────┘  e  │ decisoes  vigia e responde│  │
│          barra de status: "2 esperando" recebe orquestrador inicia,    │  │
│                                            │           retoma, avisa   │  │
│                                            │ permissoes trecho da tela │  │
│                                            └──────┬──────────┬─────────┘  │
│        eventos do Orca (estado dos agentes, ──────┘          │            │
│        fim de cada ferramenta)                               │ digita 1   │
│                                                              │ linha      │
│  SESSÃO DO ORQUESTRADOR (Claude Code + skill "orq") ◄────────┘            │
│      │  pergunta/resposta e workers pela orquestração nativa do Orca      │
│      ▼                                                                    │
│  WORKERS (Claude Code, Codex, Antigravity) em worktrees do Orca           │
└───────────────────────────────────────────────────────────────────────────┘
          │ escreve com o script orq.mjs            ▲ lê e vigia
          ▼                                         │
   PROJETO/.claude/orq/
     quadro.orqboard
     tasks/<task>/ task.json · eventos.jsonl · registro.md · decisoes/D-001.json
```

O estado mora no projeto. O worker do plugin é o único que fala com o Orca; a aba só desenha e pede. O orquestrador e o plugin nunca conversam por memória: trocam arquivos, e o plugin avisa o orquestrador digitando uma linha na sessão dele.

---

## O que os testes do design provaram (23/11/2026)

Plugin de teste carregado com aprovação do Marcus e removido ao final. Uma sessão nova do Claude Code foi aberta e fechada no projeto `orquestrador`.

| Teste | Resultado |
|---|---|
| Plugin inicia um agente num workspace (`agent.launch`) | Passou: a sessão abriu em segundo plano |
| Pedido inicial passado no `agent.launch` | **Não chegou**: a sessão abriu vazia e continuou vazia por mais de 1 minuto |
| Plugin digita uma mensagem na sessão (`terminal.sendText`) | Passou: o agente respondeu em 3 s, tanto na sessão recém-aberta quanto numa sessão parada |
| Estado do agente no Orca | Passou: "trabalhando" logo após a mensagem, "parado" ao terminar, com id de sessão |
| Plugin lê a tela do agente (`terminal.read`) | Passou: texto limpo, pedido e resposta legíveis |
| Plugin retoma a sessão pelo id (`agent.resume`) | Passou: reabriu com a conversa anterior |
| Plugin fecha o terminal que abriu | Passou |
| Tempo para montar a lista de 16 agentes | Menos de 300 ms, já contando o comando de teste |
| Fase deduzida dos documentos SDD | Conferido no outro-projeto: `BRAINSTORM_X`, `DEFINE_X`, `DESIGN_X` em `features/`, `BUILD_REPORT_X` em `reports/`, pasta `X` em `archive/` |

Dois fatos que mudam o desenho:
- O pedido inicial precisa ser enviado depois que a sessão abre, por `terminal.sendText`, e não pelo parâmetro do `agent.launch`.
- A sessão aberta herdou o modo de permissão padrão do Marcus, que é "bypass permissions". Com esse padrão, sessões do Claude Code quase nunca param pedindo permissão.

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Manifesto | Declara worker, aba, comandos, item da barra de status, capacidades | `plugin/orca-plugin.json` |
| Worker | Liga tudo; único ponto que chama o Orca | `plugin/src/worker.ts` |
| Agentes | Lista de sessões de todos os projetos, estado e última ferramenta | `plugin/src/agentes.ts` |
| Tarefas | Lê as pastas de task dos projetos e deduz a fase | `plugin/src/tarefas.ts` |
| Decisões | Vigia decisões pendentes, grava a resposta e avisa o orquestrador | `plugin/src/decisoes.ts` |
| Orquestrador | Inicia, retoma e avisa a sessão do orquestrador | `plugin/src/orquestrador.ts` |
| Permissões | Detecta sessão travada, lê o trecho da tela, leva ao terminal; permitir e negar para workers | `plugin/src/permissoes.ts`, `plugin/src/orca-cli.ts` |
| Contrato aba ↔ worker | Tipos dos pedidos e avisos | `plugin/src/protocol.ts` |
| Aba Quadro | Desenha a lista de agentes, o quadro por fase e os cartões | `plugin/editor/*.ts` |
| Registro | Formato e leitura/escrita da pasta de uma task, sem dependências | `plugin/skill/orq/scripts/registro.mjs` |
| Script `orq` | Comando que o orquestrador usa para gravar task, evento, decisão e estratégia | `plugin/skill/orq/scripts/orq.mjs` |
| Skill `orq` | Prompt de orquestração: filtro de decisão, contrato do worker, cardápio | `plugin/skill/orq/SKILL.md` e `references/` |
| Base de conhecimento | O que os testes ensinaram sobre plugins do Orca | `.claude/kb/orca-plugin/` |

### Arquivos em cada projeto

```text
<projeto>/.claude/orq/
  quadro.orqboard                 identifica o projeto; é o arquivo que a aba abre
  tasks/<task>/
    task.json                     título, pedido, estado, estratégia, feature SDD, sessão do orquestrador
    eventos.jsonl                 linha do tempo, uma linha por evento, só acrescenta
    registro.md                   resumo escrito pelo orquestrador: pedido, entregas, pendências
    decisoes/D-001.json           uma decisão pendente ou respondida por arquivo
```

Quem escreve o quê: o orquestrador cria e atualiza `task.json` e cria decisões, sempre pelo script `orq`; edita `registro.md` direto. O plugin acrescenta eventos e grava a resposta dentro do arquivo da decisão. Ninguém mais escreve.

---

## Decisões

### Decisão 1: Plugin único em `plugin/`, com execução `trusted-worker`

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** o repositório também guarda `.claude/` e `.agents/`, com centenas de arquivos, e um plugin do Orca aceita no máximo 2.000 arquivos e 50 MiB.

**Escolha:** o plugin vive na subpasta `plugin/`, com `orca-plugin.json` na raiz dela. Um único plugin contém worker, aba, comandos, item de barra de status e a skill.

**Motivo:** mantém o plugin pequeno e separado da documentação; um plugin só significa uma aprovação só.

**Alternativas rejeitadas:**
1. Manifesto na raiz do repositório: o limite de arquivos passaria a depender do tamanho de `.claude/`.
2. Dois plugins (painel e worker): duas aprovações e nenhuma vantagem.

**Consequências:** carregar em desenvolvimento com `orca plugin dev load ./plugin`.

---

### Decisão 2: O quadro é o editor de um arquivo `.orqboard`, e não edita esse arquivo

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** só um editor próprio abre em aba cheia; painéis ficam na barra lateral. E o que um editor altera no documento só vale depois de salvar.

**Escolha:** `quadro.orqboard` guarda apenas a identidade do projeto (`projectId`, nome, caminho). A aba lê o arquivo para saber qual projeto mostrar e busca todo o resto no worker. A aba nunca chama `document.applyEdit`.

**Motivo:** elimina conflito de edição e estado "não salvo"; toda ação do Marcus vai para o worker, que grava e despacha.

**Alternativas rejeitadas:**
1. Guardar as tasks dentro do `.orqboard` e editar pela aba: exigiria salvar a cada clique e criaria conflito com o que o orquestrador escreve.
2. Painel lateral: não comporta cinco colunas.

**Consequências:** a aba depende do worker estar vivo; se o worker não responder, mostra um aviso e o conteúdo do arquivo.

---

### Decisão 3: Estado da task em pasta no projeto, com linha do tempo só de acréscimo

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** dois escritores (orquestrador e plugin) e a exigência de o registro ficar no projeto.

**Escolha:** uma pasta por task com quatro peças de dono único: `task.json` e `decisoes/` criados pelo orquestrador, `eventos.jsonl` acrescido por ambos (uma linha por evento), `registro.md` escrito só pelo orquestrador, resposta de decisão gravada só pelo plugin.

**Motivo:** acréscimo de linha curta não corrompe com dois escritores; um arquivo por decisão evita disputa; o `registro.md` continua legível por gente e por agente.

**Alternativas rejeitadas:**
1. Um único arquivo Markdown por task: plugin e orquestrador editariam o mesmo texto.
2. Armazenamento próprio do plugin: tira o registro do projeto.

**Consequências:** a linha do tempo guarda marcos (task confirmada, estratégia, worker iniciado, entrega, pergunta respondida, decisão, permissão, fase), não cada ferramenta usada. A última ferramenta de cada agente fica na memória do worker e no armazenamento próprio do plugin, fora do registro da task.

---

### Decisão 4: Decisão do Marcus viaja por arquivo, e o aviso ao orquestrador é uma linha digitada na sessão dele

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** a premissa A-001 do DEFINE previa responder pelo CLI de orquestração (`gate-resolve`, `reply`). Esse caminho depende de chamar o CLI de dentro do worker, que não é documentado para plugins, e de o plugin se identificar como um terminal, o que não foi testado.

**Escolha:** o orquestrador cria `decisoes/D-00N.json` com o script `orq` e encerra o turno. O worker vigia essas pastas e mostra o cartão. Quando o Marcus responde, o worker grava a resposta no mesmo arquivo, acrescenta o evento e digita uma linha na sessão do orquestrador: `Decisão D-00N da task <task> respondida pelo Marcus. Leia .claude/orq/tasks/<task>/decisoes/D-00N.json e continue.`

**Motivo:** usa só a API documentada de plugin e o acesso a arquivos, ambos testados; a decisão e a resposta ficam no projeto, que é o registro pedido; a mensagem é de uma linha, sem risco de texto longo quebrar no terminal.

**Alternativas rejeitadas:**
1. Decisões nativas do Orca (`gate-create`, `gate-resolve`) lidas e resolvidas pelo CLI: caminho frágil e não testado para a escrita.
2. Digitar a resposta inteira no terminal: respostas longas ou com várias linhas ficam sujeitas a erro, e a resposta não ficaria em arquivo.

**Consequências:**
- Se a sessão do orquestrador estiver fechada, o worker a retoma pelo id e então avisa.
- Mensagem digitada enquanto o orquestrador está no meio de um turno não foi testada; o esperado é entrar na fila do Claude Code. O aviso é idempotente: aponta para um arquivo, então repetir não causa dano.
- O plugin só digita em terminais de sessões de orquestrador que ele próprio iniciou ou retomou.

---

### Decisão 5: Orquestrador e workers conversam pela orquestração nativa do Orca

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** o Orca já inicia workers, entrega perguntas (`ask`) e respostas (`reply`) e acorda o coordenador.

**Escolha:** a skill `orq` manda o orquestrador usar a skill de orquestração do Orca para iniciar workers e responder perguntas. O plugin não intermedeia essa conversa; ele só fica sabendo pelos eventos que o orquestrador grava com o script `orq`.

**Motivo:** workers aparecem no Orca e no quadro, podem perguntar, e respeitam a regra do Marcus de worker em worktree do Orca.

**Alternativas rejeitadas:**
1. Runner próprio sem interação (modelo do alethe): workers invisíveis e sem pergunta.
2. Plugin lendo a caixa de mensagens pelo CLI para registrar as respostas: dependeria do caminho frágil sem necessidade.

**Consequências:** o registro das respostas automáticas depende de o orquestrador cumprir o prompt. O critério SC4 é verificado por teste de aceite, não por trava técnica.

---

### Decisão 6: O orquestrador grava pelo script `orq`, nunca JSON à mão

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** se o agente escrever JSON livre, um campo errado quebra o quadro.

**Escolha:** a skill traz `scripts/orq.mjs`, em Node puro e sem dependências, com os subcomandos `task propor`, `task confirmar`, `estrategia`, `evento`, `decisao`, `fase`. Ele e o worker usam o mesmo módulo `registro.mjs`.

**Motivo:** formato validado num lugar só; funciona igual para qualquer agente que rode comandos.

**Alternativas rejeitadas:**
1. Instruir o formato no prompt: sujeito a erro e a deriva.
2. Servidor MCP: mais peças para instalar e aprovar.

**Consequências:** exige Node na máquina, que o Marcus já tem.

---

### Decisão 7: O prompt de orquestração é a skill `orq`, com uma referência por estratégia

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** o DEFINE pede que o orquestrador sempre rode com o prompt de orquestração e um cardápio de sete estratégias.

**Escolha:** a skill fica em `plugin/skill/orq/`. Um comando do plugin a copia para `~/.claude/skills/orq`. O `SKILL.md` traz o fluxo, o filtro de decisão e a tabela "quando escolher cada estratégia"; cada estratégia tem seu arquivo em `references/estrategias/`, lido só quando escolhida. O plugin abre a sessão e, quando ela está pronta, digita: `Use a skill orq. Projeto <nome>. <pedido do Marcus ou "retomar a task <task>">.`

**Motivo:** skill é o mecanismo do Claude Code para instruções reutilizáveis; carregar só a estratégia escolhida economiza contexto; o teste mostrou que o pedido precisa ser digitado depois de a sessão abrir.

**Alternativas rejeitadas:**
1. Prompt inteiro digitado no terminal: longo, frágil e repetido a cada sessão.
2. Skill copiada para cada projeto: sete projetos, sete cópias para manter.
3. Instalar o alethe: liga sozinho em todo projeto e conflita com a regra `frota-ia`.

**Consequências:** "sessão pronta" é detectada quando o agente aparece na lista do Orca com estado parado; só então o plugin digita. Atualizar a skill exige rodar de novo o comando de instalação.

---

### Decisão 12: Colunas por andamento; a fase do SDD é uma etiqueta

| Atributo | Valor |
|---|---|
| **Status** | Aceita (substitui o uso da fase como coluna) |
| **Data** | 23/11/2026 |

**Contexto:** na primeira task real, no outro-projeto, o cartão caiu na coluna "Brainstorm" só porque o único documento SDD da feature era o brainstorm, embora a task fosse de construção. O Marcus pediu a separação: nem toda task é um brainstorm.

**Escolha:** cinco colunas, calculadas pelo plugin a partir do que já existe: **A confirmar** (task proposta, ou conversa que ainda não propôs task), **Esperando você** (decisão sem resposta, aviso pendente, ou sessão do orquestrador ou de um worker travada ou esperando), **Em andamento** (orquestrador ou worker trabalhando), **Parada** (confirmada, sem ninguém trabalhando) e **Concluída**. A fase do SDD aparece como etiqueta no cartão.

**Motivo:** o andamento vale para qualquer task, com ou sem SDD, e responde à pergunta que o quadro existe para responder: o que precisa de mim agora.

**Alternativas rejeitadas:**
1. Fases do SDD sem a coluna Brainstorm: continua sem servir para task que não usa SDD.
2. Duas visões com botão de troca: mais uma escolha na tela, sem pedido.

**Consequências:** a coluna muda sozinha conforme os agentes trabalham; não há estado de coluna gravado. "Parada" passa a mostrar a task que ninguém está tocando.

---

### Decisão 8: A fase vem dos documentos SDD, e o orquestrador pode fixá-la

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** premissa A-004. No outro-projeto os nomes seguem o padrão, mas a feature-exemplo tem só o brainstorm e já está em construção.

**Escolha:** se `task.json` tem `sdd.feature`, a fase é a mais avançada com documento: `archive/<F>` → Ship; `reports/BUILD_REPORT_<F>.md` → Build; `features/DESIGN_<F>.md` → Design; `DEFINE_<F>.md` → Define; `BRAINSTORM_<F>.md` → Brainstorm. O campo `fase` em `task.json`, gravado por `orq fase`, tem prioridade.

**Motivo:** sem estado duplicado na maioria dos casos, com saída para os casos reais que fogem do padrão.

**Alternativas rejeitadas:**
1. Só campo manual: desatualiza.
2. Só dedução: erra em casos como a feature-exemplo.

**Consequências:** a fase é mostrada como etiqueta no cartão (Decisão 12). Task sem feature SDD e sem `fase` não tem etiqueta.

---

### Decisão 9: Lista de agentes por retrato + eventos, com item na barra de status

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** critérios SC1, SC2 e SC8; um worker ocioso é encerrado pelo Orca e perderia eventos.

**Escolha:** ao iniciar, o worker monta o retrato com `workspace.list` e `agents.list` por workspace ativo. Depois atualiza por `agent.status.changed` e pelo hook `agent.tool.after`, e empurra as mudanças para as abas abertas. Um item na barra de status mostra quantos cartões esperam pelo Marcus; clicar abre o quadro do projeto em foco.

**Motivo:** o retrato custa menos de 300 ms para 16 agentes; o Orca mantém vivo o worker de um plugin que tem item de barra de status; o contador vale para todos os projetos sem abrir quadro nenhum.

**Alternativas rejeitadas:**
1. Consultar a lista em intervalo fixo: desperdício, e o Orca desaconselha.
2. Hook no início de cada ferramenta: o Orca espera o plugin a cada chamada.

**Consequências:** a última ferramenta só existe para sessões observadas desde que o plugin foi ligado, e só para agentes que o Orca informa (Claude Code confirmado).

---

### Decisão 10: Permissão em dois níveis, com o segundo condicionado a um teste

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** objetivo M7 e premissa A-002, ainda não testada. O modo padrão do Marcus no Claude Code é "bypass permissions".

**Escolha:**
- **Nível 1, para toda sessão travada:** o cartão mostra as últimas linhas da tela do agente (`terminal.read`) e o botão "Ir para o terminal" (`terminal.focus`).
- **Nível 2, para workers da orquestração:** botões Permitir e Negar, que chamam `orca orchestration approve` e `deny` pelo CLI. Só entra se o primeiro passo do build provar que o worker do plugin consegue ler o identificador do pedido e se identificar ao CLI.

**Motivo:** o nível 1 usa só API documentada e resolve "ver o pedido sem caçar o terminal"; o nível 2 é o único caminho que o Orca oferece para decidir sem abrir o terminal, e o DEFINE já prevê cair para o nível 1 se ele falhar.

**Alternativas rejeitadas:**
1. Digitar a opção no terminal do agente: cada agente e cada pedido têm opções diferentes.
2. Negar pelo hook `agent.tool.before`: faz o Orca esperar o plugin a cada ferramenta, e não permite, só nega.

**Consequências:** se o teste do nível 2 falhar, M7 é entregue só com o nível 1, e o DEFINE é atualizado pelo `/iterate`. O registro grava quem decidiu cada pedido em qualquer nível.

---

### Decisão 11: Uma conversa do orquestrador pode cuidar de mais de uma task

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** o Marcus descreveu "cada conversa é uma task ou pode ser mais de uma".

**Escolha:** `task.json` guarda o id da sessão do orquestrador que a criou. O quadro oferece "Nova conversa" (abre sessão nova) e "Retomar" no cartão (retoma a sessão daquela task). Várias tasks podem apontar para a mesma sessão.

**Motivo:** segue o modo de trabalho descrito, sem impor uma sessão por task.

**Alternativas rejeitadas:**
1. Um orquestrador fixo por projeto: a conversa cresceria sem limite.
2. Uma sessão por task, obrigatória: contraria o pedido.

**Consequências:** o aviso de decisão cita sempre o nome da task, porque a sessão pode ter várias.

---

## Manifesto de arquivos

Ordem de dependência. Não há banco, migration nem deploy.

| # | Arquivo | Ação | Função | Agente | Depende de |
|---|---|---|---|---|---|
| 0 | (teste, sem arquivo) | Rodar | Provar ou descartar o nível 2 da Decisão 10 numa orquestração descartável | (geral) | - |
| 1 | `plugin/orca-plugin.json` | Criar | Manifesto: worker, editor `.orqboard`, 2 comandos, item de status, hook, capacidades | (geral) | - |
| 2 | `plugin/tsconfig.json`, `plugin/.gitignore` | Criar | Gerados por `orca plugin create` e `orca plugin types` | (geral) | 1 |
| 3 | `plugin/skill/orq/scripts/registro.mjs` | Criar | Formato, validação, leitura e escrita da pasta de task | (geral) | - |
| 4 | `plugin/skill/orq/scripts/registro.test.mjs` | Criar | Testes do formato e da dedução de fase | (geral) | 3 |
| 5 | `plugin/skill/orq/scripts/orq.mjs` | Criar | Comando usado pelo orquestrador | (geral) | 3 |
| 6 | `plugin/src/protocol.ts` | Criar | Tipos dos pedidos e avisos entre aba e worker | (geral) | 3 |
| 7 | `plugin/src/agentes.ts` | Criar | Retrato, eventos de estado, última ferramenta | (geral) | 6 |
| 8 | `plugin/src/tarefas.ts` | Criar | Varre projetos, lê tasks, deduz fase | (geral) | 3, 6 |
| 9 | `plugin/src/orquestrador.ts` | Criar | Iniciar, retomar, esperar pronto, digitar aviso | (geral) | 7 |
| 10 | `plugin/src/decisoes.ts` | Criar | Vigiar, responder, acrescentar evento, avisar | (geral) | 3, 9 |
| 11 | `plugin/src/orca-cli.ts` | Criar | Chamar o CLI com caminho completo e `AppData` | (geral) | - |
| 12 | `plugin/src/permissoes.ts` | Criar | Nível 1; nível 2 se o passo 0 passar | (geral) | 7, 11 |
| 13 | `plugin/src/worker.ts` | Criar | `activate`: registra handlers, eventos, hook, comandos, barra de status | (geral) | 7 a 12 |
| 14 | `plugin/src/worker.test.ts` | Criar | Testes do worker com o kit `orca/testing` | (geral) | 13 |
| 15 | `plugin/editor/sync.ts` | Criar | Abre o documento em modo leitura | (geral) | - |
| 16 | `plugin/editor/estilo.ts` | Criar | CSS com as variáveis de tema do Orca | Antigravity, pela regra `frota-ia` | - |
| 17 | `plugin/editor/agentes.ts` | Criar | Lista "Agentes agora" | Antigravity | 6, 16 |
| 18 | `plugin/editor/cartao.ts` | Criar | Cartão de task, de decisão e de permissão | Antigravity | 6, 16 |
| 19 | `plugin/editor/quadro.ts` | Criar | Colunas por fase e faixa "Sem fase" | Antigravity | 18 |
| 20 | `plugin/editor/main.ts` | Criar | Carrega dados, monta a tela, liga os avisos do worker | (geral) | 15 a 19 |
| 21 | `plugin/skill/orq/SKILL.md` | Criar | Fluxo do orquestrador e tabela de escolha de estratégia | @ai-prompt-specialist | 5 |
| 22 | `plugin/skill/orq/references/filtro-decisao.md` | Criar | A regra de M4, com exemplos de cada categoria | @ai-prompt-specialist | - |
| 23 | `plugin/skill/orq/references/contrato-worker.md` | Criar | Brief, nota do brief, linha `STATUS`, veredito de revisão | @ai-prompt-specialist | - |
| 24 | `plugin/skill/orq/references/estrategias/*.md` (7 arquivos) | Criar | Uma instrução por estratégia, lida a partir do notebook de origem | @ai-prompt-specialist | 23 |
| 25 | `.claude/kb/orca-plugin/` | Criar | Base de conhecimento com os achados dos testes | @kb-architect | - |
| 26 | `README.md` | Criar | Como carregar, aprovar, instalar a skill e ligar a opção do Orca | (geral) | 1, 21 |
| 27 | `.gitignore` | Criar | Ignorar `plugin/.orca/` e capturas | (geral) | - |

**Total:** 33 arquivos, mais a base de conhecimento.

---

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| (geral) | 0 a 15, 20, 26, 27 | Não há especialista em TypeScript nem em plugins do Orca no projeto; o Build executa direto, consultando o KB `orca-plugin` e a documentação do CLI |
| Antigravity (`agy`) | 16 a 19 | Regra global `frota-ia` do Marcus: interface criada do zero vai para o Antigravity, em worktree do Orca, com revisão do diff e typecheck antes de integrar |
| @ai-prompt-specialist | 21 a 24 | Escrita de prompt de sistema e de instruções por papel; consulta o KB `prompt-engineering` |
| @kb-architect | 25 | Criação de domínio de KB |
| @code-reviewer | (revisão final) | Revisão do worker antes de pedir a aprovação do plugin ao Marcus |

O `@test-generator` do projeto é de pytest e não se aplica; os testes ficam com o Build.

---

## Padrões de código

### Padrão 1: formato de task, evento e decisão (`registro.mjs`)

```js
// Fonte única do formato. Usado pelo worker do plugin e pelo script orq.
/** @typedef {'proposta'|'confirmada'|'concluida'|'cancelada'} EstadoTask */
/** @typedef {'brainstorm'|'define'|'design'|'build'|'ship'} Fase */
/**
 * @typedef {object} Task
 * @property {1} v
 * @property {string} id            slug da pasta
 * @property {string} titulo
 * @property {string} pedido        o que o Marcus pediu, nas palavras dele
 * @property {EstadoTask} estado
 * @property {{nome: string, motivo: string} | null} estrategia   null = "direto, sem estratégia"
 * @property {{feature: string} | null} sdd
 * @property {Fase | null} fase     quando preenchida, vence a dedução pelos documentos
 * @property {{agente: string, sessionId: string | null}} orquestrador
 */
/**
 * @typedef {object} Decisao
 * @property {1} v
 * @property {string} id            D-001, D-002...
 * @property {'decisao'|'confirmar-task'} tipo
 * @property {'escopo'|'irreversivel'|'tecnica'|'sem-fonte'} categoria
 * @property {string} pergunta
 * @property {string[]} [opcoes]
 * @property {string} [origem]      quem perguntou: worker, dispatch ou o próprio orquestrador
 * @property {string} criadaEm      ISO
 * @property {string} [resposta]    gravada só pelo plugin
 * @property {string} [respondidaEm]
 */
export function acrescentarEvento(pastaTask, evento) {
  // Uma linha por evento; appendFileSync com flag 'a' para não sobrescrever o que o outro lado gravou.
  const linha = JSON.stringify({ v: 1, em: new Date().toISOString(), ...evento }) + '\n'
  appendFileSync(join(pastaTask, 'eventos.jsonl'), linha, { encoding: 'utf8', flag: 'a' })
}
```

### Padrão 2: entregar a resposta de uma decisão (`decisoes.ts`)

```ts
// Grava primeiro, avisa depois: se o aviso falhar, a resposta já está no projeto.
async function responder(orca: OrcaWorkerApi, alvo: { pastaTask: string; task: string; id: string }, resposta: string) {
  const arquivo = join(alvo.pastaTask, 'decisoes', `${alvo.id}.json`)
  const decisao = JSON.parse(await readFile(arquivo, 'utf8'))
  if (decisao.resposta) return { jaRespondida: true }
  await writeFile(arquivo, JSON.stringify({ ...decisao, resposta, respondidaEm: new Date().toISOString() }, null, 2))
  acrescentarEvento(alvo.pastaTask, { tipo: 'decisao-respondida', ator: 'marcus', id: alvo.id })
  const terminalId = await garantirSessaoDoOrquestrador(orca, alvo.pastaTask) // retoma pelo id se estiver fechada
  const aviso = `Decisão ${alvo.id} da task ${alvo.task} respondida pelo Marcus. ` +
    `Leia .claude/orq/tasks/${alvo.task}/decisoes/${alvo.id}.json e continue.`
  return orca.host.call('terminal.sendText', { terminalId, text: aviso, enter: true })
}
```

### Padrão 3: abrir a sessão e só então digitar o pedido (`orquestrador.ts`)

```ts
// O parâmetro prompt do agent.launch não chegou no teste de 23/11/2026. Digitar depois de pronto.
async function iniciar(orca: OrcaWorkerApi, workspaceId: string, pedido: string) {
  const { terminalId } = await orca.host.call('agent.launch', { workspaceId, agent: 'claude' })
  await esperarPronto(orca, workspaceId, terminalId)   // agents.list mostra o terminal com state 'done'
  await orca.host.call('terminal.sendText', { terminalId, text: pedido, enter: true })
  return terminalId
}
```

### Padrão 4: a aba carrega os dados antes de pedir o documento (`editor/main.ts`)

```ts
// A aba nunca altera o documento. Busca o estado no worker e redesenha a cada aviso.
const estado = await orca.plugin.request('quadro.estado', {})        // agentes de todos os projetos
const doc = await start()                                            // só agora pede o documento
const projeto = JSON.parse(doc.value) as { projectId: string; nome: string }
desenhar(projeto, await orca.plugin.request('quadro.tarefas', { projectId: projeto.projectId }), estado)
orca.plugin.on('quadro.mudou', (novo) => redesenhar(novo))
```

### Padrão 5: chamar o CLI do Orca de dentro do worker (`orca-cli.ts`, só para permissões)

```ts
// O worker recebe ambiente quase vazio: 'orca' pelo nome abre o executável errado e o CLI exige APPDATA.
const exe = join(dirname(process.execPath), 'resources', 'bin', 'orca.exe')
const env = { ...process.env, APPDATA: process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming') }
execFile(exe, ['orchestration', 'deny', '--dispatch', id, '--prompt', pedido, '--reason', motivo, '--json'],
  { env, windowsHide: true, timeout: 25000 }, callback)
```

---

## Fluxos

```text
PERGUNTA DE UM WORKER
1. O worker pergunta ao orquestrador pela orquestração do Orca.
2. O orquestrador aplica o filtro de decisão.
   ├─ Pode responder e tem fonte: responde ao worker e grava
   │    orq evento --tipo pergunta-respondida (pergunta, resposta, fonte).
   └─ É decisão do Marcus, ou não há fonte: orq decisao ... e encerra o turno.
3. O worker do plugin vê o arquivo novo, soma 1 na barra de status e mostra o cartão.
4. O Marcus responde no cartão. O plugin grava a resposta, o evento e digita o aviso.
5. O orquestrador lê o arquivo, responde ao worker e segue.

TASK NOVA
1. No quadro, "Nova conversa" com o pedido. O plugin abre a sessão e digita o pedido.
2. O orquestrador devolve o entendimento: orq task propor (cria a pasta e uma decisão "confirmar-task").
3. O Marcus confirma no cartão. Só então: orq task confirmar, orq estrategia --nome ... --motivo ...
4. O orquestrador lê a referência da estratégia e começa. O cartão mostra a estratégia.

TROCA DE ESTRATÉGIA PELO MARCUS
1. O Marcus escolhe outra estratégia no cartão.
2. O plugin grava o evento e digita: "O Marcus trocou a estratégia da task X para Y. Leia a referência e siga."

SESSÃO TRAVADA EM PERMISSÃO
1. O Orca informa estado "travado". O plugin lê as últimas linhas da tela.
2. O cartão mostra o trecho e "Ir para o terminal"; para worker da orquestração, também Permitir e Negar (nível 2).
3. O plugin grava quem decidiu.
```

---

## Integrações

| Sistema | Tipo | Autenticação |
|---|---|---|
| Orca, API de plugin | Chamadas `host.call`, eventos e um hook | Aprovação do plugin pelo Marcus, com a lista de capacidades |
| Orca, CLI | Processo filho, só para `approve` e `deny` | Sessão local do Orca |
| Sistema de arquivos dos projetos | Leitura e escrita em `.claude/orq/` e leitura de `.claude/sdd/` | Acesso da conta do usuário |
| Claude Code | Sessão iniciada pelo Orca, com a skill `orq` | Login do Marcus |

### Capacidades pedidas pelo plugin

| Capacidade | Para quê |
|---|---|
| `workspace:read` | Listar projetos, workspaces e terminais |
| `workspace:write` | Abrir o quadro e o registro em abas; focar o terminal de uma sessão |
| `agent:read` | Estado dos agentes e avisos de mudança |
| `agent:launch` | Iniciar e retomar a sessão do orquestrador |
| `terminal:send` | Digitar o pedido e o aviso de decisão na sessão do orquestrador |
| `terminal:read` | Mostrar o trecho da tela de uma sessão travada |
| `storage:own` | Guardar o retrato e a última ferramenta entre reinícios do worker |

---

## Impacto em schema

Nenhum. Não há banco de dados.

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Tipos | Plugin inteiro | - | `npx tsc -p plugin` |
| Manifesto | Plugin inteiro | - | `orca plugin validate plugin --json` |
| Unitário | Formato, dedução de fase, script `orq` | `registro.test.mjs` | `node --test plugin/skill/orq/scripts/` |
| Worker | Handlers, eventos, hook, com host simulado | `worker.test.ts` | `orca plugin test plugin --json` |
| Editor | Checagem estática da aba | - | `orca plugin check plugin --json` |
| Visual | Quadro com dados de exemplo | arquivo `.orqboard` de exemplo | `orca plugin shot plugin --editor <arquivo>` e leitura da captura |
| Aceite | AT-001 a AT-023 | roteiro no relatório de build | Orca real, plugin em desenvolvimento, uma orquestração descartável |

Os testes de aceite que envolvem o orquestrador (AT-004 a AT-008, AT-013, AT-014, AT-019 a AT-023) gastam cota: rodar com tasks pequenas num projeto de teste. AT-009, AT-010 e AT-012 só existem se o passo 0 passar.

---

## Tratamento de erros

| Erro | Tratamento | Tenta de novo? |
|---|---|---|
| Worker do plugin não responde à aba | A aba mostra aviso e o nome do projeto; botão "Tentar de novo" | Sim, manual |
| CLI do Orca ausente ou mudou de lugar | Permitir e Negar somem; o cartão fica no nível 1 com aviso; a lista de agentes continua | Não |
| Aviso ao orquestrador falha ao digitar | A resposta já está gravada; o cartão mostra "resposta gravada, aviso não entregue" e um botão para reenviar | Sim, manual |
| Sessão do orquestrador não existe mais | Retomar pelo id; se falhar, o cartão oferece abrir conversa nova apontando para a task | Sim, uma vez |
| Arquivo de task ou decisão inválido | A task aparece com erro e o caminho do arquivo; o resto do quadro funciona | Não |
| `quadro.orqboard` inválido | Mensagem de arquivo inválido com o motivo | Não |
| Projeto movido de pasta | O worker procura o projeto pelo `projectId` na lista do Orca e usa o caminho atual | Não |
| Decisão respondida duas vezes | A segunda é recusada: o arquivo já tem resposta | Não |

Uma falha nunca aparece como sucesso: o cartão só sai do destaque depois de a resposta estar gravada no arquivo.

---

## Segurança

- **Digitação restrita:** o plugin só digita em terminais de sessões de orquestrador que ele iniciou ou retomou, identificadas pelo id de sessão em `task.json`. Nunca em terminal arbitrário.
- **Texto digitado é fixo:** o aviso é montado pelo plugin e aponta para um arquivo. O texto da resposta do Marcus nunca é digitado no terminal, o que evita injeção de comando por conteúdo.
- **Permissão vale uma vez:** só `approve` e `deny` do Orca, que não criam regra permanente. O registro guarda comando, decisão e quem decidiu.
- **Orquestrador não aprova:** a skill proíbe, e AT-012 verifica no registro. É trava de prompt, aceita pelo Marcus.
- **Modo de permissão herdado:** a sessão do orquestrador abre no modo padrão do Marcus, hoje "bypass permissions". O filtro de decisão (ação difícil de desfazer sobe para o Marcus) é a barreira nesse modo, e é uma barreira de prompt. O README deve dizer isso com clareza.
- **Observação mínima:** do hook de ferramenta ficam só o nome e um alvo curto (nome de arquivo ou descrição), nunca a entrada ou a saída.
- **Escrita restrita:** o plugin grava em `.claude/orq/` dos projetos, em `~/.claude/skills/orq` (ao instalar a skill) e no armazenamento próprio.
- **Sem rede.**

---

## Riscos e pontos ainda não testados

| Ponto | Situação | Quando resolve |
|---|---|---|
| Permitir e negar pelo plugin (A-002) | Não testado; exige worker travado e a opção do Orca ligada | Passo 0 do build |
| Mensagem digitada com o orquestrador no meio de um turno | Não testado | Teste de aceite AT-008 |
| Estado de Codex e Antigravity (A-005) e distinção entre travado e esperando (A-006) | Não testado | Durante o build, com uma sessão de cada |
| Vigiar pastas no Windows | Não testado; reforço: revarrer a cada mudança de estado de agente e ao abrir o quadro | Build |
| API de plugin do Orca mudar | Risco permanente | Fixar `engines.orca` e rodar a bateria a cada atualização |
| Orquestrador descumprir o prompt (não registrar, responder o que devia subir) | Risco de comportamento | Testes de aceite AT-004 a AT-007 e revisão do registro |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 23/11/2026 | Claude | Versão inicial, com os testes de iniciar, digitar, ler, retomar e fechar sessão |
| 1.1 | 23/11/2026 | Claude | Decisão 12: colunas por andamento, fase do SDD como etiqueta, a pedido do Marcus |

---

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_ORQUESTRADOR.md`
