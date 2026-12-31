/**
 * History Handlers
 *
 * IPC handlers for note history operations: timeline, stats, reconstruction.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import * as Y from 'yjs';
import * as path from 'path';
import type { HandlerContext } from './types';
import { resolveLiveDocForEdit } from './stale-doc-guard.js';
import {
  type ActivitySession,
  type HistoryUpdate,
  type ReconstructionPoint,
  TimelineBuilder,
  computeTextDiff,
  type DiffResult,
} from '@notecove/shared/history';
import { getSdFileSystem } from '../../storage/sd-file-system';
import { getShardedPath, generateBase32Id, LogWriter } from '@notecove/shared';
import { RevisionTagsDoc, type RevisionTag } from '@shared/crdt';
import { SqliteDatabase } from '../../database';
import { PeerPendingUpdatesRepository } from '../../database/peer-pending-updates-repository';

/**
 * Get the logs directory path for a note or task (using sharded structure).
 * Notes are stored under {SD}/notes/, tasks under {SD}/tasks/.
 */
function getItemLogsDir(sdPath: string, itemId: string, isTask: boolean): string {
  const baseDir = isTask ? 'tasks' : 'notes';
  const shardedPath = getShardedPath(baseDir, itemId);
  return path.join(sdPath, shardedPath.replace(/\/$/, ''), 'logs');
}

export interface DocumentInfo {
  sdId: string;
  isTask: boolean;
  title: string;
}

/**
 * Resolve the SD ID and type for a document that may be either a note or a task.
 * Checks tasks table FIRST because tasks are also stored in the notes table (for description
 * storage), so database.getNote(taskId) would return a row and misidentify tasks as notes.
 * Task CRDT lives in tasks/ dir (isTask=true); note CRDT lives in notes/ dir (isTask=false).
 */
export async function getDocumentInfo(
  database: HandlerContext['database'],
  id: string
): Promise<DocumentInfo> {
  const task = await (database as SqliteDatabase).getTaskRepository().getTask(id);
  if (task) {
    return { sdId: task.sdId, isTask: true, title: task.title };
  }
  const note = await database.getNote(id);
  if (note) {
    return { sdId: note.sdId, isTask: false, title: note.title };
  }
  throw new Error(`Note or task not found: ${id}`);
}

/**
 * Fetch pending peer updates for an item from the DB and convert them to HistoryUpdate[]
 * so they can be merged into timeline reconstruction. Uses received_at as the timestamp.
 */
async function getPendingHistoryUpdates(
  database: HandlerContext['database'],
  itemId: string,
  isTask: boolean
): Promise<HistoryUpdate[]> {
  const repo = (database as SqliteDatabase).getPeerPendingUpdatesRepository();
  const itemType = isTask ? ('task' as const) : ('note' as const);
  const rows = await repo.getByItem(itemId, itemType);
  return rows.map((row) => ({
    instanceId: row.senderInstanceId,
    timestamp: row.receivedAt,
    sequence: row.senderSequence,
    data: row.updateData,
  }));
}

/**
 * Register all history-related IPC handlers
 */
export function registerHistoryHandlers(ctx: HandlerContext): void {
  ipcMain.handle('history:getTimeline', handleGetTimeline(ctx));
  ipcMain.handle('history:getStats', handleGetHistoryStats(ctx));
  ipcMain.handle('history:reconstructAt', handleReconstructAt(ctx));
  ipcMain.handle('history:restoreAt', handleRestoreAt(ctx));
  ipcMain.handle('history:getSessionPreview', handleGetSessionPreview(ctx));
  ipcMain.handle('history:createTag', handleCreateTag(ctx));
  ipcMain.handle('history:getTags', handleGetTags(ctx));
  ipcMain.handle('history:updateTag', handleUpdateTag(ctx));
  ipcMain.handle('history:deleteTag', handleDeleteTag(ctx));
  ipcMain.handle('history:computeDiff', handleComputeDiff(ctx));
  ipcMain.handle('history:duplicateAtPoint', handleDuplicateAtPoint(ctx));
  ipcMain.handle('history:resolveInstanceIds', handleResolveInstanceIds(ctx));
  ipcMain.handle('history:getFullStateAt', handleGetFullStateAt(ctx));
}

