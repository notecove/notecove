# Developer & Debug Tools

NoteCove includes powerful diagnostic tools for debugging storage issues, inspecting CRDT files, and understanding sync behavior.

## Storage Inspector

The Storage Inspector provides a low-level view of your storage directory, similar to Wireshark for network packets.

### Opening the Storage Inspector

**Menu**: Tools > Advanced > Storage Inspector

**Keyboard**: `Cmd/Ctrl+Shift+I` (Desktop only)

### Features

**Directory Tree**:

- Browse entire storage directory structure
- See notes, tasks, folders, projects, media, activity logs
- Sharded directory visualization
- File type detection and icons

**File Details**:

- File size and modification time
- CRDT log record counts
- Snapshot vector clock information
- Activity log entry counts

**Hex Viewer**:

- Low-level binary inspection
- Color-coded byte groups:
  - **Header**: Magic number, version
  - **Metadata**: Sequence numbers, lengths
  - **Data**: CRDT update payloads
- Offset display (hex and decimal)
- ASCII representation

**Structured View**:

- Parse CRDT logs into readable records
- Show sequence numbers and data lengths
- Extract vector clocks from snapshots
- Display activity log entries

### Use Cases

**Debugging Sync Issues**:

1. Open Storage Inspector
2. Navigate to problematic note/task
3. Check for missing log files
4. Verify sequence numbers are contiguous
5. Inspect vector clock for gaps

**Understanding Storage Layout**:

1. Browse notes/ or tasks/ directory
2. See sharding in action (first/second/)
3. Understand file organization
4. Verify migration completed correctly

**Low-Level Inspection**:

1. Select a .crdtlog file
2. Open hex viewer
3. See binary format structure
4. Verify magic numbers and versions

## Item Info

Get detailed metadata and storage information for any note or task.

### Opening Item Info

**Menu**: Tools > Advanced > Item Info

**Keyboard**: `Cmd/Ctrl+I` (Desktop only)

**Context**: Must have a note or task open in editor

### Information Displayed

**Item Metadata**:

- Title
- Created timestamp
- Modified timestamp
- Folder location
- Pinned status
- Deleted status

**Storage Details**:

- Storage directory path (sharded)
- Number of CRDT log files
- Number of snapshot files
- Total file size (all logs + snapshots)

**Sync Status**:

- Vector clock per instance
- Latest sequence numbers
- Activity log entries

### Use Cases

**Verify Storage Path**:

- Check if note/task is in correct shard
- Verify path format after migration
- Confirm file locations

**Monitor Disk Usage**:

- See how much space a note/task uses
- Identify large CRDT logs
- Decide when to create snapshots

**Debug Sync**:

- Check if updates are being written
- Verify activity log entries exist
- See which instances have updated

## View Item JSON

Export full item data as JSON for debugging or analysis.

### Opening View Item JSON

**Menu**: Tools > Advanced > View Item JSON

**Keyboard**: `Cmd/Ctrl+J` (Desktop only)

**Context**: Must have a note or task open in editor

### JSON Contents

**Metadata**:

```json
{
  "id": "a1b2c3d4e5f6g7h8j9k0m1n2p3q4",
  "title": "My Note",
  "sdId": "storage-directory-id",
  "folderId": "folder-id-or-null",
  "created": 1702234567890,
  "modified": 1702234600000,
  "deleted": false,
  "pinned": false,
  "contentPreview": "Preview text..."
}
```

**Editor Content**:

```json
{
  "editorContent": {
    "type": "doc",
    "content": [
      {
        "type": "heading",
        "attrs": { "level": 1 },
        "content": [{ "type": "text", "text": "My Note" }]
      },
      {
        "type": "paragraph",
        "content": [{ "type": "text", "text": "Content here" }]
      }
    ]
  }
}
```

**Task-Specific** (if task):

```json
{
  "projectId": "project-id",
  "stateId": "in-progress",
  "priority": 2,
  "typeId": "feature",
  "slug": "PROJ-123"
}
```

### Use Cases

**Debug Editor Issues**:

- See exact ProseMirror document structure
- Verify mark and node formatting
- Identify malformed content

**Export Data**:

- Copy full item data
- Use in external tools
- Archive item information

**Understand Schema**:

- See how NoteCove stores data
- Learn ProseMirror document format
- Study task metadata structure

## Sync Events Log

Monitor real-time sync activity across your storage directory.

### Opening Sync Events

**Menu**: Tools > Advanced > Sync Events

**Keyboard**: `Cmd/Ctrl+Shift+S` (Desktop only)

### Event Types

**Note Events**:

- Note created
- Note updated
- Note deleted
- Note moved to folder

**Task Events**:

- Task created
- Task updated
- Task state changed
- Task priority changed

**Folder Events**:

- Folder created
- Folder renamed
- Folder moved
- Folder deleted

**Sync Events**:

- Activity log polled
- CRDT update applied
- Snapshot created
- File watcher triggered

### Use Cases

**Monitor Sync**:

- Watch changes sync in real-time
- Verify polling intervals
- See file watcher triggers

**Debug Performance**:

- Identify excessive updates
- Find polling bottlenecks
- Monitor memory usage

**Understand Workflow**:

- See event sequence
- Learn sync timing
- Verify proper ordering

## Console Commands

Advanced users can use the developer console for diagnostics.

### Opening Developer Console

**Menu**: View > Toggle Developer Tools

