---
name: define
description: Capture and validate requirements in one pass (Phase 1)
---

# Define Command

> Capture requirements and validate them in one pass (Phase 1)

## Usage

```bash
/define <input>
```

## Examples

```bash
# From a BRAINSTORM document (recommended after /brainstorm)
/define .claude/sdd/features/BRAINSTORM_NOTIFICATION_SYSTEM.md

# From meeting notes or raw input
/define notes/meeting-notes.md
/define "Build an API gateway for user management"
/define docs/stakeholder-email.txt
```

---

## Before anything: does this need SDD?

Route the work by size BEFORE generating any document. "No SDD" is an official
outcome of the method, not a failure to use it.

| Level | Signals | Route |
|-------|---------|-------|
| 0 - No SDD | Bugfix, copy change, config tweak, one or two files, no behavior decision | Just do it. No document. Direct prompt or plan mode. |
| 1 - Slice | Increment of an epic that already has a BRAINSTORM/DEFINE, manifest of roughly 5 files or fewer, no new architectural decision or external integration | `/slice` (one document) |
| 2 - Full | New feature, new integration, new architectural decision, or anything multi-session | `/define` → `/design` → `/build` → `/ship` |

When in doubt between 0 and 1, pick 0 and be ready to promote: if the "small fix"
turns out to need a decision, stop and enter the pipeline at the right level. The
market-wide failure mode of spec-driven methods is paying full ceremony on small
nails; do not import it.

---

## Overview

This is **Phase 1** of the 5-phase AgentSpec workflow:

```text
Phase 0: /brainstorm → .claude/sdd/features/BRAINSTORM_{FEATURE}.md (optional)
Phase 1: /define     → .claude/sdd/features/DEFINE_{FEATURE}.md (THIS COMMAND)
Phase 2: /design     → .claude/sdd/features/DESIGN_{FEATURE}.md
Phase 3: /build      → Code + .claude/sdd/reports/BUILD_REPORT_{FEATURE}.md
Phase 4: /ship       → .claude/sdd/archive/{FEATURE}/SHIPPED_{DATE}.md
```

The `/define` command combines what used to be Intake + PRD + Refine into a single, iterative phase. When fed a BRAINSTORM document, it extracts pre-validated requirements with minimal clarification needed.

---

## What This Command Does

1. **Extract** - Pull requirements from any input (notes, emails, conversations)
2. **Structure** - Organize into problem, users, goals, success criteria
3. **Validate** - Built-in clarity scoring (must reach 12/15 to proceed)
4. **Clarify** - Ask targeted questions for any gaps

---

## Process

### Step 1: Load Context

```markdown
Read(.claude/sdd/templates/DEFINE_TEMPLATE.md)
Read(CLAUDE.md)

# If file provided:
Read(<input-file>)
```

### Step 2: Classify Input

Identify the input type to guide extraction:

| Input Type | Pattern | Focus |
|------------|---------|-------|
| `brainstorm_document` | BRAINSTORM_*.md from /brainstorm | Pre-validated, extract directly |
| `meeting_notes` | Bullet points, action items | Decisions, requirements |
| `email_thread` | Re:, Fwd:, signatures | Requests, constraints |
| `conversation` | Informal language | Core problem, users |
| `direct_requirement` | Structured request | All elements present |
| `mixed_sources` | Multiple formats | Consolidate, deduplicate |

**Note:** When input is a BRAINSTORM document, extraction is streamlined because:
- Discovery questions are already answered
- Approaches have been evaluated
- YAGNI has been applied
- User has validated the direction

### Step 3: Extract Entities

Extract these elements from input:

| Element | Extraction Patterns |
|---------|---------------------|
| **Problem** | "We're struggling with...", "The issue is...", "Pain point:" |
| **Users** | "For the team...", "Customers want...", "Users need..." |
| **Goals** | "We need to...", "Goal is to...", "Success looks like..." |
| **Success Criteria** | "Success means...", "We'll know when...", "Measured by..." |
| **Acceptance Tests** | "Given/When/Then", "Test case:", "Scenario:" |
| **Constraints** | "Must work with...", "Can't change...", "Limited by..." |
| **Out of Scope** | "Not including...", "Deferred to...", "Excluded:" |

