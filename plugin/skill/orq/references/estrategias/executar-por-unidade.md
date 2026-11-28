# Executar por unidade

> A feature já foi planejada grande no SDD: o BRAINSTORM quebrou em unidades verticais e o DESIGN agrupou o File Manifest por unidade e onda. Você abre um worker por unidade, confere e integra cada uma antes de liberar as que dependem dela (origem: `CMA_plan_big_execute_small`, adaptado pelos builds orquestrados de outubro, `EMAIL_TRIAGEM_JEV` e `NFE_SEFAZ_ENTRADAS_SAIDAS`).

O formato da quebra e as regras estão no contrato da seção "Quebra em unidades" (aprovado pelo Marcus). Esta estratégia é o lado que lê esse contrato; ela não muda a quebra por conta própria.

## Quando usar

- Task com `--sdd` cujo BRAINSTORM tem a seção "Quebra em unidades" (tabela com `U1`, `U2`... e "Premissas a conferir") e cujo DESIGN aprovado tem as colunas Unidade, Onda e Contrato no File Manifest.
- O trabalho é escrever código, e cada unidade entrega algo que o Marcus confere sozinho com dado real.

## Quando não usar (e qual estratégia usar no lugar)

- A feature ainda não tem DESIGN aprovado, ou o manifesto não tem as colunas Unidade e Onda: o build não começa. Conduza a fase que falta (brainstorm, define, design) com um worker e volte quando o DESIGN existir. Se a quebra não existe e a feature é pequena, use `pedido-a-entrega`.
- A quebra tem uma unidade só (uma slice é uma unidade): use `pedido-a-entrega` ou `direto`.
- O trabalho é ler e levantar fatos em paralelo, sem escrever código de entrega: use `planejar-grande`.
- Há teste falhando a resolver dentro de uma unidade já integrada: use `corrigir-ate-passar` para aquela correção e volte.

## Papéis

| Papel | Quem faz | Recebe | Devolve |
|---|---|---|---|
| Condutor | Orquestrador | BRAINSTORM com a quebra, DESIGN com o manifesto, DEFINE | Briefs por unidade, conferência de cada entrega, integração na branch da task, decisões ao Marcus |
| Leitor de premissa | Worker somente leitura, que não escreveu a quebra | As premissas da tabela "Premissas a conferir" | Cada premissa conferida no código e no banco de verdade, com "Conferida em" (arquivo e linha ou consulta) e "Resultado" |
| Escritor de unidade | Worker em worktree própria, um por unidade | Brief da unidade (`references/contrato-worker.md`) | Commits na branch da worktree; termina com `STATUS:` e `SUMMARY:` |
| Revisor | Worker novo, somente leitura | O diff (da unidade de risco ou da branch inteira), o DEFINE e o contrato | Achados com arquivo, linha e cenário de falha; `VERDICT:` e `NOT CHECKED:` |

## Passo a passo

