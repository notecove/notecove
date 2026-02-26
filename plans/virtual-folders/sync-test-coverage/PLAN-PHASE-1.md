# Phase 1: Test Infrastructure

**Status:** 🟩 Done

## Overview

Add missing test utilities needed by subsequent phases. No production code changes.

## Existing Helpers (DO NOT DUPLICATE)

Already in `cross-machine-sync-helpers.ts`:

- `getFirstSdId`, `createNote`, `listNotes`, `deleteNote`
- `createFolder`, `listFolders`
- `createProject`, `createTask`, `listTasks`, `getTask`
- `addBlocker`, `getBlockers`, `addDiscoveredFrom`, `getDiscoveredFrom`
- `updateTask` (currently only supports `parentTaskId`)
- `getParentTask`
- `waitForFileSyncBarrier`, `waitForSyncBarrier`, `getFirstWindow`, `typeWithMultipleSyncs`

## Steps

### 1.1 Smart Folder iOS Simulator

Add to `packages/desktop/e2e/utils/ios-simulator.ts`:

- `createSmartFolderDoc(sdId, folders)` — Create SmartFolderDoc Y.Doc with given folders
- `simulateIOSCreateSmartFolder(sdPath, sdId, folder)` — Write CRDT log + activity entry
- `simulateIOSUpdateSmartFolder(sdPath, sdId, doc, folderId, updates, seq)` — Update name/icon/filter/sort
- `simulateIOSDeleteSmartFolder(sdPath, sdId, doc, folderId, seq)` — Mark deleted
- `writeSmartFolderCRDTLog(sdPath, doc, seq)` — Write binary log to `{SD}/virtual-folders/logs/`
- `loadExistingSmartFolderDoc(sdPath, sdId)` — Load doc from existing logs
- `getSmartFolderLogsPath(sdPath)` — Return `{sdPath}/virtual-folders/logs/`

Pattern: Follow existing `simulateIOSCreateFolder` / `writeProjectsCRDTLog` patterns exactly.

### 1.2 Missing IPC Helpers

Add to `packages/desktop/e2e/cross-machine-sync-helpers.ts`:

**Folder helpers** (NEW — `createFolder` and `listFolders` already exist):

- `renameFolder(window, folderId, newName)` — IPC rename
- `moveFolder(window, folderId, newParentId)` — IPC move/reparent
- `deleteFolder(window, folderId)` — IPC soft delete
- `reorderFolders(window, sdId, folderIds)` — IPC reorder

**Note helpers** (NEW — `createNote`, `listNotes`, `deleteNote` already exist):

- `moveNote(window, noteId, folderId)` — IPC move note to folder
- `restoreNote(window, noteId)` — IPC restore from Recently Deleted
- `permanentDeleteNote(window, noteId)` — IPC permanent delete
- `togglePinNote(window, noteId)` — IPC toggle pin
- `updateNoteContent(window, noteId, content)` — IPC update content

**Smart folder helpers** (ALL NEW):

- `createSmartFolder(window, sdId, name, icon, filter, sort)` — IPC create
- `listSmartFolders(window, sdId)` — IPC list
- `getSmartFolder(window, id)` — IPC get
- `updateSmartFolder(window, id, sdId, updates)` — IPC update
- `deleteSmartFolder(window, id, sdId)` — IPC delete

**Project helpers** (NEW — `createProject` already exists):

- `getProject(window, projectId)` — IPC get
- `updateProject(window, projectId, updates)` — IPC update (name, description, defaultFolderId)
- `deleteProject(window, projectId)` — IPC soft delete
- `restoreProject(window, projectId)` — IPC restore
- `purgeProject(window, projectId)` — IPC purge
- `addProjectState(window, projectId, state)` — IPC add state
- `updateProjectState(window, projectId, stateId, updates)` — IPC update state
- `removeProjectState(window, projectId, stateId)` — IPC remove state
- `reorderProjectStates(window, projectId, stateIds)` — IPC reorder states
- `addProjectType(window, projectId, type)` — IPC add type
- `updateProjectType(window, projectId, typeId, updates)` — IPC update type
- `removeProjectType(window, projectId, typeId)` — IPC remove type
- `reorderProjectTypes(window, projectId, typeIds)` — IPC reorder types

**Task helpers** (EXTEND — `createTask`, `listTasks`, `getTask`, `updateTask`, `addBlocker`, `getBlockers`, `addDiscoveredFrom`, `getDiscoveredFrom`, `getParentTask` already exist):

- Broaden `updateTask` signature to support all fields (title, stateId, priority, typeId, color, folderId, parentTaskId, listPosition)
- `updateTaskState(window, taskId, stateId)` — IPC update state
- `updateTaskPriority(window, taskId, priority)` — IPC update priority
- `deleteTask(window, taskId)` — IPC soft delete
- `removeBlocker(window, taskId, blockerTaskId)` — IPC remove blocker
- `removeDiscoveredFrom(window, taskId, sourceTaskId)` — IPC remove discovered-from
- `restoreTask(window, taskId)` — IPC restore
- `togglePinTask(window, taskId)` — IPC toggle pin
- `setTaskBoardPosition(window, taskId, stateId, position)` — IPC set board position

### 1.3 UI Verification Helpers

Add to new file `packages/desktop/e2e/utils/ui-verification-helpers.ts`:

- `waitForFolderInSidebar(page, folderName, options?)` — Wait for folder to appear in sidebar tree
- `waitForFolderGoneFromSidebar(page, folderName, options?)` — Wait for folder to disappear
- `waitForSmartFolderInSidebar(page, sfName, options?)` — Wait for smart folder in sidebar
- `waitForSmartFolderGoneFromSidebar(page, sfName, options?)` — Wait for smart folder to disappear
- `waitForNoteInList(page, noteTitle, options?)` — Wait for note to appear in list panel
- `waitForNoteGoneFromList(page, noteTitle, options?)` — Wait for note to disappear
- `waitForTaskInList(page, taskTitle, options?)` — Wait for task to appear
- `waitForTaskGoneFromList(page, taskTitle, options?)` — Wait for task to disappear
- `waitForProjectInSelector(page, projectName, options?)` — Wait for project in selector
- `verifyFolderHierarchy(page, expected)` — Verify parent-child relationships in sidebar

All helpers should use Playwright's `expect(...).toBeVisible({ timeout })` or polling with `expect(...).toPass({ timeout })` for eventual consistency.

### 1.4 App Restart Helper

Add `restartApp` to `packages/desktop/e2e/utils/multi-instance-helpers.ts`:

- `restartApp(electronApp, page, userDataDir, env)` — Close app, relaunch, wait for `.ProseMirror` ready
- Should preserve user data dir but create fresh Electron process
- Uses `launchElectronClean` from fixtures
- Return new `{ app, page }` pair
- Close with race vs 5s timeout per ADR/testing/multi-instance.md
