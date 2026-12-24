---
status: active
date: 2026-03-14
tags: [testing, playwright, e2e, electron, integration]
---

# E2E Tests (Playwright)

End-to-end tests using Playwright to test the full Electron application. These tests launch real Electron instances and interact with the UI.

## When to Use

- Testing complete user workflows
- Verifying UI behavior and rendering
- Testing IPC communication between main and renderer
- Validating file system operations
- Testing application startup and shutdown

## Configuration

- **Framework**: Playwright Test
- **Config**: `packages/desktop/playwright.config.ts`
- **Timeout**: 90 seconds per test
- **Workers**: 4 locally, 2 in CI
- **Retries**: 1 locally, 2 in CI

## Directory Structure

```
packages/desktop/e2e/
├── fixtures.ts              # Shared test fixtures (ALWAYS import from here)
├── cross-machine-sync-helpers.ts  # IPC helpers for sync tests
├── *.spec.ts                # Test files
└── utils/
    ├── e2e-wait-helpers.ts  # Condition-based wait helpers
    ├── sync-simulator.ts    # File sync simulation
    ├── sd-helpers.ts        # Storage directory helpers
    └── ui-verification-helpers.ts  # UI assertion helpers
```

## Shared Fixtures — MANDATORY

**All E2E spec files MUST import `test` and `expect` from `./fixtures`**, not from `@playwright/test`.

Location: `packages/desktop/e2e/fixtures.ts`

### Three-Tier Fixture System

The fixtures provide three tiers of test setup, from simplest to most complex:

#### Tier 1: Basic (single instance, default env)

For tests that just need an Electron app with default settings:

```typescript
import { test, expect } from './fixtures';

test('creates a new note', async ({ page }) => {
  await page.click('[data-testid="new-note-button"]');
  await expect(page.locator('.note-list-item')).toHaveCount(1);
});
```

Available fixtures: `electronApp`, `page`, `testUserDataDir`

#### Tier 2: Custom Environment (single instance, custom env vars)

For tests that need custom environment variables (e.g., `TEST_STORAGE_DIR`, `TEST_DB_PATH`).

Since env vars must be set at Electron launch time, tests needing **dynamic** env vars (temp dir paths) use `launchInstance` instead of the default `electronApp`:

```typescript
import { test, expect } from './fixtures';

test('auto-cleans old deleted notes', async ({ launchInstance, storageDir }) => {
  const { app, window } = await launchInstance({
    storageDir, // Sets TEST_STORAGE_DIR automatically
    env: { TEST_DB_PATH: '/tmp/test.db' }, // Additional env vars
  });
  // Use `window` (Page) and `app` (ElectronApplication)
  // Cleanup is automatic — no afterEach needed
});
```

For **static** env vars, use `test.use({ extraEnv })`:

```typescript
test.use({ extraEnv: { FEATURE_FLAG: 'true' } });

test('uses feature flag', async ({ page }) => {
  // electronApp was launched with FEATURE_FLAG=true
});
```

#### Tier 3: Multi-Instance (2+ Electron apps)

For sync tests that launch multiple instances. See [multi-instance.md](./multi-instance.md).

```typescript
import { test, expect } from './fixtures';
import { mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

test('syncs notes between instances', async ({ launchInstance }) => {
  const sd1 = mkdtempSync(join(tmpdir(), 'sd1-'));
  const sd2 = mkdtempSync(join(tmpdir(), 'sd2-'));

  const inst1 = await launchInstance({ name: 'inst1', storageDir: sd1 });
  const inst2 = await launchInstance({ name: 'inst2', storageDir: sd2 });
  // inst1.window, inst2.window, inst1.app, inst2.app
});
```

### Fixture Reference

