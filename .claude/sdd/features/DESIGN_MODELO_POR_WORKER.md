# DESIGN: Modelo por worker (U1)

> Desenho técnico da unidade U1 da frente 3: `orq.mjs worker abrir --modelo` abre o worker do Claude Code no modelo pedido, grava o modelo e o motivo, e o Fluxo e o painel da task mostram os dois.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | MODELO_POR_WORKER |
| **Data** | 24/11/2026 |
| **Autor** | Claude (worker da task `proxima-etapa-do-app-seis-frentes`) |
| **DEFINE** | [DEFINE_MODELO_POR_WORKER.md](./DEFINE_MODELO_POR_WORKER.md) (v1.0, respostas de D-009) |
| **Etapa anterior** | [DESIGN_ORQUESTRADOR_SAIR_DO_ORCA.md](./DESIGN_ORQUESTRADOR_SAIR_DO_ORCA.md). As Decisões 13 a 31 continuam valendo; as deste documento começam na 32 |
| **Repositório / Camada** | `orquestrador` / `app/` (canal de workers, sessões do app, registro, Fluxo, painel) e `plugin/skill/orq/scripts/orq.mjs`. `SKILL.md` e `references/**` são de U2 e não mudam aqui |
| **Status** | Pronto para o build |
| **Quem faz o build** | `/workflow:build` no modelo `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e o passo a passo no app |

Nenhum marcador de esclarecimento veio do DEFINE nem foi criado aqui: as escolhas técnicas que as respostas de D-009 não cobrem não perdem nada que o Marcus pediu, e estão nas Decisões 32 a 38 com a alternativa descartada.

---

## Visão geral

```text
 orquestrador (terminal do app)
   │  orq.mjs worker abrir --task t --papel P --brief b --modelo claude-haiku-5-5 --motivo-modelo "..."
   ▼
 plugin/skill/orq/scripts/orq.mjs ── worker(): repassa modelo e motivoModelo (hoje descarta)
   │  canal local {tipo:'worker', comando:'abrir', ..., modelo, motivoModelo}
   ▼
 app/src/main/canal/workers.ts ── abrir(): valida (lista fixa, Codex, motivo)  ──► recusa: nada abre, nada grava
   │  PedidoDeWorker { ..., modelo }
   ▼
 app/src/main/terminais/sessoesDoApp.ts ── abrirNovo(): catálogo.criar({..., modelo})
   │                                        argumentosDoClaude(): --session-id … --settings … <extras> --model <id> <pedido>
   │                                        retomar(): --resume <id> … <extras> --model <modelo gravado>
   ▼
 workers.ts ── registrarEvento(worker-iniciado { agente, resumo, workerApp, modelo, motivoModelo })
   │
   ▼  .claude/orq/tasks/t/eventos.jsonl
 app/src/main/registro/projetos.ts ── workersDaTask(): WorkerDaTask.modelo = { id, motivo } | null
   │
   ├─► app/src/shared/fluxo.ts ── node: titulo "claude · Haiku 5.5", dica com o id e o motivo ──► Fluxo.tsx (title=)
   └─► app/src/renderer/src/telas/PainelDaTask.tsx ── "claude  Haiku 5.5" + linha do motivo
