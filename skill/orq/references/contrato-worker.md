# Contrato do worker

> Como escrever o brief de um worker e como ler o que ele devolve. Adaptado da skill alethe-orchestrate (Kc1t/alethe-orchestrate-skill, licença MIT).

Um brief vago é a parte mais cara da orquestração: o worker gasta o turno inteiro numa direção errada e a repetição paga de novo. O worker não leu a sua conversa nem os documentos que você leu; ele sabe só o que o brief diz.

## Antes de enviar: dê nota ao brief

| Parte | Nota |
|---|---|
| Objetivo | 0 ausente, 1 vago, 2 claro, 3 claro e testável |
| Resultado esperado | 0 ausente, 1 vago, 2 claro, 3 checável por um comando ou por um diff |
| Escopo | 0 nenhum, 1 uma direção, 2 os caminhos que ele possui e os que não pode tocar |
| Restrições | 0 nenhuma, 1 algumas, 2 as regras do projeto e os limites que se aplicam |

Abaixo de 7, leia mais ou suba a dúvida à pessoa que usa o app antes de iniciar o worker.

## O brief, nesta ordem

0. Grave o brief inteiro num arquivo (`.claude/orq/tasks/<task>/brief-<nome>.md`) e passe o caminho em `orq.mjs worker abrir --brief`: o worker recebe só "leia o brief em ... e execute".
1. Uma linha dizendo onde esta unidade se encaixa na task.
2. O objetivo e a definição de pronto, escritos como checagens que passam ou falham. Se o pedido vale em mais de um lugar ("no sistema inteiro", "em todas as telas"), rode você a busca antes e ponha no brief o comando e a lista que saiu: sem ela, o worker corrige os lugares que encontra e para. O pronto passa a exigir duas coisas:
   - uma resposta por item da lista: já certo, corrigido ou não se aplica, com o motivo;
   - à parte, as outras formas do mesmo problema, que o worker procura lendo o código (a busca só acha o texto que você procurou): corrige as que estão nos caminhos dele e só relata as de fora.

   Na entrega, repita a busca: toda linha que a busca ainda devolver precisa de uma resposta que a explique. Lista longa vai numerada num arquivo ao lado do brief, com as respostas em outro, no caminho que o brief der; se for demais para um worker, divida por pasta. Nunca mande só uma amostra.
3. Os caminhos que o worker possui e o que ele deve deixar intocado. Para worker de leitura, diga "somente leitura". Com lista de lugares, os caminhos cobrem todos os itens dela, ou o brief diz quais ficam de fora.
4. Decisões e interfaces de etapas anteriores que ele não descobre sozinho. Aponte para arquivos em vez de colar conteúdo.
5. Como você resolveu qualquer ambiguidade que notou no pedido.
6. As checagens a rodar, com os comandos exatos, dizendo qual deles é a suíte inteira do fim.
7. As regras fixas abaixo, copiadas no fim de todo brief.

Um brief descreve uma unidade, não a história da sessão.

### O `--papel` do worker

O `--papel` vira o título do worker na lista de Conversas, no painel da task e no node do Fluxo (acima de ~48 caracteres a tela corta). Escreva uma frase nominal curta, até ~40 caracteres, dizendo o que o worker faz e em quê: "Corrigir o envio pelo chat", "Revisar a aba Fluxo (leitura)". Sem "autor:" nem "worker:" como prefixo (a tela já diz que é um worker). O número da rodada só entra quando houver mais de uma: "Avaliar o logo (rodada 2)".

### Regras fixas de todo brief

