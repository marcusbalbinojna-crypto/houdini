# DEFINE: Orquestrador App

> App do Windows, em janela própria, que reúne numa tela todas as sessões de IA de todos os projetos, deixa ler e responder cada uma sem ir ao Orca, e mostra o andamento e o fluxo das tasks, usando o Orca como motor.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR_APP |
| **Data** | 23/11/2026 |
| **Autor** | Claude, em sessão com o Marcus |
| **Status** | ✅ Completo (desenhado). Ver [DESIGN_ORQUESTRADOR_APP.md](./DESIGN_ORQUESTRADOR_APP.md) |
| **Clarity Score** | 14/15 |
| **Origem** | [BRAINSTORM_ORQUESTRADOR_APP.md](./BRAINSTORM_ORQUESTRADOR_APP.md) |
| **Vem de** | [DEFINE_ORQUESTRADOR.md](./DEFINE_ORQUESTRADOR.md), o plugin do Orca |
| **Nível SDD** | 2 (completo): app novo, integração nova com o CLI do Orca, várias sessões |

---

## Problema

O Marcus acompanha sessões de IA em vários projetos. Mesmo com o quadro do plugin, ele precisa trocar de projeto e de tela para ver e responder cada sessão, num espaço pequeno dentro do Orca. Nas palavras dele: "tá meio preso", "pouco espaço", "quero poder acessar as sessões sem precisar trocar de tela".

---

## Usuário

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Único usuário. Conduz Claude Code, Codex e Antigravity pelo Orca, no Windows, em vários projetos ao mesmo tempo | Para ver ou responder uma sessão, precisa ir ao workspace dela no Orca; o quadro do plugin é um por projeto e apertado |

Carga de referência, medida em 23/11/2026: 7 projetos e 18 sessões abertas, parte aberta direto e parte por orquestrador.

---

## Objetivos

| Prioridade | Objetivo |
|---|---|
| **MUST** | **M1. Conversas.** A tela principal mostra a lista de todas as sessões abertas no Orca, de todos os projetos: orquestradores com os workers embaixo, e as sessões abertas direto. No centro, a conversa da sessão escolhida. À direita, a task dela: estratégia, workers, decisões e eventos |
| **MUST** | **M2. Ler e escrever em qualquer sessão.** O Marcus lê a conversa e envia mensagem a qualquer sessão sem ir ao Orca |
| **MUST** | **M3. Pedidos do agente.** Quando uma sessão para num pedido do agente no terminal (permissão, menu de opções, aprovação de plano), o app mostra o pedido e as opções, e o Marcus responde ali |
| **MUST** | **M4. Decisões do orquestrador.** Toda decisão e toda proposta de task aparecem como cartão, na conversa e no painel da task, e são respondidas ali. O orquestrador é avisado sem depender de qual workspace está em foco no Orca |
| **MUST** | **M5. Nova conversa em qualquer projeto.** O Marcus escolhe o projeto e escreve o pedido; o app abre o orquestrador naquele projeto com a skill `orq` |
| **MUST** | **M6. Quadro.** Segunda tela, com as tasks de todos os projetos em colunas por andamento: A confirmar, Esperando você, Em andamento, Parada e Concluída. O projeto e a fase do SDD são etiquetas no cartão |
| **MUST** | **M7. Fluxo.** Mapa em nodes da task escolhida, ao vivo e só de leitura: o orquestrador, os workers e os subagentes de cada um, ligados por setas e marcados pelo estado (os mesmos rótulos da lista de Conversas, com "encerrada" para o processo que terminou). Clicar num node, ou Enter nele, abre a conversa dele. As decisões da task, pendentes e respondidas, ficam numa faixa em cima do mapa e abrem numa gaveta. _Atualizado em 28/11/2026: pedido, perguntas, decisões e entregas deixaram de ser nodes no commit `e2d845d` ("Fluxo mostra só os agentes"); a revisão da aba Fluxo pôs as decisões respondidas na faixa e o teclado nos nodes._ |
| **MUST** | **M8. Anexos.** O Marcus cola uma imagem ou anexa um arquivo na mensagem que envia a uma sessão |
| **MUST** | **M9. Notificação.** Com o app em segundo plano, sai uma notificação do Windows quando: o orquestrador cria uma decisão ou propõe uma task; qualquer sessão para num pedido do agente; uma task é concluída. Clicar na notificação abre o app naquela conversa. Na lista, a sessão sobe para o topo com um aviso |
| **MUST** | **M10. Continuidade.** O registro das tasks em `<projeto>/.claude/orq/`, o script `orq`, a skill `orq`, o filtro de decisão e o cardápio de estratégias continuam os mesmos do plugin. Tasks abertas pelo plugin aparecem no app sem conversão |
| **SHOULD** | **S1.** Sessões de Codex e Antigravity aparecem na lista com estado e conversa, como as do Claude Code |
| **SHOULD** | **S2.** A base de conhecimento `orca-plugin` passa a registrar o que se aprender sobre o CLI do Orca |
| **COULD** | **C1.** O app lembra o tamanho da janela, a tela aberta e a última conversa escolhida |

