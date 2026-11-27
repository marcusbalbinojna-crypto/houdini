# DESIGN: Ajustes da orquestração, U1 e U2

> Desenho técnico do gate dos workers e da leitura de segredos (U1) e do custo gravado ao concluir (U2). Fixa contratos e critérios; o como fica com o build, salvo onde um mecanismo é parte do contrato.

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | AJUSTES_ORQUESTRACAO |
| **Data** | 26/11/2026 |
| **Autor** | Claude (worker da task `aplicar-as-recomendacoes-da-pesquisa-de-orquestr`) |
| **DEFINE** | [DEFINE_AJUSTES_ORQUESTRACAO.md](./DEFINE_AJUSTES_ORQUESTRACAO.md) |
| **Repo / camada** | `orquestrador` / `app/scripts`, `app/src/main`, `app/src/shared`, `plugin/skill/orq` |
| **Status** | Pronto para o build. As 4 perguntas abertas do DEFINE só acrescentam itens às listas e não bloqueiam |

---

## Visão geral

```text
U1: gate e segredos (sessões do Claude abertas pelo app)

  sessoesDoApp.iniciarProcesso(registro)            abertura e retomada passam por aqui
    │  env:  ORQ_APP_CANAL, ORQ_APP_TERMINAL, ORQ_APP_FICHA, ORQ_APP_PAPEL=<registro.papel>   (novo: PAPEL)
    │  args: --settings <ganchos.json>         papel orquestrador / conversa
    │        --settings <ganchos-worker.json>  papel worker (mesmos ganchos + permissions.deny S1..S7)   (novo)
    ▼
  claude ──PreToolUse──► gancho.cjs
                           1. lê o stdin até o fim
                           2. ORQ_APP_PAPEL == 'worker'? decidirGate(evento) → negar {rótulo} | passar
                              (síncrono, sem rede; qualquer exceção = passar)
                           3. negar → stdout {hookSpecificOutput: deny + mensagem fixa}
                           4. repassa o evento ao canal (como hoje)
                           5. sai com 0 só depois do callback do stdout.write; o timer de 300 ms
                              não corta uma negação já escrita
  claude ──Read / cat .env──► permissions.deny do ganchos-worker.json (Claude Code nega; o gancho não participa)

U2: custo na conclusão

  orq.mjs task concluir --task T
    │ 1. confere a conclusão (recusas de hoje: pendente, a confirmar, cancelada)
    │ 2. no app (noApp): pedir('consumo', {task}) ──canal──► workers.executar 'consumo'
    │        exigirOrquestrador(terminal, task, leitura)
    │        deps.consumoDaTask(projetoId, task) = consumoNaConclusao(uso.retrato().tasks['proj/T'])
    │    ◄── ConsumoNaConclusao | null   (erro, recusa, app antigo → sem consumo + aviso)
    │ 3. concluirTask(projeto, T, consumo?)
    │        task.json estado=concluida
    │        eventos.jsonl  {tipo:'task-concluida', ator, [resumo, consumo]}
    │        registro.md    ## Consumo  + "- dd/mm/aaaa hh:mm, na conclusão: <linha>[ · parcial (...)]"
    ▼ 4. imprime {..., proxima, [aviso]}
```

## Componentes

| Componente | O que faz | Onde |
|---|---|---|
| Papel no ambiente do gancho | `ORQ_APP_PAPEL` com o papel do registro da sessão | `app/src/main/terminais/sessoesDoApp.ts` (`iniciarProcesso`) |
| Settings do worker | Segundo arquivo de `--settings`: os mesmos ganchos e statusline do comum, mais `permissions.deny` com S1 a S7 | `app/src/main/terminais/ganchos.ts`, gravado em `app/src/main/index.ts` |
| Escolha do settings por papel | Worker abre e retoma com o do worker; os outros papéis com o comum | `sessoesDoApp.ts` (`argumentosDoClaude` e quem o chama) |
| Regra do gate | Função pura que recebe o evento do `PreToolUse` e devolve o rótulo da linha G1 a G18, ou nada | `app/scripts/gancho.cjs` (ver Decisão 3) |
| Saída do gancho | Escreve a negação no stdout e sai no callback; repasse ao canal como hoje | `app/scripts/gancho.cjs` |
| Comando `consumo` do canal | Devolve o consumo da task ao orquestrador dela | `app/src/main/canal/workers.ts` |
| Consumo na conclusão | Função pura: `ConsumoDaTask` → `ConsumoNaConclusao` | `app/src/shared/uso.ts` |
| Conclusão com consumo | `task concluir` pede o consumo antes; `concluirTask` grava evento e `registro.md` | `plugin/skill/orq/scripts/orq.mjs`, `registro.mjs` |
| Textos | `README.md:84` (U1), `SKILL.md` passo 6 (U2) | — |

