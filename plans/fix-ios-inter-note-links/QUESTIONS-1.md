# Questions - Phase 1

## Issue Summary

I've identified the root cause. The iOS editor uses a custom `INTER_NOTE_LINK_PATTERN` regex that is **missing support for 26-character Base32 IDs**. This was introduced during the storage migration.

### Pattern Comparison:

**Desktop/Shared Pattern** (`packages/shared/src/utils/link-extractor.ts:43-44`):

```typescript
export const LINK_WITH_HEADING_PATTERN =
  /\[\[(?:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22}))?(?:#(h_[A-Za-z0-9_-]{8}))?\]\]/gi;
```

Supports: Full UUID (36 chars), **Base32 (26 chars)**, Compact UUID (22 chars)

**iOS Pattern** (`packages/shared/src/ios-editor.ts:37-38`):

```typescript
const INTER_NOTE_LINK_PATTERN =
  /\[\[(?:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9_-]{22}))?(?:#(h_[A-Za-z0-9_-]{8}))?\]\]/gi;
```

Supports: Full UUID (36 chars), Compact UUID (22 chars)
**Missing: Base32 (26 chars)** `[0-9a-z]{26}`

### Base32 ID Details:

From `packages/shared/src/utils/id-generation.ts`:

- Uses lowercase Crockford Base32 alphabet: `0123456789abcdefghjkmnpqrstvwxyz`
- Excludes: `i`, `l`, `o`, `u` to avoid confusion
- Format: 26 characters, e.g., `"0a1b2c3d4e5f6g7h8j9kmn0pqr"`
- 130 bits of entropy (more than UUID's 128 bits)
- Designed for case-insensitive filesystems (macOS APFS, Windows)

## Questions

### Q1: Pattern Consolidation

The iOS pattern is defined locally in `ios-editor.ts`, while desktop uses the shared `LINK_WITH_HEADING_PATTERN` from `link-extractor.ts`.

**Should I:**

1. Update the iOS pattern to import and use the shared `LINK_WITH_HEADING_PATTERN` directly (DRY principle)?
2. Or just update the local iOS pattern to add Base32 support but keep it separate?

**Recommendation:** Option 1 (use shared pattern) to prevent this issue from recurring and maintain consistency.

agree with 1

### Q2: ID Normalization Code

The iOS code at `ios-editor.ts:1039-1045` normalizes note IDs:

```typescript
// Normalize: lowercase full UUIDs (36 chars), keep compact IDs (22 chars) as-is
const normalizedNoteId = noteId ? (noteId.length === 36 ? noteId.toLowerCase() : noteId) : null;
```

This assumes only 36-char or 22-char IDs exist. With 26-char Base32 IDs, this logic is incomplete.

**Should I:**

1. Update this to explicitly handle all three formats (36, 26, 22)?
2. Or extract this to a shared utility function that handles normalization consistently across platforms?

**Recommendation:** Option 2 (shared utility) for consistency and to centralize ID handling logic.

agree with 2

### Q3: Test Coverage

The existing tests in `packages/shared/src/utils/__tests__/link-extractor.test.ts` don't have explicit test cases for 26-char Base32 IDs.

**Should I:**

1. Add test cases for Base32 ID patterns to the existing test file?
2. Also add iOS-specific tests to ensure the iOS editor handles them correctly?

**Recommendation:** Both - update shared tests and add iOS-specific tests if there's an iOS test suite.

Both

### Q4: Website Documentation

This is a bug fix rather than a new feature. The inter-note links feature already exists on both platforms.

**Should I:**

1. Update the website docs to explicitly mention that all three ID formats are supported?
2. Or skip website updates since this is just fixing existing functionality?

**Recommendation:** Skip website updates unless the feature docs explicitly mention ID formats (which seems unlikely for an internal detail).

agree

### Q5: Validation in Autocomplete

The iOS autocomplete code at `ios-editor.ts:584-585` has a UUID pattern check:

```typescript
const uuidPattern = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9_-]{22})$/i;
if (uuidPattern.test(beforeHash)) {
```

This is used to determine if the user is typing a note ID directly (for "paste ID" use case) vs typing a note title for search.

**Should I:**

1. Update this pattern to also recognize 26-char Base32 IDs?
2. Or leave it as-is since autocomplete works with titles anyway?

**Recommendation:** Update it for consistency - users might paste Base32 IDs into the editor.

update it

### Q6: Existing Notes Migration

Since this is a bug that's been present since the storage migration:

**Are there:**

1. Existing iOS users with notes that contain broken inter-note links (showing as `[[thenoteid]]`)?
2. If so, will the fix automatically resolve them, or is there a cache invalidation concern?

**My understanding:** The fix should automatically work - the next time the editor renders, it will use the updated pattern and properly match the 26-char IDs. No migration needed. Cache is invalidated on note switch.

**Confirm this is correct?**

that's my understanding

### Q7: Regex Performance

The Base32 pattern `[0-9a-z]{26}` is placed in the middle of the alternation in the shared pattern. Regex engines try alternatives left-to-right.

**Should I:**

1. Keep the order as-is in the shared pattern: Full UUID | Base32 | Compact UUID
2. Or optimize order based on expected frequency?

**Recommendation:** Keep as-is - the performance difference is negligible for this use case, and consistency with the shared pattern is more important.

agree