```text
- Não delegue, não inicie outros agentes.
- Não faça commit fora da sua branch, push, merge, deploy nem migration. Se a tarefa parecer exigir, pare e pergunte.
- Se faltar informação para decidir algo que muda a entrega, pergunte ao orquestrador em vez de supor.
- Testes, se você edita arquivos: durante o trabalho, rode os testes do que mudou; a suíte inteira que o brief indicar, uma vez, no fim, porque ela ocupa a máquina que os outros agentes também usam.
  - Se a suíte falhar, corrija, rode o que falhou e repita a suíte. Falha que já existia e que o brief não manda corrigir, você só relata.
  - Se mudar algo depois dela, rode os testes do que mudou e repita a suíte, salvo se for só comentário ou texto, e nenhum teste ler o arquivo (procure antes).
  - Os comandos exatos do brief valem como estão escritos, inclusive o que ele manda repetir até passar. A regra corta repetição, não checagem: o que não rodou vai no SUMMARY.
- Termine com duas linhas:
  STATUS: DONE | DONE_WITH_CONCERNS | BLOCKED | NEEDS_CONTEXT
  SUMMARY: <uma linha com o que foi feito, os arquivos alterados e as checagens que rodou>
```

## Trava do PC

Vale para você e para todo worker. O worker não lê esta skill: copie o item abaixo no fim do brief, junto com as regras fixas. Num PC sem a trava ele não muda nada, porque nada é recusado por ela.

- **Recusa da trava e pedido de "sim".** Num PC preparado, o Claude Code recusa gravar fora da pasta de trabalho e pede "sim" para apagar, mudar permissão de pasta e mandar algo para a rede. Quando um Write ou Edit for recusado pela trava, ou um comando pedir "sim", pare e avise; nunca tente de novo por script, por shell nem por outro comando. Quem responde o "sim" é a pessoa.

## Navegador de teste

Vale para você e para todo worker. Quando a unidade abre navegador (captura de tela, PDF, teste de interface), copie o item abaixo no fim do brief, junto com as regras fixas.

- **Navegador de teste.** Cada Chrome aberto com perfil novo (`--user-data-dir` inédito, ou o perfil temporário do Playwright e do Puppeteer) testa uma senha em branco na conta do Windows e soma uma senha errada. Com 10 em 10 minutos, somando todos os agentes, o Windows bloqueia o login da pessoa. Abra um navegador por script e faça todas as telas, imagens e PDFs em páginas dele; se precisar chamar o `chrome.exe` várias vezes, use sempre a mesma pasta de perfil, uma chamada por vez. Nunca um perfil por imagem nem aberturas em paralelo.

## Computer use

Só num worker do Claude aberto numa conversa com computer use ligado (você vê as ferramentas `mcp__houdini-computer__*`). Quando a task precisa que o worker opere um app pela tela, o brief diz qual app e o que fazer nele, e leva este item, junto com as regras fixas:

- **Computer use.** Você tem as ferramentas `mcp__houdini-computer__*` para operar apps aprovados pelo Marcus. Use só no app que este brief cita, e só quando arquivo, shell ou CLI não resolvem. Cada app novo pede aprovação ao Marcus por um cartão; negado ou sem resposta, pare e relate, sem tentar outro app nem outro caminho para o mesmo fim. Nunca digite senha: se o app pedir login, pare e relate. Nunca envie, compre, apague nem salve além do que este brief pede com essas palavras. Prefira as ações por elemento, em segundo plano; o modo captura (mouse e teclado reais) espera a vez e ocupa a tela do Marcus. Termine com o que fez em cada app.

Sem computer use na conversa, não peça operação de app pela tela: o worker não tem as ferramentas e o app as nega.

## Modelo e effort do worker

No app, todo worker abre com `--modelo`, `--effort` e `--motivo-modelo`, seja do Claude, do Codex (`--agente codex`), do Antigravity (`--agente agy`; no agy o nível costuma vir no id do modelo e aí não vai `--effort`, ver "Codex e Antigravity") ou do OpenCode (`--agente opencode`, sem `--effort`, mesma seção). Escolha pelo trabalho que o brief pede e pelo modo de gasto da conversa, na hora, e escreva o porquê numa linha que o Marcus lê no painel da task e no node do Fluxo, no formato "<por que este modelo>; <por que este effort>" (até 300 caracteres, sem quebra de linha). O motivo explica os dois, não só o modelo. Motivo genérico ("padrão", "melhor modelo") não serve: diga o trabalho.

