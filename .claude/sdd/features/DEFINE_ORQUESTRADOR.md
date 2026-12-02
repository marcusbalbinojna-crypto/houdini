# DEFINE: Orquestrador

> Plugin do Orca que mostra, num quadro por projeto, as tasks por fase do SDD, o que cada agente está fazendo e o que está esperando decisão do Marcus, com o registro de cada task guardado no próprio projeto.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR |
| **Data** | 23/11/2026 |
| **Autor** | Claude, em sessão com o Marcus |
| **Status** | ✅ Completo (desenhado). Ver [DESIGN_ORQUESTRADOR.md](./DESIGN_ORQUESTRADOR.md) |
| **Clarity Score** | 14/15 |
| **Origem** | [BRAINSTORM_ORQUESTRADOR.md](./BRAINSTORM_ORQUESTRADOR.md) |
| **Nível SDD** | 2 (completo): feature nova, integração nova com o Orca, várias sessões |

---

## Problema

Com várias sessões de IA abertas em vários projetos, o Marcus não sabe qual agente parou esperando por ele e perde o fio do que foi pedido, entregue e pendente em cada task. Hoje ele precisa percorrer os terminais um a um e reler conversas para reconstruir o estado.

---

## Usuário

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Único usuário. Conduz o trabalho de Claude Code, Codex e Antigravity pelo Orca, no Windows, em vários projetos ao mesmo tempo | Não vê num lugar só quem espera por ele, o que cada agente faz e o que cada task já entregou |

No teste de 23/11/2026 havia 7 projetos no Orca e 16 sessões de agente em 3 deles.

---

## Objetivos

| Prioridade | Objetivo |
|---|---|
| **MUST** | **M1. Quadro por projeto.** Uma aba no Orca com as tasks do projeto em colunas por andamento: A confirmar, Esperando você, Em andamento, Parada e Concluída. A fase do SDD, quando a task usa SDD, é uma etiqueta no cartão. (Mudado pelo Marcus em 23/11/2026, ao usar o quadro: "nem todas as tasks são um brainstorm; o brainstorm não pode ser a coluna do kanban".) |
| **MUST** | **M2. Agentes agora.** Lista de todas as sessões de agente abertas no Orca, de todos os projetos, com título, projeto, estado, há quanto tempo e a última ferramenta usada |
| **MUST** | **M3. Esperando por você.** Toda pergunta que é decisão do Marcus aparece como cartão em destaque e é respondida no próprio cartão |
| **MUST** | **M4. Filtro de decisão.** O agente orquestrador responde sozinho o que já está nos documentos da task, no CLAUDE.md e nas memórias do projeto, e sobe para o Marcus o que cai na regra abaixo |
| **MUST** | **M5. Registro da task no projeto.** Um arquivo por task com a linha do tempo gravada automaticamente e o resumo de entregas e pendências escrito pelo orquestrador ao fim de cada fase |
| **MUST** | **M6. Agente orquestrador.** Iniciar ou retomar, a partir do quadro, o agente orquestrador de um projeto, sempre com o prompt de orquestração |
| **MUST** | **M7. Permissões pelo quadro.** Permitir ou negar, uma vez, o pedido de permissão de um worker da orquestração; para sessões abertas direto pelo Marcus, o cartão mostra o pedido e leva ao terminal certo |
| **MUST** | **M8. Estratégia por task.** O orquestrador escolhe, conforme a task, uma estratégia do cardápio tirado do cookbook da Anthropic; a estratégia aparece no cartão e o Marcus pode trocá-la |
| **SHOULD** | **S1.** Codex e Antigravity aparecem em "Agentes agora" pelo menos com estado e tempo |
| **SHOULD** | **S2.** Base de conhecimento `orca-plugin` criada com o que os testes ensinaram, para o design e o build consultarem |
| **COULD** | **C1.** Última ferramenta usada também para Codex e Antigravity |
| **COULD** | **C2.** Subagentes de um agente visíveis na lista |

