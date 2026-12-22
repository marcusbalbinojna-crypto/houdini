# DEFINE: Orquestrador, remover o Orca de vez

> O Houdini deixa de ler, chamar ou citar o Orca. Saem o módulo `app/src/main/orca/`, a lista de projetos e sessões vinda do Orca, "Abrir no Orca", "Trazer para o app", o plugin em `plugin/` e o caminho "fora do app" da skill `orq`. A skill muda de pasta e os dados gravados do Marcus continuam válidos. Continuação da [remoção completa](./DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md#fora-do-escopo) que o DEFINE de sair do Orca deixou para depois.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR_REMOVER_O_ORCA |
| **Data** | 21/12/2026 |
| **Autor** | Claude (worker da task `remover-o-orca-de-vez`, unidade `define`) |
| **Origem** | Pedido do Marcus em 21/12/2026: "tira as dependências do Orca porque a gente não tem mais nada a ver com Orca", proposta confirmada na D-001. [DEFINE_ORQUESTRADOR_SAIR_DO_ORCA](./DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md) ("Fora do escopo", tabela D1 a D16 e perdas L1 a L9) e [BRAINSTORM_ORQUESTRADOR_ETAPA2](./BRAINSTORM_ORQUESTRADOR_ETAPA2.md) §3.2 e §5 |
| **Vem de** | ORQUESTRADOR_SAIR_DO_ORCA (lista própria de projetos e "Trazer para o app", na `main`) e SERVICO_DE_TERMINAIS (terminais que sobrevivem ao app) |
| **Status** | Esperando o Marcus: Q1 a Q4 abertas (NEEDS CLARIFICATION); Q5 pode ser fechada no design |
| **Clarity Score** | 13/15 |

---

## Problema

O teste de uso combinado em 23/11 já passou: desde a frente "sair do Orca" o Houdini tem lista própria de projetos, abre e retoma as próprias sessões e, desde o serviço de terminais, mantém os agentes vivos com o app fechado. Mesmo assim, o código ainda carrega o Orca inteiro:

1. **O motor ainda chama o Orca o tempo todo.** Com o app aberto, o `tick` de 250 ms (`app/src/main/estado.ts:1070`) roda `agent list` a cada 2 a 8 s, `terminal list` a cada 6 a 24 s, `repo list` a cada 60 s, `terminal read --screen`, `orchestration worker-show` e `agent read` (`app/src/main/estado.ts:101-107`, `853-909`). Com o Orca fechado, o motor recua até 30 s e continua tentando (`RECUO_MAXIMO_DO_ORCA_MS`, `app/src/main/estado.ts:110-121`).
2. **Há duas telas de conversa.** `app/src/renderer/src/telas/Conversas.tsx:17` escolhe `ConversaNoTerminal` para sessões do app e `AreaDaConversa` para as do Orca, com chat lido do Orca, cartão de pedido, "Trazer para o app" e "Abrir no Orca".
3. **Código do app mora na pasta do Orca.** `Recusa`, anexos, pedido de abertura (`app/src/main/orca/envio.ts:17-44`, `161-250`), `pastaDasTranscricoes` (`app/src/main/orca/transcricao.ts`) e `LIMITE_DA_CONVERSA` (`app/src/main/orca/conversa.ts`) são usados por `ipc.ts`, `registro/gasto.ts`, `terminais/sessoesDoApp.ts` e `terminais/transcricaoDoApp.ts`. A pasta não pode simplesmente ser apagada.
4. **O plugin e o caminho antigo da skill continuam no repositório.** `plugin/` é um plugin do Orca congelado (README.md:356-366), o `check` da raiz roda `orca plugin validate` e `orca plugin test` (`package.json:13-15`), e a skill `orq` ainda manda abrir workers "pela skill `orchestration` do Orca" quando não há `ORQ_APP_CANAL` (`plugin/skill/orq/SKILL.md:168`, `171`, e oito estratégias).
5. **Os textos ainda falam do Orca.** "veio do Orca", "Nada é apagado no disco nem no Orca", "O Orca não está aberto", "Workers do Orca", "orquestrador (Orca)" e a própria descrição dos dois `package.json` (`package.json:5`, `app/package.json:6`).

O Marcus pediu em 21/12/2026 para tirar tudo isso: "a gente não tem mais nada a ver com Orca".

## Usuário

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Único usuário, no Windows, já usa o Houdini como principal | Paga o custo de um motor que fala com um programa que ele não usa mais e lê textos que citam esse programa |
| Orquestrador (skill `orq`) | Conduz tasks pelo `orq.mjs` | A skill ainda descreve um caminho de workers que não existe mais |
| Quem constrói o app | Worker de build | Dois caminhos de sessão (app e Orca) em cada função mista do motor, nos testes e nos tipos |

---

## Objetivos

### MUST

| ID | Objetivo |
|---|---|
| M1 | **Nenhuma chamada ao Orca.** O app não executa `orca.exe` em nenhum caminho: some `app/src/main/orca/cli.ts`, a dependência `orca` do motor (`app/src/main/index.ts:1163`) e todos os ritmos do `tick` que chamam o Orca |
| M2 | **Uma origem de sessão só.** O tipo `OrigemDaSessao` e os campos que só o Orca preenche (`adormecida`, `painel`, `aceitaEscrita`, `pedido`, `trazer`, `tipo: 'chat'`) saem do protocolo; `fechada` sai ou passa a ter sentido próprio do app (decisão do design, ver "Inventário", I-31). Conversas abre sempre `ConversaNoTerminal` |
| M3 | **Saem as funções do Orca, inteiras:** "Abrir no Orca", "Trazer para o app", chat lido do Orca, envio, aviso fixo e resposta de pedido pelo Orca, nova conversa de reserva pelo Orca (`agent launch`), leitura de `repo list`, de `orchestration worker-show` e a etiqueta `[orq:...]`. Os canais IPC `orca.abrir`, `sessao.prepararTrazer`, `sessao.trazer`, `pedido.ler` e `pedido.responder` e as cinco pontes do preload saem |
| M4 | **O código do app que mora em `main/orca/` muda de casa antes** de a pasta ser apagada, sem mudar comportamento (Recusa, anexos, pedido de abertura, `pastaDasTranscricoes`, `LIMITE_DA_CONVERSA`) |
| M5 | **`plugin/` sai do repositório.** A skill `orq` muda para uma pasta fora de `plugin/`, e "Instalar a skill", o empacotamento (`extraResources`), os imports do `registro.mjs` e os scripts de teste passam a apontar para ela |
| M6 | **A skill `orq` só conhece o app.** Some o caminho "fora do app" que usa a skill `orchestration` do Orca, a etiqueta `[orq:...]` e as menções ao Orca nos textos da skill e nas mensagens do `canal.mjs`/`orq.mjs`. O que a skill faz num Claude Code fora do app segue a decisão Q4 |
| M7 | **Os dados gravados do Marcus continuam valendo.** Os 9 projetos, as tasks, as conversas, as sessões e o consumo abrem como hoje depois da atualização, com os mesmos ids. Campos do Orca em arquivos antigos são ignorados na leitura e somem na próxima gravação (seção "Dados do Marcus") |
| M8 | **Nenhum texto de tela cita o Orca.** Rótulos, dicas, avisos, recusas e a descrição dos `package.json` deixam de falar do Orca |
| M9 | **Nada do que funciona no app quebra.** Todos os testes de `app/` que não são do Orca continuam passando; o `npm run check` do app e o `check` da raiz rodam sem o executável do Orca na máquina |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | Comentários que comparam com o Orca ("igual ao Orca", "como o Orca faz") são reescritos com o motivo próprio, sem perder o motivo |
| S2 | Os testes da skill (`registro.test.mjs`, `perfis.test.mjs`, `canal.test.mjs`, `escritorio.test.mjs`) passam a rodar também no `npm run check` do app, que é o que o release roda (`app/scripts/release.mjs:131`); hoje só o `check` da raiz os roda |
| S3 | `garantirQuadro()` (`plugin/skill/orq/scripts/registro.mjs:1259-1266`) e a regra do `.gitignore` para `quadro.orqboard` saem, porque só o plugin os usava |
| S4 | A KB `orca-plugin` (`.claude/kb/orca-plugin/`, `.claude/kb/_index.yaml:139-142`, `.gitignore:55`) sai ou vai para uma pasta de arquivo morto, conforme o design |

### COULD

| ID | Objetivo |
|---|---|
| C1 | Um aviso único, na primeira abertura da versão nova, dizendo que as sessões do Orca não aparecem mais (só se a Q3 pedir) |

---

## Inventário: o que ainda depende do Orca

Conferido no código da `main` em 21/12/2026 (commit `7a5684f`). Caminhos relativos à raiz do repositório. Legenda da ação: **Remover**; **Trocar** (por quê e pelo quê); **Manter** (menção histórica ou falso positivo, com o motivo). A checagem `grep -rni orca app/src plugin package.json app/package.json README.md` lista 119 arquivos; todos estão abaixo, agrupados por arquivo. Os itens marcados *(extra)* não estão nessa saída mas quebram o build se ficarem.

**Falsos positivos (Manter):** `encerrarAForca` em `app/src/main/index.ts:56`, `762`, `901`, `app/src/main/terminais/servico/lancador.ts`, `lancador.test.ts:15`, `437-439` e `app/src/main/terminais/servico/troca.ts:34`; a skill `orcamento` em `app/src/shared/skillsDoProjeto.ts:27`, `38`, `skillsDoProjeto.test.ts`, `app/src/main/terminais/ganchos.test.ts:692`, `1169`, `1417-1419`, `sessoesDoApp.test.ts` e `opencode.test.ts`; "p**orca**mpo" em `app/src/main/uso/conferirFormatos.ts:113-128`; "porcaria" em textos de tasks.

### I-A. `app/src/main/orca/` (o módulo do Orca)

| # | Arquivo:linha | O que é | Ação |
|---|---|---|---|
| I-01 | `app/src/main/orca/cli.ts:1-77` | `ErroDoOrca`, `caminhoDoOrca` (`ORCA_EXE`, `%LOCALAPPDATA%\Programs\orca\resources\bin\orca.exe`, PATH), `criarCli` (fila serial, `--json`, 15 s), `orcaIndisponivel` | **Remover** |
| I-02 | `app/src/main/orca/sessoes.ts:4-155` | Tipos do CLI (`AgenteDoCli`, `TerminalDoCli`, `RepoDoCli`), `juntarSessoes` (monta `Sessao` com `origem: 'orca'`), `projetosDosRepos`, `diferencas` (só usada no teste) | **Remover** |
| I-03 | `app/src/main/orca/conversa.ts:1-25` | Chat via `agent read <id> --limit 60`; **`LIMITE_DA_CONVERSA = 60`** é do app (`app/src/main/terminais/transcricaoDoApp.ts:6`) | **Trocar**: a constante vai para `terminais/transcricaoDoApp.ts` ou `shared/`; o resto sai |
| I-04 | `app/src/main/orca/pedidos.ts:1-33` | Tela do pedido via `terminal read --screen`, `TELA_INDISPONIVEL` ("responda pelo Orca") | **Remover** (a sessão do app responde pedido no próprio terminal) |
| I-05 | `app/src/main/orca/identificar.ts:1-171` | Acha a transcrição de uma sessão do Orca para o "Trazer"; `pastaDaSessao` | **Remover** |
| I-06 | `app/src/main/orca/trazer.ts:1-91` | `podeTrazer`, `MOTIVOS`, `AVISO_ADORMECIDA`, `avisoDeWorkers`, `fecharNoOrca` | **Remover** |
| I-07 | `app/src/main/orca/transcricao.ts:1-141` | Completador de mensagens cortadas do `agent read`; **`pastaDasTranscricoes`** é do app (`terminais/sessoesDoApp.ts:28`, `estado.ts:59`) | **Trocar**: `pastaDasTranscricoes` vai para um módulo do app (ex. `terminais/transcricaoDoApp.ts`); o completador sai |
| I-08 | `app/src/main/orca/envio.ts:46-159`, `252-266` | Só Orca: `terminal send`, `enviarMensagem`, `enviarAvisoFixo`, `responderPedido`, `novaConversa` (`agent launch`), `registrarConversa` com `terminalId`/`paneKey` | **Remover** |
| I-09 | `app/src/main/orca/envio.ts:17-44`, `161-250` | **Código do app:** `Recusa`, `LIMITE_DO_TEXTO`, `LIMITE_DE_ANEXOS`, `PASTA_DE_ANEXOS`, `validarAnexos`, `textoComAnexos`, `gravarImagem`, `pedidoDeAbertura`, `validarPedido`, `gravarPedido`, `SECAO_DE_ANEXOS`; reexporta `podeEnviar`. Usado por `app/src/main/ipc.ts:12`, `registro/gasto.ts:8`, `terminais/sessoesDoApp.ts:27`, `terminais/eventosDoChat.test.ts:9`, `estado.ts` | **Trocar**: mover para um módulo do app (ex. `main/pedido/` ou `terminais/pedido.ts`), sem mudar comportamento (M4). `perfis.test.mjs:29` substitui `'../orca/envio'` e muda junto |
| I-10 | `app/src/main/orca/cli.test.ts` (5 casos), `envio.test.ts` (29), `identificar.test.ts` (9), `sessoes.test.ts` (12), `transcricao.test.ts` (7), `trazer.test.ts` (14) | Testes | **Remover** os do Orca; os casos de anexos, `pedidoDeAbertura` e `gravarPedido` de `envio.test.ts` **mudam de arquivo** com o código (I-09) |

### I-B. Motor, ponte e preferências

| # | Arquivo:linha | O que é | Ação |
|---|---|---|---|
| I-11 | `app/src/main/estado.ts:42-59`, `69` | Imports do Orca | **Remover/Trocar** conforme I-01 a I-09 |
| I-12 | `app/src/main/estado.ts:101-121`, `853-909` | Ritmos `agentes`, `terminais`, `repos`; `DISPATCHES_POR_CICLO`, `REVALIDAR_DISPATCH_MS`, `FALHAS_PARA_FAIXA`, `TENTATIVAS_DE_DISPATCH`, `RECUO_MAXIMO_DO_ORCA_MS`, `LIMITE_DE_TRAZIDAS`; o ritmo `conversa` (1,5 s) é misto | **Remover** os do Orca; `conversa` fica só para sessões do app |
| I-13 | `app/src/main/estado.ts:129`, `140-161` | Deps `orca`, `completarConversa`, `removidosGuardados`, `trazidasGuardadas`, `relogioDoFechamento`; `casaDoClaude` só serve ao "Trazer" | **Remover** |
| I-14 | `app/src/main/estado.ts:200-204`, `226-276` | `semRepetidos` (por `orcaSessionId`) e o estado interno do Orca (`agentes`, `terminais`, `conhecidos`, `paineisPedidos`, `pedidos`, `dispatches`, `listaCortada`, `semBase`, `situacaoDoOrca`, `falhasSeguidas`, `precisaTerminais`, `emTrazer`, `reapareceram`) | **Remover** |
| I-15 | `app/src/main/estado.ts:285`, `308-327`, `661` | `estado.orca` no retrato; `registrarFalha` ("O Orca não está aberto ou não respondeu."); `atualizarVersao` | **Remover** (`Estado.orca` sai do protocolo, I-30) |
| I-16 | `app/src/main/estado.ts:350-445` | `atualizarRepos` (`repo list` + `mesclarComOrca`), `atualizarAgentes`, `atualizarTerminais`, `resolverDispatches` (`orchestration worker-show`), `lerPedidosNovos` | **Remover** |
| I-17 | `app/src/main/estado.ts:608-648`, `707-811`, `831` | `juntarSessoes` + `semAsTrazidas`, `fechadas`/`orcaComparavel` (sessão que some do Orca vira "fechada", `:636`), `workersNoOrca`, `podeTrazerAgora`, `comBotaoDeTrazer`, `pistaDe`, `exigirTrazivel`, `candidatasDe`, `gravarPistas` (grava `orcaSessionId` na conversa, `:784-799`), `comTextoInteiro`, o ramo Orca de `atualizarConversa` | **Remover**. O retrato passa a ser só as sessões do app |
| I-18 | `app/src/main/estado.ts:920-957` | `apressar` (força `agent list`), `sessaoFresca`/`exigirSessao`, o ramo Orca de `decisoes.avisar` (`enviarAvisoFixo` quando `origem !== 'app'`) | **Remover**; o aviso vai sempre por `app.digitarAviso` |
| I-19 | `app/src/main/estado.ts:1135-1153`, `1257-1276`, `1440-1515` | Ramos Orca de `enviar`; `responderPedido` e `lerPedido` (só Orca); reserva de `novaConversa` pelo Orca; `abrirNoOrca`; `prepararTrazer`; `trazer` | **Remover**. Sem terminais do app, "Nova conversa" recusa com "os terminais do app não estão no ar" em vez de cair no Orca |
| I-20 | `app/src/main/estado.ts:1`, `306`, `570`, `1066`, `1116`, `1129`, `1227`, `1246`, `1369`, `1390` | Comentários | **Trocar** pelo motivo próprio (S1) |
| I-21 | `app/src/main/estado.test.ts` (218 ocorrências; `:16-18` importa `ErroDoOrca`, `AgenteDoCli`, `TerminalDoCli`, `pastaDasTranscricoes`; `describe` "trazer para o app" em `:1205`; `:1404` usa `plugin/skill/orq`) | O teste do motor usa um CLI do Orca falso em quase todos os casos | **Trocar**: refazer os casos que valem para o app sem o CLI falso; apagar os do Orca. É a maior parte do trabalho de teste |
| I-22 | `app/src/main/index.ts:73-74`, `109`, `1163`, `1170-1182`, `1138`; `:80-81` (`raizDoRepo`) | `criarCli`, `criarCompletador`, `orca: criarCli()`, log "primeiro retrato com o Orca", guardas de removidos e trazidas; comentário "como o Orca" (cota do agy); comentário `resources/plugin/skill/orq` | **Remover** o Orca; **Trocar** o comentário do caminho da skill (I-45) |
| I-23 | `app/src/main/ipc.ts:1`, `12`, `54`, `118-129`, `247`, `296-306` | Import de `./orca/envio` (código do app); texto "esta sessão não está na lista atual do Orca" em `sessaoValida`; canais `pedido.responder`, `pedido.ler`, `orca.abrir`, `sessao.prepararTrazer`, `sessao.trazer` | **Trocar** o import (I-09) e o texto ("esta sessão não está mais aberta"); **Remover** os cinco canais |
| I-24 | `app/src/main/kanban.ts:3` | Comentário "Não conhece ... nem Orca" | **Trocar** (tirar "nem Orca") |
| I-25 | `app/src/main/projetos/lista.ts:2`, `8`, `21-22`, `31-32`, `47-107`, `141`, `150-162` | `ProjetoGuardado.origem: 'orca'\|'app'`, `orcaId`, `Removido = {orcaId, caminho}`, `migrarProjetosAntigos` (tudo que não é `'app'` vira `'orca'`), `validarRemovidos`, `mesclarComOrca`, `adicionarPasta` grava `orcaId: null`, `removerProjeto` lembra em `removidos` quem tem `orcaId` | **Trocar**: lista só do app; leitura tolerante dos campos antigos e migração (seção "Dados do Marcus"); `mesclarComOrca` e `removidos` saem |
| I-26 | `app/src/main/projetos/lista.test.ts` (31 ocorrências) | Casos de união com o Orca e formato antigo | **Trocar**: ficam os casos do app e entram os da migração (AT-R10, AT-R11) |
| I-27 | `app/src/main/preferencias.ts:1-2`, `36-47`, `99-100`, `220-227`, `240-241`, `272-275` | Tipo `Trazida`, `projetosRemovidos`, `trazidasDoOrca` e as funções de guarda | **Remover** os campos (leitura tolerante, M7) |
| I-28 | `app/src/main/preferencias.test.ts:135-146` e outros (15 ocorrências) | Fixtures com `orcaId`, `salvarRemovidos`, `salvarTrazidas`, "lista no formato antigo vira projetos do Orca" | **Trocar** junto com I-25 e I-27 |

### I-C. `app/src/shared/`

| # | Arquivo:linha | O que é | Ação |
|---|---|---|---|
| I-30 | `app/src/shared/protocolo.ts:21`, `35` | `Projeto.origem`/`orcaId`, `ProjetoNaTela.origem` | **Remover** (só servia à etiqueta "veio do Orca") |
| I-31 | `app/src/shared/protocolo.ts:44-54`, `91-104`, `108-159`, `517` | `PodeTrazer`, `CandidataDeTranscricao`, `PreparoDoTrazer`, `PedidoDoAgente`, `OrigemDaSessao`, e na `Sessao`: `tipo: 'chat'`, `painel`, `adormecida`, `fechada`, `aceitaEscrita`, `pedido`, `trazer`. `worktreeId` **fica** (o app usa `projetoId::pasta`, `terminais/sessoesDoApp.ts:2300`) | **Remover**. `fechada` é preenchida `false` pelo app (`sessoesDoApp.ts:2311`) e `true` só pelo Orca (`estado.ts:636`); o design confirma que nada do app depende dela antes de tirar (Fluxo e Quadro leem `fechada`: `shared/fluxo.ts:91`, `renderer/src/telas/Quadro.tsx:58`) |
| I-32 | `app/src/shared/protocolo.ts:265-283`, `335` | `WorkerDaTask.chave`/`dispatch` (dispatch do Orca), `sessao` ("orcaSessionId"), comentários | **Trocar**: `dispatch` sai (ou fica só para leitura de eventos antigos, conforme Q2); comentários reescritos |
| I-33 | `app/src/shared/protocolo.ts:445`, `453` | `Estado.terminaisDoApp` (comentário) e `Estado.orca: {aberto, versao, motivo}` | **Remover** `Estado.orca` |
| I-34 | `app/src/shared/protocolo.ts:622-623`, `662`, `674-677` | `PonteOrq.responderPedido`, `lerPedido`, `abrirNoOrca`, `prepararTrazer`, `trazer` | **Remover** |
| I-35 | `app/src/shared/protocolo.ts:13`, `140`, `149-151`, `162`, `182`, `187`, `487`, `597`, `643` | Comentários (`EstadoSessao` "estados que o Orca informa" é usado pelo app inteiro) | **Trocar** o texto |
| I-36 | `app/src/shared/regras.ts:7-16` | `podeEnviar` (tabela da Decisão 6 para sessão do Orca, três textos que citam o Orca); `podeEnviarNoApp` fica | **Remover** `podeEnviar` |
| I-37 | `app/src/shared/fluxo.ts:86`; `fluxo.test.ts:187`, `251`, `512` | Comentário "sessão que saiu do Orca é 'fechada'"; nomes de casos "worker do Orca", "sessão do Orca" | **Trocar** conforme I-31 e Q2 |
| I-38 | `app/src/shared/resumoDoWorker.ts:22`, `28`, `37`, `44`; `resumoDoWorker.test.ts:55-59` | Comentários "worker do Orca", "sem modelo conhecido (Orca)" | **Trocar** por "worker antigo, sem papel" (o caso continua para eventos antigos) |
| I-39 | `app/src/shared/computer.ts:64` | Comentário "(Orca ...)" | **Trocar** |
| I-40 | `app/src/shared/partesDoEstado.test.ts:29`, `62` | Fixture `orca: {aberto, versao, motivo}` | **Remover** com I-33 |
| I-41 | `app/src/shared/precos.ts:6-7` | "igual à tabela do Orca 1.4.271" | **Trocar** pela fonte própria (conferência de 21/12 na documentação da plataforma, `:8`) |
| I-42 | `app/src/shared/uso.ts:238`, `240`, `267`, `275`, `396` | Comentários do parser do agy "como o Orca faz", "ordem do Orca 1.4.271" | **Trocar** (a lógica é do app) |
| I-43 | `app/src/shared/uso.ts:610`, `622`, `629`, `736` | Tipos `origem: 'app'\|'orca'` no consumo por worker/orquestrador | **Trocar** conforme Q2 (leitura tolerante do `uso.json` antigo) |

### I-D. `app/src/main/registro/`, `uso/` e `terminais/`

| # | Arquivo:linha | O que é | Ação |
|---|---|---|---|
| I-44 | `app/src/main/registro/projetos.ts:1-2`, `55`, `160`, `286-291`, `315-329` | Comentário; `ConversaLida.orcaSessionId`; `uuidDaSessao` (id `claude_<uuid>`); ramo `doOrca` de `sessaoDaConversa` (pistas `orcaSessionId`, `sessionId`, `paneKey`, `terminalId` + título) | **Remover**; fica a ligação por `claudeSessionId` e a do OpenCode. Campo antigo no `C-*.json` é ignorado |
| I-45 | `app/src/main/registro/skill.ts:1-2`, `10` | `origemDaSkill = join(raizDoRepo, 'plugin', 'skill', 'orq')`; comentário "pasta do plugin carregado no Orca" | **Trocar** para a pasta nova da skill (Q5) |
| I-46 | `app/src/main/registro/projetos.ts:354-405`, `461-488`, `542`, `554` | `etiquetaDe` (`[orq:<task>]`), `porEtiqueta`, `terminalDoDispatch`, worker sem `workerApp` ("Worker do Orca"), mapa `orquestradores` (pista do Orca) | **Remover** etiqueta, dispatch e pista; o worker antigo sem `workerApp` segue a Q2 |
| I-47 | `app/src/main/registro/projetos.test.ts:48`, `74-100`, `194`, `247-255`, `824` | Fixtures `origem: 'orca'`, `orcaSessionId`, dispatch `ctx_a` | **Trocar** |
| I-48 | `app/src/main/registro/decisoes.ts:108`, `519` | Motivo "(nem no app, nem no Orca)", visto pelo Marcus | **Trocar** por "a sessão do orquestrador não está aberta no app" |
| I-49 | `app/src/main/registro/gasto.ts:8`; `gasto.test.ts:197-207` | Import de `Recusa` de `../orca/envio`; caso "doOrca" | **Trocar** o import (I-09); caso renomeado para "conversa sem `claudeSessionId`" |
| I-50 | `app/src/main/uso/ligacoes.ts:18-20`, `154-181`; `ligacoes.test.ts:110-145` | Pistas 4 e 5: orquestrador e worker "do Orca" (conversa sem `claudeSessionId`; `worker-iniciado` sem `workerApp`), chave `orca:<sessão>`. Lê só os `.jsonl` do Claude Code, não o Orca | **Trocar** conforme Q2 |
| I-51 | `app/src/main/uso/servico.ts:6-7`, `288-309`, `608-742`; `servico.test.ts:237-243` | Comentário "veja como o Orca faz"; `precisaDoOrca`; `orquestradorOrigem`, `porWorker` com `'orca'`, task "parcial" por worker do Orca, rótulo "worker do Orca xxxx" | **Trocar** conforme Q2; comentário reescrito |
| I-52 | `app/src/main/uso/conferirFormatos.ts:300` | `FORA_DA_CONFERENCIA` cita "Trazer para o app" (`orca/identificar.ts`, `orca/transcricao.ts`) | **Remover** a linha |
| I-53 | `app/src/main/uso/oauth.ts:9`, `73`; `agy.ts:1`, `18`; `agy.test.ts:99` | Comentários "o mesmo do Orca", "como o Orca lê"; nome de teste "argumentos do Orca" | **Trocar** pelo motivo próprio (o limite de 429 em `oauth.ts:73` continua) |
| I-54 | `app/src/main/terminais/gerente.ts:64-65`; `gerente.test.ts:31-33`; `titulos.test.ts:225-226` | `FORA_DO_AMBIENTE` tira `ORCA_.*` do ambiente do agente | **Manter** como defesa barata (o Houdini pode ser aberto de um terminal com essas variáveis); só o comentário muda. O design pode tirar se preferir |
| I-55 | `app/src/main/terminais/sessoesDoApp.ts:4`, `27-28`, `2802-2840`; `sessoesDoApp.test.ts:929-948`, `1082-1089`, `1144`, `1794-1802` | Comentário "junta às do Orca"; imports de `../orca/envio` e `../orca/transcricao`; `vivoComSessao`, `claudeDisponivel`, `trazerDoOrca` e testes | **Trocar** os imports (I-07, I-09); **Remover** o "Trazer" e os testes dele |
| I-56 | `app/src/main/terminais/transcricaoDoApp.ts:2`, `6` | Comentário "Sem `agent read` do Orca"; import de `LIMITE_DA_CONVERSA` | **Trocar** (I-03) |
| I-57 | `app/src/main/terminais/eventosDoChat.ts:119`, `150`; `eventosDoChat.test.ts:9`, `96-99` | Comentário cita `orca/envio.ts`; padrão "Run `orca orchestration check`" vira "Mensagem de orquestração do Orca" | **Trocar** o comentário e o import; **Remover** o padrão e o caso |
| I-58 | `app/src/main/terminais/ganchos.ts:2-3`; `titulos.ts:73`; `servico/lancador.ts:18` | Comentários ("a statusline global (a do Orca)", "marcas do Orca", `MAIOR_CAMINHO` "o Orca respeita o mesmo") | **Trocar** pelo motivo próprio ("statusline global do Marcus", "limite do ConPTY") |
| I-59 | `app/src/main/terminais/opencode.test.ts:281` | `orca-cli` e `orchestration` na lista de skills negadas ao OpenCode | **Manter** enquanto essas skills existirem em `~/.claude/skills` (lista informativa abaixo) |

### I-E. Renderer e preload

| # | Arquivo:linha | O que é | Ação |
|---|---|---|---|
| I-60 | `app/src/preload/index.ts:64-65`, `79`, `86-87` | Pontes `responderPedido`, `lerPedido`, `abrirNoOrca`, `prepararTrazer`, `trazer` | **Remover** |
| I-61 | `app/src/renderer/src/telas/AreaDaConversa.tsx` (inteiro; `:29`, `40-48`, `66-100`, `113`) | Centro da sessão do Orca: chat, cartão de pedido, "Trazer para o app", "Abrir no Orca"; também o estado vazio "você responde sem ir ao Orca" | **Remover** o arquivo; o estado vazio ("escolha uma sessão") passa para `Conversas.tsx` ou `ConversaNoTerminal`, sem citar o Orca |
| I-62 | `app/src/renderer/src/telas/Conversas.tsx:3-6`, `17` | Ramo `origem === 'app' ? ConversaNoTerminal : AreaDaConversa` | **Trocar** por `ConversaNoTerminal` sempre, com estado vazio |
| I-63 | `app/src/renderer/src/componentes/CartaoDePedido.tsx` (inteiro; `:51-54`, `117-120`) | Cartão de pedido lido da tela do Orca, com "Abrir no Orca" | **Remover** (único uso: `AreaDaConversa.tsx:95`) |
| I-64 | `app/src/renderer/src/componentes/TrazerParaOApp.tsx`, `TrazerParaOApp.test.ts` | Diálogo "Trazer para o app" | **Remover** os dois |
| I-65 | `app/src/renderer/src/telas/Compositor.tsx:6`, `22` | `origem === 'app' ? podeEnviarNoApp : podeEnviar` | **Trocar** por `podeEnviarNoApp` sempre |
| I-66 | `app/src/renderer/src/componentes/NovaConversa.tsx:32-36`, `60-64`, `172-174`, `205` | `comModo = terminaisDoApp` ("pelo Orca abre sem modo"), faixa "O Orca não está aberto.", dica "Pelo Orca a conversa abre sem modo de gasto.", `title` "no Orca" | **Trocar**: modo sempre; sem terminais do app, a faixa diz "Os terminais do app não estão no ar." |
| I-67 | `app/src/renderer/src/componentes/Projetos.tsx:2`, `201`, `327`, `346`, `368` | Etiqueta "veio do Orca"/"adicionado no app"; "Nada é apagado no disco nem no Orca."; dica "Projetos registrados no Orca entram sozinhos" | **Remover** a etiqueta; **Trocar** os textos ("Nada é apagado no disco.", "A lista é do app; remover tira só daqui.") |
| I-68 | `app/src/renderer/src/componentes/lista/LinhaDaSessao.tsx:113`, `130`, `142`, `173-177` | Marcador "Orca" (`origem-orca`), "workspace adormecido", `data-adormecida` | **Remover** |
| I-69 | `app/src/renderer/src/componentes/lista/acoesDaSessao.ts:2-3`, `41`, `44`, `57`; `acoesDaSessao.test.ts:37-38` | `doApp = origem === 'app'` limita retomar e encerrar; caso "sessão do Orca" | **Trocar** (toda sessão é do app); **Remover** o caso |
| I-70 | `app/src/renderer/src/leituraDaConversa.ts:11-15`; `leituraDaConversa.test.ts:9-11` | `chatAVista`: o Orca vê sempre o chat | **Trocar** por `vistaDaSessao(...) === 'chat'`; **Remover** o caso |
| I-71 | `app/src/renderer/src/util.ts:9-18`, `51-52`, `86`, `105-107`, `364`, `431`, `435`; `util.test.ts:75`, `93-100`, `161-162`, `191`, `258`, `390`, `531-551`, `629`, `638` | `ROTULO_DO_ESTADO.adormecida/fechada`, `estadoVisivel`, `estaTravada`, `estaInativa`; comentários "(Codex, Orca)"; casos com `origem: 'orca'` e `adormecida` | **Trocar** conforme I-31 |
| I-72 | `app/src/renderer/src/telas/PainelDaTask.tsx:236`, `272`, `282`, `310`, `335-344`, `495`, `504`, `589`, `676-678` | Lista "Workers do Orca", sufixo " (Orca)" no orquestrador, `title` da etiqueta "parcial", "Sessão avulsa: ela foi aberta direto no Orca.", comentários, `!sessao.fechada` | **Trocar** conforme Q2; "Sessão avulsa" vira "Esta sessão não pertence a nenhuma task do registro." |
| I-73 | `app/src/renderer/src/telas/Historico.tsx:1-2`, `244`; `telas/ListaDeSessoes.tsx:2`, `253` | "encerradas, fechadas e adormecidas" | **Trocar** (tirar "adormecidas" e, se I-31 tirar, "fechadas") |
| I-74 | `app/src/renderer/src/estilo.css:433`, `683`, `1184`, `2321-2330`, `3818-3824`, `4161`, `4477-4510` | `.origem-orca`, `.recusa-trazer`, `.dica-trazer`, `.avisos-trazer`, `.candidatas`, `[data-adormecida]`; comentários "como no Orca", "(sair do Orca)". `.dialogo.largo` e `.dialogo .corpo p` **ficam** (outros diálogos usam) | **Remover** as classes órfãs; **Trocar** os comentários |
| I-75 | `app/src/renderer/src/App.tsx:40`, `110`, `165`; `componentes/MensagensDaConversa.tsx:2`; `componentes/NodeDoFluxo.tsx:100-101`; `telas/TerminalDaSessao.tsx:14`; `componentes/Anexos.tsx:8` | Comentários ("faixa onde aparece o Orca", "como a status bar do Orca", "Tango Dark, como no Orca", "LIMITE_DE_ANEXOS em main/orca/envio.ts") | **Trocar** o texto (o tema Tango Dark fica; o caminho do `LIMITE_DE_ANEXOS` segue I-09) |

### I-F. `plugin/` (fora da skill)

| # | Arquivo:linha | O que é | Ação |
|---|---|---|---|
| I-80 | `plugin/orca-plugin.json:1-82` | Manifesto do plugin (`engines.orca >=1.4.259`, `trusted-worker`, comandos, statusBar, customEditor `.orqboard`) | **Remover** |
| I-81 | `plugin/src/worker.ts`, `agentes.ts`, `orquestrador.ts`, `permissoes.ts`, `tarefas.ts`, `decisoes.ts`, `protocol.ts`, `skill.ts`, `worker.test.ts` | Worker do plugin: painéis, eventos, hooks e comandos do Orca; `skill.ts` é o instalador antigo da skill (substituído por `app/src/main/registro/skill.ts`) | **Remover** |
| I-82 | `plugin/editor/main.ts`, `sync.ts`, `estilo.ts`, `agentes.ts`, `cartao.ts`, `quadro.ts` | Aba "Quadro" dentro do Orca (`orca.plugin.request`, `orca.document`, variáveis `--orca-*`) | **Remover** |
| I-83 | `plugin/tsconfig.json:2`, `5-6` | Herda `./.orca/types` (pasta gerada pelo Orca, ignorada em `.gitignore:2`) | **Remover** |
| I-84 | `plugin/.gitattributes:1` | `* -text`, vale também para a skill | **Trocar**: levar para a pasta nova da skill, para a comparação byte a byte de `estadoDaSkill` (`app/src/main/registro/skill.ts:15-22`) não mudar com fim de linha |

O app **não importa** nada de `plugin/src` nem de `plugin/editor` (conferido em `app/electron.vite.config.mts`, `vite.servico.config.mts`, `vitest*.mts`, `tsconfig*.json`, `playwright.config.ts`). Tudo o que o app usa de `plugin/` é `plugin/skill/orq`.

### I-G. A skill `orq` e como ela é instalada

**Como a skill é instalada hoje.** O botão "Instalar a skill" (`app/src/renderer/src/App.tsx:313-338`, faixa `AvisosGlobais`) chama `skill.instalar` (`app/src/preload/index.ts:88`, `app/src/main/ipc.ts:307`), que chama `motor.instalarSkill()` (`app/src/main/estado.ts:1612-1620`). Ele copia, com `cpSync` recursivo, a pasta `origemDaSkill(raizDoRepo)` = `<raiz>/plugin/skill/orq` (`app/src/main/registro/skill.ts:10`, `24-28`) para `~/.claude/skills/orq` ou `ORQ_SKILL_DIR` (`:13`). A raiz é o repositório em desenvolvimento e `process.resourcesPath` no app instalado (`app/src/main/index.ts:80-81`), onde a skill chega pelo `extraResources` de `app/electron-builder.yml:29-32` (`from: ../plugin/skill/orq`, `to: plugin/skill/orq`). O estado (`ok`, `ausente`, `desatualizada`) compara `SKILL.md`, `scripts/orq.mjs` e `scripts/registro.mjs` byte a byte (`skill.ts:8`, `15-22`), e "Nova conversa" é recusada sem a skill `ok` (`estado.ts:1244-1245`).

**Depende do plugin do Orca?** Não. Depende só de a pasta `<raiz>/plugin/skill/orq` existir. O plugin tinha o próprio instalador (`plugin/src/skill.ts:11-13`, comando `orquestrador.instalarSkill`), que sai com ele. O app também embute o `registro.mjs` no bundle por import relativo (12 arquivos de produção e 10 de teste, lista em I-46b).

**Onde a skill passa a morar:** ver Q5 (recomendação: `skill/orq` na raiz).

| # | Arquivo:linha | O que é | Ação |
|---|---|---|---|
| I-46b | Imports relativos de `plugin/skill/orq/scripts/registro.mjs`: produção em `app/src/main/canal/workers.ts:22`, `estado.ts:5`, `kanban.ts:6`, `orca/envio.ts:7`, `registro/decisoes.ts:16`, `registro/fila.ts:15`, `registro/gasto.ts:5`, `registro/projetos.ts:19`, `terminais/conversaNaBranch.ts:8`, `terminais/sessoesDoApp.ts:8`, `terminais/titulos.ts:8`, `uso/servico.ts:14`; testes em `canal/tarefaPropor.test.ts:7`, `estado.test.ts:5`, `registro/decisoes.test.ts:15`, `registro/fila.test.ts:17`, `registro/gasto.test.ts:5`, `registro/projetos.test.ts:19`, `terminais/conversaNaBranch.test.ts:11`, `terminais/sessoesDoApp.test.ts:8`, `app/test/aceite/computer.test.ts:17`, `app/test/aceite/terminal.test.ts:15` | Caminho da skill | **Trocar** o caminho (Q5) |
| I-90 | `plugin/skill/orq/SKILL.md:3` (description), `8` | "agente orquestrador do plugin Orquestrador do Orca"; "acompanha por um quadro no Orca" | **Trocar** por "do app Houdini" / "no Houdini". A descrição decide quando a skill dispara: manter os gatilhos atuais |
| I-91 | `plugin/skill/orq/SKILL.md:149-150`, `168`, `170`, `171` | "confira onde você roda"; **Fora do app** (sem `ORQ_APP_CANAL`): skill `orchestration` do Orca, worktree próprio, sem modelo; etiqueta `[orq:...]` | **Remover** o caminho fora do app e a etiqueta; no lugar, a regra da Q4 |
| I-92 | `plugin/skill/orq/SKILL.md:251` | "Nunca aprove um pedido de permissão de worker, mesmo que o Orca ofereça" | **Trocar** (tirar a segunda parte; a regra fica) |
| I-93 | `plugin/skill/orq/references/contrato-worker.md:72`, `162` | "(aberta ... pelo Orca ou trazida do Orca)"; "Fora do app (orquestração do Orca) não há escolha de modelo" | **Trocar** a primeira ("conversa antiga, sem `gasto`"); **Remover** a segunda |
| I-94 | `plugin/skill/orq/references/estrategias/avaliar-revisar.md:33-34`; `conselheiro.md:22`, `29-30`, `48`; `corrigir-ate-passar.md:29`, `51`; `explorar-antes.md:30`; `pedido-a-entrega.md:30`, `32`; `planejar-grande.md:32`, `54`; `time-especialistas.md:31`, `51`; `executar-por-unidade.md:33` | "Fora do app (sem `ORQ_APP_CANAL`), inicie pela skill de orquestração do Orca", "pelo canal de perguntas do Orca", "fora dele o Orca avisa a entrega" | **Remover** as frases |
| I-95 | `plugin/skill/orq/scripts/canal.mjs:2`, `12`; `orq.mjs:104`; `canal.test.mjs:68-72` | Comentário e mensagem de `pedir()` sem `ORQ_APP_*`: "abra os workers pela orquestração do Orca"; ajuda do `orq.mjs`; nome do teste | **Trocar** a mensagem pela da Q4 ("este terminal não é do Houdini: workers só abrem num terminal do app"); o teste confere o texto novo |
| I-96 | `plugin/skill/orq/scripts/perfis.test.mjs:13`, `29`; `escritorio.test.mjs:15`; `registro.test.mjs:1094` | Raiz calculada 4 níveis acima; substituição de `'../orca/envio'` | **Trocar** a profundidade se a pasta mudar (Q5) e o caminho de `Recusa` (I-09). `registro.test.mjs:1098` (`git show 2b48122:plugin/skill/orq/...`) é caminho de commit antigo: **Manter** |
| I-97 | `plugin/skill/orq/scripts/registro.mjs:1259-1266`; `registro.test.mjs:34`, `240` | `garantirQuadro()` cria `quadro.orqboard`, só chamado pelo plugin | **Remover** (S3) |

### I-H. `package.json`, documentos e arquivos fora de `app/src`

| # | Arquivo:linha | O que é | Ação |
|---|---|---|---|
| I-100 | `package.json:5` | `description`: "App do Windows e plugin do Orca para ..." | **Trocar** ("App do Windows para acompanhar e responder as sessões de IA de todos os projetos.") |
| I-101 | `package.json:10`, `13-15`, `17-20` | `typecheck: tsc -p plugin`, `test:plugin: orca plugin test`, `validate: orca plugin validate`, `check` que encadeia os três; devDeps `@types/node` e `typescript`, usadas só por `tsc -p plugin` | **Remover** os três scripts e as devDeps (o `package-lock.json` da raiz muda); `check` fica com os testes da skill |
| I-102 | `package.json:11-12` | `test:registro`, `test:perfis` em `plugin/skill/orq/scripts/` | **Trocar** o caminho (Q5) |
| I-103 | `app/package.json:6` | `description`: "... de todos os projetos do Orca numa janela própria." | **Trocar** |
| I-104 | `README.md:191`, `318-319`, `338-339`, `356-366`, `381` | Linha "Orca" na tabela de requisitos, "a skill vem de `plugin/skill/orq`", tabela de pastas, seção "Plugin do Orca (congelado)", aviso de marcas | **Remover** `:191` e `:356-366`; **Trocar** `:318-319` e `:338-339` para a pasta nova; `:381`: **Manter** "Orca" na lista de marcas só se o THIRD_PARTY_NOTICES continuar citando o Orca (continua, I-106) |
| I-105 | `SECURITY.md` | Não cita o Orca (conferido) | Nada a fazer |
| I-106 | `THIRD_PARTY_NOTICES.md:11`, `72`, `131-139` | Caminhos `plugin/skill/orq/...`; seção "Orca (computer use no Windows)" com a origem do `runtime.ps1` | **Trocar** `:11` e `:72` para a pasta nova; **Manter** `:131-139`: é atribuição de código de terceiros que o app ainda distribui, não dependência |
| I-107 *(extra)* | `app/electron-builder.yml:29-32` | `extraResources` da skill | **Trocar** (Q5) |
| I-108 *(extra)* | `app/test/aceite/sair-do-orca.test.ts` (36 ocorrências); `aceite.test.ts` (`:1-3`, `9-16`, `54-71`, `150-152`); `terminal.test.ts:1`, `18`, `26`, `96`, `127`, `325-328`; `tarefas.test.ts:1`, `27`, `176`, `218`; `computer.test.ts:26`, `121`; `uso.test.ts:4`, `148`; `servico.test.ts:27`; `app/test/amostras/agent-list.json` | Aceites contra o Orca real (`criarCli()`, `repo list`, "projeto registrado no Orca", AT-019, AT-T15) | **Remover** `sair-do-orca.test.ts`, `aceite.test.ts` (só testa o Orca) e `agent-list.json`; **Trocar** os outros para achar o projeto de rascunho na lista do app e tirar o `orca: criarCli()`; `uso.test.ts` AT-U20 continua valendo sem citar `orca account` |
| I-109 *(extra)* | `app/scripts/aceite.mjs:1-14` | Roteiro "contra o Orca e o Claude Code reais", `-- sair-do-orca`, `ORQ_ACEITE_PROJETO=<nome no Orca>` | **Trocar** |
| I-110 *(extra)* | `app/scripts/ensaio-atualizacao.mjs:64`, `69-70`, `815`, `1076`, `907` | `ORCA_EXE` apontado para um executável inexistente; projetos de ensaio com `origem`/`orcaId`; caminho `plugin/skill/orq` | **Trocar** (sem `ORCA_EXE`, sem `orcaId`, caminho novo) |
| I-111 *(extra)* | `app/scripts/houdini-computer/runtime.ps1` (490 ocorrências: `OrcaDesktopWin`, `OrcaSendKeysNamedKeys`, `Resolve-OrcaLaunchExecutable`...), `tela.ps1:317`, `347`, `servidor.mjs:2`, `README.md:12`, `55`, `68` | Motor de computer use copiado do repositório do Orca (atribuído em THIRD_PARTY_NOTICES) | **Manter**: é código de terceiros vendorizado; renomear os identificadores afasta da origem sem ganho. Não chama o Orca |
| I-112 *(extra)* | `app/scripts/statusline.cjs:2` | Comentário "a statusline global (a do Orca)" | **Trocar** |
| I-113 *(extra)* | `.gitignore:2`, `55`, `68-69` | `plugin/.orca/`, `!.claude/kb/orca-plugin/`, `.claude/orq/quadro.orqboard` ("o plugin o recria") | **Remover** |
| I-114 *(extra)* | `.claude/kb/orca-plugin/**`, `.claude/kb/_index.yaml:139-142`, `.claude/kb/project-stack/quick-reference.md:10`, `22`, `26`, `51`, `.claude/sdd/README.md:81`, `.claude/sdd/architecture/ARCHITECTURE.md:25`, `DIVERGENCIAS_DO_PACOTE.md:16` | KB do plugin e referências à pasta `plugin/` | **Remover** a KB (S4) e **Trocar** as referências. Os 36 documentos de `.claude/sdd/features/` que citam `plugin/skill/orq` são histórico: **Manter** |

---

## Fora do repositório (só informativo, não entra no build)

Lido em 21/12/2026, sem mudar nada. Fica para o Marcus decidir quando e se mexe; o build não toca em `~/.claude`.

| Onde | Linhas | O que diz |
|---|---|---|
| `~/.claude/rules/frota-ia.md` | `:10` | "Worker que edita código roda SEMPRE em worktree isolada do Orca" |
| `~/.claude/rules/sem-pasta-por-feature.md` | `:7` | "Worktree do Orca para Codex/Antigravity (regra frota-ia) continua valendo" |
| `~/.claude/skills/frota-ia/SKILL.md` | `:6`, `24`, `26`, `28`, `31`, `37`, `46` | Cria e remove worktrees com `orca worktree create/rm` e manda usar a skill `orchestration` do Orca (`orca skills get orchestration`) no modo supervisionado. Sem o Orca, essa skill para de funcionar como escrita; o Houdini já abre workers em `.claude/worktrees` |
| `~/.claude/skills/orca-cli` | 28 ocorrências | Link para `~/.agents/skills/orca-cli` |
| `~/.claude/skills/orca-computer-use` | 22 ocorrências | Link para `~/.agents/skills/orca-computer-use`; o Houdini tem computer use próprio (`houdini-computer`) |
| `~/.claude/skills/orchestration` | 29 ocorrências | Link para `~/.agents/skills/orchestration` |
| `~/.claude/skills/orq` (cópia instalada da skill) | `SKILL.md:3`, `8`, `168`, `171`, `251` | Mesmo texto antigo do repositório. Atualiza sozinha pelo botão "Instalar a skill" depois do build: o app a verá como `desatualizada` (`app/src/main/registro/skill.ts:15-22`) |
| `~/.claude/skills/orcamento` | — | Falso positivo ("orçamento") |
| O próprio Orca | — | Programa instalado, `%APPDATA%\orca` e o plugin carregado em modo de desenvolvimento (`orca plugin dev load ./plugin`, README.md:362). Desinstalar é com o Marcus; se o plugin ainda estiver carregado quando `plugin/` sumir, o Orca só deixa de achá-lo |

`app/src/main/terminais/opencode.test.ts:281` nega `orca-cli` e `orchestration` ao OpenCode; se o Marcus apagar essas skills, a linha pode sair numa entrega futura.

---

## Perdas L1 a L9: o que ainda vale hoje

O DEFINE anterior registrou o que o Orca dava e o app não. Conferido de novo em 21/12/2026:

| # | Perda | Situação hoje | Evidência |
|---|---|---|---|
| L1 | Terminais que sobrevivem ao app fechado | **Reposta.** O serviço de terminais é o padrão (`ondeRodam: 'servico'`), sobe solto do app e o app reanexa sem `--resume` | `app/src/main/preferencias.ts:27-31`, `63`; `app/src/main/terminais/servico/lancador.ts:213-221`; `app/src/servico/protocolo.ts:27-39`; `app/src/main/terminais/servico/cliente.ts:1-8`, `ponteDoCanal.ts:1-14` |
| L2 | Estado do Codex | **Reposta em parte.** O app retoma o Codex (`codex resume <id>`, id achado no rollout de `~/.codex/sessions`); o estado ainda vem só da tela, sem ganchos | `app/src/main/terminais/sessaoExterna.ts:67-84`; `sessoesDoApp.ts:2743-2760`, `330`, `373` |
| L3 | Tela de diff | **Vale.** Não há tela de diff no app | busca por "diff" em `app/src/renderer/src/telas` e `componentes`: nada |
| L4 | Navegador embutido | **Vale.** Não há navegador embutido; os agentes usam as próprias ferramentas de navegador (skills e MCPs do Claude Code) | — |
| L5 | App de celular | **Vale** | — |
| L6 | Troca de contas | **Vale.** O app usa a conta padrão do `claude` da máquina (ou `CLAUDE_CONFIG_DIR`); a frente de contas de provedor não começou | `app/src/main/uso/servico.ts:792`; memória `plano-ssh-computer-use-contas` |
| L7 | Computer use | **Reposta.** Servidor `houdini-computer` próprio, com o motor portado do Orca e permissão por sessão | `app/scripts/houdini-computer/`, `app/src/main/computer/`, `app/src/main/terminais/sessoesDoApp.ts:65-66` |
| L8 | Busca no texto de todas as sessões | **Reposta em parte.** O Histórico tem busca combinada com projeto e período; não conferi se ela entra no texto inteiro das transcrições | `app/src/renderer/src/telas/Historico.tsx:3`, `99` |
| L9 | Gestão de worktrees pela tela | **Vale.** O app só cria worktree para worker e conversa, em `.claude/worktrees` | — |

As que ainda valem (L2 em parte, L3, L4, L5, L6, L8 em parte, L9) viram a pergunta Q1.

---

## Dados do Marcus

Lidos em 21/12/2026, só leitura.

| Dado | O que há hoje | O que acontece | Migração mínima |
|---|---|---|---|
| Projetos (`%APPDATA%\orquestrador-app\orquestrador.json`, `projetos`) | 9 projetos: **7 com `origem: 'orca'`**, cujo `id` é o próprio id do repo no Orca (um UUID, igual ao `orcaId`), e 2 com `origem: 'app'` (ids `P-…`). Todos têm `skillsLiberadas`; um tem `logo` | O `id` é a chave das tasks (`${projetoId}/${task}`), das sessões em `sessoes.json` e do consumo; não pode mudar. `migrarProjetosAntigos` hoje transforma em `'orca'` tudo que não é `'app'` (`app/src/main/projetos/lista.ts:52-72`) | **Manter os ids.** Ler aceitando `origem` e `orcaId` e ignorá-los; um projeto no formato mais antigo (sem `origem`) vira projeto do app com o mesmo id. Na próxima gravação, os dois campos somem. `skillsLiberadas`, `logo` e `adicionadoEm` (vazio nos 7 do Orca) ficam como estão |
| `projetosRemovidos`, `trazidasDoOrca` (mesmo arquivo) | Os dois vazios (`[]`) | Só serviam ao Orca | Ignorar na leitura e não gravar mais |
| Sessões (`sessoes.json`) | 200 sessões, todas do app (nenhuma com `origem: 'orca'`; as 6 que citam "Orca" só o fazem no texto da última mensagem) | Nada muda | Nenhuma |
| Conversas `orq` (`.claude/orq/conversas/C-*.json`) | Nenhuma com `orcaSessionId` preenchido nos 5 projetos que têm `.claude/orq` | O campo deixa de ser lido e gravado (`app/src/main/registro/projetos.ts:55`, `160`; `estado.ts:784-799`) | Nenhuma; se aparecer, é ignorado |
| Tasks (`.claude/orq/tasks/*/eventos.jsonl`) | **Uma task** com workers do Orca: `cat-03-etapa-c-revisao-comecando-pelo-fechamento`, no `axion-hub`, concluída em 23/11/2026, com 16 `worker-iniciado` que têm `dispatch` e não têm `workerApp`. Nos outros projetos, todos os workers têm `workerApp`. O texto de `registro.md` cita o Orca em 13 tasks do `orquestrador` | O registro é só de acréscimo; nada é reescrito. O que muda é como o cartão mostra esses 16 workers | Nenhuma no disco; a exibição segue a **Q2** |
| Consumo (`uso.json`) | 17 entradas com `origem: "orca"` e 16 chaves `orca:<sessão>` (as pistas 4 e 5 do tracker) | O tipo deixa de ter `'orca'` | Leitura tolerante: entrada antiga com `'orca'` vira a origem que a Q2 escolher, sem perder o valor já somado |
| Sessões que só existem no Orca | Não contadas: o brief proíbe rodar `orca`. `trazidasDoOrca` vazio mostra que o "Trazer para o app" nunca foi usado até o fim. As transcrições dessas sessões ficam em `~/.claude/projects` (premissa A-S2 do DEFINE anterior: a pasta do perfil do Orca é junção para ela), então o texto da conversa não se perde; só a entrada na lista do app | Depois do build, o app não as lista nem as abre | Segue a **Q3** |
| Skill instalada (`~/.claude/skills/orq`) | Cópia com o texto antigo | Fica `desatualizada` até o Marcus clicar em "Instalar a skill" | Nenhuma além do botão (ou instalação automática, se o design decidir) |

---

## Perguntas abertas

Nenhuma delas o worker decide sozinho: são perdas ou mudanças que o Marcus vê. Cada uma tem a recomendação primeiro.

**Q1. As perdas que ainda valem.** [NEEDS CLARIFICATION]
L3 (diff), L4 (navegador embutido), L5 (celular), L6 (troca de contas), L9 (worktrees pela tela), e as partes que faltam de L2 (estado do Codex por ganchos) e L8 (busca no texto inteiro). Para cada uma:
- **(a) Aceitar a perda e remover o Orca já** (recomendado para todas, porque o pedido foi "não temos mais nada a ver com Orca" e o Marcus já usa o Houdini como principal);
- (b) aceitar agora e abrir uma task futura para repor (dizer quais);
- (c) repor antes de remover o Orca (atrasa esta entrega).

**Q2. Workers e consumo antigos do Orca.** [NEEDS CLARIFICATION]
Os 16 workers da task `cat-03-…` do `axion-hub` e as 17 entradas de consumo com `origem: 'orca'`.
- **(a) Mostrar como "worker antigo, fora do app"**, sem sessão ligada, e manter o consumo já somado com origem `'externo'` (recomendado: não perde histórico e tira o nome do Orca da tela);
- (b) deixar de mostrar esses workers no cartão e descartar as entradas de consumo antigas;
- (c) manter como está, com o rótulo "worker do Orca" (contraria M8).

**Q3. Sessões que ainda vivem no Orca.** [NEEDS CLARIFICATION]
- **(a) Versão-ponte:** antes de atualizar para a versão sem o Orca, o Marcus traz pela versão atual ("Trazer para o app") as conversas que quer continuar; as outras ficam só como transcrição em `~/.claude/projects`, retomáveis à mão com `claude --resume` (recomendado: não cria escopo novo);
- (b) o build ganha "Abrir uma conversa antiga" no Histórico, que lista as transcrições de `~/.claude/projects` do projeto e retoma num terminal do app (escopo novo, uma unidade a mais);
- (c) abandonar essas sessões.

**Q4. A skill `orq` usada num Claude Code fora do Houdini.** [NEEDS CLARIFICATION]
Sem o caminho do Orca, fora do app não há como abrir worker.
- **(a) A skill continua registrando no quadro; abrir worker é recusado** com "este terminal não é do Houdini: workers só abrem num terminal do app", e o orquestrador faz a task ele mesmo (estratégia `direto` ou subagentes próprios) ou sobe uma decisão pedindo para o Marcus abrir a conversa no app (recomendado);
- (b) a skill inteira recusa rodar fora do app.

**Q5. Onde a skill passa a morar** (decisão técnica; o design pode fechar sem o Marcus).
- **(a) `skill/orq` na raiz** (recomendado): a origem fica `<raiz>/skill/orq` em desenvolvimento e no app instalado, como hoje; mudam `registro/skill.ts:10`, `electron-builder.yml:31-32`, os 22 imports (I-46b), `package.json:11-12`, os 4 caminhos montados à mão (`estado.test.ts:1404`, `test/aceite/servico.test.ts:27`, `test/aceite/terminal.test.ts:26`, `scripts/ensaio-atualizacao.mjs:907`) e a profundidade de 4 para 3 em `perfis.test.mjs:13`, `escritorio.test.mjs:15`, `registro.test.mjs:1094`;
- (b) `app/skill/orq`: imports mais curtos e a profundidade dos testes não muda, mas a raiz difere entre desenvolvimento (repositório) e instalado (`resources`) e obriga a mexer em `index.ts:81` ou no `to:` do `extraResources`.
Em qualquer das duas, levar o `* -text` do `plugin/.gitattributes` para a pasta nova e manter `ORQ_SKILL_DIR` e `ORQ_REPO`.

---

## Critérios de sucesso

| ID | Critério | Meta |
|---|---|---|
| SC1 | Chamadas ao `orca.exe` com o app aberto por 10 min | 0 (hoje: dezenas por minuto) |
| SC2 | Ocorrências de "orca" no código, fora da lista "Manter" deste DEFINE | 0 |
| SC3 | Projetos, tasks e conversas do Marcus depois da atualização | 9 projetos, com os mesmos ids; as mesmas tasks no Quadro |
| SC4 | Testes | `npm run check` do app e da raiz passam numa máquina sem o Orca instalado |

---

## Testes de aceite

### Sem o Orca

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-R01 | Código depois do build | `grep -rni orca app/src app/test app/scripts plugin skill package.json app/package.json README.md --exclude-dir=node_modules` | Só aparecem os itens marcados **Manter** neste DEFINE (falsos positivos, `FORA_DO_AMBIENTE` de I-54 se ficar, `opencode.test.ts:281`, `houdini-computer/*` e a atribuição em THIRD_PARTY_NOTICES/README:381); `plugin/` e `app/src/main/orca/` não existem |
| AT-R02 | Máquina sem `orca.exe` no PATH, sem `ORCA_EXE` e sem `%LOCALAPPDATA%\Programs\orca` | Abrir o app e usar por 10 min (lista, nova conversa, worker, decisão) | Tudo funciona; nenhum processo `orca` é criado (`desempenho.jsonl` e Gerenciador de Tarefas); nenhuma faixa ou texto cita o Orca |
| AT-R03 | App aberto | Abrir uma sessão qualquer em Conversas | Abre sempre a tela do terminal do app (`ConversaNoTerminal`); não existem os botões "Abrir no Orca" nem "Trazer para o app", nem o cartão de pedido lido da tela |
| AT-R04 | Terminais do app fora do ar (serviço não sobe) | "Nova conversa" | Recusa com "Os terminais do app não estão no ar."; nenhuma conversa é aberta por outro caminho |
| AT-R05 | Orquestrador com decisão pendente, aberto no app | O Marcus responde a decisão no cartão | O aviso é digitado no terminal do app; com o orquestrador fechado, o motivo mostrado é "a sessão do orquestrador não está aberta no app" |
| AT-R06 | Diálogo Projetos | Abrir, ver um projeto que veio do Orca e remover um projeto | Não há etiqueta "veio do Orca"; a confirmação diz "Nada é apagado no disco."; o projeto removido não volta depois de reiniciar |

### Dados do Marcus

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-R10 | Cópia do `orquestrador.json` de 21/12 (7 projetos `origem: 'orca'`, 2 `'app'`, `projetosRemovidos` e `trazidasDoOrca` vazios), numa pasta de dados de teste | Abrir o app nessa pasta | Os 9 projetos aparecem com os mesmos ids, `skillsLiberadas` e `logo`; as tasks de cada um aparecem no Quadro |
| AT-R11 | O mesmo arquivo de AT-R10 | Mudar qualquer preferência (o app grava) | O arquivo gravado não tem `origem`, `orcaId`, `projetosRemovidos` nem `trazidasDoOrca`; os ids e o resto ficam iguais |
| AT-R12 | Lista no formato mais antigo (projetos sem `origem`) | Abrir o app | Cada projeto vira projeto do app com o mesmo id |
| AT-R13 | Conversa `C-*.json` com `orcaSessionId`, `paneKey` e `terminalId` | Abrir o app e a conversa | A conversa abre; os campos são ignorados; nada quebra |
| AT-R14 | (Q2) Task `cat-03-…` do `axion-hub` com 16 workers de `dispatch` sem `workerApp` | Abrir o cartão da task | Os workers aparecem como a Q2 decidir, sem a palavra Orca |
| AT-R15 | (Q2) `uso.json` com as 17 entradas `origem: 'orca'` | Abrir o painel de consumo das tasks afetadas | O valor somado é o mesmo de antes; o rótulo segue a Q2 |
| AT-R16 | (Q3) Conforme a opção escolhida | — | Se (a): o release da versão sem Orca só sai depois de o Marcus confirmar que trouxe o que queria; se (b): o Histórico lista uma transcrição de `~/.claude/projects` que o app não conhecia e "Retomar" abre a mesma conversa num terminal do app |

### Skill e empacotamento

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-R20 | Skill instalada com o texto antigo | Abrir o app novo | A faixa mostra a skill como desatualizada; "Instalar a skill" copia da pasta nova e a faixa some |
| AT-R21 | App empacotado (`electron-builder`) | Abrir `resources` do app instalado | A skill está em `resources/<pasta nova>/orq`; não há `resources/plugin` |
| AT-R22 | (Q4) Terminal comum, sem `ORQ_APP_CANAL` | `node orq.mjs worker iniciar ...` | Recusa com a mensagem da Q4; `orq.mjs evento`, `decisao` e `agora` continuam gravando no registro |
| AT-R23 | Skill depois do build | `grep -ni orca` na pasta nova da skill | Nada, exceto o caminho histórico de `registro.test.mjs:1098` (`git show 2b48122:plugin/...`) |
| AT-R24 | Repositório depois do build | `npm run check` na raiz e no `app/`, sem o Orca instalado | Passam; os testes da skill rodam nos dois (S2) |

### Regressão

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-R30 | Sessões vivas no serviço de terminais | Reiniciar o app | Reanexam como hoje (aceite do SERVICO_DE_TERMINAIS) |
| AT-R31 | Aceites `terminal`, `tarefas`, `computer`, `uso`, `servico` | `npm run aceite` | Passam, achando o projeto de rascunho `orq-probe` na lista do app (o id dele não muda) e sem `orca: criarCli()` |
| AT-R32 | Mensagem com anexo e pedido de abertura de worker | Enviar | Funcionam como antes, com o código movido de `main/orca/envio.ts` (M4) |

---

## Quebra em unidades (sugestão para o build)

| Unidade | O que faz | Itens | Depende de |
|---|---|---|---|
| **U1. Desembaraçar** | Tira o código do app de `main/orca/` para módulos do app, sem mudar comportamento; os testes movem junto | I-03, I-07, I-09, I-10 (parte), imports em I-23, I-49, I-55, I-56, I-57, `perfis.test.mjs:29` | nada |
| **U2. Motor sem Orca** | Apaga `main/orca/`, os ramos, ritmos, deps e canais do Orca no motor, na ponte e no protocolo; lista de projetos só do app com a migração dos dados (M7); registro sem etiqueta, dispatch e pista | I-01 a I-08, I-11 a I-28, I-30 a I-40, I-44, I-46 a I-48, I-60 | U1; Q2 para o worker antigo |
| **U3. Testes do motor** | Refaz `estado.test.ts` sem o CLI falso do Orca e ajusta `lista.test.ts`, `preferencias.test.ts`, `projetos.test.ts` | I-21, I-26, I-28, I-47 | U2 (pode andar junto, no mesmo worker) |
| **U4. Telas** | Apaga AreaDaConversa, CartaoDePedido e TrazerParaOApp; Conversas, Compositor, NovaConversa, Projetos, lista, PainelDaTask e CSS sem o Orca | I-61 a I-75 | U2 (protocolo) |
| **U5. Consumo** | Pistas 4 e 5, `porWorker`, rótulos e leitura tolerante do `uso.json`; comentários de preços e cota | I-41 a I-43, I-50 a I-53 | U2; Q2 |
| **U6. Skill e plugin** | Move a skill (Q5), reescreve o caminho fora do app (Q4), apaga `plugin/`, `garantirQuadro`, scripts e devDeps da raiz, `.gitignore`, KB, README e THIRD_PARTY_NOTICES | I-45, I-46b, I-80 a I-97, I-100 a I-107, I-113, I-114 | U1 (caminho de `Recusa` no `perfis.test.mjs`); Q4, Q5 |
| **U7. Aceites e fechamento** | Aceites e scripts sem o Orca; comentários restantes (S1); a checagem AT-R01 | I-20, I-54, I-58, I-108 a I-112 | U2 a U6 |

U4, U5 e U6 podem correr em paralelo depois de U2, em worktrees separadas; U7 fecha. Q1 e Q3 não mudam o código das unidades, só se há escopo novo (Q3 b vira uma U8) e quando o release sai.

---

## Fora do escopo

- Mexer em `~/.claude` (regras, skills `frota-ia`, `orca-cli`, `orca-computer-use`, `orchestration`): lista informativa acima.
- Desinstalar o Orca, apagar `%APPDATA%\orca` ou descarregar o plugin no Orca.
- Repor as perdas L2 a L9 (a não ser o que a Q1 mandar).
- Reescrever documentos históricos em `.claude/sdd/features/` e os `registro.md` das tasks.
- Renomear identificadores do `runtime.ps1` do computer use (I-111).
- Release: o build entrega a versão; publicar segue o combinado de releases (e a Q3).

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Dados | Ids de projeto não mudam; o registro `.claude/orq` é só de acréscimo e não é reescrito | A migração é só na leitura e na próxima gravação do `orquestrador.json` |
| Dados | Leitura tolerante: arquivo antigo com campo do Orca nunca derruba a leitura | Todos os validadores (`validarRemovidos`, `validarTrazidas`, `migrarProjetosAntigos`, leitor do `uso.json`) aceitam e descartam |
| Técnica | U1 não muda comportamento | Revisão do diff: só mudança de caminho de import e de arquivo |
| Técnica | A comparação byte a byte da skill (`skill.ts:15-22`) continua valendo depois da mudança de pasta | `* -text` vai junto (I-84) |
| Processo | Testes e aceites não usam o Orca do Marcus nem os dados reais; AT-R10 e AT-R11 usam cópia numa pasta de dados de teste (`--user-data-dir`) | — |
| Processo | Build em worktree, typecheck e testes por unidade; nenhum release antes da Q3 resolvida | — |

---

## Premissas

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-R1 | Nenhum código fora de `app/src` lê `origem`, `orcaId`, `projetosRemovidos`, `trazidasDoOrca` ou `orcaSessionId` | Algo quebra ao tirar os campos | [x] Só `app/scripts/ensaio-atualizacao.mjs`, `app/test/aceite/aceite.test.ts` e `sair-do-orca.test.ts`, todos no inventário (I-108, I-110); o `registro.mjs` não cita esses campos |
| A-R2 | Nenhuma sessão do app chega com `fechada: true` ou `adormecida: true` | Tirar os campos muda o Fluxo e o Quadro | [x] O app grava os dois `false` (`app/src/main/terminais/sessoesDoApp.ts:2310-2311`); só `estado.ts:636` (Orca) grava `true`. O design confere os leitores (`shared/fluxo.ts:91`, `Quadro.tsx:58`) |
| A-R3 | O app não importa nada de `plugin/src` nem `plugin/editor` | Apagar `plugin/` quebra o build | [x] Conferido nos configs do vite, vitest, tsconfig e playwright |
| A-R4 | O `check` da raiz passa hoje | Não há base para comparar | [ ] `plugin/.orca/types` não existe nesta worktree, então `tsc -p plugin` provavelmente já falha; irrelevante depois do build, porque o script sai |
| A-R5 | As transcrições das sessões que vivem no Orca estão em `~/.claude/projects` | Q3 (a) perde o texto | [x] Premissa A-S2 do DEFINE anterior (junção da pasta do perfil do Orca), vista em 23/11/2026; não reconferida hoje |

---

## Contexto técnico

| Aspecto | Valor |
|---|---|
| **Repo** | `orquestrador` (app Houdini em `app/`, skill em `plugin/skill/orq` até U6) |
| **Camadas** | Motor (`app/src/main`), ponte (`ipc.ts`, preload, `shared/protocolo.ts`), telas (`app/src/renderer`), skill (`orq.mjs`, `registro.mjs`, `canal.mjs`) |
| **Banco** | Nenhum. Dados em `orquestrador.json`, `sessoes.json`, `uso.json` e `.claude/orq` dos projetos |
| **Dependências novas** | Nenhuma; sai a dependência de execução do `orca.exe` e as devDeps da raiz |

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Cinco dependências concretas, com código |
| Usuário | 3 | Um usuário, mais a skill e quem constrói |
| Objetivos | 3 | M1 a M9 verificáveis por busca e por aceite |
| Sucesso | 2 | Metas com números; AT-R14 a AT-R16 esperam Q2 e Q3 |
| Escopo | 2 | Inventário completo; Q1 e Q3 ainda podem acrescentar uma unidade |
| **Total** | **13/15** | |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 21/12/2026 | Claude (worker da task `remover-o-orca-de-vez`) | Versão inicial: inventário conferido no código, dados do Marcus, perdas reavaliadas, Q1 a Q5 abertas |

## Próximo passo

Responder Q1 a Q4 (Q5 pode ficar com o design). Depois, `/workflow:design .claude/sdd/features/DEFINE_ORQUESTRADOR_REMOVER_O_ORCA.md`.
