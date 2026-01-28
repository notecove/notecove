# Questions - Phase 1

## Context: Understanding the Bug

I've analyzed the codebase and found the root cause of why `[[noteid]]` appears in note list snippets instead of `[[note title]]`.

### Current Architecture

**Two types of snippets exist:**

1. **Cached snippets** (`content_preview` in `notes` table)
   - Generated when notes are synced/updated
   - Goes through `extractTextAndSnippet()` → `resolveLinks()` pipeline
   - **Should have resolved links** showing `[[note title]]`

2. **Search snippets** (from FTS5 `snippet()` function)
   - Generated dynamically from the `notes_fts` FTS5 index
   - Used when displaying search results
   - Uses `content_text` from database which is raw, unresolved
   - **Contains raw `[[noteid]]` links**

### Root Cause

The FTS5 index is populated via database triggers that insert `content_text` (raw content):

```sql
-- From schema-repository.ts:65-66
CREATE TRIGGER IF NOT EXISTS notes_ai AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts(note_id, title, content)
  VALUES (new.id, transform_hashtags(new.title), transform_hashtags(new.content_text));
END;
```

When search is performed, `snippet()` extracts matching text from the FTS index:

```sql
-- From note-repository.ts:301
snippet(notes_fts, 2, '', '', '...', 32) as content
```

This returns **raw, unresolved** content with `[[noteid]]` links.

### The Issue

Search results show unresolved `[[noteid]]` because:

1. The FTS index stores `content_text` (raw) not `content_preview` (resolved)
2. The `snippet()` function returns excerpts from the FTS index
3. No post-processing resolves links in the returned snippets

## Questions

### 1. Scope Confirmation

**Is this bug occurring in:**

- [x] Search results only (when you search and see snippets)?
- [x] Regular note list display (when browsing without search)?
- [x] Both?

I need to confirm the scope to determine the fix approach.

both

### 2. Search Snippet Behavior

When displaying **search results**, which behavior do you prefer:

**Option A: Resolve all links in search snippets** (most consistent)

- Search snippets would show `[[note title]]` just like regular snippets
- Requires post-processing every search result with `resolveLinks()`
- More CPU time per search, but matches user expectations
- Links in search context are readable

**Option B: Keep raw links in search snippets** (performance)

- Search snippets show `[[noteid]]` (current behavior)
- Fast searches, no post-processing needed
- Slight inconsistency with regular note list
- Might be confusing to users

A

### 3. Database Schema Change

If we choose Option A (resolve links in search), there are two approaches:

**Approach 1: Post-process on query** (simpler, no migration)

- Keep current FTS schema
- After search, call `resolveLinks()` on each snippet
- Pro: No database migration, easier to implement
- Con: Slower searches (need to resolve links for every result)

**Approach 2: Store resolved content in FTS** (faster queries, complex migration)

- Change triggers to store `content_preview` (resolved) instead of `content_text` (raw)
- Requires database migration to re-index all notes
- Pro: Faster searches, consistent with cached behavior
- Con: Larger index (resolved titles are longer), complex migration

Which approach do you prefer?

One thing I'd like to be able to do is search with something like [[title of a note and have it find notes with links. So what are the tradeoffs here to solve for this?

### 4. E2E Test Coverage

The test file `note-list-display.spec.ts` has tests verifying that:

- Links in titles show `[[My Target Note]]` not `[[uuid]]` (line 102)
- Links in snippets show `[[Snippet Target Note]]` not `[[uuid]]` (line 153)

These tests currently pass in some scenarios but must be failing in search. Should I:

- [ ] Add explicit tests for **search result snippets** to catch this bug?
- [ ] Or are the existing tests sufficient?

Clearly they're insufficient or I wouldn't be reporting this, so add explicit tests

### 5. Regular Note List

For the regular note list (no search), it should already be working correctly because it uses `content_preview` from the database cache. Can you confirm:

- [ ] Is the bug happening in regular note list browsing?
- [ ] Or only when searching?

This will help me narrow down if there's an additional bug in the regular list display.

It is indeed happening in regular note browsling

## Summary

Please answer:

1. Where is the bug occurring? (search only, regular list only, or both)
2. Should search snippets have resolved links? (Option A or B)
3. If resolving links in search, which implementation? (Approach 1 or 2)
4. Should I add explicit search snippet tests?
5. Is regular note list (no search) working correctly?
