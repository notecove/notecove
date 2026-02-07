# Refactoring Large Files - Analysis & Questions

## Current State (Updated)

| File                      | Current Lines | Package | Category              |
| ------------------------- | ------------- | ------- | --------------------- |
| `ios-editor.ts`           | 5,317         | shared  | TipTap editor for iOS |
| `ios-bridge.ts`           | 3,216         | shared  | JavaScriptCore bridge |
| `CRDTManager.swift`       | 3,154         | ios     | CRDT operations       |
| `NoteEditorView.swift`    | 2,566         | ios     | SwiftUI editor view   |
| `NotesListPanel.test.tsx` | 2,364         | desktop | Test file             |
| `NotesListPanel.tsx`      | 2,004         | desktop | Notes list component  |
| `database.test.ts`        | 1,973         | desktop | Test file             |
| `crdt-manager.ts`         | 1,963         | desktop | CRDT operations       |
| `FolderTree.tsx`          | 1,957         | desktop | Folder tree component |
| `electron.d.ts`           | 1,936         | desktop | Type definitions      |

## File Analysis & Proposed Splits

### 1. `ios-editor.ts` (5,317 lines)

**Purpose:** Standalone TipTap editor for iOS WKWebView with many inline extensions.

**Current Structure:**

- Multiple TipTap extensions defined inline (iOSInterNoteLink, iOSHashtag, iOSLinkAutocomplete, iOSAtMention, iOSMentionNode, iOSEmojiSuggestion, and more)
- Editor setup and message handling with Swift
- Autocomplete popup logic

**Proposed Split:**

- `extensions/ios-inter-note-link.ts` - Inter-note link decoration and navigation
- `extensions/ios-hashtag.ts` - Hashtag styling extension
- `extensions/ios-link-autocomplete.ts` - [[link]] autocomplete popup
- `extensions/ios-mention.ts` - @mention autocomplete
- `extensions/ios-emoji-suggestion.ts` - Emoji autocomplete
- `ios-editor.ts` - Editor setup, composition, and Swift message handling

---

### 2. `ios-bridge.ts` (3,216 lines)

**Purpose:** JavaScriptCore bridge exposing NoteCoveBridge to Swift.

**Current Structure:**

- Single large bridge object with methods for notes, folders, projects, comments, polling
- File I/O wrappers
- Serialization helpers (base64, comment serialization)

**Proposed Split:**

- `ios-bridge/note-operations.ts` - Note CRDT operations
- `ios-bridge/folder-operations.ts` - Folder tree operations
- `ios-bridge/project-operations.ts` - Projects CRDT operations
- `ios-bridge/comment-operations.ts` - Comment thread/reply operations
- `ios-bridge/utils.ts` - Base64, serialization, file I/O helpers
- `ios-bridge/index.ts` - Bridge object composition

---

### 3. `CRDTManager.swift` (3,154 lines)

**Purpose:** CRDT operations using JavaScriptCore on iOS.

**Current Structure:**

- Single `CRDTManager` class with many methods
- Handles notes, folders, projects, tasks, comments, snapshots
- File I/O, log file handling, sync operations

**Proposed Split (using Swift extensions):**

- `CRDTManager.swift` - Core class, initialization, bridge setup
- `CRDTManager+Notes.swift` - Note operations (load, save, close, update)
- `CRDTManager+Folders.swift` - Folder tree operations
- `CRDTManager+Tasks.swift` - Task-specific operations
- `CRDTManager+Comments.swift` - Comment thread operations
- `CRDTManager+FileIO.swift` - Log file handling, snapshots

---

### 4. `NoteEditorView.swift` (2,566 lines)

**Purpose:** SwiftUI note viewer/editor using WKWebView with TipTap.

**Current Structure:**

- Main `NoteEditorView` struct with many @State properties
- Nested `TipTapWebView` UIViewRepresentable with `Coordinator` class
- Helper structs: PlaceholderEditorView, ReadOnlyNoteWebView

**Proposed Split:**

- `NoteEditorView.swift` - Main view, state, navigation
- `TipTapWebView.swift` - WKWebView wrapper and Coordinator
- `ReadOnlyNoteWebView.swift` - Read-only HTML view
- `NoteEditorView+Handlers.swift` - Message handling extension

---

### 5. `NotesListPanel.test.tsx` (2,364 lines)

**Purpose:** Test suite for NotesListPanel component.

**Current Structure:**

- Single file with describe blocks for: basic rendering, note operations, folder selection, SD deletion, note move handling, task integration, date filter, search preservation

**Proposed Split:**

- `__tests__/NotesListPanel.test.tsx` - Basic rendering, note operations
- `__tests__/NotesListPanel-folders.test.tsx` - Folder selection, SD operations
- `__tests__/NotesListPanel-tasks.test.tsx` - Task integration
- `__tests__/NotesListPanel-filters.test.tsx` - Date filter, search
- `__tests__/NotesListPanel-utils.ts` - Shared test setup, mocks

---

### 6. `NotesListPanel.tsx` (2,004 lines)

**Purpose:** Notes/tasks list panel component.

**Current Structure:**

- Large React component with many handlers, dialogs, state
- Contains filtering, context menus, multi-select, drag-drop, export

**Proposed Split:**

