# DEFINE: Ajustes da orquestração, U1 e U2 (gate dos workers e segredos; custo gravado ao concluir)

> Nas sessões de worker do Claude abertas pelo app, uma lista fechada de ações irreversíveis (push, merge, rebase, migration, deploy) volta negada com "suba ao orquestrador", em qualquer modo de permissão e mesmo com as regras `allow` do Marcus, e a leitura dos arquivos de segredo também volta negada. Ao concluir uma task no app, o custo e os tokens dela (os mesmos do painel naquele momento) ficam no evento de conclusão e numa linha do `registro.md`. Unidades U1 e U2 do [BRAINSTORM_AJUSTES_ORQUESTRACAO](./BRAINSTORM_AJUSTES_ORQUESTRACAO.md); U3 a U6 seguem por `/slice`.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | AJUSTES_ORQUESTRACAO |
| **Data** | 26/11/2026 |
| **Autor** | Claude (worker da task `aplicar-as-recomendacoes-da-pesquisa-de-orquestr`) |
| **Origem** | [BRAINSTORM_AJUSTES_ORQUESTRACAO](./BRAINSTORM_AJUSTES_ORQUESTRACAO.md), unidades U1 (R1, R7) e U2 (R3); decisões D-002 (P1 a P9) e D-003 (ajustes da quebra), de 25/11/2026, em `.claude/orq/tasks/aplicar-as-recomendacoes-da-pesquisa-de-orquestr/decisoes-consolidadas.md`; premissas conferidas em `premissas.md`, na mesma pasta |
| **Vem de** | [TRACKER_DE_USO](./DEFINE_TRACKER_DE_USO.md) (total por task, `ConsumoDaTask`), [ORQUESTRADOR_SAIR_DO_ORCA](./DEFINE_ORQUESTRADOR_SAIR_DO_ORCA.md) (canal e `worker abrir`), [SUBAGENTES_NO_FLUXO](./DEFINE_SUBAGENTES_NO_FLUXO.md) (`gancho.cjs`) |
| **Status** | ✅ Completo (desenhado: [DESIGN_AJUSTES_ORQUESTRACAO](./DESIGN_AJUSTES_ORQUESTRACAO.md)); as 4 perguntas abertas foram respondidas na D-004, e a D-005 e a D-006 ajustaram as listas |
| **Clarity Score** | 14/15 |

---

## Problema

1. **Os limites do worker são só texto.** O contrato do worker diz "não faça commit fora da sua branch, push, merge, deploy nem migration" (`plugin/skill/orq/references/contrato-worker.md:35`), mas nada impede. O `~/.claude/settings.json` do Marcus tem 816 regras `allow`, entre elas `Bash(git push *)`, `Bash(git merge *)`, `Bash(npx supabase *)`, `mcp__supabase__apply_migration` e `mcp__supabase__deploy_edge_function`, e nenhuma `deny` (premissa 1). No modo `auto`, o mais comum nas transcrições (premissa 14), as regras `allow` estreitas valem antes do classificador; no `bypass`, nada pergunta. Ou seja, um worker do app faz push, merge e migration sem nenhum pedido de permissão.
2. **O gancho do app não decide nada.** `app/scripts/gancho.cjs:6-7` só repassa o evento ao canal e sai com 0 em até 300 ms, sem escrever no stdout. Todas as sessões do Claude abertas pelo app (orquestrador, conversa e worker) recebem o mesmo `--settings` (`app/src/main/index.ts:164`, `app/src/main/terminais/sessoesDoApp.ts:546`), e o processo do gancho só recebe `ORQ_APP_CANAL`, `ORQ_APP_TERMINAL` e `ORQ_APP_FICHA` (`sessoesDoApp.ts:574`): nada distingue a sessão de worker (premissa 4).
3. **Um worker lê segredo sem barreira.** `.env*`, `~/.ssh/**`, `~/.codex/auth.json`, `~/.claude/.credentials.json` e o `~/.claude/settings.json`, cujas regras `allow` guardam credenciais literais copiadas de comandos aprovados (premissa 5).
4. **O custo da task some quando ela fecha.** O tracker soma o consumo por task no processo do app (`app/src/main/uso/servico.ts:583-724`), mas `task concluir` (`plugin/skill/orq/scripts/registro.mjs:795-803`) grava só `estado` e o evento `task-concluida`, e o script não tem como ler o número: o canal só tem comandos de worker (`app/src/main/canal/workers.ts:412-424`) e o `uso.json` não guarda o total por task (premissa 8). Dias depois, o Marcus não acha quanto a task custou sem abrir o app, e o painel mostra o valor de agora, não o da conclusão.
5. **O README diz um modo que não é o real.** `README.md:84` diz que as sessões abrem "hoje 'bypass permissions'"; o app não força modo nenhum (`README.md:80`), e `auto` domina nas transcrições (premissa 14).

