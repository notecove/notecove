/**
 * Chat Channel Handlers
 *
 * IPC handlers exposing channel list/get/message history, posting, replying
 * and reacting to the renderer (gh#131 Phase 4), plus the permanent-deletion
 * lifecycle (mirroring permanentlyDeleteTask in task-handlers.ts).
 *
 * The mutating handlers (post/reply/react) mirror the CLI-server REST routes
 * in cli-server.ts almost exactly, sharing their response shaping and
 * link-stamping logic via chat-message-helpers.ts — the one deliberate
 * difference is author identity: the CLI has no "current renderer user"
 * concept, so its routes resolve authorName/authorHandle from
 * db.getState('username'/'user_handle'); desktop IPC calls originate from a
 * renderer that already knows the local user's profile (the same precedent
 * comment-handlers.ts's handleAddCommentThread/Reply/Reaction follow), so
 * these handlers take authorId/authorName/authorHandle from the caller
 * instead of looking them up server-side.
 *
 * Not a top-level value import: see cli-server.ts's import comment for why a top-level
 * `import ... from 'electron'` crashes the packaged headless daemon at module load. This module
 * is reachable from the daemon (runChannelAutoCleanup is called from the startup auto-cleanup
 * sweep), but `ipcMain` itself is only used inside registerChatChannelHandlers/
 * unregisterChatChannelHandlers below, which are GUI-only IPC wiring that headless mode never
 * calls. `ipcMain` is required lazily there.
 */
import type { IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type { EntityId } from '@notecove/shared';
import { getShardedPath, generateBase32Id } from '@notecove/shared';
import type { SqliteDatabase } from '../../database';
import {
  chatMessagePlainText,
  scanEmbeddedLinks,
  type EmbeddedLink,
  type EmbeddedLinkItemType,
} from '@notecove/shared/chat';
import {
  resolveEmbeddedLinks,
  channelCacheToResponse,
  toChannelResponse,
  toMessageResponse,
  parseChatMessageInput,
  encodeChannelMessageCursor,
  decodeChannelMessageCursor,
  refreshPendingLinkSyncState,
  getUnreadChannelIds,
  getThreadsForProfile,
  type ChatThreadSummaryResponse,
  DEFAULT_CHANNEL_MESSAGE_PAGE_LIMIT,
} from '../../cli-server/chat-message-helpers';

function getChatChannelRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getChatChannelRepository();
}

function getChatChannelSyncStateRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getChatChannelSyncStateRepository();
}

/**
 * Register all chat-channel-related IPC handlers
 */
export function registerChatChannelHandlers(ctx: HandlerContext): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { ipcMain } = require('electron') as typeof import('electron');
  ipcMain.handle('chatChannel:create', handleCreateChannel(ctx));
  ipcMain.handle('chatChannel:list', handleListChannels(ctx));
  ipcMain.handle('chatChannel:get', handleGetChannel(ctx));
  ipcMain.handle('chatChannel:getReadState', handleGetChannelReadState(ctx));
  ipcMain.handle('chatChannel:markChannelRead', handleMarkChannelRead(ctx));
  ipcMain.handle('chatChannel:getUnreadChannelIds', handleGetUnreadChannelIds(ctx));
  ipcMain.handle('chatChannel:getThreads', handleGetThreads(ctx));
  ipcMain.handle('chatChannel:markThreadRead', handleMarkThreadRead(ctx));
  ipcMain.handle('chatChannel:getMessages', handleGetMessages(ctx));
  ipcMain.handle('chatChannel:postMessage', handlePostMessage(ctx));
  ipcMain.handle('chatChannel:addReply', handleAddReply(ctx));
  ipcMain.handle('chatChannel:addReaction', handleAddReaction(ctx));
  ipcMain.handle('chatChannel:editMessage', handleEditMessage(ctx));
  ipcMain.handle('chatChannel:deleteMessage', handleDeleteMessage(ctx));
  ipcMain.handle('chatChannel:refreshPendingLink', handleRefreshPendingLink(ctx));
  ipcMain.handle('chatChannel:update', handleUpdateChannel(ctx));
  ipcMain.handle('chatChannel:delete', handleDeleteChannel(ctx));
  ipcMain.handle('chatChannel:restore', handleRestoreChannel(ctx));
  ipcMain.handle('chatChannel:purge', handlePurgeChannel(ctx));
  ipcMain.handle('chatChannel:listDeleted', handleListDeletedChannels(ctx));
}

