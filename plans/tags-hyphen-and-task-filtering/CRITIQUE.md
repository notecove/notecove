# Plan Critique

## TDD Compliance

✅ All steps follow RED → GREEN pattern (tests before implementation). No issues.

## Ordering Issues

### Issue 1: Refactoring note repository SQL is high-risk without a safety net

Step 4 simultaneously changes the IPC signature, modifies 3+ database methods, updates the preload bridge, changes frontend code, AND removes the existing frontend filtering. If the database filtering has a bug (e.g., wrong SQL), tag filtering breaks completely with no fallback.

**Recommendation:** In step 4, keep the frontend filtering as a temporary fallback until database filtering is proven correct. Remove it only after verifying database results match. However, since we have comprehensive tests (step 3), this risk is mitigated. Keep current ordering but note this in implementation.

### Issue 2: DRY opportunity — note and task SQL share filtering pattern

Steps 3-4 (notes) and 5-6 (tasks) both need the same `note_tags` JOIN SQL pattern. The SQL for AND-logic include filtering (`HAVING COUNT(DISTINCT tag_id) = N`) should be factored into a shared helper to avoid duplication.

**Recommendation:** Add a sub-item in Step 4 to create a reusable SQL snippet builder for tag filtering. Step 6 reuses it.

## Missing Items

### Missing 1: SQL performance — skip JOIN when no filters

When `tagFilters` is empty (the common case), the database methods should NOT include the `note_tags` JOIN at all. Including it unnecessarily would degrade performance for every note/task listing call.

**Recommendation:** Add to steps 4, 6, 8: "Only add tag filter JOIN when filter arrays are non-empty."

### Missing 2: `electronAPI` TypeScript types in renderer

The plan mentions "update preload bridge" but the renderer also has TypeScript type definitions for the electron API. These must stay in sync.

**Recommendation:** Each "update preload bridge" sub-item should also include updating the renderer-side type definitions.

### Missing 3: Existing test at line 43 needs attention

`tag-extractor.test.ts` line 42-44:

```typescript
it('should not match standalone # without alphanumeric characters', () => {
  const tags = extractTags('Just # or #-test or #@invalid');
  expect(tags).toEqual([]);
});
```

This test includes `#-test` and expects NO matches. After our change, `#-test` should STILL not match (leading hyphen), but we need to verify this test doesn't accidentally break. The regex `/#[a-zA-Z][a-zA-Z0-9_-]*/g` requires the first char after `#` to be a letter, so `#-test` won't match. ✅ Confirmed safe — but explicitly note this in Step 2.

### Missing 4: Heading ID pattern compatibility

The heading ID pattern is `h_[A-Za-z0-9_-]{8}` which already includes hyphens. Adding hyphens to `HASHTAG_PATTERN` means `#h_abc-defg` (8 chars with a hyphen) would match the heading ID pattern and be correctly excluded. No issue, but verify in tests.

### Missing 5: Tag panel — verify tag counts include tasks

The `getAllTags()` in tag-repository.ts counts via `note_tags` JOIN and already includes tasks (since task IDs are in `note_tags`). After moving to database-based filtering, the tag panel counts should remain consistent. No code change needed, but worth a quick manual check.

## Risk Assessment

### SQL correctness for AND-logic includes

The include filter requires "note must have ALL specified tags" (AND logic). The SQL pattern is:

```sql
WHERE notes.id IN (
  SELECT note_id FROM note_tags
  WHERE tag_id IN (?, ?, ...)
  GROUP BY note_id
  HAVING COUNT(DISTINCT tag_id) = ?
)
```

This is correct but non-trivial. **Mitigation:** Step 3 tests cover this explicitly.

### Exclude filter SQL

The exclude filter requires "note must NOT have ANY specified tags":

```sql
WHERE notes.id NOT IN (
  SELECT note_id FROM note_tags
  WHERE tag_id IN (?, ?, ...)
)
```

Simpler, but `NOT IN` with subquery can have NULL pitfalls. Since `note_id` is a primary key component and can't be NULL, this is safe. **Mitigation:** Tests cover this.

### FTS5 + tag filter combination (Step 8)

Adding a `note_tags` JOIN to FTS5 search queries is trickier because FTS5 queries use virtual tables. Need to verify the JOIN doesn't break FTS5 ranking or snippet generation. **Mitigation:** Step 7 tests cover this.

## Feedback Loop

- After Step 2: Can interactively type `#this-thing` in editor and see it decorated. **Earliest interactive test.**
- After Step 4: Can select tags in tag panel and see notes filtered via database. Verify same behavior as before.
- After Step 6: Can select tags and see tasks filtered too. **This is the key new behavior.**
- After Step 8: Can search with tag filters active and see filtered results.

## Summary of Recommended Changes

1. Add SQL helper for tag filter WHERE clause generation (DRY across notes/tasks/search)
2. Add "skip JOIN when no filters" performance note to steps 4, 6, 8
3. Add renderer-side type definition updates alongside preload bridge updates
4. Verify heading ID pattern compatibility in Step 1 tests
5. Verify existing `#-test` test still passes in Step 2
