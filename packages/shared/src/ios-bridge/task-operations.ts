/**
 * iOS Bridge Task Operations
 *
 * Task CRDT operations for the iOS bridge.
 * Tasks are notes with `isTask: true` and additional task-specific metadata.
 */

import * as Y from 'yjs';
import type { TaskInfo } from './types.js';
import { uint8ArrayToBase64 } from './utils.js';
import { openNotes } from './state.js';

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
  const isTask = metadata.get('isTask') as boolean;

  if (!isTask) {
    throw new Error(`Note is not a task`);
  }

  // Get basic note fields
  const id = metadata.get('id') as string;
  const title = (metadata.get('title') as string) || '';
  const preview = ''; // Could extract from content if needed
  const folderId = metadata.get('folderId') as string | null;
  const created = metadata.get('created') as number;
  const modified = metadata.get('modified') as number;
  const deleted = metadata.get('deleted') as boolean;
  const pinned = metadata.get('pinned') as boolean;

  // Get task-specific fields
  const projectId = metadata.get('projectId') as string | null;
  const stateId = metadata.get('stateId') as string | null;
  const typeId = metadata.get('typeId') as string | null;
  const priority = metadata.get('priority') as number | null;
  const color = metadata.get('color') as string | null;
  const parentTaskId = metadata.get('parentTaskId') as string | null;

  // Get relationship counts
  const relationships = noteDoc.doc.getMap('relationships');
  const blockers = relationships.get('blockers') as Y.Array<string> | undefined;
  const discoveredFrom = relationships.get('discoveredFrom') as Y.Array<string> | undefined;

  const blockerCount = blockers ? blockers.length : 0;
  const discoveredFromCount = discoveredFrom ? discoveredFrom.length : 0;

  // Child count would need to be computed by scanning other tasks
  // For now, return 0 (iOS will compute from database)
  const childCount = 0;

  // TODO: Compute slug information
  // For now, return placeholder values
  const slug = {
    prefix: projectId || 'unknown',
    number: 0,
    short: `${projectId || 'unknown'}-???`,
    full: `task/${projectId || 'unknown'}/???`,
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
    priority,
    color,
    parentTaskId,
    slug,
    childCount,
    blockerCount,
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

  // Perform update in a transaction
  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('title', title);
    noteDoc.metadata.set('modified', Date.now());
  });

  // Encode the update
  const update = Y.encodeStateAsUpdate(noteDoc.doc);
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

  // Perform update in a transaction
  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('stateId', stateId);
    noteDoc.metadata.set('modified', Date.now());
  });

  // Encode the update
  const update = Y.encodeStateAsUpdate(noteDoc.doc);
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

  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('priority', priority);
    noteDoc.metadata.set('modified', Date.now());
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc);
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

  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('typeId', typeId);
    noteDoc.metadata.set('modified', Date.now());
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}

/**
 * Update a task's color and return the update.
 *
 * @param noteId - The task/note ID
 * @param color - The new color, or null for no color
 * @returns Object with updateBase64 for persisting to filesystem
 * @throws Error if note is not open
 */
export function updateTaskColor(noteId: string, color: string | null): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('color', color);
    noteDoc.metadata.set('modified', Date.now());
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc);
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

  noteDoc.doc.transact(() => {
    noteDoc.metadata.set('parentTaskId', parentTaskId);
    noteDoc.metadata.set('modified', Date.now());
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc);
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
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc);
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
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc);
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
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc);
  const updateBase64 = uint8ArrayToBase64(update);

  return { updateBase64 };
}
