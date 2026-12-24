/**
 * Chat Channel Handlers
 *
 * Permanent-deletion lifecycle for chat channels, mirroring permanentlyDeleteTask
 * in task-handlers.ts. There is no IPC registration here yet (channel create/edit
 * handlers are a later task) — these are plain functions over HandlerContext,
 * callable directly (e.g. from the startup auto-cleanup sweep) the same way
 * permanentlyDeleteTask is callable without going through ipcMain.
 */

import type { HandlerContext } from './types';
import type { EntityId } from '@notecove/shared';
import { getShardedPath } from '@notecove/shared';
import type { SqliteDatabase } from '../../database';

function getChatChannelRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getChatChannelRepository();
}

function getChatChannelSyncStateRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getChatChannelSyncStateRepository();
}

export async function permanentlyDeleteChannel(
  ctx: HandlerContext,
  channelId: EntityId,
  skipDeletedCheck = false
): Promise<void> {
  const { crdtManager, database, getDeletionLogger, broadcastToAll } = ctx;
  const chatChannelRepo = getChatChannelRepo(ctx);

  const channel = await chatChannelRepo.getChannel(channelId);
  if (!channel) {
    throw new Error(`Channel ${channelId} not found`);
  }

  if (!skipDeletedCheck && !channel.deleted) {
    throw new Error(`Channel ${channelId} must be soft-deleted before permanent delete`);
  }

  // Best-effort: if the channel doc happens to be loaded, flip its purged flag
  // for local consistency. This is not the cross-instance propagation mechanism
  // (the deletion log below is) — it's moot once the files are gone, so there's
  // no need to load the doc just to purge it.
  const channelDoc = crdtManager.getChannelDoc(channelId);
  if (channelDoc) {
    channelDoc.purgeChannel();
  }
  await crdtManager.unloadChannel(channelId);

  // Record deletion in deletion log before touching files/DB, same ordering as
  // permanentlyDeleteTask. Channels have no per-instance vector-clock tracking
  // yet (ChannelDocState carries no snapshot), and no existing item type wires
  // up deletion-sync's getItemVectorClock callback either, so {} mirrors the
  // precedent in project-operations.ts for the same situation.
  if (getDeletionLogger) {
    const deletionLogger = getDeletionLogger(channel.sdId);
    if (deletionLogger) {
      await deletionLogger.recordDeletionWithVectorClock('chatChannel', channelId, Date.now(), {});
    }
  }

  // Delete CRDT directory from disk
  const sd = await database.getStorageDir(channel.sdId);
  if (sd) {
    const path = await import('path');
    const fs = await import('fs/promises');
    const shardedRelativePath = getShardedPath('channels', channelId);
    const channelDir = path.join(sd.path, shardedRelativePath.slice(0, -1));

    try {
      await fs.rm(channelDir, { recursive: true, force: true });
    } catch (err) {
      console.error(
        `[permanentlyDeleteChannel] Failed to delete channel directory ${channelDir}:`,
        err
      );
    }
  }

  // chat_message_reactions has no FK to chat_messages/chat_message_replies, so it
  // must be cleaned up explicitly before deleteChannel() removes the rows the
  // subqueries depend on.
  await chatChannelRepo.deleteReactionsForChannel(channelId);

  // Hard-delete the channel (cascades to chat_messages, chat_message_replies via FK)
  await chatChannelRepo.deleteChannel(channelId);

  // No FK cascade for sync state, must be explicit
  await getChatChannelSyncStateRepo(ctx).deleteChatChannelSyncState(channelId, channel.sdId);

  broadcastToAll('chatChannel:permanentDeleted', channelId);
}

export async function runChannelAutoCleanup(
  ctx: HandlerContext,
  thresholdDays = 30
): Promise<void> {
  const chatChannelRepo = getChatChannelRepo(ctx);
  const channelIds = await chatChannelRepo.autoCleanupDeletedChannels(thresholdDays);

  for (const channelId of channelIds) {
    try {
      await permanentlyDeleteChannel(ctx, channelId, true);
    } catch (err) {
      console.error(`[runChannelAutoCleanup] Failed to permanently delete ${channelId}:`, err);
    }
  }
}
