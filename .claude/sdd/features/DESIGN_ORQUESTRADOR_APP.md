# DESIGN: Orquestrador App

> Desenho técnico do app do Windows que reúne todas as sessões de IA numa janela própria, usando o Orca como motor.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR_APP |
| **Data** | 23/11/2026 |
| **Autor** | Claude, em sessão com o Marcus |
| **DEFINE** | [DEFINE_ORQUESTRADOR_APP.md](./DEFINE_ORQUESTRADOR_APP.md) |
| **Repositório / Camada** | `orquestrador` / app Electron em `app/`: processo de fundo em Node e telas em React |
| **Status** | Construído em 23/11/2026. Desvios em [BUILD_REPORT_ORQUESTRADOR_APP.md](../reports/BUILD_REPORT_ORQUESTRADOR_APP.md) |
| **Orca de referência** | 1.4.271 |
| **Quem faz o build** | A sessão de build configurada pelo Marcus: `/workflow:build` e o agente de build no modelo `claude-opus-5-5`, com revisão final no mesmo modelo |

Nenhum ponto a esclarecer veio do DEFINE, e nenhum foi criado aqui.

---

## Visão geral

```text
┌────────────────────────── APP ORQUESTRADOR (Electron) ──────────────────────────┐
│ TELAS (React, sem acesso ao sistema)                                            │
│   Conversas ── lista de sessões │ conversa │ task                               │
│   Quadro ───── colunas por andamento, todos os projetos                         │
│   Fluxo ────── nodes ao vivo da task escolhida                                  │
│          ▲ estado empurrado            │ ações do Marcus                        │
│          │ (ponte estreita e tipada)   ▼                                        │
│ MOTOR (processo de fundo, Node)                                                 │
│   sessões ─── consulta o CLI em ciclo, junta sessão + terminal, calcula mudanças│
│   conversa ── lê a conversa da sessão aberta na tela                            │
│   pedidos ─── lê a tela de quem está esperando e extrai o pedido e as opções    │
│   envio ───── texto, teclas e anexos, sempre a partir de uma ação do Marcus     │
│   registro ── tasks, decisões e eventos dos projetos (módulo já existente)      │
│   avisos ──── notificação do Windows                                            │
└──────────┬───────────────────────────────────────────────┬──────────────────────┘
           │ orca.exe (CLI), uma chamada por vez           │ arquivos
           ▼                                               ▼
   ORCA, aberto em segundo plano                 <projeto>/.claude/orq/
   roda as sessões e os workers                  conversas · tasks · decisões · eventos
           ▲
           │ skill orq + script orq (iguais aos do plugin)
   SESSÃO DO ORQUESTRADOR
```

O app não roda sessão nenhuma. Ele lê o que o Orca sabe e escreve nas sessões pelo CLI. O registro das tasks continua nos projetos, no formato que o plugin já grava.

---

## O que os testes do design provaram (23/11/2026)

Uma sessão do Claude Code foi aberta pelo CLI numa pasta de rascunho, com outro workspace em foco no Orca, e fechada ao final.

| Premissa | Teste | Resultado |
|---|---|---|
| A-008 | `orca agent launch --prompt` | Passou: a sessão abriu e **recebeu o pedido** (pela API de plugin isso não funcionava) |
| A-003 | Mensagem a uma sessão de agente parada | Passou: aceita na hora, resposta em 4 s. O CLI devolve um recibo com a etapa da entrega |
| A-005 | Menu de opções do agente | Passou: o menu foi lido da tela; enviar a tecla `2` escolheu a segunda opção e a sessão respondeu com ela |
| A-005 | Pedido de permissão | Passou: a tela mostra o comando e as quatro opções; enviar `1` permitiu e a sessão continuou |
| A-006 | Reconhecer o pedido | Passou em parte: a sessão fica com estado `waiting` e a tela traz o texto do pedido com as opções numeradas |
| A-004 | Ligar sessão e terminal | Passou em parte: a chave `paneKey` da sessão é `tabId:leafId` do terminal; 10 de 16 sessões casaram, e uma sessão recém-aberta só casa alguns segundos depois |
| A-007 | Custo de consultar o CLI | Medido: cerca de 330 ms por chamada (`agent list`, `terminal list`, `agent read`, `repo list`) |
| A-009 | Imagem pelo caminho | **Inconclusivo:** a sessão respondeu depois de 45 s, mas o teste não capturou a resposta |
| A-010 | Codex e Antigravity | Não testado: não havia sessão desses agentes |
| A-011 | Etiqueta do worker pela lista do CLI | Não testado: a lista do CLI traz o título da sessão, e a etiqueta veio, no plugin, pelo título da tarefa despachada |

Consequências para o desenho:

- Abrir conversa nova fica mais simples que no plugin: uma chamada só.
- Para responder um menu, basta enviar o número da opção. O app confere a tela depois e envia Enter se o menu continuar aberto.
- Uma sessão recém-aberta já volta do `agent launch` com o terminal e a `paneKey`; o app guarda os dois e não depende do casamento imediato.
- Três chamadas por ciclo somam cerca de 1 s de CLI. O ciclo de 2 s cabe, mas fica no limite: ver Decisão 3.