---

## Decisões

### Decisão 1: o papel chega ao gancho por `ORQ_APP_PAPEL`

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 26/11/2026 |

**Contexto:** D-003 deixou ao DEFINE/DESIGN escolher entre `ORQ_APP_PAPEL` e `--disallowedTools`. Hoje o gancho não sabe se a sessão é de worker (premissa 4).

**Escolha:** `iniciarProcesso` passa `ORQ_APP_PAPEL` com `registro.papel` (`worker`, `orquestrador` ou `conversa`) junto das três variáveis de hoje. O gancho aplica o gate só com `ORQ_APP_PAPEL === 'worker'`. Variável ausente ou outro valor: sem gate.

**Por quê:**
- O gate precisa de lógica que regra de permissão não expressa: a mensagem "suba ao orquestrador" com o rótulo, o casamento por posição de comando (G1 a G7, com opções do git antes do subcomando e as formas `npx`/`pnpm dlx`), as três variantes de prefixo MCP (G8, G9) e o "nome contém `deploy`" (G10). Isso só cabe no gancho, e o gancho precisa saber o papel.
- `iniciarProcesso` serve à abertura e a todas as retomadas (`sessoesDoApp.ts:995`, `:999`, `:1016`, `:1038`, `:1270`), então worker retomado ganha o gate sem caminho à parte.
- O teste do `gancho.cjs` controla o papel pelo ambiente, como já faz com o canal (`ganchos.test.ts:28-36`).
- Um gancho sem a variável (sessão aberta antes do build, terminal de fora) cai no comportamento de hoje.

**Alternativas rejeitadas:**
1. `--disallowedTools` com regras `Bash(git push *)` etc. no lugar do gancho: é a Approach B do BRAINSTORM, já rejeitada (sem a mensagem própria, casa prefixo literal e não pega `git -C x push` nem `cd x && git merge`).
2. O papel no comando do gancho (`gancho.cjs --papel worker` no settings do worker): funciona, mas espalha o papel por dois lugares (arquivo e catálogo) e o teste teria de montar um settings para mudar o papel.

**Consequências:**
- Uma linha a mais no ambiente de toda sessão do app. Codex e agy recebem a variável e a ignoram.
- Worker aberto antes do build fica sem gate até ser retomado (já escrito no BRAINSTORM, "Dado existente").

### Decisão 2: segredos por `permissions.deny` num `--settings` próprio do worker

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 26/11/2026 |

**Contexto:** P6 escreve o limite em termos da regra `Read(...)` do Claude Code (pega `cat`, `head`, `sed`; não pega interpretador, `grep -r` nem PowerShell). As regras têm de valer só no worker.

**Escolha:** o app grava, ao lado do `ganchos.json`, um `ganchos-worker.json` com o mesmo conteúdo e mais:

```json
{ "permissions": { "deny": [
  "Read(//**/.env)", "Read(//**/.env.*)",
  "Read(~/.ssh/**)", "Read(~/.codex/auth.json)",
  "Read(~/.claude/.credentials.json)", "Read(~/.claude/settings.json)"
] } }
```

Sessão com papel `worker` abre e retoma com `--settings <ganchos-worker.json>`; os outros papéis, com o `ganchos.json` de hoje. O arquivo do worker é gravado também sem node no PATH (aí só com `permissions`, sem `hooks` nem `statusLine`), para os segredos não dependerem do gancho.

**Por quê:**
- `permissions.deny` em arquivo de settings é a forma documentada que vale "for the main conversation and subagents" (doc de subagentes) e em todo modo, inclusive `bypassPermissions` (best-practices). É a regra que P6 descreve.
- As regras usam só `//` (raiz do disco; no Windows o caminho vira POSIX, `C:\x` → `/c/x`, e `//**` cobre todos os discos) e `~/`, que não dependem de onde o arquivo mora. Regra com `/` simples ancoraria na pasta do arquivo (`<userData>`), por isso nenhuma é escrita assim.
- `//**/.env` pega o `.env` do projeto quando o worker roda numa worktree dentro de `<projeto>/.claude/worktrees/`, que a regra relativa à pasta da sessão não pegaria (DEFINE, S1).
- O teste confere o JSON do arquivo direto, sem rodar o `claude`.

