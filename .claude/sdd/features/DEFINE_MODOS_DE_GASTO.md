# DEFINE: Modos de gasto na nova conversa (U1 e U4)

> Ao abrir uma conversa no app, o Marcus escolhe **Ultra Econômico**, **Econômico**, **Padrão**, **Máximo** ou **All In** (do mais barato ao mais caro; eram três até a versão 1.1). O modo fica gravado na conversa, abre (e reabre) o orquestrador no modelo e effort do perfil, aparece no Fluxo, no Quadro e na lista, e pode ser trocado no meio da conversa com aviso ao orquestrador. Unidades U1 e U4 do [BRAINSTORM_MODOS_DE_GASTO](./BRAINSTORM_MODOS_DE_GASTO.md); a U3 (a skill `orq` seguir o perfil nos workers) vem depois, por `/slice`.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | MODOS_DE_GASTO |
| **Data** | 24/11/2026 |
| **Versão** | 2.0: cinco modos (origem: task dois-modos-de-gasto-extremos, D-002 a D-004, de 24/11/2026). O All In de antes passa a se chamar Máximo, com o mesmo perfil; Ultra Econômico e o All In novo entram nas pontas |
| **Autor** | Claude (worker da task `modo-de-esforco-e-gasto-na-nova-conversa`) |
| **Origem** | [BRAINSTORM_MODOS_DE_GASTO](./BRAINSTORM_MODOS_DE_GASTO.md), unidades U1 e U4, com as respostas do Marcus em D-002 a D-008 e a D-009 (Codex no mecânico do Econômico), todas de 24/11/2026, e as premissas conferidas em `.claude/orq/tasks/modo-de-esforco-e-gasto-na-nova-conversa/premissas.md` |
| **Vem de** | [MODELO_POR_WORKER](./DEFINE_MODELO_POR_WORKER.md) (`--model`/`--effort` na linha do `claude`, `@shared/modelos`) e [TRACKER_DE_USO](./DEFINE_TRACKER_DE_USO.md) (cota de 5 horas e semanal) |
| **Status** | Pronto para o design (escrito junto: [DESIGN_MODOS_DE_GASTO](./DESIGN_MODOS_DE_GASTO.md)) |
| **Clarity Score** | 15/15 |

---

## Problema

1. **Não há como dizer quanto gastar ao abrir uma conversa.** A janela Nova conversa só tem projeto e pedido (`app/src/renderer/src/componentes/NovaConversa.tsx:77`, `:101-113`), e o IPC `conversa.nova` só leva `projetoId`, `pedido` e `anexos` (`app/src/main/ipc.ts:102-107`).
2. **O orquestrador sempre abre no padrão do Claude Code.** `novaConversa`, `retomarConversa` e `trazerDoOrca` passam `PADRAO = { modelo: null, effort: null }` (`app/src/main/terminais/sessoesDoApp.ts:428`, `:714`, `:739`, `:758`, `:794`); vale o `settings.json` do Marcus, que hoje dá Opus 5.5 `medium` (transcrição da `C-05dd1a`, 38 respostas). Como o `--effort` não persiste no `--resume` (A-M9 do `DEFINE_MODELO_POR_WORKER`), qualquer escolha feita só na abertura se perderia ao retomar.
3. **O Marcus não vê em que modo, modelo e effort a conversa roda.** O node do orquestrador no Fluxo tem título fixo "Orquestrador" (`app/src/shared/fluxo.ts:244`); o cartão do Quadro e a linha da lista não dizem nada sobre gasto.
4. **Trocar no meio exige pedir na conversa.** Não há onde trocar nem aviso fixo para o orquestrador; digitar `/effort` no terminal grava o nível como padrão no `settings.json` do Marcus (premissa 4), que é o efeito que ele não quer.

O gasto pesa nos workers: eles são 62% a 78% do custo em cinco tasks recentes (premissa 6). Por isso o modo vale para orquestrador **e** workers (D-002). Esta entrega faz a parte do app (gravar, abrir o orquestrador no perfil, mostrar, trocar e avisar); a escolha do modelo e do effort de cada worker dentro do perfil é texto da skill `orq`, na U3.

## Usuários

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Abre conversas pelo app e acompanha pelo Quadro, pelo Fluxo e pela lista | Não escolhe nem vê o gasto de cada conversa |
| Orquestrador (skill `orq`, num terminal do app) | Conduz a conversa e abre os workers | Não sabe em que modo a conversa está, nem quando o Marcus muda |

---

## Perfis (D-003, com a D-009; cinco modos na versão 2.0)

Fonte única no app: `app/src/shared/gasto.ts` (DESIGN, Decisão 73). Nesta entrega o app **aplica** só a linha do orquestrador; as linhas dos workers são o contrato que a U3 escreve na skill e que a janela mostra como resumo.