---

## Componentes

| Componente | Função | Onde |
|---|---|---|
| Janela e ciclo de vida | Cria a janela, guarda tamanho e posição, liga a ponte | `app/src/main/index.ts` |
| CLI do Orca | Único ponto que executa `orca.exe`: fila de uma chamada por vez, tempo limite, erros legíveis | `app/src/main/orca/cli.ts` |
| Sessões | Ciclo de consulta, junção sessão + terminal, cálculo do que mudou | `app/src/main/orca/sessoes.ts` |
| Conversa | Lê a conversa da sessão aberta na tela | `app/src/main/orca/conversa.ts` |
| Pedidos | Lê a tela de quem está em `waiting` e extrai pergunta e opções | `app/src/main/orca/pedidos.ts` |
| Envio | Texto, teclas, anexos e abertura de conversa | `app/src/main/orca/envio.ts` |
| Projetos e tasks | Lista projetos, lê tasks, decisões e eventos, calcula andamento e vínculos | `app/src/main/registro/projetos.ts` |
| Decisões | Grava a resposta e avisa o orquestrador; reaviso automático | `app/src/main/registro/decisoes.ts` |
| Skill | Confere e instala a skill `orq` | `app/src/main/registro/skill.ts` |
| Avisos | Notificação do Windows | `app/src/main/avisos.ts` |
| Estado | Junta tudo num retrato e empurra para as telas só o que mudou | `app/src/main/estado.ts` |
| Ponte | API estreita e tipada entre telas e motor | `app/src/preload/index.ts`, `app/src/main/ipc.ts` |
| Contrato | Tipos compartilhados | `app/src/shared/protocolo.ts` |
| Lógica pura | Andamento da task, montagem do fluxo, leitura de menu | `app/src/shared/andamento.ts`, `fluxo.ts`, `menu.ts` |
| Telas | Conversas, Quadro e Fluxo | `app/src/renderer/src/telas/` |
| Registro | Formato dos arquivos de task (já existe, não muda) | `plugin/skill/orq/scripts/registro.mjs` |

---

## Decisões

### Decisão 1: Electron com `electron-vite`, na pasta `app/`

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** o Marcus escolheu Electron com React. O repositório já tem `plugin/` (congelado) e a documentação SDD.

**Escolha:** o app vive em `app/`, com `package.json` próprio e a estrutura padrão do `electron-vite`: `src/main`, `src/preload`, `src/renderer`. Roda com `npm run dev` a partir do repositório; sem instalador na primeira versão.

**Motivo:** é a mesma ferramenta de build do Orca, com recarga rápida das telas e do processo de fundo; a estrutura padrão dispensa configuração.

**Alternativas rejeitadas:**
1. Raiz do repositório como app: misturaria dependências do app com as do plugin e da documentação.
2. Repositório separado: contraria a regra de não abrir pasta por feature.

**Consequências:** `node_modules` do app fica em `app/`; o `package.json` da raiz ganha atalhos para os comandos do app.

---

### Decisão 2: O app fala com o Orca só pelo CLI, por um único ponto

> **Nota (ORQUESTRADOR_TERMINAL, 23/11/2026):** esta decisão vale só para as sessões do Orca. As sessões abertas pelo app rodam no próprio app, num terminal dele (Decisões 13 a 22 do [DESIGN_ORQUESTRADOR_TERMINAL](./DESIGN_ORQUESTRADOR_TERMINAL.md)).

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** o plugin só digitava no workspace em foco. O CLI não tem essa restrição (testado), abre sessão já com o pedido e lê conversa de qualquer sessão.

**Escolha:** um módulo, `orca/cli.ts`, é o único que executa `orca.exe`, sempre com `--json` e lista de argumentos (sem shell). As chamadas entram numa fila e rodam uma por vez, com tempo limite. Comandos usados: `agent list`, `agent read`, `agent launch`, `terminal list`, `terminal read`, `terminal send`, `repo list`, `status`.

**Motivo:** é a superfície documentada do Orca; um ponto único deixa trocar o canal depois sem mexer no resto; a fila impede que consultas se acumulem.

**Alternativas rejeitadas:**
1. Plugin como ponte: herdaria a restrição de foco.
2. Protocolo interno do Orca (o que o aplicativo de celular usa): mais rápido, porém não documentado; exigiria ler o código-fonte e acompanhar mudanças.

**Consequências:** não há eventos; tudo é consulta em ciclo. Se o ciclo pesar, o protocolo interno vira candidato, atrás do mesmo módulo.

---

### Decisão 3: Ciclo de consulta em dois ritmos, com orçamento medido

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** as metas do DEFINE pedem lista em até 3 s, conversa em até 2 s e notificação em até 10 s. Cada chamada custa cerca de 330 ms.

**Escolha:**

| O quê | Janela visível | Janela em segundo plano |
|---|---|---|
| `agent list` | a cada 2 s | a cada 8 s |
| `terminal list` | a cada 6 s, e na hora em que aparece uma sessão sem terminal conhecido | a cada 24 s |
| `agent read` da conversa aberta | a cada 1,5 s | não consulta |
| `terminal read` | só para sessão em `waiting`, uma vez ao entrar no estado e de novo depois de cada tecla enviada | igual |
| `repo list` | ao abrir e a cada 60 s | a cada 60 s |
| Pastas `.claude/orq/` | vigiadas, com revarredura a cada 10 s | igual |

