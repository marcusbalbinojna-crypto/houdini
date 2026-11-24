# DEFINE: Fila de tasks por sessão

> Cada pedido do Marcus numa conversa vira uma task, sem cartão de confirmação quando o pedido é claro; o orquestrador decide se ela espera na fila ou roda em paralelo e diz por quê; o app mostra, ao lado da conversa, a lista de tasks dela com o estado de cada uma (a confirmar, pendente, em andamento, concluída, cancelada), e o Marcus reordena e cancela ali, como o orquestrador faz quando pedido na conversa. Frente 5 da [etapa 2](./BRAINSTORM_ORQUESTRADOR_ETAPA2.md).

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | FILA_DE_TASKS |
| **Data** | 24/11/2026 |
| **Autor** | Claude (worker da task `proxima-etapa-do-app-seis-frentes`) |
| **Origem** | Brainstorm da etapa 2, seção 3.5 e linha "Fila de tasks" do formulário de 23/11; memória `ideia-fila-de-tasks-por-sessao` (respostas do Marcus de 23/11, não perguntadas de novo); leitura do código em 24/11/2026 (skill `orq`, registro, app) |
| **Vem de** | [SAIR_DO_ORCA](./DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md) (conversas no terminal do app, avisos digitados no orquestrador parado), resumo do agora (`orq.mjs agora`) e `worker mover` |
| **Conversa com** | [TRACKER_DE_USO](./DEFINE_TRACKER_DE_USO.md): o consumo de um orquestrador com várias tasks vai para a task do último evento (Decisão 54); com todo pedido virando task, a "conversa sem task" encolhe |
| **Status** | Aprovado. Q1 a Q3 decididas pelo Marcus em 24/11/2026 (D-020), todas pela recomendação |
| **Clarity Score** | 15/15 |

---

## Problema

1. **Um pedido novo no meio de uma construção não vira nada visível.** O Marcus escreve na conversa do orquestrador enquanto ele trabalha; o pedido entra no turno seguinte e some no meio do texto. O registro não tem onde guardar "pedido aceito, esperando a vez": `validarTask` só conhece `proposta`, `confirmada`, `concluida` e `cancelada` (`plugin/skill/orq/scripts/registro.mjs:140`), e nenhum comando grava `cancelada`.
2. **Cada pedido custa um clique.** A skill manda propor e encerrar o turno até o Marcus confirmar no cartão (`plugin/skill/orq/SKILL.md`, "1. Entender e devolver o entendimento"); `task confirmar` é recusado sem a resposta dele (`orq.mjs:145-153`). Em 23/11 ele reclamou de excesso de cartões e decidiu: pedido dele não precisa de confirmação.
3. **O registro já liga várias tasks a uma conversa, mas a tela não mostra isso como lista.** Hoje a conversa `C-5d5cdd` tem 5 tasks e a `C-2a7fa2` tem 2 (campo `conversa` do `task.json`). O painel à direita mostra uma task por vez, com abas cortadas em 18 caracteres (`app/src/renderer/src/telas/PainelDaTask.tsx`, `PainelDaTask`), sem estado de fila nem ordem.
4. **Não há como mudar a ordem nem desistir de um pedido.** Nem o Marcus (no app) nem o orquestrador (pelo script) têm comando para reordenar ou cancelar.

---

## Usuários

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Pede trabalho ao orquestrador numa conversa e acompanha pelo app | Não vê o que pediu, o que está sendo feito e o que falta naquela conversa; confirma cada pedido num cartão; não consegue passar um pedido na frente nem desistir de outro |
| Orquestrador (skill `orq`) | Recebe os pedidos, cria as tasks e conduz | Trata uma task por conversa; não tem como registrar "esta espera a outra" nem saber, ao terminar uma, qual é a próxima pela ordem que o Marcus quer |

---

## Objetivos

Os rótulos M, S e C são citados pelos testes de aceite e pelo DESIGN.

### MUST