Versão 2.0 (task dois-modos-de-gasto-extremos, D-002 a D-004, de 24/11/2026): ordem e nomes são a D-002 da task; o Ultra Econômico é a D-003 dela e o All In novo, a D-004. O **Máximo** é o perfil que até a 1.1 se chamava All In, sem mudança; o valor `all-in` passa a ser o novo extremo (nenhuma conversa gravada tinha `gasto` ainda, então não há migração).

| Item | Ultra Econômico | Econômico | Padrão (= hoje) | Máximo | All In |
|---|---|---|---|---|---|
| Orquestrador | **Sonnet 5.5** `medium` | Opus 5.5 `low` | Opus 5.5 `medium` | Opus 5.5 `high` | Opus 5.5 `xhigh` |
| Build de código | Opus 5.5 `low` | Opus 5.5 `medium` | Opus 5.5 `high` (`xhigh` em risco) | Opus 5.5 `xhigh` | Opus 5.5 `max` |
| Julgamento (SDD, revisor, avaliador, leitor de premissa) | Sonnet 5.5 `medium` | Sonnet 5.5 `high` | Opus 5.5 `high` | Fable 5.2 `high` | Fable 5.2 `xhigh` |
| Levantar fatos | Haiku 5.5 `low` | Haiku 5.5 `low` | Sonnet 5.5 `medium` (Haiku 5.5 `low` em volume) | Sonnet 5.5 `high` | Opus 5.5 `high` |
| Mecânico com checagem | **Codex** (sem modelo nem effort) | **Codex** (`--agente codex`, sem modelo nem effort; D-009) | Sonnet 5.5 `medium` (Codex opcional) | Sonnet 5.5 `high` (Codex opcional) | Sonnet 5.5 `high` (Codex opcional) |
| Fable 5.2 | Nunca | Nunca | Só após duas devoluções ou revisão final de risco | Liberado para julgamento e revisão final | Liberado para julgamento e revisão final |

O Ultra Econômico é o único modo com o orquestrador fora do Opus. Os níveis `xhigh` e `max` valem para Opus 5.5, Sonnet 5.5, Haiku 5.5 e Fable 5.2 (documentação do Claude Code, "Adjust effort level", conferida em 24/11/2026).

Sair do perfil (D-004): um degrau acima (um effort a mais, ou Sonnet→Opus), com motivo; Fable nunca no Ultra Econômico nem no Econômico. É regra da skill; o app não recusa.

O build continua no Opus 5.5 em todos os modos (regra do Marcus); o Codex entra só no mecânico do Ultra Econômico e do Econômico (D-009) e abre no modelo e effort padrão dele, porque o app recusa modelo/effort no Codex até a frente 7 (`RECUSA_DO_CODEX_COM_MODELO`, `app/src/main/canal/workers.ts:107-108`).

---

## Objetivos

### MUST

U1 — escolher, gravar, aplicar ao orquestrador e mostrar:

