# Phase 3 — Tag/Link Extraction Consolidation

**Progress:** `100%`

## Context

Tag, link, and taskLink extraction + DB sync was duplicated across 5+ sites with inconsistent coverage:

| Site                                          | Tags   | Links | TaskLinks | Diff (add+remove) |
| --------------------------------------------- | ------ | ----- | --------- | ----------------- |
| `sd-watcher-helpers.ts` (~35-85)              | Yes    | No    | No        | Yes (tags)        |
| `sd-watcher-callbacks.ts` new note (~173-194) | **No** | Yes   | Yes       | No (add only)     |
| `sd-watcher-callbacks.ts` update (~351-396)   | **No** | Yes   | Yes       | Yes               |
| `note-handlers.ts` (~273-338)                 | Yes    | Yes   | Yes       | Yes               |
| `note-edit-handlers.ts` (~678-749)            | Yes    | Yes   | Yes       | Yes               |

The two sd-watcher-callbacks sites were **missing tag extraction** — a bug now fixed.

## Step 1: Extract `syncNoteIndexes` utility

- [x] 🟩 Created `packages/desktop/src/main/sync-note-indexes.ts`
- [x] 🟩 Implemented `syncNoteIndexes(db, noteId, contentText)` — extracts tags/links/taskLinks, diffs against DB, adds/removes
- [x] 🟩 Defined `NoteIndexDb` interface for the minimal DB surface needed
- [x] 🟩 Wrote 11 tests in `__tests__/sync-note-indexes.test.ts` (TDD: RED → GREEN)
  - Tags: add, remove, no-duplicate, reuse existing tag records
  - Links: add, remove, no-write when unchanged
  - Task links: add, remove
  - Empty content: removes all indexes
  - No changes: no DB writes when indexes unchanged

## Step 2: Refactor full-sync sites

- [x] 🟩 Refactored `note-handlers.ts` (~273-338) → single `syncNoteIndexes` call
- [x] 🟩 Refactored `note-edit-handlers.ts` (~678-749) → single `syncNoteIndexes` call
- [x] 🟩 Removed unused `extractTags`, `extractLinks`, `extractTaskLinks`, `UUID` imports
- [x] 🟩 All handler tests pass (75 tests across 4 suites)

## Step 3: Refactor sd-watcher-callbacks + fix missing tags

- [x] 🟩 Refactored `sd-watcher-callbacks.ts` new note path → `syncNoteIndexes` — **adds tag extraction that was missing**
- [x] 🟩 Refactored `sd-watcher-callbacks.ts` update path → `syncNoteIndexes` — **adds tag extraction that was missing**
- [x] 🟩 Refactored `sd-watcher-helpers.ts` `reindexTagsForNotes` → `syncNoteIndexes` — now also syncs links and task links
- [x] 🟩 Removed unused imports from all refactored files
- [x] 🟩 Typecheck passes, all tests pass

## Deviations from Plan

- `sd-watcher-helpers.ts` was also refactored to use `syncNoteIndexes` (plan said "determine if it should"), since it benefits from consistent coverage
- `index.ts` bootstrap tag indexing left as-is — different use case (initial population, not sync)

## Outcome

- ~180 lines of duplicated extraction + diffing code eliminated
- Single `syncNoteIndexes` function for all tag/link/taskLink sync operations
- **Bug fix:** sd-watcher-callbacks now extracts tags (was missing before)
- **Bug fix:** sd-watcher-helpers now syncs links and task links (was tags-only before)
- Future index types only need one change point
