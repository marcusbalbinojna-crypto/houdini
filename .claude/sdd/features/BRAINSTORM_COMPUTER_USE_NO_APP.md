# BRAINSTORM: computer use dentro do Houdini e a área "Tarefas"

> Fase 0. Mapeia o que o app já tem para as duas frentes, compara abordagens e lista as perguntas que só o Marcus
> responde. O DEFINE vem depois das respostas.

| Atributo | Valor |
|---|---|
| **Feature** | COMPUTER_USE_NO_APP (frente 1: computer use nas sessões; frente 2: Tarefas programadas) |
| **Data** | 09/12/2026 |
| **Autor** | Claude (worker de brainstorm da task `computer-use-e-tarefas-programadas-no-houdini-de`) |
| **Status** | Respondido pelo Marcus em 09/12/2026 (D-002 a D-009, seção "Respostas do Marcus"). Segue para o [DEFINE](./DEFINE_COMPUTER_USE_NO_APP.md) |
| **Vem de** | [PESQUISA_COMPUTER_USE](./PESQUISA_COMPUTER_USE.md) (caminho A) e o protótipo `prototipos/houdini-computer/` (commits `13c7ea9` a `8c3f25e`) |

Lido na branch `orq/computer-use-e-tarefas-programadas-no-houdini-de/brainstorm`, commit `8c3f25e`. Os caminhos de
código partem da raiz do repositório.

---

## 1. Pedido e o que já foi decidido

### 1.1 Pedido

1. **Computer use dentro do Houdini.** Levar o protótipo `prototipos/houdini-computer/` para o app: o MCP ligado nos
   terminais de agente, aprovação por app e por sessão na tela, o mouse real liberado pelo Marcus e o registro das
   ações.
2. **Área "Tarefas".** Atividades programadas, com horário (cron), criadas pelo Houdini. No horário, cada uma abre uma
   conversa ou um worker, que pode usar o computer use. Exemplo do Marcus: "todo dia às 8h abrir o Domínio e conferir
   X". Hoje o app não tem nenhum agendamento.

### 1.2 Já decidido

| Decisão | Fonte |
|---|---|
| Computer use é "o mesmo que o Orca usa" | `BRAINSTORM_ORQUESTRADOR_ETAPA2.md`, seções 2 e 3.7 |
| Caminho A: o `runtime.ps1` do Orca (MIT) dentro de um MCP próprio, o `houdini-computer` | `PESQUISA_COMPUTER_USE.md`, seção 5; protótipo feito em `prototipos/houdini-computer/` |
| Apps-alvo: Domínio, Excel e navegador (pergunta 1 da pesquisa) | brief desta task |
| Mouse real também, além do segundo plano (pergunta 2 da pesquisa) | brief desta task |
| O nome da área é **"Tarefas"** | brief desta task (escolha do Marcus) |
| O protótipo ganhou um modo captura (`screen_*`), que clica por coordenada da imagem e cola o texto pela área de transferência; é mais rápido que a árvore em app grande | `prototipos/houdini-computer/RESULTADO.md`, "Modo captura + mouse" e "Retrabalho"; `BATERIA.md`, cenário 7 |
| SSH saiu da etapa; contas de provedor seguem adiadas | `BRAINSTORM_ORQUESTRADOR_ETAPA2.md`, "Fora desta etapa"; memória `plano-ssh-computer-use-contas` |

As perguntas 3 a 8 da pesquisa (`PESQUISA_COMPUTER_USE.md`, seção 5) seguem abertas. As que mudam a entrega estão na
seção 5 deste documento, reescritas.

---

## 2. O que o app tem hoje e o que falta

### 2.1 Serve às duas frentes