| Fixture           | Type                          | Description                                           |
| ----------------- | ----------------------------- | ----------------------------------------------------- |
| `electronApp`     | `ElectronApplication`         | Launched Electron app (auto-closed after test)        |
| `page`            | `Page`                        | First window of `electronApp`                         |
| `testUserDataDir` | `string`                      | Temp user-data dir (auto-cleaned)                     |
| `storageDir`      | `string`                      | Temp storage dir (auto-cleaned, NOT wired to env)     |
| `extraEnv`        | `Record<string, string>`      | Extra env vars merged into `electronApp` launch       |
| `launchInstance`  | `(opts?) => ElectronInstance` | Factory to launch additional instances (auto-cleanup) |

### Type Re-exports

Import types from `./fixtures` instead of `@playwright/test` or `playwright`:

```typescript
import { test, expect, type Page, type ElectronApplication } from './fixtures';
// Also available: MAIN_PATH, electron, clearMacOSSavedState
```

## Wait Strategies — MANDATORY

**Never use bare `waitForTimeout` without justification.** See [e2e-wait-primitives.md](./e2e-wait-primitives.md) for the full decision tree.

### Use Condition-Based Waits

```typescript
import {
  waitForEditorReady,
  waitForContextMenu,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

// GOOD: Condition-based helper
await waitForEditorReady(page);

// GOOD: Retrying assertion (handles wait internally)
await expect(page.locator('.note-title')).toHaveText('My Note', { timeout: 10000 });

// GOOD: Named constant with clear semantics
await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

// BAD: Arbitrary sleep
await page.waitForTimeout(2000);
await expect(page.locator('.note-title')).toHaveText('My Note');
```

### Decision Tree (quick reference)

1. **Helper exists?** Use it (`waitForEditorReady`, `waitForContextMenu`, etc.)
2. **Observable condition?** Use retrying assertion (`expect(locator).toBeVisible({ timeout })`)
3. **Retrying assertion follows?** Remove the wait entirely
4. **No observable condition?** Keep `waitForTimeout` with named constant + comment

## Common Patterns

### Using IPC Helpers

Location: `packages/desktop/e2e/cross-machine-sync-helpers.ts`

```typescript
import { createNote, deleteNote, listNotes, getFirstSdId } from './cross-machine-sync-helpers';

const sdId = await getFirstSdId(page);
const note = await createNote(page, sdId, 'folderId', 'My Note Title');
const notes = await listNotes(page, sdId);
```

### Test ID Helpers

Location: `packages/desktop/e2e/utils/sd-helpers.ts`

```typescript
import { getSdTestId, getFolderTestId } from './utils/sd-helpers';

const sdTestId = getSdTestId(sdId);
await page.click(`[data-testid="${sdTestId}"]`);
```

## Running Tests

```bash
# Run all E2E tests
pnpm --filter @notecove/desktop test:e2e

# Run specific test file
pnpm --filter @notecove/desktop test:e2e folders.spec.ts

# Run with UI mode (interactive debugging)
pnpm --filter @notecove/desktop test:e2e --ui

# Run with headed browser (visible)
pnpm --filter @notecove/desktop test:e2e --headed

# Debug a specific test
pnpm --filter @notecove/desktop test:e2e --debug folders.spec.ts
```

## Headless: e2e must not steal OS focus (GH #56)

A test run must never pull window focus away from whatever the developer is doing.

