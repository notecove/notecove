/**
 * Chat Channel Read State Repository
 *
 * Local-only, per-device cache of the last message each channel has been
 * read up to (gh#131 unread indicators). Deliberately not synced: the
 * underlying chat_channel_read_state table has no sd_id/vector_clock, since
 * unread tracking is scoped per-device, not profile-wide.
 */

import type { DatabaseAdapter } from '@notecove/shared';

export interface ChatChannelReadState {
  lastReadCreated: number;
  lastReadMessageId: string | null;
}

const UNREAD_DEFAULT: ChatChannelReadState = { lastReadCreated: 0, lastReadMessageId: null };

export class ChatChannelReadStateRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  /**
   * Returns the channel's read state, or the "fully unread" default
   * ({ lastReadCreated: 0, lastReadMessageId: null }) if it has never been
   * read on this device - callers never need to branch on a missing row.
   */
  async getReadState(channelId: string): Promise<ChatChannelReadState> {
    const row = await this.adapter.get<{
      last_read_created: number;
      last_read_message_id: string | null;
    }>(
      'SELECT last_read_created, last_read_message_id FROM chat_channel_read_state WHERE channel_id = ?',
      [channelId]
    );
    if (!row) {
      return UNREAD_DEFAULT;
    }
    return { lastReadCreated: row.last_read_created, lastReadMessageId: row.last_read_message_id };
  }

  async markRead(
    channelId: string,
    lastReadCreated: number,
    lastReadMessageId: string | null
  ): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO chat_channel_read_state (channel_id, last_read_created, last_read_message_id)
       VALUES (?, ?, ?)
       ON CONFLICT(channel_id) DO UPDATE SET
         last_read_created = excluded.last_read_created,
         last_read_message_id = excluded.last_read_message_id`,
      [channelId, lastReadCreated, lastReadMessageId]
    );
  }
}
