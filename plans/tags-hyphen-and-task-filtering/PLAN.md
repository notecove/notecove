# Feature Implementation Plan: Tags with Hyphens & Task Tag Filtering

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md) | [QUESTIONS-2.md](./QUESTIONS-2.md)

**Critique:** [CRITIQUE.md](./CRITIQUE.md)

## Decisions

- Hyphen regex: simple approach — add `-` to character class. Trailing hyphens allowed.
- Leading hyphens stay invalid (first char after `#` must be a letter).
- Tag filtering for both notes and tasks moves to the database via `note_tags` JOIN.
- Tag filters apply to search results too.
- Website docs: update existing only.

## Tasks

### Step 1: Hyphen support — tests first (TDD RED) ✅

- [x] 🟩 Add failing unit tests for hyphenated tags in `packages/shared/src/utils/__tests__/tag-extractor.test.ts`
  - `#this-thing` → extracts `this-thing`
  - `#multi-word-tag` → extracts `multi-word-tag`
  - `#a-b-c` → extracts `a-b-c`
  - `#trailing-` → extracts `trailing-` (allowed per Q1)
  - `#-leading` → still invalid (no match)
  - `#CamelCase-Hyphen` → normalizes to `camelcase-hyphen`
  - Mixed content: `#normal #hyphen-tag #under_score` → all three extracted
  - Heading ID with hyphen: `#h_abc-defg` (8 chars) → excluded by heading ID filter
- [x] 🟩 Add failing iOS Swift tests in `packages/ios/NoteCoveTests/TagsTests.swift` for hyphenated tags
- [x] 🟩 Verified 10 tests fail (RED phase confirmed)
- [x] 🟩 Update PLAN.md

### Step 2: Hyphen support — implementation (TDD GREEN) ✅

- [x] 🟩 Update `HASHTAG_PATTERN` in `packages/shared/src/utils/tag-extractor.ts` to `/#[a-zA-Z][a-zA-Z0-9_-]*/g`
- [x] 🟩 Update comments to mention hyphens
- [x] 🟩 Update duplicated pattern in `packages/shared/src/ios-editor/extensions/hashtag.ts`
- [x] 🟩 Update Swift pattern in `packages/ios/NoteCove/Utilities/TagExtractor.swift`
- [x] 🟩 Verified existing `#-test` test still passes — leading hyphen remains invalid
- [x] 🟩 All 46 tag-extractor tests pass (GREEN phase confirmed)
- [x] 🟩 Update PLAN.md

### Step 3: Database tag filter SQL helper + note filtering tests (TDD RED) ✅

- [x] 🟩 Create shared SQL helper `buildTagFilterSQL` in `tag-filter-sql.ts`
  - Include filter: `AND id IN (SELECT note_id FROM note_tags WHERE tag_id IN (...) GROUP BY note_id HAVING COUNT(DISTINCT tag_id) = N)`
  - Exclude filter: `AND id NOT IN (SELECT note_id FROM note_tags WHERE tag_id IN (...))`
  - Returns empty clause + params when no filters (no performance penalty)
- [x] 🟩 Added `TagFilter` interface to `packages/shared/src/database/types.ts`
- [x] 🟩 Updated `Database` interface method signatures: `getNotesByFolder`, `getNotesBySd`, `getDeletedNotes` accept optional `TagFilter`
- [x] 🟩 Write 8 unit tests for database note-listing with tag filters in `database-tags.test.ts`
- [x] 🟩 Verified tests fail for the right reasons (assertions, not errors) — RED phase confirmed

### Step 4: Database-based tag filtering for notes — implementation (TDD GREEN) ✅

- [x] 🟩 Integrated `buildTagFilterSQL` into `getNotesBySd`, `getNotesByFolder`, `getDeletedNotes` in `note-repository.ts`
- [x] 🟩 All 16 database-tags tests pass (GREEN phase confirmed)

### Step 5-6: Database-based tag filtering for tasks ✅

