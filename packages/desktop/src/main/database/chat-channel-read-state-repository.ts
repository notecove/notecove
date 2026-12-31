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

  /**
   * Every channel's read state, across all channels in the cache (not
   * scoped to one SD - callers filter down to the channel ids they care
   * about), in a single query. Used to compute unread status without an
   * N+1 per-channel query in a channel list (gh#131 code review Finding:
   * getUnreadChannelIds queried getReadState once per channel in a loop).
   * A channel with no read-state row is omitted, not defaulted in - callers
   * should treat a missing entry as UNREAD_DEFAULT themselves.
   */
  async getAllReadStates(): Promise<Map<string, ChatChannelReadState>> {
    const rows = await this.adapter.all<{
      channel_id: string;
      last_read_created: number;
      last_read_message_id: string | null;
    }>('SELECT channel_id, last_read_created, last_read_message_id FROM chat_channel_read_state');
    return new Map(
      rows.map((row) => [
        row.channel_id,
        { lastReadCreated: row.last_read_created, lastReadMessageId: row.last_read_message_id },
      ])
    );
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