/**
 * Unregister all history-related IPC handlers
 */
export function unregisterHistoryHandlers(): void {
  ipcMain.removeHandler('history:getTimeline');
  ipcMain.removeHandler('history:getStats');
  ipcMain.removeHandler('history:reconstructAt');
  ipcMain.removeHandler('history:restoreAt');
  ipcMain.removeHandler('history:getSessionPreview');
  ipcMain.removeHandler('history:createTag');
  ipcMain.removeHandler('history:getTags');
  ipcMain.removeHandler('history:updateTag');
  ipcMain.removeHandler('history:deleteTag');
  ipcMain.removeHandler('history:computeDiff');
  ipcMain.removeHandler('history:duplicateAtPoint');
  ipcMain.removeHandler('history:resolveInstanceIds');
  ipcMain.removeHandler('history:getFullStateAt');
}

// =============================================================================
// Peer Pending Updates Helper
// =============================================================================

/**
 * Fetch peer-received CRDT updates from the peer_pending_updates table and
 * convert them to the HistoryUpdate shape used by ActivitySession.
 *
 * These are MPC-synced updates that have been applied to the in-memory Y.Doc
 * but whose corresponding .crdtlog files haven't arrived via iCloud yet.
 */
async function fetchPeerHistoryUpdates(
  database: HandlerContext['database'],
  noteId: string,
  isTask: boolean
): Promise<import('@notecove/shared/history').HistoryUpdate[]> {
  const adapter = (database as SqliteDatabase).getAdapter();
  const repo = new PeerPendingUpdatesRepository(adapter);
  const rows = await repo.getByItem(noteId, isTask ? 'task' : 'note');
  return rows.map((row) => ({
    instanceId: row.senderInstanceId,
    timestamp: row.receivedAt,
    sequence: row.senderSequence,
    data: row.updateData,
  }));
}

// =============================================================================
// Handler Factories
// =============================================================================

/**
 * Snapshot of task-specific metadata fields used for change detection in the
 * timeline filter. Changes to any of these fields produce their own scrubber
 * positions in the history view.
 */
function getTaskMetaSnapshot(doc: Y.Doc): string {
  const meta = doc.getMap<unknown>('metadata');
  return JSON.stringify({
    stateId: meta.get('stateId') ?? null,
    priority: meta.get('priority') ?? null,
    typeId: meta.get('typeId') ?? null,
    assigneeId: meta.get('assigneeId') ?? null,
    parentTaskId: meta.get('parentTaskId') ?? null,
    title: meta.get('title') ?? null,
  });
}

function handleGetTimeline(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<ActivitySession[]> => {
    const { database, storageManager, crdtManager } = ctx;

    const docInfo = await getDocumentInfo(database, noteId);
    const sdPath = storageManager.getSDPath(docInfo.sdId);
    const logsDir = getItemLogsDir(sdPath, noteId, docInfo.isTask);

    console.log(`[History] Building timeline for note ${noteId}, logsDir: ${logsDir}`);

    // Build timeline using new log format
    const fsAdapter = getSdFileSystem();
    const timelineBuilder = new TimelineBuilder(fsAdapter);
    const sessions = await timelineBuilder.buildTimeline(
      logsDir,
      await getPendingHistoryUpdates(database, noteId, docInfo.isTask)
    );

    // Append any MPC-received updates not yet on disk as a synthetic session
    const peerUpdates = await fetchPeerHistoryUpdates(database, noteId, docInfo.isTask);
    if (peerUpdates.length > 0) {
      const timestamps = peerUpdates.map((u) => u.timestamp);
      sessions.push({
        id: generateBase32Id(),
        startTime: Math.min(...timestamps),
        endTime: Math.max(...timestamps),
        updateCount: peerUpdates.length,
        instanceIds: [...new Set(peerUpdates.map((u) => u.instanceId))],
        updates: peerUpdates,
        tags: [],
      });
    }

    // Annotate sessions with revision tags from the CRDT doc
    await crdtManager.loadNote(noteId, docInfo.sdId, docInfo.isTask);
    const noteDoc = crdtManager.getNoteDoc(noteId);
    if (noteDoc) {
      const tagsDoc = new RevisionTagsDoc(noteDoc);
      const tags = tagsDoc.getTags();
      timelineBuilder.annotateSessionsWithTags(sessions, tags);
    }

    // Filter each session's updates to significant changes only:
    //   - Notes: content (XmlFragment) changes only — ignore metadata-only writes
    //     such as the `modified` timestamp that follows every content edit.
    //   - Tasks: content changes OR changes to stateId / priority / typeId so that
    //     metadata edits (state transitions, priority tweaks, type assignments) appear
    //     as their own scrubber positions in the history view.
    // Updates are applied cumulatively so cross-session parent references resolve correctly.
    const filterDoc = new Y.Doc();
    for (const session of sessions) {
      if (session.updates.length === 0) continue;
      const contentUpdates: (typeof session.updates)[number][] = [];
      for (const update of session.updates) {
        const contentBefore = JSON.stringify(filterDoc.getXmlFragment('content').toJSON());
        const metaBefore = docInfo.isTask ? getTaskMetaSnapshot(filterDoc) : null;
        Y.applyUpdate(filterDoc, update.data);
        const contentAfter = JSON.stringify(filterDoc.getXmlFragment('content').toJSON());
        const metaAfter = docInfo.isTask ? getTaskMetaSnapshot(filterDoc) : null;

        const contentChanged = contentBefore !== contentAfter;
        const taskMetaChanged = docInfo.isTask && metaBefore !== metaAfter;

        if (contentChanged || taskMetaChanged) {
          contentUpdates.push(update);
        }
      }
      if (contentUpdates.length > 0) {
        session.updates = contentUpdates;
        session.updateCount = contentUpdates.length;
      }
    }

    console.log(`[History] Found ${sessions.length} sessions for note ${noteId}`);

    return sessions;
  };
}

