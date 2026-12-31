/**
 * Chat Channel Sync State Repository
 *
 * Manages chat channel CRDT sync state (cached doc state + vector clock) for fast loading.
 * Follows the same pattern as ReferenceSyncStateRepository.
 */

import type { ChatChannelSyncState, DatabaseAdapter } from '@notecove/shared';

export class ChatChannelSyncStateRepository {
  constructor(private adapter: DatabaseAdapter) {}

  async getChatChannelSyncState(
    channelId: string,
    sdId: string
  ): Promise<ChatChannelSyncState | null> {
    const row = await this.adapter.get<{
      channel_id: string;
      sd_id: string;
      vector_clock: string;
      document_state: Buffer;
      updated_at: number;
    }>('SELECT * FROM chat_channel_sync_state WHERE channel_id = ? AND sd_id = ?', [
      channelId,
      sdId,
    ]);

    if (!row) {
      return null;
    }

    return {
      channelId: row.channel_id,
      sdId: row.sd_id,
      vectorClock: row.vector_clock,
      documentState: new Uint8Array(row.document_state),
      updatedAt: row.updated_at,
    };
  }

  async getChatChannelSyncStatesBySd(sdId: string): Promise<ChatChannelSyncState[]> {
    const rows = await this.adapter.all<{
      channel_id: string;
      sd_id: string;
      vector_clock: string;
      document_state: Buffer;
      updated_at: number;
    }>('SELECT * FROM chat_channel_sync_state WHERE sd_id = ?', [sdId]);

    return rows.map((row) => ({
      channelId: row.channel_id,
      sdId: row.sd_id,
      vectorClock: row.vector_clock,
      documentState: new Uint8Array(row.document_state),
      updatedAt: row.updated_at,
    }));
  }

  async deleteChatChannelSyncState(channelId: string, sdId: string): Promise<void> {
    await this.adapter.exec(
      'DELETE FROM chat_channel_sync_state WHERE channel_id = ? AND sd_id = ?',
      [channelId, sdId]
    );
  }

  async upsertChatChannelSyncState(state: ChatChannelSyncState): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO chat_channel_sync_state (channel_id, sd_id, vector_clock, document_state, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(channel_id, sd_id) DO UPDATE SET
         vector_clock = excluded.vector_clock,
         document_state = excluded.document_state,
         updated_at = excluded.updated_at`,
      [
        state.channelId,
        state.sdId,
        state.vectorClock,
        Buffer.from(state.documentState),
        state.updatedAt,
      ]
    );
  }
}
