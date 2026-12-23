---
name: design
description: Create architecture and technical specification (Phase 2)
---

# Design Command

> Create architecture and technical specification in one pass (Phase 2)

## Usage

```bash
/design <define-file>
```

## Examples

```bash
/design .claude/sdd/features/DEFINE_NOTIFICATION_SYSTEM.md
/design DEFINE_USER_AUTH.md
```

---

## Overview

This is **Phase 2** of the 5-phase AgentSpec workflow:

```text
Phase 0: /brainstorm → .claude/sdd/features/BRAINSTORM_{FEATURE}.md (optional)
Phase 1: /define     → .claude/sdd/features/DEFINE_{FEATURE}.md
Phase 2: /design     → .claude/sdd/features/DESIGN_{FEATURE}.md (THIS COMMAND)
Phase 3: /build      → Code + .claude/sdd/reports/BUILD_REPORT_{FEATURE}.md
Phase 4: /ship       → .claude/sdd/archive/{FEATURE}/SHIPPED_{DATE}.md
```

The `/design` command combines what used to be Plan + Spec + ADRs into a single document with architecture decisions inline.

---

## What This Command Does

1. **Resolve** - Close any `[NEEDS CLARIFICATION]` marker inherited from DEFINE
2. **Analyze** - Understand requirements from DEFINE
3. **Architect** - Design high-level solution with diagrams
4. **Decide** - Document key decisions with rationale (inline ADRs)
5. **Specify** - Create file manifest with agent assignments
6. **Plan Testing** - Define testing strategy with the repo's real runners

---

## Process

### Step 1: Load Context

```markdown
Read(.claude/sdd/features/DEFINE_{FEATURE}.md)
Read(.claude/sdd/features/BRAINSTORM_{FEATURE}.md)          # if it exists: does it have "Quebra em unidades"?
Read(.claude/sdd/templates/DESIGN_TEMPLATE.md)
Read(.claude/kb/project-stack/quick-reference.md)
Read(CLAUDE.md)

# Explore the target repo for existing patterns (per the DEFINE's Technical Context):
Glob(src/pages/**/*.tsx) | Glob(src/components/**/*.tsx)   # screens
Glob(supabase/functions/**/index.ts)                        # Edge Functions
Glob(supabase/migrations/*.sql)                             # schema history
Grep("useQuery|createClient|rpc\(")                         # data-access idioms
```

### Step 2: Resolve open clarifications

```bash
grep -n "NEEDS CLARIFICATION" .claude/sdd/features/DEFINE_{FEATURE}.md
```

The DEFINE may carry `[NEEDS CLARIFICATION: <question>]` markers the user chose to
defer. Design cannot proceed over one that affects the architecture:

1. For each marker, decide: does the answer change the design?
2. If yes: ask the user now, write the answer INTO the DEFINE where the marker
   was (replacing it), and note the resolution in the DEFINE's revision history.
3. If it only affects copy or minor behavior, it may be carried into the DESIGN,
   restated as a marker at the exact spot the answer belongs. It still blocks
   `/build` until resolved.

Never resolve a marker by guessing. A plausible guess written into a DESIGN reads
as a decision and will be built.

### Step 3: Create Architecture

Design the solution:

| Component | Content |
|-----------|---------|
| **Overview** | ASCII diagram of the flow |
| **Components** | Screens, hooks, Edge Functions, tables, jobs |
| **Data Flow** | How data moves (front → back → database, jobs, automations) |
| **Integration Points** | External portals/APIs, with auth method |

### Step 4: Document Decisions (Inline ADRs)

For each significant choice:

```markdown
### Decision: {Name}

| Attribute | Value |
|-----------|-------|
| **Status** | Accepted |
| **Date** | YYYY-MM-DD |

**Context:** Why this decision was needed

**Choice:** What we're doing

**Rationale:** Why this approach

**Alternatives Rejected:**
1. Option A - rejected because X
2. Option B - rejected because Y

**Consequences:**
- Trade-off we accept
- Benefit we gain
```

### Step 5: Create File Manifest with Agent Assignments

List all files to create/modify, honoring the project rules in
`kb/project-stack/quick-reference.md` (where DDL lives; back ships before front):

| # | File | Action | Purpose | Agent | Dependencies |
|---|------|--------|---------|-------|--------------|
| 1 | `supabase/migrations/2026xxxx_x.sql` | Create | Schema | @schema-designer | None |
| 2 | `supabase/functions/{fn}/index.ts` | Create | Edge Function | @supabase-specialist | 1 |
| 3 | `src/pages/{Page}.tsx` | Create | Screen | (general) | 2 |
| 4 | `src/pages/{Page}.test.tsx` | Create | Tests | @test-generator | 3 |