```

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Lista de modelos | Os quatro ids aceitos, o rótulo curto de cada um e o limite do motivo; usada pelo processo de fundo (validação) e pelas telas (rótulo) | `app/src/shared/modelos.ts` (novo) |
| Script `orq.mjs` | Repassa `--modelo` e `--motivo-modelo` ao canal; ajuda com as duas opções | `plugin/skill/orq/scripts/orq.mjs` |
| Canal de workers | Valida modelo e motivo, recusa Codex com modelo, grava no evento, devolve o modelo em `listar`/`ler`/`esperar` | `app/src/main/canal/workers.ts` |
| Sessões do app | Monta a linha do `claude` com `--model`, guarda o modelo no catálogo, repassa na retomada | `app/src/main/terminais/sessoesDoApp.ts`, `catalogo.ts` |
| Registro | Lê `modelo` e `motivoModelo` do evento para `WorkerDaTask` | `app/src/main/registro/projetos.ts`, tipo em `app/src/shared/protocolo.ts` |
| Fluxo | Título do node com o modelo; dica com id e motivo | `app/src/shared/fluxo.ts`, `app/src/renderer/src/telas/Fluxo.tsx` |
| Painel da task | Modelo ao lado do agente, motivo abaixo | `app/src/renderer/src/telas/PainelDaTask.tsx`, `estilo.css` |

---

## Requisito → arquivo e função

| Req. | Arquivo | Função ou tipo que muda |
|---|---|---|
| M1 | `app/src/shared/modelos.ts` | `MODELOS_DO_CLAUDE`, `ehModeloDoClaude` (novos) |
| M1 | `app/src/main/canal/workers.ts` | `PedidoDeWorker.modelo`; `abrir` passa o modelo validado a `deps.abrirTerminal` |
| M1 | `app/src/main/terminais/sessoesDoApp.ts` | `argumentosDoClaude(sessao, pedido, modelo)`: `--model` depois de `deps.argumentosExtras()` e antes do pedido; `NovoTerminal.modelo`; `abrirNovo`; `abrirTerminal` dentro de `criarWorkers({...})` |
| M2, M3, M5, M7 (recusas) | `app/src/main/canal/workers.ts` | `modeloDoPedido(m, agente)` (nova, chamada no começo de `abrir`, antes do limite por task e da worktree) |
| M4 | `sessoesDoApp.ts` | `argumentosDoClaude` sem `--model` quando `modelo` é nulo |
| M6 (evento) | `workers.ts` | `abrir`: `registrarEvento` com `modelo` e `motivoModelo` só quando presentes |
| M6 (catálogo) | `app/src/main/terminais/catalogo.ts` | `RegistroDeSessao.modelo?: string \| null` |
| M6 (catálogo) | `sessoesDoApp.ts` | `abrirNovo`: `catalogo.criar({ ..., modelo })` |
| M7 | `app/src/shared/protocolo.ts` | `WorkerDaTask.modelo: { id: string \| null; motivo: string \| null } \| null` |
| M7 | `app/src/main/registro/projetos.ts` | `workersDaTask`: monta `modelo` nos dois ramos (app e Orca) |
| M7 | `app/src/shared/fluxo.ts` | `NodeDoFluxo.dica` (novo); `montarFluxo`: título e dica do node do worker |
| M7 | `app/src/renderer/src/telas/Fluxo.tsx` | `title={data.dica}` no lugar de `title={data.texto}` |
| M7, S2 | `app/src/renderer/src/telas/PainelDaTask.tsx` | Item do worker: rótulo do modelo com o id na dica, linha do motivo |
| M8 | `sessoesDoApp.ts` | `retomar(id)`: `argumentosDoClaude({ retomar }, null, r.modelo ?? null)` |
| M9 | `catalogo.ts`, `projetos.ts`, `sessoesDoApp.ts`, `fluxo.ts` | Campo opcional; `r.modelo ?? null`; worker do Orca sem `modelo` no evento → `WorkerDaTask.modelo = null` (sem rótulo) |
| M10 | `plugin/skill/orq/scripts/orq.mjs` | Ajuda da linha 45; lista de `worker()` (linhas 62-72) com `['modelo', 'modelo']` e `['motivo-modelo', 'motivoModelo']` |
| S1 | `workers.ts`, `sessoesDoApp.ts` | `WorkerDoApp.modelo`; `leitura(w)` devolve `modelo`; `paraWorker` preenche |

---

## Decisões

### Decisão 32: Lista fixa de ids completos, num arquivo compartilhado

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** o DEFINE pede recusa de valor fora da lista (M2). Só os ids completos foram provados na máquina do Marcus, e são eles que a transcrição grava (premissa 2 do brainstorm).

**Escolha:** `app/src/shared/modelos.ts` com `MODELOS_DO_CLAUDE = { 'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-5-5': 'Haiku 5.5', 'claude-fable-5-2': 'Fable 5.2' }`. O processo de fundo valida por ela e as telas tiram o rótulo dela.

**Motivo:** uma fonte só para validar e mostrar; o valor gravado é o mesmo que o Marcus encontra em `message.model`.

**Alternativas descartadas:**
1. Aceitar apelidos e traduzir para o id: `fable` não diz a versão, e a tradução teria de acompanhar o que o Claude Code resolve.
2. Aceitar qualquer `claude-*` por expressão regular: erro de digitação abriria um worker que morre com "There's an issue with the selected model", depois de criar worktree e evento.

**Consequências:** modelo novo da Anthropic exige mudar uma constante (e U2 atualiza o texto da skill). Aceito: são quatro valores e mudam pouco.

---

### Decisão 33: O app valida; o script só repassa

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** a validação pode morar no `orq.mjs` ou no app.

**Escolha:** `orq.mjs` só repassa os dois campos; `workers.ts` valida e recusa com a mensagem, como já faz com `--agente` e `--papel`.

**Motivo:** a lista fica num lugar só, e a recusa chega ao orquestrador pelo caminho de erro que já existe (`orq.mjs:79-81`).

**Alternativas descartadas:**
1. Validar também no script: duplica a lista num arquivo que é copiado para `~/.claude/skills/orq` e fica desatualizado até "Instalar a skill".

**Consequências:** com o `orq.mjs` instalado antigo, `--modelo` continua sendo descartado em silêncio até o Marcus reinstalar a skill (ver "Depois do build").

---

### Decisão 34: O `--model` do worker vem depois dos argumentos extras

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** a preferência `argumentosDoAgente` aceita `--model` (`app/src/main/preferencias.ts:9-23`) e, com dois `--model`, vale o último (premissa 8).

**Escolha:** `argumentosDoClaude` empurra `--model <id>` depois de `deps.argumentosExtras()` e antes do pedido.

**Motivo:** o modelo pedido para o worker vence sem mexer na preferência.

**Alternativas descartadas:**
1. Tirar `--model` dos extras quando há modelo do worker: mais código, mesmo resultado.

**Consequências:** worker sem `--modelo` segue a preferência se ela tiver `--model`; o node diz "modelo padrão", que aqui quer dizer "o que a configuração do Claude Code e do app escolherem". Hoje a preferência está vazia (`orquestrador.json` do Marcus).

---

### Decisão 35: Modelo no evento para mostrar, no catálogo para retomar

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** o node e o painel leem o worker do evento `worker-iniciado` (premissa 5); a retomada lê o catálogo (`sessoesDoApp.ts:571-578`).

**Escolha:** gravar `modelo` (e `motivoModelo`) no evento e `modelo` no `RegistroDeSessao`. A exibição usa só o evento; a retomada usa só o catálogo.

**Motivo:** cada leitor usa a fonte que já usa hoje. O evento é o que o tracker (frente 6) vai ler e vale também para workers que não são do app.

**Alternativas descartadas:**
1. Só no catálogo, lido por `workersDaTask` via `doApp.get`: o tracker teria de ler o `sessoes.json` do app, que guarda só 200 sessões.
2. Só no evento, lido na retomada: a retomada teria de achar o registro da task a partir do terminal.

**Consequências:** dois lugares com o mesmo valor, gravados no mesmo `abrir`. O catálogo é gravado antes do evento; se o evento falhar, o worker é encerrado como hoje (`workers.ts:185-188`).

---

### Decisão 36: A retomada repassa o `--model` gravado

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** pela documentação atual, `--resume` já mantém o modelo salvo, com exceções (variáveis `ANTHROPIC_DEFAULT_*`, configuração `model` igual a `haiku` ou `opusplan`, outro provedor). Nada disso vale hoje na máquina do Marcus, mas não foi provado na prática (premissa 3).

**Escolha:** `retomar(id)` passa `r.modelo ?? null` a `argumentosDoClaude`. Worker antigo, sem modelo, retoma como hoje.

**Motivo:** o modelo que o node mostra é o que roda, mesmo se o Marcus mudar a configuração `model` para `haiku` um dia.

**Alternativas descartadas:**
1. Confiar no `--resume`: a garantia depende de configuração que o app não controla.

**Consequências:** se o Marcus trocar o modelo de um worker à mão com `/model`, a retomada volta ao modelo da abertura. Aceito: trocar modelo de worker aberto está fora do escopo, e o node mostra o da abertura.

---

### Decisão 37: `WorkerDaTask.modelo` distingue padrão de desconhecido

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** M9 pede "modelo padrão" para workers do app sem modelo e nada para workers do Orca (D-009, resposta 3).

**Escolha:** `modelo: { id: string | null; motivo: string | null } | null`. Ramo do app em `workersDaTask` (evento com `workerApp`): sempre objeto, `id` nulo quando o evento não tem `modelo`. Ramo do Orca: `null`, a não ser que o evento traga `modelo`. Rótulo: `rotuloDoModelo(id)` devolve o rótulo curto da lista; id fora da lista (evento escrito à mão por `orq evento`) aparece como veio; `id` nulo vira "modelo padrão".

**Exibição:**
- Node: título `"<agente> · <rótulo>"` quando `modelo` não é nulo, senão só o agente. Dica (`title`): `"<id ou modelo padrão>: <motivo>"` na primeira linha, o texto do node na segunda.
- Painel: `<agente>` seguido do rótulo (com o id completo na dica, S2) e, havendo motivo, uma linha `worker-motivo` abaixo do resumo.

**Alternativas descartadas:**
1. Terceira linha visível no node com o motivo: o node tem altura fixa (`ALTURA_DO_NODE = 84`, `fluxo.ts:31`) e o layout do dagre depende dela; o Marcus aceitou o motivo ao passar o mouse (D-009, resposta 2, com a recomendação do brainstorm).
2. Valor-sentinela `'padrao'` em `modelo: string | null`: mistura dado com rótulo, e o tracker teria de saber do sentinela.

**Consequências:** testes atuais de `fluxo.test.ts` e `projetos.test.ts` que comparam o worker inteiro ganham o campo novo.

---

### Decisão 38: Ordem e textos das recusas

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Escolha:** `modeloDoPedido(m, agente)` roda no começo de `abrir`, logo depois de validar o agente e antes do brief, do limite por task e da worktree, e devolve `{ modelo, motivo }` ou lança `RecusaDeWorker`:

1. Codex com `m.modelo !== undefined` ou `m.motivoModelo !== undefined`: "o Codex fica no modelo padrão nesta etapa; escolher o modelo do Codex entra com as contas de provedor".
2. `m.motivoModelo !== undefined` sem `m.modelo`: "--motivo-modelo vai junto de --modelo".
3. `m.modelo !== undefined` fora da lista (inclusive `""`, que o `lerArgumentos` deixa passar): "--modelo aceita claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5 ou claude-fable-5-2".
4. Motivo vazio, com caractere de controle (quebra de linha inclusa) ou com mais de 300 caracteres: "o motivo do modelo vai numa linha só, com até 300 caracteres".

**Motivo:** a recusa vem antes de qualquer efeito (worktree, terminal, evento), como pede SC3. A comparação é com `!== undefined`, não por verdade, para `--modelo ""` ser recusado e não virar "padrão".

**Alternativas descartadas:**
1. Recusar o motivo com Codex só se vier `--modelo`: o orquestrador ficaria achando que registrou um motivo que nunca aparece.

---

## Manifesto de arquivos

Ordem de construção. Sem banco, sem dependência nova. Uma unidade só (U1), uma onda.

| # | Arquivo | Ação | Função | Agente | Depende de | Unidade | Onda | Contrato |
|---|---|---|---|---|---|---|---|---|
| 1 | `app/src/shared/modelos.ts` + `modelos.test.ts` | Criar | `MODELOS_DO_CLAUDE`, `ehModeloDoClaude`, `rotuloDoModelo`, `LIMITE_DO_MOTIVO = 300` | (geral) | - | U1 | 1 | Entrega a U2 os valores aceitos |
| 2 | `app/src/main/terminais/catalogo.ts` | Alterar | `RegistroDeSessao.modelo?: string \| null` | (geral) | - | U1 | 1 | - |
| 3 | `app/src/main/canal/workers.ts` + `workers.test.ts` | Alterar | `modeloDoPedido`; `PedidoDeWorker.modelo`; `WorkerDoApp.modelo`; evento com `modelo`/`motivoModelo`; `leitura` com `modelo` | (geral) | 1 | U1 | 1 | Entrega o evento `worker-iniciado` com `modelo` e `motivoModelo` (U2, frente 6) |
| 4 | `app/src/main/terminais/sessoesDoApp.ts` + `sessoesDoApp.test.ts` | Alterar | `argumentosDoClaude` com `modelo`; `NovoTerminal.modelo`; `abrirNovo`; `abrirTerminal`; `paraWorker`; `retomar` | (geral) | 2, 3 | U1 | 1 | - |
| 5 | `app/src/shared/protocolo.ts` | Alterar | `WorkerDaTask.modelo` | (geral) | - | U1 | 1 | - |
| 6 | `app/src/main/registro/projetos.ts` + `projetos.test.ts` | Alterar | `workersDaTask` monta `modelo` nos dois ramos | (geral) | 5 | U1 | 1 | - |
| 7 | `app/src/shared/fluxo.ts` + `fluxo.test.ts` | Alterar | `NodeDoFluxo.dica`; título e dica do worker | (geral) | 1, 5 | U1 | 1 | - |
| 8 | `app/src/renderer/src/telas/Fluxo.tsx` | Alterar | `title={data.dica}` | (geral) | 7 | U1 | 1 | - |
| 9 | `app/src/renderer/src/telas/PainelDaTask.tsx`, `app/src/renderer/src/estilo.css` | Alterar | Rótulo do modelo com o id na dica; linha `worker-motivo` | (geral) | 1, 5 | U1 | 1 | - |
| 10 | `plugin/skill/orq/scripts/orq.mjs` + `canal.test.mjs` | Alterar | Repassar `modelo` e `motivoModelo`; ajuda da linha 45 | (geral) | - | U1 | 1 | Entrega a U2 a opção `--modelo` e `--motivo-modelo` |
| 11 | `app/test/aceite/terminal.test.ts` | Alterar | AT-T08 abre o worker Eco com `--modelo claude-haiku-5-5`; novo caso com Fable; retomada do worker Haiku; conferência de `message.model` na transcrição | (geral) | 1 a 10 | U1 | 1 | - |
| 12 | `README.md` | Alterar | `worker abrir --modelo`/`--motivo-modelo`, os quatro valores e onde o modelo aparece | (geral) | 11 | U1 | 1 | - |

**Total:** 12 itens, 17 arquivos contando testes.

---

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| (geral), no modelo `claude-opus-5-5` | 1 a 12 | É a sessão de build do Marcus. Não há especialista em Electron entre os agentes do projeto, e a mudança é estreita: cada item é menor que 15 minutos, então pela regra `frota-ia` a própria sessão faz, sem Codex |

---

## Padrões de código

### Padrão 1: a lista compartilhada (`app/src/shared/modelos.ts`)

```typescript
// Modelos do Claude Code que um worker pode pedir (Decisão 32). Id completo: é o que `message.model` grava.
export const MODELOS_DO_CLAUDE = {
  'claude-opus-5-5': 'Opus 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-haiku-5-5': 'Haiku 5.5',
  'claude-fable-5-2': 'Fable 5.2'
} as const

