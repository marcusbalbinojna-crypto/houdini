# DESIGN: Orquestrador, sair do Orca

> Desenho técnico da frente 2 da etapa 2: lista de projetos própria do app ("Adicionar pasta") e o botão "Trazer para o app", que fecha uma sessão do Claude Code no Orca e retoma a mesma conversa num terminal do app.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR_SAIR_DO_ORCA |
| **Data** | 23/11/2026 |
| **Autor** | Claude (worker da task `proxima-etapa-do-app-seis-frentes`) |
| **DEFINE** | [DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md](./DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md) (v1.1, P1 a P6 decididas na D-005) |
| **Etapa anterior** | [DESIGN_ORQUESTRADOR_TERMINAL.md](./DESIGN_ORQUESTRADOR_TERMINAL.md), construída em `feat/orquestrador-app`. As Decisões 13 a 22 continuam valendo; as deste documento começam na 23 |
| **Repositório / Camada** | `orquestrador` / `app/` (processo de fundo, ponte e telas). Nada muda em `plugin/` nem na skill `orq` |
| **Status** | Aprovado pelo Marcus em 23/11/2026 (D-006); pronto para o build |
| **Quem faz o build** | `/workflow:build` no modelo `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e o passo a passo no app |

Nenhum marcador veio do DEFINE. Um foi criado aqui e resolvido pelo Marcus em D-006 (Decisão 31): o Orca abre o Claude Code com `--dangerously-skip-permissions`, e a sessão trazida, retomada com a configuração normal do Marcus, passa a pedir permissões que antes não pedia.

---

## Passo 0: o que os testes provaram (23/11/2026)

Tudo rodou na máquina do Marcus, entre 22:20 e 22:29 (UTC). As sessões do Orca que já existiam só foram **lidas** (`agent list`, `agent show`, `agent read`, `terminal list`). As duas sessões fechadas foram criadas por este teste, no workspace do próprio repositório `orquestrador`, e não editaram nada. Arquivos de apoio na pasta de rascunho da sessão (`agents-inicio.json`, `caminho1b.cjs`, cópia do banco em `db/`).

### Retrato inicial

`orca agent list --json` no começo: 5 sessões, todas do Claude Code, nenhuma do Codex.

| `orcaSessionId` | Projeto | Estado | Terminal vivo |
|---|---|---|---|
| `claude_da36f0cd_45b1_46d4_856c_0b6a4b535378` | outro-projeto | working | sim |
| `e8e88bf7-c06b-4706-b153-3534760fa706` | outro-projeto | done | sim |
| `0194f762-a392-4025-9781-6ad6475dd721` | outro-projeto | done | sim |
| `claude_4b5bd109_49f3_46e7_a01d_4ccdb861a264` | Enfermagem Facil | done | não (adormecida) |
| `claude_6f6b47b5_8574_42ad_b3b3_f7db0557331a` | Videos | done | não (adormecida) |

Nenhum desses ids tem um `.jsonl` com o mesmo nome em `~/.claude/projects`, nem tirando o prefixo `claude_` e trocando `_` por `-`. O comentário de `app/src/main/registro/projetos.ts:115` ("aparece no Orca como `claude_<uuid com _>`") está errado: `claude_da36f0cd…` é a sessão `7ad952b4…` do Claude Code.

### A-S3: achar o id da sessão do Claude Code

| Caminho | Teste | Resultado |
|---|---|---|
| **(1) Texto da transcrição** | Para cada sessão: `orca agent read orca_session_id:<id> --json`; pega a mensagem mais antiga do usuário e a última do agente que o Orca devolve; procura em `~/.claude/projects/<pasta do workspace>/*.jsonl` o arquivo que contém essa mensagem do usuário e termina com essa mensagem do agente (comparação por prefixo quando o Orca cortou com "… (truncated)"). Script `caminho1b.cjs` | **Funciona.** Exatamente uma candidata para cada uma das 4 sessões com conversa, inclusive as 2 adormecidas (`agent read` devolve `"source": "transcript"` sem terminal vivo). Tempo: 0,7 a 3,9 s por sessão, lendo os 105 arquivos inteiros da pasta do outro-projeto. A sessão `e8e88bf7…` responde `agent_no_transcript`: ainda não tem conversa nenhuma (nunca recebeu mensagem) |
| (2) `sessionId` do plugin | `plugin/src/agentes.ts:111` e `:145` leem `sessionId` da API interna do Orca (`orca.host.call('agents.list')`), que só existe dentro do worker do plugin. No CLI: `orca agent-context --json` (417 comandos) não tem nenhum campo `sessionId` de agente; `agent show` devolve só `orcaSessionId`, painel e estado | **O valor é o certo, mas o app não o alcança.** Prova: a conversa `outro-projeto/.claude/orq/conversas/C-9879cc.json`, gravada pelo plugin, tem `"sessionId": "87bb493c-…"` e `"orcaSessionId": "0194f762-…"`, e `87bb493c-….jsonl` existe e termina com a última mensagem da `0194f762`. Só vale para orquestradores abertos pelo plugin, que gravam esse campo; para o resto, exigiria mudar o plugin para publicar a ligação, o que o DEFINE deixa fora |
| (3) Banco interno do Orca | Cópia de `%APPDATA%/orca/agent-hooks/agent-identities.db` na pasta de rascunho, aberta com `node:sqlite` só leitura. Tabela `provider_links(orca_session_id → provider_session_id)`, 86 linhas | **Funciona** para as 5 (`claude_da36f0cd…` → `7ad952b4…`, `0194f762…` → `87bb493c…`, `claude_4b5bd109…` → `2d782276…`, `claude_6f6b47b5…` → `66cd70c1…`, `e8e88bf7…` → `05700ca8…`, este sem arquivo). Concorda com o caminho 1 nas 4 com conversa. Depende de formato interno, sem documentação |
| Extra: `orca search` | `orca search "a feature-exemplo fica em branches locais" --agent claude --json` | Devolve `sessionId: 87bb493c-…`, o caminho do `.jsonl` e um `resumeCommand` pronto. É busca por relevância sobre um índice do Orca, não ligação por id |

**Conclusão:** o caminho 1 funciona e não depende de formato interno do Orca: usa o `agent read` (comando público) e a transcrição do próprio Claude Code. É o escolhido (Decisão 26), com a pista da conversa `orq` (o caminho 2 já gravado em arquivo) como atalho verificado pelo mesmo teste. Um cuidado que o teste mostrou: um `grep` simples pelo texto da sessão de teste achou **dois** arquivos, o da sessão e a transcrição deste próprio worker, que citava o texto. O critério "contém a mensagem do usuário **e termina** com a última do agente" descartou o falso e sobrou um.

### A-S4: `terminal close` encerra o processo e a transcrição fica completa

Sessão descartável 1, criada com `orca agent launch --agent claude --surface terminal --worktree "path:C:/Users/<usuario>/Documents/Projetos/orquestrador" --prompt "Teste descartável do passo 0. Não use nenhuma ferramenta e não edite nada. Responda apenas: PASSO0-SAIR-ORCA-7341" --json` (22:22:56Z).

| Passo | Evidência |
|---|---|
| Sessão criada | `orcaSessionId 3d36d0f0-4c8c-43eb-baeb-5a9c5ffa4407`, terminal `term_3b27154e-…`, respondeu `PASSO0-SAIR-ORCA-7341`. Processo `claude.exe` PID 22720, linha de comando `--plugin-dir …\orca-agent-view --dangerously-skip-permissions "<pedido>"`: **sem** `--session-id` |
| Id pelo caminho 1 | Uma candidata: `c415ec89-a637-4c9d-9da9-aead5530c835.jsonl` |
| Antes de fechar | Transcrição com 44 linhas, 484.271 bytes |
| `orca terminal close --terminal term_3b27154e-… --tab --json` | 441 ms; `{"ptyKilled": false, "closeMode": "tab"}` |
| Depois | PID 22720 não existe mais (`tasklist`); transcrição igual (44 linhas, mesmo tamanho e data); `terminal list` e `agent list` sem a sessão; `agent show` → `"places": []` |

Sessão descartável 2, sem pedido (não gasta modelo): `0a41e8d8-5afe-45f6-9fdc-4b00c6a040a7`, terminal `term_7476eeed-…`, PID 50256. `orca terminal close --terminal term_7476eeed-… --json` **sem** `--tab`: 528 ms, `{"ptyKilled": true}`, PID 50256 encerrado, `agent show` → `"places": []`.

**Conclusão:** os dois modos encerram o processo em menos de 0,6 s, e o retorno de `ptyKilled` não serve de confirmação (veio `false` com o processo morto). A confirmação principal é o handle sumir do `terminal list`; `places` vazio no `agent show` entra como segunda conferência, mas sozinho não prova nada: a sessão adormecida `claude_4b5bd109…`, que o `agent list` ainda lista, também devolve `places: []` (Decisão 27). O app fecha sem `--tab`: com `--tab`, uma aba dividida perderia os outros painéis.

### A-S5: o Orca não reabre a sessão fechada

`agent list` e `agent show` das duas sessões de teste, 2 min e 6 min depois do fechamento (22:25 e 22:29 UTC): 0 entradas e `places: []`; nenhum `claude.exe` com o pedido ou o id de teste. A transcrição de `c415ec89` continuou com as linhas do `--resume` e nada além (74 linhas).

Não testado, de propósito: dormir e acordar um workspace no Orca, porque mexeria em workspaces do Marcus. Esse é o risco que a decisão P5 aceitou para sessões adormecidas.

### Retomada fora do Orca (fecha A-S4)

`claude -p --resume c415ec89-a637-4c9d-9da9-aead5530c835 --tools "" --output-format json "Sem usar ferramentas: qual foi o código exato que você respondeu na mensagem anterior desta conversa?"`, na pasta do repositório: respondeu `PASSO0-SAIR-ORCA-7341`, com o mesmo `session_id`, em 9 s. O arquivo foi de 44 para 74 linhas, com as mensagens novas marcadas `entrypoint: sdk-cli` depois das do Orca (`cli`). O processo saiu sozinho (modo `-p`). A primeira chamada recriou o cache inteiro: 243.275 tokens de `cache_creation`, US$ 1,95 informados. Qualquer retomada depois de uma hora fria faria o mesmo.

### Outras premissas

| ID | Situação |
|---|---|
| A-S1, A-S2, A-S6 | Já confirmadas no DEFINE; a retomada acima, a partir de `~/.claude/projects`, confirma A-S2 de novo |
| A-S3 | **Confirmada**, caminho 1 (Decisão 26) |
| A-S4 | **Confirmada** (Decisão 27) |
| A-S5 | **Confirmada** para fechamento de terminal; o caso "workspace adormecido acordado no Orca" fica com o aviso decidido em P5 |

---

## Visão geral

```text
┌──────────────────────────────── APP ORQUESTRADOR ────────────────────────────────┐
│ TELAS                                                                            │
│   Projetos (novo diálogo) ── adicionar pasta · renomear · remover                │
│   Nova conversa ── "Adicionar pasta…" ao lado do seletor; pasta sumida desativada│
│   Conversa (sessão do Orca) ── "Abrir no Orca" + "Trazer para o app"             │
│   TrazerParaOApp (novo diálogo) ── o que vai acontecer, avisos, candidatas       │
│        ▲ estado (projetos com situação da pasta)   │ ações                       │
│ MOTOR (processo de fundo)                                                        │
│   projetos/lista ── lista própria; união com o repo list do Orca; removidos      │
│   orca/identificar ── agent read + transcrições → id da sessão do Claude Code    │
│   orca/trazer ── pode trazer? · fechar no Orca · confirmar que fechou            │
│   terminais/sessoesDoApp ── abre o terminal com claude --resume <id>             │
│   estado ── junta tudo; esconde a sessão trazida da lista do Orca                │
│   preferencias (orquestrador.json) ── projetos, removidos, trazidas              │
└──────┬──────────────────────────┬───────────────────────────────┬────────────────┘
       │ diálogo nativo           │ orca.exe (cli.ts, --json)     │ node-pty
       ▼                          ▼                               ▼
  seletor de pasta        agent read · terminal list ·     claude --resume <id>
  do Windows              terminal read · terminal close · (mesma pasta da sessão)
                          agent show · repo list
                                  │
                                  ▼
                   ~/.claude/projects/<pasta>/<id>.jsonl (só leitura)
```

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Lista de projetos | Funções puras: normalizar caminho, unir com o Orca, adicionar, remover, renomear, situação da pasta | `app/src/main/projetos/lista.ts` (novo) |
| Guarda | `orquestrador.json` ganha `projetosRemovidos` e `trazidasDoOrca`; projetos com `origem` e `orcaId` | `app/src/main/preferencias.ts` |
| Junção de sessões | Sessão do Orca ligada ao projeto pelo `orcaId`, não só pelo `id` | `app/src/main/orca/sessoes.ts` |
| Identificação | Id da sessão do Claude Code a partir do `agent read` e das transcrições | `app/src/main/orca/identificar.ts` (novo) |
| Trazer | Regras de quem pode ser trazido; fechar no Orca e confirmar | `app/src/main/orca/trazer.ts` (novo) |
| Sessões do app | `trazerDoOrca`: registro novo no catálogo e processo com `--resume` | `app/src/main/terminais/sessoesDoApp.ts` |
| Motor | Lista própria no lugar do `repo list`; ações de projeto; preparar e trazer; filtro das trazidas | `app/src/main/estado.ts` |
| Ponte | `projeto.adicionar`, `projeto.remover`, `projeto.renomear`, `sessao.prepararTrazer`, `sessao.trazer` | `app/src/main/ipc.ts`, `app/src/preload/index.ts`, `app/src/preload/ponte.d.ts`, `app/src/shared/protocolo.ts` |
| Telas | Diálogos de projetos e de trazer; botão; textos que não dependem do Orca | `app/src/renderer/src/componentes/Projetos.tsx` e `TrazerParaOApp.tsx` (novos), `NovaConversa.tsx`, `telas/AreaDaConversa.tsx`, `telas/ListaDeSessoes.tsx`, `App.tsx`, `estilo.css` |

---

## Decisões

### Decisão 23: A lista de projetos é do app, unida ao `repo list` do Orca

| Atributo | Valor |
|---|---|
| **Status** | Aceita (P1, D-005) |
| **Data** | 23/11/2026 |

**Contexto:** hoje `atualizarRepos` troca a lista inteira pelo `repo list` a cada 60 s (`app/src/main/estado.ts:164-177`), e o `orquestrador.json` guarda só uma cópia de reserva (`app/src/main/preferencias.ts:79-80`).

**Escolha:** o `orquestrador.json` passa a ser a fonte. Cada projeto guarda `{ id, nome, caminho, origem: 'orca' | 'app', orcaId: string | null, adicionadoEm }`. A cada leitura do Orca, `mesclarComOrca(lista, repos, removidos)`:
- repo do Orca que já está na lista pelo `orcaId` → nada muda (o nome dado pelo Marcus fica);
- repo cujo caminho normalizado bate com um projeto da lista sem `orcaId` (pasta adicionada no app e depois registrada no Orca) → o projeto ganha `orcaId`, o `id` fica;
- repo novo que não está em `removidos` → entra com `id = orcaId = id do Orca`, `origem: 'orca'`;
- projeto da lista que sumiu do Orca → fica (AT-S05).

Na primeira abertura da versão nova, os `projetos` já guardados (formato antigo, todos vindos do Orca) viram `origem: 'orca'`, `orcaId = id`. Pasta adicionada no app ganha `id = 'P-' + 8 hex`. A gravação só acontece quando a lista muda.

**Motivo:** mantém o id do Orca para os projetos que vêm dele (sessões do Orca e `sessoes.json` continuam ligados), e o `orcaId` resolve a pasta que entra pelos dois lados sem trocar o id que as sessões do app já gravaram.

**Alternativas rejeitadas:**
1. Arquivo separado (`projetos.json`): a guarda já grava o `orquestrador.json` de forma atômica e já tem o campo.
2. Trocar o `id` do projeto do app pelo do Orca quando a pasta aparece lá: quebraria o `projetoId` das sessões do app no catálogo.

**Consequências:** `juntarSessoes` (`app/src/main/orca/sessoes.ts:78`) passa a achar o projeto por `orcaId ?? id`. `deps.projetosGuardados` dá lugar a `deps.listaDeProjetos`. O ritmo de 60 s do `repo list` continua; com o Orca fechado, a lista é a do arquivo, sem aviso nenhum.

---

### Decisão 24: "Adicionar pasta" abre o seletor no processo de fundo

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Escolha:** a ponte `projeto.adicionar()` não recebe caminho. O processo de fundo chama `dialog.showOpenDialog(janela, { title: 'Adicionar pasta ao Orquestrador', properties: ['openDirectory'] })` (assinatura conferida na documentação do Electron pelo Context7 em 23/11/2026: devolve `{ canceled, filePaths }`). Com a pasta escolhida:
1. `normalizarCaminho`: `path.resolve`, barras invertidas, sem barra no fim, comparação sem diferenciar maiúsculas (Windows);
2. já na lista → recusa "esta pasta já está na lista" (AT-S03);
3. não existe ou não é pasta → recusa;
4. nome padrão = último trecho do caminho; `git` = existe `.git` (pasta ou arquivo, para cobrir worktrees);
5. se o caminho estava em `projetosRemovidos`, sai de lá;
6. grava, marca o registro como sujo e devolve `{ ok: true, projeto, aviso }`, com `aviso` quando a pasta não é repositório git (S3).

Cancelar devolve `{ ok: false, motivo: null }`, sem mensagem.

**Motivo:** a tela nunca manda um caminho para o processo de fundo; só o diálogo nativo escolhe.

**Alternativas rejeitadas:** campo de texto para colar o caminho: abre espaço para caminho inventado pela tela e não é o que o Marcus pediu ("seletor do Windows").

---

### Decisão 25: Remover tira da lista e lembra o que veio do Orca

| Atributo | Valor |
|---|---|
| **Status** | Aceita (P6, D-005) |
| **Data** | 23/11/2026 |

**Escolha:** `projeto.remover(id, confirmado)`:
- terminal do app vivo no projeto (`sessoesDoApp.sessoes()` com `projetoId` igual e `!encerrada`) → recusa "feche os terminais deste projeto antes de removê-lo" (AT-S09);
- tasks não concluídas nem canceladas e `confirmado` falso → devolve `{ ok: false, confirmar: { tasks: n } }`; a tela pergunta e chama de novo com `confirmado: true` (AT-S25);
- remove; se tinha `orcaId`, grava `{ orcaId, caminho }` em `projetosRemovidos`, e `mesclarComOrca` não o traz de volta (AT-S06).

As tasks somem do Quadro porque o motor só lê o registro dos projetos da lista. Nada é apagado no disco nem no Orca. Sessões do Orca daquele repositório continuam na lista, com o nome que o Orca dá ao repo; sessões encerradas do app daquele projeto continuam no catálogo.

**Alternativas rejeitadas:** esconder também as sessões do Orca do projeto removido: faria sessões vivas sumirem da tela sem o Marcus ver onde estão.

---

### Decisão 26: O id da sessão do Claude Code vem do texto da conversa, conferido na transcrição

| Atributo | Valor |
|---|---|
| **Status** | Aceita (provada no passo 0) |
| **Data** | 23/11/2026 |

**Contexto:** o Orca não expõe o id do Claude Code no CLI. É o risco principal do DEFINE (A-S3).

**Escolha:** `identificar(orca, sessao, conversaOrq)` em `app/src/main/orca/identificar.ts`:
1. **Pista da conversa.** Se a sessão é orquestrador de uma conversa `orq` com `sessionId` gravado pelo plugin, esse id entra como candidato, desde que `<pasta das transcrições>/<id>.jsonl` exista;
2. **Texto.** `orca agent read orca_session_id:<id>` (limite de 15 s). Sem entradas, ou com `agent_no_transcript` → recusa "esta sessão ainda não tem conversa; não há o que trazer";
3. Alvos: `u` = a mensagem mais antiga do usuário que o `agent read` devolveu; `a` = a última mensagem do agente. Cortada pelo Orca ("… (truncated)") vale o prefixo, como `prefixoCortado` de `app/src/main/orca/transcricao.ts:17`;
4. Pasta: `pastaDasTranscricoes(caminho do workspace)` (`transcricao.ts:24`). Lê os `.jsonl` do mais novo para o mais antigo, no máximo 500;
5. Primeiro filtro, barato: os últimos 3 MB de cada arquivo; fica quem tem como último texto do agente (registro `type: "assistant"`, sem `isMeta`) o alvo `a`;
6. Segundo filtro, só nos que passaram: o arquivo inteiro contém uma mensagem do usuário igual a `u`;
7. Resultado: lista de candidatas `{ claudeSessionId, arquivo, modificadaEm, primeira, ultima }`. A pista do item 1 só conta se também passar nos filtros 5 e 6.

Zero candidatas → recusa antes de fechar qualquer coisa (AT-S15). Uma → segue. Mais de uma → a tela mostra as candidatas e o Marcus escolhe (S2); o app nunca escolhe sozinho.

**Motivo:** usa só um comando público do Orca e o arquivo do próprio Claude Code, que continua existindo depois que o Orca sair. Provado em 4 de 4 sessões com conversa, inclusive adormecidas, com uma candidata em cada.

**Alternativas rejeitadas:**
1. Banco interno do Orca (`agent-identities.db`): funcionou nas 5, mas é formato interno sem documentação, pode mudar a cada versão e exige abrir um arquivo que o Orca mantém aberto. Fica registrado como plano B se o caminho 1 falhar no uso.
2. `sessionId` do plugin para todas as sessões: o app não alcança a API do plugin; publicar a ligação exigiria mudar o plugin, fora desta frente.
3. `orca search`: devolve o id, mas é busca por relevância num índice que pode estar atrasado (`--fresh` espera até 5 s) e que some com o Orca.
4. `grep` pelo texto: achou a transcrição de outra sessão que citava o texto (passo 0).

**Consequências:** conversas que terminam com a mesma resposta curta e começam pelo mesmo pedido ficam ambíguas e caem na escolha do Marcus. Uma sessão do Orca recém-aberta, sem nenhuma mensagem, não pode ser trazida (não há conversa para retomar).

---

### Decisão 27: A ordem do "Trazer" garante um processo só

| Atributo | Valor |
|---|---|
| **Status** | Aceita (M5, M6, M8) |
| **Data** | 23/11/2026 |

**Escolha:** duas chamadas da ponte.

`sessao.prepararTrazer(id)` (antes da confirmação; não fecha nada):
1. `sessaoFresca(id)` (`app/src/main/estado.ts:472`), depois `podeTrazer` (Decisão 30). Recusa sai aqui;
2. `identificar` (Decisão 26);
3. devolve `{ candidatas, avisos }` para o diálogo de confirmação.

`sessao.trazer(id, claudeSessionId)` (depois da confirmação):
1. `sessaoFresca(id)` e `podeTrazer` de novo;
2. com terminal: `lerTela(orca, terminal)` (`app/src/main/orca/pedidos.ts`). Recusa se `trabalhandoNaTela(linhas)` (`app/src/main/terminais/sessoesDoApp.ts:73`) ou `menuAberto(linhas)` (`app/src/shared/menu.ts`): é o que pega a lista atrasada do Orca (AT-S14);
3. `identificar` de novo; `claudeSessionId` precisa estar entre as candidatas;
4. nenhum terminal do app vivo com esse `claudeSessionId` (novo `sessoesDoApp.vivoComSessao`) → senão recusa "esta conversa já está aberta no app";
5. com terminal: `orca terminal close --terminal <handle>`, sem `--tab`, limite de 15 s;
6. confirmação, a cada 500 ms por até 15 s: o handle sumiu do `terminal list` **e** `agent show` devolve `places` vazio. Erro, tempo esgotado ou confirmação que não chega → recusa "o Orca não confirmou o fechamento; a sessão continua no Orca" e **nada abre** (AT-S16);
7. só então `sessoesDoApp.trazerDoOrca(...)` abre o terminal com `claude --resume <id>` na pasta da sessão (parte do `worktreeId` depois de `::`);
8. grava a trazida (Decisão 28) e, se for orquestrador, a conversa (Decisão 29); devolve `{ sessao: <id do terminal do app> }`, e a tela seleciona essa sessão (M9).

Sessão adormecida (sem terminal) pula os passos 2, 5 e 6.

**Motivo:** cada passo que pode falhar vem antes do único passo irreversível (fechar), e abrir no app vem só depois de o Orca confirmar.

**Alternativas rejeitadas:**
1. `terminal close --tab`: com abas divididas, fecharia os outros painéis; e devolveu `ptyKilled: false` com o processo morto, então não serve de confirmação.
2. Confiar no `ptyKilled` ou no código de saída do `terminal close`: o teste mostrou que o campo não é confiável.
3. `orca terminal wait --for exit` depois do close: o handle deixa de existir no fechamento, e esperar por ele não diz mais do que a ausência no `terminal list`.

**Consequências:** do clique em "Confirmar" ao terminal aberto, o passo 0 dá cerca de 0,5 s para fechar, até 4 s para identificar (menos com o filtro pela cauda) e o tempo de o Claude Code subir. Cabe nos 10 s do SC3. A primeira mensagem depois de trazer reconstrói o cache (passo 0: 243 mil tokens).

---

### Decisão 28: A sessão trazida aparece uma vez só

| Atributo | Valor |
|---|---|
| **Status** | Aceita (M9) |
| **Data** | 23/11/2026 |

**Contexto:** a lista do Orca atrasa alguns segundos, e uma sessão adormecida trazida continua no `agent list` (as duas adormecidas do retrato inicial não têm terminal e seguem listadas). Hoje, a sessão que some vira "fechada" por até 20 entradas (`app/src/main/estado.ts:310-322`).

**Escolha:** `orquestrador.json` ganha `trazidasDoOrca: { orcaSessionId, claudeSessionId, terminalApp, em }[]` (as 200 mais recentes). No `recalcular`, as sessões do Orca cujo id está nessa lista saem do retrato e não entram em `fechadas`, **enquanto não tiverem terminal vivo**. Se uma delas aparecer de novo com terminal (o Marcus acordou o workspace no Orca), ela volta à lista como está, porque esconder um processo vivo seria pior que a entrada repetida, e o motor registra no log.

**Alternativas rejeitadas:** filtro só na memória: some ao reiniciar o app, e a adormecida voltaria à lista.

---

### Decisão 29: Orquestrador trazido continua dono da conversa

| Atributo | Valor |
|---|---|
| **Status** | Aceita (M7, P4) |
| **Data** | 23/11/2026 |

**Escolha:** se o `vinculo` da sessão é de orquestrador de uma conversa `orq`, `trazerDoOrca` cria o registro com `papel: 'orquestrador'` e `conversa: <id>`, e o motor grava na conversa `registrarConversa(caminho, conversa, { claudeSessionId, terminalApp })`. Os campos `sessionId` e `orcaSessionId` ficam como estão, como histórico. Com `claudeSessionId` gravado, `sessaoDaConversa` (`app/src/main/registro/projetos.ts:132-134`) liga a conversa ao terminal do app, e o aviso de decisão passa por `app.digitarAviso` (`app/src/main/estado.ts:498-500`), sem tocar no Orca (AT-S18). Sem conversa `orq`, o papel é `'conversa'`.

Workers do Orca da task ficam onde estão (P4). A confirmação conta os workers da task com sessão do Orca não fechada e avisa: "N workers continuam no Orca; o app não avisa o orquestrador quando eles param".

**Alternativas rejeitadas:** reaproveitar `retomarConversa` (`sessoesDoApp.ts:578`) direto: ele só serve a orquestrador e procura um dono antigo no catálogo, que uma sessão do Orca não tem. `trazerDoOrca` segue o mesmo molde e cobre os dois papéis.

---

### Decisão 30: Quem pode ser trazido

| Atributo | Valor |
|---|---|
| **Status** | Aceita (P2, P3, P5, M8) |
| **Data** | 23/11/2026 |

**Escolha:** `podeTrazer(sessao, contexto)` é uma função pura em `app/src/main/orca/trazer.ts`. Devolve `{ visivel, pode, motivo, avisos }`:

| Situação | Botão | Resultado |
|---|---|---|
| Sessão do app | Não aparece | - |
| Agente diferente de `claude` (Codex) | Não aparece; dica "sessões do Codex continuam no Orca nesta etapa" | AT-S20 |
| Worker: `vinculo.papel === 'worker'` ou etiqueta `[orq:…]` no título | Não aparece; dica "workers terminam onde começaram" | AT-S23 |
| Orca fechado, ou sessão guardada como fechada | Desativado: "o Orca precisa estar aberto para fechar a sessão lá" | AT-S17 |
| `working` | Recusa "está trabalhando; traga quando ela parar" | AT-S12 |
| `waiting` ou `blocked` | Recusa "responda o pedido primeiro" | AT-S13 |
| Projeto fora da lista do app | Recusa "adicione a pasta do projeto antes" | - |
| Adormecida | Pode, com o aviso de P5 | AT-S22 |
| Orquestrador com workers do Orca abertos | Pode, com o aviso de P4 | AT-S19 |

O botão usa a mesma função na tela (pelo `Estado`) e o motor a repete com a sessão fresca antes de agir.

---

### Decisão 31: Modo de permissão da sessão trazida

| Atributo | Valor |
|---|---|
| **Status** | Aceita (D-006) |
| **Data** | 23/11/2026 |

**Contexto:** o passo 0 mostrou que o Orca abre o Claude Code com `--dangerously-skip-permissions` (linha de comando do PID 22720). O terminal do app usa a configuração do Claude Code do Marcus e não força "bypass" (Decisão 22 e seção Segurança do desenho anterior). Uma sessão que trabalhava sem pedir permissão no Orca vai começar a pedir no app.

**Decidido pelo Marcus em 23/11/2026 (D-006): opção (a).** A sessão trazida retoma com a configuração normal do app, sem `--dangerously-skip-permissions`, como toda sessão do app; ela passa a pedir permissões, e a confirmação do "Trazer" avisa disso. Se o volume de pedidos incomodar, a preferência `argumentosDoAgente` (`app/src/main/preferencias.ts:9`) já permite acrescentar um modo a todos os terminais.

---

## Manifesto de arquivos

Ordem de construção. Sem banco, sem dependência nova, sem mudança no plugin.

| # | Arquivo | Ação | Função | Agente | Depende de |
|---|---|---|---|---|---|
| 1 | `app/src/shared/protocolo.ts` | Alterar | `Projeto` com `origem`, `orcaId`; `Estado.projetos` com `caminho`, `origem`, `pastaExiste`, `git`; tipos `CandidataDeTranscricao`, `PreparoDoTrazer`, `ResultadoDeProjeto`; métodos novos de `PonteOrq` | (geral) | - |
| 2 | `app/src/main/projetos/lista.ts` + `lista.test.ts` | Criar | `normalizarCaminho`, `mesclarComOrca`, `adicionarPasta`, `removerProjeto`, `renomearProjeto`, `migrarProjetosAntigos`, `situacaoDaPasta` | (geral) | 1 |
| 3 | `app/src/main/preferencias.ts` | Alterar | Validar e gravar `projetos` no formato novo, `projetosRemovidos` e `trazidasDoOrca`; migração na leitura | (geral) | 2 |
| 4 | `app/src/main/orca/sessoes.ts` + `sessoes.test.ts` | Alterar | `juntarSessoes` acha o projeto por `orcaId ?? id` | (geral) | 1 |
| 5 | `app/src/main/orca/identificar.ts` + `identificar.test.ts` | Criar | `identificar` (Decisão 26), com `Cli` e pasta das transcrições injetáveis; leitura da cauda e do arquivo inteiro | (geral) | 1 |
| 6 | `app/src/main/orca/trazer.ts` + `trazer.test.ts` | Criar | `podeTrazer` (pura) e `fecharNoOrca(orca, handle, orcaSessionId)` com confirmação por `terminal list` e `agent show` | (geral) | 1 |
| 7 | `app/src/main/terminais/sessoesDoApp.ts` + teste | Alterar | `trazerDoOrca({ projeto, pasta, claudeSessionId, titulo, papel, conversa })` e `vivoComSessao(claudeSessionId)` | (geral) | 1 |
| 8 | `app/src/main/estado.ts` + `estado.test.ts` | Alterar | `atualizarRepos` com `mesclarComOrca`; `projetoPorId` sem citar o Orca; `Estado.projetos` com situação da pasta (checada no ciclo de 60 s); `adicionarProjeto`, `removerProjeto`, `renomearProjeto`, `prepararTrazer`, `trazer`; filtro das trazidas no `recalcular`; aviso de terminal ao trazer orquestrador | (geral) | 2 a 7 |
| 9 | `app/src/main/index.ts` | Alterar | Deps do motor: `listaDeProjetos`, `trazidas` e `escolherPasta` (diálogo nativo) | (geral) | 3, 8 |
| 10 | `app/src/main/ipc.ts`, `app/src/preload/index.ts`, `app/src/preload/ponte.d.ts` | Alterar | `projeto.adicionar`, `projeto.remover`, `projeto.renomear`, `sessao.prepararTrazer`, `sessao.trazer`, com validação (`ID_DE_PROJETO`, `ID_DE_SESSAO`, uuid para `claudeSessionId`, nome até 80 caracteres) | (geral) | 8 |
| 11 | `app/src/main/canal/worktrees.ts` | Alterar | Pasta sem git: recusa com "a pasta do projeto não é repositório git; workers com worktree não abrem nela" (S3) | (geral) | - |
| 12 | `app/src/renderer/src/componentes/Projetos.tsx` | Criar | Diálogo: lista com caminho, marca "pasta não encontrada" e "sem git", adicionar, renomear (C1), remover com confirmação | (geral) | 10 |
| 13 | `app/src/renderer/src/componentes/TrazerParaOApp.tsx` | Criar | Confirmação: o que vai acontecer, avisos (P4, P5, Decisão 31), escolha entre candidatas (S2), estado "trazendo…" | (geral) | 10 |
| 14 | `app/src/renderer/src/componentes/NovaConversa.tsx`, `telas/AreaDaConversa.tsx`, `telas/ListaDeSessoes.tsx`, `App.tsx`, `estado.tsx`, `estilo.css` | Alterar | "Adicionar pasta…" na nova conversa; projeto sem pasta desativado com motivo; botão "Trazer para o app" ao lado de "Abrir no Orca", com dica quando não aparece; botão "Projetos" na cabeça da lista; textos de S4 | (geral) | 12, 13 |
| 15 | `app/src/main/registro/projetos.ts` | Alterar | Corrigir o comentário da linha 115: o `claude_<uuid>` do Orca não é o id do Claude Code (passo 0) | (geral) | - |
| 16 | `app/test/aceite/sair-do-orca.test.ts`, `app/scripts/aceite.mjs` | Criar e alterar | Aceite com o Orca e o Claude Code reais (AT-S10, S11, S15, S16, S21), em sessão descartável criada pelo próprio teste | (geral) | 14 |
| 17 | `README.md`, `.claude/kb/orca-plugin/` | Alterar | Projetos do app, "Trazer para o app", e o que o passo 0 ensinou sobre ids e `terminal close` | (geral) e @kb-architect | 16 |

**Total:** 17 itens, cerca de 25 arquivos contando testes. C2 ("trazer todas as paradas") fica fora deste build.

---

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| (geral), no modelo `claude-opus-5-5` | 1 a 17 | É a sessão de build do Marcus. Não há especialista em Electron entre os agentes do projeto; as telas ficam com a própria sessão (regra `frota-ia`: UI/UX com o Claude) |
| @kb-architect | parte do 17 | Manutenção do domínio `orca-plugin` |

Os itens 2, 5 e 6 são independentes entre si e mecânicos o bastante para a frota, mas cada um é menor que 15 minutos: pela regra `frota-ia`, a própria sessão de build faz.

---

## Padrões de código

### Padrão 1: unir a lista do app com o Orca (`projetos/lista.ts`)

```ts
// A lista do app é a fonte. O Orca só acrescenta; nunca tira nem renomeia (Decisão 23).
export function mesclarComOrca(lista: ProjetoGuardado[], repos: RepoDoCli[], removidos: Removido[], agora: string): ProjetoGuardado[] {
  const saida = lista.map((p) => ({ ...p }))
  const fora = new Set(removidos.flatMap((r) => [r.orcaId, normalizarCaminho(r.caminho)]))
  for (const repo of repos) {
    if (!repo.id || !repo.path) continue
    const caminho = normalizarCaminho(repo.path)
    if (saida.some((p) => p.orcaId === repo.id)) continue
    const mesmaPasta = saida.find((p) => !p.orcaId && normalizarCaminho(p.caminho) === caminho)
    if (mesmaPasta) {
      mesmaPasta.orcaId = repo.id
      continue
    }
    if (fora.has(repo.id) || fora.has(caminho)) continue
    saida.push({ id: repo.id, orcaId: repo.id, origem: 'orca', nome: repo.displayName || basename(caminho), caminho: repo.path.replace(/\//g, '\\'), adicionadoEm: agora })
  }
  return saida
}

export const normalizarCaminho = (p: string): string => resolve(p).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
```

### Padrão 2: candidatas pela cauda e depois pelo arquivo inteiro (`orca/identificar.ts`)

```ts
// Só comando público do Orca e a transcrição do Claude Code (Decisão 26). Nunca escolhe entre duas.
const bate = (alvo: string, texto: string): boolean => {
  const prefixo = prefixoCortado(alvo)
  return prefixo ? texto.trimStart().startsWith(prefixo) : texto.trim() === alvo.trim()
}

export async function identificar(orca: Cli, sessao: Sessao, pista: string | null, opcoes: Opcoes = {}): Promise<CandidataDeTranscricao[]> {
  const lido = await orca<{ entries?: { kind: string; role: string; text: string }[] }>(['agent', 'read', `orca_session_id:${sessao.id}`], 15_000)
  const mensagens = (lido.entries ?? []).filter((e) => e.kind === 'message' && e.text)
  const u = mensagens.find((e) => e.role === 'user')
  const a = mensagens.findLast((e) => e.role === 'assistant')
  if (!u || !a) throw new Recusa('esta sessão ainda não tem conversa; não há o que trazer')
  const pasta = pastaDasTranscricoes(sessao.worktreeId.split('::').slice(1).join('::'), opcoes.casa)
  const candidatas: CandidataDeTranscricao[] = []
  for (const arquivo of arquivosRecentes(pasta, 500)) {
    const ultima = ultimaDoAgente(lerCauda(arquivo, 3 * 1024 * 1024))
    if (!ultima || !bate(a.text, ultima)) continue
    const mensagensDoArquivo = mensagensDoUsuario(lerTudo(arquivo))
    if (!mensagensDoArquivo.some((m) => bate(u.text, m))) continue
    candidatas.push(candidataDe(arquivo, mensagensDoArquivo[0], ultima))
  }
  // A pista do plugin só ordena: ela também precisa ter passado nos dois filtros.
  return pista ? [...candidatas.filter((c) => c.claudeSessionId === pista), ...candidatas.filter((c) => c.claudeSessionId !== pista)] : candidatas
}
```

### Padrão 3: fechar no Orca e só seguir com a confirmação (`orca/trazer.ts`)

```ts
// `ptyKilled` não confirma nada (veio false com o processo morto no passo 0). Vale a ausência nas listas.
export async function fecharNoOrca(orca: Cli, handle: string, orcaSessionId: string, deps = { esperar: pausa, agora: Date.now }): Promise<void> {
  try {
    await orca(['terminal', 'close', '--terminal', handle], 15_000)
  } catch (erro) {
    throw new Recusa(`o Orca não fechou o terminal (${(erro as Error).message}); a sessão continua no Orca`)
  }
  const limite = deps.agora() + 15_000
  while (deps.agora() < limite) {
    const { terminals } = await orca<{ terminals: { handle: string }[] }>(['terminal', 'list'])
    // Handle fora da lista é a prova; `places` vazio só confere (uma adormecida também tem places vazio).
    const { places } = await orca<{ places: unknown[] }>(['agent', 'show', `orca_session_id:${orcaSessionId}`])
    if (!terminals.some((t) => t.handle === handle) && places.length === 0) return
    await deps.esperar(500)
  }
  throw new Recusa('o Orca não confirmou o fechamento em 15 s; nada foi aberto no app')
}
```

### Padrão 4: abrir com `--resume` no app (`terminais/sessoesDoApp.ts`)

```ts
/** Sessão que estava no Orca (Decisão 27, passo 7): registro novo e o processo retomando a mesma conversa. */
trazerDoOrca(t: { projeto: Projeto; pasta: string; claudeSessionId: string; titulo: string; papel: 'conversa' | 'orquestrador'; conversa: string | null }): string {
  if (catalogo.lista().some((r) => r.claudeSessionId === t.claudeSessionId && gerente.vivo(r.id))) throw new RecusaDoApp('esta conversa já está aberta no app')
  const id = novoId()
  const registro = catalogo.criar({ id, agente: 'claude', papel: t.papel, projetoId: t.projeto.id, projeto: t.projeto.nome, pasta: t.pasta, claudeSessionId: t.claudeSessionId, titulo: t.titulo, task: null, conversa: t.conversa, orquestrador: null, worktree: null })
  iniciarProcesso(registro, argumentosDoClaude({ retomar: t.claudeSessionId }, null), false)
  return id
}
```

---

## Fluxos

```text
ADICIONAR PASTA
1. "Adicionar pasta…" (Nova conversa ou Projetos) ─▶ ponte projeto.adicionar()
2. Processo de fundo abre o seletor ─▶ normaliza ─▶ recusa repetida ou inexistente
3. Grava no orquestrador.json ─▶ registro sujo ─▶ retrato novo em menos de 1 s (SC1)
4. A tela seleciona o projeto novo; sem .git, mostra o aviso de S3

