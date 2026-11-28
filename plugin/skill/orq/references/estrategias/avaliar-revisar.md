# Avaliar e revisar

> Um worker produz; outro, independente e com contexto limpo, confere contra uma rubrica verificável e devolve a lista de falhas até passar (origem: `CMA_verify_with_outcome_grader`).

## Quando usar

- A entrega tem critérios de aceite claros que dá para transformar em checagens com evidência.
- O risco é a entrega parecer pronta sem estar (cobertura rala, citação que não bate, requisito atendido só na aparência).
- Vale o custo de um segundo worker conferindo tudo de novo a cada rodada.

## Quando não usar (e qual estratégia usar no lugar)

- Não há como escrever o que é "bom" antes de começar: use `explorar-antes` ou `conselheiro`.
- O problema é um teste ou erro reproduzível: o próprio comando é o avaliador; use `corrigir-ate-passar`.
- O pedido vai até PR com checagens e revisão: use `pedido-a-entrega`.

## Papéis

| Papel | Quem faz | Recebe | Devolve |
|---|---|---|---|
| Autor | Worker, em worktree próprio | Brief com a descrição da entrega e os critérios | A entrega; termina com `STATUS:` e `SUMMARY:` |
| Avaliador | Worker novo a cada rodada, somente leitura | A rubrica e o caminho da entrega, nada do raciocínio do autor | Placar numa linha, uma falha por item e, no fim, `VERDICT: PASS \| FAIL \| NOT_PROVEN` e `NOT CHECKED:` |
| Condutor | Orquestrador | Os dois relatos | Decide se há outra rodada ou se sobe ao Marcus |

## Passo a passo

1. Escreva a rubrica a partir dos critérios de aceite da task, mais específica que o pedido. Cada critério é checável: o que conta como prova (um número, um arquivo e linha, um comando que passa). Descreva o objetivo, não o comando exato: se o comando faltar, a checagem não roda e ninguém percebe. Se não houver rubrica, peça a um worker que analise um exemplo bom e proponha critérios, e revise. Junte à rubrica dois casos de calibração, um que deve dar `FAIL` e um que deve dar `PASS`, para o avaliador não ser leniente:
   - `FAIL` (armadilha "O que o pedido deixa passar", desta estratégia): a entrega cita um URL do `sec.gov`, mas o avaliador abre e vê que é o anexo de um press release, não o 10-K que o critério exige. `FAIL` citando o critério e o URL.
   - `PASS` (armadilha "Acreditar no relato do worker", de `corrigir-ate-passar`): o avaliador reexecuta as asserções por conta própria, lê o arquivo final e confirma que nenhum teste foi editado. Cada critério com evidência dele e `NOT CHECKED: nada`.
2. Exija que o avaliador mereça o `PASS`: cada critério com evidência produzida por ele (abriu, rodou, rastreou), não leitura por cima. Antecipe atalhos do autor e proíba-os na rubrica.
3. Fixe o formato do relato: uma linha de placar, depois uma linha por falha com o que está errado e o que fazer. Inclua uma lista do que ignorar (estilo, problemas anteriores, fora do escopo) e peça que o avaliador confira cada achado contra ela antes de levantá-lo.
4. Garanta que a descrição do autor e a rubrica concordem (local e formato da entrega). Se se contradisserem, a rodada falha em vez de convergir.
5. Escreva o brief do autor (onde a unidade se encaixa, objetivo e pronto como checagens que passam ou falham, caminhos que possui, o que não pode tocar, decisões anteriores, comandos). Pode incluir os critérios: ajuda a mirar, mas não substitui o avaliador. Grave o brief num arquivo da pasta da task e abra o autor com `orq.mjs worker abrir --task <id> --papel "<o que o autor faz: Implementar o importador>" --brief <arquivo> --modelo <id> --effort <nível> --motivo-modelo "..."` (critério em `references/contrato-worker.md`); o app grava o `worker-iniciado` sozinho. Fora do app (sem `ORQ_APP_CANAL`), inicie pela skill de orquestração do Orca e registre `node ~/.claude/skills/orq/scripts/orq.mjs evento --task <id> --tipo worker-iniciado --resumo "autor"`.
6. Receba a entrega, registre `--tipo worker-entrega` (no app, com `--workerApp <W>`) e abra um avaliador novo com `worker abrir`, só com a rubrica e o caminho. Fora do app, inicie-o pelo Orca e registre `worker-iniciado`.
7. Leia o `VERDICT:`. `PASS`: siga ao passo 9. `FAIL`: envie ao autor, no mesmo worker se estiver vivo, a lista de falhas do avaliador e peça revisão; volte ao passo 6 com avaliador novo. `NOT_PROVEN`: algum critério não foi demonstrado; leia o `NOT CHECKED:` e corrija a rubrica (ela deixou de exigir evidência) ou o ambiente do avaliador antes de repetir.
8. Se o avaliador pede algo que muda critério de aceite, ou o autor propõe cortar um critério, é mudança de escopo: `orq.mjs decisao` e encerre o turno. Nunca aprove permissão de worker.
9. Registre `--tipo nota` com o placar final e o `NOT CHECKED:` do último avaliador e entregue ao Marcus.

## Critério de parada

`VERDICT: PASS` com `NOT CHECKED: nada`, ou com o que ficou sem checagem declarado ao Marcus. Limite: no máximo 3 rodadas por padrão. O notebook usa 5 numa rubrica rígida. Se duas rodadas seguidas apontam o mesmo tipo de falha, o autor não consegue agir sobre o relato: pare, registre e suba ao Marcus em vez de repetir.

## Armadilhas

- **Avaliador que aprova tudo.** Rubrica do tipo "confira se cobre X" faz o avaliador ver um parágrafo e aprovar. Exija o número, o arquivo, a prova.
- **O que o pedido deixa passar.** No notebook, um URL do `sec.gov` satisfazia o pedido, mas era o anexo de um press release, não o 10-K que a rubrica exigia. A rubrica traça linhas que o pedido não traça.
- **Autor se autoavalia.** Saber os critérios ajuda a mirar, mas o autor dá `PASS` a si mesmo. Não pule o avaliador.
- **Avaliador reaproveitado.** O notebook usa um avaliador novo a cada rodada, relendo tudo. Reaproveitar traz memória e deixa de checar de novo.
- **Rigor demais custa uma rodada; leniência deixa a versão ruim.**
- **Sem lista do que ignorar**, o avaliador se perde em estilo e escopo.

## O que não se aplica aqui

- O evento `user.define_outcome`, `max_iterations`, os spans `outcome_evaluation` e os estados `satisfied` e `needs_revision`: o laço é você quem conduz.
- O avaliador provisionado pela plataforma que não deixa o laço seguir sem veredito por critério: aqui só o brief exige isso.
- Rubrica por upload na Files API: guarde a rubrica num arquivo da task no projeto.
- O avaliador com as mesmas ferramentas do autor, por construção da plataforma: aqui o alcance dele é o que o brief diz (somente leitura, o que pode executar).
