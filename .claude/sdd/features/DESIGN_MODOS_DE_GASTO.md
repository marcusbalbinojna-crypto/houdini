# DESIGN: Modos de gasto na nova conversa (U1 e U4)

> Desenho técnico de U1 (o modo escolhido na janela, gravado na conversa, aplicado ao orquestrador na abertura e nas retomadas, e mostrado no Fluxo, no Quadro e na lista) e de U4 (trocar o modo no cabeçalho da conversa, com aviso fixo ao orquestrador). A U3 (a skill seguir o perfil nos workers) fica para `/slice`.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | MODOS_DE_GASTO |
| **Data** | 24/11/2026 |
| **Versão** | 2.0: cinco modos (origem: task dois-modos-de-gasto-extremos, D-002 a D-004, de 24/11/2026), na Decisão 86 |
| **Autor** | Claude (worker da task `modo-de-esforco-e-gasto-na-nova-conversa`) |
| **DEFINE** | [DEFINE_MODOS_DE_GASTO.md](./DEFINE_MODOS_DE_GASTO.md) (v2.0: respostas de D-002 a D-009 e, nos cinco modos, D-002 a D-004 da task dois-modos-de-gasto-extremos) |
| **Etapa anterior** | [DESIGN_FILA_DE_TASKS.md](./DESIGN_FILA_DE_TASKS.md) termina na Decisão 72; as deste documento começam na 73. As Decisões 32 a 41 ([MODELO_POR_WORKER](./DESIGN_MODELO_POR_WORKER.md)) continuam valendo e são reusadas aqui |
| **Repositório / Camada** | `orquestrador` / só `app/` (shared, main, preload, renderer, aceite). `plugin/skill/orq/` **não muda** (U3) |
| **Status** | Pronto para o build |
| **Quem faz o build** | `/workflow:build` no modelo `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e o passo a passo no app |

Nenhum marcador de esclarecimento veio do DEFINE nem foi criado aqui. As escolhas técnicas que D-002 a D-009 não cobrem estão nas Decisões 73 a 85, com a alternativa descartada; nenhuma perde algo que o Marcus pediu.

---

## Visão geral

```text
 Janela Nova conversa (NovaConversa.tsx)
   │ seletor Ultra Econômico/Econômico/Padrão/Máximo/All In (sempre Padrão) + resumo do perfil + ChipDeCota do Claude e do Codex
   │ window.orq.novaConversa(projetoId, pedido, anexos, gasto)
   ▼
 preload ── IPC 'conversa.nova' { ..., gasto } ── ipc.ts valida com ehGasto (ausente = 'padrao')
   ▼
 estado.ts novaConversa ── app? ──► sessoesDoApp.novaConversa(projeto, pedido, anexos, gasto)
   │                       Orca?──► envio.novaConversa (sem gasto, como hoje)
   ▼
 sessoesDoApp.novaConversa
   ├─ valida pedido, anexos e gasto (nada gravado se falhar)
   ├─ gravarPedido → C-x.md
   ├─ registrarConversa → C-x.json { ..., gasto, gastoAvisado: gasto }
   ├─ catálogo.criar({ papel: 'orquestrador', gasto, modelo, effort })   (modelo do perfil: Sonnet 5.5 no Ultra Econômico, Opus 5.5 nos outros)
   └─ claude --session-id … --settings … <extras> --model <perfil> --effort <perfil> "<linha com 'Modo de gasto: …'>"

 Retomadas (retomar, retomarConversa x2, trazerDoOrca)
   └─ escolhaDoOrquestrador(projeto, conversa, r) ── lerConversa(C-x.json).gasto → PERFIS[gasto].orquestrador
        └─ catálogo.mudar({ gasto, modelo, effort }); claude --resume … --model … --effort …

 Retrato (recalcular → lerProjeto → montarTasks)
   ConversaLida { gasto, gastoAvisado }
     ├─► TaskCartao.gasto ─────────────► Quadro (CartaoTask), fluxo.ts (título do node)
     ├─► ConversaSemTask.gasto ────────► Quadro (CartaoSemTask)
     └─► Vinculo { gasto, avisoDeGastoPendente } da sessão do orquestrador ─► LinhaDaSessao, ConversaNoTerminal
   Sessao.abertura { gasto, modelo, effort } (do catálogo) ─► fluxo.ts (modelo/effort do node, dica "abriu em …")

 Troca (U4): cabeçalho da conversa ── window.orq.trocarGasto(projetoId, conversa, gasto)
   ▼ IPC 'conversa.gasto' ── estado.ts trocarGasto ── registro/gasto.ts trocar()
   ├─ registrarConversa → C-x.json { gasto, gastoTrocadoEm }
   └─ aviso: orquestrador da conversa parado? digitarAviso(linha fixa) → gastoAvisado = gasto
                                              senão: pendente; tick → entregarPendentes() a cada ≥ 15 s