Saiu modelo novo, ou os perfis vão mudar? Leia `references/revisao-a-cada-modelo.md`; numa task comum, não.

### O modo de gasto da conversa

Uma conversa aberta pelo app tem um modo de gasto, um de cinco, do mais barato ao mais caro: Ultra Econômico, Econômico, Padrão, Máximo ou All In. Você fica sabendo por três caminhos:

- **A mensagem que abriu a conversa** traz, antes de "Leia o pedido", a frase `Modo de gasto: <Rótulo> (gasto=<valor>).`, com o valor `ultra-economico`, `economico`, `padrao`, `maximo` ou `all-in`. É o modo inicial.
- **O aviso de troca**, que o app digita quando você está parado: `O Marcus trocou o modo de gasto da conversa C-xxxxxx para <Rótulo> (gasto=<valor>). Abra os próximos workers no perfil deste modo; os que já estão abertos seguem como estão.` Dali em diante, todo worker novo abre no perfil novo, inclusive um worker novo para refazer uma entrega devolvida. Os workers já abertos não mudam: não os encerre nem os reabra por causa da troca, e o retrabalho mandado com `worker enviar` segue no modelo em que o worker abriu. Anote a troca no `registro.md` de cada task aberta da conversa.
- **O campo `gasto` de `.claude/orq/conversas/C-xxxxxx.json`** (ao lado do pedido, na pasta principal do projeto) é a fonte da verdade do modo atual. Leia-o ao retomar a conversa e sempre que tiver dúvida. Se ele disser um modo diferente do da frase ou do último aviso, vale o do arquivo: o aviso pode estar na fila esperando você parar.

O modo vale para todas as tasks da conversa, não para uma task só. Conversa sem a frase e sem `gasto` no arquivo (aberta antes dos modos) não tem modo: siga "Conversa sem modo", abaixo.

Você não troca o seu próprio modelo: não digite `/model` nem `/effort`, nem em você nem num worker (o `/effort` digitado grava o nível como padrão do Marcus). Você passa ao perfil do modo novo quando o app te retomar.

### Tipos de trabalho

- **Build**: escrever código de entrega ou rodar `/workflow:build`. É regra do Marcus: sempre `claude-opus-5-6`, em todos os modos, e nunca o Codex. Sair dela só com o motivo dizendo por quê. A exceção é o Modo OpenCode (abaixo), em que o build também vai ao OpenCode.
- **Julgamento sobre o material**: documento SDD (brainstorm, define, design, slice), revisor, avaliador, leitor de premissa. O erro aqui só aparece depois que outros já dependem dele.
- **Levantar fatos com fonte**: leitor do `planejar-grande`, mapear uma área no `explorar-antes`, ler logs. Em volume, quando há várias sub-perguntas ou áreas independentes de leitura, abra **um worker só**, que reparte a leitura em subagentes em paralelo (ferramenta Agent, `Explore` ou `general-purpose`) e junta os achados; não abra um worker por sub-pergunta. Veja "Levantar fatos com subagentes", abaixo.
- **Mecânico com checagem**: trabalho em código com padrão dado e checagem que pega erro, como o mesmo ajuste em vários arquivos ou testes num padrão que já existe.

### Perfis

Ponto de partida de cada tipo de trabalho em cada modo. É a mesma tabela de `PERFIS` em `app/src/shared/gasto.ts`, no repositório do app; o teste `scripts/perfis.test.mjs` falha se as duas divergirem.