LEITURA DO ORCA (a cada 60 s, só com o Orca aberto)
repo list ─▶ mesclarComOrca(lista, repos, removidos) ─▶ grava só se mudou

TRAZER PARA O APP
1. Botão (podeTrazer pelo Estado) ─▶ sessao.prepararTrazer(id)
2. Motor: sessão fresca ─▶ podeTrazer ─▶ identificar ─▶ { candidatas, avisos }
3. Diálogo: "O terminal desta sessão será fechado no Orca e a mesma conversa será
   retomada num terminal do app, na pasta <pasta>." + avisos + candidatas se > 1
4. Confirmar ─▶ sessao.trazer(id, claudeSessionId)
5. Motor: sessão fresca ─▶ podeTrazer ─▶ tela do terminal ─▶ identificar de novo
   ─▶ ninguém no app com esse id ─▶ terminal close ─▶ espera sumir das listas
6. trazerDoOrca ─▶ claude --resume <id> ─▶ trazida gravada ─▶ conversa orq atualizada
7. Tela seleciona o terminal novo; a entrada do Orca não aparece mais
   Qualquer recusa nos passos 2 e 5 antes do close: nada mudou no Orca nem no app
```

---

## Como cada teste de aceite é verificado

| AT | Verificação |
|---|---|
| AT-S01 | Unitário: `adicionarPasta` (lista.test). Passo a passo no app com o Orca fechado: Adicionar pasta → `D:\teste-orq` → aparece em Nova conversa; abrir uma conversa nela |
| AT-S02 | Unitário: guarda grava e relê (preferencias, com pasta temporária). No app: Sair pelo ícone, abrir de novo com o Orca fechado |
| AT-S03 | Unitário: `normalizarCaminho` com maiúsculas, barras e barra final; recusa "esta pasta já está na lista" |
| AT-S04 | Unitário: `mesclarComOrca` mantém o id do Orca; `juntarSessoes` liga a sessão pelo `orcaId` (sessoes.test) |
| AT-S05 | Unitário: repo que some do `repos` continua na lista |
| AT-S06 | Unitário: removido com `orcaId` não volta em `mesclarComOrca`; estado.test com dois ciclos de `repo list`. No app: remover, esperar 60 s, reiniciar |
| AT-S07 | Unitário: `situacaoDaPasta` com pasta inexistente. No app: renomear a pasta no Explorer, abrir o app, conferir a marca e o botão desativado em Nova conversa |
| AT-S08 | Unitário: `worktrees.test` com pasta sem git devolve a mensagem nova. No app: conversa nova numa pasta sem `.git` |
| AT-S09 | estado.test: `removerProjeto` com sessão do app viva recusa |
| AT-S25 | estado.test: com tasks abertas devolve `confirmar`; com `confirmado` remove e as tasks somem do retrato; arquivos em `.claude/orq` intactos |
| AT-S10 | Aceite (`sair-do-orca.test.ts`): o teste cria uma sessão descartável no Orca (`agent launch` com pedido trivial, como no passo 0), chama `prepararTrazer` e `trazer`, confere em até 10 s: handle fora do `terminal list`, sessão do app viva com `claudeSessionId` da candidata, uma entrada no retrato. Encerra o terminal do app ao fim |
| AT-S11 | Aceite: digita no terminal do app uma pergunta sobre o código dito no Orca; confere a resposta e as linhas novas no mesmo `.jsonl` |
| AT-S12, AT-S13 | Unitário: `podeTrazer` com `working`, `waiting`, `blocked` |
| AT-S14 | estado.test com `Cli` falso: lista diz `done`, a tela lida tem o rodapé de trabalho; recusa e nenhum `terminal close` chamado |
| AT-S15 | identificar.test: zero candidatas e duas candidatas (sem escolha) recusam antes do close. Aceite: sessão descartável sem mensagem (`agent_no_transcript`) |
| AT-S16 | trazer.test com `Cli` falso: `terminal close` com erro, e handle que não some em 15 s (relógio falso); `trazerDoOrca` nunca chamado |
| AT-S17 | Unitário: `podeTrazer` com Orca fechado e com sessão fechada → desativado com o texto |
| AT-S18 | estado.test: depois de trazer o orquestrador, a conversa tem `claudeSessionId`; responder a decisão chama `digitarAviso` e nenhum `terminal send` do Orca. No app: com uma task de teste |
| AT-S19 | Unitário: aviso com a contagem de workers do Orca da task. No app: conferir o texto da confirmação |
| AT-S20, AT-S23 | Unitário: `podeTrazer` para `codex` e para worker; captura da tela com a dica |
| AT-S21 | Aceite: depois de AT-S10, `encerrarTodos` e "Retomar" abre a mesma sessão (reaproveita o aceite AT-T07) |
| AT-S22 | estado.test: adormecida sem terminal pula o close; confirmação com o aviso de P5; a trazida some do retrato mesmo com o Orca ainda listando a adormecida (Decisão 28) |
| AT-S24 | estado.test: trazer uma de três sessões do Orca não muda as outras duas no retrato. No app: enviar uma mensagem numa sessão que ficou no Orca |
| SC6 | `npm run check` em `app/` (typecheck e os testes atuais) e `npm run aceite:terminal` |

---

## Integrações

| Sistema | Tipo | Autenticação |
|---|---|---|
| Orca | CLI local pelo ponto único `cli.ts`: `repo list`, `agent list`, `agent show`, `agent read`, `terminal list`, `terminal read`, `terminal close` | Sessão local do Orca |
| Claude Code | Processo `claude.exe --resume <id>` no terminal do app; leitura de `~/.claude/projects/**/*.jsonl` | Login do Marcus |
| Windows | Seletor de pasta nativo (`dialog.showOpenDialog`) | Permissão padrão |

O app continua sem usar rede.

---

## Impacto em schema

Nenhum banco. O `orquestrador.json` muda de forma:

| Campo | Mudança | Volta atrás |
|---|---|---|
| `projetos[]` | Ganha `origem`, `orcaId`, `adicionadoEm`; projetos antigos viram `origem: 'orca'`, `orcaId = id` | A versão anterior lê `id`, `nome`, `caminho` e ignora o resto |
| `projetosRemovidos[]` | Novo: `{ orcaId, caminho }` | Ignorado pela versão anterior |
| `trazidasDoOrca[]` | Novo, até 200: `{ orcaSessionId, claudeSessionId, terminalApp, em }` | Ignorado pela versão anterior |

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Tipos | App inteiro | - | `npm run typecheck` em `app/` |
| Unitário | Lista de projetos, guarda, junção por `orcaId`, identificação (transcrições falsas numa pasta temporária: uma, nenhuma, duas, mensagem cortada, falso positivo que só cita o texto), regras de quem pode ser trazido, fechamento com `Cli` falso, motor (preparar, trazer, recusas, filtro das trazidas, remover) | `*.test.ts` ao lado de cada módulo | `vitest` (`npm run test`) |
| Aceite | AT-S10, S11, S15, S16, S21 | `app/test/aceite/sair-do-orca.test.ts` | Orca aberto e Claude Code real; o teste cria e fecha as próprias sessões no workspace do `orquestrador`, com pedidos triviais, e nunca toca em sessões que já existiam (compara `agent list` antes e depois) |
| Regressão | Etapas anteriores | testes atuais e `npm run aceite`, `npm run aceite:terminal` | `vitest` |
| Visual | Diálogo de projetos, confirmação do trazer, botão e dicas | - | Captura da janela (`ORQ_CAPTURA`) |

O aceite gasta cota: cada sessão de teste custou uma chamada curta, e a retomada recriou o cache (passo 0).

---

## Tratamento de erros

| Erro | Tratamento | Tenta de novo? |
|---|---|---|
| Seletor cancelado | Nada acontece, sem mensagem | - |
| Pasta repetida ou inexistente | Recusa com o motivo; a lista não muda | Não |
| `orquestrador.json` não grava | O app segue com a lista na memória e avisa que a mudança pode não sobreviver a reiniciar | Manual |
| Pasta do projeto sumiu | Marca "pasta não encontrada"; Nova conversa nele desativada; as tasks já lidas ficam como estavam | Sim, a cada 60 s |
| `agent read` falha ou sem transcrição | Recusa antes de fechar; a sessão continua no Orca | Manual |
| Nenhuma candidata, ou várias sem escolha | Recusa antes de fechar (AT-S15) | Manual |
| Sessão começou a trabalhar ou abriu pedido entre preparar e confirmar | Recusa com o motivo (AT-S14) | Manual, quando parar |
| `terminal close` falha ou não confirma em 15 s | Nada abre no app; "a sessão continua no Orca" (AT-S16). Se o Orca fechou mas não confirmou, a sessão some da lista do Orca e o Marcus pode tentar de novo: na segunda vez, sem terminal, ela é tratada como adormecida | Manual |
| `claude --resume` falha no terminal do app | O terminal mostra o erro do Claude Code; a sessão fica "encerrada" no app com "Retomar"; a trazida já está gravada, então não volta à lista do Orca | Manual |
| Orca fechado no meio do trazer | Mesmo tratamento do close que não confirma | Manual |

Uma falha nunca aparece como sucesso: "trazida" só é gravada depois de o terminal do app abrir.

---

## Segurança

- **Ordem fixa contra dois processos.** Nada abre no app sem a confirmação do Orca; e o app recusa abrir uma conversa que já tem terminal vivo nele.
- **Caminho só pelo diálogo nativo.** A ponte de "adicionar" não aceita caminho vindo da tela.
- **Validação na ponte.** `claudeSessionId` só como uuid; ids de projeto e sessão pelos padrões de `ipc.ts:11-12`; nome do projeto até 80 caracteres, sem quebra de linha.
- **Transcrições só lidas.** O app nunca escreve em `~/.claude/projects`; quem escreve é o Claude Code retomado.
- **Banco do Orca intocado.** A Decisão 26 não usa o banco interno.
- **CLI sem shell.** Toda chamada nova passa por `cli.ts`, com lista de argumentos.
- **Modo de permissão.** Ver Decisão 31: a sessão trazida não herda o bypass do Orca sem decisão do Marcus.

---

## Riscos e pontos ainda não testados

| Ponto | Situação | Quando resolve |
|---|---|---|
| Workspace adormecido acordado no Orca depois de trazer | Não testado (mexeria em workspace do Marcus); aviso de P5 na confirmação; a sessão reaparece na lista se ganhar terminal (Decisão 28) | Uso |
| Duas transcrições com o mesmo começo e o mesmo fim (sessão bifurcada com `--fork-session`) | Cai na escolha do Marcus (S2) | Aceite unitário |
| Formato do `agent read` mudar numa versão do Orca | Recusa por "sem conversa"; plano B: banco interno (Decisão 26) | Uso |
| Pasta com muitas transcrições grandes | Filtro pela cauda antes do arquivo inteiro; limite de 500 arquivos | Aceite |
| Custo da primeira mensagem depois de trazer | Cache recriado (243 mil tokens no passo 0) | Aceito: é o mesmo de qualquer retomada fria |
| Pista `uuidDaSessao` (`registro/projetos.ts:116`) parte de premissa falsa | Só corrige o comentário (item 15); a pista não liga nada errado, só deixa de ajudar | Build |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 23/11/2026 | Claude (worker) | Versão inicial, com o passo 0 de A-S3, A-S4 e A-S5 |

---

## Próximo passo

Resolver a Decisão 31 com o Marcus (`/workflow:iterate`), depois `/workflow:build .claude/sdd/features/DESIGN_ORQUESTRADOR_SAIR_DO_ORCA.md`.