**Alternativas rejeitadas:**
1. `--disallowedTools` na linha do worker: a opção é variádica (aceita várias regras seguidas) e a linha do `claude` termina com o pedido como argumento posicional (`sessoesDoApp.ts:551`); uma regra mal posicionada engole o pedido. Além disso, as regras de linha ancoram na pasta da sessão, e a doc é menos explícita sobre subagentes.
2. Negar os segredos no próprio gancho (olhar `file_path` do Read e o comando): daria a mesma mensagem do gate, mas reescreve à mão o que o Claude Code já reconhece (`cat`, `head`, `sed`, redirecionamento) e muda o limite que P6 escreveu.
3. Só um arquivo para todos com as regras: poria os segredos no orquestrador, contra P6.

**Consequências:**
- Dois arquivos em `<userData>`, regravados a cada abertura do app, como o de hoje.
- `.env.example` também fica negado no worker (literal do `.env*` de P6).
- A-003 (o `deny` de um `--settings` soma ao `allow` do usuário) só fica provada no AT-S01.

### Decisão 3: a regra do gate mora no `gancho.cjs` e é função pura

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 26/11/2026 |

**Contexto:** o gancho roda no node do sistema, fora do asar, e o `electron-builder.yml` lista os scripts um a um (`app/electron-builder.yml:10-11`). O brief pede teste do `gancho.cjs` alimentado com eventos de exemplo.

**Escolha:** a decisão é uma função pura `decidirGate(evento) → { rotulo } | null` exportada pelo próprio `gancho.cjs` (`module.exports`), com o comportamento de gancho só quando o arquivo roda como programa (`require.main === module`). A lista G1 a G18, os rótulos e a mensagem fixa ficam no mesmo arquivo. Se o build preferir um arquivo à parte em `app/scripts/`, ele entra no `electron-builder.yml` no mesmo commit.

**Por quê:** um arquivo só não muda o empacotamento; a tabela de casos testa a função sem abrir processo, e o teste de processo prova o gancho inteiro.

**Alternativa rejeitada:** a regra em TypeScript em `src/shared`: o gancho não importa TS e não roda dentro do app.

**Consequências:** o `gancho.cjs` cresce de 28 linhas para algo como 150; continua sem dependência.

### Decisão 4: formato da saída e ordem dentro do gancho

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 26/11/2026 |

**Contexto:** D-003 pede a decisão antes do repasse e do timer, e a saída no callback do `stdout.write`. A doc aceita JSON no stdout com saída 0 ou saída 2 com a mensagem no stderr, sem misturar (premissa 1).

**Escolha:** JSON no stdout e saída 0:

```json
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Ação negada pelo app Orquestrador nas sessões de worker: git push. Suba ao orquestrador: pare e termine com STATUS: BLOCKED, dizendo o que precisava rodar e por quê."}}
```

Contrato da ordem:
1. O gate não depende das variáveis do canal: com `ORQ_APP_PAPEL=worker` e o canal ausente ou fora do ar, a negação sai igual.
2. A decisão acontece no `end` do stdin, de forma síncrona. Evento que não é JSON, sem `hook_event_name === 'PreToolUse'` ou sem `tool_name` texto: passa. Toda a decisão fica dentro de um `try`; exceção: passa.
3. Com negação, a escrita no stdout vem antes de abrir a conexão com o canal. A saída do processo (`process.exit(0)`) só acontece depois do callback dessa escrita, seja pelo fim do repasse, seja pelo timer de 300 ms; o timer, ao disparar antes do callback, espera por ele.
4. Sem negação, nada é escrito no stdout e o gancho se comporta exatamente como hoje.

**Por quê:** o JSON no stdout é o que D-003 descreve ("sai no callback do `stdout.write`") e é o formato do teste manual da premissa 1. A saída 2 com stderr também nega, mas mudaria o código de saída do gancho, que hoje é sempre 0 e que os testes existentes conferem.

**Consequências:** o timeout do gancho continua 5 s (`ganchos.ts:25`) e o gancho segue saindo em poucas centenas de ms.

