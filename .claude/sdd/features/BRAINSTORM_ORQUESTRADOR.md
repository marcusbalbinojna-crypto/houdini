# BRAINSTORM: Orquestrador (quadro de tasks e agentes dentro do Orca)

> Fase 0. Explorar a ideia e fechar a abordagem antes de capturar requisitos.

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR |
| **Data** | 23/11/2026 |
| **Autor** | Claude, em sessão com o Marcus |
| **Status** | Pronto para o Define. Abordagem, escopo e desenho validados pelo Marcus em 23/11/2026 |

---

## 1. Ideia inicial

**Pedido do Marcus (resumo fiel):** um software integrado ao terminal (Claude Code, Codex etc.) para orquestrar IAs, no nível do Orca mas com diferenciais; pode ser um plugin do Orca com interface própria. Uma tela para escolher o projeto e iniciar ou retomar uma conversa; cada conversa é uma task (ou mais). Um agente orquestrador, sempre com um prompt de orquestração ligado ao aplicativo, que controla as outras sessões da mesma task de forma automática ou manual. O problema a resolver: acompanhar o que foi pedido, o que está sendo feito e o que falta, num lugar só, para facilitar as respostas e as entregas. Integrado ao método SDD para tarefas maiores de código, adaptável a outras. Agentes e subagentes aparecem na tela. As memórias continuam no próprio projeto.

**Referências que o Marcus indicou:**
- Cookbook da Anthropic `managed_agents/CMA_plan_big_execute_small.ipynb` (orquestrador que só planeja, workers baratos que executam, teto de gasto). Serve o desenho, não o código: lá é a API de Managed Agents na nuvem, aqui são CLIs locais.
- Skill de orquestração do próprio Orca.
- Skill `Kc1t/alethe-orchestrate-skill`.

**Contexto observado:**

| Aspecto | Observação | Implicação |
|---|---|---|
| Repositório | Recém-criado, só com `.claude/` (skills e SDD copiados do outro-projeto) | Sem código legado; a estrutura do plugin nasce aqui |
| Orca instalado | Versão 1.4.271, com sistema de plugins e CLI `orca` | Base técnica da abordagem escolhida |
| Uso atual | 7 projetos no Orca; sessões de Claude Code em paralelo no outro-projeto e no GuildDND | A lista de agentes precisa cobrir todos os projetos de uma vez |
| Regras do Marcus | `frota-ia` (worker sempre em worktree do Orca) e "sem pasta por feature" | O orquestrador não pode criar pastas irmãs nem contornar o Orca |
| Domínios de KB | Nenhum cobre plugins do Orca | Vale criar um KB `orca-plugin` na fase de design |

---

## 2. Perguntas e respostas

| # | Pergunta | Resposta do Marcus | Impacto |
|---|---|---|---|
| 1 | Qual dor atrapalha mais hoje? | "Saber quem espera por mim" e "perder o fio da task" | O MVP é fila de pendências + registro da task. Disparo de sessões e backlog ficam em segundo plano |
| 2 | Como responder quando um agente para? | Responder ali mesmo, no painel. Complemento: se o orquestrador pode responder, ele responde; a fila recebe só o que é decisão do Marcus | Dois níveis de pergunta: worker → orquestrador → Marcus. Toda resposta automática fica registrada |
| 3 | Como preencher o registro da task? | Eventos automáticos + resumo escrito pelo agente orquestrador | Linha do tempo gravada pelo plugin; resumo por fase escrito pelo orquestrador |
| 4 | Há material real de referência? | Task real recente no outro-projeto e no GuildDND; esboço de tela (não enviado, substituído pela pesquisa de referências) | Caso de teste: feature-exemplo no outro-projeto. O GuildDND não tem git nem SDD: falta o Marcus dizer o que olhar lá |
| 5 | Qual tela está mais perto do imaginado? | O quadro com colunas (estilo Agent Orchestrator), trocando as colunas pelas fases do SDD | Tela principal = quadro por projeto, colunas Brainstorm, Define, Design, Build, Ship |
| 6 | Requisito acrescentado | "Quero que tenha visualmente o que cada agente está fazendo" | Lista "Agentes agora" ao lado do quadro: estado, tempo e última ferramenta |
| 7 | O corte de escopo está certo? | Aprovar permissões pelo quadro entra no MVP | Ver seção 7 e a pergunta aberta 3 |

