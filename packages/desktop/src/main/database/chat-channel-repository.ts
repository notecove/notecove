/**
 * Chat Channel Repository
 * Handles chat channel cache operations (channel metadata only). Message,
 * reply, and reaction cache operations live in their own sibling
 * repositories (ChatMessageRepository, ChatMessageReplyRepository,
 * ChatMessageReactionRepository) - split out from a single combined
 * repository per the gh#131 code review's God Class finding.
 */

import type { DatabaseAdapter, ChatChannelCache, EntityId } from '@notecove/shared';

export class ChatChannelRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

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