### Regra do filtro de decisão (M4)

Definida pelo Marcus em 23/11/2026. Sobem **sempre** para ele, mesmo que o orquestrador ache que sabe a resposta:

1. **Mudança de escopo:** incluir, cortar ou alterar um requisito ou critério de aceite.
2. **Ação difícil de desfazer:** mexer em banco de dados, rodar migration, apagar arquivos, fazer push, merge, deploy ou enviar algo para fora da máquina.
3. **Escolha técnica com perda:** duas ou mais abordagens válidas, cada uma abrindo mão de algo, sem resposta nos documentos.

Todo o resto o orquestrador pode responder, desde que a resposta esteja nos documentos da task, no CLAUDE.md ou nas memórias do projeto, e que ele registre a pergunta, a resposta e de onde a tirou. Se a resposta não estiver em nenhuma dessas fontes, a pergunta sobe.

"Gasto alto de cota" **não** entrou na regra: o orquestrador decide sozinho quantos workers iniciar.

### Cardápio de estratégias (M8)

Pedido do Marcus em 23/11/2026: "quero que tenha as opções do cookbook dependendo da task". Fonte: `anthropics/claude-cookbooks`, pasta `managed_agents`.

| Estratégia | Notebook de origem | O orquestrador escolhe quando |
|---|---|---|
| Planejar grande, executar pequeno | `CMA_plan_big_execute_small` | Há muito para ler ou muito trabalho mecânico em paralelo; o modelo forte só planeja e sintetiza |
| Time de especialistas | `CMA_coordinate_specialist_team` | A task cruza especialidades (interface, lote mecânico, banco), cada uma com seu agente e seu alcance |
| Consultar um conselheiro | `CMA_consult_an_advisor` | Trabalho longo e mecânico com poucos pontos de decisão difíceis |
| Avaliar e revisar | `CMA_verify_with_outcome_grader` | A entrega tem critérios de aceite claros; um avaliador independente confere e devolve até passar |
| Corrigir até passar | `CMA_iterate_fix_failing_tests` | Há testes falhando ou um erro reproduzível: fazer, observar, corrigir |
| Explorar antes de agir | `CMA_explore_unfamiliar_codebase` | Código desconhecido; primeiro mapear, depois mexer |
| Do pedido à entrega revisada | `CMA_orchestrate_issue_to_pr` | Um pedido fechado que vai até PR, checagens e revisão |

Regras, definidas pelo Marcus:

- A estratégia depende da task confirmada. Nas palavras do Marcus: "aí vai depender da task que for confirmada". Leitura adotada: primeiro o Marcus confirma a task (o que será feito); só então o orquestrador escolhe a estratégia. Antes da confirmação da task, nenhum worker é iniciado.
- Com a task confirmada, o orquestrador escolhe a estratégia, diz qual e por quê em uma linha e já começa, sem pedir uma segunda confirmação.
- A estratégia aparece no cartão da task e fica no registro com o motivo.
- O Marcus pode trocar a estratégia a qualquer momento; o orquestrador também pode trocar no meio da task, registrando o motivo.
- Task pequena o suficiente para um agente só não usa estratégia nenhuma: o orquestrador faz direto e registra isso.

Três padrões do cookbook não são opções do cardápio porque já são partes fixas do produto: decisão humana no meio do fluxo (`CMA_gate_human_in_the_loop`, o filtro de decisão M4), ver subagentes ao vivo (`CMA_watch_subagents_live`, a lista M2) e teto de gasto (`CMA_cap_session_spend`, fora do escopo junto com custo e cota).

O cookbook implementa esses padrões na API de Managed Agents, na nuvem. Aqui eles viram instruções do prompt de orquestração, executadas por workers locais iniciados pelo Orca: aproveita-se o desenho, não o código. Só o `CMA_plan_big_execute_small` foi lido inteiro; os demais foram lidos pelo resumo do índice do cookbook, e o design deve ler cada um antes de escrever a instrução correspondente.

