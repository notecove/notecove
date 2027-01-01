/**
 * Chat Channel Handlers
 *
 * IPC handlers exposing channel list/get/message history, posting, replying
 * and reacting to the renderer (gh#131 Phase 4), plus the permanent-deletion
 * lifecycle (mirroring permanentlyDeleteTask in task-handlers.ts).
 *
 * The mutating handlers (post/reply/react) mirror the CLI-server REST routes
 * in cli-server.ts almost exactly, sharing their response shaping and
 * link-stamping logic via the chat-*.ts helper modules in cli-server/.
 * Author identity: authorId
 * always comes from ctx.profileId (never the caller-supplied value) in both
 * surfaces, matching the CLI-server route's pattern — a renderer bug or
 * compromise must not be able to forge messages under another profile's
 * identity, since channel docs are CRDTs that permanently replicate a forged
 * author to every peer (gh#131 code review Finding #6). authorName/
 * authorHandle are still taken from the caller here (the renderer already
 * knows the local user's display name/handle; the CLI instead resolves them
 * from db.getState('username'/'user_handle') unless overridden by the
 * request body) — only authorId is a trust boundary.
 *
 * Not a top-level value import: see cli-server.ts's import comment for why a top-level
 * `import ... from 'electron'` crashes the packaged headless daemon at module load. This module
 * is reachable from the daemon (runChannelAutoCleanup is called from the startup auto-cleanup
 * sweep), but `ipcMain` itself is only used inside registerChatChannelHandlers/
 * unregisterChatChannelHandlers below, which are GUI-only IPC wiring that headless mode never
 * calls. `ipcMain` is required lazily there.
 *
 * Error-signaling convention (gh#131 code review Finding - API Design, High):
 * mutation handlers the renderer must show inline validation errors for
 * (create/post/reply/react/edit/delete/update) return `{success:false,
 * error}` instead of throwing, because the UI needs to distinguish "the
 * server rejected this input" from "the IPC call itself failed" without a
 * try/catch at every call site - this intentionally differs from note-
 * handlers.ts/task-handlers.ts's throw-and-reject convention, which predates
 * this per-handler-result pattern. Read-only query handlers (getMessages)
 * still throw on a missing channel, matching the throw-and-reject
 * convention for lookups elsewhere, since a query has no "validation error"
 * concept to report back - it's just not there. markChannelRead/
 * markThreadRead return void and silently no-op on a missing channel/thread
 * because they're fire-and-forget, best-effort, local-only state (see their
 * own comments): there is nothing a caller could usefully do differently
 * for "not found" vs. "found but nothing to mark yet", so they're not
 * distinguished.
 */
import type { IpcMainInvokeEvent } from 'electron';
import type { ChannelDoc } from '@shared/crdt';
import type { HandlerContext } from './types';
import { resolveLiveDocForEdit } from './stale-doc-guard.js';
import type { EntityId, ChannelMetadata, ChannelMessage, ChatAuthor } from '@notecove/shared';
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
  refreshPendingLinkSyncState,
} from '../../cli-server/chat-link-delivery';
import { channelCacheToResponse, toChannelResponse } from '../../cli-server/chat-channel-response';
import { toMessageResponse } from '../../cli-server/chat-message-response';
import {
  parseChatMessageInput,
  encodeChannelMessageCursor,
  decodeChannelMessageCursor,
  DEFAULT_CHANNEL_MESSAGE_PAGE_LIMIT,
} from '../../cli-server/chat-message-parsing';
import {
  getUnreadChannelIds,
  getThreadsForProfile,
  type ChatThreadSummaryResponse,
} from '../../cli-server/chat-unread-threads';

function getChatChannelRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getChatChannelRepository();
}

function getChatMessageRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getChatMessageRepository();
}

function getChatMessageReplyRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getChatMessageReplyRepository();
}

function getChatMessageReactionRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getChatMessageReactionRepository();
}

function getChatChannelSyncStateRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getChatChannelSyncStateRepository();
}