| Peça | O que é hoje | Como serve | Onde |
|---|---|---|---|
| Linha do `claude` | `argumentosDoClaude` monta `--session-id`/`--resume`, `--settings`, `--disallowedTools` (só no orquestrador), os extras da preferência, `--model` e `--effort`. **Não há `--mcp-config`** | É aqui que o MCP entra, numa sessão por vez | `app/src/main/terminais/sessoesDoApp.ts:932-972` |
| Ambiente do terminal | Todo terminal recebe `ORQ_APP_CANAL`, `ORQ_APP_TERMINAL` (id `T-xxxxxxxx`), `ORQ_APP_FICHA` e `ORQ_APP_PAPEL`. O `ambienteLimpo` tira `CLAUDE_CODE_*`, `ORCA_*` e `ELECTRON_*` | O servidor MCP é filho do `claude` e herda isso: ele sabe de que terminal é e fala com o app pelo canal | `sessoesDoApp.ts:984-1000`; `app/src/main/terminais/gerente.ts:64-72`, `:177` |
| Ficha por terminal | Segredo de 24 bytes, novo a cada abertura. O canal recusa mensagem com ficha errada | Autentica o pedido de aprovação do MCP ao app | `app/src/main/canal/servidor.ts:47`, `:116-120` |
| Canal do app | Pipe nomeado com mensagens `gancho`, `statusline` e `worker`. Só a `worker` espera resposta | Modelo para um tipo novo (`computer`) que pede aprovação e espera o clique do Marcus | `app/src/main/canal/servidor.ts:38-75` |
| Ganchos | 12 eventos, entre eles PreToolUse, PermissionRequest e Notification. O `gancho.cjs` sai em até 300 ms e **nunca espera o app** | Bom para registrar e mostrar estado. **Não** serve para aprovar, porque não espera resposta | `app/src/shared/estadoPorGancho.ts:135-148`; `app/scripts/gancho.cjs:1-3`, `:767` |
| Trava dos workers | No PreToolUse de worker, `regraDoMcp` nega MCP pelo nome (Supabase e deploy do Coolify) | Dá para negar `mcp__houdini-computer__*` aos workers que não receberam o computer use | `app/scripts/gancho.cjs:72-79`, `:691-718` |
| Settings do worker | `enableAllProjectMcpServers: true` aprova o `.mcp.json` do projeto | Mostra que o worker já carrega MCP de projeto; o `houdini-computer` **não** pode vir por aí (seria de todos) | `app/src/main/terminais/ganchos.ts:94-103` |
| Catálogo de sessões | `RegistroDeSessao` com projeto, pasta, task, conversa, papel, modelo, effort, gasto e estado, em `sessoes.json` (até 200) | Lugar de guardar "computer use ligado" e "mouse liberado" por sessão | `app/src/main/terminais/catalogo.ts:13-70`, `:72`, `:92-99` |
| Abrir conversa por código | `novaConversa(projeto, pedido, anexos, gasto, ...)` grava o pedido, cria branch/worktree, registra a sessão e abre o orquestrador | É o que uma Tarefa chama no horário, se o disparo abrir um orquestrador | `sessoesDoApp.ts:2195-2238`; `app/src/main/estado.ts:1030-1059`; IPC `conversa.nova` em `app/src/main/ipc.ts:171-185` |
| Abrir sessão sem orquestrador | `abrirNovo({papel, ...})`, com papéis `conversa`, `orquestrador` e `worker` | Base de uma sessão simples para a Tarefa | `sessoesDoApp.ts:1090`; `catalogo.ts:9` |
| Bandeja | Fechar a janela só esconde o app; o menu tem Abrir, Reiniciar e Sair. Instância única | O app pode ficar o dia todo na bandeja, que é onde um agendador interno viveria | `app/src/main/bandeja.ts:95-142`; `app/src/main/index.ts:85`, `:1049`, `:1077` |
| Timer de negócio | Só a consulta de atualização (10 s depois de abrir, depois a cada 6 h) | Padrão de um `setInterval` no processo principal | `app/src/main/atualizacao/servico.ts:236-246` |
| Notificação do Windows | `new Notification(...)` para decisões e avisos | Avisar o início e o fim de uma Tarefa e pedir aprovação com o Marcus longe da janela | `app/src/main/index.ts:152`, `:855` |
| Protótipo `houdini-computer` | MCP stdio em Node puro, com 21 ferramentas: árvore em segundo plano (`runtime.ps1`, Orca MIT `2ff1e9c`) e modo captura (`tela.ps1`). Liberação do mouse por `HOUDINI_COMPUTER_MOUSE=1`, recusa de atalhos de sistema, alvos protegidos (o próprio terminal, o Houdini, gerenciadores de senha, apps elevados) e log JSONL por chamada. 23 testes com runtime falso | É o núcleo da frente 1 | `prototipos/houdini-computer/servidor.mjs:99-305`, `:455-483`, `:518-531`; `README.md:149-187`; `tela.ps1:106-121`, `:275-362` |

### 2.2 O que falta

**Frente 1, computer use:**
- **Ligar o MCP.** O `settings.json` do Claude Code não aceita `mcpServers`; o servidor só entra por `--mcp-config`
  (ou `.mcp.json`/`~/.claude.json`). Fonte: documentação do Claude Code, "Self-hosted environments configuration" e
  "CLI flags", via Context7 em 09/12/2026. Hoje a linha não tem `--mcp-config` (`sessoesDoApp.ts:932-972`); só a
  geração de títulos usa `--strict-mcp-config` (`app/src/main/terminais/titulos.ts:62`).
- **Aprovação na tela.** Não existe nenhuma: PermissionRequest só muda o estado para "esperando", e quem responde é o
  Marcus no próprio terminal (`estadoPorGancho.ts:1-3`, `:66-75`). O protótipo também não pede confirmação por ação,
  só a liberação por sessão e a instrução em texto (`servidor.mjs:522`).
- **Mouse liberado em tempo de uso.** No protótipo a liberação vem do ambiente, fixada quando o servidor sobe
  (`servidor.mjs:459-460`). No app, ela precisa ser ligada e desligada com a sessão viva.
- **Lista de apps para o `launch_app`.** O protótipo abre qualquer executável sem liberação, inclusive `powershell.exe`
  e `cmd.exe`. Só os gerenciadores de senha são bloqueados (`prototipos/houdini-computer/README.md:272-280`;
  `runtime.ps1:1850-1856`).
