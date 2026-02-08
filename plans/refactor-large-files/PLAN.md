# Refactoring Large Files - Implementation Plan

## Goal

Refactor 10 large files (1,936 - 5,317 lines) to be under ~750 lines each.

## Design Decisions (from Q&A)

- **Target:** ~750 lines per file
- **Test files:** Split into multiple smaller files (A)
- **Swift:** Use extensions in separate files (A)
- **Shared package:** Create subdirectories with index.ts (A)

---

## Phase 1: Shared Package (Highest Priority - Largest Files)

### 1.1 ios-editor.ts (5,317 lines → ~8 files)

**Create directory structure:**

```
packages/shared/src/ios-editor/
├── index.ts                    # Main editor setup, NoteCoveEditor global
├── extensions/
│   ├── index.ts                # Re-exports all extensions
│   ├── inter-note-link.ts      # iOSInterNoteLink extension (~300 lines)
│   ├── hashtag.ts              # iOSHashtag extension (~100 lines)
│   ├── link-autocomplete.ts    # [[link]] autocomplete popup (~400 lines)
│   ├── mention.ts              # @mention + MentionNode (~500 lines)
│   └── date-suggestion.ts      # Date keyword handling (~200 lines)
├── swift-bridge.ts             # postToSwift, resolveSwiftRequest (~150 lines)
├── editor-setup.ts             # Editor creation, extension composition (~400 lines)
└── utils.ts                    # escapeHtml, hashStringToColor (~100 lines)
```

**Implementation Steps:**

1. Create `ios-editor/` directory
2. Extract `utils.ts` - escapeHtml, hashStringToColor, shared utilities
3. Extract `swift-bridge.ts` - postToSwift, pendingSwiftRequests, swiftRequest, resolveSwiftRequest
4. Extract `extensions/inter-note-link.ts` - findLinkEndingAt, findLinkStartingAt, findAndDecorateLinks, iOSInterNoteLink
5. Extract `extensions/hashtag.ts` - findHashtags, iOSHashtag
6. Extract `extensions/link-autocomplete.ts` - suggestion popup, note/heading search, createLinkSuggestion
7. Extract `extensions/mention.ts` - @mention suggestion, MentionNode, createAtMentionSuggestion
8. Extract `extensions/date-suggestion.ts` - date picker integration, datePickerCallbacks
9. Create `editor-setup.ts` - Editor creation with StarterKit, Collaboration, custom extensions
10. Create `index.ts` - NoteCoveEditor global, composition
11. Update `packages/shared/build-ios-editor.js` to use new entry point
12. Run: `cd packages/shared && pnpm test && pnpm build`

### 1.2 ios-bridge.ts (3,216 lines → ~8 files)

**Create directory structure:**

```
packages/shared/src/ios-bridge/
├── index.ts                    # Bridge object composition (~200 lines)
├── note-operations.ts          # Note CRDT operations (~400 lines)
├── folder-operations.ts        # Folder tree operations (~250 lines)
├── project-operations.ts       # Projects CRDT operations (~200 lines)
├── comment-operations.ts       # Comment thread/reply operations (~200 lines)
├── snapshot-operations.ts      # Snapshot caching (~200 lines)
├── polling-operations.ts       # Polling group operations (~150 lines)
├── file-utils.ts               # parseLogFilename, file I/O wrappers (~150 lines)
└── utils.ts                    # base64, serialization (~200 lines)
```

**Implementation Steps:**