### Step 4: Calculate Clarity Score

Score each element (0-3 points):

| Element | Score | Meaning |
|---------|-------|---------|
| Problem | 0-3 | Clear, specific, actionable |
| Users | 0-3 | Identified with pain points |
| Goals | 0-3 | Measurable outcomes |
| Success | 0-3 | Testable criteria |
| Scope | 0-3 | Explicit boundaries |

**Scoring Guide:**
- 0 = Missing entirely
- 1 = Vague or incomplete
- 2 = Clear but missing details
- 3 = Crystal clear, actionable

**Minimum to proceed:** 12/15 (80%)

### Step 5: Fill Gaps (if needed)

If score < 12, use `AskUserQuestion` with specific options:

```markdown
Example questions:
- "Who is the primary user: (a) internal team, (b) customers, (c) both?"
- "What's the timeline: (a) this sprint, (b) this quarter, (c) no deadline?"
```

**Never invent an answer to close a gap.** A point that remains ambiguous after the
questions becomes an inline marker in the document, at the exact spot where the
answer belongs:

```markdown
[NEEDS CLARIFICATION: does the monitor cover only GTAs issued by us, or also received ones?]
```

Rules for the marker:

1. The marker carries the question, not a placeholder guess.
2. When the user answers (now or later), the answer is written INTO the document
   where the marker was; answers must never live only in the chat history.
3. A DEFINE may be saved with open markers only if the user explicitly chooses to
   defer them; the Clarity Score cannot award 3/3 to an element that contains one.
4. `/build` refuses to start while any `[NEEDS CLARIFICATION` marker survives in
   the DEFINE or DESIGN. Resolving markers is `/design`'s and `/iterate`'s job.

### Step 6: Gather Technical Context

Three questions, asked (not assumed), that route the whole downstream:

1. **Repo and layer.** Which repo (axion-hub, axion-flow, axion-rh, more than
   one) and which layer: `src/pages + src/components`, `src/hooks + src/lib`,
   `supabase/functions` (Edge, Deno), `supabase/migrations` (schema/RLS),
   `worker/` (Python, rare), or n8n.
2. **KB domains.** Read the list from this project's `kb/_index.yaml` and ask
   which apply. Never offer a hardcoded list; the domains differ per repo.
3. **Schema impact.** New objects, RLS/trigger/view only, or none.

Rules that come with the answers, written into the DEFINE:

- Every DDL goes to `axion-hub/supabase/migrations/`, whichever repo owns the
  feature; axion-back carries no `.sql`.
- Application logic belongs in the backend, not in SQL.
- A feature spanning back and front ships back first (Deploy Order).

### Step 7: Generate Document

Write the structured document following the template, then save:

```markdown
Write(.claude/sdd/features/DEFINE_{FEATURE_NAME}.md)
```

---

## Output

| Artifact | Location |
|----------|----------|
| **DEFINE** | `.claude/sdd/features/DEFINE_{FEATURE_NAME}.md` |

**Next Step:** `/design .claude/sdd/features/DEFINE_{FEATURE_NAME}.md`

---

## Quality Gate

Before saving, verify:

```text
[ ] Problem statement is clear and specific
[ ] At least one user persona identified
[ ] Success criteria are measurable
[ ] Acceptance tests are testable
[ ] Out of scope is explicit
[ ] Technical Context gathered: repo, layer, KB domains (from kb/_index.yaml), schema impact
[ ] Clarity Score >= 12/15
[ ] No [NEEDS CLARIFICATION] marker left, or each open one was deferred by the user
```

---

## Tips

1. **Be Specific** - "Improve performance" → "Reduce API latency to <200ms"
2. **Use Numbers** - "Handle many users" → "Support 1000 concurrent users"
3. **Test Criteria** - If you can't test it, it's not clear enough
4. **Scope Ruthlessly** - What's OUT is as important as what's IN

---

## References

- Agent: `.claude/agents/workflow/define-agent.md`
- Template: `.claude/sdd/templates/DEFINE_TEMPLATE.md`
- Contracts: `.claude/sdd/architecture/WORKFLOW_CONTRACTS.yaml`
- Previous Phase: `.claude/commands/workflow/brainstorm.md` (optional)
- Next Phase: `.claude/commands/workflow/design.md`
