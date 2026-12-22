# DESIGN: Orquestrador, remover o Orca de vez

> Desenho técnico da remoção completa do Orca: o código do app sai de `main/orca/`, a skill vai para `skill/orq`, o motor, a ponte e as telas perdem tudo o que só o Orca preenchia, os workers antigos do Orca são escondidos, o consumo antigo do Orca é descartado com cópia, e a skill fora do Houdini registra mas não abre worker. Sete unidades em três ondas, sem dois workers no mesmo arquivo dentro de uma onda.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR_REMOVER_O_ORCA |
| **Data** | 21/12/2026 |
| **Autor** | Claude (worker da task `remover-o-orca-de-vez`, unidade `design`) |
| **DEFINE** | [DEFINE_ORQUESTRADOR_REMOVER_O_ORCA.md](./DEFINE_ORQUESTRADOR_REMOVER_O_ORCA.md) (v1.1: Q1 a Q4 respondidas em D-002 a D-005, de 21/12/2026) |
| **Etapa anterior** | [DESIGN_COMPUTER_USE_NO_APP.md](./DESIGN_COMPUTER_USE_NO_APP.md) termina na Decisão 152; as deste documento começam na 153. As Decisões 23 a 31 ([SAIR_DO_ORCA](./DESIGN_ORQUESTRADOR_SAIR_DO_ORCA.md)) deixam de valer nas partes do Orca (união com `repo list`, "Trazer para o app", `removidos`); a lista própria de projetos (Decisões 23 e 24, parte do app) continua |
| **Repositório / Camada** | `orquestrador` / `app/` inteiro (main, shared, preload, renderer, testes, aceites, scripts), a skill (`plugin/skill/orq` → `skill/orq`), `plugin/` (sai), `package.json` da raiz e documentos |
| **Status** | Pronto para o build |
| **Quem faz o build** | `/workflow:build` na estratégia executar-por-unidade: onda 1 = U1, U2, U3; onda 2 = U4, U5, U6; onda 3 = U7. Cada unidade num worker em worktree própria, no modelo `claude-opus-5-5` (U1 e U3 são mecânicas e podem ir num modelo menor, a critério do orquestrador) |
| **Versão que sai** | **0.9.0** (minor: funções saem e a skill muda de lugar dentro de `resources`). Hoje `app/package.json:4` está em 0.8.1 |

Nenhum marcador de esclarecimento veio do DEFINE nem foi criado aqui. As escolhas técnicas que D-002 a D-005 não cobrem estão nas Decisões 153 a 165, com a alternativa descartada; nenhuma perde algo que o Marcus pediu.

---

## Visão geral

```text
 HOJE                                                   DEPOIS
 ────                                                   ──────
 tick 250 ms ─┬─ agent list / terminal list /           tick 250 ms ── sessões do app (catálogo + serviço de terminais)
              │  repo list / worker-show (orca.exe)                    conversa (1,5 s) só do app
              └─ sessões do app                                        nenhum processo orca
 Sessao { origem: 'app'|'orca', painel, adormecida,     Sessao { ... }   (sem origem e sem os campos do Orca, U7)
          fechada, aceitaEscrita, pedido, trazer }
 Conversas ── app? ConversaNoTerminal : AreaDaConversa  Conversas ── ConversaNoTerminal (estado vazio próprio)
 Nova conversa ── app? sessoesDoApp : agent launch      Nova conversa ── sessoesDoApp; sem terminais: recusa
 projetos = lista do app ∪ repo list (mesclarComOrca)   projetos = lista do app (ids mantidos; origem/orcaId lidos e esquecidos)
 workers da task = do app + do Orca (dispatch)          workers da task = só os do app (worker-iniciado sem workerApp é pulado)
 uso.json: ligações app + orca (pistas 4 e 5)           uso.json: só app; na 1ª abertura, cópia uso.json.antes-sem-orca e descarte
 skill em plugin/skill/orq (+ plugin do Orca)           skill em skill/orq; plugin/ não existe
 skill fora do app: workers pela orchestration do Orca  skill fora do app: registra; `worker ...` recusa e manda abrir no Houdini

 Ondas do build
   1: U1 mudanças de casa ‖ U2 telas sem Orca ‖ U3 documentos          (nada muda de comportamento no motor)
   2: U4 motor sem Orca   ‖ U5 consumo        ‖ U6 skill sem Orca      (remoção; os tipos da Sessao ainda existem)
   3: U7 tipos e fechamento                                             (tira os campos do Orca dos tipos e fecha a busca)
```

---

## Componentes

| Componente | O que muda | Onde |
|---|---|---|
| Código do app que morava no Orca | `Recusa` ganha casa própria; anexos e pedido de abertura vão para um módulo do app; `pastaDasTranscricoes` e `LIMITE_DA_CONVERSA` vão para a transcrição do app | `app/src/main/recusa.ts` (novo), `app/src/main/pedido.ts` (novo), `app/src/main/terminais/transcricaoDoApp.ts` |
| Motor | Sem CLI, sem ritmos do Orca, sem "Trazer", sem pedido lido da tela; Nova conversa só pelo app | `app/src/main/estado.ts`, `index.ts`, `ipc.ts`, `terminais/sessoesDoApp.ts` |
| Ponte e protocolo | Saem `Estado.orca`, cinco canais e cinco pontes (onda 2); saem `OrigemDaSessao` e os campos do Orca da `Sessao` e o `dispatch` do `WorkerDaTask` (onda 3) | `app/src/shared/protocolo.ts`, `app/src/preload/index.ts`, `app/src/shared/regras.ts` |
| Lista de projetos | Só do app; leitura tolerante dos campos antigos | `app/src/main/projetos/lista.ts`, `app/src/main/preferencias.ts` |
| Registro | Workers antigos do Orca pulados; sem etiqueta `[orq:...]`, sem dispatch, sem pista `orcaSessionId` | `app/src/main/registro/projetos.ts`, `decisoes.ts` |
| Consumo | Sem pistas 4 e 5; migração única do `uso.json` com cópia | `app/src/main/uso/ligacoes.ts`, `servico.ts`, `semOrca.ts` (novo), `app/src/shared/uso.ts` |
| Telas | Uma tela de conversa; sem marcador, etiqueta e textos do Orca | `app/src/renderer/src/**` |
| Skill | Muda de pasta; fora do app registra e recusa worker; sem `garantirQuadro` | `skill/orq/**` |
| Empacotamento e scripts | `extraResources` da pasta nova; raiz sem `typecheck`/`validate`/`test:plugin`; testes da skill nos dois `check` | `app/electron-builder.yml`, `package.json`, `app/package.json` |

---

## Decisões

### Decisão 153: Três ondas, com os tipos da sessão por último

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Contexto:** a estratégia executar-por-unidade põe workers diferentes em paralelo, cada um na própria worktree, a partir da mesma base. O brief proíbe dois workers no mesmo arquivo dentro de uma onda. O campo `Sessao.origem` e os outros do Orca aparecem em fixtures de pelo menos dez arquivos de teste de áreas diferentes (`estado.test`, `sessoesDoApp.test`, `registro/projetos.test`, `fluxo.test`, `util.test`, `eventosDoChat.test`, `leituraDaConversa.test`, `acoesDaSessao.test`, `decisoes.test`, `gasto.test`). Tirar o campo do tipo quebra a compilação de todos de uma vez.

**Escolha:**
1. **Onda 1, preparar sem mudar o motor.** U1 só move código e caminhos; U2 faz as telas pararem de *ler* o que só o Orca preenche (o protocolo não muda); U3 mexe só em documentos.
2. **Onda 2, remover o comportamento.** U4 apaga o Orca do motor e tira do protocolo só o que nenhum arquivo de outra unidade da onda usa: `Estado.orca`, as cinco pontes, `PreparoDoTrazer`, `CandidataDeTranscricao`, `Projeto.origem`/`orcaId`, `ProjetoNaTela.origem`. U5 (consumo) e U6 (skill) não tocam em arquivo da U4.
3. **Onda 3, tirar os tipos.** U7, sozinha, tira da `Sessao` `origem`, `tipo: 'chat'`, `painel`, `adormecida`, `fechada`, `aceitaEscrita`, `pedido` e `trazer`, os tipos `OrigemDaSessao`, `PodeTrazer` e `PedidoDoAgente`, renomeia `WorkerDaTask.dispatch` (Decisão 160) e corrige as fixtures que o compilador apontar. Também fecha os comentários restantes, os scripts e a busca AT-R01.

**Regra que vale para toda unidade:** o `npm run typecheck` do `app/` e os testes dos arquivos da unidade passam **na worktree da unidade, sozinha**. Quem integra a onda roda `npm run check` no `app/` e na raiz depois de juntar as branches.

