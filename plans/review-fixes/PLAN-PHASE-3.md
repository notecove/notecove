# Phase 3 — Tag/Link Extraction Consolidation

**Progress:** `0%`

## Context

Tag, link, and taskLink extraction + DB sync is duplicated across 5+ sites with inconsistent coverage:

| Site                                          | Tags   | Links | TaskLinks | Diff (add+remove) |
| --------------------------------------------- | ------ | ----- | --------- | ----------------- |
| `sd-watcher-helpers.ts` (~35-85)              | Yes    | No    | No        | Yes (tags)        |
| `sd-watcher-callbacks.ts` new note (~173-194) | **No** | Yes   | Yes       | No (add only)     |
| `sd-watcher-callbacks.ts` update (~351-396)   | **No** | Yes   | Yes       | Yes               |
| `note-handlers.ts` (~273-338)                 | Yes    | Yes   | Yes       | Yes               |
| `note-edit-handlers.ts` (~678-749)            | Yes    | Yes   | Yes       | Yes               |

The two sd-watcher-callbacks sites are **missing tag extraction** — a bug.

## Step 1: Extract `syncNoteIndexes` utility

- [ ] 🟥 Create `packages/desktop/src/main/sync-note-indexes.ts`
- [ ] 🟥 Implement `syncNoteIndexes(database, noteId, contentText)`:
  - Extract tags via `extractTags(contentText)`
  - Extract links via `extractLinks(contentText)`
  - Extract task links via `extractTaskLinks(contentText)`
  - Diff each against current DB state
  - Add/remove as needed
- [ ] 🟥 Write tests for `syncNoteIndexes` in `__tests__/sync-note-indexes.test.ts`
  - Test: adds new tags, removes old tags
  - Test: adds new links, removes old links
  - Test: adds new task links, removes old task links
  - Test: handles empty content (removes all)
  - Test: handles no changes (no DB writes)
- [ ] 🟥 Update plan docs

## Step 2: Refactor full-sync sites

These two sites already do tags + links + taskLinks with diffing — direct replacement.

- [ ] 🟥 Refactor `note-handlers.ts` (~273-338) to call `syncNoteIndexes`
- [ ] 🟥 Refactor `note-edit-handlers.ts` (~678-749) to call `syncNoteIndexes`
- [ ] 🟥 Run handler tests to verify
- [ ] 🟥 Grep for and update any test mocks for these handlers
- [ ] 🟥 Update plan docs

## Step 3: Refactor sd-watcher-callbacks + fix missing tags

- [ ] 🟥 Refactor `sd-watcher-callbacks.ts` new note path (~173-194) to call `syncNoteIndexes` — this ADDS tag extraction that was missing
- [ ] 🟥 Refactor `sd-watcher-callbacks.ts` update path (~351-396) to call `syncNoteIndexes` — this ADDS tag extraction that was missing
- [ ] 🟥 Determine if `sd-watcher-helpers.ts` tag-only site should also use `syncNoteIndexes` or remain separate (it may have a good reason for tags-only)
- [ ] 🟥 Run sd-watcher tests to verify
- [ ] 🟥 Grep for and update any test mocks for changed modules
- [ ] 🟥 Update plan docs

## Expected Outcome

- Single function for tag/link/taskLink sync eliminates ~180 lines of duplication
- Fixes missing tag extraction in sd-watcher-callbacks (both new and update paths)
- Future additions (e.g., new index type) only need one change point
- All existing tests pass unchanged
