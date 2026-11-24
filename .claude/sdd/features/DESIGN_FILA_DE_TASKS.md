# DESIGN: Fila de tasks por sessão

> Desenho técnico da frente 5: um campo opcional `fila` no `task.json` guarda ordem, modo, motivo, origem, início e cancelamento; a situação na fila (a confirmar, pendente, em andamento, concluída, cancelada) é derivada por uma função única do `registro.mjs`, sem estado novo no enum; o `orq.mjs` ganha `task criar` (pedido do Marcus, sem cartão), `task iniciar`, `task cancelar` e `fila`; a skill `orq` troca "propor e esperar" por "criar e decidir fila ou paralelo"; o app mostra a lista da conversa no painel da direita, com subir, descer e cancelar gravados pelo mesmo `registro.mjs`, e o orquestrador fica sabendo pelo registro, que o script faz valer.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | FILA_DE_TASKS |
| **Data** | 24/11/2026 |
| **Autor** | Claude (worker da task `proxima-etapa-do-app-seis-frentes`) |
| **DEFINE** | [DEFINE_FILA_DE_TASKS.md](./DEFINE_FILA_DE_TASKS.md) (v1.2, com Q1 a Q3 decididas pelo Marcus em 24/11/2026, D-020) |
| **Etapa anterior** | [DESIGN_TRACKER_DE_USO.md](./DESIGN_TRACKER_DE_USO.md). As Decisões 13 a 61 continuam valendo; as deste documento começam na 62 |
| **Repositório / Camada** | `orquestrador` / `plugin/skill/orq/scripts` (registro e comando), `plugin/skill/orq/SKILL.md` (fluxo), `app/src/main` (motor, IPC, canal de workers, notificações), `app/src/shared` (andamento, fila, protocolo), `app/src/renderer` (painel e Quadro) |
| **Status** | Aprovado. Q1 a Q3 decididas pelo Marcus em 24/11/2026 (D-020), todas pela recomendação; as Decisões 68, 70 e 71 passam a aceitas |
| **Reinstalar a skill** | **Sim.** Mudam `SKILL.md`, `scripts/orq.mjs` e `scripts/registro.mjs`, os três arquivos que `app/src/main/registro/skill.ts` confere; depois do build o app mostra a skill como desatualizada e recusa conversa nova até "Instalar a skill" (Decisão 69) |
| **Quem faz o build** | `/workflow:build` no modelo `claude-opus-5-5`, em `feat/orquestrador-app`, com `npm run check` na raiz e `npm --prefix app run check`, e o passo a passo no app |

---

## Passo 0: o que o código tem hoje

Lido em 24/11/2026, na branch `feat/orquestrador-app`.

| # | Fato | Onde |
|---|---|---|
| F1 | `validarTask` aceita só `proposta`, `confirmada`, `concluida`, `cancelada` e ignora campos que não conhece | `plugin/skill/orq/scripts/registro.mjs:133-148` |
| F2 | Nenhum comando grava `cancelada`; `concluirTask` e `confirmarTask` gravam por `mudarTask` (ler, mesclar, gravar com troca de nome atômica) | `registro.mjs:260-302`, `gravarJson` em `:116` |
| F3 | `proporTask` cria a task `proposta` e a decisão `confirmar-task`; `task confirmar` é recusado enquanto essa decisão não tem resposta | `registro.mjs:224-258`, `orq.mjs:145-154` |
| F4 | `acrescentarEvento` recusa tipo fora de `TIPOS_EVENTO`; `lerEventos` não valida tipo | `registro.mjs:30-50`, `:150-172` |
| F5 | O app lê o registro pelo mesmo `registro.mjs` do repositório; o orquestrador usa o instalado em `~/.claude/skills/orq`. O app grava no registro por funções do módulo (`definirEstrategia` com ator `marcus` na troca de estratégia) | `app/src/main/registro/projetos.ts:4-13`, `decisoes.ts:127-140` |
| F6 | O motor relê o registro quando o vigia da pasta `.claude/orq` dispara (`watch` recursivo → `registroSujo`), num tique de 250 ms. **Achado no build:** o vigia só era ligado quando o Orca respondia o `repo list` ou a lista de projetos mudava; com o Orca fechado desde a abertura, a releitura vinha só da revarredura de 10 s. O build liga o vigia no `iniciar()` do motor | `app/src/main/estado.ts:73`, `:346-371` |
| F7 | `andamentoDe` põe `concluida` e `cancelada` em "Concluída", `proposta` em "A confirmar", e o resto pelo estado do orquestrador e dos workers. `ROTULO_DO_ANDAMENTO` é `Record<Andamento, string>`: um andamento novo obriga o rótulo | `app/src/shared/andamento.ts`, `app/src/renderer/src/util.ts:15` |
| F8 | O painel mostra uma task por vez, com abas cortadas em 18 caracteres; as tasks vêm de `tasksDaSessao` (o `vinculo.tasks` da sessão) | `PainelDaTask.tsx:389-458`, `util.ts:253-257` |
| F9 | A sessão do orquestrador tem `vinculo = { papel: 'orquestrador', conversa, tasks }` com todas as tasks da conversa | `projetos.ts:312-322`, `:371-373` |
| F10 | O canal de workers confere o papel pela ficha do terminal: `confirmada = estado === 'confirmada'`; abrir, enviar e mover exigem `confirmada` | `estado.ts:952-965`, `canal/workers.ts:151-165`, `:323` |
| F11 | Aviso ao orquestrador só com ele parado e sem pedido na tela (`digitarAviso`); a troca de estratégia avisa pela mesma fila de `decisoes.ts` | `terminais/sessoesDoApp.ts:606-617`, `registro/decisoes.ts:36-43` |
| F12 | Notificação de conclusão só quando a task estava aberta no retrato anterior (`concluidaAntes.get(chave) !== false` pula task que aparece já concluída); proposta notifica só pela decisão `confirmar-task` | `app/src/main/avisos.ts:35-40`, `:63-66` |
| F13 | O registro deste repositório tem 14 tasks: 12 `concluida`, 2 `confirmada` (`proxima-etapa-do-app-seis-frentes` em `C-706d8e`, `titulo-e-anexos-somem-em-conversa-nova` em `C-21258c`); `C-5d5cdd` tem 5 tasks, todas concluídas | `.claude/orq/tasks/*/task.json` |
| F14 | O quadro do plugin no Orca tem cópia própria do andamento e lê o `estado` cru | `plugin/src/tarefas.ts:56-70` |

---

## Visão geral

```text
 Marcus escreve na conversa                         Marcus no painel da conversa
        │                                             │  ↑ ↓ ✕   "Seguir a fila" (fila parada)
        ▼                                             ▼
 ┌───────────────────────┐                  ┌──────────────────────────────┐
 │ Orquestrador (skill)  │                  │ Renderer                     │
 │  pedido claro → criar │                  │  FilaDaConversa (lista)      │
 │  ambíguo/inventado →  │                  │  DetalheDaTask (o de hoje)   │
 │     propor (cartão)   │                  │  Quadro: coluna "Na fila"    │
 │  fila ou paralelo +   │                  └──────────────┬───────────────┘
 │     motivo            │                                 │ IPC fila.mover / fila.cancelar / fila.seguir
 └──────────┬────────────┘                                 ▼
            │ node orq.mjs task criar|confirmar|   ┌──────────────────────────────┐
            │   iniciar|cancelar|concluir, fila    │ Motor (main/estado.ts)       │
            ▼                                      │  registro/fila.ts (ações)    │
 ┌──────────────────────────────────────────┐      │  decisoes.ts (aviso fixo)    │
 │ registro.mjs (instalado / do repositório)│◄─────┤  canal/workers.ts (guarda)   │
 │  task.json: estado + fila{ordem, modo,   │      └──────────────┬───────────────┘
 │    motivo, origem, trecho, iniciadaEm,   │                     │ watch .claude/orq → relê (≤ 3 s)
 │    rapida, cancelamento}                 │─────────────────────┘
 │  eventos.jsonl: task-criada, task-       │
 │    iniciada, task-cancelada, fila-movida │
 │  situacaoNaFila(task) ← única derivação  │
 └──────────────────────────────────────────┘
```