**Alternativas descartadas:**
1. Duas ondas, com a U4 tirando também os tipos da sessão: a U4 teria de editar as fixtures de `registro/projetos.test.ts`, `shared/uso.ts` e outros arquivos da U5, ou a U5 teria de esperar. Uma unidade gigante, ou colisão.
2. Tornar os campos opcionais na onda 1 e tirar na 2: troca uma onda por uma mudança de tipo que se espalha por leitores que comparam com `false`/`'app'`, sem ganho, e ainda deixa a limpeza das fixtures para alguém.

**Consequências:** entre as ondas, o app não é publicável (na onda 1 as telas já não mostram o Orca mas o motor ainda o chama). Nada é publicado antes do fim da onda 3. A U7 mexe em arquivos de várias áreas, mas só remove campo e fixture: o diff é mecânico.

---

### Decisão 154: Onde mora o código do app que estava em `main/orca/`

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Contexto:** `orca/envio.ts` mistura código do Orca (`terminal send`, `agent launch`, resposta de pedido) com código do app usado por `ipc.ts:12`, `registro/gasto.ts:8`, `terminais/sessoesDoApp.ts:27` e `eventosDoChat.test.ts:9`. `pastaDasTranscricoes` (`orca/transcricao.ts:24-26`) é função pura usada por `sessoesDoApp.ts:28` e `estado.ts:59`. `LIMITE_DA_CONVERSA = 60` (`orca/conversa.ts:11`) é usado por `terminais/transcricaoDoApp.ts:6`. Não existe `app/src/main/pedido*` nem `recusa*`.

**Escolha:**

| Vai para | O que | Vem de |
|---|---|---|
| `app/src/main/recusa.ts` (novo) | `export class Recusa extends Error {}` | `orca/envio.ts:27` |
| `app/src/main/pedido.ts` (novo) + `pedido.test.ts` | `PASTA_DE_ANEXOS`, `LIMITE_DO_TEXTO`, `LIMITE_DE_ANEXOS`, `textoComAnexos`, `validarAnexos`, `gravarImagem`, `pedidoDeAbertura`, `PedidoValidado`, `validarPedido`, `SECAO_DE_ANEXOS`, `gravarPedido` | `orca/envio.ts:17-19`, `31-44`, `161-250` |
| `app/src/main/terminais/transcricaoDoApp.ts` | `pastaDasTranscricoes`, `LIMITE_DA_CONVERSA` | `orca/transcricao.ts:24-26`, `orca/conversa.ts:11` |

Ficam em `orca/envio.ts` até a U4 apagá-lo: `argsDeEnvio`, `enviarMensagem`, `enviarAvisoFixo`, `sequenciaDaTecla`, `responderPedido`, `novaConversa`, `ConversaAberta`, `telaImpedeEnter`, `enviarTecla`, `SEQUENCIAS`, `ESPERA_DO_MENU_MS` e a reexportação de `podeEnviar` (regra do Orca, sai com ele). Os arquivos de `orca/` que usavam o código movido (`envio.ts`, `identificar.ts:9-10`, `trazer.ts:6`, `transcricao.ts`, `conversa.ts`) passam a importar das casas novas: `main/orca/` pode depender do app; o app não depende mais de `main/orca/` para nada que fica.

No `envio.test.ts`, os blocos `describe('anexos')` (`:144`) e `describe('pedidoDeAbertura')` (`:302`) mudam para `pedido.test.ts`. Os casos `:260`, `:268`, `:279` e `:291` (dentro de `describe('novaConversa')`, pelo `agent launch`) conferem `validarPedido` e `gravarPedido`: a U1 escreve casos equivalentes chamando as duas funções direto em `pedido.test.ts` e deixa os originais onde estão (saem com o arquivo na U4). `describe('podeEnviar')` (`:68`) fica: é do Orca.

**Motivo:** `Recusa` não é "do pedido": é o erro de recusa de todo o processo de fundo (IPC, gasto, decisões). Um arquivo de uma linha evita que `registro/gasto.ts` importe o módulo do pedido só pelo erro, e dá ao `perfis.test.mjs:29` um alvo de substituição simples (`'../recusa'`). A transcrição do app já é dona do limite e da pasta.

**Alternativas descartadas:**
1. `app/src/main/pedido/` como pasta com vários arquivos: são 120 linhas coesas; pasta não paga.
2. `pastaDasTranscricoes` em `shared/`: depende de `homedir`, é só do processo de fundo.

**Consequências:** M4 cumprido com diff de movimentação; AT-R32 continua provado pelos mesmos casos, agora em `pedido.test.ts`.

---

### Decisão 155: A sessão é só do app, e `fechada`/`adormecida` saem

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Contexto:** só o Orca grava `adormecida: true` (`orca/sessoes.ts:110`) e `fechada: true` (`estado.ts:636`, laço que só roda para sessão do Orca). O app grava os dois `false` (`terminais/sessoesDoApp.ts:2310-2311`). Os leitores: `registro/projetos.ts:301`, `339`, `348` (filtro `!s.fechada`); `shared/fluxo.ts:91` (depois de `encerrada`, `:90`); `renderer/src/util.ts:51-52` (`estadoVisivel`), `86-87`, `105-107`; `PainelDaTask.tsx:589`; `LinhaDaSessao.tsx:113`, `142`; CSS `estilo.css:683`, `1184`. `Quadro.tsx:58` **não** lê o campo: usa a string `'fechada'` como estado da lâmpada.

**Escolha:** `fechada` e `adormecida` saem do protocolo na U7, junto com os outros campos do Orca. Como todos os valores gravados hoje são `false`, nenhum leitor muda de comportamento: cada filtro `!s.fechada` some, `estadoVisivel` vira `encerrada ? 'encerrada' : estado`, `estaInativa` fica só com `encerrada`. A chave `'fechada'` de `ROTULO_DO_ESTADO` (`util.ts:9-16`) **fica**, porque `EstadoDoWorker` (`protocolo.ts:262`) e a lâmpada do Quadro a usam; `'adormecida'` sai. O estado de node `'fechado'` do Fluxo fica (vem de `encerrada`).

A U2 (onda 1) já faz as telas pararem de ler `adormecida`, `fechada`, `origem`, `pedido`, `trazer` e `estado.orca`; a U7 só tira os campos do tipo e das fixtures.

**Alternativas descartadas:**
1. Dar a `fechada` um sentido próprio do app (ex.: terminal perdido sem `encerrada`): não há caso hoje; criar estado novo é escopo novo.

**Consequências:** a lista, o Histórico e o Fluxo mostram exatamente o que mostram hoje para sessões do app. O texto "encerradas, fechadas e adormecidas" (`Historico.tsx:244`, `ListaDeSessoes.tsx:253`) vira "encerradas".

---

### Decisão 156: "Nova conversa" sem terminais do app recusa

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Contexto:** `estado.ts:1257-1263` cai no Orca quando `deps.app?.()` não existe (recusa "O Orca não está aberto." em `:1257`, `envio.novaConversa` em `:1258`). Já existe a recusa `'os terminais do app não estão disponíveis'` em `:1024`.

**Escolha:** sem app, `novaConversa` lança `new Recusa('Os terminais do app não estão no ar.')`, depois das checagens de gasto, pasta e skill (`:1241-1245`) e no lugar do ramo do Orca. A janela (`NovaConversa.tsx`) mostra a mesma frase na faixa quando `!estado.terminaisDoApp`, mostra sempre o seletor de modo (a dica "Pelo Orca a conversa abre sem modo de gasto" sai) e desabilita "Abrir". A Decisão 82 ([MODOS_DE_GASTO](./DESIGN_MODOS_DE_GASTO.md)) deixa de valer.

**Alternativas descartadas:**
1. Reusar o texto de `:1024`: "não estão disponíveis" diz menos que "não estão no ar" e o DEFINE (AT-R04, I-66) já fixou o texto que o Marcus vê.

**Consequências:** AT-R04 é unitário (`estado.test`, motor sem `app`) e visual (faixa).

---

### Decisão 157: A skill passa a morar em `skill/orq`, na raiz (Q5)

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Contexto:** a skill está em `plugin/skill/orq` e `plugin/` sai. O app a acha por `origemDaSkill(raizDoRepo)` (`registro/skill.ts:10`), com `raizDoRepo` = repositório em desenvolvimento e `process.resourcesPath` instalado (`index.ts:81`); o `extraResources` copia `../plugin/skill/orq` para `plugin/skill/orq` (`electron-builder.yml:30-32`). Os scripts e testes da skill calculam a raiz com 4 `..` (`perfis.test.mjs:13`, `escritorio.test.mjs:15`, `registro.test.mjs:1094`).

