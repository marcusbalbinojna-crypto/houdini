# BRAINSTORM: Orquestrador App (janela própria, Orca como motor)

> Fase 0. Explorar a ideia e fechar a abordagem antes de capturar requisitos.

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR_APP |
| **Data** | 23/11/2026 |
| **Autor** | Claude, em sessão com o Marcus |
| **Status** | Pronto para o Define. Abordagem, escopo e desenho validados pelo Marcus em 23/11/2026 |
| **Vem de** | [ORQUESTRADOR](./BRAINSTORM_ORQUESTRADOR.md), o plugin do Orca, construído e usado no mesmo dia |

---

## 1. Ideia inicial

**Por que esta feature existe.** O plugin do Orca foi construído, testado e usado numa task real (CAT-03, no axion-hub). Funcionou, mas o uso mostrou três limites que vêm do formato de plugin, não do código:

- "Ainda tô sentindo que tá meio preso. Aqui ele precisa abrir por projeto e ficar mudando de tela."
- "Pouco espaço."
- "Quero poder acessar as sessões sem precisar trocar de tela."

**Pedido do Marcus (resumo fiel):** ir de alternativa C, um app próprio, "copiando algumas coisas do Orca, como é open source". Perguntado sobre o melhor caminho, aceitou a recomendação: app próprio com o Orca como motor, sem rodar as sessões por conta própria.

**Por que o plugin não resolve:**

| Limite | Causa |
|---|---|
| Um quadro por projeto | A aba é o editor de um arquivo dentro do workspace de um projeto |
| Pouco espaço | A aba divide a área do Orca com os terminais |
| Falar com a sessão exige ir ao workspace dela | Um plugin não embute terminal nem conversa, e só digita no workspace em foco |

**Contexto observado:**

| Aspecto | Observação | Implicação |
|---|---|---|
| O que já existe | Registro em `.claude/orq/`, script `orq`, skill `orq` com sete estratégias, lógica do quadro e 37 testes | Reaproveita-se quase tudo; muda a casca |
| Orca | MIT (Lovecast Inc.), Electron + React + `node-pty` + `xterm.js`, cerca de 138 MB de TypeScript | Copiar é permitido mantendo o aviso de copyright; copiar pouco e com alvo |
| CLI do Orca | `agent list`, `agent read`, `agent launch`, `terminal list/read/send/create/close`, `repo list`, `worktree list` | É a porta de entrada do app; documentada e usada pelos próprios agentes |
| Uso do Marcus | 7 projetos, cerca de 18 sessões abertas, parte aberta direto e parte por orquestrador | A lista precisa mostrar as duas coisas |

---

## 2. Perguntas e respostas

| # | Pergunta | Resposta do Marcus | Impacto |
|---|---|---|---|
| 1 | O que é a tela principal? | **Conversas:** lista de orquestradores à esquerda, conversa no centro, task à direita | O app parece um app de mensagens; o quadro deixa de ser a entrada |
| 2 | Quais sessões aparecem, e onde se escreve? | **Todas, lendo e escrevendo:** orquestradores com workers embaixo e também as sessões avulsas | O app passa a ser o lugar de trabalho com qualquer sessão, não só as do orquestrador |
| 3 | (acrescentado) | "Quero tomar as decisões do CLI ali na aba de conversas também" | Pedidos do agente no terminal (permissão, menu de opções, aprovação de plano) são respondidos no app |
| 4 | Como ser avisado com o app em segundo plano? | **Notificação do Windows + marca na lista** | Notificação clicável que abre a conversa; a sessão sobe para o topo |
| 5 | Referência visual? | **A conversa do Agent Orchestrator** e **o app do Claude** | Lista de conversas limpa à esquerda; bloco de workers dentro da conversa |
| 6 | (acrescentado) | "Quero ver também visualmente uma tela de fluxo estilo n8n com nodes" | Tela de fluxo |
| 7 | O que a tela de fluxo mostra? | **O que está acontecendo na task:** mapa ao vivo, só leitura | Nodes para pedido, orquestrador, workers, decisões e entregas. O editor de fluxos fica fora |
| 8 | Como construir? | **App Electron com React** | Mesma base do Orca; biblioteca pronta para nodes |
| 9 | O corte de escopo está certo? | Entram também **o quadro por andamento** e **anexar imagem ou arquivo** | Duas telas a mais na primeira versão |