- **Main process:** anything that shows or focuses a window (`win.show()`, `win.focus()`, `app.focus({ steal: true })`) is skipped when `isHeadlessTestRun()` (`src/main/headless.ts`) is true: `E2E_HEADLESS=1` or `NODE_ENV=test`. Never read those two variables directly for this; call the helper.
- **Enforcement:** `src/main/__tests__/no-unguarded-focus.test.ts` fails on a raw focus call without a guard within 3 lines. If a call is safe for another reason, mark it `// focus-ok: <reason>`.
- **Direct launches:** a spec that calls `electron.launch` itself must set `E2E_HEADLESS: '1'`; `e2e-launches-headless.test.ts` enforces it. Prefer the fixtures, which already do.
- **Raising:** `raiseWindow` still records the window id (`__notecoveLastRaisedWindowId`) but does not raise it, so assert on the recorded id rather than OS focus. Under Playwright the app is not frontmost, so focus state cannot be asserted anyway.
- **No `page.bringToFront()`:** it activates the window on macOS.
- **Regression probe:** `e2e/no-focus-steal.spec.ts` spies on `show`/`focus`/`app.focus` and drives the window-opening paths. Add a path there when you add a new way to open a window.
- **Unit tests:** Jest runs with `NODE_ENV=test`, so the helper is true under Jest. Tests that need real raises mock `../headless` (see `window-list.test.ts`).

## Best Practices

1. **Always use shared fixtures** — Import `test` and `expect` from `./fixtures`, never from `@playwright/test`
2. **Wait for conditions, not time** — Use helpers and retrying assertions. See [e2e-wait-primitives.md](./e2e-wait-primitives.md)
3. **Let fixtures handle cleanup** — Don't write `afterEach` for closing apps or removing temp dirs
4. **Use `launchInstance` for custom env** — When you need dynamic env vars like `TEST_STORAGE_DIR`
5. **Use IPC helpers for setup** — Prefer IPC calls over UI interactions for test data setup/teardown
6. **Use `data-testid` attributes** — For reliable, refactor-proof selectors
7. **Use named wait constants** — `DEBOUNCE_SAVE_PERIOD`, `KEYBOARD_SETTLE`, etc. instead of magic numbers

## Anti-Patterns

| Don't                                                            | Do Instead                                                     |
| ---------------------------------------------------------------- | -------------------------------------------------------------- |
| `import { test } from '@playwright/test'`                        | `import { test } from './fixtures'`                            |
| Manual `electron.launch()` + `afterEach` close                   | Use `electronApp` fixture or `launchInstance`                  |
| `await page.waitForTimeout(2000)` before assertion               | `await expect(locator).toBeVisible({ timeout: 5000 })`         |
| `const mainPath = resolve(__dirname, '..', 'dist-electron/...')` | Import `MAIN_PATH` from `./fixtures` (or use `launchInstance`) |
| Manual temp dir creation + cleanup in beforeEach/afterEach       | Use `testUserDataDir` or `storageDir` fixtures                 |
| `let electronApp; let window;` at module scope                   | Destructure `{ page, electronApp }` from test params           |

## Artifacts on Failure

Playwright captures:

- **Screenshots** - On failure
- **Videos** - On retry
- **Traces** - On first retry (use `npx playwright show-trace` to view)

## Limitations

- Slower than unit tests (full app launch)
- Single-machine only (see multi-instance.md for cross-machine tests)
- Cannot simulate cloud sync delays (see sloppy-sync.md)
- Cannot assert that `BrowserWindow.addTabbedWindow()` actually grouped two
  windows into one native macOS tab strip. Playwright's `_electron` API
  exposes no OS-level tab-group state, so tests for native tabbing (e.g.
  `tabs.spec.ts`) can only assert a weaker proxy — that both windows share
  the same `tabbingIdentifier` — which is necessary but not sufficient: a
  caller that silently swallows an `addTabbedWindow()` failure (as
  `tab-grouping.ts`'s `addTabbedWindowWhenShown` does, by design, since a
  failed native-tab-group call shouldn't crash window creation) would leave
  `tabbingIdentifier` matching even though the OS never actually grouped the
  windows. Only a human looking at the real tab strip can confirm grouping
  itself; e2e coverage here is a proxy, not a guarantee.

## See Also

- [e2e-wait-primitives.md](./e2e-wait-primitives.md) - Wait helper decision tree and named constants
- [multi-instance.md](./multi-instance.md) - Testing with two Electron instances
- [sloppy-sync.md](./sloppy-sync.md) - Simulating unreliable cloud sync