### Decisão 5: casamento por posição de comando, não por texto solto

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 26/11/2026 |

**Contexto:** procurar "git push" no texto do comando nega `git commit -m "falta git push"` (falso positivo) e deixa passar `git -C x push` se o padrão for literal.

**Escolha (contrato, DEFINE "Como o comando é lido"):** o comando é dividido em trechos nos separadores de shell (`;`, `&&`, `||`, `|`, `&`, quebra de linha, `(`, `$(`, crase) fora de aspas. Em cada trecho, pulam-se atribuições `NOME=valor`; a primeira palavra é o programa (comparado sem caminho e sem `.exe`/`.cmd`, sem diferença de maiúsculas). `npx`, `npx -y`, `pnpm dlx`, `pnpm exec`, `yarn` e `bunx` antes de `supabase`/`vercel` são pulados. No `git`, pulam-se as opções globais (`-C <x>`, `-c <x>`, `--git-dir=…`, `--work-tree=…`, `--no-pager` e outras que começam com `-`) até o subcomando. Texto entre aspas é argumento, nunca programa. O mesmo vale para o comando da ferramenta `PowerShell`.

**Por quê:** cobre as formas de acidente (os exemplos de AT-G02 e AT-G03) e mantém em zero os falsos positivos de AT-G05.

**Alternativa rejeitada:** expressão regular sobre o texto inteiro: ou nega texto entre aspas, ou não vê `git -C x push`.

**Consequências:** o comando passado a `bash -c`, `sh -c`, `zsh -c`, `dash -c` e `ksh -c` (também com opções antes do `-c`, como `bash -lc`; D-006), a `cmd /c` e a `powershell -c`/`pwsh -c` (retrabalho 1 da revisão de U1) é lido de novo, nas regras do shell dele, e negado quando está na lista; envoltórios como `timeout`, `nice`, `sudo` e `xargs` são pulados até o comando que envolvem. Continuam passando o comando montado num interpretador de linguagem (`node -e`, `python -c`) e `powershell -EncodedCommand`: limite escrito no DEFINE e no README.

### Decisão 6: o custo chega ao script por um comando novo do canal, `consumo`

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 26/11/2026 |

**Contexto:** premissa 8: o total por task existe só na memória do app (`servico.ts:698`, `retrato().tasks`), o `uso.json` não o guarda e o canal não tem comando para lê-lo. P5 quer o valor no evento de conclusão, que o script grava.

**Escolha:** `workers.executar` ganha o caso `consumo`: mensagem `{ tipo: 'worker', comando: 'consumo', task }` (o `pedir` do `canal.mjs` já manda assim), exige o orquestrador da task como leitura (`exigirOrquestrador(terminal, task, false)`, `workers.ts:185`) e responde `ConsumoNaConclusao | null` vindo de uma dependência nova `consumoDaTask(projetoId, task)`. O `index.ts` liga essa dependência a `consumoNaConclusao(uso.retrato().tasks[`${projetoId}/${task}`], new Date())`. O script chama antes de gravar a conclusão, com limite de 15 s.

```ts
// app/src/shared/uso.ts (contrato)
export type ConsumoNaConclusao = {
  custo: number | null        // total.custo
  semPreco: boolean           // total.semPreco
  tokens: Tokens              // total.tokens
  parcial: boolean            // total.parcial || lendo
  motivoParcial: string | null // 'há parte sem transcrição' | 'a primeira leitura não terminou' | os dois com '; '
  lidoEm: string              // ISO
  linha: string               // textoDosTokens(total.tokens) + ' · ' + textoDoCusto(total), sem a parte "parcial"
}
export function consumoNaConclusao(c: ConsumoDaTask | undefined, agora: Date): ConsumoNaConclusao | null // undefined → null
```

**Por quê:**
- O número sai do mesmo `retrato()` que o painel lê (`estado.ts:436`), então "igual ao do painel naquele momento" vale por construção (A-008).
- Reusa o canal, a ficha e a checagem de orquestrador que já existem; nenhuma conexão nova.
- O app antigo responde `comando desconhecido: consumo` (`workers.ts:426`), que o script trata como "sem consumo + aviso".

