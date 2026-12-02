# SDD Index

> Entry point for the SDD workflow kept in this repo: the 5-phase spec-driven
> flow from AgentSpec (MIT), trimmed to the workflow commands, their agents and
> the KB domains those agents read. How to use it with the orchestrator, and how
> to copy it to another project: `sdd/README.md`.

## Start here

1. New feature or unclear idea → `/brainstorm`, then `/define`.
2. Small increment of an existing epic → `/slice`.
3. Bugfix or config tweak → no SDD; just do it (level 0 is an official outcome).
4. Something changed mid-stream → `/iterate` (it also closes `[NEEDS CLARIFICATION]` markers).
5. Feature delivered → `/ship`; backlog of delivered features → `/ship --sweep`.

The commands live in `commands/workflow/`, so Claude Code lists them as
`/workflow:brainstorm`, `/workflow:define` and so on. The routing table with the
exact criteria is at the top of `/define` (`commands/workflow/define.md`).

## Documents

| Document | Folder | Written by |
|----------|--------|------------|
| `BRAINSTORM_{FEATURE}.md` | `sdd/features/` | `/brainstorm` |
| `DEFINE_{FEATURE}.md` | `sdd/features/` | `/define` |
| `DESIGN_{FEATURE}.md` | `sdd/features/` | `/design` |
| `SLICE_{EPIC}_{N}.md` | `sdd/features/` | `/slice` |
| `HANDOFF_{TASK}.md` | `sdd/features/` | delegation to an external worker (template in `sdd/templates/`) |
| `BUILD_REPORT_{FEATURE}.md` | `sdd/reports/` | `/build` |
| `SHIPPED_{DATE}.md` | `sdd/archive/{FEATURE}/` | `/ship` |

## Reference

- How to use: `sdd/README.md`
- Machine-readable contract (phases, gates, statuses): `sdd/architecture/WORKFLOW_CONTRACTS.yaml`
- Layout of the kit: `sdd/architecture/ARCHITECTURE.md`
- Changes from the upstream AgentSpec: `sdd/architecture/DIVERGENCIAS_DO_PACOTE.md`
- Stack facts and verification commands: `kb/project-stack/quick-reference.md`
- KB registry: `kb/_index.yaml`