- **Registro na tela.** O protótipo grava `log/houdini-computer-<dia>.jsonl` ao lado do script (`servidor.mjs:477-483`).
  O app não tem registro de ferramenta por sessão: grava só o catálogo, o `eventos.jsonl` da task e o diário de avisos
  (`sessoesDoApp.ts:697-734`; `plugin/skill/orq/scripts/registro.mjs:124-128`; `app/src/main/terminais/diarioDosAvisos.ts:8-20`).
- **A trava não cobre MCP.** O `houdini.json` do modo escritório vale só para as ferramentas de arquivo e as regras de
  permissão do Claude Code (`app/src/main/escritorio/trava.ts:86-95`). Quem limita o computer use é o próprio servidor.
- **Domínio sem teste.** Não estava aberto nem no roteiro nem na bateria (`RESULTADO.md`, "Domínio";
  `BATERIA.md:123-126`). É o app que o Marcus mais quer.
- **Outros agentes.** O Codex recebe só `-m`, `-c model_reasoning_effort` e o pedido (`gerente.ts:98-121`). O OpenCode
  desliga a config do projeto e não tem chave de MCP (`app/src/main/terminais/opencode.ts:16-21`, `:101-126`). A
  sintaxe para passar um MCP por sessão a eles não foi conferida.

**Frente 2, Tarefas:**
- **Nenhum agendamento.** Não há cron, `node-cron`, `schtasks` nem Agendador de Tarefas em `app/src`. `ScheduleWakeup`
  aparece só como ferramenta **negada** aos agentes (`sessoesDoApp.ts:59`; `ganchos.ts:79`).
- **O app não abre com o Windows.** Não há `setLoginItemSettings` nem `openAtLogin` em `app/src`.
- **O serviço de terminais não serve de agendador:**
  - é um processo filho solto (`detached`, `unref`) que o app sobe (`app/src/main/terminais/servico/lancador.ts:211-223`);
  - sai sozinho 60 s depois de ficar sem terminal e sem cliente (`app/src/servico/protocolo.ts:27`, `:38-41`);
  - não sobrevive ao logoff nem ao reboot (`app/src/main/index.ts:1050-1052`);
  - só abre o que o app manda e não sabe abrir agente sozinho (`app/src/servico/servidor.ts:138-221`).
- **Nada de "Tarefa" na tela.** A palavra não aparece em `app/src/renderer`. "task" está no Quadro, no Fluxo, no painel
  da task e nos cartões (`app/src/renderer/src/telas/PainelDaTask.tsx:33-52`, `:551-605`; `Fluxo.tsx:105-137`;
  `Quadro.tsx:92`). O Kanban de projetos já resolveu um choque parecido: "No código o item se chama 'cartão', nunca
  'task'" (`app/src/shared/kanban.ts`, cabeçalho).
- **Sessão sem ninguém olhando.** O `claude` interativo para e espera quando pede permissão. A documentação do Claude
  Code prevê `claude -p ... --permission-prompts none` (v2.1.259+) para tarefa sem ninguém, e diz que as tarefas
  locais agendadas do Claude Desktop só disparam "com o app aberto e o computador acordado" (Context7,
  `code.claude.com/docs/en/headless` e `desktop-scheduled-tasks`, 09/12/2026).

---

## 3. Abordagens

### 3.1 Frente 1: computer use nas sessões

Em todas as abordagens: o `houdini-computer` vai para dentro do app (como recurso empacotado, com o aviso MIT em
`THIRD_PARTY_NOTICES.md`), roda com Claude Code primeiro, e só entra numa sessão em que o Marcus ligou.

#### A. MCP por sessão, com aprovação pelo canal do app (recomendada)

- **Como fica:**
  - Ao abrir ou retomar uma sessão com computer use ligado, o app grava um `--mcp-config` daquela sessão. Ele aponta
    para o `servidor.mjs` empacotado e leva no `env` o id do terminal.
  - O servidor é filho do `claude`, como no teste do modo captura (`RESULTADO.md`: `terminais.exe` → `claude.exe` →
    `node` → `servidor.mjs`).
  - Antes da primeira ação num app, o servidor manda ao canal uma mensagem nova, `computer`, com ficha, app e ação, e
    **espera** a resposta, como o tipo `worker` já faz (`canal/servidor.ts:67`).
  - O app mostra um cartão "Permitir *Excel* nesta sessão / Negar" e dispara uma notificação do Windows. A resposta
    vale até a sessão fechar.
  - O mouse real é outra pergunta ao app, feita a cada ação do grupo real (resposta em cache no servidor): o servidor
    deixa de ler `HOUDINI_COMPUTER_MOUSE` do ambiente.
  - Cada chamada vai ao canal, além do JSONL, e aparece no painel da sessão.
- **Prós:**
  - O servidor é quem sabe o alvo de verdade (a janela sob a coordenada, o app do `element_index`), então a aprovação
    por app é exata.
  - Liga e desliga o mouse sem reabrir a sessão.
  - Reaproveita ficha, canal e notificação que já existem.
  - Funciona igual no modo app e no serviço de terminais, porque o canal passa pelos dois (`app/src/servico/canal.ts:1-11`).