**Alternativas rejeitadas:**
1. O script ler o `uso.json`: o total não está lá (premissa 8).
2. O script recalcular das transcrições: duplica o tracker e dá número diferente do painel.
3. O app gravar sozinho ao ver o `task-concluida` (um evento a mais e a linha no `registro.md`): P5 quer o valor no próprio evento de conclusão, e o app escreveria no `registro.md` ao mesmo tempo que o orquestrador o edita.
4. Um `tipo` novo no canal (`'uso'`) e uma função nova no `canal.mjs`: mais código para o mesmo efeito; o despacho de `tipo: 'worker'` já confere ficha e vínculo.

**Consequências:**
- O comando é de leitura e não muda nada no app.
- Fora do app não há tracker: o script nem pergunta.

### Decisão 7: gravação do consumo na conclusão

| Atributo | Valor |
|---|---|
| **Status** | Aceita |
| **Data** | 26/11/2026 |

**Escolha:**
- `concluirTask(projeto, id, consumo = null)` mantém as recusas de hoje primeiro. Com `consumo`, o evento `task-concluida` leva `resumo` e `consumo` (sem o campo `linha`, que só serve para montar o texto); sem, o evento é o de hoje, byte a byte nos campos.
- `resumo` = `consumo na conclusão: <linha>` mais ` · parcial (<motivoParcial>)` quando `parcial`.
- Com `registro.md` na pasta: acrescenta, no fim, a seção `## Consumo` se ela não existir e a linha `- <dd/mm/aaaa hh:mm>, na conclusão: <linha>[ · parcial (<motivoParcial>)]`, com a hora local de `lidoEm`. Sem `registro.md`: não cria.
- `orq.mjs task concluir`: com `noApp()`, chama `pedir('consumo', { task }, 15_000)` depois de conferir que a task pode ser concluída (a recusa de hoje sai antes de qualquer pedido) e antes de `concluirTask`. Erro do canal ou resposta `null` viram `aviso: "consumo não gravado: <motivo>"` na saída e conclusão sem consumo. Fora do app, nenhum pedido e nenhum aviso.

**Por quê:** a ordem garante que uma recusa da conclusão não gera pedido ao app, e que a falha do app não impede a conclusão (DEFINE, "Quando não grava").

**Consequências:** `concluirTask` continua chamável pelos testes e pelo app sem o terceiro argumento.

---

## Manifesto de arquivos

Sem banco, sem dependência nova. U1 e U2 não dependem uma da outra: as duas na onda 1. Os arquivos que as duas tocam (`index.ts`, `sessoesDoApp.ts`) mudam em trechos diferentes; quem integra por último traz o outro antes.

