# SLICE: AJUSTES_ORQUESTRACAO U4 - aviso de formato desconhecido

> Um aceite diz qual formato do Claude Code ou do Codex mudou e qual campo sumiu, e o app avisa no rodapé quando a leitura em uso não reconhece um formato, em vez de só mostrar zero.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Épico** | [AJUSTES_ORQUESTRACAO](./BRAINSTORM_AJUSTES_ORQUESTRACAO.md) (linha U4, recomendação R6) |
| **Fatia** | U4 |
| **Data** | 2026-11-26 |
| **Repo / Camada** | orquestrador / `app` (leitores em `src/main/uso` e `src/main/terminais/subagentes.ts`, aceite, rodapé e painel da task) |
| **Status** | Entregue (na branch, merge pendente) |

Herdado do épico (não repetir aqui): usuários, restrições, fora de escopo. Decisões que valem: D-002 P7 (a): aceite que falha dizendo o formato e o campo, e aviso no app em vez de zero; D-003 "Ajuste de U4": a lista de formatos é maior que a do brainstorm, e o slice decide quais entram e diz quais ficam fora.

---

## Objetivo

Quando o Claude Code ou o Codex atualizar e mudar um arquivo que o app lê, o Marcus fica sabendo de dois jeitos: rodando `npm run aceite -- formatos`, que lê os arquivos reais desta máquina e falha com o formato e o campo; e, no dia a dia, por um aviso "formato desconhecido" no rodapé (e no bloco Consumo da task), que diz na dica qual formato, qual campo, o efeito ("o consumo do Claude pode aparecer menor ou zerado") e o arquivo da última vez.

## Teste de aceite

| ID | Dado | Quando | Então |
|----|------|--------|-------|
| AT-1 | Esta máquina, com as transcrições e rollouts reais | `cd app && npm run aceite -- formatos` | Passa, e lista quantos itens leu de cada formato e quais ficaram de fora e por quê |
| AT-2 | Uma cópia (ou fixture) com `"usage"` renomeado para `"uso"` numa transcrição | `ORQ_ACEITE_CASA_CLAUDE=<cópia> ORQ_ACEITE_CASA_CODEX=<cópia> npm run aceite -- formatos` | Falha com `formato "transcrição do Claude Code (<sessão>.jsonl, linha "assistant")": campo "message.usage" sumiu em 1 de 1 item(ns) (ex.: <arquivo>)` |
| AT-3 | O tipo renomeado (`"type":"assistant"` vira outro) | o mesmo | Falha com "nenhum item com type "assistant" em N arquivo(s) lido(s)", em vez de passar sem ter lido nada |
| AT-4 | O app aberto lendo uma transcrição, rollout, statusline, `.meta.json` ou journal com um campo usado sumido | a passada do tracker (ou a statusline chega, ou o Fluxo lê o subagente) | O rodapé mostra o chip "formato desconhecido" à esquerda, com a dica do formato, campo, vezes e arquivo; o bloco Consumo da task ganha a etiqueta "formato desconhecido" quando o formato é de consumo |
| AT-5 | Formatos normais desta máquina (inclusive `info: null` do Codex, janela nula, `limit_id: "premium"`, resposta `<synthetic>`, transcrição antiga sem `cache_creation`) | a mesma leitura | Nenhum aviso (sem falso alarme) |

---

## Formatos: o que entra e o que fica fora

Partindo da lista do brainstorm mais os da premissa 10:

| Formato | Aceite (lê o real) | Aviso no app | Por quê |
|---|---|---|---|
| Transcrição do Claude (`<sessão>.jsonl`, linha `assistant`: `message.model`, `message.usage.*`, `message.id`/`uuid`, `timestamp`) | ✅ 30 mais recentes | ✅ `leitor.ts` | Fonte do consumo; mudança zera o número |
| `agent-<id>.meta.json` (`agentType`, `description`) | ✅ 150 mais recentes | ✅ `subagentes.ts` | Fluxo dos subagentes |
| `journal.jsonl` de workflow (`type`, `agentId` do `result`) | ✅ 20 mais recentes | ✅ `subagentes.ts` | Diz quais agentes de workflow terminaram |
| Rollout do Codex: `token_count` (`info.total_token_usage.*`) | ✅ 30 mais recentes | ✅ `leitor.ts` | Consumo do Codex |
| Rollout do Codex: `rate_limits` (`primary`/`secondary` com uso, janela e reset) | ✅ | ✅ `leitor.ts` | Cota do Codex |
| Rollout do Codex: `turn_context` (`model`) | ✅ | ✅ `leitor.ts` | Preço do Codex |
| Rollout do Codex: `session_meta` (`id`, `cwd`, `timestamp`) | ✅ | ❌ | Liga o worker à task; a leitura (`metaDoRollout`) devolve um tipo gravado no `uso.json`, e mexer nele não compensa: o aceite cobre |
| `~/.claude/jobs/<id>/state.json` (`template`, `sessionId`, `cwd`) | ✅ todos | ❌ | O leitor (`segundoPlano.ts`) está fora do alcance da unidade, e a falha ali não é um zero na tela, é o `/bg` não percebido |
| `claude agents --json` (`sessionId`, `kind`, `cwd`, `state`/`status`) | ✅ roda o comando (o mesmo que o app roda) | ❌ | Mesmo motivo do `state.json` |
| `rate_limits` da statusline do Claude | ❌ | ✅ `servico.ts` | Chega pelo stdin de cada sessão e não fica em disco; o teste usa as amostras `__fixtures__/statusline-*.json` |
| `/usage` do agy | ❌ | ❌ (já não mostra zero) | Consulta a rede e, numa versão que o trate como prompt, gasta cota. O chip já mostra "a consulta ao agy falhou" quando a resposta não tem `command.data.groups`. Coberto por `__fixtures__/agy-usage.json` |
| Evento de gancho (`hook_event_name`, `tool_name`, `agent_id`) | ❌ | ❌ | Chega pelo stdin; `gancho.cjs` e `ganchos.ts` são da U1. Coberto pela amostra `test/amostras/ganchos-subagentes.json` |
| Transcrições lidas pelo "Trazer para o app" (`orca/identificar.ts`, `orca/transcricao.ts`) | ❌ à parte | ❌ | São as mesmas `<sessão>.jsonl`; só leem os blocos de texto. A presença de `type "assistant"` já é conferida |

As regras foram conferidas em 26/11/2026 contra os arquivos desta máquina: 8.541 respostas do Claude, 926 `token_count` do Codex, 389 `.meta.json`, 4 journals, 9 jobs e 19 linhas do `claude agents --json`, todos reconhecidos. Só entra o que o app usa: campo novo não é aviso.

---

## Manifesto