**Em aberto para o `/define`:**
1. A regra que separa "o orquestrador pode responder" de "é decisão do Marcus".
2. O que usar do GuildDND como caso real.
3. Como aprovar permissão de sessões que não são workers da orquestração (ver seção 6).

---

## 3. Amostras e referências

| Tipo | Onde | Notas |
|---|---|---|
| Mural de referências visuais | https://claude.ai/artifact/StHjoRx7AtLSj4bdangsu5 (privado) | 10 ferramentas parecidas, com capturas e o que copiar de cada uma |
| Captura do protótipo no Orca | No topo do mural | Lista "Agentes agora" com dados reais + quadro de exemplo |
| Task real | `outro-projeto/.claude/sdd/features/BRAINSTORM_FEATURE_EXEMPLO.md` e a pasta de levantamento dela | Caso de teste do registro de task |
| Documentos SDD existentes | `outro-projeto/.claude/sdd/` (184 arquivos em features, 64 em reports) | Formato de registro que o Marcus já usa |
| Skill alethe | github.com/Kc1t/alethe-orchestrate-skill (MIT) | Matéria-prima do prompt de orquestração |

**Ferramentas mais próximas encontradas:**
- **Agent Orchestrator** (Untrivial-ai, Apache-2.0, Windows): projetos na lateral, orquestrador por projeto, quadro com coluna "Needs you", linha do tempo por task. É a referência visual escolhida.
- **Inbox** (petekp): fila de perguntas e tarefas ao lado da sessão, com resposta na linha e a resposta guardada junto da pergunta fechada.
- **Auto-Claude**: coluna "AI Review" antes de "Human Review".

**O que nenhuma faz (os diferenciais):** separar o que o orquestrador responde do que é decisão do usuário; guardar o registro da task dentro do projeto; seguir as fases do SDD como etapas.

---

## 4. Abordagens exploradas

### A. Plugin do Orca ⭐ Escolhida

Plugin com um worker em Node e o quadro aberto em aba cheia, como editor de um arquivo que fica no projeto.

- **A favor:** o Marcus já trabalha no Orca; o Orca já inicia e retoma agentes, avisa mudanças de estado e tem o canal pergunta/resposta/decisão entre worker e coordenador; nenhum app novo; o registro vira arquivo no projeto; mantém worktrees e `frota-ia`.
- **Contra:** dependência da API de plugin do Orca, que é nova; parte do que precisamos só existe no CLI, por um caminho não documentado para plugins.

### B. Adotar o Agent Orchestrator e adaptar

- **A favor:** a tela escolhida já existe e funciona.
- **Por que não:** trocar de ferramenta e perder o que está montado no Orca; colunas voltadas a PR e CI; para ter SDD, registro no projeto e o filtro de decisão seria preciso manter um fork de um app grande (mais de mil issues abertas); a telemetria envia ID de instalação e usuário do GitHub.

### C. App próprio separado

- **A favor:** liberdade total de interface.
- **Por que não:** mais trabalho, abre em outra janela e depende de consultar o CLI repetidamente, que o Orca desaconselha. Fica como plano B se a API de plugin travar.

**Escolha:** A. O Marcus pediu os testes de viabilidade ("faça os testes") e seguiu refinando o escopo em cima dela.

---

## 5. O que os testes provaram (23/11/2026, Orca 1.4.271)

Plugin descartável carregado como plugin de desenvolvimento, com aprovação do Marcus, e removido ao final.

| Teste | Resultado | Detalhe |
|---|---|---|
| Worker grava arquivo no projeto | Passou | Criou, leu e apagou arquivo na pasta do repositório. O worker é um processo Node com o acesso da conta do usuário |
| Worker chama o CLI de orquestração | Passou, com ajuste | Leu status, orquestrações, caixa de mensagens, decisões e tarefas |
| Quadro em aba cheia | Passou | Cinco colunas em 1500 px, cartões com campo de resposta, no tema do Orca |
| Aba conversa com o worker | Passou | A aba pediu dados ao worker e recebeu |
| API lista projetos e sessões | Passou | 7 projetos com caminho; sessões com título, estado, tempo e id de sessão |
| Ver a ferramenta que cada agente usou | Passou para Claude Code | Nome da ferramenta e alvo, segundos depois da chamada |