function handleGetHistoryStats(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string
  ): Promise<{
    totalUpdates: number;
    totalSessions: number;
    firstEdit: number | null;
    lastEdit: number | null;
    instanceCount: number;
    instances: string[];
  }> => {
    const { database, storageManager } = ctx;

    const docInfo = await getDocumentInfo(database, noteId);
    const sdPath = storageManager.getSDPath(docInfo.sdId);
    const logsDir = getItemLogsDir(sdPath, noteId, docInfo.isTask);

    // Build timeline and compute stats
    const fsAdapter = getSdFileSystem();
    const timelineBuilder = new TimelineBuilder(fsAdapter);
    const sessions = await timelineBuilder.buildTimeline(
      logsDir,
      await getPendingHistoryUpdates(database, noteId, docInfo.isTask)
    );

    // Compute statistics from sessions
    const totalUpdates = sessions.reduce((sum, s) => sum + s.updateCount, 0);
    const allInstances = new Set<string>();
    for (const session of sessions) {
      for (const instanceId of session.instanceIds) {
        allInstances.add(instanceId);
      }
    }

    const firstSession = sessions[0];
    const lastSession = sessions[sessions.length - 1];
    return {
      totalUpdates,
      totalSessions: sessions.length,
      firstEdit: firstSession?.startTime ?? null,
      lastEdit: lastSession?.endTime ?? null,
      instanceCount: allInstances.size,
      instances: Array.from(allInstances),
    };
  };
}

