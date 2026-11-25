# Orquestrador

Duas peças em cima do Orca, que usam o mesmo registro de tasks dentro de cada projeto:

- **O app** (`app/`): janela própria do Windows que reúne as sessões de IA de todos os projetos. Você lê e responde qualquer sessão sem ir ao Orca, responde pedidos do agente e decisões do orquestrador, abre conversas novas e acompanha as tasks no Quadro e no Fluxo. Documentos: [brainstorm](.claude/sdd/features/BRAINSTORM_ORQUESTRADOR_APP.md), [requisitos](.claude/sdd/features/DEFINE_ORQUESTRADOR_APP.md), [desenho](.claude/sdd/features/DESIGN_ORQUESTRADOR_APP.md).
- **O plugin** (`plugin/`): o quadro por projeto dentro do Orca. Está congelado enquanto o app cobre o que ele faz; depois sai do Orca e do repositório.

## App

Requer Windows 11, Node 24 (no PATH: é ele que roda os ganchos) e o Claude Code instalado (`~/.local/bin/claude.exe`). O Orca é opcional: se estiver aberto, as sessões dele aparecem também, como chat. O app não usa rede.

**Projetos:** a lista é do próprio app e fica gravada nele, com o Orca aberto ou fechado. O botão **Projetos** (em cima da lista de sessões) mostra cada projeto com a pasta, marca "pasta não encontrada" e "sem git", e deixa adicionar, renomear e remover. **Adicionar pasta…** (também na Nova conversa) abre o seletor de pasta do Windows; uma pasta sem git é aceita, mas workers com worktree não abrem nela. Enquanto o Orca existir, todo projeto registrado nele entra sozinho na lista, com o id do Orca, e continua nela mesmo que suma do Orca. **Remover** tira só da lista do app, sem apagar nada no disco nem no Orca, e um projeto do Orca removido não volta; com terminal do app vivo no projeto a remoção é recusada, e com tasks não concluídas o app pede confirmação, porque elas saem do Quadro.

Há duas origens de sessão:

- **Terminais do app** (tudo o que você abre pelo app): o app roda o Claude Code num terminal de verdade, com cores, menus e digitação direta. Menus e permissões você responde no próprio terminal.
- **Sessões do Orca**: aparecem com a marca "Orca" e o chat de antes, lido e escrito pelo CLI do Orca (`orca.exe`).

```bash
cd app
npm install
node node_modules/electron/install.js   # o pacote do Electron não baixa o binário sozinho
npm run dev                              # ou, da raiz: npm run app
```

| Tela | O que mostra |
|---|---|
| **Conversas** (Ctrl+1) | À esquerda, todas as sessões: o que espera você no topo; por projeto, os orquestradores com os workers recuados embaixo, e as sessões abertas direto. No centro, o terminal da sessão do app (com os cartões de decisão do orquestrador numa faixa recolhível em cima) ou, para sessão do Orca, a conversa ao vivo com o cartão do pedido do agente. À direita, a task: estratégia (trocável), pedido, critérios, workers, decisões e eventos; num orquestrador, em cima, a lista das tasks da conversa na ordem da fila (veja **Fila de tasks da conversa**), e o detalhe é o da escolhida nela |
| **Quadro** (Ctrl+2) | Tasks de todos os projetos em colunas por andamento: A confirmar, Esperando você, Em andamento, Na fila, Parada, Concluída. **Na fila** tem as pendentes, na ordem da fila (a próxima no topo), com o modo e o motivo; pendente com decisão aberta fica em Esperando você. A task rápida vira um cartão de uma linha em Concluída. Projeto e fase do SDD são etiquetas. Cada cartão mostra o resumo do que está acontecendo agora, escrito pelo orquestrador, com a hora da última atualização (o mesmo resumo aparece no painel da task nas Conversas) |
| **Fluxo** (Ctrl+3) | Mapa dos agentes da task (orquestrador e workers, do app ou do Orca), ao vivo e só de leitura. Clicar num agente abre a conversa dele. Os subagentes que as sessões **do app** disparam (ferramenta `Agent`: `Explore`, revisores, `general-purpose` em segundo plano) aparecem como nodes menores, tracejados, embaixo de quem os disparou, com tipo, descrição e "trabalhando", "terminou" ou "interrompido"; por pai (a sessão ou o subagente que disparou os filhos, Decisão 48), até 4 trabalhando e os 3 terminados mais recentes, o resto num node "+N trabalhando" ou "N terminados"; um `Workflow` vira um node só. Depois de reabrir o app, vêm da transcrição. Sessões do Orca não mostram subagentes |

**Nova conversa** (Ctrl+N): escolha o projeto e escreva o pedido. O app grava o pedido em `.claude/orq/conversas/` e abre o orquestrador num terminal do app, com a skill `orq`, mesmo com o Orca fechado. O terminal abre na hora como `Conversa C-xxxxxx`; em segundo plano o Haiku (pelo Claude Code instalado, sem chave de API) tira do pedido um título curto que passa a nomear a conversa, com o código `C-xxxxxx` ainda visível em letra menor. A skill precisa estar instalada e igual à do repositório; se não estiver, a faixa do topo oferece "Instalar a skill" (reinstale depois de atualizar o repositório: o comando `worker` é novo). Num projeto que é repositório git com uma branch ativa, a conversa ganha branch e worktree próprias: o app cria a branch `orq/conversa/<C-xxxxxx>` a partir da branch atual da pasta principal, a worktree em `.claude/worktrees/conversa-<C-xxxxxx>`, e abre o orquestrador nela. O trabalho só volta para a sua branch no fim, por merge local sem push. Esse merge já vem autorizado quando a pasta principal está na branch de onde a conversa partiu, não há mudança pendente nos arquivos que ele toca, não há conflito, o `npm run check` do app passa (quando a mudança toca `app/`) e nenhuma outra task da conversa em andamento ou pendente tem commits na branch da conversa que iriam junto (o orquestrador confere com `orq.mjs fila junto`, pelas branches dos workers de cada task): o orquestrador faz o merge e grava um evento **integração** no painel da task, com os commits e os arquivos. Se alguma dessas condições falhar, ele sobe uma decisão e só junta com o seu ok; quando é outra task que iria junto, a decisão diz quais tasks e commits. Sem git, com HEAD destacado ou se o git falhar, a conversa abre na pasta principal, como antes. Retomar reabre na worktree da conversa; se ela foi removida e a branch ainda existe, o app recria a worktree no mesmo caminho a partir da branch (o Claude Code guarda a sessão por pasta); só sem a branch a conversa volta para a pasta principal. Quando o terminal do orquestrador encerra e a pasta da worktree ficou vazia (removida pelo git), o app apaga essa pasta; pasta com conteúdo nunca é apagada.