```

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Perfis | Os cinco valores (eram três até a v1.1), rótulos, a tabela de perfis (orquestrador e workers, com o Codex como destino possível de um tipo de trabalho), `ehGasto`, o resumo de uma linha e a frase de abertura | `app/src/shared/gasto.ts` (novo) |
| Linha de abertura | Frase do modo antes de "Leia o pedido" | `app/src/main/orca/envio.ts` (`pedidoDeAbertura`) |
| Sessões do app | Valida e grava o `gasto`, abre e retoma o orquestrador no perfil, guarda no catálogo, expõe `abertura` na sessão | `app/src/main/terminais/sessoesDoApp.ts`, `catalogo.ts` |
| Registro | Lê `gasto`/`gastoAvisado` das conversas e põe nos cartões e vínculos | `app/src/main/registro/projetos.ts`, tipos em `app/src/shared/protocolo.ts` |
| Troca e aviso | Grava a troca, monta o aviso, entrega agora ou depois | `app/src/main/registro/gasto.ts` (novo), `app/src/main/estado.ts` |
| IPC e ponte | `conversa.nova` com `gasto`; `conversa.gasto` novo | `app/src/main/ipc.ts`, `app/src/preload/index.ts` |
| Fluxo | Título e dica do node do orquestrador | `app/src/shared/fluxo.ts` |
| Telas | Seletor e cota na janela; etiqueta no Quadro, na lista e no cabeçalho; seletor de troca no cabeçalho | `NovaConversa.tsx`, `componentes/Gasto.tsx` (novo), `componentes/Cota.tsx` (novo), `App.tsx`, `Quadro.tsx`, `LinhaDaSessao.tsx`, `ConversaNoTerminal.tsx`, `estilo.css` |

---

## Requisito → arquivo e função

| Req. | Arquivo | Função ou tipo que muda |
|---|---|---|
| M1, S1 | `app/src/shared/gasto.ts` | `GASTOS`, `ROTULO_DO_GASTO`, `DestinoDoTrabalho`, `PERFIS`, `resumoDoPerfil` (novos; Decisão 85 para o Codex) |
| M1 | `app/src/renderer/src/componentes/Gasto.tsx` | `SeletorDeGasto` (grupo de rádios), `ResumoDoPerfil` (novos) |
| M1, M2, M13 | `app/src/renderer/src/componentes/NovaConversa.tsx` | Estado `gasto` iniciado em `GASTO_INICIAL` a cada montagem; seletor e `ChipDeCota` só com `estado.terminaisDoApp`; chamada com `gasto` |
| M2 | `app/src/renderer/src/componentes/Cota.tsx`, `App.tsx` | `ChipDeCota` sai de `App.tsx:16-47` para o componente novo, sem mudança de comportamento; `FaixaDeStatus` importa de lá; a janela usa os dois chips (Claude e Codex) |
| M3, M4 | `app/src/main/terminais/sessoesDoApp.ts` | `novaConversa(projeto, pedido, anexos, gasto = GASTO_INICIAL)`: `exigirGasto(gasto)` junto de `validarPedido`, antes de tudo; `registrarConversa(..., { ..., gasto, gastoAvisado: gasto })` |
| M4 | `app/src/main/ipc.ts` | `'conversa.nova'`: `exigir(dados.gasto === undefined \|\| ehGasto(dados.gasto), MENSAGEM_DO_GASTO)` |
| M4 | `app/src/preload/index.ts`, `app/src/shared/protocolo.ts` | `PonteOrq.novaConversa(projetoId, pedido, anexos, gasto)` |
| M4 | `app/src/main/estado.ts` | `novaConversa(projetoId, pedido, anexos, gasto = GASTO_INICIAL)`; repassa ao app; o caminho do Orca ignora (Decisão 82) |
| M5 | `app/src/main/orca/envio.ts` | `pedidoDeAbertura(conversa, projeto, naBranch?, gasto?)`: `fraseDoGasto(gasto)` antes de "Leia o pedido" |
| M6 | `sessoesDoApp.ts` | `novaConversa` passa `escolhaDoGasto(gasto)` a `argumentosDoClaude` no lugar de `PADRAO` |
| M7 | `app/src/main/terminais/catalogo.ts` | `RegistroDeSessao.gasto?: Gasto \| null`; comentário de `modelo`/`effort` passa a valer para o orquestrador |
| M8 | `sessoesDoApp.ts` | `escolhaDoOrquestrador(projetoCaminho, conversa, registro)` (nova); usada em `retomar` (quando `papel === 'orquestrador'`), nos dois ramos de `retomarConversa` e em `trazerDoOrca`; cada abertura faz `catalogo.mudar(id, { gasto, modelo, effort })` |
| M9 | `app/src/shared/protocolo.ts` | `Sessao.abertura?: { gasto: Gasto \| null; modelo: string \| null; effort: string \| null } \| null`; `TaskCartao.gasto: Gasto \| null` |
| M9 | `sessoesDoApp.ts` | `paraSessao`: `abertura` para `papel === 'orquestrador'` com `r.gasto` (senão `null`) |
| M9 | `app/src/shared/fluxo.ts` | `SessaoDoFluxo` ganha `abertura`; `montarFluxo`: `tituloDoOrquestrador`, `dicaDoOrquestrador` (novas) |
| M10 | `app/src/main/registro/projetos.ts` | `ConversaLida.gasto`, `.gastoAvisado`; `lerProjeto` lê os dois com `ehGasto`; `montarTasks`: `TaskCartao.gasto`, `ConversaSemTask.gasto` |
| M10 | `app/src/renderer/src/telas/Quadro.tsx` | `CartaoTask` e `CartaoSemTask`: `<EtiquetaDoGasto gasto={…} />` na primeira linha |
| M11 | `protocolo.ts`, `projetos.ts` | `Vinculo.gasto?: Gasto \| null`, `Vinculo.avisoDeGastoPendente?: boolean`; `montarTasks` preenche no `vinculos.set(dono.id, …)` (`projetos.ts:320`) |
| M11 | `app/src/renderer/src/componentes/lista/LinhaDaSessao.tsx` | `<EtiquetaDoGasto>` antes do código da conversa quando `papel === 'orquestrador'` e `sessao.vinculo?.gasto` |
| M12 | `projetos.ts`, `sessoesDoApp.ts`, `fluxo.ts`, telas | `gasto` ausente ou inválido → `null`; `escolhaDoOrquestrador` devolve `PADRAO` (sem flags); etiqueta não renderiza; título "Orquestrador" |
| M13 | `NovaConversa.tsx`, `estado.ts` | Sem `terminaisDoApp`: sem seletor, dica "pelo Orca a conversa abre sem modo de gasto"; `envio.novaConversa` não recebe nem grava `gasto` |
| M14 | `app/src/main/terminais/gerente.ts` | Nada muda: `FORA_DO_AMBIENTE` (`:42`) já tira `CLAUDE_CODE_.*`; o build só acrescenta o teste (AT-G16) |
| M15, M20 | `app/src/renderer/src/componentes/Gasto.tsx`, `telas/ConversaNoTerminal.tsx` | `TrocarGasto` (novo) no `.sub` do cabeçalho (`ConversaNoTerminal.tsx:59-76`), para `sessao.vinculo?.papel === 'orquestrador'` com `vinculo.conversa`; "aviso na fila" com `vinculo.avisoDeGastoPendente` |
| M16, M17, M18 | `app/src/main/registro/gasto.ts` | `criarAvisosDeGasto(deps)` com `trocar(projetoId, conversa, gasto)` e `entregarPendentes(conversas)`; `avisoDeGasto(conversa, gasto)` (novos) |
| M16 | `ipc.ts`, `preload/index.ts`, `protocolo.ts` | IPC `'conversa.gasto'` `{ projetoId, conversa, gasto }`; `PonteOrq.trocarGasto(...) => Promise<Entrega>` |
| M17, M18 | `app/src/main/estado.ts` | `trocarGasto` no motor; `avisosDeGasto.entregarPendentes(...)` no ciclo, junto de `decisoes.entregarPendentes` (`estado.ts:614`) |
| M19 | `sessoesDoApp.ts` | Nada é digitado além da linha fixa; nenhum processo é reaberto pela troca (teste) |

---

## Decisões

### Decisão 73: Perfis num módulo compartilhado, com a tabela inteira

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** o app aplica só a linha do orquestrador (D-004 tirou a validação dos workers do app), mas a janela mostra o que o modo faz e a U3 precisa de uma tabela de onde copiar.

**Escolha:** `app/src/shared/gasto.ts` guarda os valores (cinco desde a Decisão 86), os rótulos e `PERFIS` com o orquestrador e os quatro tipos de trabalho do worker (build, julgamento, fatos, mecânico), cada um com um destino (Claude com modelo e effort, ou Codex: Decisão 85), mais a regra do Fable (`nunca`, `excecao`, `liberado`). O processo de fundo usa `PERFIS[g].orquestrador`; a janela usa `resumoDoPerfil(g)`; a U3 escreve a mesma tabela em `plugin/skill/orq/references/contrato-worker.md`.

**Motivo:** uma fonte para validar, abrir e mostrar; os modelos e níveis vêm de `@shared/modelos` (Decisões 32 e 39), então um perfil com valor fora da lista não compila.

**Alternativas descartadas:**
1. Só o orquestrador no módulo: a janela não teria o que mostrar, e a tabela dos workers nasceria só no texto da skill, sem conferência de tipo.
2. Tabela no `registro.mjs` (lida pelo app e pela skill): a skill não lê o `registro.mjs`, lê markdown; e mexer no plugin obriga "Instalar a skill" nesta entrega.

**Consequências:** a tabela existe em dois lugares depois da U3 (TS e markdown). A U3 acrescenta um teste que confere `contrato-worker.md` contra `PERFIS` (ver "Riscos").

---

### Decisão 74: O Padrão passa `--model` e `--effort` explicitamente

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** "Padrão = o de hoje" (D-003). Hoje o orquestrador abre sem flags e o `settings.json` do Marcus dá Opus 5.5 `medium`.

**Escolha:** o Padrão abre com `--model claude-opus-5-5 --effort medium`, como os outros modos abrem com os deles.

**Motivo:** D-003 definiu o Padrão pelo resultado (Opus 5.5 `medium`), não pela ausência de flags. Explícito, o node mostra o modelo e o effort de verdade (D-007) e o Padrão não muda sozinho se o Marcus mexer no `modelSettings`.

**Alternativas descartadas:**
1. Padrão sem flags (`PADRAO`): o node teria de dizer "modelo padrão · effort padrão", e uma mudança no `settings.json` mudaria o Padrão sem ninguém escolher.

**Consequências:** o aceite AT-T01 passa a abrir com os dois flags. Conversas **sem** `gasto` continuam sem flags (M12): "sem modo" não é "Padrão" (D-008).

---

### Decisão 75: O JSON da conversa é o modo atual; o catálogo é como o processo abriu

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** o modo vale para a conversa inteira (D-008) e pode mudar no meio (D-005); o processo vivo não muda (D-005). Há dois fatos diferentes: o modo que vale agora e o modelo/effort com que o terminal abriu.

**Escolha:**
- `gasto` no `C-xxxxxx.json` é o modo atual. É o que a skill lê (U3), o que as etiquetas mostram e o que a retomada usa.
- `gasto`, `modelo` e `effort` no `RegistroDeSessao` do orquestrador dizem como o processo atual abriu. Gravados em toda abertura e retomada; mostrados no node (`Sessao.abertura`).
- Retomada: lê o JSON; se o arquivo sumiu ou está ilegível, usa o `gasto` do catálogo; sem nenhum dos dois, abre sem flags.

**Motivo:** cada leitor usa uma fonte só, e a diferença entre as duas é exatamente o "abriu em Padrão; passa a Econômico quando for retomado" que a dica precisa mostrar.

**Alternativas descartadas:**
1. Só o catálogo: o catálogo guarda 200 sessões e é do app; a skill não o lê, e a conversa perderia o modo ao sair do catálogo.
2. Só o JSON: o node não teria como saber em que modelo o processo vivo está depois de uma troca.

**Consequências:** a troca não mexe no catálogo; a retomada mexe. O registro mais velho, sem `gasto`, continua válido (campo opcional).

---

### Decisão 76: Uma função escolhe o modelo e o effort de toda abertura de orquestrador

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** o orquestrador abre por cinco caminhos: `novaConversa`, `retomar` (botão "Retomar"), `retomarConversa` pelo terminal antigo e por um novo, e `trazerDoOrca` (`sessoesDoApp.ts:714`, `:728`, `:739`, `:758`, `:794`). Quatro deles passam `PADRAO` hoje.

**Escolha:** `escolhaDoOrquestrador(projetoCaminho, conversa, registro)` devolve `{ gasto, modelo, effort }`: lê `lerConversa(projetoCaminho, conversa)?.gasto`, cai no `registro?.gasto` (Decisão 75) e, com um `gasto` válido, devolve `PERFIS[gasto].orquestrador`; sem, `{ gasto: null, modelo: null, effort: null }`. Os quatro caminhos de retomada usam a função; `novaConversa` usa `escolhaDoGasto(gasto)` com o valor já validado. `retomar(id)` só chama a função para `papel === 'orquestrador'` com `conversa`; worker continua com `r.modelo`/`r.effort` (Decisões 36 e 40).

**Motivo:** um lugar só garante que nenhuma retomada esqueça o `--effort` (A-G2).

**Alternativas descartadas:**
1. Repassar `r.modelo`/`r.effort` do catálogo, como no worker: a retomada abriria no modo antigo depois de uma troca, contrariando D-005.

**Consequências:** `trazerDoOrca` de conversa sem `gasto` (o caso comum) fica igual a hoje.

---

### Decisão 77: A frase do modo na linha de abertura

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Escolha:** `fraseDoGasto(g) = 'Modo de gasto: ' + ROTULO_DO_GASTO[g] + ' (gasto=' + g + ').'`, inserida por `pedidoDeAbertura` logo antes de "Leia o pedido do Marcus", nos dois formatos da linha (com e sem branch própria). Sem `gasto`, a linha é a de hoje, byte a byte.

**Motivo:** o rótulo é o que o Marcus vê; o valor entre parênteses é o que a skill compara, sem acento nem espaço. Antes do "Leia o pedido", a skill (U3) já sabe o modo quando abre o pedido.

**Alternativas descartadas:**
1. Só no JSON, sem frase: o orquestrador teria de ler um arquivo a mais antes de entender o pedido, e a U3 ficaria sem gatilho na primeira mensagem.
2. A tabela inteira do perfil na linha: linha longa num argumento de linha de comando, e a tabela mudaria a cada ajuste.

**Consequências:** até a U3, a skill antiga ignora a frase (não há instrução sobre ela). A frase só usa caracteres aceitos por `SEGURO_NA_LINHA_DE_COMANDO`.

---

### Decisão 78: Como o modo chega às telas

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** as telas mostram tasks (`TaskCartao`), conversas sem task (`ConversaSemTask`) e sessões (`Sessao`, com `vinculo` para o orquestrador). O modo é da conversa; o modelo/effort é do processo.

**Escolha:**
- `ConversaLida` ganha `gasto` e `gastoAvisado` (`null` se ausentes ou fora da lista).
- `TaskCartao.gasto` e `ConversaSemTask.gasto`: o `gasto` da conversa da task/conversa.
- `Vinculo.gasto` e `Vinculo.avisoDeGastoPendente` (`gasto !== null && gasto !== gastoAvisado`): só no vínculo de orquestrador, onde `montarTasks` já liga a sessão à conversa (`projetos.ts:320`).
- `Sessao.abertura`: o `{ gasto, modelo, effort }` do catálogo, só para sessões do app com `papel === 'orquestrador'`.

**Motivo:** cada tela recebe o dado pelo objeto que ela já usa, sem consulta nova; o retrato continua sendo um JSON só.

**Alternativas descartadas:**
1. Um mapa `Estado.gastos` (conversa → gasto): toda tela teria de cruzar chave de projeto e conversa.
2. `gasto` direto na `Sessao`, pelo catálogo: mostraria o modo em que o processo abriu, não o atual.

**Consequências:** testes de `projetos.test.ts` que comparam cartões e vínculos inteiros ganham os campos novos (`gasto: null`).

---

### Decisão 79: O node do orquestrador

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** o cabeçalho do node já diz "Orquestrador" (`Fluxo.tsx`, `TIPO.orquestrador`); o título hoje repete "Orquestrador" (`fluxo.ts:244`). D-007 pede o modo com modelo e effort.

**Escolha:** `tituloDoOrquestrador(task, abertura)`:
- com `task.gasto`: `ROTULO_DO_GASTO[task.gasto]`, seguido de `· <rotuloDoModelo(abertura.modelo)>` e `· <abertura.effort>` quando a `abertura` existe e tem os dois (ex.: "Econômico · Opus 5.5 · low"); só o rótulo quando o processo nunca abriu com modo (conversa antiga que ganhou modo pelo seletor e ainda não foi retomada);
- sem `task.gasto`: "Orquestrador", como hoje.

`dicaDoOrquestrador`: `modo <Rótulo> · <id do modelo> · effort <nível>` na primeira linha; se `abertura.gasto` existe e difere de `task.gasto`, a segunda linha diz `abriu em <Rótulo antigo>; passa a <Rótulo novo> quando for retomado`; depois o texto do node (a estratégia). A `abertura` vem de `sessaoDoOrquestrador(task, sessoes)` (`fluxo.ts:221`), que já acha o terminal vivo ou o último encerrado da conversa.

**Motivo:** mesmo formato do worker (Decisão 41), cabe nos 240 px, e o modo atual nunca some do título mesmo antes da retomada.

**Alternativas descartadas:**
1. Título com o modo em que o processo abriu: depois de uma troca, o Fluxo mostraria um modo que já não vale (e diferente do Quadro e da lista).
2. Modo no texto (segunda linha): a segunda linha é a estratégia.

---

### Decisão 80: O seletor de troca fica no cabeçalho da conversa

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** D-005 diz "seletor no painel da conversa". O app tem o cabeçalho da conversa (`ConversaNoTerminal.tsx:55-90`, com projeto, código da conversa e estado) e o painel lateral da task (`PainelDaTask.tsx`, com o seletor de estratégia).

**Escolha:** `TrocarGasto` no `.sub` do cabeçalho da conversa do orquestrador, ao lado do código da conversa: um `<select>` com os modos (cinco desde a Decisão 86; e "sem modo", desabilitado, quando a conversa não tem) e o botão "Trocar", no padrão do `TrocarEstrategia` (`PainelDaTask.tsx:63-100`). Aparece com a sessão viva ou encerrada.

**Motivo:** o modo é da conversa, não da task: o painel lateral mostra uma task por vez e some na conversa ainda sem task; o cabeçalho existe em toda conversa do orquestrador e fica ao lado do código dela.

**Alternativas descartadas:**
1. No painel da task, junto da estratégia: daria a impressão de que o modo é da task (D-008 diz conversa) e não apareceria antes da proposta de task.

**Consequências:** a conversa aberta pelo Orca (`AreaDaConversa.tsx`) não ganha seletor (Decisão 82).

---

### Decisão 81: Aviso pendente pela diferença entre `gasto` e `gastoAvisado`

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** o aviso só pode ser digitado com o orquestrador parado (`digitarAviso`). A troca de estratégia tenta uma vez e desiste (`decisoes.ts`, `trocarEstrategia`); para o modo isso não serve, porque o orquestrador abriria os próximos workers no perfil antigo sem saber.

**Escolha:** `app/src/main/registro/gasto.ts`, no molde de `criarDecisoes`:
- `trocar(projetoId, conversa, gasto)`: confere `ehGasto`; lê o JSON (`lerConversa`) e recusa sem arquivo ou sem `claudeSessionId` ("só conversas abertas no app têm modo de gasto") e com o mesmo `gasto` ("a conversa já está neste modo"); grava `{ gasto, gastoTrocadoEm }` com `registrarConversa`; tenta o aviso uma vez; devolve `Entrega` (`gravada: true`, `aviso: 'entregue' | 'pendente'`, `motivo`).
- Pendente é `gasto !== gastoAvisado`. `entregarPendentes(leituras, sessoes)` roda a cada ciclo do motor (`estado.ts:614`), e para cada conversa pendente cujo orquestrador (sessão do app com `vinculo.papel === 'orquestrador'` e `vinculo.conversa` igual, viva) está parado tenta `avisar`, no máximo a cada 15 s por conversa (`INTERVALO_DE_REAVISO_MS`). Entregue, grava `gastoAvisado: gasto` e `gastoAvisadoEm`.
- O texto do aviso usa o `gasto` lido na hora da entrega, não o da troca.
- Uma fila (`emFila`) por instância, como em `decisoes.ts`, para dois avisos não se cruzarem.

**Motivo:** voltar ao modo anterior antes da entrega cancela o aviso sem código extra (AT-G19); depois de uma retomada o aviso continua pendente e sai quando o orquestrador parar (AT-G20); a nova conversa já nasce com `gastoAvisado = gasto` e não avisa nada.

**Alternativas descartadas:**
1. Marcar por data (`gastoAvisadoEm >= gastoTrocadoEm`): avisaria a volta ao modo anterior, que o orquestrador já conhece.
2. Pôr na `filaDeAvisos` das sessões do app (`sessoesDoApp.ts:136`): ela é em memória e por task; o aviso de modo é da conversa e precisa sobreviver a uma saída do app.

**Consequências:** um orquestrador que trabalha muito tempo seguido pode abrir workers no perfil antigo antes de ver o aviso; o cabeçalho mostra "aviso na fila" enquanto isso (M20). Aceito: é a mesma regra dos avisos de decisão.

---

### Decisão 82: Pelo Orca, sem modo

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Escolha:** com `estado.terminaisDoApp` falso, a janela esconde o seletor e a cota e mostra "Pelo Orca a conversa abre sem modo de gasto."; `estado.ts` não repassa `gasto` a `envio.novaConversa`; nada é gravado.

**Motivo:** o Orca abre o orquestrador sem `--model`/`--effort` (`envio.ts:247-250`); gravar um `gasto` que não foi aplicado mostraria uma etiqueta falsa (YAGNI do brainstorm).

**Alternativas descartadas:**
1. Gravar o `gasto` mesmo assim, para a skill seguir nos workers: o orquestrador rodaria fora do perfil e o node mostraria um modo que não vale para ele.

---

### Decisão 83: Conversa sem modo pode ganhar um pelo seletor

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** D-008 diz que conversas antigas aparecem sem etiqueta e seguem como hoje. Não diz se o Marcus pode escolher um modo para elas.

**Escolha:** o seletor do cabeçalho mostra "sem modo" (opção desabilitada) e permite escolher qualquer um dos modos; a partir daí a conversa se comporta como uma aberta naquele modo (etiqueta, aviso, retomada no perfil). Sem escolha, nada muda.

**Motivo:** nada acontece sem ação do Marcus, então D-008 continua valendo; e esconder o seletor obrigaria abrir conversa nova só para mudar o gasto de uma conversa longa.

**Alternativas descartadas:**
1. Seletor só em conversa com modo: mais restrito sem ganho.

---

### Decisão 84: A cota da janela são os chips da faixa, do Claude e do Codex

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Escolha (revista na v1.1, D-009):** `ChipDeCota` sai de `App.tsx` para `app/src/renderer/src/componentes/Cota.tsx`, sem mudar o comportamento; a janela usa `<ChipDeCota provedor="claude" nome="Claude" />` e `<ChipDeCota provedor="codex" nome="Codex" />` ao lado do seletor. Sem `estado.uso` (tracker desligado), os chips não aparecem, como na faixa.

**Motivo:** mesmo dado, mesmo texto e mesmo alerta de 80% que o Marcus já conhece (D-006). Com a D-009 o Econômico passa trabalho para o Codex, então a cota dele também pesa na escolha.

**Alternativas descartadas:**
1. Texto próprio na janela: duas formas de dizer a mesma cota.
2. Só o Claude (versão 1.0 desta decisão): depois da D-009, o Marcus escolheria o Econômico sem ver a cota que ele passa a gastar.

---

### Decisão 85: O Codex como destino de um tipo de trabalho (D-009)

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 (D-009) |

**Contexto:** no Econômico, o trabalho mecânico vai para o Codex (`worker abrir --agente codex`). O app recusa `--modelo`, `--effort` e `--motivo-modelo` no Codex (`RECUSA_DO_CODEX_COM_MODELO`, `app/src/main/canal/workers.ts:107-108`, `:119`) até a frente 7. Um perfil só com `{ modelo, effort }` não tem como dizer "Codex".

**Escolha:** em `gasto.ts`, o destino de cada tipo de trabalho do worker é uma união discriminada por `agente`: `{ agente: 'claude'; modelo; effort; alternativa? }` ou `{ agente: 'codex' }`, sem modelo nem effort. O orquestrador continua `Escolha` (sempre Claude, não sempre o Opus: Decisão 86). `PERFIS.economico.workers.mecanico = { agente: 'codex' }`, e o mesmo no Ultra Econômico (Decisão 86); Padrão, Máximo e All In continuam com Sonnet 5.5 (`medium`, `high`, `high`), e o Codex segue opcional neles a critério do orquestrador (regra da U3, não da tabela). O build é `{ agente: 'claude', modelo: 'claude-opus-5-5' }` em todos. `resumoDoPerfil` escreve "mecânico Codex".

**Motivo:** o tipo impede escrever um modelo ou effort para o Codex que o app recusaria, e deixa a U3 copiar a tabela sem traduzir. O app continua sem validar o perfil dos workers (D-004): a regra de abrir o Codex é da skill (U3-R5 do DEFINE).

**Alternativas descartadas:**
1. Campo `modelo: 'codex'` na mesma forma: misturaria um agente com os ids de `MODELOS_DO_CLAUDE` e quebraria `ehModeloDoClaude`.
2. Deixar o Codex só no texto da skill: a janela mostraria "mecânico Sonnet 5.5 low" no Econômico, que não é o que vai rodar.
3. O app abrir o mecânico no Codex sozinho: o app não sabe o tipo de trabalho do worker (`--papel` é texto livre) e D-004 deixou a escolha com o orquestrador.

**Consequências:** quem lê `workers.<tipo>` precisa olhar `agente` antes de `modelo`. Se o `codex` não abrir na máquina (o app recusa com "não achei o codex"), a decisão de para onde cair é da U3, com o Marcus (DEFINE, "Requisitos da U3").

---

### Decisão 86: Cinco modos, e o orquestrador deixa de ser sempre o Opus

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 (task dois-modos-de-gasto-extremos, D-002 a D-004, de 24/11/2026) |

**Contexto:** o Marcus pediu dois modos extremos. D-002 da task fixou nomes e ordem, do mais barato ao mais caro: Ultra Econômico (`ultra-economico`), Econômico, Padrão, Máximo (`maximo`) e All In (`all-in`). O Máximo é o perfil que se chamava All In; o valor `all-in` passa a ser o novo extremo. D-003 deu o perfil do Ultra Econômico, com o orquestrador no `claude-sonnet-5-5` `medium`; D-004, o do All In novo, com o orquestrador no `claude-opus-5-5` `xhigh` e o build em `max`.

**Escolha:** `GASTOS` passa a ter os cinco valores nessa ordem, que é a do seletor da janela, do `<select>` do cabeçalho, das colunas da tabela da skill e da mensagem de recusa. `PERFIS.maximo` é o antigo `PERFIS['all-in']` sem mudança; `PERFIS['ultra-economico']` e o novo `PERFIS['all-in']` seguem D-003 e D-004. Nada no app supunha o orquestrador no Opus fora dos testes e dos textos: `escolhaDoGasto` já devolvia o modelo do perfil, `tituloDoOrquestrador` já usa `rotuloDoModelo` ("Ultra Econômico · Sonnet 5.5 · medium") e a retomada já repassa `--model`. As etiquetas ganham duas cores: as dos modos baratos são frias (verde claro no Ultra Econômico, o verde-água do Econômico), o Padrão fica neutro, e as dos caros são quentes (o rosa do antigo All In vai com o perfil para o Máximo; o All In novo fica magenta).

**Motivo:** a ordem do mais barato ao mais caro deixa o Padrão no meio, marcado ao abrir, e o rótulo sempre escrito faz da cor um reforço, não o sinal. Manter o perfil com o nome novo (Máximo) e dar o valor `all-in` ao extremo segue D-002 ao pé da letra; sem conversa gravada com `gasto`, não há migração.

**Alternativas descartadas:**
1. Guardar `all-in` para o perfil antigo e criar um valor novo para o extremo (ex.: `all-in-max`): contraria D-002, que deu `maximo` ao antigo.
2. Mapear os valores antigos na leitura do JSON: não há o que mapear (conferido: nenhuma conversa tinha `gasto`).

**Consequências:** a premissa "orquestrador sempre `claude-opus-5-5`" sai de SC1, M6, AT-G05 e da integração com o Claude Code. Os níveis `xhigh` e `max` valem para Opus 5.5, Sonnet 5.5, Haiku 5.5 e Fable 5.2 (documentação do Claude Code, "Adjust effort level", conferida em 24/11/2026); se um dia o Claude Code recusar uma combinação, vale o tratamento de "`claude` recusa a combinação modelo/effort". O seletor da janela ganha `flex-wrap` para não estourar a largura com cinco rótulos.

---

## Manifesto de arquivos

Ordem de construção. Sem banco, sem dependência nova. Onda 1 é a U1; onda 2 é a U4, que consome os contratos da onda 1 (`gasto` no JSON, `ConversaLida`, `Vinculo`, retomada pelo modo atual).

| # | Arquivo | Ação | Função | Agente | Depende de | Unidade | Onda | Contrato |
|---|---|---|---|---|---|---|---|---|
| 1 | `app/src/shared/gasto.ts` + `gasto.test.ts` | Criar | `GASTOS`, `Gasto`, `GASTO_INICIAL`, `ROTULO_DO_GASTO`, `ehGasto`, `MENSAGEM_DO_GASTO`, `DestinoDoTrabalho` (Claude ou Codex), `PERFIS`, `escolhaDoGasto`, `resumoDoPerfil`, `fraseDoGasto` | (geral) | - | U1 | 1 | Entrega à U3 a tabela de perfis |
| 2 | `app/src/shared/protocolo.ts` | Alterar | `Vinculo.gasto`, `.avisoDeGastoPendente`; `Sessao.abertura`; `TaskCartao.gasto`; `ConversaSemTask.gasto`; `PonteOrq.novaConversa(…, gasto)` e `.trocarGasto` | (geral) | 1 | U1 (`trocarGasto`: U4) | 1 | - |
| 3 | `app/src/main/orca/envio.ts` + `envio.test.ts` | Alterar | `pedidoDeAbertura(…, gasto?)` com `fraseDoGasto` | (geral) | 1 | U1 | 1 | Entrega à U3 a frase da linha de abertura |
| 4 | `app/src/main/terminais/catalogo.ts` | Alterar | `RegistroDeSessao.gasto?: Gasto \| null`; comentários de `modelo`/`effort` | (geral) | 1 | U1 | 1 | - |
| 5 | `app/src/main/terminais/sessoesDoApp.ts` + `sessoesDoApp.test.ts` | Alterar | `novaConversa(…, gasto)`; `escolhaDoOrquestrador`; `retomar`, `retomarConversa`, `trazerDoOrca`; `paraSessao` com `abertura` | (geral) | 1, 3, 4 | U1 | 1 | Entrega `gasto`/`gastoAvisado` no `C-xxxxxx.json` |
| 6 | `app/src/main/registro/projetos.ts` + `projetos.test.ts` | Alterar | `ConversaLida.gasto`/`.gastoAvisado`; `lerProjeto`; `montarTasks` (cartões e vínculo) | (geral) | 1, 2 | U1 | 1 | Entrega à U4 `avisoDeGastoPendente` |
| 7 | `app/src/main/estado.ts` + `estado.test.ts` | Alterar | `novaConversa(…, gasto)` (Orca sem `gasto`) | (geral) | 5 | U1 | 1 | - |
| 8 | `app/src/main/ipc.ts`, `app/src/preload/index.ts` | Alterar | `'conversa.nova'` com `gasto` | (geral) | 1, 2 | U1 | 1 | - |
| 9 | `app/src/shared/fluxo.ts` + `fluxo.test.ts` | Alterar | `SessaoDoFluxo` com `abertura`; `tituloDoOrquestrador`, `dicaDoOrquestrador` | (geral) | 1, 2 | U1 | 1 | - |
| 10 | `app/src/renderer/src/componentes/Cota.tsx`, `App.tsx` | Criar / Alterar | `ChipDeCota` movido; `FaixaDeStatus` importa | (geral) | - | U1 | 1 | - |
| 11 | `app/src/renderer/src/componentes/Gasto.tsx` | Criar | `EtiquetaDoGasto`, `SeletorDeGasto`, `ResumoDoPerfil` | (geral) | 1 | U1 | 1 | - |
| 12 | `app/src/renderer/src/componentes/NovaConversa.tsx` | Alterar | Seletor, resumo e cota (chips do Claude e do Codex); `gasto` na chamada; dica do Orca | (geral) | 8, 10, 11 | U1 | 1 | - |
| 13 | `app/src/renderer/src/telas/Quadro.tsx`, `componentes/lista/LinhaDaSessao.tsx` | Alterar | `EtiquetaDoGasto` nos dois cartões e na linha do orquestrador | (geral) | 2, 11 | U1 | 1 | - |
| 14 | `app/src/renderer/src/estilo.css` | Alterar | `.etiqueta-gasto[data-gasto]`, `.seletor-gasto`, `.resumo-perfil`, `.cota-da-janela` | (geral) | 11 | U1 | 1 | - |
| 15 | `app/test/aceite/terminal.test.ts` | Alterar | AT-T01 abre em Econômico e confere a linha, o JSON e a transcrição; AT-T07 confere `--effort low` e o `effort` na retomada | (geral) | 1 a 14 | U1 | 1 | - |
| 16 | `app/src/main/registro/gasto.ts` + `gasto.test.ts` | Criar | `avisoDeGasto`, `criarAvisosDeGasto` (`trocar`, `entregarPendentes`) | (geral) | 1, 6 | U4 | 2 | Entrega à U3 o texto do aviso de troca |
| 17 | `app/src/main/estado.ts` + `estado.test.ts` | Alterar | `trocarGasto`; `entregarPendentes` no ciclo | (geral) | 16 | U4 | 2 | - |
| 18 | `app/src/main/ipc.ts`, `app/src/preload/index.ts` | Alterar | `'conversa.gasto'`; `trocarGasto` | (geral) | 2, 17 | U4 | 2 | - |
| 19 | `app/src/renderer/src/componentes/Gasto.tsx`, `telas/ConversaNoTerminal.tsx`, `estilo.css` | Alterar | `TrocarGasto` no cabeçalho, "aviso na fila" | (geral) | 11, 18 | U4 | 2 | - |
| 20 | `README.md` | Alterar | Seção "Modos de gasto": os três perfis (com o Codex no mecânico do Econômico), onde o modo aparece, como trocar, o que só vale depois da U3 | (geral) | 1 a 19 | U1/U4 | 2 | - |

**Total:** 20 itens, 27 arquivos contando testes e o CSS. Nenhum arquivo de `plugin/` muda.

---

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| (geral), no modelo `claude-opus-5-5` | 1 a 20 | É a sessão de build do Marcus. Não há especialista em Electron entre os agentes do projeto; as mudanças seguem padrões que já existem no próprio código (`@shared/modelos`, `criarDecisoes`, `TrocarEstrategia`, `ChipDeCota`). Os itens são pequenos e dependentes entre si (tipos compartilhados), então a própria sessão faz, sem Codex |

---

## Padrões de código

### Padrão 1: os perfis (`app/src/shared/gasto.ts`)

```typescript
import { type ModeloDoClaude, type NivelDeEffort, MODELOS_DO_CLAUDE } from './modelos'