function handleReconstructAt(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    point: ReconstructionPoint
  ): Promise<Uint8Array> => {
    const { database, storageManager, crdtManager } = ctx;

    const docInfo = await getDocumentInfo(database, noteId);
    const sdPath = storageManager.getSDPath(docInfo.sdId);
    const logsDir = getItemLogsDir(sdPath, noteId, docInfo.isTask);

    // Build timeline to get all updates
    const fsAdapter = getSdFileSystem();
    const timelineBuilder = new TimelineBuilder(fsAdapter);
    const sessions = await timelineBuilder.buildTimeline(
      logsDir,
      await getPendingHistoryUpdates(database, noteId, docInfo.isTask)
    );

    // Collect all updates from all sessions up to target timestamp
    const doc = new Y.Doc();
    for (const session of sessions) {
      for (const update of session.updates) {
        if (update.timestamp <= point.timestamp) {
          Y.applyUpdate(doc, update.data);
        }
      }
    }

    // Also apply peer-received updates (MPC) that haven't hit disk yet
    const peerUpdates = await fetchPeerHistoryUpdates(database, noteId, docInfo.isTask);
    for (const update of peerUpdates) {
      if (update.timestamp <= point.timestamp) {
        Y.applyUpdate(doc, update.data);
      }
    }

    // Record restore history in the reconstructed doc so it syncs with the update.
    // Stores an auditable entry: when the restore was performed and what state was restored to.
    const restoreHistory = doc.getMap('restoreHistory');
    const restoreEntry = new Y.Map<unknown>();
    restoreEntry.set('timestamp', Date.now());
    restoreEntry.set('toTimestamp', point.timestamp);
    restoreEntry.set('stateVector', Y.encodeStateVector(doc));
    restoreHistory.set(generateBase32Id(), restoreEntry);

    // Produce an incremental update relative to the current note's state.
    // A full-state snapshot (Y.encodeStateAsUpdate with no stateVector) contains
    // state from multiple Yjs clients and is rejected by the FullStateSnapshotError
    // guard in the append log. By diffing against the current doc's state vector,
    // we produce only the missing operations (if any), which passes the guard.
    const currentDoc = crdtManager.getDocument(noteId);
    if (currentDoc) {
      const currentStateVector = Y.encodeStateVector(currentDoc);
      return Y.encodeStateAsUpdate(doc, currentStateVector);
    }

    return Y.encodeStateAsUpdate(doc);
  };
}

function handleGetSessionPreview(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    sessionId: string
  ): Promise<{ firstPreview: string; lastPreview: string }> => {
    const { database, storageManager } = ctx;

    const docInfo = await getDocumentInfo(database, noteId);
    const sdPath = storageManager.getSDPath(docInfo.sdId);
    const logsDir = getItemLogsDir(sdPath, noteId, docInfo.isTask);

    // Build timeline to find the session
    const fsAdapter = getSdFileSystem();
    const timelineBuilder = new TimelineBuilder(fsAdapter);
    const sessions = await timelineBuilder.buildTimeline(
      logsDir,
      await getPendingHistoryUpdates(database, noteId, docInfo.isTask)
    );

    const targetSession = sessions.find((s) => s.id === sessionId);
    if (!targetSession) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    // Build state at first update of session
    const firstDoc = new Y.Doc();
    // Apply all updates from previous sessions
    for (const session of sessions) {
      if (session.id === sessionId) break;
      for (const update of session.updates) {
        Y.applyUpdate(firstDoc, update.data);
      }
    }
    // Apply first update of target session
    if (targetSession.updates.length > 0 && targetSession.updates[0]) {
      Y.applyUpdate(firstDoc, targetSession.updates[0].data);
    }

    // Build state at last update of session
    const lastDoc = new Y.Doc();
    // Apply all updates from previous sessions
    for (const session of sessions) {
      if (session.id === sessionId) break;
      for (const update of session.updates) {
        Y.applyUpdate(lastDoc, update.data);
      }
    }
    // Apply all updates from target session
    for (const update of targetSession.updates) {
      Y.applyUpdate(lastDoc, update.data);
    }

    // Extract preview text from documents
    const extractPreview = (doc: Y.Doc): string => {
      const content = doc.getXmlFragment('content');
      let text = '';
      content.forEach((item: Y.XmlText | Y.XmlElement) => {
        if (item instanceof Y.XmlText) {
          text += String(item.toString());
        } else if (item instanceof Y.XmlElement) {
          const extractTextFromElement = (elem: Y.XmlElement): string => {
            let elemText = '';
            elem.forEach((child: Y.XmlText | Y.XmlElement) => {
              if (child instanceof Y.XmlText) {
                elemText += String(child.toString());
              } else if (child instanceof Y.XmlElement) {
                elemText += extractTextFromElement(child);
              }
            });
            return elemText;
          };
          text += extractTextFromElement(item) + '\n';
        }
      });
      return text.slice(0, 200); // First 200 chars
    };

    return {
      firstPreview: extractPreview(firstDoc),
      lastPreview: extractPreview(lastDoc),
    };
  };
}

// =============================================================================
// Revision Tag Handlers
// =============================================================================

/**
 * Load or get the note/task's CRDT doc and return a RevisionTagsDoc for it.
 */
