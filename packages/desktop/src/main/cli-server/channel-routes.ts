import type { FastifyInstance } from 'fastify';
import * as Y from 'yjs';
import { TimelineBuilder, type ActivitySession, type DiffResult } from '@notecove/shared/history';
import { RevisionTagsDoc, type RevisionTag } from '@shared/crdt';
import {
  chatMessageMarkdown,
  chatMessagePlainText,
  scanEmbeddedLinks,
} from '@notecove/shared/chat';
import type { EmbeddedLink } from '@notecove/shared/chat';
import type {
  ChatChannelCache,
  ChannelMetadata,
  ChannelMessage,
  ChannelReply,
  ChannelReaction,
} from '@notecove/shared';
import { generateBase32Id } from '@notecove/shared';
import { resolveEmbeddedLinks } from './chat-link-delivery';
import { toChannelResponse, channelCacheToResponse } from './chat-channel-response';
import { toMessageResponse } from './chat-message-response';
import {
  parseChatMessageInput,
  encodeChannelMessageCursor,
  decodeChannelMessageCursor,
  DEFAULT_CHANNEL_MESSAGE_PAGE_LIMIT,
} from './chat-message-parsing';
import { toHistorySession, toHistoryTag } from './history-response';
import {
  computeChannelHistoryDiff,
  getChannelHistoryLogsDir,
  getPendingChannelHistoryUpdates,
} from '../chat-channel-history-transcript.js';
import { getSdFileSystem } from '../storage/sd-file-system.js';
import {
  permanentlyDeleteChannel,
  persistChannelMetadata,
  persistMessageToCache,
  softDeleteChannel,
  restoreChannel as restoreChatChannel,
} from '../ipc/handlers/chat-channel-handlers.js';
import type { SqliteDatabase } from '../database';
import type { HandlerContext } from '../ipc/handlers/types';
import {
  assertMutatingEndpointInRegistry,
  denyUnlessSdAuthorized,
  deriveHandle,
  buildHistoricalDoc,
  parseTimestampParam,
  resolveLiveDocForEdit,
} from './cli-server.js';

/**
 * Registers the `/cli/channels*` REST routes (gh#131 code review Finding -
 * Code Smells/Structural, High: createCLIServer's single body had grown past
 * 9500 lines across every CLI resource; channel routes were the largest
 * self-contained slice and are split out here, parallel to how the desktop
 * IPC side splits chat-channel handlers into their own file). Behavior is
 * unchanged from the routes this replaces in cli-server.ts.
 */