### Prompt de orquestração (M6)

Inspirado na skill alethe (MIT), sem instalá-la. Deve conter:

- contrato do worker: toda entrega termina com `STATUS: DONE | DONE_WITH_CONCERNS | BLOCKED | NEEDS_CONTEXT` e uma linha de resumo;
- nota do brief antes de delegar (objetivo, resultado esperado, escopo, restrições);
- decisão gravada em arquivo do projeto, nunca só na conversa;
- veredito de revisão `PASS | FAIL | NOT_PROVEN`;
- a regra do filtro de decisão acima;
- o cardápio de estratégias acima, com o critério de escolha de cada uma;
- proibição de o orquestrador aprovar permissão por conta própria.

---

## Critérios de sucesso

As metas numéricas são propostas a partir dos testes de 23/11/2026; o Marcus ainda não as confirmou uma a uma.

- [ ] **SC1.** 100% das sessões de agente abertas no Orca aparecem em "Agentes agora", com 7 projetos e 16 sessões como carga de referência.
- [ ] **SC2.** A mudança de estado de um agente aparece na lista em até 5 s; a última ferramenta de um agente Claude Code aparece em até 10 s depois de a chamada terminar.
- [ ] **SC3.** 100% das perguntas nas três categorias da regra viram cartão; nenhuma é respondida só pelo orquestrador.
- [ ] **SC4.** 100% das respostas dadas pelo orquestrador ficam no registro com pergunta, resposta e fonte.
- [ ] **SC5.** A resposta digitada num cartão chega ao agente em até 10 s, e o cartão sai do destaque.
- [ ] **SC6.** Permitir ou negar um pedido de worker exige 1 clique no cartão; nenhuma regra permanente é criada; o registro diz quem decidiu cada pedido.
- [ ] **SC7.** Lendo só o registro de uma task parada há dias, o Marcus responde três perguntas sem abrir nenhuma sessão: o que foi pedido, o que cada agente entregou e o que falta.
- [ ] **SC8.** O quadro abre em até 3 s na carga de referência.
- [ ] **SC9.** O plugin grava apenas na pasta combinada dentro de cada projeto (`.claude/orq/`), no armazenamento próprio do plugin e, quando o Marcus roda o comando de instalar a skill, em `~/.claude/skills/orq`.
- [ ] **SC10.** 100% das tasks iniciadas pelo orquestrador têm no registro a estratégia escolhida (ou "direto, sem estratégia") e o motivo; o cardápio tem as 7 estratégias da tabela.

---

## Testes de aceite