| ID | Objetivo |
|---|---|
| M1 | **Seletor na janela.** A janela Nova conversa tem a escolha Ultra Econômico / Econômico / Padrão / Máximo / All In (nessa ordem), com **Padrão marcado toda vez que a janela abre** (D-008), e mostra abaixo um resumo do perfil escolhido (orquestrador e workers, tirado da tabela de `gasto.ts`); no Ultra Econômico e no Econômico o resumo diz "mecânico Codex" (D-009) |
| M2 | **Cota ao lado do seletor** (D-006). A janela mostra a cota de 5 horas e semanal do Claude e do Codex (o Econômico usa o Codex, D-009) com o mesmo dado e o mesmo texto dos chips da faixa de baixo (`ChipDeCota`, `app/src/renderer/src/App.tsx:16`), inclusive "sem dado" quando não há leitura. Nenhuma sugestão de modo |
| M3 | **Gravado na conversa.** Ao abrir pelo app, o `C-xxxxxx.json` da conversa ganha `gasto` (`ultra-economico`, `economico`, `padrao`, `maximo` ou `all-in`) e `gastoAvisado` com o mesmo valor, gravados antes de o processo do orquestrador abrir. O nome do campo é `gasto`, nunca `modo` (reservado pela fila, frente 5) |
| M4 | **Valor fora da lista é recusado** antes de gravar qualquer coisa (pedido, anexos, conversa, catálogo, worktree, processo), com mensagem que lista os cinco valores. Sem `gasto` no pedido do IPC, vale `padrao` |
| M5 | **Frase na linha de abertura.** A linha que abre o orquestrador ganha, logo antes de "Leia o pedido", a frase `Modo de gasto: <Rótulo> (gasto=<valor>).` (ex.: `Modo de gasto: Econômico (gasto=economico).`). É o que a skill lê na U3 |
| M6 | **Orquestrador aberto no perfil.** O `claude` do orquestrador abre com `--model` e `--effort` do perfil (`claude-sonnet-5-5` `medium` no Ultra Econômico; `claude-opus-5-5` com `low`, `medium`, `high` e `xhigh` nos outros), depois dos argumentos extras da preferência `argumentosDoAgente` (vale o último, como nos workers). No Padrão o app passa os dois explicitamente (Decisão 74) |
| M7 | **Catálogo guarda o que abriu.** A sessão do orquestrador no catálogo (`sessoes.json`) guarda `gasto`, `modelo` e `effort` com que o processo atual abriu |
| M8 | **Retomar abre no modo atual da conversa.** "Retomar" no cabeçalho, "Retomar o orquestrador" no painel da task e "Trazer para o app" de uma sessão do Orca ligada a uma conversa leem o `gasto` atual do `C-xxxxxx.json` e abrem com `--model`/`--effort` do perfil dele; o catálogo passa a guardar esse gasto, modelo e effort. Conversa sem `gasto` retoma como hoje, sem `--model` nem `--effort` |
| M9 | **Node do orquestrador no Fluxo** (D-007). O título passa a ser `<Rótulo do modo> · <modelo> · <effort>` do processo do orquestrador (ex.: "Econômico · Opus 5.5 · low"); a dica diz o modo, o id do modelo e o effort. Se o modo da conversa foi trocado e o processo ainda roda no anterior, a dica diz "abriu em <modo antigo>; passa a <modo novo> quando for retomado". Conversa sem modo: título "Orquestrador", como hoje |
| M10 | **Etiqueta no Quadro** (D-007). O cartão da task mostra a etiqueta do modo da conversa dela; o cartão "ainda sem task" também |
| M11 | **Etiqueta na lista** (D-007). A linha do orquestrador da conversa na lista lateral mostra a etiqueta do modo |
| M12 | **Conversas sem modo** (D-008). Conversas e sessões de antes da feature, abertas pelo Orca ou trazidas do Orca sem `gasto` aparecem sem etiqueta, com o node "Orquestrador", e abrem e retomam como hoje, sem erro |
| M13 | **Caminho do Orca.** Sem os terminais do app (a conversa abre no Orca), a janela não mostra o seletor e diz que a conversa abre sem modo; nada de `gasto` é gravado (YAGNI do brainstorm: o Orca está saindo) |
| M14 | **Subagentes livres** (D-008). O app não define `CLAUDE_CODE_SUBAGENT_MODEL` nem `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`; subagentes seguem o modelo do cabeçalho deles |

U4 — trocar no meio:

| ID | Objetivo |
|---|---|
| M15 | **Seletor no cabeçalho da conversa** (D-005). No cabeçalho da conversa do orquestrador de uma conversa aberta no app (viva ou encerrada), um seletor mostra o modo atual e troca para outro. Conversa sem modo mostra "sem modo" até o Marcus escolher um |
| M16 | **A troca grava.** Trocar grava `gasto` e `gastoTrocadoEm` no `C-xxxxxx.json`. Escolher o modo que já está é recusado ("a conversa já está neste modo"); valor fora da lista é recusado; conversa que não foi aberta no app (sem `claudeSessionId`) é recusada |
| M17 | **Aviso ao orquestrador.** Depois de gravar, o app digita no terminal do orquestrador da conversa a linha fixa `O Marcus trocou o modo de gasto da conversa C-xxxxxx para <Rótulo> (gasto=<valor>). Abra os próximos workers no perfil deste modo; os que já estão abertos seguem como estão.`, só com ele parado (mesma regra de `digitarAviso`). Entregue, `gastoAvisado` passa a ser o modo novo |
| M18 | **Aviso pendente sai sozinho.** Com o orquestrador trabalhando, com pedido aberto ou fechado, o aviso fica pendente (`gasto` diferente de `gastoAvisado`) e o app tenta de novo a cada ciclo, no máximo a cada 15 s, até entregar, inclusive depois de o orquestrador ser retomado. Se o Marcus voltar ao modo anterior antes da entrega, nenhum aviso sai |
| M19 | **O orquestrador vivo não troca de modelo.** O app não digita `/model` nem `/effort` (D-005; premissa 4); o processo vivo continua no modelo e effort em que abriu, e passa ao perfil novo só quando for retomado (M8). Os workers já abertos não mudam |
| M20 | **O Marcus vê o resultado da troca.** Depois de trocar, um aviso na tela diz "o orquestrador foi avisado" ou "o aviso sai quando ele parar"; enquanto o aviso estiver pendente, o cabeçalho mostra "aviso na fila" ao lado do seletor |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | O resumo do perfil na janela (M1) cabe numa linha e usa os mesmos rótulos curtos do node do worker ("Opus 5.5", "low") |
| S2 | A etiqueta do modo usa a mesma cor nos três lugares (Quadro, lista, cabeçalho) e uma cor por modo |

