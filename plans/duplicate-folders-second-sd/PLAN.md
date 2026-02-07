# Feature Implementation Plan: Fix Duplicate Folders When Adding Second SD

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

## Problem Summary

When adding a second SD, the demo folders (Work, Personal, etc.) are created with **hardcoded IDs** (`folder-1`, `folder-2`, etc.). This causes duplicate folder IDs across SDs, leading to duplicates appearing in the folder tree UI.

## Root Cause

In `/packages/desktop/src/main/crdt/crdt-manager.ts`, the `createDemoFolders()` method uses hardcoded folder IDs instead of generating unique IDs.

## Plan Critique (Phase 3)

### Ordering Review

- **OK**: TDD approach - write failing test first, then fix, then verify
- **OK**: Test creation before code change ensures we capture the bug behavior

### Feedback Loop

- **OK**: E2E test gives immediate visual feedback on folder tree state
- **OK**: Can run targeted test during development without full CI

### Debug Tools

- **OK**: E2E test itself serves as the debug tool
- **OK**: Console logging in test for visibility into folder IDs

### Missing Items Considered

- **Unit test for `createDemoFolders()`**: Not needed - function is private and e2e test covers the integration scenario comprehensively
- **Migration for existing data**: Out of scope - users with existing duplicate IDs have separate CRDTs per SD, so data isn't corrupted. The UI issue only manifests during the session when a second SD is added.

### Risk Assessment

- **Low risk**: Isolated change to `createDemoFolders()` only
- **No regression risk**: Demo folders are only created when folder tree is empty (new SD)
- **Existing data safe**: Each SD's folder CRDT is independent

### Design Compliance Audit

**ADR/storage/format-design.md** checked:

- **Violation found**: Hardcoded IDs like `folder-1` violate the ID format convention (should be 26-char Crockford base32)
- **Fix aligns with spec**: Using `generateBase32Id()` produces compliant IDs

## Tasks

- [x] 🟩 **Step 1: Write failing e2e test**
  - [x] 🟩 Create `packages/desktop/e2e/multi-sd-folder-isolation.spec.ts`
  - [x] 🟩 Test starts with fresh default SD (has demo folders)
  - [x] 🟩 Add a second new SD via API
  - [x] 🟩 Verify both SDs have folders with DISTINCT IDs (query via API)
  - [x] 🟩 Verify the folder tree UI shows correct folder count under each SD (no duplicates)
  - [x] 🟩 Run test to confirm it fails (confirmed: all 5 folder IDs overlap)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Fix the bug - generate unique folder IDs**
  - [x] 🟩 Modify `createDemoFolders()` in `crdt-manager.ts` to use `generateBase32Id()` instead of hardcoded IDs
  - [x] 🟩 Update parent references to use the dynamically generated IDs
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Verify e2e test passes**
  - [x] 🟩 Run the new e2e test
  - [x] 🟩 Confirm it passes (First SD folders have unique IDs, Second SD folders have different unique IDs, no overlapping IDs)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Run CI checks (on request)**
  - [x] 🟩 Run `pnpm format:check` - passed
  - [x] 🟩 Run `pnpm lint` - passed (5 pre-existing warnings, 0 errors)
  - [x] 🟩 Run `pnpm typecheck` - passed
  - [x] 🟩 Run `pnpm test` - 179 test suites, 3089 tests passed
  - [x] 🟩 Fixed lint errors (removed unnecessary type assertions and unused import)
  - [x] 🟩 Update PLAN.md with final status

## Deferred Items

None
