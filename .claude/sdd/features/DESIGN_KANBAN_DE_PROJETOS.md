# DESIGN: Kanban de tasks por projeto (gerenciador local)

> Desenho técnico da aba Kanban: um arquivo `kanban.json` por projeto em `<projeto>/.claude/orq/kanban/`, com formato `v: 1` validado por um módulo puro em `shared/` que também aplica as operações (criar, editar, mover, excluir, ligar conversa); o main lê, aplica e grava com troca de nome atômica, sem nunca sobrescrever um arquivo inválido; a tela fala com ele por dois IPC próprios, fora do retrato `Estado`, com atualização otimista e releitura se a gravação falhar. O arrastar usa `@dnd-kit/react` 0.5.3 com teclado. O botão "Mandar ao orquestrador" só abre a Nova conversa preenchida e com o projeto travado; quem envia é o Marcus, e o cartão grava a conversa só depois que ela abriu.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | KANBAN_DE_PROJETOS |
| **Data** | 02/12/2026 |
| **Autor** | Claude (worker da task `tela-de-kanban-de-tasks-por-projeto`, etapa define e design) |
| **DEFINE** | [DEFINE_KANBAN_DE_PROJETOS.md](./DEFINE_KANBAN_DE_PROJETOS.md) (v1.0, D-001 de 02/12/2026) |
| **Etapa anterior** | [DESIGN_ATUALIZACAO_DO_APP.md](./DESIGN_ATUALIZACAO_DO_APP.md) terminou na Decisão 115; as deste documento começam na 116 |
| **Repositório / Camada** | `orquestrador` / `app/src/shared` (formato e operações), `app/src/main` (arquivo, motor, IPC, preferências), `app/src/preload`, `app/src/renderer` (tela, componentes, CSS); uma linha no `.gitignore` da raiz |
| **Status** | Pronto para o build por unidades |
| **Reinstalar a skill** | **Não.** Nada muda em `plugin/skill/orq/` (`SKILL.md`, `orq.mjs`, `registro.mjs`) |
| **Quem faz o build** | Um worker por unidade, na ordem das ondas (manifesto), cada um com `npm run check` em `app/` |

---

## Passo 0: o que o código tem hoje

Lido em 02/12/2026 na branch `orq/tela-de-kanban-de-tasks-por-projeto/define-design` (commit `a4b1507`, v0.4.2). Cada linha citada pelo brainstorm foi conferida; as diferenças estão na coluna "Conferência".

| # | Fato | Onde | Conferência |
|---|---|---|---|
| F1 | `export type Tela = 'conversas' \| 'quadro' \| 'fluxo'`; `Navegacao = { tela; sessao; task }` | `app/src/shared/protocolo.ts:488`, `:490` | Confere |
| F2 | `TELAS` do renderer com título e tecla; o atalho do `App` procura a tela pela tecla, então a quarta entrada ganha o Ctrl+4 sem código novo | `app/src/renderer/src/estado.tsx:220-224`, `App.tsx:382-397` | Confere |
| F3 | Abas em `<nav className="abas">`, telas montadas por condição | `App.tsx:403-410`, `:422-424` | Confere |
| F4 | `TELAS` do main; `validarPreferencias` devolve `'conversas'` para tela desconhecida | `app/src/main/preferencias.ts:92`, `:144-157` (`:148`) | Confere |
| F5 | `Preferencias = { tela, sessao, task, lista, painel, vistas?, vistaPadrao?, painelAberto? }`, salva inteira com debounce de 400 ms pelo renderer | `protocolo.ts:548-557`, `estado.tsx:161-168` | Confere. Campo novo precisa entrar no objeto que o `estado.tsx` manda, senão some na próxima gravação |
| F6 | `PonteOrq` | `protocolo.ts:573+` | Confere. Padrão dos vizinhos: método com nome em português (`moverNaFila`), canal com ponto (`fila.mover`) |
| F7 | Preload expõe `ponte` por `contextBridge`; cada método é um `ipcRenderer.invoke` | `app/src/preload/index.ts:14-90` | Confere |
| F8 | `ipc.ts`: `exigir`, `texto` (limite `LIMITE_DO_TEXTO = 20_000`, `main/orca/envio.ts:18`), `ID_DE_PROJETO = /^[A-Za-z0-9_-]{1,120}$/`, `tratar()` converte `Recusa` e erros comuns em mensagem | `app/src/main/ipc.ts:17-35`, `:51-60` | Confere |
| F9 | Motor: `projetoPorId(id)` recusa projeto desconhecido; `sistema.ehPasta`; `export type Motor = ReturnType<typeof criarMotor>` | `app/src/main/estado.ts:855`, `:1014`, `:1387` | Confere |
| F10 | Vigia `fs.watch(pastaOrq, { recursive: true })` marca `registroSujo` a cada evento, sem olhar o nome do arquivo | `estado.ts:399-421` (`:409-411`) | Confere. Gravar o kanban dispararia um `recalcular` inteiro a cada ação (S2) |
| F11 | Id do projeto aleatório (`P-` + 8 hex), novo a cada "Adicionar pasta" | `app/src/main/projetos/lista.ts:121`, `:127-148` | Confere |
| F12 | `gravarJson` do `preferencias.ts` faz `mkdir -p`, temporário `.<pid>.tmp` e `renameSync`, não exportado; o do `registro.mjs` faz temporário e rename **sem** criar a pasta | `preferencias.ts:94-99`, `plugin/skill/orq/scripts/registro.mjs:148-152` | Diferença com o brainstorm, que tratava os dois como iguais: o módulo do kanban cria a pasta antes |
| F13 | `.gitignore` da raiz já ignora `*.tmp` (linha 3) e `.claude/orq/tasks/`, `.claude/orq/conversas/` (linhas 5-7); nada cobre `.claude/orq/kanban/` | `.gitignore:1-7` | Confere; o temporário da gravação nunca aparece no `git status` |
| F14 | Nova conversa: projeto, pedido e anexos em estado local; `abrir()` chama `window.orq.novaConversa(...)`, que devolve `{ conversa, sessao? }`, e então fecha a janela e navega | `app/src/renderer/src/componentes/NovaConversa.tsx:13-81` (projeto `:17-18`, pedido `:21`, `abrir` `:57-81`) | Brainstorm citava `:15-18`; o pedido está em `:21` |
| F15 | `abrirNovaConversa` é o próprio setter de um `useState(false)`; chamado só em `App.tsx` (botão e Ctrl+N) | `estado.tsx:30-31`, `:68`; `App.tsx:392`, `:414` | Confere. Mudar a assinatura é compatível se o segundo argumento for opcional |
| F16 | CSS do Quadro: `.quadro`, `.quadro-barra`, `.colunas` (grade **fixa de 6 colunas**), `.coluna-quadro`, `.contador`, `.cartoes`, `.cartao-task`; diálogo `.veu` / `.dialogo` | `app/src/renderer/src/estilo.css:3195-3300`, `:3714-3760` | Confere; o kanban precisa de um modificador para 4 colunas |
| F17 | `TaskCartao` tem `projetoId`, `andamento`, `conversa`; `ConversaSemTask` tem `id` e `projetoId`; `ROTULO_DO_ANDAMENTO` no renderer | `protocolo.ts:296-330`, `:343-355`; `renderer/src/util.ts:33` | Confere |
| F18 | `vitest` roda `src/**/*.test.ts` em ambiente node; o renderer já tem testes de módulos puros (`util.test.ts`, `componentes/Gasto.test.ts`) | `app/vitest.config.mts:7-8` | Confere: módulo `.ts` puro do renderer é testável |
| F19 | Já existe CSS importado por componente (`import '@xyflow/react/dist/style.css'`) e subpasta de componentes (`componentes/lista/`) | `telas/Fluxo.tsx:4` | Base da Decisão 125 |
| F20 | e2e `janela.spec.ts` testa as abas por Ctrl+1..3 | `app/e2e/janela.spec.ts:58-101` | Confere; fora do `check` |
| F21 | Nenhuma biblioteca de arrastar no `app/package.json` | `app/package.json:27-43` | Confere |

---

## Visão geral

```text
 Marcus na aba Kanban (Ctrl+4)
   │ escolhe projeto · + cartão · edita · "Mover para…" · arrasta (U2) · campos (U3)
   ▼
 ┌─────────────────────────────────────────────┐
 │ Renderer                                    │
 │  telas/Kanban.tsx  (seletor, 4 colunas)     │
 │  componentes/kanban/*  (coluna, cartão,     │
 │    diálogo, entregas, arrastar)             │
 │  useKanban: aplicarOperacao() otimista ─────┼──┐ mesma função pura
 └───────────────┬─────────────────────────────┘  │
                 │ window.orq.lerKanban / mudarKanban
                 ▼                                 │
 ┌─────────────────────────────────────────────┐  │
 │ Main                                        │  │
 │  ipc.ts: projetoId + validarOperacao()      │  │
 │  estado.ts (motor): projetoPorId → caminho  │  │
 │  kanban.ts: ler → aplicarOperacao() ────────┼──┘
 │            → validar → gravar atômico       │
 └───────────────┬─────────────────────────────┘
                 ▼
   <projeto>/.claude/orq/kanban/kanban.json   (fora do git; ninguém mais lê)

 U4: botão "Mandar ao orquestrador" → abrirNovaConversa(true, { projeto travado, pedido })
     → o Marcus clica "Abrir" na janela → window.orq.novaConversa (o de hoje)
     → aoAbrir(conversa) → mudarKanban({ tipo: 'ligar-conversa' })
     → etiqueta do cartão lê estado.tasks / estado.conversas pela conversa
```

