# Questions for iOS Live Sync Architecture

## Architecture Questions

### 1. iOS Directory Monitoring Capability

iOS doesn't have filesystem watchers like Node.js's `fs.watch`. Current `SyncMonitor` polls every 30 seconds.

**Question**: What approach should we use for faster change detection on iOS?

- **Option A**: Reduce SyncMonitor polling interval to 3 seconds for the `activity/` directory only
- **Option B**: Use iOS `DispatchSource` with file monitoring (requires keeping file descriptors open)
- **Option C**: Use iCloud-specific `NSMetadataQuery` for change notifications (only works with iCloud Drive)
- **Option D**: Use a hybrid: poll activity/ more frequently (3s) but keep notes/\*/logs/ at 30s

**My recommendation**: Option A (polling at 3s) is the simplest and most reliable approach. iOS file system events are notoriously unreliable, especially with cloud sync folders. The 3-second polling interval for activity logs is lightweight (just reading a small directory and text files).

A

### 2. Profile ID Source on iOS

The desktop ActivitySync uses `setProfileId()` to identify its own activity log files and skip them. On iOS, how should we get the profile ID?

**Question**: Where does iOS get the profile ID from?

- I see `CRDTManager` in Swift - does it have access to the current profile ID?
- Is there a `UserProfile` or similar singleton that tracks the current user's profile ID?
- Should we add a method to get this from SharedProfileSettings or similar?

In a recent commit, the profileId was corrected. (it used to errantly use the SD_ID for strange reasons)

### 3. Multiple Storage Directories

Desktop supports multiple storage directories (SDs) simultaneously. The prompt mentions syncing across SDs.

**Question**: Does iOS currently support multiple storage directories?

- If yes, should the activity sync monitor ALL registered SDs or just the active one?
- Are there scenarios where a user might have notes in different SDs that need to sync?

It doesn't currently. But yes, there are scenarios, onece we support multiple SDs, that they'd want to

### 4. Editor Update Mechanism

The desktop broadcasts Yjs updates to the renderer via `window.webContents.send('note:updated', noteId, stateUpdate)`. On iOS, the editor is a WKWebView.

**Question**: How should Swift send updates to the editor?

- **Option A**: Use `evaluateJavaScript` to call a new `NoteCoveEditor.applyRemoteUpdate(base64)` function
- **Option B**: Use `WKScriptMessageHandler` with a reverse channel (inject update via user script)
- **Option C**: Use a combination - store updates in a queue that the editor polls

**My recommendation**: Option A is most similar to desktop and simplest. Add a new `applyRemoteUpdate` function to ios-editor.ts.

A

## Implementation Questions

### 5. Auto-Save vs Collaboration Extension

The prompt mentions:

> "Switch Editor to Collaboration Extension - Remove the destructive 'delete all + insert all' save approach"

Looking at the code:

- Desktop's TipTapEditor uses the Collaboration extension which syncs Y.Doc changes automatically
- iOS's ios-editor.ts uses manual sync: `content.delete(0, content.length)` then `prosemirrorJSONToYXmlFragment`

**Question**: Should we switch iOS to use the Collaboration extension like desktop?

**Analysis**:

- The Collaboration extension requires a Y.Doc bound to the editor at initialization
- This is complex because iOS loads content after editor is ready
- The current approach (delta encoding with `Y.encodeStateAsUpdate(ydoc, originalStateVector)`) should work correctly for merging
- The duplication bug might be elsewhere (e.g., not using delta encoding in all save paths)

**My recommendation**: Before switching to Collaboration extension:

1. First verify the current delta encoding is working correctly
2. Check if the duplication happens in `saveNoteUpdate` or elsewhere
3. The simpler fix might be ensuring ALL save paths use delta encoding, not a full architecture change

Yes ultimately change to use the collaboration extension.

### 6. Sequence Number Handling

The activity log format is `noteId|profileId|sequenceNumber`. Desktop's ActivitySync uses this to wait for CRDT files.

**Question**: How does iOS's `ActivityLogger.swift` generate sequence numbers?

- Looking at the code, it tracks `sequenceNumbers[noteId]` per note
- Are these sequences shared across instances or per-instance?
- Does iOS need to match desktop's sequence generation logic?

They are per instance, so no coordination between instances is necessary

It would be wise for iOS to match the desktop's logic here.

### 7. Testing Strategy

**Question**: How should we test this feature?

- Desktop has Playwright tests that can create multiple windows
- iOS testing with multiple devices is complex
- Should we add unit tests for the sync logic and rely on manual testing for end-to-end?
- Are there iOS-specific testing approaches we should use?

I don't know of ios specific testing approaches. If there is some you know, that'd be great and we should do it.
I'd want to manually test either way.

## Clarification Questions

### 8. "30 seconds" vs Actual Latency

The prompt says "30-second delay" but SyncMonitor.swift shows `var pollingInterval: TimeInterval = 30`.

**Question**: Is the actual observed latency exactly 30 seconds, or is it potentially longer?

- If other instance writes activity log, SyncMonitor polls, sees change, triggers BackgroundSyncService
- Is there additional latency in BackgroundSyncService.syncChangedNotes?

I'm not following on the question -- I think there was a misunderstanding somewhere given your question

### 9. Content Duplication Bug Details

**Question**: Can you describe the duplication bug more precisely?

- Does the entire note content get doubled (AABB) or interleaved (ABAB)?
- Does it happen immediately on concurrent edit or after some time?
- Does it happen with both auto-save (5s debounce) and manual "Done" button save?
- Does refreshing/reloading the note fix it, or is it persisted in CRDT?

This will help determine if it's:

- A Yjs merge issue (concurrent edits not merging correctly)
- A save issue (overwriting instead of merging)
- A load issue (applying same update twice)

It got doubled.
Hard to say immediately because of the replication lag
Didn't test 5sdebounce vs. Done

It was persisted in the CRDT as observed by the desktop app (and later confirmed on both ios instances)

### 10. Scope of "Live Updates"

**Question**: What should happen when a note is updated remotely while the user is actively editing?

- **Option A**: Silently apply remote changes (may be jarring if user is typing)
- **Option B**: Show a visual indicator + apply changes (user sees content shift)
- **Option C**: Queue changes and apply on next blur/save (safer for UX but not "live")
- **Option D**: Yjs CRDT handles this automatically - let it merge

**My recommendation**: Option D (trust Yjs) is what desktop does. The CRDT merges concurrent changes automatically. The visual update might be jarring but it's the expected behavior for collaborative editing.

Agree D.