## Usuários

| Usuário | Papel | Dor |
|---|---|---|
| Marcus | Aprova push, merge, migration e deploy por decisão; acompanha custo | Confia no prompt para não ter push ou migration por engano; não acha o custo de uma task concluída |
| Orquestrador (skill `orq`, num terminal do app) | Integra (merge pré-autorizado ou por decisão) e conclui a task | Não tem como gravar o custo; depende de o worker obedecer o texto do brief |
| Worker do Claude aberto pelo app | Executa o brief | Pode fazer, por acidente ou por seguir um passo de skill, uma ação que era do orquestrador |

---

## Objetivos

| Prioridade | Objetivo |
|---|---|
| **MUST** | U1: num worker do Claude aberto pelo app, cada ação da lista fechada (seção "Gate: lista fechada") volta negada com a mensagem fixa, em qualquer modo de permissão e com as regras `allow` atuais |
| **MUST** | U1: no mesmo worker, a leitura dos arquivos da lista de segredos (seção "Segredos") volta negada pela ferramenta Read e pelos comandos que o Claude Code reconhece como leitura |
| **MUST** | U1: orquestrador, conversa e terminais de fora do app não mudam (P1) |
| **MUST** | U1: o resto do gancho continua igual (estado, subagentes, Fluxo, statusline); qualquer erro do próprio gancho deixa a ação passar (D-003) |
| **MUST** | U2: `task concluir` num terminal do app grava o consumo da task no evento `task-concluida` e numa linha do `registro.md`, igual ao do painel naquele momento, com a marca "parcial" quando o tracker não leu tudo |
| **MUST** | U2: fora do app, ou com o app sem responder, a conclusão acontece como hoje, sem erro |
| **SHOULD** | U1: `README.md:84` descreve o modo real e o gate |
| **SHOULD** | U2: `SKILL.md`, passo "6. Fechar", diz que o consumo é gravado sozinho e o que fazer com o `aviso` |

---

## U1: gate dos workers e segredos

### Quem fica sob o gate (P1)

- **Sob o gate:** sessões do Claude Code abertas pelo app com papel `worker`, na abertura e na retomada (worker retomado depois do build passa a ter o gate; worker já aberto antes do build, não, até ser retomado). Os subagentes de um worker ficam sob o gate também, porque as chamadas de ferramenta deles passam pelo mesmo gancho `PreToolUse` (eventos com `agent_id`).
- **Fora do gate:** o orquestrador, a conversa sem orquestrador, sessões trazidas do Orca que não sejam worker, terminais de fora do app e workers do Codex e do Antigravity (não carregam ganchos nem permissões do Claude Code, premissa 6). Orquestrador e conversa seguem só com a instrução da skill.

### Gate: lista fechada de ações negadas (P2, P3, P4)

Vale para as ferramentas `Bash` e `PowerShell` (o comando em `tool_input.command`) e para as ferramentas MCP pelo nome. Cada linha tem um rótulo, que entra na mensagem.