/**
 * Persists channel metadata to the SQLite cache. Shared by every IPC/CLI-
 * route pair that upserts a channel's cache row (create, update, soft-
 * delete, restore) so a field added here can't be missed in one of the
 * other six call sites that used to copy-paste this literal (gh#131 code
 * review Finding #10).
 */
export async function persistChannelMetadata(
  repo: ReturnType<typeof getChatChannelRepo>,
  metadata: ChannelMetadata
): Promise<void> {
  await repo.upsertChannel({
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
}

/**
 * Persists a message to the SQLite cache. Shared by every IPC/CLI-route
 * pair that upserts a message's cache row (post, edit, delete) so a field
 * added here can't be missed in one of the other five call sites that used
 * to copy-paste this literal (gh#131 code review Finding #10).
 */
export async function persistMessageToCache(
  repo: ReturnType<typeof getChatMessageRepo>,
  message: ChannelMessage
): Promise<void> {
  await repo.upsertMessage({
    id: message.id,
    channelId: message.channelId,
    authorId: message.authorId,
    authorName: message.authorName,
    authorHandle: message.authorHandle,
    content: message.content,
    contentJson: message.contentJson ?? null,
    created: message.created,
    modified: message.modified,
    editedAt: message.editedAt ?? null,
    deleted: message.deleted,
    deletedAt: message.deletedAt ?? null,
    embeddedLinksJson: JSON.stringify(message.embeddedLinks),
  });
}

/**
 * Loads a channel's CRDT doc, runs `fn` against it, and durably unloads it
 * afterward - the identical load/get-doc-or-error/try-finally-unload
 * sequence every mutating handler in this file previously copy-pasted
 * (gh#131 code review Finding - Undue Complexity). Always throws "Failed to
 * load channel document" if the doc can't be obtained after loading; this
 * matches the exact message every call site constructed inline before this
 * helper existed, so callers that already catch/convert that error (every
 * current caller does, either directly or via their own caller) keep their
 * existing behavior unchanged.
 */
async function withChannelDoc<T>(
  ctx: HandlerContext,
  channelId: EntityId,
  sdId: string,
  fn: (channelDoc: ChannelDoc) => T,
  options?: {
    /**
     * Set for handlers that overwrite existing content (edit message,
     * update channel metadata) rather than only adding/removing by ID (post,
     * reply, react, delete) - a stale live doc there would silently discard
     * content already on disk (gh#92; gh#131 code review Finding -
     * Concurrency, applied project-wide). Omitted call sites are additive or
     * delete-by-ID and can't lose content this way, so they skip the extra
     * disk read.
     */
    guardStaleness?: boolean;
  }
): Promise<T> {
  const { crdtManager } = ctx;
  await crdtManager.loadChannel(channelId, sdId);
  try {
    let channelDoc = crdtManager.getChannelDoc(channelId);
    if (!channelDoc) {
      throw new Error('Failed to load channel document');
    }
    if (options?.guardStaleness) {
      const resolved = await resolveLiveDocForEdit(ctx, channelId, sdId, 'channel', channelDoc.doc);
      if (!resolved.ok) {
        throw new Error(resolved.message);
      }
      channelDoc = crdtManager.getChannelDoc(channelId);
      if (!channelDoc) {
        throw new Error('Failed to load channel document');
      }
    }
    return fn(channelDoc);
  } finally {
    await crdtManager.unloadChannel(channelId);
  }
}

/**
 * Soft-deletes a channel: loads its CRDT doc, flips the deleted flag,
 * persists the resulting metadata to the SQLite cache, and broadcasts the
 * change. Shared by the IPC handler and the CLI-server DELETE route, which
 * were previously near-byte-identical copies of this sequence - generalizing
 * permanentlyDeleteChannel's existing shared-helper pattern to soft-delete,
 * same as restoreChannel below (gh#131 code review Finding #10).
 *
 * Throws on any failure (channel not found, doc unreadable); callers map the
 * thrown message to their own response/HTTP-status conventions, matching how
 * permanentlyDeleteChannel's callers already do this.
 */
export async function softDeleteChannel(
  ctx: HandlerContext,
  channelId: EntityId
): Promise<ChannelMetadata> {
  const { broadcastToAll } = ctx;
  const chatChannelRepo = getChatChannelRepo(ctx);

  const channel = await chatChannelRepo.getChannel(channelId);
  if (!channel) {
    throw new Error('Channel not found');
  }

  // CRDT before SQL (ADR/integration/ipc-protocol.md): unload (and its
  // disk-flush await) must complete before the SQL cache write/broadcast.
  const metadata = await withChannelDoc(ctx, channelId, channel.sdId, (channelDoc) => {
    channelDoc.deleteChannel();
    const m = channelDoc.getMetadata();
    if (!m) {
      throw new Error('Failed to read channel document');
    }
    return m;
  });

  await persistChannelMetadata(chatChannelRepo, metadata);
  broadcastToAll('chatChannel:deleted', { channelId, sdId: channel.sdId });

  return metadata;
}

/**
 * Restores a soft-deleted channel. See softDeleteChannel above - same
 * shared-helper rationale (gh#131 code review Finding #10). A channel that
 * has already been permanently purged throws an error whose message
 * mentions "purged"; callers (e.g. the CLI route) inspect that message to
 * map it to HTTP 422 rather than a generic 500.
 */
export async function restoreChannel(
  ctx: HandlerContext,
  channelId: EntityId
): Promise<ChannelMetadata> {
  const { broadcastToAll } = ctx;
  const chatChannelRepo = getChatChannelRepo(ctx);

  const channel = await chatChannelRepo.getChannel(channelId);
  if (!channel) {
    throw new Error('Channel not found');
  }

  const metadata = await withChannelDoc(ctx, channelId, channel.sdId, (channelDoc) => {
    channelDoc.restoreChannel();
    const m = channelDoc.getMetadata();
    if (!m) {
      throw new Error('Failed to read channel document');
    }
    return m;
  });

  await persistChannelMetadata(chatChannelRepo, metadata);
  broadcastToAll('chatChannel:restored', { channelId, sdId: channel.sdId });

  return metadata;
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
  ipcMain.handle('chatChannel:removeReaction', handleRemoveReaction(ctx));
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
  ipcMain.removeHandler('chatChannel:removeReaction');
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
    const { broadcastToAll } = ctx;
    const chatChannelRepo = getChatChannelRepo(ctx);

    if (!sdId || sdId.trim().length === 0) {
      return { success: false, error: 'sdId is required' };
    }
    if (!name || name.trim().length === 0) {
      return { success: false, error: 'name is required' };
    }

    try {
      const channelId = generateBase32Id();

      // CRDT before SQL (ADR/integration/ipc-protocol.md "CLI Mutation
      // Tenet"): the CRDT doc is mutated and durably unloaded (which awaits
      // its disk flush) before the SQL cache row is written or anything is
      // broadcast, so a crash in between never leaves SQL ahead of the CRDT
      // source of truth.
      const metadata = await withChannelDoc(ctx, channelId, sdId, (channelDoc) => {
        channelDoc.initialize({
          id: channelId,
          sdId,
          name,
          participants: participants ?? [],
          deleted: false,
        });

        const m = channelDoc.getMetadata();
        if (!m) {
          throw new Error('Failed to initialize channel document');
        }
        return m;
      });

      await persistChannelMetadata(chatChannelRepo, metadata);

      broadcastToAll('chatChannel:created', { channelId, sdId });

      return {
        success: true,
        channelId,
        channel: toChannelResponse(metadata),
      };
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
    const chatChannelRepo = db.getChatChannelRepository();
    const chatMessageRepo = db.getChatMessageRepository();
    const [latest, channel] = await Promise.all([
      chatMessageRepo.getLatestMessageForChannel(channelId),
      chatChannelRepo.getChannel(channelId),
    ]);
    if (!latest || !channel) return;
    await db.getChatChannelReadStateRepository().markRead(channelId, latest.created, latest.id);
    // Local-only (not cross-device - see the table's schema comment), but
    // other windows of this same running app also show this channel's
    // unread dot and must drop it too. sdId included so renderer-side
    // listeners can filter to their own SD (gh#131 code review Finding -
    // Performance: unscoped live-update listeners).
    ctx.broadcastToAll('chatChannel:readStateChanged', channelId, channel.sdId);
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
    const chatChannelRepo = db.getChatChannelRepository();
    const chatMessageRepo = db.getChatMessageRepository();
    const chatReplyRepo = db.getChatMessageReplyRepository();
    const replies = await chatReplyRepo.getRepliesForMessage(messageId);
    if (replies.length === 0) return;
    const latest = replies.reduce((a, b) => (b.created > a.created ? b : a));
    await db.getChatThreadReadStateRepository().markRead(messageId, latest.created, latest.id);
    // Local-only (not cross-device - see the table's schema comment), but
    // other windows of this same running app also show this thread's
    // unread dot in the Threads list and must drop it too. sdId included
    // (looked up via the root message's channel) so renderer-side listeners
    // can filter to their own SD (gh#131 code review Finding - Performance:
    // unscoped live-update listeners).
    const rootMessage = await chatMessageRepo.getMessage(messageId);
    const channel = rootMessage ? await chatChannelRepo.getChannel(rootMessage.channelId) : null;
    ctx.broadcastToAll('chatChannel:threadReadStateChanged', messageId, channel?.sdId ?? null);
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
    const chatMessageRepo = getChatMessageRepo(ctx);
    const chatReplyRepo = getChatMessageReplyRepo(ctx);
    const chatReactionRepo = getChatMessageReactionRepo(ctx);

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

    // Fetch one extra row to learn hasMore without a second COUNT query, with
    // the cursor filter and LIMIT pushed into SQL (gh#131 code review
    // Finding #8) rather than fetching the whole channel history per call.
    const fetched = await chatMessageRepo.getMessagesForChannel(channelId, {
      after: sinceCursor ?? undefined,
      limit: limit + 1,
    });
    const hasMore = fetched.length > limit;
    const page = hasMore ? fetched.slice(0, limit) : fetched;
    const lastInPage = page[page.length - 1];
    const nextCursor = hasMore && lastInPage ? encodeChannelMessageCursor(lastInPage) : null;

    const messages = await Promise.all(
      page.map(async (m) => {
        const replies = await chatReplyRepo.getRepliesForMessage(m.id);
        const reactions = await chatReactionRepo.getReactionsForMessageAndReplies(
          m.id,
          replies.map((r) => r.id)
        );
        const embeddedLinks: EmbeddedLink[] = m.embeddedLinksJson
          ? JSON.parse(m.embeddedLinksJson)
          : [];
        return toMessageResponse({ ...m, embeddedLinks }, db, channel.sdId, replies, reactions);
      })
    );

    return { messages, nextCursor };
  };
}

function handlePostMessage(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    input: ChatAuthor & { content: string; format?: string }
  ): Promise<{ success: boolean; messageId?: string; message?: unknown; error?: string }> => {
    const { database, crdtManager } = ctx;
    const db = database as SqliteDatabase;
    const chatChannelRepo = getChatChannelRepo(ctx);
    const chatMessageRepo = getChatMessageRepo(ctx);

    if (!input.content || input.content.trim().length === 0) {
      return { success: false, error: 'Message content is required' };
    }
    // Trust ctx.profileId for authorId, not the caller-supplied value (gh#131
    // code review Finding #6): a renderer bug or compromise could otherwise
    // forge messages under another profile's identity, and since channel
    // docs are CRDTs that sync to every peer, a forged author would be
    // permanently replicated - matching the CLI-server route's existing
    // correct pattern of using ctx.profileId here.
    const authorId = ctx.profileId;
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

      // CRDT before SQL (ADR/integration/ipc-protocol.md): unload (and its
      // disk-flush await) must complete before the SQL cache write/broadcast.
      const { messageId, createdMessage } = await withChannelDoc(
        ctx,
        channelId,
        channel.sdId,
        (channelDoc) => {
          const now = Date.now();
          const newMessageId = channelDoc.addMessage({
            channelId,
            authorId,
            authorName: input.authorName,
            authorHandle: input.authorHandle,
            content: '',
            contentJson: parsedContent.contentJson,
            created: now,
            modified: now,
            embeddedLinks,
          });

          return { messageId: newMessageId, createdMessage: channelDoc.getMessage(newMessageId) };
        }
      );
      if (!messageId) {
        return { success: false, error: 'Failed to add message' };
      }

      if (createdMessage) {
        await persistMessageToCache(chatMessageRepo, createdMessage);
        if (createdMessage.embeddedLinks.length > 0) {
          // The composing instance already has full local data for anything
          // it just linked - never gate "Catching up" on the sender's own
          // message (gh#131). Receiver-side gating still applies normally
          // the first time each *other* instance resolves this message,
          // since their delivery cache has no entry for it yet.
          await db
            .getChatMessageDeliveryCacheRepository()
            .markDelivered(messageId, createdMessage.created);
        }
      }

      // sdId included so renderer-side listeners can filter to their own SD
      // instead of reloading on every message posted anywhere (gh#131 code
      // review Finding - Performance: unscoped live-update listeners).
      ctx.broadcastToAll('chatChannel:messageAdded', channelId, messageId, channel.sdId);

      return {
        success: true,
        messageId,
        message: createdMessage
          ? await toMessageResponse(createdMessage, db, channel.sdId, [], [])
          : null,
      };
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
    input: ChatAuthor & { content: string; format?: string }
  ): Promise<{ success: boolean; replyId?: string; reply?: unknown; error?: string }> => {
    const chatChannelRepo = getChatChannelRepo(ctx);
    const chatMessageRepo = getChatMessageRepo(ctx);
    const chatReplyRepo = getChatMessageReplyRepo(ctx);

    if (!input.content || input.content.trim().length === 0) {
      return { success: false, error: 'Reply content is required' };
    }
    // Trust ctx.profileId for authorId, not the caller-supplied value (gh#131
    // code review Finding #6) - see handlePostMessage's identical comment.
    const authorId = ctx.profileId;
    const parsedContent = parseChatMessageInput(input.content, input.format);
    if (!parsedContent.ok) {
      return { success: false, error: parsedContent.error };
    }

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      const existingMessage = await chatMessageRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        return { success: false, error: 'Message not found' };
      }

      // CRDT before SQL (ADR/integration/ipc-protocol.md): unload (and its
      // disk-flush await) must complete before the SQL cache write/broadcast.
      const { replyId, createdReply } = await withChannelDoc(
        ctx,
        channelId,
        channel.sdId,
        (channelDoc) => {
          const now = Date.now();
          const newReplyId = channelDoc.addReply(messageId, {
            messageId,
            authorId,
            authorName: input.authorName,
            authorHandle: input.authorHandle,
            content: '',
            contentJson: parsedContent.contentJson,
            created: now,
            modified: now,
          });

          return {
            replyId: newReplyId,
            createdReply: channelDoc.getReplies(messageId).find((r) => r.id === newReplyId),
          };
        }
      );
      if (!replyId) {
        return { success: false, error: 'Failed to add reply' };
      }

      if (createdReply) {
        await chatReplyRepo.upsertReply({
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

      // sdId included so renderer-side listeners can filter to their own SD
      // (gh#131 code review Finding - Performance: unscoped live-update
      // listeners).
      ctx.broadcastToAll('chatChannel:replyAdded', channelId, messageId, replyId, channel.sdId);

      return { success: true, replyId, reply: createdReply ?? null };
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
    // authorHandle isn't needed for reactions (gh#131 code review Finding -
    // API Design, Low: this used to be an ad hoc inline type instead of
    // reusing ChatAuthor).
    // targetType/targetId are optional and default to the message itself, so
    // existing callers reacting to a message need no changes; passing
    // targetType: 'reply' with the reply's id reacts to a reply instead
    // (gh#131 code review Finding - API Design, Medium: ChannelReaction
    // modeled reply-targeted reactions but no entry point could create one).
    input: Pick<ChatAuthor, 'authorId' | 'authorName'> & {
      emoji: string;
      targetType?: 'message' | 'reply';
      targetId?: string;
    }
  ): Promise<{ success: boolean; reactionId?: string; reaction?: unknown; error?: string }> => {
    const chatChannelRepo = getChatChannelRepo(ctx);
    const chatMessageRepo = getChatMessageRepo(ctx);
    const chatReactionRepo = getChatMessageReactionRepo(ctx);

    if (!input.emoji || input.emoji.trim().length === 0) {
      return { success: false, error: 'emoji is required' };
    }
    // Trust ctx.profileId for authorId, not the caller-supplied value (gh#131
    // code review Finding #6) - see handlePostMessage's identical comment.
    const authorId = ctx.profileId;

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      const existingMessage = await chatMessageRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        return { success: false, error: 'Message not found' };
      }

      const targetType = input.targetType ?? 'message';
      const targetId = input.targetId ?? messageId;

      if (targetType === 'reply') {
        const chatReplyRepo = getChatMessageReplyRepo(ctx);
        const replies = await chatReplyRepo.getRepliesForMessage(messageId);
        if (!replies.some((r) => r.id === targetId)) {
          return { success: false, error: 'Reply not found' };
        }
      }

      // CRDT before SQL (ADR/integration/ipc-protocol.md): unload (and its
      // disk-flush await) must complete before the SQL cache write/broadcast.
      const { reactionId, createdReaction } = await withChannelDoc(
        ctx,
        channelId,
        channel.sdId,
        (channelDoc) => {
          const newReactionId = channelDoc.addReaction(messageId, {
            targetType,
            targetId,
            emoji: input.emoji,
            authorId,
            authorName: input.authorName,
            created: Date.now(),
          });

          return {
            reactionId: newReactionId,
            createdReaction: channelDoc.getReactions(messageId).find((r) => r.id === newReactionId),
          };
        }
      );
      if (!reactionId) {
        return { success: false, error: 'Failed to add reaction' };
      }

      if (createdReaction) {
        await chatReactionRepo.upsertReaction({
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
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

function handleRemoveReaction(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    messageId: EntityId,
    reactionId: string
  ): Promise<{ success: boolean; error?: string }> => {
    const chatChannelRepo = getChatChannelRepo(ctx);
    const chatMessageRepo = getChatMessageRepo(ctx);
    const chatReactionRepo = getChatMessageReactionRepo(ctx);

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      const existingMessage = await chatMessageRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        return { success: false, error: 'Message not found' };
      }

      // CRDT before SQL (ADR/integration/ipc-protocol.md): unload (and its
      // disk-flush await) must complete before the SQL cache write/broadcast.
      await withChannelDoc(ctx, channelId, channel.sdId, (channelDoc) => {
        channelDoc.removeReaction(messageId, reactionId);
      });

      await chatReactionRepo.deleteReaction(reactionId);

      ctx.broadcastToAll('chatChannel:reactionRemoved', channelId, messageId, reactionId);

      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

/**
 * Shared skeleton for the edit/delete message IPC handlers: channel lookup,
 * message lookup + ownership check, CRDT load/mutate/unload, SQL-cache
 * persist, replies/reactions fetch, broadcast, and response shaping. Edit
 * and delete previously duplicated this entire skeleton, differing only in
 * the mutate call, the broadcast event name, and the action word in the
 * authorization-denied error message (gh#131 code review Finding #10).
 */
async function mutateOwnMessage(
  ctx: HandlerContext,
  channelId: EntityId,
  messageId: EntityId,
  action: 'edit' | 'delete',
  eventName: 'chatChannel:messageEdited' | 'chatChannel:messageDeleted',
  mutate: (channelDoc: ChannelDoc) => void
): Promise<{ success: boolean; message?: unknown; error?: string }> {
  const { database } = ctx;
  const db = database as SqliteDatabase;
  const chatChannelRepo = getChatChannelRepo(ctx);
  const chatMessageRepo = getChatMessageRepo(ctx);
  const chatReplyRepo = getChatMessageReplyRepo(ctx);
  const chatReactionRepo = getChatMessageReactionRepo(ctx);

  try {
    const channel = await chatChannelRepo.getChannel(channelId);
    if (!channel) {
      return { success: false, error: 'Channel not found' };
    }

    const existingMessage = await chatMessageRepo.getMessage(messageId);
    if (!existingMessage || existingMessage.channelId !== channelId) {
      return { success: false, error: 'Message not found' };
    }
    // Ownership check (gh#131 code review Finding #7): only the author may
    // edit/delete their own message - the UI otherwise shows the action
    // unconditionally and a forged/incorrect client could mutate someone
    // else's message.
    if (existingMessage.authorId !== ctx.profileId) {
      return { success: false, error: `Not authorized to ${action} this message` };
    }

    // CRDT before SQL (ADR/integration/ipc-protocol.md): unload (and its
    // disk-flush await) must complete before the SQL cache write/broadcast.
    const updatedMessage = await withChannelDoc(
      ctx,
      channelId,
      channel.sdId,
      (channelDoc) => {
        mutate(channelDoc);
        return channelDoc.getMessage(messageId);
      },
      { guardStaleness: action === 'edit' }
    );

    if (updatedMessage) {
      await persistMessageToCache(chatMessageRepo, updatedMessage);
    }

    const replies = await chatReplyRepo.getRepliesForMessage(messageId);
    const reactions = await chatReactionRepo.getReactionsForMessageAndReplies(
      messageId,
      replies.map((r) => r.id)
    );

    ctx.broadcastToAll(eventName, channelId, messageId);

    return {
      success: true,
      message: updatedMessage
        ? await toMessageResponse(updatedMessage, db, channel.sdId, replies, reactions)
        : null,
    };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function handleEditMessage(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    messageId: EntityId,
    input: { content: string; format?: string }
  ): Promise<{ success: boolean; message?: unknown; error?: string }> => {
    if (!input.content || input.content.trim().length === 0) {
      return { success: false, error: 'Message content is required' };
    }
    const parsedContent = parseChatMessageInput(input.content, input.format);
    if (!parsedContent.ok) {
      return { success: false, error: parsedContent.error };
    }

    return mutateOwnMessage(
      ctx,
      channelId,
      messageId,
      'edit',
      'chatChannel:messageEdited',
      (channelDoc) => {
        channelDoc.editMessage(messageId, {
          content: '',
          contentJson: parsedContent.contentJson,
        });
      }
    );
  };
}

function handleDeleteMessage(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    messageId: EntityId
  ): Promise<{ success: boolean; message?: unknown; error?: string }> => {
    return mutateOwnMessage(
      ctx,
      channelId,
      messageId,
      'delete',
      'chatChannel:messageDeleted',
      (channelDoc) => {
        channelDoc.deleteMessage(messageId);
      }
    );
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
    const chatMessageRepo = getChatMessageRepo(ctx);
    const chatReplyRepo = getChatMessageReplyRepo(ctx);
    const chatReactionRepo = getChatMessageReactionRepo(ctx);

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      const existingMessage = await chatMessageRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        return { success: false, error: 'Message not found' };
      }

      await refreshPendingLinkSyncState(crdtManager, link, channel.sdId);

      const embeddedLinks: EmbeddedLink[] = existingMessage.embeddedLinksJson
        ? JSON.parse(existingMessage.embeddedLinksJson)
        : [];
      const replies = await chatReplyRepo.getRepliesForMessage(messageId);
      const reactions = await chatReactionRepo.getReactionsForMessageAndReplies(
        messageId,
        replies.map((r) => r.id)
      );
      const message = await toMessageResponse(
        { ...existingMessage, embeddedLinks },
        db,
        channel.sdId,
        replies,
        reactions
      );

      return { success: true, message };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

/**
 * Update a channel's editable metadata (name and/or description).
 */
export function handleUpdateChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId,
    updates: { name?: string; description?: string | null }
  ): Promise<{ success: boolean; channel?: unknown; error?: string }> => {
    const { broadcastToAll } = ctx;
    const chatChannelRepo = getChatChannelRepo(ctx);

    try {
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        return { success: false, error: 'Channel not found' };
      }

      // CRDT before SQL (ADR/integration/ipc-protocol.md): unload (and its
      // disk-flush await) must complete before the SQL cache write/broadcast.
      const metadata = await withChannelDoc(
        ctx,
        channelId,
        channel.sdId,
        (channelDoc) => {
          channelDoc.updateMetadata(updates);
          const m = channelDoc.getMetadata();
          if (!m) {
            throw new Error('Failed to read channel document');
          }
          return m;
        },
        { guardStaleness: true }
      );

      await persistChannelMetadata(chatChannelRepo, metadata);

      broadcastToAll('chatChannel:updated', { channelId, sdId: channel.sdId });

      return {
        success: true,
        channel: toChannelResponse(metadata),
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

/**
 * Soft-delete an active channel (renderer-triggered equivalent of the CLI's
 * DELETE /cli/channels/:channelId route). Shares its mutation/persist/
 * broadcast sequence with the CLI route via softDeleteChannel (gh#131 code
 * review Finding #10); only the response shape (and the re-fetch-from-cache
 * that feeds it) stays IPC-specific.
 */
function handleDeleteChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId
  ): Promise<{ success: boolean; channel?: unknown; error?: string }> => {
    const chatChannelRepo = getChatChannelRepo(ctx);

    try {
      await softDeleteChannel(ctx, channelId);

      const updatedChannel = await chatChannelRepo.getChannel(channelId);
      return {
        success: true,
        channel: updatedChannel ? channelCacheToResponse(updatedChannel) : undefined,
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

/**
 * Restore a soft-deleted channel (renderer-triggered equivalent of the CLI's
 * POST /cli/channels/:channelId/restore route). Shares its mutation/
 * persist/broadcast sequence with the CLI route via restoreChannel (gh#131
 * code review Finding #10).
 */
function handleRestoreChannel(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    channelId: EntityId
  ): Promise<{ success: boolean; channel?: unknown; error?: string }> => {
    const chatChannelRepo = getChatChannelRepo(ctx);

    try {
      await restoreChannel(ctx, channelId);

      const updatedChannel = await chatChannelRepo.getChannel(channelId);
      return {
        success: true,
        channel: updatedChannel ? channelCacheToResponse(updatedChannel) : undefined,
      };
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
  const chatReactionRepo = getChatMessageReactionRepo(ctx);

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
  // no need to load the doc just to purge it. Crucially, getChannelDoc() does
  // not itself acquire a ref-count — it only peeks at whatever another
  // consumer already loaded — so this function must NOT call
  // crdtManager.unloadChannel() here: it never balanced that with its own
  // loadChannel(), and doing so would silently steal a ref-count decrement
  // from whichever other consumer (e.g. an open window) actually loaded the
  // doc, potentially destroying their doc out from under them while they
  // still believe they hold a reference to it (gh#131 code review Finding -
  // Concurrency).
  const channelDoc = crdtManager.getChannelDoc(channelId);
  if (channelDoc) {
    channelDoc.purgeChannel();
  }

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
  await chatReactionRepo.deleteReactionsForChannel(channelId);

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