1. Create `ios-bridge/` directory
2. Extract `utils.ts` - base64ToUint8Array, uint8ArrayToBase64, decodeVarintAt
3. Extract `file-utils.ts` - parseLogFilenameHelper, readFile, writeFile, listFiles, fileExists
4. Extract `note-operations.ts` - createNote, applyUpdate, applyLogFile, getDocumentState, extractTitle, extractContent, extractNoteMetadata, extractContentAsHTML, closeNote, isNoteOpen, moveNoteToFolder, setPinned
5. Extract `folder-operations.ts` - createFolderTree, loadFolderTree, extractFolders, createFolder, renameFolder, deleteFolder, moveFolder, reorderFolder
6. Extract `project-operations.ts` - createProjectsDoc, loadProjectsDoc, extractProjects, applyProjectsUpdate
7. Extract `comment-operations.ts` - getCommentThreads, addCommentThread, updateCommentThread, deleteCommentThread, getCommentReplies, addCommentReply, getCommentReactions, addCommentReaction, removeCommentReaction
8. Extract `snapshot-operations.ts` - createSnapshotForFilesystem, parseSnapshotFromFilesystem, listSnapshotFiles, selectSnapshotsForRetention
9. Extract `polling-operations.ts` - pollingGroup\* methods
10. Create `index.ts` - compose bridge object, openNotes/openFolderTrees/openProjectsDocs maps
11. Update `packages/shared/build-ios-bridge.js` to use new entry point
12. Run: `cd packages/shared && pnpm test && pnpm build`

---

## Phase 2: iOS Swift Files

### 2.1 CRDTManager.swift (3,154 lines → ~6 files)

**Create extension files:**

```
packages/ios/NoteCove/CRDT/
├── CRDTManager.swift           # Core class, initialization (~400 lines)
├── CRDTManager+Notes.swift     # Note operations (~500 lines)
├── CRDTManager+Folders.swift   # Folder tree operations (~300 lines)
├── CRDTManager+Tasks.swift     # Task-specific operations (~300 lines)
├── CRDTManager+Comments.swift  # Comment operations (~200 lines)
├── CRDTManager+Snapshots.swift # Snapshot management (~300 lines)
└── CRDTManager+FileIO.swift    # Log file handling (~500 lines)
```

**Implementation Steps:**

1. Create `CRDTManager+FileIO.swift` - findAppendableLogFile, appendToLogFile, createNewLogFile, compressFinishedLogFiles, readLogFileData, isCrdtLogFile, prepareLogFilesForBridge
2. Create `CRDTManager+Snapshots.swift` - saveNoteSnapshot, saveSnapshotAndUpdateMetadata, saveSnapshotForNote
3. Create `CRDTManager+Notes.swift` - loadNoteState, loadNoteStateForEditor, loadNoteInfo, createNewNote, saveNoteUpdate, closeNote, moveNoteToFolder, deleteNote, restoreNote, togglePinNote
4. Create `CRDTManager+Folders.swift` - loadFolderTree, extractFolders, createFolder, renameFolder, deleteFolder, moveFolder
5. Create `CRDTManager+Tasks.swift` - loadTaskInfo, createTask, loadTasksFromDirectory, deleteTask, restoreTask
6. Create `CRDTManager+Comments.swift` - addCommentThread, getCommentThreads, resolveCommentThread, getCommentReplies, addCommentReply
7. Keep core CRDTManager.swift with: init, initialize, getBridge, registerFileIOCallbacks, resolveSecurityScopedPath, globToRegex
8. Run: `cd packages/ios && xcodebuild -scheme NoteCove -configuration Debug -sdk iphonesimulator build`

### 2.2 NoteEditorView.swift (2,566 lines → ~4 files)

**Create separate files:**

```
packages/ios/NoteCove/Views/
├── NoteEditorView.swift             # Main view (~600 lines)
├── TipTapWebView.swift              # WKWebView + Coordinator (~1200 lines)
├── ReadOnlyNoteWebView.swift        # Read-only view (~300 lines)
└── NoteEditorHelperViews.swift      # PlaceholderEditorView, dialogs (~200 lines)
```

**Implementation Steps:**

1. Create `TipTapWebView.swift` - TipTapWebView struct, Coordinator class (this is the largest piece)
2. Create `ReadOnlyNoteWebView.swift` - ReadOnlyNoteWebView struct, wrapWithStyles, Coordinator
3. Create `NoteEditorHelperViews.swift` - PlaceholderEditorView, CommentInputSheet, DatePickerSheet, etc.
4. Keep NoteEditorView.swift with main view, state, toolbar, lifecycle
5. Run: `cd packages/ios && xcodebuild -scheme NoteCove -configuration Debug -sdk iphonesimulator build`