- **Contras:**
  - Tipo novo no canal e no serviço (capacidade nova, como a `canal` da onda 2).
  - Com o app fechado e o serviço vivo, a aprovação fica esperando, como o `worker` hoje (até 50 s,
    `protocolo.ts:178-181`). O servidor precisa negar com uma mensagem clara.
  - O `--mcp-config` sem `--strict-mcp-config` soma aos MCP do Marcus. É o que se quer, mas nomes iguais podem colidir.
- **Esforço:** M.

#### B. MCP por sessão, com aprovação pelo gancho PreToolUse

- **Como fica:** o MCP entra igual, mas quem decide é o `gancho.cjs`, devolvendo `allow`/`deny` para
  `mcp__houdini-computer__*` conforme uma lista que o app grava em arquivo.
- **Prós:** sem tipo novo no canal; a regra mora junto da trava dos workers (`gancho.cjs:691-718`).
- **Contras:**
  - O gancho sai em até 300 ms e não espera o app (`gancho.cjs:1-3`), então não dá para perguntar ao Marcus na hora.
    Só serviria com lista fixa.
  - O gancho vê os argumentos, não o alvo. Um `screen_click(x, y)` não diz em que app cai.
  - Se o gancho falhar, a ação passa (`gancho.cjs`, comportamento atual da trava).
- **Esforço:** P, mas não entrega "aprovar na tela".

#### C. Comando de shell, como o Orca (`houdini computer ...`) ensinado por skill

- **Como fica:** um CLI que fala com o app pelo canal, chamado pelo Bash do agente, como o `orca computer`
  (`PESQUISA_COMPUTER_USE.md`, 1.4).
- **Prós:** vale para qualquer agente com shell (Codex, agy, OpenCode) sem configurar MCP em cada um.
- **Contras:**
  - Cada chamada passa pela aprovação de shell do agente; no modo escritório ainda pode pedir "sim".
  - Captura em imagem pelo shell não chega ao modelo como imagem: o agente teria de ler o arquivo, o que custa uma
    chamada a mais por passo.
  - Mais superfície no shell, que a trava já declara não segurar (`trava.ts:86-95`).
- **Esforço:** M.

**Recomendada: A.** É a única que entrega a aprovação por app na tela e o mouse liberado com a sessão viva. C pode
voltar depois, só para Codex/OpenCode, se o Marcus quiser computer use neles.

### 3.2 Frente 2: Tarefas programadas

#### A. Agendador dentro do app, que roda com o Houdini aberto ou na bandeja (recomendada)

- **Como fica:**
  - Tela nova "Tarefas" lista as Tarefas programadas. Cada uma tem nome, pedido, projeto (a pasta de trabalho da
    sessão), horário (cron de 5 campos com atalhos "todo dia às", "dias úteis às"), agente e, se usar computer use, a
    lista de apps e o nível (seção 4).
  - As Tarefas ficam na pasta de dados (`%APPDATA%\orquestrador-app\tarefas.json`, ao lado de `sessoes.json`), porque
    podem não pertencer a um projeto com git (o Domínio, por exemplo).
  - Um relógio no processo principal (o padrão de `atualizacao/servico.ts:236-246`) confere a cada minuto. No horário,
    abre a sessão da Tarefa pelo mesmo caminho de `novaConversa`/`abrirNovo`.
  - Cada disparo vira uma **execução** com início, fim, resultado (feito, falhou, pulada e por quê) e o link para a
    sessão.
  - Opção "Abrir o Houdini com o Windows" (login item, minimizado na bandeja) para o relógio estar de pé às 8h.
- **Prós:**
  - Tudo num processo que já está vivo o dia todo na bandeja (`bandeja.ts:133-142`).
  - A aprovação e o registro da frente 1 valem igual: a sessão da Tarefa é uma sessão do app.
  - Nada instalado no Windows além do login item.
- **Contras:**
  - Com o app fechado (Sair), o PC desligado ou o usuário deslogado, a Tarefa não roda. Precisa de regra para
    Tarefa perdida (pergunta 5).
  - Não acorda o PC da suspensão.
- **Esforço:** M.

#### B. Agendador do Windows (`schtasks`) que chama o Houdini

- **Como fica:** cada Tarefa vira uma tarefa do Agendador do Windows, no usuário do Marcus, que roda
  `Houdini.exe --tarefa <id>`. A instância única encaminha o pedido ao app aberto, ou abre o app
  (`index.ts:85`, `:1077`).
- **Prós:** roda com o app fechado; pode acordar o PC da suspensão (wake timer); o Windows guarda o histórico.
- **Contras:**
  - Duas fontes da verdade (o `tarefas.json` e o Agendador), que precisam ficar iguais. Editar no Agendador quebra o
    app.
  - O computer use precisa da sessão do Windows aberta e desbloqueada de qualquer jeito: com a tela bloqueada, a
    entrada e a captura vão para a área de trabalho segura (hipótese a confirmar no protótipo, seção 4). Rodar com o
    app fechado não ganha muito.
  - Mais uma coisa a desfazer na desinstalação e no modo escritório (uma tarefa por usuário do Windows).
