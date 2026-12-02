# Mudanças em relação ao AgentSpec

> O kit SDD deste repo vem do AgentSpec (MIT, `github.com/luanmorenommaciel/agentspec`,
> Copyright (c) 2026 AgentSpec Contributors), por uma adaptação a projetos em
> TypeScript. Esta lista diz o que foi mudado aqui, como pede a licença ao
> redistribuir uma versão modificada.

## Mudanças

| Arquivo | O que mudou |
|---|---|
| Todo o kit | Ficaram só os comandos `workflow/*`, os 6 agentes de fase, os 6 especialistas que o mapa de delegação cita e os domínios de KB que esses especialistas leem. Os agentes, comandos e domínios de engenharia de dados e os comandos `core`, `review` e `knowledge` não vêm junto |
| `commands/workflow/*`, `agents/workflow/*`, templates, `WORKFLOW_CONTRACTS.yaml` | Gates de build em TypeScript (`tsc`, eslint, vitest/jest, `deno check`); `/slice` como caminho leve; marcadores `[NEEDS CLARIFICATION]` com gate mecânico no `/build`; checagem cruzada antes do build; seção "Deviations from Design" obrigatória; `/ship` que registra deploy pendente sem bloquear |
| Os mesmos arquivos | Os fatos de cada projeto (repos, camadas, onde mora o DDL, typecheck, ordem de deploy) saíram do texto e foram para `kb/project-stack/quick-reference.md` |
| `kb/project-stack/` | Domínio novo, com os fatos do Houdini |
| `kb/orca-plugin/` | Domínio do Houdini (API de plugins do Orca e armadilhas medidas); não vem do AgentSpec |
| `sdd/templates/BRAINSTORM_TEMPLATE.md` | Seção nova "Quebra em unidades" (tabela de unidades, formato de cada unidade, premissas a conferir), entre "Features Removed (YAGNI)" e "Suggested Requirements for /define" |
| `commands/workflow/brainstorm.md` | Passo novo "Break into Units" com as regras da quebra; quality gate com unidade testável com dado real, quebra sem ciclo e premissas conferidas por um leitor que não escreveu a quebra |
| `agents/workflow/brainstorm-agent.md` | Capability 4 "Unit Breakdown" com as mesmas regras; mesmos itens no quality gate; dois anti-padrões novos |
| `sdd/templates/DESIGN_TEMPLATE.md` | File Manifest com as colunas Unidade, Onda e Contrato |
| `commands/workflow/slice.md`, `sdd/templates/SLICE_TEMPLATE.md` | Novos: o caminho leve de uma fatia de épico, num documento só |
| `sdd/templates/HANDOFF_TEMPLATE.md` | Template novo, para delegar uma tarefa a um worker externo numa worktree isolada |
| `agents/cloud/supabase-specialist.md` | Sem a seção de projetos em produção do original; os projetos vêm de `kb/project-stack` |

## Por que a quebra em unidades

O brainstorm planeja grande, quebrando a feature em unidades, e a execução roda
uma unidade por worker. A execução por unidade fica na skill `orq` do plugin
(estratégia `executar-por-unidade`); `/build` continua como no AgentSpec.