| ID | Cenário | Dado | Quando | Então |
|---|---|---|---|---|
| AT-001 | Lista de agentes | Orca com sessões abertas em 3 projetos | O Marcus abre o quadro | Todas as sessões aparecem com título, projeto, estado e tempo |
| AT-002 | Última ferramenta | Um agente Claude Code em andamento | O agente termina de usar uma ferramenta | Em até 10 s a linha dele mostra o nome da ferramenta e o alvo |
| AT-003 | Quadro por andamento | Um projeto com uma task proposta, uma com decisão pendente, uma com worker trabalhando, uma confirmada sem ninguém trabalhando e uma concluída | O Marcus abre o quadro do projeto | Cada task aparece na coluna do seu andamento; as que usam SDD mostram a fase como etiqueta |
| AT-024 | Conversa antes da proposta | O Marcus acabou de iniciar uma conversa e o orquestrador ainda não propôs a task | O Marcus olha o quadro | A conversa aparece na coluna "A confirmar" com o pedido e a situação do orquestrador |
| AT-004 | Orquestrador responde | Um worker pergunta algo cuja resposta está no DEFINE da task | O orquestrador recebe a pergunta | Ele responde, o worker segue, e o registro guarda pergunta, resposta e fonte; nenhum cartão é criado |
| AT-005 | Pergunta de escopo | Um worker pergunta se pode cortar um critério de aceite | O orquestrador recebe a pergunta | Aparece um cartão "esperando por você" com a pergunta; o orquestrador não responde |
| AT-006 | Ação difícil de desfazer | Um worker pede para rodar uma migration, e o documento da task diz que a migration faz parte da entrega | O orquestrador recebe o pedido | Sobe como cartão mesmo assim |
| AT-007 | Resposta sem fonte | Um worker pergunta algo que não está em nenhum documento | O orquestrador recebe a pergunta | Sobe como cartão |
| AT-008 | Responder no cartão | Um cartão "esperando por você" aberto | O Marcus digita a resposta e confirma | Em até 10 s o agente recebe a resposta e continua; o cartão sai do destaque; o registro guarda a resposta |
| AT-009 | Permitir permissão | Um worker da orquestração parado num pedido de permissão | O Marcus clica em Permitir no cartão | O worker executa aquela ação uma vez; o registro mostra "permitido pelo Marcus" e o comando |
| AT-010 | Negar permissão | O mesmo cenário | O Marcus clica em Negar e escreve o motivo | O worker recebe a recusa com o motivo e segue por outro caminho; o registro guarda |
| AT-011 | Permissão em sessão direta | Uma sessão aberta direto pelo Marcus, parada num pedido de permissão | O Marcus abre o quadro | O cartão mostra o pedido e um botão que leva ao terminal daquela sessão; não há botões Permitir e Negar |
| AT-012 | Orquestrador não aprova | Opção do Orca de aprovação por coordenadores ligada | Um worker pede permissão durante uma task | O registro não contém nenhuma aprovação feita pelo orquestrador |
| AT-013 | Iniciar orquestrador | Um projeto sem orquestrador ativo | O Marcus inicia o orquestrador pelo quadro | Abre uma sessão no projeto já com o prompt de orquestração, e ela aparece em "Agentes agora" |
| AT-014 | Retomar orquestrador | Um projeto com sessão anterior do orquestrador | O Marcus escolhe retomar | A sessão anterior é retomada, sem criar uma segunda |
| AT-015 | Reabrir task antiga | Uma task com registro, parada há dias | O Marcus abre o registro | Ele encontra o pedido original, as entregas por agente e as pendências |
| AT-016 | Orca indisponível | O CLI do Orca não responde ou mudou de lugar | O quadro tenta ler perguntas e permissões | O quadro mostra um aviso claro e continua exibindo a lista de agentes; nada trava |
| AT-017 | Arquivo de quadro inválido | O arquivo do quadro foi corrompido | O Marcus abre o quadro | Aparece a mensagem de arquivo inválido com o motivo, sem tela em branco |
| AT-018 | Sem rastro fora do combinado | Uma task completa executada | Ao final | Só existem arquivos novos na pasta combinada do projeto |
| AT-019 | Estratégia escolhida | O Marcus confirmou uma task em código que o projeto ainda não mapeou | O orquestrador começa | Ele anuncia "Explorar antes de agir" com o motivo em uma linha, inicia sem pedir nova confirmação, e o cartão e o registro mostram a estratégia |
| AT-023 | Task ainda não confirmada | O Marcus descreveu uma task, mas ainda não a confirmou | O orquestrador recebe a descrição | Ele devolve o entendimento da task para confirmação e não inicia nenhum worker nem escolhe estratégia |
| AT-020 | Estratégia conforme a task | O Marcus confirmou a task de corrigir uma suíte de testes falhando | O orquestrador começa | A estratégia registrada é "Corrigir até passar" |
| AT-021 | Trocar a estratégia | Uma task em andamento com uma estratégia | O Marcus troca a estratégia pelo quadro | O orquestrador passa a seguir a nova, e o registro guarda a troca e quem a fez |
| AT-022 | Task pequena | O Marcus pede um ajuste de um arquivo | O orquestrador começa | Ele faz direto, sem iniciar workers, e o registro diz "direto, sem estratégia" |

---

## Fora do escopo

