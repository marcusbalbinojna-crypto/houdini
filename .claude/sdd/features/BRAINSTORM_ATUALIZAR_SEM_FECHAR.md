# BRAINSTORM: Atualizar o Houdini sem fechar os terminais

> Fase 0. A exploração já foi feita e está em dois mapas com evidência (`mapa-orca.md` e `mapa-houdini.md`, na pasta da task `atualizar-o-houdini-sem-fechar-os-terminais`). Este documento não repete a exploração: compara as abordagens, recomenda uma, lista o que fica de fora, as perguntas que só o Marcus responde e a quebra em unidades.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Feature** | ATUALIZAR_SEM_FECHAR |
| **Date** | 2026-11-25 |
| **Author** | brainstorm (worker da task `atualizar-o-houdini-sem-fechar-os-terminais`) |
| **Status** | Abordagens identificadas. Faltam as respostas do Marcus às 6 questões em aberto e a conferência das premissas por um leitor que não escreveu a quebra |

---

## Initial Idea

**Raw Input:** o Marcus pediu um botão no Houdini que aplica a versão nova sem fechar o app e sem matar os terminais abertos, igual o Orca.

**Decisões já tomadas (não reabertas aqui):**

- **D-001:** daemon igual ao Orca. Os terminais e os turnos em andamento sobrevivem de verdade à atualização. Substitui as Decisões 17 e 18 do `DESIGN_ORQUESTRADOR_TERMINAL` (ver "Decisões que esta feature substitui").
- **D-002:** a versão nova vem de releases no GitHub, como o Orca. O app passa a usar rede para isso; o README diz que não usa (`README.md:10`) e ganha uma exceção documentada.

**O que "sem fechar" quer dizer aqui.** No Orca, o clique em "Restart to Update" faz o app sair, o instalador trocar os arquivos e o app novo abrir sozinho; no registro real de 23/11 isso levou cerca de 47 segundos (mapa-orca §3). A janela some e volta. O que não fecha são os terminais: os processos dos agentes continuam rodando durante a troca e o app novo se reconecta a eles. É isso que esta feature entrega para o Houdini.

**Contexto levantado (resumo; detalhes e evidência nos mapas):**

- Os PTYs nascem e vivem no processo principal do Electron (`app/src/main/index.ts:5`, `:167`; `app/src/main/terminais/gerente.ts:97-98`, `:114`). Quando o principal sai, todos os agentes morrem: o `before-quit` chama `encerrarTodos` (`index.ts:268-271`; `sessoesDoApp.ts:1450-1454`; `gerente.ts:147`, `:157`).
- A tela de cada terminal é um `@xterm/headless` com 5.000 linhas e `SerializeAddon`, só na memória do principal (`app/src/main/terminais/espelho.ts:6`, `:31-32`, `:47-53`).
- O canal que liga o agente ao app é um pipe com nome aleatório a cada abertura (`app/src/main/canal/servidor.ts:27`), com as fichas só em memória (`servidor.ts:30`, `:116-118`). O agente recebe o pipe e a ficha no ambiente, na hora do spawn (`sessoesDoApp.ts:615`), e o ambiente de um processo vivo não muda. O gancho, a statusline e o `orq.mjs` leem essas variáveis (`app/scripts/gancho.cjs:9`, `app/scripts/statusline.cjs:11`, `plugin/skill/orq/scripts/canal.mjs:7-10`).
- O que existe hoje de sobrevivência é recriar depois: a marca `viviaAoSair` gravada quando o processo abre (`sessoesDoApp.ts:628-630`) e a retomada por `claude --resume` ao abrir o app (`sessoesDoApp.ts:1310-1325`, chamada em `index.ts:262-264`). O turno em andamento, a ferramenta em execução, a tela e a rolagem se perdem (mapa-houdini §2).
- O Houdini é instalado por NSIS, por usuário, versão fixa `0.1.0` (`app/package.json:4`; `app/electron-builder.yml:27-38`), sem updater e sem checagem de versão (mapa-houdini §4). É a instalação, não o `npm run dev`, que o Marcus usa no dia a dia (mapa-houdini §4, processos vivos).
- O repositório local não tem remote (`git remote -v` vazio, conferido nesta worktree em 25/11/2026).
- O instalador do electron-builder 26.18.0 procura e fecha os processos cujo caminho começa pela pasta instalada (`app/node_modules/app-builder-lib/templates/nsis/include/allowOnlyOneInstallerInstance.nsh:66`, `:94`, lido na pasta principal). Só quando o PowerShell não está disponível ele cai para `taskkill` pelo nome `Houdini.exe` (`:97-99`). Um processo que roda de fora da pasta instalada não é alvo no caminho normal.

**Technical Context Observed (for Define):**

| Aspect | Observation | Implication |
|--------|-------------|-------------|
| Likely Location | `app/src/main/terminais/` (gerente, espelho, sessões), `app/src/main/canal/servidor.ts`, `app/src/main/index.ts` e `bandeja.ts` (saída do app), um módulo novo para o daemon e outro para a atualização, `app/electron-builder.yml`, `app/package.json`, `app/scripts/` (gancho e statusline), `README.md` | Três áreas: o dono dos PTYs, o canal, e a atualização por release |
| Relevant KB Domains | Nenhum da KB do projeto. Documentação atual do electron-builder e do electron-updater (Context7 `/websites/electron_build`) e do Claude Code (`/websites/code_claude`) | Conferir na documentação atual, não de memória |
| IaC Patterns | N/A | N/A |

---

## Discovery Questions & Answers

O brief já trouxe as respostas das duas perguntas de base. As demais estão em "Questões em aberto para o Marcus".

| # | Question | Answer | Impact |
|---|----------|--------|--------|
| 1 | Os terminais sobrevivem de verdade, ou basta recriar depois mais rápido? | D-001: sobrevivem de verdade, com daemon como o Orca | A feature é grande: os PTYs saem do processo principal |
| 2 | De onde vem a versão nova? | D-002: releases no GitHub | O app passa a usar rede; precisa de repositório, de publicar releases e de versão que muda |
| 3 | Qual a primeira entrega? | Brief: algo que o Marcus confere sozinho com o app real, antes do updater | A primeira unidade é "terminais sobrevivem a um reinício do app" |

---

## Sample Data Inventory