/**
 * Unregister all chat-channel-related IPC handlers
 */
export function unregisterChatChannelHandlers(): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { ipcMain } = require('electron') as typeof import('electron');
  ipcMain.removeHandler('chatChannel:create');
  ipcMain.removeHandler('chatChannel:list');
  ipcMain.removeHandler('chatChannel:get');
  ipcMain.removeHandler('chatChannel:getReadState');
  ipcMain.removeHandler('chatChannel:markChannelRead');
  ipcMain.removeHandler('chatChannel:getUnreadChannelIds');
  ipcMain.removeHandler('chatChannel:getThreads');
  ipcMain.removeHandler('chatChannel:markThreadRead');
  ipcMain.removeHandler('chatChannel:getMessages');
  ipcMain.removeHandler('chatChannel:postMessage');
  ipcMain.removeHandler('chatChannel:addReply');
  ipcMain.removeHandler('chatChannel:addReaction');
  ipcMain.removeHandler('chatChannel:editMessage');
  ipcMain.removeHandler('chatChannel:deleteMessage');
  ipcMain.removeHandler('chatChannel:refreshPendingLink');
  ipcMain.removeHandler('chatChannel:update');
  ipcMain.removeHandler('chatChannel:delete');
  ipcMain.removeHandler('chatChannel:restore');
  ipcMain.removeHandler('chatChannel:purge');
  ipcMain.removeHandler('chatChannel:listDeleted');
}

// =============================================================================
// Handler Factories
// =============================================================================

/**
 * Create a new chat channel (renderer-triggered equivalent of the CLI's
 * POST /cli/channels route — same generate-id/initialize/upsert/broadcast
 * sequence as cli-server.ts's channel-creation route).
 */
function handleCreateChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    name: string,
    participants?: string[]
  ): Promise<{ success: boolean; channelId?: string; channel?: unknown; error?: string }> => {
    const { crdtManager, broadcastToAll } = ctx;
    const chatChannelRepo = getChatChannelRepo(ctx);

    if (!sdId || sdId.trim().length === 0) {
      return { success: false, error: 'sdId is required' };
    }
    if (!name || name.trim().length === 0) {
      return { success: false, error: 'name is required' };
    }

    try {
      const channelId = generateBase32Id();

      await crdtManager.loadChannel(channelId, sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          return { success: false, error: 'Failed to load channel document' };
        }

        channelDoc.initialize({
          id: channelId,
          sdId,
          name,
          participants: participants ?? [],
          deleted: false,
        });

        const metadata = channelDoc.getMetadata();
        if (!metadata) {
          return { success: false, error: 'Failed to initialize channel document' };
        }

        await chatChannelRepo.upsertChannel({
          id: metadata.id,
          sdId: metadata.sdId,
          name: metadata.name,
          participantsJson: JSON.stringify(metadata.participants),
          pinnedLinkId: metadata.pinnedLinkId,
          description: metadata.description,
          deleted: metadata.deleted,
          purged: metadata.purged,
          created: metadata.created,
          modified: metadata.modified,
        });

        broadcastToAll('channel.created', { channelId, sdId });

        return {
          success: true,
          channelId,
          channel: toChannelResponse(metadata),
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

function handleListChannels(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string) => {
    const chatChannelRepo = getChatChannelRepo(ctx);
    const channels = await chatChannelRepo.getChannelsForSD(sdId);
    return channels.map((channel) => channelCacheToResponse(channel));
  };
}

function handleGetChannel(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, channelId: EntityId) => {
    const chatChannelRepo = getChatChannelRepo(ctx);
    const channel = await chatChannelRepo.getChannel(channelId);
    return channel ? channelCacheToResponse(channel) : null;
  };
}

/**
 * Read-state (gh#131 unread indicators) for a single channel, used to
 * capture the "new messages" divider boundary before the renderer marks the
 * channel read on open - once marked, the boundary itself would be gone.
 */
function handleGetChannelReadState(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, channelId: EntityId) => {
    return (ctx.database as SqliteDatabase)
      .getChatChannelReadStateRepository()
      .getReadState(channelId);
  };
}