| # | Arquivo | Ação | Propósito | Agente | Depende de |
|---|---------|------|-----------|--------|------------|
| 1 | `app/src/shared/formatos.ts` | Create | Regras puras por formato (campos que faltam), nomes, efeito e texto do aviso | Claude (worker U4) | - |
| 2 | `app/src/main/uso/formatos.ts` | Create | Registro em memória dos formatos não reconhecidos (por formato: campos, vezes, origem) | Claude (worker U4) | 1 |
| 3 | `app/src/main/uso/leitor.ts` | Modify | `lerArquivo` devolve `formatos` (linhas de uso do Claude e do Codex não reconhecidas) | Claude (worker U4) | 1 |
| 4 | `app/src/main/uso/servico.ts`, `app/src/shared/uso.ts` | Modify | Junta o que a thread devolve, confere a statusline, põe `formatos` no retrato e refaz o retrato quando aparece um novo | Claude (worker U4) | 2, 3 |
| 5 | `app/src/main/terminais/subagentes.ts` | Modify | Anota `.meta.json` e linha do journal não reconhecidos | Claude (worker U4) | 2 |
| 6 | `app/src/main/uso/conferirFormatos.ts` | Create | Corpo do aceite: lê os arquivos reais (ou a fixture) e devolve os problemas com mensagem | Claude (worker U4) | 1 |
| 7 | `app/test/aceite/formatos.test.ts`, `app/scripts/aceite.mjs` | Create / Modify | `npm run aceite -- formatos` (e nota no roteiro) | Claude (worker U4) | 6 |
| 8 | `app/src/renderer/src/componentes/Cota.tsx`, `App.tsx`, `telas/PainelDaTask.tsx`, `estilo.css` | Modify | Chip "formato desconhecido" no rodapé (desenho do chip de cota) e etiqueta no bloco Consumo (a mesma `.etiqueta.atencao` do "parcial") | Claude (worker U4) | 4 |
| 9 | `app/src/main/uso/__fixtures__/formatos.ts` | Create | Fixture sintética (`~/.claude` e `~/.codex` de mentira, sem dado real) | Claude (worker U4) | - |
| 10 | `app/src/shared/formatos.test.ts`, `app/src/main/uso/formatos.test.ts`, `app/src/main/uso/conferirFormatos.test.ts` | Create | Vitest da detecção e do aceite contra a fixture renomeada | Claude (worker U4) | todos |

**Total:** 18 arquivos (8 de teste, fixture e aceite). Passa dos ~5 do template de slice, mas sem decisão de arquitetura nem integração nova: o grosso é teste e ligação pequena (o diff dos arquivos existentes tem 93 linhas). O brief pediu slice.

## Decisões

Nenhuma de arquitetura. Escolhas de desenho, dentro do que o brief deixou aberto:

- **Uma regra por formato, num só lugar (`shared/formatos.ts`).** O aceite e o app usam a mesma função, então o que o aceite aprova é exatamente o que o app reconhece.
- **"Formato desconhecido" = um campo que o app usa sumiu ou mudou de tipo**, não "apareceu campo novo". Ausências normais não contam: `info: null` no começo do Codex, janela nula, `limit_id` de outro produto, resposta `<synthetic>`, transcrição antiga sem `cache_creation`, statusline sem `rate_limits` (começo de sessão ou conta de API).
- **O aceite também confere presença**: se nenhuma linha `type "assistant"` (ou nenhum `token_count`) aparece nos arquivos lidos, falha. Sem isso, um tipo renomeado passaria sem ter lido nada.
- **O aviso fica só na memória do processo de fundo** (não vai ao `uso.json`): reabrir o app limpa, e ele volta se o formato continuar estranho. O retrato só é refeito quando aparece formato ou campo novo, não a cada repetição.
- **Onde aparece:** chip à esquerda do rodapé, no desenho do chip de cota com a cor de atenção, visível em todas as telas; e a etiqueta "formato desconhecido" no bloco Consumo da task, só para os formatos de que o consumo sai. A cota já mostra "sem dado" por extenso; o aviso explica o porquê.
- **A leitura não muda de comportamento:** a linha não reconhecida é somada como antes (ou ignorada como antes); só passa a ser contada e avisada.
- **Teste do aceite contra a fixture:** além de chamar a conferência direto, um teste roda o próprio `npm run aceite -- formatos` com `ORQ_ACEITE_CASA_CLAUDE`/`ORQ_ACEITE_CASA_CODEX` apontados para a fixture renomeada e confere a saída e o código de saída.

---

## Log de construção

