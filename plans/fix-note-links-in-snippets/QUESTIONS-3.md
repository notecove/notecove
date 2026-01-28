# Questions - Phase 3: Plan Critique

## Additional Items Identified During Plan Review

### 1. Task Snippets

Tasks also have search functionality with snippets. The code shows:

- `searchTasksWithSnippet()` in `task-repository.ts:921`
- Uses `snippet(tasks_fts, 1, '', '', '...', 32)` from FTS index
- Tasks can have inter-note-links in their content

**Question:** Should we also fix task search snippets to resolve links? Or are tasks out of scope for this fix?

yes

### 2. Performance: Batch Link Resolution

Each search result's snippet may contain multiple links. Naive approach:

- 50 search results × 3 links each = 150 database queries
- Even with `Promise.all()`, that's a lot of queries

**Optimization approach:**

- Collect all unique link IDs from all snippets first
- Fetch all note titles in one batched query
- Resolve all snippets using the cached title map

**Question:** Should I implement the optimized batched approach, or is the naive approach acceptable for your typical search result sizes?

yes, optimize

### 3. Title Resolution in Search Results

Search results use `notes_fts.title` from the FTS index. If a note's **title** contains an inter-note-link (e.g., "Meeting notes for [[John's Project]]"), the FTS index has the raw UUID.

Regular note list uses `notes.title` from the cache table (already resolved).

**Question:** Do note titles ever contain inter-note-links in your usage? Should we also resolve links in the title field from search results?

they do, and yes

### 4. Feedback Loop Speed

The plan runs full E2E suite in Phase 4. We could get faster feedback by:

- Running just the new test after each implementation step
- Saves time during development

**Question:** Should I add intermediate test steps, or is the current structure (implement all, then test all) preferred?

run new tests after each implemenation step, run everything at the end

### 5. Debug Logging

Should I add debug logging to track:

- Number of links being resolved
- Resolution time
- Failed resolutions (deleted notes)

This helps diagnose issues if something goes wrong.

**Question:** Should I add debug logging for the link resolution in search?

yes

### 6. Edge Case: Broken Links in Search

We have a test for broken links in regular note list (line 163), but not for search results.

**Question:** Should I add a test for broken links (linking to deleted notes) in search results?

yes

## Summary

Please answer:

1. Should task search snippets also be fixed? (in scope or out of scope?)
2. Implement batched optimization or naive approach?
3. Do titles need link resolution too?
4. Add intermediate test runs or keep current structure?
5. Add debug logging?
6. Add broken links test for search results?