O registro é a verdade. O script recusa o que quebraria a ordem (iniciar uma pendente que não é a primeira sem motivo, iniciar uma cancelada, concluir uma pendente), então o orquestrador nunca segue uma ordem velha, mesmo sem ser avisado de cada clique do Marcus (Q2).

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Campo `fila` e derivação | Formato, normalização de task antiga, situação, ordem, validação | `plugin/skill/orq/scripts/registro.mjs` |
| Ações da fila no registro | `criarTask`, `confirmarTask` (com modo), `iniciarTask`, `cancelarTask`, `moverNaFila`, `vizinhaNaFila`, `tasksDaConversa`, `concluirTask` (recusa pendente) | `registro.mjs` |
| Comandos | `task criar`, `task iniciar`, `task cancelar`, `fila`, `fila mover`; `task confirmar --modo --motivo`; `task concluir` devolve `proxima`; `listar` com `situacao` | `plugin/skill/orq/scripts/orq.mjs` |
| Texto da skill | Fluxo sem cartão para pedido claro, fila ou paralelo, fila da conversa, cancelar, task rápida | `plugin/skill/orq/SKILL.md` |
| Leitura no app | `situacao` e `fila` normalizada em cada `TaskCartao`; aviso de conclusão sem task rápida | `app/src/main/registro/projetos.ts`, `app/src/main/avisos.ts` |
| Ações do Marcus | Subir, descer, cancelar e seguir a fila, gravadas pelo `registro.mjs` com ator `marcus` | `app/src/main/registro/fila.ts` (novo), `estado.ts`, `ipc.ts`, `preload/index.ts` |
| Guarda de worker | Recusa abrir, enviar e mover para task pendente, com a mensagem do AT-F10 | `app/src/main/canal/workers.ts`, `estado.ts` (`vinculoDoTerminal`) |
| Regras puras da tela | Linhas abertas e recolhidas, botões possíveis por linha, fila parada | `app/src/shared/fila.ts` (novo) |
| Andamento | `na-fila` e a coluna "Na fila" | `app/src/shared/andamento.ts`, `protocolo.ts`, `renderer/src/util.ts` |
| Painel da conversa | Lista da fila no topo, detalhe da escolhida embaixo | `app/src/renderer/src/componentes/FilaDaConversa.tsx` (novo), `telas/PainelDaTask.tsx` |
| Quadro | Coluna "Na fila"; cartão de uma linha para task rápida | `app/src/renderer/src/telas/Quadro.tsx`, `estilo.css` |

---

## Requisito → arquivo e função

| Req. | Arquivo | Função ou tipo |
|---|---|---|
| M1 | `SKILL.md` | Seção "1. Entender o pedido e criar a task": o que vira task e o que não vira (lista fechada do M1); ajuste da task em andamento é `evento --tipo nota` |
| M1, M2 | `registro.mjs` | `criarTask(projeto, { titulo, pedido, criterios, sdd, conversa, trecho, modo, motivo, rapida, resposta })`: estado `confirmada`, sem pasta `decisoes`, sem decisão; `fila.origem = 'marcus'`, `fila.trecho` (até 300 caracteres; sem `trecho`, sai do pedido); ao menos um critério, salvo na task rápida; evento `task-criada` na chamada da fila e `task-confirmada` (origem `pedido-claro`) na chamada de antes da fila (Decisão 73) |
| M1, M2 | `orq.mjs` | `task criar --titulo T --pedido P --criterio C [--criterio C]... --conversa C --trecho "<palavras do Marcus>" [--sdd F] [--modo fila\|paralelo --motivo M]`, ou `--rapida --resposta R` sem critério; recusa opções desconhecidas (Decisão 73) |
| M2 (cartão) | `registro.mjs` | `proporTask`: igual a hoje, mais `fila = { ordem, origem: 'orquestrador', modo: null, motivo: null, ... }`, **sem a chave `iniciadaEm`** (ajuste do build, Decisão 63) |
| M3, M13 | `registro.mjs` | `filaDe(task)` (normaliza; nunca grava) e `situacaoNaFila(task)`: Decisão 63 |
| M4 | `registro.mjs` | `criarTask`/`confirmarTask`: regra de início da Decisão 65; `modo` e `motivo` obrigatórios quando a conversa tem outra task em andamento ou pendente |
| M4 (compat.) | `registro.mjs` | `confirmarTask(projeto, id, { modo, motivo } = {})`: sem `modo`, começa já, com `modo: 'paralelo'` e motivo "confirmada sem modo" (AT-F19 b) |
| M5 | `registro.mjs` | Nada interrompe: nenhuma função muda uma task em andamento por causa de outra. Saídas de em andamento: `concluirTask` e `cancelarTask` |
| M6 | `registro.mjs` | `tasksDaConversa(projeto, conversa)` (ordem por `fila.ordem`, depois `criadaEm`, depois `id`); `iniciarTask(projeto, id, { motivo, ator })` recusa a que não é a primeira pendente sem `motivo` |
| M6 | `orq.mjs` | `task iniciar --task ID [--motivo M]` |
| M7, M8 | `registro.mjs` | `moverNaFila(projeto, id, { antesDe } \| { depoisDe }, { ator, motivo })`: só pendente, só para perto de outra pendente da mesma conversa; um arquivo (Decisão 64). `vizinhaNaFila(projeto, id, 'subir'\|'descer')` |
| M7, M8 | `registro.mjs` | `cancelarTask(projeto, id, { ator, motivo })`: estado `cancelada`, `fila.cancelamento = { por, em, motivo }`; recusa concluída e cancelada |
| M7 | `app/src/main/registro/fila.ts` | `criarFila(deps)`: `mover(projetoId, task, direcao)`, `cancelar(projetoId, task)` (Decisão 68, Q3), `seguir(projetoId, conversa)` (Q2) |
| M7 | `ipc.ts`, `preload/index.ts`, `protocolo.ts` (`PonteOrq`) | `fila.mover`, `fila.cancelar`, `fila.seguir` |
| M8 | `orq.mjs` | `task cancelar --task ID --motivo M`; `fila mover --task ID (--antes-de ID \| --depois-de ID) --motivo M`. Cancelar em andamento: recusa se `worker listar` pelo canal devolve worker não encerrado (só quando há `ORQ_APP_CANAL`) |
| M9 | `orq.mjs` | `fila --conversa C` (lista na ordem, com `situacao`, `modo`, `motivo`, e `proxima`); `task concluir` devolve `{ ...task, proxima }` |
| M9 | `SKILL.md` | Seção "Fila da conversa": consultar `fila` antes de iniciar qualquer pendente e depois de cada conclusão; o registro vale mais que a memória da conversa |
| M10, M11 | `app/src/shared/fila.ts` | `filaDaConversa(tasks, projetoId, conversa): { abertas, recolhidas }`; `acoesDaLinha(task, abertas): { subir, descer, cancelar }` |
| M10, M11 | `componentes/FilaDaConversa.tsx` | Linhas abertas (situação, título, modo e motivo), linha recolhida "N concluídas ou canceladas", seleção da linha |
| M10 | `telas/PainelDaTask.tsx` | `PainelDaTask`: sessão orquestrador com `vinculo.conversa` → `FilaDaConversa` no topo e `DetalheDaTask` da escolhida; worker e sessão avulsa como hoje |
| M12 | `shared/andamento.ts` | `andamentoDe`: `situacao === 'pendente'` → `na-fila`; `COLUNAS` com `{ andamento: 'na-fila', titulo: 'Na fila' }` depois de "Em andamento" |
| M12 | `telas/Quadro.tsx` | Coluna "Na fila" ordenada por `fila.ordem`; cartão de uma linha para `fila.rapida` |
| M13 | `registro.mjs` | `validarTask`: `fila` opcional; quando existe, confere tipos (Decisão 63). Nenhuma leitura grava |
| M14 | `registro.mjs` | `TIPOS_EVENTO` + `task-criada`, `task-iniciada`, `task-cancelada`, `fila-movida`, todos com `ator` |
| M15 | `canal/workers.ts` | `VinculoDoOrquestrador.pendente`; `exigirOrquestrador` e o destino de `mover` recusam com "a task X está pendente na fila; inicie-a antes (orq.mjs task iniciar --task X)" |
| M15 | `estado.ts` | `vinculoDoTerminal`: `confirmada = estado === 'confirmada' && situacao !== 'pendente'`, `pendente = situacao === 'pendente'` |
| S1 | `SKILL.md` | Uma linha por task criada, nos dois formatos do S1 |
| S2 | `avisos.ts` | Conclusão de task com `fila.rapida` não notifica nem marca a sessão |
| S3 | `shared/fila.ts` | `filaParada(abertas, orquestrador, agora)`: pendente > 0, nenhuma em andamento, orquestrador `done` há mais de 120 s |
| S4 | `orq.mjs` | `listar` com `situacao` e `fila` normalizada em cada task; `fila --conversa` |

---

## Decisões

