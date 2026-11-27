# DEFINE: Serviço de terminais (U1 e U2 de "Atualizar sem fechar")

> Os agentes deixam de rodar dentro do Houdini e passam a rodar num **serviço de terminais** separado, fora da pasta instalada. Reiniciar o app, matá-lo ou rodar o instalador por cima não encerra nenhum agente: ao reabrir, cada sessão volta com o mesmo processo, a mesma tela e a rolagem (U1), e os ganchos, a statusline e o `orq.mjs` dos agentes que sobreviveram continuam funcionando, com o que aconteceu no intervalo chegando ao app (U2). Unidades U1 e U2 do [BRAINSTORM_ATUALIZAR_SEM_FECHAR](./BRAINSTORM_ATUALIZAR_SEM_FECHAR.md): um define e um design, build em duas ondas. U3 (atualizar por release) e U4 (o botão que mantém os terminais) ficam fora.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ATUALIZAR_SEM_FECHAR, unidades U1 e U2 (documentos `SERVICO_DE_TERMINAIS`) |
| **Data** | 25/11/2026 |
| **Versão** | 1.0 |
| **Autor** | Claude (worker da task `atualizar-o-houdini-sem-fechar-os-terminais`) |
| **Origem** | [BRAINSTORM_ATUALIZAR_SEM_FECHAR](./BRAINSTORM_ATUALIZAR_SEM_FECHAR.md): Selected Approach, "Decisões que esta feature substitui", "Quebra em unidades" e a tabela "Premissas a conferir" preenchida (commit `af94f76`). Decisões do Marcus: D-001 (daemon igual ao Orca) e D-003 (eixos 1A, 2A, 3A, 4A, 5B e a quebra como estão). Mapas `mapa-houdini.md` e `mapa-orca.md` na pasta da task |
| **Vem de** | [ORQUESTRADOR_TERMINAL](./DEFINE_ORQUESTRADOR_TERMINAL.md) (M4 segundo plano, M5 retomar, M10 a tela não se perde) e as Decisões 15 a 18 do [DESIGN_ORQUESTRADOR_TERMINAL](./DESIGN_ORQUESTRADOR_TERMINAL.md), que o design desta entrega substitui |
| **Status** | Pronto para o design (escrito junto: [DESIGN_SERVICO_DE_TERMINAIS](./DESIGN_SERVICO_DE_TERMINAIS.md)). Três decisões do Marcus seguem abertas e estão marcadas onde tocam: D-006, D-009 e D-010 |
| **Clarity Score** | 14/15 |

**Como as premissas são citadas.** "P1" a "P14" são as linhas da tabela "Premissas a conferir" do brainstorm, na ordem em que aparecem (P1 cópia do executável como Node; P2 `node-pty`; P3 processo solto; P4 instalador NSIS; P5 scripts do canal; P6 `--settings`; P7 retrato; P8 o que está em disco; P9 pontos de saída; P10 pasta de dados; P11 e P12 electron-updater; P13 cruzamento com a U3; P14 segredos).

---

## Problema

1. **Os agentes morrem com o app.** Os PTYs nascem e vivem no processo principal do Electron (`app/src/main/index.ts:5`, `:167`; `app/src/main/terminais/gerente.ts:97-99`, `:114`). Sair encerra todos (`index.ts:268-275` chama `encerrarTodos`, `app/src/main/terminais/sessoesDoApp.ts:1450-1456`, que chama `gerente.ts:156-158`). Qualquer outro fim do processo principal (instalador, Gerenciador de Tarefas, falha) leva os agentes junto, porque o dono do ConPTY some (P9).
2. **A tela só existe na memória do app.** O espelho de cada terminal é um `@xterm/headless` de 5.000 linhas guardado no gerente (`app/src/main/terminais/espelho.ts:6`, `:30-33`; `gerente.ts:99`, `:117-118`). Um terminal reaberto começa com a tela limpa (`gerente.ts:115-117`).
3. **A ligação do agente com o app morre com o app.** O pipe do canal tem nome aleatório a cada abertura (`app/src/main/canal/servidor.ts:27`) e as fichas ficam só em memória (`servidor.ts:30`, `:116-120`). O agente recebe o pipe e a ficha no ambiente, na hora do spawn (`sessoesDoApp.ts:605-615`), e o ambiente de um processo vivo não muda. Gancho, statusline e `orq.mjs` leem essas variáveis (`app/scripts/gancho.cjs:9`, `app/scripts/statusline.cjs:11`, `plugin/skill/orq/scripts/canal.mjs:10`): com o pipe antigo fora do ar, o gancho falha em silêncio (`gancho.cjs:27`) e o `orq.mjs` responde "sem conexão com o app" (`canal.mjs:22`).
4. **O que existe hoje é recriar depois.** A marca `viviaAoSair` é gravada quando o processo abre (`sessoesDoApp.ts:628-630`) e, ao abrir o app, as sessões marcadas voltam por `claude --resume`, uma por vez (`sessoesDoApp.ts:1310-1354`, chamado em `index.ts:262-264`). O turno em andamento, a ferramenta em execução, a tela e a rolagem se perdem; o worker que trabalhava volta parado, com aviso ao orquestrador (`app/src/main/canal/workers.ts:446-447`).
5. **Os scripts que o agente vivo usa moram na pasta que o instalador troca.** O `--settings` de cada agente aponta para `gancho.cjs` e `statusline.cjs` em `app.asar.unpacked\scripts` (`index.ts:28`, `:162-164`; `app/electron-builder.yml:20-22`). O arquivo do `--settings` é lido só quando a sessão abre (P6), então esse caminho fica cravado no agente.

Enquanto isso valer, atualizar o Houdini (o pedido original do Marcus) significa parar tudo o que os agentes estão fazendo.

