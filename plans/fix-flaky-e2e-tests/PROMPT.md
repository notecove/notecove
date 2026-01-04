# Original Prompt

I have 41 failing tests in ~/devel/notecove-3/testout.log
@notecove/desktop:test:e2e: e2e/critical-bugs.spec.ts:76:7 › Bug 1: Title becomes Untitled when clicking away during load › should not change title to Untitled when clicking away during load
@notecove/desktop:test:e2e: e2e/cross-instance-bugs.spec.ts:241:7 › Cross-Instance Bugs › should consistently update note title when editing
@notecove/desktop:test:e2e: e2e/cross-machine-sync-comments.spec.ts:259:7 › cross-machine sync - comments › should sync comment from Instance A to Instance B
@notecove/desktop:test:e2e: e2e/cross-machine-sync-comments.spec.ts:299:7 › cross-machine sync - comments › should preserve both comments when created concurrently on different text portions
@notecove/desktop:test:e2e: e2e/cross-machine-sync-comments.spec.ts:386:7 › cross-machine sync - comments › comment sidebar should show synced comments (not just badge)
@notecove/desktop:test:e2e: e2e/cross-machine-sync-comments.spec.ts:431:7 › cross-machine sync - comments › comments from B should appear on A without note switch
@notecove/desktop:test:e2e: e2e/cross-machine-sync-comments.spec.ts:470:7 › cross-machine sync - comments › comment deletion should sync live
@notecove/desktop:test:e2e: e2e/cross-machine-sync-creation.spec.ts:88:7 › cross-machine sync - new note creation › should sync newly created note when Instance 2 launches after sync
@notecove/desktop:test:e2e: e2e/cross-machine-sync-creation.spec.ts:249:7 › cross-machine sync - new note creation › should sync newly created note to RUNNING Instance 2 via activity watcher
@notecove/desktop:test:e2e: e2e/cross-machine-sync-creation.spec.ts:378:7 › cross-machine sync - new note creation › should sync note folder move to RUNNING Instance 2 via activity watcher
@notecove/desktop:test:e2e: e2e/cross-machine-sync-deletion-sloppy.spec.ts:249:7 › cross-machine sync - deletion and sloppy sync › should handle partial/slow sync without missing updates
@notecove/desktop:test:e2e: e2e/cross-machine-sync-deletion-sloppy.spec.ts:383:7 › cross-machine sync - deletion and sloppy sync › should sync folder move to Instance 2 even with sloppy sync
@notecove/desktop:test:e2e: e2e/cross-machine-sync-move-conflict.spec.ts:85:7 › cross-machine sync - move conflict › should resolve concurrent moves to different folders deterministically
@notecove/desktop:test:e2e: e2e/cross-machine-sync-note-move.spec.ts:86:7 › cross-machine sync - note move › should sync note move to folder from Instance A to Instance B
@notecove/desktop:test:e2e: e2e/cross-machine-sync-updates.spec.ts:90:7 › cross-machine sync - note updates › should sync note title change to RUNNING Instance 2 note list
@notecove/desktop:test:e2e: e2e/cross-machine-sync-updates.spec.ts:218:7 › cross-machine sync - note updates › should sync note pin status to RUNNING Instance 2 note list
@notecove/desktop:test:e2e: e2e/cross-machine-sync-updates.spec.ts:340:7 › cross-machine sync - note updates › should sync title change to note list even when note is NOT open in Instance 2
@notecove/desktop:test:e2e: e2e/cross-machine-sync-updates.spec.ts:473:7 › cross-machine sync - note updates › should sync note UNPIN to RUNNING Instance 2 note list
@notecove/desktop:test:e2e: e2e/cross-sd-drag-drop.spec.ts:113:7 › Cross-SD Drag & Drop - Single Note › should show confirmation dialog when dragging note to different SD
@notecove/desktop:test:e2e: e2e/cross-sd-move-sync.spec.ts:199:7 › cross-SD move with multi-machine sync › should correctly move note from local SD to synced SD and make it visible on Machine B
@notecove/desktop:test:e2e: e2e/cross-sd-move-sync.spec.ts:402:7 › cross-SD move with multi-machine sync › should verify database and filesystem consistency after move
@notecove/desktop:test:e2e: e2e/folder-bugs.spec.ts:564:7 › Bug: Folder changes don't sync across windows › should sync folder changes across separate Electron instances
@notecove/desktop:test:e2e: e2e/html-tags-in-titles.spec.ts:47:7 › HTML Tags in Titles When Loading Existing SD › should show clean titles without HTML tags when loading existing SD
@notecove/desktop:test:e2e: e2e/multi-sd-cross-instance.spec.ts:197:7 › Multi-SD Cross-Instance Sync Bugs › Bug 2: Note created in second SD should appear in instance 2
@notecove/desktop:test:e2e: e2e/multi-sd-cross-instance.spec.ts:384:7 › Multi-SD Cross-Instance Sync Bugs › Bug 4: Note title should sync in default SD between instances
@notecove/desktop:test:e2e: e2e/multi-sd-cross-instance.spec.ts:560:7 › Multi-SD Cross-Instance Sync Bugs › Bug 7: Notes list should not empty when switching between SDs
@notecove/desktop:test:e2e: e2e/multi-sd-cross-instance.spec.ts:634:7 › Multi-SD Cross-Instance Sync Bugs › Bug 8: Notes list should not empty in second instance when switching to All Notes
@notecove/desktop:test:e2e: e2e/multi-sd-cross-instance.spec.ts:800:7 › Multi-SD Cross-Instance Sync Bugs › Bug 10: Second instance should show notes from first instance on startup
@notecove/desktop:test:e2e: e2e/multi-sd-cross-instance.spec.ts:910:7 › Multi-SD Cross-Instance Sync Bugs › Bug 11: Editor should show edits from other instance without reloading note
@notecove/desktop:test:e2e: e2e/note-switching.spec.ts:66:7 › Note Switching › should update note title when editing ───────
@notecove/desktop:test:e2e: e2e/note-switching.spec.ts:99:7 › Note Switching › should preserve note content when switching away and back
@notecove/desktop:test:e2e: e2e/note-switching.spec.ts:134:7 › Note Switching › should not corrupt note content on rapid note switching (unmount race condition)
@notecove/desktop:test:e2e: e2e/note-switching.spec.ts:260:7 › Note Switching - Multi-Window › should not clear content in window 2 when switching away in window 1
@notecove/desktop:test:e2e: e2e/note-sync.spec.ts:130:7 › Note Multi-Instance Sync › should sync multiple consecutive edits between separate instances
@notecove/desktop:test:e2e: e2e/profile-picker.spec.ts:172:7 › Profile Picker › should skip picker when --profile flag is used
@notecove/desktop:test:e2e: e2e/scroll-position-recall.spec.ts:148:7 › Scroll Position Recall - Note Switching › should remember scroll position when switching between notes
@notecove/desktop:test:e2e: e2e/scroll-position-recall.spec.ts:194:7 › Scroll Position Recall - Note Switching › should remember scroll position at bottom of note
@notecove/desktop:test:e2e: e2e/scroll-position-recall.spec.ts:229:7 › Scroll Position Recall - Note Switching › should handle multiple note switches correctly
@notecove/desktop:test:e2e: e2e/scroll-position-recall.spec.ts:292:7 › Scroll Position Recall - App Restart › should remember scroll position across app restart
@notecove/desktop:test:e2e: e2e/web-links.spec.ts:388:7 › Web Links - Toolbar Button › should prompt for URL when text is selected
@notecove/desktop:test:e2e: e2e/web-server.spec.ts:237:7 › Web Server › should authenticate with valid token and load app ──
the cross-machine and muilti-sd ones are the particular ones I'm concerned with fixing.
Investigate all of them and see if there are common problems. Some of it may be the way that the sloppy sync works; it may need to be tightened up to reduce some of the variance.
Another place to look is the sync system (activity logging and reading, and crdt manager). The last place is to look in the UI connections to the storage system.
I missed a significant bug because of so many continually failing tests, so I want a reliably fully passing test suite.
I'm open to different approaches to solving for these. I'd also be interested in having some way to do more coordination between notecove processes and the sloppy sync subsystem, so we can set up
coordination points in time to make these non-flaky.