| ID | Objetivo |
|---|---|
| M1 | **Todo pedido vira task.** Cada mensagem do Marcus na conversa que pede algo ao orquestrador (trabalho, pergunta, consulta), inclusive o pedido que abre a conversa, vira uma task ligada à conversa, mesmo pequena. Não vira task: resposta a uma pergunta do orquestrador, ajuste da task em andamento ("também inclui X", "troca o nome"), confirmação ("pode seguir") e conversa sem pedido ("ok", "obrigado"). O ajuste é registrado na task em andamento como `nota` |
| M2 | **Pedido claro do Marcus não gera cartão.** A task nasce aceita, sem decisão `confirmar-task`, e guarda o trecho da mensagem dele que a originou. O cartão de confirmação continua só quando (a) o orquestrador inventa a task (divisão de uma task, problema achado no caminho, sugestão dele) ou (b) o escopo do pedido é ambíguo |
| M3 | **Estados na fila.** Cada task da conversa está em um de cinco estados visíveis: **a confirmar** (proposta com cartão aberto), **pendente** (aceita, esperando a vez), **em andamento**, **concluída**, **cancelada** |
| M4 | **Fila ou paralelo, com motivo.** Ao aceitar uma task (criada pelo pedido do Marcus ou confirmada no cartão), o orquestrador escolhe `fila` (fica pendente atrás das que estão na frente) ou `paralelo` (começa já, ao lado da que está em andamento) e grava o motivo em uma frase. O Marcus vê o modo e o motivo no painel |
| M5 | **A task em andamento não é interrompida por um pedido novo.** Ela segue; o pedido novo entra pendente (fila) ou começa junto (paralelo). Uma task só sai de em andamento por concluir ou por ser cancelada |
| M6 | **Ordem.** As tasks de uma conversa têm ordem. Task nova entra no fim. A pendente que começa é sempre a primeira pendente na ordem atual; começar outra exige um motivo explícito gravado no registro ("o Marcus pediu esta primeiro na conversa") |
| M7 | **O Marcus reordena e cancela no painel.** Uma pendente sobe ou desce uma posição por clique. Cancelar pede uma confirmação curta na própria linha. O painel cancela pendentes e a confirmar; a em andamento se cancela pedindo na conversa (Q3) |
| M8 | **O orquestrador reordena e cancela quando pedido na conversa**, pelo script, com o motivo. Cancelar uma task em andamento é dele: encerra os workers dela antes de gravar o cancelamento |
| M9 | **O orquestrador respeita a ordem atual**, inclusive a que o Marcus mudou no painel enquanto ele trabalhava. Ao concluir uma task, ele consulta a fila no registro antes de começar a próxima; uma pendente cancelada não começa. Ele fica sabendo pelo registro, sem nada digitado a cada clique: a skill manda consultar a fila e o script recusa iniciar fora da ordem (sem motivo) ou cancelada; com a fila parada (S3), o botão "Seguir a fila" do painel digita uma linha fixa (Q2) |
| M10 | **Painel ao lado da conversa.** Na tela de Conversas, com a sessão do orquestrador escolhida, o painel da direita mostra a lista das tasks da conversa na ordem, com estado, modo (fila/paralelo) e motivo; clicar numa linha abre o detalhe que o painel já tem hoje (estratégia, pedido, workers, decisões, consumo, eventos) |
| M11 | **A lista não enche.** Pendentes, em andamento e a confirmar ficam sempre visíveis; concluídas e canceladas ficam recolhidas numa linha com a contagem, que abre ao clicar. Pedidos pequenos (pergunta, consulta, situação respondida no mesmo turno, sem worker e sem mudar arquivo) viram **task rápida**: criada e concluída no mesmo comando, aparecem só dentro da linha recolhida (Q1) |
| M12 | **O Quadro continua com todas as tasks**, de todas as conversas e projetos. A pendente ganha coluna própria ("Na fila"), em vez de cair em "Parada" |
| M13 | **Tasks antigas continuam iguais.** Uma task sem os campos novos é lida sem erro e sem regravar o arquivo: `proposta` aparece como a confirmar, `confirmada` como em andamento, `concluida` e `cancelada` como estão; a ordem é a de criação. Nenhuma task antiga vira pendente sozinha |
| M14 | **Registro único.** O estado da fila, a ordem, o modo, o motivo e os cancelamentos moram no `task.json` e no `eventos.jsonl` de cada task, gravados pelo mesmo `registro.mjs` que o app e o script usam. Cada mudança gera um evento com quem fez (`marcus` ou `orquestrador`) |
| M15 | **Worker só em task que começou.** O app recusa `worker abrir` (e `enviar`, `mover` para ela) numa task pendente, com uma mensagem que diz para iniciá-la antes. Ler, esperar, listar e encerrar continuam valendo |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | **Uma linha ao Marcus.** Ao criar a task, o orquestrador diz em uma linha na conversa o que ficou: "Task X criada; em andamento em paralelo com Y, porque ..." ou "Task X na fila, depois de Y, porque ...". Nada de parágrafo |
| S2 | **Notificação só do que pede atenção.** Task criada pelo pedido do Marcus não notifica (ele acabou de pedir). Proposta com cartão notifica como hoje. A task rápida (Q1) não notifica nem marca a sessão |
| S3 | **Fila parada visível.** Se a conversa tem pendentes, nenhuma em andamento e o orquestrador está parado há mais de 2 minutos, o painel mostra "Fila parada" no topo da lista |
| S4 | **Lista também no `listar` do script.** `orq.mjs listar` e um comando de fila mostram, por conversa, as tasks na ordem com o estado de cada uma, para o orquestrador se situar ao retomar |