| # | Arquivo | Ação | Função | Agente | Depende de | Unidade | Onda | Contrato |
|---|---|---|---|---|---|---|---|---|
| 1 | `app/scripts/gancho.cjs` | Alterar | `decidirGate` (G1 a G18, rótulos, mensagem fixa), saída JSON no callback da escrita, repasse ao canal como hoje, exportação para teste | (geral) | - | U1 | 1 | Entrega a mensagem fixa e os rótulos que a skill pode citar |
| 2 | `app/src/main/terminais/__fixtures__/gate-eventos.json` | Criar | Eventos `PreToolUse` de exemplo: os casos de AT-G01 a AT-G07 (negar e passar), um com `agent_id`, um de PowerShell, um MCP de cada prefixo, um JSON sem `tool_name`; o malformado fica como texto no próprio teste | (geral) | - | U1 | 1 | - |
| 3 | `app/src/main/terminais/ganchos.test.ts` | Alterar | Tabela de casos de `decidirGate` (negar e passar, com o rótulo); gancho em processo com papel `worker`, `orquestrador` e sem papel; evento malformado; canal fora do ar; canal recebendo o evento negado; JSON do settings do worker | (geral) | 1, 2, 4 | U1 | 1 | - |
| 4 | `app/src/main/terminais/ganchos.ts` | Alterar | `montarSettings` com variante do worker (`permissions.deny` S1 a S7; sem node, só `permissions`); `gravarSettings` dos dois arquivos | (geral) | - | U1 | 1 | Entrega a lista de regras S1 a S7 |
| 5 | `app/src/main/index.ts` | Alterar | Grava `ganchos.json` e `ganchos-worker.json` e passa os dois a `criarSessoesDoApp` (U1); liga `consumoDaTask` ao `uso.retrato()` (U2) | (geral) | 4, 9 | U1 e U2 | 1 | - |
| 6 | `app/src/main/terminais/sessoesDoApp.ts` | Alterar | `ORQ_APP_PAPEL` em `iniciarProcesso`; settings por papel em `argumentosDoClaude` e nas chamadas (abertura e retomadas) (U1); repassa `consumoDaTask` a `criarWorkers` (U2) | (geral) | 4, 8 | U1 e U2 | 1 | - |
| 7 | `app/src/main/terminais/sessoesDoApp.test.ts` | Alterar | Worker aberto e retomado com `ORQ_APP_PAPEL=worker` e o settings do worker; orquestrador e conversa com o papel deles e o settings comum; o pedido continua o último argumento | (geral) | 6 | U1 | 1 | - |
| 8 | `app/src/main/canal/workers.ts` | Alterar | Caso `consumo` (orquestrador da task, leitura) e dependência `consumoDaTask` | (geral) | 9 | U2 | 1 | Entrega ao script `ConsumoNaConclusao \| null` |
| 9 | `app/src/shared/uso.ts` | Alterar | `ConsumoNaConclusao` e `consumoNaConclusao` | (geral) | - | U2 | 1 | Entrega o formato do `consumo` no evento |
| 10 | `app/src/shared/uso.test.ts` | Alterar | `consumoNaConclusao`: completo, `parcial` por falta de transcrição, por `lendo`, pelos dois; `semPreco`; `undefined` → `null`; `linha` igual a tokens + custo do painel | (geral) | 9 | U2 | 1 | - |
| 11 | `app/src/main/canal/workers.test.ts` | Alterar | `consumo` pelo orquestrador devolve o da dependência; worker e terminal de outra task recusados; task sem consumo → `null` | (geral) | 8 | U2 | 1 | - |
| 12 | `plugin/skill/orq/scripts/registro.mjs` | Alterar | `concluirTask(projeto, id, consumo)`: evento com `resumo` e `consumo`; seção `## Consumo` no `registro.md` existente | (geral) | - | U2 | 1 | Entrega os campos do evento `task-concluida` |
| 13 | `plugin/skill/orq/scripts/registro.test.mjs` | Alterar | Conclusão com consumo (evento e `registro.md`; concluir de novo é recusado, A4), com `parcial`, sem `registro.md`, sem consumo (evento igual ao de hoje), recusas sem gravar nada | (geral) | 12 | U2 | 1 | - |
| 14 | `plugin/skill/orq/scripts/orq.mjs` | Alterar | `task concluir` pede `consumo` no app antes de `concluirTask`; `aviso` quando não grava; nada fora do app | (geral) | 12 | U2 | 1 | Consome o comando `consumo` do canal (linha 8) |
| 15 | `plugin/skill/orq/scripts/canal.test.mjs` | Alterar | `task concluir` contra canal falso: com resposta (consumo gravado), com recusa `comando desconhecido: consumo` e sem resposta (conclui com `aviso`), fora do app (sem pedido) | (geral) | 14 | U2 | 1 | - |
| 16 | `plugin/skill/orq/SKILL.md` | Alterar | Passo "6. Fechar": uma frase sobre o consumo gravado sozinho e o `aviso` | (geral) | 14 | U2 | 1 | - |
| 17 | `README.md` | Alterar | Linha 84: modo real (varia; `auto` o mais comum), gate dos workers do Claude em qualquer modo, segredos e o limite; `:165` fica | (geral) | 1, 4 | U1 | 1 | - |

**Total:** 17 linhas (1 arquivo criado, 16 alterados).

## Atribuição de agentes

| Agente | Arquivos | Por quê |
|---|---|---|
| (geral) | 1 a 17 | Os agentes do projeto (`.claude/agents/`) são de Python, Supabase e fluxo SDD; nenhum cobre Electron, node puro ou vitest. O build faz direto, no Opus 5.5 (`xhigh` em U1, unidade de risco) |

---

## Padrões de código

### Exportação para teste sem mudar o gancho

```js
// app/scripts/gancho.cjs (forma; nomes livres)
function decidirGate(evento) { /* → { rotulo } | null, nunca lança para fora do try de quem chama */ }
module.exports = { decidirGate, MENSAGEM: (rotulo) => `Ação negada pelo app Orquestrador nas sessões de worker: ${rotulo}. Suba ao orquestrador: pare e termine com STATUS: BLOCKED, dizendo o que precisava rodar e por quê.` }
if (require.main === module) rodarComoGancho()
```

