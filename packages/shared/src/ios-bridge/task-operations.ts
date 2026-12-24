/**
 * iOS Bridge Task Operations
 *
 * Task CRDT operations for the iOS bridge.
 * Tasks are notes with `isTask: true` and additional task-specific metadata.
 */

import * as Y from 'yjs';
import type { TaskInfo } from './types.js';
import type { TaskBoardPosition } from '../types.js';
import { uint8ArrayToBase64 } from './utils.js';
import { openNotes, openProjectsDocs } from './state.js';
import { normalizeUuid } from '../utils/index.js';
import { MIN_UNIQUE_PREFIX_LENGTH, calculatePerTaskPrefixLengths } from '../utils/task-slug.js';

/**
 * Initialize a newly-created task CRDT document with all required task metadata.
 *
 * Must be called immediately after createNote() when creating a new task on iOS.
 * Sets isTask=true, projectId, sdId, and all other required fields so that the
 * task is recognized correctly when synced to desktop.
 *
 * @param noteId - The task/note ID (must be open via createNote() first)
 * @param opts - Task initialization options
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function initializeTask(
  noteId: string,
  opts: {
    id: string;
    sdId: string;
    projectId: string;
    folderId: string | null;
    created: number;
    modified: number;
  }
): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  noteDoc.initializeNote({
    id: opts.id,
    sdId: opts.sdId,
    isTask: true,
    projectId: opts.projectId,
    folderId: opts.folderId,
    created: opts.created,
    modified: opts.modified,
    deleted: false,
    pinned: false,
    title: null,
    stateId: null,
    priority: 3,
    typeId: null,
    parentTaskId: null,
    boardPositions: null,
    listPosition: null,
    folderListPosition: null,

    assigneeId: null,
  });

  // New-document creation: encodeStateAsUpdate without a state vector is intentional here.
  // The document was just created empty via createNote(), so the full state IS the delta —
  // there is no prior state to diff against. Do NOT copy this pattern for mutations on
  // existing documents; those must capture Y.encodeStateVector(doc) BEFORE the mutation
  // and pass it to encodeStateAsUpdate(doc, sv). See ADR Storage_Implementation_Tenets.md.
  const update = Y.encodeStateAsUpdate(noteDoc.doc);
  return { updateBase64: uint8ArrayToBase64(update) };
}

/**
 * Extract full task info from a note CRDT document.
 *
 * @param noteId - The task/note ID
 * @returns TaskInfo with all task metadata and relationship counts
 * @throws Error if note is not open or is not a task
 */
