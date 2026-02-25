# Feature Implementation Plan: Links Related Tasks (NOTE-ag0)

**Overall Progress:** `100%` (All phases complete)

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

**Plan Critique:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

## Summary of Decisions

- **Task link format**: `[[T:fullTaskId|Title Text]]` (full ID, pipe-separated title)
- **Note link format**: `[[noteId|Note Title]]` (same pattern for note links)
- **No backward compatibility** — old format links won't be supported
- **Rendered display**: Still shows human-readable slug (`PROJECT-abc`) despite storing full ID
- **Move task**: Both desktop and iOS; map state/type by name, prompt if no match; subtasks stay
- **Autocomplete**: Also matches on slug text
- **Backspace**: Atomic — deletes entire `[[...]]` link
- **iOS live updates**: Push via `evaluateJavaScript` (same pattern as CRDT updates)
- **Order**: NOTE-p67 → NOTE-7xk → NOTE-tcs

---

## Phase 1: NOTE-p67 — New Link Format (Task + Note Links) ✅

Detailed plan: [PLAN-PHASE-1.md](./PLAN-PHASE-1.md)

- [x] 🟩 **Step 1.1: Update shared task link patterns (TDD)**
- [x] 🟩 **Step 1.2: Update shared note link patterns (TDD)** — includes `resolve-links.ts`
- [x] 🟩 **Step 1.3: Update text extraction and snippets (TDD)**
- [x] 🟩 **Step 1.4: Add task link reference tracking (TDD)** — `note_task_links` table
- [x] 🟩 **Step 1.5: Update desktop TaskLink TipTap extension (TDD)**
- [x] 🟩 **Step 1.6: Update desktop InterNoteLink TipTap extension (TDD)**
- [x] 🟩 **Step 1.7: Update iOS inter-note-link extension** — format change is foundational
- [x] 🟩 **Step 1.8: Update desktop task link autocomplete insertion** — done as part of 1.5
- [x] 🟩 **Step 1.9: Update desktop note link autocomplete insertion** — done as part of 1.6
- [x] 🟩 **Step 1.10: Atomic backspace for task links (TDD)**
- [x] 🟩 **Step 1.11: Atomic backspace for note links (TDD)** — already existed in InterNoteLink
- [x] 🟩 **Step 1.12: Update E2E tests**
- [x] 🟩 **Step 1.13: Update plan docs**

### Phase 1 Deviations from Plan

- Steps 1.8/1.9 were naturally accomplished as part of 1.5/1.6 (autocomplete insertion is in the extension code)
- Step 1.11 was already implemented — InterNoteLink keyboard handling (Backspace/Delete/Arrow) was pre-existing
- Additional fixes needed: `generate-print-html.ts` and its tests needed updating for new `[[id|title]]` format
- Additional fix: `schema.test.ts` version assertion updated to v25
- iOS `link-autocomplete.ts` insertion points updated (5 locations) — was missed from initial 1.7 scope

## Phase 2: NOTE-7xk — Move Task Between Projects + Autocomplete on Slug

Detailed plan: [PLAN-PHASE-2.md](./PLAN-PHASE-2.md)

- [x] 🟩 **Step 2.1: Slug-based autocomplete matching** — already implemented in `searchTasks()`
- [x] 🟩 **Step 2.2: Move task — repository logic (TDD)** — 11 tests, all passing
- [x] 🟩 **Step 2.3: Move task — desktop IPC handler** — CRDT + SQL dual update
- [x] 🟩 **Step 2.4: Move task — desktop UI** — MoveToProjectDialog, context menu, header button
- [x] 🟩 **Step 2.5: Move task — iOS bridge + UI** — 3-layer bridge + MoveToProjectSheet
- [x] 🟩 **Step 2.6: E2E tests for move task** — 7 tests, all passing
- [x] 🟩 **Step 2.8: Bug fix — card not updating after move** — SQL/CRDT parity fix, child broadcast
- [x] 🟩 **Step 2.9: Update plan docs**

### Phase 2 Deviations from Plan

- Step 2.1 was already done — no changes needed
- Move logic in task-repository.ts (desktop-only) not shared package — SQL-coupled
- Simpler API: client-side handles state/type mapping prompts, repository takes overrides
- iOS bridge uses atomic CRDT transaction (updates 8 fields in one `transact()`)
- Bug fix added: SQL wasn't clearing position/list_position; child task updates weren't broadcast

## Phase 3: NOTE-tcs — iOS Task Link Support ✅

Detailed plan: [PLAN-PHASE-3.md](./PLAN-PHASE-3.md)

- [x] 🟩 **Step 3.1: Add TaskLink extension to iOS editor bundle** — decoration plugin, chip rendering, keyboard shortcuts
- [x] 🟩 **Step 3.2: iOS bridge — task data lookup** — merged into 3.1/3.4 via `swiftRequest('getTaskLinkData')`
- [x] 🟩 **Step 3.3: iOS `[[T:` task autocomplete** — extend link-autocomplete.ts + Swift search handler
- [x] 🟩 **Step 3.4: iOS Swift side — handle bridge calls** — getTaskLinkData, taskLink click, refreshDecorations
- [x] 🟩 **Step 3.5: iOS live task state updates (push pattern)** — NoteEditorBridge notifications + pushTaskLinkUpdate
- [x] 🟩 **Step 3.6: iOS XCTest for task link bridge** — 5 DB-level tests in TaskLinkBridgeTests.swift
- [x] 🟩 **Step 3.7: Update plan docs**

### Phase 3 Deviations from Plan

- Task link CSS injected at runtime from JS (Prettier strips it from `ios-editor.html`)
- Direct DOM click handlers needed on widget spans (ProseMirror `handleClick` unreliable on WKWebView widgets)
- Task link click navigation wired through NoteEditorView → ContentView, opens TaskDetailView as sheet
- v12 DB migration added for missing `description` column on projects table
- Debug "Path Reg" tab added in DebugUtilitiesView for simulator testing

## Phase 4: Documentation & Cleanup ✅

- [x] 🟩 **Step 4.1: Update website documentation** — tasks-projects.md: added "Move Task Between Projects" section, updated iOS support with task links
- [x] 🟩 **Step 4.2: Final CI run and code review** — format/lint/typecheck/tests/iOS build all pass; code review clean
- [x] 🟩 **Step 4.3: Update plan docs with final status**

## Design Compliance

| Document                       | Status       | Notes                                                                  |
| ------------------------------ | ------------ | ---------------------------------------------------------------------- |
| `ADR/storage/format-design.md` | ✅ Compliant | Changes are to note/task content text, not storage directory structure |
| `ADR/testing/README.md`        | ✅ Compliant | Using unit tests + e2e-playwright + ios-testing as recommended         |

## Deferred Items

(Items moved here only with user approval)

- None

## Resolved Questions

1. **Task link reference tracking**: Yes — add `note_task_links` table (Step 1.4)
2. **`resolveLinks()` behavior**: Prefer DB title, fall back to embedded title when item not found/deleted