- **Esforço:** M a G.

#### C. Usar os agendadores do próprio Claude Code

- **Como fica:** a Tarefa vira um `CronCreate` durável (`.claude/scheduled_tasks.json`), uma tarefa local do Claude
  Desktop ou uma rotina na nuvem.
- **Prós:** nada de relógio no Houdini.
- **Contras:**
  - `CronCreate` é da sessão; o modo durável "não está disponível em toda sessão" e o app hoje nega `ScheduleWakeup` aos
    agentes (`sessoesDoApp.ts:59`).
  - A tarefa local do Desktop exige o Claude Desktop aberto, e não o Houdini, então não passa pela aprovação nem pelo
    registro do Houdini.
  - A rotina na nuvem não alcança o PC, então não tem computer use.
  - Fonte: Context7, `code.claude.com/docs/en/scheduled-tasks`, `desktop-scheduled-tasks` e `agent-sdk/typescript`
    (CronCreate), 09/12/2026.
- **Esforço:** P, mas não entrega o pedido.

**Recomendada: A, com "Abrir o Houdini com o Windows".** B só se o Marcus quiser que a Tarefa rode com o app fechado
(pergunta 4).

### 3.3 Tarefa e task: como convivem sem confundir

| Onde | Tarefa (programada) | task (do quadro) |
|---|---|---|
| Na tela | Área **Tarefas** (Ctrl+4), com a lista, o próximo horário e o histórico de **execuções** | Quadro, Fluxo e painel da task, como hoje |
| No código e no disco | `programada`/`TarefaProgramada`, `tarefas.json`, execução = `disparo`. Nunca `task` | `task`, `.claude/orq/tasks/<id>`, como hoje |
| Ligação entre as duas | Se o disparo abre um orquestrador (pergunta 6), a task que ele criar leva `origem: "tarefa:<id>"` e o cartão mostra "aberta pela Tarefa *Conferir o Domínio*" | A task não vira Tarefa nem o contrário |
| Kanban de projetos | Não muda: cartão continua "cartão" (`kanban.ts`) | Idem |

Regra de texto na tela: "Tarefa" sempre com maiúscula e só para a programada; nenhum rótulo novo traduz "task" para
"tarefa". A palavra "agendar" no texto do Marcus para o orquestrador ("agenda isso todo dia") é o gatilho para propor
uma Tarefa (pergunta 8).

---

## 4. Segurança

### 4.1 Comum às duas frentes

| Risco | Achado | Proposta |
|---|---|---|
| `launch_app` abre qualquer programa | Abre `powershell.exe`, `cmd.exe` ou um `.exe` gravado pelo agente, sem liberação (`README.md:272-280`; `runtime.ps1:1850-1856`). Passa por fora da trava de shell dos workers e do "sim" do modo escritório | **Lista de apps permitidos obrigatória**: a da sessão (os aprovados) ou a da Tarefa. Fora dela, recusa sem chegar ao runtime. Lista negada fixa, que nenhuma aprovação libera: shells e intérpretes (`powershell`, `pwsh`, `cmd`, `wscript`, `cscript`, `mshta`, `node`, `python`), Editor do Registro, Agendador do Windows, `Houdini` e terminais |
| Teclas da pessoa caem na janela do agente | Na bateria, a Calculadora deu 88.963 em vez de 963, com dois "1" a mais, provavelmente digitados pelo Marcus quando a janela subiu. O `tela.ps1` protege o lado do agente, não o da pessoa (`BATERIA.md:87-91`, `:233-236`) | Com o Marcus no PC: faixa "o agente está usando o mouse" na tela, conferência por captura depois de cada ação que muda algo (já é a regra do protótipo) e, a testar, **pausar a ação** quando houver entrada da pessoa nos últimos 2 s (`GetLastInputInfo`). Com o Marcus longe, o risco some |
| Agente toma o mouse sem o Marcus saber | Liberação hoje por ambiente, fixa (`servidor.mjs:459-460`) | Mouse real só com liberação do Marcus na tela (pergunta 1). Botão **Parar o computer use** na sessão e no menu da bandeja, que derruba a liberação na hora |
| Duas sessões no mesmo mouse | Nenhum controle | Uma sessão com o grupo real por vez (como o Claude Code faz no macOS). A segunda espera ou é recusada com o motivo |
| Prompt injection pela tela | Texto numa página ou num e-mail que manda o agente fazer algo | Manter "nunca enviar, comprar, apagar nem salvar sem pedido explícito" (`servidor.mjs:530`); registrar cada ação; atalhos de sistema seguem recusados (`servidor.mjs:39-69`) |
| Senhas e dados sensíveis | O runtime troca campos sensíveis por `[redacted]` e bloqueia gerenciadores de senha (`README.md:182-183`) | Manter. Não gravar capturas no registro por padrão; gravar só a lista de ações |
| Agentes fora da trava | Codex e OpenCode sem MCP do app hoje | Primeira entrega só no Claude Code. Workers sem computer use ganham `mcp__houdini-computer__*` negado em `regraDoMcp` (`gancho.cjs:72-79`) |