### Decisão 62: A fila mora no `task.json`, num campo opcional `fila`

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** a ordem, o modo, o motivo, o início e o cancelamento precisam ser lidos pelo app, pelo script novo, pelo script antigo ainda instalado e pelo plugin do Orca, sem quebrar nenhum (M13, M14, restrição técnica do DEFINE).

**Escolha:** um objeto opcional por task:

```json
"fila": {
  "ordem": 1795999999123,
  "origem": "marcus",
  "trecho": "corrige o título que some na conversa nova",
  "modo": "fila",
  "motivo": "mexe no mesmo Compositor que a task em andamento",
  "iniciadaEm": null,
  "rapida": false,
  "cancelamento": null
}
```

`ordem`: número, menor vem antes; task nova usa `Date.now()` na criação, a mesma escala da task antiga (que usa `Date.parse(criadaEm)`). `origem`: `marcus` (pedido dele, sem cartão) ou `orquestrador` (com cartão). `trecho`: as palavras do Marcus que originaram a task (só `marcus`). `modo` e `motivo`: nulos enquanto a confirmar. `iniciadaEm`: nulo é pendente. `cancelamento`: `{ por, em, motivo }`.

**Por quê:** um arquivo por task, gravado pelo mesmo `mudarTask` de hoje; leitor antigo ignora o campo (F1); nada de enum novo.

**Alternativas rejeitadas:**
1. Estado novo `pendente` no enum: o `validarTask` do script instalado e do plugin do Orca recusaria a task inteira com "estado desconhecido" (F1).
2. Lista de ids na ordem dentro de `conversas/C-*.json`: segundo arquivo a manter em acordo com a criação da task; o app grava nesse arquivo (`claudeSessionId`, terminal) ao mesmo tempo que o orquestrador criaria tasks; task sem conversa ficaria sem ordem.
3. Campos soltos no topo do `task.json` (`ordem`, `modo`, ...): espalha o contrato; o objeto deixa claro o que é da fila e o que a normalização preenche.

**Consequências:** a ordem de duas conversas não se mistura porque toda consulta filtra por `conversa`. O plugin do Orca mostra a pendente como confirmada (fora do escopo do DEFINE).

---

### Decisão 63: Situação derivada por uma função única; task antiga normalizada só na leitura

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** M3 pede cinco situações; M13 pede que task antiga apareça como antes e que nenhum arquivo seja regravado por ser lido.

**Escolha:** em `registro.mjs`:

| `estado` | `fila.iniciadaEm` | Situação |
|---|---|---|
| `proposta` | qualquer | `a-confirmar` |
| `confirmada` | campo `fila` ausente (task antiga) | `em-andamento` |
| `confirmada` | `null` | `pendente` |
| `confirmada` | data | `em-andamento` |
| `concluida` | qualquer | `concluida` |
| `cancelada` | qualquer | `cancelada` |

`filaDe(task)` devolve o objeto completo: para task sem `fila`, `ordem = Date.parse(criadaEm) || 0`, `origem`, `trecho`, `modo`, `motivo` e `cancelamento` nulos, `rapida: false`, `iniciadaEm = criadaEm` quando `confirmada`. **Ajuste do build:** vale o mesmo para `fila` sem a chave `iniciadaEm` (a proposta grava assim); só `iniciadaEm: null` gravado pelo código novo faz uma pendente. Sem isso, uma proposta gravada pelo script novo e confirmada pelo script de antes (que só troca o estado e mantém o resto) ficaria pendente; rodando o `orq.mjs` instalado numa pasta temporária, o build viu exatamente isso. `validarTask` passa a conferir `fila` quando existe: objeto; `ordem` número finito; `origem` em `marcus|orquestrador|null`; `modo` em `fila|paralelo|null`; `iniciadaEm` texto ou nulo; `rapida` booleano. O app (`projetos.ts`) e o script (`orq.mjs listar`, `fila`) chamam as mesmas duas funções.

**Por quê:** uma só regra para o app, o script e os testes; nenhuma task antiga vira pendente (só `iniciadaEm: null` explícito faz uma pendente, e só o código novo grava isso).

**Alternativas rejeitadas:**
1. Migração que grava `fila` em todas as tasks na primeira leitura: regravaria arquivos (quebra SC5) e correria com o orquestrador gravando a mesma task.
2. Derivação separada no app e no script: duas regras que divergem com o tempo, como já aconteceu com o andamento copiado no plugin do Orca (F14).

**Consequências:** `fila` inválido (mexido à mão) cai no mesmo caminho de hoje: a task volta como `{ id, erro }` e o Quadro mostra o cartão de erro.

---

### Decisão 64: Reordenar grava um arquivo só, com a ordem entre as vizinhas

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** o DEFINE proíbe regravar a ordem de todas as tasks da conversa (corrida com o orquestrador, A-F3).

**Escolha:** `moverNaFila(projeto, id, alvo, { ator, motivo })` com `alvo = { antesDe: X }` ou `{ depoisDe: X }`, onde `id` e `X` são pendentes da mesma conversa. Com a lista da conversa ordenada (todas as situações), "antes de X" grava `ordem = (ordem da task imediatamente antes de X + ordem de X) / 2`, ou `ordem de X - 1000` quando X é a primeira; "depois de X" é o simétrico, com `+ 1000` no fim. O painel resolve "subir" e "descer" com `vizinhaNaFila(projeto, id, direcao)`, que devolve a pendente imediatamente antes ou depois (pulando as que não são pendentes), sempre lida do registro no main, nunca do retrato da tela. Evento `fila-movida` com `ator`, `motivo`, `antesDe` ou `depoisDe` e a ordem nova, gravado na task movida.

Se a média der igual a um dos lados (o intervalo se esgotou depois de umas 40 trocas no mesmo vão), a função regrava a `ordem` das pendentes da conversa espaçadas de 1000 em 1000, a partir da ordem da primeira, e então move. É o único caso que grava mais de um arquivo; cada gravação continua atômica.

**Por quê:** mover uma pendente não toca a task em andamento, que é onde o orquestrador grava (A-F3).

**Alternativas rejeitadas:**
1. Trocar a ordem das duas tasks (escreve dois arquivos a cada clique).
2. Inteiros com renumeração da conversa a cada movimento (escreve N arquivos a cada clique).

**Consequências:** a ordem tem casas decimais; a tela nunca mostra o número, só a posição.

---

### Decisão 65: Quando uma task começa, e "fila ou paralelo" é obrigatório só quando há escolha

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** M4 pede o modo e o motivo; AT-F01 pede que o primeiro pedido da conversa já fique em andamento; AT-F19 pede que o texto antigo da skill continue funcionando com o script novo.

**Escolha:**

| Chamada | Conversa sem outra task em andamento nem pendente | Conversa com outra em andamento ou pendente |
|---|---|---|
| `task criar` sem `--modo` | Começa já; `modo: 'fila'`, `motivo: 'nada na frente na conversa'` | **Recusa:** "a conversa C tem X em andamento (e Y pendente); diga --modo fila ou paralelo e --motivo" |
| `task criar --modo paralelo --motivo M` | Começa já | Começa já |
| `task criar --modo fila --motivo M` | Começa já | Fica pendente, no fim |
| `task confirmar` sem `--modo` (texto antigo) | Começa já; `modo: 'paralelo'`, `motivo: 'confirmada sem modo'`; os mesmos eventos de antes (sem `task-iniciada` à parte) | Igual: começa já, como hoje |
| `task confirmar --modo fila\|paralelo --motivo M` | Como `task criar` com o mesmo modo | Como `task criar` com o mesmo modo |
| `task iniciar --task X [--motivo M]` | Recusa se X não é pendente; recusa se X não é a primeira pendente da conversa e não há `--motivo` | Igual (começar com outra em andamento é decisão do orquestrador; o motivo só é exigido para furar a ordem) |

`--modo` sem `--motivo` é recusado. "Começa já" grava `fila.iniciadaEm` e o evento `task-iniciada`, menos no `task confirmar` sem `--modo`, que grava os mesmos eventos de antes da fila (ajuste do build: um teste do app anterior à branch confere a lista exata de eventos de uma task confirmada, e o caminho sem modo é o "como hoje"); a task pendente que começa por `task iniciar` grava o mesmo evento, com o motivo quando furou a ordem.

**Por quê:** o script força o motivo exatamente quando existe escolha, e o orquestrador aberto com o texto antigo da skill (que confirma sem modo) segue como hoje.

**Alternativas rejeitadas:**
1. `--modo` sempre obrigatório: quebra o `task confirmar` do texto antigo e obriga um motivo vazio na primeira task.
2. Começar a próxima pendente sozinho quando a em andamento conclui: o script não sabe se o orquestrador está pronto para ela (contexto, decisões em aberto); a skill manda começar e o script garante a ordem.