**Em aberto para o `/define`:**
1. O que acontece com o plugin do Orca: fica congelado, vira só um sensor de eventos, ou é removido quando o app cobrir tudo.
2. Onde o app guarda as próprias preferências (tamanho da janela, última conversa aberta).
3. Se a regra do filtro de decisão e o cardápio de estratégias mudam em algo. Até aqui, não.

---

## 3. Amostras e referências

| Tipo | Onde | Notas |
|---|---|---|
| Mural de referências | https://claude.ai/artifact/StHjoRx7AtLSj4bdangsu5 (privado) | A captura "Agent Orchestrator: bloco Started 3 workers" é a referência da conversa |
| Formato da conversa lida pelo CLI | `orca agent read <id> --json` | Entradas com papel, texto e ferramentas usadas; lido de uma sessão real do axion-hub em 0,3 s |
| Lista de sessões | `orca agent list --json` | Por sessão: id, tipo, agente, estado, workspace, projeto, título, última fala e data |
| Lista de terminais | `orca terminal list --json` | Por terminal: handle, workspace, título, se aceita escrita, prévia da tela |
| Task real | `axion-hub/.claude/orq/tasks/cat-03-etapa-c-revisao-comecando-pelo-fechamento/` | Caso de teste: uma conversa, uma task, dois workers |
| Código reaproveitado | `plugin/skill/orq/`, `plugin/src/tarefas.ts`, `plugin/src/decisoes.ts`, `plugin/editor/` | Registro, script, skill, cálculo de andamento, vínculo worker ↔ task, cartões |

---

## 4. Abordagens exploradas

### Nível 1: quem roda as sessões

**A. App próprio, Orca como motor ⭐ Escolhida.** O Orca fica aberto em segundo plano e continua rodando as sessões; o app lê e escreve nelas pelo CLI.

- A favor: resolve os três limites; a parte difícil (abrir cada agente, detectar estado, worktrees, terminal no Windows) continua com quem lança versão quase todo dia; não quebra o que o Marcus faz hoje no Orca.
- Contra: o Orca precisa ficar aberto; a sessão aparece como conversa em mensagens, não como terminal de verdade.

**B. App próprio com motor próprio.** Copiar do Orca terminal, início de agentes, detecção de estado e worktrees.

- Por que não agora: passa a ser manter um "Orca nosso"; cada atualização dos CLIs dos agentes vira manutenção. Volta à mesa só se a conversa em mensagens não bastar, e mesmo assim copiando apenas a peça do terminal.

### Nível 2: a casca do app

**Electron com React ⭐ Escolhida.** Programa do Windows com janela, ícone e notificações; mesma base do Orca; o React tem biblioteca pronta para a tela de nodes.

**App local no navegador.** Mais rápido de fazer, mas exige iniciar um serviço, depende do navegador para notificar e não tem ícone próprio.

**Tauri.** Mais leve, mas com Rust por baixo e base diferente da do Orca.

---

## 5. O que os testes provaram (23/11/2026, Orca 1.4.271)

| Teste | Resultado |
|---|---|
| Ler a conversa de uma sessão de outro projeto sem abri-la na tela | Passou: `orca agent read` em 0,3 s, com mensagens e ferramentas |
| Listar todas as sessões abertas com estado | Passou: 18 sessões, estados `working` e `done` |
| Escrever num terminal de um workspace que não está em foco | Passou: terminal de rascunho criado, comando enviado, saída lida, terminal fechado |
| Licença do Orca | MIT |