**Fila de tasks da conversa:** toda mensagem sua que pede algo vira uma task ligada à conversa, inclusive a que abre a conversa e as que chegam enquanto o orquestrador trabalha em outra. Não vira task: resposta a uma pergunta dele, ajuste da task em andamento ("também inclui o rodapé": vira nota nela), "pode seguir" e "ok".

- **Pedido claro, sem cartão:** uma mudança ou entrega concreta, para a qual ele escreve critérios de aceite sem escolher entre leituras diferentes, vira task já confirmada. Ele diz em uma linha o que entendeu, os critérios e onde a task entrou; o painel mostra as suas palavras que pediram a task entre aspas. Se estiver errado, corrija na conversa: o ajuste grava sem cartão novo. O cartão **Confirmar a task** só aparece para task que é ideia dele (dividir uma task, propor trabalho que você não pediu, transformar uma pergunta sua em trabalho que muda arquivo) e para pedido ambíguo, com duas leituras de entrega diferente.
- **Fila ou paralelo, com motivo:** com outra task em andamento ou pendente na conversa, o orquestrador escolhe e diz por quê em uma frase, que aparece na lista e no detalhe ("fila · depende do cadastro", "paralelo · arquivos diferentes"). Paralelo só quando a task nova não mexe nos mesmos arquivos nem depende do resultado de uma em andamento; senão, fila: ela fica pendente e começa quando chegar a vez. A task em andamento nunca é interrompida por um pedido novo.
- **Task rápida:** pergunta ou consulta que ele responde no mesmo turno, sem worker e sem mudar arquivo, fica registrada já concluída, com a etiqueta "rápida": não notifica e aparece recolhida. Qualquer pedido que muda arquivo é task comum.
- **No painel da direita**, num orquestrador: as tasks da conversa na ordem da fila, cada uma com a situação (a confirmar, pendente, em andamento) e o modo com o motivo; concluídas e canceladas ficam recolhidas numa linha. **↑** e **↓** sobem e descem uma pendente; **✕** cancela uma pendente ou a confirmar, depois de "Cancelar? Sim" na própria linha. A em andamento só se cancela pedindo ao orquestrador na conversa. Cada clique grava no registro na hora, e o orquestrador segue a ordem do registro sem ser avisado a cada mudança (cancelar uma a confirmar responde o cartão dela e avisa). Com task pendente, nada em andamento e o orquestrador parado há mais de dois minutos, aparece **Fila parada** com o botão **Seguir a fila**, que digita nele uma linha fixa pedindo que inicie a primeira.
- **No Quadro**, a coluna **Na fila** (veja a tabela acima).

**No terminal:** digite direto. Ctrl+C copia quando há texto selecionado e interrompe o agente quando não há; Ctrl+V cola. Colar uma imagem grava um arquivo em `%TEMP%\orquestrador-app\anexos` e digita o caminho; arrastar arquivos digita os caminhos. Trocar de conversa e voltar mostra a mesma tela, com a rolagem. Em pasta nova o Claude Code pergunta se você confia nela: a resposta é sua, no terminal.

**Segundo plano:** fechar a janela esconde o app; os terminais seguem trabalhando e as notificações continuam. O ícone perto do relógio reabre a janela e tem estes itens: **Reiniciar o Houdini** fecha e reabre o app **mantendo os terminais** (os agentes seguem trabalhando e voltam com a mesma tela; se há agente trabalhando num terminal de dentro do app, que não sobrevive ao reinício, pergunta antes); **Sair** encerra todos os terminais, e pergunta antes se há agente trabalhando (ou se o app não consegue falar com o serviço, caso em que os agentes de lá não seriam encerrados); **Terminais no serviço** (marcado por padrão) diz onde os terminais novos rodam (veja **Serviço de terminais**); **Conferir o serviço de terminais** procura o serviço de novo e refaz a conferência. Sessões encerradas ficam na lista e têm o botão **Retomar**, que reabre a mesma conversa do Claude Code no mesmo terminal.

**Serviço de terminais:** os agentes não rodam dentro do Houdini, e sim num processo separado, o serviço de terminais (`terminais.exe`), que o app sobe sozinho ao abrir e solta. Por isso o fim do app não encerra nenhum agente: **Reiniciar o Houdini**, matar o app pelo Gerenciador de Tarefas (aba **Detalhes**, "Finalizar tarefa" no `Houdini.exe` principal), uma falha do app ou o instalador rodando por cima deixam cada agente vivo, com o mesmo processo, trabalhando. Ao abrir, o app acha o serviço, **reanexa** cada terminal vivo à sessão dele (sem `--resume`) e mostra a mesma tela com a rolagem (até 5.000 linhas), inclusive o que o agente escreveu com o app fechado; o terminal aceita digitação na hora. Processo que encerrou com o app fechado aparece encerrado, com o código de saída, e o worker que não tinha parado gera o aviso ao orquestrador, como se o app estivesse aberto. Os subagentes de uma sessão reanexada vêm da transcrição, e os que não terminaram aparecem "trabalhando".