// Modos de gasto da conversa (D-002 a D-008; cinco pela Decisão 86). Nome `gasto`, nunca `modo` (reservado pela fila, frente 5).
export const GASTOS = ['ultra-economico', 'economico', 'padrao', 'maximo', 'all-in'] as const // do mais barato ao mais caro
export type Gasto = (typeof GASTOS)[number]
export const GASTO_INICIAL: Gasto = 'padrao' // a janela abre sempre aqui (D-008)

export const ROTULO_DO_GASTO: Record<Gasto, string> = {
  'ultra-economico': 'Ultra Econômico', economico: 'Econômico', padrao: 'Padrão', maximo: 'Máximo', 'all-in': 'All In'
}
export const ehGasto = (valor: unknown): valor is Gasto => typeof valor === 'string' && (GASTOS as readonly string[]).includes(valor)
export const MENSAGEM_DO_GASTO = `o modo de gasto aceita ${GASTOS.join(', ')}`

export type Escolha = { modelo: ModeloDoClaude; effort: NivelDeEffort }
export type TrabalhoDoWorker = 'build' | 'julgamento' | 'fatos' | 'mecanico'
/**
 * Para onde vai um tipo de trabalho do worker (Decisão 85). Claude com modelo e effort; Codex sem os dois, porque o
 * app recusa modelo e effort no Codex até a frente 7 (D-009). `alternativa` é a variação que a skill já conhece.
 */