### 4.2 Tarefa programada com o Marcus longe do PC

A aprovação na tela não serve aqui: não há ninguém para clicar. Proposta:

1. **Tudo é decidido ao criar a Tarefa, com o Marcus presente:** a lista de apps (o `launch_app` só abre esses e as
   ações só valem neles), se o mouse real vale e o nível (pergunta 7). Na execução, nada além disso é aprovado. O que
   pedir mais vira "precisa de você" e a sessão para.
2. **Nível padrão: só ler e avisar.** Captura, árvore, `list_*`, o `launch_app` da lista e a navegação necessária
   para chegar à tela (cliques e Enter). Nada de digitar dados, salvar, enviar ou fechar sem salvar. "Conferir X no
   Domínio" cabe aqui.
3. **Permissões do agente sem ninguém olhando:** a sessão da Tarefa abre com as ferramentas do `houdini-computer`
   pré-aprovadas por `--allowedTools` e sem bypass. Qualquer outro pedido de permissão faz a execução terminar como
   "precisa de você", sem esperar para sempre. Se a sessão for headless (`-p`), `--permission-prompts none` faz isso
   sozinho (Context7, `headless`).
4. **Tempo máximo por execução** (30 min, por exemplo). Ao estourar, o app encerra a sessão e registra.
5. **Tela bloqueada, sessão fechada ou PC suspenso:** a execução é pulada com o motivo, nunca forçada. O Houdini não
   desliga a tela de bloqueio nem guarda senha do Windows. **A confirmar no protótipo:** o que `PrintWindow`, `BitBlt` e
   `SendInput` fazem com a estação bloqueada. A expectativa é captura preta e entrada descartada.
6. **Login em sistema (Domínio, sites):** a Tarefa nunca digita senha. Se o app pedir login, a execução termina como
   "precisa de você". Não guardar credenciais na Tarefa.
7. **Outra sessão usando o mouse no horário:** a Tarefa espera alguns minutos e depois é pulada, para não brigar com o
   Marcus nem com outro agente.
8. **Resultado:** notificação do Windows no fim ("Conferir o Domínio: feito / precisa de você / pulada"), e o
   histórico de execuções na tela Tarefas, com o registro das ações.
9. **Modo escritório:** as Tarefas ficam por usuário do Windows (na pasta de dados de cada um) e só rodam na pasta
   dessa pessoa. A trava não cobre MCP, então a lista de apps da Tarefa é a única cerca do computer use ali.

---

## 5. Perguntas para o Marcus

Cada pergunta se entende sozinha. A recomendação vem marcada. Todas respondidas em 09/12/2026; as respostas estão
na seção seguinte e valem sobre o texto das perguntas.

1. **Como o mouse e o teclado reais (o agente clicando e digitando como uma pessoa, tomando a tela) são liberados numa
   conversa do Houdini?** O modo que não toma o mouse (pela acessibilidade) vale sempre que o computer use está ligado.
   - (a) Botão "Liberar mouse" na conversa, que vale até ela fechar ou até você clicar em Parar. **(recomendado)**
   - (b) Junto com a aprovação de cada app: ao permitir o Excel, você escolhe "com mouse" ou "sem mouse".
   - (c) Sempre liberado nas conversas em que o computer use está ligado.

2. **Quem pode usar o computer use nas sessões do Houdini?**
   - (a) Só as conversas e os orquestradores em que você liga o computer use, e as Tarefas programadas. Workers não.
     **(recomendado)**
   - (b) Como (a), e também os workers que o orquestrador abrir para uma task em que você ligou o computer use.
   - (c) Todas as sessões do Claude Code, sem precisar ligar.
   - (d) Como (a), e também o Codex e o OpenCode (fica para uma segunda entrega, porque cada um configura MCP de um
     jeito).

3. **Como você aprova os apps que o agente pode controlar?**
   - (a) Por app e por conversa, num cartão do Houdini ("Permitir Excel nesta conversa / Negar"), com a opção "Sempre
     permitir este app", que vai para uma lista nas Preferências. **(recomendado)**
   - (b) Só por app e por conversa; nunca fica salvo.
   - (c) Só a lista fixa das Preferências; app fora da lista é recusado sem perguntar.

4. **Quando uma Tarefa programada pode rodar?**
   - (a) Com o Houdini aberto ou na bandeja, e o Houdini passa a abrir sozinho com o Windows, minimizado. **(recomendado)**
   - (b) Como (a), sem abrir com o Windows: se você não abriu o Houdini, a Tarefa não roda.
   - (c) Também com o Houdini fechado: o Agendador do Windows abre o Houdini no horário (e pode acordar o PC da
     suspensão).

5. **Uma Tarefa perdeu o horário (PC desligado, Houdini fechado ou tela bloqueada às 8h). O que acontece?**
   - (a) Roda assim que puder, se ainda for o mesmo dia, e avisa que rodou atrasada. **(recomendado)**
   - (b) Pula e avisa que foi pulada.
   - (c) Roda sempre que puder, mesmo dias depois, uma vez só.