**Motivo:** cumpre as metas com cerca de 0,6 s de CLI por ciclo de 2 s na janela visível, em vez de 1 s; em segundo plano sobra folga para a meta de 10 s.

**Alternativas rejeitadas:**
1. Consultar tudo a cada 2 s: 1 s de CLI por ciclo, no limite da fila.
2. Só consultar quando o Marcus clica: perde a tela ao vivo e a notificação.

**Consequências:** o primeiro passo do build mede o uso de processador desse ciclo com as 18 sessões reais. Se passar de 5% de um núcleo em média, o ritmo é afrouxado e o DEFINE é ajustado pelo `/iterate`.

---

### Decisão 4: A conversa vem de `agent read`; a tela do terminal só aparece quando há pedido

> **Nota (ORQUESTRADOR_TERMINAL, 23/11/2026):** vale só para as sessões do Orca. Sessão do app mostra o terminal de verdade no centro (Decisões 15 e 21 do [DESIGN_ORQUESTRADOR_TERMINAL](./DESIGN_ORQUESTRADOR_TERMINAL.md)).

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** `agent read` devolve a conversa em entradas (papel, texto, ferramentas). `terminal read` devolve as últimas linhas da tela, com molduras e menus.

**Escolha:** o centro da tela mostra a conversa em mensagens, a partir de `agent read`. Quando a sessão está em `waiting`, o app lê a tela e mostra, acima do campo de mensagem, um cartão de pedido com a pergunta e as opções. Se não conseguir extrair as opções, mostra as linhas da tela como estão, com botões de tecla (1 a 9, setas, Enter, Esc).

**Motivo:** mensagens são mais legíveis que tela de terminal para acompanhar; a tela crua continua disponível como saída quando a leitura falha, então nenhum pedido fica sem resposta possível.

**Alternativas rejeitadas:**
1. Mostrar sempre a tela do terminal: é o terminal embutido de forma pobre; o Marcus deixou o terminal de verdade para depois.
2. Só mensagens, sem a tela: um menu que o app não entendesse travaria a sessão até o Marcus ir ao Orca.

**Consequências:** a leitura de menu depende do desenho de tela do Claude Code e pode quebrar numa atualização; a saída com teclas cobre esse caso.

---

### Decisão 5: Responder um menu é enviar o número da opção e conferir

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** no teste, enviar `2` escolheu a opção 2 de um menu, e enviar `1` permitiu um comando.

**Escolha:** ao clicar numa opção, o app envia só o dígito, espera 700 ms, lê a tela de novo e, se o mesmo menu continuar aberto, envia Enter. Depois lê mais uma vez e mostra o resultado. Nenhuma tecla é enviada sem um clique do Marcus naquele pedido.

**Motivo:** é o que o teste mostrou funcionar nos dois tipos de menu; conferir a tela evita enviar um Enter que cairia em outro lugar.

**Alternativas rejeitadas:**
1. Setas e Enter: depende de saber em que opção o cursor está.
2. `orca orchestration approve` e `deny`: só valem para workers da orquestração e exigem uma opção do Orca ligada.

**Consequências:** opções como "permitir sempre" aparecem como estão na tela; a escolha é do Marcus, com o texto completo da opção visível.

---

### Decisão 6: Mensagem do Marcus pode ir para sessão trabalhando; aviso automático, só para sessão parada

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** a revisão do plugin mostrou que um Enter enviado a uma sessão com menu aberto confirma a opção destacada.

**Escolha:**

| Estado da sessão | Mensagem digitada pelo Marcus | Aviso automático de decisão |
|---|---|---|
| Parada (`done`) | Envia | Envia |
| Trabalhando (`working`) | Envia, avisando que fica na fila do agente | Não envia; fica pendente e sai quando ela parar |
| Com pedido aberto (`waiting`) | Campo de mensagem desativado; só o cartão do pedido aceita resposta | Não envia; fica pendente |
| Fechada | Campo desativado, com o motivo | Fica pendente; o cartão oferece retomar |

**Motivo:** o que o Marcus escreve é escolha dele e ele vê o estado; o que o app envia sozinho precisa do caminho mais seguro.

**Alternativas rejeitadas:**
1. Bloquear tudo fora de `done`: impediria o Marcus de corrigir o rumo de um agente no meio do trabalho.
2. Enviar o aviso em qualquer estado: repete o defeito corrigido no plugin.

**Consequências:** o recibo do `terminal send` é mostrado ao lado da mensagem: "entregue" ou "na fila".

---

### Decisão 7: Reaproveitar o registro como está; portar a lógica do plugin para o motor

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** `registro.mjs`, o script `orq` e a skill estão testados e em uso numa task real. A lógica de andamento, vínculos e decisões está em `plugin/src/`, escrita contra a API de plugin.

**Escolha:** o app importa `plugin/skill/orq/scripts/registro.mjs` direto, sem cópia. Andamento, vínculos, decisões pendentes e reaviso são reescritos em `app/src/` trocando as chamadas da API de plugin pelas do CLI, e os testes correspondentes são trazidos junto. O plugin não é alterado.