### COULD

| ID | Objetivo |
|---|---|
| C1 | O painel avisa quando o trecho citado como origem de uma task criada sem cartão não aparece em nenhuma mensagem do Marcus na transcrição da conversa (sinal de task inventada sem cartão) |
| C2 | Arrastar para reordenar, além dos botões |

---

## Critérios de sucesso

- [ ] **SC1. Zero cartões para pedido claro.** Numa conversa de teste com 3 pedidos claros seguidos, 0 decisões `confirmar-task` são criadas e as 3 tasks existem no registro com `conversa` igual à da conversa.
- [ ] **SC2. Painel em dia.** Uma mudança de estado, ordem ou cancelamento gravada pelo script aparece no painel em até 3 s; uma ação do Marcus no painel aparece gravada no `task.json` e no `eventos.jsonl` em até 1 s.
- [ ] **SC3. Ordem respeitada em 100% dos casos.** O script recusa iniciar uma pendente que não é a primeira, sem motivo explícito; no aceite, a task iniciada depois de uma reordenação no painel é a que o Marcus pôs na frente.
- [ ] **SC4. Lista curta.** Conversa com 30 tasks (25 concluídas ou canceladas, 2 pendentes, 1 em andamento, 2 a confirmar) mostra no painel no máximo 6 linhas de task abertas mais 1 linha recolhida.
- [ ] **SC5. Nada antigo quebra.** As 14 tasks hoje em `.claude/orq/tasks/` deste repositório aparecem no Quadro e no painel com o mesmo estado de antes, e nenhum `task.json` muda de conteúdo só por ser lido (hash igual antes e depois de abrir o app).
- [ ] **SC6. Testes.** `npm run test:registro`, `npm --prefix app run check` passam com os testes novos.

---

## Testes de aceite