---

## Phase 3: Desktop CRDT Manager

### 3.1 crdt-manager.ts (1,963 lines → ~5 files)

**Create module structure:**

```
packages/desktop/src/main/crdt/
├── crdt-manager.ts             # Core CRDTManagerImpl class (~300 lines)
├── note-operations.ts          # Note load/save/sync (~500 lines)
├── folder-operations.ts        # Folder tree operations (~300 lines)
├── project-operations.ts       # Project operations (~300 lines)
└── snapshot-manager.ts         # Snapshot save/load (~300 lines)
```

**Implementation Steps:**

1. Analyze current CRDTManagerImpl class methods
2. Extract `snapshot-manager.ts` - snapshot save/load, cache management
3. Extract `note-operations.ts` - loadNote, saveNote, closeNote, applyNoteUpdate
4. Extract `folder-operations.ts` - folder tree operations
5. Extract `project-operations.ts` - project operations
6. Refactor CRDTManagerImpl to use extracted modules
7. Run: `cd packages/desktop && pnpm test`

---

## Phase 4: Desktop React Components

### 4.1 FolderTree.tsx (1,957 lines → ~5 files)

**Create component structure:**

```
packages/desktop/src/renderer/src/components/FolderPanel/
├── FolderTree.tsx              # Main component (~400 lines)
├── FolderTreeNode.tsx          # Node rendering (~300 lines)
├── FolderContextMenu.tsx       # Context menu (~200 lines)
├── FolderDialogs.tsx           # Rename/delete dialogs (~200 lines)
└── hooks/
    └── useFolderDragDrop.ts    # Drag-drop logic (~300 lines)
```

**Implementation Steps:**

1. Extract `FolderContextMenu.tsx` - context menu component
2. Extract `FolderDialogs.tsx` - RenameDialog, DeleteFolderDialog
3. Extract `hooks/useFolderDragDrop.ts` - drag-drop handlers
4. Extract `FolderTreeNode.tsx` - CustomNode component
5. Refactor FolderTree.tsx to use extracted components
6. Run: `cd packages/desktop && pnpm test`

### 4.2 NotesListPanel.tsx (2,004 lines → ~5 files)

**Create component structure:**

```
packages/desktop/src/renderer/src/components/NotesListPanel/
├── NotesListPanel.tsx          # Main component (~500 lines)
├── NotesListContextMenu.tsx    # Context menu (~300 lines)
├── NotesListDialogs.tsx        # Dialog components (~300 lines)
└── hooks/
    ├── useNotesListFiltering.ts  # Filter logic (~300 lines)
    └── useNotesListSelection.ts  # Multi-select (~200 lines)
```

**Implementation Steps:**

1. Extract `NotesListContextMenu.tsx` - context menu
2. Extract `NotesListDialogs.tsx` - various dialogs
3. Extract `hooks/useNotesListFiltering.ts` - view filter, date filter, search
4. Extract `hooks/useNotesListSelection.ts` - multi-select, selection handlers
5. Refactor NotesListPanel.tsx
6. Run: `cd packages/desktop && pnpm test`

---

## Phase 5: Test Files

### 5.1 database.test.ts (1,973 lines → ~6 files)

**Create test file structure:**

```
packages/desktop/src/main/database/__tests__/
├── test-utils.ts               # Shared setup (~150 lines)
├── database-schema.test.ts     # Schema, migrations (~300 lines)
├── database-notes.test.ts      # Note cache, links (~400 lines)
├── database-folders.test.ts    # Folder cache, tags (~300 lines)
├── database-search.test.ts     # FTS5 search (~300 lines)
└── database-sync.test.ts       # Sync state, presence (~300 lines)
```

**Implementation Steps:**

