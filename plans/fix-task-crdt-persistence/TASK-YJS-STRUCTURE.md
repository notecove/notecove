# Task Y.js Document Structure

## Complete Structure

A task in NoteCove is stored as a Y.Doc with the following structure:

```typescript
Y.Doc {
  guid: <taskId>  // The task's UUID serves as the document GUID

  // Y.Map: Core metadata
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
    "projectId": string       // Project UUID (required for tasks)
    "stateId": string         // State ID from project config
    "priority": number | null // 1-5 (1=lowest, 5=highest)
    "typeId": string | null   // Type ID from project config (optional)
    "color": string | null    // TaskColor (red, orange, yellow, etc.)
    "parentTaskId": string | null  // Parent task UUID for subtasks
    "boardPositions": Record<string, {columnId: string, position: number}> | null
  }

  // Y.XmlFragment: Rich text content
  "content": Y.XmlFragment {
    // ProseMirror/TipTap document structure
    // First element is typically a heading with the task title
    // Remaining elements are the task description/body
    <paragraph>Title text here</paragraph>
    <paragraph>Description paragraph 1</paragraph>
    <paragraph>Description paragraph 2</paragraph>
    // ... more content elements
  }

  // Y.Map: Comment threads (optional, lazily created)
  "comments": Y.Map<Y.Map> {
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

      "replies": Y.Map<Y.Map> {
        [replyId]: Y.Map { ... }
      }

      "reactions": Y.Map<Y.Map> {
        [reactionId]: Y.Map { ... }
      }
    }
  }

  // Y.Map: Task relationships (TO BE ADDED)
  "relationships": Y.Map {
    "children": Y.Array<string>      // Array of child task IDs
    "blockers": Y.Array<string>      // Array of blocking task IDs
    "discoveredFrom": Y.Array<string> // Array of source task IDs
  }
}
```

## Current vs. Target State

### Current Implementation (BROKEN)

**Desktop:**

- ✅ Writes `metadata` fields on task creation
- ❌ Does NOT update `metadata` when task is modified
- ❌ Does NOT write `relationships` to CRDT
- ✅ Stores relationships in separate SQL table only

**iOS:**

- ✅ Reads `metadata` fields correctly
- ✅ Expects `relationships` Y.Map (but desktop doesn't write it)
- ✅ Uses `content` for displaying task body

**Result:** Task metadata changes don't sync between instances!

### Target Implementation (FIXED)

**Desktop:**

- ✅ Write all `metadata` fields on creation
- ✅ Update `metadata` when task is modified
- ✅ Write `relationships` to CRDT Y.Map
- ✅ Sync relationships via CRDT, not just SQL

**iOS:**

- ✅ Already correct - reads from CRDT as expected

## Title vs. Description Clarification

Based on your answers:

1. **Title**: Extracted from first element in `content` Y.XmlFragment
   - Currently works this way
   - No change needed
   - NOT duplicated in metadata

2. **Description**: The REST of the `content` Y.XmlFragment after the title
   - Edited with TipTap (rich text)
   - Already technically exists (it's just the content after the first element)
   - The "problem" is we don't have a clean way to set initial description on creation

## What's Missing/Broken

1. **Task updates don't persist metadata to CRDT**
   - When you change state, priority, color, etc. via UI
   - Only SQL database is updated
   - CRDT metadata map is unchanged
   - Fix: Call `noteDoc.updateMetadata()` in `taskRepo.updateTask()`

2. **Relationships not in CRDT**
   - `blocks`, `discovered_from` only in SQL
   - iOS bridge expects them in CRDT
   - Fix: Add `relationships` Y.Map and populate it

3. **No way to set initial description**
   - CLI has `--content` parameter but desktop UI doesn't expose it
   - Can be added later as enhancement

4. **Comments are note-level**
   - This is fine! Comments work on any note, including tasks
   - "Note-level" just means they're part of the note's CRDT, not a separate system
   - No changes needed

## Next Steps

With your answers, I now understand:

- Description = content (TipTap editor) ✅
- Relationships in CRDT (Option A) ✅
- Comments are fine as-is ✅
- Deletion UI in both places (detail panel + context menu) ✅
- Soft delete to recently-deleted ✅
- Phase A then B ✅
- Manual migration (you'll handle 3 tasks) ✅

Ready to proceed to Phase 2: Plan Creation!
