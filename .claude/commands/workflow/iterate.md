---
name: iterate
description: Update any phase document when requirements or design change (Cross-Phase)
---

# Iterate Command

> Update any phase document when requirements or design changes (Cross-Phase)

## Usage

```bash
/iterate <file> "<change-description>"
```

## Examples

```bash
/iterate DEFINE_SEARCH_API.md "Add support for fuzzy matching, not just exact search"
/iterate DESIGN_SEARCH_API.md "Use cron instead of trigger"
/iterate DEFINE_AVISO_VENCIMENTO.md "resolver: o monitor cobre só as notas que nós emitimos"
```

---

## Overview

The `/iterate` command works with **document phases** of the AgentSpec workflow:

```text
Phase 0: /brainstorm → BRAINSTORM_{FEATURE}.md ← /iterate can update
Phase 1: /define     → DEFINE_{FEATURE}.md     ← /iterate can update
Phase 2: /design     → DESIGN_{FEATURE}.md     ← /iterate can update
Phase 3: /build      → (code)                  ← Update DESIGN, then /build
Phase 4: /ship       → (archive)               ← N/A
```

Use `/iterate` when you discover something that needs to change mid-stream, and
when `/build` refuses to start because of an open `[NEEDS CLARIFICATION]` marker.

**Important:** To change code during Phase 3, update the DESIGN document first. The cascade to code triggers a rebuild via `/build`. This ensures traceability.

---

## What This Command Does

1. **Detect Phase** - Identify which phase document is being updated
2. **Analyze Impact** - Determine downstream effects
3. **Update Document** - Apply changes with version tracking
4. **Resolve Markers** - Close `[NEEDS CLARIFICATION]` markers with real answers
5. **Cascade** - Propagate changes to downstream documents if needed

---

## Process

### Step 1: Load Target Document

```markdown
Read(<target-file>)

# Identify document type:
# - BRAINSTORM_*.md → Phase 0
# - DEFINE_*.md → Phase 1
# - DESIGN_*.md → Phase 2
```

### Step 2: Analyze Change

Determine the change type:

| Change Type | Example | Impact |
|-------------|---------|--------|
| **Additive** | "Also support PDF" | Low - adds to existing |
| **Modifying** | "Change from X to Y" | Medium - updates existing |
| **Removing** | "Remove feature Z" | Medium - simplifies |
| **Architectural** | "Use different pattern" | High - may require redesign |
| **Clarification** | Answer to an open marker | Low to High - depends on the answer |

### Step 3: Apply Changes

Update the document with:

1. **Change Applied** - The actual modification
2. **Version Bump** - Increment version in revision history
3. **Change Note** - What changed and why

**When the change answers a `[NEEDS CLARIFICATION]` marker:**

1. Replace the marker with the answer, at the exact spot where the marker was.
   The answer lives in the document, never only in the chat history.
2. Re-score the element in the Clarity Score if the document is a DEFINE (an
   element freed of its marker may now earn 3/3).
3. Check the same question is not marked elsewhere (grep the sibling documents:
   a marker carried from DEFINE into DESIGN must be closed in both).
4. Note the resolution in the revision history ("resolved: <question> → <answer>").

### Step 4: Assess Cascade Need

| Source | Cascades To |
|--------|-------------|
| DEFINE change | May need DESIGN update |
| DESIGN change | May need code update |
| Marker resolution | May unblock /build; check whether the answer invalidates the DESIGN |

Determine if downstream documents need updates based on cascade rules.

### Step 5: Execute Cascade (if needed)

If cascade needed, prompt user:

```markdown
"This DEFINE change affects the DESIGN. Options:
(a) Update DESIGN automatically to match
(b) Just update DEFINE, I'll handle DESIGN manually
(c) Show me what would change first"
```

### Step 6: Save Updates

```markdown
Write(<target-file>)
# If cascade:
Write(<downstream-document>)
```

---

## Output

| Artifact | Location |
|----------|----------|
| **Updated Document** | Same location as input |
| **Cascade Updates** | Downstream documents (if applicable) |

---

## Cascade Rules

### DEFINE Changes → DESIGN Impact

| DEFINE Change | DESIGN Impact |
|---------------|---------------|
| New requirement | May need new component |
| Changed success criteria | May need different approach |
| Scope expansion | Needs new sections |
| Scope reduction | Can simplify |
| New constraint | Must be accommodated |
| Marker resolved | Verify the DESIGN's premise still holds |

### DESIGN Changes → Code Impact

| DESIGN Change | Code Impact |
|---------------|-------------|
| New file in manifest | Create file |
| Removed file | Delete file |
| Changed pattern | Update affected files |
| New decision | May need refactor |
| Architecture change | Significant updates needed |

---

## Version Tracking

Each document maintains revision history:

```markdown
## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-01-25 | define-agent | Initial version |
| 1.1 | 2026-01-25 | iterate-agent | Added PDF support per user request |
| 1.2 | 2026-01-26 | iterate-agent | Resolved: scope covers only issued invoices |
```

---

## Tips

1. **Iterate Early** - Catch changes before coding starts
2. **Be Specific** - "Add X" is better than "make it better"
3. **Check Cascade** - Changes ripple downstream
4. **Close Markers in Every Copy** - grep DEFINE and DESIGN both
5. **Don't Fight It** - Requirements change, that's normal

---

## When to Use /iterate vs Starting Over

| Situation | Action |
|-----------|--------|
| < 30% change | `/iterate` |
| Add/modify features | `/iterate` |
| Change constraints | `/iterate` |
| Resolve a clarification | `/iterate` |
| > 50% different | New `/define` |
| Different problem entirely | New `/define` |
| Different target users | New `/define` |

---

## References

- Agent: `.claude/agents/workflow/iterate-agent.md`
- Contracts: `.claude/sdd/architecture/WORKFLOW_CONTRACTS.yaml`