### COULD

| ID | Objetivo |
|---|---|
| C1 | Custo da task ao lado do modo no painel, para comparar modos depois. Fica fora: D-006 não pediu, e o painel já mostra o consumo |

---

## Critérios de sucesso

| ID | Critério | Meta |
|---|---|---|
| SC1 | Orquestrador aberto em cada modo | 100% das linhas `"type":"assistant"` da transcrição principal do orquestrador (fora `<synthetic>`) com `message.model` e `effort` iguais aos do perfil (`claude-sonnet-5-5` no Ultra Econômico, `claude-opus-5-5` nos outros) |
| SC2 | Orquestrador retomado depois de sair do app | A primeira resposta depois da retomada com o modelo e o `effort` do modo atual da conversa (o novo, se foi trocado) |
| SC3 | Etiqueta e node depois de abrir ou trocar | Até 2 s no Fluxo, no Quadro, na lista e no cabeçalho |
| SC4 | Valor de `gasto` inválido (abrir ou trocar) | 0 arquivos gravados, 0 terminais abertos |
| SC5 | Dados antigos | Todas as conversas e sessões já gravadas do Marcus aparecem como antes, sem etiqueta, e retomam sem `--model`/`--effort`; 0 erros |
| SC6 | Aviso de troca | Entregue uma vez só, no orquestrador parado, em até 15 s depois de ele parar |
| SC7 | Regressão | `npm run check` em `app/`, `node --test` em `plugin/skill/orq/scripts` e `npm run aceite:terminal` continuam passando |

---

## Testes de aceite

