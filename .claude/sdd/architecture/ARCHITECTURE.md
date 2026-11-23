# Architecture of the installed method

> What `sdd --claude --axion` actually puts in this project, and how the pieces
> talk to each other. The machine-readable contract is `WORKFLOW_CONTRACTS.yaml`,
> in this same folder.

## Installed layout

```text
.claude/
├── commands/
│   ├── workflow/     brainstorm, define, design, build, ship, slice, iterate, create-pr
│   ├── knowledge/    create-kb
│   ├── core/         meeting, memory, readme-maker, sync-context, telemetry
│   └── review/       review
├── agents/
│   ├── workflow/     the 6 phase agents (define-agent, design-agent, ...)
│   ├── architect/    genai-architect, kb-architect, schema-designer, the-planner
│   ├── cloud/        supabase-specialist
│   ├── dev/          codebase-explorer, meeting-analyst, prompt-crafter, shell-script-specialist, ...
│   ├── python/       code-reviewer, code-cleaner, code-documenter, python-developer, llm-specialist, ...
│   └── test/         test-generator
├── kb/
│   ├── _index.yaml   registry of installed domains (merged, never clobbered, on update)
│   ├── axion-stack/  repos, verification commands per repo, measured traps, deploy order
│   ├── supabase/ genai/ prompt-engineering/ testing/ ...
│   └── shared/       anti-patterns referenced by every agent
└── sdd/
    ├── features/     working documents (BRAINSTORM, DEFINE, DESIGN, SLICE, HANDOFF)
    ├── reports/      BUILD_REPORT_*
    ├── archive/      {FEATURE}/ with the full trail + SHIPPED
    ├── templates/    one template per artifact
    └── architecture/ this file + WORKFLOW_CONTRACTS.yaml
```

Project-local agents (domain specialists such as nfe-specialist, or
axion-screen-builder) live in `agents/` too but are not managed by the
installer: updates and uninstalls leave them alone.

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

## Distribution mechanics

The method is installed by the `axion-sdd` package from a layered payload:
upstream base + Axion overlay, minus exclusions (data engineering agents,
commands and KB). The install writes a manifest (`.agentspec-rdd.json`) with a
hash per file; updates skip files you edited unless forced, uninstall removes
only what the manifest records, and `kb/_index.yaml` is merged additively on
update so a curated registry survives.
