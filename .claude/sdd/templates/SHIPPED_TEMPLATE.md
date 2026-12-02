# SHIPPED: {Feature Name}

> Feature shipped on {YYYY-MM-DD}

## Metadata

| Attribute | Value |
|-----------|-------|
| **Feature** | {FEATURE_NAME} |
| **Ship Date** | {YYYY-MM-DD} |
| **Author** | ship-agent |

---

## Summary

{One paragraph describing what was built and the business value delivered.}

---

## Timeline

| Milestone | Date | Duration |
|-----------|------|----------|
| Define Started | {YYYY-MM-DD} | - |
| Define Complete | {YYYY-MM-DD} | {X days} |
| Design Complete | {YYYY-MM-DD} | {X days} |
| Build Complete | {YYYY-MM-DD} | {X days} |
| **Shipped** | {YYYY-MM-DD} | **Total: {X days}** |

---

## Metrics

| Metric | Value |
|--------|-------|
| **Total Files Created** | {N} |
| **Lines of Code** | {N} |
| **Tests Written** | {N} |
| **Test Coverage** | {X}% |
| **Build Iterations** | {N} |
| **Design Decisions** | {N} |

---

## What Was Built

### Components

| Component | Description |
|-----------|-------------|
| {Component 1} | {What it does} |
| {Component 2} | {What it does} |

### Files

| File | Purpose |
|------|---------|
| `{path/to/file1}` | {Purpose} |
| `{path/to/file2}` | {Purpose} |

---

## Success Criteria Verification

| Criterion | Target | Actual | Status |
|-----------|--------|--------|--------|
| {From DEFINE} | {Target} | {Actual} | ✅ / ❌ |
| {From DEFINE} | {Target} | {Actual} | ✅ / ❌ |
| {From DEFINE} | {Target} | {Actual} | ✅ / ❌ |

---

## Status of Delivery

| Item | State | Note |
|------|-------|------|
| Merge | {done / pending} | {PR or branch} |
| Migration | {applied / written only / none} | {file} |
| Back or Edge Function | {deployed / pending} | {which, which version} |
| Front | {deployed / pending} | {which app} |
| Flag or cron | {on / off / none} | {which} |

Fill this in even when everything is done: it is the only place a reader can tell
whether the feature is actually live.

## What Only Showed Up At The End

> The BUILD_REPORT already carries the lessons from building. Do not repeat them.
> Write here only what became visible once the feature was finished.

### Decisions in hindsight

- {Did the DESIGN decisions hold up once built? Which would you make differently?}

### Follow-ups

- {What was deliberately left for later, and what would trigger doing it}

### Promoted

- {Reusable trap moved to kb/project-stack/, or fact written to project memory. Say where.}

---

## Archived Artifacts

| Artifact | Location |
|----------|----------|
| BRAINSTORM | `./BRAINSTORM_{FEATURE}.md` (if Phase 0 was used) |
| DEFINE | `./DEFINE_{FEATURE}.md` |
| DESIGN | `./DESIGN_{FEATURE}.md` |
| BUILD_REPORT | `./BUILD_REPORT_{FEATURE}.md` |
| SHIPPED | `./SHIPPED_{DATE}.md` (this file) |

---

## Acknowledgments

{Optional: Note any particular challenges overcome or valuable contributions.}

---

*Feature archived on {YYYY-MM-DD} by ship-agent*