export type DestinoDoTrabalho =
  | ({ agente: 'claude' } & Escolha & { alternativa?: Escolha & { quando: string } })
  | { agente: 'codex' }
export type PerfilDeGasto = {
  orquestrador: Escolha // sempre Claude; Sonnet 5.5 no Ultra Econômico, Opus 5.5 nos outros
  workers: Record<TrabalhoDoWorker, DestinoDoTrabalho>
  fable: 'nunca' | 'excecao' | 'liberado'
}
const claude = (modelo: ModeloDoClaude, effort: NivelDeEffort, alternativa?: Escolha & { quando: string }): DestinoDoTrabalho =>
  ({ agente: 'claude', modelo, effort, ...(alternativa ? { alternativa } : {}) })
const CODEX: DestinoDoTrabalho = { agente: 'codex' }

const opus = 'claude-opus-5-5', sonnet = 'claude-sonnet-5-5', haiku = 'claude-haiku-5-5', fable = 'claude-fable-5-2'

export const PERFIS: Record<Gasto, PerfilDeGasto> = {
  'ultra-economico': {
    orquestrador: { modelo: sonnet, effort: 'medium' }, // o único fora do Opus (Decisão 86)
    workers: { build: claude(opus, 'low'), julgamento: claude(sonnet, 'medium'), fatos: claude(haiku, 'low'), mecanico: CODEX },
    fable: 'nunca'
  },
  economico: {
    orquestrador: { modelo: opus, effort: 'low' },
    workers: {
      build: claude(opus, 'medium'),
      julgamento: claude(sonnet, 'high'),
      fatos: claude(haiku, 'low'),
      mecanico: CODEX // D-009: `worker abrir --agente codex`, sem modelo nem effort
    },
    fable: 'nunca'
  },
  padrao: {
    orquestrador: { modelo: opus, effort: 'medium' },
    workers: {
      build: claude(opus, 'high', { modelo: opus, effort: 'xhigh', quando: 'unidade de risco' }),
      julgamento: claude(opus, 'high'),
      fatos: claude(sonnet, 'medium', { modelo: haiku, effort: 'low', quando: 'volume mecânico' }),
      mecanico: claude(sonnet, 'medium') // Codex opcional, a critério do orquestrador (U3)
    },
    fable: 'excecao'
  },
  maximo: { // o All In até a v1.1, só renomeado
    orquestrador: { modelo: opus, effort: 'high' },
    workers: {
      build: claude(opus, 'xhigh'),
      julgamento: claude(fable, 'high'),
      fatos: claude(sonnet, 'high'),
      mecanico: claude(sonnet, 'high') // Codex opcional, a critério do orquestrador (U3)
    },
    fable: 'liberado'
  },
  'all-in': {
    orquestrador: { modelo: opus, effort: 'xhigh' },
    workers: { build: claude(opus, 'max'), julgamento: claude(fable, 'xhigh'), fatos: claude(opus, 'high'), mecanico: claude(sonnet, 'high') },
    fable: 'liberado'
  }
}