/**
 * Marks a channel read up to its current latest message (gh#131 unread
 * indicators). Takes no explicit "read up to" point from the caller - the
 * channel is always marked read up to whatever is actually in the cache
 * right now, so the renderer can't desync this from the real latest message
 * by passing a stale one. A channel with no messages yet is a no-op.
 */
function handleMarkChannelRead(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, channelId: EntityId): Promise<void> => {
    const db = ctx.database as SqliteDatabase;
    const messages = await db.getChatChannelRepository().getMessagesForChannel(channelId);
    if (messages.length === 0) return;
    const latest = messages.reduce((a, b) => (b.created > a.created ? b : a));
    await db.getChatChannelReadStateRepository().markRead(channelId, latest.created, latest.id);
    // Local-only (not cross-device - see the table's schema comment), but
    // other windows of this same running app also show this channel's
    // unread dot and must drop it too.
    ctx.broadcastToAll('chatChannel:readStateChanged', channelId);
  };
}

/**
 * Which channels in this SD have unread messages on this device (gh#131
 * unread indicators), for the channel list's unread dot.
 */
function handleGetUnreadChannelIds(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string): Promise<string[]> => {
    const db = ctx.database as SqliteDatabase;
    const channels = await db.getChatChannelRepository().getChannelsForSD(sdId);
    const unread = await getUnreadChannelIds(
      db,
      channels.map((c) => c.id)
    );
    return [...unread];
  };
}

/**
 * Threads (messages with replies) across every channel in an SD that this
 * profile started or replied to, for the sidebar's "Threads" nav item
 * (gh#131 Threads nav item). profileId comes from the caller - see this
 * module's header comment on why these handlers take identity from the
 * renderer instead of looking it up server-side.
 */
function handleGetThreads(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    profileId: string
  ): Promise<ChatThreadSummaryResponse[]> => {
    const db = ctx.database as SqliteDatabase;
    return getThreadsForProfile(db, sdId, profileId);
  };
}

/**
 * Marks a thread read up to its current latest reply on this device
 * (gh#131 Threads nav item). Takes no explicit "read up to" point from the
 * caller, mirroring handleMarkChannelRead - the thread is always marked
 * read up to whatever is actually in the cache right now. A thread with no
 * replies yet is a no-op (it isn't a thread).
 */
function handleMarkThreadRead(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, messageId: EntityId): Promise<void> => {
    const db = ctx.database as SqliteDatabase;
    const replies = await db.getChatChannelRepository().getRepliesForMessage(messageId);
    if (replies.length === 0) return;
    const latest = replies.reduce((a, b) => (b.created > a.created ? b : a));
    await db.getChatThreadReadStateRepository().markRead(messageId, latest.created, latest.id);
    // Local-only (not cross-device - see the table's schema comment), but
    // other windows of this same running app also show this thread's
    // unread dot in the Threads list and must drop it too.
    ctx.broadcastToAll('chatChannel:threadReadStateChanged', messageId);
  };
}

function handleGetMessages(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    options?: { since?: string; limit?: number }
  ) => {
    const { database } = ctx;
    const db = database as SqliteDatabase;
    const chatChannelRepo = getChatChannelRepo(ctx);

    const channel = await chatChannelRepo.getChannel(channelId);
    if (!channel) {
      throw new Error(`Channel ${channelId} not found`);
    }

    let sinceCursor: { created: number; id: string } | null = null;
    if (options?.since !== undefined) {
      sinceCursor = decodeChannelMessageCursor(options.since);
      if (!sinceCursor) {
        throw new Error('Invalid since cursor');
      }
    }
    const limit = options?.limit ?? DEFAULT_CHANNEL_MESSAGE_PAGE_LIMIT;

    const allMessages = await chatChannelRepo.getMessagesForChannel(channelId);
    const sorted = [...allMessages].sort(
      (a, b) => a.created - b.created || a.id.localeCompare(b.id)
    );
    const cursor = sinceCursor;
    const filtered = cursor
      ? sorted.filter(
          (m) => m.created > cursor.created || (m.created === cursor.created && m.id > cursor.id)
        )
      : sorted;
    const page = filtered.slice(0, limit);
    const hasMore = filtered.length > limit;
    const lastInPage = page[page.length - 1];
    const nextCursor = hasMore && lastInPage ? encodeChannelMessageCursor(lastInPage) : null;

    const messages = await Promise.all(
      page.map(async (m) => {
        const replies = await chatChannelRepo.getRepliesForMessage(m.id);
        const reactions = await chatChannelRepo.getReactionsForTarget('message', m.id);
        const embeddedLinks: EmbeddedLink[] = m.embeddedLinksJson
          ? JSON.parse(m.embeddedLinksJson)
          : [];
        return toMessageResponse({ ...m, embeddedLinks }, db, channel.sdId, replies, reactions);
      })
    );

    return { messages, nextCursor };
  };
}

