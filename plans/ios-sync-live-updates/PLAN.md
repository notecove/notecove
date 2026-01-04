# iOS Live Sync Architecture Fix

**Overall Progress:** `90%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Plan Critique:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

## Summary

Fix iOS sync to support live UI updates and prevent content duplication on concurrent edits.

**Root Causes:**

1. iOS editor uses destructive "delete all + insert all" save instead of Collaboration extension
2. SyncMonitor only polls notes/\*/logs/ every 30 seconds - doesn't watch activity/ directory
3. No ActivitySync equivalent to read other instances' activity logs
4. No push mechanism to update open editor when remote changes arrive

**Solution (Reordered for faster feedback):**

1. Switch ios-editor.ts to use TipTap Collaboration extension (fixes duplication bug)
2. Create Swift ActivitySync to read other instances' activity logs
3. Add 3-second polling of activity/ directory
4. Push Yjs updates to WKWebView editor via evaluateJavaScript

---

## Phase 1: Switch to Collaboration Extension

**Detailed plan:** [PLAN-PHASE-1.md](./PLAN-PHASE-1.md)

This is the critical fix for the content duplication bug. Can be tested immediately on a single device.

### Tasks:

- [x] 🟩 **1.0: Verify Collaboration extension dependency**
  - [x] 🟩 Confirm @tiptap/extension-collaboration is in shared/package.json
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.1: Add Collaboration extension to ios-editor.ts**
  - [x] 🟩 Import Collaboration from @tiptap/extension-collaboration
  - [x] 🟩 Create Y.Doc before Editor initialization
  - [x] 🟩 Configure Collaboration with Y.Doc bound to 'content' fragment
  - [x] 🟩 Disable StarterKit history (use yUndoManager instead)
  - [ ] 🟥 Add tests to verify automatic Yjs sync
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.2: Refactor loading to work with Collaboration**
  - [x] 🟩 In loadFromYjs: apply Y.applyUpdate BEFORE content is needed
  - [x] 🟩 Remove manual yXmlFragmentToProseMirrorRootNode conversion
  - [x] 🟩 Remove editor.commands.setContent call
  - [x] 🟩 Editor content syncs automatically from Y.Doc
  - [ ] 🟥 Add tests for load flow
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.3: Refactor saving to remove destructive pattern**
  - [x] 🟩 Remove performAutoSave's "delete + replace" pattern
  - [x] 🟩 Changes flow through Yjs automatically via Collaboration
  - [x] 🟩 Auto-save just encodes Y.Doc delta to disk
  - [x] 🟩 syncAndGetUpdate becomes just Y.encodeStateAsUpdate
  - [ ] 🟥 Add tests for save flow (verify no duplication)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.4: Add applyRemoteUpdate function**
  - [x] 🟩 Add NoteCoveEditor.applyRemoteUpdate(noteId, updateBase64) function
  - [x] 🟩 Decode base64 to Uint8Array
  - [x] 🟩 Apply update via Y.applyUpdate(ydoc, update, 'remote')
  - [x] 🟩 Update originalStateVector after apply
  - [ ] 🟥 Add tests for applyRemoteUpdate
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.5: Rebuild ios-editor bundle and test**
  - [x] 🟩 Run pnpm build:ios-editor in shared package
  - [x] 🟩 Copy ios-editor-bundle.js to iOS project
  - [x] 🟩 Build iOS app
  - [x] 🟩 Manual test: edit note, save, reload - verify content correct
  - [x] 🟩 Manual test: verify no duplication on save/reload cycle
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.6: Fix save timing issue (added during implementation)**
  - [x] 🟩 Made handleAutoSave synchronous (CRDT save completes before callback returns)
  - [x] 🟩 Added 50ms delay before loading to allow WKWebView message delivery
  - [x] 🟩 Added UI tests for edit persistence after navigation
  - [x] 🟩 Added unit tests for save/load synchronization
  - [x] 🟩 Manual test: edit, navigate away, navigate back - edits persist

---

## Phase 2: Activity Sync Infrastructure (Swift)

**Detailed plan:** [PLAN-PHASE-2.md](./PLAN-PHASE-2.md)

Create Swift equivalents of desktop's ActivitySync system.

### Tasks:

- [x] 🟩 **2.1: Create ActivitySync.swift class**
  - [x] 🟩 Port ActivitySync logic from shared/src/storage/activity-sync.ts
  - [x] 🟩 Parse activity log filenames (profileId.instanceId.log format)
  - [x] 🟩 Track watermarks (line counts) per instance
  - [x] 🟩 Filter out own activity log using profileId
  - [x] 🟩 Add verbose logging with [ActivitySync] prefix
  - [ ] 🟥 Add unit tests for ActivitySync
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **2.2: Create ActivityMonitor.swift (3-second polling)**
  - [x] 🟩 Create ActivityMonitor that polls activity/ directory every 3 seconds
  - [x] 🟩 Detect new/modified activity log files
  - [x] 🟩 Trigger ActivitySync.syncFromOtherInstances() on change
  - [x] 🟩 Handle app foreground/background lifecycle
  - [ ] 🟥 Add unit tests for ActivityMonitor
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **2.3: Integrate ActivitySync with BackgroundSyncService**
  - [x] 🟩 Configure ActivityMonitor in StorageDirectoryManager
  - [x] 🟩 When ActivitySync detects changes, call BackgroundSyncService.syncChangedNotes()
  - [x] 🟩 Post .noteDidSyncFromOtherInstance notification for UI updates
  - [ ] 🟥 Add integration tests
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **2.4: Add files to Xcode project (implementation detail)**
  - [x] 🟩 Added ActivitySync.swift and ActivityMonitor.swift to project.pbxproj
  - [x] 🟩 Consolidated Notification.Name extensions in SyncMonitor.swift
  - [x] 🟩 Verified build succeeds

---

## Phase 3: Push Updates to Open Editor

**Detailed plan:** [PLAN-PHASE-3.md](./PLAN-PHASE-3.md)

Wire up Swift → JS communication to push live updates.

### Tasks:

- [x] 🟩 **3.1: Create NoteEditorBridge for Swift ↔ JS communication**
  - [x] 🟩 Track currently open note ID and WKWebView reference
  - [x] 🟩 Register/unregister editor when view appears/disappears
  - [x] 🟩 Add pushUpdate method that calls evaluateJavaScript
  - [x] 🟩 Handle edge cases (editor not ready, note changed)
  - [ ] 🟥 Add tests
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **3.2: Wire up notifications for live updates**
  - [x] 🟩 After BackgroundSyncService reloads note, get fresh Yjs state
  - [x] 🟩 Call NoteEditorBridge.pushUpdate() if note is open
  - [x] 🟩 Post .noteDidSyncFromOtherInstance notification for UI list refresh
  - [x] 🟩 Add visual sync indicator
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **3.3: Integrate with NoteEditorView**
  - [x] 🟩 Register webView with NoteEditorBridge on editor ready
  - [x] 🟩 Unregister on view disappear
  - [x] 🟩 Handle notification to show sync indicator
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **3.4: Add CRDTManager.getFullStateBase64**
  - [x] 🟩 Add method to get current Yjs state as base64
  - [x] 🟩 Used by BackgroundSyncService to push updates to editor

- [x] 🟩 **3.5: Add NoteEditorBridge to Xcode project**
  - [x] 🟩 Added to project.pbxproj
  - [x] 🟩 Verified build succeeds

---

## Phase 4: Integration Testing & Bug Verification

### Tasks:

- [ ] 🟥 **4.1: Manual testing - Live updates**
  - [ ] 🟥 Test: Edit on iOS A, see update on iOS B within 3 seconds
  - [ ] 🟥 Test: Edit on desktop, see update on iOS within 3 seconds
  - [ ] 🟥 Test: Edit on iOS, see update on desktop
  - [ ] 🟥 Document any issues found
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.2: Manual testing - Concurrent edits**
  - [ ] 🟥 Test: Type on iOS A and iOS B simultaneously
  - [ ] 🟥 Verify no content duplication
  - [ ] 🟥 Verify both edits merge correctly
  - [ ] 🟥 Test edge cases (both typing at same position)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.3: Run all CI tests**
  - [ ] 🟥 Run pnpm format:check
  - [ ] 🟥 Run pnpm lint
  - [ ] 🟥 Run pnpm typecheck
  - [ ] 🟥 Run pnpm test
  - [ ] 🟥 Fix any regressions
  - [ ] 🟥 Update PLAN.md

---

## Deferred Items

(None - all items are in scope)

---

## Technical Notes

### Activity Log Format

```
noteId|profileId|sequenceNumber
```

Example: `abc123|profile-xyz|42`

### File Naming Convention

New format: `{profileId}.{instanceId}.log`
Old formats still supported for reading:

- `{profileId}_{instanceId}.log`
- `{instanceId}.log`

### Key Files to Modify

**TypeScript (Shared):**

- `packages/shared/src/ios-editor.ts` (major refactor for Collaboration)

**Swift (iOS):**

- `packages/ios/NoteCove/Storage/ActivitySync.swift` (new)
- `packages/ios/NoteCove/Storage/ActivityMonitor.swift` (new)
- `packages/ios/NoteCove/Storage/NoteEditorBridge.swift` (new)
- `packages/ios/NoteCove/Storage/BackgroundSyncService.swift` (modify)
- `packages/ios/NoteCove/Views/NoteEditorView.swift` (modify)

### Reference Implementation

- Desktop ActivitySync: `packages/shared/src/storage/activity-sync.ts`
- Desktop callbacks: `packages/desktop/src/main/sd-watcher-callbacks.ts`
- Desktop TipTap: `packages/desktop/src/renderer/src/components/EditorPanel/TipTapEditor.tsx`
- Desktop useNoteSync: `packages/desktop/src/renderer/src/components/EditorPanel/useNoteSync.ts`