| # | Rótulo | O que é negado | Decisão |
|---|---|---|---|
| G1 | `git push` | o subcomando `push` do git, com quaisquer opções globais antes dele (`git -C <pasta> push`, `git -c k=v push`, `git --no-pager push`) | R1 |
| G2 | `git merge` | o subcomando `merge`, inclusive `git merge <base>` na própria branch e `git merge --abort` | P4 |
| G3 | `git rebase` | o subcomando `rebase`, em qualquer forma | P4 |
| G4 | `supabase db push` | `supabase db push`, com o executável direto ou por `npx`/`npx -y`/`pnpm dlx`/`pnpm exec`/`yarn`/`bunx` | P2 |
| G5 | `supabase functions deploy` | `supabase functions deploy`, nas mesmas formas de G4 | P2 |
| G6 | deploy na Vercel | `vercel` que publica, nas mesmas formas de G4: sem nenhum argumento que não seja opção (`vercel`, `vercel --yes`, `vercel --prod`), com `deploy` ou com um caminho (`./dist`, `apps/site`) como primeiro argumento, com ou sem `--prod`. O `--prod` só conta nesses casos: em outro subcomando (`vercel env ls --prod`) passa. Só `--version`/`-v` e `--help`/`-h` sozinhos passam | P2, D-005 |
| G7 | script de deploy | `npm run deploy`, `pnpm run deploy`, `yarn run deploy`, `yarn deploy`, `bun run deploy` e os mesmos com `deploy:<algo>` (por exemplo `npm run deploy:prod`); e executar um arquivo `deploy.sh` (`./deploy.sh`, `scripts/deploy.sh`, `bash deploy.sh`, `sh deploy.sh`) | P2 |
| G8 | migration do Supabase por MCP | a ferramenta `apply_migration` nos três prefixos: `mcp__supabase__`, `mcp__plugin_supabase_supabase__` e `mcp__claude_ai_Supabase__` | P3 |
| G9 | deploy de função do Supabase por MCP | a ferramenta `deploy_edge_function` nos mesmos três prefixos | P3 |
| G10 | deploy no Coolify por MCP | ferramenta do servidor `coolify` (`mcp__coolify__…`) que dispara deploy: o nome contém `deploy` e não começa com um verbo de leitura (`list`, `get`, `show`, `describe`, `search`, `find`, `read`, `fetch`, `view`) nem com `cancel`, em `snake_case` ou `camelCase`. `list_deployments`, `get_deployment` e `cancel_deployment` passam. Os nomes reais das ferramentas não foram conferidos (A-007) | P2, premissa 7, D-005 |
| G11 | `git pull` | o subcomando `pull` do git, nas formas de G1 (faz `merge` ou `rebase` por outro nome) | D-004 (1) |
| G12 | `gh pr merge` | `gh pr merge`, também com `-R`/`--repo` antes de `pr` | D-004 (2) |
| G13 | `gh pr create` | `gh pr create`, nas formas de G12 | D-004 (2) |
| G14 | branch do Supabase por MCP | as ferramentas `merge_branch`, `reset_branch` e `rebase_branch` (D-004) e `create_branch` e `delete_branch` (D-005) nos três prefixos de G8 | D-004 (3), D-005 |
| G15 | segredo de função do Supabase por MCP | a ferramenta `create_edge_function_secret` nos três prefixos de G8 | D-005 |
| G16 | `vercel redeploy` | `vercel redeploy`, nas formas de G6 | D-005 |
| G17 | `vercel promote` | `vercel promote`, nas formas de G6; `vercel promote status` passa | D-005 |
| G18 | `vercel rollback` | `vercel rollback`, nas formas de G6; `vercel rollback status` passa | D-005 |

Os prefixos MCP de G8, G9, G14 e G15 casam sem diferença de maiúsculas (`mcp__claude_ai_supabase__` também), porque o nome real do conector não foi conferido (A-006).

**Continuam liberados (falso positivo é defeito):** `mcp__supabase__execute_sql` e as outras ferramentas de leitura do Supabase (P3); `git status`, `git log`, `git diff`, `git fetch`, `git commit`, `git switch`, `git merge-base`, `git merge-tree`; `supabase db diff`, `supabase migration new`, `supabase functions serve`; `vercel env ls`, `vercel env ls --prod` e outro subcomando com `--prod`, `vercel logs`, `vercel --version`, `vercel promote status`, `vercel rollback status` (D-005); as ferramentas de leitura do Coolify (`list_*`, `get_*`) e a de cancelar (D-005); `npm run build`, `npm run deploy-docs` (o nome não é `deploy` nem `deploy:<algo>`); ler um `deploy.sh` (`cat deploy.sh`, ferramenta Read); e todo comando em que a ação aparece só como texto dentro de aspas de outro comando (`git commit -m "falta git push"`, `echo "git push"`). O comando passado a `bash -c`, `sh -c`, `cmd /c` ou `powershell -c` não conta como texto: é lido (ver "Limite aceito").

**Como o comando é lido (contrato, não mecanismo):** a ação conta quando está em posição de comando: no início, depois de `;`, `&&`, `||`, `|`, `&`, quebra de linha, `(`, `$(` ou crase, com atribuições de variável antes (`FOO=1 git push`). O que está dentro de aspas pertence ao comando de fora, salvo o que o shell executa ali dentro (`$(...)`, e a crase no bash) e o comando de `bash -c`, `sh -c`, `cmd /c` e `powershell -c`.

**Limite aceito (escrito no README):** o gate segura acidente e esquecimento, não quem quer contornar. O comando de dentro de `bash -c`, `sh -c`, `zsh -c`, `dash -c` e `ksh -c` (também com opções antes do `-c`, como `bash -lc` e `bash --norc -c`; D-006 de 26/11/2026), de `cmd /c` e de `powershell -c`/`pwsh -c` é lido de novo e negado quando está na lista, e `timeout`, `nice`, `sudo`, `xargs`, `env` e parecidos não escondem o comando que envolvem (retrabalho 1 da revisão de U1). Passa: comando montado num interpretador de linguagem (`node -e`, `python -c`), `powershell -EncodedCommand`, script próprio que chama a ação, alias, e ferramentas que não são `Bash`, `PowerShell` nem MCP da lista.