O arquivo é a verdade. A tela nunca grava o kanban inteiro: manda uma operação, e o main aplica a mesma função pura sobre o que está no disco. Nada desse caminho conhece terminal, sessão, Orca ou skill.

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Formato e operações | Tipos, `validarKanban`, `validarOperacao`, `aplicarOperacao`, `cartoesDaColuna`, `mesmoCaminho`, `chipDoPrazo` (U3) | `app/src/shared/kanban.ts` (novo) |
| Ponte com o orquestrador | `pedidoDoCartao`, `andamentoDaConversa` | `app/src/shared/kanban-ponte.ts` (novo, U4) |
| Arquivo | `arquivoDoKanban`, `lerKanban`, `mudarKanban`, `ehDoKanban` (gravação atômica, nunca sobrescreve arquivo inválido) | `app/src/main/kanban.ts` (novo) |
| Motor | `lerKanban(projetoId)`, `mudarKanban(projetoId, operacao)`; vigia ignora `kanban/` | `app/src/main/estado.ts` |
| IPC | `kanban.ler`, `kanban.mudar` | `ipc.ts`, `preload/index.ts`, `protocolo.ts` (`PonteOrq`) |
| Registro da tela | `'kanban'` em `Tela`, nas duas `TELAS`, na montagem do `App`, preferência `kanbanProjeto` | `protocolo.ts`, `estado.tsx`, `preferencias.ts`, `App.tsx` |
| Tela | Barra com seletor de projeto, quatro colunas, provedor do contexto do kanban | `app/src/renderer/src/telas/Kanban.tsx` (novo) |
| Estado da tela | `useKanban(projeto)`: leitura, operação otimista, releitura em falha; contexto `useKanbanAtual()` | `app/src/renderer/src/componentes/kanban/useKanban.ts` (novo) |
| Coluna, cartão, diálogo | Cabeçalho com contador e "+", lista; cartão enxuto com "Mover para…"; diálogo de detalhe e edição | `componentes/kanban/ColunaDoKanban.tsx`, `CartaoDoKanban.tsx`, `DialogoDoCartao.tsx` (novos) |
| Arrastar (U2) | `DragDropProvider`, `useSortable` por cartão, coluna soltável; tradução do evento em operação `mover` | `telas/Kanban.tsx`, `ColunaDoKanban.tsx`, `componentes/kanban/arrastar.ts` e `arrastar.css` (novos) |
| Entregas (U3) | Checklist editável no diálogo | `componentes/kanban/Entregas.tsx` (novo) |

---

## Requisito → arquivo e função

| Req. | Arquivo | Função ou tipo |
|---|---|---|
| M1 | `protocolo.ts`, `renderer/src/estado.tsx`, `main/preferencias.ts`, `App.tsx` | `Tela` + `'kanban'`; `TELAS` + `{ tela: 'kanban', titulo: 'Kanban', tecla: '4' }` nos dois lados; `{estado && nav.tela === 'kanban' && <Kanban />}` (Decisão 121) |
| M2, S1 | `telas/Kanban.tsx`, `estado.tsx`, `preferencias.ts`, `shared/kanban.ts` | Seletor sobre `estado.projetos`; `kanbanProjeto` (caminho) nas preferências; `mesmoCaminho` para achar o projeto atual pelo caminho guardado (Decisão 117) |
| M3, S3, M16 | `shared/kanban.ts`, `ColunaDoKanban.tsx` | `COLUNAS_DO_KANBAN`; `cartoesDaColuna(kanban, coluna)`; contador no cabeçalho; frase de coluna vazia; nenhuma regra de esconder entregues |
| M4, S4 | `shared/kanban.ts`, `DialogoDoCartao.tsx`, `CartaoDoKanban.tsx` | Operações `criar`, `editar`, `excluir`; `Markdown` de `componentes/basicos.tsx` no detalhe; datas no rodapé do diálogo |
| M5 | `shared/kanban.ts`, `CartaoDoKanban.tsx` | Operação `mover` com `posicao: null` (fim da coluna); menu "Mover para…" com as outras três colunas |
| M6 | `main/kanban.ts`, `estado.ts`, `estado.test.ts` | `kanban.ts` não importa nada de terminais, envio, canal nem Orca; teste do motor confere que `mudarKanban` não chama `app.novaConversa` nem o Orca |
| M7, SC4 | `main/kanban.ts`, `.gitignore` | `arquivoDoKanban(caminho) = join(pastaOrq(caminho), 'kanban', 'kanban.json')`; linha `.claude/orq/kanban/` (Decisões 116, 117) |
| M8 | `main/kanban.ts` | Leitura no disco a cada abertura da aba e troca de projeto |
| M9, SC6 | `main/kanban.ts`, `shared/kanban.ts` | `lerKanban` devolve `erro` para JSON quebrado, formato inválido ou `v` > 1; `mudarKanban` recusa sem gravar quando a leitura tem erro (Decisão 118) |
| M10, M11 | `telas/Kanban.tsx`, `ColunaDoKanban.tsx`, `arrastar.ts` | `DragDropProvider` com sensores padrão (ponteiro e teclado) e ponteiro só depois de 8 px; `useSortable({ id, index, group: coluna, type: 'cartao', accept: 'cartao' })`; `operacaoDoArraste(source)` → `mover` com `coluna` e `posicao` (Decisão 120) |
| M12 | `useKanban.ts` | Aplica a operação na tela antes do IPC; na resposta, troca pelo kanban gravado; na falha, relê o arquivo e avisa (Decisão 119) |
| M13 | `shared/kanban.ts`, `CartaoDoKanban.tsx`, `DialogoDoCartao.tsx`, `Entregas.tsx` | Campos opcionais `entregas`, `prioridade`, `etiquetas`, `prazo`; `progressoDasEntregas`, `chipDoPrazo(prazo, hoje)` |
| M14 | `shared/kanban-ponte.ts`, `renderer/src/estado.tsx`, `NovaConversa.tsx`, `CartaoDoKanban.tsx` | `pedidoDoCartao(cartao)`; `abrirNovaConversa(true, { projetoId, pedido, aoAbrir })`; janela com projeto travado (Decisão 122) |
| M15 | `shared/kanban.ts`, `shared/kanban-ponte.ts`, `CartaoDoKanban.tsx` | Operação `ligar-conversa`; `andamentoDaConversa(tasks, conversas, projetoId, conversa)`; etiqueta com `ROTULO_DO_ANDAMENTO` (Decisão 123) |
| M17 | todos os `*.test.ts` do manifesto | vitest em `shared/`, `main/` e módulos puros do renderer |
| S2 | `main/kanban.ts`, `estado.ts` | `ehDoKanban(nome)`; o vigia de `vigiar()` não marca `registroSujo` para eventos dentro de `kanban/` (Decisão 124) |

---

## Decisões

### Decisão 116: Um arquivo `kanban.json` por projeto, formato `v: 1`

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 02/12/2026 |

**Contexto:** D-001 (pergunta 3): gravado em `<projeto>/.claude/orq/kanban/`, fora do git. M9 pede que nada se perca; M11, que a ordem fique gravada.

**Escolha:** `<projeto>/.claude/orq/kanban/kanban.json`, um arquivo só, com o kanban inteiro. Tipos em `app/src/shared/kanban.ts`:

```ts
export const VERSAO_DO_KANBAN = 1
export const COLUNAS_DO_KANBAN = ['ideias', 'a-fazer', 'fazendo', 'entregue'] as const
export type ColunaDoKanban = (typeof COLUNAS_DO_KANBAN)[number]
export const TITULO_DA_COLUNA: Record<ColunaDoKanban, string> = {
  ideias: 'Ideias', 'a-fazer': 'A fazer', fazendo: 'Fazendo', entregue: 'Entregue'
}

export type Prioridade = 'alta' | 'media' | 'baixa'                 // U3
export type Entrega = { id: string; texto: string; feita: boolean }  // U3

export type CartaoDoKanban = {
  id: string              // 'K-' + 8 hex, único no arquivo
  titulo: string          // 1 a 200 caracteres, sem quebra de linha, sem espaço nas pontas
  descricao: string       // markdown, até 20 000 caracteres (o limite do pedido da Nova conversa)
  coluna: ColunaDoKanban
  ordem: number           // posição na coluna: 0, 1, 2… regravada a cada operação
  criadoEm: string        // ISO
  editadoEm: string       // ISO
  movidoEm: string        // ISO; igual a criadoEm até o primeiro movimento
  // U3, todos opcionais (ausente = vazio)
  entregas?: Entrega[]    // até 100; id 'E-' + 6 hex; texto 1 a 300
  prioridade?: Prioridade | null
  etiquetas?: string[]    // até 10; cada uma 1 a 30 caracteres; sem repetir (sem diferenciar maiúsculas)
  prazo?: string | null   // 'AAAA-MM-DD', data que existe no calendário
  // U4, opcional
  conversa?: { id: string; em: string } | null   // id /^C-[a-z0-9]{4,12}$/ (o mesmo do ipc.ts)
}

export type Kanban = { v: 1; cartoes: CartaoDoKanban[] }   // até 2000 cartões
```

