# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                                | Status   |
| ---------- | -------------------------------------------------------------------- | -------- |
| Unit Tests | `sql-filter-builder.test.ts` — FTS returns ftsRequired flag          | 🟥 To Do |
| Unit Tests | `query-builder.test.ts` — FTS FROM clause restructuring              | 🟥 To Do |
| Unit Tests | `FilterBuilder.test.tsx` — Tag section rendering and onChange        | 🟥 To Do |
| Unit Tests | `TagPanel.test.tsx` — Verify no regression after TagChips extraction | 🟥 To Do |
| E2E Tests  | `smart-folders.spec.ts` — Text search results, drag-drop persistence | 🟥 To Do |

## Manual Verification

Only include items that CANNOT be automated. For each, explain why automation isn't feasible:

| Check            | Why Manual?                                           | Status   |
| ---------------- | ----------------------------------------------------- | -------- |
| Drag shadow size | Visual appearance detail not easily asserted in tests | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
