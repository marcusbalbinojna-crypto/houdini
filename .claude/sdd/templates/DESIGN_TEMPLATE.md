# DESIGN: {Feature Name}

> Technical design for implementing {Feature Name}

## Metadata

| Attribute | Value |
|-----------|-------|
| **Feature** | {FEATURE_NAME} |
| **Date** | {YYYY-MM-DD} |
| **Author** | design-agent |
| **DEFINE** | [DEFINE_{FEATURE}.md](./DEFINE_{FEATURE}.md) |
| **Repo / Layer** | {axion-hub \| axion-flow \| axion-rh} / {from the DEFINE's Technical Context} |
| **Status** | Draft / Ready for Build |

> A `[NEEDS CLARIFICATION: question]` marker may appear anywhere in this document,
> at the exact spot where the answer belongs. `/build` refuses to start while one
> survives; `/iterate` closes them with real answers.

---

## Architecture Overview

```text
┌─────────────────────────────────────────────────────┐
│                   SYSTEM DIAGRAM                     │
├─────────────────────────────────────────────────────┤
│                                                      │
│  {ASCII diagram showing components and data flow}   │
│                                                      │
│  [Screen] → [Hook] → [Edge Function] → [Postgres]   │
│                 ↓            ↓                       │
│           [Realtime]   [External API]               │
│                                                      │
└─────────────────────────────────────────────────────┘
```

---

## Components

| Component | Purpose | Where |
|-----------|---------|-------|
| {Screen / page} | {What it does} | `src/pages/...` |
| {Hook / lib} | {What it does} | `src/hooks/...` |
| {Edge Function} | {What it does} | `supabase/functions/...` |
| {Table / view / trigger} | {What it does} | `supabase/migrations/...` (always axion-hub) |

---

## Key Decisions

### Decision 1: {Decision Name}

| Attribute | Value |
|-----------|-------|
| **Status** | Accepted |
| **Date** | {YYYY-MM-DD} |

**Context:** {Why this decision was needed}

**Choice:** {What we decided to do}

**Rationale:** {Why this is the right choice}

**Alternatives Rejected:**
1. {Option A} - Rejected because {reason}
2. {Option B} - Rejected because {reason}

**Consequences:**
- {Trade-off we accept}
- {Benefit we gain}

---

### Decision 2: {Decision Name}

{Repeat structure above}

---

## File Manifest

> Dependency order = deploy order: migration → back/edge → front. Every DDL file
> lives in `axion-hub/supabase/migrations/`, whichever repo owns the feature.

> Unidade = U# from the BRAINSTORM "Quebra em unidades"; Contrato = what the row delivers to or consumes from another unit, when any; Onda is guidance, not a rule: a unit opens when the units it depends on are done.

| # | File | Action | Purpose | Agent | Dependencies | Unidade | Onda | Contrato |
|---|------|--------|---------|-------|--------------|---------|------|----------|
| 1 | `supabase/migrations/{ts}_{name}.sql` | Create | {Purpose} | @schema-designer | None | U1 | 1 | {Contract or -} |
| 2 | `supabase/functions/{fn}/index.ts` | Create | {Purpose} | @supabase-specialist | 1 | U1 | 1 | {Contract or -} |
| 3 | `src/pages/{Page}.tsx` | Create | {Purpose} | @axion-screen-builder | 2 | U1 | 1 | {Contract or -} |
| 4 | `src/pages/{Page}.test.tsx` | Create | {Purpose} | @test-generator | 3 | U1 | 1 | {Contract or -} |

**Total Files:** {N}

---

## Agent Assignment Rationale

> Agents discovered from `.claude/agents/` at design time - Build invokes the matched
> specialists. A project agent (axion-screen-builder, domain specialists) may be
> absent in some repos; Build then falls back to direct execution.

| Agent | Files Assigned | Why This Agent |
|-------|----------------|----------------|
| @{agent-1} | 1, 3 | {Specialization match} |
| @{agent-2} | 2 | {Specialization match} |
| (general) | {if any} | {No specialist found - Build handles directly} |

---

## Code Patterns

### Pattern 1: {Pattern Name}

```typescript
// {Brief description of when to use this pattern; source: kb/{domain}/patterns/...}

{Copy-paste ready snippet, matching conventions found in the codebase}
```

### Pattern 2: {Pattern Name — SQL, when there is DDL}

```sql
-- {Migration skeleton. Remember: CHECK with a nullable column needs
--  `is not distinct from`; `create or replace view` drops security_invoker.}

{Copy-paste ready snippet}
```

---

## Data Flow

```text
1. {Step 1: e.g., "User opens the panel; hook queries the view"}
   │
   ▼
2. {Step 2: e.g., "Edge Function polls the external portal on cron"}
   │
   ▼
3. {Step 3: e.g., "Results upserted; unique partial index enforces idempotency"}
   │
   ▼
4. {Step 4: e.g., "Realtime pushes the update to the screen"}
```

---

## Integration Points

| External System | Integration Type | Authentication |
|-----------------|-----------------|----------------|
| {SEFAZ / INDEA / SERPRO / Infosimples / SIEG / ...} | {portal scraping / REST API} | {certificate A1 / token / login} |

---

## Schema Impact (if the DEFINE says the schema changes)

| Object | Change | RLS | Rollback |
|--------|--------|-----|----------|
| {table} | {new / altered column / index} | {policy added or touched} | {how to revert} |

- Views over `flow.*`: triggers on the real table, never on the view.
- Re-emit `alter view ... set (security_invoker = true)` after any `create or replace view`.
- Prove new constraints with a `do $$` block that rolls back.

---

## Testing Strategy

| Test Type | Scope | Files | Tools |
|-----------|-------|-------|-------|
| Typecheck | Whole repo | - | `npx tsc -p tsconfig.app.json --noEmit` (hub) / `npx tsc --noEmit` |
| Unit | Hooks, libs | `{test files}` | vitest or jest (check package.json) |
| Edge | Each function | - | `deno check supabase/functions/{fn}/index.ts` |
| E2E | Critical flow | `tests/e2e/...` | Puppeteer (real database; see kb/axion-stack) |

---

## Error Handling

| Error Type | Handling Strategy | Retry? |
|------------|-------------------|--------|
| {External portal down} | {How the user sees it: a failed run must never display as success} | Yes/No |
| {Error B} | {How to handle} | Yes/No |

---

## Security Considerations

- {RLS: who can see what; service role only where strictly needed}
- {Credentials: certificate/password storage, never in code}
- {Edge Function: verify_jwt on or off, and why}

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | {YYYY-MM-DD} | design-agent | Initial version |

---

## Next Step

**Ready for:** `/build .claude/sdd/features/DESIGN_{FEATURE_NAME}.md`