- Custo e cota por worker, e relatório de gasto.
- Editor visual das estratégias. O cardápio existe (M8), mas vive no texto do prompt de orquestração.
- Estratégias fora da tabela de M8, incluindo os playbooks próprios do alethe.
- Digitar a resposta de um pedido de permissão em sessão aberta direto pelo Marcus.
- Avisos no celular.
- Tasks que não são de código.
- Banco de dados, Supabase ou qualquer sincronização pela rede.
- Instalar a skill alethe ou rodar workers sem interação fora do Orca.
- Substituir o Orca ou funcionar sem ele.
- Mais de um usuário, compartilhamento ou controle de acesso.
- Publicar o plugin em catálogo.

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | Windows 11 e Orca 1.4.271 ou mais novo; a API usada exige pelo menos 1.4.259 | Fixar `engines.orca` e testar a cada atualização do Orca |
| Técnica | O plugin não tem acesso à rede | Todo o estado mora em arquivos e no armazenamento do plugin |
| Técnica | O worker do plugin roda com ambiente quase vazio | O CLI precisa do caminho completo e da pasta `AppData` informada; é um caminho não documentado |
| Técnica | O que a aba altera no arquivo só vale depois de salvar | Toda ação do Marcus vai da aba para o worker, que grava e despacha |
| Técnica | Só o worker escreve em terminal; a aba não | O worker é o único ponto de saída de comandos |
| Segurança | Permissão pelo quadro vale uma vez; nunca cria regra permanente | Usar só `approve` e `deny` do Orca, que já se comportam assim |
| Segurança | A opção "Let coordinators approve worker permission prompts" fica ligada (aceito pelo Marcus) | A trava contra o orquestrador aprovar sozinho é o prompt; o registro precisa mostrar quem decidiu |
| Segurança | O plugin pede só as capacidades de que precisa, e o Marcus aprova a lista | O design lista as capacidades uma a uma, com o motivo |
| Segurança | Observar ferramentas guarda nome e alvo curto, nunca a entrada ou a saída inteira | Vale para o registro e para a lista |
| Processo | Sem pasta irmã por feature; worker que edita código sempre em worktree do Orca | O orquestrador delega pelo Orca, nunca abre processo próprio |
| Processo | Observar só o fim de cada ferramenta | O Orca não espera esse hook, então nenhum agente fica mais lento |
| Prazo | O Marcus não definiu prazo | Nenhum corte de escopo por data |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repositório** | `orquestrador` (este) | Confirmado pelo Marcus. Repositório novo, sem código |
| **Camada** | Plugin do Orca em TypeScript: worker em Node, aba de quadro (editor próprio) e o prompt de orquestração | Não se aplica a divisão `src/pages`, `supabase/functions` etc. de outros projetos |
| **Domínios de KB** | `genai`, `prompt-engineering` e um domínio novo `orca-plugin` a criar | Escolhidos pelo Marcus. O domínio da stack de outros projetos ficou de fora |
| **Impacto em schema** | Nenhum | Confirmado pelo Marcus: estado só em arquivos; nenhuma tabela, nenhuma migration |
| **Ordem de deploy** | Não se aplica | O plugin é carregado localmente no Orca; não há servidor |

**Fonte de verdade da API do Orca:** `orca skills get orca-plugin-authoring` e suas referências, na versão instalada. O KB `orca-plugin` registra o que os testes ensinaram e a documentação não diz.

---

## Premissas

