# Questions - Round 1

## Relevant Design Documents

- `ADR/storage/format-design.md` - Tags are extracted from CRDT content, stored locally in SQLite. Changing the tag regex affects extraction but not the CRDT format itself.
- `ADR/testing/README.md` - Testing strategies catalog.
- No specific ADR for the tag system exists.

## Feature Analysis

### Part 1: Hyphen Support in Tags

The current `HASHTAG_PATTERN` is `/#[a-zA-Z][a-zA-Z0-9_]*/g` — hyphens are not in the character class.

**Changes needed across 4 files:**

1. `packages/shared/src/utils/tag-extractor.ts` (line 21) — canonical pattern
2. `packages/shared/src/ios-editor/extensions/hashtag.ts` (line 14) — duplicated pattern
3. `packages/ios/NoteCove/Utilities/TagExtractor.swift` (line 12) — Swift implementation
4. The desktop `Hashtag.ts` extension imports from shared, so it inherits the change automatically.

### Part 2: Tag Filtering for Tasks

Currently tag filtering only applies to notes in `useNotesData.ts` (lines 155-190). Tasks fetched via `useFolderTasks`, `useAllTasks`, and `useDeletedTasks` bypass tag filtering entirely.

**Key constraint:** `TaskCache` objects do NOT have a `contentText` field — only `contentPreview` (first ~200 chars). However, tasks ARE stored in the `note_tags` table (since tasks are notes with `isTask=true`), so the database already knows which tags a task has.

## Questions

### Q1: Hyphen edge cases — should trailing hyphens be allowed?

With the updated regex `/#[a-zA-Z][a-zA-Z0-9_-]*/g`, a tag like `#this-` (trailing hyphen) would be valid. Should we:

- **A)** Allow trailing hyphens (simplest — just add `-` to the character class)
- **B)** Disallow trailing hyphens (requires a more complex regex, e.g. `/#[a-zA-Z](?:[a-zA-Z0-9_-]*[a-zA-Z0-9_])?/g`)
- **C)** Don't care — trailing hyphens in practice are rare enough to not worry about

c

### Q2: Should `#-test` (leading hyphen after `#`) be valid?

Currently `#-test` is not a valid tag because the first char after `#` must be a letter. I assume we keep that rule (hyphens only in the middle/end), not at the start. Confirming.

correct

### Q3: Task tag filtering approach

Since `TaskCache` doesn't have `contentText`, we have two options for filtering tasks by tags:

- **A) Query-based (database approach):** Add a new IPC method like `task.listByTags(tagIds)` or extend the existing `task.list` to accept tag filter params. The database already has `note_tags` entries for tasks, so we can JOIN against them. This is the most efficient approach.
- **B) Content-based (frontend approach):** Add `contentText` to `TaskCache` and use `extractTags()` on the frontend (same as notes currently do). This is consistent with how notes work but increases data transfer.
- **C) Hybrid:** Use the `note_tags` database relationship to filter tasks. On the frontend, pass `tagFilters` to the task-fetching logic and use the existing `note_tags` join to filter. This avoids adding `contentText` to TaskCache while still being database-driven.

My recommendation is **C** — use the database `note_tags` table. The data is already there, and it's the most efficient approach. However, this raises a consistency question: notes are currently filtered on the frontend using `extractTags()` on `contentText`. Should we also move note tag filtering to the database for consistency, or is that out of scope?

Why doesn't task cache have contentText? Is there a reason it shouldn't given its content would be very analogous to the note contentText?

### Q4: Search results — should tag filtering apply to search results too?

Currently `performSearch()` in `useNotesData.ts` calls `searchUnified()` and returns results without any tag filtering. Should tag filtering also apply to search results (both notes and tasks), or only to folder-view results?

Good question: what do you recommend based on what other tools do in this situation

### Q5: Website documentation

This feature modifies existing tag behavior (adding hyphen support) and extends tag filtering to tasks. Should the website documentation at `website/features/folders-organization.md` be updated to mention:

- Hyphens in tags
- Tag filtering applying to tasks

This doesn't seem like a new feature warranting a landing page entry, just an update to existing docs.

Agree

## Verification Strategy

| Strategy             | Tests                                                                        | Applicability           |
| -------------------- | ---------------------------------------------------------------------------- | ----------------------- |
| **Unit tests**       | `tag-extractor.test.ts` — add hyphen cases                                   | Core regex change       |
| **Unit tests**       | New tests for task tag filtering logic                                       | Task filtering          |
| **E2E (Playwright)** | Extend `tags.spec.ts` — test hyphenated tag creation, filtering tasks by tag | End-to-end verification |
| **iOS unit tests**   | `TagsTests.swift` — add hyphen cases                                         | iOS parity              |

Sync testing (multi-instance, sloppy-sync) is **not needed** since:

- Tags sync implicitly through note content (CRDT)
- We're only changing the extraction regex, not the storage/sync mechanism
- The `note_tags` table is rebuilt locally from content
