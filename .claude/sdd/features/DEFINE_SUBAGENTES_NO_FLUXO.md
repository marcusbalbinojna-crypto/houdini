# DEFINE: Subagentes no Fluxo

> Os subagentes que uma sessão do app dispara (ferramenta `Agent` do Claude Code) aparecem no Fluxo como nodes filhos da sessão que os disparou, com tipo, descrição e estado (trabalhando, terminou), ao vivo e depois de reabrir o app. Frente 4 da [etapa 2](./BRAINSTORM_ORQUESTRADOR_ETAPA2.md), seção 3.4.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | SUBAGENTES_NO_FLUXO |
| **Data** | 24/11/2026 |
| **Autor** | Claude (worker da task `proxima-etapa-do-app-seis-frentes`) |
| **Origem** | [BRAINSTORM_ORQUESTRADOR_ETAPA2](./BRAINSTORM_ORQUESTRADOR_ETAPA2.md), seção 3.4 e tabela de ordem (aprovado pelo Marcus em D-002); pedido de 23/11/2026 ("coloque no plano mostrar os subagentes que estão sendo usados") e a frase dele de que o Fluxo "serve só para ver os agentes e subagentes trabalhando" (memória `plano-mostrar-subagentes`) |
| **Vem de** | [MODELO_POR_WORKER](./DEFINE_MODELO_POR_WORKER.md), integrada em `feat/orquestrador-app` (commits `af12d9f`, `bb1f6bc`, `5041327`) |
| **Status** | Pronto para o design, com quatro perguntas ao Marcus marcadas (ver "Perguntas abertas"); o DESIGN segue com a recomendação de cada uma |
| **Clarity Score** | 13/15 |

---

## Problema

O Fluxo mostra só o orquestrador e os workers de uma task (`app/src/shared/fluxo.ts:79-118`). O que cada sessão faz por dentro não aparece:

1. **Subagente é invisível.** Quando o orquestrador ou um worker chama a ferramenta `Agent` (um revisor, um `Explore`, um `general-purpose` em segundo plano), o node da sessão continua igual. Numa sessão real do orquestrador de 23/11 houve três revisões em segundo plano de 5 a 20 minutos cada (`~/.claude/projects/C--Users-<usuario>-Documents-Projetos-orquestrador/d7f35633-…/subagents/*.meta.json`); no Fluxo, nada.
2. **O app nem pede os ganchos de subagente.** O `--settings` das sessões do app liga dez eventos (`app/src/shared/estadoPorGancho.ts:79-90`); `SubagentStart` e `SubagentStop` não estão entre eles.
3. **Ferramentas de subagente mexem no estado da sessão-pai.** Pela documentação, os ganchos de ferramenta disparados dentro de um subagente chegam com o `session_id` da sessão-pai e o campo `agent_id` (Passo 0 do DESIGN, fato F4). `efeitoDoGancho` não olha esse campo: um subagente em segundo plano que roda `Bash` depois de o orquestrador terminar o turno (`Stop`) põe a sessão de volta em "trabalhando" (`estadoPorGancho.ts:50-53`). Isso atrasa os avisos fixos, que só são digitados com a sessão parada, e o `worker esperar`. Não foi observado no app (não há registro dos ganchos recebidos), mas decorre da documentação e do código; o build confere no passo 0.

## Usuários

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Acompanha as tasks pelo Fluxo | Não vê quem está trabalhando de verdade dentro de cada sessão nem quanto tempo um revisor em segundo plano já leva |
| Orquestrador e workers (sessões do app) | Disparam subagentes | Nenhuma; só são observados. Não mudam de comportamento nem de skill |

---

## Objetivos

### MUST