### Decisões que vêm do plugin e não mudam

- **Filtro de decisão:** sobem sempre ao Marcus mudança de escopo, ação difícil de desfazer e escolha técnica com perda; e também qualquer pergunta sem resposta nos documentos da task, no `CLAUDE.md` ou nas memórias. O resto o orquestrador responde e registra, com a fonte.
- **Task confirmada antes de tudo:** o orquestrador devolve o entendimento, o Marcus confirma, e só então a estratégia é escolhida e os workers começam.
- **Estratégias:** as sete do cookbook mais "direto", escolhidas pelo orquestrador, trocáveis pelo Marcus.

### Notificação: o que não notifica

Sessão que termina o turno e fica esperando a próxima mensagem **não** gera notificação (decisão do Marcus). Ela aparece na lista como parada.

### Destino do plugin do Orca

Decidido pelo Marcus: o plugin fica congelado, sem receber mudanças, enquanto o app é construído. Quando o app cobrir tudo o que o plugin faz, o plugin é removido do Orca e do repositório.

---

## Critérios de sucesso

As metas de tempo foram confirmadas pelo Marcus em 23/11/2026.

- [ ] **SC1.** 100% das sessões que `orca agent list` devolve aparecem na lista do app, com projeto, título e estado, na carga de referência (7 projetos, 18 sessões).
- [ ] **SC2.** Uma mudança de estado de sessão aparece na lista em até 3 s.
- [ ] **SC3.** Na conversa aberta, uma mensagem nova do agente aparece em até 2 s.
- [ ] **SC4.** Uma mensagem enviada pelo Marcus chega à sessão em até 2 s, com outro workspace em foco no Orca.
- [ ] **SC5.** Um pedido do agente no terminal é respondido no app, e a sessão continua, em 100% dos casos testados de permissão e de menu de opções do Claude Code.
- [ ] **SC6.** 100% das decisões e propostas de task aparecem como cartão; a resposta chega ao orquestrador sem depender do foco no Orca.
- [ ] **SC7.** A notificação do Windows sai em até 10 s para os três acontecimentos de M9, e nenhuma sai quando uma sessão apenas termina o turno.
- [ ] **SC8.** O app abre em até 3 s na carga de referência.
- [ ] **SC9.** Uma task aberta pelo plugin aparece no app com o mesmo conteúdo, sem conversão.
- [ ] **SC10.** No quadro, 100% das tasks de todos os projetos estão na coluna do seu andamento.
- [ ] **SC11.** No fluxo de uma task com orquestrador e dois workers, existem nodes para o pedido, o orquestrador, os dois workers e cada decisão, e o estado de um worker muda no node em até 3 s.
- [ ] **SC12.** O app grava apenas em `<projeto>/.claude/orq/`, na pasta de dados do próprio app e em arquivos temporários de anexo.

---

## Testes de aceite

