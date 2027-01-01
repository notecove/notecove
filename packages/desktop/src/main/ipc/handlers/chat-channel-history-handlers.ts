/**
 * Chat Channel History Handlers
 *
 * IPC handlers for the chat channel history viewer (gh#131 Phase 4): list
 * history sessions, diff two points in time, and manage revision tags.
 *
 * Deliberately excludes restore/duplicate/reconstructAt/getFullStateAt —
 * a live multi-party channel's concurrent writes make CRDT-level revert or
 * clone materially riskier than for a single-author note/task, so those
 * operations are permanently out of scope for channels (mirrors the
 * restore/duplicate omission in cli-server.ts's channel history REST routes).
 *
 * Session listing and diffing largely mirror history-handlers.ts's note/task
 * equivalents and cli-server.ts's channel history REST routes, but channels
 * have no ProseMirror XmlFragment, so content is rendered via ChannelDoc +
 * chatMessagePlainText/chatMessageMarkdown instead of xmlFragmentToJson —
 * see channelDocToTranscript's doc comment in cli-server.ts for why that
 * can't reuse computeTextDiff. The getSessions response includes raw update
 * bytes (like note history's getTimeline) so the renderer can decode a
 * ChannelDoc locally at any scrubber position, without a separate preview
 * round-trip per position.
 *
 * Not a top-level value import: a top-level `import ... from 'electron'`
 * crashes the packaged headless daemon at module load (see cli-server.ts's
 * import comment / chat-channel-handlers.ts). `ipcMain` is required lazily
 * in register/unregister below, which are GUI-only IPC wiring that headless
 * mode never calls.
 */
import type { IpcMainInvokeEvent } from 'electron';
import * as Y from 'yjs';
import type { HandlerContext } from './types';
import { TimelineBuilder, type ActivitySession, type DiffResult } from '@notecove/shared/history';
import { getSdFileSystem } from '../../storage/sd-file-system';
import type { EntityId } from '@notecove/shared';
import { RevisionTagsDoc, type RevisionTag } from '@shared/crdt';
import type { SqliteDatabase } from '../../database';
import {
  computeChannelHistoryDiff,
  filterToContentChangingUpdates,
  getChannelHistoryLogsDir,
  getPendingChannelHistoryUpdates,
} from '../../chat-channel-history-transcript';

interface ChannelInfo {
  sdId: string;
}

async function getChannelInfo(
  database: HandlerContext['database'],
  channelId: EntityId
): Promise<ChannelInfo> {
  const channel = await (database as SqliteDatabase)
    .getChatChannelRepository()
    .getChannel(channelId);
  if (!channel) {
    throw new Error(`Channel not found: ${channelId}`);
  }
  return { sdId: channel.sdId };
}

/**
 * Register all chat channel history IPC handlers
 */
export function registerChatChannelHistoryHandlers(ctx: HandlerContext): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy require, see module header comment
  const { ipcMain } = require('electron') as typeof import('electron');
  ipcMain.handle('chatChannelHistory:getSessions', handleGetChannelHistorySessions(ctx));
  ipcMain.handle('chatChannelHistory:computeDiff', handleComputeChannelHistoryDiff(ctx));
  ipcMain.handle('chatChannelHistory:createTag', handleCreateChannelTag(ctx));
  ipcMain.handle('chatChannelHistory:getTags', handleGetChannelTags(ctx));
  ipcMain.handle('chatChannelHistory:updateTag', handleUpdateChannelTag(ctx));
  ipcMain.handle('chatChannelHistory:deleteTag', handleDeleteChannelTag(ctx));
}

/**
 * Unregister all chat channel history IPC handlers
 */
export function unregisterChatChannelHistoryHandlers(): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy require, see module header comment
  const { ipcMain } = require('electron') as typeof import('electron');
  ipcMain.removeHandler('chatChannelHistory:getSessions');
  ipcMain.removeHandler('chatChannelHistory:computeDiff');
  ipcMain.removeHandler('chatChannelHistory:createTag');
  ipcMain.removeHandler('chatChannelHistory:getTags');
  ipcMain.removeHandler('chatChannelHistory:updateTag');
  ipcMain.removeHandler('chatChannelHistory:deleteTag');
}

