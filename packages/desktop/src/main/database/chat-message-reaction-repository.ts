/**
 * Chat Message Reaction Repository
 * Handles chat message reaction cache operations. Split out from the
 * combined ChatChannelRepository (gh#131 code review God Class finding); see
 * ChatChannelRepository, ChatMessageRepository, and
 * ChatMessageReplyRepository for the channel/message/reply siblings.
 */

import type {
  DatabaseAdapter,
  ChatMessageReactionCache,
  EntityId,
  ReactionTarget,
} from '@notecove/shared';

export class ChatMessageReactionRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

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

  async getReactionsForTarget(target: ReactionTarget): Promise<ChatMessageReactionCache[]> {
    const { targetType, targetId } = target;
    const rows = await this.adapter.all<ReactionRow>(
      'SELECT * FROM chat_message_reactions WHERE target_type = ? AND target_id = ? ORDER BY created ASC',
      [targetType, targetId]
    );

    return rows.map((row) => this.mapReactionRow(row));
  }

  /**
   * A message's own reactions plus every reaction on its replies, flattened
   * into one array (each entry still carries its own targetType/targetId),
   * in one query. Every message/transcript response builder fetches reply
   * objects via getRepliesForMessage() right next to this call, so the
   * reply ids are always on hand to pass in (gh#131 ADR review -
   * sync-test-guardrails: reply-targeted reactions could be created via
   * POST .../reactions with targetType: 'reply', but every read path only
   * ever queried target_type = 'message', so they never appeared in any
   * response - a write with no matching read).
   */
  async getReactionsForMessageAndReplies(
    messageId: EntityId,
    replyIds: EntityId[]
  ): Promise<ChatMessageReactionCache[]> {
    if (replyIds.length === 0) {
      return this.getReactionsForTarget({ targetType: 'message', targetId: messageId });
    }
    const placeholders = replyIds.map(() => '?').join(', ');
    const rows = await this.adapter.all<ReactionRow>(
      `SELECT * FROM chat_message_reactions
       WHERE (target_type = 'message' AND target_id = ?)
          OR (target_type = 'reply' AND target_id IN (${placeholders}))
       ORDER BY created ASC`,
      [messageId, ...replyIds]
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

  async deleteReactionsForTarget(target: ReactionTarget): Promise<void> {
    const { targetType, targetId } = target;
    await this.adapter.exec(
      'DELETE FROM chat_message_reactions WHERE target_type = ? AND target_id = ?',
      [targetType, targetId]
    );
  }

  /**
   * chat_message_reactions has no foreign key to chat_messages/chat_message_replies
   * (it's polymorphic via target_type/target_id), so it isn't cleaned up by the FK
   * cascade that removes messages/replies when a channel is deleted. Must be called
   * explicitly before the channel's messages/replies are deleted, while they still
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

interface ReactionRow {
  id: string;
  target_type: string;
  target_id: string;
  emoji: string;
  author_id: string;
  author_name: string;
  created: number;
}