**Keyboard**: `Cmd/Ctrl+Shift+I` (same as Storage Inspector shortcut)

### Useful Commands

**Check vector clock**:

```javascript
await window.electronAPI.note.getInfo('note-id');
```

**List all storage directories**:

```javascript
await window.electronAPI.storageDir.list();
```

**Get note metadata**:

```javascript
await window.electronAPI.note.get('note-id');
```

**Search notes**:

```javascript
await window.electronAPI.note.search('search query');
```

## Activity Log Inspector

View and analyze activity logs for sync debugging.

### Activity Log Format

```
note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|1
note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|2
task|z9y8x7w6v5u4t3s2r1q0p9n8m7k6|1
folder|0|1
project|0|1
media-note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|0
```

### Reading Activity Logs

1. **Navigate**: Storage Inspector → activity/ directory
2. **Select**: {instanceId}.log file
3. **View**: See all activity entries
4. **Filter**: Search for specific item types or IDs

### Use Cases

**Track Updates**:

- See update sequence for an item
- Verify sequence numbers increment correctly
- Identify missing sequences

**Debug Polling**:

- Check if new entries are being written
- Verify format is correct
- See which instances are active

## Deletion Log Inspector

Inspect deletion logs and vector clocks.

### Deletion Log Format

```jsonl
{
  "itemType": "note",
  "itemId": "a1b2c3...",
  "timestamp": 1702234567890,
  "vectorClock": {
    "instance1": {
      "sequence": 42,
      "offset": 8192,
      "file": "..."
    }
  }
}
```

### Reading Deletion Logs

1. **Navigate**: Storage Inspector → deletion/ directory
2. **Select**: {instanceId}.jsonl file
3. **View**: See deletion entries with vector clocks

### Use Cases

**Conflict Resolution**:

- Understand delete vs. update conflicts
- Verify vector clock data
- Debug resurrection scenarios

**Audit Trail**:

- See when items were deleted
- Identify which instance deleted
- Track deletion history

## Migration Verification

Verify storage migration completed correctly.

### Using Storage Inspector

1. **Open Storage Inspector**
2. **Check structure**:
   - [ ] notes/ directory has sharding (first/second/)
   - [ ] tasks/ directory has sharding
   - [ ] SD_ID file exists (Base32)
   - [ ] SD_VERSION shows "2"
3. **Verify IDs**:
   - [ ] All IDs are lowercase Base32 (26 chars)
   - [ ] No mixed-case UUIDs
   - [ ] No Base64url IDs
4. **Check attachments**:
   - [ ] Attachments stored in item directories (notes/{first}/{second}/{id}/attachments/)
   - [ ] Files use ordinal naming (0.png, 1.jpg)
   - [ ] Metadata files exist ({ordinal}.meta.json)
   - [ ] No legacy media/ directory (or only contains old hash-based files)

### Manual Verification

**Count items**:

```bash
# Count notes (should match pre-migration count)
find {SD}/notes -type d -depth 3 | wc -l

# Count tasks
find {SD}/tasks -type d -depth 3 | wc -l
```

**Check ID format**:

```bash
# All IDs should be lowercase Base32
find {SD}/notes -type d -depth 3 -exec basename {} \; | grep -v '^[0-9a-v]\{26\}$'
# Should output nothing (no non-Base32 IDs)
```

## Performance Monitoring

### Database Stats

Check SQLite cache performance:

1. **Open console**: View > Toggle Developer Tools
2. **Run query**:
   ```javascript
   await window.electronAPI.database.stats();
   ```
3. **See**:
   - Note count
   - Task count
   - Folder count
   - Database size

### File System Stats

Monitor storage directory size:

**macOS/Linux**:

```bash
du -sh /path/to/storage-directory
```

**Windows**:

```powershell
Get-ChildItem -Path "path\to\storage-directory" -Recurse | Measure-Object -Property Length -Sum
```

### Memory Usage

Monitor NoteCove's memory usage:

1. **Open Activity Monitor** (macOS) / **Task Manager** (Windows)
2. **Find NoteCove** process
3. **Monitor**:
   - Main process memory
   - Renderer process memory
   - Total memory usage

## Debugging Tips

### Sync Not Working

1. **Check activity logs**: Are new entries being written?
2. **Verify file watching**: Is file watcher running?
3. **Check polling**: Is polling interval too long?
4. **Inspect vector clocks**: Are there gaps?

### Missing Notes/Tasks

1. **Open Storage Inspector**: Does file exist?
2. **Check database**: Is item in SQLite cache?
3. **Verify ID**: Is ID format correct (Base32)?
4. **Check deletion logs**: Was item deleted?

### Performance Issues

1. **Check database size**: Is SQLite too large?
2. **Monitor CRDT logs**: Are logs growing too large?
3. **Create snapshots**: Reduce log replay time
4. **Check polling frequency**: Is polling too aggressive?

## Safety Warnings

::: danger
**Never manually edit storage directory files!**

Editing CRDT logs, snapshots, or activity logs can corrupt your data and break sync.
:::

::: warning
**Use developer tools only for inspection, not modification.**

These tools are for debugging and understanding, not for making changes.
:::

## Related Documentation

- [Storage Architecture](/architecture/storage-architecture) - How data is stored
- [Sync Coordination](/technical_documents/sync-coordination) - Activity and deletion logs
- [Storage Migration](/guide/storage-migration) - Migration process and verification
- [Backup & Recovery](/guide/backup-recovery) - Protecting your data
