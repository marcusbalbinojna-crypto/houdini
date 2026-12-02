# Architecture of the SDD kit

> What the SDD kit in this repo contains, and how the pieces talk to each other.
> The machine-readable contract is `WORKFLOW_CONTRACTS.yaml`, in this same folder.
> How to use it: `../README.md`.

## Layout

```text
.claude/
├── commands/
│   └── workflow/     brainstorm, define, design, build, ship, slice, iterate, create-pr
├── agents/
│   ├── workflow/     the 6 phase agents (brainstorm, define, design, build, ship, iterate)
│   ├── architect/    schema-designer
│   ├── cloud/        supabase-specialist
│   ├── dev/          shell-script-specialist
│   ├── python/       code-reviewer, llm-specialist
│   └── test/         test-generator
├── kb/
│   ├── _index.yaml   registry of the domains below
│   ├── project-stack/  facts of THIS project: repos, layers, gates, rules, traps
│   ├── shared/       anti-patterns referenced by the agents
│   ├── data-modeling/ prompt-engineering/ supabase/   read by the specialists
│   └── orca-plugin/  Houdini's own domain (Orca plugin API and traps)
└── sdd/
    ├── features/     working documents (BRAINSTORM, DEFINE, DESIGN, SLICE, HANDOFF)
    ├── reports/      BUILD_REPORT_* (not versioned in this repo)
    ├── archive/      {FEATURE}/ with the full trail + SHIPPED
    ├── templates/    one template per artifact
    └── architecture/ this file + WORKFLOW_CONTRACTS.yaml + changes from upstream
```

The specialists (`architect/`, `cloud/`, `dev/`, `python/`, `test/`) are the ones
the delegation map of `/design` and `/build` names. A specialist that is absent
is not an error: Build handles the file directly. Project-local agents (a UI
builder, a domain specialist) can be added to `agents/`; `/design` discovers
them by globbing `agents/**/*.md`.

## How a feature flows

```text
/define ──► DEFINE (clarity >= 12/15; ambiguity = inline markers)
   │
/design ──► DESIGN (ADRs + manifest; each file gets an agent; markers resolved)
   │
/build ───► pre-build cross-check (grep markers, DEFINE × DESIGN × manifest)
   │        then per-file delegation via Task, verification per file,
   │        full gates at the end, BUILD_REPORT with mandatory Deviations
   │
/ship ────► archive + SHIPPED as a delta; deploy pending recorded, not blocking
```

`/iterate` cuts across: it edits any document, closes markers with real answers,
and cascades the change downstream. `/slice` collapses define+design+report into
one document for epic increments.

## Where the project-specific part lives

Everything that changes from one project to another is in
`kb/project-stack/quick-reference.md`: repos, layers, where DDL lives, the real
typecheck and test commands, deploy order, measured traps. The commands and
agents read it instead of carrying those facts. Copying the kit to another
project means copying the folders above and rewriting that one file.

## Origin

The commands, agents, templates, contract and the generic KB domains come from
AgentSpec (MIT, `github.com/luanmorenommaciel/agentspec`), through a TypeScript
adaptation (build gates in `tsc`/eslint/vitest, `/slice`, markers with a
mechanical gate in `/build`). What this repo changed is listed in
`DIVERGENCIAS_DO_PACOTE.md`.