**Consequências:** o orquestrador continua livre para começar uma pendente com outra em andamento; o DEFINE (M5) só proíbe interromper a em andamento, e isso nenhuma função faz.

---

### Decisão 66: `task concluir` recusa pendente e devolve a próxima

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** M9 pede que o orquestrador consulte a fila ao concluir; o jeito mais barato de garantir é a resposta do próprio comando.

**Escolha:** `concluirTask` recusa task pendente ("a task X está pendente; inicie-a ou cancele-a") e proposta (hoje passaria direto de proposta a concluída; passa a recusar com "confirme ou cancele antes"; nenhum texto da skill, antigo ou novo, conclui uma proposta). O `orq.mjs` devolve `{ ...task, proxima }`, com `proxima = { id, titulo, podeComecar }` da primeira pendente da conversa, ou `null`; `podeComecar` é verdadeiro quando, depois da conclusão, nenhuma task da conversa está em andamento.

**Alternativas rejeitadas:** só a instrução na skill: depende da memória do orquestrador, e o Marcus reclamou justamente de pedido que some no meio do texto.

**Consequências:** o texto antigo ignora o campo novo; nada quebra.

---

### Decisão 67: Pedido do Marcus sem cartão, com o trecho como prova

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** M2. Sem o cartão, a única proteção contra o orquestrador inventar uma task "como se fosse do Marcus" é o registro mostrar de onde ela veio.

**Escolha:** `task criar` exige `--conversa` e `--trecho` (1 a 300 caracteres, as palavras do Marcus copiadas da mensagem). Na v1.3, `--trecho` passou a opcional para aceitar a chamada da skill de antes da fila (Decisão 73): sem ele, o trecho sai do pedido, e a skill manda passar sempre. O painel mostra o trecho entre aspas no detalhe da task. A skill diz: pedido inventado por você, divisão de uma task ou escopo ambíguo vão por `task propor`, com cartão. `task criar` não cria decisão nem pasta `decisoes`.

**Alternativas rejeitadas:**
1. O app conferir o trecho contra a transcrição antes de aceitar (C1): o script não tem a transcrição à mão e uma recusa no meio do turno custa mais que o aviso visual; fica como COULD, fora deste build.
2. Criar sem trecho: nada distinguiria no registro uma task pedida de uma inventada.

**Consequências:** nenhuma notificação nova (F12: só `confirmar-task` notifica proposta), o que cumpre S2 sem código no `avisos.ts` para esse caso.

---

### Decisão 68: O que o painel cancela

| Atributo | Valor |
|---|---|
| **Status** | Aceita (Q3 decidida em 24/11/2026, D-020) |
| **Data** | 24/11/2026 |

Decidido pelo Marcus em 24/11/2026 (D-020): o painel cancela pendentes e a confirmar; o ✕ não aparece em em andamento, e a dica diz "peça ao orquestrador na conversa". Nada de "cancelamento pedido" nem de o app encerrar workers sozinho.

**Escolha:** `fila.cancelar(projetoId, task)` no main:

| Situação | O que acontece |
|---|---|
| `pendente` | `cancelarTask(..., { ator: 'marcus', motivo: 'cancelada pelo Marcus no painel' })`. Nada é digitado (Q2) |
| `a-confirmar` | `cancelarTask` como acima e, em seguida, `decisoes.responder` da decisão `confirmar-task` aberta com "Cancelada pelo Marcus no painel". O aviso de decisão já existente chega ao orquestrador quando ele parar; a skill diz que essa resposta não pede nada. Sem isso, o orquestrador que encerrou o turno esperando o cartão nunca saberia |
| `em-andamento`, `concluida`, `cancelada` | Recusa com mensagem; o botão nem aparece (AT-F16) |

**v1.3, pelo script:** `task cancelar` numa task a confirmar faz o mesmo que o painel com o cartão: `fecharConfirmacaoDaCancelada` responde a `confirmar-task` aberta com "Cancelada pelo orquestrador", com `ator: 'orquestrador'` e já marcada como avisada (quem seria avisado é o próprio orquestrador, que cancelou). O cancelamento do painel continua deixando o cartão para `decisoes.responder`, que avisa o orquestrador.

**Alternativas rejeitadas:** (b) o painel marcar "cancelamento pedido" numa em andamento e digitar um aviso ao orquestrador; (c) além disso, o app encerrar sozinho os workers dela. As duas deixam worker rodando ou branch pela metade sem o orquestrador decidir o que fica do trabalho parcial (Q3 do DEFINE).

---

### Decisão 69: Compatibilidade com a skill instalada e reinstalação

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** o app usa o `registro.mjs` do repositório; o orquestrador usa o instalado. Depois de "Instalar a skill", um orquestrador aberto antes continua com o texto antigo no contexto, mas chama o script novo.

**Escolha:**
- O registro novo lê tudo o que o antigo grava (task sem `fila` = como hoje).
- O script novo aceita todas as chamadas antigas com o mesmo efeito: `task propor` (agora também grava `fila`), `task confirmar` sem modo (Decisão 65), `task concluir` (ganha `proxima`, recusa pendente, que o texto antigo nunca cria).
- O script antigo, lendo tasks novas, ignora `fila`; ele não cria pendentes.
- Mudam os três arquivos conferidos por `skill.ts`; o build termina com o Marcus clicando "Instalar a skill" e abrindo uma conversa nova para os testes de aceite com orquestrador.

**Alternativas rejeitadas:** versão do formato (`v: 2`): o `validarTask` antigo recusa `v !== 1` e derrubaria o quadro do plugin do Orca e o script instalado.

---

### Decisão 70: Pedidos pequenos (task rápida)

| Atributo | Valor |
|---|---|
| **Status** | Aceita (Q1 decidida em 24/11/2026, D-020) |
| **Data** | 24/11/2026 |

Decidido pelo Marcus em 24/11/2026 (D-020): task rápida. `task criar --rapida --resposta "<uma linha>"` grava a task já `concluida`, com `fila.rapida: true`, `origem: 'marcus'`, `iniciadaEm` igual à criação, sem `registro.md` nem pasta `decisoes`, e os eventos `task-criada` e `task-concluida` (este com `resumo` = a resposta); só para pedido sem entrega em arquivo (pergunta, consulta, situação); não notifica nem marca a sessão; no painel fica só dentro da linha recolhida; no Quadro, cartão de uma linha em "Concluída". As concluídas antigas continuam na linha recolhida do painel (a saída depois de 24 h não foi escolhida).

**Por quê:** mantém "todo pedido vira task", que o Marcus escolheu, sem que as perguntas do dia empurrem as tasks de trabalho para fora da vista nem gerem uma notificação por resposta.

---

### Decisão 71: Como o orquestrador fica sabendo de uma mudança feita no painel

| Atributo | Valor |
|---|---|
| **Status** | Aceita (Q2 decidida em 24/11/2026, D-020) |
| **Data** | 24/11/2026 |

Decidido pelo Marcus em 24/11/2026 (D-020): só pelo registro. Nada é digitado a cada clique; o script garante a ordem (Decisões 65 e 66) e a skill manda consultar `fila` antes de iniciar; com a fila parada (S3) o painel mostra o botão "Seguir a fila", que digita uma linha fixa pela fila de `decisoes.ts`, só com o orquestrador parado. O botão só age quando o Marcus clica.

**Escolha:** linha fixa do "Seguir a fila", em `decisoes.ts`:

```text
A fila da conversa C-xxxxxx tem tasks pendentes e nenhuma em andamento. Rode orq.mjs fila --conversa C-xxxxxx e inicie a primeira.
```

A sessão é a do orquestrador da primeira pendente (`deps.orquestrador(projetoId, task)`); a resposta ao painel é uma `Entrega` (`entregue`, ou `nao-entregue` com o motivo, como na troca de estratégia).

**Alternativas rejeitadas:** (b) aviso digitado a cada mudança ("O Marcus mudou a fila da conversa C ..."), que gasta turno e contexto do orquestrador a cada clique; (c) o motor clicar "Seguir a fila" sozinho com a fila parada há 2 minutos, que digita sem o Marcus pedir (Q2 do DEFINE).

---

### Decisão 72: Lista da conversa no painel; o Quadro ganha "Na fila"

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 24/11/2026 |

**Contexto:** M10, M11, M12, SC4.