| Trabalho | Ultra Econômico | Econômico | Padrão | Máximo | All In |
|---|---|---|---|---|---|
| Build | `claude-opus-5-6` `low` | `claude-opus-5-6` `medium` | `claude-opus-5-6` `high` (`claude-opus-5-6` `xhigh` em unidade de risco) | `claude-opus-5-6` `xhigh` | `claude-opus-5-6` `max` |
| Julgamento | `claude-sonnet-5-6` `medium` | `claude-sonnet-5-6` `high` | `claude-opus-5-6` `high` | `claude-fable-5-2` `high` | `claude-fable-5-2` `xhigh` |
| Levantar fatos | `claude-haiku-5-5` `low` | `claude-haiku-5-5` `low` | `claude-sonnet-5-6` `medium` (`claude-haiku-5-5` `low` em volume mecânico) | `claude-sonnet-5-6` `high` | `claude-opus-5-6` `high` |
| Mecânico com checagem | Codex (`--agente codex`) `gpt-6-luna` `medium` (Antigravity (`--agente agy`) `gemini-4-hydrogen-medium` em cota do Codex no fim) | Codex (`--agente codex`) `gpt-6.2-sol` `medium` (Antigravity (`--agente agy`) `gemini-4-hydrogen-high` em cota do Codex no fim) | `claude-sonnet-5-6` `medium` (Codex opcional) | `claude-sonnet-5-6` `high` (Codex opcional) | `claude-sonnet-5-6` `high` (Codex opcional) |
| Fable 5.2 | Nunca, nem subindo um degrau | Nunca, nem subindo um degrau | Só em exceção: entrega devolvida duas vezes pelo mesmo motivo no Opus 5.6, ou revisão final de uma unidade de risco | Liberado para julgamento e revisão final | Liberado para julgamento e revisão final |
| Orquestrador (você; quem escolhe é o app) | `claude-sonnet-5-6` `medium` | `claude-opus-5-6` `low` | `claude-opus-5-6` `medium` | `claude-opus-5-6` `high` | `claude-opus-5-6` `xhigh` |

No Ultra Econômico você mesmo roda no Sonnet 5.6, o único modo com o orquestrador fora do Opus: o build continua no Opus 5.6, só com `low`.

"Volume mecânico" é volume grande de listar, contar ou extrair um campo, em que a sua conferência pega o erro.

### Levantar fatos com subagentes

Ler e levantar fatos em volume é trabalho de subagente, não de vários workers. Um worker só, no perfil de "levantar fatos" do modo, abre os subagentes em paralelo, recebe de cada um um resumo e devolve a você os achados já juntos. Assim se gasta menos: cada worker é uma sessão inteira, enquanto o subagente devolve só o resumo e não ocupa o contexto de quem o abriu.

- **O brief desse worker diz:**
  - quantos subagentes abrir, no máximo, e a sub-pergunta ou área de cada um;
  - o tipo de subagente (`Explore` para localizar e ler trechos; `general-purpose` quando precisa de web ou de vários passos);
  - o formato que cada subagente devolve (achado, evidência com arquivo e linha, trecho ou URL, e o que ficou incerto);
  - o formato da devolução do worker: os achados por sub-pergunta, os conflitos entre eles e as lacunas, terminando com `STATUS:` e `SUMMARY:`.
- **O worker confere:** o resumo de um subagente é uma afirmação. Antes de devolver, o worker confere a evidência dos achados que sustentam a resposta (abre o arquivo e a linha citados) e marca o que não conferiu.
- **Continua sendo worker em sessão própria:** quem escreve código ou documento de entrega, quem faz julgamento (documento SDD, revisor, avaliador, leitor de premissa) e frentes que você quer acompanhar e interromper uma a uma. Subagente não tem worktree própria, não recebe retrabalho e roda no modelo do próprio cabeçalho, fora do modo de gasto.
- **Exceção:** as frentes de leitura de fontes diferentes que precisam de alcance separado (um lê só a web, outro só o código) podem continuar em workers separados no `time-especialistas`. Cada um desses workers pode, por sua vez, usar subagentes para a própria leitura.