1. **Leia a quebra e o manifesto.** No BRAINSTORM, a tabela "Quebra em unidades", o "Formato de cada unidade" e as "Premissas a conferir". No DESIGN, o File Manifest com Unidade, Onda e Contrato. Confira que toda unidade da quebra tem linhas no manifesto e que nenhuma linha do manifesto está sem unidade. Se não bate, não abra worker: suba uma decisão com o que falta (a quebra é do Marcus).
2. **Confira que as premissas foram conferidas.** Pela regra 5 do contrato, o leitor de premissa é obrigatório quando alguma unidade tem "Paralela com" preenchido ou Risco diferente de "nenhum". Se a tabela de premissas tem "Conferida em" ou "Resultado" vazio, abra primeiro um leitor de premissa (somente leitura, sem worktree) e não abra escritor nenhum antes de ele entregar. No brief do leitor, exija: schema e papéis lidos do banco real (catálogo, constraints, colunas geradas, grants e permissões), não de migration nem de documento; contrato compartilhado entre unidades paralelas (tipo, JSON, enum, rota), não só arquivo em comum; e, quando a unidade depende de dado externo ou volume real, uma amostra real, não a do spike. Premissa falsa muda a quebra: suba a decisão com o que mudou e espere o Marcus aprovar a quebra nova antes de seguir.
3. **Escreva um brief por unidade**, no formato de `references/contrato-worker.md`. O item "onde se encaixa" cita a linha da quebra (`U2` do `BRAINSTORM_X.md`), o contrato da unidade (o que ela entrega e o que consome das outras) e as linhas do manifesto que são dela. A definição de pronto inclui o "como se confere" da unidade, com dado real. Os caminhos que o worker possui são os arquivos do manifesto daquela unidade; o resto fica intocado. Não acrescente mecanismo, valor nem assinatura que o DESIGN não fixou: o worker decide o "como" dentro do contrato. Se a unidade usa um contrato de outra já integrada, aponte o arquivo integrado (o tipo, a rota, a tabela), não o documento. Unidade com formato "define + design + build" que ainda não tem o seu DEFINE e DESIGN não está pronta para build: conduza essas fases antes.
4. **Abra as unidades sem dependência pendente.** Uma unidade abre quando todas as de que ela depende foram conferidas e integradas; a Onda do manifesto é orientação de ordem, não regra. A unidade que integra várias outras roda por último, sozinha. Conte no máximo **3 workers escrevendo código ao mesmo tempo**, somando os que estão corrigindo uma entrega devolvida: é teto por momento, não por onda. Cada escritor vai com `orq.mjs worker abrir --task <task> --papel "<o que a unidade faz> (U<n>)" --brief <arquivo> --worktree u<n> --modelo <id> --effort <nível> --motivo-modelo "<por que este modelo; por que este effort>"`, um atrás do outro, antes de esperar qualquer um; depois encerre o turno. Fora do app, abra pela skill de orquestração do Orca, cada um em worktree própria. Nunca rode uma unidade na worktree de outra. Se a unidade sugere o Codex, confira antes que a tarefa cabe num executor sem conversa (sem stdin) e que ele tem shell. O "Worker e modelo sugerido" da quebra é o ponto de partida do `--modelo` de cada escritor (critério em `references/contrato-worker.md`, "Modelo e effort do worker"); se escolher outro, o motivo diz por quê. Em conversa com modo de gasto, vale o perfil do modo para o tipo de trabalho da unidade, e a sugestão da quebra só diz qual é o tipo.
5. **Confira cada entrega antes de integrar.** Leia o relato e as ressalvas; depois, na worktree da unidade: o diff (primeiro os testes, para ver se algum foi enfraquecido), o typecheck, o "como se confere" da unidade e o contrato contra o que já está integrado (o tipo, o formato e o nome que as outras unidades usam). Procure dado de cliente real em fixture e histórico (CNPJ, CPF, e-mail). Falhou: devolva ao mesmo worker com `worker enviar` e a saída literal, sem rodada de revisão em cima. Travou por infraestrutura (sem commit, esperando entrada, processo morto): encerre e abra um worker novo com o mesmo brief. Registre `worker-entrega` com `--workerApp <W>` e o status.
6. **Integre e libere.** Com a entrega conferida, integre a branch da unidade na branch da task (merge local na branch da feature, nunca na main), rode o typecheck e os testes integrados e só então encerre o worker com `worker encerrar --id <W> --remover-worktree`. A worktree some; a branch da unidade fica até a task fechar. Então abra as unidades que acabaram de ficar sem dependência pendente, respeitando o teto do passo 4. Atualize o `registro.md` (unidade, worker, commit integrado, checagens) e o resumo do agora.
7. **Revisões, conforme o contrato.**
   - Unidade de risco (concorrência, integridade fiscal, dado de cliente, papel e permissão): um revisor novo sobre o diff dela, uma vez, antes de integrar. Corrigido o que ele achou, você confere a correção; não há re-revisão em loop.
   - Unidade sem risco: nenhuma revisão própria; a conferência do passo 5 basta.
   - Com todas integradas: um revisor novo sobre a branch inteira, cruzando com os critérios do DEFINE e com o contrato entre unidades (um revisor por repositório quando a feature cruza repositórios). As correções saem em worker, e depois delas uma segunda revisão olha só o diff da correção e marca cada achado anterior como resolvido ou não. Achado novo nessa segunda revisão é decisão sua com o Marcus, não um terceiro ciclo automático.
8. **Teste com dado real e banco desfeito.** Antes de dar por pronto, cada "como se confere" da quebra roda com dado real (app aberto, amostra de produção, volume real). Se há banco, a prova de integração roda numa transação única com ROLLBACK, `lock_timeout` e conferência de "0 persistido" no fim. Tocar o banco é ação difícil de desfazer: suba a decisão com o roteiro da prova e espere o ok do Marcus; a prova é sua ou de um worker autorizado nessa resposta, nunca de um escritor de unidade.
9. **Decisões.** Toda decisão que muda o que o Marcus vê, ou que sai do DEFINE, sobe como decisão, mesmo no meio de uma unidade; não vira decisão registrada por você. O resto segue o filtro de decisão.
10. **Feche.** Registre no `registro.md` uma linha por unidade (o que entregou, quem fez, commit, como foi conferida), as revisões e a prova. Push, PR e merge na main sobem como decisão, como em toda task.

## Critério de parada

Toda unidade da quebra está integrada na branch da task com o "como se confere" demonstrado com dado real; a revisão final e a revisão da correção final estão fechadas; a prova de banco (se houver) passou e foi desfeita. Não abra rodada nova só para aumentar certeza sem achado novo.

## Armadilhas

Os dois builds orquestrados de outubro (método v3.2, revertido em 08/10) mostram onde isto quebra.