Todos falham hoje: a janela não tem seletor, o IPC não leva `gasto`, o orquestrador abre com `PADRAO` e nenhum lugar mostra modo.

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-G01 | App com os terminais do app, projeto com a pasta existente | Abrir a janela Nova conversa (Ctrl+N) duas vezes, trocando para All In na primeira e fechando sem abrir | Nas duas vezes a janela abre com **Padrão** marcado; o resumo abaixo do seletor muda ao trocar a opção (M1) |
| AT-G02 | Tracker de uso com leitura da cota do Claude e do Codex | Abrir a janela Nova conversa | Ao lado do seletor aparecem "Claude 5h <x>% sem. <y>%" e o chip do Codex, com os mesmos valores dos chips da faixa de baixo; sem leitura, o mesmo "sem dado" da faixa; nenhuma sugestão de modo (M2) |
| AT-G03 | Janela aberta | Escolher Econômico, escrever um pedido e "Abrir conversa" | O `C-xxxxxx.json` novo tem `gasto: "economico"` e `gastoAvisado: "economico"`; a linha do `claude` do orquestrador tem `--model claude-opus-5-5 --effort low` depois dos argumentos extras e antes do pedido; o pedido contém `Modo de gasto: Econômico (gasto=economico).` antes de "Leia o pedido"; a sessão do catálogo tem `gasto: economico`, `modelo: claude-opus-5-5`, `effort: low` (M3, M5, M6, M7) |
| AT-G04 | A conversa de AT-G03, orquestrador já respondeu | Ler a transcrição principal do orquestrador em `~/.claude/projects` | Toda linha `"type":"assistant"` (fora `<synthetic>`) tem `message.model = claude-opus-5-5` e `effort = low` (SC1) |
| AT-G05 | Janela aberta | Abrir uma conversa em cada um dos outros modos | Ultra Econômico: `--model claude-sonnet-5-5 --effort medium`, frase `Modo de gasto: Ultra Econômico (gasto=ultra-economico).`, e a retomada repete os dois; Padrão: `--model claude-opus-5-5 --effort medium`, frase `Modo de gasto: Padrão (gasto=padrao).`; Máximo: `--effort high`, frase `Modo de gasto: Máximo (gasto=maximo).`; All In: `--effort xhigh`, frase `Modo de gasto: All In (gasto=all-in).` (M5, M6) |
| AT-G06 | Motor do app | `novaConversa` com `gasto` `"economico "`, `"ECONOMICO"`, `"modo"`, `""` e `42`, pelo IPC e direto no motor | Recusado com a mensagem que lista `ultra-economico, economico, padrao, maximo, all-in`; nenhum `.md`, `.json`, anexo, worktree, registro de catálogo ou processo novo (M4, SC4) |
| AT-G07 | Motor do app | `novaConversa` sem `gasto` (chamada antiga, como o aceite AT-T01) | Abre em Padrão: `gasto: "padrao"` no JSON e `--effort medium` na linha (M4) |
| AT-G08 | Preferência `argumentosDoAgente` = `["--effort", "max"]` | Abrir uma conversa em Econômico | O `--effort low` vem depois do `--effort max` da preferência (M6) |
| AT-G09 | Conversa Econômica (AT-G03), orquestrador parado | Sair do app pelo ícone, abrir de novo, "Retomar" no cabeçalho e mandar uma mensagem curta | A linha tem `--resume <id> … --model claude-opus-5-5 --effort low`; a resposta nova na mesma transcrição tem `effort = low`; o node continua "Econômico · Opus 5.5 · low" (M8, SC2) |
| AT-G10 | Task cuja conversa (com `gasto: all-in`) não está em terminal vivo | "Retomar o orquestrador" no painel da task, pelo terminal antigo e, apagando o registro do catálogo, por um terminal novo | Nos dois caminhos de `retomarConversa` a linha tem `--model claude-opus-5-5 --effort xhigh` e o catálogo guarda `gasto: all-in` (M8) |
| AT-G11 | Sessão do Orca de uma conversa `orq` com `gasto: padrao` no JSON, e outra sem `gasto` | "Trazer para o app" | A primeira retoma com `--model claude-opus-5-5 --effort medium`; a segunda sem `--model` nem `--effort`, como hoje (M8, M12) |
| AT-G12 | Conversa Econômica com task confirmada | Abrir o Fluxo da task e passar o mouse no node do orquestrador | Título "Econômico · Opus 5.5 · low"; a dica tem "modo Econômico", `claude-opus-5-5` e "effort low"; o texto continua sendo a estratégia (M9) |
| AT-G13 | A mesma conversa, com task e uma segunda conversa ainda sem task | Abrir o Quadro e a lista de conversas | O cartão da task e o cartão "ainda sem task" mostram a etiqueta "Econômico" (ou a do modo da outra conversa); a linha do orquestrador na lista mostra a mesma etiqueta (M10, M11) |
| AT-G14 | `sessoes.json` real do Marcus e as conversas `C-*.json` já gravadas (nenhuma com `gasto`) | Abrir o app da versão nova, abrir Quadro, lista e Fluxo de uma task antiga, e "Retomar" um orquestrador antigo | Nenhuma etiqueta de modo, node "Orquestrador", seletor do cabeçalho em "sem modo"; a retomada sai sem `--model` nem `--effort`; nada quebra (M12, SC5) |
| AT-G15 | App sem os terminais do app (Orca aberto) | Abrir a janela Nova conversa e abrir uma conversa | A janela não mostra o seletor e diz que pelo Orca a conversa abre sem modo; o `C-xxxxxx.json` não tem `gasto` (M13) |
| AT-G16 | Conversa aberta pelo app | Ler o ambiente que o gerente passa ao processo do orquestrador | Nenhuma variável `CLAUDE_CODE_SUBAGENT_MODEL*`, mesmo com ela definida no ambiente do app (M14) |
| AT-G17 | Conversa Padrão com task confirmada, orquestrador parado | No cabeçalho da conversa, trocar para Econômico | O JSON passa a ter `gasto: "economico"` e `gastoTrocadoEm`; o terminal do orquestrador recebe a linha fixa de M17 uma vez; `gastoAvisado` vira `economico`; o aviso na tela diz que o orquestrador foi avisado; Quadro, lista e cabeçalho mostram "Econômico"; o título do node junta o modo **da conversa** e o modelo/effort **do processo**, "Econômico · Opus 5.5 · medium", e a dica diz "abriu em Padrão; passa a Econômico quando for retomado" (M15, M16, M17, M9) |
| AT-G18 | Conversa Padrão, orquestrador trabalhando | Trocar para Máximo | Gravado na hora; nenhum texto digitado enquanto ele trabalha; o cabeçalho mostra "aviso na fila"; quando ele para, a linha fixa sai uma vez em até 15 s e "aviso na fila" some (M18, M20, SC6) |
| AT-G19 | Conversa Padrão, orquestrador trabalhando | Trocar para Econômico e, antes de ele parar, de volta para Padrão | Nenhum aviso é digitado; `gastoAvisado` continua `padrao` (M18) |
| AT-G20 | Conversa trocada para Econômico com o orquestrador fechado (app saiu) | Abrir o app e "Retomar" o orquestrador | Ele abre com `--effort low`; quando para pela primeira vez, recebe o aviso de troca (M8, M18) |
| AT-G21 | Conversa Econômica | Trocar para Econômico (o mesmo); chamar o IPC com `gasto: "turbo"`; chamar com uma conversa aberta pelo Orca (sem `claudeSessionId`) | As três recusadas com a mensagem; o JSON não muda; nada é digitado (M16) |
| AT-G22 | Conversa Padrão com um worker aberto em Opus 5.5 `high`, orquestrador parado | Trocar para Econômico | O terminal do orquestrador não recebe `/model` nem `/effort`; a linha do processo do orquestrador e a do worker não mudam (nenhum processo reaberto); a transcrição do orquestrador continua com `effort = medium` na próxima resposta (M19) |
| AT-G23 | Conversa antiga, sem `gasto`, aberta no app | No cabeçalho, escolher Padrão em "sem modo" | Grava `gasto: padrao`, avisa o orquestrador e a etiqueta "Padrão" aparece; na próxima retomada ele abre com `--effort medium` (M15, M8) |
| AT-G24 | Tabela `PERFIS` de `gasto.ts` e a janela Nova conversa | Ler o mecânico dos cinco perfis; na janela, marcar Ultra Econômico e Econômico | Ultra Econômico e Econômico: destino `{ agente: 'codex' }`, sem modelo nem effort; Padrão, Máximo e All In: `{ agente: 'claude', modelo: 'claude-sonnet-5-5' }` com `medium`, `high` e `high`; o build dos cinco continua `claude-opus-5-5`; o resumo dos dois econômicos na janela diz "mecânico Codex" e não cita Sonnet no mecânico (M1, D-009) |

