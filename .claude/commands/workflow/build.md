---
name: build
description: Execute implementation with on-the-fly task generation (Phase 3)
model: claude-opus-5-5
---

# Build Command

> Execute implementation with on-the-fly task generation (Phase 3)

## Usage

```bash
/build <design-file>
```

## Examples

```bash
/build .claude/sdd/features/DESIGN_NOTIFICATION_SYSTEM.md
/build DESIGN_USER_AUTH.md
```

---

## Overview

This is **Phase 3** of the 5-phase AgentSpec workflow:

```text
Phase 0: /brainstorm → .claude/sdd/features/BRAINSTORM_{FEATURE}.md (optional)
Phase 1: /define     → .claude/sdd/features/DEFINE_{FEATURE}.md
Phase 2: /design   → .claude/sdd/features/DESIGN_{FEATURE}.md
Phase 3: /build    → Code + .claude/sdd/reports/BUILD_REPORT_{FEATURE}.md (THIS COMMAND)
Phase 4: /ship     → .claude/sdd/archive/{FEATURE}/SHIPPED_{DATE}.md
```

The `/build` command executes the implementation, generating tasks on-the-fly from the file manifest.

---

## What This Command Does

1. **Analyze** - Cross-check DEFINE × DESIGN × manifest before any code (read-only)
2. **Parse** - Extract file manifest from DESIGN
3. **Prioritize** - Order files by dependencies
4. **Execute** - Create each file with verification
5. **Validate** - Run tests after each significant change
6. **Report** - Generate build report

---

## Process

### Step 1: Load Context

```markdown
Read(.claude/sdd/features/DESIGN_{FEATURE}.md)
Read(.claude/sdd/features/DEFINE_{FEATURE}.md)
Read(CLAUDE.md)
```

### Step 2: Cross-check before any code (analyze)

Read-only pass over DEFINE + DESIGN, BEFORE writing anything. Two gates, in order:

**Mechanical gate (grep, non-negotiable):**

```bash
grep -n "NEEDS CLARIFICATION" .claude/sdd/features/DEFINE_{FEATURE}.md .claude/sdd/features/DESIGN_{FEATURE}.md
```

Any hit: STOP. Report the open markers and hand back to `/iterate` (or the user).
Building over an open clarification turns a question into a silent decision.

**Consistency check (report, then decide):**

| Check | What it catches |
|-------|-----------------|
| Every MUST goal in DEFINE maps to at least one manifest file | Requirement with no implementation |
| Every manifest file traces to a requirement or infra need | Code with no reason to exist |
| Every acceptance test is reachable by the manifest | Untestable promise |
| Institutional rules hold (DDL in axion-hub, back before front, security_invoker) | Design that violates the stack's law |
| DESIGN assumptions still true in the codebase (spot-check names, tables, routes) | Design written against a stale snapshot |

Findings are corrected at the SOURCE (via `/iterate` on DEFINE or DESIGN), never
absorbed silently into the code. Minor findings can be listed and carried into the
build; a critical one (missing requirement coverage, institutional violation)
stops the build. Record the outcome of this step in the BUILD_REPORT.

### Step 3: Extract Tasks from File Manifest

Convert the file manifest to a task list:

```markdown
From DESIGN file manifest:
| File | Action | Purpose |

Generate:
- [ ] Create/Modify {file1}
- [ ] Create/Modify {file2}
- [ ] ...
```

### Step 4: Order by Dependencies

Analyze imports and dependencies to determine execution order.

### Step 5: Execute Each Task

For each file:

1. **Write** - Create the file following code patterns from DESIGN
2. **Verify** - Run verification command (lint, type check, import test)
3. **Mark Complete** - Update progress

### Step 6: Run Full Validation

After all files created:

```bash
# Typecheck: the real gate. In axion-hub and axion-flow the root tsconfig.json checks nothing.
npx tsc -p tsconfig.app.json --noEmit    # axion-hub, axion-flow (root tsconfig checks nothing)
npx tsc --noEmit                         # axion-rh (check the tsconfig has files first)

# Lint the touched files
npx eslint {files}

# Tests (check package.json for the runner in this repo)
npx vitest run
npx jest --runInBand

# Edge Functions
deno check supabase/functions/{fn}/index.ts
```

`vite build` is not a typecheck. Never report a build as verified on its strength.

### Step 7: Migration proof against the real database (when the feature has DDL)

