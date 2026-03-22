# Task CRDT Structure

## Overview

Tasks in NoteCove are notes with `isTask=true` metadata. They use the same Y.js CRDT structure as regular notes, with additional task-specific fields in the metadata map.

## Y.Doc Structure

```typescript
Y.Doc {
  guid: <taskId>  // The task's UUID serves as the document GUID

  "metadata": Y.Map {
    // Note-level fields
    "id": string              // Task ID (UUID)
    "created": number         // Unix timestamp in ms
    "modified": number        // Unix timestamp in ms
    "sdId": string            // Storage Directory ID
    "folderId": string | null // Folder ID (null for unfiled)
    "deleted": boolean        // Soft delete flag
    "pinned": boolean         // Pinned status

    // Task-specific fields
    "isTask": boolean         // Always true for tasks
    "title": string | null    // Task title (plain text, stored in metadata for tasks; null for notes)
    "projectId": string       // Project UUID (required for tasks)
    "stateId": string         // State ID from project config
    "priority": number | null // 1-5 (1=highest, 5=lowest)
    "typeId": string | null   // Type ID from project config (optional)
    "parentTaskId": string | null  // Parent task UUID for subtasks
    "assigneeId": string | null   // Assignee identifier (freeform string; null if unassigned)
    "boardPositions": Record<string, {columnId: string, position: number}> | null
    "listPosition": string | null          // Fractional index for manual ordering in task list view
    "folderListPosition": string | null    // Fractional index for unified manual sort in folder list view
  }

  "content": Y.XmlFragment {
    // ProseMirror/TipTap document structure for task description
    // Title is stored separately in metadata.title (plain text)
    // All content here is the task description (rich text)
    <paragraph>Description paragraph 1</paragraph>
    <paragraph>Description paragraph 2</paragraph>
    <paragraph>Description paragraph 3</paragraph>
  }

  "comments": Y.Map<Y.Map> {
    // Comment threads (optional, lazily created)
    [threadId]: Y.Map {
      "id": string
      "noteId": string
      "anchorStart": Uint8Array
      "anchorEnd": Uint8Array
      "originalText": string
      "authorId": string
      "authorName": string
      "authorHandle": string
      "content": string
      "created": number
      "modified": number
      "resolved": boolean
      "resolvedBy": string | undefined
      "resolvedAt": number | undefined

      "replies": Y.Array<Y.Map> {
        // Ordered array of reply maps; each element is a Y.Map with reply fields
        Y.Map { /* reply fields */ }
      }

      "reactions": Y.Array<Y.Map> {
        // Ordered array of reaction maps; each element is a Y.Map with reaction fields
        Y.Map { /* reaction fields */ }
      }
    }
  }

  "relationships": Y.Map {
    // Task relationships (parent-child handled via parentTaskId in metadata)
    "blockers": Y.Array<string>      // Array of blocking task IDs
    "discoveredFrom": Y.Array<string> // Array of source task IDs
  }
}
```

## Field Definitions

### Core Metadata

- **id**: Unique identifier for the task (UUID)
- **created**: Task creation timestamp (milliseconds since epoch)
- **modified**: Last modification timestamp (milliseconds since epoch)
- **sdId**: Storage Directory ID where the task resides
- **folderId**: Parent folder ID, or null if task is not in a folder
- **deleted**: Soft delete flag (true if in recently-deleted)
- **pinned**: Whether task is pinned in the UI

### Task-Specific Metadata

- **isTask**: Discriminator field (always true for tasks)
- **title**: Task title as plain text, stored directly in metadata (null for regular notes)
- **projectId**: UUID of the project this task belongs to
- **stateId**: Current state from the project's state configuration
- **priority**: Task priority level (1=highest, 5=lowest), or null if not set
- **typeId**: Task type from project's type configuration, or null if not set
- **parentTaskId**: UUID of parent task for subtask hierarchy, or null if top-level
- **assigneeId**: Freeform string identifying the assignee (e.g. a username or handle), or null if unassigned
- **boardPositions**: Map of board IDs to {columnId, position} for Kanban boards
- **listPosition**: Fractional index string for manual ordering in task list view, or null for default ordering. Used by both tasks and regular notes.
- **folderListPosition**: Fractional index string for unified manual sort in folder list view (notes and tasks intermixed), or null for default ordering. Used by both tasks and regular notes.

### Content Structure

The `content` Y.XmlFragment stores the task's rich text **description** only:

- **Title**: Stored separately in the `title` metadata field (plain text)
- **Description**: All content in the Y.XmlFragment (rich text via TipTap/ProseMirror)

This separation allows:

- Clean title management without parsing content
- Rich text descriptions with full TipTap/ProseMirror capabilities
- Faster title updates without touching the content CRDT

**Note**: Regular notes (isTask=false) continue to extract their title from the first line of content. Only tasks use the separate title field.

### Relationships

Task relationships are stored in the `relationships` Y.Map:

- **blockers**: Y.Array of task IDs that block this task
- **discoveredFrom**: Y.Array of task IDs where this task was discovered

The parent-child relationship is handled through `parentTaskId` in metadata rather than in the relationships map.

### Comments

Comments use the same structure as regular notes. They are anchored to positions in the content fragment and support:

- Thread creation with original text context
- Replies to threads (stored as `Y.Array<Y.Map>` — ordered, append-only)
- Emoji reactions on threads and replies (stored as `Y.Array<Y.Map>` — ordered, append-only)
- Resolve/unresolve status

Note: `replies` and `reactions` use `Y.Array` rather than `Y.Map` so that insertion order is preserved and concurrent additions never collide on the same key.

## Storage Location

Tasks are stored in sharded directories within the storage directory:

```
{SD}/tasks/{first-char}/{second-char}/{taskId}/logs/*.crdtlog
```

For example, a task with ID `abc123...` would be stored at:

```
{SD}/tasks/a/b/abc123.../logs/
```

## Cross-Platform Compatibility

All platforms (desktop, iOS, CLI) read and write the same CRDT structure:

- **Desktop**: Uses `NoteDoc` class from `@notecove/shared`
- **iOS**: Uses JavaScript bridge with `extractTaskMetadata()` function
- **CLI**: Uses desktop's IPC API which operates on the CRDT

Changes to task metadata must be written to both:

1. The CRDT metadata map (for cross-instance sync)
2. The local SQL database (for fast querying)

## Implementation References

- CRDT class: `packages/shared/src/crdt/note-doc.ts`
- iOS bridge: `packages/shared/src/ios-bridge.ts` (extractTaskMetadata)
- Desktop handlers: `packages/desktop/src/main/ipc/handlers/task-handlers.ts`
- Task repository: `packages/desktop/src/main/database/task-repository.ts`