export function registerChannelRoutes(
  fastify: FastifyInstance,
  deps: { getHandlerContext: () => HandlerContext | null }
): void {
  const CHANNEL_EXPORT_FORMATS = ['markdown', 'json'] as const;
  type ChannelExportFormat = (typeof CHANNEL_EXPORT_FORMATS)[number];

  function transcriptText(entry: { content: string; contentJson?: string | null }): string {
    return chatMessageMarkdown(entry);
  }

  interface ChannelTranscriptReply {
    id: string;
    authorId: string;
    authorName: string;
    authorHandle: string;
    created: number;
    text: string;
  }

  interface ChannelTranscriptReaction {
    emoji: string;
    authorName: string;
  }

  interface ChannelTranscriptMessage {
    id: string;
    authorId: string;
    authorName: string;
    authorHandle: string;
    created: number;
    modified: number;
    deleted: boolean;
    deletedAt: number | null;
    text: string;
    replies: ChannelTranscriptReply[];
    reactions: ChannelTranscriptReaction[];
  }

  async function buildChannelTranscript(
    channel: ChatChannelCache
  ): Promise<{ channel: ChatChannelCache; messages: ChannelTranscriptMessage[] }> {
    const { database } = deps.getHandlerContext()!;
    const chatMessageRepo = (database as SqliteDatabase).getChatMessageRepository();
    const chatReplyRepo = (database as SqliteDatabase).getChatMessageReplyRepository();
    const chatReactionRepo = (database as SqliteDatabase).getChatMessageReactionRepository();

    const allMessages = await chatMessageRepo.getMessagesForChannel(channel.id);
    const sorted = [...allMessages].sort(
      (a, b) => a.created - b.created || a.id.localeCompare(b.id)
    );

    const messages = await Promise.all(
      sorted.map(async (m): Promise<ChannelTranscriptMessage> => {
        const replies = await chatReplyRepo.getRepliesForMessage(m.id);
        const reactions = await chatReactionRepo.getReactionsForMessageAndReplies(
          m.id,
          replies.map((r) => r.id)
        );
        return {
          id: m.id,
          authorId: m.authorId,
          authorName: m.authorName,
          authorHandle: m.authorHandle,
          created: m.created,
          modified: m.modified,
          deleted: m.deleted,
          deletedAt: m.deletedAt,
          text: m.deleted ? '[deleted]' : transcriptText(m),
          replies: replies.map((r) => ({
            id: r.id,
            authorId: r.authorId,
            authorName: r.authorName,
            authorHandle: r.authorHandle,
            created: r.created,
            text: transcriptText(r),
          })),
          reactions: reactions.map((r) => ({ emoji: r.emoji, authorName: r.authorName })),
        };
      })
    );

    return { channel, messages };
  }

  function channelTranscriptToMarkdown(transcript: {
    channel: ChatChannelCache;
    messages: ChannelTranscriptMessage[];
  }): string {
    const lines: string[] = [`# ${transcript.channel.name}`, ''];
    for (const m of transcript.messages) {
      lines.push(`**${m.authorName}** (${new Date(m.created).toISOString()}):`);
      lines.push(m.text);
      for (const r of m.replies) {
        lines.push(`  > **${r.authorName}** (${new Date(r.created).toISOString()}): ${r.text}`);
      }
      if (m.reactions.length > 0) {
        lines.push(`  (${m.reactions.map((r) => r.emoji).join(' ')})`);
      }
      lines.push('');
      lines.push('---');
      lines.push('');
    }
    return lines.join('\n');
  }

  function channelTranscriptToJson(transcript: {
    channel: ChatChannelCache;
    messages: ChannelTranscriptMessage[];
  }): string {
    return JSON.stringify({
      channel: {
        id: transcript.channel.id,
        name: transcript.channel.name,
        participants: JSON.parse(transcript.channel.participantsJson) as string[],
        created: transcript.channel.created,
        modified: transcript.channel.modified,
      },
      messages: transcript.messages,
    });
  }

  // Create a chat channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels');
  fastify.post<{
    Body: { sdId: string; name: string; participants?: string[] };
  }>('/cli/channels', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { sdId, name, participants } = request.body;

    if (!sdId || typeof sdId !== 'string' || sdId.trim().length === 0) {
      reply.code(400).send({ error: 'sdId is required' });
      return;
    }
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      reply.code(400).send({ error: 'name is required' });
      return;
    }

    if (denyUnlessSdAuthorized(request, reply, sdId)) return;

    try {
      const { database, crdtManager, broadcastToAll } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channelId = generateBase32Id();

      // CRDT before SQL (ADR/integration/ipc-protocol.md): unload (which
      // awaits the CRDT's disk-flush) must complete before the SQL write.
      let metadata: ChannelMetadata | null = null;
      await crdtManager.loadChannel(channelId, sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        channelDoc.initialize({
          id: channelId,
          sdId,
          name,
          participants: participants ?? [],
          deleted: false,
        });

        metadata = channelDoc.getMetadata();
      } finally {
        await crdtManager.unloadChannel(channelId);
      }

      if (!metadata) {
        reply.code(500).send({ error: 'Failed to initialize channel document' });
        return;
      }

      await persistChannelMetadata(chatChannelRepo, metadata);

      broadcastToAll('chatChannel:created', { channelId, sdId });

      return {
        success: true,
        channelId,
        channel: toChannelResponse(metadata),
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // List chat channels for a storage directory
  fastify.get<{
    Querystring: { sdId?: string };
  }>('/cli/channels', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { sdId } = request.query;
    if (!sdId || typeof sdId !== 'string' || sdId.trim().length === 0) {
      reply.code(400).send({ error: 'sdId query parameter is required' });
      return;
    }

    if (denyUnlessSdAuthorized(request, reply, sdId)) return;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channels = await chatChannelRepo.getChannelsForSD(sdId);
      return channels.map((channel) => channelCacheToResponse(channel));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Show a single chat channel
  fastify.get<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      return channelCacheToResponse(channel);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Post a message to a chat channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels/:channelId/messages');
  fastify.post<{
    Params: { channelId: string };
    Body: { content: string; format?: string; authorName?: string };
  }>('/cli/channels/:channelId/messages', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;
    const { content, format, authorName: bodyAuthorName } = request.body;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      reply.code(400).send({ error: 'Message content is required' });
      return;
    }
    const parsedContent = parseChatMessageInput(content, format);
    if (!parsedContent.ok) {
      reply.code(400).send({ error: parsedContent.error });
      return;
    }

    try {
      const { database, crdtManager, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();
      const chatMessageRepo = db.getChatMessageRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const username = bodyAuthorName ?? (await db.getState('username')) ?? 'CLI User';
      const handle = bodyAuthorName
        ? deriveHandle(bodyAuthorName)
        : ((await db.getState('user_handle')) ?? 'cli');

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

      let messageId: string | undefined;
      let createdMessage: ChannelMessage | null = null;
      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        const now = Date.now();
        messageId = channelDoc.addMessage({
          channelId,
          authorId: profileId,
          authorName: username,
          authorHandle: handle,
          content: '',
          contentJson: parsedContent.contentJson,
          created: now,
          modified: now,
          embeddedLinks,
        });

        createdMessage = channelDoc.getMessage(messageId);
      } finally {
        await crdtManager.unloadChannel(channelId);
      }

      if (!messageId) {
        reply.code(500).send({ error: 'Failed to add message' });
        return;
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

      return {
        success: true,
        messageId,
        message: createdMessage
          ? await toMessageResponse(createdMessage, db, channel.sdId, [], [])
          : null,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // List messages in a chat channel (keyset-paginated)
  fastify.get<{
    Params: { channelId: string };
    Querystring: { since?: string; limit?: string };
  }>('/cli/channels/:channelId/messages', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;
    const { since, limit: limitParam } = request.query;

    let sinceCursor: { created: number; id: string } | null = null;
    if (since !== undefined) {
      sinceCursor = decodeChannelMessageCursor(since);
      if (!sinceCursor) {
        reply.code(400).send({ error: 'Invalid since cursor' });
        return;
      }
    }

    let limit = DEFAULT_CHANNEL_MESSAGE_PAGE_LIMIT;
    if (limitParam !== undefined) {
      limit = Number(limitParam);
      if (!Number.isFinite(limit) || limit <= 0) {
        reply.code(400).send({ error: 'limit must be a positive number' });
        return;
      }
    }

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();
      const chatMessageRepo = db.getChatMessageRepository();
      const chatReplyRepo = db.getChatMessageReplyRepository();
      const chatReactionRepo = db.getChatMessageReactionRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      // Fetch one extra row to learn hasMore without a second COUNT query,
      // with the cursor filter and LIMIT pushed into SQL (gh#131 code review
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
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Export a chat channel to a transcript file (read-only — not a mutating
  // endpoint, not in cli-endpoint-registry; same plumbing pattern as note
  // export's requestBinary call, but with a markdown/json transcript
  // converter written from scratch against the channel's message-list shape
  // rather than note export's docx pipeline)
  fastify.get<{
    Params: { channelId: string; format: string };
  }>('/cli/channels/:channelId/export/:format', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId, format } = request.params;
    if (!CHANNEL_EXPORT_FORMATS.includes(format as ChannelExportFormat)) {
      reply.code(400).send({
        error: `Unsupported format "${format}". Supported: ${CHANNEL_EXPORT_FORMATS.join(', ')}`,
      });
      return;
    }

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const transcript = await buildChannelTranscript(channel);
      const body =
        format === 'json'
          ? channelTranscriptToJson(transcript)
          : channelTranscriptToMarkdown(transcript);
      const buffer = Buffer.from(body, 'utf8');

      reply.header('Content-Type', format === 'json' ? 'application/json' : 'text/markdown');
      reply.header('Content-Length', buffer.length);
      reply.send(buffer);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // ---------------------------------------------------------------------------
  // Channel history routes (list/diff/tag only — no restore/duplicate: see
  // channel/history.ts for why those are dropped for chat channels).
  //
  // These don't use resolveHistoryItem/denyUnlessNotesAccess like note/task
  // history: channels aren't in the notes/tasks tables, so they're authorized
  // the same way the channel export route above is — fetch the channel first,
  // then denyUnlessSdAuthorized against its sdId.
  //
  // They do get the same pending-updates merge step note/task history gets
  // (getPendingChannelHistoryUpdates, the channel-itemType analogue of
  // getPendingHistoryUpdates): no live code path inserts 'chat_channel' rows
  // into peer_pending_updates yet (MPC/nearby sync only produces 'note'/
  // 'task' rows today), so this is forward-compatible parity rather than a
  // fix for a currently-reachable data-loss bug.
  // ---------------------------------------------------------------------------

  // List history sessions for a channel
  fastify.get<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId/history/sessions', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { channelId } = request.params;
    try {
      const chatChannelRepo = (
        handlerContext.database as SqliteDatabase
      ).getChatChannelRepository();
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }
      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const sdPath = handlerContext.storageManager.getSDPath(channel.sdId);
      const logsDir = getChannelHistoryLogsDir(sdPath, channelId);
      const pendingUpdates = await getPendingChannelHistoryUpdates(
        handlerContext.database,
        channelId
      );
      const fsAdapter = getSdFileSystem();
      const timelineBuilder = new TimelineBuilder(fsAdapter);
      const sessions: ActivitySession[] = await timelineBuilder.buildTimeline(
        logsDir,
        pendingUpdates
      );
      return sessions.map(toHistorySession);
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Compute diff between two history points for a channel
  fastify.get<{
    Params: { channelId: string };
    Querystring: { from?: string; to?: string };
  }>('/cli/channels/:channelId/history/diff', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { channelId } = request.params;
    const { from: fromStr, to: toStr } = request.query;
    if (!fromStr || !toStr) {
      reply.code(400).send({ error: 'Missing required query params: from, to' });
      return;
    }
    const fromTs = parseTimestampParam(fromStr);
    const toTs = parseTimestampParam(toStr);
    if (fromTs === null || toTs === null) {
      reply.code(400).send({ error: 'Invalid timestamp in from or to' });
      return;
    }
    try {
      const chatChannelRepo = (
        handlerContext.database as SqliteDatabase
      ).getChatChannelRepository();
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }
      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const sdPath = handlerContext.storageManager.getSDPath(channel.sdId);
      const logsDir = getChannelHistoryLogsDir(sdPath, channelId);
      const pendingUpdates = await getPendingChannelHistoryUpdates(
        handlerContext.database,
        channelId
      );
      const docA = await buildHistoricalDoc(logsDir, fromTs, pendingUpdates);
      const docB = await buildHistoricalDoc(logsDir, toTs, pendingUpdates);
      const diff: DiffResult = computeChannelHistoryDiff(docA, docB, channelId);
      return diff;
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // List revision tags for a channel
  fastify.get<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId/history/tags', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { channelId } = request.params;
    try {
      const chatChannelRepo = (
        handlerContext.database as SqliteDatabase
      ).getChatChannelRepository();
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }
      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const { crdtManager } = handlerContext;
      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }
        const tagsDoc = new RevisionTagsDoc(channelDoc);
        const tags: RevisionTag[] = tagsDoc.getTags();
        return tags.map(toHistoryTag);
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Add a revision tag to a channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels/:channelId/history/tags');
  fastify.post<{
    Params: { channelId: string };
    Body: { name: string; at?: number };
  }>('/cli/channels/:channelId/history/tags', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { channelId } = request.params;
    const { name, at: atTs } = request.body;
    if (!name) {
      reply.code(400).send({ error: 'name is required' });
      return;
    }
    try {
      const chatChannelRepo = (
        handlerContext.database as SqliteDatabase
      ).getChatChannelRepository();
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }
      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const { crdtManager, storageManager } = handlerContext;
      await crdtManager.loadChannel(channelId, channel.sdId);
      let tagId: string;
      let tags: RevisionTag[];
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }

        let stateVector: Uint8Array;
        if (atTs !== undefined) {
          const sdPath = storageManager.getSDPath(channel.sdId);
          const logsDir = getChannelHistoryLogsDir(sdPath, channelId);
          const pendingUpdates = await getPendingChannelHistoryUpdates(
            handlerContext.database,
            channelId
          );
          const historicalDoc = await buildHistoricalDoc(logsDir, atTs, pendingUpdates);
          stateVector = Y.encodeStateVector(historicalDoc);
        } else {
          stateVector = Y.encodeStateVector(channelDoc.doc);
        }

        const tagsDoc = new RevisionTagsDoc(channelDoc);
        tagId = tagsDoc.createTag(name, stateVector, atTs);
        tags = tagsDoc.getTags();
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
      const created = tags.find((t) => t.id === tagId);
      reply.code(201).send(created ?? { id: tagId, name, createdAt: Date.now() });
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Remove a revision tag from a channel by ID
  assertMutatingEndpointInRegistry('DELETE', '/cli/channels/:channelId/history/tags/:tagId');
  fastify.delete<{
    Params: { channelId: string; tagId: string };
  }>('/cli/channels/:channelId/history/tags/:tagId', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }
    const { channelId, tagId } = request.params;
    try {
      const chatChannelRepo = (
        handlerContext.database as SqliteDatabase
      ).getChatChannelRepository();
      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }
      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const { crdtManager } = handlerContext;
      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load CRDT doc' });
          return;
        }
        const tagsDoc = new RevisionTagsDoc(channelDoc);
        try {
          tagsDoc.deleteTag(tagId);
        } catch {
          reply.code(404).send({ error: `Tag not found: ${tagId}` });
          return;
        }
      } finally {
        await crdtManager.unloadChannel(channelId);
      }
      return { success: true };
    } catch (error: unknown) {
      reply.code(500).send({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
  });

  // Reply to a message in a chat channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels/:channelId/messages/:messageId/replies');
  fastify.post<{
    Params: { channelId: string; messageId: string };
    Body: { content: string; format?: string; authorName?: string };
  }>('/cli/channels/:channelId/messages/:messageId/replies', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId, messageId } = request.params;
    const { content, format, authorName: bodyAuthorName } = request.body;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      reply.code(400).send({ error: 'Reply content is required' });
      return;
    }
    const parsedContent = parseChatMessageInput(content, format);
    if (!parsedContent.ok) {
      reply.code(400).send({ error: parsedContent.error });
      return;
    }

    try {
      const { database, crdtManager, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();
      const chatMessageRepo = db.getChatMessageRepository();
      const chatReplyRepo = db.getChatMessageReplyRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const existingMessage = await chatMessageRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        reply.code(404).send({ error: 'Message not found' });
        return;
      }

      const username = bodyAuthorName ?? (await db.getState('username')) ?? 'CLI User';
      const handle = bodyAuthorName
        ? deriveHandle(bodyAuthorName)
        : ((await db.getState('user_handle')) ?? 'cli');

      let replyId: string | undefined;
      let createdReply: ChannelReply | undefined;
      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        const now = Date.now();
        replyId = channelDoc.addReply(messageId, {
          messageId,
          authorId: profileId,
          authorName: username,
          authorHandle: handle,
          content: '',
          contentJson: parsedContent.contentJson,
          created: now,
          modified: now,
        });

        createdReply = channelDoc.getReplies(messageId).find((r) => r.id === replyId);
      } finally {
        await crdtManager.unloadChannel(channelId);
      }

      if (!replyId) {
        reply.code(500).send({ error: 'Failed to add reply' });
        return;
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

      return {
        success: true,
        replyId,
        reply: createdReply ?? null,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // React to a message in a chat channel
  assertMutatingEndpointInRegistry(
    'POST',
    '/cli/channels/:channelId/messages/:messageId/reactions'
  );
  fastify.post<{
    Params: { channelId: string; messageId: string };
    Body: {
      emoji: string;
      authorName?: string;
      targetType?: 'message' | 'reply';
      targetId?: string;
    };
  }>('/cli/channels/:channelId/messages/:messageId/reactions', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId, messageId } = request.params;
    const {
      emoji,
      authorName: bodyAuthorName,
      targetType: bodyTargetType,
      targetId: bodyTargetId,
    } = request.body;

    if (!emoji || typeof emoji !== 'string' || emoji.trim().length === 0) {
      reply.code(400).send({ error: 'emoji is required' });
      return;
    }

    try {
      const { database, crdtManager, profileId } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();
      const chatMessageRepo = db.getChatMessageRepository();
      const chatReplyRepo = db.getChatMessageReplyRepository();
      const chatReactionRepo = db.getChatMessageReactionRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const existingMessage = await chatMessageRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        reply.code(404).send({ error: 'Message not found' });
        return;
      }

      const targetType = bodyTargetType ?? 'message';
      const targetId = bodyTargetId ?? messageId;

      if (targetType === 'reply') {
        const replies = await chatReplyRepo.getRepliesForMessage(messageId);
        if (!replies.some((r) => r.id === targetId)) {
          reply.code(404).send({ error: 'Reply not found' });
          return;
        }
      }

      const username = bodyAuthorName ?? (await db.getState('username')) ?? 'CLI User';

      let reactionId: string | undefined;
      let createdReaction: ChannelReaction | undefined;
      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        reactionId = channelDoc.addReaction(messageId, {
          targetType,
          targetId,
          emoji,
          authorId: profileId,
          authorName: username,
          created: Date.now(),
        });

        createdReaction = channelDoc.getReactions(messageId).find((r) => r.id === reactionId);
      } finally {
        await crdtManager.unloadChannel(channelId);
      }

      if (!reactionId) {
        reply.code(500).send({ error: 'Failed to add reaction' });
        return;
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

      return {
        success: true,
        reactionId,
        reaction: createdReaction ?? null,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Remove a reaction from a message in a chat channel
  assertMutatingEndpointInRegistry(
    'DELETE',
    '/cli/channels/:channelId/messages/:messageId/reactions/:reactionId'
  );
  fastify.delete<{
    Params: { channelId: string; messageId: string; reactionId: string };
  }>(
    '/cli/channels/:channelId/messages/:messageId/reactions/:reactionId',
    async (request, reply) => {
      const handlerContext = deps.getHandlerContext();
      if (!handlerContext) {
        reply.code(503).send({ error: 'Server not ready' });
        return;
      }

      const { channelId, messageId, reactionId } = request.params;

      try {
        const { database, crdtManager } = handlerContext;
        const db = database as SqliteDatabase;
        const chatChannelRepo = db.getChatChannelRepository();
        const chatMessageRepo = db.getChatMessageRepository();
        const chatReactionRepo = db.getChatMessageReactionRepository();

        const channel = await chatChannelRepo.getChannel(channelId);
        if (!channel) {
          reply.code(404).send({ error: 'Channel not found' });
          return;
        }

        if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

        const existingMessage = await chatMessageRepo.getMessage(messageId);
        if (!existingMessage || existingMessage.channelId !== channelId) {
          reply.code(404).send({ error: 'Message not found' });
          return;
        }

        // CRDT before SQL (ADR/integration/ipc-protocol.md): unload (and its
        // disk-flush await) must complete before the SQL cache write.
        await crdtManager.loadChannel(channelId, channel.sdId);
        try {
          const channelDoc = crdtManager.getChannelDoc(channelId);
          if (!channelDoc) {
            reply.code(500).send({ error: 'Failed to load channel document' });
            return;
          }

          channelDoc.removeReaction(messageId, reactionId);
        } finally {
          await crdtManager.unloadChannel(channelId);
        }

        await chatReactionRepo.deleteReaction(reactionId);

        return { success: true };
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        reply.code(500).send({ error: message });
        return;
      }
    }
  );

  // Soft-delete a chat channel
  assertMutatingEndpointInRegistry('DELETE', '/cli/channels/:channelId');
  fastify.delete<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const metadata = await softDeleteChannel(handlerContext, channelId);

      return {
        success: true,
        channel: toChannelResponse(metadata),
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Restore a soft-deleted chat channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels/:channelId/restore');
  fastify.post<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId/restore', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      let metadata: ChannelMetadata;
      try {
        metadata = await restoreChatChannel(handlerContext, channelId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('purged')) {
          reply.code(422).send({ error: msg });
          return;
        }
        throw err;
      }

      return {
        success: true,
        channel: toChannelResponse(metadata),
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Permanently delete a chat channel
  assertMutatingEndpointInRegistry('POST', '/cli/channels/:channelId/purge');
  fastify.post<{
    Params: { channelId: string };
  }>('/cli/channels/:channelId/purge', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId } = request.params;

    try {
      const { database } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      try {
        await permanentlyDeleteChannel(handlerContext, channelId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('must be soft-deleted')) {
          reply.code(422).send({ error: msg });
          return;
        }
        throw err;
      }

      return { success: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Edit a message in a chat channel
  assertMutatingEndpointInRegistry('PATCH', '/cli/channels/:channelId/messages/:messageId');
  fastify.patch<{
    Params: { channelId: string; messageId: string };
    Body: { content: string; format?: string };
  }>('/cli/channels/:channelId/messages/:messageId', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId, messageId } = request.params;
    const { content, format } = request.body;

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      reply.code(400).send({ error: 'Message content is required' });
      return;
    }
    const parsedContent = parseChatMessageInput(content, format);
    if (!parsedContent.ok) {
      reply.code(400).send({ error: parsedContent.error });
      return;
    }

    try {
      const { database, crdtManager } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();
      const chatMessageRepo = db.getChatMessageRepository();
      const chatReplyRepo = db.getChatMessageReplyRepository();
      const chatReactionRepo = db.getChatMessageReactionRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const existingMessage = await chatMessageRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        reply.code(404).send({ error: 'Message not found' });
        return;
      }
      // Ownership check (gh#131 code review Finding #7): only the author may
      // edit their own message - see chat-channel-handlers.ts's identical
      // check in the IPC handler for this same mutation.
      if (existingMessage.authorId !== handlerContext.profileId) {
        reply.code(403).send({ error: 'Not authorized to edit this message' });
        return;
      }

      let updatedMessage: ChannelMessage | null = null;
      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        const resolved = await resolveLiveDocForEdit(
          channelId,
          channel.sdId,
          'channel',
          channelDoc.doc
        );
        if (!resolved.ok) {
          reply.code(resolved.status).send(resolved.body);
          return;
        }

        channelDoc.editMessage(messageId, {
          content: '',
          contentJson: parsedContent.contentJson,
        });

        updatedMessage = channelDoc.getMessage(messageId);
      } finally {
        await crdtManager.unloadChannel(channelId);
      }

      if (updatedMessage) {
        await persistMessageToCache(chatMessageRepo, updatedMessage);
      }

      const replies = await chatReplyRepo.getRepliesForMessage(messageId);
      const reactions = await chatReactionRepo.getReactionsForMessageAndReplies(
        messageId,
        replies.map((r) => r.id)
      );

      return {
        success: true,
        message: updatedMessage
          ? await toMessageResponse(updatedMessage, db, channel.sdId, replies, reactions)
          : null,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });

  // Soft-delete a message in a chat channel
  assertMutatingEndpointInRegistry('DELETE', '/cli/channels/:channelId/messages/:messageId');
  fastify.delete<{
    Params: { channelId: string; messageId: string };
  }>('/cli/channels/:channelId/messages/:messageId', async (request, reply) => {
    const handlerContext = deps.getHandlerContext();
    if (!handlerContext) {
      reply.code(503).send({ error: 'Server not ready' });
      return;
    }

    const { channelId, messageId } = request.params;

    try {
      const { database, crdtManager } = handlerContext;
      const db = database as SqliteDatabase;
      const chatChannelRepo = db.getChatChannelRepository();
      const chatMessageRepo = db.getChatMessageRepository();
      const chatReplyRepo = db.getChatMessageReplyRepository();
      const chatReactionRepo = db.getChatMessageReactionRepository();

      const channel = await chatChannelRepo.getChannel(channelId);
      if (!channel) {
        reply.code(404).send({ error: 'Channel not found' });
        return;
      }

      if (denyUnlessSdAuthorized(request, reply, channel.sdId)) return;

      const existingMessage = await chatMessageRepo.getMessage(messageId);
      if (!existingMessage || existingMessage.channelId !== channelId) {
        reply.code(404).send({ error: 'Message not found' });
        return;
      }
      // Ownership check (gh#131 code review Finding #7): only the author may
      // delete their own message - see the PATCH route's identical check above.
      if (existingMessage.authorId !== handlerContext.profileId) {
        reply.code(403).send({ error: 'Not authorized to delete this message' });
        return;
      }

      let updatedMessage: ChannelMessage | null = null;
      await crdtManager.loadChannel(channelId, channel.sdId);
      try {
        const channelDoc = crdtManager.getChannelDoc(channelId);
        if (!channelDoc) {
          reply.code(500).send({ error: 'Failed to load channel document' });
          return;
        }

        channelDoc.deleteMessage(messageId);

        updatedMessage = channelDoc.getMessage(messageId);
      } finally {
        await crdtManager.unloadChannel(channelId);
      }

      if (updatedMessage) {
        await persistMessageToCache(chatMessageRepo, updatedMessage);
      }

      const replies = await chatReplyRepo.getRepliesForMessage(messageId);
      const reactions = await chatReactionRepo.getReactionsForMessageAndReplies(
        messageId,
        replies.map((r) => r.id)
      );

      return {
        success: true,
        message: updatedMessage
          ? await toMessageResponse(updatedMessage, db, channel.sdId, replies, reactions)
          : null,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      reply.code(500).send({ error: message });
      return;
    }
  });
}