function handleGetChannelHistorySessions(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, channelId: EntityId): Promise<ActivitySession[]> => {
    const { database, storageManager, crdtManager } = ctx;

    const { sdId } = await getChannelInfo(database, channelId);
    const sdPath = storageManager.getSDPath(sdId);
    const logsDir = getChannelHistoryLogsDir(sdPath, channelId);
    const pendingUpdates = await getPendingChannelHistoryUpdates(database, channelId);

    const fsAdapter = getSdFileSystem();
    const timelineBuilder = new TimelineBuilder(fsAdapter);
    const sessions = await timelineBuilder.buildTimeline(logsDir, pendingUpdates);

    await crdtManager.loadChannel(channelId, sdId);
    try {
      const channelDoc = crdtManager.getChannelDoc(channelId);
      if (channelDoc) {
        const tagsDoc = new RevisionTagsDoc(channelDoc);
        const tags = tagsDoc.getTags();
        timelineBuilder.annotateSessionsWithTags(sessions, tags);
      }
    } finally {
      await crdtManager.unloadChannel(channelId);
    }

    return sessions.map((session) => {
      const updates = filterToContentChangingUpdates(session.updates, channelId);
      return { ...session, updates, updateCount: updates.length };
    });
  };
}

function handleComputeChannelHistoryDiff(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    pointA: { timestamp: number },
    pointB: { timestamp: number }
  ): Promise<DiffResult> => {
    const { database, storageManager } = ctx;

    const { sdId } = await getChannelInfo(database, channelId);
    const sdPath = storageManager.getSDPath(sdId);
    const logsDir = getChannelHistoryLogsDir(sdPath, channelId);
    const pendingUpdates = await getPendingChannelHistoryUpdates(database, channelId);

    const fsAdapter = getSdFileSystem();
    const timelineBuilder = new TimelineBuilder(fsAdapter);
    const sessions = await timelineBuilder.buildTimeline(logsDir, pendingUpdates);

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    for (const session of sessions) {
      for (const update of session.updates) {
        if (update.timestamp <= pointA.timestamp) {
          Y.applyUpdate(docA, update.data);
        }
        if (update.timestamp <= pointB.timestamp) {
          Y.applyUpdate(docB, update.data);
        }
      }
    }

    return computeChannelHistoryDiff(docA, docB, channelId);
  };
}

/**
 * Load the channel's CRDT doc and return a RevisionTagsDoc for it. Callers
 * must unload the channel (via the returned `unload`) when done.
 */
async function getChannelTagsDoc(
  ctx: HandlerContext,
  channelId: EntityId
): Promise<{ tagsDoc: RevisionTagsDoc; unload: () => Promise<void> }> {
  const { database, crdtManager } = ctx;

  const { sdId } = await getChannelInfo(database, channelId);
  await crdtManager.loadChannel(channelId, sdId);
  const channelDoc = crdtManager.getChannelDoc(channelId);
  if (!channelDoc) {
    await crdtManager.unloadChannel(channelId);
    throw new Error(`Failed to load CRDT doc for channel: ${channelId}`);
  }

  return {
    tagsDoc: new RevisionTagsDoc(channelDoc),
    unload: () => crdtManager.unloadChannel(channelId),
  };
}

function handleCreateChannelTag(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    name: string,
    stateVector: Uint8Array,
    historyTimestamp?: number
  ): Promise<string> => {
    const { tagsDoc, unload } = await getChannelTagsDoc(ctx, channelId);
    try {
      return tagsDoc.createTag(name, stateVector, historyTimestamp);
    } finally {
      await unload();
    }
  };
}

function handleGetChannelTags(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, channelId: EntityId): Promise<RevisionTag[]> => {
    const { tagsDoc, unload } = await getChannelTagsDoc(ctx, channelId);
    try {
      return tagsDoc.getTags();
    } finally {
      await unload();
    }
  };
}

function handleUpdateChannelTag(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    tagId: string,
    name: string
  ): Promise<void> => {
    const { tagsDoc, unload } = await getChannelTagsDoc(ctx, channelId);
    try {
      tagsDoc.updateTagName(tagId, name);
    } finally {
      await unload();
    }
  };
}

function handleDeleteChannelTag(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, channelId: EntityId, tagId: string): Promise<void> => {
    const { tagsDoc, unload } = await getChannelTagsDoc(ctx, channelId);
    try {
      tagsDoc.deleteTag(tagId);
    } finally {
      await unload();
    }
  };
}