Todos podem falhar hoje: não existe criar task sem cartão, estado pendente, ordem, cancelamento nem lista no painel.

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-F01 | Conversa nova aberta no app com um pedido claro ("corrige o título que some na conversa nova") | O orquestrador lê o pedido | Uma task é criada já em andamento, com `conversa` da conversa e o trecho do pedido gravado; nenhuma decisão `confirmar-task`; o painel mostra 1 linha "em andamento" (M1, M2, M3) |
| AT-F02 | **Dois pedidos seguidos.** Conversa com a task A em andamento e o orquestrador trabalhando; o Marcus manda o pedido B e, antes de o orquestrador responder, o pedido C, ambos claros; B mexe nos mesmos arquivos de A e C é independente | O orquestrador processa as duas mensagens | Existem B e C, ligadas à conversa, sem cartão; B está pendente com modo `fila` e motivo; C em andamento com modo `paralelo` e motivo (ou pendente, com motivo, se ele julgar); A continua em andamento, sem evento de interrupção; a ordem no painel é A, B, C; o orquestrador escreveu uma linha por task (M1, M4, M5, M6, S1) |
| AT-F03 | A em andamento; o Marcus escreve "também inclui o rodapé nessa correção" | O orquestrador processa | Nenhuma task nova; A ganha um evento `nota` com o ajuste (M1) |
| AT-F04 | O Marcus escreve um pedido com escopo ambíguo ("melhora a lista") | O orquestrador processa | A task é criada a confirmar, com cartão; ao confirmar, ele escolhe fila ou paralelo e grava o motivo (M2, M4) |
| AT-F05 | O orquestrador, conduzindo A, decide dividir uma parte em outra task | Ele grava a task nova | Ela nasce a confirmar, com cartão; o Marcus confirma; ela entra no fim da fila (M2, M6) |
| AT-F06 | **Cancelar uma pendente.** A em andamento, B e C pendentes | O Marcus clica em cancelar na linha de B e confirma | B fica cancelada, com evento `task-cancelada` de ator `marcus`; some das linhas abertas e entra na contagem recolhida; quando A conclui, o orquestrador inicia C, nunca B; `task iniciar --task B` é recusado (M7, M9, M14) |
| AT-F07 | **Reordenar no painel e o orquestrador respeitar.** A em andamento, B e C pendentes nessa ordem, orquestrador trabalhando em A | O Marcus sobe C (C, B); depois A conclui | O orquestrador inicia C e B continua pendente; o registro tem o evento `fila-movida` de ator `marcus` em C; se ele tentasse iniciar B sem motivo, o script recusaria (M6, M7, M9, SC3) |
| AT-F08 | A em andamento, B e C pendentes | O Marcus pede na conversa "deixa a C antes da B e cancela a B" | O orquestrador move C para a frente e cancela B pelo script; os eventos têm ator `orquestrador` e o motivo cita o pedido; o painel mostra C pendente na frente e B recolhida como cancelada (M8, M14) |
| AT-F09 | A em andamento com um worker aberto | O Marcus pede na conversa para cancelar A | O orquestrador encerra o worker e então cancela A; A aparece cancelada; a próxima pendente começa (M5, M8) |
| AT-F10 | B pendente | O orquestrador tenta `worker abrir --task B` | O app recusa com a mensagem "a task B está pendente na fila; inicie-a antes"; depois de `task iniciar --task B`, abre (M15) |
| AT-F11 | **Tasks antigas.** As 14 tasks atuais deste repositório, sem os campos novos (12 `concluida`, 2 `confirmada`) | Abrir o app, o Quadro e os painéis das conversas `C-5d5cdd` e `C-706d8e` | `C-5d5cdd` mostra 0 linhas abertas e a linha recolhida "5 concluídas ou canceladas", que abre as 5 na ordem de `criadaEm`; `C-706d8e` mostra `proxima-etapa-do-app-seis-frentes` em andamento; no Quadro, as 2 `confirmada` ficam na coluna que o andamento delas indica, nenhuma em "Na fila"; nenhum erro de leitura; nenhum `task.json` regravado (hash igual) (M13, SC5) |
| AT-F12 | Task antiga `confirmada` sem os campos novos | O orquestrador roda `task concluir`, `agora`, `estrategia` nela | Funciona como hoje; ela não passa a pendente (M13) |
| AT-F13 | **Quadro com todas.** Duas conversas, cada uma com uma em andamento, uma pendente, uma concluída e uma cancelada | Abrir o Quadro | As 8 tasks aparecem: as pendentes na coluna "Na fila", as em andamento na coluna que o andamento delas indica (Em andamento, Esperando você ou Parada), as concluídas e canceladas em "Concluída" (M12) |
| AT-F14 | Conversa com 30 tasks na mistura do SC4 | Abrir o painel | No máximo 6 linhas de task abertas e 1 linha "25 concluídas ou canceladas"; clicar na linha mostra as 25; clicar numa task abre o detalhe dela (M10, M11, SC4) |
| AT-F15 | Painel aberto | O orquestrador grava pelo script uma task nova, uma mudança de ordem e um cancelamento | Cada mudança aparece no painel em até 3 s (SC2) |
| AT-F16 | O Marcus tenta subir a primeira pendente, descer a última, ou mover uma task em andamento | Clica | O botão não aparece ou está desligado; nada é gravado (M7) |
| AT-F17 | O orquestrador está parado, com aviso de decisão já entregue; o Marcus reordena duas pendentes | Ação no painel | Nada é digitado no terminal do orquestrador (Q2); a ordem nova está no registro (M9, Q2) |
| AT-F18 | Pedido claro criado sem cartão e depois concluído | Olhar as notificações do Windows e a lista de sessões | Nenhuma notificação de "task para confirmar"; a conclusão notifica como hoje, salvo task rápida (Q1), que não notifica nem marca a sessão (S2) |
| AT-F19 | (a) Script antigo (skill instalada antes desta frente) roda `task confirmar --task X` com o app novo; (b) depois de reinstalar a skill, um orquestrador aberto antes, ainda com o texto antigo da skill, roda `task propor` e `task confirmar --task X` sem `--modo`, numa conversa que já tem outra task em andamento | Confirmação feita | Nos dois casos a task fica em andamento, como hoje; nenhum erro; em (b) o modo fica `paralelo` com o motivo "confirmada sem modo" (M13) |