export type ModeloDoClaude = keyof typeof MODELOS_DO_CLAUDE
export const LIMITE_DO_MOTIVO = 300

export const ehModeloDoClaude = (valor: unknown): valor is ModeloDoClaude =>
  typeof valor === 'string' && Object.hasOwn(MODELOS_DO_CLAUDE, valor)

/** Rótulo curto; id nulo é o padrão do Claude Code; id desconhecido (evento escrito à mão) aparece como veio. */
export const rotuloDoModelo = (id: string | null): string =>
  id === null ? 'modelo padrão' : ehModeloDoClaude(id) ? MODELOS_DO_CLAUDE[id] : id
```

### Padrão 2: validar antes de qualquer efeito (`workers.ts`)

```typescript
function modeloDoPedido(m: MensagemDoCanal, agente: 'claude' | 'codex'): { modelo: ModeloDoClaude | null; motivo: string | null } {
  if (agente === 'codex' && (m.modelo !== undefined || m.motivoModelo !== undefined)) {
    throw new RecusaDeWorker('o Codex fica no modelo padrão nesta etapa; escolher o modelo do Codex entra com as contas de provedor')
  }
  if (m.modelo === undefined) {
    if (m.motivoModelo !== undefined) throw new RecusaDeWorker('--motivo-modelo vai junto de --modelo')
    return { modelo: null, motivo: null }
  }
  if (!ehModeloDoClaude(m.modelo)) throw new RecusaDeWorker(`--modelo aceita ${Object.keys(MODELOS_DO_CLAUDE).join(', ')}`)
  if (m.motivoModelo === undefined) return { modelo: m.modelo, motivo: null }
  const motivo = typeof m.motivoModelo === 'string' ? m.motivoModelo.trim() : ''
  // eslint-disable-next-line no-control-regex
  if (!motivo || motivo.length > LIMITE_DO_MOTIVO || /[\x00-\x1f\x7f-\x9f]/.test(motivo)) {
    throw new RecusaDeWorker(`o motivo do modelo vai numa linha só, com até ${LIMITE_DO_MOTIVO} caracteres`)
  }
  return { modelo: m.modelo, motivo }
}

