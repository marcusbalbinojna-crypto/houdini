# Consultar um conselheiro

> Um worker faz o trabalho longo e mecânico sozinho e só consulta quem tem mais critério nos poucos pontos caros de reverter (origem: `CMA_consult_an_advisor`).

## Quando usar

- A task é longa e em grande parte rotina, com poucos pontos de decisão difíceis, daqueles que ficam caros de mudar depois que algo passa a depender deles (no notebook: esquema de idempotência, paginação, semântica de erro, versionamento de uma API).
- Você consegue dizer de antemão que tipos de decisão merecem consulta.

## Quando não usar (e qual estratégia usar no lugar)

- Muitas decisões difíceis espalhadas: o worker vai consultar o tempo todo. Use `time-especialistas`.
- Critérios de aceite claros e conferíveis, sem decisões abertas: use `avaliar-revisar`.
- Trabalho todo mecânico e paralelizável: use `planejar-grande`.
- Pouco trabalho: use `direto` (você mesmo executa, sem worker nem rodadas de revisão).

## Papéis

| Papel | Quem faz | Recebe | Devolve |
|---|---|---|---|
| Executor | Worker, em worktree próprio se edita código; pode abrir num modelo mais barato que o seu, porque as decisões caras passam por você (critério de trabalho mecânico em `references/contrato-worker.md`) | Brief com a lista de tipos de decisão que exigem consulta | O trabalho; termina com `STATUS:` e `SUMMARY:`, dizendo quais conselhos recebeu e o que mudou por causa deles |
| Conselheiro | Você (no app, pela parada do executor e `worker enviar`; fora dele, pelo canal de perguntas do Orca) | A pergunta do executor, com o contexto dentro dela | Orientação objetiva; ou uma decisão aberta ao Marcus quando cai no filtro |

## Passo a passo

1. Liste as decisões da task e separe as caras de reverter das rotineiras. Escreva essa lista no brief como política de consulta: "consulte antes de se comprometer com X, Y, Z; faça o resto sozinho". Quem define quando consultar é o brief; no notebook é o prompt de sistema.
2. Escreva o brief do executor: onde a unidade se encaixa, objetivo e definição de pronto como checagens que passam ou falham, caminhos que ele possui, o que não pode tocar, decisões anteriores que ele não descobre sozinho, comandos de checagem, mais a política de consulta e a instrução "ao receber orientação, aja nela e diga o que mudou".
3. Diga no brief como perguntar: a pergunta precisa levar o contexto inteiro (o que ele já decidiu, as opções e o que cada uma custa). O conselheiro do notebook lê a conversa até ali; você não lê a sessão do worker, só o que ele manda.
4. Grave o brief num arquivo da pasta da task e abra o executor com `orq.mjs worker abrir --task <id> --papel "<o que ele faz: Migrar o cadastro de clientes>" --brief <arquivo> --modelo <id> --effort <nível> --motivo-modelo "..."`; o app grava o `worker-iniciado` sozinho. Fora do app (sem `ORQ_APP_CANAL`), inicie pela skill de orquestração do Orca e registre: `node ~/.claude/skills/orq/scripts/orq.mjs evento --task <id> --tipo worker-iniciado --resumo "<o que ele faz e quando consulta>"`.
5. Quando o executor perguntar, aplique o filtro de decisão antes de aconselhar. No app a consulta funciona assim: o executor para com a pergunta na última mensagem, terminando em `NEEDS_CONTEXT`; o app digita para você "Worker W da task T parou..."; você lê a pergunta com `orq.mjs worker ler --id <W>` e responde com `orq.mjs worker enviar --id <W> --texto "<orientação>"`, e o executor continua na mesma sessão, com o que já fez. Registre a consulta no relato da entrega, não como worker novo. Fora do app, a pergunta chega pelo canal de perguntas do Orca. Se a escolha é técnica com perda (duas abordagens válidas, cada uma abrindo mão de algo, sem resposta nos documentos), muda escopo ou é difícil de desfazer, não escolha por ele: `orq.mjs decisao` e encerre o turno. Se a resposta está nos documentos da task, no CLAUDE.md ou nas memórias, responda e registre `--tipo pergunta-respondida` com pergunta, resposta e fonte. Sem fonte, a pergunta sobe.
6. Nunca aprove pedido de permissão do executor.
7. Ao receber a entrega, registre `--tipo worker-entrega`. Confira que cada consulta aparece no relato com o que mudou. Se o executor se comprometeu com uma decisão cara sem consultar, trate como falha de brief e devolva.
8. Entregue ao Marcus com as decisões tomadas e suas fontes.

## Critério de parada

O executor entregou `DONE` (ou `DONE_WITH_CONCERNS` lido e aceito), todas as decisões da lista foram consultadas antes de virar compromisso e as checagens do brief passam.

## Armadilhas

- **Consulta sem limite.** O notebook avisa que o gasto com conselheiro só é limitado pelo turno que consulta, sem teto por consulta. Aqui também não há teto: o limite é a lista de decisões do brief. Se ela for vaga ("consulte quando estiver em dúvida"), o worker consulta demais.
- **Comprometer-se antes de consultar.** O valor do conselheiro vem de ser chamado antes da decisão cara, não depois de ela estar escrita.
- **Pergunta sem contexto.** Sem o contexto na pergunta, a resposta é genérica.
- **Aconselhar o que é do Marcus.** Orientação sua não substitui a decisão dele nos casos do filtro.

## O que não se aplica aqui

- A entrada `{"type": "advisor", ...}` na lista de agentes, a ferramenta `advisor` sem entrada e a thread `anthropic.advisor`: não existem. A consulta é uma pergunta do executor, que para com `NEEDS_CONTEXT` no app (ou pelo canal do Orca fora dele).
- Conselheiro lendo a conversa inteira do executor: você não vê a sessão do worker, só a pergunta.
- Preço por consulta, `usage.list_cost`, `budget` e o conselho redigido (redacted): o app mede o custo e os tokens da task inteira e grava ao concluí-la (`task concluir`), mas não por consulta, e não há teto.
- Só a thread principal consultar e especialistas sem conselheiro próprio: aqui o worker pergunta a você.