### Regras do modo

- **O motivo cita o modo.** Comece o `--motivo-modelo` pelo rótulo do modo, por exemplo "Econômico: julgamento do define no Sonnet 5.6; high é o ponto de partida do modo".
- **Sair do perfil: só um degrau acima, com motivo.** Um degrau é um effort a mais (`low`→`medium`→`high`→`xhigh`→`max`) no mesmo modelo, ou um modelo acima (Haiku→Sonnet, Sonnet→Opus) no mesmo effort; nunca os dois juntos, nunca dois degraus. O degrau conta a partir do ponto de partida do tipo de trabalho, e a variação entre parênteses da tabela já é ponto de partida quando o caso dela se aplica. O motivo diz o que pediu mais: "Econômico, um degrau acima: a entrega voltou duas vezes pelo mesmo teste; ...". Abaixo do perfil pode, com motivo. No All In, o build já parte do Opus 5.6 `max`: não há degrau acima para ele.
- **Fable 5.2 segue a linha "Fable 5.2" da tabela.** No Ultra Econômico e no Econômico, nunca: nem como degrau, nem em revisão final. No Padrão, só nas duas exceções. No Máximo e no All In, liberado para julgamento e revisão final.
- **Ultra Econômico e Econômico, mecânico com checagem: Codex.** Abra com `orq.mjs worker abrir --agente codex --modelo <id> --effort <nível> --motivo-modelo "..."`, no modelo e no effort da tabela (`gpt-6-luna` `medium` no Ultra Econômico, `gpt-6.2-sol` `medium` no Econômico). Se a cota do Codex estiver no fim (o chip do Codex no rodapé do app acima de 90% em 5h ou na semana), abra no Antigravity, como diz a variação entre parênteses: `--agente agy --modelo gemini-4-hydrogen-medium` (ou `-high` no Econômico), sem `--effort`. Só o que é mecânico de fato vai para eles; build continua no Opus 5.6. Antes, confira que a tarefa cabe num executor sem conversa (sem stdin) e com shell, e que o brief traz a checagem exata que pega erro. Se o app recusar com "não achei o codex", não troque de agente por conta própria: grave uma nota e suba uma decisão (categoria `tecnica`) com as opções "abrir no Claude, `claude-sonnet-5-6` `low`" e "esperar o Codex ser instalado"; as outras frentes da task seguem.
- **Padrão, Máximo e All In: o Codex é opcional** no mecânico com checagem, a seu critério, com as mesmas conferências: `gpt-6.2-sol` `medium`, ou `high` se o Sonnet do perfil estaria em `high`. O agy só quando a cota do Codex estiver no fim.
- **Subagentes não são forçados.** O modo vale para os workers que você abre, não para os subagentes deles nem para os seus: cada subagente roda no modelo do próprio cabeçalho (ver "O que o modelo do worker não controla").

### Conversa sem modo

É o critério de antes dos modos: a coluna Padrão da tabela como ponto de partida, sem o teto de um degrau, e o motivo não cita modo. Subir o effort (`xhigh`, `max`) é a primeira alavanca antes de trocar de modelo; o motivo diz o que pediu mais. Suba o build para `xhigh` em unidade de risco ou depois de uma entrega devolvida. Use `claude-fable-5-2` quando for necessário: o problema já derrubou um worker no Opus 5.6 (entrega devolvida pelo mesmo motivo duas vezes), ou a revisão final de uma unidade de risco; o motivo diz qual dos dois. O Codex é opcional no mecânico, como no Padrão.

### Modo OpenCode

Ligado pelo Marcus na janela Nova conversa, ao lado do modo de gasto. Você fica sabendo pela frase `Modo OpenCode: ligado (opencode=true).`, que a mensagem que abriu a conversa traz logo depois da do modo de gasto e antes de "Leia o pedido", e pelo campo `opencode: true` de `.claude/orq/conversas/C-xxxxxx.json`, a fonte da verdade. Sem a frase e sem o campo, o modo está desligado e nada desta seção vale. Ele é escolhido na abertura e não troca no meio da conversa.

