Fix iOS sync architecture to support live UI updates and prevent content duplication on concurrent edits

## Problem

1. iOS UI doesn't live update when changes come from other devices (30-second delay)
2. Concurrent edits from two iOS instances cause content duplication (entire note doubled)

## Root Causes Identified

1. SyncMonitor only polls notes/\*/logs/ every 30 seconds - doesn't watch activity/ directory
2. No ActivitySync equivalent to parse activity logs and find changed notes quickly
3. No push mechanism to update an open editor when remote changes arrive
4. iOS editor uses destructive "delete all + insert all" save instead of Collaboration extension

## Required Changes

### 1. Activity Directory Monitoring

- Add watching of {SD}/activity/ directory for file changes (like desktop's NodeFileWatcher)
- When activity log changes, parse it to find which notes changed
- Trigger BackgroundSyncService.syncChangedNotes() for affected notes

### 2. Port ActivitySync to iOS

- Create ActivitySync.swift that reads other instances' activity logs
- Track watermarks per profile to avoid re-processing old entries
- Call reloadNote for each affected note

### 3. Push Updates to Open Editor

- When a note is reloaded and it's currently open in editor, send the Yjs update bytes to WKWebView
- Add message handler in ios-editor.ts to receive and apply remote Yjs updates
- This should use Y.applyUpdate() not destructive replace

### 4. Switch Editor to Collaboration Extension

- Modify ios-editor.ts to use TipTap's Collaboration extension (like desktop does)
- Remove the destructive "delete all + insert all" save approach
- Editor changes flow through Yjs automatically, no explicit "save" needed
- The existing auto-save should just write the Yjs update to disk

## Reference Implementation

- Desktop activity watching: packages/desktop/src/main/sd-watcher-manager.ts (setupSDWatchers, lines 716-880)
- Desktop ActivitySync usage: packages/desktop/src/main/sd-watcher-callbacks.ts
- Desktop Collaboration setup: packages/desktop/src/renderer/src/components/EditorPanel/TipTapEditor.tsx
- Shared ActivitySync class: packages/shared/src/sync/activity-sync.ts

## Success Criteria

1. Changes from other devices appear in iOS within 3 seconds (not 30)
2. Open note updates live without needing to close and reopen
3. Two iOS instances editing same note concurrently merge correctly (no duplication)
4. All existing tests pass
