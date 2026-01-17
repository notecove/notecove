# Storage Architecture

This document describes the NoteCove storage layer architecture, including the file layout, CRDT implementation, and binary formats.

## Overview

NoteCove uses a **conflict-free replicated data type (CRDT)** approach for data storage, built on the [Yjs](https://docs.yjs.dev/) library. This enables:

- **Offline-first editing** - Notes are stored locally and work without network
- **Multi-instance sync** - Multiple machines can edit the same notes via cloud storage
- **Automatic conflict resolution** - Concurrent edits merge automatically

### Architecture Layers

```
┌─────────────────────────────────────────────────────────┐
│                  Electron Renderer                       │
│            (ProseMirror editor, React UI)               │
└────────────────────────┬────────────────────────────────┘
                         │ IPC (Y.Doc updates)
┌────────────────────────▼────────────────────────────────┐
│                   Electron Main                          │
│                  (CRDTManager)                          │
│  ┌─────────────────────────────────────────────────┐   │
│  │              packages/desktop                    │   │
│  │  - CRDTManager: orchestrates notes/folders      │   │
│  │  - ActivitySync: cross-instance coordination    │   │
│  │  - DeletionSync: permanent deletion handling    │   │
│  └─────────────────────────────────────────────────┘   │
└────────────────────────┬────────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────┐
│                  packages/shared                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │  Storage Layer                                   │   │
│  │  - NoteStorageManager: note CRDT persistence    │   │
│  │  - FolderStorageManager: folder tree CRDT       │   │
│  │  - DocumentSnapshot: Y.Doc + VectorClock pair   │   │
│  │  - Binary format utilities                       │   │
│  └─────────────────────────────────────────────────┘   │
│  ┌─────────────────────────────────────────────────┐   │
│  │  CRDT Layer                                      │   │
│  │  - NoteDoc: Y.XmlFragment for rich text         │   │
│  │  - FolderTreeDoc: Y.Map for folder hierarchy    │   │
│  └─────────────────────────────────────────────────┘   │
└────────────────────────┬────────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────┐
│            File System (Storage Directory)              │
│  - SQLite database (cache only)                         │
│  - CRDT log files (.crdtlog)                           │
│  - Snapshot files (.crdtsnapshot)                       │
└─────────────────────────────────────────────────────────┘
```

## Storage Directory (SD) Structure

Each Storage Directory (SD) contains all data for notes and tasks. Users can have multiple SDs, and SDs can be placed in cloud-synced folders (iCloud, Google Drive, Dropbox).

```
{SD_PATH}/
├── SD_ID                        # Globally unique SD identifier (Base32)
├── SD_VERSION                   # Storage format version number
├── notes/
│   └── {first}/                 # First character of note ID (sharding)
│       └── {second}/            # Second character of note ID (sharding)
│           └── {noteId}/
│               ├── logs/
│               │   ├── {profileId}.{instanceId}.{timestamp}.crdtlog
│               │   └── ...
│               ├── snapshots/
│               │   └── {profileId}.{instanceId}.{timestamp}.snapshot
│               └── attachments/ # Media files attached to this note
│                   ├── {ordinal}.{ext}          # Media file (0, 1, 2, ...)
│                   └── {ordinal}.meta.json      # Metadata (filename, mimeType, size)
├── tasks/
│   └── {first}/                 # First character of task ID (sharding)
│       └── {second}/            # Second character of task ID (sharding)
│           └── {taskId}/
│               ├── logs/
│               │   ├── {profileId}.{instanceId}.{timestamp}.crdtlog
│               │   └── ...
│               ├── snapshots/
│               │   └── {profileId}.{instanceId}.{timestamp}.snapshot
│               └── attachments/ # Media files attached to this task
│                   ├── {ordinal}.{ext}          # Media file (0, 1, 2, ...)
│                   └── {ordinal}.meta.json      # Metadata (filename, mimeType, size)
├── folders/
│   ├── folder-tree/             # Folder hierarchy (singleton per SD)
│   │   ├── logs/
│   │   │   └── {profileId}.{instanceId}.{timestamp}.crdtlog
│   │   └── snapshots/
│   │       └── {profileId}.{instanceId}.{timestamp}.snapshot
│   └── projects/                # Projects config (singleton per SD)
│       ├── logs/
│       │   └── {profileId}.{instanceId}.{timestamp}.crdtlog
│       └── snapshots/
│           └── {profileId}.{instanceId}.{timestamp}.snapshot
├── activity/
│   └── {instanceId}.log         # Activity log for cross-instance sync
│                                # Format: itemtype|itemid|sequenceno
├── deletion/
│   └── {instanceId}.jsonl       # Deletion log with vector clocks
│                                # Format: {itemType, itemId, timestamp, vectorClock}
└── profiles/
    └── {instanceId}.json        # Presence info for this instance
```

### Key Concepts

- **Instance ID**: A unique Base32 identifier for each running instance of NoteCove (26 characters, lowercase)
- **Profile ID**: A unique Base32 identifier for each user profile (26 characters, lowercase)
- **SD ID**: A globally unique Base32 identifier for the Storage Directory, stored in `SD_ID`
- **Note/Task ID**: A Base32 UUID identifying each note or task (26 characters, lowercase)
- **Sharding**: Directory structure using first two characters of IDs to avoid filesystem performance issues with large directories
- **Ordinal-based Media**: Media attachments numbered sequentially (0, 1, 2, ...) per note/task instead of hash-based

## CRDT Implementation

### Separation of Notes and Tasks

NoteCove stores notes and tasks in separate directory structures:

- **Notes**: Stored in `{SD}/notes/{first}/{second}/{noteId}/`
- **Tasks**: Stored in `{SD}/tasks/{first}/{second}/{taskId}/`

This separation provides:

- **Independent sync**: Notes and tasks can sync independently
- **Scalability**: Each entity type can be optimized separately
- **Future flexibility**: Easy to add new entity types (e.g., whiteboards, calendars)

Both notes and tasks use the same CRDT infrastructure (Yjs documents with Y.XmlFragment for content).

### NoteDoc (packages/shared/src/crdt/note-doc.ts)

Notes use `Y.XmlFragment` to store rich text content compatible with ProseMirror:

```typescript
// Simplified view of NoteDoc structure
class NoteDoc {
  private doc: Y.Doc;
  private fragment: Y.XmlFragment; // Rich text content

  constructor() {
    this.doc = new Y.Doc();
    this.fragment = this.doc.getXmlFragment('content');
  }

  getDoc(): Y.Doc {
    return this.doc;
  }
  getFragment(): Y.XmlFragment {
    return this.fragment;
  }
}
```

The `Y.XmlFragment` maps directly to ProseMirror's document model:

- Headings, paragraphs, lists are `Y.XmlElement` nodes
- Text content is `Y.Text` with marks for formatting (bold, italic, etc.)
- Checkboxes, code blocks, etc. are custom `Y.XmlElement` types

### FolderTreeDoc (packages/shared/src/crdt/folder-tree-doc.ts)

The folder hierarchy uses `Y.Map` for each folder:

```typescript
// Folder structure in Y.Map
interface FolderData {
  id: string;
  name: string;
  parentId: string | null; // null = root folder
  sdId: string;
  order: number; // Sort order within parent
  deleted: boolean; // Soft-delete flag
}

// The FolderTreeDoc stores a Y.Map<string, FolderData>
```

### Activity Log System

The activity log provides efficient cross-instance sync coordination. Each instance maintains its own activity log at `{SD}/activity/{instanceId}.log`:

**Format:** `itemtype|itemid|sequenceno`

**Item Types:**

- `note` - Note CRDT update
- `task` - Task CRDT update
- `folder` - Folder tree update
- `project` - Project config update
- `media-note` - Media attached to note
- `media-task` - Media attached to task

**Example entries:**

```
note|a1b2c3d4e5f6...|1
note|a1b2c3d4e5f6...|2
task|z9y8x7w6v5u4...|1
media-note|a1b2c3d4e5f6...|0
media-note|a1b2c3d4e5f6...|1
folder|0|1
project|0|1
```

**Special case:** Singleton items (folders, projects) use `0` as the item ID since there's only one per SD.

**Benefits:**

- **Fast polling**: Other instances can quickly scan for new activity
- **Minimal I/O**: Only read new entries since last check
- **Ordered playback**: Sequence numbers ensure correct ordering
- **Type-specific sync**: Process only the item types you care about

### Deletion Log System

The deletion log tracks permanent deletions with vector clocks for conflict resolution. Each instance maintains its own deletion log at `{SD}/deletion/{instanceId}.jsonl`:

**Format:** JSON Lines (one JSON object per line)

**Schema:**

```typescript
interface DeletionLogEntry {
  itemType: 'note' | 'task' | 'folder' | 'project';
  itemId: string;
  timestamp: number; // Unix milliseconds
  vectorClock: VectorClock; // Tracks which updates were included
}
```

**Example entries:**

```jsonl
{"itemType":"note","itemId":"a1b2c3d4e5f6...","timestamp":1702234567890,"vectorClock":{"instance1":{"sequence":42,"offset":8192,"file":"..."}}}
{"itemType":"task","itemId":"z9y8x7w6v5u4...","timestamp":1702234600000,"vectorClock":{"instance1":{"sequence":17,"offset":2048,"file":"..."}}}
```

**Benefits:**

- **Conflict resolution**: Vector clock determines "last write wins" for delete vs. update conflicts
- **Garbage collection**: Old CRDT files can be cleaned up safely after deletion syncs
- **Audit trail**: Full history of deletions with timestamps
- **Idempotent**: Re-applying same deletion is safe

### DocumentSnapshot (packages/shared/src/storage/document-snapshot.ts)

The `DocumentSnapshot` class ensures the Y.Doc and its vector clock are always properly paired:

```typescript
class DocumentSnapshot {
  private doc: Y.Doc;
  private vectorClock: VectorClock;

  // Apply update with strict sequence validation
  applyUpdate(
    update: Uint8Array,
    instanceId: string,
    sequence: number,
    offset: number,
    file: string,
    origin?: unknown
  ): void {
    // Validates sequence is next expected for this instance
    // Applies update to Y.Doc
    // Updates vector clock atomically
  }
}
```

Key invariants:

- Vector clock is ONLY updated when updates are applied to the document
- Sequence numbers per instance must be contiguous (no gaps)
- The `origin` parameter allows distinguishing update sources (e.g., `'ipc'` for renderer-initiated)

### Ordinal-Based Media Storage

Media attachments use sequential ordinal numbers and are stored directly within each item's directory:

**Storage Structure:**

```
{SD}/notes/{first}/{second}/{noteId}/
├── logs/
├── snapshots/
└── attachments/
    ├── 0.png
    ├── 0.meta.json
    ├── 1.jpg
    ├── 1.meta.json
    └── 2.pdf
    └── 2.meta.json

{SD}/tasks/{first}/{second}/{taskId}/
├── logs/
├── snapshots/
└── attachments/
    ├── 0.png
    ├── 0.meta.json
    └── 1.jpg
    └── 1.meta.json
```

**Metadata Format:**

```json
{
  "filename": "screenshot.png",
  "mimeType": "image/png",
  "size": 1234567,
  "created": 1702234567890
}
```

**Content References:**
In note/task content, media is referenced by ordinal:

```markdown
![](notecove://media/note/SD_ID/NOTE_ID/0)
![](notecove://media/task/SD_ID/TASK_ID/1)
```

**Benefits:**

- **Lifecycle Binding**: Attachments live/die with their parent item
- **Simple Cross-SD Moves**: Move entire item directory (logs, snapshots, attachments)
- **Easy Cleanup**: Delete item directory, attachments are automatically removed
- **Deterministic Ordering**: Attachments numbered in order added
- **Human-Readable**: Easy to understand structure in file browser
- **Original Filenames**: Preserved in metadata for export

**Backward Compatibility:**
Legacy hash-based media (`{SD}/media/{hash}.{ext}`) is still supported for reading but new attachments use the ordinal-based structure within item directories.

## Binary File Formats

### CRDT Log Format (.crdtlog)

Append-only log files store incremental Yjs updates:

```
┌─────────────────────────────────────────────────────────┐
│ Header (5 bytes)                                         │
│  ├─ Magic: 0x4E434C47 ("NCLG") [4 bytes, big-endian]   │
│  └─ Version: 1 [1 byte]                                 │
├─────────────────────────────────────────────────────────┤
│ Record 1                                                 │
│  ├─ Sequence Number [varint, LEB128]                    │
│  ├─ Data Length [varint, LEB128]                        │
│  └─ Update Data [variable length bytes]                 │
├─────────────────────────────────────────────────────────┤
│ Record 2                                                 │
│  └─ ...                                                  │
└─────────────────────────────────────────────────────────┘
```

- **Varint encoding**: Uses unsigned LEB128 for compact integer storage
- **Sequence numbers**: Start at 1, must be contiguous per file
- **Update data**: Raw Yjs update bytes

For detailed binary format specifications, see [Storage Format Design](/technical_documents/STORAGE-FORMAT-DESIGN).

### Snapshot Format (.crdtsnapshot)

Periodic full-state captures for faster loading:

```
┌─────────────────────────────────────────────────────────┐
│ Header (6 bytes)                                         │
│  ├─ Magic: 0x4E435353 ("NCSS") [4 bytes, big-endian]   │
│  ├─ Version: 1 [1 byte]                                 │
│  └─ Status: 0x00=incomplete, 0x01=complete [1 byte]    │
├─────────────────────────────────────────────────────────┤
│ Vector Clock [JSON, null-terminated]                    │
│  └─ { "instanceId": { sequence, offset, file }, ... }  │
├─────────────────────────────────────────────────────────┤
│ State Length [4 bytes, big-endian]                      │
├─────────────────────────────────────────────────────────┤
│ Y.Doc State [variable length bytes]                     │
│  └─ Output of Y.encodeStateAsUpdate(doc)               │
└─────────────────────────────────────────────────────────┘
```

- **Status byte**: Used as a "flag byte" for cloud storage safety (see [Sync Mechanism](/architecture/sync-mechanism))
- **Vector clock**: Tracks exactly which updates are included in this snapshot
- **State**: Full Yjs document state for fast reconstruction

## Vector Clock

The vector clock tracks sync progress per instance:

```typescript
interface VectorClock {
  [instanceId: string]: {
    sequence: number; // Highest applied sequence number
    offset: number; // Byte offset in the log file
    file: string; // Log file name
  };
}
```

Example:

```json
{
  "macbook-abc123": {
    "sequence": 42,
    "offset": 8192,
    "file": "macbook-abc123_1702234567890.crdtlog"
  },
  "iphone-xyz789": { "sequence": 17, "offset": 2048, "file": "iphone-xyz789_1702234600000.crdtlog" }
}
```

This allows:

- Detecting which updates have been applied
- Resuming sync from the correct position
- Validating update ordering (no gaps allowed)

## Cross-Instance Sync Flow

The following diagram shows how changes sync between instances via cloud storage:

```mermaid
graph TD
    A[Instance A: Edit Note] --> B[Write CRDT update to .crdtlog]
    B --> C[Append to activity log: note|noteId|seq]
    C --> D[Cloud Storage Sync]
    D --> E[Instance B: Polling detects new activity]
    E --> F[Read new .crdtlog records]
    F --> G[Apply updates to Y.Doc]
    G --> H[Update SQLite cache]
    H --> I[Notify UI of changes]

    style A fill:#e1f5ff
    style D fill:#fff4e6
    style I fill:#e8f5e9
```

### Sync Components

1. **Activity Log**: Fast polling to detect what changed
2. **CRDT Log Files**: Contain the actual update data
3. **Deletion Logs**: Track permanent deletions with vector clocks
4. **File Watching**: Detect changes from cloud sync
5. **Polling Groups**: Efficient scanning of activity logs

## Loading a Note

```mermaid
sequenceDiagram
    participant App as CRDTManager
    participant NSM as NoteStorageManager
    participant FS as File System
    participant Doc as DocumentSnapshot

    App->>NSM: loadNote(noteId)
    NSM->>FS: Find best snapshot
    alt Snapshot exists
        FS-->>NSM: snapshot.crdtsnapshot
        NSM->>Doc: fromStorage(state, vectorClock)
    else No snapshot
        NSM->>Doc: createEmpty()
    end
    NSM->>FS: List log files
    FS-->>NSM: [instanceA.crdtlog, instanceB.crdtlog]
    loop Each log file
        NSM->>FS: Read records after vector clock position
        NSM->>Doc: applyUpdate(update, instanceId, seq, offset, file)
    end
    NSM-->>App: DocumentSnapshot
```

## Saving Updates

When the user edits a note:

```mermaid
sequenceDiagram
    participant Renderer as Renderer (ProseMirror)
    participant Main as Main (CRDTManager)
    participant NSM as NoteStorageManager
    participant AL as ActivityLogger

    Renderer->>Main: IPC: note:applyUpdate(noteId, update)
    Main->>NSM: appendUpdate(noteId, update)
    NSM->>NSM: Write to .crdtlog file
    NSM-->>Main: { sequence, offset, file }
    Main->>Main: snapshot.applyUpdate(..., origin='ipc')
    Main->>AL: recordNoteActivity(noteId, sequence)
    Main-->>Renderer: Success
```

Note: The `origin='ipc'` parameter prevents double-writes when the Y.Doc's `'update'` event fires.

## Key Files Reference

### Core Storage Layer

| File                        | Location                       | Purpose                     |
| --------------------------- | ------------------------------ | --------------------------- |
| `document-snapshot.ts`      | `packages/shared/src/storage/` | Y.Doc + VectorClock pairing |
| `note-storage-manager.ts`   | `packages/shared/src/storage/` | Note CRDT persistence       |
| `task-storage-manager.ts`   | `packages/shared/src/storage/` | Task CRDT persistence       |
| `folder-storage-manager.ts` | `packages/shared/src/storage/` | Folder tree persistence     |
| `projects-storage.ts`       | `packages/shared/src/storage/` | Projects config persistence |
| `binary-format.ts`          | `packages/shared/src/storage/` | LEB128 varint encoding      |
| `log-reader.ts`             | `packages/shared/src/storage/` | Read .crdtlog files         |
| `log-writer.ts`             | `packages/shared/src/storage/` | Write .crdtlog files        |
| `snapshot-reader.ts`        | `packages/shared/src/storage/` | Read .crdtsnapshot files    |
| `snapshot-writer.ts`        | `packages/shared/src/storage/` | Write .crdtsnapshot files   |
| `image-storage.ts`          | `packages/shared/src/storage/` | Ordinal-based media storage |

### CRDT Documents

| File                 | Location                    | Purpose                    |
| -------------------- | --------------------------- | -------------------------- |
| `note-doc.ts`        | `packages/shared/src/crdt/` | Note Y.XmlFragment wrapper |
| `task-doc.ts`        | `packages/shared/src/crdt/` | Task Y.XmlFragment wrapper |
| `folder-tree-doc.ts` | `packages/shared/src/crdt/` | Folder Y.Map wrapper       |
| `projects-doc.ts`    | `packages/shared/src/crdt/` | Projects Y.Map wrapper     |

### Sync Coordination

| File                    | Location                              | Purpose                    |
| ----------------------- | ------------------------------------- | -------------------------- |
| `crdt-manager.ts`       | `packages/desktop/src/main/crdt/`     | Main process orchestration |
| `activity-logger.ts`    | `packages/desktop/src/main/activity/` | Activity log writer        |
| `activity-sync.ts`      | `packages/desktop/src/main/activity/` | Activity log reader/sync   |
| `deletion-logger.ts`    | `packages/desktop/src/main/deletion/` | Deletion log writer        |
| `deletion-sync.ts`      | `packages/desktop/src/main/deletion/` | Deletion log reader/sync   |
| `sd-watcher-manager.ts` | `packages/desktop/src/main/`          | File system watching       |

## Next Steps

- [Learn about sync mechanism](/architecture/sync-mechanism)
- [Understand data models](/architecture/data-models)
- [View detailed format specification](/technical_documents/STORAGE-FORMAT-DESIGN)
- [Explore the tech stack](/architecture/tech-stack)