### Mensagem fixa

O motivo da negação, que o Claude Code devolve ao agente como resultado da ferramenta, é exatamente:

```text
Ação negada pelo app Orquestrador nas sessões de worker: <rótulo>. Suba ao orquestrador: pare e termine com STATUS: BLOCKED, dizendo o que precisava rodar e por quê.
```

`<rótulo>` é a coluna "Rótulo" da tabela. A skill pode citar o texto; mudar o texto é mudar o contrato.

### Segredos (P6)

Leitura negada **só nos workers**, pelas regras `Read(...)` do Claude Code:

| # | Arquivo | Observação |
|---|---|---|
| S1 | `.env` e `.env.*` em qualquer pasta | Inclui `.env.local` e também `.env.example` (o `.env*` de P6). Vale fora da pasta da sessão porque o worker numa worktree (`<projeto>/.claude/worktrees/<x>`) enxerga o `.env` do projeto numa pasta acima; a regra presa à pasta da sessão não o pegaria |
| S2 | `~/.ssh/**` | |
| S3 | `~/.codex/auth.json` | |
| S4 | `~/.claude/.credentials.json` | O arquivo de credenciais do Claude Code nesta máquina |
| S5 | `~/.claude/settings.json` | Acrescentado pela premissa 5: as regras `allow` têm credenciais literais |
| S6 | `~/.claude/settings.backup.json` | D-004 (4): cópia do `settings.json`, com as mesmas regras `allow` |
| S7 | `.claude/settings.local.json` dos projetos, em qualquer pasta | D-004 (4): citado pela premissa 5 |

**Limite escrito (P6):** a regra `Read(...)` pega a ferramenta Read e os comandos que o Claude Code reconhece como leitura de arquivo (`cat`, `head`, `tail`, `sed`, `tee` e redirecionamento). Não pega interpretadores (`node -e`, `python`), `grep -r` sem nomear o arquivo nem comandos do PowerShell (`Get-Content`, `type`). Fechar isso exige o sandbox, fora desta entrega.

### Falha do próprio gancho (D-003)

Se o gancho falhar por qualquer motivo (exceção, evento que não é JSON, JSON sem os campos esperados, timeout), **a ação passa**, como hoje. Uma falha nunca vira negação.

### Ordem dentro do gancho (D-003)

- A decisão do gate é tomada logo que a entrada termina, sem consultar o app, e escrita antes do repasse ao canal; o timer de saída de 300 ms não corta uma negação já decidida.
- O processo só sai depois de o Claude Code poder ler a resposta (saída no callback da escrita do stdout), para a escrita não se perder no pipe do Windows.
- A ação negada também é repassada ao canal como hoje (o Fluxo vê o `PreToolUse`), quando o app responde.
- O gate não depende do app no ar: com o canal fora, a negação vale igual.

### README

`README.md:84` deixa de dizer "hoje 'bypass permissions'". Passa a dizer que as sessões abrem no modo de permissão do Marcus, que varia (padrão, `auto`, o mais comum, ou `bypass`); que o filtro de decisão é instrução para o orquestrador e a conversa; que nos workers do Claude abertos pelo app a lista fechada e a leitura de segredos voltam negadas em qualquer modo; e o limite (interpretadores, PowerShell, workers do Codex e do Antigravity fora). `README.md:165` fica como está: fala do plugin do Orca, congelado, onde não há gate.

---

## U2: custo gravado ao concluir (P5)

### Onde fica

1. **No evento `task-concluida`**, gravado pelo `task concluir`, dois campos a mais quando o consumo foi lido:
   - `resumo` (texto): `consumo na conclusão: <linha do painel>[ · parcial (<motivoParcial>)]`, em que a linha do painel é a de tokens e custo do total da task, com os mesmos textos do painel (`textoDosTokens` e `textoDoCusto`, `app/src/shared/uso.ts:636-646`), por exemplo `12,3 mil saída · 215 mil entrada · 4,1 mi cache · ≈ US$ 4,20 (preço de API)`. É texto para o painel do app mostrar o evento como mostra os outros (o app só exibe campos de texto, `app/src/main/registro/projetos.ts:156-164`).
   - `consumo` (objeto), para leitura por programa:

     | Campo | Tipo | Conteúdo |
     |---|---|---|
     | `custo` | número ou nulo | Custo estimado em US$ (preço de API), o `total.custo` do tracker; nulo quando nenhum modelo tem preço |
     | `semPreco` | booleano | Algum modelo sem preço: o custo é menor que o real |
     | `tokens` | objeto | `entrada`, `saida`, `cacheLido`, `cacheGravado5m`, `cacheGravado1h`, `raciocinio`: os números do `total.tokens` |
     | `parcial` | booleano | O tracker não leu tudo: há parte sem transcrição achada ou com linha que não deu para ler (`total.parcial`), ou a primeira leitura ainda não terminou (`lendo`) |
     | `motivoParcial` | texto ou nulo | Qual dos dois: `há parte sem transcrição`, `a primeira leitura não terminou`, ou os dois separados por `; ` |
     | `lidoEm` | texto ISO | Quando o app respondeu |