- **"Finalizar árvore de processos" derruba o serviço junto** (e todos os agentes): no Gerenciador de Tarefas use sempre a aba **Detalhes** e "Finalizar tarefa".
- **Nesta versão (onda 1), a sessão reanexada fica "sem ligação com o app"**: o canal dela era o do app que fechou, então os ganchos, a statusline e o `orq.mjs` daquele agente não chegam mais ao app. O estado dela passa a vir da tela (marcado "aproximado"), o cabeçalho mostra **sem ligação com o app** e uma faixa explica; um orquestrador reanexado não consegue usar `orq.mjs worker ...` até ser encerrado e retomado. Encerrar e **Retomar** devolve a ligação. A próxima versão (onda 2) leva o canal para o serviço e acaba com isso.
- **Quando não há serviço** (Windows reiniciado, logoff, o serviço caiu), as sessões que estavam vivas voltam por `--resume`, como antes (veja abaixo). O app só retoma quando o serviço **comprovadamente** não está vivo: o pipe recusa e o PID do `vivo.json` não existe ou é de outro programa, conferido pela linha de comando (um `vivo.json` velho, com o PID reaproveitado depois de reiniciar o Windows, não segura o app). Se há um serviço vivo com o qual ele não consegue falar (token trocado, pipe mudo), ele não retoma nada, diz por quê e oferece **Tentar de novo**, **Encerrar o serviço à força e retomar** ou **Deixar** (fica como está; **Conferir o serviço de terminais**, no ícone, procura de novo). Nenhuma conversa abre em dois processos.
- **O serviço cai com o app aberto:** com a queda provada (o serviço não está mais lá), as sessões dele ficam encerradas com o motivo ("o serviço de terminais caiu"); o **Retomar** de cada uma sobe um serviço novo. Nada é retomado sozinho nesse caso. Se a conexão cai e o serviço segue vivo mas mudo, nada é dado como encerrado: as sessões aparecem com "o app perdeu o contato com o serviço", nenhuma é retomada (em nenhum modo) e a caixa do serviço oferece **Tentar de novo**.
- **O serviço não sobe** (a pasta dele não monta, o processo não responde em 10 s): o app mostra o motivo e pergunta entre **Tentar de novo**, **Usar os terminais dentro do app nesta execução** e **Agora não** (a próxima conversa aberta tenta de novo). Nada passa a rodar dentro do app sem essa escolha.
- **Onde ele mora:** uma cópia do executável do app, com o nome `terminais.exe`, o código do serviço, o `node-pty` e os scripts de gancho e statusline ficam em `%LOCALAPPDATA%\Houdini\servico\<chave da pasta de dados>\<geração>\`, fora da pasta instalada (o instalador não toca nela). A geração muda só quando muda algo que o agente vivo usa; a primeira abertura de cada geração copia cerca de 260 MB, e as gerações antigas são apagadas quando um serviço novo sobe. O endereço (pipe `\\.\pipe\houdini-terminais-v1-<chave>`), o token e o `vivo.json` saem da pasta de dados: um app com outra pasta de dados nunca enxerga o serviço deste. O serviço grava um diário em `%APPDATA%\orquestrador-app\servico\servico.log` (sem conteúdo de tela nem token) e sai sozinho quando fica 60 s sem terminal e sem o app.
- **Serviço de outra versão:** o app sempre adota o serviço vivo, mesmo de um build anterior (a faixa de baixo diz "serviço de terminais de uma versão anterior"); os terminais novos nascem nele, e o serviço deste build só sobe quando o antigo ficar sem terminais. Se o serviço vivo for de um protocolo incompatível, as sessões dele aparecem "em outro serviço", não são retomadas, e o app oferece encerrar os terminais dele.
- **Terminais dentro do app, como antes:** desmarque **Terminais no serviço** no ícone (ou `terminal.ondeRodam: "app"` em `orquestrador.json`): os terminais novos abrem dentro do app e morrem com ele. Os que já estão vivos no serviço continuam sendo reanexados.
- **Voltar a uma versão sem o serviço:** antes, encerre os terminais (**Sair**, ou `npm run servico -- encerrar --dados <pasta de dados>`); uma versão antiga não sabe do serviço e retomaria as sessões por cima.

A faixa de baixo mostra onde os terminais rodam: "terminais no serviço", "terminais no app" ou "serviço de terminais de uma versão anterior" (ou, em destaque, quando o serviço não responde, é de outra versão ou não subiu; a dica traz o motivo).

**Depois de reiniciar o app:** ao sair (pelo "Sair", pelo "Reiniciar o Houdini", ou com o Windows desligando ou reiniciando), o app marca no catálogo as sessões vivas e o estado de cada uma (`viviaAoSair`, `estadoAoSair`). As que seguem vivas no serviço são reanexadas ao abrir; as outras (o serviço não está mais lá, ou o terminal rodava dentro do app) são retomadas sozinhas, uma por vez: orquestradores e conversas primeiro, depois os workers, respeitando o limite de workers por task e conferindo antes de cada uma se a conversa roda em segundo plano no Claude Code (se roda, `claude stop` e retoma aqui). A marca sai na tentativa, então ninguém é tentado duas vezes. Não volta sozinho, com o motivo escrito no terminal da sessão: Codex, conversa que já está aberta em outro terminal do app, pasta que não existe mais, e orquestrador cuja worktree da conversa foi removida (o app não a recria sozinho; o **Retomar** recria, como antes). Se a conversa não tem mais task aberta (tudo concluído e a worktree removida no fim, mesmo que tenha sobrado a pasta vazia), o motivo diz isso e não sugere o **Retomar**: não há o que retomar. Worker que estava trabalhando quando o app saiu volta parado: o app não digita "continue" nele; o orquestrador da task recebe o aviso "Worker W da task T foi interrompido pelo reinício do app e retomado parado. Leia com ... e decida: continuar (worker enviar), trocar ou encerrar." Worker que não voltou também gera aviso, com o motivo. Se o app cair sem passar pelo ícone (Gerenciador de Tarefas, instalador, falha), vale a marca que cada sessão ganhou quando o processo dela abriu: as vivas no serviço são reanexadas, e as outras voltam do mesmo jeito.

**Segundo plano do Claude Code (`/background`, `/bg`):** o `/bg` tira a conversa do terminal e a entrega ao daemon do Claude Code, com outro id de sessão. O app percebe pelo daemon (o job `bg` em `~/.claude/jobs/<id curto>/state.json`, na pasta do terminal e ligado à sessão anterior pela marca `continued-in` da transcrição), não só por "o id mudou": o `/clear` e as sessões "spare" que o daemon pré-aquece também trocam o id, e a spare é ignorada. Percebido o `/bg`, o terminal continua dono da conversa com o id novo (no orquestrador, o arquivo `.claude/orq/conversas/C-*.json` também passa ao id novo, e a task segue ligada a ele), o app avisa você (notificação do Windows, mesmo com a janela em foco, e uma faixa no terminal e no painel da task: "O orquestrador foi para o segundo plano; trazendo de volta") e traz de volta sozinho: fecha o processo do terminal, roda `claude stop` e retoma no mesmo terminal com as flags de sempre (`--settings` dos ganchos, modelo e effort do worker). Vale para orquestrador, worker e conversa. Se o `claude stop` ou a retomada falharem, o app não tenta de novo sozinho: a faixa mostra o motivo e a saída do comando, e o **Retomar** fica (um clique, uma tentativa). Todo **Retomar** (do terminal ou "Retomar o orquestrador") confere antes, pelo `claude agents --json`, se a conversa roda em segundo plano e, se roda, faz o `claude stop` primeiro; o "Retomar o orquestrador" também segue a marca `continued-in` quando o arquivo da conversa ainda tem o id de antes do `/bg`. Uma retomada que sai logo com erro ganha explicação no terminal (por exemplo, "esta conversa roda em segundo plano"), com as últimas linhas da tela, em vez de só "encerrada".

**Workers no app:** o orquestrador abre workers pelo comando `orq.mjs worker ...` (a skill explica). Cada worker tem terminal próprio, aparece embaixo do orquestrador e no Fluxo, e você pode digitar nele. Só o orquestrador de uma task confirmada abre workers, no máximo 8 por task; worker que edita código roda numa worktree em `.claude/worktrees` do repositório principal (nunca dentro da worktree da conversa), numa branch `orq/<task>/<nome>` que parte da branch da conversa; o orquestrador junta essa branch na da conversa depois de conferir. Ao remover uma worktree, o app desfaz antes as junções `node_modules` da raiz e das subpastas (como `app/node_modules`), para não apagar as do repositório principal. O orquestrador não consegue responder pedido de permissão de um worker: isso é seu, no terminal do worker.

**Modos de gasto:** a janela Nova conversa tem cinco modos, do mais barato ao mais caro: **Ultra Econômico**, **Econômico**, **Padrão**, **Máximo** ou **All In**, sempre começando em Padrão (o app não lembra a última escolha). Embaixo do seletor aparece o perfil do modo numa linha, e ao lado os mesmos chips de cota do Claude e do Codex da faixa de baixo. O modo fica gravado na conversa (`gasto` e `gastoAvisado` no `.claude/orq/conversas/C-xxxxxx.json`), entra na linha que abre o orquestrador (`Modo de gasto: Econômico (gasto=economico).`, antes de "Leia o pedido") e abre o orquestrador no modelo e no effort do modo: Sonnet 5.5 `medium` no Ultra Econômico (o único fora do Opus) e Opus 5.5 nos outros, com `low` no Econômico, `medium` no Padrão, `high` no Máximo e `xhigh` no All In, passados como `--model <id> --effort <nível>` depois de `terminal.argumentosDoAgente` (vale o do modo). **Retomar**, **Retomar o orquestrador** e **Trazer para o app** releem o modo do arquivo da conversa e repassam os dois flags (o `--effort` não persiste no `--resume`); a sessão do app guarda o modo, o modelo e o effort com que o processo abriu. O modo aparece como etiqueta colorida no cartão da task e no "ainda sem task" do Quadro e na linha do orquestrador na lista; no Fluxo, o node do orquestrador passa a se chamar "Econômico · Opus 5.5 · low" (ou "Ultra Econômico · Sonnet 5.5 · medium"), com o modo, o id do modelo e o effort na dica. O perfil dos workers, que a janela mostra, é este:

| Trabalho | Ultra Econômico | Econômico | Padrão | Máximo | All In |
|---|---|---|---|---|---|
| Orquestrador | Sonnet 5.5 `medium` | Opus 5.5 `low` | Opus 5.5 `medium` | Opus 5.5 `high` | Opus 5.5 `xhigh` |
| Build de código | Opus 5.5 `low` | Opus 5.5 `medium` | Opus 5.5 `high` (`xhigh` em risco) | Opus 5.5 `xhigh` | Opus 5.5 `max` |
| Julgamento | Sonnet 5.5 `medium` | Sonnet 5.5 `high` | Opus 5.5 `high` | Fable 5.2 `high` | Fable 5.2 `xhigh` |
| Levantar fatos | Haiku 5.5 `low` | Haiku 5.5 `low` | Sonnet 5.5 `medium` (Haiku 5.5 `low` em volume) | Sonnet 5.5 `high` | Opus 5.5 `high` |
| Mecânico com checagem | Codex (sem modelo nem effort) | Codex (sem modelo nem effort) | Sonnet 5.5 `medium` | Sonnet 5.5 `high` | Sonnet 5.5 `high` |
| Fable 5.2 | nunca | nunca | só em exceção | liberado | liberado |

O Máximo é o perfil que se chamava All In; o All In de agora é o novo extremo. Cada modo tem a sua cor de etiqueta, das frias (os dois econômicos) às quentes (Máximo e All In), com o Padrão neutro.

A tabela fica em `app/src/shared/gasto.ts`. Nesta versão o app aplica só a linha do orquestrador: os workers seguem o perfil quando a skill `orq` for atualizada para isso (unidade U3, com "Instalar a skill"); até lá o orquestrador escolhe o modelo dos workers como antes. Conversas de antes dos modos, abertas pelo Orca ou trazidas do Orca sem modo aparecem sem etiqueta, com o node "Orquestrador", e abrem e retomam sem `--model` nem `--effort`, como sempre. Pelo Orca (sem os terminais do app) a janela não mostra o seletor e a conversa abre sem modo. O app não define `CLAUDE_CODE_SUBAGENT_MODEL` nem digita `/model` ou `/effort`; um `/effort` digitado por você no terminal vale até a próxima retomada e grava o nível como padrão no seu `settings.json`.

**Trocar o modo no meio da conversa:** no cabeçalho da conversa do orquestrador (terminal do app, vivo ou encerrado), ao lado do código `C-xxxxxx`, há um seletor com o modo atual e o botão **Trocar**. A troca grava `gasto` e `gastoTrocadoEm` no arquivo da conversa e vale para os **próximos** workers; os que já estão abertos seguem como estão. O orquestrador vivo continua no modelo e no effort em que abriu (o app nunca digita `/model` nem `/effort`) e passa ao perfil novo só quando for retomado; até lá o node do Fluxo diz "abriu em Padrão; passa a Econômico quando for retomado". Para o orquestrador saber da troca, o app digita no terminal dele a linha fixa `O Marcus trocou o modo de gasto da conversa C-xxxxxx para Econômico (gasto=economico). Abra os próximos workers no perfil deste modo; os que já estão abertos seguem como estão.`, só com ele parado, sem pedido aberto e sem rascunho na tela. Depois de trocar, o aviso na tela diz "o orquestrador foi avisado" ou "o aviso sai quando ele parar"; no segundo caso o cabeçalho mostra **aviso na fila** e o app tenta de novo a cada ciclo, no máximo a cada 15 s, inclusive depois de sair do app e retomar o orquestrador (o pendente é `gasto` diferente de `gastoAvisado` no arquivo). Se você voltar ao modo anterior antes da entrega, nenhum aviso sai. Escolher o modo que já está, ou trocar numa conversa aberta pelo Orca, é recusado sem gravar nada. Conversa antiga, sem modo, mostra "sem modo" no seletor e pode ganhar um; a partir daí se comporta como se tivesse aberto nele. Até a U3, a skill não tem instrução sobre a linha de troca: o orquestrador a lê, mas os workers seguem o critério de antes.

**Modelo e effort de cada worker:** `orq.mjs worker abrir ... --modelo <id> --effort <nível> --motivo-modelo "<uma linha>"` abre o worker do Claude Code no modelo e no effort pedidos. Modelos aceitos (id completo, o mesmo que a transcrição grava em `message.model`): `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` e `claude-fable-5-2`; apelidos (`haiku`, `fable`) e outras versões são recusados. Níveis de effort: `low`, `medium`, `high`, `xhigh` e `max` (sem `ultracode`). Os dois são opcionais e independentes: sem `--modelo`, o worker abre no modelo da sua configuração do Claude Code ("modelo padrão"); sem `--effort`, no effort que ela dá ao modelo ("effort padrão"). O `--motivo-modelo` (uma linha, até 300 caracteres) só vale junto de um dos dois e explica a escolha. Com `--agente codex`, modelo, effort e motivo são recusados: o Codex fica no padrão nesta etapa. Valor fora da lista é recusado antes de abrir qualquer coisa, com a lista dos aceitos. O app passa `--model` e `--effort` ao `claude` depois de `terminal.argumentosDoAgente` (vale o do worker), grava os dois e o motivo no evento `worker-iniciado` da task e na sessão do app, e repassa os dois no **Retomar** (o `--effort` não persiste sozinho no `--resume`). No Fluxo, o node do worker mostra "claude · Haiku 5.5 · low" (o nível só quando foi escolhido; sem modelo, "claude · modelo padrão"), e o id, o effort e o motivo aparecem ao passar o mouse; no painel da task, o worker mostra o modelo (com o id na dica), "effort low" ou "effort padrão", e o motivo numa linha abaixo. `worker listar`, `ler` e `esperar` devolvem `modelo` e `effort` (nulos no padrão). Workers abertos antes disso aparecem com "modelo padrão" e "effort padrão"; workers da orquestração do Orca, só com o agente. Comando de skill ou subagente com `model` no cabeçalho (como `/workflow:build`) fixa o próprio modelo naquele turno. Depois de atualizar o repositório, use "Instalar a skill": o `orq.mjs` antigo ignora essas opções.

**Trazer para o app:** numa sessão do Claude Code que vive no Orca, o botão **Trazer para o app** (ao lado de "Abrir no Orca") fecha o terminal dela no Orca e retoma a mesma conversa num terminal do app, na mesma pasta. Antes de fechar, o app acha a transcrição da sessão em `~/.claude/projects` (se houver mais de uma possível, você escolhe), relê o estado e a tela e confere que nenhum terminal do app já tem essa conversa; o terminal do app só abre depois que o Orca confirma o fechamento. Sessão trabalhando ou com pedido aberto é recusada com o motivo. Sessões do Codex e workers de uma orquestração do Orca ficam no Orca (a dica diz por quê). Um orquestrador trazido continua dono da conversa: os avisos de decisão passam a ir para o terminal do app; os workers dele que estão no Orca continuam lá, e o app não avisa quando eles param. Uma sessão adormecida também pode vir, com o aviso de que acordar o workspace no Orca depois pode abrir a mesma conversa duas vezes. A sessão trazida aparece uma vez só, como sessão do app.

**Mensagens nas sessões do Orca:** Enter envia, Shift+Enter quebra a linha. Cole uma imagem no campo ou arraste arquivos: eles entram como caminhos no fim da mensagem. Ao lado da mensagem aparece o recibo: entregue, na fila do agente (se ele estava trabalhando) ou não entregue, com o motivo.

**Notificações:** com a janela em segundo plano, sai uma notificação do Windows quando o orquestrador cria uma decisão ou propõe uma task, quando uma sessão para num pedido do agente e quando uma task é concluída. Sessão que só termina o turno não notifica. Uma sessão do app que vai para o segundo plano do Claude Code (`/bg`) notifica sempre, com a janela em foco ou não.

### Leia antes de confiar

- **O app escreve em sessões reais.** Toda mensagem e toda tecla saem de um clique ou de uma tecla sua. As exceções são os avisos fixos ("Decisão D-00N da task ... respondida pelo Marcus. Leia ...", "Worker W da task T parou...", "Worker W da task T foi interrompido pelo reinício do app...", troca de estratégia), e só para o orquestrador vivo, parado e sem pedido aberto na tela. Nenhum aviso se perde com o orquestrador fora do terminal (encerrado, em segundo plano, com o app fechado): a resposta de decisão fica no arquivo dela (`avisadaEm`) e os outros avisos em `.claude/orq/tasks/<task>/avisos/A-NNN.json`, até serem digitados (`avisadoEm`). Saem sozinhos, um por vez, quando ele voltar; enquanto isso a task fica em "Esperando você" e o painel lista os avisos guardados. Uma troca de estratégia repetida antes da entrega vale a última.
- **Terminais do app rodam no seu modo de permissão do Claude Code.** O app não força "bypass"; argumentos extras para o `claude` (por exemplo `--permission-mode`) ficam em `%APPDATA%\orquestrador-app\orquestrador.json`, em `terminal.argumentosDoAgente`, vazio por padrão. Ali também ficam a fonte, o tamanho e o limite de workers.
- **Depois de um `/clear` no terminal do orquestrador**, aquele terminal deixa de ser o orquestrador da task: nenhum aviso automático vai para ele, e o painel da task oferece retomar a conversa anterior. O `/bg` é diferente: a conversa é a mesma, só mudou de id, então o terminal continua o orquestrador e o app a traz de volta (veja "Segundo plano do Claude Code").
- **Responder um menu envia o número da opção.** Antes, o app confere se a tela ainda mostra o menu que você viu; se mudou, não envia nada. Opções como "permitir sempre" aparecem como estão na tela.
- **Com uma sessão parada num pedido, o campo de mensagem fica desativado:** um Enter cairia no menu.
- **As sessões abrem no seu modo de permissão do Claude Code** (hoje "bypass permissions"). O filtro de decisão da skill é uma instrução ao agente, não uma trava.
- **Sessões de workspaces adormecidos** aparecem e podem ser lidas, mas não recebem mensagem: "Abrir no Orca" acorda o workspace.
- **Sessão trazida do Orca passa a pedir permissões.** O Orca abre o Claude Code com `--dangerously-skip-permissions`; no app ela retoma com a sua configuração normal, como todo terminal do app. A confirmação do "Trazer" avisa. A primeira mensagem depois de trazer relê a conversa inteira (o cache é recriado, como em qualquer retomada fria).
- **Onde o app grava:** `.claude/orq/` dos projetos (respostas de decisão, avisos guardados para o orquestrador, conversas novas, eventos de worker e o id da sessão do orquestrador, que passa ao id novo num `/bg`), `.claude/worktrees/` na conversa nova e quando um worker pede worktree, a pasta de dados do app (`%APPDATA%\orquestrador-app`: janela, última tela, lista de projetos com os removidos, sessões trazidas do Orca, sessões do app com a marca de quem estava vivo ao sair, o arquivo dos ganchos dos terminais dentro do app, e a pasta `servico` com o `vivo.json`, o token e o diário do serviço de terminais), a pasta do serviço de terminais em `%LOCALAPPDATA%\Houdini\servico` (a cópia do executável, o código do serviço, o `node-pty`, os scripts de gancho e statusline e o `--settings` dos terminais dele), os anexos temporários e, quando você pede, `~/.claude/skills/orq`. Do Claude Code o app só lê `~/.claude/jobs` e as transcrições, e roda `claude agents --json` e `claude stop <id>` (este só para trazer de volta uma conversa do app que está em segundo plano).

### Desenvolver o app

```bash
cd app
npm run check     # tipos (processo de fundo e telas) e testes unitários (vitest)
npm run aceite    # testes de aceite contra o Orca e o Claude Code reais, no projeto de rascunho "orq-probe"
npm run aceite:terminal   # só o do terminal do app (orquestrador e workers em terminais próprios)
npm run aceite -- sair-do-orca   # só o do "Trazer para o app": cria e fecha as próprias sessões no Orca
npm run build && npm run aceite -- servico   # o serviço de terminais real, com cmd.exe, numa pasta de dados temporária (não gasta cota)
npm run dev:isolado                          # o app em desenvolvimento numa pasta de dados própria, ao lado do Houdini instalado
npm run servico -- listar --dados <pasta>    # o serviço de terminais de uma pasta de dados: lista os terminais
npm run servico -- encerrar --dados <pasta>  # encerra os terminais dele (sem terminal e sem cliente, ele sai em até 60 s)
```

O aceite abre sessões do Claude Code (gasta cota) e as fecha ao final; `ORQ_ACEITE_PROJETO=<nome no Orca>` troca o projeto.

**Desenvolver sem tocar nas sessões reais.** O serviço de terminais é um por pasta de dados, e tudo dele (pipe, token, pasta da cópia) sai dela. `npm run dev` continua usando a pasta de dados real (`%APPDATA%\orquestrador-app`), e a trava de instância única o impede de abrir com o Houdini instalado aberto. `npm run dev:isolado` roda o app em `%TEMP%\houdini-dev` (ou na pasta de `ORQ_DADOS`), com catálogo, trava e serviço próprios; ele recusa a pasta de dados real. O app empacotado também abre isolado, sem instalar: `npm run dist` e depois `dist\win-unpacked\Houdini.exe --user-data-dir=%TEMP%\houdini-teste`. **Parar o desenvolvimento não encerra os terminais**: eles seguem no serviço daquela pasta, como no instalado; `npm run servico -- encerrar --dados <pasta>` encerra o que sobrou. A linha de comando fala só o núcleo do protocolo (serve para um serviço de qualquer versão) e exige a pasta; com o app aberto na mesma pasta, ela assume a conexão por um instante e o app reconecta sozinho. O build do serviço (`out/servico/servico.cjs`, com o `node-pty` de fora) entra em `npm run build`, `npm run dev` e `npm run dist`; o código dele (`app/src/servico`) não importa nada do Electron, e um teste confere isso. Para capturar a janela sem interação: `ORQ_CAPTURA=<arquivo.png>` (e `ORQ_CAPTURA_NAV='{"tela":"quadro","sessao":null,"task":null}'`) grava a imagem e fecha o app.

Nenhum código do Orca foi copiado para o app.

## Plugin do Orca (congelado)

O plugin mostra, num quadro por projeto dentro do Orca, o andamento de cada task, o que cada agente está fazendo e o que está esperando a sua decisão.

Documentos: [brainstorm](.claude/sdd/features/BRAINSTORM_ORQUESTRADOR.md), [requisitos](.claude/sdd/features/DEFINE_ORQUESTRADOR.md), [desenho](.claude/sdd/features/DESIGN_ORQUESTRADOR.md).

## O que tem aqui

| Pasta | Conteúdo |
|---|---|
| `app/` | O app: processo de fundo (`src/main`), ponte (`src/preload`), telas (`src/renderer`), o contrato e a lógica pura que os dois lados usam (`src/shared`) e o serviço de terminais, um processo separado sem Electron (`src/servico`) |
| `plugin/` | O plugin: manifesto, processo de fundo (`src/`) e a aba do quadro (`editor/`) |
| `plugin/skill/orq/` | A skill do agente orquestrador: fluxo, filtro de decisão, contrato do worker e as sete estratégias, mais `direto` (um worker só, sem rodadas de revisão). O orquestrador coordena: o trabalho da task vai sempre para workers |
| `plugin/skill/orq/scripts/` | `orq.mjs`, o comando que o orquestrador usa para gravar no registro, e `registro.mjs`, o formato dos arquivos |
| `.claude/kb/orca-plugin/` | O que os testes ensinaram sobre plugins do Orca |

## Instalar

Requer Orca 1.4.259 ou mais novo e Node.

1. **Carregar o plugin** (modo desenvolvimento):
   ```bash
   orca plugin dev load ./plugin --json
   ```
   O Orca responde com a lista de acessos e um código de aprovação. Leia a lista e rode de novo com `--approve <código>`.
2. **Instalar a skill do orquestrador:** na paleta de comandos do Orca, rode "Orquestrador: instalar ou atualizar a skill orq". Ela é copiada para `~/.claude/skills/orq` e passa a aparecer em todas as sessões do Claude Code. Rode de novo sempre que a skill mudar.
3. **Abrir o quadro:** com um workspace do projeto em foco, rode "Orquestrador: abrir o quadro deste projeto", ou clique em "Orq" na barra de status.

Para remover: `orca plugin dev unload ./plugin` e apague `~/.claude/skills/orq`.

### Acessos que o plugin pede

| Acesso | Para quê |
|---|---|
| Rodar código próprio com o acesso da sua conta | Ler e gravar o registro das tasks nos projetos |
| Ler projetos, workspaces e terminais | Montar a lista de agentes de todos os projetos |
| Abrir arquivos e focar terminais | Abrir o quadro e o registro; "Ir para o terminal" |
| Ser avisado do estado dos agentes | Atualizar a lista ao vivo |
| Iniciar e retomar agentes | Abrir e retomar a conversa do orquestrador |
| Digitar em terminais | Enviar o pedido inicial e o aviso de decisão ao orquestrador |
| Ler a saída de terminais | Mostrar o trecho da tela de uma sessão travada |
| Guardar dados próprios | Lembrar a última ferramenta de cada agente |

O plugin só digita em terminais de conversas que ele mesmo abriu ou retomou, e o que digita é sempre uma linha fixa apontando para um arquivo. A sua resposta nunca é digitada no terminal.

## Usar

1. No quadro, clique em **Nova conversa** e escreva o pedido. O plugin abre uma sessão do Claude Code no projeto e entrega o pedido.
2. Pedido claro (uma mudança ou entrega concreta, que ele consegue transformar em critérios de aceite sem escolher entre leituras diferentes) vira task já confirmada, sem cartão: o orquestrador diz em uma linha o que entendeu e os critérios, que também ficam no cartão da task, e segue. Se estiver errado, corrija na conversa. O cartão **Confirmar a task** só aparece quando a task foi ideia dele (dividir uma task, propor trabalho que você não pediu, transformar uma pergunta sua em trabalho que muda arquivo) ou quando o pedido é ambíguo; aí confirme ou escreva o ajuste, e antes disso ele não inicia nenhum worker. Pergunta que ele responde no mesmo turno vira task rápida, já concluída. Com outra task na conversa, ele diz se a nova entra na fila ou corre em paralelo, e por quê.
3. Com a task confirmada, ele escolhe a estratégia e começa. A estratégia aparece no cartão e você pode trocá-la ali. Os workers que ele iniciar (outras sessões de agente, abertas pelo Orca) aparecem no cartão e, na lista de agentes, recuados embaixo dele.
4. Quando algo for decisão sua, aparece um cartão em destaque e o contador "Orq" na barra de status sobe. Responda no cartão.
5. **Abrir registro** mostra o resumo da task: pedido, entregas e pendências.
6. Na lista **Agentes agora**, o botão **Conversar** de um orquestrador leva ao terminal dele, para falar direto. O nome do projeto no topo é um seletor: troque para abrir o quadro de outro projeto.

Uma conversa pode cuidar de mais de uma task, e a confirmação de uma task, quando há cartão, também conta como decisão esperando por você. As colunas mostram o andamento: **A confirmar**, **Esperando você**, **Em andamento**, **Parada** (confirmada, mas ninguém trabalhando nela) e **Concluída**. A conversa aparece em "A confirmar" assim que é aberta, antes mesmo de o orquestrador criar ou propor a task. Quando a task usa SDD, a fase aparece como etiqueta no cartão.

### O que sobe para você

Sempre: mudança de escopo, ação difícil de desfazer (banco, push, merge, deploy, apagar arquivos, enviar algo para fora) e escolha técnica com perda. A exceção é o merge local, sem push, da branch da conversa na branch de onde ela partiu, quando as condições de cima (branch certa, nada pendente nos arquivos, sem conflito, checagem do app verde, nenhuma outra task da conversa em andamento ou pendente indo junto) valem. Também sobe qualquer pergunta cuja resposta não esteja nos documentos da task, no `CLAUDE.md` ou nas memórias do projeto. O resto o orquestrador responde e registra, com a fonte.

## Leia antes de confiar

- **O filtro de decisão é uma instrução ao agente, não uma trava técnica.** A sessão do orquestrador abre no seu modo de permissão padrão do Claude Code. Se esse modo for "bypass permissions", nada impede tecnicamente o agente de executar uma ação que deveria ter subido como decisão.
- **Permitir e negar permissões pelo quadro não está implementado.** Uma sessão travada aparece em destaque na lista de agentes, com o trecho da tela e o botão "Ir para o terminal".
- **A última ferramenta de cada agente só foi confirmada para o Claude Code.** Codex e Antigravity aparecem com estado e tempo; o detalhe da ferramenta depende do que o Orca informa.
- **O plugin só consegue digitar no workspace que está em foco no Orca.** É uma regra do Orca. Respondendo pelo quadro isso não aparece, porque o quadro fica no mesmo workspace do orquestrador. Se a resposta for dada com outro workspace em foco, ela fica gravada e o aviso sai quando você voltar ao workspace do projeto.
- **O aviso ao orquestrador só é digitado com a sessão dele parada.** Se ele estiver no meio de um turno ou com um menu aberto no terminal, a sua resposta fica gravada, o cartão mostra "o orquestrador ainda não foi avisado", e o plugin avisa sozinho assim que a sessão parar. Isso evita que o Enter do aviso confirme um pedido de permissão por acidente.
- **Sem a skill instalada, ou com ela desatualizada, o quadro não abre conversa nova** e mostra o que fazer.
- **Task aberta fora do quadro** (você usando a skill `orq` numa sessão que o plugin não abriu) aparece no quadro, mas o aviso de decisão não é entregue sozinho: o cartão avisa, e você volta à sessão.

## Arquivos em cada projeto

```text
<projeto>/.claude/orq/
  quadro.orqboard               identifica o projeto; é o arquivo que a aba abre
  conversas/C-xxxxxx.json|.md   a sessão do orquestrador e o pedido que a abriu
  tasks/<task>/
    task.json                   título, pedido, critérios, estado, estratégia, fase
    eventos.jsonl               linha do tempo, uma linha por evento
    registro.md                 resumo escrito pelo orquestrador
    decisoes/D-001.json         uma decisão por arquivo, com a sua resposta
```

## Desenvolver

```bash
npm install          # TypeScript e tipos do Node, só para a verificação de tipos
npm run check        # tipos, manifesto, testes do registro e testes do worker
orca plugin dev reload ./plugin --json                       # depois de editar
orca plugin shot ./plugin --editor <arquivo .orqboard> --json # captura do quadro
orca plugin logs local.orquestrador
```

Os tipos da API do Orca ficam em `plugin/.orca/types/` e são gerados por `orca plugin types plugin`. A documentação da API sai de `orca skills get orca-plugin-authoring`.

## Créditos

O contrato do worker e a nota do brief foram adaptados da skill [alethe-orchestrate](https://github.com/Kc1t/alethe-orchestrate-skill) (MIT). As sete estratégias com workers vêm dos notebooks de `managed_agents` do [claude-cookbooks](https://github.com/anthropics/claude-cookbooks) da Anthropic, traduzidas para workers locais.