Com o modo, **todo worker** de todas as tasks da conversa abre no OpenCode, só nos modelos pagos do OpenCode Go desta tabela. É a mesma tabela de `MODELOS_DO_MODO_OPENCODE` (e, na linha do orquestrador, `ORQUESTRADOR_DO_MODO_OPENCODE`) em `app/src/shared/modoOpencode.ts`; o teste `scripts/perfis.test.mjs` falha se as duas divergirem. Todos retêm 0 dias e não treinam com o que recebem.

| Trabalho | Principal | Reserva |
|---|---|---|
| Orquestrador (você; ainda não vale, ver abaixo) | `opencode-go/hy4` | `opencode-go/qwen4-max` |
| Build | `opencode-go/kimi-k3.1-pro` | `opencode-go/glm-5.3` |
| Julgamento | `opencode-go/qwen4-max` | `opencode-go/glm-5.3` |
| Levantar fatos | `opencode-go/mimo-v2.6-flash` | `opencode-go/deepseek-v4.1-flash` |
| Mecânico com checagem | `opencode-go/glm-5.3-flash` | `opencode-go/deepseek-v4.1-flash` |

O `deepseek-v4.1-flash` só funciona com a região "Global" ligada na conta do Go (Settings > Privacy), e a retenção de 0 dias dele é garantida só até 31/12/2026.

- **Como abrir:** `orq.mjs worker abrir --agente opencode --modelo <a coluna Principal do trabalho> --motivo-modelo "Modo OpenCode: ..."`, sem `--effort` (o OpenCode recusa), e com `--worktree <nome>` quando o worker edita código. Os tipos de trabalho são os de "Tipos de trabalho", acima; o build também vai ao OpenCode.
- **Reserva:** só quando o principal falhar (o worker encerra com erro do modelo, ou devolve a mesma entrega errada duas vezes) ou a cota do Go dele acabar. O motivo diz qual dos dois. Se a reserva `deepseek-v4.1-flash` falhar por região, não ligue nada: grave uma nota pedindo ao Marcus a região "Global" ou suba uma decisão.
- **O app recusa** abrir worker de outro agente (Claude, Codex, Antigravity) nessa conversa, e modelo do OpenCode fora da tabela; a recusa lista os aceitos. Se o OpenCode recusar o id da tabela (a conta não tem o modelo), use a reserva e diga no motivo; se recusar os dois, grave uma nota e suba uma decisão (categoria `tecnica`).
- **Você continua no Claude**, no modelo e effort do modo de gasto (a skill só roda no Claude Code). A linha "Orquestrador" da tabela é a escolha para quando o orquestrador também rodar no OpenCode; por ora o app não abre você nela. O modo de gasto não decide mais os workers: a tabela "Perfis" vale só para a linha do orquestrador, e a linha "Fable 5.2" não se aplica. Subagentes seguem não forçados.
- Valem as regras do OpenCode de "Codex e Antigravity", abaixo: pasta sem `.env` nem chave (use `--worktree` também em worker que só lê, se o app recusar a pasta do projeto) e cada comando de shell espera a pessoa aprovar na tela.

### O que o modelo do worker não controla

- `/workflow:build` pode fixar o Opus 5.6 pelo cabeçalho do comando, e subagentes com `model` no cabeçalho rodam no modelo deles (`define-agent`, `brainstorm-agent`, `iterate-agent`, `ship-agent` em `sonnet`; `design-agent` em `opus`). O node mostra o modelo da sessão do worker, não o dos subagentes. Não abra um worker barato esperando que um comando do workflow rode barato.
- Se o worker encerrar logo depois de abrir com erro do Claude Code sobre modelo ou effort (combinação não aceita), abra de novo com outro nível ou modelo e grave uma nota com o que falhou.

