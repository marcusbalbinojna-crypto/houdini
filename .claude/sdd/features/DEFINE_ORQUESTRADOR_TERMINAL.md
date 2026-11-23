# DEFINE: Orquestrador Terminal

> O app passa a rodar as sessões de IA em terminais próprios, de verdade, no lugar do chat. Segunda etapa do [ORQUESTRADOR_APP](./DEFINE_ORQUESTRADOR_APP.md).

## Metadados

| Atributo | Valor |
|---|---|
| **Feature** | ORQUESTRADOR_TERMINAL |
| **Data** | 23/11/2026 |
| **Autor** | Claude, em sessão com o Marcus |
| **Origem** | Uso real do app em 23/11/2026 e três respostas do Marcus em formulário (sem brainstorm separado) |
| **Status** | ✅ Completo (desenhado). Ver [DESIGN_ORQUESTRADOR_TERMINAL.md](./DESIGN_ORQUESTRADOR_TERMINAL.md) |
| **Clarity Score** | 14/15 |

---

## Problema

O app mostra as sessões como chat, lido do Orca. No primeiro uso o Marcus pediu outra coisa: "não skin, eu quero que seja um terminal ali". O chat tem três limites que só um terminal de verdade resolve:

- não tem cores nem o desenho da tela do Claude Code;
- responder menus e permissões passa por um cartão que lê a tela e pode não reconhecer as opções;
- o Orca corta as mensagens em cerca de 1.200 caracteres.

O CLI do Orca só entrega texto sem cor. A transmissão ao vivo do Orca exige pareamento e um protocolo não documentado. Entre as três saídas apresentadas, o Marcus escolheu o **terminal próprio do app**: o app roda o Claude Code ele mesmo.

## Decisões do Marcus (23/11/2026)

| Pergunta | Resposta |
|---|---|
| Como ter um terminal de verdade no app | Terminal próprio do app (o app roda o agente, sem Orca) |
| Fechar a janela com terminais rodando | Continuam em segundo plano; só "Sair" encerra |
| Onde rodam os workers do orquestrador | No app também, cada um com terminal real |
| Como seguir | Commit das correções, documentos e build na sessão de build (Opus 5.5) |

## Usuário

O Marcus, único usuário, no Windows. Abre várias conversas em projetos diferentes, acompanha orquestradores e workers e responde decisões.

---

## Objetivos

### MUST

| ID | Objetivo |
|---|---|
| M1 | **Terminal real na conversa.** Numa sessão do app, o centro da tela de Conversas é um terminal de verdade: cores, cursor, rolagem, seleção, copiar e colar, e digitação direta. Menus e permissões do agente são respondidos no próprio terminal |
| M2 | **Nova conversa abre no terminal do app**, em qualquer projeto conhecido, com a skill `orq`, sem precisar do Orca aberto |
| M3 | **Estado de cada sessão do app** (trabalhando, esperando você, parada, encerrada) na lista, no Quadro e no Fluxo, com as mesmas notificações de hoje: decisão ou proposta, pedido do agente, task concluída; fim de turno não notifica |
| M4 | **Segundo plano.** Fechar a janela esconde o app; os terminais seguem rodando e as notificações continuam. Um ícone perto do relógio reabre a janela. Só "Sair" encerra, e avisa antes quando há agente trabalhando |
| M5 | **Retomar.** Sessão cujo terminal terminou (o app saiu, travou ou o computador reiniciou) continua na lista como encerrada e pode ser retomada de onde parou |
| M6 | **Workers no app.** O orquestrador abre, escreve, lê, espera e encerra workers por comando. Cada worker tem terminal real, aparece aninhado no orquestrador e no Fluxo, e o Marcus pode digitar nele |
| M7 | **Isolamento de worker.** Worker que edita código roda numa worktree dentro de `.claude/worktrees` do projeto, removida ao fim |
| M8 | **Decisões do orquestrador continuam em cartões.** A resposta é gravada no registro e o aviso chega ao terminal do orquestrador quando ele está parado |
| M9 | **Sessões do Orca continuam aparecendo** como hoje (chat lido do Orca, com escrita). Nada do que já foi construído some |
| M10 | **Trocar de conversa não perde a tela.** Voltar a um terminal mostra o mesmo conteúdo, com a rolagem |

