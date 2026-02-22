# Phase 1: NOTE-p67 — New Link Format (Task + Note Links)

**Progress:** `100%` ✅

**Critique notes:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

## Context

Change task links from `[[T:PROJECT-partialId]]` to `[[T:fullTaskId|Title Text]]`.
Change note links from `[[noteId]]` to `[[noteId|Note Title]]`.
No backward compatibility needed. Atomic backspace on both link types.

**Important notes from critique:**

- `task-slug.ts` is NOT changed — still used for display slug generation
- Title after `|` is a snapshot at insertion time; UI shows live title from DB, falls back to embedded title for deleted items
- Pipe `|` in titles: title is everything after the first `|` up to `]]`
- iOS inter-note-link extension must also be updated in this phase (not deferred to Phase 3)
- `resolve-links.ts` must be updated alongside `link-extractor.ts`
- `resolveLinks()` should prefer DB title, fall back to embedded title only when item not found
- Task link references should be tracked in the backlinks system (new `note_task_links` table or similar)

## Tasks

### Step 1.1: Update shared task link patterns (TDD) ✅

- [x] 🟩 Updated `task-link-patterns.test.ts` with new format tests
- [x] 🟩 Updated `task-link-patterns.ts` — `TASK_LINK_PATTERN`, `ParsedTaskLink`, `parseTaskLink()`, `formatTaskLinkSyntax()`, `extractTaskLinks()`
- [x] 🟩 Updated all test mocks/fixtures

### Step 1.2: Update shared note link patterns (TDD) ✅

- [x] 🟩 Updated `link-extractor.test.ts` with new format tests
- [x] 🟩 Updated `link-extractor.ts` — `LINK_PATTERN` requires `|title`, `ParsedLink` has title field
- [x] 🟩 Updated `resolve-links.ts` — prefers DB title, falls back to embedded title
- [x] 🟩 Updated all test mocks/fixtures

### Step 1.3: Update text extraction and snippets (TDD) ✅

- [x] 🟩 Updated `text-extractor.ts` — strips both task and note link syntax, shows titles in snippets

### Step 1.4: Add task link reference tracking (TDD) ✅

- [x] 🟩 Added `note_task_links` table (schema v25)
- [x] 🟩 Created `task-link-repository.ts` with 5 operations
- [x] 🟩 Wired into `database.ts` (delegation pattern)
- [x] 🟩 Added migration v24→v25 in `schema-repository.ts`
- [x] 🟩 Updated `test-utils.ts` mock
- [x] 🟩 Wired `extractTaskLinks` into note-edit-handlers, note-handlers, sd-watcher-callbacks

### Step 1.5: Update desktop TaskLink TipTap extension (TDD) ✅

- [x] 🟩 Rewrote `TaskLink.test.ts` for new format
- [x] 🟩 Rewrote `TaskLink.ts` — cache by taskId, fetch via `task.get(taskId)`, chip shows `slug | state | title`
- [x] 🟩 Rewrote `useTaskLinkPreview.tsx` — uses `taskId`/`embeddedTitle` instead of slug-based lookup

### Step 1.6: Update desktop InterNoteLink TipTap extension (TDD) ✅

- [x] 🟩 Updated 5 insertion points in desktop `InterNoteLink.ts` to include `|title`
- [x] 🟩 Updated 5 insertion points in shared `inter-note-link.ts`
- [x] 🟩 Updated `InterNoteLinkDecorations.test.ts` — all `[[UUID]]` → `[[UUID|Title]]`
- [x] 🟩 Updated `InterNoteLinkKeyboard.test.ts` — same format change

### Step 1.7: Update iOS inter-note-link extension ✅

- [x] 🟩 Updated iOS `inter-note-link.ts` — added `embeddedTitle` extraction, used as fallback
- [x] 🟩 Updated iOS `link-autocomplete.ts` — all 5 insertion points now include `|title`

### Step 1.8: Update desktop task link autocomplete insertion ✅

- Done as part of Step 1.5 — `TaskLink.ts` autocomplete command inserts `[[T:${item.id}|${item.title}]]`

### Step 1.9: Update desktop note link autocomplete insertion ✅

- Done as part of Step 1.6 — `InterNoteLink.ts` insertion points updated

### Step 1.10: Atomic backspace for task links (TDD) ✅

- [x] 🟩 Added `findTaskLinkEndingAt()` and `findTaskLinkStartingAt()` helpers
- [x] 🟩 Added `addKeyboardShortcuts()` to TaskLinkExtension — Backspace, Delete, ArrowLeft, ArrowRight
- [x] 🟩 13 new tests (5 helper tests + 8 keyboard tests)

### Step 1.11: Atomic backspace for note links (TDD) ✅

- Already implemented — InterNoteLink keyboard handling (Backspace/Delete/Arrow/Shift+Arrow) was pre-existing and uses `LINK_WITH_HEADING_PATTERN` which was updated in Step 1.2

### Step 1.12: Update E2E tests ✅

- [x] 🟩 Updated `task-links.spec.ts` — changed from `[[T:${taskSlug}]]` to `[[T:${task.id}|Title]]`

### Step 1.13: Update plan docs ✅

- [x] 🟩 Updated PLAN.md and PLAN-PHASE-1.md

## Additional fixes (discovered during implementation)

- [x] 🟩 `generate-print-html.ts` — updated `highlightInterNoteLinks()` to use embedded title from new format
- [x] 🟩 `generate-print-html.test.ts` — updated test data to use `[[uuid|title]]` format
- [x] 🟩 `schema.test.ts` — updated SCHEMA_VERSION assertion from 24 to 25
