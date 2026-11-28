# Do pedido à entrega revisada

> Um pedido fechado é conduzido de ponta a ponta: ler, achar a causa, corrigir, abrir PR, passar nas checagens, atender a revisão e só então fechar (origem: `CMA_orchestrate_issue_to_pr`).

## Quando usar

- Há um pedido fechado (issue, bug descrito, mudança pequena e bem delimitada) cujo destino é um PR com checagens e revisão.
- O estado precisa passar de uma etapa à seguinte: pedido, arquivos, correção, PR, saída das checagens, comentário de revisão.

## Quando não usar (e qual estratégia usar no lugar)

- O pedido é vago ou o código é desconhecido: use `explorar-antes` primeiro.
- Só há teste falhando e nada de PR: use `corrigir-ate-passar`.
- A entrega precisa de conferência independente contra critérios, sem fluxo de PR: use `avaliar-revisar`.
- A task cruza especialidades: use `time-especialistas`.

## Papéis

| Papel | Quem faz | Recebe | Devolve |
|---|---|---|---|
| Autor | Worker, em worktree próprio | Brief com o pedido, os caminhos permitidos e as checagens | Correção em commit local na branch da task; termina com `STATUS:` e `SUMMARY:` |
| Revisor | Worker separado, somente leitura | O diff e os critérios do pedido | Comentários por item e, no fim, `VERDICT: PASS \| FAIL \| NOT_PROVEN` e `NOT CHECKED:` |
| Condutor | Orquestrador | Os relatos e a saída das checagens | Envia o que precisa ser corrigido e sobe ao Marcus as ações de saída |

## Passo a passo

1. Leia o pedido inteiro e transforme em critérios que passam ou falham. Se o pedido deixa dúvida que os documentos não resolvem, crie a decisão com `orq.mjs decisao` e encerre o turno.
2. Escreva o brief do autor: onde a unidade se encaixa, objetivo e pronto como checagens (testes e verificações do projeto passam), caminhos que ele possui, o que não pode tocar, decisões anteriores que ele não descobre sozinho, comandos de checagem. Escreva também: "se uma checagem falhar ou o revisor pedir mudança, leia o que foi dito e atenda ao ponto; não repita às cegas". É a instrução do notebook.
3. No brief, proíba push, abertura de PR e merge. O autor para no commit local na branch da task. Só o limite escrito contém o worker.
4. Grave o brief num arquivo da pasta da task e abra o autor com `orq.mjs worker abrir --task <id> --papel "<o pedido em frase curta: Corrigir o login>" --brief <arquivo> --worktree <nome> --modelo <id> --effort <nível> --motivo-modelo "..."`; o app grava o `worker-iniciado` sozinho. Fora do app (sem `ORQ_APP_CANAL`), inicie pela skill de orquestração do Orca e registre: `node ~/.claude/skills/orq/scripts/orq.mjs evento --task <id> --tipo worker-iniciado --resumo "autor do pedido"`.
5. Ao receber a entrega, registre `--tipo worker-entrega`. Rode você mesmo as checagens do brief no worktree e leia o diff. O notebook tem uma falha planejada: a primeira correção resolve só parte dos casos (trata `é` mas não `ü`) e as checagens expõem o resto. Se falhar, devolva ao autor com a saída literal.
6. Com as checagens passando, inicie o revisor, que devolve `VERDICT:` e `NOT CHECKED:`. No notebook um bot de revisão trava o merge por falta de docstring depois que a checagem passa: espere um segundo ciclo e envie ao autor, em lista, o que o revisor pediu. Abra o revisor com `worker abrir` (o app grava o `worker-iniciado` sozinho; fora do app, registre-o à mão) e registre `worker-entrega` de cada um (no app, com `--workerApp <W>`).
7. Repita 5 e 6 até checagens verdes e `VERDICT: PASS`. `NOT_PROVEN` significa critério sem demonstração: leia o `NOT CHECKED:` e corrija a conferência antes de repetir.
8. Push, abertura do PR e merge são ações difíceis de desfazer: nunca os faça nem autorize um worker a fazê-los por conta própria. Crie a decisão com `orq.mjs decisao`, descrevendo branch, diff resumido, resultado das checagens e do revisor, e encerre o turno. Uma decisão não vale para a ação seguinte: o merge pede a sua própria decisão, e só vale o que a resposta do Marcus diz explicitamente.
9. Com a resposta, execute apenas o que ela autoriza. Se o PR abrir e as checagens do remoto falharem, volte ao passo 5 com a saída lida; nova subida de correção também pede decisão, salvo se a resposta do Marcus já a cobrir por escrito.
10. Confira o estado final lendo-o de novo (PR, checagens, revisões), registre `--tipo nota` e entregue ao Marcus.

## Critério de parada

Checagens verdes, `VERDICT: PASS` e o estado final conferido por você depois da última ação. O notebook confirma o estado final num turno separado, lendo o arquivo de estado do PR (mergeado, checagem verde e ao menos uma aprovação antes do merge). Sem a decisão do Marcus, a entrega termina no commit local revisado.

## Armadilhas

- **Dar o conserto por feito.** A checagem pode falhar mesmo depois de uma correção plausível; confira sempre.
- **Repetir sem ler.** O notebook manda ler o que a checagem ou o revisor disse e tratar do ponto, não apenas repetir.
- **Estado perdido entre etapas.** O pedido vira caminhos, depois diff, PR, saída de checagem e comentário. Cada brief seguinte leva o que a etapa anterior produziu.
- **Cadeia longa, passos irreversíveis no fim.** O notebook faz tudo sem pedir confirmação; aqui o merge é do Marcus.

## O que não se aplica aqui

- A CLI `gh-mock` e o diretório `.gh-state` que simulam um GitHub offline: o fluxo aqui usa o repositório real e depende de a decisão do Marcus autorizar o que sai da máquina.
- O mesmo agente abrindo PR e mergeando sozinho, com `always_allow`.
- Montar o repositório por `github_repository` e token, ou por zip, num ambiente na nuvem, e instalar pytest por pacote do ambiente.
- Descoberta de skills em `.claude/skills/` do repositório montado: o worker já trabalha no projeto local.
