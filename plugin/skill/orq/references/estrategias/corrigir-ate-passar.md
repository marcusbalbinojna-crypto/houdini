# Corrigir até passar

> Um worker roda os testes, lê a falha, corrige e roda de novo até tudo passar; você confere de forma independente no fim (origem: `CMA_iterate_fix_failing_tests`).

## Quando usar

- Há testes falhando, ou um erro reproduzível por um comando que mostra passa ou falha.
- A saída do comando basta para o worker saber o que fazer; não é preciso um roteiro passo a passo.

## Quando não usar (e qual estratégia usar no lugar)

- Código desconhecido, sem saber onde está o problema: use `explorar-antes` e depois esta.
- Não há comando que diga passa ou falha, só critérios a interpretar: use `avaliar-revisar`.
- A correção cruza várias áreas ou vai até PR: use `time-especialistas` ou `pedido-a-entrega`.
- Correção de uma linha que você já enxerga: use `direto`: você mesmo corrige e roda o comando.

## Papéis

| Papel | Quem faz | Recebe | Devolve |
|---|---|---|---|
| Corretor | Worker, em worktree próprio | Brief com o comando de checagem, os testes e os caminhos que pode editar | A correção; termina com `STATUS:` e `SUMMARY:`, com o que mudou e por quê |
| Conferente | Orquestrador (ou outro worker somente leitura) | O comando de checagem e o diff | Resultado da reexecução; se for worker, `VERDICT:` e `NOT CHECKED:` |

## Passo a passo

1. Reproduza ou localize o comando que falha e anote a saída. Sem comando que reproduza, esta estratégia não se aplica.
2. Escreva o brief do corretor: onde a unidade se encaixa, objetivo e pronto como "este comando sai com sucesso e estes testes passam", caminhos que ele possui (o código sob teste), o que não pode tocar (os testes, a configuração do teste, qualquer coisa fora do escopo) e decisões anteriores que ele não descobre sozinho. Inclua o comando exato, com a forma de rodar que funciona neste projeto: no notebook o pytest não estava instalado e a instrução foi rodar as asserções direto.
3. Mantenha o brief enxuto. O notebook deixa o prompt do agente propositalmente esparso (rode, leia a falha, corrija, repita até passar) e confia que a saída do teste explica a tarefa. Não prescreva a correção.
4. Grave o brief num arquivo da pasta da task e abra o corretor com `orq.mjs worker abrir --task <id> --papel "Fazer o <comando> passar" --brief <arquivo> --worktree <nome> --modelo <id> --effort <nível> --motivo-modelo "..."`; o app grava o `worker-iniciado` sozinho. Fora do app (sem `ORQ_APP_CANAL`), inicie pela skill de orquestração do Orca e registre: `node ~/.claude/skills/orq/scripts/orq.mjs evento --task <id> --tipo worker-iniciado --resumo "corrigir <comando>"`.
5. Responda perguntas pelo filtro de decisão. Se a correção exigir alterar um teste ou um requisito, isso muda critério de aceite: `orq.mjs decisao` e encerre o turno. Nunca aprove pedido de permissão de worker.
6. Ao receber a entrega, registre `--tipo worker-entrega`. Não confie no "passou" do worker: rode você mesmo, no worktree dele, o comando completo do brief e leia o diff.
7. Se a reexecução falhar ou o diff tocar mais do que o necessário, devolva ao corretor com a saída literal. Cada volta registra `--tipo nota` com o que falhou.
8. Se tudo passa e o diff é o mínimo, entregue ao Marcus com a saída da reexecução.

## Critério de parada

O comando de checagem sai com sucesso na sua reexecução independente, o diff está dentro dos caminhos permitidos e nenhum teste foi alterado ou desligado. Se após três voltas o mesmo erro persistir, pare e suba ao Marcus como decisão em vez de insistir.

## Armadilhas

- **Corrigir demais.** O notebook planta um teste que depende de dois outros: arrumados os dois, o terceiro passa sem edição. Peça ao corretor para corrigir a causa e deixar o que passa por consequência.
- **Acreditar no relato do worker.** O notebook faz uma reexecução independente das asserções e imprime o arquivo final, porque o agente pode ter corrigido demais ou regredido algo entre a última rodada e o fim do turno.
- **Comando que não existe no ambiente.** Dê o comando que roda de verdade aqui.
- **Retentar às cegas.** O prompt do notebook manda ler a falha antes de mudar o código; coloque isso no brief e rejeite entrega que só repetiu o comando.
- **Corrigir editando o teste.** Proibir pelo brief; só o texto do brief limita o worker.

## O que não se aplica aqui

- Agente, ambiente e sessão como recursos, upload de arquivos, montagem em `/mnt/session/uploads` somente leitura e saída em `/mnt/session/outputs`: o worker trabalha no worktree do projeto.
- `permission_policy: always_allow` nas ferramentas: aqui o worker pode pedir permissão, e você nunca a aprova por conta própria.
- Fluxo de eventos por stream, polling e `session.status_idle`: o app avisa quando o worker para ("Worker W parou"), e fora dele o Orca avisa a entrega.
- Arquivar sessão, ambiente e agente no final.
