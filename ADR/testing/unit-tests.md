---
status: active
date: 2026-02-06
tags: [testing, jest, unit-tests, tdd, mocks]
---

# Unit Tests (Jest)

Unit tests are the foundation of NoteCove's TDD approach. Every code change should include corresponding unit tests.

## When to Use

- **Always** - Unit tests are required for all code changes
- First step in TDD: write failing test, then implement
- Testing isolated business logic, utilities, and transformations
- Testing IPC handlers with mocked dependencies

## Configuration

- **Framework**: Jest with TypeScript
- **Config**: `packages/desktop/jest.config.js`
- **Environment**: jsdom for renderer tests
- **Coverage threshold**: 26% statements (gradually increasing)

## Directory Structure

```
packages/desktop/src/
├── main/
│   ├── ipc/
│   │   └── __tests__/
│   │       └── handlers/
│   │           ├── test-utils.ts      # Mock factories
│   │           ├── note-handlers.test.ts
│   │           └── task-handlers.test.ts
│   ├── database/
│   │   └── __tests__/
│   └── crdt/
│       └── __tests__/
└── renderer/
    └── src/
        └── components/
            └── __tests__/
```

## Key Test Utilities

### Mock Factories (`test-utils.ts`)

Location: `packages/desktop/src/main/ipc/__tests__/handlers/test-utils.ts`

Provides comprehensive mocks for all major systems:

```typescript
import {
  createMockCRDTManager,
  createMockDatabase,
  createMockConfigManager,
  createMockDiagnosticsManager,
  createMockBackupManager,
  nextUuid,
  nextCompactId,
} from './test-utils';

// Create mocks with predictable state
const crdtManager = createMockCRDTManager();
const database = createMockDatabase();

// Deterministic IDs for reproducible tests
const noteId = nextUuid(); // e.g., 'test-uuid-00001'
const compactId = nextCompactId(); // e.g., 'cid00001'
```

### Test Patterns

**Basic unit test:**

```typescript
describe('noteTitle', () => {
  it('extracts title from first heading', () => {
    const content = '# My Note\n\nSome content';
    expect(extractTitle(content)).toBe('My Note');
  });
});
```

**IPC handler test with mocks:**

```typescript
describe('note:create', () => {
  let mocks: ReturnType<typeof createMockCRDTManager>;

  beforeEach(() => {
    mocks = createMockCRDTManager();
  });

  it('creates note with generated ID', async () => {
    const result = await handleNoteCreate(mocks, { sdId: 'test-sd', folderId: 'folder-1' });

    expect(result.id).toMatch(/^[a-zA-Z0-9]+$/);
    expect(mocks.createNote).toHaveBeenCalledWith(
      expect.objectContaining({
        sdId: 'test-sd',
        folderId: 'folder-1',
      })
    );
  });
});
```

## Running Tests

```bash
# Run all unit tests
pnpm --filter @notecove/desktop test

# Run specific test file
pnpm --filter @notecove/desktop test note-handlers.test.ts

# Run with coverage
pnpm --filter @notecove/desktop test --coverage

# Watch mode during development
pnpm --filter @notecove/desktop test --watch
```

## Best Practices

1. **Mock at boundaries** - Mock external dependencies (database, file system, CRDT), not internal functions
2. **Deterministic IDs** - Use `nextUuid()` and `nextCompactId()` for reproducible tests
3. **Arrange-Act-Assert** - Structure tests clearly
4. **One assertion per concept** - Test one behavior per test case
5. **Descriptive names** - Test names should describe expected behavior

## Limitations

- Cannot test actual file I/O or Electron IPC
- Does not verify cross-process communication
- Cannot catch race conditions in concurrent code

Use E2E tests (Playwright) for integration testing.