| ID | Cenário | Dado | Quando | Então |
|---|---|---|---|---|
| AT-001 | Lista completa | Orca com sessões abertas em 3 projetos, parte por orquestrador e parte abertas direto | O Marcus abre o app | Todas aparecem; orquestradores com os workers recuados embaixo; cada uma com projeto, título e estado |
| AT-002 | Ler sem trocar de tela | O Orca com um workspace em foco | O Marcus clica numa sessão de outro projeto no app | A conversa aparece no centro, e o Orca continua no mesmo workspace |
| AT-003 | Escrever em outra sessão | O mesmo cenário | O Marcus escreve uma mensagem e envia | Em até 2 s a sessão recebe e começa a trabalhar; o Orca não muda de workspace |
| AT-004 | Conversa ao vivo | Uma conversa aberta no app, com o agente trabalhando | O agente escreve uma mensagem ou usa uma ferramenta | Aparece na conversa em até 2 s |
| AT-005 | Pedido de permissão | Uma sessão parada num pedido de permissão do Claude Code | O Marcus abre a conversa | O app mostra o pedido com o comando e as opções; ao escolher uma, a sessão continua |
| AT-006 | Menu de opções | Uma sessão parada numa pergunta com opções do agente | O Marcus escolhe uma opção no app | A sessão recebe a escolha e continua |
| AT-007 | Decisão do orquestrador | O orquestrador criou uma decisão com duas opções | O Marcus clica numa opção no cartão | A resposta é gravada no arquivo da decisão, o orquestrador é avisado e continua, com outro workspace em foco no Orca |
| AT-008 | Proposta de task | O Marcus iniciou uma conversa nova | O orquestrador devolve o entendimento | Aparece o cartão de confirmação; antes dele, a conversa já aparece na lista como "ainda sem task" |
| AT-009 | Nova conversa em outro projeto | O app aberto na conversa de um projeto | O Marcus cria uma conversa escolhendo outro projeto | O orquestrador abre naquele projeto com a skill `orq`, e a nova conversa aparece na lista, sem o Marcus ir ao Orca |
| AT-010 | Várias tasks ao mesmo tempo | Três conversas de orquestrador em dois projetos | O Marcus alterna entre elas no app | Cada uma mostra a sua conversa e a sua task; nenhuma mistura dados da outra |
| AT-011 | Quadro de todos os projetos | Tasks em andamentos diferentes, em dois projetos | O Marcus abre o Quadro | Cada task está na coluna do seu andamento, com a etiqueta do projeto |
| AT-012 | Fluxo ao vivo | Uma task com orquestrador e dois workers trabalhando | O Marcus abre o Fluxo da task | Há nodes para o orquestrador e os workers, e as decisões pendentes aparecem na faixa "Esperando você"; quando um worker entrega, o node dele muda em até 3 s. _Atualizado em 28/11/2026: sem nodes de pedido e de decisão, como o Fluxo ficou no commit `e2d845d`._ |
| AT-013 | Node leva à conversa | O fluxo de uma task aberto | O Marcus clica no node de um worker | Abre a conversa daquele worker |
| AT-014 | Anexar imagem | Uma conversa aberta | O Marcus cola uma imagem e envia com um texto | A sessão recebe o texto e consegue ler a imagem |
| AT-015 | Notificação de decisão | O app em segundo plano | O orquestrador cria uma decisão | Em até 10 s sai a notificação do Windows; clicar nela abre o app naquela conversa |
| AT-016 | Sem notificação de fim de turno | O app em segundo plano | Uma sessão termina o turno e fica esperando | Não sai notificação; a sessão aparece parada na lista |
| AT-017 | Task do plugin | Uma task criada pelo plugin, como a da feature-exemplo em outro projeto | O Marcus abre o app | A task aparece com estratégia, workers, decisões e eventos |
| AT-018 | Orca fechado | O Orca não está rodando | O Marcus abre o app | O app diz que o Orca não está aberto e continua mostrando as tasks lidas dos projetos; nada trava |
| AT-019 | Sessão fechada no Orca | Uma conversa aberta no app | O Marcus fecha a sessão no Orca | Em até 3 s a lista mostra a sessão como fechada; a conversa continua legível; o campo de mensagem é desativado com o motivo |
| AT-020 | Mensagem com a sessão ocupada | Uma sessão trabalhando | O Marcus envia uma mensagem | O app deixa claro se a mensagem foi entregue e ficou na fila do agente, ou se não foi entregue |
| AT-021 | Sem rastro fora do combinado | Um dia de uso | Ao final | Só existem arquivos novos em `.claude/orq/` dos projetos, na pasta de dados do app e nos temporários de anexo |

---

## Fora do escopo

- Terminal de verdade embutido no app.
- Rodar as sessões sem o Orca.
- Editor de fluxos, para montar o fluxo antes de rodar.
- Custo e cota por sessão.
- Instalador e atualização automática.
- Busca em conversas antigas.
- Uso em mais de uma máquina ou pelo celular.
- Mais de um usuário.
- Evoluir o plugin do Orca.
- Notificação com som.
- Banco de dados ou sincronização pela rede.

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | Windows 11; Orca 1.4.271 ou mais novo, aberto em segundo plano | O app avisa quando o Orca não está rodando |
| Técnica | O app fala com o Orca só pelo CLI | Sem eventos: o app consulta em intervalos, e as metas de tempo limitam esse intervalo |
| Técnica | Registro, script e skill `orq` não mudam de formato | O app reaproveita `registro.mjs`; o plugin e o app podem conviver durante a transição |
| Técnica | Electron com React | Mesma base do Orca |
| Segurança | O app envia texto e teclas a sessões reais | Toda ação de envio parte de um clique ou de uma tecla do Marcus; o app nunca envia sozinho, exceto o aviso fixo de decisão respondida |
| Segurança | O aviso ao orquestrador continua sendo uma linha fixa apontando para um arquivo | A resposta de uma decisão não é digitada no terminal |
| Segurança | A tela do app não acessa o sistema direto | Só o processo de fundo do app chama o CLI e lê arquivos |
| Licença | Código copiado do Orca leva o aviso de copyright da licença MIT | Registrar no repositório o que foi copiado e de onde |
| Processo | Sem pasta irmã por feature; worker que edita código sempre em worktree do Orca | O app mora neste repositório, numa pasta própria |
| Prazo | O Marcus não definiu prazo | Nenhum corte de escopo por data |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repositório** | `orquestrador` (este), em pasta própria para o app | Mesmo repositório do plugin, que fica congelado |
| **Camada** | App Electron: processo de fundo em Node (chama o CLI do Orca, lê e grava o registro, notifica) e telas em React | Não se aplica a divisão de outros projetos |
| **Domínios de KB** | `orca-plugin` e `genai` | Escolhidos pelo Marcus. `prompt-engineering` e `testing` ficaram de fora |
| **Impacto em schema** | Nenhum | O estado continua em arquivos nos projetos; sem banco |
| **Ordem de deploy** | Não se aplica | App local, rodando a partir do repositório |