**Escolha:** `skill/orq` na raiz do repositório (opção (a) do DEFINE).
- `origemDaSkill = join(raizDoRepo, 'skill', 'orq')`; `extraResources: from ../skill/orq, to skill/orq`; `index.ts:81` não muda.
- Os 22 imports de `registro.mjs` (lista I-46b do DEFINE) perdem um nível: `../../../../plugin/skill/orq/scripts/registro.mjs` vira `../../../skill/orq/scripts/registro.mjs` a partir de `app/src/main/<pasta>/`, e assim por diante conforme a profundidade de cada arquivo.
- A raiz nos testes da skill passa de 4 para 3 `..`. `registro.test.mjs:1098` (`git show 2b48122:plugin/skill/orq/...`) continua com o caminho antigo: é caminho dentro de um commit antigo.
- O `* -text` de `plugin/.gitattributes` vai para `skill/.gitattributes` (fora de `orq/`, para não ser copiado para `~/.claude/skills/orq` pelo `cpSync`). A comparação byte a byte de `estadoDaSkill` (`skill.ts:15-22`) continua sem diferença de fim de linha.
- `ORQ_SKILL_DIR` e `ORQ_REPO` continuam.

**Motivo:** a mesma raiz vale em desenvolvimento e instalado, como hoje; só muda um segmento de caminho, sem mexer em `index.ts:81` nem no `to:` com caminho diferente do `from:`. A skill é um produto à parte do app (roda no `node` do sistema, fora do bundle), e ficar fora de `app/` deixa isso claro.

**Alternativas descartadas:**
1. `app/skill/orq`: a raiz difere entre desenvolvimento e instalado e obriga a mexer em `index.ts:81` ou num `to:` assimétrico; os imports ficam mais curtos, mas é só isso.

**Consequências:** `git mv plugin/skill/orq skill/orq` preserva o histórico. A cópia instalada (`~/.claude/skills/orq`) fica `desatualizada` até o Marcus clicar em "Instalar a skill" (Decisão 165).

---

### Decisão 158: Fora do Houdini, a skill registra e recusa worker (Q4)

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Contexto:** todas as ações `worker ...` do `orq.mjs` (`ACOES_DE_WORKER`, `orq.mjs:132`) passam por `pedir()` do `canal.mjs`, que já recusa sem `ORQ_APP_CANAL`/`ORQ_APP_TERMINAL`/`ORQ_APP_FICHA` (`canal.mjs:7`, `12`), com o texto "abra os workers pela orquestração do Orca". O orquestrador sai com código 1 (`orq.mjs:713`). D-005: a skill continua registrando no quadro e o worker é recusado com a mensagem de abrir a conversa no app.

**Escolha:**
- A mensagem de `canal.mjs:12` passa a ser: `este terminal não é do Houdini: workers só abrem num terminal do app. Abra a conversa no Houdini ou faça a task você mesmo`. O comentário de `canal.mjs:2` e a ajuda de `orq.mjs:104` ("Workers no Houdini (só num terminal do app; fora dele, `worker` é recusado):") mudam junto.
- `evento`, `estrategia`, `decisao`, `agora`, `task` e o resto do `orq.mjs` não mudam: gravam no registro dentro ou fora do app.
- `SKILL.md:149-150`, `168-171`: some o caminho "Fora do app" pela skill `orchestration` e a etiqueta `[orq:...]`. No lugar, uma regra curta: "Fora de um terminal do Houdini (sem `ORQ_APP_CANAL`), `worker` é recusado. Faça a task você mesmo (estratégia `direto`, com subagentes de leitura se precisar) ou suba uma decisão pedindo para o Marcus abrir a conversa no Houdini."
- As oito estratégias e `contrato-worker.md` perdem as frases do Orca (I-93, I-94). `SKILL.md:251` fica "Nunca aprove um pedido de permissão de worker."
- A `description` da `SKILL.md` troca "do plugin Orquestrador do Orca" por "do app Houdini" e mantém todos os gatilhos atuais.

**Alternativas descartadas:**
1. A skill inteira recusar fora do app: opção (b) da Q4, não escolhida.
2. Recusar só `worker abrir` e deixar `esperar`/`ler`/`listar` irem ao canal: sem canal não há o que ler; a recusa única no `pedir()` já cobre todas e é a que existe.

**Consequências:** AT-R22 é provado por `canal.test.mjs` (o caso de `:68-72` passa a conferir o texto novo).

---

### Decisão 159: Lista de projetos só do app, com os mesmos ids

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Contexto:** o `orquestrador.json` do Marcus tem 9 projetos: 7 com `origem: 'orca'`, cujo `id` é o UUID do repo no Orca, e 2 com `origem: 'app'` (ids `P-…`). O `id` é chave das tasks, das sessões e do consumo. `migrarProjetosAntigos` (`projetos/lista.ts:52-72`) já monta só os campos conhecidos. `preferencias.ts` lê campo a campo (`criarGuarda`, `:229-249`) e grava o objeto `atual` inteiro (`salvar`, `:252-260`, `gravarJson` atômico em `:109-114`), então um campo que sai do tipo e da leitura some na primeira gravação.

**Escolha:**
- `ProjetoGuardado` perde `origem` e `orcaId`; `Projeto` e `ProjetoNaTela` (protocolo) perdem `origem`/`orcaId`.
- `migrarProjetosAntigos` aceita qualquer projeto com `id`, `nome` e `caminho` válidos, **com ou sem** `origem`/`orcaId`, e devolve só os campos do app (`id`, `nome`, `caminho`, `adicionadoEm`, `skillsLiberadas`, `logo`, conforme o tipo atual). Projeto no formato mais antigo, sem `origem`, vira projeto do app com o mesmo `id`.
- `Removido`, `validarRemovidos`, `mesclarComOrca` e o `import type { RepoDoCli }` (`lista.ts:8`) saem. `adicionarPasta` deixa de mexer em `removidos`; `removerProjeto` só tira da lista.
- `preferencias.ts`: saem `Trazida`, `LIMITE_DE_TRAZIDAS`, `validarTrazidas`, `projetosRemovidos`, `trazidasDoOrca` do `Guardado`, do `PADRAO`, da leitura e os acessores `removidos`/`salvarRemovidos`/`trazidas`/`salvarTrazidas`.
- Nenhuma cópia do `orquestrador.json` é feita: só somem campos do Orca, os ids e o resto ficam (D-003 pediu cópia só para o descarte do consumo).

**Exceção conhecida:** `vigiarSemprePermitidos` (`preferencias.ts:293-318`) relê o arquivo e grava `{...lido, appsSemprePermitidos}`, preservando campos desconhecidos. Se essa for a primeira gravação depois da atualização, os campos antigos ficam até a próxima gravação comum. Inofensivo (ninguém lê), e AT-R11 usa uma gravação comum.

**Alternativas descartadas:**
1. Migrar os ids para `P-…`: obrigaria reescrever tasks, sessões e consumo; contraria M7.
2. Remover os campos já na leitura, gravando na hora: grava sem mudança pedida pelo Marcus; a próxima gravação comum basta.

**Consequências:** AT-R10, AT-R11 e AT-R12 são unitários (`lista.test`, `preferencias.test`) com um arquivo no formato do de 21/12 (ids fictícios) e manuais com a cópia real numa pasta de dados de teste.

---

### Decisão 160: Workers antigos do Orca são pulados na leitura (Q2)

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Contexto:** D-003: os 16 workers da task `cat-03-etapa-c-revisao-comecando-pelo-fechamento` do `axion-hub` (eventos `worker-iniciado` com `dispatch` e sem `workerApp`) não aparecem mais no cartão nem no painel. Em `registro/projetos.ts`, `workersDaTask` (`:399-502`) cria o worker do app em `doAppPeloEvento` (`:413-430`, push em `:459`) e o do Orca em `:462-475`; a `chave` é registrada antes (`:453-455`). O ramo da etiqueta (`:478-488`) casa sessões `[orq:<task>]` sem uso com workers livres ou cria worker novo `sessao-<id>`, que é outra forma de worker do Orca. As entregas (`:492-500`) usam `workerApp || dispatch` e, sem nenhum dos dois, caem no "único candidato" (`:495-497`). O registro `.claude/orq` é só de acréscimo.

**Escolha (U4):**
- Em `workersDaTask`, um `worker-iniciado` sem `workerApp` válido (`ID_DO_APP`, `:369`) é pulado **antes** de `:453`: não consome chave, não vira worker. O `eventos.jsonl` não muda.
- O ramo da etiqueta (`:478-488`), `etiquetaDe` (`:354`), `IndiceDeSessoes.porEtiqueta` e o parâmetro `terminalDoDispatch` saem. `montarTasks` deixa de devolver `orquestradores` (`:543`, `:555`).
- Entregas: uma entrega com `dispatch` que não é `ID_DO_APP` é ignorada. O "único candidato" (`:495-497`) só vale numa task **sem** worker pulado, para uma entrega antiga do Orca nunca cair num worker do app.
- Tudo o que deriva da lista (`andamentoDe`, `vinculos`, `cartao.workers`, contagem "N workers" do Quadro, `progressoDaSessao`) para de contar os pulados sem mudança própria.