// em abrir(), logo depois de validar o agente:
const { modelo, motivo } = modeloDoPedido(m, agente)
// ...
deps.registrarEvento(vinculo.projetoCaminho, task, {
  tipo: 'worker-iniciado', ator: 'orquestrador', agente, resumo: papel, workerApp: id,
  ...(modelo ? { modelo } : {}),
  ...(motivo ? { motivoModelo: motivo } : {}),
  ...(worktree ? { worktree: worktree.caminho, branch: worktree.branch } : {})
})
```

### Padrão 3: a linha do `claude` (`sessoesDoApp.ts`)

```typescript
function argumentosDoClaude(sessao: { nova?: string; retomar?: string }, pedido: string | null, modelo: string | null): string[] {
  const args = sessao.retomar ? ['--resume', sessao.retomar] : ['--session-id', sessao.nova as string]
  if (deps.settings) args.push('--settings', deps.settings)
  args.push(...deps.argumentosExtras())
  // Depois dos extras: com dois --model, vale o último (Decisão 34).
  if (modelo) args.push('--model', modelo)
  if (pedido) args.push(pedido)
  return args
}

// retomar(id): ... argumentosDoClaude({ retomar: r.claudeSessionId }, null, r.modelo ?? null)
// conversas e orquestradores (retomarConversa, trazerDoOrca, nova conversa): passam null, como hoje.
```

### Padrão 4: o worker da task (`projetos.ts`)

```typescript
const modeloDoEvento = (e: EventoTask) => ({ id: e.dados.modelo || null, motivo: e.dados.motivoModelo || null })