Exemplo gravado:

```json
{
  "v": 1,
  "cartoes": [
    {
      "id": "K-3f9a02c1",
      "titulo": "Revisar a tela de login",
      "descricao": "O botão some em **telas pequenas**.",
      "coluna": "ideias",
      "ordem": 0,
      "criadoEm": "2026-12-02T14:03:11.120Z",
      "editadoEm": "2026-12-02T14:05:40.002Z",
      "movidoEm": "2026-12-02T14:03:11.120Z",
      "entregas": [{ "id": "E-a1b2c3", "texto": "Medir em 1280 px", "feita": true }],
      "prioridade": "alta",
      "etiquetas": ["tela"],
      "prazo": "2026-12-05",
      "conversa": null
    }
  ]
}
```

**Regras de validação** (`validarKanban(valor): Kanban`, lança `ErroDoKanban` com a frase do problema e o índice do cartão):
- Raiz objeto; `v` número; `v > 1` lança `ErroDeVersaoDoKanban` ("gravado por uma versão mais nova do app"); `v` diferente de 1 e não maior também é erro.
- `cartoes` lista, cada cartão com os campos obrigatórios acima e os opcionais conferidos quando existem; `id` único.
- **Campos desconhecidos são mantidos** (no cartão e na raiz), copiados como vieram: um app mais velho, com o mesmo `v`, nunca apaga o campo que um mais novo gravou (U3 e U4 acrescentam campos sem trocar `v`).
- Normaliza a ordem: cartões de cada coluna ordenados por `ordem`, depois `criadoEm`, depois `id`, e renumerados 0, 1, 2… O arquivo só é regravado numa operação, nunca por ser lido.
- Arquivo inexistente = `{ v: 1, cartoes: [] }`, sem criar nada no disco até a primeira operação.

**Por quê:** um arquivo só deixa cada operação atômica (uma troca de nome); com centenas de cartões o arquivo fica em dezenas de KB, e só o app grava (A-K2). A pasta `kanban/` (e não um `kanban.json` solto em `.claude/orq/`) é a unidade que entra no `.gitignore` e no filtro do vigia (Decisão 124), e dá lugar a arquivos futuros sem nova linha de ignore.

**Alternativas rejeitadas:**
1. Um arquivo por cartão (como `tasks/<slug>/task.json`): mover e reordenar gravaria vários arquivos por gesto, sem atomicidade entre eles; o problema que a Decisão 64 contornou com ordem fracionária não existe aqui, porque não há outro escritor.
2. Ordem fracionária (média entre vizinhas, Decisão 64): só se paga quando se quer gravar um arquivo por movimento; com o arquivo inteiro, inteiros renumerados são mais simples de ler e de testar.
3. Gravar no `orquestrador.json` do app: amarraria o kanban ao id `P-` e à máquina (pergunta 3 (c), não escolhida).

**Consequências:** editar o arquivo à mão com o app aberto vale na próxima leitura (abrir a aba ou trocar de projeto); uma operação feita na tela antes disso parte do disco, não da tela, então a edição manual não se perde, mas a tela pode mostrar por um instante o estado antigo.

---

### Decisão 117: O kanban é ligado à pasta do projeto, não ao id `P-`

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 02/12/2026 |

**Contexto:** o id do projeto é aleatório e muda quando a pasta é removida e adicionada de novo (F11). M7 pede que o kanban reapareça nesse caso.

**Escolha:**
- **O arquivo mora dentro da pasta do projeto**, então a ligação com o projeto é o próprio caminho: o `kanban.json` não guarda id nem nome de projeto.
- **A ponte recebe o `projetoId`** (validado por `ID_DE_PROJETO`, como todos os IPC do app) e o motor resolve o caminho na hora com `projetoPorId(id).caminho`. Assim a tela nunca manda um caminho para o main gravar (o main só grava dentro de pastas que já estão na lista de projetos).
- **A preferência guarda o caminho**, não o id: `Preferencias.kanbanProjeto?: string | null`. A tela acha o projeto atual com `estado.projetos.find((p) => mesmoCaminho(p.caminho, kanbanProjeto))`. `mesmoCaminho(a, b)` em `shared/kanban.ts`: troca `/` por `\`, tira separadores do fim e compara sem diferenciar maiúsculas (Windows). Sem achar (pasta removida da lista), vale a regra do S1.
- `validarPreferencias` aceita `kanbanProjeto` quando é texto de 1 a 1000 caracteres sem `\r`, `\n` nem `\t`; senão `null` (mesma régua de `logoValido`, `lista.ts:30`).

**Alternativas rejeitadas:**
1. A tela mandar o caminho no IPC: o main teria de validar que o caminho é de um projeto cadastrado; dá o mesmo resultado com mais superfície.
2. Guardar o id `P-` na preferência: depois de remover e adicionar a pasta, a aba abriria em outro projeto.

---

### Decisão 118: Operações puras compartilhadas; o main lê, aplica, valida e grava; arquivo inválido não é tocado

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 02/12/2026 |

**Contexto:** M9 (nunca perder o gravado), M12 (otimista com volta), e a regra do projeto de lógica testável fora do React.

**Escolha:** em `shared/kanban.ts`:

```ts
export type OperacaoDoKanban =
  | { tipo: 'criar'; id: string; coluna: ColunaDoKanban; titulo: string; descricao?: string }
  | { tipo: 'editar'; id: string; campos: CamposEditaveis }
  | { tipo: 'mover'; id: string; coluna: ColunaDoKanban; posicao: number | null }  // null = fim
  | { tipo: 'excluir'; id: string }
  | { tipo: 'ligar-conversa'; id: string; conversa: string }                         // U4

// U1: titulo, descricao. U3 acrescenta entregas, prioridade, etiquetas, prazo.
export type CamposEditaveis = Partial<Pick<CartaoDoKanban, 'titulo' | 'descricao' | 'entregas' | 'prioridade' | 'etiquetas' | 'prazo'>>

export function validarOperacao(valor: unknown): OperacaoDoKanban          // lança ErroDoKanban
export function aplicarOperacao(k: Kanban, op: OperacaoDoKanban, agora: string): Kanban  // pura; valida o resultado
export function novoIdDeCartao(): string                                   // 'K-' + 8 hex por crypto.getRandomValues
```

- `criar`: o `id` vem da tela (gerado com `crypto.getRandomValues`, que existe no renderer e no Node), para o cartão otimista ter o mesmo id do gravado; id repetido é recusado. Entra no **fim** da coluna; `criadoEm = editadoEm = movidoEm = agora`.
- `editar`: só os campos de `CamposEditaveis`; `editadoEm = agora`. Os campos são validados pelas mesmas regras do arquivo. Em U1, `validarOperacao` recusa as chaves de U3 ("campo desconhecido"); U3 as libera.
- `mover`: tira o cartão da coluna de origem, insere na de destino na `posicao` (índice final na coluna de destino, já sem o cartão; maior que o tamanho vira fim; `null` vira fim); renumera as duas colunas; `movidoEm = agora` só quando a coluna ou a posição mudou (soltar no mesmo lugar não grava nada: `aplicarOperacao` devolve o mesmo objeto e o main não escreve).
- `excluir`: tira e renumera.
- `ligar-conversa` (U4): `conversa = { id, em: agora }`; não muda `coluna` (D-001, pergunta 8).
- Cartão inexistente: `ErroDoKanban('o cartão não existe mais; a tela foi atualizada')`.

Em `main/kanban.ts`:

```ts
export type LeituraDoKanban =
  | { arquivo: string; kanban: Kanban; erro: null }
  | { arquivo: string; kanban: null; erro: string }

