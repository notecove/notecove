# Questions for Separate Task Storage Feature

## Current Understanding

Based on code analysis:

- **Current note storage**: `{SD}/notes/{noteId}/logs/` and `{SD}/notes/{noteId}/snapshots/`
- **Current folder storage**: `{SD}/folders/logs/` and `{SD}/folders/snapshots/` (singleton per SD)
- **Current project storage**: `{SD}/projects/logs/` and `{SD}/projects/snapshots/` (singleton per SD)
- **Activity log format**: `noteId|profileId|sequenceNumber` in files like `{profileId}.{instanceId}.log`
- **Activity log location**: `{SD}/activity/`

## Questions

### 1. Activity Log Format - Item Type Representation

You mentioned the new format should be `{itemtype}|{itemid}|{sequenceno}` where itemtype is one of `project`, `task`, `note`, `folder`.

**Question 1a**: For folder and project (which are singletons per SD), should we:

- **Option A**: Use a fixed dummy ID like `singleton` → `folder|singleton|523`
- **Option B**: Omit the itemid entirely → `folder|523` (inconsistent field count)
- **Option C**: Use the SD ID as the item ID → `folder|{sdId}|523`

**Preferred approach?**

A - use `0` as the value

**Question 1b**: The current profileId is stored but not used in the line format parsing (it's in the filename). Should we keep profileId in the new format or drop it?

- Current: `noteId|profileId|sequenceNumber`
- Proposed: `itemtype|itemid|sequenceNumber` (no profileId)

Is this intentional?

drop it, it's redundant

### 2. Task Storage Structure

**Question 2a**: Tasks currently share the same directory structure as notes (`notes/{taskId}/logs/`). Should tasks have:

- **Option A**: Identical structure to notes → `{SD}/tasks/{taskId}/logs/` and `{SD}/tasks/{taskId}/snapshots/`
- **Option B**: Different structure (if so, what?)

**Question 2b**: Do tasks need snapshot support, or only log files?

A

### 3. Backward Compatibility & Migration

**Question 3a**: How should we handle existing tasks that are currently stored in `{SD}/notes/{taskId}/logs/`?

- **Option A**: Auto-migrate on app startup (move files from `notes/` to `tasks/`)
- **Option B**: Read from old location if new doesn't exist (transparent fallback)
- **Option C**: Require manual migration
- **Option D**: Leave old tasks in place, only new tasks use new location

Don't worry about migrating existing tags -- there's no data that's worth preserving

**Question 3b**: For activity logs, should we:

- **Option A**: Support both old and new formats during transition (dual read)
- **Option B**: Migrate old activity log entries to new format on startup
- **Option C**: Start fresh with new format (old logs become stale)

Option C. I figure to create new profiles to attach to any SDs that have anything worth retaining

### 4. Activity Monitoring Scope

**Question 4**: You mentioned "the activity directory is the only directory that instances need to watch."

Currently, desktop has watchers on:

- `{SD}/folders/logs/` (folder CRDT changes)
- `{SD}/projects/logs/` (project CRDT changes)
- `{SD}/notes/{noteId}/logs/` (individual note changes via ActivitySync)
- `{SD}/activity/` (activity logs)
- `{SD}/deleted/` (deletion logs)

Should all of these become activity-log-based, or only the note/task/folder/project changes? What about:

- Deletion logs (`{SD}/deleted/`)
- Image storage changes
- Direct file system events (file add/delete)

All of these should become activity-log based. yes with deletion logs (I forgot to mention those).
While we're doing this, Using content addressable storage for images, while it dedups content which is good, it complicates garbage collection and copying notes across SDs.
If they're more stored as `{noteid}_{ordinal}.{extension}` where ordinal starts at 0 and increases for subsequent attachments, GC is straightforward, as is copying/duplication.
And activity for images is implied for creation to let an instance know it expects it to show up. Deletions go through the delete logs.

I don't think we need to do anything about Direct file system events though.

We might watch individual tasks, notes, etc in the event that the activity log says there's something new and it just hasn't replicated yet. So there will still be other watchers, they're just limited in scope and what they're looking for, rather than continually watching all the things.

### 5. iOS Project/Task Support

**Question 5a**: The iOS codebase currently has:

- Notes support (full CRDT, activity logging)
- Folders support (full CRDT)
- No visible project or task support in Swift files

Should this feature:

- **Option A**: Add full project/task support to iOS (CRDT, activity logging, UI)
- **Option B**: Only add project/task activity logging infrastructure (no UI yet)
- **Option C**: Desktop only for now, iOS separately later

**Question 5b**: If iOS should support projects/tasks, is there a separate feature request for the iOS UI components, or should this feature include them?

ios task/project support is coming, just not yet. So do what you do in preparation that it will come shortly.

### 6. Sequence Number Management

**Question 6a**: Currently, sequence numbers are per-note-per-instance. With the new structure:

- Should sequence numbers be per-item-per-instance (separate sequences for each note/task/folder/project)?
- Or per-item-type-per-instance (one sequence counter for all notes, one for all tasks, etc.)?

there should be different for each note, task, folder collection (i.e. not one per individual folder, but the folder tree), project collection (like folders)

**Question 6b**: For singleton items (folders, projects), does each change get its own sequence, or does the sequence represent something else?

the sequence is for the collection of folders, and the collection of projects.

### 7. File Watching Performance

**Question 7**: If we remove direct directory watchers and rely only on activity log watching:

- How do we detect when a remote instance writes a CRDT file? (The activity log says "note X changed", but the CRDT file might not be synced yet)
- Currently we have `checkCRDTLogExists()` to verify files synced before reloading. Will this still work with activity-only watching?

if we have activity but the crdt file isn't synced, this is where polling groups come into play -- there's a two level thing where we look for changes with a backoff at first, then a periodic scan.

### 8. Testing Strategy

**Question 8**: Should this feature include:

- Unit tests for new activity log format parsing?
- Integration tests for task storage paths?
- Cross-instance sync tests (desktop ↔ desktop, desktop ↔ iOS)?
- E2E tests for the full flow?
- Migration tests?

All of the above?

all the above. Don't worry about migration though, as mentioned before.

### 9. Deletion Sync

**Question 9**: Currently deletion sync uses a separate `{SD}/deleted/` directory with its own format. Should deletions:

- **Option A**: Also use the activity log format (`delete|note|{noteId}|{timestamp}`)
- **Option B**: Stay in the separate deleted/ directory
- **Option C**: Hybrid (activity log points to deletion records)

give me pros and cons here. Activity is CU of CRUD, having it be the CUD of CRUD would make a lot of sense, though while activity can roll, as the polling group will eventually catch things up, deletes need to be permanent forever (or at least a very long time), unless we have a smarter compaction. There's already soft delete, but for perm delete, we might want to track vector clocks in the delete record in the event that the item is resurrected, because that can happen in the case of things like cross-sd note moves.

### 10. Website Documentation

**Question 10**: This is an internal storage architecture change. Should the website documentation:

- **Option A**: Not mention it (internal implementation detail)
- **Option B**: Document it in a technical architecture section
- **Option C**: Update the "How it works" section to reflect new storage structure

C

## Summary

Most critical questions for immediate clarification:

1. **Q1a & Q1b**: Activity log format for singletons and profileId
2. **Q3a & Q3b**: Migration strategy for existing data
3. **Q5a & Q5b**: iOS scope (infrastructure only vs full feature)
4. **Q7**: File watching strategy without direct directory watchers
