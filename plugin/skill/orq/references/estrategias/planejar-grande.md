# Planejar grande, executar pequeno

> Você só planeja e sintetiza; workers fazem a leitura pesada em paralelo e devolvem achados já destilados (origem: `CMA_plan_big_execute_small`).

## Quando usar

- A task exige ler muito material (muitos arquivos, logs, documentos, módulos) ou tem muitas unidades de trabalho independentes e de mesmo formato.
- É uma tarefa de cobertura: cada item precisa ser verificado numa fonte, e ninguém pode responder de memória.
- Cada unidade cabe num brief curto e se resolve sem depender das outras.

## Quando não usar (e qual estratégia usar no lugar)

- Pouco material para ler: o notebook avisa que não há o que ganhar. Use `direto` (você mesmo executa, se a task for simples) ou `conselheiro`.
- A unidade exige julgamento forte sobre o próprio material (análise sutil, não levantamento de fatos): um leitor barato pode resumir justamente o que importava. Use `time-especialistas`, ou um worker só que lê o material inteiro.
- Código desconhecido que precisa ser mapeado antes: use `explorar-antes`.
- Unidades que dependem umas das outras: use `pedido-a-entrega`.
- O trabalho é escrever o código de uma feature SDD já quebrada em unidades (BRAINSTORM com "Quebra em unidades", DESIGN com Unidade e Onda no manifesto): use `executar-por-unidade`.

## Papéis

| Papel | Quem faz | Recebe | Devolve |
|---|---|---|---|
| Planejador e sintetizador | Orquestrador | Task confirmada | Divisão em briefs e síntese final (se a síntese é o próprio entregável, quem escreve é um worker, com os achados no brief; o orquestrador decide a estrutura e confere) |
| Leitor | Um worker só, que abre um subagente por sub-pergunta (`references/contrato-worker.md`, "Levantar fatos com subagentes") | Brief com as sub-perguntas focadas, quantos subagentes, o tipo e o formato de cada devolução | Por sub-pergunta: achado específico, evidência (arquivo e linha, trecho, URL) e o que ficou incerto, com os conflitos e as lacunas; termina com `STATUS:` e `SUMMARY:` |
| Executor de unidade mecânica | Worker (um por unidade, em worktree própria quando edita) | Brief da unidade | A unidade feita e checada; termina com `STATUS:` e `SUMMARY:` |

## Passo a passo

1. Antes de dividir, verifique a premissa da divisão. No notebook, a lista de itens vinha da memória do modelo e um item estava errado, embora os fatos tivessem sido auditados. Se a lista de unidades vem do seu palpite, gaste uma delegação para um worker confirmá-la.
2. Divida a task em sub-perguntas focadas e independentes. Não quebre além do necessário: cada worker tem custo fixo de partida, e briefs estreitos demais pioraram o resultado no notebook.
3. Escreva um brief por sub-pergunta: onde a unidade se encaixa, objetivo e definição de pronto como checagens que passam ou falham, caminhos que o worker possui (aqui, normalmente só leitura), o que não pode tocar, decisões anteriores que ele não descobre sozinho e os comandos de checagem. Exija evidência (fonte, trecho) e que ele diga o que não achou.
4. **Leitura:** abra um worker só para todas as sub-perguntas de leitura, com `orq.mjs worker abrir --task <id> --papel "leitura: <tema>" --brief <arquivo> --modelo <id> --effort <nível> --motivo-modelo "..."`. Ele reparte a leitura em subagentes em paralelo e devolve os achados juntos (`references/contrato-worker.md`, "Levantar fatos com subagentes"). Se a leitura tem fontes que precisam de alcance separado, use `time-especialistas`. **Unidades mecânicas que editam arquivos:** abra os workers independentes em paralelo, um `worker abrir` atrás do outro. Em todos os casos, o app grava o `worker-iniciado` de cada um sozinho. Fora do app (sem `ORQ_APP_CANAL`), inicie cada um pela skill de orquestração do Orca e registre a partida: `node ~/.claude/skills/orq/scripts/orq.mjs evento --task <id> --tipo worker-iniciado --resumo "<sub-pergunta>"`. Leitores costumam ir em `claude-sonnet-5-5` ou `claude-haiku-5-5`; quem escreve a síntese de entrega, em `claude-opus-5-5` (critério em `references/contrato-worker.md`). Em conversa com modo de gasto, vale o perfil do modo: leitor é "levantar fatos", e a síntese é "julgamento".
5. Não conclua nada até todos os workers reportarem. Ao receber cada relatório, registre com `--tipo worker-entrega` e decida: respondeu a sub-pergunta ou precisa de acompanhamento (mande uma pergunta de volta ao mesmo worker).
6. Se um worker falhou por erro de infraestrutura (travou, estourou tempo) em vez de entregar achados, reatribua a mesma sub-pergunta a um worker novo.
7. Pergunta de worker: aplique o filtro de decisão. Se a resposta está nos documentos da task, no CLAUDE.md ou nas memórias, responda e registre com `--tipo pergunta-respondida` (pergunta, resposta, fonte). Se cai no filtro ou não há fonte, crie a decisão com `orq.mjs decisao` e encerre o turno. Nunca aprove pedido de permissão de worker.
8. Sintetize os achados numa única resposta à task original, sem reabrir o material bruto. Aponte lacunas e conflitos entre workers. Se a síntese é o próprio entregável da task (código ou documento de entrega), quem escreve é um worker, com os achados no brief. O orquestrador decide a estrutura e confere; não refaça o trabalho de um leitor.
9. Registre a síntese com `--tipo nota` e entregue ao Marcus.

## Critério de parada

Pare quando todas as sub-perguntas tiverem achado com evidência, ou lacuna declarada, e a síntese responder a task. Não inicie nova rodada só para aumentar certeza sem fonte nova.

## Armadilhas

- **Cada lado só sabe o que lhe contaram.** No notebook, o orquestrador não vê o prompt dos workers e só sabe deles o que o próprio prompt diz. Aqui o worker não vê a sua conversa com o Marcus: escreva no brief tudo de que ele precisa.
- **Granularidade tem um ótimo.** Mais briefs, mais estreitos, aumentaram o custo de partida no notebook. Agrupe sub-perguntas parecidas.
- **O padrão de verificação vale só para o que você pôs nele.** A auditoria cobriu os fatos, não a decomposição. Verifique a lista de unidades.
- **Delegar nada.** Se você respondeu de cabeça, sem nenhum worker, a estratégia não foi aplicada; o notebook manda desconfiar de execução sem nenhuma delegação.
- **Relato que apaga o que importava.** Peça trecho e fonte, não só resumo.

## O que não se aplica aqui

- Medição de custo por thread e comparação de contas: o app mede o custo e os tokens da task e grava ao concluí-la (`task concluir`), mas por task, não por thread, e não compara contas; não prometa economia por conta disso. Os dois modelos (forte para planejar e sintetizar, barato para ler) existem: é o `--modelo` de cada worker.
- O bloco `multiagent`, `create_agent`, `send_to_agent`, `send_to_parent` e o desligamento de agentes inline e workflows: quem abre worker é você, com `orq.mjs worker abrir` (fora do app, pela skill de orquestração do Orca).
- O `budget` com teto de gasto contra fan-out sem fim: não existe teto. O limite é o seu critério de quantos workers a task pede.
- O grupo de controle com um agente solo para comparar contas.