SQL that was only read, never executed, is not verified: a generated column, a
CHECK or a missing grant only shows up when Postgres runs it. Before the final
review, run every new migration of the branch, plus the SQL the code sends
(inserts, RPC calls), inside ONE transaction that ends in `ROLLBACK`:

```sql
begin;
set local lock_timeout = '5s';
-- the migration(s) of this branch, unchanged
-- asserts: a do $$ block per rule (RLS by role, triggers, CHECKs), raise on failure
-- the inserts/updates the app will send
rollback;
```

Running it against production writes and undoes: ask the user before the first
run. Afterwards confirm nothing persisted (new columns/tables absent). Record the
result in the BUILD_REPORT. A failure here goes back to the code, not to the report.

### Step 8: Final review of the whole branch (fresh reviewer)

The author does not review its own branch. Dispatch ONE fresh subagent (model: claude-opus-5-5),
with no build context, given: the DEFINE, the DESIGN and `git diff {base}..HEAD`
of every repo the feature touched. It checks:

- Every MUST and acceptance test of the DEFINE is actually met (not just a file exists)
- Contracts between parts agree: back × front shapes, SQL × code, producer × consumer
- Roles: what each role can do matches the DEFINE in the UI AND in the database
- Data that could be lost, overwritten or attributed to the wrong client
- Real personal data (CPF, CNPJ, names) committed in fixtures or tests

It answers with findings by severity (critical / important / minor), each with
file:line and a failure scenario. Fix every critical and important one, re-run
the gates of Step 6 (and Step 7 if SQL changed), and list the minors you leave
in the BUILD_REPORT. One review round, not a loop: if the fixes were large, one
short re-review of the fixes only.

A behaviour the user will see (what is automatic, a threshold, who is excluded)
that the DEFINE does not fix is a question for the user at the end, never a
silent decision.

### Step 9: Generate Build Report

```markdown
Write(.claude/sdd/reports/BUILD_REPORT_{FEATURE}.md)
```

---

## Output

| Artifact | Location |
|----------|----------|
| **Code** | As specified in DESIGN file manifest |
| **Build Report** | `.claude/sdd/reports/BUILD_REPORT_{FEATURE}.md` |

**Next Step:** `/ship .claude/sdd/features/DEFINE_{FEATURE}.md` (when ready)

---

## Execution Loop

The build agent follows this loop for each task:

```text
┌─────────────────────────────────────────────────────┐
│                    EXECUTE TASK                      │
├─────────────────────────────────────────────────────┤
│  1. Read task from manifest                         │
│  2. Write code following DESIGN patterns            │
│  3. Run verification command                        │
│     └─ If FAIL → Fix and retry (max 3)             │
│  4. Mark task complete                              │
│  5. Move to next task                               │
└─────────────────────────────────────────────────────┘
```

---

## Quality Gate

Before marking complete, verify:

```text
[ ] Cross-check (Step 2) ran; findings reported and resolved at the source
[ ] No [NEEDS CLARIFICATION] marker in DEFINE or DESIGN (grep, not memory)
[ ] All files from manifest created
[ ] All verification commands pass
[ ] Lint check passes
[ ] Tests pass (if applicable)
[ ] Migrations proven in a ROLLBACK transaction against the real database (if DDL)
[ ] Final review by a fresh reviewer ran; critical/important fixed, minors listed
[ ] No TODO comments left in code
[ ] Build report generated, with the "Deviations from Design" section filled
    (write "None: DESIGN followed as written" when true; /ship greps for it)
```

---

## Tips

1. **Follow the DESIGN** - Don't improvise, use the code patterns
2. **Verify Incrementally** - Test after each file, not at the end
3. **Fix Forward** - If something breaks, fix it immediately
4. **Self-Contained** - Each file should be independently functional
5. **No Comments** - Code should be self-documenting

---

## Handling Issues During Build

If you encounter issues:

| Issue | Action |
|-------|--------|
| Missing requirement | Use `/iterate` to update DEFINE |
| Architecture problem | Use `/iterate` to update DESIGN |
| Simple bug | Fix immediately and continue |
| Major blocker | Stop and report in build report |

---

## References

- Agent: `.claude/agents/workflow/build-agent.md`
- Template: `.claude/sdd/templates/BUILD_REPORT_TEMPLATE.md`
- Contracts: `.claude/sdd/architecture/WORKFLOW_CONTRACTS.yaml`
- Next Phase: `.claude/commands/workflow/ship.md`