async function getTagsDoc(
  ctx: HandlerContext,
  noteId: string
): Promise<{ tagsDoc: RevisionTagsDoc }> {
  const { database, crdtManager } = ctx;

  const docInfo = await getDocumentInfo(database, noteId);
  await crdtManager.loadNote(noteId, docInfo.sdId, docInfo.isTask);
  const noteDoc = crdtManager.getNoteDoc(noteId);
  if (!noteDoc) {
    throw new Error(`Failed to load CRDT doc for document: ${noteId}`);
  }

  return { tagsDoc: new RevisionTagsDoc(noteDoc) };
}

function handleCreateTag(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    name: string,
    stateVector: Uint8Array,
    historyTimestamp?: number
  ): Promise<string> => {
    const { tagsDoc } = await getTagsDoc(ctx, noteId);
    return tagsDoc.createTag(name, stateVector, historyTimestamp);
  };
}

function handleGetTags(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<RevisionTag[]> => {
    const { tagsDoc } = await getTagsDoc(ctx, noteId);
    return tagsDoc.getTags();
  };
}

function handleUpdateTag(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    tagId: string,
    name: string
  ): Promise<void> => {
    const { tagsDoc } = await getTagsDoc(ctx, noteId);
    tagsDoc.updateTagName(tagId, name);
  };
}

function handleDeleteTag(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string, tagId: string): Promise<void> => {
    const { tagsDoc } = await getTagsDoc(ctx, noteId);
    tagsDoc.deleteTag(tagId);
  };
}

// =============================================================================
// Diff and Duplicate-at-Point Handlers
// =============================================================================

function handleComputeDiff(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    pointA: ReconstructionPoint,
    pointB: ReconstructionPoint
  ): Promise<DiffResult> => {
    const { database, storageManager } = ctx;

    const docInfo = await getDocumentInfo(database, noteId);
    const sdPath = storageManager.getSDPath(docInfo.sdId);
    const logsDir = getItemLogsDir(sdPath, noteId, docInfo.isTask);

    const fsAdapter = getSdFileSystem();
    const timelineBuilder = new TimelineBuilder(fsAdapter);
    const sessions = await timelineBuilder.buildTimeline(
      logsDir,
      await getPendingHistoryUpdates(database, noteId, docInfo.isTask)
    );

    // Reconstruct doc state at pointA
    const docA = new Y.Doc();
    for (const session of sessions) {
      for (const update of session.updates) {
        if (update.timestamp <= pointA.timestamp) {
          Y.applyUpdate(docA, update.data);
        }
      }
    }

    // Reconstruct doc state at pointB
    const docB = new Y.Doc();
    for (const session of sessions) {
      for (const update of session.updates) {
        if (update.timestamp <= pointB.timestamp) {
          Y.applyUpdate(docB, update.data);
        }
      }
    }

    return computeTextDiff(docA, docB);
  };
}

function handleResolveInstanceIds(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    instanceIds: string[]
  ): Promise<Record<string, string>> => {
    const { database } = ctx;

    const docInfo = await getDocumentInfo(database, noteId);

    const result: Record<string, string> = {};
    for (const instanceId of instanceIds) {
      try {
        const presence = await database.getProfilePresenceCacheByInstanceId(
          instanceId,
          docInfo.sdId
        );
        result[instanceId] = presence?.hostname ?? instanceId.slice(0, 8);
      } catch {
        result[instanceId] = instanceId.slice(0, 8);
      }
    }
    return result;
  };
}

