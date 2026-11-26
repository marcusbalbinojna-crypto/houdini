# SLICE: AJUSTES_ORQUESTRACAO U3 - arquivos em comum antes de paralelo

> Um comando da skill lista o que as tasks em andamento da conversa já tocaram, para o orquestrador comparar antes de escolher `--modo paralelo`.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Épico** | [AJUSTES_ORQUESTRACAO](./BRAINSTORM_AJUSTES_ORQUESTRACAO.md) (linha U3, recomendação R5) |
| **Fatia** | U3 |
| **Data** | 2026-11-26 |
| **Repo / Camada** | orquestrador / `plugin/skill/orq` (script e texto da skill) |
| **Status** | Entregue (na branch, merge pendente) |

Herdado do épico (não repetir aqui): usuários, restrições, fora de escopo. Decisões que valem: D-003 ("o comando avisa quando há worker sem worktree; a lista vazia distingue sem worker de worker sem branch própria").

---

## Objetivo

Antes de passar `--modo paralelo` no `task criar` ou no `task confirmar`, o orquestrador roda um comando que mostra, para cada task em andamento da conversa, os arquivos que as branches dos workers dela já mudaram. Ele compara essa lista com o que a task nova vai tocar. O script informa e não decide: o que a task nova vai tocar continua sendo previsão do orquestrador, porque ela ainda não tem branch (premissa 9).

## Teste de aceite

| ID | Dado | Quando | Então |
|----|------|--------|-------|
| AT-1 | Conversa com uma task em andamento cujo worker (com worktree) tem commits | `orq.mjs fila arquivos --conversa C-xxxx` | A task aparece com a branch do worker e os arquivos que os commits dele mudaram desde que a branch saiu, mais o que está sem commit na worktree |
| AT-2 | Task em andamento sem worker | o mesmo comando | `arquivos: []` com `motivo: "sem worker: ..."` |
| AT-3 | Task em andamento com worker aberto sem `--worktree` (evento sem `branch`, sem branch `orq/<task>/*`) | o mesmo comando | `arquivos: []` com `motivo: "worker sem branch própria: ..."` e `aviso` com o id do worker; se a task também tem worker com branch, a lista vem cheia e o `aviso` continua |
| AT-4 | Task pendente ou concluída na conversa | o mesmo comando | não aparece (só em andamento) |

---

## Manifesto

| # | Arquivo | Ação | Propósito | Agente | Depende de |
|---|---------|------|-----------|--------|------------|
| 1 | `plugin/skill/orq/scripts/orq.mjs` | Modify | Subcomando `fila arquivos` ao lado de `fila junto`, reaproveitando `branchesDeWorker`, `pontoDePartida` e `git`; linha na ajuda | @build-agent (Claude) | - |
| 2 | `plugin/skill/orq/scripts/registro.test.mjs` | Modify | 4 testes no padrão dos de `fila junto` (repositório git real, `spawnSync` no `orq.mjs`) | @build-agent (Claude) | 1 |
| 3 | `plugin/skill/orq/SKILL.md` | Modify | Parágrafo "Fila ou paralelo": rodar o comando antes de `--modo paralelo` e comparar | @build-agent (Claude) | 1 |
| 4 | `.claude/sdd/features/SLICE_AJUSTES_ORQUESTRACAO_U3.md` | Create | Este documento | @build-agent (Claude) | - |

**Total:** 4 arquivos

## Decisões

Nenhuma de arquitetura. Escolhas de desenho, dentro do que o brief deixou aberto:

- **Subcomando, não saída nova de `fila`:** `fila arquivos --conversa C-xxxx [--base BASE]`. `fila` sozinho continua devolvendo só a ordem, sem rodar git.
- **"Em relação à base" = desde onde a branch saiu.** O início é o ponto de partida do reflog (o mesmo de `fila junto`); sem ele, o `merge-base` com a `branchBase` da conversa (ou `--base`). Com isso, o que a branch da conversa já tinha quando o worker abriu não conta como dele, e o que ele já entregou (juntado na conversa) continua contando. Sem reflog, a conta pode trazer arquivos a mais, nunca a menos, como no `fila junto`. Se faltar o reflog e a conversa não registrar `branchBase`, o comando recusa e pede `--base`.
- **Sem commit também entra** (`semCommit` por branch), lido da worktree de cada branch por `git worktree list`. O worker no meio do trabalho costuma ter mais coisa sem commit do que commitada, e é aí que mora o conflito que o orquestrador quer evitar.
- **Contagem de workers pelo registro:** `worker-iniciado` e `worker-movido` de chegada somam, `worker-movido` de saída tira, pela chave `workerApp`. Worker sem `branch` no evento conta como "sem branch própria", menos quando há uma branch `orq/<task>/*` fora do registro que o explique (evento antigo gravado sem a branch).
- **Testes em `registro.test.mjs`**, e não num arquivo novo: `npm run check` da raiz só roda `test:registro`, e o `package.json` está fora do alcance da unidade. Os testes reaproveitam `repositorioDaConversa` dos testes de `fila junto`.