**When the BRAINSTORM has a "Quebra em unidades" section**, the manifest also
carries the columns Unidade, Onda and Contrato, on every row:

| # | File | Action | Purpose | Agent | Dependencies | Unidade | Onda | Contrato |
|---|------|--------|---------|-------|--------------|---------|------|----------|
| 1 | `supabase/migrations/2026xxxx_x.sql` | Create | Schema | @schema-designer | None | U1 | 1 | Delivers table `{t}` to U2 |
| 2 | `supabase/functions/{fn}/index.ts` | Create | Edge Function | @supabase-specialist | 1 | U1 | 1 | - |
| 3 | `src/pages/{Page}.tsx` | Create | Screen | (general) | 2 | U1 | 1 | - |
| 4 | `src/pages/{Page}.test.tsx` | Create | Tests | @test-generator | 3 | U1 | 1 | - |
| 5 | `supabase/functions/{fn2}/index.ts` | Create | Edge Function of the second slice | @supabase-specialist | 1 | U2 | 2 | Consumes table `{t}` from U1 |
| 6 | `src/pages/{Page2}.tsx` | Create | Screen of the second slice | (general) | 5 | U2 | 2 | - |
| 7 | `src/pages/{Page2}.test.tsx` | Create | Tests | @test-generator | 6 | U2 | 2 | - |

- **Unidade**: the U# from the BRAINSTORM. Every unit has at least one row, and no
  row is left without a unit.
- **Onda**: guidance, not a rule. A unit opens when the units it depends on are done.
- **Contrato**: what the row delivers to or consumes from another unit, or `-`.

The orchestrator's `executar-por-unidade` strategy only runs over a manifest with
these columns. Without that section in the BRAINSTORM, the manifest stays as in
the first table.

Discover the available agents from `.claude/agents/**/*.md` at design time; the
roster differs per project. A file with no matching specialist is marked
`(general)` and Build handles it directly.

### Step 6: Define Code Patterns

Provide copy-paste ready snippets in the stack's languages (TypeScript, SQL,
Deno). Pull them from the KB domains the DEFINE names, adapted to conventions
found in the codebase in Step 1, not from memory.

### Step 7: Plan Testing Strategy

| Test Type | Scope | Tools |
|-----------|-------|-------|
| Typecheck | Whole repo | the command in kb/project-stack (e.g. `npx tsc --noEmit`) |
| Unit | Hooks, libs | vitest or jest (check package.json) |
| Edge Function | Each function | `deno check supabase/functions/{fn}/index.ts` |
| E2E | Critical flow | the project's E2E suite (see kb/project-stack) |

### Step 8: Save

```markdown
Write(.claude/sdd/features/DESIGN_{FEATURE_NAME}.md)
# Update DEFINE status to "✅ Complete (Designed)"
```

---

## Output

| Artifact | Location |
|----------|----------|
| **DESIGN** | `.claude/sdd/features/DESIGN_{FEATURE_NAME}.md` |

**Next Step:** `/build .claude/sdd/features/DESIGN_{FEATURE_NAME}.md`

---

## Quality Gate

Before saving, verify:

```text
[ ] Every DEFINE marker resolved, or carried forward explicitly (never guessed away)
[ ] Architecture diagram is clear
[ ] All major decisions documented with rationale
[ ] File manifest is complete, each file with an agent (or "(general)")
[ ] If the BRAINSTORM has "Quebra em unidades": every row has Unidade, Onda and Contrato
[ ] DDL files live in the project's migrations folder, nowhere else
[ ] Code patterns are copy-paste ready and match codebase conventions
[ ] Testing strategy uses the repo's real runners (no pytest in a TS repo)
[ ] DEFINE status updated to "✅ Complete (Designed)"
```

---

## Tips

1. **Diagram First** - ASCII art clarifies thinking
2. **Decisions Are Permanent** - Document the "why" not just "what"
3. **Grep Before You Assume** - Verify table names, routes and props in the code
4. **Back Before Front** - The manifest order must respect the deploy order
5. **Test Early** - Design for testability from the start

---

## References

- Agent: `.claude/agents/workflow/design-agent.md`
- Template: `.claude/sdd/templates/DESIGN_TEMPLATE.md`
- Stack facts: `.claude/kb/project-stack/quick-reference.md`
- Contracts: `.claude/sdd/architecture/WORKFLOW_CONTRACTS.yaml`
- Next Phase: `.claude/commands/workflow/build.md`
