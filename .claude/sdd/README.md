# AgentSpec SDD — Axion flavour

> **Installed by `sdd --axion`.** This project has the 5-phase workflow
> (`.claude/sdd/`), 22 agents, 11 KB domains and 14 commands.
>
> This is the adapted distribution: the build gates are TypeScript and Supabase,
> `/slice` is available for a slice of an epic, and the data engineering agents,
> commands and KB domains of the upstream are not installed.


> The 5-phase spec-driven workflow installed in this project, adapted to the
> Axion stack: TypeScript + React on the front, Supabase (Postgres, RLS, Edge
> Functions in Deno) on the back, deploy by push.

## The pipeline

```text
BRAINSTORM (0) -> DEFINE (1) -> DESIGN (2) -> BUILD (3) -> SHIP (4)
   optional        clarity        file          code +      archive +
                   >= 12/15       manifest      report      delta
```

| Phase | Command | Produces | Gate |
|-------|---------|----------|------|
| 0 (optional) | `/brainstorm` | `sdd/features/BRAINSTORM_{FEATURE}.md` | 3+ questions, 2+ approaches, YAGNI applied |
| 1 | `/define` | `sdd/features/DEFINE_{FEATURE}.md` | Clarity Score >= 12/15; ambiguity becomes `[NEEDS CLARIFICATION]` markers |
| 2 | `/design` | `sdd/features/DESIGN_{FEATURE}.md` | Manifest complete, ADRs inline, agent per file, markers resolved or carried |
| 3 | `/build` | code + `sdd/reports/BUILD_REPORT_{FEATURE}.md` | Pre-build cross-check; no open marker (grep); real gates: `tsc --noEmit`, eslint, vitest/jest, `deno check`; Deviations from Design mandatory |
| 4 | `/ship` | `sdd/archive/{FEATURE}/SHIPPED_{DATE}.md` | Typecheck green; deploy pending is recorded, never a blocker |
| any time | `/iterate` | updates a document, cascades downstream | closes markers with real answers |

## Route by size before writing anything

| Level | Signals | Route |
|-------|---------|-------|
| 0 - No SDD | Bugfix, copy, config, 1-2 files, no behavior decision | Just do it. No document. |
| 1 - Slice | Epic increment, ~5 files or fewer, no new decision or integration | `/slice` (one document) |
| 2 - Full | New feature, integration, architectural decision, multi-session | `/define` → `/design` → `/build` → `/ship` |

"No SDD" is an official outcome of the method. When in doubt between 0 and 1,
pick 0 and promote if a real decision shows up.

## Rules the stack imposes (the build gates enforce these)

- Every DDL goes to `axion-hub/supabase/migrations/`; axion-back carries no `.sql`.
- Back ships before front; manifest dependency order is the deploy order.
- The typecheck of the hub AND the flow is `npx tsc -p tsconfig.app.json --noEmit` (the root
  tsconfig checks nothing). `vite build` is never a typecheck.
- `create or replace view` drops `security_invoker`; re-emit it.
- The E2E suite runs against the REAL database; read `kb/axion-stack/` first.

## Delegation

`/design` assigns a specialist agent to every file in the manifest (discovered
from `agents/` at design time); `/build` invokes them via the Task tool. Work
delegated to the external fleet (Codex, Antigravity) gets a
`sdd/features/HANDOFF_{TASK}.md` from `sdd/templates/HANDOFF_TEMPLATE.md`, and
comes back through a diff review + typecheck gate.

## Where things live

| What | Where |
|------|-------|
| Working documents | `sdd/features/` (BRAINSTORM, DEFINE, DESIGN, SLICE, HANDOFF) |
| Build reports | `sdd/reports/` |
| Delivered features | `sdd/archive/{FEATURE}/` (`/ship`; `/ship --sweep` drains a backlog) |
| Templates | `sdd/templates/` |
| The machine-readable contract | `sdd/architecture/WORKFLOW_CONTRACTS.yaml` |
| Knowledge base | `kb/` (registry: `kb/_index.yaml`; stack facts: `kb/axion-stack/`) |

Runbooks, plans and roadmaps are not SDD artifacts: keep them in the project's
`docs/`, not in `sdd/features/`.