interface ChatAuthorInput {
  authorId: string;
  authorName: string;
  authorHandle: string;
}

function handlePostMessage(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    input: ChatAuthorInput & { content: string; format?: string }
  ): Promise<{ success: boolean; messageId?: string; message?: unknown; error?: string }> => {
    const { database, crdtManager } = ctx;
    const db = database as SqliteDatabase;
    const chatChannelRepo = getChatChannelRepo(ctx);

    if (!input.content || input.content.trim().length === 0) {
      return { success: false, error: 'Message content is required' };
    }
    const parsedContent = parseChatMessageInput(input.content, input.format);
    if (!parsedContent.ok) {
      return { success: false, error: parsedContent.error };
    }

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      const plainText = chatMessagePlainText({
        content: '',
        contentJson: parsedContent.contentJson,
      });
      const scannedLinks = scanEmbeddedLinks(plainText);
      const embeddedLinks = await resolveEmbeddedLinks(
        database,
        crdtManager,
        channel.sdId,
        scannedLinks
      );

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          return { success: false, error: 'Failed to load channel document' };
        }

        const now = Date.now();
        const messageId = channelDoc.addMessage({
          channelId,
          authorId: input.authorId,
          authorName: input.authorName,
          authorHandle: input.authorHandle,
          content: '',
          contentJson: parsedContent.contentJson,
          created: now,
          modified: now,
          embeddedLinks,
        });

        const createdMessage = channelDoc.getMessage(messageId);
        if (createdMessage) {
          await chatChannelRepo.upsertMessage({
            id: createdMessage.id,
            channelId: createdMessage.channelId,
            authorId: createdMessage.authorId,
            authorName: createdMessage.authorName,
            authorHandle: createdMessage.authorHandle,
            content: createdMessage.content,
            contentJson: createdMessage.contentJson ?? null,
            created: createdMessage.created,
            modified: createdMessage.modified,
            editedAt: createdMessage.editedAt ?? null,
            deleted: createdMessage.deleted,
            deletedAt: createdMessage.deletedAt ?? null,
            embeddedLinksJson: JSON.stringify(createdMessage.embeddedLinks),
          });
          if (createdMessage.embeddedLinks.length > 0) {
            // The composing instance already has full local data for anything
            // it just linked - never gate "Catching up" on the sender's own
            // message (gh#131). Receiver-side gating still applies normally
            // the first time each *other* instance resolves this message,
            // since their delivery cache has no entry for it yet.
            await db.getChatMessageDeliveryCacheRepository().markDelivered(messageId, now);
          }
        }

        ctx.broadcastToAll('chatChannel:messageAdded', channelId, messageId);

        return {
          success: true,
          messageId,
          message: createdMessage
            ? await toMessageResponse(createdMessage, db, channel.sdId, [], [])
            : null,
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

function handleAddReply(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    messageId: EntityId,
    input: ChatAuthorInput & { content: string; format?: string }
  ): Promise<{ success: boolean; replyId?: string; reply?: unknown; error?: string }> => {
    const { crdtManager } = ctx;
    const chatChannelRepo = getChatChannelRepo(ctx);

    if (!input.content || input.content.trim().length === 0) {
      return { success: false, error: 'Reply content is required' };
    }
    const parsedContent = parseChatMessageInput(input.content, input.format);
    if (!parsedContent.ok) {
      return { success: false, error: parsedContent.error };
    }

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      const existingMessage = await chatChannelRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        return { success: false, error: 'Message not found' };
      }

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          return { success: false, error: 'Failed to load channel document' };
        }

        const now = Date.now();
        const replyId = channelDoc.addReply(messageId, {
          messageId,
          authorId: input.authorId,
          authorName: input.authorName,
          authorHandle: input.authorHandle,
          content: '',
          contentJson: parsedContent.contentJson,
          created: now,
          modified: now,
        });

        const createdReply = channelDoc.getReplies(messageId).find((r) => r.id === replyId);
        if (createdReply) {
          await chatChannelRepo.upsertReply({
            id: createdReply.id,
            messageId: createdReply.messageId,
            authorId: createdReply.authorId,
            authorName: createdReply.authorName,
            authorHandle: createdReply.authorHandle,
            content: createdReply.content,
            contentJson: createdReply.contentJson ?? null,
            created: createdReply.created,
            modified: createdReply.modified,
          });
        }

        ctx.broadcastToAll('chatChannel:replyAdded', channelId, messageId, replyId);

        return { success: true, replyId, reply: createdReply ?? null };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