### Codex e Antigravity

- **Os modelos vêm do agente instalado.** O app confere `--modelo` e `--effort` contra a lista que o próprio agente dá na hora (Codex: `~/.codex/models_cache.json` ou `codex debug models`; agy: `agy models`; OpenCode: `opencode models`) e, se a leitura falhar, contra uma lista fixa. Se recusar o id da tabela (a conta não tem o modelo, ou ele saiu), a recusa traz a lista aceita: escolha o mais próximo e diga no motivo.
- **Codex** (`gpt-*`): `--effort` aceita `low`, `medium`, `high`, `xhigh`, `max` e, na maioria, `ultra` (raciocínio máximo com delegação automática; não use em mecânico). Os `luna` são os baratos, para tarefa fácil; `sol` é o de uso geral; `astra` é o mais capaz e o mais caro, só se o mecânico exigir raciocínio (e aí pense se não é trabalho do Claude).
- **Antigravity** (`gemini-*`, mas também `claude-*-low|medium|high` e `gpt-oss-*`): o id já traz o nível no fim (`gemini-4-hydrogen-medium`); com esse id, não passe `--effort` (o app recusa). Só os ids sem nível no fim (`gemini-pro-orchestrator*`) aceitam `--effort`. Não use os `claude-*` do agy: gastam a cota do agy para rodar o mesmo Claude que você abre direto.
- **OpenCode** (`--agente opencode`, ids `provedor/modelo` do `opencode models`, como `opencode-go/glm-5.3`): `--modelo` é obrigatório e `--effort` é recusado; os gratuitos (`*-free`, Big Pickle) e os `*-contributor` são recusados (treinam com o que recebem). Ele não entra nos perfis dos modos de gasto: só quando o Marcus pedir ou com o Modo OpenCode (acima). O app recusa abrir (e retomar) o OpenCode em pasta com `.env`, `*.env`, `.env.*` (menos `.env.example` e `.env.sample`), `.pem`, `.key`, `.pfx` ou `.p12` fora de `node_modules`, porque o grep dele lê esses arquivos; use uma worktree limpa. Todo comando de shell dele pede aprovação na tela e quem aprova é a pessoa que usa o app: enquanto a caixa "Permission required" estiver aberta, `worker enviar` é recusado e o worker fica como "esperando você". O pedido inicial é digitado pelo app uns segundos depois de abrir (quando a tela mostra o modelo), não vai na linha de comando.
- **Cota.** O rodapé do app mostra a cota do Claude, a do Codex e a do Antigravity, com o horário em que cada limite volta. Antes de mandar trabalho grande ao Codex ou ao agy, confira o chip; se o limite de 5 horas ou da semana estiver acima de 90%, use a alternativa. O OpenCode não tem chip nem consumo no app.
- **Retomada.** Depois de reiniciar, o app retoma os workers do Codex, do agy e do OpenCode na mesma sessão do CLI, parados; quando não acha a sessão, o aviso diz "não foi retomado" e você decide abrir outro.

## Ler a entrega

| STATUS | O que fazer |
|---|---|
| `DONE` | Conferir o diff e rodar as checagens. Só então registrar a entrega |
| `DONE_WITH_CONCERNS` | Ler as ressalvas antes do diff; cada uma vira correção, pergunta ou nota no registro |
| `BLOCKED` | É uma pergunta de volta: aplique o filtro de decisão. Mude o contexto, o escopo ou o agente antes de reenviar |
| `NEEDS_CONTEXT` | Grave a informação que faltava num arquivo da task e aponte o próximo brief para ele. Não reenvie o mesmo brief |

Registre com `orq.mjs evento --task <task> --tipo worker-entrega --resumo "..." --status <STATUS>`. No app, acrescente `--workerApp <W>` (o id que `worker abrir` devolveu), para a entrega ir para o worker certo no quadro e no fluxo.

