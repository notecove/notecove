# Questions - Round 2

## Follow-ups from Round 1

### Q3 Follow-up: TaskCache contentText and filtering approach

The exclusion of `contentText` from TaskCache is intentional — it's a performance optimization. Task lists (kanban boards, list views) can show 50-200 tasks simultaneously, and loading full content text for all would be wasteful. Full content lives in the CRDT and is loaded on-demand when a task is opened. The comment in `task-handlers.ts:474` says: `// Tasks don't use contentText in cache, only contentPreview`.

Given this, I propose: **Use database-based tag filtering for tasks via `note_tags` JOIN.** This avoids adding content bloat to TaskCache while leveraging data that already exists.

For consistency, should we also move note tag filtering to the database? Currently notes filter on the frontend via `extractTags(note.contentText)`. Moving both to database-based filtering would:

- Be more consistent (same mechanism for notes and tasks)
- Be more efficient (filter at query time, not after fetch)
- Remove the need for notes to carry `contentText` just for tag filtering

**However**, this is more scope. We could do task filtering via database now and leave note filtering as-is (frontend). The end result is the same for users.

**Recommendation:** Add database-based tag filtering for tasks now. Leave notes as-is (frontend filtering). Unify later if desired.

Move note tag filtering to the database.

### Q4 Follow-up: Tag filtering in search results

Most note-taking tools (Obsidian, Notion, Bear) treat tag filters as persistent narrowing that applies on top of search. My recommendation: **Yes, apply tag filters to search results for both notes and tasks.**

This means when a user has `#work` as an include filter and searches for "meeting", they get results matching "meeting" that also have the `#work` tag.

Then that's what I want.

## Remaining Questions

### Q6: Approach confirmation

To summarize the approach based on your answers + my recommendations:

1. **Hyphen regex:** Simple approach — add `-` to character class. Trailing hyphens allowed (don't care).
2. **Leading hyphens:** Stay invalid. First char after `#` must be a letter.
3. **Task tag filtering:** Database `note_tags` JOIN. Don't add `contentText` to TaskCache.
4. **Search results:** Tag filters apply to search results too.
5. **Website docs:** Update existing docs only.

Does this summary match your expectations? Any corrections?

yes