6. **O que uma Tarefa abre no horário?**
   - (a) Uma sessão simples do Claude Code com o pedido da Tarefa, sem orquestrador e sem task no quadro. O resultado
     fica no histórico da Tarefa. **(recomendado: mais barato e previsível para "abrir e conferir")**
   - (b) Uma conversa com orquestrador, como a Nova conversa: vira task no quadro e pode abrir workers.
   - (c) Você escolhe (a) ou (b) em cada Tarefa.

7. **Com você longe do PC, o que uma Tarefa com computer use pode fazer sozinha?** Os apps são sempre só os da lista
   que você aprovou ao criar a Tarefa, e ela nunca digita senha.
   - (a) Só olhar e avisar: abrir o app, navegar até a tela, ler e mandar o resultado. Nada de digitar dados, salvar
     nem enviar. **(recomendado para começar)**
   - (b) Olhar e preencher dados nos apps da lista, mas parar e pedir a você antes de salvar, enviar ou apagar.
   - (c) Tudo o que o pedido da Tarefa descrever, inclusive salvar e enviar.

8. **Quem cria as Tarefas programadas?**
   - (a) Você, na tela Tarefas, e o orquestrador também propõe, quando você pede "todo dia faça X" numa conversa: a
     proposta vira um cartão que você confirma. **(recomendado)**
   - (b) Só você, na tela Tarefas.
   - (c) Você e o orquestrador, sem cartão de confirmação.

Fora das perguntas, com proposta adotada salvo objeção: capturas não vão para o registro (só a lista de ações); o
navegador é controlado pelo computer use como os outros apps, e Playwright MCP ou Claude in Chrome ficam para depois
(`RESULTADO.md`, "Navegador"); nada de dependência externa (o Cua Driver da pesquisa sai).

---

## Respostas do Marcus (09/12/2026)

Fonte: `.claude/orq/tasks/computer-use-e-tarefas-programadas-no-houdini-de/respostas.md`.

| Pergunta | Decisão | Resposta | Muda o quê |
|---|---|---|---|
| 1. Liberação do mouse real | D-002 | (c) **Sempre liberado** nas conversas com computer use ligado (não o botão recomendado) | Sai o botão "Liberar mouse". Ligar o computer use já libera o grupo real. O botão **Parar o computer use** fica, como freio |
| 2. Quem usa | D-003 | (b) Conversas e orquestradores em que ele liga, as Tarefas programadas **e os workers de uma task com computer use ligado** | Os workers da task de uma conversa com computer use recebem o MCP. A aprovação de apps vale para a conversa inteira (orquestrador e workers). "Uma sessão com entrada real por vez" vira obrigatória, porque há paralelo |
| 3. Aprovação de apps | D-004 | (a) Cartão por app e por conversa (Permitir/Negar), com "Sempre permitir este app" nas Preferências (recomendado) | Como proposto |
| 4. Quando a Tarefa roda | D-005 | (a) Houdini aberto ou na bandeja, e o Houdini abre com o Windows, minimizado (recomendado) | Como proposto: agendador no app (abordagem 3.2 A) e login item |
| 5. Horário perdido | D-006 | (a) Roda assim que puder, se ainda for o mesmo dia, e avisa que atrasou (recomendado) | Como proposto |
| 6. O que a Tarefa abre | D-007 | (a) Sessão simples do Claude Code, sem orquestrador nem task; resultado no histórico da Tarefa (recomendado) | Como proposto. A ligação Tarefa → task da seção 3.3 (`origem: "tarefa:<id>"`) sai |
| 7. O que a Tarefa faz sozinha | D-008 | (c) **Tudo o que o pedido descrever, inclusive salvar e enviar** (não o "só olhar" recomendado) | Sai o campo "nível" da Tarefa. O pedido da Tarefa é o "pedido explícito" que libera salvar e enviar. As travas fixas abaixo continuam valendo |
| 8. Quem cria Tarefas | D-009 | (a) Ele na tela Tarefas, e o orquestrador propõe com cartão quando ele pede "todo dia faça X" (recomendado) | Como proposto |

Os itens fora das perguntas (capturas fora do registro, navegador pelo computer use, nenhuma dependência externa)
foram adotados sem objeção.

**Travas fixas.** D-002 e D-008 ampliam o alcance, então estas travas valem em qualquer configuração e nenhuma
preferência as desliga:
- apps só da lista aprovada;
- lista negada de shells, intérpretes e Registro no `launch_app`;
- nunca digitar senha;
- atalhos de sistema só com uma segunda liberação;
- tempo máximo por execução;
- pular a Tarefa com a tela bloqueada;
- registro de cada ação;
- o Houdini nunca recebe clique nem tecla.

Elas viram requisitos no DEFINE, seção "Travas fixas".

---

## 6. Quebra em unidades (ajustada às respostas)

Unidade é fatia vertical que o Marcus confere com dado real. A quebra final, com os requisitos de cada unidade, está
no [DEFINE](./DEFINE_COMPUTER_USE_NO_APP.md).