**Lições para o design:**
- O worker roda com ambiente quase vazio. Chamar `orca` pelo nome abre o executável errado; é preciso o caminho completo de `resources\bin\orca.exe` e informar a pasta `AppData` ao processo filho.
- Comandos de orquestração exigem identificar quem chama. Leituras funcionam passando `--run <id>`; sem isso falham com `no_active_sender_terminal`.
- O que a aba altera no arquivo só fica "não salvo" até um Ctrl+S. Ação do usuário deve ir da aba para o worker, e o worker grava e despacha.
- A captura do Orca dispara quando o editor pede o documento: carregar os dados antes de pedir.
- Mudanças no plugin de desenvolvimento não pediram nova aprovação ao acrescentar um hook. Não contar com o Orca para avisar o usuário de acesso novo durante o desenvolvimento.

**Não testado:**
- Enviar resposta de volta (`reply`, `gate-resolve`) e aprovar ou negar permissão (`approve`, `deny`) a partir do plugin. Exigem criar uma orquestração de teste.
- Atividade de Codex e Antigravity (a documentação diz que eles só informam a chamada).
- Subagentes dentro de um agente.
- Clique e digitação no quadro (o Orca só simula com a janela escondida).

---

## 6. Decisões tomadas

| # | Decisão | Motivo | Alternativa descartada |
|---|---|---|---|
| 1 | Construir como plugin do Orca | Reaproveita o que o Marcus já usa; viabilidade provada | Fork do Agent Orchestrator; app separado |
| 2 | Tela principal = quadro por projeto com as fases do SDD | Escolha do Marcus (pergunta 5) | Lista estilo caixa de entrada como tela principal |
| 3 | Lista "Agentes agora" cobrindo todos os projetos | Requisito do Marcus (pergunta 6) | Mostrar só os agentes do projeto aberto |
| 4 | Pergunta sobe em dois níveis: worker → orquestrador → Marcus | Resposta do Marcus (pergunta 2) | Toda pergunta direto para o Marcus |
| 5 | Registro da task em arquivo no projeto | "As memórias ficam no próprio projeto" | Estado em `%APPDATA%`, como no alethe |
| 6 | Workers iniciados pelo Orca, não por processo próprio | Só assim aparecem no quadro e podem perguntar | Runner sem interação, como no alethe |
| 7 | Prompt de orquestração inspirado no alethe | Contrato de status, nota do brief, veredito de revisão, decisão em arquivo | Instalar o alethe como plugin (liga sozinho em todo projeto e conflita com `frota-ia`) |
| 8 | Observar só o fim de cada ferramenta | O Orca não espera esse hook, então não deixa agente lento | Observar o início, que faz o Orca esperar o plugin a cada chamada |
| 9 | Ligar a opção do Orca que deixa coordenadores aprovarem permissões | Aceito pelo Marcus em 23/11/2026, ciente de que a trava contra o orquestrador aprovar sozinho é só o prompt | Aprovação pelo quadro reduzida a "ver o pedido e pular para o terminal" |

**Aprovar permissões pelo quadro (item que o Marcus trouxe para o MVP):**
- Para workers iniciados pela orquestração, o Orca tem `orchestration approve` e `orchestration deny`, que escolhem "permitir uma vez" ou "recusar uma vez", nunca uma regra permanente.
- `approve` só funciona com a opção "Let coordinators approve worker permission prompts" ligada. Efeito colateral: com ela ligada, o agente coordenador também pode aprovar sozinho. O Marcus aceitou ligar a opção (decisão 9); o prompt de orquestração deve proibir o orquestrador de aprovar por conta própria, e o registro da task deve mostrar quem aprovou cada pedido.
- Para sessões abertas direto pelo Marcus não há esse comando. No MVP o cartão mostra o pedido e um botão leva ao terminal certo; digitar a resposta pelo plugin fica para depois, por ser frágil.

---

## 7. Escopo do MVP

**Entra:**
1. Aba "Quadro" por projeto, colunas Brainstorm, Define, Design, Build, Ship.
2. Lista "Agentes agora" de todos os projetos: estado, tempo e última ferramenta.
3. Destaque "esperando por você", com resposta no próprio cartão.
4. Aprovar ou negar permissões pelo quadro (workers da orquestração); atalho para o terminal nas demais sessões.
5. Registro da task em arquivo no projeto: linha do tempo automática e resumo do orquestrador por fase.
6. Iniciar ou retomar o agente orquestrador num projeto, com o prompt de orquestração.