**Motivo:** uma fonte só para o formato dos arquivos; o plugin continua funcionando durante a transição, como o DEFINE pede.

**Alternativas rejeitadas:**
1. Mover a skill para fora de `plugin/` agora: quebraria os caminhos do plugin congelado.
2. Copiar `registro.mjs` para o app: duas cópias do formato.

**Consequências:** quando o plugin for removido, `plugin/skill/orq/` muda para `skill/orq/` e um único caminho de importação é atualizado.

---

### Decisão 8: Ligar worker e task por três pistas, da mais forte para a mais fraca

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** no plugin, a etiqueta `[orq:<task>]` vinha pelo título da tarefa despachada. A lista do CLI traz só o título da sessão, e a premissa A-011 não foi testada.

**Escolha:** o motor tenta, nesta ordem: (1) a etiqueta no título da sessão; (2) o terminal que o orquestrador registrar no evento `worker-iniciado`; (3) nenhuma ligação, e o worker aparece na lista como sessão comum. O painel da task lista os workers a partir dos eventos, mesmo sem ligação com a sessão.

**Motivo:** nenhuma pista sozinha está provada; a ordem garante que a tela funciona no pior caso.

**Alternativas rejeitadas:**
1. Depender só da etiqueta: se o CLI não a trouxer, todo worker fica solto.
2. Consultar a orquestração do Orca por projeto a cada ciclo: mais chamadas no ciclo, e exige identificar quem chama.

**Consequências:** o primeiro passo do build testa as duas primeiras pistas com um worker real. A pista 2 pede uma opção nova no script (`--terminal`) e uma linha na skill; é a única mudança prevista neles.

---

### Decisão 9: O fluxo é calculado a partir do registro e das sessões, sem estado próprio

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** o Marcus quer um mapa em nodes, ao vivo e só de leitura.

**Escolha:** uma função pura, `montarFluxo(task, eventos, decisoes, sessoes)`, devolve nodes e setas: pedido → orquestrador → cada worker → entrega; decisões e perguntas respondidas penduradas em quem perguntou. O desenho usa `@xyflow/react` com posição calculada por `@dagrejs/dagre`, de cima para baixo, sem arrastar nem ligar. Clicar num node abre a conversa da sessão ou o cartão da decisão.

_Atualizado em 28/11/2026:_ a função é `montarFluxo(task, sessoes, agora, consumo)` e só monta agentes: orquestrador → cada worker, e os subagentes de cada sessão (DESIGN_SUBAGENTES_NO_FLUXO). Pedido, entrega, perguntas e decisões não são nodes desde o commit `e2d845d`; as decisões, pendentes e respondidas, saem de `faixaDaTask` numa faixa em cima do mapa e abrem numa gaveta. As posições saem de `posicionar`, sem dagre: workers lado a lado embaixo do orquestrador e os subagentes numa lista vertical embaixo de quem os disparou (ao lado, no orquestrador). Clicar num node, ou Enter e Espaço nele, abre a conversa da sessão, também a encerrada; a dica abre num balão próprio no mouse e no foco. O mapa enquadra só ao montar e ao trocar de task, e tem os controles de zoom e de enquadrar do React Flow.

**Motivo:** função pura é testável sem tela; não há nada para salvar, então o mapa nunca diverge do registro.

**Alternativas rejeitadas:**
1. Guardar o desenho do fluxo num arquivo: criaria um segundo estado para manter igual.
2. Desenhar com SVG à mão: a biblioteca já resolve zoom, enquadramento e setas.

**Consequências:** o mapa mostra o que o orquestrador registrou; um worker que ele não registrou aparece só se a ligação pela etiqueta ou pelo terminal funcionar.

---

### Decisão 10: Telas sem acesso ao sistema; tudo passa por uma ponte estreita

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** as telas mostram texto escrito por agentes, que pode conter qualquer coisa, e o app envia teclas a sessões reais.

**Escolha:** a janela roda com isolamento de contexto, sem integração com Node e em modo restrito. O `preload` expõe uma API pequena e tipada (`estado`, `conversa`, `enviar`, `responderPedido`, `responderDecisao`, `novaConversa`, `anexar`, `abrirNoOrca`). O processo de fundo valida cada pedido: o terminal precisa estar na lista atual, o projeto na lista do Orca, os ids no formato esperado. O texto dos agentes é desenhado como Markdown sem HTML cru, e links só abrem fora do app se forem `http` ou `https`.

**Motivo:** um texto malicioso numa conversa não pode virar comando no computador nem tecla em outra sessão.

**Alternativas rejeitadas:**
1. Integração com Node nas telas: mais simples, e deixa qualquer texto desenhado a um passo do sistema.

**Consequências:** toda ação nova exige um método na ponte e a validação correspondente.

---

### Decisão 11: Notificação pela diferença entre dois retratos, só com a janela em segundo plano

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 23/11/2026 |

**Contexto:** o DEFINE fixa três acontecimentos que notificam e um que não notifica.