No app, `orq.mjs worker esperar --id <W>` devolve o `STATUS` dentro da `ultimaMensagem`, inteira. Se vier `esgotou: true`, o worker ainda trabalha: espere de novo ou leia depois.

## Conferir o trabalho de quem escreveu

- Confira o repositório, não o relato. O resumo e o status são afirmações do worker.
- Leia primeiro as mudanças em testes. Um teste que ficou verde porque foi enfraquecido é uma falha.
- Checagens passando são necessárias, não suficientes.
- Peça retrabalho pelo que falta: o achado e o comportamento esperado, não a tarefa inteira de novo.
- Quem integra é você. O worker não faz merge.

## Brief de revisor ou avaliador

Entregue o pedido, o relato do autor, o diff por caminho e os caminhos do brief do autor e, se houver, do documento SDD. Peça, nesta ordem:

1. Conformidade com o pedido: o que falta, o que sobra, o que foi mal entendido. "Não dá para verificar pelo diff" é resposta válida; palpite não é.
2. Qualidade: cada achado com arquivo e linha, um cenário de falha e a gravidade.
3. O fecho obrigatório:

```text
ORIGEM: plano | execução | não dá para saber, <arquivo:linha que prova>   (só no FAIL)
VERDICT: PASS | FAIL | NOT_PROVEN
NOT CHECKED: <critérios que ninguém demonstrou, ou nada>
```

`PASS` exige cada critério demonstrado e nada sem checar. `FAIL` significa que uma falha foi mostrada. `NOT_PROVEN` significa que falta evidência: rode a checagem que faltou antes de corrigir qualquer coisa.

A `ORIGEM` vai em todo `FAIL` e serve para medir se os defeitos nascem no planejamento ou na construção. Ao registrar a entrega do avaliador com `FAIL`, copie a linha `ORIGEM` inteira no `--resumo` do evento `worker-entrega`, sem crases (o shell as executaria): é de lá que sai a contagem. Copie as definições no brief:

Plano é o que o autor recebeu escrito: o brief dele e, com SDD, também o documento SDD, na versão de antes da entrega.

- **plano:** mandava errado, se contradizia (o SDD, o brief ou um contra o outro), ou deixou de fora algo que estava ao alcance de quem planejou (no pedido, no código ou nos documentos).
- **execução:** o SDD ou o brief dizia o certo, nenhum dos dois mandava o contrário, e não foi seguido.
- **não dá para saber:** o trecho é ambíguo, ou nada mostra que a informação estava ao alcance de quem planejou; cite o trecho que deixa a dúvida, em vez de dar palpite.

Com vários achados, vale o mais grave dos que causaram o `FAIL`; em empate, o primeiro da lista do avaliador. Defeito que veio do plano também é `FAIL`.

Inclua no brief dois casos de calibração, um que deve dar `FAIL` e um que deve dar `PASS`, escritos para o trabalho em questão e com o que o avaliador faz para chegar ao veredito. Sem eles o avaliador tende a ser leniente. Dois exemplos, tirados das armadilhas das estratégias:

- **Deve dar `FAIL`** (de `avaliar-revisar`, "O que o pedido deixa passar"): a entrega cita um URL do `sec.gov` e o pedido pareceria atendido, mas o avaliador abre o endereço e vê que é o anexo de um press release, não o 10-K que o critério exige. `FAIL` citando o critério e o URL.
- **Deve dar `PASS`** (de `corrigir-ate-passar`, "Acreditar no relato do worker"): o avaliador reexecuta por conta própria as asserções, lê o arquivo final, confirma que nenhum teste foi editado e que nada além da causa mudou. Cada critério com evidência dele e `NOT CHECKED: nada`.

O revisor roda em sessão nova, nunca retomando a do autor: quem escreveu tende a aprovar o que escreveu. Depois de uma correção, a nova revisão olha só o diff da correção e marca cada achado anterior como resolvido ou não.