**Escolha:**
- A lista é da conversa (`vinculo.conversa` da sessão do orquestrador, F9), lida de `estado.tasks` filtrando `projetoId` e `conversa`, não de `vinculo.tasks`: assim ela vale também com o terminal encerrado (`donoNaLista`).
- Linhas abertas: `a-confirmar`, `pendente` e `em-andamento`, na ordem da fila. Cada linha: etiqueta da situação, título (cortado por CSS, não em 18 caracteres), e uma segunda linha com "fila · motivo" ou "paralelo · motivo" quando há modo. Botões ↑ ↓ ✕ conforme `acoesDaLinha`. ✕ pede confirmação na própria linha ("Cancelar? Sim / Não").
- Recolhidas: `concluida` e `cancelada` numa linha "N concluídas ou canceladas", que abre a lista, da mais nova para a mais velha.
- Clicar numa linha escolhe a task cujo `DetalheDaTask` aparece embaixo; sem escolha, vale a primeira em andamento, senão a primeira aberta, senão a mais recente das recolhidas (hoje: a primeira não concluída).
- "Fila parada" no topo da lista quando `filaParada` (S3), com o botão "Seguir a fila" (Q2).
- Sessão de worker e sessão avulsa: o painel fica como está.
- Quadro: coluna "Na fila" entre "Em andamento" e "Parada", ordenada por `fila.ordem`; task rápida vira um cartão de uma linha em "Concluída".

**Alternativas rejeitadas:**
1. Painel novo separado do painel da task (terceira coluna): a tela de Conversas já tem lista, conversa e painel; uma quarta coluna não cabe na largura do Marcus.
2. Manter as abas e só acrescentar o estado: 30 abas não cabem (SC4) e abas não têm onde pôr ↑ ↓ ✕.

---

### Decisão 73: Um `task criar` só, unindo o da fila e o de `2b48122`

| Atributo | Valor |
|---|---|
| **Status** | Aceita (decisão do orquestrador da task `proxima-etapa-do-app-seis-frentes`, na integração com `feat/orquestrador-app`) |
| **Data** | 24/11/2026 |

**Contexto:** enquanto a fila era construída, `feat/orquestrador-app` recebeu o commit `2b48122` ("pedido claro vira task confirmada"), já instalado em `~/.claude/skills/orq`, com outro `task criar`: exige critério, recusa opções desconhecidas, grava a task confirmada com o evento `task-confirmada` (origem `pedido-claro`) e sem `fila`; traz também `task ajustar` sem cartão, `task confirmar` só para proposta e o evento `integracao`. Os dois resolvem o mesmo pedido do Marcus.

**Escolha:** a união compatível, sem perder comportamento de nenhum dos lados.

| Chamada | Conversa sem nada na frente | Conversa com outra em andamento ou pendente | Eventos |
|---|---|---|---|
| De antes da fila: `--titulo --pedido --criterio... [--sdd] [--conversa]` | Começa já; `modo: 'fila'`, motivo "nada na frente na conversa" | **Não recusa**: começa já, `modo: 'paralelo'`, motivo "criada sem modo" (como o `task confirmar` sem modo) | `task-confirmada` com `origem: 'pedido-claro'` e o resumo de `2b48122`, só ele |
| Da fila: traz `--trecho`, `--modo`, `--motivo`, `--rapida` ou `--resposta` | Como na Decisão 65 | Como na Decisão 65 (sem `--modo`, recusa) | `task-criada` e, quando começa, `task-iniciada` |

- As duas gravam o mesmo `task.json`: estado `confirmada` (a rápida, `concluida`), sem pasta `decisoes`, e o campo `fila` com `origem: 'marcus'`. Sem `--trecho`, o trecho é o pedido numa linha, cortado em 300 caracteres. A chamada de antes da fila aceita conversa nula, como aceitava; a da fila exige conversa.
- `--criterio`: ao menos um na task comum (regra de `2b48122`), vazio recusado; a task rápida dispensa, como a Decisão 70 previa. Os testes da fila que criavam task comum sem critério ganharam um critério na montagem; nenhuma asserção mudou.
- O `orq.mjs` recusa opções que o `task criar` não conhece (as de `2b48122` mais `trecho`, `modo`, `motivo`, `rapida` e `resposta`) e cobra `--criterio` antes de chamar o registro, salvo com `--rapida`.
- Fica de `2b48122`: `task ajustar` de uma task criada confirmada corrige sem novo cartão; `task confirmar` recusa task que não está proposta (o `orq.mjs` confere antes de `confirmarTask`, que continua devolvendo a confirmada como está a quem chama o registro); o evento `integracao`.
- O script instalado antes da integração lê sem erro o que o integrado grava (teste com o instalado e com `2b48122` tirado do git).

**Alternativas rejeitadas:**
1. Exigir `--trecho` e `--modo` sempre: recusaria a chamada dos orquestradores abertos com a skill instalada.
2. Gravar `task-confirmada` também na chamada da fila: mudaria a lista exata de eventos que os testes da fila conferem (AT-F01, AT-F02), sem ganho para o painel, que já distingue as duas pelo rótulo.

### Decisão 74: Quinta condição do merge pré-autorizado: nenhuma outra task da conversa vai junto

| Atributo | Valor |
|---|---|
| **Status** | Aceita (pedida pelo Marcus na D-021 da task `proxima-etapa-do-app-seis-frentes`) |
| **Data** | 24/11/2026 |

**Contexto:** a SKILL (passo 6) pré-autoriza o merge local da branch da conversa na `branchBase` com quatro condições (pasta principal na `branchBase`, nada pendente nos arquivos tocados, sem conflito, `npm run check` do app verde). Com a fila, uma conversa tem várias tasks, e as em paralelo juntam o trabalho dos workers na mesma branch da conversa. Ao concluir uma task, o merge levaria junto o trabalho, ainda não aceito, de outra task da conversa em andamento ou pendente.

**Escolha:** uma quinta condição. O merge só é pré-autorizado se nenhuma outra task da mesma conversa, em andamento ou pendente, tem commits na branch da conversa que não estão na `branchBase`; havendo, ele sobe como decisão `irreversivel` dizendo quais tasks e commits iriam junto. Quem confere é o `orq.mjs fila junto --task <a que conclui>`, sem registro novo:

- **As outras tasks ativas** saem da fila (`tasksDaConversa` e `situacaoNaFila`, as mesmas do `orq.mjs fila`).
- **O trabalho de cada uma** sai das branches dos workers dela: a `branch` que o app já grava no `worker-iniciado` e no `worker-movido` de chegada (`branchesDaTask`, no `registro.mjs`), mais as branches `orq/<task>/<nome>` que existem no git (o nome que o app dá à worktree do worker).
- **Os commits que iriam junto** são os do merge (`git log <branch da conversa> --not <branchBase>`) que estão numa dessas branches, contados a partir de onde a branch saiu: a entrada de criação do reflog dela ("branch: Created from"). O que a branch da conversa já tinha quando o worker abriu é de outra task e não conta. Sem esse reflog, conta tudo desde a `branchBase`: a condição falha a mais, nunca a menos.
- **Branch e base** saem do registro da conversa (`branch` e `branchBase`, gravados pelo app ao abrir a conversa na branch própria); `--branch` e `--base` trocam, para a conversa que não os tem.
- **Saída:** `{ task, conversa, branch, base, entram, outrasAtivas, junto }`, com `junto` = `[{ id, titulo, situacao, branches, commits: ["hash título"] }]`. A condição vale com `junto` vazio; a decisão leva o `junto` como saída literal.

Fica de fora, e a SKILL diz: commit de outra task ativa que não veio de branch de worker (worker sem `--worktree` que commitou na branch da conversa). O orquestrador que sabe de um conta como junto. Um worker movido de task leva a branch para a task de destino: os commits de antes da mudança passam a contar também nela, o que de novo só faz a condição falhar a mais.

**Alternativas rejeitadas:**
1. Só listar as tasks ativas (`orq.mjs fila`) e mandar o orquestrador achar os commits com `git` à mão: o ponto de partida de cada branch de worker (reflog) e a interseção com o merge são fáceis de errar num passo a passo em texto.
2. Gravar no registro, a cada integração de worker na branch da conversa, quais commits entraram: registro novo para um dado que o git e as branches de worker já dão.
3. Exigir `--no-ff` na integração do worker e achar a task pela mensagem do merge: não cobre as integrações já feitas por fast-forward.

---

## Manifesto de arquivos

Ordem de construção: registro e script, depois o app, depois a skill, por fim a reinstalação. Uma unidade só.

