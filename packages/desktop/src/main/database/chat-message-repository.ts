/**
 * Chat Message Repository
 * Handles chat message cache operations. Split out from the combined
 * ChatChannelRepository (gh#131 code review God Class finding); see
 * ChatChannelRepository, ChatMessageReplyRepository, and
 * ChatMessageReactionRepository for the channel/reply/reaction siblings.
 */

import type { DatabaseAdapter, ChatMessageCache, EntityId } from '@notecove/shared';

export class ChatMessageRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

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