export function arquivoDoKanban(caminhoDoProjeto: string): string
export function lerKanban(caminhoDoProjeto: string): LeituraDoKanban
export function mudarKanban(caminhoDoProjeto: string, op: OperacaoDoKanban, agora = new Date().toISOString()): Kanban
export function ehDoKanban(nomeRelativo: string | null | undefined): boolean
```

- `lerKanban`: sem arquivo → kanban vazio; arquivo maior que 5 MB, JSON quebrado ou `validarKanban` lançando → `erro` com a frase e o caminho ("o arquivo do kanban não pôde ser lido (<arquivo>): <motivo>").
- `mudarKanban`: `lerKanban`; com `erro`, lança `ErroDoKanban` com a mesma frase **e não grava** (o `tratar()` do `ipc.ts` devolve a mensagem à tela; `kanban.ts` não importa `Recusa` de `orca/envio`, para não depender de nada do caminho das conversas); senão `aplicarOperacao`; se o resultado é o mesmo objeto, devolve sem gravar; senão `mkdirSync(dirname, { recursive: true })` e `gravarJson` do `registro.mjs` (temporário `.<pid>.tmp` + `renameSync`, F12), e devolve o kanban gravado.
- Tudo síncrono no processo principal: duas operações nunca se intercalam, então não há corrida entre gravações do próprio app.

**Por quê:** a mesma função roda na tela (otimista) e no main (verdade), então o que a tela mostra antes da resposta é o que o main vai gravar; o main sempre parte do disco, então uma tela atrasada não apaga nada; e o arquivo que o app não entende nunca é sobrescrito.

**Alternativas rejeitadas:**
1. `kanban.gravar(kanbanInteiro)` vindo da tela: uma tela com estado velho sobrescreveria mudanças (edição manual, outra janela futura); validar a substituição inteira é mais difícil que validar uma operação.
2. Renomear o arquivo inválido para `.invalido` e começar outro: esconde do Marcus o problema e cria um segundo arquivo para ele juntar à mão.

**Consequências:** U3 e U4 mudam `shared/kanban.ts` (campos e operação), não o main nem o `ipc.ts`, porque o IPC valida pela `validarOperacao` compartilhada.

---

### Decisão 119: Dois IPC próprios, fora do retrato `Estado`; otimista com releitura na falha

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 02/12/2026 |

**Contexto:** restrição do DEFINE: o kanban não entra no retrato reenviado a cada mudança de terminal. M12 pede volta na falha.

**Escolha:** dois métodos, nos quatro lugares de todo IPC (F6 a F9):

| Lugar | `lerKanban` | `mudarKanban` |
|---|---|---|
| `PonteOrq` (`protocolo.ts`) | `lerKanban(projetoId: string): Promise<LeituraDoKanban>` | `mudarKanban(projetoId: string, operacao: OperacaoDoKanban): Promise<Kanban>` |
| `preload/index.ts` | `ipcRenderer.invoke('kanban.ler', { projetoId })` | `ipcRenderer.invoke('kanban.mudar', { projetoId, operacao })` |
| `main/ipc.ts` | `exigir(ID_DE_PROJETO.test(projetoId))`; `motor.lerKanban(projetoId)` | o mesmo, mais `validarOperacao(dados.operacao)` (o `ErroDoKanban` vira `Recusa` com a mesma frase); `motor.mudarKanban(projetoId, operacao)` |
| Motor (`main/estado.ts`) | `projetoPorId`; pasta inexistente → `Recusa('a pasta deste projeto não foi encontrada (<caminho>)')` (a frase da Nova conversa); `kanban.lerKanban(caminho)` | o mesmo, depois `kanban.mudarKanban(caminho, operacao)`; não marca `registroSujo`, não chama `apressar` nem `recalcular` |

`LeituraDoKanban`, `Kanban` e `OperacaoDoKanban` são exportados por `shared/kanban.ts` e importados como tipo em `protocolo.ts`.

Na tela, `useKanban(projeto: ProjetoNaTela | null)` em `componentes/kanban/useKanban.ts`:
- Lê ao montar e quando o projeto muda (`lerKanban`); guarda `{ arquivo, kanban, erro, carregando }`.
- `mudar(op)`: se há `erro` de leitura, avisa e não chama o main; senão aplica `aplicarOperacao(kanban, op, agora)` no estado da tela, chama `mudarKanban` e:
  - na resposta, troca o estado pelo kanban devolvido **se nenhuma outra operação foi disparada depois** (contador de geração); senão espera a última;
  - na falha, relê o arquivo (`lerKanban`) e mostra `avisar(<motivo>, 'erro')`. "Voltar" é mostrar o que está no disco, que é o estado verdadeiro depois de uma gravação que não aconteceu.
- Exporta `KanbanContexto` e `useKanbanAtual()` para cartão e diálogo pegarem `{ projeto, kanban, mudar }` sem passar por propriedades (U3 e U4 mexem no cartão e no diálogo sem tocar na coluna).

**Alternativas rejeitadas:**
1. Pôr o kanban no `Estado`: reenviado a cada mudança de terminal (várias vezes por segundo com agentes trabalhando), para um dado que só muda quando o Marcus mexe.
2. Desfazer a operação otimista localmente na falha: correto só se nenhuma outra operação tiver sido aplicada depois; reler é sempre correto.

---

### Decisão 120: Arrastar com `@dnd-kit/react` 0.5.3 (e `@dnd-kit/dom` 0.5.3), versão fixa

| Atributo | Valor |
|---|---|
| **Status** | Aceita (premissa P1 a confirmar no build de U2) |
| **Data** | 02/12/2026 |

**Contexto:** D-001 (pergunta 7): `@dnd-kit`, com teclado, e o "Mover para…". O app usa React ^19.3.1 e Electron 45 (F21). O Flow usa `@dnd-kit/core` ^6.3.1 (só troca de coluna, sem reordenar).

**O que foi conferido (02/12/2026):**
- Context7 `/websites/dndkit`: `@dnd-kit/react` é o adaptador React da versão nova (núcleo `@dnd-kit/dom`); o guia de migração troca `@dnd-kit/core` + `@dnd-kit/sortable` por `@dnd-kit/react` (+ `@dnd-kit/helpers`). Listas múltiplas: `useSortable({ id, index, group, type, accept })` de `@dnd-kit/react/sortable`, `DragDropProvider` com `onDragStart`/`onDragEnd`, e no fim `isSortable(source)` dá `initialGroup`, `group`, `initialIndex`, `index`; o guia "Multiple lists without the move helper" resolve tudo só com isso. O `DragDropProvider` traz `PointerSensor` e `KeyboardSensor` por padrão; o ponteiro se configura com `PointerActivationConstraints.Distance({ value: 8 })` importado de `@dnd-kit/dom`, mantendo o sensor de teclado.
- `npm view` (02/12/2026): `@dnd-kit/react` **0.5.3** (publicado em 31/10/2026), `peerDependencies: { react: '^18.0.0 || ^19.0.0', 'react-dom': '^18.0.0 || ^19.0.0' }`, dependências `@dnd-kit/dom`, `@dnd-kit/state`, `@dnd-kit/abstract` ^0.5.3. `@dnd-kit/core` 6.3.1, `peerDependencies: react >=16.8.0`, sem publicação desde 05/12/2024.

**Escolha:** `@dnd-kit/react` e `@dnd-kit/dom`, ambos com **versão exata `0.5.3`** em `dependencies` do `app/package.json` (sem `^`: a série 0.x pode quebrar em versão menor). `@dnd-kit/dom` entra explícito porque o código importa dele (`PointerSensor`, `PointerActivationConstraints`); depender de um pacote transitivo sem declarar é frágil. **Sem `@dnd-kit/helpers`**: o `move` dele é para estado em forma de mapa de listas; aqui o estado é o arquivo, e a operação `mover` (Decisão 118) já faz o trabalho.

Uso (U2):

```tsx
// telas/Kanban.tsx
<DragDropProvider
  sensors={(padrao) => [
    ...padrao.filter((s) => s !== PointerSensor),
    PointerSensor.configure({ activationConstraints: [new PointerActivationConstraints.Distance({ value: 8 })] })
  ]}
  onDragEnd={(evento) => {
    if (evento.canceled) return                     // Esc: nada foi aplicado ao estado; o cartão volta
    const op = operacaoDoArraste(evento.operation.source)
    if (op) mudar(op)                               // a mesma operação otimista do "Mover para…"
  }}
>
  …colunas…
</DragDropProvider>