**Escolha (U7):** com só workers do app, `WorkerDaTask.dispatch: string | null` vira `workerApp: string` (o `T-…`), e `chave` passa a ser sempre o `workerApp`. Os leitores (`shared/uso.ts:736-740` `consumoDoWorker`, `fluxo.ts:352-360`, `resumoDoWorker.ts`, `PainelDaTask.tsx`) seguem o compilador. Comentários de `modelo` e `papel` nulos (`protocolo.ts:275-285`) passam a dizer "worker antigo do app, sem o campo gravado".

**Alternativas descartadas:**
1. Mostrar como "worker antigo, fora do app": opção (a) da Q2, não escolhida.
2. Reescrever o `eventos.jsonl` sem os eventos: o registro é só de acréscimo (restrição do DEFINE).

**Consequências:** a task `cat-03-…` abre com a estratégia, as decisões e o registro, sem os 16 workers. O contador de "parcial" do consumo deixa de contar esses workers (Decisão 161).

---

### Decisão 161: Consumo antigo do Orca descartado por migração com cópia (Q2)

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Contexto:** o `uso.json` (`join(app.getPath('userData'), 'uso.json')`, `index.ts:1132`) tem `versao: 1` (`VERSAO_DO_USO`, `uso/servico.ts:56`) e `ligacoes: Ligacao[]` (`type Gravado`, `:98-109`). Hoje há 17 ligações `origem: 'orca'` e 16 com `worker: 'orca:<sessão>'`. `carregar()` (`:143-162`) faz `{...vazio(), ...g}` sem validar cada ligação; `juntarComGravadas` (`:358-375`) mantém as ligações gravadas enquanto a task ou conversa existir, então **tirar as pistas 4 e 5 não apaga nada sozinho**. Gravação atômica em `gravarUso()` (`:774-788`). D-003: descartar, com migração idempotente e cópia do original ao lado.

**Escolha:** módulo novo `app/src/main/uso/semOrca.ts`:

```typescript
export const SUFIXO_DA_COPIA = '.antes-sem-orca'

/** Ligação gravada por versão antiga: pode ter `origem` e `worker: 'orca:<sessão>'`. */
export function ehDoOrca(l: { origem?: unknown; worker?: unknown }): boolean

/** O que muda: tira as ligações do Orca e o campo `origem` das que ficam. `null` = nada a mudar. */
export function semOrca(ligacoes: readonly unknown[]): Ligacao[] | null

/**
 * Antes de mudar o arquivo: copia `arquivo` para `arquivo + SUFIXO_DA_COPIA` com COPYFILE_EXCL.
 * EEXIST = cópia de uma tentativa anterior: fica como está, segue. Outro erro = não migra nesta abertura.
 */
export function copiarAntes(arquivo: string): 'copiado' | 'ja-havia' | 'falhou'
```

Em `criarServicoDeUso`, logo depois de `carregar()` (`servico.ts:247`) e antes de montar `contadas` (`:250`): `const novas = semOrca(g.ligacoes)`; se `novas` não é `null`, `copiarAntes(arquivo)`; com `'copiado'` ou `'ja-havia'`, `g.ligacoes = novas` e `gravarUso()` na hora; com `'falhou'`, nada muda em memória nem no disco e a falha vai para `deps.log` (o mesmo de `servico.ts:148` e `:159`; nenhuma dependência nova em `index.ts`). O `podar()` (`:378-383`) da passada seguinte tira os arquivos que ficaram sem ligação.

- **Idempotente:** depois da primeira vez, nenhuma ligação tem `origem` nem `worker` começando com `orca:`; `semOrca` devolve `null`; nada é copiado nem gravado.
- **A cópia é o arquivo como estava no disco** (byte a byte), feita antes de qualquer gravação. Uma cópia que já existe nunca é sobrescrita: se a primeira tentativa copiou e caiu antes de gravar, a segunda reaproveita a cópia, que continua sendo o original.
- **Voltar à mão:** fechar o app, apagar `uso.json`, renomear `uso.json.antes-sem-orca` para `uso.json` (só numa versão anterior; a 0.9.0 migraria de novo). Fica no README, seção do consumo.
- `Ligacao` perde `origem`; `ConsumoDoWorker.origem` e `ConsumoDaTask.orquestradorOrigem` (`shared/uso.ts:610`, `622`) saem; o fallback `l.worker ?? orca:${l.sessao}` (`servico.ts:652`) e o rótulo "worker do Orca xxxxxxxx" (`:742`) saem; `precisaDoOrca` (`:289`) sai.
- **"Parcial":** a regra de worker do Orca não achado (`servico.ts:716-724`) sai. A regra "conversa sem orquestrador ligado" (`:725`) **fica**: a task `cat-03-…` continua marcada "parcial", o que é verdade (o consumo dela está incompleto). O `title` da etiqueta passa a ser "Parte do consumo desta task não foi achada nas transcrições." (U2).

**Alternativas descartadas:**
1. Subir `VERSAO_DO_USO` para 2: `carregar()` descarta **tudo** quando a versão difere (`:147-149`), o que releria todas as transcrições e perderia as cotas e metas gravadas.
2. Filtrar só em memória a cada abertura, sem gravar: o arquivo guardaria o dado do Orca para sempre, e D-003 pediu descarte.
3. `renameSync` para a cópia (como o `.bak` de `:155`): deixaria um instante sem `uso.json`; a cópia com `COPYFILE_EXCL` não.

**Consequências:** os totais das tasks com consumo do Orca diminuem no valor das 17 ligações; as outras ficam iguais. AT-R15 é unitário (`semOrca.test.ts`) e manual (cópia real numa pasta de dados de teste).

---

### Decisão 162: Os testes da skill rodam nos dois `check` (S2)

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Contexto:** o release roda só o `npm run check` do `app/` (`app/scripts/release.mjs:130-133`), e o `test` do app (`app/package.json:15`) só pega `app/scripts/**/*.test.mjs`. Os testes da skill rodam só pelo `check` da raiz (`test:registro`, `test:perfis`); `canal.test.mjs` e `escritorio.test.mjs` não rodam em lugar nenhum.

**Escolha:**
- `app/package.json`: `"test": "vitest run && node --test \"scripts/**/*.test.mjs\" \"../skill/orq/scripts/*.test.mjs\""`.
- Raiz: saem `typecheck`, `validate`, `test:plugin`, `test:registro`, `test:perfis` e as devDeps `@types/node` e `typescript` (só serviam ao `tsc -p plugin`). Entra `"test:skill": "node --test \"skill/orq/scripts/*.test.mjs\""`, e `"check": "npm run test:skill && npm run app:check"`. O `package-lock.json` da raiz é regenerado sem as devDeps (`npm install --package-lock-only --offline`; se pedir rede, o worker escreve o lock mínimo sem dependências à mão e avisa).
- As descrições dos dois `package.json` deixam de citar o Orca (I-100, I-103).

**Consequências:** os quatro arquivos de teste da skill passam a rodar no release. Se `canal.test.mjs` ou `escritorio.test.mjs` já falharem hoje (nunca rodaram), a U1 registra o caso e corrige só o que for caminho; falha de lógica vira decisão para o orquestrador.

---

### Decisão 163: O que continua com o nome do Orca

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Escolha:** ficam, e entram na lista de exceções da busca AT-R01:
- Falsos positivos do DEFINE (`encerrarAForca`, skill `orcamento`, "porcampo", "porcaria").
- `FORA_DO_AMBIENTE` (`terminais/gerente.ts:64-65`) continua tirando `ORCA_.*` do ambiente do agente: o Houdini pode ser aberto de um terminal com essas variáveis, e a regex custa nada. Só o comentário muda ("variáveis de outro orquestrador de terminais"); os testes `gerente.test.ts:31-33` e `titulos.test.ts:225-226` ficam.
- `terminais/opencode.test.ts:281` (`orca-cli` e `orchestration` negadas ao OpenCode) enquanto essas skills existirem em `~/.claude/skills`.
- `app/scripts/houdini-computer/**` (código vendorizado, atribuído em `THIRD_PARTY_NOTICES.md:131-139`) e essa atribuição; "Orca" na lista de marcas do README (`:381`), que a acompanha.
- `skill/orq/scripts/registro.test.mjs:1098` (caminho dentro do commit `2b48122`).
- Documentos históricos em `.claude/sdd/features/` e os `registro.md` das tasks.

**Consequências:** a busca de AT-R01 tem uma lista fechada de exceções; qualquer outra ocorrência é defeito da U7.

---

### Decisão 164: A KB `orca-plugin` é apagada, e `garantirQuadro` sai (S3, S4)

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Escolha:** `.claude/kb/orca-plugin/**` é apagada (o histórico do git guarda), com a entrada em `.claude/kb/_index.yaml:139-142` e a exceção `!.claude/kb/orca-plugin/` do `.gitignore:55`. `garantirQuadro` (`registro.mjs:1259-1266`), o import e o caso em `registro.test.mjs:34`, `240`, e a regra `quadro.orqboard` do `.gitignore:68-69` saem: só o plugin os usava.