**Do plugin, continuam valendo:** a etiqueta `[orq:<task>]` chega no título da tarefa do worker; `agent.launch` não entrega o pedido inicial (é preciso digitar depois); `agent.resume` já abriu um segundo terminal para uma sessão aberta.

**Não testado:**
- Enviar teclas (número, setas, Enter, Esc) para uma sessão parada num menu do agente.
- Reconhecer pela leitura que uma sessão está num pedido de permissão e qual é o pedido.
- Ligar cada sessão da lista ao seu terminal (a lista de sessões e a de terminais usam identificadores diferentes).
- Anexar imagem: gravar o arquivo e citar o caminho na mensagem.
- Custo de consultar o CLI com frequência para manter a tela ao vivo.
- Abrir conversa nova pelo CLI (`orca agent launch`) e digitar o pedido em seguida.

---

## 6. Decisões tomadas

| # | Decisão | Motivo | Alternativa descartada |
|---|---|---|---|
| 1 | App próprio, Orca como motor | Resolve os limites sem assumir a manutenção do motor | Motor próprio copiando o Orca |
| 2 | Electron com React | Programa de verdade, mesma base do Orca, biblioteca de nodes | App no navegador; Tauri |
| 3 | Tela principal = Conversas | Escolha do Marcus: ver todos, clicar e conversar | Quadro como entrada |
| 4 | Todas as sessões na lista, com leitura e escrita | Escolha do Marcus: reduzir a troca de tela | Só sessões de orquestrador |
| 5 | Pedidos do agente no terminal são respondidos no app | Pedido do Marcus | Ir ao Orca para cada permissão |
| 6 | Tela de fluxo é um mapa ao vivo, só leitura | Escolha do Marcus | Editor de fluxos |
| 7 | Registro, script e skill `orq` continuam os mesmos | Já testados; o estado no projeto não muda | Formato novo |
| 8 | O app fala com o Orca só pelo CLI | É a superfície documentada; não depende da API de plugin nem do foco | Plugin como ponte; protocolo interno do Orca |
| 9 | Copiar do Orca só quando houver necessidade concreta | A base é grande; a primeira versão não precisa de código dele | Começar copiando a janela e o terminal |

---

## 7. Escopo da primeira versão

**Entra:**
1. **Conversas.** Lista de todas as sessões de todos os projetos (orquestradores com os workers embaixo, e as avulsas), conversa da sessão escolhida no centro, task à direita (estratégia, workers, decisões, eventos).
2. **Ler e escrever em qualquer sessão** sem sair do app.
3. **Responder no app os pedidos do agente** (permissão, menu de opções, aprovação de plano).
4. **Decisões do orquestrador** como cartões, na conversa e no painel da task.
5. **Nova conversa em qualquer projeto**, com escolha do projeto.
6. **Quadro por andamento** com as tasks de todos os projetos, como segunda tela.
7. **Fluxo:** nodes ao vivo da task escolhida, só leitura; clicar num node abre a conversa ou a decisão.
8. **Anexar imagem ou arquivo** na mensagem.
9. **Notificação do Windows** quando uma sessão passa a esperar pelo Marcus, e marca na lista.

**Fica para depois (YAGNI):**

| Item | Motivo | Pode voltar? |
|---|---|---|
| Terminal de verdade embutido | Exige copiar a peça de terminal do Orca; a conversa em mensagens cobre o uso descrito | Sim, se a conversa não bastar |
| Editor de fluxos (montar antes de rodar) | Mudaria como a estratégia é escolhida; o Marcus escolheu o mapa ao vivo | Sim |
| Custo e cota por sessão | Não resolve os três limites | Sim |
| Instalador e atualização automática | Um usuário, uma máquina: roda a partir do repositório | Sim |
| Busca em conversas antigas | O Orca já tem `search` | Sim |
| Uso em mais de uma máquina ou pelo celular | O Orca já tem aplicativo companheiro | Sim |
| Evoluir o plugin do Orca | O app o substitui | Não previsto |

---

## 8. Validações