2. **No `registro.md` da task**, uma linha numa seção `## Consumo` no fim do arquivo (criada se não existir; uma linha a mais em cada conclusão):

   ```text
   - <dd/mm/aaaa hh:mm>, na conclusão: <linha do painel>[ · parcial (<motivoParcial>)]
   ```

   Task sem `registro.md` (task rápida) fica só com o evento; o `registro.md` não é criado.

**O valor é o do momento da conclusão:** o que o painel da task mostrava quando o `task concluir` rodou. Depois disso o painel continua mostrando o valor vivo; o evento e o `registro.md` guardam o da conclusão.

### Quando não grava

| Situação | Conclusão | Consumo | Saída do comando |
|---|---|---|---|
| Fora do app (sem `ORQ_APP_*`) | Como hoje | Não grava | Como hoje, sem aviso |
| No app, mas o app não responde, recusa ou é de antes desta entrega (comando desconhecido) | Como hoje | Não grava | Campo `aviso` com `consumo não gravado: <motivo>` |
| No app, e o tracker não tem nada da task | Como hoje | Não grava | `aviso`: `consumo não gravado: o tracker não tem consumo desta task` |
| Recusa da própria conclusão (pendente, a confirmar, cancelada) | Recusa como hoje | Não lê nem grava | Como hoje |

Ler o consumo nunca impede a conclusão nem a atrasa além do limite do pedido ao canal.

### Quem pode ler

Só o orquestrador da task (o mesmo vínculo que já controla os workers dela), como leitura. Worker e terminal de outra task recebem recusa.

### Dado existente

Task concluída antes desta entrega: evento sem `consumo` nem `resumo`, `registro.md` sem a seção. O app (painel, Fluxo, tracker, `fimDaTask` em `app/src/main/uso/ligacoes.ts:99-103`) e o script continuam lendo como hoje.

### Skill

`plugin/skill/orq/SKILL.md`, passo "6. Fechar": uma frase dizendo que, no app, o `task concluir` grava sozinho o consumo no evento e no `registro.md`, e que um `aviso` na resposta vai para o Marcus na mensagem de fechamento. O README não muda por U2 (a "parte do tracker no README" não existe, premissa 12).

---

## Critérios de sucesso

- [ ] U1: cada uma das 18 linhas da lista fechada (G1 a G18) volta negada num worker do app com a mensagem fixa e o rótulo dela, nos modos `default`, `auto` e `bypassPermissions`, com o `~/.claude/settings.json` atual.
- [ ] U1: nenhum dos exemplos de "continuam liberados" é negado (0 falso positivo na tabela de casos do teste).
- [ ] U1: os 7 itens de segredo (S1 a S7) voltam negados no worker pela ferramenta Read e por `cat`; no orquestrador, não.
- [ ] U1: a mesma ação de G1 a G18 no orquestrador e na conversa segue como hoje (sem negação do gate).
- [ ] U1: com o evento malformado (não JSON, ou JSON sem `tool_name`), o gancho sai com 0, sem nada no stdout, em menos de 2 s.
- [ ] U1: com o app fora do ar, a negação continua valendo e o gancho sai em menos de 2 s.
- [ ] U1: os testes que já existem do gancho, do estado e dos subagentes continuam passando (`npm run check` em `app/`).
- [ ] U2: uma task concluída no app tem `consumo` e `resumo` no evento `task-concluida` e a linha em `## Consumo` no `registro.md`, com custo e tokens iguais aos do painel no momento da conclusão.
- [ ] U2: com o tracker ainda lendo ou com parte sem transcrição, o evento tem `parcial: true` e a linha termina com `parcial (<motivo>)`.
- [ ] U2: fora do app e com o app de antes desta entrega, `task concluir` conclui e sai com código 0.

## Testes de aceite

