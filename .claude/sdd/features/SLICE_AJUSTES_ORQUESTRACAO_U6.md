# SLICE: AJUSTES_ORQUESTRACAO U6 - avaliador calibrado com exemplos de PASS e FAIL

> O brief do avaliador passa a mandar incluir um caso que deve dar `FAIL` e um que deve dar `PASS`, tirados das armadilhas já escritas.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Épico** | [AJUSTES_ORQUESTRACAO](./BRAINSTORM_AJUSTES_ORQUESTRACAO.md) |
| **Fatia** | U6 (recomendação R4 de [PESQUISA_ORQUESTRACAO_AGENTES](./PESQUISA_ORQUESTRACAO_AGENTES.md), seção 4) |
| **Data** | 2026-11-26 |
| **Repo / Camada** | orquestrador / `plugin/skill/orq/references` (só texto da skill) |
| **Status** | Entregue |

Herdado do épico (não repetir aqui): usuários, restrições, fora de escopo.

---

## Objetivo

O avaliador deixa de receber só a rubrica: o brief traz um caso que deve dar `FAIL` e um que deve dar `PASS`, para calibrar a régua. A pesquisa apontou que o avaliador LLM tende a ser leniente e que a Anthropic calibra com exemplos.

## Teste de aceite

| ID | Dado | Quando | Então |
|----|------|--------|-------|
| AT-1 | `contrato-worker.md`, seção "Brief de revisor ou avaliador" | alguém lê a seção | ela manda incluir um caso `FAIL` e um `PASS`, cada um com a estratégia de origem |
| AT-2 | `avaliar-revisar.md`, passo 1 (rubrica) | alguém lê o passo | ele manda juntar à rubrica um caso `FAIL` e um `PASS`, cada um com a armadilha de origem |
| AT-3 | o resto dos dois arquivos | `git diff` contra a base | só aparecem acréscimos nesses dois trechos (a única linha existente alterada é a do passo 1, que ganhou o fim); o passo 5 de `avaliar-revisar.md` (abrir worker) fica intacto |
| AT-4 | `app` | `npm run check` | passa (o teste de perfis lê `contrato-worker.md` e a tabela "Perfis" não foi tocada) |

Conferência com dado real, que o Marcus faz numa task com `avaliar-revisar`: o avaliador recebe uma entrega com o defeito do exemplo de `FAIL` (URL que aponta para o anexo, não para o documento exigido) e devolve `FAIL` citando-o.

---

## Manifesto

| # | Arquivo | Ação | Propósito | Agente | Depende de |
|---|---------|------|-----------|--------|------------|
| 1 | `plugin/skill/orq/references/contrato-worker.md` | Modify | parágrafo de calibração na seção "Brief de revisor ou avaliador" | @claude (worker) | - |
| 2 | `plugin/skill/orq/references/estrategias/avaliar-revisar.md` | Modify | calibração junto à rubrica (passo 1) | @claude (worker) | - |
| 3 | `.claude/sdd/features/SLICE_AJUSTES_ORQUESTRACAO_U6.md` | Create | este documento | @claude (worker) | - |

**Total:** 3 arquivos

## Decisões

Nenhuma. Os exemplos são os de duas armadilhas já escritas:

- `FAIL`: "O que o pedido deixa passar" (`avaliar-revisar`), o URL do `sec.gov` que é anexo de press release e não o 10-K.
- `PASS`: "Acreditar no relato do worker" (`corrigir-ate-passar`), a reexecução independente das asserções com leitura do arquivo final.

O `PASS` vem de outra estratégia porque as armadilhas de `avaliar-revisar` descrevem só falhas; o lado correto do mesmo cuidado (o avaliador produzir a própria evidência) está em `corrigir-ate-passar`.

---

## Log de construção

| # | Arquivo | Feito por | Desvio do manifesto |
|---|---------|-----------|---------------------|
| 1 | `contrato-worker.md` | @claude (worker) | nenhum |
| 2 | `avaliar-revisar.md` | @claude (worker) | nenhum; sub-lista dentro do passo 1, para não renumerar os passos que o texto cita (passo 9) |
| 3 | este SLICE | @claude (worker) | nenhum |

## Verificação

```text
cd app && npm run check
> tsc -p tsconfig.node.json --noEmit && tsc -p tsconfig.web.json --noEmit   (sem erros)
> vitest run
 Test Files  45 passed (45)
      Tests  722 passed (722)
```

| Check | Resultado |
|-------|-----------|
| Typecheck | ✅ |
| Testes | ✅ 722/722 |
| AT-1, AT-2 | conferidos lendo os dois trechos |
| AT-3 | conferido com `git diff` |

---

## Entrega

| Item | Estado | Nota |
|------|--------|------|
| Merge | pendente | branch `orq/aplicar-as-recomendacoes-da-pesquisa-de-orquestr/u6b`; quem integra é o orquestrador |
| Migration | nenhuma | |
| Back / Edge Function | nenhum | |
| Front | nenhum | a skill é instalada pelo app |
| Flag ou cron | nenhum | |

## Sobrou para depois

- A conferência com dado real (avaliador contra uma entrega com o defeito do `FAIL`) fica com o Marcus, numa task com `avaliar-revisar`.