**Alternativa descartada:** pasta de arquivo morto: ninguém mais lê a KB, e ela se desatualiza em silêncio.

---

### Decisão 165: Versão 0.9.0, e a skill instalada atualiza pelo botão

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 21/12/2026 |

**Escolha:** o build termina com o app em **0.9.0** (`npm run release -- minor`, publicado pelo orquestrador como de costume, depois do passo a passo no app). Minor porque funções visíveis saem ("Trazer para o app", "Abrir no Orca", sessões do Orca) e a skill muda de lugar em `resources`. A cópia instalada da skill não é atualizada sozinha: a faixa já mostra "desatualizada" (`skill.ts:15-22`) e "Nova conversa" já pede a skill `ok` (`estado.ts:1244-1245`); um clique em "Instalar a skill" resolve, como em toda mudança da skill.

**Alternativa descartada:** instalar a skill na abertura: escreveria em `~/.claude/skills` sem o Marcus pedir, o que o app nunca fez.

**Consequências:** o README ganha uma linha na seção da skill: depois de atualizar para 0.9.0, clicar em "Instalar a skill".

---

## Manifesto de arquivos

Caminhos relativos à raiz do repositório. Sem banco, sem dependência nova. Uma unidade por worker; nenhuma unidade divide arquivo com outra da mesma onda (conferido na coluna Arquivos). "Testes" = arquivos `*.test.*` ao lado.

### Onda 1

| # | Arquivo | Ação | O que muda | Unidade | Onda | Depende de |
|---|---|---|---|---|---|---|
| 1 | `app/src/main/recusa.ts` | Criar | `Recusa` (Decisão 154) | U1 | 1 | - |
| 2 | `app/src/main/pedido.ts` + `pedido.test.ts` | Criar | Código do app de `orca/envio.ts`; blocos de teste movidos e os quatro casos de `validarPedido`/`gravarPedido` chamados direto | U1 | 1 | 1 |
| 3 | `app/src/main/orca/envio.ts` + `envio.test.ts`, `orca/identificar.ts`, `orca/trazer.ts`, `orca/transcricao.ts`, `orca/conversa.ts` | Alterar | Tiram o código movido e importam das casas novas | U1 | 1 | 1, 2, 4 |
| 4 | `app/src/main/terminais/transcricaoDoApp.ts` | Alterar | Recebe `pastaDasTranscricoes` e `LIMITE_DA_CONVERSA`; comentário de `:2` | U1 | 1 | - |
| 5 | `app/src/main/ipc.ts`, `registro/gasto.ts`, `terminais/sessoesDoApp.ts`, `terminais/eventosDoChat.test.ts`, `estado.ts` (`envio.Recusa` → `Recusa`, `pastaDasTranscricoes`), `estado.test.ts:18` | Alterar | Só imports | U1 | 1 | 1, 2, 4 |
| 6 | `git mv plugin/skill/orq skill/orq`; `skill/.gitattributes` (de `plugin/.gitattributes`) | Mover | Decisão 157 | U1 | 1 | - |
| 7 | Os 22 imports de `registro.mjs` (lista I-46b do DEFINE; `orca/envio.ts:7` já no item 3) e `kanban.ts:3` (comentário "nem Orca") | Alterar | Caminho com um nível a menos | U1 | 1 | 6 |
| 8 | `app/src/main/registro/skill.ts` + `skill.test.ts` (novo), `app/src/main/index.ts:80` (comentário), `app/electron-builder.yml:29-32` | Alterar | `skill/orq`; teste de AT-R20 | U1 | 1 | 6 |
| 9 | `app/src/main/estado.test.ts:1404`, `app/test/aceite/servico.test.ts:27`, `app/test/aceite/terminal.test.ts:26`, `app/scripts/ensaio-atualizacao.mjs:907` | Alterar | Caminhos montados à mão | U1 | 1 | 6 |
| 10 | `skill/orq/scripts/perfis.test.mjs:13`, `29`; `escritorio.test.mjs:15`; `registro.test.mjs:1094` | Alterar | 3 `..`; substituto `'../recusa'` | U1 | 1 | 1, 6 |
| 11 | `plugin/` (o que restou: `orca-plugin.json`, `src/`, `editor/`, `tsconfig.json`) | Apagar | I-80 a I-83 | U1 | 1 | 6 |
| 12 | `package.json`, `package-lock.json` (raiz), `app/package.json` | Alterar | Decisão 162 | U1 | 1 | 6, 11 |
| 13 | `app/src/renderer/src/telas/AreaDaConversa.tsx`, `componentes/CartaoDePedido.tsx`, `componentes/TrazerParaOApp.tsx` + `TrazerParaOApp.test.ts` | Apagar | I-61, I-63, I-64 | U2 | 1 | - |
| 14 | `telas/Conversas.tsx` | Alterar | Sempre `ConversaNoTerminal`; estado vazio "Escolha uma sessão na lista." | U2 | 1 | 13 |
| 15 | `telas/Compositor.tsx` | Alterar | Sempre `podeEnviarNoApp` | U2 | 1 | - |
| 16 | `componentes/NovaConversa.tsx` | Alterar | Decisão 156: modo sempre; faixa "Os terminais do app não estão no ar."; sem `estado.orca` | U2 | 1 | - |
| 17 | `componentes/Projetos.tsx` | Alterar | Sem etiqueta de origem; "Nada é apagado no disco."; "A lista é do app; remover tira só daqui." | U2 | 1 | - |
| 18 | `componentes/lista/LinhaDaSessao.tsx`, `lista/acoesDaSessao.ts` + teste, `leituraDaConversa.ts` + teste, `util.ts` + teste | Alterar | Param de ler `origem`, `adormecida`, `fechada`, `tipo: 'chat'` (Decisão 155); casos do Orca saem; fixtures com `origem: 'app'` **ficam** (saem na U7) | U2 | 1 | - |
| 19 | `telas/PainelDaTask.tsx` | Alterar | Sem "Workers do Orca", sem `doOrca`, sem " (Orca)"; `title` do "parcial" (Decisão 161); "Esta sessão não pertence a nenhuma task do registro."; `:589` sem `fechada` | U2 | 1 | - |
| 20 | `telas/Historico.tsx`, `telas/ListaDeSessoes.tsx`, `App.tsx`, `componentes/MensagensDaConversa.tsx`, `componentes/NodeDoFluxo.tsx`, `telas/TerminalDaSessao.tsx`, `componentes/Anexos.tsx`, `estilo.css` | Alterar | Textos, comentários (I-73 a I-75; `Anexos.tsx:8` aponta `main/pedido.ts`) e classes órfãs (I-74) | U2 | 1 | 13 |
| 21 | `README.md` | Alterar | `:191` e `:356-366` saem; `:318-319`, `:338-339` com `skill/orq`; linha "Instalar a skill depois da 0.9.0" (Decisão 165); "como voltar o `uso.json`" (Decisão 161). **Não mexer na seção "## Modo escritório"** (lida por `escritorio.test.mjs:88-90`) | U3 | 1 | - |
| 22 | `THIRD_PARTY_NOTICES.md:11`, `:72` | Alterar | `skill/orq/...`; `:131-139` fica | U3 | 1 | - |
| 23 | `.gitignore` | Alterar | Saem `:2`, `:55`, `:68-69` | U3 | 1 | - |
| 24 | `.claude/kb/orca-plugin/**`, `.claude/kb/_index.yaml:139-142`, `.claude/kb/project-stack/quick-reference.md`, `.claude/sdd/README.md:81`, `.claude/sdd/architecture/ARCHITECTURE.md:25`, `.claude/sdd/architecture/DIVERGENCIAS_DO_PACOTE.md:16` | Apagar / Alterar | Decisão 164; referências a `plugin/` viram `skill/orq` ou saem | U3 | 1 | - |

### Onda 2

