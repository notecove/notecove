---
status: active
date: 2026-02-06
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
├── fixtures.ts              # Custom test fixtures
├── app.spec.ts              # Basic app tests
├── folders.spec.ts          # Folder operations
├── notes.spec.ts            # Note operations
├── content-sync.spec.ts     # Content sync tests
├── task-sync.spec.ts        # Task sync tests
└── utils/
    ├── sync-simulator.ts    # File sync simulation
    └── sd-helpers.ts        # Storage directory helpers
```

## Key Test Fixtures

### Custom Fixtures (`fixtures.ts`)

Location: `packages/desktop/e2e/fixtures.ts`

Provides:

- `electronApp` - Launched Electron application
- `page` - Main window page object
- `testUserDataDir` - Isolated user data directory

```typescript
import { test, expect } from './fixtures';

test('creates a new note', async ({ electronApp, page }) => {
  // Click new note button
  await page.click('[data-testid="new-note-button"]');

  // Verify note appears in list
  await expect(page.locator('.note-list-item')).toHaveCount(1);
});
```

### Clean Launch Helper

```typescript
import { launchElectronClean } from './fixtures';

const app = await launchElectronClean({
  userDataDir: '/tmp/test-user-data',
  env: {
    TEST_STORAGE_DIR: '/tmp/test-sd',
    NODE_ENV: 'test',
  },
});
```

## Common Patterns

### Waiting for Editor Ready

```typescript
// Wait for ProseMirror editor to be ready
await page.waitForSelector('.ProseMirror', { timeout: 30000 });
```

### Using IPC Helpers

Location: `packages/desktop/e2e/cross-machine-sync-helpers.ts`

```typescript
import { createNote, deleteNote, listNotes, getFirstSdId } from './cross-machine-sync-helpers';

// Get the first storage directory ID
const sdId = await getFirstSdId(page);

// Create a note via IPC
const note = await createNote(page, sdId, 'folderId', 'My Note Title');

// List all notes
const notes = await listNotes(page, sdId);
```

### Test ID Helpers

Location: `packages/desktop/e2e/utils/sd-helpers.ts`

```typescript
import { getSdTestId, getFolderTestId, getAllNotesTestId } from './utils/sd-helpers';

// Get dynamic test IDs for folder tree elements
const sdTestId = getSdTestId(sdId); // e.g., 'sd-5Xwulp...'
const folderTestId = getFolderTestId(folderId);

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

## Best Practices

1. **Use test isolation** - Each test gets fresh user data and storage directories
2. **Wait for conditions, not time** - Use condition-based wait helpers instead of `waitForTimeout`. See [e2e-wait-primitives.md](./e2e-wait-primitives.md) for the decision tree and available helpers
3. **Clean up resources** - Always close Electron instances in afterEach
4. **Use IPC helpers** - Prefer IPC calls over UI interactions for setup/teardown
5. **Descriptive test IDs** - Add `data-testid` attributes for reliable selectors

## Artifacts on Failure

Playwright captures:

- **Screenshots** - On failure
- **Videos** - On retry
- **Traces** - On first retry (use `npx playwright show-trace` to view)

## Limitations

- Slower than unit tests (full app launch)
- Single-machine only (see multi-instance.md for cross-machine tests)
- Cannot simulate cloud sync delays (see sloppy-sync.md)

## See Also

- [multi-instance.md](./multi-instance.md) - Testing with two Electron instances
- [sloppy-sync.md](./sloppy-sync.md) - Simulating unreliable cloud sync