/** Modelo e effort do orquestrador para a linha do `claude`; sem modo, nada (o padrão do Claude Code, M12). */
export const escolhaDoGasto = (g: Gasto | null): { gasto: Gasto | null; modelo: string | null; effort: string | null } =>
  g ? { gasto: g, ...PERFIS[g].orquestrador } : { gasto: null, modelo: null, effort: null }

/** "Orquestrador Opus 5.5 low · build Opus 5.5 medium · julgamento Sonnet 5.5 high · fatos Haiku 5.5 low · mecânico Codex · Fable nunca" (S1). */
export function resumoDoPerfil(g: Gasto): string { /* monta com MODELOS_DO_CLAUDE e os níveis */ }

export const fraseDoGasto = (g: Gasto): string => `Modo de gasto: ${ROTULO_DO_GASTO[g]} (gasto=${g}).`
```

### Padrão 2: abrir e retomar o orquestrador (`sessoesDoApp.ts`)

```typescript
novaConversa(projeto: Projeto, pedido: string, anexos: string[] = [], gasto: unknown = GASTO_INICIAL) {
  // Pedido, anexos e modo conferidos antes de tudo: com qualquer recusa, nada é gravado (M4).
  const validado = validarPedido(pedido, anexos)
  if (!ehGasto(gasto)) throw new RecusaDoApp(MENSAGEM_DO_GASTO)
  // ... como hoje até o registrarConversa:
  registrarConversa(projeto.caminho, conversa, { agente: 'claude', origem: 'app', sessionId: null, claudeSessionId, terminalApp: id, gasto, gastoAvisado: gasto, ...camposDoRegistro(naBranch) })
  const escolha = escolhaDoGasto(gasto)
  const registro = catalogo.criar({ ..., gasto: escolha.gasto, modelo: escolha.modelo, effort: escolha.effort })
  iniciarProcesso(registro, argumentosDoClaude({ nova: claudeSessionId }, pedidoDeAbertura(conversa, projeto, camposDoRegistro(naBranch), gasto), escolha), true)
}