| Seção | Apresentada | Retorno do Marcus | Ajustou? |
|---|---|---|---|
| Caminho 1 (Orca como motor) contra caminho 2 (motor próprio) | Sim | "Certo, vamos com o 1" | Não |
| Tela principal | Sim | Conversas | Não |
| Sessões na lista | Sim | Todas, lendo e escrevendo; acrescentou responder os pedidos do CLI | Sim |
| Tela de fluxo | Sim | Mapa ao vivo da task | Não |
| Construção | Sim | Electron com React | Não |
| Corte de escopo | Sim | Trouxe o quadro por andamento e o anexo para a primeira versão | Sim |
| Desenho das peças | Sim | "Está certo, pode escrever" | Não |

---

## 9. Desenho das peças (validado em 23/11/2026)

```text
┌──────────────── APP ORQUESTRADOR (Electron) ────────────────┐
│ TELAS (React)                                               │
│  Conversas: lista de sessões | conversa | task              │
│  Quadro:    colunas por andamento, todos os projetos        │
│  Fluxo:     nodes ao vivo da task escolhida                 │
│                         ▲ pede e recebe                     │
│ MOTOR (processo Node do app)                                │
│  • lista sessões e lê conversas  ──▶ CLI do Orca            │
│  • escreve e envia teclas        ──▶ CLI do Orca            │
│  • abre conversa nova            ──▶ CLI do Orca            │
│  • lê e grava o registro         ──▶ <projeto>/.claude/orq/ │
│  • notificação do Windows                                   │
└─────────────────────────────────────────────────────────────┘
        ORCA (aberto em segundo plano): roda as sessões
        Skill orq + script orq: iguais aos de hoje
```

- **Sessão ao vivo:** sem a API de plugin não há eventos; o motor consulta o CLI em intervalos curtos enquanto a janela está visível e em intervalos longos em segundo plano.
- **Decisão do orquestrador:** igual ao plugin (arquivo no projeto), mas o aviso ao orquestrador sai pelo CLI, sem depender de foco.
- **Pedido do agente no terminal:** o motor lê a tela da sessão, o app mostra o pedido e as opções, e a escolha vira teclas enviadas pelo CLI.

---

## 10. Rascunho para o `/define`

**Problema:** o Marcus acompanha sessões de IA em vários projetos e, mesmo com o quadro do plugin, precisa trocar de projeto e de tela para ver e responder cada uma, num espaço pequeno.

**Usuário:** o Marcus, no Windows, com o Orca aberto.

**Critérios de sucesso (rascunho):**
- [ ] Numa janela só, ver todas as sessões abertas de todos os projetos, com estado e o que cada uma faz.
- [ ] Ler a conversa de qualquer sessão e escrever nela sem ir ao Orca.
- [ ] Responder no app um pedido de permissão ou um menu de opções do agente.
- [ ] Toda decisão do orquestrador aparece como cartão e é respondida ali; o orquestrador é avisado sem depender do foco no Orca.
- [ ] Iniciar conversas em projetos diferentes sem trocar de tela.
- [ ] Ver o fluxo de uma task como nodes ligados, atualizado enquanto ela roda.
- [ ] Receber notificação do Windows quando uma sessão passa a esperar, e chegar à conversa com um clique.
- [ ] O registro das tasks continua nos projetos, no formato atual.

**Restrições:**
- Windows 11; Orca 1.4.271 ou mais novo, aberto em segundo plano.
- O app fala com o Orca só pelo CLI.
- Registro, script e skill `orq` não mudam de formato.
- Código copiado do Orca leva o aviso de copyright da licença MIT.
- Sem pasta irmã por feature; worker que edita código sempre em worktree do Orca.

**Fora do escopo (confirmado):** os itens de "fica para depois" da seção 7.

**Primeiros testes da fase de design:** os seis itens "não testado" da seção 5.

---

## Próximo passo

`/workflow:define .claude/sdd/features/BRAINSTORM_ORQUESTRADOR_APP.md`
