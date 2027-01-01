/**
 * Chat Message Reply Repository
 * Handles chat message reply cache operations. Split out from the combined
 * ChatChannelRepository (gh#131 code review God Class finding); see
 * ChatChannelRepository, ChatMessageRepository, and
 * ChatMessageReactionRepository for the channel/message/reaction siblings.
 */

import type { DatabaseAdapter, ChatMessageReplyCache, EntityId } from '@notecove/shared';

export class ChatMessageReplyRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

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