| # | Arquivo | Feito por | Desvio do manifesto |
|---|---------|-----------|---------------------|
| 1 | `app/src/shared/formatos.ts` | Claude (worker U4) | Nenhum |
| 2 | `app/src/main/uso/formatos.ts` | Claude (worker U4) | Nenhum |
| 3 | `app/src/main/uso/leitor.ts` | Claude (worker U4) | Nenhum. O `turn_context` sem modelo agora também volta cedo (antes caía no teste do `token_count`, que já o descartava): mesmo resultado |
| 4 | `app/src/main/uso/servico.ts`, `app/src/shared/uso.ts` | Claude (worker U4) | Nenhum. `formatos` é opcional no `UsoNoRetrato` (retrato antigo não tem) |
| 5 | `app/src/main/terminais/subagentes.ts` | Claude (worker U4) | Nenhum. Anota direto no registro: quem chama (`sessoesDoApp.ts`) é da U1 e não foi tocado |
| 6 | `app/src/main/uso/conferirFormatos.ts` | Claude (worker U4) | Nenhum |
| 7 | `app/test/aceite/formatos.test.ts`, `app/scripts/aceite.mjs` | Claude (worker U4) | Nenhum. O `claude agents --json` roda numa string só com `shell: true` (o Node avisa DEP0190 com argumentos separados) |
| 8 | UI (`Cota.tsx`, `App.tsx`, `PainelDaTask.tsx`, `estilo.css`) | Claude (worker U4) | Nenhum. Não abri o app para ver o chip na tela |
| 9 | `app/src/main/uso/__fixtures__/formatos.ts` | Claude (worker U4) | Nenhum. Reaproveita `gerar.ts` |
| 10 | Testes | Claude (worker U4) | Nenhum |

## Verificação

```text
$ cd app && npm run check
> tsc -p tsconfig.node.json --noEmit && tsc -p tsconfig.web.json --noEmit
 Test Files  48 passed (48)
      Tests  748 passed (748)
```

(722 antes da unidade; 26 novos: 12 em `shared/formatos.test.ts`, 7 em `main/uso/formatos.test.ts`, 7 em `main/uso/conferirFormatos.test.ts`.)

AT-1, nesta máquina:

```text
$ npm run aceite -- formatos
[aceite formatos] transcrição do Claude Code (<sessão>.jsonl, linha "assistant"): 3520 item(ns) em 30 arquivo(s)
[aceite formatos] subagente do Claude Code (agent-<id>.meta.json): 150 item(ns) em 150 arquivo(s)
[aceite formatos] journal de workflow (subagents/workflows/wf_*/journal.jsonl): 62 item(ns) em 4 arquivo(s)
[aceite formatos] job do daemon do Claude Code (~/.claude/jobs/<id>/state.json): 9 item(ns) em 9 arquivo(s)
[aceite formatos] lista do daemon (claude agents --json): 21 item(ns) em 1 arquivo(s)
[aceite formatos] começo da sessão do Codex (session_meta do rollout-*.jsonl): 30 item(ns) em 30 arquivo(s)
[aceite formatos] modelo do Codex (turn_context do rollout-*.jsonl): 82 item(ns) em 30 arquivo(s)
[aceite formatos] sessão do Codex (rollout-*.jsonl, evento token_count): 926 item(ns) em 30 arquivo(s)
[aceite formatos] cota do Codex (rate_limits do token_count): 926 item(ns) em 30 arquivo(s)
[aceite formatos] não lido aqui: statusline do Claude Code (rate_limits): ...
 ✓ test/aceite/formatos.test.ts > aceite dos formatos internos > os formatos que o app lê continuam com os campos que ele usa
 Test Files  1 passed (1)
```

`npm run aceite` completo (todos os arquivos de `test/aceite`), nesta máquina, com o Orca fechado. O de formatos e o SC1 do uso passam; o resto falha por causa de coisas fora da U4, antes de abrir qualquer sessão (nenhuma cota gasta):

