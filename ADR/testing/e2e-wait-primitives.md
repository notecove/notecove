---
status: active
date: 2026-03-12
tags: [testing, playwright, e2e, wait-helpers, best-practices]
---

# E2E Wait Primitives

Guidelines for waiting in E2E tests. Prefer condition-based waits over arbitrary `waitForTimeout` delays.

## Helpers

Location: `packages/desktop/e2e/utils/e2e-wait-helpers.ts`

| Helper                                    | Replaces                                                     | What It Waits For                              |
| ----------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------- |
| `waitForEditorReady(page)`                | `waitForSelector('.ProseMirror') + waitForTimeout(500-1000)` | `.ProseMirror[contenteditable="true"]` visible |
| `waitForAppReady(page)`                   | `waitForLoadState + waitForTimeout(2000-5000)`               | DOM loaded + editor ready                      |
| `waitForNoteCreated(page, title?)`        | `waitForTimeout(1000-1500)` after create click               | Note appears in list                           |
| `waitForContextMenu(page)`                | `waitForTimeout(300-500)` after right-click                  | `[role="menu"]` visible                        |
| `waitForFolderTreeUpdate(page, folderId)` | `waitForTimeout(300-2000)` after folder ops                  | Folder node visible                            |
| `waitForDialog(page)`                     | `waitForTimeout(500)` after dialog trigger                   | `[role="dialog"]` visible                      |
| `waitForDialogClosed(page)`               | `waitForTimeout(500-1000)` after dialog close                | Dialog gone                                    |

Additional helpers in `utils/ui-verification-helpers.ts`:

- `waitForFolderInSidebar`, `waitForNoteInList`, `waitForTaskInList`, `waitForTaskInKanbanColumn`, etc.

Sync helpers in `cross-machine-sync-helpers.ts`:

- `waitForFileSyncBarrier(simulator)` — deterministic file sync flush
- `waitForSyncBarrier(simulator, windows)` — full sync barrier

## Decision Tree

When replacing a `waitForTimeout`, use this order of preference:

1. **Use a helper** if one matches (see table above)
2. **Use a retrying assertion** — `await expect(locator).toBeVisible({ timeout: 10000 })` or `await expect(() => { ... }).toPass({ timeout: 30000 })`
3. **Remove entirely** if a retrying assertion immediately follows (it already handles the wait)
4. **Keep `waitForTimeout`** only if no observable condition exists (see below)

## Acceptable Uses of `waitForTimeout`

Every remaining `waitForTimeout` **must** have an explanatory comment. Acceptable categories:

| Category                     | Example                                                               | Why No Condition Exists                                         |
| ---------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------- |
| **Debounce period**          | `waitForTimeout(2500) // Wait for debounce auto-save period`          | We're testing that the debounce fires after a specific duration |
| **Yjs undo capture**         | `waitForTimeout(600) // Yjs undo capture timeout`                     | Yjs groups edits within a time window; no observable signal     |
| **OS resource release**      | `setTimeout(resolve, 500) // Allow OS to release file handles`        | No cross-platform API to check file handle release              |
| **Screenshot stabilization** | `waitForTimeout(1500) // Visual stabilization for screenshot capture` | Visual consistency requires animations/renders to settle        |
| **Polling interval**         | `waitForTimeout(500)` inside a `while` loop                           | Sleep between poll attempts, not a wait-for-condition           |
| **Keystroke timing**         | `waitForTimeout(100-200) // Brief settle for keyboard action`         | Browser key event processing has no completion signal           |

## Anti-Patterns

```typescript
// BAD: Arbitrary delay before assertion
await page.waitForTimeout(2000);
await expect(locator).toHaveText('expected');

// GOOD: Retrying assertion (handles the wait internally)
await expect(locator).toHaveText('expected', { timeout: 10000 });

// BAD: Fixed delay after selector
await page.waitForSelector('.ProseMirror', { timeout: 30000 });
await page.waitForTimeout(1000);

// GOOD: Condition-based helper
await waitForEditorReady(page);

// BAD: Unexplained waitForTimeout
await page.waitForTimeout(500);

// GOOD: Justified with comment
await page.waitForTimeout(2500); // Wait for debounce auto-save period
```

## See Also

- [e2e-playwright.md](./e2e-playwright.md) — General E2E testing patterns
- [multi-instance.md](./multi-instance.md) — Multi-instance sync testing
- [sloppy-sync.md](./sloppy-sync.md) — FileSyncSimulator and sync barriers