## Usuários

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Trabalha o dia todo com orquestradores e workers abertos no Houdini instalado | Reiniciar ou atualizar o app interrompe todos os turnos, apaga as telas e devolve cada conversa parada |
| Orquestrador (skill `orq`) | Conduz a task e controla os workers pelo `orq.mjs` | Perde o turno, o `worker esperar` em andamento e o canal a cada reinício do app |
| Workers | Fazem o trabalho num terminal próprio | Ferramenta em execução (build, teste, subagente) morre no meio; voltam parados |
| Quem constrói e testa o app (worker de build, Marcus) | Roda `npm run dev`, os testes e o app empacotado de teste | Hoje dev e instalado usam a mesma pasta de dados (`index.ts:31-33`); com um serviço que mantém terminais vivos, um teste mal isolado enxergaria e poderia derrubar as sessões reais |

---

## Vocabulário

| Termo | Significado nesta entrega |
|---|---|
| **Serviço de terminais** (o "daemon" da D-001) | Processo separado, sem janela, dono dos PTYs e das telas (U1) e do pipe do canal e das fichas (U2). No código se chama "serviço": `Daemon` já é o nome do segundo plano do Claude Code em `app/src/main/terminais/segundoPlano.ts` |
| **Pasta de dados** | `app.getPath('userData')`: `%APPDATA%\orquestrador-app` no uso normal, ou a pasta passada em `--user-data-dir` |
| **Geração** | Um build do serviço e dos scripts que os agentes dele usam. Cada geração tem uma pasta própria, que não é apagada nem sobrescrita enquanto houver agente dela |
| **Reanexar** | O app volta a falar com um terminal que seguiu vivo no serviço: mesmo processo, sem `--resume` |
| **Retomar** | O caminho de hoje: processo novo com `claude --resume` (ou a sessão do CLI no Codex e no agy) |
| **Ligação** | O que liga o agente ao app: ganchos, statusline e `orq.mjs`, pelo pipe e pela ficha do terminal |

---

## Objetivos

### MUST

U1, onda 1: o terminal e a tela sobrevivem a um reinício do app.

| ID | Objetivo |
|---|---|
| M1 | **O fim do app não encerra agente.** Com o serviço ligado, sair do app sem pedir para encerrar, matá-lo pelo Gerenciador de Tarefas (aba Detalhes, "Finalizar tarefa"), fechar o `npm run dev`, uma falha do processo principal ou o instalador rodando por cima deixam todos os processos de agente vivos, com o mesmo PID, trabalhando |
| M2 | **Reanexar ao abrir.** Ao abrir, o app reencontra cada terminal vivo no serviço, liga-o à mesma sessão do catálogo e não abre processo novo: nenhum `--resume` para o que está vivo |
| M3 | **A tela volta inteira.** A sessão reanexada mostra a mesma tela e a mesma rolagem (até 5.000 linhas), inclusive o que o agente escreveu com o app fechado, e aceita digitação. As leituras de tela que o app já faz (estado pela tela, conferência antes de um aviso, texto do campo de entrada) continuam locais e dão o mesmo resultado que dariam no serviço |
| M4 | **Processo que encerrou com o app fora.** O serviço guarda o código e a hora da saída. Ao voltar, o app trata essa saída como trata hoje a de um processo que encerra com ele aberto: sessão encerrada no catálogo, com o código, e aviso ao orquestrador quando era um worker que não tinha parado |
| M5 | **Sem serviço, como hoje, e nunca duas vezes.** Se o serviço não está mais lá (Windows desligado, logoff, falha do serviço), as sessões marcadas `viviaAoSair` voltam por `--resume`, pelo caminho de hoje. O app só retoma quando o serviço **comprovadamente** não está vivo: com um serviço vivo com o qual não consegue falar, não retoma nada sozinho e diz por quê. Nenhuma conversa fica aberta em dois processos |
| M6 | **Nada que o agente vivo usa mora na pasta instalada.** O executável do serviço, o `node-pty`, o código do serviço, os scripts de gancho e de statusline e o arquivo do `--settings` ficam numa pasta da geração, fora de `...\Programs\Houdini*`; o executável copiado não se chama `Houdini.exe`; a pasta de uma geração nunca é apagada nem sobrescrita enquanto houver agente dela (P4, P6) |
| M7 | **Um serviço por pasta de dados.** O nome do pipe, o token e a pasta do serviço derivam da pasta de dados. Um app com outra pasta de dados (teste, `--user-data-dir`) nunca adota nem enxerga o serviço de outra (P10) |
| M8 | **Um serviço vivo por vez, com protocolo versionado.** O app sempre adota o serviço que estiver vivo na pasta de dados dele, mesmo de uma geração anterior, e só sobe um novo quando não há nenhum. A versão do protocolo vai no nome do pipe e no aperto de mão; a conexão exige um token gravado em arquivo; um núcleo (identificar-se, listar os terminais, encerrá-los) não muda nunca |
| M9 | **A saída do app passa por um caminho só, com dois modos.** "Sair mantendo os terminais" (reiniciar, atualizar, Windows desligando) e "sair encerrando os terminais". Nos dois, as sessões vivas ficam marcadas no catálogo antes de o app sair. Qual item da bandeja chama cada modo está **pendente da D-006** (ver "Decisões do Marcus ainda abertas") |
| M10 | **Uma preferência devolve o comportamento antigo.** Com `terminal.ondeRodam = "app"`, os terminais novos abrem dentro do app, como hoje, e morrem com ele. O padrão é `"servico"`. Terminais que já estão vivos no serviço continuam sendo reanexados, qualquer que seja a preferência |
| M11 | **Falha que aparece.** Se o serviço não sobe, o app diz o motivo e o Marcus escolhe entre tentar de novo e usar os terminais dentro do app nesta execução; nada cai para outro modo em silêncio. Na onda 1, a sessão reanexada cuja ligação morreu com o app anterior aparece marcada como tal, com o que fazer |
| M12 | **Subagentes das sessões reanexadas.** Os subagentes de uma sessão reanexada aparecem no Fluxo a partir da transcrição, e os que não terminaram aparecem como "trabalhando", não como "interrompido" (P8) |
| M13 | **Dados existentes.** O `sessoes.json` real abre sem migração. As sessões marcadas `viviaAoSair` antes desta entrega (o instalador que traz a U1 encerra os terminais uma última vez) voltam por `--resume`, como hoje |
| M14 | **Dá para testar sem tocar nas sessões reais.** Existe um jeito documentado de rodar o `npm run dev`, o app empacotado e os testes numa pasta de dados própria, com serviço próprio, e de listar e encerrar o serviço de uma pasta de dados pela linha de comando |