export function extractTaskInfo(noteId: string): TaskInfo {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const metadata = noteDoc.metadata;
  // Old-format tasks (pre-Crockford migration, 22-char base64url IDs) may not have
  // isTask set in their metadata. Treat undefined/missing as true; only reject explicit false.
  const isTask = metadata.get('isTask') as boolean | undefined;

  if (isTask === false) {
    throw new Error(`Note is not a task`);
  }

  // Get basic note fields
  // Old-format tasks may not have 'id' in metadata — fall back to the noteId parameter.
  const id = (metadata.get('id') as string | undefined) ?? noteId;
  const title = (metadata.get('title') as string) || '';
  const folderId = metadata.get('folderId') as string | null;

  // Extract preview text from content (first ~200 chars)
  const content = noteDoc.content;
  let previewText = '';
  try {
    const extractText = (elem: Y.XmlElement): string => {
      let text = '';
      try {
        elem.forEach((child) => {
          if (child instanceof Y.XmlText) {
            text += String(child.toString());
          } else if (child instanceof Y.XmlElement) {
            text += extractText(child);
          }
        });
      } catch (e) {
        console.warn('[extractTaskInfo] Error extracting text from element:', e);
      }
      return text;
    };
    if (content && typeof content.forEach === 'function') {
      content.forEach((item) => {
        if (item instanceof Y.XmlText) {
          previewText += String(item.toString()) + ' ';
        } else if (item instanceof Y.XmlElement) {
          previewText += extractText(item) + ' ';
        }
      });
    }
  } catch (e) {
    console.warn('[extractTaskInfo] Error extracting preview:', e);
  }
  const preview = previewText.trim().slice(0, 200);
  // Old-format tasks may be missing timestamp and boolean fields.
  // Provide safe defaults so Swift's JSONDecoder (which expects non-optional Int64/Bool) succeeds.
  const created = (metadata.get('created') as number | undefined) ?? 0;
  const modified = (metadata.get('modified') as number | undefined) ?? 0;
  const deleted = (metadata.get('deleted') as boolean | undefined) ?? false;
  const pinned = (metadata.get('pinned') as boolean | undefined) ?? false;

  // Get task-specific fields
  const projectId = metadata.get('projectId') as string | null;
  const stateId = metadata.get('stateId') as string | null;
  const typeId = metadata.get('typeId') as string | null;
  const typeIdsRaw = metadata.get('typeIds') as string[] | null;
  const typeIds = typeIdsRaw && typeIdsRaw.length > 0 ? typeIdsRaw : typeId ? [typeId] : [];
  const priority = metadata.get('priority') as number | null;
  const parentTaskId = metadata.get('parentTaskId') as string | null;
  const assigneeId = (metadata.get('assigneeId') as string | null) ?? null;

  // Get relationship counts
  const relationships = noteDoc.doc.getMap('relationships');
  const blockers = relationships.get('blockers') as Y.Array<string> | undefined;
  const discoveredFrom = relationships.get('discoveredFrom') as Y.Array<string> | undefined;

  const blockerCount = blockers ? blockers.length : 0;
  const discoveredFromCount = discoveredFrom ? discoveredFrom.length : 0;

  // Child count would need to be computed by scanning other tasks
  // For now, return 0 (iOS will compute from database)
  const childCount = 0;

  // Compute slug from project's slugPrefix and task ID
  // Look up the project to get its slugPrefix
  let slugPrefix = 'unknown';
  if (projectId) {
    // Find the SD that has this project
    for (const [, projectsDoc] of openProjectsDocs) {
      const projects = projectsDoc.extractAllProjects();
      const project = projects.find((p) => p.id === projectId);
      if (project) {
        slugPrefix = project.slugPrefix;
        break;
      }
    }
    if (slugPrefix === 'unknown') {
      console.log(`[extractTaskInfo] WARNING: Could not find project ${projectId} in any SD`);
    }
  }

  // Format slug using the task ID
  // Use minimum prefix length of 3 (calculating optimal requires all task IDs)
  const encodedId = normalizeUuid(id);
  const uniquePrefix = encodedId.substring(0, MIN_UNIQUE_PREFIX_LENGTH);
  const rest = encodedId.substring(MIN_UNIQUE_PREFIX_LENGTH);

  const slug = {
    prefix: slugPrefix,
    number: 0, // Not used in current format
    short: `${slugPrefix}-${uniquePrefix}`,
    full: `${slugPrefix}-${uniquePrefix}:${rest}`,
  };

  return {
    id,
    title,
    preview,
    folderId,
    created,
    modified,
    deleted,
    pinned,
    isTask: true,
    projectId,
    stateId,
    typeId,
    typeIds,
    priority,
    parentTaskId,
    assigneeId,
    slug,
    childCount,
    blockerCount,
    totalBlockerCount: blockerCount, // CRDT supplies raw total; iOS DB recompute separates uncompleted
    discoveredFromCount,
  };
}

/**
 * Update a task's title and return the update.
 *
 * @param noteId - The task/note ID
 * @param title - The new title
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function updateTaskTitle(noteId: string, title: string): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation to produce a minimal delta update
  const sv = Y.encodeStateVector(noteDoc.doc);

  // Perform update in a transaction
  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('title', title);
    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  // Encode only the delta (state added since sv)
  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Update a task's state and return the update.
 *
 * @param noteId - The task/note ID
 * @param stateId - The new state ID
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function updateTaskState(noteId: string, stateId: string): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  // Perform update in a transaction
  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('stateId', stateId);
    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Update a task's priority and return the update.
 *
 * @param noteId - The task/note ID
 * @param priority - Priority level (1-5)
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open or priority is invalid
 */