| # | Arquivo | Ação | O que muda | Unidade | Onda | Depende de |
|---|---|---|---|---|---|---|
| 25 | `app/src/main/orca/**` (tudo que restou, com os testes) | Apagar | I-01 a I-08, I-10 | U4 | 2 | U1 |
| 26 | `app/src/main/estado.ts` + `estado.test.ts` | Alterar | I-11 a I-20 inteiros: ritmos, deps (`orca`, `completarConversa`, `removidosGuardados`, `trazidasGuardadas`, `relogioDoFechamento`, `casaDoClaude`), estado interno, `registrarFalha`, `atualizarRepos`/`Agentes`/`Terminais`, `resolverDispatches`, `lerPedidosNovos`, `fechadas`, `workersNoOrca`, "Trazer", `gravarPistas`, `apressar`, ramos Orca de `enviar`/`decisoes.avisar`, `responderPedido`, `lerPedido`, `abrirNoOrca`, `prepararTrazer`, `trazer`; Decisão 156; retrato = sessões do app. O teste é refeito sem o CLI falso; os casos do Orca saem | U4 | 2 | U1 |
| 27 | `app/src/main/index.ts` | Alterar | I-22: sem `criarCli`/`criarCompletador`/guardas; comentários | U4 | 2 | 26 |
| 28 | `app/src/main/ipc.ts`, `app/src/preload/index.ts` | Alterar | Cinco canais e cinco pontes saem; texto de `sessaoValida` "esta sessão não está mais aberta" | U4 | 2 | 26 |
| 29 | `app/src/shared/protocolo.ts` | Alterar | Só: `Estado.orca`, `PonteOrq.{responderPedido, lerPedido, abrirNoOrca, prepararTrazer, trazer}`, `PreparoDoTrazer`, `CandidataDeTranscricao`, `Projeto.origem`/`orcaId`, `ProjetoNaTela.origem` (Decisão 153). Tipo referenciado por campo da `Sessao` fica para a U7 | U4 | 2 | 26 |
| 30 | `app/src/shared/regras.ts`, `app/src/shared/partesDoEstado.test.ts` | Alterar | `podeEnviar` sai (`podeEnviarNoApp` fica); fixture `orca` sai | U4 | 2 | 29 |
| 31 | `app/src/main/terminais/sessoesDoApp.ts` + teste | Alterar | `vivoComSessao`, `claudeDisponivel`, `trazerDoOrca` e os testes (`:929-948`, `1082-1089`, `1144`, `1794-1802`) saem; comentário de `:4`. `paraSessao` continua preenchendo os campos da `Sessao` (U7 tira) | U4 | 2 | 26 |
| 32 | `app/src/main/terminais/eventosDoChat.ts` + teste | Alterar | Padrão "Mensagem de orquestração do Orca" e o caso (`:96-99`) saem; comentário de `:119` | U4 | 2 | - |
| 33 | `app/src/main/projetos/lista.ts` + teste, `app/src/main/preferencias.ts` + teste | Alterar | Decisão 159; casos novos AT-R10 a AT-R12 | U4 | 2 | 29 |
| 34 | `app/src/main/registro/projetos.ts` + teste | Alterar | Decisão 160 (parte da U4); `ConversaLida.orcaSessionId`, `uuidDaSessao`, ramo `doOrca` de `sessaoDaConversa` saem (I-44); caso AT-R13 e AT-R14 | U4 | 2 | 26 |
| 35 | `app/src/main/registro/decisoes.ts`, `registro/gasto.test.ts` | Alterar | Motivo "a sessão do orquestrador não está aberta no app" (I-48); caso "conversa sem `claudeSessionId`" (I-49) | U4 | 2 | - |
| 36 | `app/src/main/uso/conferirFormatos.ts:300` | Alterar | Linha de `FORA_DA_CONFERENCIA` que cita `orca/identificar.ts` e `orca/transcricao.ts` sai | U4 | 2 | 25 |
| 37 | `app/test/aceite/sair-do-orca.test.ts`, `aceite.test.ts`, `app/test/amostras/agent-list.json` | Apagar | I-108 | U4 | 2 | 25 |
| 38 | `app/test/aceite/terminal.test.ts`, `tarefas.test.ts`, `computer.test.ts`, `uso.test.ts`, `servico.test.ts`, `app/scripts/aceite.mjs` | Alterar | Sem `criarCli`/`orca:`; projeto de rascunho `orq-probe` achado na lista do app; roteiro sem `sair-do-orca` e sem "nome no Orca" | U4 | 2 | 25, 33 |
| 39 | `app/src/main/uso/semOrca.ts` + `semOrca.test.ts` | Criar | Decisão 161 | U5 | 2 | - |
| 40 | `app/src/main/uso/servico.ts` + teste | Alterar | Migração em `criarServicoDeUso`; `precisaDoOrca`, fallback `orca:`, rótulo, regra de worker do Orca no "parcial" saem; comentário de `:6-7` | U5 | 2 | 39 |
| 41 | `app/src/main/uso/ligacoes.ts` + teste | Alterar | Pistas 4 e 5 (`:154-181`) e `Ligacao.origem` saem; comentário do topo "três pistas" | U5 | 2 | - |
| 42 | `app/src/shared/uso.ts` (+ teste, se houver caso com `origem`) | Alterar | `ConsumoDoWorker.origem`, `ConsumoDaTask.orquestradorOrigem` saem; comentários `:238-396`, `:629` | U5 | 2 | - |
| 43 | `app/src/main/uso/oauth.ts`, `uso/agy.ts` + `agy.test.ts:99`, `app/src/shared/precos.ts:6-7` | Alterar | Comentários e nome de teste com o motivo próprio (I-41, I-53) | U5 | 2 | - |
| 44 | `skill/orq/SKILL.md`, `references/contrato-worker.md`, `references/estrategias/*.md` | Alterar | Decisão 158 (I-90 a I-94) | U6 | 2 | U1 |
| 45 | `skill/orq/scripts/canal.mjs`, `orq.mjs`, `canal.test.mjs` | Alterar | Mensagem, ajuda e teste (I-95) | U6 | 2 | U1 |
| 46 | `skill/orq/scripts/registro.mjs`, `registro.test.mjs:34`, `:240` | Alterar | `garantirQuadro` sai (Decisão 164) | U6 | 2 | U1 |

### Onda 3

| # | Arquivo | Ação | O que muda | Unidade | Onda | Depende de |
|---|---|---|---|---|---|---|
| 47 | `app/src/shared/protocolo.ts` | Alterar | `OrigemDaSessao`, `PodeTrazer`, `PedidoDoAgente`; na `Sessao`, `origem`, `tipo: 'chat'`, `painel`, `adormecida`, `fechada`, `aceitaEscrita`, `pedido`, `trazer`; `WorkerDaTask.dispatch` → `workerApp` (Decisão 160); comentários I-35 | U7 | 3 | U4 |
| 48 | Produtores e leitores apontados pelo compilador: `terminais/sessoesDoApp.ts` (`paraSessao`), `registro/projetos.ts` (`!s.fechada`, `workerApp`), `shared/fluxo.ts:86`, `91`, `shared/uso.ts:736-740`, `shared/resumoDoWorker.ts`, `renderer/src/util.ts`, `PainelDaTask.tsx`, `LinhaDaSessao.tsx` | Alterar | Seguem o tipo; sem mudança de comportamento (Decisão 155) | U7 | 3 | 47 |
| 49 | Fixtures: `estado.test.ts`, `sessoesDoApp.test.ts`, `registro/projetos.test.ts`, `decisoes.test.ts`, `gasto.test.ts`, `eventosDoChat.test.ts`, `ligacoes.test.ts`, `fluxo.test.ts`, `resumoDoWorker.test.ts`, `util.test.ts`, `acoesDaSessao.test.ts`, `leituraDaConversa.test.ts` (e o que mais o `tsc` apontar) | Alterar | Tiram os campos que saíram; renomeiam casos "worker do Orca" | U7 | 3 | 47 |
| 50 | `app/src/shared/computer.ts:64`, `terminais/gerente.ts:64-65` (comentário, Decisão 163), `terminais/ganchos.ts:2-3`, `terminais/titulos.ts:73`, `terminais/servico/lancador.ts:18`, `app/scripts/statusline.cjs:2` | Alterar | Comentários com o motivo próprio (S1) | U7 | 3 | - |
| 51 | `app/scripts/ensaio-atualizacao.mjs` | Alterar | Sem `ORCA_EXE` (`:64`), sem `origem`/`orcaId` nos projetos de ensaio (`:69-70`, `815`, `1076`) | U7 | 3 | U4 |
| 52 | (checagem) | - | AT-R01, AT-R21, AT-R23 e `npm run check` nos dois lados | U7 | 3 | todas |

**Total:** 52 itens. Conferência de colisão: `estado.ts`, `estado.test.ts`, `ipc.ts`, `sessoesDoApp.ts`, `eventosDoChat.test.ts`, `index.ts`, `gasto.test.ts`, `registro/projetos.ts`, `protocolo.ts` e `util.ts` aparecem em mais de uma unidade, sempre em ondas diferentes (U1 → U4 → U7; U2 → U7).

### Unidades: o que cada uma entrega, checa e de quem depende