| ID | Objetivo |
|---|---|
| M1 | **Os ganchos de subagente chegam ao app.** O `--settings` das sessões do app passa a ligar `SubagentStart` e `SubagentStop`, pelo mesmo `gancho.cjs` e canal de hoje |
| M2 | **Node filho ao vivo.** Até 2 s depois de um `SubagentStart` de uma sessão do app que está no Fluxo (orquestrador ou worker da task), aparece um node de subagente ligado por seta ao node dessa sessão. O node mostra o tipo (`agent_type`, ex.: `Explore`, `general-purpose`, `code-reviewer`), a descrição curta que o agente deu ao chamar a ferramenta (o `description` da chamada) e o estado "trabalhando" |
| M3 | **Fim ao vivo.** Até 2 s depois do `SubagentStop` daquele subagente (ligados pelo `agent_id`), o node passa a "terminou". Vale para subagente em primeiro plano e em segundo plano; o fim **não** é o `PostToolUse` da ferramenta `Agent`, que no segundo plano volta na hora com "async_launched" (Passo 0, F6) |
| M4 | **Paralelos são nodes separados.** Vários subagentes da mesma sessão rodando ao mesmo tempo, inclusive do mesmo tipo, viram nodes separados, cada um com a própria descrição, e cada um termina sozinho, na ordem em que de fato terminar |
| M5 | **Embaixo de quem disparou.** Subagente de um worker fica embaixo do node desse worker; do orquestrador, embaixo do orquestrador. Subagente disparado por outro subagente (`spawnDepth` 2) fica embaixo do subagente que o disparou, quando o app souber quem foi; senão, embaixo da sessão |
| M6 | **Reabrir o app mostra o que já aconteceu.** Com o app fechado e aberto de novo, os subagentes já terminados das sessões da task aparecem como "terminou", lidos da transcrição do Claude Code (pasta `subagents/` ao lado da transcrição da sessão). Um subagente que não terminou e cuja sessão não está mais aberta aparece como "interrompido", nunca como "trabalhando" |
| M7 | **Ferramenta de subagente não muda o estado da sessão-pai.** `PreToolUse`, `PostToolUse` e `PostToolUseFailure` com `agent_id` não mudam o estado da sessão. `PermissionRequest` e diálogos (`AskUserQuestion`, `ExitPlanMode`) com `agent_id` continuam pondo a sessão em "esperando você", porque quem responde é o Marcus no terminal da sessão |
| M8 | **Agentes internos ficam de fora.** `SubagentStop` sem `SubagentStart` correspondente, e eventos com `agent_type` vazio (agentes internos do Claude Code, como sugestão de prompt e `/btw`, pela documentação: Passo 0, F3), não criam node nem erro |
| M9 | **Sessão sem subagente e sessão do Orca não mudam.** O Fluxo de uma task cujas sessões não dispararam subagente, ou cujas sessões ainda vivem no Orca (sem ganchos), fica igual ao de hoje, sem erro e sem node vazio |
| M10 | **O Fluxo não fica poluído.** Uma sessão que dispara muitos subagentes não empurra o orquestrador e os workers para fora da tela nem gera dezenas de nodes soltos: os subagentes terminados e os que passam de um limite são recolhidos, conforme as perguntas Q1 e Q3 |
| M11 | **Nada se perde por tamanho.** Um `SubagentStop` com resposta final longa (o campo `last_assistant_message`) chega ao app: o canal recusa mensagens acima de 256 KiB (`app/src/main/canal/servidor.ts:6`), e o subagente não pode ficar preso em "trabalhando" por isso |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | Ao passar o mouse no node do subagente: tipo, descrição inteira, há quanto tempo começou e, terminado, quanto durou |
| S2 | Clicar no node do subagente abre a conversa da sessão que o disparou (o subagente não tem terminal próprio) |
| S3 | O node do subagente é menor que o de sessão e de outra cor de borda, para ler como "dentro de" e não como mais um worker |

### COULD

