# Fix Flaky Tests - Implementation Plan

**Overall Progress:** `0%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Fix 32 failing e2e tests by updating them to dynamically get SD IDs instead of hardcoding `'default'`.

**Root Cause**: The app creates test SDs with:

- ID: `'test-sd-' + Date.now()` (e.g., `test-sd-1735689123456`)
- Name: `'Test Storage'`

But tests use hardcoded `'default'` for:

- UI selectors: `[data-testid="folder-tree-node-all-notes:default"]`
- API calls: `window.electronAPI.note.list('default')`

## Tasks

### Step 1: Create Shared Test Helpers

🟥 **To Do**

Create `packages/desktop/e2e/utils/sd-helpers.ts` with reusable functions:

- [ ] 🟥 Create `getFirstSdId(page: Page)` - Gets the first/active SD ID dynamically
- [ ] 🟥 Create `getAllNotesTestId(sdId: string)` - Returns `folder-tree-node-all-notes:${sdId}`
- [ ] 🟥 Create `getSdTestId(sdId: string)` - Returns `folder-tree-node-sd:${sdId}`
- [ ] 🟥 Create `getRecentlyDeletedTestId(sdId: string)` - Returns `folder-tree-node-recently-deleted:${sdId}`
- [ ] 🟥 Add debug logging to `getFirstSdId` for troubleshooting
- [ ] 🟥 Update `e2e/utils/index.ts` to export new helpers
- [ ] 🟥 Update PLAN.md

### Step 2: Validate Approach - Fix ONE Test First

🟥 **To Do**

Fix a simple test file and run it to validate the helper approach before bulk changes:

- [ ] 🟥 Fix `note-list-display.spec.ts` (2 occurrences - simple, good for validation)
- [ ] 🟥 Run the test: `pnpm --filter @notecove/desktop test:e2e note-list-display`
- [ ] 🟥 Verify test passes (or fix any issues with helpers)
- [ ] 🟥 Update PLAN.md

### Step 3: Fix High-Impact Test Files (7-9 occurrences)

🟥 **To Do**

- [ ] 🟥 `inter-note-links.spec.ts` (9 occurrences)
- [ ] 🟥 `auto-cleanup.spec.ts` (9 occurrences)
- [ ] 🟥 `note-drag-drop.spec.ts` (8 occurrences)
- [ ] 🟥 `cross-sd-drag-drop.spec.ts` (8 occurrences)
- [ ] 🟥 `note-count-debug.spec.ts` (7 occurrences)
- [ ] 🟥 `folder-bugs.spec.ts` (7 occurrences)
- [ ] 🟥 Update PLAN.md

### Step 4: Fix Medium-Impact Test Files (3-5 occurrences)

🟥 **To Do**

- [ ] 🟥 `note-count-badges.spec.ts` (5 occurrences)
- [ ] 🟥 `html-tags-in-titles.spec.ts` (3 occurrences)
- [ ] 🟥 Update PLAN.md

### Step 5: Fix Low-Impact Test Files (1 occurrence)

🟥 **To Do**

- [ ] 🟥 `cross-machine-sync-creation.spec.ts` (1 occurrence)
- [ ] 🟥 `cross-machine-sync-move-conflict.spec.ts` (1 occurrence)
- [ ] 🟥 `cross-machine-sync-note-move.spec.ts` (1 occurrence)
- [ ] 🟥 Update PLAN.md

### Step 6: Run Fixed Tests

🟥 **To Do**

Run all the fixed tests to verify they pass:

- [ ] 🟥 Run fixed tests (batch or individually as needed)
- [ ] 🟥 Fix any issues discovered
- [ ] 🟥 Update PLAN.md

### Step 7: Full E2E Suite Verification

🟥 **To Do**

- [ ] 🟥 Run full e2e test suite
- [ ] 🟥 Investigate any remaining failures (these may be real bugs)
- [ ] 🟥 Update PLAN.md with final status

## Files to Modify

| File                                           | Occurrences | Status |
| ---------------------------------------------- | ----------- | ------ |
| `e2e/utils/sd-helpers.ts`                      | NEW         | 🟥     |
| `e2e/utils/index.ts`                           | UPDATE      | 🟥     |
| `e2e/note-list-display.spec.ts`                | 2           | 🟥     |
| `e2e/inter-note-links.spec.ts`                 | 9           | 🟥     |
| `e2e/auto-cleanup.spec.ts`                     | 9           | 🟥     |
| `e2e/note-drag-drop.spec.ts`                   | 8           | 🟥     |
| `e2e/cross-sd-drag-drop.spec.ts`               | 8           | 🟥     |
| `e2e/note-count-debug.spec.ts`                 | 7           | 🟥     |
| `e2e/folder-bugs.spec.ts`                      | 7           | 🟥     |
| `e2e/note-count-badges.spec.ts`                | 5           | 🟥     |
| `e2e/html-tags-in-titles.spec.ts`              | 3           | 🟥     |
| `e2e/cross-machine-sync-creation.spec.ts`      | 1           | 🟥     |
| `e2e/cross-machine-sync-move-conflict.spec.ts` | 1           | 🟥     |
| `e2e/cross-machine-sync-note-move.spec.ts`     | 1           | 🟥     |

**Total: 13 test files + 2 helper files, ~60 occurrences**

**Removed from list**: `sd-rename.spec.ts` - already uses flexible selector `[data-testid^="folder-tree-node-sd:"]`

## Helper Functions Design

```typescript
// packages/desktop/e2e/utils/sd-helpers.ts