U2, onda 2: a ligação do agente com o app sobrevive ao reinício.

| ID | Objetivo |
|---|---|
| M15 | **A ligação sobrevive.** Depois de um reinício do app, os ganchos, a statusline e o `orq.mjs` dos agentes que sobreviveram funcionam, sem reinstalar a skill e sem mudar `gancho.cjs`, `statusline.cjs` nem `canal.mjs` |
| M16 | **O que aconteceu com o app fora chega quando ele volta, na ordem.** Eventos de gancho de cada sessão (estado, fim de turno, troca de sessão do Claude Code, início e fim de subagente) são guardados pelo serviço e aplicados na ordem em que aconteceram, antes da saída do processo, se houve. Da statusline basta a última de cada terminal. O worker que parou com o app fora gera o aviso ao orquestrador |
| M17 | **Comando do orquestrador durante o reinício espera e é atendido.** O `worker esperar` que estava em andamento quando o app saiu continua valendo no app que volta e responde dentro do prazo original, sem erro no turno do orquestrador. Comando que chega com o app fora espera o app voltar |
| M18 | **Comando com efeito não se repete.** Se o app sai depois de receber um `worker abrir`, `enviar`, `encerrar` ou `mover` e antes de responder, o orquestrador recebe "o app reiniciou enquanto atendia este comando; confira com `worker listar` antes de repetir". O serviço nunca entrega o mesmo comando com efeito duas vezes |
| M19 | **Espera com limite e mensagem clara** (P5). Sem o app, um comando espera até 50 s; o `esperar`, até 20 s além do limite pedido. Passado isso, a resposta diz que o Houdini não voltou e que o comando não foi executado |
| M20 | **Quem autoriza continua sendo o app.** O serviço só confere a ficha e repassa; o papel do terminal segue vindo do catálogo e do registro, no app. A ficha continua só em memória e vale enquanto o terminal vive |
| M21 | **O aviso digitado não fica pela metade.** Texto e Enter de um aviso são escritos pelo serviço numa operação só: se o app morre no meio, o aviso sai inteiro ou não sai |
| M22 | **Serviço da onda 1 adotado pelo app da onda 2.** Os terminais que nasceram num serviço sem o canal seguem vivos e são reanexados sem ligação, marcados (M11); os terminais novos nesse serviço continuam usando o canal do app, até ele ficar sem terminal e o serviço novo subir |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | A faixa de baixo mostra onde os terminais rodam: "terminais no serviço", "terminais no app" ou "serviço de terminais de uma versão anterior" |
| S2 | A preferência de M10 pode ser trocada pelo menu da bandeja, sem editar arquivo |
| S3 | As pastas de gerações antigas são apagadas quando um serviço novo sobe; as de pastas de dados que não existem mais, também |
| S4 | O serviço grava um diário (`servico.log`) com subida, conexões, aberturas, saídas e encerramento, sem conteúdo de tela, ficha nem token |

### COULD

| ID | Objetivo |
|---|---|
| C1 | Lançar o serviço por um processo intermediário, para que nem "Finalizar árvore de processos" o alcance (P3). Fica fora: não foi testado e a conferência usa "Finalizar tarefa" |
| C2 | Retomar sozinho as sessões quando o serviço cai com o app aberto. Fica fora: o brainstorm tirou a proteção contra serviço que cai em sequência |

---

## Critérios de sucesso

| ID | Critério | Meta |
|---|---|---|
| SC1 | PID do processo do agente antes e depois de reiniciar o app, de matá-lo e do instalador por cima | Igual em 100% dos terminais vivos |
| SC2 | Tela e rolagem depois de reanexar | `linhas()` e `linhasSemApagado()` do espelho do app iguais às do espelho do serviço; a saída produzida com o app fora está na rolagem |
| SC3 | Conversa aberta em dois processos | 0, em qualquer combinação de serviço vivo, ausente, inalcançável e catálogo marcado |
| SC4 | Tempo para reanexar ao abrir | 10 terminais em até 5 s, antes de qualquer `--resume` |
| SC5 | Digitação com o serviço no meio | Eco de uma tecla em até 50 ms a mais que no modo "app", com 10 terminais produzindo saída |
| SC6 | Isolamento | Testes e app de teste: 0 conexões ao pipe e 0 arquivos tocados da pasta de dados real |
| SC7 | Ganchos depois do reinício (U2) | 100% dos eventos emitidos com o app fora aplicados na ordem, até o teto da fila; 0 eventos de um terminal aplicados depois da saída dele |
| SC8 | `worker esperar` atravessando um reinício (U2) | Responde com o estado certo, dentro do limite original, sem erro |
| SC9 | Comando com efeito repetido (U2) | 0 |
| SC10 | Regressão | `npm run check` em `app/`, `node --test` em `plugin/skill/orq/scripts` e `npm run aceite:terminal` continuam passando; com `ondeRodam = "app"`, o comportamento é o de hoje |