| # | Arquivo | Ação | Função | Agente | Depende de | Contrato |
|---|---|---|---|---|---|---|
| 1 | `plugin/skill/orq/scripts/registro.mjs` | Mudar | `fila` no typedef e no `validarTask`; `SITUACOES`, `filaDe`, `situacaoNaFila`, `tasksDaConversa`, `criarTask`, `iniciarTask`, `cancelarTask`, `moverNaFila`, `vizinhaNaFila`; `proporTask` grava `fila`; `confirmarTask(projeto, id, { modo, motivo })`; `concluirTask` recusa pendente e proposta; 4 tipos de evento | (geral) | - | Decisões 62 a 66, 70 |
| 2 | `plugin/skill/orq/scripts/orq.mjs` | Mudar | `task criar`, `task iniciar`, `task cancelar`, `fila`, `fila mover`; `--modo/--motivo` no `confirmar`; `proxima` no `concluir`; `situacao` e `fila` no `listar`; `rapida` em `SEM_VALOR`; ajuda | (geral) | 1 | Saída JSON de cada comando |
| 3 | `plugin/skill/orq/scripts/registro.test.mjs` | Mudar | Testes da tabela "Estratégia de testes" (registro e CLI por `execFileSync`, como os de hoje) | @test-generator | 1, 2 | - |
| 4 | `app/src/shared/protocolo.ts` | Mudar | `SituacaoNaFila`, `FilaDaTask`; `TaskCartao.situacao` e `TaskCartao.fila`; `Andamento` + `na-fila`; `PonteOrq.moverNaFila`, `cancelarNaFila`, `seguirFila` | (geral) | - | Tipos usados de 5 a 15 |
| 5 | `app/src/shared/andamento.ts` e `andamento.test.ts` | Mudar | `situacao` opcional na base; `na-fila`; `COLUNAS` | (geral) | 4 | - |
| 6 | `app/src/shared/fila.ts` e `fila.test.ts` | Criar | `filaDaConversa`, `acoesDaLinha`, `filaParada` (AT-F14, AT-F16, S3) | (geral) | 4 | - |
| 7 | `app/src/main/registro/projetos.ts` e `projetos.test.ts` | Mudar | `situacao` e `fila` (pela `filaDe` do registro) em cada cartão; `andamentoDe` recebe a situação; tasks antigas do repositório lidas sem gravar (hash) | (geral) | 1, 4, 5 | - |
| 8 | `app/src/main/registro/decisoes.ts` e `decisoes.test.ts` | Mudar | `avisoDeFila(conversa)`, `seguirFila(projetoId, conversa, task)` na mesma fila de avisos | (geral) | 1 | Decisão 71 |
| 9 | `app/src/main/registro/fila.ts` e `fila.test.ts` | Criar | `criarFila({ projeto, decisoes })`: `mover`, `cancelar` (Decisão 68), `seguir`; lê o registro na hora, nunca o retrato | (geral) | 1, 8 | - |
| 10 | `app/src/main/canal/workers.ts` e `workers.test.ts` | Mudar | `pendente` no vínculo; mensagem do AT-F10 em abrir, enviar e no destino de mover | (geral) | - | - |
| 11 | `app/src/main/estado.ts` | Mudar | `vinculoDoTerminal` com `pendente`; métodos `moverNaFila`, `cancelarNaFila`, `seguirFila` (marcam `registroSujo` e chamam `apressar`) | (geral) | 7, 9, 10 | - |
| 12 | `app/src/main/ipc.ts` e `app/src/preload/index.ts` | Mudar | `fila.mover` (`direcao` em `subir\|descer`), `fila.cancelar`, `fila.seguir` (conversa `^C-[a-z0-9]{4,12}$`) | (geral) | 11 | - |
| 13 | `app/src/main/avisos.ts` e `avisos.test.ts` | Mudar | Conclusão de task com `fila.rapida` não notifica (S2) | (geral) | 4 | - |
| 14 | `app/src/renderer/src/util.ts` | Mudar | `ROTULO_DO_ANDAMENTO['na-fila']`; `ROTULO_DA_SITUACAO` | (geral) | 4 | - |
| 15 | `app/src/renderer/src/componentes/FilaDaConversa.tsx` | Criar | Lista, linha recolhida, ↑ ↓ ✕ com confirmação na linha, "Fila parada" e "Seguir a fila" | (geral) | 6, 12, 14 | - |
| 16 | `app/src/renderer/src/telas/PainelDaTask.tsx` | Mudar | Orquestrador com conversa: `FilaDaConversa` + detalhe da escolhida; trecho entre aspas e modo/motivo no `DetalheDaTask`; rótulos dos 4 eventos novos; texto do "ainda sem task" sem falar em cartão | (geral) | 15 | - |
| 17 | `app/src/renderer/src/telas/Quadro.tsx` e `estilo.css` | Mudar | Coluna "Na fila" pela ordem; cartão de uma linha para task rápida; estilos da lista da fila | (geral) | 5, 14 | - |
| 18 | `app/test/aceite/fila.test.ts` e `app/scripts/aceite.mjs` | Criar / Mudar | Modo `npm run aceite -- fila`: lê as tasks reais deste repositório pelo motor, confere situação e coluna de cada uma, e o hash de cada `task.json` antes e depois (AT-F11, SC5). Só lê | (geral) | 7 | - |
| 19 | `plugin/skill/orq/SKILL.md` | Mudar | Texto da seção "Mudança na skill" abaixo; `description` com o aviso "A fila da conversa" | (geral) | 2 | - |
| 20 | (reinstalar a skill) | Conferir | "Instalar a skill" no app; `estadoDaSkill` volta a `ok` | Marcus | 19 | - |

**Total:** 3 arquivos novos de código (mais testes), 14 alterados; nenhum arquivo do plugin do Orca (`plugin/src`).

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| @test-generator | 3 | Muitos casos de borda de uma regra pura (ordem, recusa, compatibilidade) no `node:test` que o arquivo já usa |
| (geral) | o resto | Código do app em TypeScript e do script em Node puro, no padrão dos módulos vizinhos; não há especialista de Electron nem de Node no projeto |

---

## Mudança na skill (`SKILL.md`)

O que muda no texto, para o build escrever com estas regras (o build ajusta a redação, não as regras):

1. **Seção 1 vira "Entender o pedido e criar a task".** Toda mensagem do Marcus que pede algo vira task ligada à conversa, inclusive a que abre a conversa. Não vira task: resposta a pergunta sua, ajuste da task em andamento (grave `orq.mjs evento --tipo nota --task <ela> --resumo "<ajuste>"`), "pode seguir", "ok". Pedido claro: `orq.mjs task criar --conversa C --titulo ... --pedido ... --trecho "<as palavras dele>" [--criterio ...] [--modo fila|paralelo --motivo ...]`, sem cartão e sem encerrar o turno. Escopo ambíguo, task inventada por você ou divisão de uma task: `task propor`, como hoje; encerre o turno só se não houver outra task para conduzir.
2. **Fila ou paralelo.** Paralelo só quando a task nova não mexe nos mesmos arquivos nem depende do resultado de uma em andamento; senão, fila. Motivo em uma frase. Diga ao Marcus uma linha por task: "Task X criada; em andamento em paralelo com Y, porque ..." ou "Task X na fila, depois de Y, porque ...".
3. **Seção 2 (confirmação).** "Confirmar": `task confirmar --task X --modo fila|paralelo --motivo ...`. Resposta "Cancelada pelo Marcus no painel": a task já está cancelada; não ajuste, não confirme, siga a fila.
4. **Seção nova "Fila da conversa".** O registro é a ordem que vale; o Marcus reordena e cancela no painel sem avisar você. Antes de iniciar uma pendente e depois de cada `task concluir`, rode `orq.mjs fila --conversa C` (o `task concluir` já devolve `proxima`). Comece a primeira pendente com `task iniciar --task X` quando nada estiver em andamento, ou antes, se ela puder correr junto. Iniciar outra que não a primeira exige `--motivo` (por exemplo, "o Marcus pediu esta primeiro na conversa"). Pedido na conversa para reordenar ou cancelar: `fila mover --task X --antes-de Y --motivo "<o pedido dele>"` e `task cancelar --task X --motivo ...`. Para cancelar uma task em andamento, encerre antes os workers dela (`worker listar`, `worker encerrar`). Aviso "A fila da conversa C tem tasks pendentes...": rode `fila` e inicie a primeira.
5. **Task rápida (Q1).** Pergunta, consulta ou situação que você responde no mesmo turno, sem worker e sem mudar arquivo: `task criar --rapida --resposta "<a resposta em uma linha>" ...` e responda na conversa. Qualquer pedido que muda arquivo é task comum.
6. **Seção 4 (workers).** `worker abrir` é recusado em task pendente: inicie-a antes. O "tente de novo uma vez" vale também logo depois de `task iniciar`.
7. **Seção 3 (estratégia).** Escolha a estratégia ao iniciar a task, não ao criá-la pendente.
8. **Frontmatter `description`:** acrescenta "ou quando chegar o aviso 'A fila da conversa ...'".

