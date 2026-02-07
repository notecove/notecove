# Questions - Fix Broken E2E Tests

## Summary of the Problem

Commit `ab7f5769` removed default folder creation for new SDs. This means "Work", "Personal", "Projects", "Ideas", and "Recipes" folders are no longer created automatically.

17 E2E tests are failing because they depend on these folders existing:

1. `critical-bugs.spec.ts` - Note title preservation test timing issues
2. `cross-machine-sync-deletion-sloppy.spec.ts` - Expects Work folder to exist
3. `folder-bugs.spec.ts` (multiple tests) - Expects Work, Personal, Projects, Ideas, Recipes folders
4. `multi-sd-cross-instance.spec.ts` - Bug 9 tries to click Work folder
5. `multi-sd-folder-isolation.spec.ts` - Expects folders to exist to test unique IDs
6. `note-count-debug.spec.ts` - Expects Personal folder to exist
7. `recently-deleted-bugs.spec.ts` - Bug 4 clicks Work folder
8. `welcome-note-deletion-bug.spec.ts` - Clicks Personal and Work folders

## Relevant Design Documents

- `ADR/testing/` - Testing strategies (for how to properly update tests)
- Commit `ab7f5769` - The change that removed default folder creation

## No Questions

The scope is clear:

1. Tests expecting default folders need to be updated to create their own folders before testing
2. Some tests may need different logic (e.g., `multi-sd-folder-isolation.spec.ts` was testing unique IDs for demo folders which no longer exist)
3. The `critical-bugs.spec.ts` failure may be a timing issue unrelated to folders - needs investigation

## Verification Strategy

- **Unit Tests**: Not applicable - these are E2E test fixes
- **E2E Tests**: The tests themselves are being fixed; we verify by running them

## Proposed Fix Approach

For each failing test:

1. If the test depends on folders existing:
   - Add folder creation at the start of the test using `window.evaluate(() => window.electronAPI.folder.create(...))`
   - Use existing helper functions where available (`createFolder` from `cross-machine-sync-helpers.ts`)

2. If the test is fundamentally obsolete (like `multi-sd-folder-isolation.spec.ts` which tested unique IDs for demo folders that no longer exist):
   - Rewrite to test the actual current behavior OR
   - Skip/remove if no longer relevant

3. For `critical-bugs.spec.ts` - investigate the actual failure cause (timing issue)

## Helper Function

A shared helper function should be created for test setup that creates standard folders if needed:

```typescript
async function createTestFolders(page: Page, sdId: string): Promise<void> {
  // Create Work, Personal folders for tests that need them
}
```