export function updateTaskPriority(noteId: string, priority: number): { updateBase64: string } {
  if (priority < 1 || priority > 5) {
    throw new Error('Priority must be between 1 and 5');
  }

  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('priority', priority);
    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Update a task's type and return the update.
 *
 * @param noteId - The task/note ID
 * @param typeId - The new type ID, or null for no type
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function updateTaskType(noteId: string, typeId: string | null): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('typeId', typeId);
    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Update a task's types (multi-type support) and return the update.
 *
 * Sets both typeIds (array) and typeId (first element, for backward compat).
 * Pass an empty array to clear all types.
 *
 * @param noteId - The task/note ID
 * @param typeIds - Array of type IDs (empty = no type)
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function updateTaskTypes(noteId: string, typeIds: string[]): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('typeIds', typeIds);
    // Keep typeId as first element for backward compat with older clients
    noteDoc.metadata.set('typeId', typeIds.length > 0 ? (typeIds[0] ?? null) : null);
    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Set a task's parent task and return the update.
 *
 * @param noteId - The task/note ID
 * @param parentTaskId - The parent task ID, or null to remove parent
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function setTaskParent(
  noteId: string,
  parentTaskId: string | null
): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('parentTaskId', parentTaskId);
    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Add a blocking task relationship and return the update.
 *
 * @param noteId - The task/note ID
 * @param blockerTaskId - The ID of the task that blocks this one
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function addBlockingTask(noteId: string, blockerTaskId: string): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    const relationships = noteDoc.doc.getMap('relationships');

    // Get or create blockers array
    let blockers = relationships.get('blockers') as Y.Array<string> | undefined;
    if (!blockers) {
      blockers = new Y.Array<string>();
      relationships.set('blockers', blockers);
    }

    // Add blocker if not already present
    if (!blockers.toArray().includes(blockerTaskId)) {
      blockers.push([blockerTaskId]);
    }

    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Remove a blocking task relationship and return the update.
 *
 * @param noteId - The task/note ID
 * @param blockerTaskId - The ID of the blocker to remove
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function removeBlockingTask(
  noteId: string,
  blockerTaskId: string
): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    const relationships = noteDoc.doc.getMap('relationships');
    const blockers = relationships.get('blockers') as Y.Array<string> | undefined;

    if (blockers) {
      const arr = blockers.toArray();
      const index = arr.indexOf(blockerTaskId);
      if (index !== -1) {
        blockers.delete(index, 1);
      }
    }

    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Add a discovered-from relationship and return the update.
 *
 * @param noteId - The task/note ID
 * @param sourceTaskId - The ID of the task this was discovered from
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function addDiscoveredFromTask(
  noteId: string,
  sourceTaskId: string
): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    const relationships = noteDoc.doc.getMap('relationships');

    // Get or create discoveredFrom array
    let discoveredFrom = relationships.get('discoveredFrom') as Y.Array<string> | undefined;
    if (!discoveredFrom) {
      discoveredFrom = new Y.Array<string>();
      relationships.set('discoveredFrom', discoveredFrom);
    }

    // Add source if not already present
    if (!discoveredFrom.toArray().includes(sourceTaskId)) {
      discoveredFrom.push([sourceTaskId]);
    }

    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Remove a discovered-from relationship and return the update.
 *
 * @param noteId - The task/note ID
 * @param sourceTaskId - The ID of the source to remove
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function removeDiscoveredFromTask(
  noteId: string,
  sourceTaskId: string
): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    const relationships = noteDoc.doc.getMap('relationships');
    const discoveredFrom = relationships.get('discoveredFrom') as Y.Array<string> | undefined;

    if (discoveredFrom) {
      const arr = discoveredFrom.toArray();
      const index = arr.indexOf(sourceTaskId);
      if (index !== -1) {
        discoveredFrom.delete(index, 1);
      }
    }

    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Get all relationship IDs for a task.
 *
 * @param noteId - The task/note ID
 * @returns Object with blockerIds and discoveredFromIds arrays
 * @throws Error if note is not open
 */
export function getTaskRelationships(noteId: string): {
  blockerIds: string[];
  discoveredFromIds: string[];
} {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const relationships = noteDoc.doc.getMap('relationships');
  const blockers = relationships.get('blockers') as Y.Array<string> | undefined;
  const discoveredFrom = relationships.get('discoveredFrom') as Y.Array<string> | undefined;

  return {
    blockerIds: blockers ? blockers.toArray() : [],
    discoveredFromIds: discoveredFrom ? discoveredFrom.toArray() : [],
  };
}

/**
 * Set pinned state for a task.
 *
 * Uses state vector before mutation to produce a minimal delta update,
 * matching the pattern from note-operations.ts setPinned().
 *
 * @param noteId - The task/note ID
 * @param pinned - Whether the task should be pinned
 * @returns Object with updateBase64 (delta) for persisting to filesystem
 * @throws Error if note is not open
 */
export function setTaskPinned(noteId: string, pinned: boolean): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  // Capture state vector before mutation for delta encoding
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.metadata.set('pinned', pinned);
  noteDoc.metadata.set('modified', Date.now());

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

// ==================== Board Position Operations ====================

/**
 * Update a task's position on a specific board.
 *
 * @param noteId - The task/note ID
 * @param boardId - The board ID
 * @param columnId - The column to place the task in
 * @param position - Fractional position within the column
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function updateTaskBoardPosition(
  noteId: string,
  boardId: string,
  columnId: string,
  position: number
): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.updateBoardPosition(boardId, { columnId, position });

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Remove a task's position from a specific board.
 *
 * @param noteId - The task/note ID
 * @param boardId - The board ID to remove position from
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function removeTaskBoardPosition(noteId: string, boardId: string): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.updateBoardPosition(boardId, null);

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Extract all board positions for a task.
 *
 * @param noteId - The task/note ID
 * @returns Record mapping boardId to {columnId, position}
 * @throws Error if note is not open
 */
export function extractTaskBoardPositions(noteId: string): Record<string, TaskBoardPosition> {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const meta = noteDoc.getMetadata();
  return meta.boardPositions ?? {};
}

/**
 * Compute a task's slug from its ID and the project's slug prefix.
 *
 * This is a stateless helper that does NOT require the task or projects doc to be open.
 * Use this when you have the taskId and slugPrefix.
 *
 * Pass all task IDs in the project (including the task being slugged) so the minimum
 * unique prefix length N can be computed correctly — matching the algorithm the desktop
 * uses. If allProjectTaskIds is omitted or empty, falls back to MIN_UNIQUE_PREFIX_LENGTH.
 *
 * @param taskId - The task ID being slugged (ULID or EntityId)
 * @param slugPrefix - The project's slug prefix (e.g. "PROJ")
 * @param allProjectTaskIds - All task IDs in the project (for unique prefix length calculation)
 * @returns Object with short slug (e.g. "PROJ-abc") and full slug (e.g. "PROJ-abc:defghijk...")
 */
export function computeTaskSlug(
  taskId: string,
  slugPrefix: string,
  allProjectTaskIds: string[] = []
): { short: string; full: string } {
  const encoded = normalizeUuid(taskId);

  // Compute the per-task prefix length that makes this task's slug unique within the project.
  // Uses per-task adaptive prefix so only colliding tasks get longer prefixes.
  const encodedAll =
    allProjectTaskIds.length > 0 ? allProjectTaskIds.map((id) => normalizeUuid(id)) : [encoded];
  const prefixLengths = calculatePerTaskPrefixLengths(encodedAll);
  const prefixLen = prefixLengths.get(encoded) ?? MIN_UNIQUE_PREFIX_LENGTH;

  const uniquePrefix = encoded.substring(0, prefixLen);
  const rest = encoded.substring(prefixLen);
  return {
    short: `${slugPrefix}-${uniquePrefix}`,
    full: `${slugPrefix}-${uniquePrefix}:${rest}`,
  };
}

/**
 * Move a task to a different project, updating all project-related metadata atomically.
 *
 * Updates: projectId, stateId, typeId, parentTaskId (cleared), folderId, boardPositions (cleared),
 * listPosition (cleared), modified timestamp.
 *
 * @param noteId - The task/note ID
 * @param projectId - The target project ID
 * @param stateId - The target state ID (mapped or overridden by caller)
 * @param typeId - The target type ID, or null
 * @param folderId - The target folder ID (usually project default), or null
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function moveTaskToProject(
  noteId: string,
  projectId: string,
  stateId: string,
  typeId: string | null,
  folderId: string | null
): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('projectId', projectId);
    noteDoc.metadata.set('stateId', stateId);
    noteDoc.metadata.set('typeId', typeId);
    noteDoc.metadata.set('parentTaskId', null);
    noteDoc.metadata.set('folderId', folderId);
    noteDoc.metadata.set('boardPositions', null);
    noteDoc.metadata.set('listPosition', null);
    noteDoc.metadata.set('modified', Date.now());
  }, 'user');

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}
