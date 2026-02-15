# Task Link Feature Implementation Plan

**Overall Progress:** `13%` (2/15 steps)

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)

**Plan Critique:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

---

## Summary

Implement task links in the editor with syntax `[[T:PROJECT-abc]]`. Links display as inline chips showing slug, state (colored), and title. Clicking shows a preview popup with "Open" button. Links update live when task state changes.

### Key Decisions

- **Syntax:** `[[T:PROJECT-abc]]` (explicit T: prefix to distinguish from note links)
- **Display:** Inline chip with state color accent (colored text + tinted background)
- **Interaction:** Click shows preview popup → "Open" navigates to task
- **Broken links:** Show `NOTE-tcs (deleted)` with error styling
- **Autocomplete:** Yes, triggered by `[[T:`

---

## Tasks

### Phase 1: Core Pattern & Minimal Working Decoration

- [x] 🟩 **Step 1: Task link pattern with tests (TDD)**
  - [x] 🟩 Write unit tests for `TASK_LINK_PATTERN` regex in `packages/shared/src/utils/__tests__/task-link-patterns.test.ts`
  - [x] 🟩 Write unit tests for `parseTaskLink()` function
  - [x] 🟩 Create `packages/shared/src/utils/task-link-patterns.ts` - implement pattern and parser
  - [x] 🟩 Verify tests pass (22 tests)
  - [x] 🟩 Export from shared package index
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Minimal TaskLink extension with tests (TDD)**
  - [x] 🟩 Write unit tests for decoration finding in `packages/desktop/src/renderer/src/components/EditorPanel/extensions/__tests__/TaskLink.test.ts`
  - [x] 🟩 Create skeleton `TaskLink.ts` extension with decoration plugin
  - [x] 🟩 Add minimal `.task-link` styles to `tipTapEditorStyles.ts`
  - [x] 🟩 Register extension in `getEditorExtensions.ts`
  - [x] 🟩 Verify tests pass (7 tests)
  - [x] 🟩 **Manual check:** Type `[[T:proj-abc]]` in editor, see basic chip render
  - [x] 🟩 **Bug fix:** Made `getTaskBySlug` case-insensitive in `task-repository.ts`
  - [x] 🟩 Update PLAN.md

### Phase 2: Task Data Fetching & Display

- [ ] 🟥 **Step 3: TaskLinkChip component with tests (TDD)**
  - [ ] 🟥 Write unit tests for `TaskLinkChip.tsx` in `__tests__/TaskLinkChip.test.tsx`
    - Test: renders slug, state badge, title
    - Test: truncates long titles
    - Test: applies stateColor to badge and background
    - Test: loading state
    - Test: broken/deleted state
  - [ ] 🟥 Create `TaskLinkChip.tsx` component
  - [ ] 🟥 Verify tests pass
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 4: Task data fetching & caching with tests (TDD)**
  - [ ] 🟥 Write unit tests for task cache logic (fetch, cache hit, cache miss, cleanup)
  - [ ] 🟥 Implement async fetch via `window.electronAPI.task.getBySlug()`
  - [ ] 🟥 Implement task data cache (Map<slug, TaskCache>)
  - [ ] 🟥 Add cache cleanup on editor unmount
  - [ ] 🟥 Update decoration widget to use TaskLinkChip with cached data
  - [ ] 🟥 Verify tests pass
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 5: Polish chip styles**
  - [ ] 🟥 Finalize `.task-link` styles (bordered pill with state color accent)
  - [ ] 🟥 Add `.task-link-broken` styles (error state with "(deleted)" suffix)
  - [ ] 🟥 Add `.task-link-loading` styles
  - [ ] 🟥 Add `.task-link-hidden` styles (hide raw syntax)
  - [ ] 🟥 Update PLAN.md

### Phase 3: Live Updates