**Escolha:** a cada ciclo o motor compara o retrato novo com o anterior e gera avisos para: decisão ou proposta de task nova; sessão que entrou em `waiting`; task que passou a concluída. Sessão que foi de `working` para `done` não gera aviso. A notificação do Windows só sai se a janela não estiver em foco; clicar nela traz a janela e abre a conversa. Na lista, a marca aparece sempre.

**Motivo:** comparar retratos não depende de eventos e não repete aviso; a regra do que notifica fica num lugar só, testável.

**Alternativas rejeitadas:**
1. Notificar também com a janela em foco: o Marcus já está vendo.

**Consequências:** ao abrir o app, o primeiro retrato não gera notificação; o que já estava esperando aparece só como marca na lista.

---

### Decisão 12: Anexo vira arquivo temporário citado pelo caminho

| Atributo | Valor |
|---|---|
| **Status** | Aceita, condicionada ao teste |
| **Data** | 23/11/2026 |

**Contexto:** premissa A-009, com teste inconclusivo.

**Escolha:** imagem colada ou arquivo arrastado é gravado em `%TEMP%\orquestrador-app\anexos\`, e o caminho entra no fim da mensagem, uma linha por anexo. Arquivo que já está no disco é citado pelo caminho original, sem cópia.

**Motivo:** é como o próprio Orca entrega imagens coladas ao Claude Code.

**Alternativas rejeitadas:**
1. Área de transferência e atalho de colar no terminal: depende de foco no Orca.

**Consequências:** o primeiro passo do build repete o teste da imagem conferindo a resposta. Se a sessão não ler a imagem, M8 fica restrito a arquivos de texto e o DEFINE é ajustado.

---

## Manifesto de arquivos

Ordem de dependência. Sem banco e sem deploy.

| # | Arquivo | Ação | Função | Agente | Depende de |
|---|---|---|---|---|---|
| 0 | (testes, sem arquivo) | Rodar | Medir o ciclo com as sessões reais; imagem pelo caminho; etiqueta e terminal do worker; id da sessão do plugin contra o id do CLI | (geral) | - |
| 1 | `app/package.json`, `app/electron.vite.config.ts`, `app/tsconfig*.json`, `app/.gitignore` | Criar | Projeto Electron com React e TypeScript | (geral) | - |
| 2 | `app/src/shared/protocolo.ts` | Criar | Tipos de sessão, conversa, pedido, task, decisão, fluxo e da ponte | (geral) | - |
| 3 | `app/src/shared/andamento.ts` + teste | Criar | Coluna de cada task (portado do plugin) | (geral) | 2 |
| 4 | `app/src/shared/menu.ts` + teste | Criar | Extrair pergunta e opções das linhas de tela | (geral) | 2 |
| 5 | `app/src/shared/fluxo.ts` + teste | Criar | Montar nodes e setas de uma task | (geral) | 2 |
| 6 | `app/src/main/orca/cli.ts` + teste | Criar | Executar o CLI em fila, com tempo limite | (geral) | 2 |
| 7 | `app/src/main/orca/sessoes.ts` + teste | Criar | Ciclo, junção sessão + terminal, diferenças | (geral) | 6 |
| 8 | `app/src/main/orca/conversa.ts` | Criar | Conversa da sessão aberta | (geral) | 6 |
| 9 | `app/src/main/orca/pedidos.ts` | Criar | Tela de quem está em `waiting` | (geral) | 4, 6 |
| 10 | `app/src/main/orca/envio.ts` + teste | Criar | Texto, teclas, anexos, conversa nova, com a tabela da Decisão 6 | (geral) | 6, 7 |
| 11 | `app/src/main/registro/projetos.ts` + teste | Criar | Projetos, tasks, vínculos (portado do plugin) | (geral) | 3, 6 |
| 12 | `app/src/main/registro/decisoes.ts` + teste | Criar | Responder, avisar, reavisar (portado do plugin) | (geral) | 10, 11 |
| 13 | `app/src/main/registro/skill.ts` | Criar | Conferir e instalar a skill | (geral) | - |
| 14 | `app/src/main/avisos.ts` + teste | Criar | Regras de notificação por diferença de retrato | (geral) | 7, 11 |
| 15 | `app/src/main/estado.ts` | Criar | Retrato único e envio às telas | (geral) | 7 a 14 |
| 16 | `app/src/main/ipc.ts`, `app/src/preload/index.ts` | Criar | Ponte com validação | (geral) | 15 |
| 17 | `app/src/main/index.ts`, `app/src/main/preferencias.ts` | Criar | Janela, ciclo de vida, preferências | (geral) | 16 |
| 18 | `app/src/renderer/index.html`, `src/main.tsx`, `src/App.tsx`, `src/estado.ts`, `src/estilo.css` | Criar | Casca das telas, navegação, estado e tema | Antigravity, pela regra `frota-ia` | 16 |
| 19 | `app/src/renderer/src/telas/Conversas.tsx` e componentes (lista de sessões, conversa, campo de mensagem com anexo, cartão de pedido, painel da task) | Criar | Tela principal | Antigravity | 18 |
| 20 | `app/src/renderer/src/telas/Quadro.tsx` e cartão | Criar | Quadro por andamento | Antigravity | 18 |
| 21 | `app/src/renderer/src/telas/Fluxo.tsx` e nodes | Criar | Mapa em nodes | Antigravity | 5, 18 |
| 22 | `plugin/skill/orq/scripts/orq.mjs`, `SKILL.md` | Alterar | Opção `--terminal` no evento `worker-iniciado` (só se o passo 0 mostrar que a etiqueta não chega) | (geral) | 0 |
| 23 | `app/scripts/aceite.mjs` | Criar | Roteiro dos testes de aceite contra o Orca real | (geral) | 17 |
| 24 | `.claude/kb/orca-plugin/` | Alterar | Acrescentar o que se aprendeu sobre o CLI | @kb-architect | 0 |
| 25 | `README.md`, `package.json` da raiz, `NOTICE.md` | Alterar e criar | Como rodar o app; atalhos; registro de código copiado do Orca, se houver | (geral) | 17 |

**Total:** cerca de 45 arquivos, contando testes e componentes.

---

## Por que cada agente

| Agente | Arquivos | Motivo |
|---|---|---|
| (geral), no modelo `claude-opus-5-5` | 0 a 17, 22, 23, 25 | É a sessão de build que o Marcus configurou para este projeto. Não há especialista em Electron ou TypeScript entre os agentes do projeto |
| Antigravity (`agy`) | 18 a 21 | Regra global `frota-ia`: interface criada do zero. O contrato (`protocolo.ts`) e a ponte ficam prontos e commitados antes, para o worktree ter a base; o resultado passa por revisão do diff e verificação de tipos antes de entrar |
| @kb-architect | 24 | Manutenção de domínio de KB |
| Revisor final, `claude-opus-5-5` | (revisão) | Sem contexto do build, como o comando de build determina |

O `@test-generator` do projeto é de pytest e não se aplica.

---

## Padrões de código

### Padrão 1: executar o CLI em fila (`orca/cli.ts`)

```ts
// Único ponto que executa o orca.exe. Uma chamada por vez: consultas não se acumulam.
import { execFile } from 'node:child_process'