| Unidade | Onda | Entrega | Checagens na worktree da unidade | Depende de |
|---|---|---|---|---|
| **U1. Mudanças de casa** | 1 | Itens 1 a 12. Nenhuma mudança de comportamento: o diff é de movimentação, caminho e scripts | `npm run typecheck` e `npm run test` em `app/` (o `test` novo já inclui a skill); `npm run check` na raiz; `git grep -n "plugin/skill/orq" -- app skill package.json` só com `registro.test.mjs:1098`; `git grep -n "orca/envio\|orca/transcricao\|orca/conversa" -- app/src ':!app/src/main/orca'` vazio | - |
| **U2. Telas sem o Orca** | 1 | Itens 13 a 20. As telas param de ler o que só o Orca preenche; o protocolo não muda | `npm run typecheck` em `app/`; `npx vitest run src/renderer`; `git grep -ni orca -- app/src/renderer` vazio (falso positivo `encerrarAForca` não está no renderer); captura das telas com `ORQ_CAPTURA` (Conversas com e sem sessão, Nova conversa sem terminais, Projetos, Painel da task) | - |
| **U3. Documentos** | 1 | Itens 21 a 24 | `git grep -n "plugin/" -- README.md THIRD_PARTY_NOTICES.md .gitignore .claude/kb .claude/sdd/README.md .claude/sdd/architecture` sem caminho vivo; `.claude/kb/_index.yaml` válido (YAML); a seção "## Modo escritório" igual byte a byte | - |
| **U4. Motor sem Orca** | 2 | Itens 25 a 38 | `npm run typecheck` e `npm run test` em `app/`; `git grep -n "criarCli\|ErroDoOrca\|orcaId\|mesclarComOrca\|trazidasDoOrca\|projetosRemovidos" -- app` vazio; `app/src/main/orca` não existe | U1 (casas novas), U2 (telas já não leem `estado.orca`, `Projeto.origem` nem as pontes) |
| **U5. Consumo** | 2 | Itens 39 a 43 | `npm run typecheck` e `npx vitest run src/main/uso src/shared/uso` em `app/`; `git grep -ni orca -- app/src/main/uso app/src/shared/uso.ts app/src/shared/precos.ts` só com `conferirFormatos.ts:113-128` ("porcampo") e a linha de `:300` (que a U4 tira) | U1 (import de `registro.mjs` em `servico.ts`), U2 (PainelDaTask já não lê `origem`/`orquestradorOrigem`) |
| **U6. Skill sem Orca** | 2 | Itens 44 a 46 | `node --test "skill/orq/scripts/*.test.mjs"`; `git grep -ni orca -- skill` só com `registro.test.mjs:1098`; ler a `description` e conferir que os gatilhos de hoje continuam | U1 (skill em `skill/orq`) |
| **U7. Tipos e fechamento** | 3 | Itens 47 a 52 | `npm run check` em `app/` e na raiz; AT-R01; `npm run dist` e AT-R21; `npm run aceite` (AT-R31) | U4, U5, U6 |

---

## Por que cada agente

| Agente | Unidades | Motivo |
|---|---|---|
| Worker Claude, `claude-opus-5-5` | U2, U4, U5, U7 | Mudam comportamento ou tipo compartilhado; a U4 refaz `estado.test.ts`, o maior trabalho de teste |
| Worker Claude, modelo menor a critério do orquestrador (ou Codex, pela regra da frota) | U1, U3, U6 | Mecânicas: mover, trocar caminho e texto; o gate é a busca e os testes |

---

## Padrões de código

### Padrão 1: pular o worker do Orca (`registro/projetos.ts`, U4)

```typescript
// dentro do laço de workersDaTask, antes de calcular a chave (:453)
if (e.tipo === 'worker-iniciado') {
  const workerApp = ID_DO_APP.test(String(e.dados.workerApp ?? '')) ? String(e.dados.workerApp) : null
  if (!workerApp) { pulados += 1; continue }   // worker antigo do Orca: não aparece (D-003)
  // ...segue o caminho do app (doAppPeloEvento)
}
// entregas: só workerApp; o "único candidato" só quando pulados === 0
```

### Padrão 2: a migração do consumo (`uso/semOrca.ts`, U5)

```typescript
export function semOrca(ligacoes: readonly unknown[]): Ligacao[] | null {
  let mudou = false
  const novas: Ligacao[] = []
  for (const l of ligacoes as Array<Record<string, unknown>>) {
    if (ehDoOrca(l)) { mudou = true; continue }
    if ('origem' in l) { const { origem: _, ...resto } = l; novas.push(resto as Ligacao); mudou = true; continue }
    novas.push(l as Ligacao)
  }
  return mudou ? novas : null
}

export function copiarAntes(arquivo: string): 'copiado' | 'ja-havia' | 'falhou' {
  try { copyFileSync(arquivo, arquivo + SUFIXO_DA_COPIA, constants.COPYFILE_EXCL); return 'copiado' }
  catch (e) { return (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'ja-havia' : 'falhou' }
}
```

### Padrão 3: leitura tolerante do projeto (`projetos/lista.ts`, U4)

```typescript
// origem e orcaId podem vir no arquivo; são lidos e esquecidos. O id nunca muda.
function projetoGuardado(p: Record<string, unknown>): ProjetoGuardado | null {
  if (!textoValido(p.id) || !textoValido(p.nome) || !textoValido(p.caminho)) return null
  return { id: p.id, nome: p.nome, caminho: p.caminho, adicionadoEm: /* como hoje */, skillsLiberadas: /* como hoje */, logo: /* como hoje */ }
}
```

---

## Fluxos

**Primeira abertura da 0.9.0 na máquina do Marcus**

```text
1. preferencias.criarGuarda lê orquestrador.json campo a campo: 9 projetos, origem/orcaId ignorados; removidos/trazidas ignorados
2. serviço de uso: carregar() → semOrca(ligacoes) ≠ null → copiarAntes → uso.json.antes-sem-orca → grava sem as 17 ligações
3. motor: retrato = sessões do app (serviço de terminais); nenhum orca.exe
4. faixa: skill desatualizada → o Marcus clica em "Instalar a skill" (copia de resources/skill/orq)
5. primeira gravação comum de preferência → orquestrador.json sem origem, orcaId, projetosRemovidos, trazidasDoOrca
6. segunda abertura: semOrca → null; nada copiado nem gravado
```

**Nova conversa sem terminais do app**

```text
NovaConversa: faixa "Os terminais do app não estão no ar.", Abrir desabilitado
IPC conversa.nova (se chegar) → estado.novaConversa → Recusa('Os terminais do app não estão no ar.'); nada gravado
```

**Orquestrador num terminal comum**

```text
node orq.mjs evento/decisao/agora/estrategia → grava no registro como hoje
node orq.mjs worker <qualquer ação> → canal.pedir() → ErroDoCanal("este terminal não é do Houdini: ...") → código 1
```

---

## Como cada teste de aceite é verificado

| AT | Verificação |
|---|---|
| AT-R01 | U7: `git grep -ni orca -- app/src app/test app/scripts skill package.json app/package.json README.md` e conferir cada linha contra a lista da Decisão 163; `test -e plugin` e `test -e app/src/main/orca` falsos |
| AT-R02 | Unitário: `DepsDoMotor` (`estado.ts:128`) sem `orca` (o `tsc` recusa); `git grep -n "orca.exe\|ORCA_EXE\|caminhoDoOrca" -- app/src` vazio. No app (fim da onda 3): numa sessão isolada (`npm run dev:isolado`) sem `ORCA_EXE`, usar 10 min; `desempenho.jsonl` sem operação do Orca e nenhum `orca.exe` no Gerenciador de Tarefas |
| AT-R03 | U2: `Conversas.tsx` sem ramo (revisão do diff); captura com `ORQ_CAPTURA`. No app: abrir uma sessão qualquer |
| AT-R04 | Unitário `estado.test` (U4): motor sem `app` → `novaConversa` lança a `Recusa` com o texto; nenhum arquivo em `.claude/orq/conversas`. Captura da janela sem terminais (U2) |
| AT-R05 | Unitário `estado.test` (U4): `decisoes.avisar` chama `app.digitarAviso` (não há outro caminho); `decisoes.test` confere o motivo novo |
| AT-R06 | Unitário `lista.test` (U4): `removerProjeto` tira e, depois de reler o arquivo, o projeto não volta (não há mais `repo list`). Captura do diálogo Projetos (U2) |
| AT-R10 | Unitário `preferencias.test`/`lista.test` (U4) com um `orquestrador.json` no formato do de 21/12 (7 `origem: 'orca'` com `id` = `orcaId` UUID, 2 `'app'`, `skillsLiberadas`, um `logo`, `projetosRemovidos: []`, `trazidasDoOrca: []`; ids fictícios): os 9 lidos com os mesmos ids e campos. No app: cópia do arquivo real numa pasta de dados de teste (`dev:isolado`), Quadro com as tasks |
| AT-R11 | Unitário `preferencias.test` (U4): depois de `salvar(...)`, o JSON gravado não tem as quatro chaves e o resto é igual |
| AT-R12 | Unitário `lista.test` (U4): projeto sem `origem` e sem `orcaId` → projeto do app, mesmo id |
| AT-R13 | Unitário `projetos.test` (U4): `C-*.json` com `orcaSessionId`, `paneKey` e `terminalId` → `lerProjeto` lê a conversa, `ConversaLida` sem esses campos, nada lança |
| AT-R14 | Unitário `projetos.test` (U4): task com 16 `worker-iniciado` com `dispatch` e sem `workerApp` mais um worker do app → `cartao.workers` só com o do app; uma entrega antiga com `dispatch` do Orca não vai para o worker do app; `andamentoDe` igual ao de uma task só com o do app. `fluxo.test` (U7): nenhum node desses workers. No app: cartão, painel e Fluxo da `cat-03-…` do `axion-hub`; `git status` do `axion-hub` sem mudança em `.claude/orq` |
| AT-R15 | Unitário `semOrca.test` (U5): (1) arquivo com ligações `origem: 'orca'`, `worker: 'orca:x'` e do app → cópia byte a byte igual ao original, `uso.json` sem as do Orca e sem `origem` nas outras, valores das outras iguais; (2) rodar de novo → `semOrca` `null`, nenhuma gravação, cópia intacta; (3) cópia já existente → não sobrescreve, migra; (4) cópia falha (pasta somente leitura simulada pelo `copyFileSync` falso) → arquivo intacto. `servico.test` (U5): a task com conversa sem orquestrador ligado continua `parcial`, sem rótulo do Orca. No app: cópia do `uso.json` real numa pasta de dados de teste, abrir duas vezes |
| AT-R16 | Revisão do diff (U4): nenhum código novo escreve ou apaga em `~/.claude/projects`; no app, Histórico só com sessões do app e nenhuma faixa sobre o Orca |
| AT-R20 | Unitário `registro/skill.test.ts` (novo, U1): `origemDaSkill('/r')` = `/r/skill/orq`; `estadoDaSkill` `desatualizada` com o `SKILL.md` antigo no destino e `ok` depois de `instalarSkill`. No app: a faixa e o botão |
| AT-R21 | U7: `npm run dist` e conferir `app/dist/win-unpacked/resources/skill/orq/SKILL.md` presente e `resources/plugin` ausente |
| AT-R22 | `canal.test.mjs` (U6): sem `ORQ_APP_*`, `worker listar` e `worker abrir` saem com código 1 e o texto da Decisão 158; `evento` grava no registro sem as variáveis (caso existente ou novo em `registro.test.mjs`) |
| AT-R23 | U6 e U7: `git grep -ni orca -- skill` só com `registro.test.mjs:1098` |
| AT-R24 | U7: `npm run check` na raiz e em `app/`, numa máquina sem `orca` no PATH (o `check` da raiz não chama mais o `orca`) |
| AT-R30 | U7: `npm run aceite:terminal` e o aceite do serviço (`servico.test.ts`) passam; no app, reiniciar com sessões vivas |
| AT-R31 | U7: `npm run aceite` com o `orq-probe` achado pela lista do app (U4 mudou a busca) |
| AT-R32 | `pedido.test.ts` (U1) e `sessoesDoApp.test` (casos existentes de anexo e de `pedidoDeAbertura`) |
| SC1 a SC4 | SC1 = AT-R02; SC2 = AT-R01; SC3 = AT-R10 e AT-R14 no app; SC4 = AT-R24 |