/** Decisões 75 e 76: o modo atual da conversa; o catálogo só quando o JSON sumiu; sem nenhum, sem flags. */
function escolhaDoOrquestrador(projetoCaminho: string | undefined, conversa: string | null, r: RegistroDeSessao | null) {
  const doArquivo = projetoCaminho && conversa ? (lerConversa(projetoCaminho, conversa) as { gasto?: unknown } | null) : null
  const gasto = ehGasto(doArquivo?.gasto) ? doArquivo.gasto : doArquivo === null && ehGasto(r?.gasto) ? r.gasto : null
  return escolhaDoGasto(gasto)
}

// retomar(id), para orquestrador com conversa:
const escolha = r.papel === 'orquestrador' && r.conversa ? escolhaDoOrquestrador(deps.projeto(r.projetoId)?.caminho, r.conversa, r) : { gasto: r.gasto ?? null, modelo: r.modelo ?? null, effort: r.effort ?? null }
catalogo.mudar(id, { gasto: escolha.gasto, modelo: escolha.modelo, effort: escolha.effort }, true)
iniciarProcesso(catalogo.obter(id) as RegistroDeSessao, argumentosDoClaude({ retomar: r.claudeSessionId }, null, escolha), false)
// retomarConversa (os dois ramos) e trazerDoOrca: o mesmo, com o projeto e a conversa que já recebem.
```

`argumentosDoClaude` não muda: o `--model` e o `--effort` já vêm depois dos extras (Decisões 34 e 40).

### Padrão 3: troca e aviso (`app/src/main/registro/gasto.ts`)

```typescript
export const avisoDeGasto = (conversa: string, g: Gasto): string =>
  `O Marcus trocou o modo de gasto da conversa ${conversa} para ${ROTULO_DO_GASTO[g]} (gasto=${g}). ` +
  'Abra os próximos workers no perfil deste modo; os que já estão abertos seguem como estão.'

export type DepsDosAvisosDeGasto = {
  projeto(projetoId: string): Projeto | undefined
  /** Sessão do app, viva, ligada como orquestrador desta conversa no retrato atual. */
  orquestradorDaConversa(projetoId: string, conversa: string): Sessao | null
  /** Digita a linha fixa; lança quando não pode (o mesmo `avisar` das decisões). */
  avisar(sessao: Sessao, texto: string): Promise<void>
  agora?: () => number
}

export function criarAvisosDeGasto(deps: DepsDosAvisosDeGasto) {
  // emFila e ultimaTentativa como em criarDecisoes.
  async function avisarSePendente(projetoId: string, conversa: string): Promise<Entrega> {
    const projeto = projetoDe(projetoId)
    const atual = lerConversa(projeto.caminho, conversa) as { gasto?: unknown; gastoAvisado?: unknown } | null
    if (!ehGasto(atual?.gasto) || atual.gasto === atual.gastoAvisado) return { gravada: true, aviso: 'entregue', motivo: null }
    const sessao = deps.orquestradorDaConversa(projetoId, conversa)
    if (!sessao || sessao.estado !== 'done') return { gravada: true, aviso: 'pendente', motivo: 'o aviso sai quando o orquestrador parar' }
    try {
      await deps.avisar(sessao, avisoDeGasto(conversa, atual.gasto))
    } catch (erro) {
      return { gravada: true, aviso: 'pendente', motivo: motivoDe(erro) }
    }
    registrarConversa(projeto.caminho, conversa, { gastoAvisado: atual.gasto, gastoAvisadoEm: new Date(agora()).toISOString() })
    return { gravada: true, aviso: 'entregue', motivo: null }
  }

  return {
    async trocar(projetoId: string, conversa: string, gasto: unknown): Promise<Entrega> {
      // Recusa é a de `../orca/envio`, a mesma que o motor já devolve à tela.
      if (!ehGasto(gasto)) throw new Recusa(MENSAGEM_DO_GASTO)
      const projeto = projetoDe(projetoId)
      const atual = lerConversa(projeto.caminho, conversa) as { gasto?: unknown; claudeSessionId?: unknown } | null
      if (!atual || typeof atual.claudeSessionId !== 'string') throw new Recusa('só conversas abertas no app têm modo de gasto')
      if (atual.gasto === gasto) throw new Recusa('a conversa já está neste modo')
      registrarConversa(projeto.caminho, conversa, { gasto, gastoTrocadoEm: new Date(agora()).toISOString() })
      return emFila(() => avisarSePendente(projetoId, conversa))
    },
    /** No ciclo do motor: conversas com `gasto !== gastoAvisado`, no máximo uma tentativa a cada 15 s por conversa. */
    async entregarPendentes(pendentes: { projetoId: string; conversa: string }[]): Promise<number> { /* ... */ }
  }
}
```

### Padrão 4: o node do orquestrador (`fluxo.ts`)

```typescript
type Abertura = NonNullable<Sessao['abertura']>

function tituloDoOrquestrador(task: TaskCartao, abertura: Abertura | null): string {
  if (!task.gasto) return 'Orquestrador'
  const partes = [ROTULO_DO_GASTO[task.gasto]]
  if (abertura?.modelo && abertura.effort) partes.push(rotuloDoModelo(abertura.modelo), abertura.effort)
  return partes.join(' · ')
}

function dicaDoOrquestrador(task: TaskCartao, abertura: Abertura | null, texto: string): string {
  if (!task.gasto) return texto
  const linhas = [`modo ${ROTULO_DO_GASTO[task.gasto]} · ${abertura?.modelo ?? 'modelo padrão'} · ${rotuloDoEffort(abertura?.effort ?? null)}`]
  if (abertura?.gasto && abertura.gasto !== task.gasto) {
    linhas.push(`abriu em ${ROTULO_DO_GASTO[abertura.gasto]}; passa a ${ROTULO_DO_GASTO[task.gasto]} quando for retomado`)
  }
  return [...linhas, texto].join('\n')
}
```

---

## Fluxos

```text
Abrir (U1)
1. Janela: gasto = 'padrao' ao montar; o Marcus escolhe; "Abrir conversa"
2. window.orq.novaConversa(p, pedido, anexos, gasto) → IPC confere ehGasto
3. motor.novaConversa → app.novaConversa: valida pedido, anexos e gasto → C-x.md → worktree → C-x.json {gasto, gastoAvisado}
   → catálogo {gasto, modelo, effort} → claude ... --model <perfil> --effort <perfil> "Use a skill orq. ... Modo de gasto: X (gasto=x). Leia o pedido ..."