---

## Log de construção

| # | Arquivo | Feito por | Desvio do manifesto |
|---|---------|-----------|---------------------|
| 1 | `plugin/skill/orq/scripts/orq.mjs` | Claude (worker U3) | Nenhum. `arquivosEmAndamento`, `workersDoRegistro`, `pastasDasWorktrees` e `semCommitNa` ficam depois de `juntoNoMerge`. Nomes com `-z` no `git diff` e no `git status`, para não receber caminhos entre aspas |
| 2 | `plugin/skill/orq/scripts/registro.test.mjs` | Claude (worker U3) | Nenhum. Acrescentados ao fim do arquivo; a U2 também mexe nele (merge trivial) |
| 3 | `plugin/skill/orq/SKILL.md` | Claude (worker U3) | Nenhum. Só o parágrafo "Fila ou paralelo" (linha 77) |

## Verificação

Testes novos:

```text
$ node --test --test-name-pattern="fila arquivos" plugin/skill/orq/scripts/registro.test.mjs
✔ fila arquivos: task com worker e commits lista o que a branch dele mudou desde que saiu, e o que está sem commit na worktree (828.1321ms)
✔ fila arquivos: lista vazia diz se é task sem worker ou worker sem branch própria (aberto sem --worktree) (621.5166ms)
✔ fila arquivos: branch orq/<task>/* explica o evento sem branch; worker que saiu da task não conta; sem reflog, conta desde a base (1089.6657ms)
✔ fila arquivos: recusa sem conversa, base que não existe e branch sem reflog numa conversa sem branchBase (765.8772ms)
ℹ tests 4
ℹ pass 4
ℹ fail 0
```

Todos os testes da skill:

```text
$ node --test plugin/skill/orq/scripts/registro.test.mjs plugin/skill/orq/scripts/canal.test.mjs plugin/skill/orq/scripts/perfis.test.mjs
ℹ tests 76
ℹ pass 76
ℹ fail 0
```

App (typecheck e vitest, inclui o teste que lê a skill):

```text
$ cd app && npm run check
 Test Files  45 passed (45)
      Tests  722 passed (722)
```

AT-1 nos dados reais, só leitura, na conversa desta task (`C-ac2b29`, no repositório principal), trecho da saída:

```text
{ "branch": "orq/aplicar-as-recomendacoes-da-pesquisa-de-orquestr/u6b",
  "arquivos": [ ".claude/sdd/features/SLICE_AJUSTES_ORQUESTRACAO_U6.md",
                "plugin/skill/orq/references/contrato-worker.md",
                "plugin/skill/orq/references/estrategias/avaliar-revisar.md" ] },
...
"aviso": "4 workers sem branch própria no registro (T-68b8515f, T-3cfecd00, T-e96290db, T-78eb2eda): aberto sem --worktree, o worker grava na branch da conversa e os arquivos dele não aparecem aqui"
```

| Check | Resultado |
|-------|-----------|
| Typecheck | ✅ (`npm run check` no app) |
| Lint | não aplicável |
| Testes | ✅ 4/4 novos; 76/76 da skill; 722/722 do app |
| AT-1 | ✅ teste e conversa real (`u6b` com commits lista os 3 arquivos dela; `u2` em andamento mostra os sem commit) |
| AT-2, AT-3 | ✅ testes "lista vazia diz se é task sem worker ou worker sem branch própria" |
| AT-4 | ✅ teste 1 (a task `c`, pendente, não aparece) |

---

## Entrega

| Item | Estado | Nota |
|------|--------|------|
| Merge | pendente | branch `orq/aplicar-as-recomendacoes-da-pesquisa-de-orquestr/u3b`; conflito trivial com a U2 na ajuda e no despacho do `orq.mjs` e no fim de `registro.test.mjs` |
| Migration | nenhuma | |
| Back / Edge Function | não aplicável | |
| Front | não aplicável | a skill chega ao Marcus pela instalação do app |
| Flag ou cron | nenhum | |

## Sobrou para depois

- O comando não vê o que um worker sem worktree mudou: os commits dele estão na branch da conversa, misturados com os de outras tasks. Ele só avisa (D-003).
- Worker que fez merge da branch da conversa na própria branch traz, na conta, os arquivos que vieram nesse merge (a mais, nunca a menos).
