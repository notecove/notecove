/**
 * Chat Thread Read State Repository
 *
 * Local-only, per-device cache of the last reply each thread (a message
 * with replies) has been read up to (gh#131 Threads nav item unread dot).
 * Mirrors ChatChannelReadStateRepository exactly, but keyed by the root
 * message id instead of the channel id - deliberately not synced: the
 * underlying chat_thread_read_state table has no sd_id/vector_clock, since
 * unread tracking is scoped per-device, not profile-wide.
 */

import type { DatabaseAdapter } from '@notecove/shared';

export interface ChatThreadReadState {
  lastReadCreated: number;
  lastReadReplyId: string | null;
}

const UNREAD_DEFAULT: ChatThreadReadState = { lastReadCreated: 0, lastReadReplyId: null };

export class ChatThreadReadStateRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  /**
   * Returns the thread's read state, or the "fully unread" default
   * ({ lastReadCreated: 0, lastReadReplyId: null }) if it has never been
   * read on this device - callers never need to branch on a missing row.
   */
  async getReadState(messageId: string): Promise<ChatThreadReadState> {
    const row = await this.adapter.get<{
      last_read_created: number;
      last_read_reply_id: string | null;
    }>(
      'SELECT last_read_created, last_read_reply_id FROM chat_thread_read_state WHERE message_id = ?',
      [messageId]
    );
    if (!row) {
      return UNREAD_DEFAULT;
    }
    return { lastReadCreated: row.last_read_created, lastReadReplyId: row.last_read_reply_id };
  }

  async markRead(
    messageId: string,
    lastReadCreated: number,
    lastReadReplyId: string | null
  ): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO chat_thread_read_state (message_id, last_read_created, last_read_reply_id)
       VALUES (?, ?, ?)
       ON CONFLICT(message_id) DO UPDATE SET
         last_read_created = excluded.last_read_created,
         last_read_reply_id = excluded.last_read_reply_id`,
      [messageId, lastReadCreated, lastReadReplyId]
    );
  }
}