function handleDuplicateAtPoint(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    point: ReconstructionPoint,
    titleSuffix: string
  ): Promise<string> => {
    const { database, storageManager, crdtManager, broadcastToAll } = ctx;

    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Duplicate from history is only supported for notes, not tasks.`);
    }

    const sdPath = storageManager.getSDPath(note.sdId);
    const logsDir = getItemLogsDir(sdPath, noteId, false);

    const fsAdapter = getSdFileSystem();
    const timelineBuilder = new TimelineBuilder(fsAdapter);
    const sessions = await timelineBuilder.buildTimeline(
      logsDir,
      await getPendingHistoryUpdates(database, noteId, false)
    );

    // Load source note to ensure it's tracked by the CRDT manager
    await crdtManager.loadNote(noteId, note.sdId);

    // Reconstruct doc state up to the given point (same approach as handleReconstructAt)
    const reconstructedDoc = new Y.Doc();
    for (const session of sessions) {
      for (const update of session.updates) {
        if (update.timestamp <= point.timestamp) {
          Y.applyUpdate(reconstructedDoc, update.data);
        }
      }
    }

    const newNoteId = generateBase32Id();

    // Load new note doc and apply the reconstructed state
    await crdtManager.loadNote(newNoteId, note.sdId);
    const newDoc = crdtManager.getDocument(newNoteId);
    if (newDoc) {
      Y.applyUpdate(newDoc, Y.encodeStateAsUpdate(reconstructedDoc));

      // Prepend the copy marker to the first heading in the document so it's
      // visually distinct from the original inside the editor.
      const contentFragment = newDoc.getXmlFragment('content');
      if (contentFragment.length > 0) {
        const firstElement = contentFragment.get(0);
        if (firstElement instanceof Y.XmlElement) {
          const firstText = firstElement.get(0);
          if (firstText instanceof Y.XmlText) {
            const prefix = titleSuffix.trim();
            if (prefix && !String(firstText.toString()).startsWith(prefix)) {
              firstText.insert(0, prefix + ' ');
            }
          }
        }
      }
    }

    const now = Date.now();
    const prefix = titleSuffix.trim();
    const newTitle = prefix ? `${prefix} ${note.title}` : note.title;

    await database.upsertNote({
      id: newNoteId,
      title: newTitle,
      sdId: note.sdId,
      folderId: note.folderId,
      created: now,
      modified: now,
      deleted: false,
      pinned: false,
      contentPreview: note.contentPreview ?? '',
      contentText: note.contentText ?? '',
      headingsJson: note.headingsJson ?? null,
    });

    // Seed the new note's history log with all source updates up to the duplication point.
    // This gives the duplicated note a full history showing how it evolved up to the copy.
    const newLogsDir = getItemLogsDir(sdPath, newNoteId, false);
    const seedWriter = new LogWriter(
      newLogsDir,
      ctx.profileId,
      ctx.storageManager.getInstanceId(),
      fsAdapter
    );
    let seedSeq = 1;
    for (const session of sessions) {
      for (const update of session.updates) {
        if (update.timestamp <= point.timestamp) {
          await seedWriter.appendRecord(update.timestamp, seedSeq++, update.data);
        }
      }
    }
    await seedWriter.finalize();

    broadcastToAll('note:created', {
      sdId: note.sdId,
      noteId: newNoteId,
      folderId: note.folderId,
    });

    return newNoteId;
  };
}

// =============================================================================
// Clone Helpers for Transaction-based Restore
// =============================================================================

/**
 * Deep-clone a single XmlText or XmlElement node from one Y.Doc into a new node
 * suitable for insertion into a different Y.Doc.  Uses toDelta/applyDelta for text
 * and recursive attribute/children copying for elements.
 */
function cloneXmlNode(node: Y.XmlText | Y.XmlElement): Y.XmlText | Y.XmlElement {
  if (node instanceof Y.XmlText) {
    const newText = new Y.XmlText();
    const delta = node.toDelta() as { insert: string; attributes?: Record<string, unknown> }[];
    if (delta.length > 0) {
      newText.applyDelta(delta);
    }
    return newText;
  } else {
    const newElem = new Y.XmlElement(node.nodeName);
    const attrs = node.getAttributes() as Record<string, string>;
    for (const [key, val] of Object.entries(attrs)) {
      newElem.setAttribute(key, val);
    }
    const children = collectClonedChildren(node);
    if (children.length > 0) {
      newElem.insert(0, children);
    }
    return newElem;
  }
}

function collectClonedChildren(node: Y.XmlFragment | Y.XmlElement): (Y.XmlText | Y.XmlElement)[] {
  const children: (Y.XmlText | Y.XmlElement)[] = [];
  node.forEach((child) => {
    if (child instanceof Y.XmlText || child instanceof Y.XmlElement) {
      children.push(cloneXmlNode(child));
    }
  });
  return children;
}

/**
 * Restore a note to its content at a given timestamp by applying a transaction
 * directly to the live Yjs document.
 *
 * This approach avoids the fundamental flaw in reconstructAt+applyUpdate:
 * because the current doc is a CRDT superset of historical state,
 * Y.encodeStateAsUpdate(historical, currentSV) always returns empty.
 *
 * Instead, we clear the content XmlFragment and replace it with a deep clone
 * of the historical content.  The doc.on('update') listener in CRDTManager then
 * fires automatically, writing the change to disk and broadcasting it to the
 * renderer — no manual applyUpdate call needed on the renderer side.
 */
export function handleRestoreAt(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    point: { timestamp: number }
  ): Promise<void> => {
    const { database, storageManager, crdtManager } = ctx;

    const docInfo = await getDocumentInfo(database, noteId);
    const sdPath = storageManager.getSDPath(docInfo.sdId);
    const logsDir = getItemLogsDir(sdPath, noteId, docInfo.isTask);

    const fsAdapter = getSdFileSystem();
    const timelineBuilder = new TimelineBuilder(fsAdapter);
    const sessions = await timelineBuilder.buildTimeline(
      logsDir,
      await getPendingHistoryUpdates(database, noteId, docInfo.isTask)
    );

    // Reconstruct the historical doc state (all updates, not just content ones)
    const historicalDoc = new Y.Doc();
    for (const session of sessions) {
      for (const update of session.updates) {
        if (update.timestamp <= point.timestamp) {
          Y.applyUpdate(historicalDoc, update.data);
        }
      }
    }

    // Ensure the live doc is loaded before we access it
    await crdtManager.loadNote(noteId, docInfo.sdId, docInfo.isTask);
    const loadedDoc = crdtManager.getDocument(noteId);
    if (!loadedDoc) {
      throw new Error(`Failed to load live doc for document: ${noteId}`);
    }
    // Restoring replaces the whole 'content' fragment, so a stale live doc
    // (missing updates already on disk) would discard that content for good
    // (gh#92; gh#131 code review Finding - Concurrency, applied project-wide).
    const resolved = await resolveLiveDocForEdit(
      ctx,
      noteId,
      docInfo.sdId,
      docInfo.isTask ? 'task' : 'note',
      loadedDoc
    );
    if (!resolved.ok) {
      throw new Error(resolved.message);
    }
    const currentDoc = resolved.doc;

    // Clone historical content children into the live doc via a transaction.
    // The transaction fires doc.on('update'), which CRDTManager picks up to
    // write the change to disk and broadcast it to the renderer.
    const historicalContent = historicalDoc.getXmlFragment('content');
    const clonedChildren = collectClonedChildren(historicalContent);

    currentDoc.transact(() => {
      const liveContent = currentDoc.getXmlFragment('content');
      if (liveContent.length > 0) {
        liveContent.delete(0, liveContent.length);
      }
      if (clonedChildren.length > 0) {
        liveContent.insert(0, clonedChildren);
      }
    });
  };
}

/**
 * Returns the complete Yjs state snapshot at a given timestamp.
 * Unlike reconstructAt (which produces an incremental diff for applying to the live doc),
 * this always returns the full encoded state — safe to apply to a blank Y.Doc for display.
 */
function handleGetFullStateAt(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    point: { timestamp: number }
  ): Promise<Uint8Array> => {
    const { database, storageManager } = ctx;

    const docInfo = await getDocumentInfo(database, noteId);
    const sdPath = storageManager.getSDPath(docInfo.sdId);
    const logsDir = getItemLogsDir(sdPath, noteId, docInfo.isTask);

    const fsAdapter = getSdFileSystem();
    const timelineBuilder = new TimelineBuilder(fsAdapter);
    const sessions = await timelineBuilder.buildTimeline(
      logsDir,
      await getPendingHistoryUpdates(database, noteId, docInfo.isTask)
    );

    const doc = new Y.Doc();
    for (const session of sessions) {
      for (const update of session.updates) {
        if (update.timestamp <= point.timestamp) {
          Y.applyUpdate(doc, update.data);
        }
      }
    }

    // Also apply peer-received updates (MPC) that haven't hit disk yet
    const peerUpdates = await fetchPeerHistoryUpdates(database, noteId, docInfo.isTask);
    for (const update of peerUpdates) {
      if (update.timestamp <= point.timestamp) {
        Y.applyUpdate(doc, update.data);
      }
    }

    return Y.encodeStateAsUpdate(doc);
  };
}