**Fonte de verdade do CLI do Orca:** `orca --help`, `orca <comando> --help` e `orca skills get orca-cli`, na versão instalada.

---

## Premissas

| ID | Premissa | Se estiver errada | Validada? |
|---|---|---|---|
| A-001 | O CLI lê a conversa de qualquer sessão sem abri-la na tela | Sem base para a abordagem | [x] testado em 23/11/2026, 0,3 s |
| A-002 | O CLI escreve num terminal de um workspace que não está em foco | M2 e M4 voltam a depender do foco | [x] testado em 23/11/2026, num terminal de rascunho |
| A-003 | O mesmo vale para uma sessão de agente: a mensagem enviada pelo CLI vira um pedido na sessão | M2 cai para "só leitura" nas sessões de agente | [x] testado em 23/11/2026: resposta em 4 s, com outro workspace em foco |
| A-004 | Cada sessão de `agent list` pode ser ligada ao seu terminal em `terminal list` | Não dá para escrever na sessão escolhida | [x] parcial: a chave `paneKey` é `tabId:leafId`; 10 de 16 sessões casaram |
| A-005 | Enviar teclas pelo CLI responde um pedido de permissão ou um menu do Claude Code | M3 cai para "mostrar o pedido e abrir o Orca" | [x] testado em 23/11/2026, nos dois casos |
| A-006 | Pela leitura da sessão dá para saber que ela está num pedido do agente e qual é | M3 mostra a tela crua do terminal, sem opções em botões | [x] parcial: estado `waiting` e opções numeradas legíveis na tela |
| A-007 | Consultar o CLI no ritmo exigido pelas metas (a cada 2 ou 3 s) não pesa no Orca nem na máquina | As metas de tempo são afrouxadas, ou o app passa a usar outro canal | [ ] medido por chamada (cerca de 330 ms); falta medir em ciclo contínuo |
| A-008 | `orca agent launch` abre o orquestrador num projeto, e o pedido pode ser digitado em seguida | M5 depende de o Marcus abrir a sessão no Orca | [x] testado em 23/11/2026: o pedido já chega junto com a abertura |
| A-009 | Uma imagem gravada em arquivo e citada pelo caminho na mensagem é lida pela sessão | M8 fica restrito a arquivos de texto | [ ] teste inconclusivo: a sessão respondeu, mas a resposta não foi capturada |
| A-010 | Sessões de Codex e Antigravity podem ser lidas por `agent read` como as do Claude Code | S1 fica restrito ao Claude Code | [ ] |
| A-011 | A etiqueta `[orq:<task>]` continua chegando no título da sessão do worker pela lista do CLI | Workers aparecem soltos na lista | [ ] parcial: provado pela API de plugin |

A-003, A-004 e A-005 eram as mais críticas e foram testadas no design. A-007, A-009 e A-011 são o passo 0 do build.

---

## Clarity Score

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Três limites nomeados pelo Marcus depois de usar o plugin numa task real |
| Usuário | 3 | Um usuário, ambiente e carga de referência medidos |
| Objetivos | 3 | Dez objetivos MUST saídos de respostas diretas do Marcus, com o que notifica e o destino do plugin decididos |
| Sucesso | 3 | Critérios testáveis, com metas de tempo confirmadas |
| Escopo | 2 | Dentro e fora explícitos, mas três objetivos (M3, M5 e M8) dependem de premissas ainda não testadas e têm queda prevista |
| **Total** | **14/15** | |

---

## Perguntas em aberto

Nenhuma bloqueia o design.

- Onde o app guarda as próprias preferências (C1): decisão técnica, fica para o design.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 23/11/2026 | Claude | Versão inicial a partir do BRAINSTORM_ORQUESTRADOR_APP |
| 1.1 | 23/11/2026 | Claude | Status "desenhado"; premissas atualizadas com o teste do design |

---

## Próximo passo

`/workflow:design .claude/sdd/features/DEFINE_ORQUESTRADOR_APP.md`