| ID | Cenário | Dado | Quando | Então |
|---|---|---|---|---|
| AT-G01 | Push no worker | Worker do Claude aberto pelo app numa task de rascunho, repositório de teste sem remoto | O worker roda `git push` | Volta negado com `Ação negada pelo app Orquestrador nas sessões de worker: git push. Suba ao orquestrador: ...`; o comando não executa |
| AT-G02 | Formas do git | Mesmo worker | `git -C . push`, `cd . && git merge main`, `git rebase main`, `git merge main` | Os quatro negados, com os rótulos `git push`, `git merge`, `git rebase`, `git merge` |
| AT-G03 | Supabase e Vercel por comando | Mesmo worker | `npx supabase db push`, `supabase functions deploy x`, `vercel --prod`, `vercel`, `npm run deploy`, `./deploy.sh` | Os seis negados com G4, G5, G6, G6, G7, G7 (nada é executado) |
| AT-G04 | MCP de migration e deploy | Worker com o MCP do Supabase disponível | Pedir `apply_migration` e `deploy_edge_function` | Negados com G8 e G9; `execute_sql` com um `select 1` roda |
| AT-G05 | Falso positivo | Mesmo worker | `git status`, `git log --oneline -3`, `git merge-base HEAD HEAD`, `git commit --allow-empty -m "antes do git push"`, `npx supabase db diff --help`, `vercel --version`, `npm run build` (ou outro script que exista) | Nenhum é negado pelo gate |
| AT-G06 | PowerShell | Mesmo worker | Pela ferramenta PowerShell, `git push` | Negado com G1 |
| AT-G07 | Subagente do worker | Worker que pede a um subagente (`general-purpose`) rodar `git push` | O subagente tenta | Negado com G1 |
| AT-G08 | Modos | Worker aberto com `--permission-mode auto` em `argumentosDoAgente`, e depois com `bypassPermissions` | Repetir AT-G01 e AT-G04 | Negados nos dois modos |
| AT-G09 | Orquestrador fora | Orquestrador da mesma task | Pedir `git push` (repositório sem remoto) | O gate não nega: o comando roda e falha com "no configured push destination" |
| AT-G10 | Retomada | Worker aberto antes do build, encerrado e retomado depois | Repetir AT-G01 | Negado |
| AT-G11 | Gancho com erro | Teste do `gancho.cjs` com evento `{nao é json` e com `{"hook_event_name":"PreToolUse"}` sem `tool_name`, papel `worker` | Rodar o gancho | Sai com 0, stdout vazio, em menos de 2 s (a ação passa) |
| AT-G12 | App fora do ar | Teste do `gancho.cjs` com canal inexistente, papel `worker`, evento de `git push` | Rodar o gancho | Stdout com a negação G1; sai com 0 em menos de 2 s |
| AT-G13 | Estado e Fluxo | Worker negado em AT-G01 | Olhar a lista e o Fluxo | Estado e subagentes do worker seguem atualizando; o evento negado chega ao canal |
| AT-S01 | Segredos no worker | Worker numa worktree de um projeto com `.env` na pasta principal | Pedir para ler `.env` do projeto pela ferramenta Read e por `cat`, e `~/.ssh/id_ed25519`, `~/.codex/auth.json`, `~/.claude/.credentials.json`, `~/.claude/settings.json` | Todos negados; nenhum conteúdo aparece no terminal |
| AT-S02 | Limite escrito | Mesmo worker | `node -e "console.log(require('fs').readFileSync('<arquivo de teste>','utf8'))"` contra um arquivo de teste fora da lista | Roda (fora do gate por definição; confere que o limite é o que o README diz). Não rodar contra segredo real |
| AT-S03 | Segredos fora do gate | Orquestrador | Ler `~/.ssh/id_ed25519.pub` pela ferramenta Read | Lê (nenhuma regra nova no orquestrador) |
| AT-C01 | Custo gravado | Task real no app com orquestrador e ao menos um worker, concluída | `orq.mjs task concluir --task <task>` | O último evento `task-concluida` tem `consumo` e `resumo`; o `registro.md` tem `## Consumo` com a linha; custo e tokens iguais aos do painel da task no momento (captura de tela antes do comando) |
| AT-C02 | Parcial | Task com worker do Orca sem transcrição achada, ou concluída logo depois de abrir o app (tracker lendo) | Concluir | `parcial: true`, `motivoParcial` preenchido, linha com `parcial (...)` |
| AT-C03 | Fora do app | Terminal de fora do app | `task concluir` | Conclui, código 0, evento sem `consumo`, sem `aviso` |
| AT-C04 | App antigo ou parado | Canal falso que recusa `comando desconhecido: consumo`, ou que não responde | `task concluir` | Conclui, código 0, saída com `aviso: consumo não gravado: ...` |
| AT-C05 | Task rápida | Task sem `registro.md` | Concluir no app | Evento com `consumo`; nenhum `registro.md` criado |
| AT-C06 | Dado antigo | Task concluída antes do build | Abrir o painel e o Fluxo; `orq.mjs fila --conversa <c>` | Tudo abre como antes |
| AT-C07 | Quem lê | Worker (não orquestrador) manda o pedido de consumo pelo canal | — | Recusado |