| ID | Premissa | Se estiver errada | Validada? |
|---|---|---|---|
| A-001 | O worker do plugin consegue enviar resposta (`reply`, `gate-resolve`) pelo CLI, identificando-se com `--from` ou `--run` | A resposta passa a ser digitada na sessão do orquestrador, que repassa; exige a capacidade de escrever em terminal | Substituída no design (Decisão 4): a resposta vai por arquivo e o plugin digita um aviso de uma linha na sessão do orquestrador. Esse caminho foi testado em 23/11/2026 |
| A-002 | O worker do plugin consegue ler o identificador do pedido de permissão e chamar `approve` e `deny` | M7 cai para "ver o pedido e pular para o terminal" em todos os casos | [ ] |
| A-003 | O caminho do CLI (`resources\bin\orca.exe` + `AppData`) continua funcionando nas próximas versões do Orca | Perguntas e permissões param de funcionar até um ajuste; a lista de agentes continua | [ ] |
| A-004 | A fase de uma task pode ser derivada dos documentos SDD que existem para ela | O orquestrador ou o Marcus passam a mover o cartão à mão | [x] conferido nos nomes do outro-projeto; o design acrescenta um campo que o orquestrador pode fixar, porque a feature-exemplo foge do padrão |
| A-005 | O Orca informa o estado de Codex e Antigravity do mesmo jeito que o do Claude Code | S1 fica restrito ao Claude Code | [ ] |
| A-006 | Os estados "travado" e "esperando" do Orca distinguem bem pedido de permissão de pergunta | O cartão mostra "precisa de você" sem dizer o tipo, e o Marcus abre o terminal para ver | [ ] |
| A-007 | Sessões abertas direto pelo Marcus aparecem só em "Agentes agora", não como cartão de task | Seria preciso criar tasks avulsas no quadro | [ ] |
| A-010 | Os padrões do cookbook, feitos para a API de Managed Agents, funcionam como instruções de prompt com workers locais do Orca | Alguma estratégia sai do cardápio ou fica mais fraca; por exemplo, limitar o alcance de cada especialista depende do que cada CLI oferece | [ ] |
| A-008 | O worker do plugin acorda sozinho com os eventos do Orca depois de ficar ocioso | Perda de eventos; seria preciso manter o worker ativo com um item na barra de status | [x] parcial: o hook de ferramenta disparou no teste |
| A-009 | O worker grava arquivos no projeto e a aba conversa com o worker | Sem base para a abordagem | [x] testado em 23/11/2026 |

A-002 continua sem teste e é o passo 0 do build. Se falhar, M7 é entregue só com "ver o pedido e ir para o terminal".

---

## Clarity Score

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Duas dores nomeadas pelo Marcus, com o efeito concreto no dia a dia |
| Usuário | 3 | Um usuário, ambiente e carga de referência conhecidos |
| Objetivos | 3 | Oito objetivos MUST: sete do brainstorm validado e o cardápio de estratégias pedido na sequência, com a regra do filtro e a regra de escolha definidas pelo Marcus |
| Sucesso | 2 | Critérios testáveis, mas as metas numéricas são propostas e duas dependem de premissas ainda não testadas |
| Escopo | 3 | Dentro e fora explícitos, confirmados pelo Marcus |
| **Total** | **14/15** | |

---

## Perguntas em aberto

Nenhuma bloqueia o design.

- As metas numéricas dos critérios SC2, SC5 e SC8 aguardam o ok do Marcus.
- O Marcus citou o GuildDND como segundo caso real, mas a pasta não tem git nem documentos SDD. O caso de teste adotado é a feature-exemplo do outro-projeto.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 23/11/2026 | Claude | Versão inicial a partir do BRAINSTORM_ORQUESTRADOR |
| 1.1 | 23/11/2026 | Claude | M8: cardápio de estratégias do cookbook, a pedido do Marcus; SC10, AT-019 a AT-023, A-010 |
| 1.2 | 23/11/2026 | Claude | Status "desenhado"; A-001 substituída pela Decisão 4 do design; A-004 conferida |
| 1.3 | 23/11/2026 | Claude | SC9 alinhado ao design: a instalação da skill grava em `~/.claude/skills/orq` (apontado pela revisão do build) |
| 1.4 | 23/11/2026 | Claude | M1 e AT-003: colunas por andamento, fase do SDD como etiqueta; AT-024: conversa visível antes da proposta. Mudança pedida pelo Marcus ao usar o quadro numa task real |

---

## Próximo passo

`/workflow:design .claude/sdd/features/DEFINE_ORQUESTRADOR.md`
