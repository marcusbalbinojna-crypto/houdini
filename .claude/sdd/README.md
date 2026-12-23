# Fluxo SDD com o orquestrador

Este repo traz um kit de **SDD (spec-driven development)** para o Claude Code: oito
comandos `/workflow:*`, os agentes que eles chamam, os templates dos documentos e
uma base de conhecimento pequena. É o fluxo que o Houdini usa para construir a si
mesmo, e a skill `orq` do orquestrador sabe ligar uma task a uma feature desse
fluxo.

O kit vem do [AgentSpec](https://github.com/luanmorenommaciel/agentspec) (MIT,
Copyright (c) 2026 AgentSpec Contributors), adaptado a projetos em TypeScript.
O que mudou em relação ao original está em
[`architecture/DIVERGENCIAS_DO_PACOTE.md`](architecture/DIVERGENCIAS_DO_PACOTE.md).

## As fases

```text
BRAINSTORM (0) -> DEFINE (1) -> DESIGN (2) -> BUILD (3) -> SHIP (4)
   opcional       requisitos     manifesto      código +     arquivo +
                  conferidos     de arquivos    relatório    delta
```

| Fase | Comando | Produz | Gate |
|------|---------|--------|------|
| 0 (opcional) | `/workflow:brainstorm` | `sdd/features/BRAINSTORM_{FEATURE}.md` | 3+ perguntas, 2+ abordagens, YAGNI aplicado; quebra em unidades quando a feature é grande |
| 1 | `/workflow:define` | `sdd/features/DEFINE_{FEATURE}.md` | Problema, usuários, metas, critérios de sucesso e escopo conferidos; ambiguidade vira marcador `[NEEDS CLARIFICATION: ...]` |
| 2 | `/workflow:design` | `sdd/features/DESIGN_{FEATURE}.md` | Manifesto completo, ADRs, um agente por arquivo, marcadores resolvidos ou levados adiante |
| 3 | `/workflow:build` | código + `sdd/reports/BUILD_REPORT_{FEATURE}.md` | Nenhum marcador aberto (grep); checagem cruzada DEFINE × DESIGN × manifesto; typecheck, lint e testes de verdade; "Deviations from Design" obrigatória |
| 4 | `/workflow:ship` | `sdd/archive/{FEATURE}/SHIPPED_{DATA}.md` | Typecheck verde; deploy pendente é registrado, não bloqueia |
| qualquer hora | `/workflow:iterate` | atualiza um documento e o que vem depois dele | fecha marcadores com a resposta real |
| fatia de épico | `/workflow:slice` | `sdd/features/SLICE_{EPICO}_{N}.md` | um documento só, com requisito, desenho e log do build |
| fim | `/workflow:create-pr` | pull request com commits convencionais | |

Os comandos ficam em `.claude/commands/workflow/`, por isso o Claude Code os mostra
com o prefixo `workflow:`. Dentro dos próprios arquivos eles se chamam pelo nome
curto (`/define`, `/build`).

### Escolha o tamanho antes de escrever

| Nível | Sinais | Caminho |
|-------|--------|---------|
| 0, sem SDD | Bugfix, texto, config, 1 ou 2 arquivos, nenhuma decisão de comportamento | Faça direto, sem documento |
| 1, slice | Incremento de um épico que já tem BRAINSTORM ou DEFINE, uns 5 arquivos, nenhuma decisão ou integração nova | `/workflow:slice` |
| 2, completo | Feature nova, integração, decisão de arquitetura, mais de uma sessão | `/workflow:define` → `design` → `build` → `ship` |

"Sem SDD" é um resultado oficial do método. Na dúvida entre 0 e 1, fique no 0 e
promova se aparecer uma decisão de verdade.

## Onde fica cada coisa

| O quê | Onde |
|-------|------|
| Comandos | `.claude/commands/workflow/` |
| Agentes de fase | `.claude/agents/workflow/` (brainstorm, define, design, build, ship, iterate) |
| Especialistas do mapa de delegação | `.claude/agents/{architect,cloud,dev,python,test}/` (schema-designer, supabase-specialist, shell-script-specialist, code-reviewer, llm-specialist, test-generator) |
| Documentos em andamento | `.claude/sdd/features/` (BRAINSTORM, DEFINE, DESIGN, SLICE) |
| Relatórios de build | `.claude/sdd/reports/` |
| Features entregues | `.claude/sdd/archive/{FEATURE}/` |
| Templates | `.claude/sdd/templates/` |
| Contrato legível por máquina | `.claude/sdd/architecture/WORKFLOW_CONTRACTS.yaml` |
| Fatos do projeto (repos, camadas, typecheck, regras) | `.claude/kb/project-stack/quick-reference.md` |
| Base de conhecimento | `.claude/kb/` (registro em `kb/_index.yaml`) |

