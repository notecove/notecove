/**
 * Chat Channel Repository
 * Handles chat channel, message, reply, and reaction cache operations.
 * Mirrors CommentRepository's structure, with an added channel level above
 * messages (channel -> message -> reply/reaction, vs. thread -> reply/reaction).
 */

import type {
  DatabaseAdapter,
  ChatChannelCache,
  ChatMessageCache,
  ChatMessageReplyCache,
  ChatMessageReactionCache,
  EntityId,
} from '@notecove/shared';

export class ChatChannelRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  // Channel Operations

  async upsertChannel(channel: ChatChannelCache): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO chat_channels (
        id, sd_id, name, participants_json, pinned_link_id, description,
        deleted, purged, created, modified
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        sd_id = excluded.sd_id,
        name = excluded.name,
        participants_json = excluded.participants_json,
        pinned_link_id = excluded.pinned_link_id,
        description = excluded.description,
        deleted = excluded.deleted,
        purged = excluded.purged,
        created = excluded.created,
        modified = excluded.modified`,
      [
        channel.id,
        channel.sdId,
        channel.name,
        channel.participantsJson,
        channel.pinnedLinkId,
        channel.description,
        channel.deleted ? 1 : 0,
        channel.purged ? 1 : 0,
        channel.created,
        channel.modified,
      ]
    );
  }

  async getChannel(channelId: EntityId): Promise<ChatChannelCache | null> {
    const row = await this.adapter.get<ChannelRow>('SELECT * FROM chat_channels WHERE id = ?', [
      channelId,
    ]);

    return row ? this.mapChannelRow(row) : null;
  }

  async getChannelsForSD(
    sdId: string,
    options?: { includeDeleted?: boolean }
  ): Promise<ChatChannelCache[]> {
    const includeDeleted = options?.includeDeleted ?? false;
    const sql = includeDeleted
      ? 'SELECT * FROM chat_channels WHERE sd_id = ? ORDER BY created ASC'
      : 'SELECT * FROM chat_channels WHERE sd_id = ? AND deleted = 0 ORDER BY created ASC';
    const rows = await this.adapter.all<ChannelRow>(sql, [sdId]);

    return rows.map((row) => this.mapChannelRow(row));
  }

  async deleteChannel(channelId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM chat_channels WHERE id = ?', [channelId]);
  }

  async getDeletedChannels(sdId?: EntityId): Promise<ChatChannelCache[]> {
    const conditions = ['deleted = 1'];
    const params: unknown[] = [];
    if (sdId) {
      conditions.push('sd_id = ?');
      params.push(sdId);
    }

    const rows = await this.adapter.all<ChannelRow>(
      `SELECT * FROM chat_channels WHERE ${conditions.join(' AND ')} ORDER BY modified DESC`,
      params
    );

    return rows.map((row) => this.mapChannelRow(row));
  }

  /**
   * Find channels from Recently Deleted that are older than the threshold.
   * Excludes already-purged channels (unlike notes, chat_channels tracks purged
   * explicitly, so a purged row should not be re-swept on every startup).
   */
  async autoCleanupDeletedChannels(thresholdDays = 30): Promise<EntityId[]> {
    const cutoffTimestamp = Date.now() - thresholdDays * 24 * 60 * 60 * 1000;

    const rows = await this.adapter.all<{ id: string }>(
      'SELECT id FROM chat_channels WHERE deleted = 1 AND purged = 0 AND modified < ?',
      [cutoffTimestamp]
    );

    return rows.map((row) => row.id);
  }

  /**
   * chat_message_reactions has no foreign key to chat_messages/chat_message_replies
   * (it's polymorphic via target_type/target_id), so it isn't cleaned up by the FK
   * cascade that removes messages/replies when a channel is deleted. Must be called
   * explicitly before deleteChannel(), while the channel's messages/replies still
   * exist for these subqueries to find.
   */
  async deleteReactionsForChannel(channelId: EntityId): Promise<void> {
    await this.adapter.exec(
      `DELETE FROM chat_message_reactions
       WHERE (target_type = 'message' AND target_id IN (
         SELECT id FROM chat_messages WHERE channel_id = ?
       ))
       OR (target_type = 'reply' AND target_id IN (
         SELECT id FROM chat_message_replies WHERE message_id IN (
           SELECT id FROM chat_messages WHERE channel_id = ?
         )
       ))`,
      [channelId, channelId]
    );
  }

  private mapChannelRow(row: ChannelRow): ChatChannelCache {
    return {
      id: row.id,
      sdId: row.sd_id,
      name: row.name,
      participantsJson: row.participants_json,
      pinnedLinkId: row.pinned_link_id,
      description: row.description,
      deleted: row.deleted === 1,
      purged: row.purged === 1,
      created: row.created,
      modified: row.modified,
    };
  }

  // Message Operations

  async upsertMessage(message: ChatMessageCache): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO chat_messages (
        id, channel_id, author_id, author_name, author_handle, content, content_json,
        created, modified, edited_at, deleted, deleted_at, embedded_links
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        channel_id = excluded.channel_id,
        author_id = excluded.author_id,
        author_name = excluded.author_name,
        author_handle = excluded.author_handle,
        content = excluded.content,
        content_json = excluded.content_json,
        created = excluded.created,
        modified = excluded.modified,
        edited_at = excluded.edited_at,
        deleted = excluded.deleted,
        deleted_at = excluded.deleted_at,
        embedded_links = excluded.embedded_links`,
      [
        message.id,
        message.channelId,
        message.authorId,
        message.authorName,
        message.authorHandle,
        message.content,
        message.contentJson,
        message.created,
        message.modified,
        message.editedAt,
        message.deleted ? 1 : 0,
        message.deletedAt,
        message.embeddedLinksJson,
      ]
    );
  }

  async getMessage(messageId: EntityId): Promise<ChatMessageCache | null> {
    const row = await this.adapter.get<MessageRow>('SELECT * FROM chat_messages WHERE id = ?', [
      messageId,
    ]);

    return row ? this.mapMessageRow(row) : null;
  }

  /**
   * Pushes the keyset cursor and LIMIT into SQL (gh#131 code review
   * Finding #8) rather than fetching every message in the channel and
   * sorting/filtering/paging in JS, which was O(total messages in channel)
   * per call and grew toward O(n²) cumulative cost as a channel's history
   * grew. Backed by idx_chat_messages_channel_created_id (migration v64).
   *
   * Omitting both options fetches the whole channel in (created, id) order,
   * which is intentional for callers needing the full history (e.g. the
   * transcript export) - only pagination callers should pass them.
   */
  async getMessagesForChannel(
    channelId: EntityId,
    options?: { after?: { created: number; id: string } | undefined; limit?: number | undefined }
  ): Promise<ChatMessageCache[]> {
    const params: unknown[] = [channelId];
    let sql = 'SELECT * FROM chat_messages WHERE channel_id = ?';

    if (options?.after) {
      sql += ' AND (created > ? OR (created = ? AND id > ?))';
      params.push(options.after.created, options.after.created, options.after.id);
    }

    sql += ' ORDER BY created ASC, id ASC';

    if (options?.limit != null) {
      sql += ' LIMIT ?';
      params.push(options.limit);
    }

    const rows = await this.adapter.all<MessageRow>(sql, params);

    return rows.map((row) => this.mapMessageRow(row));
  }

  /**
   * The single most recent message in a channel, for callers (e.g. marking a
   * channel read up to "now") that only need the latest message and
   * shouldn't pay to fetch the whole channel history just to reduce over it
   * (gh#131 code review Finding #8).
   */
  async getLatestMessageForChannel(channelId: EntityId): Promise<ChatMessageCache | null> {
    const row = await this.adapter.get<MessageRow>(
      'SELECT * FROM chat_messages WHERE channel_id = ? ORDER BY created DESC, id DESC LIMIT 1',
      [channelId]
    );

    return row ? this.mapMessageRow(row) : null;
  }

  /**
   * Latest message timestamp per channel, across all channels in the cache
   * (not scoped to one SD - callers filter down to the channel ids they
   * care about). Used to compute unread status without an N+1 query per
   * channel in a channel list (gh#131 unread indicators).
   */
  async getLatestMessageTimestamps(): Promise<Map<EntityId, number>> {
    const rows = await this.adapter.all<{ channel_id: EntityId; created: number }>(
      'SELECT channel_id, MAX(created) as created FROM chat_messages GROUP BY channel_id'
    );
    return new Map(rows.map((row) => [row.channel_id, row.created]));
  }

  /**
   * Root messages (across every channel in an SD) that have at least one
   * reply and that this profile is "in" - either the message's own author
   * or the author of at least one reply - for the Threads nav item (gh#131
   * Threads nav item). Mirrors Slack's "Threads" view: a thread you started
   * or replied to, not every thread that exists.
   */
  async getThreadRootMessagesForProfile(
    sdId: string,
    profileId: string
  ): Promise<ChatMessageCache[]> {
    const rows = await this.adapter.all<MessageRow>(
      `SELECT DISTINCT m.* FROM chat_messages m
       JOIN chat_channels c ON c.id = m.channel_id
       WHERE c.sd_id = ? AND c.deleted = 0 AND m.deleted = 0
         AND EXISTS (SELECT 1 FROM chat_message_replies r WHERE r.message_id = m.id)
         AND (
           m.author_id = ?
           OR EXISTS (
             SELECT 1 FROM chat_message_replies r2
             WHERE r2.message_id = m.id AND r2.author_id = ?
           )
         )`,
      [sdId, profileId, profileId]
    );

    return rows.map((row) => this.mapMessageRow(row));
  }

  async deleteMessage(messageId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM chat_messages WHERE id = ?', [messageId]);
  }

  async deleteMessagesForChannel(channelId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM chat_messages WHERE channel_id = ?', [channelId]);
  }

  private mapMessageRow(row: MessageRow): ChatMessageCache {
    return {
      id: row.id,
      channelId: row.channel_id,
      authorId: row.author_id,
      authorName: row.author_name,
      authorHandle: row.author_handle,
      content: row.content,
      contentJson: row.content_json ?? null,
      created: row.created,
      modified: row.modified,
      editedAt: row.edited_at,
      deleted: row.deleted === 1,
      deletedAt: row.deleted_at,
      embeddedLinksJson: row.embedded_links ?? null,
    };
  }

  // Reply Operations

  async upsertReply(reply: ChatMessageReplyCache): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO chat_message_replies (
        id, message_id, author_id, author_name, author_handle, content, content_json, created, modified
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        message_id = excluded.message_id,
        author_id = excluded.author_id,
        author_name = excluded.author_name,
        author_handle = excluded.author_handle,
        content = excluded.content,
        content_json = excluded.content_json,
        created = excluded.created,
        modified = excluded.modified`,
      [
        reply.id,
        reply.messageId,
        reply.authorId,
        reply.authorName,
        reply.authorHandle,
        reply.content,
        reply.contentJson,
        reply.created,
        reply.modified,
      ]
    );
  }

  async getReply(replyId: EntityId): Promise<ChatMessageReplyCache | null> {
    const row = await this.adapter.get<ReplyRow>(
      'SELECT * FROM chat_message_replies WHERE id = ?',
      [replyId]
    );

    return row ? this.mapReplyRow(row) : null;
  }

  async getRepliesForMessage(messageId: EntityId): Promise<ChatMessageReplyCache[]> {
    const rows = await this.adapter.all<ReplyRow>(
      'SELECT * FROM chat_message_replies WHERE message_id = ? ORDER BY created ASC',
      [messageId]
    );

    return rows.map((row) => this.mapReplyRow(row));
  }

  /**
   * Every reply across a channel's whole message history, in one query
   * (gh#131 code review Finding - Performance). Used to build the ActivitySync
   * upsert watermark without an N+1 getRepliesForMessage() call per message.
   */
  async getAllRepliesForChannel(channelId: EntityId): Promise<ChatMessageReplyCache[]> {
    const rows = await this.adapter.all<ReplyRow>(
      `SELECT r.* FROM chat_message_replies r
       JOIN chat_messages m ON r.message_id = m.id
       WHERE m.channel_id = ?`,
      [channelId]
    );

    return rows.map((row) => this.mapReplyRow(row));
  }

  async deleteReply(replyId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM chat_message_replies WHERE id = ?', [replyId]);
  }

  async deleteRepliesForMessage(messageId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM chat_message_replies WHERE message_id = ?', [messageId]);
  }

  private mapReplyRow(row: ReplyRow): ChatMessageReplyCache {
    return {
      id: row.id,
      messageId: row.message_id,
      authorId: row.author_id,
      authorName: row.author_name,
      authorHandle: row.author_handle,
      content: row.content,
      contentJson: row.content_json ?? null,
      created: row.created,
      modified: row.modified,
    };
  }

  // Reaction Operations

  async upsertReaction(reaction: ChatMessageReactionCache): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO chat_message_reactions (
        id, target_type, target_id, emoji, author_id, author_name, created
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        target_type = excluded.target_type,
        target_id = excluded.target_id,
        emoji = excluded.emoji,
        author_id = excluded.author_id,
        author_name = excluded.author_name,
        created = excluded.created`,
      [
        reaction.id,
        reaction.targetType,
        reaction.targetId,
        reaction.emoji,
        reaction.authorId,
        reaction.authorName,
        reaction.created,
      ]
    );
  }

  async getReaction(reactionId: EntityId): Promise<ChatMessageReactionCache | null> {
    const row = await this.adapter.get<ReactionRow>(
      'SELECT * FROM chat_message_reactions WHERE id = ?',
      [reactionId]
    );

    return row ? this.mapReactionRow(row) : null;
  }

  async getReactionsForTarget(
    targetType: 'message' | 'reply',
    targetId: EntityId
  ): Promise<ChatMessageReactionCache[]> {
    const rows = await this.adapter.all<ReactionRow>(
      'SELECT * FROM chat_message_reactions WHERE target_type = ? AND target_id = ? ORDER BY created ASC',
      [targetType, targetId]
    );

    return rows.map((row) => this.mapReactionRow(row));
  }

  /**
   * Every reaction across a channel's whole message+reply history, in one
   * query (gh#131 code review Finding - Performance). Mirrors
   * deleteReactionsForChannel's join, since reactions have no direct
   * channel_id column (polymorphic via target_type/target_id). Used to build
   * the ActivitySync upsert watermark without an N+1 getReactionsForTarget()
   * call per message/reply.
   */
  async getAllReactionsForChannel(channelId: EntityId): Promise<ChatMessageReactionCache[]> {
    const rows = await this.adapter.all<ReactionRow>(
      `SELECT * FROM chat_message_reactions
       WHERE (target_type = 'message' AND target_id IN (
         SELECT id FROM chat_messages WHERE channel_id = ?
       ))
       OR (target_type = 'reply' AND target_id IN (
         SELECT id FROM chat_message_replies WHERE message_id IN (
           SELECT id FROM chat_messages WHERE channel_id = ?
         )
       ))`,
      [channelId, channelId]
    );

    return rows.map((row) => this.mapReactionRow(row));
  }

  async deleteReaction(reactionId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM chat_message_reactions WHERE id = ?', [reactionId]);
  }

  async deleteReactionsForTarget(
    targetType: 'message' | 'reply',
    targetId: EntityId
  ): Promise<void> {
    await this.adapter.exec(
      'DELETE FROM chat_message_reactions WHERE target_type = ? AND target_id = ?',
      [targetType, targetId]
    );
  }

  private mapReactionRow(row: ReactionRow): ChatMessageReactionCache {
    return {
      id: row.id,
      targetType: row.target_type as 'message' | 'reply',
      targetId: row.target_id,
      emoji: row.emoji,
      authorId: row.author_id,
      authorName: row.author_name,
      created: row.created,
    };
  }
}

interface ChannelRow {
  id: string;
  sd_id: string;
  name: string;
  participants_json: string;
  pinned_link_id: string | null;
  description: string | null;
  deleted: number;
  purged: number;
  created: number;
  modified: number;
}

interface MessageRow {
  id: string;
  channel_id: string;
  author_id: string;
  author_name: string;
  author_handle: string;
  content: string;
  content_json: string | null;
  created: number;
  modified: number;
  edited_at: number | null;
  deleted: number;
  deleted_at: number | null;
  embedded_links: string | null;
}

interface ReplyRow {
  id: string;
  message_id: string;
  author_id: string;
  author_name: string;
  author_handle: string;
  content: string;
  content_json: string | null;
  created: number;
  modified: number;
}

interface ReactionRow {
  id: string;
  target_type: string;
  target_id: string;
  emoji: string;
  author_id: string;
  author_name: string;
  created: number;
}