function handleAddReaction(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    messageId: EntityId,
    input: { emoji: string; authorId: string; authorName: string }
  ): Promise<{ success: boolean; reactionId?: string; reaction?: unknown; error?: string }> => {
    const { crdtManager } = ctx;
    const chatChannelRepo = getChatChannelRepo(ctx);

    if (!input.emoji || input.emoji.trim().length === 0) {
      return { success: false, error: 'emoji is required' };
    }

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      const existingMessage = await chatChannelRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        return { success: false, error: 'Message not found' };
      }

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          return { success: false, error: 'Failed to load channel document' };
        }

        const reactionId = channelDoc.addReaction(messageId, {
          targetType: 'message',
          targetId: messageId,
          emoji: input.emoji,
          authorId: input.authorId,
          authorName: input.authorName,
          created: Date.now(),
        });

        const createdReaction = channelDoc.getReactions(messageId).find((r) => r.id === reactionId);
        if (createdReaction) {
          await chatChannelRepo.upsertReaction({
            id: createdReaction.id,
            targetType: createdReaction.targetType,
            targetId: createdReaction.targetId,
            emoji: createdReaction.emoji,
            authorId: createdReaction.authorId,
            authorName: createdReaction.authorName,
            created: createdReaction.created,
          });
        }

        ctx.broadcastToAll('chatChannel:reactionAdded', channelId, messageId, reactionId);

        return { success: true, reactionId, reaction: createdReaction ?? null };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