---

## Testes de aceite

Todos falham hoje: não há serviço, o fim do app encerra os agentes e o canal morre com ele. "Instalado" é o Houdini instalado do Marcus com as sessões reais; "isolado" é o app rodando com `--user-data-dir=<pasta de teste>`, que é onde o build confere antes de o Marcus conferir no instalado.

U1 (onda 1):

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-S01 | Instalado, uma conversa aberta, o agente rodando algo de alguns minutos; PID do `claude.exe` anotado | Reiniciar o app no meio (pelo caminho que a D-006 definir; antes dela, pelo AT-S02) | Ao reabrir: mesmo PID; a sessão aparece viva, sem `--resume`; a tela e a rolagem estão inteiras, com o que o agente escreveu com o app fechado; o trabalho seguiu; digitar no terminal funciona (M1, M2, M3, SC1, SC2) |
| AT-S02 | O mesmo | No Gerenciador de Tarefas, aba **Detalhes**, "Finalizar tarefa" no `Houdini.exe` principal (nunca "Finalizar árvore de processos": P3) e abrir o app de novo | O mesmo resultado do AT-S01 (M1) |
| AT-S03 | O mesmo | Rodar o instalador da mesma versão por cima, com o app aberto | O instalador não mostra "arquivo em uso"; o app reabre; mesmo PID, tela inteira, o trabalho seguiu (M1, M6, P4) |
| AT-S04 | Isolado, dois terminais vivos no serviço | Encerrar o processo do serviço (`terminais.exe` daquela pasta de dados) e abrir o app | As duas sessões voltam por `--resume`, paradas, como hoje; cada conversa tem um processo só (M5, SC3) |
| AT-S05 | Instalado, sessões vivas | Reiniciar o Windows e abrir o app | As sessões voltam por `--resume`, como hoje (M5) |
| AT-S06 | Isolado, um terminal vivo; o arquivo do token trocado por outro valor com o app fechado | Abrir o app | O app não retoma nada sozinho, diz que há um serviço vivo com o qual não consegue falar e oferece tentar de novo ou encerrá-lo; a conversa não abre duas vezes (M5, SC3) |
| AT-S07 | Isolado, um worker trabalhando e um orquestrador parado | Matar o app; o worker termina e o processo dele sai (`/exit`) com o app fechado; abrir o app | O worker aparece encerrado, com o código de saída; o orquestrador é reanexado; o aviso de worker parado fica guardado para o orquestrador (M4) |
| AT-S08 | Preferência `terminal.ondeRodam = "app"` | Abrir uma conversa e sair do app | O `claude.exe` é filho do `Houdini.exe`; ao sair, morre; ao abrir, volta por `--resume`: o comportamento de hoje (M10, SC10) |
| AT-S09 | Instalado aberto com sessões reais; um segundo app com `--user-data-dir=<pasta de teste>` | Abrir e encerrar terminais no app de teste; encerrar o serviço da pasta de teste pela linha de comando | O app de teste não lista nenhuma sessão real; o pipe, o token e a pasta do serviço dele são outros; as sessões reais seguem intactas (M7, M14, SC6) |
| AT-S10 | Um serviço vivo com terminais e um app de build mais novo (geração diferente, mesmo protocolo) | Abrir o app novo | Ele adota o serviço vivo, reanexa, não sobe outro, e os terminais novos nascem no serviço antigo; o estado do app informa que o serviço é de uma geração anterior (M8) |
| AT-S11 | Um serviço falso que responde ao aperto de mão com outro número de protocolo | Abrir o app | O app lista os terminais dele pelo núcleo, não os retoma, não sobe outro serviço e consegue encerrá-los; depois de encerrados, as sessões voltam por `--resume` (M8, M5) |
| AT-S12 | Pasta instalada e pasta do serviço | Ler onde está cada arquivo que um agente vivo usa | `terminais.exe`, `servico.cjs`, `node-pty`, `gancho.cjs`, `statusline.cjs` e o arquivo do `--settings` estão sob `%LOCALAPPDATA%\Houdini\servico\`, que não começa por `...\Programs\Houdini`; nenhum processo de fora de `Houdini.exe` carrega arquivo da pasta instalada (M6, P4) |
| AT-S13 | Sessão com um subagente em segundo plano trabalhando | Reiniciar o app | No Fluxo, o subagente aparece "trabalhando" e passa a "terminou" quando o `.meta.json` dele marca o fim; nenhum "interrompido" para o que segue rodando (M12, P8) |
| AT-S14 | `sessoes.json` real, de antes desta entrega, com sessões `viviaAoSair` | Instalar a versão com a U1 e abrir | Todas as sessões aparecem; as marcadas voltam por `--resume`; nenhum erro (M13) |
| AT-S15 | Executável do serviço renomeado ou pasta do serviço sem permissão de escrita | Abrir o app e tentar abrir uma conversa | O app mostra o motivo e as duas escolhas (tentar de novo; usar os terminais dentro do app nesta execução); nada abre em outro modo sem a escolha (M11) |
| AT-S16 | Onda 1, sessão do Claude Code reanexada depois do AT-S02 | Olhar a sessão no app | Ela aparece viva, com o estado lido da tela e a marca "sem ligação com o app", que diz que ganchos e `orq.mjs` dela só voltam ao encerrar e retomar (M11) |

U2 (onda 2):

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-S17 | Instalado, task real: orquestrador com um worker trabalhando, parado em `orq.mjs worker esperar` | Reiniciar o app | O turno do orquestrador segue sem erro: o `esperar` responde quando o worker para ou no limite original (M15, M17, SC8) |
| AT-S18 | O mesmo, sem `esperar` em andamento | Fechar o app; o worker termina o turno com o app fechado; abrir o app | O worker aparece parado, com a última mensagem; o aviso "Worker W da task T parou" sai para o orquestrador; `orq.mjs worker listar` responde; a skill não foi reinstalada (M15, M16) |
| AT-S19 | Isolado, agente trabalhando com várias ferramentas e um subagente | Matar o app por 2 minutos e abrir | Estado, `claudeSessionId`, última mensagem e subagentes batem com o que aconteceu; a statusline mais recente alimenta a cota (M16, SC7) |
| AT-S20 | Isolado, app fechado | Rodar `orq.mjs worker listar` de dentro de um terminal de orquestrador e abrir o app 20 s depois | O comando espera e responde com a lista (M17) |
| AT-S21 | Isolado, app fechado | Rodar `orq.mjs worker listar` e não abrir o app | Em até 50 s a resposta diz que o Houdini não voltou e que o comando não foi executado (M19) |
| AT-S22 | Teste com um app falso que recebe `worker abrir` e some sem responder | Reconectar outro app | O orquestrador recebe "o app reiniciou enquanto atendia este comando; confira com `worker listar` antes de repetir"; o segundo app não recebe o `abrir` (M18, SC9) |
| AT-S23 | Terminal de worker com a ficha de outro terminal, ou sem ficha | Mandar gancho e comando pelo pipe do serviço | "ficha desconhecida", como hoje; nada chega ao app (M20) |
| AT-S24 | Orquestrador parado, um aviso sendo digitado | Matar o app entre o texto e o Enter | O aviso foi enviado inteiro (texto e Enter) ou nada foi escrito; nunca texto sem Enter no campo (M21) |
| AT-S25 | Serviço da onda 1 vivo com um terminal; app da onda 2 | Abrir o app, reiniciá-lo, abrir um terminal novo | O terminal antigo é reanexado, marcado "sem ligação com o app"; o novo nasce no serviço antigo com o canal do app; o estado informa a geração anterior (M22) |

---

## O que cada premissa conferida impôs

| Premissa | Resultado | Vira |
|---|---|---|
| P1 | Verdadeira: a cópia sobe como Node só com `icudtl.dat`, `snapshot_blob.bin` e `v8_context_snapshot.bin` ao lado; pode ter outro nome; não escreve no console | M6; o serviço grava em arquivo e avisa que está pronto pelo pipe, nunca por stdout (DESIGN, Decisões 88 e 90) |
| P2 | Verdadeira nos dois runtimes | A cópia leva a árvore do `node-pty` como vai no pacote; o teste de integração roda o serviço no Node do sistema (DESIGN, Decisão 88 e "Estratégia de testes") |
| P3 | Parcial: sobrevive a sair, a "Finalizar tarefa" e a fechar a janela; **cai com "Finalizar árvore"** | AT-S02 diz Detalhes e "Finalizar tarefa"; o README repete; C1 fica fora |
| P4 | Parcial, pela leitura: o filtro é `StartsWith` sem barra; sem PowerShell o instalador mata por nome; arquivo de dentro em uso abre "Repetir/Cancelar" | M6: pasta fora de `...\Programs\Houdini*`, executável com outro nome, scripts de gancho fora da pasta instalada já na onda 1 (ver "Ajuste em relação à quebra") |
| P5 | Parcial: gancho e statusline não esperam resposta; o `canal.mjs` espera resposta JSON e o `esperar` segura a conexão por 570 s | M17, M18, M19 |
| P6 | Verdadeira no que foi testado: o `--settings` é lido ao abrir a sessão | M6: pasta de scripts e arquivo de `--settings` por geração, nunca sobrescritos |
| P7 | Verdadeira no mesmo tamanho; em tamanho diferente o retrato reflui | M3: o retrato leva `cols` e `rows`, o espelho do app nasce nesse tamanho e só depois redimensiona |
| P8 | Parcial: tudo está no catálogo, menos os subagentes de sessão viva | M12; a marca de ganchos e o estado são refeitos ao reanexar (DESIGN, Decisão 95) |
| P9 | Verdadeira: três pontos encerram os terminais | M9: os três passam por uma função só |
| P10 | Falsa nos dois pontos: existe `--user-data-dir`; o `npm run aceite` já usa pasta temporária | M7, M14 |
| P13 | Parcial: U1 e U3 cruzam no `before-quit` de `index.ts` | M9 e o contrato para a U3 (ver "Contrato de dados") |

**Ajuste em relação à quebra.** A quebra do brainstorm põe "os scripts de gancho e statusline fora da pasta instalada" na entrega da U2. A P4 mostrou que isso muda a U1: a conferência do instalador por cima (AT-S03) esbarra nos scripts que o agente vivo roda de dentro da pasta instalada. Por isso a pasta de scripts da geração e o `--settings` dela entram na onda 1 (M6); a U2 só os consome. Nada mais muda na quebra.

---

## Decisões do Marcus ainda abertas

**Respondidas pelo Marcus em 25/11/2026** (a tabela fica como registro do que estava aberto): D-006 (a), "Sair" encerra tudo e a bandeja ganha "Reiniciar o Houdini", que reabre mantendo os terminais; D-009 (a), terminais seguem vivos e visíveis, o app avisa e o Marcus escolhe quando encerrar (onda 1 só com o mínimo seguro do AT-S11; o fluxo de escolha é da U4); D-010, U3 em sequência, depois da U2; D-011, aprovadas as três escolhas de "Perguntas abertas".

| Decisão | O que falta | Onde toca | Enquanto não vem |
|---|---|---|---|
| **D-006** | O que o "Sair" da bandeja faz com o serviço. Recomendada no brainstorm: (a) "Sair" continua encerrando tudo e a bandeja ganha "Reiniciar o Houdini", que fecha e reabre mantendo os terminais | M9: quais itens do menu chamam "sair mantendo" e "sair encerrando" | Os dois modos existem e são testados sem a bandeja. A U1 é conferida por AT-S02 (matar o app) e AT-S03 (instalador), que não dependem dela; o AT-S01 usa o item que a D-006 definir. A ligação do menu é uma linha do manifesto marcada "pendente da D-006" |
| **D-009** | O que acontece com os terminais abertos quando o protocolo do serviço muda de forma incompatível. Recomendada: (a) seguem vivos e visíveis, o app avisa e o Marcus escolhe quando encerrá-los | M8: a mensagem e a escolha diante de um serviço de outro protocolo | Esta entrega só tem o protocolo 1. Ela fixa o núcleo congelado e o comportamento mínimo seguro (AT-S11: não retoma, não sobe outro, deixa encerrar). O aviso e o fluxo de escolha ficam com a U4 |
| **D-010** | Se a U3 roda em sequência ou em paralelo | Só a ordem de integração em `index.ts` | O contrato do ponto de saída (M9) vale nas duas ordens |

---

## Fora do escopo

- **U3:** versão do app, consulta de releases, download e o clique que instala. **U4:** o clique de atualizar mantendo os terminais, o aviso do que vai fechar e o aviso de serviço mais novo. A marca "substituída por" nas Decisões 15 a 18 do `DESIGN_ORQUESTRADOR_TERMINAL` também é da U4 (quebra do brainstorm); o design desta entrega só traz a tabela do que substitui o quê.
- **Adaptadores para protocolos anteriores e várias gerações de serviço vivas ao mesmo tempo** (o modelo completo do Orca): um vivo por vez.
- **Sobreviver a desligar o Windows, logoff ou falha do serviço:** o `--resume` cobre (M5).
- **Serviço do Windows ou início com o sistema.**
- **Trocar o serviço a quente**, com terminais vivos.
- **Proteção contra serviço que cai em sequência e modo degradado automático:** a saída é a preferência de M10, por escolha do Marcus (M11).
- **Gravar o estado do serviço em disco** para ressuscitar terminais.
- **Mudar `gancho.cjs`, `statusline.cjs`, `canal.mjs` ou a skill `orq`:** nenhum arquivo de `plugin/` muda.
- **Mac e Linux.**

---

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | O instalador fecha os processos cujo caminho começa pela pasta instalada (filtro sem barra final) e, sem PowerShell, mata `Houdini.exe` por nome (P4) | Pasta do serviço fora de `...\Programs\Houdini*`; executável copiado com outro nome; o app confere isso antes de usar a pasta |
| Técnica | "Finalizar árvore de processos" derruba o serviço junto (P3) | Limite aceito e escrito no README e nos testes de aceite |
| Técnica | O executável do Houdini é aplicativo gráfico: não escreve no console de quem o chama (P1) | O serviço grava diário em arquivo; pronto é o pipe respondendo |
| Técnica | O `--settings` é lido só ao abrir a sessão (P6) | O caminho dos scripts fica cravado em cada agente: pasta por geração, só acrescenta |
| Técnica | O retrato só reproduz as mesmas linhas no mesmo tamanho (P7) | `cols` e `rows` vão com o retrato; redimensionar só depois de carregar |
| Técnica | O `canal.mjs` espera resposta JSON e desiste sozinho: 60 s nos comandos comuns e limite + 30 s no `esperar` (`plugin/skill/orq/scripts/orq.mjs:123`; `canal.mjs:18`) | Os limites de M19 ficam abaixo desses, para a mensagem clara chegar antes |
| Técnica | O catálogo tem um escritor só, com gravação atômica (`app/src/main/terminais/catalogo.ts:88-101`) | Continua sendo o app; o serviço não lê nem grava o catálogo (eixo 3A) |
| Técnica | O código do serviço não importa nada do Electron (brainstorm, eixo 1) | Roda nos testes com o Node comum; um teste falha se a regra for quebrada |
| Técnica | Cerca de 260 MB de disco por geração (o `Houdini.exe` instalado tem 250 MB) | Cópia feita uma vez por geração, em segundo plano; poda das antigas (S3) |
| Processo | O Houdini instalado é a ferramenta de trabalho do Marcus | Nenhum teste nem `npm run dev` de build usa a pasta de dados real; o instalador só é rodado pelo Marcus |
| Processo | Sem dependência nova: `node-pty`, `@xterm/headless` e `@xterm/addon-serialize` já existem (`app/package.json:24-25`, `:29`) | - |
| Processo | Build em duas ondas, cada uma conferida pelo Marcus antes da seguinte; build no `claude-opus-5-5` `xhigh` (unidades de risco) | - |

---

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | App Electron em `app/` |
| **Camadas** | Serviço novo em `app/src/servico/` (processo separado, sem Electron) → cliente e lançador em `app/src/main/terminais/servico/` → `gerente.ts` (o `Spawn` injetável, `gerente.ts:18-22`) → `sessoesDoApp.ts` (reanexar, conferência, saída) → `index.ts` e `saida.ts` (ciclo de vida) → `canal/` (U2) | Detalhe no DESIGN |
| **KB** | Nenhuma da KB do projeto. Os fatos de Electron, `node-pty`, NSIS e Claude Code vêm das premissas conferidas no brainstorm (comandos rodados em 25/11/2026) | - |
| **Banco** | Nenhum | Arquivos novos na pasta de dados e uma preferência |
| **Dependências novas** | Nenhuma | - |

---

## Contrato de dados

### Inventário de origem

| Origem | Onde | Situação hoje |
|---|---|---|
| Catálogo de sessões | `%APPDATA%\orquestrador-app\sessoes.json` | Escrito só pelo app; `viviaAoSair` gravado ao abrir o processo (`sessoesDoApp.ts:630`), `estadoAoSair` no "Sair" (`sessoesDoApp.ts:1451`); `estado` com até 500 ms de atraso (`catalogo.ts:102-104`) |
| Preferências | `%APPDATA%\orquestrador-app\orquestrador.json`, `terminal` (`app/src/main/preferencias.ts:21`, `:38`) | `aparencia`, `argumentosDoAgente`, `limiteDeWorkers` |
| Arquivo do `--settings` | `%APPDATA%\orquestrador-app\ganchos.json`, regravado a cada abertura (`index.ts:164`) | Aponta para os scripts na pasta instalada |
| Transcrições e `.meta.json` dos subagentes | `~/.claude/projects/...` | Lidos só na retomada e para sessão encerrada (`sessoesDoApp.ts:414`, `:467-478`) |
| Ambiente do agente | `ORQ_APP_CANAL`, `ORQ_APP_TERMINAL`, `ORQ_APP_FICHA` (`sessoesDoApp.ts:615`) | Cravado no spawn |

### Contrato entregue pela U1 (consumido pela U2, pela U3 e pela U4)

| Item | Onde | Conteúdo |
|---|---|---|
| Endereço do serviço | Derivado da pasta de dados | Pipe `\\.\pipe\houdini-terminais-v<protocolo>-<chave>`, com `chave` = 12 primeiros hex do SHA-256 da pasta de dados em minúsculas; `servico\vivo.json`, `servico\servico-v<protocolo>.token` e `servico\servico.log` na pasta de dados |
| Pasta da geração | `%LOCALAPPDATA%\Houdini\servico\<chave>\<geração>\` | Executável `terminais.exe` e os três arquivos de dados dele, `servico.cjs`, `node_modules\node-pty`, `scripts\gancho.cjs`, `scripts\statusline.cjs`, os arquivos de `--settings` e `materializado.json` |
| Protocolo, versão 1 | DESIGN, seção "Protocolo" | Aperto de mão com versão, token e capacidades; núcleo congelado (`ola`, `listar`, `encerrar`, `encerrarTodos`); operações de terminal; eventos |
| Lista do que está vivo | Operação `listar` | Por terminal: id, PID, vivo ou não, tamanho, quando abriu, quando e com que código saiu |
| Regra de conferência | DESIGN, seção "Conferência entre o catálogo e o serviço" | Reanexar, tratar a saída, órfão, retomar só com o serviço comprovadamente ausente |
| Ponto de saída | `app/src/main/saida.ts` | `prepararSaida(modo)` e `sair(modo, depois)`, com `modo` `manter` ou `encerrar`. **Contrato para a U3:** o clique de atualizar chama `prepararSaida('manter')` e espera antes de chamar o instalador; nunca chama `encerrarTodos`; a conferência da U3 não pode supor que os terminais voltam por `--resume` |
| Estado do serviço para a tela | `Estado.servico` | Modo, situação, geração do serviço, geração do app, se é anterior, quantos vivos (a U4 monta o aviso em cima disso) |

### Contrato entregue pela U2

| Item | Conteúdo |
|---|---|
| Capacidade `canal` no aperto de mão | O serviço abre o pipe que vai no ambiente do agente e gera a ficha; o app deixa de pôr `ORQ_APP_*` no ambiente desses terminais |
| Envelope do canal | Do corpo de cada mensagem o serviço lê só `tipo`, `terminal`, `ficha` e, em `tipo: "worker"`, `comando` e `limite`. O resto passa sem ser interpretado |
| Regra do que é guardado e do que espera | Ganchos: fila em ordem, com teto; statusline: a última por terminal; comandos de leitura (`esperar`, `ler`, `listar`): reentregues ao app que volta; comandos com efeito já entregues: respondidos com "o app reiniciou"; limites de M19 |
| Operação `digitarLinha` | Texto, pausa e Enter (e, opcional, o rascunho de volta) escritos pelo serviço |

### Atualidade, completude e linhagem

O catálogo continua sendo a verdade sobre o que cada sessão é; o serviço, sobre o que está vivo. Onde divergem, vale o serviço para "está vivo" e o catálogo para todo o resto. Nada é preenchido para trás: o catálogo não ganha campo. O serviço não grava nada além do token, do `vivo.json` e do diário: o que ele sabe some quando ele sai, e nesse caso vale o `viviaAoSair` do catálogo.

---

## Premissas

Conferidas no brainstorm (por um leitor, em 25/11/2026):

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-S1 | A cópia do executável, com outro nome e os três arquivos de dados, roda como Node com `ELECTRON_RUN_AS_NODE=1` | Não há serviço no executável do app; cairia no Node do sistema (eixo 1B) | [x] P1, testado com o `Houdini.exe` instalado |
| A-S2 | O `node-pty` do pacote abre um ConPTY a partir dessa cópia e do Node 24 do sistema | Sem terminal no serviço | [x] P2, testado nos dois |
| A-S3 | O processo solto e os agentes dele sobrevivem ao fim do app | A feature não existe | [x] P3 para sair, "Finalizar tarefa" e fechar a janela; falso para "Finalizar árvore" (aceito) |
| A-S4 | O instalador só fecha processos de dentro da pasta instalada e não falha por arquivo em uso de fora | O instalador derruba o serviço ou trava | [ ] P4 pela leitura do script; **não testado em execução**. O AT-S03 prova, e só o Marcus o roda |
| A-S5 | O arquivo do `--settings` é lido ao abrir a sessão e não é relido | Trocar o arquivo afetaria agentes vivos | [x] P6 em `claude -p`; sessão interativa e statusline não testadas. A pasta por geração vale nos dois casos |
| A-S6 | O retrato escrito num segundo espelho do mesmo tamanho dá as mesmas linhas | Estado pela tela e avisos leriam outra coisa | [x] P7 com tela parada e sintética; com o Claude Code trabalhando (spinner) não foi medido |
| A-S7 | `--user-data-dir` troca a pasta de dados e a trava de instância única é por pasta | Não haveria teste isolado | [x] P10 no app de rascunho; no `electron-vite dev` não foi rodado |

Novas, a conferir no começo do build (passo 0 de cada onda):

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-S8 | Em desenvolvimento, a cópia do `electron.exe` de `node_modules` sobe como Node igual à do `Houdini.exe` | Em dev o serviço roda no Node do sistema (só muda quem lança) | [x] Verdadeira (passo 0, 25/11/2026): `terminais.exe` copiado do `electron.exe` 45.4.1 com os três arquivos de dados, solto e com `ELECTRON_RUN_AS_NODE=1`, subiu como Node 24.22.3, escutou um pipe e abriu `cmd.exe` pelo `node-pty` |
| A-S9 | Um pipe com mensagens JSON de uma linha leva a saída de todos os terminais sem atrasar a digitação (SC5) | Enquadramento binário para a saída, como capacidade nova, sem trocar a versão | [ ] medir na onda 1 |
| A-S10 | Dá para provar que o serviço não está vivo: o pipe recusa e o PID do `vivo.json` não existe ou não é do serviço (`tasklist`) | M5 ficaria sem prova; o app teria de perguntar antes de retomar | [x] Verdadeira (passo 0, 25/11/2026), na cópia do `electron.exe` e no Node do sistema: vivo, o pipe conecta e o `tasklist /FI "PID eq N"` mostra `terminais.exe` ou `node.exe`; morto só pelo PID, o pipe dá `ENOENT` e o `tasklist` não acha o PID. Pipe que nunca existiu: `ENOENT`. Segundo `listen` no mesmo nome: `EADDRINUSE` |
| A-S11 | Quando o serviço morre, os agentes dele morrem junto (o dono do ConPTY some) | Agentes órfãos vivos sem dono; o app teria de procurá-los por PID antes de retomar | [x] Verdadeira (passo 0, 25/11/2026), nos dois runtimes: matar só o PID do serviço (sem árvore) levou o `cmd.exe` do PTY em menos de 3 s |
| A-S12 | Um `SubagentStart` de um subagente que já está na lista não o duplica | Os ganchos reaplicados depois do reinício duplicariam nodes no Fluxo | [x] Verdadeira (passo 0 da onda 2, 25/11/2026): `aplicarAosSubagentes` ignora o início de um id que já está na lista (`app/src/shared/subagentes.ts`, caso `SubagentStart`). Num teste descartável, a lista semeada por `daTranscricao(..., true)` (um trabalhando, um terminado) recebeu início, fim e início de novo dos dois, e depois a fila inteira uma segunda vez: ficaram os mesmos dois, ambos "terminou", sem duplicar e sem voltar a "trabalhando" |
| A-S13 | `app.relaunch()` no app empacotado reabre com os mesmos argumentos | "Reiniciar o Houdini" precisaria de outro jeito de reabrir | [ ] só importa se a D-006 for (a) |

---

## Pontuação de clareza

| Elemento | Nota (0-3) | Motivo |
|---|---|---|
| Problema | 3 | Cinco causas com arquivo e linha |
| Usuários | 3 | Marcus, orquestrador, workers e quem testa, com a dor de cada um |
| Objetivos | 3 | Os cinco eixos já decididos (D-003); cada premissa virou objetivo ou restrição |
| Sucesso | 3 | PID, linhas do espelho, contagem de processos por conversa e tempos conferíveis |
| Escopo | 2 | U3 e U4 fora e nomeadas; três decisões do Marcus abertas, isoladas em pontos que não bloqueiam (a D-006 define só a ligação do menu) |
| **Total** | **14/15** | |

---

## Perguntas abertas

Além de D-006, D-009 e D-010 (acima), três escolhas deste define aparecem para o Marcus e podem ser revistas sem mudar o resto. Cada uma já tem a opção adotada.

1. **Scripts de gancho fora da pasta instalada já na onda 1** (em vez da U2, como estava na quebra). Adotado: onda 1, pelo que a P4 mostrou. Alternativa: manter na U2 e aceitar, na conferência do instalador da U1, a caixa "Repetir/Cancelar" quando um gancho disparar no instante da troca.
2. **Terminal vivo no serviço sem registro no catálogo** (catálogo ilegível ou apagado). Adotado: o app não encerra sozinho; mostra quantos são e pergunta. Alternativa: encerrar sozinho, para não deixar agente gastando cota sem ninguém ver.
3. **Serviço que cai com o app aberto.** Adotado: as sessões aparecem encerradas, com o motivo, e o **Retomar** de cada uma reabre (o brainstorm tirou a proteção contra queda em sequência). Alternativa (C2): o app retoma sozinho uma vez, como faz ao abrir.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 25/11/2026 | Claude (worker) | Versão inicial de U1 e U2, a partir do brainstorm aprovado (D-001, D-003) e das premissas conferidas (commit `af94f76`) |

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_SERVICO_DE_TERMINAIS.md`, onda 1 (U1); o Marcus confere AT-S01 a AT-S05 no instalado; depois a onda 2 (U2).