---

## Padrões de código

### Padrão 1: situação e normalização (`registro.mjs`)

```js
export const SITUACOES = ['a-confirmar', 'pendente', 'em-andamento', 'concluida', 'cancelada']

/** A fila da task, completa. Task antiga (sem `fila`) é normalizada aqui e nunca regravada (M13). */
export function filaDe(task) {
  const f = task.fila && typeof task.fila === 'object' ? task.fila : null
  const ordem = typeof f?.ordem === 'number' && Number.isFinite(f.ordem) ? f.ordem : Date.parse(task.criadaEm) || 0
  return {
    ordem,
    origem: f?.origem ?? null,
    trecho: f?.trecho ?? null,
    modo: f?.modo ?? null,
    motivo: f?.motivo ?? null,
    // Sem o campo `fila`, uma task confirmada começou quando foi criada: é o comportamento de antes.
    iniciadaEm: f ? (f.iniciadaEm ?? null) : task.estado === 'confirmada' ? task.criadaEm : null,
    rapida: f?.rapida === true,
    cancelamento: f?.cancelamento ?? null
  }
}

export function situacaoNaFila(task) {
  if (task.estado === 'proposta') return 'a-confirmar'
  if (task.estado === 'concluida' || task.estado === 'cancelada') return task.estado
  return filaDe(task).iniciadaEm ? 'em-andamento' : 'pendente'
}

/** Tasks válidas da conversa, na ordem da fila. */
export function tasksDaConversa(projeto, conversa) {
  return listarTasks(projeto)
    .filter((t) => !t.erro && t.conversa === conversa)
    .sort((a, b) => filaDe(a).ordem - filaDe(b).ordem || a.criadaEm.localeCompare(b.criadaEm) || a.id.localeCompare(b.id))
}
```

### Padrão 2: iniciar respeitando a ordem

```js
export function iniciarTask(projeto, id, { motivo = '', ator = 'orquestrador' } = {}) {
  const task = lerTask(projeto, id)
  const situacao = situacaoNaFila(task)
  if (situacao !== 'pendente') throw new ErroRegistro(`a task ${id} está ${situacao}; só uma pendente começa`)
  const primeira = tasksDaConversa(projeto, task.conversa).find((t) => situacaoNaFila(t) === 'pendente')
  if (primeira && primeira.id !== id && !motivo.trim()) {
    throw new ErroRegistro(`a primeira da fila da conversa ${task.conversa} é ${primeira.id}; para começar ${id} antes, diga --motivo`)
  }
  const em = new Date().toISOString()
  const nova = mudarTask(projeto, id, { fila: { ...filaDe(task), iniciadaEm: em } })
  acrescentarEvento(pastaTask(projeto, id), { tipo: 'task-iniciada', ator, ...(motivo ? { motivo } : {}) })
  return nova
}
```

### Padrão 3: ação do painel no main (mesmo formato de `trocarEstrategia`)

```ts
// app/src/main/registro/fila.ts — lê o registro na hora: o retrato da tela pode estar 250 ms atrasado.
async mover(projetoId: string, task: string, direcao: 'subir' | 'descer'): Promise<void> {
  const projeto = projetoDe(projetoId)
  const vizinha = vizinhaNaFila(projeto.caminho, task, direcao) as string | null
  if (!vizinha) throw new Error(direcao === 'subir' ? 'esta já é a primeira da fila' : 'esta já é a última da fila')
  const alvo = direcao === 'subir' ? { antesDe: vizinha } : { depoisDe: vizinha }
  moverNaFila(projeto.caminho, task, alvo, { ator: 'marcus', motivo: 'movida pelo Marcus no painel' })
}
```

---

## Fluxos

```text
Pedido claro com outra task em andamento (AT-F02)
1. Marcus manda B e C; chegam ao orquestrador no turno seguinte (A-F2)
2. Orquestrador: task criar B --modo fila --motivo "mexe no Compositor, como A"   → B pendente, ordem = agora
3. Orquestrador: task criar C --modo paralelo --motivo "só o Quadro, independente" → C em andamento
4. Uma linha por task na conversa; vigia do app relê; painel: A, B (pendente), C (em andamento)

Marcus reordena no painel (AT-F07)
1. Clique ↑ em C (pendente) → IPC fila.mover → fila.ts lê vizinhaNaFila → moverNaFila (um arquivo) + evento fila-movida (ator marcus)
2. Nada é digitado (Q2)
3. A conclui: task concluir devolve proxima = C; orquestrador roda fila e task iniciar C
4. Se ele rodasse task iniciar B sem --motivo: recusa "a primeira da fila ... é C"

Marcus cancela uma a confirmar (Decisão 68)
1. ✕ → confirmação na linha → fila.cancelar → cancelarTask (ator marcus)
2. decisoes.responder(confirmar-task, "Cancelada pelo Marcus no painel") → aviso de decisão quando o orquestrador parar
3. Orquestrador lê a decisão; a skill diz que não há nada a fazer; ele segue a fila
```

---

## Como cada teste de aceite é verificado

Os ATs que dependem do comportamento do orquestrador (F01 a F05, F08, F09, F18) são conferidos no app, numa conversa nova depois de reinstalar a skill, com pedidos curtos num projeto de rascunho; o build registra no relatório a conversa e os `task.json` resultantes. As regras que o script garante têm também teste automático.

| AT | Como |
|---|---|
| AT-F01 | Teste: `task criar` numa conversa vazia → `em-andamento`, sem pasta `decisoes`, `fila.trecho` gravado, evento `task-criada` e `task-iniciada`. No app: conversa nova com um pedido claro; conferir que nenhum cartão aparece e o painel mostra 1 linha "em andamento" |
| AT-F02 | Teste: com A em andamento, `task criar` sem `--modo` é recusado; com `--modo fila` fica pendente; com `--modo paralelo` começa; A não ganha evento; `tasksDaConversa` devolve A, B, C. No app: os dois pedidos seguidos; conferir as linhas e as duas frases do orquestrador |
| AT-F03 | No app: "também inclui o rodapé"; `orq.mjs fila` mostra as mesmas tasks; A tem evento `nota` |
| AT-F04 | No app: "melhora a lista"; aparece cartão; depois de confirmar, a task tem `modo` e `motivo` |
| AT-F05 | No app: pedir ao orquestrador que divida a task; a nova nasce a confirmar, com `fila.origem: 'orquestrador'`, e entra no fim |
| AT-F06 | Teste (`main/registro/fila.test.ts`): `cancelar` de B pendente grava `cancelada` e `task-cancelada` com ator `marcus`; `iniciarTask(B)` recusa; `proxima` depois de concluir A é C. `shared/fila.test.ts`: B passa para as recolhidas |
| AT-F07 | Teste: `mover(C, 'subir')` com A, B, C → ordem C antes de B, um só `task.json` mudado (mtime das outras igual), evento `fila-movida` ator `marcus`; `iniciarTask(B)` sem motivo recusa citando C. No app: clicar ↑ e concluir A |
| AT-F08 | Teste do CLI: `fila mover --task C --antes-de B --motivo ...` e `task cancelar --task B --motivo ...` gravam com ator `orquestrador`. No app: o pedido na conversa |
| AT-F09 | No app: worker aberto em A; pedir o cancelamento; conferir que o worker foi encerrado antes do `task-cancelada` (ordem dos eventos). Teste do CLI: com canal falso devolvendo worker vivo, `task cancelar` de task em andamento recusa |
| AT-F10 | `workers.test.ts`: vínculo com `pendente: true` → `abrir` recusa com a mensagem exata; `enviar` e `mover` para ela também; `ler`, `esperar`, `listar`, `encerrar` passam |
| AT-F11 | `npm run aceite -- fila` (só lê): as 14 tasks do repositório com a situação e a coluna esperadas, `C-5d5cdd` com 0 abertas e 5 recolhidas, hash de cada `task.json` igual antes e depois. `projetos.test.ts`: task sem `fila` nunca é `pendente` |
| AT-F12 | Teste: task `confirmada` sem `fila` aceita `task concluir`, `agora`, `estrategia` e continua sem o campo `fila` (o arquivo não ganha `fila` em nenhuma dessas) |
| AT-F13 | `andamento.test.ts` e `projetos.test.ts`: duas conversas com as quatro situações; pendentes em `na-fila`, em andamento pelo estado do orquestrador e workers, concluída e cancelada em `concluida`; 8 cartões |
| AT-F14 | `shared/fila.test.ts`: 30 tasks na mistura do SC4 → 5 abertas, 25 recolhidas, ordem certa |
| AT-F15 | No app: com o painel aberto, rodar `orq.mjs task criar`, `fila mover` e `task cancelar` à mão num projeto de rascunho e cronometrar (o vigia e o tique de 250 ms dão menos de 1 s, F6) |
| AT-F16 | `shared/fila.test.ts`: `acoesDaLinha` da primeira pendente sem `subir`, da última sem `descer`, em andamento sem nenhum; `main/registro/fila.test.ts`: `mover` da primeira para cima recusa e não grava |
| AT-F17 | `main/registro/fila.test.ts`: `mover` e `cancelar` de pendente não chamam `deps.avisar`; `seguir` chama uma vez com a linha fixa |
| AT-F18 | `avisos.test.ts`: task criada sem decisão não gera aviso de proposta; task rápida concluída não gera aviso nem marca; task comum concluída gera como hoje |
| AT-F19 | (a) Teste: registro novo lê o `task.json` que o `confirmarTask` antigo grava (fixture sem `fila`) como em andamento. (b) Teste do CLI: com A em andamento, `task propor` + resposta + `task confirmar` sem `--modo` → em andamento, `modo: 'paralelo'`, motivo "confirmada sem modo" |