function handleEditMessage(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    messageId: EntityId,
    input: { content: string; format?: string }
  ): Promise<{ success: boolean; message?: unknown; error?: string }> => {
    const { database, crdtManager } = ctx;
    const db = database as SqliteDatabase;
    const chatChannelRepo = getChatChannelRepo(ctx);

    if (!input.content || input.content.trim().length === 0) {
      return { success: false, error: 'Message content is required' };
    }
    const parsedContent = parseChatMessageInput(input.content, input.format);
    if (!parsedContent.ok) {
      return { success: false, error: parsedContent.error };
    }

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      const existingMessage = await chatChannelRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        return { success: false, error: 'Message not found' };
      }

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          return { success: false, error: 'Failed to load channel document' };
        }

        channelDoc.editMessage(messageId, {
          content: '',
          contentJson: parsedContent.contentJson,
        });

        const updatedMessage = channelDoc.getMessage(messageId);
        if (updatedMessage) {
          await chatChannelRepo.upsertMessage({
            id: updatedMessage.id,
            channelId: updatedMessage.channelId,
            authorId: updatedMessage.authorId,
            authorName: updatedMessage.authorName,
            authorHandle: updatedMessage.authorHandle,
            content: updatedMessage.content,
            contentJson: updatedMessage.contentJson ?? null,
            created: updatedMessage.created,
            modified: updatedMessage.modified,
            editedAt: updatedMessage.editedAt ?? null,
            deleted: updatedMessage.deleted,
            deletedAt: updatedMessage.deletedAt ?? null,
            embeddedLinksJson: JSON.stringify(updatedMessage.embeddedLinks),
          });
        }

        const replies = await chatChannelRepo.getRepliesForMessage(messageId);
        const reactions = await chatChannelRepo.getReactionsForTarget('message', messageId);

        ctx.broadcastToAll('chatChannel:messageEdited', channelId, messageId);

        return {
          success: true,
          message: updatedMessage
            ? await toMessageResponse(updatedMessage, db, channel.sdId, replies, reactions)
            : null,
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

function handleDeleteMessage(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    messageId: EntityId
  ): Promise<{ success: boolean; message?: unknown; error?: string }> => {
    const { database, crdtManager } = ctx;
    const db = database as SqliteDatabase;
    const chatChannelRepo = getChatChannelRepo(ctx);

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      const existingMessage = await chatChannelRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        return { success: false, error: 'Message not found' };
      }

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          return { success: false, error: 'Failed to load channel document' };
        }

        channelDoc.deleteMessage(messageId);

        const updatedMessage = channelDoc.getMessage(messageId);
        if (updatedMessage) {
          await chatChannelRepo.upsertMessage({
            id: updatedMessage.id,
            channelId: updatedMessage.channelId,
            authorId: updatedMessage.authorId,
            authorName: updatedMessage.authorName,
            authorHandle: updatedMessage.authorHandle,
            content: updatedMessage.content,
            contentJson: updatedMessage.contentJson ?? null,
            created: updatedMessage.created,
            modified: updatedMessage.modified,
            editedAt: updatedMessage.editedAt ?? null,
            deleted: updatedMessage.deleted,
            deletedAt: updatedMessage.deletedAt ?? null,
            embeddedLinksJson: JSON.stringify(updatedMessage.embeddedLinks),
          });
        }

        const replies = await chatChannelRepo.getRepliesForMessage(messageId);
        const reactions = await chatChannelRepo.getReactionsForTarget('message', messageId);

        ctx.broadcastToAll('chatChannel:messageDeleted', channelId, messageId);

        return {
          success: true,
          message: updatedMessage
            ? await toMessageResponse(updatedMessage, db, channel.sdId, replies, reactions)
            : null,
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

/**
 * Forces a fresh delivery check for one of a message's pending embedded
 * links (gh#131 Phase 4's "catching up" indicator refresh action) and
 * returns the message's updated response, re-evaluated with the now-fresh
 * sync state. See refreshPendingLinkSyncState's doc comment for why this is
 * a real, separate mechanism rather than just re-fetching the message.
 */
function handleRefreshPendingLink(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    messageId: EntityId,
    link: { itemType: EmbeddedLinkItemType; itemId: string }
  ): Promise<{ success: boolean; message?: unknown; error?: string }> => {
    const { database, crdtManager } = ctx;
    const db = database as SqliteDatabase;
    const chatChannelRepo = getChatChannelRepo(ctx);

    const channel = await chatChannelRepo.getChannel(channelId);
    if (!channel) {
      return { success: false, error: 'Channel not found' };
    }

    const existingMessage = await chatChannelRepo.getMessage(messageId);
    if (!existingMessage || existingMessage.channelId !== channelId) {
      return { success: false, error: 'Message not found' };
    }

    await refreshPendingLinkSyncState(crdtManager, link, channel.sdId);

    const embeddedLinks: EmbeddedLink[] = existingMessage.embeddedLinksJson
      ? JSON.parse(existingMessage.embeddedLinksJson)
      : [];
    const replies = await chatChannelRepo.getRepliesForMessage(messageId);
    const reactions = await chatChannelRepo.getReactionsForTarget('message', messageId);
    const message = await toMessageResponse(
      { ...existingMessage, embeddedLinks },
      db,
      channel.sdId,
      replies,
      reactions
    );

    return { success: true, message };
  };
}

/**
 * Update a channel's editable metadata (name and/or description).
 */
function handleUpdateChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    updates: { name?: string; description?: string | null }
  ): Promise<{ success: boolean; channel?: unknown; error?: string }> => {
    const { crdtManager, broadcastToAll } = ctx;
    const chatChannelRepo = getChatChannelRepo(ctx);

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          return { success: false, error: 'Failed to load channel document' };
        }

        channelDoc.updateMetadata(updates);
        const metadata = channelDoc.getMetadata();
        if (!metadata) {
          return { success: false, error: 'Failed to read channel document' };
        }

        await chatChannelRepo.upsertChannel({
          id: metadata.id,
          sdId: metadata.sdId,
          name: metadata.name,
          participantsJson: JSON.stringify(metadata.participants),
          pinnedLinkId: metadata.pinnedLinkId,
          description: metadata.description,
          deleted: metadata.deleted,
          purged: metadata.purged,
          created: metadata.created,
          modified: metadata.modified,
        });

        broadcastToAll('channel.updated', { channelId, sdId: channel.sdId });

        return {
          success: true,
          channel: toChannelResponse(metadata),
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

/**
 * Soft-delete an active channel (renderer-triggered equivalent of the CLI's
 * DELETE /cli/channels/:channelId route — same deleteChannel()/upsert/
 * broadcast sequence, duplicated rather than shared since the two layers
 * already diverge this way elsewhere in this module, see the header comment).
 */
function handleDeleteChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId
  ): Promise<{ success: boolean; channel?: unknown; error?: string }> => {
    const { crdtManager, broadcastToAll } = ctx;
    const chatChannelRepo = getChatChannelRepo(ctx);

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          return { success: false, error: 'Failed to load channel document' };
        }

        channelDoc.deleteChannel();
        const metadata = channelDoc.getMetadata();
        if (!metadata) {
          return { success: false, error: 'Failed to read channel document' };
        }

        await chatChannelRepo.upsertChannel({
          id: metadata.id,
          sdId: metadata.sdId,
          name: metadata.name,
          participantsJson: JSON.stringify(metadata.participants),
          pinnedLinkId: metadata.pinnedLinkId,
          description: metadata.description,
          deleted: metadata.deleted,
          purged: metadata.purged,
          created: metadata.created,
          modified: metadata.modified,
        });

        broadcastToAll('channel.deleted', { channelId, sdId: channel.sdId });

        const updatedChannel = await chatChannelRepo.getChannel(channelId);
        return {
          success: true,
          channel: updatedChannel ? channelCacheToResponse(updatedChannel) : undefined,
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

/**
 * Restore a soft-deleted channel (renderer-triggered equivalent of the CLI's
 * POST /cli/channels/:channelId/restore route).
 */
function handleRestoreChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId
  ): Promise<{ success: boolean; channel?: unknown; error?: string }> => {
    const { crdtManager, broadcastToAll } = ctx;
    const chatChannelRepo = getChatChannelRepo(ctx);

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          return { success: false, error: 'Failed to load channel document' };
        }

        channelDoc.restoreChannel();
        const metadata = channelDoc.getMetadata();
        if (!metadata) {
          return { success: false, error: 'Failed to read channel document' };
        }

        await chatChannelRepo.upsertChannel({
          id: metadata.id,
          sdId: metadata.sdId,
          name: metadata.name,
          participantsJson: JSON.stringify(metadata.participants),
          pinnedLinkId: metadata.pinnedLinkId,
          description: metadata.description,
          deleted: metadata.deleted,
          purged: metadata.purged,
          created: metadata.created,
          modified: metadata.modified,
        });

        broadcastToAll('channel.restored', { channelId, sdId: channel.sdId });

        const updatedChannel = await chatChannelRepo.getChannel(channelId);
        return {
          success: true,
          channel: updatedChannel ? channelCacheToResponse(updatedChannel) : undefined,
        };
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

/**
 * Permanently delete (purge) an already-soft-deleted channel. Thin IPC
 * wrapper around the shared permanentlyDeleteChannel helper below (also used
 * by the CLI's purge route and the startup auto-cleanup sweep).
 */
function handlePurgeChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      await permanentlyDeleteChannel(ctx, channelId);
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

/**
 * List soft-deleted (but not yet purged) channels for a sync directory, for
 * the "Recently Deleted" channel view.
 */
function handleListDeletedChannels(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string) => {
    const chatChannelRepo = getChatChannelRepo(ctx);
    const channels = await chatChannelRepo.getDeletedChannels(sdId);
    return channels.map((channel) => channelCacheToResponse(channel));
  };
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
      await deletionLogger.recordDeletionWithVectorClock('chat-channel', channelId, Date.now(), {});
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
