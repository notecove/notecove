---
status: active
date: 2026-02-06
tags: [testing, future, catalog, property-testing, chaos, formal-verification]
---

# Future Testing Strategies

This document catalogs testing strategies that could be valuable for NoteCove but are not yet implemented. Each strategy includes rationale, implementation considerations, and potential value.

## Property-Based Testing

### What It Is

Generative testing that creates random inputs to find edge cases. Instead of writing specific test cases, you define properties that should always hold.

### Libraries

- **fast-check** (JavaScript/TypeScript) - Most popular, excellent TypeScript support
- **SwiftCheck** (Swift) - Property-based testing for iOS

### Potential Use Cases

| Area             | Property Example                                                        |
| ---------------- | ----------------------------------------------------------------------- |
| CRDT operations  | Merge is commutative: `merge(A, B) === merge(B, A)`                     |
| CRDT operations  | Merge is associative: `merge(merge(A, B), C) === merge(A, merge(B, C))` |
| ID generation    | All generated IDs are valid base32, correct length                      |
| Title extraction | Never returns empty string for non-empty documents                      |
| Folder tree      | Parent-child relationships are consistent after any operation sequence  |

### Example Implementation

```typescript
import fc from 'fast-check';

describe('CRDT merge properties', () => {
  it('merge is commutative', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.string(), fc.string())), // operations
        fc.array(fc.tuple(fc.string(), fc.string())), // operations
        (opsA, opsB) => {
          const docA = createDoc(opsA);
          const docB = createDoc(opsB);

          const mergeAB = merge(docA, docB);
          const mergeBA = merge(docB, docA);

          return deepEqual(mergeAB.state, mergeBA.state);
        }
      )
    );
  });
});
```

### Value: **High** for CRDT operations

### Complexity: **Medium** - Requires defining good generators

---

## Chaos Testing

### What It Is

Deliberately introducing failures (process kills, delays, partial writes) to verify system resilience.

### Potential Approaches

1. **Process termination** - Kill Electron at random points during sync
2. **File system injection** - Corrupt/truncate files mid-operation
3. **Network simulation** - Extreme delays, packet loss (for future network features)

### Implementation Ideas

```typescript
class ChaosMonkey {
  constructor(private readonly probability: number = 0.1) {}

  // Randomly kill the process
  maybeKill(app: ElectronApplication): void {
    if (Math.random() < this.probability) {
      app.process().kill('SIGKILL');
    }
  }

  // Truncate a file mid-write
  async corruptFile(path: string): Promise<void> {
    const content = await readFile(path);
    const truncated = content.slice(0, Math.floor(content.length * Math.random()));
    await writeFile(path, truncated);
  }
}
```

### Value: **High** for sync robustness

### Complexity: **High** - Requires careful test infrastructure, recovery verification

---

## Visual Regression Testing

### What It Is

Screenshot comparison to detect unintended UI changes.

### Built-in Support

Playwright already supports this:

```typescript
test('editor renders correctly', async ({ page }) => {
  await page.goto('/editor');
  await expect(page).toHaveScreenshot('editor-default.png');
});

test('dark mode renders correctly', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page).toHaveScreenshot('editor-dark.png');
});
```

### Considerations

- Need baseline screenshots in version control
- Platform differences (macOS vs Linux CI) can cause false positives
- Font rendering differences between systems

### Value: **Medium** for UI stability

### Complexity: **Low** - Built into Playwright

---

## Formal Verification (TLA+/Alloy)

### What It Is

Mathematical specification of system behavior that can be model-checked for correctness.

### Potential Use Cases

| Protocol          | What to Verify                                    |
| ----------------- | ------------------------------------------------- |
| Sync coordination | Activity log polling never misses updates         |
| CRDT merge        | All merge orderings converge to same state        |
| Deletion          | Soft-delete → permanent delete transition is safe |
| Cross-SD move     | State machine handles all crash scenarios         |

### TLA+ Example (Conceptual)

```tla
--------------------------- MODULE ActivitySync ---------------------------
VARIABLES
    activityLogs,       \* Activity logs on disk
    lastSeenSequence,   \* Last sequence number seen by each instance
    pendingOperations   \* Operations waiting to be applied

TypeInvariant ==
    /\ activityLogs \in [Instances -> Seq(Operation)]
    /\ lastSeenSequence \in [Instances -> Nat]

\* Eventually, all instances see all operations
Consistency ==
    <>[](
        \A i, j \in Instances:
            AppliedOperations(i) = AppliedOperations(j)
    )
=============================================================================
```

### Value: **Very High** for protocol correctness

### Complexity: **Very High** - Requires learning TLA+, maintaining specs alongside code

---

## Stress Testing

### What It Is

Testing under high load or extreme conditions.

### Scenarios

| Scenario          | What to Measure                |
| ----------------- | ------------------------------ |
| Large documents   | 100K+ characters, 1000+ blocks |
| Many notes        | 10,000+ notes in one SD        |
| Rapid operations  | 100+ operations per second     |
| Deep folder trees | 20+ levels of nesting          |
| Many attachments  | 1000+ images in one note       |

### Implementation Pattern

```typescript
test('handles large document', async () => {
  const largeContent = generateContent({ blocks: 1000, charsPerBlock: 500 });

  const note = await createNote(window, sdId, folderId, 'Large Note');
  await typeContent(window, largeContent);

  // Verify no performance degradation
  const startTime = Date.now();
  await saveNote(window, note.id);
  const saveTime = Date.now() - startTime;

  expect(saveTime).toBeLessThan(5000); // Save within 5 seconds
});
```

### Value: **High** for production readiness

### Complexity: **Medium** - Need to define realistic limits and thresholds

---

## Contract Testing

### What It Is

Verifying that interfaces between components match their contracts.

### Application to NoteCove

IPC communication between Electron main and renderer:

```typescript
// Define contract
interface NoteAPI {
  'note:create': {
    request: { sdId: string; folderId: string; title?: string };
    response: { id: string; createdAt: number };
  };
  'note:delete': {
    request: { noteId: string };
    response: { success: boolean };
  };
}

// Test that implementation matches contract
test('note:create matches contract', async () => {
  const request = { sdId: 'test-sd', folderId: 'folder-1' };
  const response = await ipcRenderer.invoke('note:create', request);

  expect(response).toMatchObject({
    id: expect.any(String),
    createdAt: expect.any(Number),
  });
});
```

### Value: **Medium** for API stability

### Complexity: **Medium** - Requires contract definitions, may overlap with TypeScript types

---

## Implementation Priority

Based on value and complexity:

| Priority | Strategy               | Rationale                                |
| -------- | ---------------------- | ---------------------------------------- |
| 1        | Visual Regression      | Low complexity, already in Playwright    |
| 2        | Property-Based Testing | High value for CRDT correctness          |
| 3        | Stress Testing         | Medium complexity, high production value |
| 4        | Contract Testing       | Medium value, overlaps with TypeScript   |
| 5        | Chaos Testing          | High value but high complexity           |
| 6        | Formal Verification    | Very high value but very high barrier    |

## Next Steps

When implementing a future strategy:

1. Create a new file in `ADR/testing/` (e.g., `property-testing.md`)
2. Document implementation details, patterns, and examples
3. Move entry from this file to "Active Strategies" in README.md
4. Update CLAUDE.md if the strategy affects when/how Claude should use it
