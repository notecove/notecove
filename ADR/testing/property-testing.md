---
status: active
date: 2026-03-02
tags: [testing, property-based, fast-check, crdt, sync]
---

# Property-Based Testing

Property-based testing uses randomly generated inputs to verify that invariants hold across a wide range of cases. Instead of writing specific test cases, you define properties that must always be true.

## Library

**[fast-check](https://github.com/dubzzz/fast-check)** — TypeScript property-based testing library with excellent generator support.

Installed in `packages/shared` as a dev dependency.

## When to Use

- Testing mathematical properties (commutativity, associativity, idempotency)
- Round-trip encoding/decoding (serialize then deserialize should be identity)
- Data structure invariants (monotonicity, preservation of entries after compaction)
- Any property that should hold for ALL valid inputs, not just specific examples

## Test Files

All property-based tests live in `packages/shared/src/storage/__tests__/property-based/`:

| File                             | What It Tests                                                            |
| -------------------------------- | ------------------------------------------------------------------------ |
| `generators.ts`                  | fast-check arbitraries for Yjs operations                                |
| `test-helpers.ts`                | Doc comparison, mock FS, permutation utility                             |
| `generators.test.ts`             | Smoke tests for generators and helpers                                   |
| `crdt-merge.property.test.ts`    | CRDT merge: commutativity, associativity, idempotency, order permutation |
| `vector-clock.property.test.ts`  | Vector clock monotonicity after applyLogRecords                          |
| `activity-log.property.test.ts`  | Activity log compaction preserves last entries                           |
| `binary-format.property.test.ts` | Varint, log record, snapshot round-trips                                 |

## Configuration

- Default: 100 runs per property
- Override via environment variable: `FAST_CHECK_NUM_RUNS=1000 pnpm test`
- Tests run as part of the normal Jest suite

## Patterns

### Defining a property test

```typescript
import fc from 'fast-check';
import { getNumRuns } from './test-helpers.js';

const numRuns = getNumRuns();

it('my property holds', () => {
  fc.assert(
    fc.property(
      fc.string(), // arbitrary for input
      (input) => {
        // Return true if property holds, false if violated
        return decode(encode(input)) === input;
      }
    ),
    { numRuns }
  );
});
```

### Async property tests

```typescript
it('async property', () => {
  return fc.assert(
    fc.asyncProperty(fc.nat(), async (n) => {
      const result = await asyncOperation(n);
      return result >= 0;
    }),
    { numRuns }
  );
});
```

### Creating custom generators (arbitraries)

See `generators.ts` for examples. Key patterns:

- `fc.constantFrom(...)` — pick from a small set (good for keys, enum values)
- `fc.record({...})` — generate structured objects
- `fc.oneof({ weight, arbitrary }, ...)` — weighted choice between generators
- `fc.array(arb, { minLength, maxLength })` — bounded arrays

### Comparing Yjs documents

**Never compare `Y.encodeStateAsUpdate()` bytes directly.** The encoding order depends on internal Yjs clientID, which is random per Y.Doc instance. Always compare observable state:

```typescript
import { docsAreEqual } from './test-helpers.js';

// Correct: compare observable state
const equal = docsAreEqual(docA, docB);

// Also correct: compare specific values
expect(docA.getMap('metadata').toJSON()).toEqual(docB.getMap('metadata').toJSON());
expect(docA.getText('content').toString()).toBe(docB.getText('content').toString());
```

When comparing map `.toJSON()` output with `JSON.stringify`, sort keys first — the key order in the JSON output depends on Yjs update application order. The helper `docsAreEqual()` handles this automatically.

## Adding New Property Tests

1. Define the property you want to verify (e.g., "compaction never loses the last entry")
2. Create a generator for the inputs (or use existing ones from `generators.ts`)
3. Write the test in the appropriate `.property.test.ts` file (or create a new one)
4. Use `getNumRuns()` for the run count so it's configurable
5. Run with `npx jest --testPathPattern="property-based/your-test"` to iterate quickly

## Limitations

- Property tests with many generated cases can be slow — keep generators bounded
- Not a substitute for specific regression tests (when you find a bug, write a targeted test)
- Current generators cover Y.Map and Y.Text operations; Y.XmlFragment is not yet covered