| Type | Location | Count | Notes |
|------|----------|-------|-------|
| Instalação real do Orca | `%LOCALAPPDATA%\Programs\orca`, `%APPDATA%\orca\logs\daemon.log`, `%LOCALAPPDATA%\Orca\daemon-host-profiles` | 1 | A referência de comportamento: como o daemon sobe, de onde roda, o que o log mostra numa atualização real (mapa-orca §4) |
| Instalação real do Houdini | `C:\Users\<usuario>\AppData\Local\Programs\Houdini\` | 1 | `Houdini.exe` tem 250 MB (249.978.368 bytes); `icudtl.dat` 10,8 MB; é o que seria copiado para o daemon |
| Catálogo real | `%APPDATA%\orquestrador-app\sessoes.json` | 1 (530 KB) | Sessões com `viviaAoSair`; é o dado existente que a adoção precisa respeitar (mapa-houdini §2) |
| Sessões reais em uso | Os terminais abertos no Houdini instalado do Marcus | várias | É onde ele confere cada unidade. Também é o que um teste mal isolado pode derrubar |
| Related code | `gerente.ts`, `espelho.ts`, `sessoesDoApp.ts`, `canal/servidor.ts`, `index.ts`, `bandeja.ts`, `catalogo.ts`, `ganchos.ts`, `gancho.cjs`, `statusline.cjs`, `canal.mjs`, `electron-builder.yml` | 12 | Os 12 pontos que dependem do PTY no principal estão no mapa-houdini §3 |

**Como os exemplos serão usados:** o log do daemon do Orca é a prova de que o mecanismo funciona nesta máquina; as sessões reais do Marcus são o teste de cada unidade (PID do `claude.exe` igual antes e depois, tela com a rolagem, comando do `orq.mjs` respondendo depois do reinício).

---

## Approaches Explored

A D-001 já escolheu "daemon". O que falta escolher são cinco pontos dentro dela. Cada um tem as opções, os custos e a recomendação.

### Eixo 1: em que executável o daemon roda

O daemon é um processo `detached`, sem janela, que o app sobe, espera ficar pronto e solta (mapa-orca §4.1). A pergunta é qual executável o roda, e de onde.

**Opção 1A: cópia do `Houdini.exe` rodando como Node (`ELECTRON_RUN_AS_NODE=1`), fora da pasta instalada, como o Orca** ⭐ Recomendada

- O app copia o executável, os arquivos de dados dele, o código do daemon e o `node-pty` para uma pasta em `%LOCALAPPDATA%`, e sobe o daemon de lá (mapa-orca §4.2).
- Prós: não depende de nada da máquina; é o mesmo runtime que foi testado no build; é o mecanismo provado no Orca nesta máquina, com log de uma atualização real; o instalador não encontra arquivo em uso na pasta instalada.
- Contras: cerca de 260 MB de disco por cópia (o `Houdini.exe` instalado tem 250 MB) e alguns segundos de cópia na primeira abertura de cada versão do daemon; a cópia tem modos de falha próprios (incompleta, corrompida, caminho acima de 250 caracteres por causa do ConPTY, mapa-orca §5 item 4); precisa de poda das cópias antigas.

**Opção 1B: Node do sistema**

- O daemon é um arquivo `.js` rodado pelo `node.exe` do PATH. O Node 24 já é requisito do app, porque roda os ganchos (`README.md:10`; `app/src/main/terminais/ganchos.ts:15`). O `node-pty` empacotado é N-API (`app/electron-builder.yml:17-18`), que não depende da versão do runtime.
- Prós: não copia o executável de 250 MB; o processo se chama `node.exe`, que o instalador nunca procura; o runtime do daemon não muda quando o Electron muda.
- Contras: hoje, sem Node o app continua funcionando, com o estado lido da tela (`index.ts:165`); com o daemon no Node do sistema, sem Node não há terminal. Um daemon vivo prende o `node.exe`, e atualizar o Node da máquina esbarra em arquivo em uso. O código e o `node-pty` continuam precisando sair da pasta instalada, então a cópia não some, só fica menor. O runtime deixa de ser o que foi testado.

**Opções descartadas de saída**

| Opção | Por que não |
|---|---|
| `utilityProcess` ou processo filho comum do Electron | Morre com o principal; não sobrevive à troca do app |
| Segundo plano do Claude Code (`claude --bg`) | Troca o id da sessão, tira a conversa do terminal do app e não existe para Codex e agy (mapa-houdini §2) |
| Trocar só as telas (renderer) sem reiniciar o principal | Não atualiza o processo principal nem os arquivos do `app.asar`, que ficam em uso |

**Condição que vale nas duas opções:** o código do daemon não importa nada do Electron. Assim ele roda nos testes com o Node comum, e trocar 1A por 1B depois é mudar só quem o lança.

### Eixo 2: onde fica o canal do `orq.mjs` e as fichas

O agente vivo guarda o nome do pipe e a ficha no ambiente. Se o principal reinicia com o pipe e as fichas dentro dele, os agentes que sobreviveram ficam apontando para um pipe que não existe mais: o gancho falha em silêncio (`gancho.cjs:27`) e o `orq.mjs` dá erro (mapa-houdini §3 item 3).

**Opção 2A: o daemon é o dono do pipe do canal e das fichas; o app recebe as mensagens por ele** ⭐ Recomendada

- O daemon abre o pipe que vai no ambiente do agente, confere a ficha do terminal e repassa a mensagem ao app sem interpretar o conteúdo. Enquanto o app está fora (os segundos da atualização), o daemon guarda os eventos de gancho e segura os comandos até o app voltar.
- Prós: o ambiente do agente continua válido porque o daemon não reinicia; `gancho.cjs`, `statusline.cjs` e `canal.mjs` não mudam; a ficha continua só em memória e com a vida que a Decisão 16 já descreve ("a ficha vale enquanto o terminal vive", `DESIGN_ORQUESTRADOR_TERMINAL.md:186`); um `worker esperar` aberto no meio da atualização não quebra o turno do orquestrador. Quem autoriza continua sendo o app: o daemon só confere a ficha, e o papel do terminal segue vindo do catálogo.
- Contras: o daemon ganha uma fila e um repasse, e o daemon é a peça mais difícil de atualizar. Um comando que chega com o app fora espera, e precisa de um limite de tempo com mensagem clara. Um comando em andamento quando o app sai precisa de regra (terminar antes de sair, ou responder "o app reiniciou, confira antes de repetir").

**Opção 2B: o app continua dono do pipe, com nome estável e fichas gravadas em disco**

- Prós: o daemon fica só com os PTYs; menos protocolo congelado.
- Contras: durante a troca do app o pipe não existe. Todo gancho desse intervalo se perde (um fim de turno perdido deixa o estado errado até a leitura da tela corrigir), e o `worker esperar` do orquestrador que está trabalhando quebra no meio do turno, que é justamente o que a D-001 promete preservar. Para remediar, `canal.mjs` e `gancho.cjs` teriam de tentar de novo, o que exige reinstalar a skill e cuidar de comando repetido (`worker abrir` duas vezes). As fichas passam a ser segredo em arquivo.

**Ponto ligado, nas duas opções:** o `--settings` de cada agente aponta para `gancho.cjs` e `statusline.cjs` dentro da pasta instalada (`index.ts:28`, `:162-164`). Durante a instalação esses arquivos são apagados e regravados; um gancho disparado nesse instante falha. Os scripts que um agente vivo usa precisam morar fora da pasta que o instalador troca, junto do daemon.

### Eixo 3: quem é dono do catálogo

O catálogo (`sessoes.json`) hoje tem um escritor só, o processo principal, com gravação atômica (`app/src/main/terminais/catalogo.ts:95-97`).

**Opção 3A: o app continua o único dono do catálogo; o daemon só sabe o que está vivo** ⭐ Recomendada

- O daemon guarda em memória o mínimo de cada terminal: id, processo, tamanho, ficha, tela e, se o processo terminou com o app fora, o código de saída. O catálogo continua dizendo o que cada sessão é (papel, task, conversa, `claudeSessionId`, modelo, effort, gasto).
- Ao abrir, o app cruza as duas listas:
  - vivo no daemon e presente no catálogo: reanexa, sem `--resume`;
  - marcado `viviaAoSair` no catálogo e ausente no daemon (o daemon morreu: desligar o Windows, logoff, falha): segue o caminho de hoje, `--resume` (`sessoesDoApp.ts:1310-1325`);
  - terminou com o app fora: o app recebe o código de saída ao voltar e roda o que hoje roda na saída do processo (`sessoesDoApp.ts:295-324`, mapa-houdini §3 item 8).
- Prós: um escritor só, como hoje; nada do formato do catálogo passa para o protocolo do daemon; a retomada por `--resume` fica como reserva, sem código novo.
- Contras: a conferência entre as duas listas é o ponto mais delicado. Retomar por `--resume` uma conversa cujo processo está vivo no daemon abre a mesma conversa duas vezes.

**Opção 3B: o daemon é dono do catálogo.** Rejeitada: leva para o daemon o formato de dados que mais muda no app, e cada campo novo viraria mudança de protocolo.

**Opção 3C: os dois gravam.** Rejeitada: dois escritores no mesmo arquivo (mapa-houdini §3 item 12).

### Eixo 4: como a tela é recuperada

**Opção 4A: a tela mora no daemon; o app guarda uma cópia enquanto está conectado** ⭐ Recomendada

- O daemon mantém o espelho de cada terminal (o mesmo `@xterm/headless` com serialização de hoje) e entrega o retrato com a posição a quem se conecta. O app, ao reanexar, monta o seu espelho local a partir desse retrato e segue alimentando com o fluxo.
- Prós: a tela e a rolagem voltam iguais, inclusive o que o agente escreveu com o app fora; as leituras de tela que o app faz o tempo todo (estado pela tela, conferir rascunho e menu antes de um aviso, `sessoesDoApp.ts:515`, `:767`, `:822`) continuam locais; o protocolo do daemon precisa de uma operação só para a tela (retrato com posição), além do fluxo.
- Contras: dois espelhos por terminal (memória e processamento em dobro); o daemon passa a enviar ao app a saída de todos os terminais, não só a do que está na janela.

**Opção 4B: a tela mora só no daemon e o app pede cada leitura.** Menos memória, mas cada leitura de tela vira uma ida e volta e uma operação a mais no protocolo, congelada por versão. A interface do espelho já é assíncrona (`espelho.ts:12-26`), então é viável; fica como alternativa para o design medir.

**Opção 4C: o daemon guarda os bytes crus e o app reproduz.** Rejeitada: a Decisão 15 já recusou ("lento e impreciso com muita saída", `DESIGN_ORQUESTRADOR_TERMINAL.md:157`), e um corte no meio de uma sequência de controle estraga a tela.

### Eixo 5: compatibilidade de protocolo entre versões

O daemon de uma versão continua vivo depois que o app é trocado. O app novo precisa conseguir falar com ele.

**Opção 5A: o modelo do Orca completo.** A versão do protocolo vai no nome do pipe; o app novo fala todos os protocolos anteriores, por adaptadores; terminal novo nasce num daemon novo, ao lado do antigo, e um roteador decide para qual daemon vai cada sessão (mapa-orca §4.5). Prós: nenhum terminal é encerrado por mudança de protocolo. Contras: cada versão de protocolo vira um adaptador a manter e a testar, e várias gerações de daemon convivem. O Orca chegou à versão 61.

**Opção 5B: protocolo pequeno que só cresce, um daemon vivo por vez e um núcleo que nunca muda** ⭐ Recomendada

- A versão do protocolo vai no nome do pipe e no aperto de mão desde a primeira entrega, como no Orca.
- Mudança que só acrescenta não troca a versão: o daemon diz no aperto de mão o que sabe fazer, e o app usa o que houver.
- O app sempre adota o daemon que estiver vivo. Um daemon de build mais novo só sobe quando não há nenhum vivo; até lá, terminal novo nasce no daemon antigo. O app mostra que o serviço de terminais está numa versão anterior.
- Um núcleo mínimo fica congelado para sempre: identificar-se, listar os terminais e encerrá-los. Numa mudança incompatível (rara), o app novo ainda enxerga os terminais do daemon antigo, avisa, e o Marcus escolhe quando encerrá-los e retomá-los por `--resume`. Ninguém fica vivo e inalcançável.
- Prós: sem adaptadores e sem roteador; a maioria das atualizações do app não toca no daemon, e nelas nada muda para os terminais. Contras: uma correção no daemon só vale depois que todos os terminais fecham; numa mudança incompatível os terminais abertos voltam pelo caminho de hoje (`--resume`), com aviso.

**Opção 5C: sem compatibilidade, encerrar tudo quando o daemon muda.** Rejeitada: descumpre a D-001 toda vez que o daemon mudar.

### O botão e a origem da versão (dentro da D-002)

O desenho segue o Orca (mapa-orca §2 e §3): o app consulta o feed de releases, avisa que há versão nova, baixa quando o Marcus pede, e o clique final grava o estado pendente, sai sem encerrar os terminais, roda o instalador e reabre. Três pontos mudam a entrega e estão nas questões em aberto: onde ficam as releases (questão 1), quem publica e como a versão sobe (questão 2) e quando o app consulta (questão 4).

Fatos da documentação atual do electron-builder (Context7 `/websites/electron_build`, 25/11/2026) que pesam nessas questões:

- Repositório privado: o electron-updater só lê o feed com um token na máquina do usuário (`GH_TOKEN` e a opção `private`, ou `token` passado ao configurar o feed). A própria documentação diz que esse provedor é "só para casos muito especiais".
- No Windows, o electron-updater confere a assinatura do instalador baixado por padrão (`verifyUpdateCodeSignature`). O `electron-builder.yml` do Houdini não tem assinatura configurada.

---

## Selected Approach

| Attribute | Value |
|-----------|-------|
| **Chosen** | Daemon (D-001) com: 1A cópia do executável rodando como Node; 2A daemon dono do canal e das fichas; 3A app único dono do catálogo; 4A tela no daemon com cópia no app; 5B protocolo que só cresce, um daemon vivo por vez, núcleo congelado. Atualização por releases no GitHub (D-002) |
| **User Confirmation** | D-001 e D-002 confirmadas pelo Marcus. Os cinco eixos são recomendação deste brainstorm e esperam a aprovação dele; a 5B também está na questão 6 |
| **Reasoning** | Ver abaixo |

**Por que este conjunto.** A regra que amarra tudo é uma só: **o que um agente vivo usa pertence à geração em que ele nasceu e mora fora da pasta instalada.** Isso vale para o daemon, o `node-pty`, o pipe do canal, a ficha e os scripts de gancho e statusline. O app, que é o que muda a cada release, fica só com o que pode ser reconstruído ao abrir: catálogo, estado, telas, motor. Com isso:

- a troca do app não encosta em nada que o agente esteja usando;
- os scripts da skill (`canal.mjs`) e os ganchos não precisam mudar;
- a retomada por `--resume` continua existindo, sem código novo, como reserva para quando o daemon morre (desligar o Windows, logoff, falha).

**O que o app perde ao reiniciar mesmo com o daemon**, e precisa reconstruir: o estado de cada sessão (vem do último estado gravado no catálogo mais os ganchos que o daemon guardou), o acompanhamento de subagentes em memória (`sessoesDoApp.ts:236`; depois de reabrir já vem da transcrição, `README.md:30`), as esperas em memória (`sessoesDoApp.ts:242`) e qual terminal a janela mostrava.

**Rede de segurança na transição.** O `spawn` do gerente já é injetável (`gerente.ts:18`, `index.ts:167`). Enquanto as primeiras unidades amadurecem, uma preferência mantém o caminho de hoje (PTY dentro do app) como alternativa. O Marcus usa o Houdini instalado para trabalhar; se o daemon falhar, ele volta ao comportamento atual sem esperar correção.

---

## Decisões que esta feature substitui

Registro pedido pela D-001. O `DESIGN` desta feature deve trazer as decisões novas, e o `DESIGN_ORQUESTRADOR_TERMINAL` deve ganhar a marca "substituída por".

| Onde | Diz hoje | Passa a valer |
|---|---|---|
| Decisão 17, alternativa rejeitada 2 (`DESIGN_ORQUESTRADOR_TERMINAL.md:205`) | "Processo separado que mantém os terminais vivos com o app fechado: é o que o Orca faz com o daemon dele; complexidade que a Decisão 18 dispensa" | **Substituída pela D-001:** os terminais vivem num daemon. O catálogo e o `--resume` continuam, como reserva para quando o daemon morre |
| Decisão 17, escolha (`:199`) | "Nada é retomado sozinho" | Já estava desatualizada: o app retoma sozinho ao abrir (mapa-houdini §5 item 1). Com o daemon, a ordem passa a ser reanexar o que está vivo e só então retomar o que não está |
| Decisão 18, motivo (`:220`) | Fechar a janela esconder o app "é o que mantém os agentes trabalhando sem um processo separado" | **Substituída pela D-001:** quem mantém os agentes é o daemon. Fechar a janela continua escondendo o app. O que o "Sair" faz está na questão 3 |
| Decisão 18, consequência (`:225`) | "Em modo de desenvolvimento, parar o `npm run dev` encerra os terminais" | Deixa de ser verdade com o daemon; o design decide o que o modo de desenvolvimento faz (ver risco de isolamento em U1) |
| Decisão 15 (`:151`) | A tela mora no processo de fundo | A tela mora no daemon; o app guarda uma cópia enquanto está conectado (eixo 4) |
| Decisão 16 (`:172`) | O processo de fundo abre o pipe `orquestrador-app-<aleatório>` | O pipe e as fichas passam ao daemon (eixo 2). "A ficha vale enquanto o terminal vive" continua verdadeira |
| `README.md:10` | "O app não usa rede" | Exceção documentada (D-002): consulta e download de releases. Já existe outra exceção no código, a cota em `uso/servico.ts` (mapa-houdini §5 item 6) |
| `README.md:44` e `:46` | "Só 'Sair' encerra"; ao reiniciar o app as sessões voltam por `--resume`, paradas | Reescritos em cada unidade: reiniciar e atualizar mantêm os terminais; `--resume` só quando o daemon não está mais lá |

---

## Key Decisions Made

| # | Decision | Rationale | Alternative Rejected |
|---|----------|-----------|----------------------|
| 1 | Os terminais vivem num daemon separado e sobrevivem à atualização (D-001) | Pedido do Marcus: turno em andamento não pode morrer | Recriar depois por `--resume`, mais rápido |
| 2 | A versão nova vem de releases no GitHub (D-002) | Como o Orca | Build local depois do merge |
| 3 | O daemon roda de fora da pasta instalada (recomendação) | O instalador fecha tudo o que roda de dentro dela (`allowOnlyOneInstallerInstance.nsh:94`) e não consegue trocar arquivo em uso | Daemon rodando do `app.asar.unpacked` |
| 4 | O `--resume` de hoje fica como reserva, sem mudança (recomendação) | Cobre o que nenhum daemon cobre: desligar o Windows, logoff, falha | Gravar o estado do daemon em disco para ressuscitar terminais |

---

## Features Removed (YAGNI)

| Feature Suggested | Reason Removed | Can Add Later? |
|-------------------|----------------|----------------|
| Adaptadores para todos os protocolos anteriores e várias gerações de daemon ao mesmo tempo (o modelo completo do Orca) | Um daemon vivo por vez e o núcleo congelado resolvem com muito menos código; só vale a pena se o protocolo passar a mudar com frequência (questão 6) | Yes |
| Terminais sobreviverem a desligar o Windows, logoff ou falha do daemon | Nenhum daemon sobrevive a isso; o `--resume` já cobre | No (limite do sistema) |
| Daemon como serviço do Windows, iniciando com o sistema | Ninguém pediu; `DEFINE_ORQUESTRADOR_TERMINAL` já deixa "iniciar junto com o Windows" fora (mapa-houdini §4) | Yes |
| Download diferencial, canal de pré-release, atraso de atualização, escolher build, voltar à versão anterior | O Orca tem (mapa-orca §2); para um usuário e uma máquina, baixar o instalador inteiro e reinstalar a anterior à mão resolve | Yes |
| Baixar e instalar sozinho, sem clique | O pedido é um botão; instalar sozinho reinicia o app sem aviso | Yes (questão 4, opção c) |
| Assinatura de código do instalador | Exige certificado pago; a conferência de assinatura do updater fica desligada e isso fica registrado | Yes |
| Build e release automáticos no GitHub Actions | Publicar é ação externa que sobe ao Marcus; um comando local resolve (questão 2) | Yes |
| Proteção contra daemon que cai em sequência, modo degradado automático | A preferência "terminais dentro do app" é a saída manual na transição | Yes |
| Mac e Linux | O app é só Windows (`README.md:10`) | Yes |
| Trocar o daemon a quente, com terminais vivos | Nem o Orca faz (mapa-orca §4.5) | No |
| Atualizar a skill `orq` instalada junto com o app | Já existe "Instalar a skill" (`README.md:32`); a faixa do topo avisa quando está diferente | Yes |

---

## Questões em aberto para o Marcus

Cada questão se entende sozinha. A recomendação vem marcada, menos na 1, que o brief pediu para não decidir.

1. **Onde ficam as releases do Houdini no GitHub?** Hoje o repositório não tem remote: não existe repositório no GitHub para ele. Criar o repositório e enviar o código são ações suas (ou feitas com o seu ok explícito). As opções e o custo de cada uma:
   - (a) **Repositório privado com o código e as releases, e um token de leitura na sua máquina.** Nada fica público. Custo: criar um token só de leitura desse repositório, guardá-lo no app (não em variável de ambiente, senão todo agente aberto pelo app o herda) e renová-lo quando vencer. A documentação do electron-updater trata esse modo como caso especial; ele usa a API do GitHub (até 3 chamadas por consulta).
   - (b) **Código num repositório privado e as releases num segundo repositório, público, só com os instaladores.** Sem token, e é o modo mais parecido com o do Orca (feed público). Custo: um repositório a mais; o instalador fica baixável por quem tiver o endereço, e dentro dele vão o código do app compilado e a skill `orq`.
   - (c) **Um repositório público com tudo.** Sem token e um repositório só. Custo: o código, os documentos SDD e o histórico ficam públicos; antes disso é preciso revisar o histórico atrás de dado que não deve sair.
   - Sem recomendação fechada: se o instalador público não incomoda, (b) é a mais simples; se incomoda, (a).

2. **Quem publica uma release, e como a versão sobe?** A versão do app está fixa em `0.1.0` (`app/package.json:4`) e precisa mudar a cada release, senão o app não distingue a nova da instalada.
   - (a) Um comando único, rodado por você, que sobe o número da versão, gera o instalador e publica a release. O orquestrador pode deixar tudo pronto até antes de publicar. **(recomendado)**
   - (b) O orquestrador prepara e sobe uma decisão "publicar a versão X?"; com o seu ok, ele mesmo roda o comando de publicar.
   - (c) Publicação automática no GitHub quando uma tag é criada.

3. **Com o daemon, o que o "Sair" da bandeja faz?** Hoje "Sair" encerra todos os terminais e pede confirmação se há agente trabalhando (`app/src/main/bandeja.ts:22-41`).
   - (a) "Sair" continua encerrando tudo, como hoje, e a bandeja ganha "Reiniciar o Houdini", que fecha e reabre o app mantendo os terminais. Atualizar usa esse mesmo caminho. **(recomendado: com o app fechado ninguém vê os agentes, ninguém responde pedido nem decisão, e eles seguem gastando cota)**
   - (b) "Sair" fecha só o app e os terminais continuam trabalhando, como no Orca; a bandeja ganha "Sair e encerrar os agentes".
   - (c) Como (a), sem o item "Reiniciar": só a atualização mantém os terminais.

4. **Quando o app procura versão nova?**
   - (a) Ao abrir e de tempos em tempos (por exemplo, a cada 6 horas), só consultando; baixa quando você clica. **(recomendado: é o que o Orca faz)**
   - (b) Só quando você clica em "Procurar atualização". O app não toca na rede por conta própria.
   - (c) Consulta e baixa sozinho; você só clica para reiniciar.

5. **Onde aparecem a versão e o botão de atualizar?**
   - (a) Na faixa de baixo do app, junto da cota (`FaixaDeStatus`, `app/src/renderer/src/App.tsx:14`, `:183`): a versão atual e, quando houver, "versão X disponível" com o botão. **(recomendado)**
   - (b) Como (a), e também um item na bandeja.
   - (c) Numa janela de "Sobre", aberta pela bandeja.

6. **Quando uma atualização mudar o serviço de terminais de um jeito incompatível (deve ser raro), o que acontece com os terminais abertos?**
   - (a) Eles continuam vivos e visíveis. O app avisa que estão no serviço antigo e você escolhe quando encerrá-los e retomá-los (a conversa volta por `--resume`, como hoje). Terminal novo só nasce no serviço novo depois disso. **(recomendado: muito menos código para manter)**
   - (b) Como o Orca: o app fala com o serviço antigo e com o novo ao mesmo tempo, e nada é encerrado. Custa um adaptador por versão antiga, mantido e testado a cada mudança.

---

## Quebra em unidades

> Unidade é fatia vertical que o Marcus testa com dado real, nunca camada; dependência é por contrato; a quebra diz o quê e o contrato, nunca o como. Há unidade com "Paralela com" preenchido e todas têm risco: um leitor que não escreveu a quebra confere as premissas antes da aprovação.

Quatro unidades. As duas primeiras entregam o daemon sem updater, em dois passos que o Marcus confere de jeitos diferentes: primeiro o terminal e a tela, depois a ligação do agente com o app. A terceira entrega a atualização por release sozinha, ainda reiniciando os terminais como hoje. A quarta junta as duas coisas e roda por último.

| # | Unidade | O que entrega e como o Marcus confere com dado real | Contrato | Depende de | Paralela com | Risco | Worker e modelo sugerido |
|---|---|---|---|---|---|---|---|
| U1 | Terminal e tela sobrevivem a um reinício do app | Os agentes passam a rodar num serviço de terminais separado, fora da pasta instalada. Reiniciar o app (pela ação da bandeja, conforme a questão 3) ou matar o `Houdini.exe` pelo Gerenciador de Tarefas não encerra nenhum terminal: ao reabrir, cada sessão volta com a mesma tela e a rolagem, inclusive o que o agente escreveu com o app fechado, e aceita digitação. Se o serviço não estiver mais lá (por exemplo, depois de desligar o Windows), as sessões voltam por `--resume`, como hoje, e nenhuma conversa abre duas vezes. Uma preferência devolve o comportamento antigo. O Marcus confere: abre uma conversa, manda o agente rodar algo de alguns minutos, anota o PID do `claude.exe`, reinicia o app no meio, e vê o mesmo PID, a tela inteira e o trabalho que seguiu; repete matando o `Houdini.exe`; repete rodando o instalador da mesma versão por cima | Entrega: o protocolo entre app e serviço (versão no nome do pipe e no aperto de mão, token em arquivo, núcleo congelado: identificar, listar, encerrar); as operações de terminal (abrir, escrever, redimensionar, encerrar, fluxo de saída, retrato com posição, saída do processo guardada enquanto o app está fora); a regra de conferência entre o que está vivo no serviço e o catálogo; a pasta, fora da instalação, de onde o serviço roda. Consome: nada | nada | U3 | processo real: o Houdini instalado é a ferramenta de trabalho do Marcus, e teste ou `npm run dev` usam a mesma pasta de dados (`index.ts:31-33`, `:161`); dado existente: catálogo com `viviaAoSair` (retomar por cima de processo vivo duplica a conversa); a instalação desta unidade encerra os terminais uma última vez | Claude, build; Opus 5.5 `xhigh` (unidade de risco) |
| U2 | A ligação do agente com o app sobrevive ao reinício | Depois de um reinício, os ganchos, a statusline e o `orq.mjs` dos agentes que sobreviveram continuam funcionando, sem reinstalar a skill. O que aconteceu com o app fora chega quando ele volta: estado certo de cada sessão, fim de turno, worker que parou (com o aviso ao orquestrador) e processo que encerrou. Um comando do orquestrador feito durante o reinício espera e é atendido. O Marcus confere numa task real: orquestrador com um worker trabalhando e parado em `worker esperar`; reinicia o app; o turno do orquestrador segue sem erro; o worker termina com o app fechado; ao reabrir, o estado está certo, o aviso de worker parado sai e `worker listar` responde | Consome de U1: o protocolo, a lista do que está vivo e a pasta do serviço. Entrega: o pipe do canal e as fichas no serviço; o envelope das mensagens do canal (terminal, ficha, tipo), que passa a fazer parte do protocolo; a regra do que é guardado e do que espera com o app fora; os scripts de gancho e statusline fora da pasta instalada | U1 | U3 | processo real, como U1; comando em andamento quando o app sai (não repetir `worker abrir`); aviso digitado pela metade | Claude, build; Opus 5.5 `xhigh` (unidade de risco) |
| U3 | O app sabe a própria versão, acha a nova e se atualiza com um clique | O app mostra a versão em que está; consulta as releases (quando, conforme a questão 4); mostra "versão X disponível"; baixa e, no clique, fecha, instala e reabre na versão nova, sem assistente de instalação. Nesta unidade os terminais ainda voltam por `--resume`, como hoje. O número da versão passa a subir a cada release, e existe um jeito único de gerar e publicar uma (questão 2). O README registra a exceção de rede. O Marcus confere: com a versão N instalada, publica a N+1 (ação dele), vê o aviso no app, clica, e o app reabre mostrando N+1 | Entrega: o estado da atualização que a tela lê (sem novidade, disponível, baixando, pronta, erro com o motivo); a ação "reiniciar para atualizar"; o endereço do feed como configuração; a regra de versão e o procedimento de release. Consome: nada | nada; para o Marcus conferir, o repositório no GitHub e duas releases (questão 1) | U1, U2 | ação externa: criar o repositório, enviar o código e publicar são do Marcus; rede (primeira consulta do app à internet para isso); instalador sem assinatura | Claude, build; Opus 5.5 `high` |
| U4 | Atualizar não fecha os terminais | O clique de atualizar mantém os terminais: o app grava o que está pendente, sai sem encerrar ninguém, o instalador troca os arquivos e o app novo reanexa. Quando algo vai fechar mesmo assim (terminal no modo antigo dentro do app, serviço de versão incompatível), o app avisa antes e diz o quê. Depois de uma atualização que traz um serviço de terminais mais novo, o app mostra que os terminais abertos seguem no anterior e o que fazer (questão 6). O Marcus confere: orquestrador e worker no meio de um turno; clica em atualizar; o app fecha e reabre na versão nova; os PIDs dos agentes são os mesmos, as telas estão inteiras e o turno seguiu. Repete com uma release que muda o serviço de terminais e vê o aviso | Consome de U1 e U2: o reinício que mantém os terminais, a lista do que está vivo e a versão do serviço. Consome de U3: a ação "reiniciar para atualizar" e o estado da atualização. Entrega: a regra do que o botão avisa antes de seguir; README com a seção de atualização e as decisões 15 a 18 marcadas como substituídas | U1, U2, U3 | nenhuma | instalador real sobre o serviço vivo; ação externa: mais duas releases de teste | Claude, build; Opus 5.5 `xhigh` (unidade de risco) |

**Formato de cada unidade:** U1 e U2 num define e num design só (o protocolo do serviço é um), com o build em duas ondas, uma por unidade, cada uma conferida pelo Marcus antes da seguinte; U3 define + design + build próprios; U4 `/slice` depois das três integradas.

**Por que U1 e U2 separadas.** Depois de U1, um reinício já mantém o processo e a tela, mas os agentes que sobreviveram ficam sem canal: gancho, statusline e `orq.mjs` param de responder para eles. Por isso, até U2 entrar, o reinício que mantém terminais serve para conferir, não para o trabalho do dia; isso vai escrito no README de U1. Juntar as duas daria uma unidade grande demais para um build só, e a primeira metade é a que derruba o maior risco técnico (processo solto, cópia fora da instalação, ConPTY no serviço).

**Ordem:** U1, depois U2; U3 pode correr junto com elas; U4 por último, sozinha.

**Premissas a conferir:**

| Premissa | Onde conferir | Conferida em | Resultado |
|---|---|---|---|
| Uma cópia do `Houdini.exe` fora da pasta instalada sobe como Node com `ELECTRON_RUN_AS_NODE=1` tendo só o executável, `icudtl.dat`, `snapshot_blob.bin` e `v8_context_snapshot.bin` ao lado (a lista do Orca é do Electron 43; o Houdini usa o 45.4.1), e o build empacotado não desliga esse modo | mapa-orca §4.2; `app/electron-builder.yml` (sem `electronFuses`); teste com uma cópia do `Houdini.exe` instalado numa pasta temporária, rodando um script de uma linha | 25/11/2026, comando rodado em `%TEMP%\premissas-houdini`: copiei o `Houdini.exe` instalado (249.978.368 bytes, 0.1.0) com `icudtl.dat`, `snapshot_blob.bin` e `v8_context_snapshot.bin` e rodei com `ELECTRON_RUN_AS_NODE=1` um script que grava `process.versions`: Node 24.22.3, Electron 45.4.1, N-API 10, `execPath` na pasta temporária. Só o `.exe`, sem os três arquivos: não sobe (código de saída 0x80000003). Cópia renomeada para `terminais.exe`: sobe igual. Fuses lidos no binário instalado (sentinela `dL7pKGdn…`): RunAsNode ligado; `app/electron-builder.yml` não tem `electronFuses` | **Verdadeira.** Detalhes que mudam algo: (1) os três arquivos são necessários, sem eles o processo cai; (2) a cópia pode e deve ter outro nome (ver premissa 4); (3) o runtime do daemon é o Node 24.22.3 do Electron, não o 24.15.0 do sistema; (4) `Houdini.exe` é aplicativo gráfico e não escreve no console de quem o chama: o daemon tem de gravar em arquivo ou pipe, nunca esperar stdout |
| O `node-pty` empacotado (prebuild N-API `win32-x64`) carrega e abre um ConPTY a partir desse processo, e também a partir do Node 24 do sistema | `app/electron-builder.yml:13-21`; `app/node_modules/node-pty/prebuilds/win32-x64`; `node-pty/lib/utils.js:18-19`; teste abrindo um `cmd.exe` | 25/11/2026, comando rodado: copiei a árvore `resources\app.asar.unpacked\node_modules\node-pty` instalada (prebuilds `win32-x64` e `build\Release\conpty`) para a pasta temporária e rodei `pty.spawn('cmd.exe', ['/c','echo PTY_OK_%OS% & ver'])` com (a) a cópia do Houdini como Node/Electron 45.4.1 e (b) o `node.exe` 24.15.0 do sistema: os dois carregam o `conpty.node`, abrem o ConPTY e devolvem `PTY_OK_Windows_NT` e a versão do Windows, `exit 0`. `node-pty/lib/utils.js:18-19` procura `build/Release`, `build/Debug` e `prebuilds/win32-x64`; `windowsPtyAgent.js:31` deixa `useConptyDll` desligado (no Houdini vivo os PTYs ficam em `conhost.exe` do System32) | **Verdadeira** nos dois runtimes. Detalhe: a cópia do `node-pty` precisa levar `lib/` e `prebuilds/win32-x64` (`conpty.node` e `conpty_console_list.node`); `OpenConsole.exe` e `conpty.dll` não são usados no padrão atual |
| Um processo filho `detached`, sem stdio herdado e solto com `unref`, e os agentes abertos por ele, continuam vivos quando o processo principal do Electron sai, quando é morto pelo Gerenciador de Tarefas e quando o Windows fecha a janela do app | mapa-orca §4.1 e §4.5 (o daemon do Orca sobreviveu); teste com um app de rascunho, sem tocar no Houdini instalado | 25/11/2026, teste prático com app de rascunho em `%TEMP%\premissas-houdini` (runtime do Houdini sem o `app.asar`, `main.js` próprio, `userData` em temp): o principal sobe o daemon com `child_process.spawn({detached:true, stdio:'ignore', windowsHide:true})` e `unref`; o daemon (cópia renomeada como Node) abre via `node-pty` um `cmd.exe /c ping -n 90` e grava batimentos. 15 s depois: (A) `app.quit()` do próprio app, (B) `taskkill /F /PID` no principal (igual a Finalizar tarefa na aba Detalhes), (C) `CloseMainWindow()` (WM_CLOSE) deixaram o daemon e o `cmd.exe` do PTY vivos, com o PTY ainda produzindo saída (B: batimentos 5 para 17, 933 bytes lidos); (D) `taskkill /F /T /PID` (Finalizar árvore) derrubou daemon e PTY junto. Processos de teste mortos por PID e pasta apagada no fim | **Parcial.** Verdadeira para sair do app, matar só o processo e fechar a janela. **Falsa para matar a árvore:** o filho solto continua com o PID do pai registrado, então `taskkill /T` (e, pelo mesmo mecanismo, Finalizar árvore de processos) leva o daemon junto. Muda a U1: a conferência do Marcus 'matar o `Houdini.exe` pelo Gerenciador de Tarefas' tem de dizer Detalhes e Finalizar tarefa, nunca Finalizar árvore; o que o Gerenciador faz na aba Processos (grupo do app) não testei. Não testado: logoff e desligar o Windows (mata tudo, já é o limite aceito do brainstorm) |
| O instalador NSIS do electron-builder 26.18.0, rodando por cima de um app aberto, fecha só os processos cujo caminho começa pela pasta instalada e não derruba os filhos deles que rodam de fora; e não falha por arquivo em uso quando nada de fora carrega arquivo de dentro | `app/node_modules/app-builder-lib/templates/nsis/include/allowOnlyOneInstallerInstance.nsh:45-103`; teste com instalador de rascunho | 25/11/2026, lido em `app/node_modules/app-builder-lib/templates/nsis/include/allowOnlyOneInstallerInstance.nsh:45-103` (electron-builder 26.18.0) e rodado só o que lê: o teste de PowerShell do NSIS (`Get-Command Get-CimInstance` e `Get-ExecutionPolicy`) dá exit 0 e 0 aqui, então vale o caminho `:66` e `:94`: `Get-CimInstance Win32_Process` filtrando `Path.StartsWith($INSTDIR)` e `Stop-Process -Id`, sem árvore. Mesmo filtro, só listando: 4 processos, todos `Houdini.exe`; os `claude.exe` (`~\.local\bin`) e os `conhost.exe` (System32) estão fora. Módulos de dentro da pasta carregados por quem não é `Houdini.exe`: 0. O instalador real não foi rodado | **Parcial (verdadeira pela leitura, não testado em execução).** Três ressalvas que mudam a U1: (1) o filtro é `StartsWith` sem barra final, então uma pasta irmã cujo caminho comece por `...\Programs\Houdini` também seria alvo: a pasta do daemon fica fora disso (`%LOCALAPPDATA%\Houdini\...` serve); (2) sem PowerShell (política Restricted ou sem `Get-CimInstance`) o NSIS cai em `taskkill /F /IM Houdini.exe` por NOME (`:99`), que mata qualquer `Houdini.exe` do usuário: a cópia do daemon tem de ter outro nome (testei que `terminais.exe` roda); (3) quando algo fora da pasta segura arquivo de dentro, o desinstalador antigo tenta 5 vezes e abre caixa Repetir/Cancelar (`installUtil.nsh:215-239`): os scripts de gancho que o agente roda de dentro da pasta (`app.asar.unpacked\scripts`) são esse caso, por instantes |
| `gancho.cjs`, `statusline.cjs` e `canal.mjs` só precisam das três variáveis `ORQ_APP_*`, abrem uma conexão por mensagem e não dependem de quem está do outro lado do pipe; o gancho não espera decisão do app para liberar o agente | `app/scripts/gancho.cjs:9-27`; `app/scripts/statusline.cjs:11-35`; `plugin/skill/orq/scripts/canal.mjs:7-15`; `app/src/main/canal/servidor.ts:1`, `:38-47` | 25/11/2026, lido: `app/scripts/gancho.cjs:9-27`, `app/scripts/statusline.cjs:11-35`, `plugin/skill/orq/scripts/canal.mjs:7-34`, `plugin/skill/orq/scripts/orq.mjs:123`, `app/src/main/canal/servidor.ts:1`, `:38-47`, `:68-74`. Não rodei os scripts | **Parcial.** Gancho: verdadeira (três variáveis `ORQ_APP_*`, uma conexão por mensagem, sai com 0 em até 300 ms, não lê a resposta e não espera decisão). Statusline: verdadeira, e lê também `CLAUDE_CONFIG_DIR` (opcional, do ambiente do agente). **`canal.mjs` não é indiferente a quem está do outro lado:** manda `{tipo:'worker', comando…}` e espera uma resposta JSON `ok/resultado/motivo` até o fim da conexão; o `esperar` segura a conexão por `limite + 30 s` (570 s no padrão, `orq.mjs:123`) e os outros comandos por 60 s. Muda a U2: o daemon que for dono do pipe tem de repassar pedido e resposta mantendo a conexão aberta durante o reinício do app, e fechar a conexão do agente quando o app que respondia sumir (hoje o `AbortSignal` do servidor cancela o que o app fazia, `servidor.ts:68-74`) |
| O Claude Code lê o arquivo do `--settings` (ganchos e statusline) só ao abrir a sessão, ou relê quando ele muda; e o que acontece com um gancho cujo script não existe no instante da chamada | `%APPDATA%\orquestrador-app\ganchos.json`; `app/src/main/terminais/ganchos.ts:21-35`; `index.ts:28`, `:162-164`; documentação atual do Claude Code (Context7 `/websites/code_claude`) | 25/11/2026, teste prático com o `claude` 2.1.332 instalado, em `%TEMP%\premissas-houdini\cc`, sem as variáveis `ORQ_APP_*`: `claude -p` com `--settings <arquivo>` que liga um gancho PreToolUse (grava a versão do arquivo) e três chamadas de Bash em sequência. Troquei o arquivo de versão A para B durante o primeiro `sleep`: o segundo disparo, 17 s depois da troca, ainda gravou A. Renomeei o `hook.js` durante o segundo `sleep`: a terceira chamada de Bash rodou e respondeu normalmente, sem nenhum registro do gancho. Documentação (Context7 `/websites/code_claude`): edições em `settings.json` valem na sessão em andamento, mas o `--settings` é descrito só como 'vale uma sessão'; script ausente aparece como `Failed with non-blocking status code … No such file or directory`, e só saída 2 bloqueia | **Verdadeira para o que testei.** O arquivo do `--settings` é lido ao abrir a sessão e não é relido (testado em `-p`; sessão interativa não testei, exigiria digitar num terminal; statusline também não, `-p` não a executa). Gancho cujo script não existe: erro não bloqueante, o agente segue e o app só deixa de receber os eventos. Muda a U2: o caminho de `gancho.cjs` e `statusline.cjs` fica cravado em cada agente vivo desde a abertura; cada geração do daemon precisa de uma pasta própria de scripts que nunca é apagada nem sobrescrita enquanto houver agente daquela geração |
| O retrato serializado de um espelho, escrito num segundo `@xterm/headless`, dá as mesmas `linhas()` e `linhasSemApagado()` do original, que é o que o estado pela tela e os avisos digitados leem | `app/src/main/terminais/espelho.ts:47-84`; `sessoesDoApp.ts:515`, `:767`, `:822`; teste com a tela de uma sessão real do Claude Code | 25/11/2026, teste prático: criei o espelho igual ao de `app/src/main/terminais/espelho.ts:30-85` (`@xterm/headless` 6.0.0, `SerializeAddon` 0.14.0, rolagem 5.000), alimentei com o fluxo, serializei, escrevi o retrato num segundo espelho do mesmo tamanho e comparei `linhas()`, `linhasSemApagado()` e o retrato do segundo. Casos: 6.500 linhas com cor e texto apagado (SGR 2) em 120x30; caracteres largos e posicionamento de cursor; tela alternativa; e a tela real do Claude Code 2.1.332 aberto sem digitar nada (120x35, com a sugestão apagada `Try "how do I log an error?"`). Consumidores: `sessoesDoApp.ts:515`, `:767-771`, `:822-833` | **Verdadeira, com uma condição.** Nos quatro casos, no mesmo tamanho, `linhas()`, `linhasSemApagado()` e o retrato regravado saem idênticos aos do original (inclusive o texto apagado da tela real). **Em tamanho diferente deixa de valer:** o retrato de 120x30 reproduzido em 100x24 reflui e muda as linhas (primeira linha visível passou de 3914 para 3920 no teste). Muda a U1: o retrato tem de vir com cols e rows, e o espelho do app nasce com esse tamanho e só redimensiona depois de carregar. Só medi tela parada (idle) e sintética; o Claude Code trabalhando, com spinner, não |
| Tudo o que o app precisa para reassumir uma sessão viva está em disco: estado, `claudeSessionId`, papel, task, conversa, modelo, effort e gasto no catálogo; subagentes pela transcrição. O que é só de memória (marca de que os ganchos chegaram, esperas, última saída, terminal anexado) pode ser refeito | `app/src/main/terminais/catalogo.ts`; `sessoesDoApp.ts:236-255`, `:628-630`, `:1082`; mapa-houdini §2 | 25/11/2026, lido: `app/src/main/terminais/catalogo.ts:13-70` (campos), `:88-104` (gravação com atraso de 500 ms), `sessoesDoApp.ts:236-255` (memória), `:305-310`, `:331-340`, `:405-420`, `:467-477` (subagentes), `:630` e `:1450-1454`, e `README.md:30` | **Parcial.** Estado, `claudeSessionId`, papel, task, conversa, modelo, effort e gasto estão no catálogo (o `estado` com até 500 ms de atraso, e `estadoAoSair` só quando o 'Sair' roda). O que é só de memória pode ser refeito, com um efeito: `ganchos` volta a falso e o terminal reanexado é tratado como sem gancho até o primeiro evento (`ABERTURA_SEM_GANCHOS_MS` de 8 s, `:107`, `:764`). **Falsa para subagentes de sessão viva:** `subagentesDe` devolve lista vazia quando a sessão está viva e sem memória (`:470`); a transcrição só é lida na retomada (`SessionStart` com `source=resume`, `:414`) ou para sessão encerrada (`:473-476`), e `lerDaTranscricao` marca o que não terminou como interrompido (`:407-409`). O que o `README.md:30` diz vale só para sessão encerrada. Muda a U1/U2: reanexar um agente com subagente trabalhando perde esse subagente na tela do Fluxo; a quebra precisa de uma regra (ler a transcrição sem marcar interrompido, ou o daemon guardar e reenviar os ganchos) |
| Os únicos pontos em que o app encerra os terminais ao sair são o `before-quit`, o `session-end` e o "Sair" da bandeja | `app/src/main/index.ts:253`, `:259`, `:268-271`; `app/src/main/bandeja.ts:22-41`; `sessoesDoApp.ts:1450-1454` | 25/11/2026, lido e buscado em `app/src/main` (`encerrarTodos`, `app.quit`, `app.exit`, `process.exit`, `before-quit`, `will-quit`, `session-end`, `window-all-closed`, `.kill()`, SIGINT/SIGTERM): `index.ts:253` (Sair da bandeja), `:259` (`session-end`), `:268-271` (`before-quit`), `bandeja.ts:22-41` (`deps.encerrar()` e `app.quit()`), `sessoesDoApp.ts:1450-1454` e `gerente.ts:156-158`. Os demais `gerente.encerrar(id)` (`sessoesDoApp.ts:744`, `:1012`, `:1433`) são de um terminal só | **Verdadeira.** `gerente.encerrarTodos()` só é chamado por `encerrarTodos()` da sessão, e este só pelos três pontos. `window-all-closed` (`index.ts:279`) e o `app.quit()` do instalador/updater caem no `before-quit`. Fora do código, qualquer fim do processo principal (crash, kill, instalador) mata os PTYs hoje porque o dono do ConPTY some; com o daemon isso deixa de valer (premissa 3). Muda a U1: os três pontos precisam parar de matar os terminais mas manter a marca `viviaAoSair` e `saindo` (que cala os avisos de worker parado, `sessoesDoApp.ts:233`, `:318`) |
| Não existe hoje um jeito de rodar o app, o `npm run dev` ou o `npm run aceite` com outra pasta de dados; sem isso, um teste do serviço de terminais enxerga e pode derrubar as sessões reais do Marcus | `app/src/main/index.ts:31-36`, `:161`, `:196-206`; `app/scripts/aceite.mjs` | 25/11/2026, lido e testado: `app/src/main/index.ts:161`, `:196-206` (tudo sai de `app.getPath('userData')`), `:35-36` (lock de instância única); `app/scripts/aceite.mjs`; `app/test/aceite/terminal.test.ts:27` e `sair-do-orca.test.ts:24`; `electron-vite/dist/cli.js:58-59`. Teste no rascunho: `--user-data-dir=<pasta>` muda `app.getPath('userData')`; duas instâncias com pastas diferentes pegaram o lock as duas; repetindo a mesma pasta o lock foi negado | **Falsa nos dois pontos.** (1) Existe jeito sem mexer no código: o switch do Electron `--user-data-dir=<pasta>` (testado). No dev: `electron-vite dev -- --user-data-dir=<pasta>`, porque o electron-vite 6.0.0 repassa o que vem depois de `--` (não rodei o dev). (2) **`npm run aceite` não usa a pasta real:** os dois testes de aceite fazem `mkdtempSync(tmpdir())` e criam catálogo e canal próprios; só o `npm run dev` compartilha `%APPDATA%\orquestrador-app` com o instalado. Muda a U1: o risco de isolamento real é o `npm run dev` e o endereço do daemon: nome do pipe, token e pasta da cópia têm de depender da pasta de dados (o Orca usa hash do `userData`), senão um app de teste adota o daemon do Marcus; o teste da U1 roda o Houdini com `--user-data-dir` próprio. Os testes de aceite abrem sessões reais do Claude Code (gastam cota) |
| Com `nsis.oneClick: false` e `allowToChangeInstallationDirectory: true`, o electron-updater instala em silêncio por cima, na mesma pasta, sem assistente, e reabre o app; e aceita um instalador sem assinatura quando a conferência de assinatura está desligada | `app/electron-builder.yml:30-38`; documentação atual do electron-builder (Context7 `/websites/electron_build`: `quitAndInstall`, `verifyUpdateCodeSignature`); teste com app de rascunho e feed local | 25/11/2026, lido: `electron-updater` 6.8.12 baixado com `npm pack` numa pasta temporária (não está em `app/node_modules`): `out/BaseUpdater.js:13-21`, `:68-93`, `out/NsisUpdater.js:84-134`, `out/AppUpdater.js:115,120`; templates NSIS: `assistedInstaller.nsh:14,25,51-61`, `installSection.nsh:95-109`, `common.nsh:123-131`, `multiUser.nsh:26-28`; `app-builder-lib/out/publish/PublishManager.js:202-207` e `codeSign/windowsSignToolManager.js:19-30`. Chave `HKCU\Software\<guid>\InstallLocation` existe e aponta para `...\Programs\Houdini`. Documentação: Context7 `/websites/electron_build` (`NsisUpdater.quitAndInstall`, `verifyUpdateCodeSignature`, 'Update security'). Não testado em execução: o instalador não pode rodar, nem de rascunho | **Parcial (pela leitura; não testado em execução).** Verdadeiro só com `quitAndInstall(true, true)`: o padrão `(false, false)` roda o assistente (sem `/S`, `NsisUpdater.js:107-110`) e, no instalador assistido, o app só reabre sozinho com `--force-run` junto de `/S` (`installSection.nsh:104-109`). Mesma pasta: sem `/D=`, o NSIS lê `InstallLocation` do HKCU (`multiUser.nsh:26-28`) e as páginas de pasta e licença são puladas com `--updated`. Reabre pelo atalho, como filho do shell (`common.nsh:123-131`). Sem assinatura: aceita porque o updater só confere se o `app-update.yml` tem `publisherName` (`NsisUpdater.js:88-90`), e o electron-builder só o grava com certificado (`PublishManager.js:202-207`); a documentação avisa que esse 'abre mão' vira 'recusa' na v28, então vale gravar `win.verifyUpdateCodeSignature: false`. **Três coisas que a quebra não tinha:** (a) `autoInstallOnAppQuit` é verdadeiro por padrão (`AppUpdater.js:115`): depois de baixar, o 'Sair' comum instalaria sozinho; (b) o instalador é disparado antes do app sair (`BaseUpdater.js:13-21`) e o NSIS fecha por caminho em cerca de 1,3 s (`allowOnlyOneInstallerInstance.nsh:108-118`), então marcar `viviaAoSair`, gravar o catálogo e avisar o daemon têm de acontecer antes de chamar `quitAndInstall`, como o Orca faz; (c) o build precisa de `publish` no `electron-builder.yml` para gerar `app-update.yml` e `latest.yml` (hoje não há) |
| A versão do electron-updater compatível com o electron-builder 26.18.0 e a forma do `quitAndInstall` nela (a documentação diz que a v27 trocou os argumentos por um objeto) | `app/package.json:39-40`; Context7 `/websites/electron_build`, "v27 breaking changes" | 25/11/2026, comando rodado: `npm view electron-updater dist-tags` e `time`; `npm pack electron-updater@6.8.12`; `out/AppUpdater.d.ts:200`, `out/BaseUpdater.d.ts:9`; Context7 `/websites/electron_build`: 'quitAndInstall takes an options object' e 'v27 breaking changes' (electron.build/docs/migration/v27-breaking-changes) | **Verdadeira.** `electron-builder` 26.18.0 saiu em 20/10/2026 21:24 UTC e o `electron-updater` 6.8.11 (dist-tag `latest`) um minuto depois; a dist-tag `v26` é a 6.8.12 (a que o Orca usa, `^6.8.12`). Nelas `quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean)` é posicional. O objeto `{ isSilent, isForceRunAfter, waitUntilNextLaunch }` é da linha 27 (`electron-builder` 27.0.0-alpha.15, `electron-updater` 7.0.0-alpha.14, dist-tag `next`) e a doc diz que lá os booleanos posicionais são ignorados em silêncio. Usar `^6.8.12` e a forma posicional |
| U3 não toca as mesmas linhas que U1 e U2. Arquivos em comum prováveis: `app/src/main/index.ts`, `app/electron-builder.yml`, `app/package.json`, `app/src/main/ipc.ts`, `app/src/preload/index.ts`, `app/src/shared/protocolo.ts` | os seis arquivos; se as mudanças se cruzarem, U3 deixa de ser paralela e entra depois de U2 | 25/11/2026, lido: `app/src/main/index.ts` (linhas por unidade abaixo), `app/electron.vite.config.mts`, `app/electron-builder.yml`, `app/package.json`, `app/src/main/ipc.ts:207-244`, `app/src/preload/index.ts:36-60`, `app/src/main/bandeja.ts:44-49`, `app/src/main/preferencias.ts:21,38`. Não houve como medir o cruzamento de fato (sem o código das unidades): é análise do que cada uma precisa tocar | **Parcial.** Em `ipc.ts`, `preload/index.ts`, `protocolo.ts`, `electron-builder.yml` e `package.json` as mudanças caem em linhas diferentes (U1 e U2 pouco ou nada em ipc/preload/protocolo, só o tipo da preferência `DoTerminal`; U3 acrescenta `atualizacao.*`, `publish:`, `version` e `electron-updater`) e juntam sem conflito de linha. **Cruzam de verdade em `index.ts`:** U1/U2 mexem em `:5`, `:24-28`, `:161-167`, `:253`, `:259`, `:268-272` e U3 precisa do mesmo `before-quit` (`:268`) e do bloco do `whenReady`; e **cruzam por comportamento**: o clique de U3 chama `app.quit()`, que cai no `before-quit` que a U1 muda para não matar os terminais, então a conferência da U3 'os terminais voltam por `--resume`' deixa de valer depois da U1. A lista da premissa também deixa de fora `electron.vite.config.mts` (a U1 precisa de uma entrada nova para o daemon) e `bandeja.ts` (a U1 acrescenta 'Reiniciar o Houdini', a questão 5b da U3 um item de atualização) e `README.md`. Muda a quebra: U3 continua paralela, mas o contrato dela diz que o clique não pode supor o que acontece com os terminais, e o `before-quit` passa por uma função só que a U1 dona de `index.ts` define |
| O instalador do Houdini não leva nenhum segredo (token, chave, dado de cliente) que impeça publicá-lo num repositório público, e o histórico do git não tem dado que impeça abrir o código (pesa na questão 1) | `app/electron-builder.yml:7-26` (o que entra no pacote); `plugin/skill/orq`; histórico do git | 25/11/2026, comando rodado: extraí o `app.asar` instalado em temp (7.240 arquivos, 59,6 MB) e busquei padrões de segredo e de caminho pessoal em `out/`, `scripts/` e `package.json`, e em `resources/plugin/skill/orq`; no git (`git log --all -p`, 173 commits, 7,4 MB de patch, sem remote) busquei padrões de chave (Anthropic, GitHub, AWS, Supabase, JWT, chave privada), e-mails, CPF e CNPJ, nomes de arquivo sensíveis e arquivos de dados versionados. Não rodei scanner dedicado (gitleaks e similares não estão instalados) e não varri `node_modules` de terceiros | **Parcial.** Instalador: verdadeira, nenhum segredo, caminho pessoal nem o e-mail do Marcus nos arquivos do app e na skill (os acertos de 'senha' eram trechos de 'desenhar' e 'desenhado'). Histórico: nenhuma credencial real; o único padrão de chave é o token de teste falso `sk-ant-oat01-SEGREDO-DE-TESTE-…` em `app/src/main/uso/oauth.test.ts` (commit `3173d7f`). **Mas não está livre de dado pessoal e de outros projetos:** os 173 commits levam o nome e o e-mail do Gmail do Marcus como autor; há cerca de 17 linhas adicionadas com `C:\Users\<usuario>`; `Axion` aparece em 243 linhas adicionadas, `axion-hub` em 81 e `GuildDND` em 5; e 377 arquivos de `.claude/` (skills, KB e SDD, entre eles o skill `axion-app-layout`) estão versionados. Para a questão 1: a opção (b) não expõe nada disso (só o instalador sai); (c) expõe tudo isso e pede decisão do Marcus sobre o histórico antes de abrir |

As colunas "Conferida em" e "Resultado" ficam vazias: quem confere é um leitor que não escreveu esta quebra.

---

## Incremental Validations

| Section | Presented | User Feedback | Adjusted? |
|---------|-----------|---------------|-----------|
| Abordagem geral (daemon, releases no GitHub) | ✅ pelo orquestrador | Aprovada em D-001 e D-002 | No |
| Os cinco eixos e a quebra em unidades | A apresentar, depois do leitor de premissa | | |

Este brainstorm foi escrito por um worker, sem conversa direta com o Marcus: o que seria pergunta virou "Questões em aberto".

---

## Suggested Requirements for /define

### Problem Statement (Draft)
Atualizar o Houdini hoje encerra todos os agentes abertos, interrompe os turnos em andamento e apaga as telas, porque os terminais vivem dentro do processo que precisa ser trocado; e não existe versão nem botão de atualizar.

### Target Users (Draft)
| User | Pain Point |
|------|------------|
| Marcus | Para pegar uma correção do app precisa parar tudo o que os agentes estão fazendo, rodar o instalador à mão e esperar cada conversa voltar parada |
| Orquestrador e workers (agentes) | Perdem o turno, a ferramenta em execução e o canal com o app a cada reinício |

### Success Criteria (Draft)
- [ ] Reiniciar o app, ou matá-lo, não encerra nenhum agente: mesmo PID antes e depois, tela e rolagem inteiras.
- [ ] Depois do reinício, ganchos, statusline e `orq.mjs` dos agentes que sobreviveram funcionam sem reinstalar nada, e o que aconteceu com o app fora aparece certo.
- [ ] O app mostra a versão, avisa quando há uma nova e se atualiza com um clique.
- [ ] Atualizar com agentes no meio de um turno não interrompe nenhum deles.
- [ ] Quando o serviço de terminais não está mais vivo, as sessões voltam por `--resume`, como hoje, e nenhuma conversa abre duas vezes.
- [ ] Sessões e catálogo de antes da feature continuam abrindo.

### Constraints Identified
- Só Windows; instalação NSIS por usuário, sem assinatura de código.
- Nada que um agente vivo usa pode morar na pasta que o instalador troca.
- Publicar release, criar repositório e enviar código são ações do Marcus, nunca de worker.
- Teste do serviço de terminais não pode enxergar as sessões reais do Marcus.
- Sem dependência nova para os terminais além das que já existem (`node-pty`, `@xterm/headless`); o electron-updater entra só na atualização.

### Out of Scope (Confirmed)
- Ver "Features Removed (YAGNI)".

---

## Session Summary

| Metric | Value |
|--------|-------|
| Questions Asked | 2 respondidas antes (D-001, D-002); 6 em aberto |
| Approaches Explored | 5 eixos, 16 opções (contando as descartadas) |
| Features Removed (YAGNI) | 11 |
| Validations Completed | 1 (abordagem geral, D-001 e D-002) |
| Duration | Uma sessão de worker |

---

## Next Step

**Ready for:** leitor de premissa (confere a tabela "Premissas a conferir"), respostas do Marcus às 6 questões e aprovação da quebra. Depois, `/define .claude/sdd/features/BRAINSTORM_ATUALIZAR_SEM_FECHAR.md` para U1 e U2 juntas e, em paralelo, para U3; U4 por `/slice` no fim.