// componentes/kanban/ColunaDoKanban.tsx
const { ref } = useSortable({ id: cartao.id, index, group: coluna, type: 'cartao', accept: 'cartao' })
// a <ul> da coluna também é soltável (useDroppable, id = coluna, accept 'cartao') para a coluna vazia
```

`operacaoDoArraste(source)` em `componentes/kanban/arrastar.ts` (puro, testado): devolve `null` se `source` não é sortable, se faltam grupos, ou se `initialGroup === group && initialIndex === index`; senão `{ tipo: 'mover', id: source.id, coluna: group, posicao: index }`. O `index` final do sortable é exatamente a `posicao` da Decisão 118 (índice na coluna de destino, sem o próprio cartão).

**Por quê:** é a versão da família que declara React 19 e é a mantida; reordenar dentro e entre colunas sai do mesmo evento; teclado vem por padrão. O Flow usa `@dnd-kit/core`, mas só para trocar de coluna e num React que não é o 19.3.

**Alternativas rejeitadas:**
1. `@dnd-kit/core` 6.3.1 + `@dnd-kit/sortable`: funciona com React 19 pelo peer aberto, mas é a API antiga, sem publicação há um ano; fica como plano B se P1 falhar (o contrato `mover` não muda).
2. Arrastar nativo do HTML5: sem teclado e com reordenar à mão (pergunta 7 (b), não escolhida).

**Consequências:** a única dependência nova do app. O "Mover para…" de U1 continua sendo o caminho garantido sem mouse.

---

### Decisão 121: Registro da tela nos cinco lugares e a preferência do projeto

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 02/12/2026 |

**Escolha:**

| # | Lugar | Mudança |
|---|---|---|
| 1 | `app/src/shared/protocolo.ts:488` | `export type Tela = 'conversas' \| 'quadro' \| 'fluxo' \| 'kanban'`; `Preferencias.kanbanProjeto?: string \| null` (`:548-557`) |
| 2 | `app/src/renderer/src/estado.tsx:220-224` | `{ tela: 'kanban', titulo: 'Kanban', tecla: '4' }` no fim de `TELAS` (aba e Ctrl+4 pelo atalho existente, F2). No mesmo arquivo: estado `kanbanProjeto` lido das preferências na carga, exposto no contexto com `escolherProjetoDoKanban(caminho)`, e incluído no objeto do `salvarPreferencias` (`:161-168`), senão a gravação seguinte o apagaria (F5) |
| 3 | `app/src/main/preferencias.ts:92` | `const TELAS: Tela[] = ['conversas', 'quadro', 'fluxo', 'kanban']`; `validarPreferencias` (`:144-157`) lê `kanbanProjeto` (Decisão 117) |
| 4 | `app/src/renderer/src/telas/Kanban.tsx` (novo) e `App.tsx:422-424` | `{estado && nav.tela === 'kanban' && <Kanban />}` |
| 5 | `app/src/renderer/src/estilo.css` | Seção "Kanban" no fim do arquivo (Decisão 125) |

Mais o e2e `app/e2e/janela.spec.ts:58-101`, que ganha o passo Ctrl+4 → aba "Kanban" selecionada (fora do `check`, roda no `npm run e2e`).

`Navegacao` não ganha campo: o projeto do kanban é preferência da aba, não navegação (a aba Conversas continua dona de `sessao` e `task`).

---

### Decisão 122: "Mandar ao orquestrador" só abre a Nova conversa preenchida

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 02/12/2026 |

**Contexto:** D-001 (perguntas 1 e 8). M6: nada dispara agente sem clique do Marcus no botão da janela. Hoje a Nova conversa só abre vazia (F14, F15).

**Escolha:**
- `estado.tsx`: o estado vira `novaConversa: InicioDaNovaConversa | null`, com

  ```ts
  export type InicioDaNovaConversa = {
    projetoId?: string           // projeto escolhido e travado no seletor
    pedido?: string              // texto inicial, editável
    aoAbrir?: (conversa: string) => void   // chamado depois que window.orq.novaConversa respondeu
  }
  ```

  `novaConversaAberta = novaConversa !== null` continua exposto; `abrirNovaConversa(aberta: boolean, inicio?: InicioDaNovaConversa)` mantém as chamadas de hoje (`App.tsx:392`, `:414`) sem mudança.
- `NovaConversa.tsx`: com `inicio.projetoId`, o `useState` do projeto começa nele, o `<select>` fica `disabled` com a dica "Projeto do kanban" e o "Adicionar pasta" some; com `inicio.pedido`, o `useState` do pedido começa nele (editável). Em `abrir()`, depois de `window.orq.novaConversa(...)` responder e **antes** de fechar a janela e navegar, chama `inicio.aoAbrir?.(conversa)`. Nada mais muda: mesmo gasto padrão, mesmo bloqueio, mesmo IPC `conversa.nova`.
- `CartaoDoKanban.tsx`: botão "Mandar ao orquestrador" (ícone `Send` do `lucide-react`) que chama só `abrirNovaConversa(true, { projetoId: projeto.id, pedido: pedidoDoCartao(cartao), aoAbrir: (c) => mudar({ tipo: 'ligar-conversa', id: cartao.id, conversa: c }) })`. Desligado com a pasta do projeto inexistente.
- `pedidoDoCartao(cartao)` em `shared/kanban-ponte.ts`: o título na primeira linha; uma linha em branco; a descrição; se houver, "Entregas:" com `- [x]`/`- [ ]`; se houver, "Prioridade: alta", "Prazo: 05/12/2026", "Etiquetas: bug, tela"; cortado em 20 000 caracteres (`LIMITE_DO_TEXTO`).
- Mandar de novo um cartão que já tem conversa é permitido; a conversa nova substitui a anterior no cartão.

**Por quê:** a Nova conversa é o único gatilho que existe (F14); reaproveitá-la mantém as travas de hoje (skill instalada, pasta existente, modo de gasto) e deixa o clique final com o Marcus. O cartão só grava a conversa que de fato abriu.

**Alternativas rejeitadas:**
1. O botão chamar `window.orq.novaConversa` direto: dispara o orquestrador sem a janela (contra M6).
2. Passar o id do cartão ao `conversa.nova` e o main ligar: muda um IPC que funciona e mistura o kanban no motor de conversas. Ligar pela tela usa a operação de sempre; se a ligação falhar, a conversa existe e o aviso diz que o cartão não guardou.

**Consequências:** com o kanban desmontado quando a conversa abre (a Nova conversa navega para Conversas quando há sessão), o `mudarKanban` chamado pelo `aoAbrir` ainda grava; a atualização de estado de um componente desmontado é ignorada pelo React, e a aba relê o arquivo quando volta.

---

### Decisão 123: A etiqueta de andamento vem do retrato, pela conversa

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 02/12/2026 |

**Contexto:** M15; com a fila (frente 5), uma conversa pode ter várias tasks.

**Escolha:** `andamentoDaConversa(tasks, conversas, projetoId, conversa)` em `shared/kanban-ponte.ts`, sobre `estado.tasks` e `estado.conversas` que a tela já recebe:

| Situação | Devolve | Rótulo na etiqueta |
|---|---|---|
| Há tasks com `projetoId` e `conversa` iguais | O andamento mais urgente entre elas, nesta ordem: `esperando`, `a-confirmar`, `em-andamento`, `na-fila`, `parada`, `concluida`; e o número de tasks | `ROTULO_DO_ANDAMENTO[andamento]`, mais "· 3 tasks" quando passa de uma |
| Sem task, e a conversa está em `estado.conversas` | `'sem-task'` | "Sem task ainda" |
| Nenhum dos dois (retrato ainda não chegou, ou a conversa saiu do registro) | `'nao-encontrada'` | "Conversa C-xxxxxx" |

A etiqueta usa as classes de etiqueta existentes (`.etiqueta`, `.etiqueta.atencao` para `esperando` e `a-confirmar`, `.etiqueta.ok` para `concluida`) e, ao clicar, leva à tela Conversas na sessão do orquestrador quando ela existe (`irPara({ tela: 'conversas', sessao })`). O cartão não muda de coluna (D-001, pergunta 8).

**Por quê:** o dado já está na tela e é atualizado pelo motor; nenhum IPC novo nem leitura do registro pelo kanban.

---

### Decisão 124: O vigia do registro ignora a pasta `kanban`

| Atributo | Valor |
|---|---|
| **Status** | Aceita (premissa P3 a conferir no build de U1) |
| **Data** | 02/12/2026 |

**Contexto:** S2 e F10: cada gravação do kanban marcaria `registroSujo` e faria o motor reler o registro de todos os projetos.

**Escolha:** em `vigiar()` (`estado.ts:409`), o ouvinte passa a receber o nome: `watch(pasta, { recursive: true }, (_evento, nome) => { if (ehDoKanban(nome)) return; registroSujo = true })`. `ehDoKanban(nome)` (em `main/kanban.ts`) é verdadeiro quando o nome relativo, com `\` trocado por `/`, é `kanban` ou começa por `kanban/`. Nome ausente (o Node pode mandar `null`) continua marcando sujo, como hoje.

**Consequências:** a revarredura de 10 s (`estado.ts:97`) continua cobrindo qualquer evento perdido; o filtro só tira trabalho, nunca deixa de ler uma task.

---

### Decisão 125: CSS reaproveitado do Quadro; o arrastar tem o seu arquivo

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 02/12/2026 |

**Escolha:**
- Reaproveitados como estão: `.quadro`, `.quadro-barra` (e o `select` dela), `.colunas`, `.coluna-quadro`, `.coluna-quadro header`, `.contador`, `.cartoes`, `.cartao-task` (com `h3`, `.linha`, `.acoes`), `.etiqueta` e variantes, `.botao` e variantes, `.veu` / `.dialogo` (com `.dialogo.largo` para o detalhe), `LogoDoProjeto`, `Markdown`.
- Novos, numa seção "Kanban" no fim do `estilo.css` (U1): `.colunas.kanban` (grade de 4 colunas, `repeat(4, minmax(240px, 1fr))`, F16), `.cartao-kanban` (cartão clicável com o título como botão), `.coluna-vazia`, `.menu-mover`; U3 acrescenta `.chip-prazo` (com `.venceu`, `.hoje`, `.amanha`), `.prioridade-alta|media|baixa`, `.entregas`; U4 acrescenta `.etiqueta-andamento`.
- **U2 escreve o seu CSS em `componentes/kanban/arrastar.css`**, importado por `ColunaDoKanban.tsx` (como `Fluxo.tsx` importa o CSS do `@xyflow`, F19): estilos do cartão sendo arrastado e da coluna-alvo. Assim U2 e U3, que rodam juntos, não tocam o mesmo arquivo.
- Variáveis de `:root` sempre; nenhuma cor nova solta.

---

## Quebra em unidades

Unidade é fatia vertical que o Marcus testa com dado real. Contrato é o que a unidade seguinte consome.

| # | Unidade | Onda | O que entrega e como o Marcus confere | Contrato que entrega | Depende de |
|---|---|---|---|---|---|
| U1 | Aba Kanban, seletor, cartões básicos e gravação | 1 | Aba "Kanban" (Ctrl+4) com seletor de todos os projetos, lembrando o último pelo caminho; quatro colunas com contador; criar, editar (título e descrição em markdown), excluir e "Mover para…"; gravado em `<projeto>/.claude/orq/kanban/kanban.json`; arquivo inválido mostrado e preservado. O Marcus cria três cartões em dois projetos, move um, reinicia e encontra tudo; confere que nenhum terminal abriu e que o `git status` continua limpo (AT-K01 a K11, K23) | Formato `v: 1` e operações `criar`, `editar` (título, descrição), `mover` (com `posicao`), `excluir`; IPC `lerKanban`/`mudarKanban`; `useKanban` + `useKanbanAtual()`; componentes `ColunaDoKanban`, `CartaoDoKanban`, `DialogoDoCartao`; seção "Kanban" do CSS | — |
| U2 | Arrastar e reordenar | 2 | Arrastar com mouse e teclado entre colunas e dentro delas, otimista, com volta na falha. O Marcus arrasta, reinicia e confere a ordem; faz o mesmo só pelo teclado (AT-K12 a K14) | Dependências `@dnd-kit/react` e `@dnd-kit/dom` 0.5.3 | U1 (`mover` com `posicao`, `useKanbanAtual`) |
| U3 | Campos do gerenciador | 2 | Entregas com "2/5", prioridade, etiquetas, prazo com chip; editáveis no diálogo. O Marcus monta um cartão com cinco entregas, marca duas e vê "2/5"; põe prazo de ontem e vê "venceu" (AT-K15 a K18) | Campos opcionais no formato (sem mudar `v`); `editar` aceita os quatro campos; `chipDoPrazo`, `progressoDasEntregas` | U1 |
| U4 | Mandar ao orquestrador | 3 | Botão no cartão abre a Nova conversa com o projeto travado e o pedido montado; o cartão grava a conversa depois que ela abre e mostra o andamento, sem mudar de coluna. O Marcus manda um cartão, vê a conversa abrir só depois de clicar na janela, e acompanha a etiqueta (AT-K19 a K22) | Operação `ligar-conversa`, campo `conversa`; `InicioDaNovaConversa` | U1; U3 (o pedido leva entregas, prioridade, prazo e etiquetas) |

**Ondas:** onda 1 = U1; onda 2 = U2 e U3 em paralelo (arquivos separados, conferido no manifesto); onda 3 = U4, que mexe no `CartaoDoKanban.tsx` e no `shared/kanban.ts` depois de U3.

---

## Manifesto de arquivos

Caminhos relativos à raiz do repositório. Nenhum arquivo aparece em duas unidades da mesma onda.

| # | Arquivo | Ação | Unidade | Onda | Função | Testes | Depende de |
|---|---|---|---|---|---|---|---|
| 1 | `.gitignore` | Mudar | U1 | 1 | Linha `.claude/orq/kanban/` junto das de `.claude/orq/tasks/` e `conversas/`, com o comentário "fica só nesta máquina (D-001 do kanban)" | AT-K11 manual (`git status`) | — |
| 2 | `app/src/shared/kanban.ts` | Criar | U1 | 1 | Tipos, `COLUNAS_DO_KANBAN`, `TITULO_DA_COLUNA`, `ErroDoKanban`, `ErroDeVersaoDoKanban`, `validarKanban`, `validarOperacao`, `aplicarOperacao` (`criar`, `editar` com título e descrição, `mover`, `excluir`), `cartoesDaColuna`, `novoIdDeCartao`, `mesmoCaminho`, `KANBAN_VAZIO` | `app/src/shared/kanban.test.ts` (criar): arquivo vazio; v2 recusado; id repetido; título vazio, com quebra de linha e com 201 caracteres; campo desconhecido mantido; renumeração; `criar` no fim; `mover` na mesma coluna (subir, descer, mesmo lugar devolve o mesmo objeto), para outra coluna em posição e no fim, `posicao` além do fim; `excluir` renumera; cartão inexistente; `validarOperacao` recusa tipo e campo desconhecido; `mesmoCaminho` com `/`, `\`, maiúsculas e barra final | — |
| 3 | `app/src/main/kanban.ts` | Criar | U1 | 1 | `arquivoDoKanban`, `lerKanban`, `mudarKanban`, `ehDoKanban` (Decisões 116, 118, 124) | `app/src/main/kanban.test.ts` (criar), em pasta temporária: sem arquivo lê vazio e não cria pasta; primeira operação cria `.claude/orq/kanban/kanban.json`; nenhum `.tmp` sobra; JSON quebrado → `erro` com o caminho e `mudarKanban` recusa com hash igual (SC6); `v: 2` idem; arquivo de 6 MB recusado; mover para o mesmo lugar não regrava (mtime igual); `ehDoKanban('kanban\\kanban.json')`, `('kanban')`, `('tasks/x/task.json')`, `(null)` | 2 |
| 4 | `app/src/shared/protocolo.ts` | Mudar | U1 | 1 | `Tela` + `'kanban'`; `Preferencias.kanbanProjeto?`; `PonteOrq.lerKanban`, `PonteOrq.mudarKanban` (tipos de `shared/kanban.ts`) | typecheck | 2 |
| 5 | `app/src/preload/index.ts` | Mudar | U1 | 1 | `lerKanban` → `kanban.ler`; `mudarKanban` → `kanban.mudar` | typecheck | 4 |
| 6 | `app/src/main/ipc.ts` | Mudar | U1 | 1 | Handlers `kanban.ler` e `kanban.mudar` com `ID_DE_PROJETO` e `validarOperacao` (Decisão 119) | typecheck; validação coberta pelo teste de `validarOperacao` | 2, 7 |
| 7 | `app/src/main/estado.ts` | Mudar | U1 | 1 | Motor `lerKanban`, `mudarKanban` (pasta inexistente recusa; sem `registroSujo`); vigia com `ehDoKanban` (Decisão 124) | `app/src/main/estado.test.ts` (mudar): `mudarKanban` grava na pasta do projeto e não chama `app.novaConversa`, `envio` nem o Orca (contadores dos falsos em zero) (M6, SC2); projeto desconhecido e pasta inexistente recusam | 3 |
| 8 | `app/src/main/preferencias.ts` | Mudar | U1 | 1 | `TELAS` + `'kanban'`; `kanbanProjeto` em `validarPreferencias` (Decisão 117) | `app/src/main/preferencias.test.ts` (mudar): `tela: 'kanban'` volta `'kanban'`; `kanbanProjeto` válido mantido; com `\n`, com 1001 caracteres ou número vira `null`; arquivo antigo sem o campo dá `null` | 4 |
| 9 | `app/src/renderer/src/estado.tsx` | Mudar | U1 | 1 | `TELAS` + Kanban/Ctrl+4; `kanbanProjeto` e `escolherProjetoDoKanban` no contexto e no `salvarPreferencias` (Decisão 121) | typecheck | 4 |
| 10 | `app/src/renderer/src/App.tsx` | Mudar | U1 | 1 | Monta `<Kanban />` na tela `'kanban'` | typecheck | 11 |
| 11 | `app/src/renderer/src/telas/Kanban.tsx` | Criar | U1 | 1 | `.quadro` com `.quadro-barra` (logo, seletor de projeto, aviso de pasta inexistente ou de arquivo com erro, com o caminho) e `.colunas.kanban` com as quatro `ColunaDoKanban`; provê `KanbanContexto`; projeto inicial pela preferência ou pelo S1 | typecheck; AT-K01, K05 a K09 manuais | 9, 12, 13 |
| 12 | `app/src/renderer/src/componentes/kanban/useKanban.ts` | Criar | U1 | 1 | `useKanban(projeto)`, `KanbanContexto`, `useKanbanAtual()` (Decisão 119) | typecheck; a lógica que ele chama é a de `shared/kanban.ts`, já testada | 2, 5 |
| 13 | `app/src/renderer/src/componentes/kanban/ColunaDoKanban.tsx` | Criar | U1 | 1 | `.coluna-quadro` com título, `.contador`, botão "+" (campo de título inline, Enter cria, Esc cancela), `<ul className="cartoes">` com `<li>` por cartão e a frase de coluna vazia | typecheck | 12, 14 |
| 14 | `app/src/renderer/src/componentes/kanban/CartaoDoKanban.tsx` | Criar | U1 | 1 | `.cartao-task.cartao-kanban`: título (botão que abre o diálogo), primeira linha da descrição esmaecida, "Mover para…" com as outras três colunas | typecheck | 12, 15 |
| 15 | `app/src/renderer/src/componentes/kanban/DialogoDoCartao.tsx` | Criar | U1 | 1 | `.veu` + `.dialogo.largo`: ver (markdown) e editar título e descrição; excluir com confirmação na própria janela; datas (S4); Esc fecha | typecheck | 12 |
| 16 | `app/src/renderer/src/estilo.css` | Mudar | U1 | 1 | Seção "Kanban" (Decisão 125) | — | — |
| 17 | `app/e2e/janela.spec.ts` | Mudar | U1 | 1 | Ctrl+4 seleciona a aba "Kanban" | `npm run e2e` (fora do `check`) | 9 |
| 18 | `app/package.json` | Mudar | U2 | 2 | `"@dnd-kit/react": "0.5.3"`, `"@dnd-kit/dom": "0.5.3"` em `dependencies` (Decisão 120) | `npm run check` | U1 |
| 19 | `app/package-lock.json` | Mudar | U2 | 2 | Gerado pelo `npm install` das duas dependências | — | 18 |
| 20 | `app/src/renderer/src/telas/Kanban.tsx` | Mudar | U2 | 2 | `DragDropProvider` em volta das colunas, sensores (ponteiro com 8 px, teclado padrão), `onDragEnd` → `operacaoDoArraste` → `mudar` | typecheck; AT-K12 a K14 manuais | 18, 22 |
| 21 | `app/src/renderer/src/componentes/kanban/ColunaDoKanban.tsx` | Mudar | U2 | 2 | `useSortable` em cada `<li>` (com `tabIndex={0}` para o teclado), `useDroppable` na lista para a coluna vazia; importa `arrastar.css` | typecheck | 18, 23 |
| 22 | `app/src/renderer/src/componentes/kanban/arrastar.ts` | Criar | U2 | 2 | `operacaoDoArraste(source)` (Decisão 120) | `app/src/renderer/src/componentes/kanban/arrastar.test.ts` (criar): não sortable → `null`; sem grupo → `null`; mesmo grupo e mesmo índice → `null`; mesmo grupo, outro índice → `mover` na mesma coluna; outro grupo → `mover` com coluna e posição | — |
| 23 | `app/src/renderer/src/componentes/kanban/arrastar.css` | Criar | U2 | 2 | Cartão arrastado (sombra, opacidade do lugar de origem) e coluna-alvo (borda) | — | — |
| 24 | `app/src/shared/kanban.ts` | Mudar | U3 | 2 | Campos `entregas`, `prioridade`, `etiquetas`, `prazo` na validação e no `editar`; `progressoDasEntregas`, `chipDoPrazo(prazo, hoje)`, `novoIdDeEntrega` | `app/src/shared/kanban.test.ts` (mudar): cartão de U1 sem os campos continua válido; entregas acima de 100, texto vazio, id repetido; prioridade fora da lista; etiqueta repetida com outra caixa, 11 etiquetas, 31 caracteres; prazo `2026-02-30` e formato errado; `chipDoPrazo` ontem/hoje/amanhã/semana que vem/sem prazo e virada de mês e de ano; `progressoDasEntregas` 2/5 e 0/0 | U1 |
| 25 | `app/src/renderer/src/componentes/kanban/CartaoDoKanban.tsx` | Mudar | U3 | 2 | Marca de prioridade, "2/5", etiquetas e chip de prazo; nada aparece quando o campo está vazio (AT-K17) | typecheck | 24 |
| 26 | `app/src/renderer/src/componentes/kanban/DialogoDoCartao.tsx` | Mudar | U3 | 2 | Prioridade (alta, média, baixa, nenhuma), etiquetas (campo com Enter e "×"), prazo (`<input type="date">`), `Entregas` | typecheck | 24, 27 |
| 27 | `app/src/renderer/src/componentes/kanban/Entregas.tsx` | Criar | U3 | 2 | Lista com caixa de marcar, editar texto, tirar, acrescentar; grava com `editar({ entregas })` | typecheck | 24 |
| 28 | `app/src/renderer/src/estilo.css` | Mudar | U3 | 2 | `.chip-prazo` e variantes, `.prioridade-*`, `.entregas` | — | — |
| 29 | `app/src/shared/kanban.ts` | Mudar | U4 | 3 | Campo `conversa`; operação `ligar-conversa` (não muda a coluna) | `app/src/shared/kanban.test.ts` (mudar): `ligar-conversa` grava `{ id, em }` e mantém coluna e ordem; conversa com id inválido recusada; ligar de novo substitui | U3 |
| 30 | `app/src/shared/kanban-ponte.ts` | Criar | U4 | 3 | `pedidoDoCartao`, `andamentoDaConversa` (Decisões 122, 123) | `app/src/shared/kanban-ponte.test.ts` (criar): pedido com só título; com descrição, entregas (feita e não feita), prioridade, prazo e etiquetas; corte em 20 000; andamento de uma task; de três tasks (esperando vence em andamento; todas concluídas → concluída; cancelada conta como concluída); outra conversa ou outro projeto não conta; `sem-task`; `nao-encontrada` | 29 |
| 31 | `app/src/renderer/src/estado.tsx` | Mudar | U4 | 3 | `InicioDaNovaConversa`; `abrirNovaConversa(aberta, inicio?)`; `novaConversaInicio` no contexto | typecheck | — |
| 32 | `app/src/renderer/src/componentes/NovaConversa.tsx` | Mudar | U4 | 3 | Projeto e pedido iniciais; seletor travado; `aoAbrir(conversa)` depois da resposta e antes de fechar | typecheck; AT-K19 a K21 manuais | 31 |
| 33 | `app/src/renderer/src/componentes/kanban/CartaoDoKanban.tsx` | Mudar | U4 | 3 | Botão "Mandar ao orquestrador"; etiqueta de andamento clicável | typecheck | 30, 31 |
| 34 | `app/src/renderer/src/estilo.css` | Mudar | U4 | 3 | `.etiqueta-andamento` | — | — |

**Conferência das ondas:** onda 1 só tem U1. Onda 2: U2 toca as linhas 18 a 23 (`package.json`, `package-lock.json`, `telas/Kanban.tsx`, `ColunaDoKanban.tsx`, `arrastar.ts`, `arrastar.test.ts`, `arrastar.css`); U3 toca as linhas 24 a 28 (`shared/kanban.ts`, `kanban.test.ts`, `CartaoDoKanban.tsx`, `DialogoDoCartao.tsx`, `Entregas.tsx`, `estilo.css`). Nenhum arquivo em comum. Onda 3 só tem U4.

**Total:** 15 arquivos novos (4 deles de teste), 15 alterados; nenhum em `plugin/`.

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| (geral) | todos | TypeScript do app no padrão dos módulos vizinhos (`registro/fila.ts`, `FilaDaConversa.tsx`); não há especialista de Electron no projeto. `axion-screen-builder` não se aplica: é para os apps Axion (Tailwind e componentes próprios), e este app usa CSS global com classes em português |

---

## Padrões de código

### Padrão 1: operação pura, a mesma na tela e no main (`shared/kanban.ts`)

```ts
export function aplicarOperacao(k: Kanban, op: OperacaoDoKanban, agora: string): Kanban {
  const atual = k.cartoes.find((c) => c.id === op.id)
  if (op.tipo !== 'criar' && !atual) throw new ErroDoKanban('o cartão não existe mais; a tela foi atualizada')
  switch (op.tipo) {
    case 'mover': {
      const origem = cartoesDaColuna(k, atual!.coluna)
      const destino = cartoesDaColuna(k, op.coluna).filter((c) => c.id !== op.id)
      const posicao = op.posicao === null ? destino.length : Math.min(Math.max(op.posicao, 0), destino.length)
      if (atual!.coluna === op.coluna && origem.indexOf(atual!) === posicao) return k   // nada mudou: não grava
      destino.splice(posicao, 0, { ...atual!, coluna: op.coluna, movidoEm: agora })
      return renumerar(k, op.id, op.coluna, destino)                                    // valida o resultado
    }
    // criar, editar, excluir, ligar-conversa…
  }
}
```

### Padrão 2: ler e gravar sem nunca sobrescrever o que não se entende (`main/kanban.ts`)

```ts
export function mudarKanban(caminho: string, op: OperacaoDoKanban, agora = new Date().toISOString()): Kanban {
  const lido = lerKanban(caminho)
  if (lido.erro !== null) throw new ErroDoKanban(lido.erro)    // o arquivo fica como está (M9)
  const novo = aplicarOperacao(lido.kanban, op, agora)
  if (novo === lido.kanban) return novo
  mkdirSync(dirname(lido.arquivo), { recursive: true })
  gravarJson(lido.arquivo, novo)                                // registro.mjs: .<pid>.tmp + renameSync
  return novo
}
```

### Padrão 3: otimista com releitura (`componentes/kanban/useKanban.ts`)

```ts
const mudar = useCallback(async (op: OperacaoDoKanban) => {
  if (!projeto || !leitura.kanban) return avisar(leitura.erro ?? 'o kanban ainda não foi lido', 'erro')
  const geracao = ++ultima.current
  setLeitura((l) => (l.kanban ? { ...l, kanban: aplicarOperacao(l.kanban, op, new Date().toISOString()) } : l))
  try {
    const gravado = await window.orq.mudarKanban(projeto.id, op)
    if (geracao === ultima.current) setLeitura((l) => ({ ...l, kanban: gravado }))
  } catch (erro) {
    avisar(mensagemDeErro(erro), 'erro')
    setLeitura(await window.orq.lerKanban(projeto.id))          // volta ao que está no disco
  }
}, [projeto, leitura, avisar])
```

(`aplicarOperacao` pode lançar na tela também, por exemplo cartão já excluído: o `mudar` captura, avisa e relê, sem chamar o main.)

---

## Fluxos

```text
Criar um cartão (U1)
1. "+" em Ideias → título → Enter
2. useKanban.mudar({ tipo: 'criar', id: novoIdDeCartao(), coluna: 'ideias', titulo })
3. Tela mostra o cartão no fim de Ideias (otimista)
4. kanban.mudar → ipc valida → motor.projetoPorId → kanban.mudarKanban → .claude/orq/kanban/kanban.json
5. Vigia recebe "kanban\kanban.json": ehDoKanban → ignora (nada de recalcular)
6. A tela troca o estado pelo kanban gravado