---

## Integrações

| Sistema | Tipo | Autenticação |
|---|---|---|
| Orquestrador (Claude Code) | Lê o texto novo da skill; grava pelo `orq.mjs` instalado | Nenhuma; o canal de workers segue com a ficha por terminal |
| Plugin do Orca | Só lê o `task.json`; ignora `fila` | - |

Nenhuma rede, nenhum serviço externo.

---

## Impacto em schema

Sem banco. Formato em arquivo:

| Objeto | Mudança | Volta atrás |
|---|---|---|
| `task.json` | Campo opcional `fila` (Decisão 62) | Leitor antigo ignora o campo; apagar o campo devolve a task ao comportamento de hoje (pendente vira em andamento) |
| `eventos.jsonl` | Tipos `task-criada`, `task-iniciada`, `task-cancelada`, `fila-movida` | Leitor antigo não valida tipo na leitura (F4) |
| `conversas/C-*.json` | Nenhuma | - |

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Typecheck | Plugin e app | - | `npm run typecheck` na raiz; `npm --prefix app run typecheck` |
| Unidade, registro e CLI | Normalização, situação, ordem (inclui o vão esgotado da Decisão 64), criar/confirmar/iniciar/cancelar/mover/concluir, recusas, compatibilidade (AT-F12, F19), `validarTask` com `fila` inválido | `registro.test.mjs` | `npm run test:registro` (`node --test`) |
| Unidade, app | Andamento, lista da fila, ações, guarda de worker, avisos, ações do painel | `andamento.test.ts`, `fila.test.ts` (shared e main), `workers.test.ts`, `avisos.test.ts`, `projetos.test.ts`, `decisoes.test.ts` | `npm --prefix app run check` (vitest) |
| Aceite só de leitura | Tasks reais do repositório, hash | `test/aceite/fila.test.ts` | `npm --prefix app run aceite -- fila` |
| Manual no app | ATs com orquestrador de verdade | Passo a passo no relatório do build | App + conversa nova depois de reinstalar a skill |

---

## Tratamento de erros

| Erro | Como o Marcus ou o orquestrador vê | Repete? |
|---|---|---|
| `task criar` sem `--modo` com outra em andamento | `orq:` com a lista do que está na frente e o que falta | Não; o orquestrador corrige a chamada |
| `task iniciar` fora da ordem sem motivo | `orq:` dizendo qual é a primeira | Não |
| `task concluir` de pendente ou proposta | `orq:` "inicie-a ou cancele-a" / "confirme ou cancele antes" | Não |
| Clique em ↑ ↓ com a ordem mudada por outro (o retrato atrasou) | O main recalcula pela vizinha real; se não há vizinha, aviso "esta já é a primeira/última da fila" | Não |
| Cancelar no painel uma task que acabou de começar | Recusa "a task começou; peça o cancelamento ao orquestrador na conversa" (Q3); nada gravado | Não |
| "Seguir a fila" com o orquestrador trabalhando ou ausente | Aviso amarelo com o motivo de `digitarAviso` / "a sessão do orquestrador não está aberta" | O Marcus clica de novo |
| `fila` inválido num `task.json` | Cartão de erro no Quadro com o caminho, como hoje | - |
| Falha ao gravar a resposta do cartão depois de cancelar (a confirmar) | A task fica cancelada; aviso amarelo "o orquestrador não foi avisado"; o "Avisar de novo" do cartão continua valendo | Sim, pelo reaviso existente |

---

## Segurança

- Ator vem de quem grava: o script grava sempre `orquestrador`, o main sempre `marcus`; `evento` do script continua sem aceitar `ator`, e os tipos novos não entram em `TIPOS_DO_ORQUESTRADOR` (só os comandos próprios os gravam).
- IPC valida projeto, task, direção e conversa por expressão regular antes de chegar ao motor, como `estrategia.trocar`.
- Nada é digitado no terminal fora da fila de avisos, que exige o orquestrador parado e sem pedido na tela (F11).
- O `trecho` é texto do Marcus copiado pelo orquestrador; vai para o painel como texto, nunca como HTML.

---

## Riscos e pontos ainda não testados

| Risco | Efeito | O que fazer |
|---|---|---|
| O orquestrador confundir "ajuste" com "pedido novo" (A-F1) | Task duplicada ou ajuste perdido | Cancelar no painel corrige; AT-F03 no aceite manual; se acontecer muito, C1 entra numa próxima volta |
| Corrida rara: o Marcus move uma pendente no mesmo instante em que o orquestrador a inicia (A-F3) | Uma das duas gravações perde o campo da outra (`mudarTask` lê e grava) | O evento das duas fica no `eventos.jsonl`; o painel mostra o resultado real. Aceito: a janela é de milissegundos |
| Duas tasks em paralelo na mesma branch da conversa (A-F5) | Conflito de merge; e o merge na `branchBase` ao concluir uma levaria o trabalho da outra | O orquestrador escolhe paralelo só para trabalho independente; conflito ele resolve como hoje. O merge que levaria outra task ativa sobe como decisão (Decisão 74, `orq.mjs fila junto`) |
| Orquestrador aberto com o texto antigo da skill depois da reinstalação | Continua propondo com cartão e confirmando sem modo | Funciona (Decisão 69); o fluxo novo vale a partir da próxima conversa |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 24/11/2026 | Claude (worker) | Versão inicial, a partir do DEFINE v1.1, assumindo as recomendações de Q1 a Q3 |
| 1.1 | 24/11/2026 | Claude (worker do build) | Q1 a Q3 decididas pelo Marcus (D-020), todas pela recomendação: Decisões 68, 70 e 71 aceitas, sem as variantes não escolhidas; alternativas rejeitadas escritas por extenso; status aprovado |
| 1.2 | 24/11/2026 | Claude (worker do build, continuação) | Ajustes do build, detalhados no [BUILD_REPORT_FILA_DE_TASKS](../reports/BUILD_REPORT_FILA_DE_TASKS.md): proposta sem a chave `iniciadaEm` (Decisão 63); `task confirmar` sem `--modo` com os eventos de antes (Decisão 65); vigia do registro ligado ao iniciar o motor (F6); `TaskCartao.situacao` e `fila` opcionais no protocolo, como `subagentes` |
| 1.3 | 24/11/2026 | Claude (worker da integração) | Integração com `feat/orquestrador-app` (`2b48122`): `task criar` único, que aceita a chamada da skill de antes da fila e a da fila, com critério obrigatório salvo na task rápida, `--trecho` opcional e, sem `--modo` no formato antigo, paralelo "criada sem modo" (Decisão 73); `task cancelar` pelo script fecha o cartão da task a confirmar (Decisão 68) |
| 1.4 | 24/11/2026 | Claude (worker da integração) | Quinta condição do merge pré-autorizado (D-021): nenhuma outra task da conversa em andamento ou pendente com commits na branch da conversa que iriam junto, conferida por `orq.mjs fila junto` pelas branches de worker que o registro já guarda; senão, decisão com as tasks e os commits (Decisão 74) |

---

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_FILA_DE_TASKS.md`, terminando com "Instalar a skill" (pelo Marcus) e o aceite manual numa conversa nova.