Combined RED+GREEN since the SQL helper was already written and proved correct.

- [x] 🟩 Added `tagFilter?: TagFilter` to `TaskFilter` interface in `task-repository.ts`
- [x] 🟩 Integrated `buildTagFilterSQL` into `listTasks` and `getDeletedTasks` in `task-repository.ts`
- [x] 🟩 Written 6 task tag filtering tests in `database-tags.test.ts` (include single, include AND, exclude, include+exclude, getDeletedTasks, no filter)
- [x] 🟩 All 22 database-tags tests pass

### Step 7-8: Tag filtering in search results + IPC/renderer wiring ✅

Combined database, IPC, and renderer wiring for efficiency.

**Database layer:**

- [x] 🟩 Updated `searchNotesExcludingTasks` in `note-repository.ts` to accept and apply `TagFilter`
- [x] 🟩 Updated `searchTasksWithSnippet` in `task-repository.ts` to accept and apply `TagFilter`
- [x] 🟩 Updated `searchUnified` in `database.ts` to pass `TagFilter` to both sub-queries
- [x] 🟩 Updated `Database` interface: `searchUnified` accepts optional `TagFilter`
- [x] 🟩 All 38 database tests pass (tags + search)

**IPC layer:**

- [x] 🟩 Updated `note:list` handler to accept and pass `tagFilter` param
- [x] 🟩 Updated `note:searchUnified` handler to accept and pass `tagFilter` param
- [x] 🟩 `task:list` handler already passes filter object through — `tagFilter` field flows automatically

**Preload bridge:**

- [x] 🟩 Updated `note-api.ts`: `list()` and `searchUnified()` accept `tagFilter`
- [x] 🟩 Updated `task-api.ts`: `TaskFilter` interface includes `tagFilter`

**Renderer types:**

- [x] 🟩 Updated `electron.d.ts`: `note.list` and `note.searchUnified` accept `tagFilter`
- [x] 🟩 Updated `task-types.ts`: `TaskFilter` includes `tagFilter`

**Renderer hooks:**

- [x] 🟩 Replaced frontend `extractTags()` filtering in `useNotesData.ts` with database-side `tagFilter` param
- [x] 🟩 Removed `extractTags` import from `useNotesData.ts`
- [x] 🟩 Updated `performSearch` to pass `tagFilter` to `searchUnified`
- [x] 🟩 Updated `useFolderTasks`, `useAllTasks`, `useDeletedTasks` to accept and pass `tagFilter`
- [x] 🟩 Updated `NotesListPanel.tsx` to build `taskTagFilter` from `tagFilters` Record and pass to task hooks

**Verification:**

- [x] 🟩 All 104 relevant tests pass
- [x] 🟩 Typecheck passes (`pnpm typecheck`)

### Step 9: Website documentation ✅

- [x] 🟩 Update `website/features/folders-organization.md` to mention hyphen support in tags and that tag filtering applies to tasks
- [x] 🟩 Update PLAN.md

### Step 10: Final verification ✅

- [x] 🟩 Run full CI (format, lint, typecheck, test) — all pass
- [x] 🟩 Code review — 3 low-severity findings (type duplication, conversion logic duplication, fragile AND prefix strip), no correctness issues
- [x] 🟩 Fixed `markdown-roundtrip.test.ts` — updated "should not support hyphens" to "should support hyphens"
- [x] 🟩 Fixed 8 assertions in NotesListPanel tests — added `undefined` for new `tagFilter` parameter
- [x] 🟩 Fixed 6 unnecessary `as UUID` type assertions in `database-tags.test.ts`
- [x] 🟩 Update PLAN.md with final status

## Design Compliance

- **ADR/storage/format-design.md**: No CRDT format changes needed. Tags are extracted from content text (unchanged mechanism). Only the extraction regex changes.
- **ADR/testing/README.md**: Using unit tests + E2E as appropriate. No sync testing needed since tag extraction is local.

Checked for violations: None found. Plan aligns with all relevant tenets.

## Deferred Items

None
