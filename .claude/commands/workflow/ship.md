---
name: ship
description: Archive completed feature with lessons learned (Phase 4)
---

# Ship Command

> Archive completed feature with lessons learned (Phase 4)

## Usage

```bash
/ship <define-file>
/ship --sweep
```

## Examples

```bash
/ship .claude/sdd/features/DEFINE_NOTIFICATION_SYSTEM.md
/ship DEFINE_USER_AUTH.md
/ship --sweep       # drain features/: archive everything already delivered
```

---

## Overview

This is **Phase 4** of the 5-phase AgentSpec workflow:

```text
Phase 0: /brainstorm → .claude/sdd/features/BRAINSTORM_{FEATURE}.md (optional)
Phase 1: /define     → .claude/sdd/features/DEFINE_{FEATURE}.md
Phase 2: /design     → .claude/sdd/features/DESIGN_{FEATURE}.md
Phase 3: /build      → Code + .claude/sdd/reports/BUILD_REPORT_{FEATURE}.md
Phase 4: /ship       → .claude/sdd/archive/{FEATURE}/SHIPPED_{DATE}.md (THIS COMMAND)
```

The `/ship` command archives all feature artifacts and captures lessons learned.

---

## What This Command Does

1. **Verify** - Confirm all artifacts exist and build passed
2. **Archive** - Move feature documents to archive folder
3. **Document** - Create SHIPPED summary with lessons learned
4. **Clean** - Remove working files from features folder

---

## Process

### Step 1: Verify Completion

```markdown
Read(.claude/sdd/features/DEFINE_{FEATURE}.md)
Read(.claude/sdd/features/DESIGN_{FEATURE}.md)
Read(.claude/sdd/reports/BUILD_REPORT_{FEATURE}.md)

# Verify build report shows success, and that it audits the DESIGN:
grep -n "Deviations from Design" .claude/sdd/reports/BUILD_REPORT_{FEATURE}.md
# No hit: the report never audited the DESIGN. Go back to /build and fill the
# section (or write "None: DESIGN followed as written") before shipping.
```

### Step 2: Create Archive Folder

```bash
mkdir -p .claude/sdd/archive/{FEATURE_NAME}/
```

### Step 3: Copy Artifacts to Archive

```bash
cp .claude/sdd/features/DEFINE_{FEATURE}.md .claude/sdd/archive/{FEATURE}/
cp .claude/sdd/features/DESIGN_{FEATURE}.md .claude/sdd/archive/{FEATURE}/
cp .claude/sdd/reports/BUILD_REPORT_{FEATURE}.md .claude/sdd/archive/{FEATURE}/
```

### Step 4: Generate SHIPPED Document

Create summary with:

| Section | Content |
|---------|---------|
| **Summary** | What was built |
| **Timeline** | Start → Ship dates |
| **Metrics** | Lines of code, files created |
| **Status of Delivery** | Merge, migration, deploy, flag: done or pending |
| **What only showed up at the end** | Delta over the build report, never a restatement |
| **Artifacts** | List of all archived documents |

### Step 5: Update Document Statuses

Update archived documents to "Shipped" status:

```markdown
Edit: archive/{FEATURE}/DEFINE_{FEATURE}.md
  - Status: → "✅ Shipped"
  - Add revision: "Shipped and archived"

Edit: archive/{FEATURE}/DESIGN_{FEATURE}.md
  - Status: → "✅ Shipped"
  - Add revision: "Shipped and archived"
```

### Step 6: Clean Up Working Files

```bash
rm .claude/sdd/features/DEFINE_{FEATURE}.md
rm .claude/sdd/features/DESIGN_{FEATURE}.md
rm .claude/sdd/reports/BUILD_REPORT_{FEATURE}.md
```

### Step 7: Save SHIPPED Document

```markdown
Write(.claude/sdd/archive/{FEATURE}/SHIPPED_{DATE}.md)
```

---

## Output

| Artifact | Location |
|----------|----------|
| **SHIPPED** | `.claude/sdd/archive/{FEATURE}/SHIPPED_{DATE}.md` |
| **DEFINE** | `.claude/sdd/archive/{FEATURE}/DEFINE_{FEATURE}.md` |
| **DESIGN** | `.claude/sdd/archive/{FEATURE}/DESIGN_{FEATURE}.md` |
| **BUILD_REPORT** | `.claude/sdd/archive/{FEATURE}/BUILD_REPORT_{FEATURE}.md` |

**Next Step:** Start new feature with `/define`

---

## Quality Gate

Before shipping, verify:

```text
[ ] BUILD_REPORT shows all tasks completed
[ ] BUILD_REPORT has the "Deviations from Design" section (grep, not memory)
[ ] No critical issue still open
[ ] Typecheck passed (tests too, where the area is covered)
[ ] Pending items captured: deploy, migration, flag, cron
```

**Deploy pending does not block the ship.** Around here work is merged and deployed
later, often by hand; holding the archive for it is what leaves delivered features
rotting in `features/`. Record what is pending and archive.

Use `/ship --sweep` to drain a `features/` folder that has become a depot: it lists
the features whose build is complete, confirms against git which ones were merged,
and archives them in one pass.

---

## When to Ship

Ship when:
- The acceptance tests from DEFINE are satisfied
- Build report shows the manifest complete and the typecheck green
- No blocking issue remains

Do not wait for the deploy. Ship, and write in the SHIPPED document what still has
to be deployed.

---

## What the SHIPPED document adds

The BUILD_REPORT already carries the lessons from building; do not restate them.
The SHIPPED is a delta:

| Section | Content |
|---------|---------|
| **Status of Delivery** | Merge, migration, deploy, flag: done or pending, one line each |
| **Decisions in hindsight** | Did the DESIGN's ADRs hold up once built? |
| **Follow-ups** | What was deliberately left for later |
| **Promoted** | A reusable trap goes to `kb/project-stack/`; a project fact goes to memory. Say where. |

---

## Tips

1. **Archive Is Reversible** - Everything stays in `archive/{FEATURE}/`
2. **Be Honest** - Record what is pending; the archive must tell the truth
3. **Promote, Don't Bury** - A lesson worth keeping does not belong in a file nobody reopens
4. **Sweep Regularly** - A `features/` folder full of delivered work is noise for every agent that reads it

---

## References

- Agent: `.claude/agents/workflow/ship-agent.md`
- Template: `.claude/sdd/templates/SHIPPED_TEMPLATE.md`
- Contracts: `.claude/sdd/architecture/WORKFLOW_CONTRACTS.yaml`
- Previous Phase: `.claude/commands/workflow/build.md`