---

## Requisitos da U3 (registrados aqui, construídos por `/slice`)

A U3 é só texto da skill `orq` (`SKILL.md` e `references/contrato-worker.md`) e vem depois desta entrega integrada, com "Instalar a skill". Ela consome o contrato desta entrega (frase de abertura, aviso de troca, `gasto` no `C-xxxxxx.json`, tabela `PERFIS`).

| ID | Requisito | Origem |
|---|---|---|
| U3-R1 | O orquestrador sabe o modo pela frase da linha de abertura, pelo aviso de troca e, na dúvida (retomada sem aviso), pelo `gasto` do `C-xxxxxx.json` | D-005, D-008 |
| U3-R2 | Cada worker do Claude abre no ponto de partida do modo para o tipo de trabalho (tabela "Perfis"), e o motivo do worker cita o modo | D-003 |
| U3-R3 | Sair do perfil só um degrau acima (um effort a mais, ou Sonnet→Opus), com o motivo dizendo por quê | D-004 |
| U3-R4 | Fable 5.2 nunca no Ultra Econômico nem no Econômico, nem subindo degrau | D-004; D-003 da task dois-modos-de-gasto-extremos |
| U3-R5 | **Em conversa Ultra Econômica ou Econômica, trabalho mecânico com padrão dado e checagem que pega erro abre com `orq.mjs worker abrir --agente codex`, sem `--modelo`, `--effort` nem `--motivo-modelo`** (o app recusa os três no Codex). No Padrão, no Máximo e no All In o Codex continua opcional, a critério do orquestrador | D-009 |
| U3-R6 | Build de código continua no `claude-opus-5-5` em todos os modos; o Codex não recebe build | Regra do Marcus, D-003 |
| U3-R7 | A tabela que a skill escreve é a mesma de `PERFIS` (`app/src/shared/gasto.ts`), com o destino Codex no mecânico do Ultra Econômico e do Econômico | Decisões 73 e 85 do DESIGN |

Ponto que a U3 precisa fechar com o Marcus antes de escrever: o que o orquestrador faz se o `codex` não abrir (o app recusa com "não achei o codex"; hoje ele está instalado nesta máquina): cair para Sonnet 5.5 `low` com nota, ou subir uma decisão.

## Fora do escopo

