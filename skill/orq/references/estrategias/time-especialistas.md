# Time de especialistas

> Você coordena workers com papéis distintos, cada um com seu alcance, na ordem que as dependências pedem (origem: `CMA_coordinate_specialist_team`).

## Quando usar

- A task cruza especialidades (por exemplo interface, lote mecânico, banco) e cada parte usa uma fonte ou um tipo de julgamento diferente.
- Algum papel precisa de alcance restrito: não deve ver ou tocar o que os outros veem.
- Uma das partes lê um volume grande de material que não deve entrar no seu contexto.

## Quando não usar (e qual estratégia usar no lugar)

- As partes são todas do mesmo tipo e independentes: use `planejar-grande`.
- Uma tarefa longa de um papel só, com poucos pontos difíceis: use `conselheiro`.
- Um pedido fechado que vai até PR: use `pedido-a-entrega`.
- Tudo cabe a um agente só: use `direto` se a task for simples (você mesmo executa), ou um worker só sem rodadas de revisão.

## Papéis

| Papel | Quem faz | Recebe | Devolve |
|---|---|---|---|
| Coordenador | Orquestrador | Task confirmada | Sequência, repasses entre papéis e a conferência do resultado final (se ele é código ou documento de entrega, quem escreve é um worker, com os retornos no brief) |
| Especialista (um por área) | Worker, em worktree próprio se edita código | Brief só com o que a área precisa e seu alcance | Resultado no formato pedido no brief; termina com `STATUS:` e `SUMMARY:` |
| Revisor opcional | Worker separado | A síntese e as escolhas feitas | `VERDICT:` e `NOT CHECKED:` |

## Passo a passo

1. Liste as áreas da task e, para cada uma, a fonte única de que ela precisa. No notebook, o precificador via só o arquivo de regras e o número de assentos, o escolhedor de casos lia só a biblioteca, e o pesquisador usava a web.
2. Desenhe a ordem pelas dependências. No notebook, pesquisa e preço rodam em paralelo; a seleção de casos espera a pesquisa, porque precisa das prioridades que ela devolve. Só serialize o que de fato depende de saída anterior.
3. Escreva um brief por papel: onde a unidade se encaixa, objetivo e definição de pronto como checagens que passam ou falham, caminhos que o papel possui, o que não pode tocar (ou "somente leitura"), decisões anteriores que ele não descobre sozinho, comandos de checagem. Fixe o formato da devolução, por exemplo uma lista de campos, para você montar o resultado sem reinterpretar.
4. Grave cada brief num arquivo da pasta da task e abra cada worker com `orq.mjs worker abrir --task <id> --papel "<o que ele faz: Revisar a segurança do login>" --brief <arquivo> --modelo <id> --effort <nível> --motivo-modelo "..."` (com `--worktree <nome>` quando o papel edita código); o app grava o `worker-iniciado` sozinho. Fora do app (sem `ORQ_APP_CANAL`), inicie pela skill de orquestração do Orca e registre: `node ~/.claude/skills/orq/scripts/orq.mjs evento --task <id> --tipo worker-iniciado --resumo "<papel>"`. Quando o papel for o último a depender de outro, inicie-o só depois de receber a saída do anterior e passe essa saída no brief. Escolha o modelo e o effort de cada papel pelo trabalho dele (`references/contrato-worker.md`).
5. A cada entrega, registre `--tipo worker-entrega` e confira o `STATUS:`. `NEEDS_CONTEXT` e `BLOCKED` voltam para você; `DONE_WITH_CONCERNS` exige ler as ressalvas antes de seguir.
6. Pergunta de worker: aplique o filtro de decisão. Com fonte nos documentos, no CLAUDE.md ou nas memórias, responda e registre `--tipo pergunta-respondida`. Mudança de escopo, ação difícil de desfazer, escolha técnica com perda ou resposta sem fonte: `orq.mjs decisao` e encerre o turno. Nunca aprove permissão de worker.
7. Antes de montar o resultado final, confira você mesmo as escolhas centrais (o notebook pede um conselheiro para checar as escolhas e o enquadramento antes da escrita). Se quiser uma checagem independente, inicie um revisor, que devolve `VERDICT:`.
8. Monte o resultado final com os retornos dos especialistas. Se ele é código ou documento de entrega, quem escreve é um worker, com os retornos no brief. O coordenador decide ordem e repasses; não refaça o trabalho de um especialista.
9. Registre `--tipo nota` com o resultado e entregue ao Marcus.

## Critério de parada

Todos os papéis entregaram `DONE` (ou `DONE_WITH_CONCERNS` já lido e aceito), as escolhas centrais foram conferidas e o resultado final cobre o pedido na forma combinada.

## Armadilhas

- **Alcance largo demais.** O notebook divide em papéis justamente para o precificador não pegar número da web e para a biblioteca inteira de casos ficar fora do coordenador. Aqui o alcance só existe pelo que o brief diz: escreva caminhos permitidos e proibidos de forma explícita.
- **Serializar sem necessidade, ou paralelizar o que depende.** A ordem vem das dependências de dados.
- **Repasse sem a saída anterior.** O papel que depende de outro falha se o brief não traz o que o anterior descobriu.
- **Formato de devolução solto.** No notebook cada papel tem o formato da devolução fixado no próprio prompt, e os três relatórios chegam bem diferentes entre si. Fixe o formato no brief para montar o resultado sem reinterpretar.

## O que não se aplica aqui

- O bloco `multiagent` do tipo `coordinator`, a lista de agentes com `send_to_parent` e o evento de thread: aqui os workers são sessões abertas por `orq.mjs worker abrir` (ou pelo Orca, fora do app).
- Uma entrada `advisor` na lista, que consulta um modelo mais forte no meio do turno: não existe. Use um revisor como worker, ou `conselheiro`.
- Montar arquivos em `/mnt/user-data`: o worker lê o projeto local.
- Ler o documento final do registro de eventos da sessão: você lê o que o worker entregou.