---

## Fora do escopo

- **Pausar** uma task em andamento (voltar para pendente). O pedido novo entra na fila ou em paralelo; a em andamento só sai por concluir ou cancelar (M5).
- **Mover tasks entre conversas** pelo painel, ou fila que atravessa conversas. A fila é de uma conversa só.
- **Prioridade numérica, prazo ou dependência declarada** entre tasks. A ordem e o motivo em texto bastam.
- **Limite automático de tasks em paralelo.** O orquestrador decide e diz o motivo; o limite de 8 workers por task continua o que é.
- **O quadro do plugin no Orca** (`plugin/src/tarefas.ts`). Ele continua lendo as tasks e mostra a pendente como confirmada; não ganha coluna nova nem ações. A frente 2 tirou o Marcus do Orca.
- **Fluxo** (a tela que desenha orquestrador e workers de uma task) não muda: ele continua por task.
- **Editar pedido ou critérios de uma task já aceita** pelo painel. Ajuste vira `nota` (M1); mudança grande de escopo é cartão.
- **Cancelar automaticamente** o que o orquestrador julgar duplicado. Ele pode sugerir na conversa; quem cancela é um dos dois, por ação explícita.
- **Cancelar pelo painel uma task em andamento** (Q3): pede-se na conversa.
- **Aviso digitado ao orquestrador a cada mudança da fila** e "Seguir a fila" automático (Q2): o botão é clicado pelo Marcus.
- **Tirar do painel as concluídas com mais de 24 h** (Q1): ficam na linha recolhida.

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | O formato do registro é de `registro.mjs` (Node puro, sem dependências), lido pelo app, pelo script e pelo plugin do Orca | Campos novos opcionais; nada de estado novo no enum `estado`, que um leitor antigo recusaria com "estado desconhecido" (`validarTask`) |
| Técnica | O app grava no registro pelas funções de `registro.mjs` (como `definirEstrategia` na troca de estratégia) | Reordenar e cancelar no painel são funções novas do mesmo módulo, não JSON escrito pela tela |
| Técnica | Escrever no terminal do orquestrador só com ele parado e sem pedido na tela (`digitarAviso` em `terminais/sessoesDoApp.ts`) | Qualquer aviso de mudança da fila segue a mesma regra e a mesma fila de avisos (Q2) |
| Técnica | App e orquestrador gravam o mesmo `task.json` por ler-mudar-gravar (`mudarTask`) | Reordenar deve mexer num arquivo só; nada de regravar a ordem de todas as tasks da conversa |
| Processo | Muda `SKILL.md`, `orq.mjs` e `registro.mjs`: o app passa a ver a skill como desatualizada (`main/registro/skill.ts`) e pede "Instalar a skill" antes de abrir conversa nova | A entrega inclui reinstalar a skill; orquestradores já abertos seguem com o texto antigo até a próxima conversa, por isso o script novo aceita as chamadas antigas (AT-F19) |
| Pessoa | O Marcus reclamou de excesso de cartões e de decisões no Fluxo | Nenhum cartão novo, nenhuma notificação nova para pedido dele, nenhum aviso digitado sem necessidade |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | Skill `orq` em `plugin/skill/orq/`, app em `app/` |
| **Camadas** | `plugin/skill/orq/scripts` (registro e comando), `plugin/skill/orq/SKILL.md` (fluxo), `app/src/main/registro` e `app/src/main/canal` (leitura, ações, guarda de worker), `app/src/shared` (andamento, protocolo), `app/src/renderer` (painel e Quadro) | |
| **KB** | Nenhum domínio de KB aplicável; o padrão é o do próprio código (registro em arquivos, eventos em JSONL, retrato do motor) | |
| **Impacto em schema** | Nenhum banco. Campo opcional novo no `task.json` e tipos de evento novos no `eventos.jsonl` | Migração só na leitura (M13) |
| **Ordem de entrega** | Registro e script antes da skill e do app; skill reinstalada no fim | O app usa o `registro.mjs` do repositório; o orquestrador usa o instalado |