### SHOULD

| ID | Objetivo |
|---|---|
| S1 | Abrir conversa com o Codex num terminal do app (estado pode ficar só como "aberta") |
| S2 | Colar imagem ou arrastar arquivo sobre o terminal digita o caminho do arquivo |
| S3 | Aparência do terminal configurável (fonte, tamanho, tema), começando igual à do Orca do Marcus: Cascadia Mono 14, tema Tango Dark |

### COULD

| ID | Objetivo |
|---|---|
| C1 | Dividir a tela para ver dois terminais lado a lado |

### Fora do escopo

- Assumir ou espelhar como terminal uma sessão que está viva no Orca.
- Terminal de shell comum (PowerShell) sem agente.
- Iniciar junto com o Windows e instalador.
- Parear com o canal de transmissão do Orca.

---

## Critérios de sucesso

| ID | Critério | Meta |
|---|---|---|
| SC1 | Terminal na tela depois de "Nova conversa" | até 2 s |
| SC2 | Tecla digitada aparece no terminal | até 100 ms, medido no aceite |
| SC3 | Trocar de conversa mostra a tela do terminal | até 0,5 s |
| SC4 | Mudança de estado da sessão do app na lista | até 2 s |
| SC5 | Notificação com a janela escondida | até 10 s |
| SC6 | Worker pedido pelo orquestrador aparece com terminal | até 5 s |
| SC7 | Sessão retomada mostra a conversa anterior | sim, na mesma sessão do Claude Code |
| SC8 | Nada do app anterior regride | os 105 testes e o aceite atuais continuam passando |

---

## Testes de aceite

| ID | Dado | Quando | Então |
|---|---|---|---|
| AT-T01 | App aberto, Orca fechado | Nova conversa num projeto, com um pedido | Um terminal aparece em até 2 s, com o Claude Code colorido, e o pedido já enviado |
| AT-T02 | Sessão do app aberta | O Marcus digita no terminal e aperta Enter | O agente responde no terminal; a lista mostra "trabalhando" e depois "parada" |
| AT-T03 | Agente abre um menu ou pede permissão | - | A lista marca "esperando você", sai notificação com a janela sem foco, e a resposta é dada no terminal |
| AT-T04 | Duas sessões do app | Alternar entre elas | Cada terminal volta com a própria tela e rolagem, em até 0,5 s |
| AT-T05 | Agente trabalhando | Fechar a janela | O app some da barra, o ícone fica perto do relógio, o agente termina o trabalho e a notificação de pedido ou decisão sai |
| AT-T06 | Agente trabalhando | "Sair" pelo ícone | O app pergunta antes; confirmando, os terminais encerram |
| AT-T07 | App reaberto depois de "Sair" | Abrir a sessão encerrada e clicar em "Retomar" | Novo terminal na mesma pasta, com a conversa anterior do Claude Code |
| AT-T08 | Orquestrador do app com task confirmada | Ele abre um worker pelo comando | O worker aparece aninhado, com terminal próprio, em até 5 s, e no Fluxo |
| AT-T09 | Worker terminou | O orquestrador espera e lê | Recebe o estado e a última mensagem inteira do worker, sem corte |
| AT-T10 | Worker pede permissão | O orquestrador tenta escrever nele | O comando é recusado; só o Marcus responde, no terminal do worker |
| AT-T11 | Worker que edita código | Aberto com worktree | Roda em `.claude/worktrees/...` com branch própria; ao encerrar com remoção, a pasta some e a branch fica |
| AT-T12 | Sessão comum do app (não orquestrador) ou um worker | Tenta usar os comandos de worker | Recusado: só o terminal de um orquestrador pode abrir workers |
| AT-T13 | Decisão pendente de um orquestrador do app | O Marcus responde no cartão | Resposta gravada; com o orquestrador parado, o aviso é digitado no terminal dele; trabalhando, fica "na fila" |
| AT-T14 | Orquestrador do app recebe `/clear` | - | O terminal deixa de ser o orquestrador da task; nenhum aviso automático vai para ele; o cartão oferece retomar a sessão anterior |
| AT-T15 | Sessões no Orca | App aberto | Continuam na lista, marcadas como do Orca, com o chat de hoje |
| AT-T16 | Imagem na área de transferência | Colar sobre o terminal | O caminho de um arquivo temporário é digitado no terminal |
| AT-T17 | App aberto pelo modo de desenvolvimento, a partir de uma sessão do Claude Code | Nova conversa | A sessão nova grava a própria transcrição (não herda as marcas da sessão que abriu o app) |