- **U3: a skill `orq` seguir o perfil nos workers**, com os requisitos U3-R1 a U3-R7 acima. Vem por `/slice` depois desta entrega integrada, com "Instalar a skill".
- **U2: o app recusar worker acima do perfil** (D-004: é regra da skill).
- **Escritores ao mesmo tempo, rodadas de revisão e fila/paralelo por modo** (D-002).
- **Trocar o modelo ou o effort do orquestrador vivo** (`/model`, `/effort` digitados) (D-005, premissa 4).
- **Forçar o modelo dos subagentes** (D-008).
- **Sugerir modo pela cota** (D-006) e **orçamento em dinheiro ou tokens**.
- **Modo para conversa aberta pelo Orca** e **modelo/effort do Codex** (frente 7). Usar o Codex no mecânico do Econômico entra (D-009, U3-R5); escolher o modelo dele, não.
- **Lembrar o último modo** ou **modo por projeto** (D-008: sempre Padrão).
- **Modo por task** (D-008: vale para a conversa inteira).

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | Ordem de resolução do effort: `CLAUDE_CODE_EFFORT_LEVEL` > nível escolhido na sessão (`/effort`) > `--effort` > `modelSettings`/`effortLevel` > padrão do modelo (premissa 2) | O `--effort` do app vence o `settings.json`. A variável não chega aos terminais do app (`FORA_DO_AMBIENTE`, `app/src/main/terminais/gerente.ts:42`). Um `/effort` digitado pelo Marcus no terminal vence o modo até a retomada, e grava o padrão dele (premissa 4) |
| Técnica | `--effort` não persiste no `--resume` (A-M9) | Toda abertura e retomada do orquestrador com modo repassa os dois flags (M8) |
| Técnica | Texto na linha de comando só de listas fixas (`SEGURO_NA_LINHA_DE_COMANDO`) | `gasto`, modelo e effort saem de listas fechadas em `@shared`; a frase de abertura só usa o rótulo e o valor da lista |
| Técnica | `registrarConversa` mescla campos no JSON existente (`plugin/skill/orq/scripts/registro.mjs:452-461`) | `gasto`, `gastoAvisado` e `gastoTrocadoEm` entram sem mudar o formato nem o `registro.mjs`; leitores antigos ignoram |
| Técnica | Aviso fixo só com o orquestrador parado, pronto e sem rascunho (`digitarAviso`, `sessoesDoApp.ts:606-617`) | O aviso de troca pode atrasar; fica pendente e é reenviado (M18) |
| Técnica | O node tem largura fixa de 240 px (`fluxo.ts:38`) | O título usa rótulos curtos ("Econômico · Opus 5.5 · low"); o resto vai na dica |
| Processo | Nada muda em `plugin/skill/orq/` nesta entrega | Não precisa "Instalar a skill"; a skill antiga ignora a frase e o aviso até a U3 |
| Processo | Build no `claude-opus-5-5`, em `feat/orquestrador-app`, com typecheck e passo a passo no app | - |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | App Electron com React em `app/` |
| **Camadas** | `app/src/shared/gasto.ts` (perfis) → janela `NovaConversa.tsx` → preload/IPC → motor `estado.ts` → `sessoesDoApp.ts` (gravação, linha do `claude`, catálogo, retomadas) → `registro/projetos.ts` (leitura das conversas, cartões, vínculos) → `fluxo.ts`, `Quadro.tsx`, `LinhaDaSessao.tsx`, `ConversaNoTerminal.tsx` (exibição e troca) → `registro/gasto.ts` (troca e aviso) | Detalhe no DESIGN |
| **KB** | Documentação do Claude Code (Context7 `/websites/code_claude`), conferida em `premissas.md` | - |
| **Banco** | Nenhum | Campos novos no `C-xxxxxx.json` e no `sessoes.json` |
| **Dependências novas** | Nenhuma | - |

---

## Contrato de dados

### Inventário de origem

| Origem | Onde | Situação hoje |
|---|---|---|
| Arquivo da conversa | `<projeto>/.claude/orq/conversas/C-xxxxxx.json` | `agente`, `origem`, `claudeSessionId`, `terminalApp`, `branch`, `worktree`, `branchBase`; sem `gasto` |
| Catálogo de sessões | `%APPDATA%\orquestrador-app\sessoes.json` | Orquestradores sem `modelo` nem `effort` |
| Linha de abertura | `pedidoDeAbertura` (`app/src/main/orca/envio.ts:184-192`) | Sem frase de modo |
| Transcrição do orquestrador | `~/.claude/projects/<pasta>/<claudeSessionId>.jsonl` | `message.model` e `effort` em cada resposta (A-M7, A-M10) |

### Contrato (entregue à U3)

| Campo | Onde | Tipo | Valores |
|---|---|---|---|
| `gasto` | `C-xxxxxx.json` | texto, opcional | `ultra-economico`, `economico`, `padrao`, `maximo`, `all-in`; ausente = conversa sem modo (antiga, do Orca ou trazida). **Fonte da verdade do modo atual** |
| `gastoAvisado` | `C-xxxxxx.json` | texto, opcional | O último modo que o orquestrador ficou sabendo (pela linha de abertura ou pelo aviso). Diferente de `gasto` = aviso pendente |
| `gastoTrocadoEm` | `C-xxxxxx.json` | texto ISO, opcional | Quando o Marcus trocou pela última vez; ausente se nunca trocou |
| Frase de abertura | linha do `claude` do orquestrador | texto | `Modo de gasto: <Ultra Econômico\|Econômico\|Padrão\|Máximo\|All In> (gasto=<valor>).`, logo antes de "Leia o pedido" |
| Aviso de troca | digitado no orquestrador parado | texto | `O Marcus trocou o modo de gasto da conversa C-xxxxxx para <Rótulo> (gasto=<valor>). Abra os próximos workers no perfil deste modo; os que já estão abertos seguem como estão.` |
| `gasto`, `modelo`, `effort` | sessão do orquestrador no catálogo | texto ou nulo, opcional | O modo, o id do modelo e o nível com que o processo atual abriu; ausente = padrão do Claude Code |
| Perfis | `app/src/shared/gasto.ts` | constante | A tabela "Perfis" acima; cada tipo de trabalho tem um destino: Claude com modelo e effort, ou Codex sem os dois (D-009). A U3 escreve a mesma tabela em `contrato-worker.md` |