- [ ] 🟥 **Step 6: Live updates with tests (TDD)**
  - [ ] 🟥 Write unit tests for cache invalidation on task update
  - [ ] 🟥 Write unit tests for broken link detection on task delete
  - [ ] 🟥 Subscribe to `window.electronAPI.task.onUpdated()` in plugin
  - [ ] 🟥 Subscribe to `window.electronAPI.task.onDeleted()`
  - [ ] 🟥 Dispatch `forceDecoration` transaction on cache update
  - [ ] 🟥 Verify tests pass
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 7: Basic E2E test**
  - [ ] 🟥 Create `packages/desktop/e2e/task-links.spec.ts`
  - [ ] 🟥 Test: Create task, type `[[T:slug]]` in note, verify chip renders with correct data
  - [ ] 🟥 Test: Update task state, verify chip updates
  - [ ] 🟥 Test: Delete task, verify broken link styling
  - [ ] 🟥 Update PLAN.md

### Phase 4: Preview Popup

- [ ] 🟥 **Step 8: TaskLinkPreview component with tests (TDD)**
  - [ ] 🟥 Write unit tests for `TaskLinkPreview.tsx`
    - Test: displays task details (slug, state, title, priority, type)
    - Test: "Open Task" button present
    - Test: handles loading state
  - [ ] 🟥 Create `TaskLinkPreview.tsx` component
  - [ ] 🟥 Verify tests pass
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 9: Click-to-preview behavior with tests (TDD)**
  - [ ] 🟥 Write unit tests for click handler logic
  - [ ] 🟥 Add click handler to task link decorations
  - [ ] 🟥 Implement floating popup positioning (use existing `createFloatingPopup` utility)
  - [ ] 🟥 Handle popup dismiss (click outside, Escape key)
  - [ ] 🟥 Verify tests pass
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 10: "Open Task" navigation**
  - [ ] 🟥 Wire "Open Task" button to navigate to task view
  - [ ] 🟥 Handle cross-SD task navigation if needed
  - [ ] 🟥 Add E2E test: click chip → preview appears → click "Open" → navigates
  - [ ] 🟥 Update PLAN.md

### Phase 5: Autocomplete

- [ ] 🟥 **Step 11: Task suggestion list with tests (TDD)**
  - [ ] 🟥 Write unit tests for `TaskSuggestionList.tsx`
    - Test: renders task results with slug, state, title
    - Test: keyboard navigation
    - Test: selection callback
  - [ ] 🟥 Create `TaskSuggestionList.tsx` component
  - [ ] 🟥 Verify tests pass
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 12: Autocomplete trigger with tests (TDD)**
  - [ ] 🟥 Write unit tests for suggestion matching (`[[T:` trigger detection)
  - [ ] 🟥 Add suggestion plugin to TaskLink extension
  - [ ] 🟥 Trigger on `[[T:` pattern
  - [ ] 🟥 Search tasks via `window.electronAPI.task.search()`
  - [ ] 🟥 Insert `[[T:PROJECT-abc]]` on selection
  - [ ] 🟥 Verify tests pass
  - [ ] 🟥 Add E2E test: type `[[T:`, select task, verify insertion
  - [ ] 🟥 Update PLAN.md

### Phase 6: Polish & Edge Cases

- [ ] 🟥 **Step 13: Handle edge cases**
  - [ ] 🟥 Handle ambiguous slug matches (show first match with warning indicator)
  - [ ] 🟥 Handle cross-SD task links
  - [ ] 🟥 Handle task link in same note as the task itself
  - [ ] 🟥 Add keyboard accessibility (Tab to focus, Enter to activate)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 14: Final E2E test suite**
  - [ ] 🟥 Consolidate and verify all E2E tests pass
  - [ ] 🟥 Run full CI suite
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 15: Update website documentation (if needed)**
  - [ ] 🟥 Decide if feature warrants addition to website/features/tasks-projects.md
  - [ ] 🟥 Add documentation if yes
  - [ ] 🟥 Update PLAN.md

---

## Deferred Items

(Items moved here only with user approval)

- None

---

## Design Compliance

### Documents Checked

- `ADR/testing/` - Using unit-tests (TDD) and e2e-playwright strategies
- `packages/shared/src/utils/link-extractor.ts` - Verified `[[T:slug]]` won't conflict with inter-note link patterns (colon not in UUID character classes)

### Verification

- Plan follows TDD: tests written before implementation for each step
- Plan follows existing `InterNoteLink.ts` patterns for decoration plugins
- Plan follows existing `TaskLink.tsx` patterns for task display
- No violations identified