```text
 ✓ test/aceite/formatos.test.ts > aceite dos formatos internos > os formatos que o app lê continuam com os campos que ele usa 1272ms
 ✓ test/aceite/uso.test.ts > aceite do tracker de uso > SC1: a soma do app bate com a contagem independente em 5 transcrições reais, uma com subagentes 598ms
 × test/aceite/uso.test.ts > aceite do tracker de uso > AT-U20: nenhum acesso a credencial, rede ou "orca account" nos módulos novos 8ms
 FAIL  test/aceite/aceite.test.ts [ test/aceite/aceite.test.ts ]
Error: projeto "orq-probe" não está registrado no Orca
 FAIL  test/aceite/sair-do-orca.test.ts [ test/aceite/sair-do-orca.test.ts ]
Error: Could not read Orca runtime metadata at C:\Users\<usuario>\AppData\Roaming\orca\orca-runtime.json. Start the Orca app first.
 FAIL  test/aceite/terminal.test.ts [ test/aceite/terminal.test.ts ]
Error: projeto "orq-probe" não está registrado no Orca
AssertionError: expected [ 'oauth.ts: /credentials/i', …(1) ] to deeply equal []
+   "oauth.ts: /credentials/i",
+   "oauth.ts: /api\\.anthropic\\.com/i",
 Test Files  4 failed | 1 passed (7)
      Tests  1 failed | 2 passed | 28 skipped (32)
```

- AT-U20 acusa só o `oauth.ts`, que é a exceção do Fable autorizada na D-003 (commit `42e9897` e anteriores) e não foi tocado aqui; os arquivos novos da U4 em `src/main/uso` estão entre os 13 conferidos sem ocorrência. O teste ficou para trás da D-003; corrigir não é desta unidade.
- `aceite`, `terminal` e `sair-do-orca` precisam do Orca aberto com o projeto `orq-probe`.
- Rodado à parte, `npm run aceite -- fila` falha em `AT-F11: em C-706d8e, proxima-etapa-do-app-seis-frentes está em andamento`: o teste fixa o estado de uma task real, que mudou desde então. Também fora da U4.

AT-2 e AT-3: `conferirFormatos.test.ts` ("campo renomeado na transcrição do Claude", "tipo renomeado", e "o npm run aceite -- formatos falha contra a fixture com o campo renomeado, com a mensagem certa", que roda o aceite de verdade e confere código de saída diferente de 0 e a linha `[aceite formatos] FALHOU: formato "transcrição do Claude Code (<sessão>.jsonl, linha "assistant")": campo "message.usage" sumiu em 1 de 1 item(ns)`).

AT-4 e AT-5: `main/uso/formatos.test.ts` (leitor, serviço com transcrição e statusline, subagentes) e `shared/formatos.test.ts` (sem falso alarme nos casos normais).

| Check | Resultado |
|-------|-----------|
| Typecheck | ✅ (`npm run check`) |
| Lint | não aplicável |
| Testes | ✅ 748/748 (26 novos) |
| AT-1 | ✅ `npm run aceite -- formatos` nesta máquina (o `npm run aceite` completo falha fora da U4: ver acima) |
| AT-2, AT-3 | ✅ testes contra a fixture sintética, inclusive o aceite rodado de verdade |
| AT-4 | ✅ nos testes (retrato e etiqueta); o chip na tela não foi visto com o app aberto |
| AT-5 | ✅ testes e os dados reais desta máquina (aceite sem nenhum problema) |

---

## Entrega

| Item | Estado | Nota |
|------|--------|------|
| Merge | pendente | branch `orq/aplicar-as-recomendacoes-da-pesquisa-de-orquestr/u4b`. A U2 também mexe em `servico.ts` (trechos diferentes: retrato e `lerStatusline` aqui) |
| Migration | nenhuma | |
| Back / Edge Function | não aplicável | |
| Front | pendente | chega ao Marcus no próximo release do app |
| Flag ou cron | nenhum | |

## Sobrou para depois

- O aviso no app não cobre `session_meta` do Codex, `jobs/state.json` nem `claude agents --json` (só o aceite): ver a tabela de formatos.
- A statusline, o evento de gancho e o `/usage` do agy não são lidos pelo aceite (não ficam em disco, ou gastam cota); ficam nas amostras dos testes.
- O aviso não some sozinho enquanto o app está aberto, mesmo que o formato volte ao normal; reabrir o app limpa.
