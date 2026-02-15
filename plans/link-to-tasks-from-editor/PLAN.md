# Task Link Feature Implementation Plan

**Overall Progress:** `100%` (15/15 steps)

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

### Phase 1: Core Pattern & Minimal Working Decoration ✅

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

### Phase 2: Task Data Fetching & Display ✅

- [x] 🟩 **Step 3: Task chip rendering (integrated into TaskLink.ts)**
  - [x] 🟩 Chip rendering implemented inline in decoration widget factory
  - [x] 🟩 Displays: shortSlug | stateName | title
  - [x] 🟩 Loading state shows "slug..."
  - [x] 🟩 Broken/deleted state shows "slug (deleted)"
  - [x] 🟩 State color applied via CSS custom property

- [x] 🟩 **Step 4: Task data fetching & caching**
  - [x] 🟩 Async fetch via `window.electronAPI.task.getBySlug()`
  - [x] 🟩 Task data cache (`taskCache` Map)
  - [x] 🟩 Broken task cache (`brokenTaskCache` Set)
  - [x] 🟩 Loading state cache (`loadingCache` Set)
  - [x] 🟩 Pending fetches tracking to avoid duplicates
  - [x] 🟩 `clearTaskLinkCache()` for cleanup

- [x] 🟩 **Step 5: Chip styles**
  - [x] 🟩 `.task-link` styles (bordered pill with state color accent)
  - [x] 🟩 `.task-link-broken` styles (error state)
  - [x] 🟩 `.task-link-loading` styles
  - [x] 🟩 `.task-link-hidden` styles (hide raw syntax)

### Phase 3: Live Updates ✅

- [x] 🟩 **Step 6: Live updates**
  - [x] 🟩 Subscribe to `window.electronAPI.task.onUpdated()` - updates cache and re-renders
  - [x] 🟩 Subscribe to `window.electronAPI.task.onDeleted()` - marks as broken
  - [x] 🟩 Dispatch `forceTaskLinkDecoration` transaction on cache update
  - [x] 🟩 Cleanup subscriptions on plugin destroy

- [ ] 🟥 **Step 7: E2E tests for task links**
  - [ ] 🟥 Create `packages/desktop/e2e/task-links.spec.ts`
  - [ ] 🟥 Test: Create task, type `[[T:slug]]` in note, verify chip renders
  - [ ] 🟥 Test: Update task state, verify chip updates
  - [ ] 🟥 Test: Delete task, verify broken link styling

### Phase 4: Preview Popup ✅

- [x] 🟩 **Step 8: TaskLinkPreviewCard component with tests**
  - [x] 🟩 Created `TaskLinkPreviewCard.tsx` with 17 unit tests
  - [x] 🟩 Displays: slug, state badge, title, priority, type, content preview
  - [x] 🟩 Shows subtask count and blocker warning
  - [x] 🟩 "Open Task" button (disabled when task is null)
  - [x] 🟩 Loading and error states

- [x] 🟩 **Step 9: Click-to-preview behavior**
  - [x] 🟩 Created `useTaskLinkPreview.tsx` hook
  - [x] 🟩 `dispatchTaskLinkClick()` custom event from TaskLink.ts
  - [x] 🟩 Floating popup using `createFloatingPopup` utility
  - [x] 🟩 Dismiss on Escape key or click outside
  - [x] 🟩 Toggle behavior (click same link closes popup)

- [x] 🟩 **Step 10: "Open Task" navigation**
  - [x] 🟩 Added `onTaskClick` prop to EditorPanel and TipTapEditor
  - [x] 🟩 Clicking "Open Task" selects task in current view (like clicking in notes list)
  - [x] 🟩 Fallback: `project.openWindowWithTask()` IPC for cross-project navigation
  - [x] 🟩 Added `project:selectTask` event for cross-window task selection
  - [x] 🟩 Notes list preview cleans up `[[T:...]]` syntax via `extractSnippet()`

### Phase 5: Autocomplete ✅

- [x] 🟩 **Step 11: Task suggestion list with tests (TDD)**
  - [x] 🟩 Write unit tests for `TaskSuggestionList.tsx` (16 tests)
    - Test: renders task results with slug, state, title
    - Test: keyboard navigation (up/down arrows, wrap around)
    - Test: selection callback on Enter/click
    - Test: selection reset when items change
  - [x] 🟩 Create `TaskSuggestionList.tsx` component
  - [x] 🟩 Verify tests pass

- [x] 🟩 **Step 12: Autocomplete trigger with tests (TDD)**
  - [x] 🟩 Write unit tests for `findTaskLinkMatch()` trigger detection (11 tests)
    - Test: matches `[[T:` and `[[t:` patterns
    - Test: includes query text after trigger
    - Test: returns correct range for replacement
    - Test: non-matches (no T:, completed links, etc.)
  - [x] 🟩 Add suggestion plugin to TaskLink extension (follow InterNoteLink pattern)
  - [x] 🟩 Trigger popup on `[[T:` pattern via `findTaskLinkMatch()`
  - [x] 🟩 Search tasks via `window.electronAPI.task.search(query)`
  - [x] 🟩 Insert `[[T:PROJECT-abc]]` on selection
  - [x] 🟩 Verify tests pass (18 tests in TaskLink.test.ts)

### Phase 6: Polish & Edge Cases

- [x] 🟩 **Step 13: Handle edge cases**
  - [x] 🟩 Handle ambiguous slug matches - autocomplete shows multiple matching tasks
  - [x] 🟩 Handle cross-SD task links - search API queries across all SDs via database
  - [x] 🟩 Add keyboard accessibility (Tab to focus chip, Enter/Space to open preview)
  - [x] 🟩 Added tests for tabindex and role attributes (2 new tests)

- [x] 🟩 **Step 14: E2E test suite**
  - [x] 🟩 Create `packages/desktop/e2e/task-links.spec.ts`
  - [x] 🟩 Test: chip rendering with correct data (task-link class, shows slug/state/title)
  - [x] 🟩 Test: broken link styling for deleted tasks (task-link-broken class)
  - [x] 🟩 Test: autocomplete on `[[T:` trigger (shows suggestions, inserts on Enter)
  - [x] 🟩 Test: preview popup on click (Open Task button visible)
  - [x] 🟩 Test: Escape closes autocomplete and preview
  - [x] 🟩 Test: live updates when task state changes

- [x] 🟩 **Step 15: Documentation**
  - [x] 🟩 Added "Task Links in Notes" section to `website/features/tasks-projects.md`
  - [x] 🟩 Documents syntax, autocomplete, preview popup, live updates, keyboard accessibility
  - [x] 🟩 Updated Task Slugs section to reference new documentation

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