---

## Premissas

| ID | Premissa | Se for falsa | Situação |
|---|---|---|---|
| A-T1 | O Electron do app carrega o `node-pty` e roda o Claude Code num terminal próprio | Não há terminal próprio | [x] testado em 23/11/2026: abriu em 0,8 s, respondeu, redimensionou, com cor, no Electron 45.4.1 com o binário pronto do `node-pty` 1.1.0 |
| A-T2 | Os ganchos do Claude Code, passados por `--settings`, informam início e fim de turno e pedido ao usuário | O estado vem da saída do terminal, com menos precisão | [ ] passo 0 do build |
| A-T3 | `--session-id` fixa o id da sessão e `--resume <id>` a reabre com a conversa | M5 cai para "abrir conversa nova com resumo" | [ ] as opções existem na versão 2.1.330; falta testar a retomada |
| A-T4 | Herdar as marcas `CLAUDE_CODE_*` de outra sessão desliga a gravação da transcrição | - | [x] observado no teste; o app precisa limpar o ambiente |
| A-T5 | Na tela "confia nesta pasta?", o padrão é "Não, sair" | - | [x] observado; o Marcus responde no terminal |
| A-T6 | O pedido inicial pode ir como argumento do comando `claude`, em modo interativo | O app digita o pedido depois de o terminal ficar pronto | [ ] passo 0 do build |
| A-T7 | O orquestrador, pela ferramenta de shell dele, herda as variáveis do terminal e alcança o canal local do app | Workers no app precisam de outro caminho | [ ] passo 0 do build |
| A-T8 | O CLI do Orca funciona de fora do Orca | As sessões do Orca somem do app | [x] testado: `agent list` respondeu sem nenhuma variável do Orca |

---

## Contexto técnico

| Item | Valor |
|---|---|
| Repositório e pasta | `orquestrador`, em `app/` (Electron com React, já construído) e `plugin/skill/orq/` (skill e script do orquestrador) |
| Camadas | Processo de fundo (terminais, canal de workers, ganchos), ponte e telas |
| Banco | Nenhum |
| KB | `orca-plugin` (o que se sabe do CLI do Orca), `genai` |
| Dependências novas | `node-pty`, `@xterm/xterm`, `@xterm/addon-fit`, `@xterm/headless`, `@xterm/addon-serialize` |
| Branch | `feat/orquestrador-app` |

## Restrições

- O que já funciona com o Orca não pode quebrar (M9, SC8).
- A skill `orq` precisa continuar funcionando dentro do Orca, do jeito antigo, quando não está num terminal do app.
- O orquestrador nunca aprova permissão de worker.
- Envio automático a um terminal continua restrito aos avisos fixos, e só para sessão parada.

---

## Histórico

| Versão | Data | Autor | Mudanças |
|---|---|---|---|
| 1.0 | 23/11/2026 | Claude | Versão inicial, a partir do uso real e das respostas do Marcus |

## Próximo passo

`/workflow:build .claude/sdd/features/DESIGN_ORQUESTRADOR_TERMINAL.md`
