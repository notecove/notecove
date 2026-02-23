# Phase 4 Questions - Desktop UI

## Relevant Design Documents

- `ADR/testing/README.md` - Testing strategies (e2e-playwright for UI, unit tests for TDD)
- `ADR/integration/ipc-protocol.md` - IPC conventions (all already followed in Phase 3)
- `plans/virtual-folders/plan-final.md` - Phase 4 section (4.1-4.7)

## Verification Strategy

This is primarily a UI feature with no CRDT/sync/storage changes.

**Applicable strategies:**

1. **Unit tests** (Jest + @testing-library/react) - TDD for all hooks and components
2. **E2E tests** (Playwright) - Full user workflows (create, edit, delete, view results)

**Not applicable:**

- multi-instance testing (no sync changes)
- sloppy-sync (no storage format changes)
- ios-testing (desktop only)

## Questions

### Q1: FilterBuilder complexity

The FilterBuilder has 7 sections (item types, combine mode, text search, dates, folder scope, tags, task filters). The plan calls for building them incrementally. Should I:

- **(a)** Build all 7 sections before the first commit checkpoint
- **(b)** Build a minimal FilterBuilder first (item types + text search + combine mode) that's functional for creating basic smart folders, commit, then add remaining sections in follow-up commits

I'm leaning toward (b) for faster feedback loop - you can interactively test smart folder creation sooner.

B

### Q2: Manual reorder in results (Phase 4.6)

The plan includes manual drag-reorder when sort is "manual" in smart folder results. This requires react-dnd integration in NotesListPanel for reordering (not just moving between folders). This is a significant addition. Should I:

- **(a)** Include manual reorder in Phase 4
- **(b)** Defer manual reorder to Phase 5 (which already covers manual drag-reorder for folder views)

Phase 5 is specifically about sort/filter controls and manual drag-reorder. Combining all reorder work there would be more cohesive.

a

### Q3: E2E tests (Phase 4.7)

E2E tests require the full app running in Electron. Do you have E2E tests already working in this project? I want to confirm the Playwright + Electron setup exists before planning E2E test implementation.

yes