**Fica para depois (YAGNI):**

| Item | Motivo | Pode voltar? |
|---|---|---|
| Custo e cota por worker | Não resolve as duas dores principais | Sim |
| Editor de playbooks | O cardápio pode viver no texto do prompt | Sim |
| Detalhe de subagentes | Viabilidade não testada | Sim, após teste |
| Avisos no celular | O Orca já tem aplicativo companheiro | Sim |
| Tarefas que não são de código | Primeiro acertar o fluxo SDD | Sim |
| Digitar resposta de permissão em sessão direta | Frágil: cada agente e cada pedido têm opções diferentes | Sim, após teste |
| Atividade detalhada de Codex e Antigravity | Não testada; no início mostra só o estado | Sim, após teste |

---

## 8. Validações

| Seção | Apresentada | Retorno do Marcus | Ajustou? |
|---|---|---|---|
| Abordagens A, B e C | Sim | Pediu os testes de viabilidade | Não |
| Resultado dos testes + papel do alethe | Sim | Acrescentou o requisito de ver o que cada agente faz | Sim |
| Corte de escopo do MVP | Sim | Trouxe "aprovar permissões pelo quadro" para o MVP | Sim |
| Desenho das peças (seção 9) | Sim | Aprovado ("sim") | Não |
| Ligar a opção de aprovação por coordenadores | Sim | Aprovado ("sim") | Não |

---

## 9. Desenho das peças (validado em 23/11/2026)

```text
[Aba Quadro]  <-- pede e recebe -->  [Worker do plugin]
   quadro por fase                      |-- ouve o Orca: estado dos agentes, fim de cada ferramenta
   lista Agentes agora                  |-- lê e chama o CLI de orquestração (perguntas, decisões, permissões)
   cartões com resposta                 |-- grava o registro da task no projeto
                                        '-- inicia ou retoma o agente orquestrador

[Agente orquestrador]  <-- pergunta / resposta -->  [Workers no Orca]
   responde o que decorre da task
   o que é decisão do Marcus vira cartão "esperando por você"
```

- **Arquivos no projeto:** um arquivo de quadro por projeto e um registro por task, ao lado dos documentos SDD.
- **Fluxo de uma pergunta:** o worker pergunta ao orquestrador; ele responde e registra, ou cria uma decisão pendente; o plugin mostra o cartão; o Marcus responde no cartão; o worker do plugin entrega a resposta e grava no registro.
- **Fluxo de uma permissão:** o pedido chega como cartão com o comando exato; o Marcus permite ou nega uma vez.

---

## 10. Rascunho para o `/define`

**Problema:** com várias sessões de IA abertas em vários projetos, o Marcus não sabe quem está esperando por ele e perde o fio do que foi pedido, entregue e pendente em cada task.

**Usuário:** o Marcus, operando Claude Code, Codex e Antigravity pelo Orca, no Windows.

**Critérios de sucesso (rascunho):**
- [ ] Em uma tela, ver todos os agentes abertos, o estado de cada um e a última coisa que fizeram.
- [ ] Toda pergunta que é decisão do Marcus aparece como cartão e pode ser respondida ali.
- [ ] Toda resposta dada pelo orquestrador em nome do Marcus fica registrada e auditável.
- [ ] Permitir ou negar um pedido de permissão de worker sem sair do quadro.
- [ ] Ao reabrir uma task dias depois, o registro no projeto diz o que foi pedido, o que cada agente entregou e o que falta.
- [ ] As tasks de código seguem as fases do SDD como colunas.

**Restrições:**
- Windows 11, Orca 1.4.271 ou mais novo.
- Nada de pasta irmã por feature; worker que edita código sempre em worktree do Orca.
- O plugin não tem acesso à rede; o estado mora no projeto.
- Permissão pelo quadro nunca cria regra permanente.

**Fora do escopo (confirmado):** os itens de "fica para depois" da seção 7.

**Primeiros testes da fase de design:** resposta e permissão a partir do plugin numa orquestração descartável; atividade de Codex e Antigravity; subagentes.

---

## Próximo passo

`/workflow:define .claude/sdd/features/BRAINSTORM_ORQUESTRADOR.md`