let fila: Promise<unknown> = Promise.resolve()

export function orca<T>(args: string[], limiteMs = 15_000): Promise<T> {
  const chamada = () =>
    new Promise<T>((resolve, reject) => {
      execFile(CAMINHO_DO_ORCA, [...args, '--json'], { windowsHide: true, timeout: limiteMs, maxBuffer: 32 * 1024 * 1024 },
        (erro, stdout) => {
          try {
            const resposta = JSON.parse(stdout)
            if (resposta.ok) resolve(resposta.result as T)
            else reject(new ErroDoOrca(resposta.error?.code ?? 'erro', resposta.error?.message ?? ''))
          } catch {
            reject(new ErroDoOrca('sem-resposta', erro?.message ?? 'o Orca não respondeu'))
          }
        })
    })
  const proxima = fila.then(chamada, chamada)
  fila = proxima.catch(() => undefined)
  return proxima
}
```

### Padrão 2: ligar sessão e terminal (`orca/sessoes.ts`)

```ts
// A paneKey da sessão é "tabId:leafId" do terminal. Sessão recém-aberta pode ainda não casar:
// nesse caso vale o terminal devolvido pelo agent launch, guardado na conversa.
const porPainel = new Map(terminais.map((t) => [`${t.tabId}:${t.leafId}`, t]))
const sessoes = agentes.map((a) => {
  const terminal = porPainel.get(a.paneKey) ?? conhecidos.get(a.orcaSessionId) ?? null
  return { ...a, terminal: terminal?.handle ?? null, aceitaEscrita: Boolean(terminal?.writable) }
})
```

### Padrão 3: extrair o pedido da tela (`shared/menu.ts`)

```ts
// Reconhece o bloco de opções numeradas que o Claude Code desenha: "❯ 1. Yes", "  2. No".
// Sem bloco reconhecido devolve null, e a tela mostra as linhas cruas com botões de tecla.
const OPCAO = /^\s*(?:[❯›>]\s*)?(\d)\.\s+(.+?)\s*$/
export function lerMenu(linhas: string[]): { pergunta: string; opcoes: { tecla: string; rotulo: string }[] } | null {
  const opcoes: { tecla: string; rotulo: string; linha: number }[] = []
  linhas.forEach((texto, linha) => {
    const achado = OPCAO.exec(texto)
    if (achado) opcoes.push({ tecla: achado[1], rotulo: achado[2], linha })
  })
  if (opcoes.length < 2 || opcoes[0].tecla !== '1') return null
  const pergunta = linhas.slice(Math.max(0, opcoes[0].linha - 6), opcoes[0].linha).filter((l) => /\w/.test(l)).join('\n')
  return { pergunta, opcoes: opcoes.map(({ tecla, rotulo }) => ({ tecla, rotulo })) }
}
```

### Padrão 4: responder um menu (`orca/envio.ts`)

```ts
// Só a partir de um clique do Marcus naquele pedido. Envia o dígito, confere a tela e só então o Enter.
export async function responderPedido(terminal: string, tecla: string, menuAntes: string) {
  await orca(['terminal', 'send', '--terminal', terminal, '--text', tecla])
  await pausa(700)
  if (assinatura(await lerTela(terminal)) === menuAntes) {
    await orca(['terminal', 'send', '--terminal', terminal, '--text', '\r'])
  }
  return lerTela(terminal)
}
```

### Padrão 5: a ponte (`preload/index.ts`)

```ts
// As telas só enxergam estes métodos. Nada de fs, child_process ou ipcRenderer cru.
contextBridge.exposeInMainWorld('orq', {
  aoMudar: (ouvinte: (estado: Estado) => void) => {
    const repassar = (_: unknown, estado: Estado) => ouvinte(estado)
    ipcRenderer.on('estado', repassar)
    return () => ipcRenderer.removeListener('estado', repassar)
  },
  abrirConversa: (sessao: string) => ipcRenderer.invoke('conversa.abrir', sessao),
  enviar: (sessao: string, texto: string, anexos: string[]) => ipcRenderer.invoke('sessao.enviar', { sessao, texto, anexos }),
  responderPedido: (sessao: string, tecla: string) => ipcRenderer.invoke('pedido.responder', { sessao, tecla }),
  responderDecisao: (alvo: AlvoDeDecisao, resposta: string) => ipcRenderer.invoke('decisao.responder', { ...alvo, resposta }),
  novaConversa: (projeto: string, pedido: string) => ipcRenderer.invoke('conversa.nova', { projeto, pedido })
} satisfies PonteOrq)
```

### Padrão 6: fluxo só de leitura (`telas/Fluxo.tsx`)

```tsx
import { ReactFlow, Background } from '@xyflow/react'
import '@xyflow/react/style.css'