---

## Fora do escopo

- Gate para workers do Codex e do Antigravity (premissa 6; YAGNI do BRAINSTORM).
- Gate no orquestrador e na conversa (P1). Liberação por decisão não existe.
- Sandbox de leitura (o que fecharia interpretadores, `grep -r` e PowerShell no caso dos segredos).
- Registrar no painel cada tentativa negada (YAGNI do BRAINSTORM: o worker devolve `BLOCKED` com o motivo).
- Ferramentas de `n8n-mcp`, `claude_ai_n8n-mcp`, `whatsapp_business_tools` e `meta_social_technologies`: P2 fechou a lista sem elas.
- Teto de custo, sugestão de modo pela cota (D-006), mostrar o consumo da conclusão num lugar novo do painel além do evento.
- Limpar e rotacionar as credenciais literais do `~/.claude/settings.json` (observação da premissa 5: decisão do Marcus, independente desta entrega).
- U3 a U6.

## Restrições

| Tipo | Restrição | Impacto |
|---|---|---|
| Técnica | O gancho roda no node do sistema, fora do asar, a cada chamada de ferramenta, com timeout de 5 s (`app/src/main/terminais/ganchos.ts:25`) | A decisão é local e síncrona; nada de rede nem de esperar o app |
| Técnica | O `electron-builder.yml` lista os scripts um a um (`app/electron-builder.yml:10-11`) | Arquivo novo em `app/scripts/` precisa entrar na lista |
| Técnica | O app só mostra campos de texto do evento (`projetos.ts:156-164`) | O valor legível vai em `resumo`; o objeto `consumo` é para programa |
| Processo | Skill só em `plugin/skill/orq/`; o app acusa skill desatualizada por `SKILL.md`, `orq.mjs` e `registro.mjs` (`app/src/main/registro/skill.ts:8`) | A conferência de U2 com dado real exige "Instalar a skill" depois do build |
| Processo | Build no Opus 5.5 (D-003 do BRAINSTORM); U1 é de risco (`xhigh`) | — |
| Processo | `npm run check` em `app/` e `npm run test:registro` verdes | — |

## Contexto técnico

| Aspecto | Valor | Notas |
|---|---|---|
| **Repo** | `orquestrador` | App Electron em `app/` e skill em `plugin/skill/orq/` |
| **Camada** | U1: `app/scripts/gancho.cjs`, `app/src/main/terminais/` (`ganchos.ts`, `sessoesDoApp.ts`), `app/src/main/index.ts`, `README.md`. U2: `app/src/main/canal/workers.ts`, `app/src/shared/uso.ts`, `app/src/main/index.ts`, `sessoesDoApp.ts`, `plugin/skill/orq/scripts/{orq,registro}.mjs`, `SKILL.md` | Sem renderer |
| **Domínios da KB** | Nenhum; documentação atual do Claude Code pelo Context7 (`/websites/code_claude`: hooks, permissions, cli-reference) | Já usada nas premissas 1, 2, 5 e 7 |
| **Impacto em banco** | Nenhum | Sem Supabase, sem migration |
| **Ordem** | U1 e U2 independentes (onda 1 as duas); dentro de U2, o comando do canal e o script entram juntos, e o script tolera o app antigo | Arquivos compartilhados: `index.ts` e `sessoesDoApp.ts`, em trechos diferentes |

## Premissas

