---
name: slice
description: Light tier for one slice of an epic. Single document holding compact requirements, design and build log.
---

# Slice Command

> One document for one increment of an epic that already has a BRAINSTORM

## Usage

```bash
/slice <EPIC> "<what this slice does>"
/slice AXION_AGENT_EP_A36 "registry e router de tools"
/slice CHAT_INTERNO_EP7 "notificacao desktop"
```

---

## Why this exists

The full pipeline (`/define`, `/design`, `/build`, three documents plus a report)
pays for itself on a new feature. On a slice of an epic it does not: the epic's
BRAINSTORM already answered the discovery questions, and the slice only touches a
handful of files. Charging the full ceremony produced trios of 26 to 51 line
documents, headers with nothing under them. This tier replaces those three
documents with one honest one.

## When to use it

Use `/slice` when **all** of these hold:

| Condition | Why |
|-----------|-----|
| The parent epic already has a BRAINSTORM or DEFINE | Discovery is done; do not redo it |
| The manifest is roughly 5 files or fewer | Below that, a separate DESIGN is a cover sheet |
| No new architectural decision | A real decision deserves a DESIGN with its ADR |
| No new external integration | A new portal, API or provider is a feature, not a slice |

If any fails, use the full `/define` to `/design` to `/build` path. When in doubt,
use the full path: the cost of over-documenting one slice is small, the cost of a
misdesigned integration is not.

There is also a tier BELOW this one: level 0, no SDD at all. A bugfix, a copy
change, a config tweak with no behavior decision needs no document, not even a
slice. See the triage table at the top of `/define`. A slice exists to record an
increment worth remembering; do not write one as ceremony.

## What it produces

A single file, `.claude/sdd/features/SLICE_{EPIC}_{N}.md`, holding:

1. **Parent** with a link to the epic's BRAINSTORM or DEFINE
2. **Goal** in one or two sentences, plus the acceptance test that proves it
3. **Manifest** of files with the agent for each
4. **Decisions**, only if any were made; "none" is a valid and common answer
5. **Build log** filled in as the work happens: what was built, what deviated
6. **Verification** with the real command output
7. **Status of delivery**: merged, migration, deploy, flag

No BUILD_REPORT: the log lives in the same file. No separate SHIPPED: when the epic
ships, its slices are archived with it.

## Process

### Step 1: Load the parent

```markdown
Read(.claude/sdd/features/BRAINSTORM_{EPIC}.md)   # or DEFINE_{EPIC}.md
Read(.claude/kb/axion-stack/quick-reference.md)   # verification commands
```

Inherit from the parent: users, constraints, out of scope, repo and layer. Do not
ask again what the parent already answers.

### Step 2: Write the front half

Goal, acceptance test, manifest, decisions. Show it to the user and confirm before
building. This is the only checkpoint; keep it short.

### Step 3: Build, filling the log as you go

Follow the manifest in dependency order. Delegate to the agent named on each line.
After each file, verify. Record deviations from the manifest as they happen, in the
same document.

### Step 4: Verify and close

Run the repo's real gates (see `kb/axion-stack/quick-reference.md`; in axion-hub the
typecheck is `npx tsc -p tsconfig.app.json --noEmit`). Paste the actual output, not
a claim. Fill in the delivery status, including what is still to be deployed.

## Quality Gate

```text
[ ] Parent linked
[ ] At least one acceptance test, written so it can fail
[ ] Manifest complete, with an agent per file
[ ] Build log filled (deviations stated, or "none")
[ ] Typecheck output pasted
[ ] Delivery status recorded
```

## Escalation

If, while building, the slice turns out to need an architectural decision, a new
integration, or many more files than planned: stop, say so, and promote it to the
full path with `/define`. A slice that grew is not a slice.

---

## References

- Template: `.claude/sdd/templates/SLICE_TEMPLATE.md`
- Full path: `.claude/commands/workflow/define.md`
- Stack facts: `.claude/kb/axion-stack/quick-reference.md`