// Posições vêm de montarFluxo + dagre. Nada é arrastável nem ligável: o mapa só mostra.
<ReactFlow nodes={nodes} edges={edges} nodeTypes={tiposDeNode} fitView
  nodesDraggable={false} nodesConnectable={false} edgesFocusable={false}
  onNodeClick={(_, node) => abrir(node.data.alvo)}>
  <Background />
</ReactFlow>
```

_Atualizado em 28/11/2026:_ as posições vêm de `montarFluxo` + `posicionar` (sem dagre), e quem abre é o próprio node (`componentes/NodeDoFluxo.tsx`, clique e Enter), com `nodesFocusable={false}` no `ReactFlow`, as setas `degrau` e `<Controls showInteractive={false} />`.

---

## Fluxos

```text
CICLO (janela visível)
1. agent list (2 s) ─▶ junta com os terminais conhecidos ─▶ compara com o retrato anterior
2. Sessão nova sem terminal conhecido ─▶ terminal list na hora
3. Sessão entrou em waiting ─▶ terminal read ─▶ lerMenu ─▶ cartão de pedido
4. Conversa aberta na tela ─▶ agent read (1,5 s)
5. Retrato novo ─▶ telas (só o que mudou) e avisos (só o que notifica)

MENSAGEM DO MARCUS
1. Texto e anexos no campo ─▶ ponte ─▶ motor valida o terminal e o estado
2. Anexos viram caminhos no fim do texto
3. terminal send --enter ─▶ recibo ("entregue" ou "na fila") ao lado da mensagem
4. O ciclo traz a resposta do agente

PEDIDO DO AGENTE
1. Cartão com a pergunta e as opções lidas da tela
2. Clique numa opção ─▶ dígito ─▶ confere ─▶ Enter se preciso ─▶ tela nova
3. A sessão sai de waiting; o cartão some

DECISÃO DO ORQUESTRADOR
1. O orquestrador grava a decisão com o script orq e encerra o turno (igual ao plugin)
2. A pasta vigiada muda ─▶ cartão na conversa e no painel ─▶ notificação se a janela está em segundo plano
3. O Marcus responde ─▶ resposta gravada no arquivo ─▶ aviso fixo pelo CLI se a sessão está parada;
   senão fica pendente e sai no ciclo em que ela parar