4. Retrato: ConversaLida.gasto → cartão, vínculo, node; Sessao.abertura → node

Retomar (U1)
"Retomar" | "Retomar o orquestrador" | "Trazer para o app"
   → escolhaDoOrquestrador(projeto, conversa, registro) → catálogo.mudar({gasto, modelo, effort})
   → claude --resume <id> ... --model ... --effort ...   (conversa sem gasto: sem os dois)

Trocar (U4)
1. Cabeçalho: escolhe o modo e "Trocar" → window.orq.trocarGasto(p, C-x, g)
2. IPC 'conversa.gasto' confere projeto, conversa e ehGasto → motor.trocarGasto → avisosDeGasto.trocar
3. Recusas (mesmo modo, fora da lista, conversa sem claudeSessionId) → nada gravado
4. C-x.json {gasto, gastoTrocadoEm}; registroSujo; tenta o aviso
   ├─ orquestrador parado → digitarAviso(linha fixa) → C-x.json {gastoAvisado, gastoAvisadoEm} → "o orquestrador foi avisado"
   └─ trabalhando / fechado / tela ocupada → "o aviso sai quando ele parar"; cabeçalho com "aviso na fila"
5. Ciclo do motor: entregarPendentes (≥ 15 s entre tentativas por conversa) até gasto === gastoAvisado
6. O processo vivo não muda; na próxima retomada, abre no perfil novo (fluxo "Retomar")
```

---

## Como cada teste de aceite é verificado

| AT | Verificação |
|---|---|
| AT-G01 | Manual no app (o diálogo monta a cada abertura; o estado inicial é `GASTO_INICIAL`): abrir com Ctrl+N, trocar para All In, Esc, abrir de novo. Unitário: `gasto.test` com `GASTO_INICIAL === 'padrao'` e `resumoDoPerfil` dos cinco modos |
| AT-G02 | Manual no app: comparar os chips do Claude e do Codex da janela com os da faixa; desligar a leitura (sem `uso.json`) e ver "sem dado". `ChipDeCota` é o mesmo componente nos dois lugares |
| AT-G03 | Unitário `sessoesDoApp.test`: `novaConversa(projeto, 'x', [], 'economico')` → JSON com `gasto`/`gastoAvisado`, argumentos do `spawn` com `--model claude-opus-5-5 --effort low` depois dos extras e antes do pedido, pedido com a frase, catálogo com os três campos. `envio.test`: `pedidoDeAbertura` com e sem branch, com a frase antes de "Leia o pedido". Aceite real (`terminal.test.ts`, AT-T01 alterado): o motor abre a conversa com `'economico'` e confere o JSON |
| AT-G04 | Aceite real (`terminal.test.ts`, AT-T02, depois da proposta da task): ler `~/.claude/projects/*/<claudeSessionId>.jsonl` do orquestrador; toda linha `"type":"assistant"` com `message.model !== '<synthetic>'` tem `message.model === 'claude-opus-5-5'` e `effort === 'low'` |
| AT-G05 | Unitário `sessoesDoApp.test` com `padrao`, `maximo` e `all-in` (linha, frase e catálogo) e um teste do `ultra-economico` (`--model claude-sonnet-5-5 --effort medium` na abertura e na retomada); `gasto.test` com `PERFIS[g].orquestrador` dos cinco e os perfis inteiros de Máximo, Ultra Econômico e All In |
| AT-G06 | Unitário `sessoesDoApp.test`: os cinco valores lançam `RecusaDoApp` com `MENSAGEM_DO_GASTO`; a pasta `.claude/orq/conversas` continua vazia, o catálogo sem registro novo, `spawn` nunca chamado, `criarConversaNaBranch` não criou branch. O IPC confere com `ehGasto`, a mesma função de `gasto.test`; não há teste próprio de IPC no app (nenhum handler tem) |
| AT-G07 | Unitário `sessoesDoApp.test` e `estado.test`: chamada sem `gasto` grava `padrao` e passa `--effort medium` |
| AT-G08 | Unitário `sessoesDoApp.test` com `argumentosExtras: () => ['--effort', 'max']`: o índice de `--effort low` é maior que o do extra |
| AT-G09 | Unitário `sessoesDoApp.test`: orquestrador encerrado, JSON com `economico`, `retomar(id)` → `--resume`, `--model claude-opus-5-5`, `--effort low`; catálogo atualizado. Aceite real (`terminal.test.ts`, AT-T07 alterado): na retomada, a linha tem `--effort low` e a última linha `assistant` da transcrição tem `effort === 'low'`. No app: Sair pelo ícone, abrir, Retomar |
| AT-G10 | Unitário `sessoesDoApp.test`: `retomarConversa` com dono livre e sem dono, JSON `all-in` → `--effort xhigh`, catálogo `gasto: 'all-in'`. A retomada do AT-G09 passa o JSON a `ultra-economico` e prova a troca de modelo (`--model claude-sonnet-5-5`) |
| AT-G11 | Unitário `sessoesDoApp.test`: `trazerDoOrca` com `conversa` cujo JSON tem `padrao` → `--effort medium`; com JSON sem `gasto` → linha sem `--model`/`--effort` |
| AT-G12 | Unitário `fluxo.test`: task com `gasto: 'economico'` e sessão do orquestrador com `abertura` `{ economico, claude-opus-5-5, low }` → título "Econômico · Opus 5.5 · low", dica com "modo Econômico", o id e "effort low", texto = estratégia; Ultra Econômico → "Ultra Econômico · Sonnet 5.5 · medium"; All In → "All In · Opus 5.5 · xhigh". No app: Fluxo da task |
| AT-G13 | Unitário `projetos.test`: `montarTasks` com conversa `gasto: 'economico'` → `TaskCartao.gasto`, `ConversaSemTask.gasto` e o `Vinculo` do orquestrador com `gasto`. No app: Quadro e lista |
| AT-G14 | Unitário `projetos.test` (conversa sem `gasto` → `null` nos três lugares; `gasto: 'turbo'` à mão → `null`), `fluxo.test` (título "Orquestrador", dica = texto), `sessoesDoApp.test` (registro sem `gasto` e JSON sem `gasto` → retomada sem `--model`/`--effort`). No app: abrir com o `sessoes.json` real e as conversas reais |
| AT-G15 | Unitário `estado.test`: sem app, `novaConversa(…, 'economico')` chama `envio.novaConversa` e o JSON gravado não tem `gasto`. No app: abrir sem os terminais do app e ver a dica no lugar do seletor |
| AT-G16 | Unitário `gerente.test`: `ambienteLimpo({ CLAUDE_CODE_SUBAGENT_MODEL: 'x', CLAUDE_CODE_SUBAGENT_MODEL_FORCE: 'x', CLAUDE_CODE_EFFORT_LEVEL: 'max', PATH: 'p' }, {})` devolve só `PATH` |
| AT-G17 | Unitário `registro/gasto.test`: `trocar` com orquestrador parado → JSON `gasto`/`gastoTrocadoEm`, `avisar` chamado uma vez com o texto de `avisoDeGasto`, `gastoAvisado` gravado, `Entrega` `entregue`. `fluxo.test`: `abertura.gasto = 'padrao'`, `task.gasto = 'economico'` → título "Econômico · Opus 5.5 · medium" e a linha "abriu em Padrão; passa a Econômico quando for retomado". No app: trocar no cabeçalho e ver o terminal, o aviso na tela e as etiquetas |
| AT-G18 | Unitário `registro/gasto.test`: orquestrador `working` → `pendente`, `avisar` não chamado; depois `done` e 15 s → `entregarPendentes` entrega uma vez; antes dos 15 s não tenta. `projetos.test`: `avisoDeGastoPendente` verdadeiro com `gasto !== gastoAvisado` |
| AT-G19 | Unitário `registro/gasto.test`: `trocar('economico')` com orquestrador trabalhando, `trocar('padrao')` antes de ele parar → nenhum `avisar`; `gastoAvisado` continua `padrao`; `entregarPendentes` não acha pendente |
| AT-G20 | Unitário: `retomar` com JSON `economico` e `gastoAvisado: 'padrao'` → `--effort low` (`sessoesDoApp.test`); `entregarPendentes` com o orquestrador retomado parado → aviso (`registro/gasto.test`) |
| AT-G21 | Unitário `registro/gasto.test`: mesmo modo, `'turbo'` e conversa sem `claudeSessionId` lançam a recusa; `registrarConversa` não grava (JSON byte a byte igual); `avisar` não chamado |
| AT-G22 | Unitário `registro/gasto.test` + `sessoesDoApp.test`: depois de `trocar`, o único texto digitado é o de `avisoDeGasto` (nada que comece com `/`); `spawn` não é chamado de novo; o catálogo do orquestrador mantém `effort: 'medium'`. No app: conferir na transcrição a resposta seguinte com `effort = medium` |
| AT-G23 | Unitário `registro/gasto.test`: conversa com `claudeSessionId` e sem `gasto` → `trocar('padrao')` grava e avisa. `sessoesDoApp.test`: a retomada seguinte sai com `--effort medium` |
| AT-G24 | Unitário `gasto.test`: `PERFIS.economico.workers.mecanico` é `{ agente: 'codex' }` (sem `modelo` nem `effort`); o mesmo no `ultra-economico`; `PERFIS.padrao`, `PERFIS.maximo` e `PERFIS['all-in']` têm o mecânico `agente: 'claude'`, `claude-sonnet-5-5`, `medium`/`high`/`high`; `workers.build` é `agente: 'claude'`, `claude-opus-5-5` nos cinco; nenhum perfil com Fable `nunca` tem `claude-fable-5-2` como ponto de partida; `resumoDoPerfil('economico')` contém "mecânico Codex" e não contém "mecânico Sonnet". O tipo `DestinoDoTrabalho` não aceita `modelo` com `agente: 'codex'` (conferido no typecheck com um `// @ts-expect-error`). No app: marcar Econômico na janela e ler o resumo |
| SC7 | `npm run check` em `app/`, `node --test plugin/skill/orq/scripts` (não muda, mas roda) e `npm run aceite:terminal` |

---

## Integrações

| Sistema | Tipo | Autenticação |
|---|---|---|
| Claude Code | Processo `claude.exe` do orquestrador com `--model <modelo do perfil> --effort <nível>` (Sonnet 5.5 no Ultra Econômico, Opus 5.5 nos outros) na abertura e nas retomadas; leitura de `~/.claude/projects/**/*.jsonl` só no aceite | Login do Marcus |
| Registro do projeto | `C-xxxxxx.json` com três campos novos, pelo `registrarConversa`/`lerConversa` do `registro.mjs` (sem mudar o script) | Arquivo local |

O app continua sem usar rede.

---

## Impacto em schema

Nenhum banco.

| Objeto | Mudança | Volta atrás |
|---|---|---|
| `.claude/orq/conversas/C-xxxxxx.json` | Ganha `gasto`, `gastoAvisado`, `gastoTrocadoEm`, `gastoAvisadoEm` (todos opcionais) | A versão anterior do app e o `registro.mjs` ignoram os campos; a skill antiga também |
| `sessoes.json` (catálogo do app) | Sessão de orquestrador ganha `gasto` e passa a ter `modelo`/`effort` | A versão anterior ignora `gasto` e passaria a **retomar o orquestrador com o `modelo`/`effort` gravados** pelo `retomar` genérico (`sessoesDoApp.ts:728`): efeito aceitável (é o perfil em que ele abriu) |

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Tipos | App inteiro | - | `npm run typecheck` em `app/` |
| Unitário | Perfis e textos; frase de abertura; abrir, validar e retomar o orquestrador pelos cinco caminhos; leitura das conversas e cartões/vínculos; node do orquestrador; troca, recusas, aviso pendente, volta antes da entrega; ambiente limpo | `gasto.test.ts` (shared), `envio.test.ts`, `sessoesDoApp.test.ts`, `projetos.test.ts`, `fluxo.test.ts`, `registro/gasto.test.ts`, `estado.test.ts`, `gerente.test.ts` | `vitest` (`npm run test`) |
| Aceite | AT-G03, AT-G04 e AT-G09 com o Claude Code real | `app/test/aceite/terminal.test.ts` | `npm run aceite:terminal`. Sem conversa a mais: o AT-T01 passa a abrir em Econômico (Opus `low`, o mais barato) e o AT-T07 já retoma a mesma conversa. Os outros quatro modos ficam no unitário e no passo a passo; o Ultra Econômico, o único com o orquestrador fora do Opus, tem teste próprio em `sessoesDoApp.test` |
| Visual | Janela com seletor, resumo e cota; etiquetas; node; cabeçalho com seletor e "aviso na fila" | - | Captura da janela (`ORQ_CAPTURA`) |

---

## Tratamento de erros

| Erro | Tratamento | Tenta de novo? |
|---|---|---|
| `gasto` fora da lista ao abrir | Recusa no IPC ou no app antes de qualquer gravação (M4) | Manual |
| `gasto` fora da lista no JSON (editado à mão) | Lido como `null`: sem etiqueta, retomada sem flags, troca permitida | - |
| JSON da conversa ilegível na retomada | `gasto` do catálogo (Decisão 75); sem ele, sem flags | - |
| Troca recusada (mesmo modo, valor inválido, conversa do Orca) | `Recusa` com o texto; nada gravado; aviso de erro na tela | Manual |
| Aviso não entregue (orquestrador trabalhando, fechado, com pedido aberto ou rascunho) | Fica pendente; "aviso na fila" no cabeçalho; o ciclo tenta a cada ≥ 15 s | Automático |
| Aviso digitado mas `gastoAvisado` não gravado (arquivo preso) | Próxima tentativa achará pendente e digitará de novo: risco de aviso duplicado. Mitigação: como em `decisoes.ts` (`semMarca`), guardar em memória que o texto já saiu e só regravar a marca | Automático (só a marca) |
| `claude` recusa a combinação modelo/effort | Como nos workers: erro no terminal, orquestrador encerrado (Decisão 39). `medium` e `high` no Opus 5.5 já aparecem em transcrições reais; `low` é provado pelo aceite AT-G04; `xhigh`/`max` e o Sonnet 5.5 `medium` estão na tabela de níveis por modelo da documentação (Decisão 86) | Manual |
| O Marcus digita `/effort` ou `/model` no terminal do orquestrador | Vence o modo até a próxima retomada (premissa 2) e grava o padrão dele (premissa 4). O node mostra o que o app abriu | - |

Uma falha nunca aparece como sucesso: a etiqueta mostra o que está gravado, o node mostra o que o processo abriu, e o aviso pendente aparece como pendente.

---

## Segurança

- **Nada de texto livre na linha de comando.** `gasto`, modelo e effort só saem de listas fechadas; a frase usa só o rótulo e o valor da lista.
- **IPC validado** no processo de fundo (`exigir` com `ehGasto` e as expressões de projeto e conversa); a tela nunca manda caminho.
- **O aviso é texto fixo**, montado no processo de fundo a partir do valor validado; nada do JSON é digitado sem passar por `ehGasto`.

---

## Riscos e pontos ainda não testados

| Ponto | Situação | Quando resolve |
|---|---|---|
| Tabela em dois lugares (`gasto.ts` e `contrato-worker.md`) | A U3 copia; pode divergir | U3: teste que lê `contrato-worker.md` e confere contra `PERFIS`, inclusive o destino Codex |
| `codex` não abrir (desinstalado, fora do PATH) | O app recusa o worker com "não achei o codex" (`sessoesDoApp.ts:448`); hoje ele está instalado (`where codex`) | U3, com o Marcus: cair para Sonnet 5.5 `low` com nota, ou subir decisão |
| Codex sem modelo/effort escolhido | Abre no padrão dele; o gasto dele aparece na cota do Codex, não na do Claude | Frente 7 (contas de provedor) |
| Workers abertos entre a troca e a entrega do aviso | Abrem no perfil antigo | Aceito (Decisão 81); "aviso na fila" mostra |
| Orquestrador que ignore a frase até a U3 | A skill antiga não sabe o que fazer com ela; os workers seguem o critério atual (= Padrão) | U3 |
| `/effort` digitado pelo Marcus | Vence o modo e grava no `settings.json` (premissa 4) | Fora do escopo; o README avisa |
| Aviso duplicado se a marca falhar | Ver "Tratamento de erros" | Build (mitigação no padrão de `decisoes.ts`) |
| Versão anterior do app retomando orquestrador com `modelo`/`effort` no catálogo | Retoma no perfil em que abriu | Aceito |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 24/11/2026 | Claude (worker) | Versão inicial de U1 e U4: Decisões 73 a 84, manifesto em duas ondas, verificação de AT-G01 a AT-G23 |
| 1.1 | 24/11/2026 | Claude (worker) | D-009: Decisão 85 (Codex como destino, `DestinoDoTrabalho`), perfil Econômico com mecânico no Codex, Decisão 84 revista (chip do Codex na janela), verificação de AT-G24, riscos do Codex |
| 2.0 | 24/11/2026 | Claude (worker da task dois-modos-de-gasto-extremos) | Cinco modos (task dois-modos-de-gasto-extremos, D-002 a D-004, de 24/11/2026): Decisão 86 (ordem, Máximo = antigo All In, Ultra Econômico com o orquestrador no Sonnet 5.5, All In novo, cores), Padrão 1, visão geral, Decisões 73, 80, 83 e 85, verificação de AT-G01, AT-G05, AT-G10, AT-G12 e AT-G24, integrações, estratégia de testes e erros |

---

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_MODOS_DE_GASTO.md` (onda 1 = U1, onda 2 = U4); depois o passo a passo no app e `/slice` da U3, que muda a skill e pede "Instalar a skill".