```ts
// app/src/main/terminais/ganchos.test.ts
import { createRequire } from 'node:module'
const { decidirGate } = createRequire(import.meta.url)(GANCHO) as { decidirGate: (e: unknown) => { rotulo: string } | null }
```

### Rodar o gancho e ler o stdout

O `rodarGancho` de hoje ignora o stdout (`ganchos.test.ts:32`). O teste novo captura o stdout e confere: com negação, um JSON com `hookSpecificOutput.permissionDecision === 'deny'` e a mensagem com o rótulo; sem negação, stdout vazio; nos dois, código 0.

### Pedido de consumo no script

```js
// plugin/skill/orq/scripts/orq.mjs (forma)
let consumo = null
let aviso = null
if (noApp()) {
  try {
    consumo = await pedir('consumo', { task: opcoes.task }, 15_000)
    if (!consumo) aviso = 'consumo não gravado: o tracker não tem consumo desta task'
  } catch (erro) {
    aviso = `consumo não gravado: ${erro.message}`
  }
}
```

---

## Fluxo de dados

```text
U1
1. O Claude Code do worker vai chamar Bash/PowerShell/MCP → dispara PreToolUse para cada gancho da sessão (Orca e app)
2. gancho.cjs: papel worker + regra casa → stdout deny com a mensagem; repasse ao canal; sai com 0
3. Claude Code: deny vence allow e o modo (A-001, A-002); o agente recebe a mensagem como resultado da ferramenta
4. Read/cat de um segredo → permissions.deny do ganchos-worker.json nega antes do gancho importar

U2
1. Orquestrador roda task concluir
2. Script confere a conclusão; no app pede 'consumo' → app lê uso.retrato() da task → ConsumoNaConclusao
3. Script grava task.json, o evento task-concluida com resumo e consumo, e a linha em ## Consumo
4. Painel mostra o evento com o resumo; o tracker continua usando o task-concluida como fim da task (ligacoes.ts:99-103)
```

## Pontos de integração

| Sistema | Tipo | Autenticação |
|---|---|---|
| Claude Code (ganchos `PreToolUse`, `permissions.deny`, `--settings`) | Processo filho, JSON no stdin/stdout | Nenhuma |
| Canal local do app | Pipe nomeado, uma mensagem JSON por conexão | Ficha por terminal (como hoje) |

## Impacto em banco

Nenhum.

---

## Estratégia de testes

| Tipo | Escopo | Arquivos | Ferramenta |
|---|---|---|---|
| Typecheck e unidade do app | Tudo em `app/` | `ganchos.test.ts`, `sessoesDoApp.test.ts`, `workers.test.ts`, `uso.test.ts` | `npm run check` em `app/` (tsc + vitest) |
| Gancho alimentado com eventos | `gancho.cjs` como processo, com `__fixtures__/gate-eventos.json` e um evento malformado | `ganchos.test.ts` | vitest |
| Registro da skill | `concluirTask` | `registro.test.mjs` | `npm run test:registro` |
| Script contra canal falso | `task concluir` | `canal.test.mjs` | `node --test plugin/skill/orq/scripts/canal.test.mjs` |
| Aceite manual | Worker e orquestrador reais no app, repositório de rascunho sem remoto | Passo a passo no relatório de build | App em `npm run dev`, skill reinstalada |

**Qual teste prova cada critério do DEFINE:**