| ID | Objetivo |
|---|---|
| C1 | Modelo do subagente na dica (a transcrição grava `resolvedModel` e `pickedEffortModel`, Passo 0, F7). Fica para a frente 6 (tracker), que lê esses campos |
| C2 | Subagentes das sessões do Orca, lidos só da transcrição, sem ganchos. Fora desta frente pelo brainstorm (3.4) |

---

## Critérios de sucesso

| ID | Critério | Meta |
|---|---|---|
| SC1 | Tempo do gancho ao node (início e fim) | até 2 s |
| SC2 | Subagentes disparados por sessões do app numa task × nodes de subagente | 100% (fora os internos de M8 e os recolhidos de M10, que aparecem na contagem do grupo) |
| SC3 | Sessão-pai que terminou o turno com subagente em segundo plano rodando | continua "parado" no Fluxo e na lista enquanto o subagente trabalha (M7) |
| SC4 | Depois de reabrir o app | 0 subagentes em "trabalhando" sem sessão aberta |
| SC5 | Task sem subagentes e sessões do Orca | Fluxo idêntico ao de hoje (mesmos nodes e setas) |
| SC6 | Regressão | `npm run check` em `app/` e `npm run aceite:terminal` continuam passando |

---

## Testes de aceite

Todos podem falhar hoje: o app não pede `SubagentStart`/`SubagentStop` e o Fluxo não tem node de subagente.

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-S01 | Task confirmada, orquestrador num terminal do app | O Marcus pede ao orquestrador "use um subagente Explore para listar os arquivos de `app/src/shared`" | Até 2 s depois do início, o Fluxo tem um node "Explore" com a descrição que o orquestrador deu, estado "trabalhando", com seta saindo do node do orquestrador; quando o subagente termina, o node passa a "terminou" em até 2 s |
| AT-S02 | A mesma task | O orquestrador dispara, na mesma resposta, três subagentes `general-purpose` em segundo plano com descrições diferentes e durações diferentes (um rápido, dois lentos) | Três nodes separados, cada um com a sua descrição; o rápido vira "terminou" sozinho, os outros dois continuam "trabalhando" até cada um terminar; nenhum troca de descrição com outro |
| AT-S03 | Task com um worker aberto pelo app (`worker abrir`) | O brief do worker pede um subagente `Explore` | O node do subagente fica embaixo do node do worker, não do orquestrador |
| AT-S04 | AT-S02 concluído (três subagentes terminados) | Sair do app pelo ícone e abrir de novo, sem retomar nada | O Fluxo da task mostra os três subagentes como "terminou", embaixo do orquestrador (sessão encerrada), com as mesmas descrições |
| AT-S05 | Orquestrador com um subagente em segundo plano ainda rodando | Sair do app (o terminal morre) e abrir de novo | O subagente aparece como "interrompido", não como "trabalhando" |
| AT-S06 | Task cujas sessões vivem no Orca (sem ganchos do app), e outra task do app sem nenhum subagente | Abrir o Fluxo de cada uma | Os nodes e as setas são os mesmos de antes desta frente; nada de node vazio; nenhum erro no log do processo de fundo |
| AT-S07 | Orquestrador termina o turno (Stop) com um subagente em segundo plano que ainda vai rodar `Bash` e `Read` por mais 30 s | Olhar o node do orquestrador e a lista de conversas durante esses 30 s | O orquestrador fica "parado"; só o node do subagente fica "trabalhando". Um aviso fixo na fila do orquestrador é digitado nesse intervalo, como já acontece com a sessão parada (M7) |
| AT-S08 | Worker cujo subagente em primeiro plano pede permissão para um comando | O pedido aparece no terminal do worker | O worker fica "esperando você" (M7) e o subagente continua "trabalhando" |
| AT-S09 | Orquestrador que dispara 12 subagentes ao longo da task, com até 6 ao mesmo tempo | Abrir o Fluxo | O orquestrador e os workers continuam visíveis com o enquadramento automático (`fitView`); os subagentes terminados e os que passam do limite aparecem recolhidos num node de grupo com a contagem (regra de Q1 e Q3) |
| AT-S10 | Sessão do app em que o Marcus usa `/btw` ou recebe sugestão de prompt | Os agentes internos rodam | Nenhum node novo; nenhum erro (M8) |
| AT-S11 | Subagente cuja resposta final passa de 256 KiB (pedir a um subagente que devolva um texto muito longo) | O subagente termina | O node passa a "terminou" em até 2 s (M11) |
| AT-S12 | Subagente que dispara outro subagente | Os dois rodam | O neto aparece embaixo do filho (M5); se o app não souber o pai, embaixo da sessão, sem erro |
| AT-S13 | Testes de unidade com eventos de gancho gravados no passo 0 do build | `npm run check` | Cobrem: início e fim pareados por `agent_id`, fim fora de ordem, fim sem início ignorado, `agent_type` vazio ignorado, ferramenta com `agent_id` sem mudar estado, `PermissionRequest` com `agent_id` pondo "esperando" |

