# SDD Index

> **Installed by `sdd --axion`.** This project has the 5-phase workflow
> (`.claude/sdd/`), 22 agents, 11 KB domains and 14 commands.
>
> This is the adapted distribution: the build gates are TypeScript and Supabase,
> `/slice` is available for a slice of an epic, and the data engineering agents,
> commands and KB domains of the upstream are not installed.


> Entry point for the AgentSpec SDD workflow installed in this project (Axion flavour).

## Start here

1. New feature or unclear idea → `/brainstorm`, then `/define`.
2. Small increment of an existing epic → `/slice`.
3. Bugfix or config tweak → no SDD; just do it (level 0 is an official outcome).
4. Something changed mid-stream → `/iterate` (it also closes `[NEEDS CLARIFICATION]` markers).
5. Feature delivered → `/ship`; backlog of delivered features → `/ship --sweep`.

The routing table with the exact criteria is at the top of `/define`
(`commands/workflow/define.md`) and in `sdd/README.md`.

## Documents

| Document | Folder | Written by |
|----------|--------|------------|
| `BRAINSTORM_{FEATURE}.md` | `sdd/features/` | `/brainstorm` |
| `DEFINE_{FEATURE}.md` | `sdd/features/` | `/define` |
| `DESIGN_{FEATURE}.md` | `sdd/features/` | `/design` |
| `SLICE_{EPIC}_{N}.md` | `sdd/features/` | `/slice` |
| `HANDOFF_{TASK}.md` | `sdd/features/` | fleet delegation (template in `sdd/templates/`) |
| `BUILD_REPORT_{FEATURE}.md` | `sdd/reports/` | `/build` |
| `SHIPPED_{DATE}.md` | `sdd/archive/{FEATURE}/` | `/ship` |

## Reference

- Method overview: `sdd/README.md`
- Machine-readable contract (phases, gates, statuses): `sdd/architecture/WORKFLOW_CONTRACTS.yaml`
- Installed layout: `sdd/architecture/ARCHITECTURE.md`
- Stack facts and verification commands: `kb/axion-stack/quick-reference.md`
- KB registry: `kb/_index.yaml`
