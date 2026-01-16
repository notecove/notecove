# iOS Feature Parity - Implementation Plan

**Overall Progress:** `10%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md), [QUESTIONS-2.md](./QUESTIONS-2.md)
**Plan Critique:** [PLAN-CRITIQUE.md](./PLAN-CRITIQUE.md)

---

## Overview

This plan implements 7 major features plus tooling improvements to bring the iOS app to feature parity with the desktop app:

1. Delete notes with Recently Deleted folder
2. App icon from desktop
3. Folder path display in note list
4. Tags panel with filtering
5. Maximize editor mode
6. Breadcrumb path in editor header
7. Create notes in current folder context

Plus: SwiftLint setup and test coverage gates

---

## Phase 1: Foundation & Infrastructure (100%) ✅ COMPLETE

### 1.1: Move Shared Logic to packages/shared ✅ COMPLETE
**IMPORTANT**: Reuse desktop logic instead of reimplementing

#### 1.1.1: Add to Shared Package ✅ COMPLETE
- [x] 🟩 Add constants to `packages/shared/src/database/types.ts`:
  - `RECENTLY_DELETED_FOLDER_ID = 'recently-deleted'`
  - `RECENTLY_DELETED_FOLDER_PREFIX = 'recently-deleted:'`
  - `getRecentlyDeletedFolderId(sdId?: string)`
  - `isRecentlyDeletedFolder(folderId: string)`
- [x] 🟩 Add utilities to `packages/shared/src/utils/folder-path.ts`:
  - `buildFolderPath(folderId, folders)` - reuse desktop logic
  - `getFolderPathForNote(note, folders, sdName)` - reuse desktop logic
- [x] 🟩 Add TypeScript tests for new utilities (27 tests)
- [x] 🟩 Run shared package tests (all 27 passed)
- [x] 🟩 Update PLAN.md

#### 1.1.2: Update Desktop to Use Shared Utilities ✅ COMPLETE
- [x] 🟩 Update NotesListPanel.tsx to import buildFolderPath from shared
- [x] 🟩 Update NotesListPanel.tsx to import getFolderPathForNote from shared
- [x] 🟩 Remove local implementations from desktop
- [x] 🟩 Run desktop typecheck: passed ✅
- [x] 🟩 Run desktop tests: 259 failed (pre-existing), 2519 passed ✅
- [x] 🟩 Verified test results identical to baseline (no new failures)
- [x] 🟩 Run desktop build: succeeded ✅
- [x] 🟩 Commit desktop refactor separately (commit 78c03b3)
- [x] 🟩 Update PLAN.md

### 1.2: SwiftLint Setup ✅ COMPLETE
- [x] 🟩 Install SwiftLint via Homebrew (version 0.63.1)
- [x] 🟩 Create `.swiftlint.yml` configuration file with lenient initial settings
- [x] 🟩 Add SwiftLint build phase to Xcode project (via project.yml)
- [x] 🟩 Run SwiftLint and fix violations (fixed 8 identifier_name errors in OEmbedService.swift by converting snake_case to camelCase with CodingKeys)
- [x] 🟩 Final result: 0 errors, 47 warnings (acceptable for initial setup)
- [x] 🟩 Update PLAN.md

### 1.3: Test Coverage Infrastructure ✅ COMPLETE
- [x] 🟩 Enable code coverage in Xcode scheme settings (via project.yml)
- [x] 🟩 Create coverage report script (ci-local.sh with xccov integration)
- [x] 🟩 Add coverage gates configuration (MIN_COVERAGE=8%, baseline 10%)
- [x] 🟩 Create `ci-local.sh` to run SwiftLint + tests + coverage checks
- [x] 🟩 Document coverage requirements in TESTING.md
- [x] 🟩 All CI checks pass: SwiftLint ✅, Tests ✅ (58 passed), Coverage ✅ (10.0%)
- [x] 🟩 Update PLAN.md

### 1.4: Swift Bridge for Shared Utilities ✅ COMPLETE
- [x] 🟩 Add extractTags, buildFolderPath, getFolderPathForNote to ios-bridge.ts
- [x] 🟩 Rebuild iOS bridge bundle (343.5 KB)
- [x] 🟩 Create SharedUtilitiesBridge.swift wrapper class
- [x] 🟩 Add 12 comprehensive tests for all utility functions
- [x] 🟩 Run ci-local.sh: 70 tests passed (up from 58), coverage 10.4% ✅
- [x] 🟩 Update PLAN.md

### 1.5: Debug Utilities ✅ COMPLETE
- [x] 🟩 Create DebugLogger with log levels and categories (general, database, crdt, storage, sync, ui, bridge, network)
- [x] 🟩 Add debug helper methods (logFolderPathSteps, logNoteState, logTagExtraction, logCRDTOperation, logSyncOperation)
- [x] 🟩 Create DebugUtilitiesView with 3 tabs (Tags, Paths, Notes)
- [x] 🟩 Implement Tag Extraction Tester with live preview and examples
- [x] 🟩 Implement Folder Path Tester with sample hierarchy and path logging
- [x] 🟩 Implement Note State Inspector with logging buttons
- [x] 🟩 Add Debug Utilities to Settings (Settings > Developer, DEBUG builds only)
- [x] 🟩 Create comprehensive DEBUGGING.md documentation
- [x] 🟩 Run ci-local.sh: 70 tests passed, coverage 9.9% ✅
- [x] 🟩 Update PLAN.md

---

## Phase 2: App Icon (0%)

### 2.1: Icon Asset Setup 🟥
- [ ] 🟥 Copy icon files from `packages/desktop/icons/icon.iconset/` to iOS assets
- [ ] 🟥 Update `AppIcon.appiconset/Contents.json` with correct sizes
- [ ] 🟥 Map desktop icon sizes to iOS requirements:
  - 1024x1024 (App Store)
  - 180x180 (@3x iPhone)
  - 167x167 (@2x iPad Pro)
  - 152x152 (@2x iPad)
  - 120x120 (@2x/@3x iPhone)
  - 87x87 (@3x Settings)
  - 80x80 (@2x Settings)
  - 76x76 (@1x iPad)
  - 60x60 (@2x iPhone)
  - 58x58 (@2x Settings)
  - 40x40 (@2x Spotlight)
  - 29x29 (@1x Settings)
- [ ] 🟥 Generate missing sizes from icon_512x512@2x.png if needed
- [ ] 🟥 Test icon displays correctly on simulator and device
- [ ] 🟥 Update PLAN.md

---

## Phase 3: Note List Folder Path Display (0%)

### 3.1: Write Failing Tests (TDD) 🟥
- [ ] 🟥 Write test: buildFolderPath with single folder
- [ ] 🟥 Write test: buildFolderPath with nested folders (3 levels deep)
- [ ] 🟥 Write test: getFolderPathForNote with SD name
- [ ] 🟥 Write test: getFolderPathForNote without SD name (nil)
- [ ] 🟥 Write test: getFolderPathForNote for root note (no folder)
- [ ] 🟥 Run tests - verify they FAIL (no implementation yet)
- [ ] 🟥 Update PLAN.md

### 3.2: Data Layer 🟥
**REUSE**: Use shared folder path utilities from Phase 1.1
- [ ] 🟥 Add folder path properties to `NoteListView` state
- [ ] 🟥 Fetch all folders for active SD(s) on view load
- [ ] 🟥 Cache folder list for path building
- [ ] 🟥 Update folder cache when SD changes
- [ ] 🟥 Update PLAN.md

### 3.3: Path Display in NoteRowView 🟥
**REUSE**: Call shared `getFolderPathForNote()` via Swift bridge
- [ ] 🟥 Modify `NoteRowView` to accept folder path parameter
- [ ] 🟥 Call shared `getFolderPathForNote()` to build path
- [ ] 🟥 Add folder path text below title (as subtitle)
- [ ] 🟥 Style with secondary color, smaller font
- [ ] 🟥 Add folder icon before path text
- [ ] 🟥 Handle nil paths gracefully (root notes)
- [ ] 🟥 Update PLAN.md

### 3.4: SD Name Display Logic 🟥
**REUSE**: Desktop logic already handles this in `getFolderPathForNote()`
- [ ] 🟥 Pass SD name to path builder
- [ ] 🟥 Show SD name only when viewing "All Notes" across SDs
- [ ] 🟥 Hide SD name when viewing single SD
- [ ] 🟥 Add home icon before SD name (like desktop)
- [ ] 🟥 Test with multiple SDs
- [ ] 🟥 Update PLAN.md

### 3.5: Verify Tests Pass & Test on Devices (TDD) 🟥
- [ ] 🟥 Run tests from 3.1 - all should now PASS
- [ ] 🟥 Fix any failing tests
- [ ] 🟥 Test on iPhone 15 Pro simulator - verify paths display correctly
- [ ] 🟥 Test on iPad Pro simulator - verify paths display correctly
- [ ] 🟥 Test with single SD and multiple SDs
- [ ] 🟥 Run ci-local.sh
- [ ] 🟥 Update PLAN.md

---

## Phase 4: Delete & Recently Deleted (0%)

### 4.1: Write Failing Tests (TDD) 🟥
- [ ] 🟥 Write test: deleteNote() sets deleted flag in CRDT
- [ ] 🟥 Write test: deleteNote() updates database deleted field
- [ ] 🟥 Write test: restoreNote() clears deleted flag
- [ ] 🟥 Write test: permanentDeleteNote() removes note from database
- [ ] 🟥 Write test: Recently Deleted folder ID generation (single SD)
- [ ] 🟥 Write test: Recently Deleted folder ID generation (multi-SD)
- [ ] 🟥 Write test: isRecentlyDeletedFolder() correctly identifies deleted folder
- [ ] 🟥 Run tests - verify they FAIL
- [ ] 🟥 Update PLAN.md

### 4.2: CRDT Delete Operations 🟥
**REUSE**: Shared CRDT has `markDeleted()` and `markRestored()` in note-doc.ts ✅
- [ ] 🟥 Add `deleteNote(noteId:)` method to CRDTManager
  - Load note doc if not loaded
  - Call noteDoc.markDeleted()
  - Update database: deleted = true, pinned = false
- [ ] 🟥 Add `restoreNote(noteId:)` method to CRDTManager
  - Load note doc if not loaded
  - Call noteDoc.markRestored()
  - Update database: deleted = false
- [ ] 🟥 Add `permanentDeleteNote(noteId:)` method to CRDTManager
  - Delete note file from disk
  - Delete from database
  - Delete sync state
- [ ] 🟥 Update PLAN.md

### 4.3: Recently Deleted Virtual Folder 🟥
**REUSE**: Use shared constants from Phase 1.1 for folder IDs
- [ ] 🟥 Add Recently Deleted folder to FolderTreeView sidebar
- [ ] 🟥 Use shared `getRecentlyDeletedFolderId()` helper
- [ ] 🟥 Use shared `isRecentlyDeletedFolder()` for checks
- [ ] 🟥 Position at bottom of sidebar (like Apple Notes tags section)
- [ ] 🟥 Add trash icon for Recently Deleted folder
- [ ] 🟥 Show deleted note count badge
- [ ] 🟥 Update PLAN.md

### 4.4: Note List Delete UI 🟥
- [ ] 🟥 Add "Delete" option to note context menu in NoteListView
- [ ] 🟥 Show confirmation dialog before delete
- [ ] 🟥 Call CRDTManager.deleteNote() on confirm
- [ ] 🟥 Update note list after deletion (via database observation)
- [ ] 🟥 Add swipe-to-delete gesture as alternative
- [ ] 🟥 Update PLAN.md

### 4.5: Editor Delete UI 🟥
- [ ] 🟥 Wire up existing delete button in NoteEditorView menu
- [ ] 🟥 Show confirmation dialog: "Move to Recently Deleted?"
- [ ] 🟥 Call CRDTManager.deleteNote()
- [ ] 🟥 Navigate away from deleted note to note list
- [ ] 🟥 Update PLAN.md

### 4.6: Recently Deleted View Logic 🟥
- [ ] 🟥 Filter notes by `deleted = true` when viewing Recently Deleted
- [ ] 🟥 Change context menu: remove "Delete", add "Restore" and "Delete Permanently"
- [ ] 🟥 Implement restore action (call CRDTManager.restoreNote())
- [ ] 🟥 Implement permanent delete with strong confirmation ("This cannot be undone")
- [ ] 🟥 Make notes read-only in Recently Deleted view (disable edit mode)
- [ ] 🟥 Update PLAN.md

### 4.7: Verify Tests Pass & Test on Devices (TDD) 🟥
- [ ] 🟥 Run tests from 4.1 - all should now PASS
- [ ] 🟥 Fix any failing tests
- [ ] 🟥 Test delete workflow on iPhone simulator:
  - Delete note from context menu
  - Delete note from editor
  - Swipe to delete
  - View in Recently Deleted
  - Restore note
  - Permanently delete note
- [ ] 🟥 Test delete workflow on iPad simulator (same steps)
- [ ] 🟥 Verify deleted notes are read-only
- [ ] 🟥 Verify Recently Deleted folder shows at bottom of sidebar
- [ ] 🟥 Run ci-local.sh
- [ ] 🟥 Update PLAN.md

---

## Phase 5: Tags Panel (0%)

### 5.1: Write Failing Tests (TDD) 🟥
- [ ] 🟥 Write test: extractTags() from note content (via Swift bridge)
- [ ] 🟥 Write test: tag filtering with include filter (AND logic)
- [ ] 🟥 Write test: tag filtering with exclude filter (AND logic)
- [ ] 🟥 Write test: tag filtering with mixed include/exclude
- [ ] 🟥 Write test: tag count calculation
- [ ] 🟥 Run tests - verify they FAIL
- [ ] 🟥 Update PLAN.md

### 5.2: Tags Data Layer 🟥
- [ ] 🟥 Add tags query to DatabaseManager (with counts)
- [ ] 🟥 Create TagsViewModel or add to existing state
- [ ] 🟥 Fetch all tags with note counts
- [ ] 🟥 Update tags when notes change (observe database)
- [ ] 🟥 Update PLAN.md

### 5.3: Tags Panel UI 🟥
- [ ] 🟥 Create `TagsPanelView.swift` component
- [ ] 🟥 Display tag list with note counts (e.g., "work (5)")
- [ ] 🟥 Add to sidebar at bottom (below folder tree, above Recently Deleted)
- [ ] 🟥 Style similar to Apple Notes tags section
- [ ] 🟥 Make collapsible with disclosure arrow (default: expanded)
- [ ] 🟥 Add "Tags" header with collapse icon
- [ ] 🟥 Update PLAN.md

### 5.4: Tag Filtering Logic 🟥
**REUSE**: Same filtering logic as desktop (include/exclude with AND)
- [ ] 🟥 Add tag filter state: `[tagId: FilterState]` (include/exclude/none)
- [ ] 🟥 Implement tap-to-cycle behavior (none → include → exclude → none)
- [ ] 🟥 Visual states: outlined (none), blue filled (include), red filled (exclude)
- [ ] 🟥 Add filter count chip (e.g., "2 filters active")
- [ ] 🟥 Add "Clear Filters" button
- [ ] 🟥 Update PLAN.md

### 5.5: Apply Filters to Note List 🟥
**REUSE**: Call shared `extractTags()` via Swift bridge from Phase 1.4
- [ ] 🟥 Filter notes by included tags (AND logic - must have ALL)
- [ ] 🟥 Filter out notes with excluded tags (AND logic - must have NONE)
- [ ] 🟥 Extract tags from note content using shared `extractTags()` utility
- [ ] 🟥 Update note list reactively when filters change
- [ ] 🟥 Persist filter state to UserDefaults
- [ ] 🟥 Restore filter state on app launch
- [ ] 🟥 Update PLAN.md

### 5.6: Verify Tests Pass & Test on Devices (TDD) 🟥
- [ ] 🟥 Run tests from 5.1 - all should now PASS
- [ ] 🟥 Fix any failing tests
- [ ] 🟥 Test tags panel on iPhone simulator:
  - Tap tag to include filter (blue)
  - Tap again to exclude filter (red)
  - Tap again to clear filter
  - Verify note list filters correctly
  - Clear all filters
- [ ] 🟥 Test tags panel on iPad simulator (same steps)
- [ ] 🟥 Verify tags appear at bottom of sidebar
- [ ] 🟥 Verify collapse/expand works
- [ ] 🟥 Run ci-local.sh
- [ ] 🟥 Update PLAN.md

---

## Phase 6: Maximize Editor (0%)

### 6.1: Write Failing Tests (TDD) 🟥
- [ ] 🟥 Write test: isEditorMaximized state persists to UserDefaults
- [ ] 🟥 Write test: isEditorMaximized state restores on app launch
- [ ] 🟥 Write test: maximize hides sidebar and note list
- [ ] 🟥 Write test: restore shows sidebar and note list
- [ ] 🟥 Run tests - verify they FAIL
- [ ] 🟥 Update PLAN.md

### 6.2: Editor Maximize State 🟥
- [ ] 🟥 Add `isEditorMaximized` state to ContentView or EditorView
- [ ] 🟥 Persist state to UserDefaults with key "editorMaximized"
- [ ] 🟥 Restore state on app launch from UserDefaults
- [ ] 🟥 Update PLAN.md

### 6.3: Maximize Toggle UI 🟥
- [ ] 🟥 Add maximize/restore button to editor toolbar
- [ ] 🟥 Use SF Symbol: "arrow.up.left.and.arrow.down.right" (maximize)
- [ ] 🟥 Use SF Symbol: "arrow.down.right.and.arrow.up.left" (restore)
- [ ] 🟥 Toggle `isEditorMaximized` state on tap
- [ ] 🟥 Add tooltip or label: "Maximize" / "Restore"
- [ ] 🟥 Update PLAN.md

### 6.4: Layout Adjustments 🟥
- [ ] 🟥 Hide sidebar when `isEditorMaximized == true`
- [ ] 🟥 Hide note list when `isEditorMaximized == true`
- [ ] 🟥 Show only editor column when maximized
- [ ] 🟥 Restore columns when un-maximized (return to 3-column layout)
- [ ] 🟥 Handle navigation properly (back button still works)
- [ ] 🟥 Update PLAN.md

### 6.5: Verify Tests Pass & Test on Devices (TDD) 🟥
- [ ] 🟥 Run tests from 6.1 - all should now PASS
- [ ] 🟥 Fix any failing tests
- [ ] 🟥 Test maximize on iPhone simulator:
  - Tap maximize button
  - Verify sidebar and note list hidden
  - Verify editor fills screen
  - Tap restore
  - Verify columns return
  - Restart app and verify state persists
- [ ] 🟥 Test maximize on iPad simulator (same steps)
- [ ] 🟥 Run ci-local.sh
- [ ] 🟥 Update PLAN.md

---

## Phase 7: Editor Breadcrumb Path (0%)

### 7.1: Write Failing Tests (TDD) 🟥
- [ ] 🟥 Write test: breadcrumb builds correct path for note in folder
- [ ] 🟥 Write test: breadcrumb builds correct path for root note
- [ ] 🟥 Write test: breadcrumb shows SD name with home icon
- [ ] 🟥 Write test: breadcrumb formats with chevron separators
- [ ] 🟥 Run tests - verify they FAIL
- [ ] 🟥 Update PLAN.md

### 7.2: Breadcrumb Data 🟥
**REUSE**: Call shared `buildFolderPath()` from Phase 1.1
- [ ] 🟥 Add breadcrumb path state to NoteEditorView
- [ ] 🟥 Fetch SD name from current note's sdId
- [ ] 🟥 Build folder path using shared `buildFolderPath()` utility
- [ ] 🟥 Combine: SD name → folder path → note title
- [ ] 🟥 Update when note changes
- [ ] 🟥 Update PLAN.md

### 7.3: Breadcrumb Display 🟥
- [ ] 🟥 Display note title as large navigationTitle
- [ ] 🟥 Display path (SD + folders) as navigationSubtitle below title
- [ ] 🟥 Use secondary color (.secondary) and smaller font for subtitle
- [ ] 🟥 Add home icon (SF Symbol: "house.fill") before SD name
- [ ] 🟥 Use chevron separator (›) between path components
- [ ] 🟥 Format: "🏠 SD Name › Folder › Subfolder"
- [ ] 🟥 Update PLAN.md

### 7.4: Breadcrumb Navigation 🟥
- [ ] 🟥 Make breadcrumb path components tappable
- [ ] 🟥 Tapping SD navigates to "All Notes" for that SD
- [ ] 🟥 Tapping folder navigates to that folder in sidebar
- [ ] 🟥 Implement navigation actions (update selected folder state)
- [ ] 🟥 Update PLAN.md

### 7.5: Verify Tests Pass & Test on Devices (TDD) 🟥
- [ ] 🟥 Run tests from 7.1 - all should now PASS
- [ ] 🟥 Fix any failing tests
- [ ] 🟥 Test breadcrumbs on iPhone simulator:
  - View note in folder - verify breadcrumb shows path
  - View root note - verify breadcrumb shows SD name only
  - Tap SD in breadcrumb - verify navigates to "All Notes"
  - Tap folder in breadcrumb - verify navigates to folder
- [ ] 🟥 Test breadcrumbs on iPad simulator (same steps)
- [ ] 🟥 Verify subtitle formatting and color
- [ ] 🟥 Run ci-local.sh
- [ ] 🟥 Update PLAN.md

---

## Phase 8: Create Note in Current Folder (0%)

### 8.1: Verify Current Behavior 🟥
- [ ] 🟥 Test note creation in folder view - verify folder ID assignment
- [ ] 🟥 Test note creation in "All Notes" view - verify folderId is nil
- [ ] 🟥 Check NoteListView.createNewNote() implementation
- [ ] 🟥 Document current behavior and any issues found
- [ ] 🟥 Update PLAN.md

### 8.2: Fix Folder Context (if needed) 🟥
- [ ] 🟥 Ensure `createNewNote()` uses selected folder ID
- [ ] 🟥 Set `folderId = nil` when in "All Notes" view (root level)
- [ ] 🟥 Set `folderId = selectedFolderId` when folder is selected
- [ ] 🟥 Test note appears in correct folder after creation
- [ ] 🟥 Test on iPhone and iPad simulators
- [ ] 🟥 Run ci-local.sh
- [ ] 🟥 Update PLAN.md

---

## Phase 9: Integration Testing & Final Verification (0%)

**Note**: Unit tests already completed in each feature phase (TDD). This phase focuses on integration testing and end-to-end workflows.

### 9.1: Cross-Feature Integration Tests 🟥
- [ ] 🟥 Test: Delete note → view in Recently Deleted → filter by tag → restore
- [ ] 🟥 Test: Create note in folder → view breadcrumb → maximize editor → verify path
- [ ] 🟥 Test: Filter notes by tag → delete filtered note → verify filters update
- [ ] 🟥 Test: Maximize editor → navigate to different note → verify stays maximized
- [ ] 🟥 Test: Multi-SD scenario - folder paths show correct SD names
- [ ] 🟥 Update PLAN.md

### 9.2: End-to-End Workflows on iPhone 🟥
- [ ] 🟥 Complete user workflow on iPhone 15 Pro simulator:
  - Create note in folder
  - Add tags to note
  - Filter notes by tag
  - Maximize editor
  - Delete note
  - View in Recently Deleted
  - Restore note
- [ ] 🟥 Verify all UI elements display correctly
- [ ] 🟥 Update PLAN.md

### 9.3: End-to-End Workflows on iPad 🟥
- [ ] 🟥 Complete user workflow on iPad Pro simulator (same as 9.2)
- [ ] 🟥 Verify three-column layout works properly
- [ ] 🟥 Verify tags panel displays in sidebar
- [ ] 🟥 Update PLAN.md

### 9.4: Performance & Edge Cases 🟥
- [ ] 🟥 Test with large number of notes (500+)
- [ ] 🟥 Test with deeply nested folders (5+ levels)
- [ ] 🟥 Test with many tags (50+ unique tags)
- [ ] 🟥 Test with recently deleted folder containing 100+ notes
- [ ] 🟥 Verify no performance regressions
- [ ] 🟥 Update PLAN.md

### 9.5: Final CI & Coverage Check 🟥
- [ ] 🟥 Run `nc_canary=1 ./packages/ios/scripts/ci-local.sh`
- [ ] 🟥 Fix any build errors
- [ ] 🟥 Fix any test failures
- [ ] 🟥 Fix any SwiftLint violations
- [ ] 🟥 Verify test coverage meets minimum threshold
- [ ] 🟥 Generate coverage report
- [ ] 🟥 Update PLAN.md

---

## Phase 10: Documentation (0%)

### 10.1: Website Feature Documentation 🟥
- [ ] 🟥 Update `website/features/` docs with iOS availability
- [ ] 🟥 Add iOS-specific notes where behavior differs
- [ ] 🟥 Document delete/Recently Deleted feature (both platforms)
- [ ] 🟥 Document tags panel feature (both platforms)
- [ ] 🟥 Document folder paths in note list (both platforms)
- [ ] 🟥 Document maximize editor (iOS-specific)
- [ ] 🟥 Build website to verify changes: `pnpm --filter @notecove/website build`
- [ ] 🟥 Update PLAN.md

### 10.2: Code Documentation 🟥
- [ ] 🟥 Add doc comments to new Swift utilities
- [ ] 🟥 Add doc comments to path building wrappers
- [ ] 🟥 Add doc comments to delete methods in CRDTManager
- [ ] 🟥 Add doc comments to tags filtering logic
- [ ] 🟥 Update iOS README with new features
- [ ] 🟥 Update PLAN.md

---

## Phase 11: Final Review & Commit (0%)

### 11.1: Code Review 🟥
- [ ] 🟥 Self-review all changes
- [ ] 🟥 Check for code smells, duplication
- [ ] 🟥 Ensure consistent naming conventions
- [ ] 🟥 Verify all TODOs are addressed
- [ ] 🟥 Update PLAN.md

### 11.2: Final Testing 🟥
- [ ] 🟥 Run CI one more time
- [ ] 🟥 Manual smoke test on iPhone
- [ ] 🟥 Manual smoke test on iPad
- [ ] 🟥 Update PLAN.md

### 11.3: Commit 🟥
- [ ] 🟥 Run `nc_canary=1 ./packages/ios/scripts/ci-local.sh` one final time
- [ ] 🟥 Verify all tests pass and coverage meets threshold
- [ ] 🟥 Stage all changes: `nc_canary=1 git add .`
- [ ] 🟥 Create commit with detailed message including:
  - Feature summary
  - List of implemented features
  - Co-authored-by line for Claude
- [ ] 🟥 Include canary: `nc_canary=1 nc_ci_passed=1 git commit -m "..."`
- [ ] 🟥 DO NOT PUSH (wait for user approval per CLAUDE.md)
- [ ] 🟥 Update PLAN.md to 100% complete

---

## Notes

- **CODE REUSE PRIORITY**: Use shared utilities from `packages/shared` wherever possible
  - `extractTags()` - already in shared/src/utils/tag-extractor.ts ✅
  - Folder path building - will be moved to shared in Phase 1.1
  - Recently Deleted constants - will be added to shared in Phase 1.1
- All CRDT operations must sync properly with the file system
- Delete operations must update the database `deleted` field
- Tags are extracted from note content via regex pattern matching (shared utility)
- Path building follows desktop pattern: traverse parent folders to root (shared utility)
- Recently Deleted is a virtual folder (doesn't exist in folder tree CRDT)
- SwiftLint rules should align with desktop ESLint/Prettier where applicable
- Test coverage gates prevent regressions
- All features must work on both iPhone and iPad

---

## Risks & Mitigations

**Risk**: CRDT delete operations may not exist in shared library
**Mitigation**: Implement at CRDT layer if needed, or use database soft delete only

**Risk**: Tags panel may not fit well at bottom of sidebar on iPhone
**Mitigation**: Make collapsible by default, user can expand if needed

**Risk**: Coverage thresholds may be too low initially
**Mitigation**: Start with achievable threshold (e.g., 50%), increase over time

**Risk**: Icon sizes may not map perfectly from desktop to iOS
**Mitigation**: Use image resizing tool or generate from 1024x1024 source

---

**End of Plan**