---

## Fora do escopo

- **Subagentes das sessões do Orca.** Pelo brainstorm (3.4), ficam sem isso: não têm ganchos do app. A transcrição deles tem a mesma pasta `subagents/`, então dá para fazer depois só pela transcrição (C2), sem "trabalhando" confiável.
- **Sessões fora de task** (conversa comum do app). O Fluxo é por task; os subagentes delas não aparecem em lugar nenhum nesta frente.
- **Ler o que o subagente está fazendo** (ferramentas, mensagens, a transcrição dele) ou abrir um terminal do subagente. O node só diz tipo, descrição e estado.
- **Parar, cancelar ou mandar mensagem a um subagente** pelo app.
- **Modelo, tokens e custo do subagente**: frente 6 (tracker), que lê os mesmos arquivos.
- **Mudar a skill `orq` ou o comportamento dos agentes.** Nada nesta frente muda o que o orquestrador ou os workers fazem.
- **Teammates** (agentes de equipe do Claude Code, `TeammateIdle`): não são usados pelo app.

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | O `SubagentStart` não traz a descrição; ela vem no `tool_input.description` do `PreToolUse` da ferramenta `Agent`, que não traz o `agent_id` (Passo 0, F1, F2, F5) | O app precisa ligar as duas pontas; o DESIGN usa o arquivo `agent-<agent_id>.meta.json` da transcrição, que tem `agentId`, `toolUseId` e `description` juntos (F7), com reserva pelo `PreToolUse` |
| Técnica | O `.meta.json` e o campo `spawnDepth`/`parentAgentId` não estão na documentação; foram vistos em 605 arquivos reais (Claude Code 2.1.331) | Formato interno, pode mudar com a versão: tudo que vem dele é opcional e cai para a reserva |
| Técnica | O gancho chega ao canal com limite de 256 KiB por mensagem (`servidor.ts:6`), e o `SubagentStop` traz a resposta final inteira | M11: o gancho corta esse campo antes de mandar, e há reserva pela transcrição |
| Técnica | O `gancho.cjs` tem 300 ms para sair (`app/scripts/gancho.cjs:6`) | Nada de leitura de arquivo no gancho; leitura só no processo de fundo |
| Processo | O arquivo do `--settings` é regravado quando o app abre (`app/src/main/index.ts:144`) e só vale para sessões abertas depois disso | Depois do build: reabrir o app; as sessões retomadas e as novas já recebem os ganchos novos. Não precisa reinstalar a skill (DESIGN, "Depois do build") |
| Processo | Build no `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e passo a passo de como conferir no app | - |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | App Electron com React em `app/` |
| **Camadas** | `app/scripts/gancho.cjs` → canal → `app/src/main/terminais/sessoesDoApp.ts` (`aplicarGancho`) → estado de subagentes por sessão → `Sessao.subagentes` no retrato → `app/src/shared/fluxo.ts` → `Fluxo.tsx` | Reserva e reabertura pela transcrição em `~/.claude/projects` |
| **KB** | Documentação atual do Claude Code via Context7 `/websites/code_claude` (hooks, sub-agents, settings, agent-sdk) | Fatos no Passo 0 do DESIGN |
| **Banco** | Nenhum | Nada novo no `sessoes.json` nem no registro da task |
| **Ordem de entrega** | Uma entrega só (app local) | - |
| **Dependências novas** | Nenhuma | - |

---

## Contrato de dados

### Inventário de origem

| Origem | Onde | O que traz |
|---|---|---|
| Gancho `SubagentStart` | stdin do `gancho.cjs` | `session_id`, `transcript_path`, `agent_id`, `agent_type` |
| Gancho `SubagentStop` | idem | os mesmos, mais `agent_transcript_path`, `last_assistant_message`, `stop_hook_active` |
| Gancho `PreToolUse` da ferramenta `Agent` | idem (já ligado com matcher `*`) | `tool_use_id`, `tool_input.description`, `tool_input.subagent_type` (ausente quando o agente usa o padrão; o `.meta.json` então diz `general-purpose` com `launchedWithDefaults`) |
| Ganchos de ferramenta dentro do subagente | idem | `agent_id`, `agent_type` além dos campos de hoje |
| Metadados do subagente | `<pasta da transcrição>/<session_id>/subagents/agent-<agent_id>.meta.json` | `agentType`, `description`, `toolUseId`, `spawnDepth`, `parentAgentId` (só no neto), `requestShape`, `finished` (só quando terminou) |

### Contrato entregue ao Fluxo (e à frente 6)

| Campo | Onde | Tipo | Valores |
|---|---|---|---|
| `subagentes` | `Sessao` (retrato) | lista | vazia para Orca e para sessão sem subagente |
| `id` | item | texto | o `agent_id` |
| `tipo` | item | texto | o `agent_type` |
| `descricao` | item | texto ou nulo | o `description` da chamada; nulo enquanto não se sabe |
| `estado` | item | texto | `trabalhando`, `terminou`, `interrompido` |
| `pai` | item | texto ou nulo | `agent_id` do subagente que o disparou |
| `inicio`, `fim` | item | ms ou nulo | quando o app viu o início e o fim |

### Atualidade, completude e linhagem

Ao vivo, o estado vem só dos ganchos. Ao abrir o app e quando uma sessão encerra, a lista é refeita da pasta `subagents/` da transcrição da sessão atual (`claudeSessionId`); a transcrição é a fonte da história e o gancho, a do "agora". Nada é gravado pelo app.

---

## Premissas

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-S1 | `SubagentStart`/`SubagentStop` existem, trazem `agent_id` e `agent_type`, e o `agent_id` liga início e fim | Não há como parear | [x] Documentação (Passo 0, F1, F3) |
| A-S2 | Ganchos de ferramenta dentro do subagente trazem `agent_id` | M7 não tem como separar | [x] Documentação (F4) |
| A-S3 | O fim do subagente em segundo plano é o `SubagentStop`, não o `PostToolUse` | M3 marcaria fim cedo | [x] Transcrição real: `toolUseResult.status = "async_launched"` em 662 chamadas (F6) |
| A-S4 | O `.meta.json` existe enquanto o subagente roda, com `description` e sem `finished` | A descrição ao vivo cai para a reserva | [~] 34 dos 605 arquivos não têm `finished` (subagentes interrompidos ou em curso), então ele é gravado antes do fim; o instante exato em relação ao `SubagentStart` não foi medido. Passo 0 do build mede |
| A-S5 | `SubagentStart` dispara para o `Agent` em primeiro e em segundo plano, nas sessões do app (Claude Code 2.1.331) | M2 cai | [ ] Documentado, não observado no app (o brief proíbe abrir sessão de agente). Passo 0 do build grava os eventos reais |
| A-S6 | Agentes de `Workflow` disparam `SubagentStart` | Ficam invisíveis (aceitável) ou viram dezenas de nodes (Q4) | [ ] Não documentado; a transcrição os guarda em `subagents/workflows/wf_*/` (29 arquivos vistos). Passo 0 do build confere |
| A-S7 | As sessões do app morrem quando o app sai (terminal próprio) | AT-S05 teria subagente vivo | [x] DESIGN_ORQUESTRADOR_TERMINAL (segundo plano: "Sair" encerra os terminais) |

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Três lacunas com arquivo e linha, uma delas um defeito latente de estado |
| Usuários | 3 | Marcus observa; sessões não mudam |
| Objetivos | 2 | Quatro escolhas de apresentação dependem do Marcus (Q1 a Q4) |
| Sucesso | 3 | Tempos e contagens conferíveis |
| Escopo | 2 | Workflows dependem de A-S6 e Q4 |
| **Total** | **13/15** | |

---

## Perguntas abertas

O DESIGN segue com a recomendação de cada uma; trocar a resposta muda só `app/src/shared/fluxo.ts` (Q1, Q3, Q4) ou o filtro de sessões (Q2).

**Q1. Por quanto tempo um subagente terminado fica visível?**
**Decidido pelo Marcus em 24/11/2026 (D-015): a recomendação.** subagente terminado fica no Fluxo por quanto tempo? Opções: (a) sempre, um node por subagente, enquanto a task existir; (b) os 3 terminados mais recentes de cada sessão ficam como node e os demais viram um node "N terminados" embaixo da sessão; (c) somem 10 minutos depois de terminar. Recomendação: (b), porque mostra o que acabou de acontecer sem acumular dezenas de nodes numa task longa, e nada some de vez.

**Q2. Subagentes de quem?**
**Decidido pelo Marcus em 24/11/2026 (D-015): a recomendação.** mostrar os subagentes do orquestrador e dos workers, ou só de um deles? Opções: (a) dos dois; (b) só dos workers; (c) só do orquestrador. Recomendação: (a), pela frase "ver os agentes e subagentes trabalhando" e porque as revisões em segundo plano costumam ser do orquestrador, e os `Explore` e revisores, dos workers.

**Q3. Agrupar quando há muitos ao mesmo tempo?**
**Decidido pelo Marcus em 24/11/2026 (D-015): a recomendação.** quando uma sessão tem muitos subagentes trabalhando ao mesmo tempo, agrupar a partir de quantos? Opções: (a) até 4 trabalhando como nodes, do 5º em diante um node "+N trabalhando" com os tipos na dica; (b) sem limite, um node para cada; (c) sempre um node só por sessão, "N subagentes", com a lista na dica. Recomendação: (a): 4 nodes de 200 px cabem embaixo de um worker sem empurrar os vizinhos, e o grupo ainda mostra que há gente trabalhando.

**Q4. Agentes de `Workflow`.**
**Decidido pelo Marcus em 24/11/2026 (D-015): a recomendação.** se o passo 0 do build confirmar que os agentes de um `Workflow` disparam `SubagentStart`, como mostrar? Opções: (a) um node por workflow, "workflow · N agentes, M trabalhando"; (b) cada agente como subagente comum, sujeito ao grupo de Q3; (c) não mostrar. Recomendação: (a), porque um workflow abre muitos agentes de uma vez e o Marcus quer ver que há trabalho, não cada um. Se o passo 0 mostrar que não disparam, a pergunta cai e fica para quando o app ler a transcrição.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 24/11/2026 | Claude (worker) | Versão inicial, com as provas da documentação e das transcrições reais |

## Próximo passo

As quatro perguntas ao Marcus (pelo orquestrador); depois, [DESIGN_SUBAGENTES_NO_FLUXO](./DESIGN_SUBAGENTES_NO_FLUXO.md), escrito junto, segue para o build com as respostas.
