# SLICE: AJUSTES_ORQUESTRACAO U5 - skill e README em dia

> Só texto: as estratégias da skill abrem worker pelo app primeiro, o README para de dizer o que a U1 a U4 já mudaram e ganha a lista de revisão do harness.

## Metadata

| Attribute | Value |
|-----------|-------|
| **Épico** | [AJUSTES_ORQUESTRACAO](./BRAINSTORM_AJUSTES_ORQUESTRACAO.md) (linha U5, recomendações R2 e R8 a R13) |
| **Fatia** | U5 |
| **Data** | 2026-11-26 |
| **Repo / Camada** | orquestrador / `plugin/skill/orq/references/estrategias`, `README.md` e `DESIGN_AJUSTES_ORQUESTRACAO.md` (sem código) |
| **Status** | Entregue (na branch, merge pendente) |

Herdado do épico (não repetir aqui): usuários, restrições, fora de escopo. Decisões que valem: D-002 P8 e P9; D-003 "Ajuste de U5" (nove linhas de estratégia; sai a "parte do tracker no README").

---

## Objetivo

O orquestrador que lê a skill no app abre worker por `orq.mjs worker abrir` e não grava `worker-iniciado` à mão (o app já grava); o caminho do Orca fica como alternativa "fora do app". O `conselheiro` explica a consulta no app. As linhas "não há medição de custo" passam a dizer o que existe. O README descreve o que o app faz hoje e traz a lista do que revisar a cada modelo novo.

## Teste de aceite

| ID | Dado | Quando | Então |
|----|------|--------|-------|
| AT-1 | A branch da U5 | `grep -rn "skill de orquestração do Orca" plugin/skill/orq/references/estrategias/` | Toda ocorrência está numa frase "fora do app" |
| AT-2 | A branch da U5 | `grep -rn "não há medição de custo" plugin/skill/orq/` | Nada |
| AT-3 | As nove linhas de R2 | Ler cada uma | Dizem `worker abrir` primeiro, sem mandar gravar `worker-iniciado` no app |
| AT-4 | `README.md` | Procurar "até a U3", "Nesta versão o app aplica só", "sem modelo nem effort" e "as sete estratégias, mais" | Nada |
| AT-5 | `cd app && npm run check` | Rodar | Passa |

---

## Manifesto

| # | Arquivo | Ação | Propósito | Agente | Depende de |
|---|---------|------|-----------|--------|------------|
| 1 | `plugin/skill/orq/references/estrategias/{avaliar-revisar,conselheiro,corrigir-ate-passar,explorar-antes,pedido-a-entrega,planejar-grande,time-especialistas}.md` | Modify | `worker abrir` primeiro, Orca "fora do app", sem `worker-iniciado` à mão no app (R2, premissa 11) | Claude (worker U5) | - |
| 2 | `plugin/skill/orq/references/estrategias/conselheiro.md` | Modify | A consulta no app: `NEEDS_CONTEXT`, "Worker W parou", `worker enviar` (P8) | Claude (worker U5) | - |
| 3 | `conselheiro.md`, `planejar-grande.md`, `executar-por-unidade.md` | Modify | Custo medido e gravado ao concluir; sem teto (R12) | Claude (worker U5) | - |
| 4 | `README.md` | Modify | Modos de gasto sem "até a U3", Codex com modelo e effort, oito estratégias mais `direto`, Fluxo de conversa trazida, `fila arquivos`, consumo e "formato desconhecido", `aceite -- formatos`, seção de revisão do harness (R8 a R11, R13, P9) | Claude (worker U5) | - |
| 5 | `DESIGN_AJUSTES_ORQUESTRACAO.md` | Modify | "G1 a G10", "S1 a S5" e "6 regras" viram G1 a G18, S1 a S7 e 8 regras | Claude (worker U5) | - |

**Total:** 10 arquivos, só texto. Não tocam `SKILL.md`, `contrato-worker.md`, `avaliar-revisar.md` passo 1, nem código.

## Decisões

Nenhuma de arquitetura. Escolhas de redação:

- Nas estratégias, o passo de abrir worker ganhou o comando `worker abrir` com o mínimo (`--task`, `--papel`, `--brief`, `--modelo`, `--effort`, `--motivo-modelo`, e `--worktree` quando o papel edita código) e a frase "o app grava o `worker-iniciado` sozinho". A frase do Orca fica depois de "Fora do app (sem `ORQ_APP_CANAL`)".
- `worker-entrega` continua à mão no app (com `--workerApp <W>`), como a skill diz.
- As menções ao Orca nas seções "O que não se aplica aqui" (`conselheiro`, `corrigir-ate-passar`, `planejar-grande`, `time-especialistas`) foram ajustadas para dizer o que vale no app e o que vale fora dele.
- O README não tinha texto sobre consumo; entrou um parágrafo curto ("Consumo da task e aviso de formato") antes do "Trazer para o app".
- A trava dos workers (`README.md`, "Leia antes de confiar") já vinha atualizada pela U1 (D-004 a D-006); só conferi: não cita `vercel env ls --prod` como negado e diz que a trava lê `bash -c`.

---

## Log de construção

| # | Arquivo | Feito por | Desvio do manifesto |
|---|---------|-----------|---------------------|
| 1 | 7 estratégias | Claude (worker U5) | Nenhum. `executar-por-unidade.md:33` já usava `worker abrir` e só teve a linha de custo mudada |
| 2 | `conselheiro.md` | Claude (worker U5) | Nenhum |
| 3 | Linhas de custo | Claude (worker U5) | Nenhum |
| 4 | `README.md` | Claude (worker U5) | A linha da tabela de perfis (`:60`) também ganhou "(Codex opcional)" nos três modos de cima, como o contrato diz |
| 5 | `DESIGN_AJUSTES_ORQUESTRACAO.md` | Claude (worker U5) | Também a linha da decisão (`G1 a G10` no texto da Escolha), que repetia a mesma lista |

## Verificação

```text
$ cd app && npm run check
 Test Files  48 passed (48)
      Tests  1034 passed (1034)

$ grep -rn "não há medição de custo" plugin/skill/orq/
(nada)

$ grep -rn "skill de orquestração do Orca" plugin/skill/orq/references/estrategias/
(só em frases "Fora do app (sem `ORQ_APP_CANAL`)" ou "fora do app, pela skill de orquestração do Orca")
```

| Check | Resultado |
|-------|-----------|
| Typecheck e testes | ✅ `npm run check` (48 arquivos, 1034 testes) |
| AT-1 | ✅ todas as ocorrências são "fora do app" |
| AT-2 | ✅ nada |
| AT-3 | ✅ nove linhas lidas (as sete de R2, `avaliar-revisar.md:34` e `pedido-a-entrega.md:32`) |
| AT-4 | ✅ nada no README |

---

## Entrega

| Item | Estado | Nota |
|------|--------|------|
| Merge | pendente | branch `orq/aplicar-as-recomendacoes-da-pesquisa-de-orquestr/u5` |
| Migration | nenhuma | |
| Back / Edge Function | não aplicável | |
| Front | não aplicável | |
| Flag ou cron | nenhum | O Marcus precisa de "Instalar a skill" para as estratégias novas chegarem a `~/.claude/skills/orq/` |

## Sobrou para depois

- A memória que lembra de rodar a revisão do harness quando sair modelo novo não foi criada aqui (o orquestrador cuida).
- O crédito do README ("As sete estratégias com workers vêm dos notebooks...") fala da origem, não da contagem atual; não mexi.