1. Create `test-utils.ts` - createTestDb, cleanup, common fixtures
2. Extract tests by describe block into separate files
3. Update imports to use test-utils
4. Run: `cd packages/desktop && pnpm test -- --testPathPattern=database`

### 5.2 NotesListPanel.test.tsx (2,364 lines → ~5 files)

**Create test file structure:**

```
packages/desktop/src/renderer/src/components/NotesListPanel/__tests__/
├── test-utils.ts                    # Shared mocks (~300 lines)
├── NotesListPanel.test.tsx          # Basic rendering (~400 lines)
├── NotesListPanel-folders.test.tsx  # Folder operations (~400 lines)
├── NotesListPanel-tasks.test.tsx    # Task integration (~400 lines)
└── NotesListPanel-filters.test.tsx  # Filters, search (~400 lines)
```

**Implementation Steps:**

1. Create `test-utils.ts` - shared mocks, renderWithProviders
2. Split tests by functionality
3. Run: `cd packages/desktop && pnpm test -- --testPathPattern=NotesListPanel`

---

## Phase 6: Type Definitions

### 6.1 electron.d.ts (1,936 lines → ~6 files)

**Create type file structure:**

```
packages/desktop/src/renderer/src/types/
├── electron.d.ts               # Main interface composition (~200 lines)
└── electron/
    ├── index.d.ts              # Re-exports (~50 lines)
    ├── note-api.d.ts           # Note types (~300 lines)
    ├── folder-api.d.ts         # Folder types (~200 lines)
    ├── sync-api.d.ts           # Sync types (~200 lines)
    ├── media-api.d.ts          # Media types (~300 lines)
    └── misc-api.d.ts           # Other types (~400 lines)
```

**Implementation Steps:**

1. Create domain type files
2. Use interface extension: `interface ElectronAPI extends NoteAPI, FolderAPI, ...`
3. Run: `pnpm typecheck`

---

## Execution Order

1. **Phase 1.1** - ios-editor.ts (largest file, shared package)
2. **Phase 1.2** - ios-bridge.ts (second largest, shared package)
3. **Phase 2.1** - CRDTManager.swift (iOS, independent)
4. **Phase 2.2** - NoteEditorView.swift (iOS, independent)
5. **Phase 3** - crdt-manager.ts (desktop)
6. **Phase 4.1** - FolderTree.tsx (desktop component)
7. **Phase 4.2** - NotesListPanel.tsx (desktop component)
8. **Phase 5.1** - database.test.ts (test file)
9. **Phase 5.2** - NotesListPanel.test.tsx (test file)
10. **Phase 6** - electron.d.ts (types)

---

## Verification After Each Phase

```bash
# For shared package (Phases 1.1, 1.2)
cd packages/shared && pnpm test && pnpm build

# For iOS (Phases 2.1, 2.2)
cd packages/ios && xcodebuild -scheme NoteCove -configuration Debug -sdk iphonesimulator build

# For desktop (Phases 3, 4, 5)
cd packages/desktop && pnpm test

# For types (Phase 6)
pnpm typecheck

# Final CI check
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test
```

---

## Success Criteria

- [ ] All files under ~750 lines
- [ ] All existing tests pass
- [ ] iOS builds successfully
- [ ] Desktop builds and tests pass
- [ ] Shared package builds successfully
- [ ] No circular dependencies
- [ ] Clean imports throughout

---

## Progress

### Phase 1.1: ios-editor.ts ✅ COMPLETE

**Commits:**

- `2552f118` - refactor: extract ios-editor.ts into modular directory structure
- `9642a19c` - chore: update iOS editor build to use new modular entry point
- `41c1fe15` - chore: exclude ios-editor directory from TypeScript and Jest configs

**Created files:**