- **Unidade por camada.** No `NFE_SEFAZ`, 16 tarefas em 3 repositórios eram camadas (schema, funções, Edge, worker, tela), nenhuma testável sozinha; o primeiro teste com dado real veio depois de tudo pronto e recusou 134 de 157 saídas. A refeitura do mesmo dia, por partes com teste real entre elas, deu certo. Se a quebra veio por camada, não execute: suba ao Marcus.
- **Um comportamento partido entre unidades.** No `EMAIL_TRIAGEM_JEV`, a NFS-e com tomador foi partida em três tarefas de camadas diferentes; cada revisão aprovou a sua parte e só a revisão da branch inteira pegou o defeito crítico. Confira o contrato com o já integrado a cada entrega, e não pule a revisão final.
- **Premissa de banco e de papel tirada de documento.** Cerca de 6 das 13 rodadas de correção do `EMAIL_TRIAGEM_JEV` vieram de coluna gerada, CHECK, constraint e papéis lidos de migration ou do DESIGN, em tarefas que rodaram em série. O leitor de premissa confere no banco de verdade, e Risco "tabela existente" ou "permissão" também o torna obrigatório.
- **Plano com mecanismo e valor.** O PLAN revertido fixou valores e assinaturas que viraram defeito (`ai_usage` com app e status inválidos; o advisory lock trocado por reserva atômica). O brief diz o que entregar e o contrato, não o como.
- **Contrato que só existe em documento.** No `EMAIL_TRIAGEM_JEV`, o front foi tipado pelo DESIGN enquanto o back seguia o próprio código, em paralelo, e precisou de ajuste. O consumidor espera o produtor estar integrado e aponta para o arquivo integrado.
- **Revisão por tarefa com re-revisão em loop.** Foram 25 revisões para 10 tarefas no `EMAIL_TRIAGEM_JEV` e cerca de 70 execuções de agente com 28 rodadas no `NFE_SEFAZ`; lá, cada re-revisão do T6 achou um importante novo. Aqui: revisão só por unidade de risco, uma vez, e a final.
- **Mas não cortar toda revisão de unidade.** As revisões por tarefa do `NFE_SEFAZ` pegaram 5 críticos reais (lock inseguro com o pool, montador que descartava grupos de imposto, arquivo de cliente movido errado), todos em concorrência, integridade fiscal ou dado de cliente. Por isso a unidade de risco tem revisor.
- **Teto por onda em vez de por momento.** O `NFE_SEFAZ` respeitou 3 por onda e mesmo assim teve 4 escritores ao mesmo tempo, com ondas sobrepostas e correções em paralelo. Conte quem está escrevendo agora, correções incluídas.
- **Adiantar dependente.** A tarefa integradora do `NFE_SEFAZ` (consumia cinco outras) foi despachada antes com "portas injetadas para não bloquear" e só fechou o typecheck depois de integrar as que faltavam; um requisito novo chegou com ela em voo. Unidade só abre com as dependências integradas; a integradora roda por último, sozinha.
- **Worker parado sem ninguém ver.** O Codex do `EMAIL_TRIAGEM_JEV` ficou esperando stdin, sem commit, num trecho de cerca de 1h45 no caminho crítico. Um executor sem shell (llm-specialist) também custou um redespacho. Entrega sem commit é trava: worker novo com o mesmo brief.
- **Worktree reaproveitada e branch suja.** No `NFE_SEFAZ`, a worktree de uma tarefa virou a de integração e outra tarefa rodou na worktree `-t7`; uma branch ficou com CPF de terceiro no histórico e exigiu squash. No `EMAIL_TRIAGEM_JEV`, uma branch de worktree rastreava `origin/main`. Uma worktree por unidade, removida depois de integrar; varredura de dado real antes de integrar.
- **Decisão sobre o que o Marcus vê tomada sozinha.** Foram 23 decisões registradas pelo orquestrador no `EMAIL_TRIAGEM_JEV` (uma desfeita no dia seguinte) e 48 no `NFE_SEFAZ`: o Marcus aprovou um plano e recebeu outro. Comportamento visível sobe como decisão.
- **Premissa validada em amostra pequena.** O montador do `NFE_SEFAZ` foi testado em 7 notas; 42% das saídas reais tinham um grupo que as fixtures não tinham. O "como se confere" usa volume e dado reais.

## O que não se aplica aqui

- O cookbook roda tudo num processo, com o orquestrador vendo o contexto dos executores; aqui cada unidade é um worker do app em worktree própria, e você sabe dele só o que ele relata e o que o git mostra.
- Medição de custo por thread: o app mede o custo e os tokens da task e grava ao concluí-la (`task concluir`), mas por task, não por thread; não prometa economia por conta disso. O modelo por unidade existe: é o `--modelo` do passo 4.
- O `budget` contra fan-out sem fim: o limite é o teto de 3 escritores ao mesmo tempo e os 8 workers por task do app.
- A fase `/plan`, o LEDGER, o TASK_BRIEF e o TASK_REVIEW da v3.2: foram revertidos. A quebra mora no BRAINSTORM, as ondas no manifesto do DESIGN, e o registro é o `registro.md` da task.