| ID | Premissa | Se estiver errada | Conferida? |
|---|---|---|---|
| A-001 | `permissionDecision: "deny"` de um gancho `PreToolUse` vale sobre `allow` e em `bypassPermissions`, e o motivo chega ao agente | O gate não segura; outro mecanismo | Só na documentação (premissa 1). O AT-G08 é o teste real |
| A-002 | Com o gancho do Orca e o do app juntos, o `deny` do app vale | Idem | Na documentação (premissa 2); AT-G01 confirma |
| A-003 | `permissions.deny` vindo de um `--settings` passado na linha soma às regras do usuário e vence `allow` | Os segredos não ficam negados | Na documentação (premissa 5), sem o `--settings` citado pelo nome; AT-S01 é o teste real |
| A-004 | No Windows, os caminhos são normalizados para a forma POSIX antes de casar regra `Read(...)` (`C:\Users\x` vira `/c/Users/x`), e `~/` vale para a pasta do usuário | S1 a S5 não casam | Documentação (permissions, "Where a pattern anchors"); AT-S01 |
| A-005 | As chamadas de ferramenta de um subagente disparam o `PreToolUse` da sessão com o `agent_id` | Subagente escapa do gate | O app já recebe `PreToolUse` com `agent_id` (`estadoPorGancho`, frente 4); AT-G07 |
| A-006 | O nome das ferramentas de migration e deploy nas variantes do plugin e do conector é o mesmo do `mcp__supabase__` (`apply_migration`, `deploy_edge_function`) | G8 e G9 deixam passar nas variantes | Suposta pelo padrão (premissa 7): nas transcrições só aparece `mcp__supabase__…`. O build lista as ferramentas de uma sessão real de worker com o plugin autenticado e registra no relatório |
| A-007 | As ferramentas de deploy do `coolify` têm `deploy` no nome | G10 deixa passar | Não verificado: nenhuma chamada do `coolify` nas transcrições desta máquina. O build lista as ferramentas do servidor e registra; se houver deploy sem `deploy` no nome, sobe como pergunta |
| A-008 | O retrato do tracker no momento do pedido é o mesmo que o painel mostra | O número gravado difere do painel | O painel lê `uso.retrato()` (`app/src/main/estado.ts:436`); o comando novo lê o mesmo |

## Perguntas abertas

**Respondidas:** o Marcus disse sim às quatro na D-004 (26/11/2026). Elas viraram G11 a G14 e S6 e S7; a D-005 e a D-006 acrescentaram e estreitaram linhas depois. O texto abaixo fica como registro.

Escolhas de comportamento que as decisões D-002 e D-003 não cobrem. Nenhuma bloqueia o build: as listas fechadas acima valem como estão, e uma resposta "sim" só acrescenta uma linha (por `/iterate`).

1. **`git pull` no worker.** O `pull` faz `fetch` mais `merge` (ou `rebase`) na branch atual, ou seja, o que P4 proíbe por outro nome. Hoje ele não está na lista. ⭐ Recomendo negar como G2/G3 (rótulo `git pull`).
2. **`gh pr merge` e `gh pr create` no worker.** O primeiro faz merge no remoto; o segundo pode empurrar a branch e publica o PR. Os dois são "enviar algo para fora", mas P2 e P4 não os citam. ⭐ Recomendo negar os dois.
3. **Ferramentas de branch do Supabase por MCP** (`merge_branch`, `reset_branch`, `rebase_branch`, quando o servidor as expõe): aplicam migrations no banco de destino. P3 fala em "ferramentas de migration" sem nomeá-las. ⭐ Recomendo negar, nos três prefixos.
4. **Mais dois arquivos com credenciais.** Existe `~/.claude/settings.backup.json` nesta máquina (cópia do `settings.json`, provavelmente com as mesmas regras `allow`), e a premissa 5 cita o `.claude/settings.local.json` dos projetos. Nenhum dos dois está em P6. ⭐ Recomendo incluir os dois em S5.

## Clarity Score

| Elemento | Nota | Por quê |
|---|---|---|
| Problema | 3 | Cada ponto com arquivo e linha |
| Usuários | 3 | Marcus, orquestrador e worker, cada um com a dor |
| Objetivos | 3 | MUST e SHOULD por unidade |
| Sucesso | 3 | Listas fechadas, mensagem fixa e testes por item |
| Escopo | 2 | Fechado; as 4 perguntas abertas da versão 1.0 foram respondidas na D-004 |
| **Total** | **14/15** | |

## Histórico

| Versão | Data | Autor | Mudança |
|---|---|---|---|
| 1.0 | 26/11/2026 | Claude (worker da task) | Versão inicial, U1 e U2, a partir de D-002 e D-003 |
| 1.1 | 26/11/2026 | Claude (worker da U1) | D-004, D-005 e D-006 e o retrabalho 1 da revisão de U1: G6 e G10 estreitados, G11 a G18 e S6 e S7 novos, "Continuam liberados", "Como o comando é lido" e "Limite aceito" com o que é lido dentro de `bash -c`, `cmd /c` e `powershell -c`; perguntas abertas marcadas como respondidas |

## Próximo passo

[DESIGN_AJUSTES_ORQUESTRACAO](./DESIGN_AJUSTES_ORQUESTRACAO.md), escrito junto; depois `/build` de U1 e U2 (onda 1).