import { Page } from '@playwright/test';

/**
 * Get the first/active SD ID from the running app.
 * This should be called after the app is fully loaded.
 */
export async function getFirstSdId(page: Page): Promise<string> {
  const sdId = await page.evaluate(async () => {
    const sds = await window.electronAPI.sd.list();
    if (sds.length === 0) {
      throw new Error('No SDs found');
    }
    return sds[0].id;
  });
  console.log(`[sd-helpers] Got first SD ID: ${sdId}`);
  return sdId;
}

/**
 * Get the data-testid for an "All Notes" folder tree node.
 */
export function getAllNotesTestId(sdId: string): string {
  return `folder-tree-node-all-notes:${sdId}`;
}

/**
 * Get the data-testid for an SD folder tree node.
 */
export function getSdTestId(sdId: string): string {
  return `folder-tree-node-sd:${sdId}`;
}

/**
 * Get the data-testid for a "Recently Deleted" folder tree node.
 */
export function getRecentlyDeletedTestId(sdId: string): string {
  return `folder-tree-node-recently-deleted:${sdId}`;
}
```

## Refactoring Pattern

**Before:**

```typescript
const allNotesNode = window.locator('[data-testid="folder-tree-node-all-notes:default"]');
const notes = await window.electronAPI.note.list('default');
```

**After:**

```typescript
import { getFirstSdId, getAllNotesTestId } from './utils/sd-helpers';

// In test setup or test body:
const sdId = await getFirstSdId(page);
const allNotesNode = window.locator(`[data-testid="${getAllNotesTestId(sdId)}"]`);
const notes = await window.electronAPI.note.list(sdId);
```

**For page.evaluate() calls:**

```typescript
// Before:
const notes = await page.evaluate(async () => {
  return await window.electronAPI.note.list('default');
});

// After:
const sdId = await getFirstSdId(page);
const notes = await page.evaluate(async (id) => {
  return await window.electronAPI.note.list(id);
}, sdId);
```

## Plan Critique Notes

**Improvements made after review:**

1. **Reordered for faster feedback**: Added Step 2 to validate approach with one simple test before bulk changes
2. **Removed sd-rename.spec.ts**: Already uses flexible selector, no fix needed
3. **Added debug logging**: `getFirstSdId` now logs the retrieved ID for troubleshooting
4. **Added index.ts update**: Need to export helpers from the utils index file
5. **Documented page.evaluate pattern**: Many tests use this pattern, need to show how to pass sdId as parameter

## Risks

1. **Timing issues**: Some tests may have timing issues masked by "element not found" - we might unmask new flakiness
2. **Cross-machine sync tests**: These are complex and may have additional issues beyond SD ID

## Deferred Items

None yet.