---

## Integrações

| Sistema | Antes | Depois |
|---|---|---|
| Orca (`orca.exe`) | CLI chamado pelo motor e pelo `check` da raiz | Nenhuma |
| Claude Code | Sessões do app; transcrições de sessões do Orca lidas no "Trazer" | Só as sessões do app |
| `~/.claude/skills/orq` | Copiada de `plugin/skill/orq` | Copiada de `skill/orq` (pelo botão) |

O app continua sem usar rede (fora do atualizador, que não muda).

---

## Impacto em schema

Nenhum banco.

| Objeto | Mudança | Volta atrás |
|---|---|---|
| `orquestrador.json` | `projetos[].origem`, `projetos[].orcaId`, `projetosRemovidos`, `trazidasDoOrca` lidos e não gravados mais | A 0.8.1 lê projeto sem `origem` como `'orca'` (`lista.ts:57`) com `orcaId = id`: os 2 projetos do app passariam a ser tratados como do Orca, mas continuam na lista com o mesmo id. Aceitável; voltar de versão não é caminho previsto |
| `uso.json` | Sem as ligações do Orca e sem `origem` nas outras; nasce `uso.json.antes-sem-orca` | À mão, pela cópia (Decisão 161) |
| `.claude/orq/**` dos projetos | Nada é escrito; `orcaSessionId` e eventos de worker do Orca só deixam de ser lidos | - |
| `sessoes.json` | Nada | - |
| `resources/` do app instalado | `plugin/skill/orq` vira `skill/orq` | Reinstalar a versão anterior |

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Tipos | App inteiro, em cada unidade | - | `npm run typecheck` em `app/` |
| Unitário | Casas novas; motor sem Orca; lista e preferências tolerantes; registro sem workers do Orca; migração do consumo; skill fora do app | `pedido.test.ts`, `estado.test.ts`, `lista.test.ts`, `preferencias.test.ts`, `registro/projetos.test.ts`, `semOrca.test.ts`, `servico.test.ts`, `ligacoes.test.ts`, `canal.test.mjs`, `registro.test.mjs` | `vitest`, `node --test` (os dois no `npm run test` do app) |
| Busca | Nenhuma ocorrência fora das exceções | - | `git grep` (AT-R01, AT-R23) |
| Pacote | `resources/skill/orq` | - | `npm run dist` |
| Aceite | Regressão com o Claude Code real | `app/test/aceite/*.test.ts` | `npm run aceite` |
| Visual | Conversas, Nova conversa, Projetos, Painel, Fluxo | - | `ORQ_CAPTURA`; passo a passo no app isolado (avisar o Marcus antes de abrir a janela, e abrir fora da tela) |

---

## Tratamento de erros

| Erro | Tratamento | Tenta de novo? |
|---|---|---|
| Nova conversa sem terminais do app | `Recusa('Os terminais do app não estão no ar.')`, nada gravado | Manual |
| `orquestrador.json` com projeto sem `id`, `nome` ou `caminho` | Projeto descartado na leitura, como hoje | - |
| Cópia do `uso.json` falha | Não migra; linha em `deps.log`; dados como estavam | Na próxima abertura |
| Cópia já existe | Reaproveitada, nunca sobrescrita | - |
| Gravação do `uso.json` falha depois da cópia | Como hoje em `gravarUso()` (temporário + rename): o original fica; a próxima abertura acha a cópia (`ja-havia`) e tenta gravar de novo | Na próxima abertura |
| `worker ...` fora do Houdini | `ErroDoCanal` com o texto da Decisão 158, código 1 | Manual (abrir no Houdini) |
| Skill instalada antiga | Faixa "desatualizada"; Nova conversa recusada até instalar | Manual (botão) |

Uma falha nunca aparece como sucesso: a migração que não copiou não descarta, e a skill desatualizada aparece como desatualizada.

---

## Segurança

- **Menos superfície:** saem um executável externo chamado a cada 2 s, cinco canais IPC e cinco pontes.
- **A migração só apaga dentro do `uso.json`**, depois de uma cópia que não sobrescreve nada; nada fora de `userData` é escrito.
- **Nada é escrito em `~/.claude`** pelo app além do que o botão "Instalar a skill" já fazia.

---

## Riscos e pontos ainda não testados

| Ponto | Situação | Quando resolve |
|---|---|---|
| `canal.test.mjs` e `escritorio.test.mjs` nunca rodaram em script | Podem falhar ao entrar no `check` (Decisão 162) | U1: corrige caminho; falha de lógica vira decisão |
| `estado.test.ts` refeito sem o CLI falso | Maior risco de perder cobertura de caso do app que só era montado com o CLI | U4: listar os `describe` antes e depois no relato; caso do app não pode sumir sem motivo |
| Transcrição livre do Orca casar com uma pista do app depois do `podar()` | As pistas 1 a 3 usam `claudeSessionId`/`workerApp`; improvável | U5: um caso em `ligacoes.test` com transcrição citando a conversa sem `claudeSessionId` → sem ligação |
| A 0.8.1 reaberta depois da 0.9.0 | Tratamento do `orquestrador.json` na tabela de schema; o Orca voltaria a ser chamado | Aceito; não é caminho previsto |
| `vigiarSemprePermitidos` preserva campos antigos | Somem na próxima gravação comum | Aceito (Decisão 159) |
| Lock da raiz sem rede | `npm install --package-lock-only --offline` pode pedir rede | U1: lock mínimo à mão e aviso |
| Plugin ainda carregado no Orca do Marcus | O Orca só deixa de achá-lo | Fora do escopo |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 21/12/2026 | Claude (worker da task `remover-o-orca-de-vez`, unidade `design`) | Versão inicial: Decisões 153 a 165, sete unidades em três ondas, migração do `orquestrador.json` e do `uso.json`, verificação de AT-R01 a AT-R32 |

---

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_ORQUESTRADOR_REMOVER_O_ORCA.md` na estratégia executar-por-unidade: onda 1 (U1, U2, U3), integração e `npm run check`; onda 2 (U4, U5, U6), integração e `npm run check`; onda 3 (U7). Depois, passo a passo no app isolado com as cópias dos dados do Marcus e `npm run release -- minor` (0.9.0).