CONVERSA NOVA
1. O Marcus escolhe o projeto e escreve o pedido
2. O pedido vai para .claude/orq/conversas/C-xxxxxx.md
3. agent launch --worktree path:<projeto> --prompt "Use a skill orq. Conversa C-xxxxxx. ..."
4. O retorno traz terminal e paneKey; a conversa aparece na lista como "ainda sem task"
```

---

## Integrações

| Sistema | Tipo | Autenticação |
|---|---|---|
| Orca | CLI local (`orca.exe`), com `--json` | Sessão local do Orca |
| Projetos | Leitura e escrita em `<projeto>/.claude/orq/`; leitura de `<projeto>/.claude/sdd/` | Acesso da conta do usuário |
| Windows | Notificações | Permissão padrão do sistema |
| Claude Code | Sessões abertas pelo Orca, com a skill `orq` | Login do Marcus |

O app não usa rede.

---

## Impacto em schema

Nenhum. Não há banco de dados.

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Tipos | App inteiro | - | `npm run typecheck` em `app/` (`tsc --noEmit` para processo de fundo e telas) |
| Unitário | Andamento, menu, fluxo, junção de sessões, regras de envio, avisos, decisões | `*.test.ts` ao lado de cada módulo | `vitest`, com amostras reais das respostas do CLI gravadas como arquivos de teste, sem títulos nem textos das sessões do Marcus |
| Registro | Formato dos arquivos de task | `plugin/skill/orq/scripts/registro.test.mjs` (já existe) | `node --test` |
| Aceite | AT-001 a AT-021 | `app/scripts/aceite.mjs` | Orca real, numa pasta de rascunho, como no teste do design |
| Visual | As três telas com dados de exemplo | - | Captura da janela pelo próprio Electron e leitura da imagem |
| Plugin | Garantir que nada quebrou | - | `orca plugin test plugin --json` (37 testes) |

Os testes de aceite que abrem sessões gastam cota; rodam numa pasta de rascunho e fecham o que abrirem.

---

## Tratamento de erros

| Erro | Tratamento | Tenta de novo? |
|---|---|---|
| Orca fechado ou CLI ausente | Faixa no topo: "O Orca não está aberto". Tasks continuam visíveis, lidas dos projetos; envio desativado | Sim, a cada ciclo |
| Chamada do CLI estoura o tempo | A chamada é descartada, o ciclo segue; três seguidas viram a faixa de Orca indisponível | Sim |
| Sessão fechada com a conversa aberta | A conversa fica legível, o campo é desativado com o motivo, e o cartão da task oferece retomar | Não |
| Envio recusado pelo CLI | A mensagem volta para o campo, com o motivo; nada é reenviado sozinho | Manual |
| Menu não reconhecido | Linhas cruas da tela com botões de tecla | - |
| Menu que não fecha depois de dígito e Enter | O cartão mostra a tela atual e o botão "Abrir no Orca" | Manual |
| Arquivo de task ou decisão inválido | A task aparece com o erro e o caminho; o resto funciona | Não |
| Aviso de decisão não entregue | Resposta já gravada; cartão mostra "aviso pendente"; sai sozinho quando a sessão parar | Sim, automático |
| Skill ausente ou diferente da do repositório | Conversa nova é recusada com a instrução; faixa no topo | Não |

Uma falha nunca aparece como sucesso: mensagem só é marcada como entregue com o recibo do CLI, e cartão só sai do destaque com a resposta gravada.

---

## Segurança

- **Telas isoladas.** Sem Node nas telas; a ponte expõe poucos métodos e o processo de fundo valida cada pedido.
- **Texto de agente é dado, não comando.** Desenhado como Markdown sem HTML cru; nada do que um agente escreve é executado nem enviado a outra sessão.
- **Envio só por ação do Marcus.** Texto e teclas saem de um clique ou de uma tecla dele naquela conversa. A única exceção é o aviso fixo de decisão respondida, e só para sessão parada.
- **Alvo conferido.** O terminal precisa estar na lista atual do Orca e aceitar escrita; o app não envia para terminal que não é de agente sem o Marcus ter aberto aquela conversa.
- **Sem shell.** O CLI é executado com lista de argumentos; texto do Marcus nunca é interpolado em linha de comando.
- **Opções de permissão aparecem inteiras.** Inclusive "permitir sempre"; a escolha é do Marcus, vendo o texto.
- **Modo de permissão das sessões.** As sessões abrem no modo padrão do Marcus no Claude Code, hoje "bypass permissions". O filtro de decisão da skill continua sendo uma instrução, não uma trava. O README repete esse aviso.
- **Escrita restrita.** `.claude/orq/` dos projetos, a pasta de dados do app, os temporários de anexo e `~/.claude/skills/orq` ao instalar a skill.
- **Licença.** Código copiado do Orca, se houver, entra com o aviso de copyright em `NOTICE.md`.

---

## Riscos e pontos ainda não testados

| Ponto | Situação | Quando resolve |
|---|---|---|
| Peso do ciclo de consulta com 18 sessões | Medido por chamada, não em ciclo contínuo | Passo 0 do build |
| Imagem pelo caminho (A-009) | Inconclusivo | Passo 0 do build |
| Etiqueta ou terminal do worker pelo CLI (A-011) | Não testado | Passo 0 do build |
| Id de sessão do plugin contra id do CLI, para as tasks já abertas (AT-017) | Não testado; os formatos sugerem que um deriva do outro | Passo 0 do build |
| Codex e Antigravity (A-010) | Não testado | Durante o build, com uma sessão de cada |
| 6 de 16 sessões sem terminal casado | Não investigado; podem ser sessões de workspaces adormecidos | Passo 0 do build |
| Leitura de menu quebrar com atualização do Claude Code | Risco permanente | Saída com teclas; teste de aceite a cada atualização |
| Mensagem longa ou com várias linhas pelo CLI | Não testado; a ajuda do CLI diz que o texto entra como colagem | Teste de aceite AT-003 |

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 23/11/2026 | Claude | Versão inicial, com o teste de abrir sessão, conversar, responder menu e permissão pelo CLI |
| 1.1 | 23/11/2026 | Claude | Construído; os desvios (telas feitas no build, pista do worker pelo dispatch, ligação da conversa só pelo id gravado, `--text=`, conferência da tela antes de todo Enter) estão no BUILD_REPORT |

---

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_ORQUESTRADOR_APP.md`