---

## Contrato de dados

### Inventário de origem

| Origem | Tipo | Quem grava | Quem lê |
|---|---|---|---|
| `.claude/orq/tasks/<task>/task.json` | JSON, um por task | Script `orq.mjs` (orquestrador) e app (reordenar, cancelar, trocar estratégia) | App, script, plugin do Orca |
| `.claude/orq/tasks/<task>/eventos.jsonl` | Uma linha por evento | Os mesmos | App (painel, Fluxo, uso), script (`listar`) |
| `.claude/orq/conversas/C-*.json` | JSON, um por conversa | App | App, script |

### Contrato entregue

| Campo | Onde | Significado |
|---|---|---|
| Situação na fila | Derivada, nunca gravada | `a-confirmar`, `pendente`, `em-andamento`, `concluida`, `cancelada`; função única em `registro.mjs` |
| Ordem | `task.json` | Número; menor vem antes; task antiga usa a hora de criação |
| Modo e motivo | `task.json` | `fila` ou `paralelo`, com uma frase; nulo enquanto a confirmar |
| Origem | `task.json` | `marcus` (pedido dele, sem cartão, com o trecho citado) ou `orquestrador` (com cartão) |
| Início | `task.json` | Hora em que saiu de pendente; vazio = pendente |
| Cancelamento | `task.json` e evento | Quem, quando e por quê |
| Eventos novos | `eventos.jsonl` | `task-criada`, `task-iniciada`, `task-cancelada`, `fila-movida` |

### Atualidade, completude e linhagem

- O painel reflete o registro em até 3 s (SC2), pelo mesmo ciclo de releitura que já atualiza cartões e decisões.
- Toda mudança de fila tem evento com ator; o histórico de ordem e cancelamento é reconstruível pelo `eventos.jsonl`.

---

## Premissas

| ID | Premissa | Se estiver errada | Validada? |
|---|---|---|---|
| A-F1 | O orquestrador distingue bem "pedido novo" de "ajuste da task em andamento" com a regra de M1 e, na dúvida, usa o cartão | Tasks duplicadas ou ajustes perdidos; o C1 e o cancelamento pelo painel corrigem | [ ] (aceite AT-F02, AT-F03) |
| A-F2 | Mensagens mandadas com o orquestrador trabalhando chegam a ele no turno seguinte, em ordem (o Compositor devolve "na fila") | AT-F02 falha por perda de mensagem, não da fila | [x] comportamento atual do Claude Code e do `Recibo` `na-fila` |
| A-F3 | Ler-mudar-gravar num `task.json` por vez basta: o Marcus mexe em pendentes e o orquestrador grava sobretudo nas em andamento | Uma reordenação perdida em corrida rara; o evento fica e o painel mostra a ordem real | [ ] |
| A-F4 | Leitores antigos (plugin do Orca, script instalado antes) ignoram campos desconhecidos do `task.json` | Erro de leitura em task nova | [x] `validarTask` só confere campos conhecidos |
| A-F5 | Duas tasks em paralelo na mesma conversa integram na mesma branch da conversa sem conflito na maioria dos casos (o orquestrador escolhe paralelo só para trabalho independente) | Conflitos de merge na branch da conversa; o orquestrador resolve como hoje ou escolhe fila | [ ] |

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Quatro lacunas com arquivo e linha |
| Usuários | 3 | Marcus e o orquestrador |
| Objetivos | 3 | Regras fechadas; Q1 (task rápida), Q2 (só pelo registro, com "Seguir a fila") e Q3 (painel não cancela em andamento) decididas em 24/11/2026 (D-020) |
| Sucesso | 3 | Conferível por contagem, hash e tempo |
| Escopo | 3 | Fora do escopo explícito, com Q3 decidida |
| **Total** | **15/15** | |