Neste repo, `sdd/features/` tem os documentos das features do próprio Houdini,
para servir de exemplo real. Os relatórios de build (`sdd/reports/`) não são
versionados.

### A KB e o `project-stack`

O `/workflow:define` pergunta quais domínios da KB a feature usa, lendo a lista de
`kb/_index.yaml`, e o `/workflow:design` carrega os padrões desses domínios. Os
domínios genéricos (`data-modeling`, `prompt-engineering`, `supabase`, `shared`)
são os que os especialistas leem. `project-stack` é do Houdini.

`project-stack` é o único domínio que muda de projeto para projeto. Define,
design, build e slice o leem antes de perguntar ou decidir sobre repo, camada,
onde mora o DDL, qual é o typecheck de verdade e a ordem de deploy. Ship grava
nele as armadilhas medidas que valem além de uma feature.

## Com o orquestrador

A skill `orq` (em `skill/orq/`) conduz tasks num quadro. Uma task pode ser
ligada a uma feature do SDD:

```bash
orq.mjs task criar --projeto "<pasta>" --conversa C-xxxxxx --titulo "<título>" \
  --pedido "<o que foi entendido>" --criterio "<checagem>" --sdd NOME_DA_FEATURE
```

`NOME_DA_FEATURE` é o mesmo nome dos documentos (`FILA_DE_TASKS` para
`DEFINE_FILA_DE_TASKS.md`). Com `--sdd`, o cartão da task mostra a fase como
etiqueta, deduzida pelos documentos que existem no projeto, do mais avançado para
o menos:

| Existe | Fase |
|--------|------|
| `sdd/archive/{FEATURE}/` | ship |
| `sdd/reports/BUILD_REPORT_{FEATURE}.md` | build |
| `sdd/features/DESIGN_{FEATURE}.md` | design |
| `sdd/features/DEFINE_{FEATURE}.md` | define |
| `sdd/features/BRAINSTORM_{FEATURE}.md` | brainstorm |

Quando os documentos não refletem a fase real (uma feature em construção que só
tem o brainstorm, por exemplo), o orquestrador fixa a fase com
`orq.mjs fase --task ID --fase <brainstorm|define|design|build|ship>`. As colunas
do quadro não dependem disso: elas mostram o andamento da task.

O orquestrador não escreve os documentos de entrega: brainstorm, define e design
vão para um worker, que roda o comando `/workflow:*` correspondente na worktree
dele. Quando o BRAINSTORM tem a seção "Quebra em unidades" e o DESIGN tem as
colunas Unidade e Onda no manifesto, a task pode usar a estratégia
`executar-por-unidade`: uma unidade por worker, em ondas. Para delegar uma tarefa
a um worker de outro agente (Codex, por exemplo), escreva o brief descrito em
`skill/orq/references/contrato-worker.md`.

Sem o orquestrador, os comandos funcionam do mesmo jeito numa sessão comum do
Claude Code.

## Copiar o kit para outro projeto

1. Copie para o `.claude/` do outro projeto:
   - `commands/workflow/`
   - `agents/` (as pastas `workflow`, `architect`, `cloud`, `dev`, `python`, `test`)
   - `sdd/templates/`, `sdd/architecture/`, `sdd/_index.md` e este `README.md`
   - `kb/_index.yaml`, `kb/shared/`, `kb/project-stack/` e os domínios genéricos
     que o projeto usar (`data-modeling`, `prompt-engineering`, `supabase`)
2. Crie as pastas vazias `sdd/features/`, `sdd/reports/` e `sdd/archive/`.
3. Reescreva `kb/project-stack/quick-reference.md` com os fatos do projeto novo,
   mantendo as seções (Repos, Camadas, Verificação, Regras, Armadilhas medidas).
4. Em `kb/_index.yaml`, tire os domínios que você não copiou.
5. Especialista que não serve ao projeto pode ser apagado: o `/workflow:design`
   descobre os agentes por `agents/**/*.md` e, sem especialista, o build faz o
   arquivo direto.
6. Mantenha o aviso de licença do AgentSpec (MIT) junto do kit.

Para o orquestrador ligar tasks às features do projeto novo, basta o `--sdd`: a
skill `orq` procura os documentos em `.claude/sdd/` da pasta do projeto.