```
packages/shared/src/ios-editor/
├── index.ts                          # Re-exports all modules
├── editor.ts                         # Main NoteCoveEditor object (~750 lines)
├── utils.ts                          # escapeHtml, base64 conversion, perfLog
├── swift-bridge.ts                   # postToSwift, swiftRequest, resolveSwiftRequest
├── extensions/
│   ├── index.ts                      # Re-exports all extensions
│   ├── comment-mark.ts               # Comment highlighting marks
│   ├── date-chip.ts                  # Date chip inline node
│   ├── emoji.ts                      # Emoji shortcode rendering with decorations
│   ├── hashtag.ts                    # Hashtag extension
│   ├── inter-note-link.ts            # Internal note linking
│   ├── link-autocomplete.ts          # [[link]] autocomplete suggestions
│   ├── mention.ts                    # @mention functionality
│   ├── oembed-unfurl.ts              # OEmbed URL preview cards
│   └── web-link.ts                   # Enhanced Link extension with display modes
└── nodes/
    ├── index.ts                      # Re-exports all nodes
    ├── bullet-list.ts                # Custom BulletList accepting taskItem
    ├── image.ts                      # NotecoveImage node
    └── task-item.ts                  # TriStateTaskItem (unchecked/checked/nope)
```

**Notes:**

- Bundle size: 574.5 KB (unchanged from original)
- Original ios-editor.ts kept for reference until iOS testing confirms parity
- eslint ignores ios-editor directory (browser-only code with DOM globals)
- tsconfig excludes ios-editor directory (built separately with esbuild)

### Phase 1.2: ios-bridge.ts ✅ COMPLETE

**Commits:**

- `9cfb307a` - chore: rebuild iOS editor bundle with modular structure
- `9007283d` - refactor: extract folder and project operations from ios-bridge.ts
- `73b084bb` - refactor: extract comment operations from ios-bridge.ts
- `f90a1809` - refactor: complete ios-bridge.ts modular extraction (Phase 1.2)

**Created files:**

```
packages/shared/src/ios-bridge/
├── index.ts                    # Bridge object composition (162 lines)
├── types.ts                    # Type definitions (145 lines)
├── utils.ts                    # Base64 utilities (73 lines)
├── state.ts                    # Shared module state (40 lines)
├── comment-serialization.ts    # Comment serialization (97 lines)
├── file-utils.ts               # File parsing helpers (128 lines)
├── note-operations.ts          # Note CRDT operations (589 lines)
├── folder-operations.ts        # Folder tree operations (313 lines)
├── project-operations.ts       # Projects CRDT operations (292 lines)
├── comment-operations.ts       # Comment thread/reply operations (277 lines)
├── snapshot-operations.ts      # Snapshot caching/filesystem (263 lines)
├── activity-operations.ts      # Activity sync helpers (209 lines)
├── utility-operations.ts       # Helper functions (216 lines)
├── polling-operations.ts       # Polling group operations (147 lines)
└── zstd-operations.ts          # Zstd decompression (33 lines)
```

**Notes:**

- Original ios-bridge.ts (3,221 lines) split into 15 modules totaling 2,984 lines
- Largest file: note-operations.ts at 589 lines (under 750 target)
- Bundle size: 425.1 KB
- Build script updated to use new modular entry point
- eslint and tsconfig updated to exclude ios-bridge directory

---

## Estimated Results

| Original File           | Lines | New Files | Avg Lines/File |
| ----------------------- | ----- | --------- | -------------- |
| ios-editor.ts           | 5,317 | 8         | ~665           |
| ios-bridge.ts           | 3,216 | 8         | ~400           |
| CRDTManager.swift       | 3,154 | 7         | ~450           |
| NoteEditorView.swift    | 2,566 | 4         | ~640           |
| NotesListPanel.test.tsx | 2,364 | 5         | ~470           |
| NotesListPanel.tsx      | 2,004 | 5         | ~400           |
| database.test.ts        | 1,973 | 6         | ~330           |
| crdt-manager.ts         | 1,963 | 5         | ~390           |
| FolderTree.tsx          | 1,957 | 5         | ~390           |
| electron.d.ts           | 1,936 | 6         | ~320           |

**Total:** 10 large files → ~59 smaller files, all under 750 lines