Arrastar com o teclado (U2)
1. Tab até o cartão; tecla de pegar do KeyboardSensor; setas; tecla de soltar
2. onDragEnd → operacaoDoArraste(source) → mover { coluna, posicao } → como no passo 2 acima
3. Esc no meio: evento.canceled → nada é aplicado

Mandar ao orquestrador (U4)
1. Botão no cartão → abrirNovaConversa(true, { projetoId, pedido: pedidoDoCartao(c), aoAbrir })
2. Janela aberta, projeto travado, pedido editável. Nada foi enviado
3a. Esc ou "×": janela fecha; nada muda
3b. O Marcus clica no botão de abrir da janela → window.orq.novaConversa (como hoje)
4. Resposta { conversa } → aoAbrir(conversa) → mudar({ tipo: 'ligar-conversa', id, conversa })
5. Etiqueta: andamentoDaConversa(estado.tasks, estado.conversas, projeto.id, conversa)
```

---

## Como cada teste de aceite é verificado

| AT | Como |
|---|---|
| AT-K01 | Manual: Ctrl+4, seletor, quatro colunas com 0. e2e: Ctrl+4 seleciona a aba |
| AT-K02 | `shared/kanban.test.ts` (`criar` no fim) e `main/kanban.test.ts` (cria a pasta e o arquivo); `estado.test.ts` (nenhuma sessão aberta). Manual: lista de sessões com o mesmo número |
| AT-K03 | `shared/kanban.test.ts` (`editar` guarda o markdown cru). Manual: o detalhe formata |
| AT-K04 | `shared/kanban.test.ts` (`mover` com `posicao: null`). Manual: "Mover para…" |
| AT-K05 | `preferencias.test.ts` (`tela` e `kanbanProjeto`). Manual: fechar e abrir com dois projetos |
| AT-K06 | `shared/kanban.test.ts` (`mesmoCaminho`). Manual: remover e adicionar a pasta |
| AT-K07 | `estado.test.ts` (pasta inexistente recusa e nada é criado) |
| AT-K08, AT-K09 | `main/kanban.test.ts` (JSON quebrado e `v: 2`: `erro`, recusa, hash igual) |
| AT-K10 | Manual: marcar `kanban.json` como somente leitura e mover; o cartão volta e o aviso aparece |
| AT-K11 | Manual: `git status` neste repositório depois de usar o kanban |
| AT-K12 | `arrastar.test.ts` + `shared/kanban.test.ts` (`mover` com posição). Manual: arrastar e reiniciar |
| AT-K13 | Manual: só teclado; Esc no meio |
| AT-K14 | Manual: como AT-K10, arrastando |
| AT-K15 a AT-K18 | `shared/kanban.test.ts` (campos, `progressoDasEntregas`, `chipDoPrazo`). Manual: o cartão de cada caso |
| AT-K19 | `kanban-ponte.test.ts` (`pedidoDoCartao`). Manual: a janela abre preenchida, projeto travado; nenhum terminal novo |
| AT-K20 | Manual: Esc; o `kanban.json` não muda (hash) |
| AT-K21 | `shared/kanban.test.ts` (`ligar-conversa` não muda coluna). Manual: abrir pela janela; etiqueta "Sem task ainda" e depois o andamento |
| AT-K22 | `kanban-ponte.test.ts` (todas concluídas → `concluida`). Manual |
| AT-K23 | `shared/kanban.test.ts` (30 cartões em `entregue`, `cartoesDaColuna` devolve os 30). Manual |
| AT-K24 | `npm run check` em `app/` ao fim de cada unidade |

---

## Integrações

| Sistema | Tipo | Autenticação |
|---|---|---|
| Nova conversa (o fluxo de hoje) | U4 abre a janela preenchida; o envio é o de sempre | — |
| Orquestrador, skill `orq`, plugin do Orca | Nenhuma: não leem `.claude/orq/kanban/` | — |

Nenhuma rede, nenhum serviço externo.

---

## Impacto em schema

Sem banco. Formato em arquivo:

| Objeto | Mudança | Volta atrás |
|---|---|---|
| `<projeto>/.claude/orq/kanban/kanban.json` | Novo (Decisão 116) | Apagar a pasta `kanban/`; nada mais o lê |
| `orquestrador.json` → `preferencias.kanbanProjeto` | Campo opcional | Versão anterior do app ignora o campo; `tela: 'kanban'` volta a `'conversas'` nela (F4) |
| `task.json`, `eventos.jsonl`, `conversas/C-*.json` | Nenhuma | — |

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Typecheck | App inteiro | — | `npm --prefix app run typecheck` |
| Unidade, formato e operações | Validação, operações, campos, chip de prazo, pedido e andamento | `shared/kanban.test.ts`, `shared/kanban-ponte.test.ts` | vitest (`npm --prefix app run check`) |
| Unidade, arquivo | Leitura, gravação atômica, arquivo inválido preservado, filtro do vigia | `main/kanban.test.ts` | vitest |
| Unidade, motor e preferências | Kanban não abre sessão; pasta inexistente; tela e projeto lembrados | `main/estado.test.ts`, `main/preferencias.test.ts` | vitest |
| Unidade, arrastar | Evento → operação | `renderer/src/componentes/kanban/arrastar.test.ts` | vitest |
| e2e | Aba por Ctrl+4 | `e2e/janela.spec.ts` | `npm --prefix app run e2e` (fora do `check`) |
| Manual no app | ATs marcados "Manual" | Passo a passo no relatório de cada unidade | App em `npm run dev` |

---

## Tratamento de erros

| Erro | Como o Marcus vê | Repete? |
|---|---|---|
| Pasta do projeto não encontrada | Faixa na barra: "A pasta deste projeto não foi encontrada (<caminho>)"; colunas não aparecem; seletor continua | Não |
| `kanban.json` ilegível ou inválido | Faixa: "O arquivo do kanban não pôde ser lido (<arquivo>): <motivo>. Nada será gravado nele até ele ser corrigido ou apagado"; colunas não aparecem | Não |
| `kanban.json` de versão mais nova | Faixa: "Este kanban foi gravado por uma versão mais nova do app (<arquivo>)" | Não |
| Falha ao gravar (disco, permissão) | Toast de erro com o motivo; a tela relê o arquivo e mostra o que ficou gravado | O Marcus refaz o gesto |
| Cartão excluído em outra ação e ainda na tela | Toast "o cartão não existe mais; a tela foi atualizada"; releitura | Não |
| Título vazio ou longo demais | O botão de salvar fica desligado; se chegar ao main, recusa com a frase da validação | Não |
| Conversa abriu, mas a ligação no cartão falhou (U4) | Toast "A conversa C-xxxxxx abriu, mas o cartão não guardou a ligação: <motivo>" | O Marcus pode mandar de novo |

---

## Segurança

- O main só grava em `join(pastaOrq(caminho), 'kanban', 'kanban.json')` de um projeto da lista, resolvido pelo id; a tela nunca manda caminho.
- IPC valida `projetoId` por expressão regular e a operação por `validarOperacao` antes de chegar ao motor, como `fila.mover`.
- Descrição e etiquetas são mostradas pelo `Markdown` existente (`react-markdown`, sem HTML cru) ou como texto.
- Nenhum caminho do kanban chama terminal, `envio`, canal de workers ou Orca (teste do motor).

---

## Riscos e premissas não conferidas

| # | Premissa ou risco | Situação | O que fazer |
|---|---|---|---|
| P1 | `@dnd-kit/react` 0.5.3 funciona com React 19.3 e no Electron 45 (Chromium com Pointer Events), com `useSortable` em grupos e soltar em coluna vazia por `useDroppable` | **Não conferido em execução.** Conferidos só o `peerDependencies` (npm, 02/12/2026) e a documentação (Context7). O soltar em coluna vazia com `useDroppable` não aparece literalmente no exemplo de listas múltiplas da documentação | U2 começa com um protótipo de duas colunas, uma vazia; se falhar, plano B `@dnd-kit/core` 6.3.1 + `@dnd-kit/sortable` sem mudar o contrato `mover` (avisa o orquestrador antes de trocar) |
| P2 | As teclas do `KeyboardSensor` (pegar, mover com setas, soltar, Esc) e o foco no `<li>` com `tabIndex={0}` funcionam sem alça separada | **Não conferido.** A documentação consultada mostra a configuração do deslocamento (`offset`) e que o sensor vem por padrão, não as teclas | Conferir no build de U2 e registrar as teclas no relatório; o "Mover para…" continua garantindo o uso sem mouse |
| P3 | No Windows, o `fs.watch` recursivo entrega o nome relativo `kanban\kanban.json` (e o do temporário) ao ouvinte | **Não conferido em execução**; é o comportamento documentado do Node para `filename` | U1 registra no log uma gravação e confere; se o nome vier `null`, o filtro não age e vale o comportamento de hoje (um `recalcular` a mais, sem efeito visível) |
| P4 | `@dnd-kit/react` 0.x muda API em versão menor | Risco aceito | Versão exata no `package.json`; atualizar só com teste manual de U2 |
| P5 | Editar o `kanban.json` à mão com a aba aberta | A tela mostra o antigo até reler; a próxima operação parte do disco e não perde a edição | Aceito (A-K2) |
| P6 | `crypto.getRandomValues` disponível no renderer e no main (Node 22 do Electron 45) | Conferido pela plataforma (Web Crypto em ambos); não executado | Sem ação |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 02/12/2026 | Claude (worker) | Versão inicial, a partir do DEFINE v1.0 e da D-001; caminhos do brainstorm conferidos (F1 a F21), com as diferenças anotadas em F12 e F14 e na escolha de pacotes da Decisão 120 (sem `@dnd-kit/helpers`, com `@dnd-kit/dom`) |

---

## Próximo passo

Build por unidades, um worker por unidade: onda 1 (U1); onda 2 (U2 e U3 em paralelo); onda 3 (U4). Cada um termina com `npm --prefix app run check` e o passo a passo manual dos ATs da sua unidade.