### Atualidade, completude e linhagem

O `gasto` muda só por duas ações do Marcus: abrir a conversa e trocar no cabeçalho. Nada é preenchido para trás: conversa antiga fica sem `gasto` até o Marcus escolher um no cabeçalho (AT-G23). O catálogo diz como o processo **abriu**; o JSON diz o modo **atual**; os dois podem diferir entre uma troca e a próxima retomada, e é isso que a dica do node mostra (M9).

---

## Premissas

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-G1 | `--effort` na linha vence `modelSettings` e `effortLevel` | O modo rodaria no effort do `settings.json` | [x] Documentação (premissa 2); prova prática em AT-G04 |
| A-G2 | `--effort` não persiste no `--resume`; `--model` persiste com exceções | Retomada perde o effort | [x] Documentação (A-M9 do `DEFINE_MODELO_POR_WORKER`); o desenho repassa os dois sempre (M8), AT-G09 prova |
| A-G3 | `CLAUDE_CODE_EFFORT_LEVEL` e `CLAUDE_CODE_SUBAGENT_MODEL*` não chegam ao processo | O modo perderia para a variável; subagentes seriam forçados | [x] `gerente.ts:42` tira `CLAUDE_CODE_.*` do ambiente; AT-G16 prova |
| A-G4 | `/effort` digitado grava no `settings.json` do Marcus | Trocar por digitação seria inofensivo | [x] Documentação (premissa 4); por isso M19 |
| A-G5 | O orquestrador roda o turno principal no modelo da sessão (a skill `orq` não fixa modelo nem effort no cabeçalho) | A transcrição mostraria outro effort | [x] `plugin/skill/orq/SKILL.md:1-4` sem `model` nem `effort`; subagentes do orquestrador ficam em transcrições à parte |
| A-G6 | `registrarConversa` preserva os campos que não recebe | Gravar `gasto` apagaria a branch ou a sessão da conversa | [x] `registro.mjs:458` (`{ ...anterior, ...dados }`) |
| A-G7 | Os workers são a maior parte do gasto | Mexer só no orquestrador bastaria | [x] Premissa 6: 62% a 78% |
| A-G8 | O `worker abrir` aceita `--agente codex` e o Codex está instalado | U3-R5 não teria como abrir o worker | [x] `workers.ts:186` aceita `claude` ou `codex`; `localizarAgente('codex')` (`gerente.ts:53-64`) acha `codex.exe` no PATH desta máquina (`where codex`, 24/11/2026) |

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Quatro lacunas com arquivo e linha |
| Usuários | 3 | Marcus e orquestrador, com o que cada um faz |
| Objetivos | 3 | 16 perguntas fechadas em D-002 a D-008, mais a D-009; o que sobrou de técnico está nas Decisões do DESIGN |
| Sucesso | 3 | Transcrição, linha de comando e arquivos conferíveis |
| Escopo | 3 | U2 e paralelismo fora por decisão; U3 nomeada |
| **Total** | **15/15** | |

---

## Perguntas abertas

Nenhuma para esta entrega. A U3 tem um ponto a fechar com o Marcus (o que fazer se o `codex` não abrir; ver "Requisitos da U3"). As escolhas técnicas que as respostas não cobrem (Padrão com flags explícitos, seletor no cabeçalho da conversa, conversa antiga podendo ganhar modo pelo seletor, aviso pendente pela diferença entre `gasto` e `gastoAvisado`, seletor escondido no caminho do Orca) não perdem nada que o Marcus pediu e estão no DESIGN com a alternativa descartada.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 24/11/2026 | Claude (worker) | Versão inicial de U1 e U4, a partir do brainstorm com D-002 a D-008 e das premissas conferidas |
| 1.1 | 24/11/2026 | Claude (worker) | D-009: mecânico do Econômico vai para o Codex (perfis, M1, M2 com a cota do Codex, contrato, A-G8, AT-G24); seção "Requisitos da U3" com U3-R1 a U3-R7 |
| 2.0 | 24/11/2026 | Claude (worker da task dois-modos-de-gasto-extremos) | Cinco modos (task dois-modos-de-gasto-extremos, D-002 a D-004, de 24/11/2026): Ultra Econômico (orquestrador no Sonnet 5.5 `medium`, o primeiro fora do Opus) e All In novo (Opus 5.5 `xhigh`, build `max`, julgamento Fable 5.2 `xhigh`) nas pontas; o All In de antes vira Máximo. Perfis, M1, M3, M4, M6, SC1, SC2, AT-G05, AT-G06, AT-G10, AT-G18, AT-G24, U3-R4, U3-R5, U3-R7 e contrato |

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_MODOS_DE_GASTO.md`; depois, `/slice` da U3 (texto da skill `orq`).
