# Questions - Phase 2: Follow-up Investigation

## Based on User's Answers

From QUESTIONS-1.md, you confirmed:

1. **Scope**: Bug happening in BOTH search results AND regular note browsing
2. **Desired behavior**: Option A - Resolve all links in search snippets
3. **Important requirement**: Want to search with `[[title of a note` and find notes containing that link
4. **Tests**: Need to add explicit search snippet tests (existing tests are insufficient)
5. **Regular note list**: Bug IS happening there too

## Additional Investigation Needed

### Question 1: When does the bug occur?

I've analyzed the code and found that:

- `content_preview` in the database SHOULD contain resolved links (via `resolveLinks()`)
- The regular note list fetches `content_preview` from the database
- The code paths all appear to call `resolveLinks()` correctly

**Can you help me narrow down when you see the `[[noteid]]` instead of `[[note title]]`?**

A. Right after creating a note with a link?
B. After restarting the app?
C. Only for old notes that existed before a certain version?
D. Intermittently (sometimes resolved, sometimes not)?
E. Consistently for all notes with links?

It doesn't appear to be all notes, note sure of the rest
It does survive restarts

### Question 2: Can you check the database directly?

To understand if this is a storage issue or a display issue, could you:

1. Use a SQLite browser to open your database (location: `~/.notecove/notecove.db` or similar)
2. Look at the `notes` table
3. Find a note that's showing `[[noteid]]` in the UI
4. Check what the `content_preview` column contains for that note

**Does `content_preview` in the database contain:**

- [ ] A. `[[noteid]]` (unresolved) - This would indicate a storage/resolution bug
- [ ] B. `[[note title]]` (resolved) - This would indicate a display/rendering bug

The database file path should be in ~/Library/Application Support/NoteCove/profiles/8e0qnn5ry639jqxcbtw2e1020q

### Question 3: Approach for Searching with Link Titles

You want to search for `[[Some Note Title` and find notes that link to "Some Note Title".

**Two implementation approaches:**

**Approach A: Post-process on query**

- Keep FTS5 index with raw `[[noteid]]` links
- After search, resolve links in snippets for display
- **Searching**: To find notes that link to a specific note by title:
  - First look up the note ID by title
  - Then search for that note ID
  - OR: Store an additional "resolved_content" field in FTS just for searching
- Pro: Simpler, no migration
- Con: Can't directly search by the visible link text

**Approach B: Store resolved links in FTS**

- FTS index contains `[[note title]]` (resolved)
- When a note's title changes, re-index all notes that link to it
- Pro: Search matches what users see, can search `[[Some Title`
- Con: Complex: need to track backlinks and re-index on title changes
- Con: Database migration needed

**Approach C: Hybrid - Store both**

- FTS index contains both raw UUID AND resolved title
- Example: `[[abc-123]] [[Note Title]]` (both in the index)
- Pro: Can search either way
- Con: Larger index, most complex

**Which approach do you prefer for the search requirement?**

B

### Question 4: Timing of Link Resolution

There's a potential race condition: When you create Note B with a link to Note A, the `resolveLinks()` function needs to fetch Note A's title from the database. If Note A hasn't been committed to the database yet, the resolution might fail or return "deleted note".

**Have you noticed:**

- [ ] Links showing as `[[deleted note]]` when they shouldn't be deleted?
- [ ] Links resolving correctly after a delay or app restart?

This would indicate a timing/race condition issue.

I've noticed neither, but that's hardly conclusive

## Proposed Investigation Steps

Before finalizing the plan, I'd like to:

1. **Run the existing E2E tests** to see if they actually pass or fail
2. **Add debug logging** to trace when `resolveLinks()` is called and what it returns
3. **Check if there's a code path** that bypasses link resolution

Should I proceed with these investigation steps before creating the plan?

## Summary

Please answer:

1. When does the bug occur? (A, B, C, D, or E from Question 1)
2. Can you check the database directly? (A or B from Question 2)
3. Which search approach do you prefer? (A, B, or C from Question 3)
4. Are you seeing timing-related symptoms? (Question 4)
5. Should I run investigation steps before planning?