---

## Decisões do Marcus

Respondidas em 23/11/2026 e não perguntadas de novo: pedido dele vira task sem cartão (cartão só quando o orquestrador inventa a task ou o escopo é ambíguo); o orquestrador decide fila ou paralelo e registra o motivo; todo pedido vira task, mesmo pequeno; painel ao lado da conversa e o Quadro com todas; reordenar e cancelar pelos dois.

Respondidas em 24/11/2026 (D-020), todas pela recomendação:

**Q1. Como a lista não enche, já que todo pedido vira task.**
Decidido pelo Marcus em 24/11/2026 (D-020): **task rápida**. Pedido pequeno (pergunta, consulta, situação respondida no mesmo turno, sem worker e sem mudar arquivo) vira uma task que o orquestrador cria e conclui no mesmo comando. Ela aparece só dentro da linha recolhida do painel e como cartão compacto de uma linha na coluna Concluída do Quadro, sem notificação nem marca na sessão, e o registro dela é o evento com a resposta em uma linha, sem `registro.md`. Concluídas antigas continuam no painel da conversa (a opção de tirá-las depois de 24 h não foi escolhida).

**Q2. Como o orquestrador fica sabendo de uma reordenação ou cancelamento feito no painel.**
Decidido pelo Marcus em 24/11/2026 (D-020): **só pelo registro**. A skill manda consultar a fila antes de começar qualquer pendente, e o script recusa iniciar uma pendente fora da ordem (sem motivo) ou cancelada, então ele nunca segue a ordem velha; nada é digitado no terminal a cada clique. Se a fila ficar parada (S3), o painel mostra o botão "Seguir a fila", que digita uma linha fixa quando ele estiver parado; o botão não dispara sozinho.

**Q3. O painel cancela uma task em andamento?**
Decidido pelo Marcus em 24/11/2026 (D-020): **não**. O painel cancela pendentes e a confirmar (esta responde o cartão com "Cancelada pelo Marcus no painel"); a em andamento se cancela pedindo na conversa, porque o orquestrador precisa encerrar workers, desfazer worktrees e decidir o que fica do trabalho parcial.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 24/11/2026 | Claude (worker) | Versão inicial, a partir do brainstorm 3.5, das respostas de 23/11 e da leitura do código |
| 1.1 | 24/11/2026 | Claude (worker, continuação) | Conferida contra o código e o registro: seções do template completas. AT-F11 corrigido: as 5 tasks de `C-5d5cdd` estão todas concluídas; a `confirmada` em andamento é a de `C-706d8e`. AT-F19 ganha o caso do script novo chamado com os parâmetros antigos (orquestrador aberto antes de reinstalar a skill) |
| 1.2 | 24/11/2026 | Claude (worker do build) | Q1 a Q3 decididas pelo Marcus (D-020), todas pela recomendação: task rápida, só pelo registro com o botão "Seguir a fila", painel cancela pendentes e a confirmar. M7, M9, M11, S2, AT-F17 e AT-F18 sem referência a pergunta aberta; fora do escopo ganha as opções não escolhidas; status aprovado, clareza 15/15 |

## Próximo passo

Build pelo [DESIGN_FILA_DE_TASKS](./DESIGN_FILA_DE_TASKS.md); depois "Instalar a skill" e o aceite manual numa conversa nova.