// ramo do app (workerApp): sempre sabe; sem campo é o padrão.
modelo: modeloDoEvento(e),
// ramo do Orca: o app não sabe em que modelo o Orca abriu (D-009, resposta 3).
modelo: e.dados.modelo ? modeloDoEvento(e) : null,
```

---

## Fluxos

```text
1. Orquestrador roda `orq.mjs worker abrir ... --modelo claude-haiku-5-5 --motivo-modelo "..."`
   │  orq.mjs copia modelo e motivoModelo para `dados` e pede ao canal
   ▼
2. workers.ts abrir(): papel, agente, modeloDoPedido() ── recusa? volta o erro; nada foi criado
   │
   ▼
3. brief, limite por task, worktree (como hoje); deps.abrirTerminal({ ..., modelo })
   │
   ▼
4. sessoesDoApp.abrirNovo(): catálogo com modelo; `claude --session-id <uuid> --settings <g> <extras> --model claude-haiku-5-5 "<pedido>"`
   │
   ▼
5. workers.ts grava worker-iniciado { ..., modelo, motivoModelo } no eventos.jsonl da task
   │
   ▼
6. Retrato seguinte: workersDaTask lê o evento → WorkerDaTask.modelo → Fluxo e painel

Retomada: "Retomar" → sessoesDoApp.retomar(id) → `claude --resume <id> --settings <g> <extras> --model <r.modelo>`
```

---

## Como cada teste de aceite é verificado

| AT | Verificação |
|---|---|
| AT-M01 | Unitário: `workers.test` (evento com `modelo` e `motivoModelo`; `abrirTerminal` recebe `modelo`), `sessoesDoApp.test` (linha com `--model claude-haiku-5-5`), `projetos.test` e `fluxo.test` (título "claude · Haiku 5.5", dica com o motivo). Aceite real (`terminal.test.ts`, AT-T08 alterado): o worker Eco abre com `--modelo claude-haiku-5-5 --motivo-modelo "..."`; confere `aTask().workers` com o modelo e lê a transcrição `~/.claude/projects/*/<claudeSessionId>.jsonl`: toda linha `"type":"assistant"` com `message.model === 'claude-haiku-5-5'`. Passo a passo no app: abrir o Fluxo da task, passar o mouse no node, abrir o painel |
| AT-M02 | Aceite real: segundo worker Eco com `claude-fable-5-2`, mesma conferência. No app: node "claude · Fable 5.2" |
| AT-M03 | Unitário: `sessoesDoApp.test` com os quatro ids (posição do `--model`); `modelos.test` com os quatro rótulos |
| AT-M04 | Unitário: `workers.test` com `haiku`, `claude-haiku-4-5`, `gpt-5.6-sol` e `""`: `RecusaDeWorker` com a lista, `abrirTerminal`, `criarWorktree` e `registrarEvento` nunca chamados |
| AT-M05 | Unitário: `workers.test` com `agente: 'codex'` e `modelo`, e com `motivoModelo` só: recusa com o texto da Decisão 38; nada chamado |
| AT-M06 | Unitário: `workers.test` (evento sem `modelo`), `sessoesDoApp.test` (sem `--model`), `fluxo.test` ("claude · modelo padrão"). No app: conferir o painel sem linha de motivo |
| AT-M07 | Unitário: `workers.test` com motivo sem modelo, com `\n` e com 301 caracteres |
| AT-M08 | Unitário: `projetos.test` com evento antigo do app (`workerApp`, sem `modelo`) → `{ id: null, motivo: null }`; evento antigo do Orca (`dispatch`) → `null`; `fluxo.test` com os dois (título "claude · modelo padrão" e "claude"); `sessoesDoApp.test` com registro sem a chave `modelo` retomando sem `--model`. No app: abrir com o `sessoes.json` real e conferir o Quadro e o Fluxo de uma task antiga (ex.: `proxima-etapa-do-app-seis-frentes`) |
| AT-M09 | Unitário: `sessoesDoApp.test`, `retomar` de registro com `modelo: 'claude-haiku-5-5'` → `--resume <id>` e `--model claude-haiku-5-5`. Aceite real (`terminal.test.ts`): encerrar o worker Haiku, `motor.retomar(id)`, digitar uma mensagem curta, esperar a resposta e conferir a última linha `assistant` da mesma transcrição com `claude-haiku-5-5`. No app: Sair pelo ícone, abrir de novo, "Retomar" o worker |
| AT-M10 | Unitário: `sessoesDoApp.test` com `argumentosExtras: () => ['--model', 'claude-opus-5-5']` e worker em Haiku: o índice do `--model claude-haiku-5-5` é maior que o do extra |
| AT-M11 | `canal.test.mjs` (`node --test`): canal falso recebe `{ ..., modelo: 'claude-haiku-5-5', motivoModelo: 'm' }`; a saída de `orq.mjs` sem argumentos contém `--modelo` e `--motivo-modelo` |
| AT-M12 | Manual, depois do build: a faixa "A skill orq instalada é diferente da do repositório" aparece; "Instalar a skill"; abrir uma conversa nova e repetir AT-M01 pelo orquestrador |
| AT-M13 | Unitário: `workers.test`, `listar` e `esperar` devolvem `modelo` (`null` no padrão) |
| SC5 | `npm run check` em `app/`, `node --test plugin/skill/orq/scripts` e `npm run aceite:terminal` |

---

## Integrações

| Sistema | Tipo | Autenticação |
|---|---|---|
| Claude Code | Processo `claude.exe` com `--model <id>` na abertura e na retomada; leitura de `~/.claude/projects/**/*.jsonl` só no aceite | Login do Marcus |
| Canal local (`orq.mjs` ↔ app) | Mensagem JSON com dois campos novos, sem mudança de protocolo | Ficha do terminal (como hoje) |

O app continua sem usar rede.

---

## Impacto em schema

Nenhum banco.

| Objeto | Mudança | Volta atrás |
|---|---|---|
| `sessoes.json` (catálogo do app) | Sessão de worker ganha `modelo` (texto ou nulo) | A versão anterior ignora o campo e retoma sem `--model` |
| `eventos.jsonl` da task | `worker-iniciado` ganha `modelo` e `motivoModelo`, só quando passados | `registro.mjs` já aceita campos livres (`registro.mjs:35`, `:152`); a versão anterior do app ignora os dois |

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Tipos | App inteiro | - | `npm run typecheck` em `app/` |
| Unitário | Lista e rótulos; validação e recusas; linha do `claude` na abertura e na retomada; worker da task com e sem modelo, do app e do Orca; título e dica do node | `modelos.test.ts`, `workers.test.ts`, `sessoesDoApp.test.ts`, `projetos.test.ts`, `fluxo.test.ts` | `vitest` (`npm run test`) |
| Script | `orq.mjs` repassa os campos; ajuda | `canal.test.mjs` | `node --test` |
| Aceite | AT-M01, M02, M09 com o Claude Code real | `app/test/aceite/terminal.test.ts` | `npm run aceite:terminal`. Gasta cota: um worker Haiku, um Fable e uma resposta do Haiku retomado, todos com brief de resposta curta, sem ferramentas, comandos nem subagentes |
| Visual | Node com modelo e dica; painel com modelo e motivo | - | Captura da janela (`ORQ_CAPTURA`) |

---

## Tratamento de erros

| Erro | Tratamento | Tenta de novo? |
|---|---|---|
| Modelo fora da lista, Codex com modelo, motivo inválido | `RecusaDeWorker` antes de qualquer efeito; o orquestrador recebe o texto e o código de saída 1 | Manual, com o valor certo |
| `claude` recusa o modelo na hora (ex.: conta perde acesso ao Fable) | O terminal do worker mostra o erro do Claude Code e o processo sai; o worker aparece encerrado com o modelo pedido; `worker esperar` devolve `encerrado` | Manual, com outro modelo |
| Falha ao gravar o evento | Como hoje: o worker é encerrado e o orquestrador recebe a recusa (`workers.ts:185-188`) | Manual |
| Evento com `modelo` fora da lista (escrito à mão) | Mostrado como veio; nada quebra | - |
| `orq.mjs` instalado antigo | `--modelo` descartado em silêncio, o worker abre no padrão e o node diz "modelo padrão" (o Marcus vê a diferença); a faixa de skill desatualizada já aparece no app | Manual: "Instalar a skill" |

Uma falha nunca aparece como sucesso: o node mostra o que foi gravado na abertura, e um worker que o `claude` recusou aparece encerrado.

---

## Segurança

- **Nada de texto livre na linha de comando.** O modelo só passa se for um dos quatro ids; o motivo nunca vai ao `claude`, só ao evento.
- **Motivo sem caractere de controle**, uma linha, até 300 caracteres; no evento, o corte de 600 de `paraEvento` continua valendo.
- **Papel de quem pede** continua vindo da ficha do terminal (`exigirOrquestrador`), sem mudança.

---

## Depois do build: skill instalada desatualizada

O item 10 muda `plugin/skill/orq/scripts/orq.mjs`, um dos arquivos que o app compara com a cópia instalada (`app/src/main/registro/skill.ts:8`, `15-21`). Depois do build, o app mostra "A skill orq instalada é diferente da do repositório" até o Marcus clicar em **"Instalar a skill"**. Antes disso, o orquestrador que rodar `--modelo` usa o `orq.mjs` antigo, que descarta a opção em silêncio, e o worker abre no padrão. O passo a passo de conferência do build começa por "Instalar a skill" e por abrir uma conversa nova (orquestrador já aberto continua com o caminho do script instalado, que passa a ser o novo).

---

## Riscos e pontos ainda não testados

| Ponto | Situação | Quando resolve |
|---|---|---|
| Retomada no modelo certo | Documentação diz que `--resume` mantém; o desenho repassa `--model` de qualquer jeito (Decisão 36) | Aceite AT-M09 |
| `/workflow:build` e subagentes com `model` no cabeçalho rodam em outro modelo no worker | Conhecido (premissa 10); o aceite usa brief sem comando; U2 avisa o orquestrador | U2 |
| Mudança não commitada em `build.md` e `build-agent.md` (`model: claude-opus-5-5`) | Só na pasta principal; worktree de worker não a tem | Fora de U1 |
| Apelido `fable` vir a ser útil | Recusado (Decisão 32) | Se o Marcus pedir |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 24/11/2026 | Claude (worker) | Versão inicial de U1, com as respostas de D-009 |

---

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_MODELO_POR_WORKER.md`; depois, "Instalar a skill" no app e o passo a passo de conferência. U2 por `/slice` depois de U1 integrada.