| # | Unidade | O que entrega e como o Marcus confere | Depende de | Paralela com | Risco |
|---|---|---|---|---|---|
| U0 | Prova do Domínio | Rodada **só de leitura** do protótipo com o Domínio aberto pelo Marcus. Mede árvore ou captura, tempo e tokens, e confere se o Domínio roda elevado, se a tela de login expõe o campo de senha como senha, e o que a captura e a entrada fazem com a tela bloqueada. Vira premissa do DESIGN | Marcus abrir o Domínio | todas | Domínio como administrador: o UIPI recusa a entrada |
| U1 | Computer use ligado numa conversa | Servidor empacotado no app. `--mcp-config` na abertura e na retomada da sessão com computer use, já com o grupo real liberado (D-002) e as travas fixas no servidor. Registro das ações no painel da sessão e botão Parar. O Marcus liga numa conversa, pede "some 2+2 na Calculadora" e vê as ações no painel | nada | U3 | `--mcp-config` somado aos MCP do Marcus; `.ps1` no instalador sem o Defender reclamar |
| U2 | Aprovação por app e workers | Tipo `computer` no canal (app e serviço). Cartão Permitir/Negar com notificação e "Sempre permitir" (D-004). Aprovação por conversa, valendo para o orquestrador e os workers da task (D-003). Uma sessão com entrada real por vez. Workers de conversa sem computer use com o MCP negado. O Marcus aprova o Excel, nega o Bloco de Notas, vê um worker usar o Excel já aprovado e para no meio | U1 | U3 | aprovação com o app fechado e o serviço vivo; fila de entrada real entre workers |
| U3 | Tarefas sem computer use | Tela Tarefas (criar, editar, pausar, rodar agora), `tarefas.json` e relógio no processo principal. O disparo abre uma sessão simples (D-007). Execuções com resultado, notificação, horário perdido no mesmo dia (D-006) e "Abrir com o Windows" (D-005). O Marcus cria "todo dia às 8h listar os arquivos novos em Downloads", fecha a janela e confere o histórico | nada | U1, U2 | sessão parada em pedido de permissão sem ninguém; "Tarefa" × "task" na tela |
| U4 | Tarefa com computer use | Lista de apps da Tarefa como única aprovação (sem cartão na execução), `--allowedTools=mcp__houdini-computer__*`, tempo máximo, pular com a tela bloqueada, espera pelo mouse ocupado e "precisa de você". Faz tudo o que o pedido descreve (D-008). O Marcus agenda "abrir o Domínio e conferir X" para daqui a 5 min, sai do PC e confere | U2, U3, U0 | U5 | Domínio (U0); tela bloqueada |
| U5 | Orquestrador propõe Tarefa | Comando no canal e na skill `orq` para propor uma Tarefa, que vira cartão "Confirmar a Tarefa" (D-009). Junto, o texto da skill sobre quando usar o computer use nos workers (D-003) | U3 (e U2 para o texto do computer use) | U4 | confundir com o cartão "Confirmar a task" |

**Formato:** um DEFINE só, para as duas frentes, e um DESIGN em ondas:
- onda 1: U1 e U2;
- onda 2: U3;
- onda 3: U4.

U5 vai por `/slice` depois de U3 integrada. U0 é uma rodada do protótipo e pode ir já. Build no Opus 5.5.

**Premissas:**

| # | Premissa | Como conferir | Situação |
|---|---|---|---|
| P1 | O Domínio expõe árvore ou aceita a captura, e não roda elevado | U0 | aberta |
| P2 | Com a estação bloqueada, a captura sai preta e a entrada é descartada, sem erro silencioso | U0, no protótipo | aberta |
| P3 | `--mcp-config` precisa ir de novo na retomada | Documentação do Claude Code | **Confirmada**: "Flags to pass again when you resume" lista `--mcp-config`, `--allowedTools` e `--settings` (Context7, `code.claude.com/docs/en/sessions`, 09/12/2026) |
| P4 | `--allowedTools` com `mcp__houdini-computer__*` pré-aprova todas as ferramentas do servidor | Documentação do Claude Code | **Confirmada**: "`mcp__<server>__*` matches every tool from the server" (Context7, `code.claude.com/docs/en/permissions`, 09/12/2026) |
| P5 | Um pedido de permissão parado numa sessão sem ninguém é detectado (gancho `PermissionRequest` → estado "esperando") | `estadoPorGancho.ts:66-75` e um teste | aberta (código lido) |
| P6 | `AllowSetForegroundWindow` a partir do clique em Permitir no Houdini ajuda o grupo `real_*` | Protótipo | aberta |

## Não conferido

- A sintaxe para passar um MCP por sessão ao Codex (`-c mcp_servers...`) e ao OpenCode (chave `mcp` no
  `OPENCODE_CONFIG_CONTENT`).
- O comportamento real de captura e entrada com a tela bloqueada (P2).
- Se o login item do Electron (`setLoginItemSettings`) funciona com o instalador atual sem mudança no
  `electron-builder.yml`.