- `NotesListPanel.tsx` - Main component, composition
- `NotesListContextMenu.tsx` - Context menu component
- `hooks/useNotesListFiltering.ts` - Filter logic hook
- `hooks/useNotesListSelection.ts` - Multi-select logic
- `NotesListPanel-dialogs.tsx` - Dialog components

---

### 7. `database.test.ts` (1,973 lines)

**Purpose:** Comprehensive test suite for SQLiteDatabase.

**Current Structure:**

- Test groups: Schema, Note cache, Folder cache, Tags, App state, Users, FTS5 search, Transactions, Storage Directories, Note Counts, Links, Sync State, Profile Presence Cache, Image Cache

**Proposed Split:**

- `__tests__/database-notes.test.ts` - Note cache, links
- `__tests__/database-folders.test.ts` - Folder cache, tags
- `__tests__/database-search.test.ts` - FTS5 search
- `__tests__/database-sync.test.ts` - Sync state, profile presence
- `__tests__/database-schema.test.ts` - Schema, transactions, app state

---

### 8. `crdt-manager.ts` (1,963 lines, Desktop)

**Purpose:** Core CRDT management for desktop Electron.

**Current Structure:**

- `CRDTManagerImpl` class implementing `CRDTManager`
- Document loading/unloading, update application, sync events, snapshots
- Note, folder, and project operations

**Proposed Split:**

- `crdt-manager.ts` - Core class, initialization
- `crdt-note-operations.ts` - Note load/save/sync
- `crdt-folder-operations.ts` - Folder tree operations
- `crdt-project-operations.ts` - Project operations
- `crdt-snapshot-manager.ts` - Snapshot management

---

### 9. `FolderTree.tsx` (1,957 lines)

**Purpose:** Folder tree component with drag-drop.

**Current Structure:**

- Single large component with tree rendering, drag-drop, context menus, dialogs
- Complex state management

**Proposed Split:**

- `FolderTree.tsx` - Main component, tree setup
- `FolderTreeNode.tsx` - Individual node rendering
- `FolderContextMenu.tsx` - Context menu component
- `hooks/useFolderDragDrop.ts` - Drag-drop logic
- `FolderTree-dialogs.tsx` - Rename/delete dialogs

---

### 10. `electron.d.ts` (1,936 lines)

**Purpose:** TypeScript type definitions for window.electronAPI.

**Current Structure:**

- Single `ElectronAPI` interface with all IPC method signatures
- Some types already extracted to `./electron/` subdirectory

**Proposed Split:**

- `types/electron/note-api.d.ts` - Note operations types
- `types/electron/folder-api.d.ts` - Folder operations types
- `types/electron/sync-api.d.ts` - Sync operations types
- `types/electron/media-api.d.ts` - Image, thumbnail types
- `types/electron/index.d.ts` - Main interface composition

---

## Questions

### Q1: Target Line Count?

What's the preferred maximum line count per file?

- **A: ~500 lines** (aggressive, more files)
- **B: ~750 lines** (moderate)
- **C: ~1000 lines** (minimal, just fix worst offenders)

**My recommendation:** B (~750 lines) - balances organization with avoiding excessive fragmentation.

agree with B

### Q2: Test File Strategy?

For test files (database.test.ts, NotesListPanel.test.tsx), should we:

- **A:** Split into multiple smaller test files
- **B:** Keep as single files but organize with better internal structure
- **C:** Only split if they exceed 1500 lines

**My recommendation:** A - Split by functionality for easier navigation and parallel test running.

A agree

### Q3: iOS/Swift Pattern?

For Swift files, should we:

- **A:** Use Swift extensions in separate files (idiomatic Swift)
- **B:** Use Swift extensions in same file
- **C:** Split into separate classes

**My recommendation:** A - Extensions in separate files is the common Swift pattern.

A agree

### Q4: Shared Package Directory Structure?

For ios-bridge.ts and ios-editor.ts, should we:

- **A:** Create subdirectories (ios-bridge/, ios-editor/) with index.ts
- **B:** Keep flat with naming convention (ios-bridge-notes.ts)
- **C:** Current structure with inline modules

**My recommendation:** A - Subdirectories provide clearer organization.

## A

## Verification Strategy

### Pre-Refactoring

1. Run full test suite and capture results
2. Record current file sizes and line counts
3. Document any known flaky tests

### During Refactoring

1. Refactor one file/module at a time
2. Run relevant tests after each change
3. Ensure imports/exports are correct

### Post-Refactoring

1. Run full test suite - all tests must pass
2. Verify no circular dependencies introduced
3. Verify builds succeed for all packages
4. Check line counts are within target
5. Code review for unintended behavioral changes

### Test Commands

```bash
# Desktop tests
cd packages/desktop && pnpm test

# Shared package tests
cd packages/shared && pnpm test

# iOS build verification
cd packages/ios && xcodebuild -scheme NoteCove -configuration Debug -sdk iphonesimulator

# TypeScript type checking
pnpm typecheck

# Linting
pnpm lint
```

---

## Relevant ADRs

- `ADR/storage/format-design.md` - CRDT file handling
- `ADR/storage/yjs-sync-architecture.md` - CRDT sync understanding
- `ADR/integration/ipc-protocol.md` - For electron.d.ts patterns
- `ADR/testing/unit-tests.md` - Test organization

---

Awaiting answers to Q1-Q4 before creating detailed PLAN.md.
