# iOS Activity Sync Detecting Too Many Changed Notes

## Problem

Activity sync on iOS is detecting/reporting more changed notes than actually changed. This was mentioned during Phase 4 development but not yet investigated.

## Context

The iOS app uses `BackgroundSyncService` to monitor the storage directory for changes. When changes are detected, it:

1. Scans the `notes/` directory for new/modified `.crdtlog` files
2. Updates the database with changed notes
3. Posts notifications so the UI refreshes
4. Writes activity log entries

The issue is that the detection logic may be:

- Using file modification times incorrectly
- Not properly tracking which notes have already been synced
- Triggering on file system events that aren't real changes
- Treating all notes as changed on certain events (app foreground, etc.)

## Symptoms

- Activity log shows many notes as "changed" when only one was edited
- Unnecessary database updates
- Potential performance impact from processing unchanged notes
- Confusing user experience if surfaced in UI

## Files to Investigate

- `packages/ios/NoteCove/Services/BackgroundSyncService.swift` - Main sync logic
- `packages/ios/NoteCove/Services/SyncMonitor.swift` - File change detection
- `packages/ios/NoteCove/Storage/StorageDirectoryManager.swift` - File access
- Activity log entries in the database or console output

## Key Questions

1. **What triggers a "full rescan"?**
   - App foreground? Timer? Manual refresh?
   - Is the full rescan necessary or can it be incremental?

2. **How is "changed" determined?**
   - File modification time comparison?
   - Content hash comparison?
   - Log file count comparison?

3. **What state is being tracked between scans?**
   - `lastKnownNoteModTimes` dictionary?
   - Is it persisted across app launches?

4. **Are iCloud file coordination events misleading?**
   - iCloud may update modification times when downloading
   - Files may show as "modified" when they're just being synced down

## Desktop Comparison

Look at how the desktop app handles sync detection:

- `packages/desktop/src/main/sync/` - Desktop sync implementation
- Does desktop have the same issue?
- What tracking mechanism does desktop use?

## Your Task

1. **Explore** the sync detection logic on iOS
2. **Compare** with desktop implementation
3. **Identify** where the excess detection is happening
4. **Propose** a fix or improved detection strategy
5. **Ask questions** about any ambiguities and write to QUESTIONS-1.md

Do NOT implement yet. Just explore, analyze, and ask questions.