| Critério / AT | Prova automática | Prova manual |
|---|---|---|
| G1 a G18 negados com rótulo (AT-G01 a AT-G04, AT-G06) | `ganchos.test.ts`: tabela de `decidirGate`, uma linha por exemplo do DEFINE, e o gancho em processo com os eventos da fixture conferindo o JSON do stdout | AT-G01 a AT-G04, AT-G06 num worker real |
| 0 falso positivo (AT-G05) | Tabela: cada exemplo de "continuam liberados" devolve `null`; em processo, stdout vazio | AT-G05 |
| Subagente (AT-G07) | Evento da fixture com `agent_id` negado | AT-G07 |
| Qualquer modo (AT-G08) | — (é comportamento do Claude Code, A-001) | AT-G08 em `auto` e `bypassPermissions` |
| Orquestrador e conversa fora (AT-G09, AT-S03) | Gancho com `ORQ_APP_PAPEL=orquestrador` e sem a variável: stdout vazio. `sessoesDoApp.test.ts`: orquestrador e conversa com o settings comum | AT-G09, AT-S03 |
| Retomada (AT-G10) | `sessoesDoApp.test.ts`: worker retomado com papel e settings do worker | AT-G10 |
| Erro do gancho deixa passar (AT-G11) | Gancho com `{nao é json` e com JSON sem `tool_name`: código 0, stdout vazio, < 2 s | — |
| App fora do ar (AT-G12) | Gancho com canal inexistente e evento de push: stdout com a negação, código 0, < 2 s | — |
| Estado e Fluxo intactos (AT-G13) | Testes de hoje do gancho (repasse, `SubagentStop` grande) passam; o evento negado chega ao canal falso | AT-G13 |
| Segredos S1 a S7 (AT-S01, AT-S02) | `ganchos.test.ts`: JSON do settings do worker tem exatamente as 8 regras; o comum não tem `permissions` | AT-S01, AT-S02 (A-003, A-004) |
| Consumo igual ao painel (AT-C01) | `uso.test.ts` (`consumoNaConclusao` sobre um `ConsumoDaTask` montado) e `workers.test.ts` (o canal devolve o da dependência) | AT-C01 com captura do painel |
| Parcial (AT-C02) | `uso.test.ts` e `registro.test.mjs` | AT-C02 |
| Fora do app, app antigo, sem resposta (AT-C03, AT-C04) | `canal.test.mjs` | — |
| Task rápida, dado antigo (AT-C05, AT-C06) | `registro.test.mjs` | AT-C06 |
| Quem lê (AT-C07) | `workers.test.ts` | — |
| README e skill | — | Leitura do diff |

**Antes do aceite manual:** listar as ferramentas MCP de uma sessão real de worker com o plugin do Supabase autenticado e, se possível, com o `coolify` ligado, e registrar os nomes no relatório de build (A-006, A-007). Se um nome divergir de G8 a G10, parar e subir ao orquestrador.

## Tratamento de erro

| Erro | Tratamento | Repete? |
|---|---|---|
| Evento do gancho não é JSON, ou sem `tool_name` | A ação passa; repasse como hoje (o atual já sai sem repassar quando o JSON é inválido) | Não |
| Exceção dentro de `decidirGate` | A ação passa | Não |
| Canal fora do ar com negação | A negação vale; o repasse falha calado como hoje | Não |
| `ganchos-worker.json` não pôde ser gravado | O app registra no log e abre o worker com o settings comum; o gate de comandos continua (vem do gancho), os segredos não. Nunca impedir a abertura | Não |
| Canal recusa, não responde ou é antigo no `task concluir` | Conclui sem consumo; `aviso` na saída | Não |
| Tracker sem a task | `null` → conclui sem consumo, com `aviso` | Não |

## Segurança

- O gate segura acidente, não adversário (DEFINE, "Limite aceito"). O README diz isso.
- Os segredos negados não entram em nenhum arquivo novo: o `ganchos-worker.json` só tem os padrões de caminho.
- Nenhuma credencial é lida, copiada ou registrada pelo build; o AT-S01 confere a negação sem mostrar conteúdo (rodar contra `.env` de teste quando possível).
- O comando `consumo` é leitura e só responde ao orquestrador da task, pela ficha do terminal.

## Histórico

| Versão | Data | Autor | Mudança |
|---|---|---|---|
| 1.0 | 26/11/2026 | Claude (worker da task) | Versão inicial |
| 1.1 | 26/11/2026 | Claude (worker da U1) | Consequência da Decisão 5: `bash -c` (D-006), `cmd /c` e `powershell -c` (retrabalho 1 da U1) passam a ser lidos |
| 1.2 | 27/11/2026 | Claude (worker da correção final) | Achados da revisão final. A1: `consumoNaConclusao` recebe o `UsoNoRetrato.formatos` e, com aviso de um formato do consumo (`avisosDoConsumo`, o mesmo da etiqueta do painel), grava `parcial` com o motivo `formato desconhecido: <formatos>`. A4: `recusaDeConcluir` recusa task já concluída, sem gravar outro evento nem outra linha de consumo. A3: `README.md` deixa de dizer que o trabalho vai sempre para workers |

## Próximo passo

`/build .claude/sdd/features/DESIGN_AJUSTES_ORQUESTRACAO.md` para U1 e U2, onda 1, depois das respostas às perguntas abertas do DEFINE ou com as listas como estão.
