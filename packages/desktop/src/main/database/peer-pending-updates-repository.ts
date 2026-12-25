import type { DatabaseAdapter } from '@notecove/shared';

export type PeerPendingUpdateItemType = 'note' | 'task' | 'folder' | 'project' | 'chat_channel';

interface PendingGroup {
  itemId: string;
  itemType: PeerPendingUpdateItemType;
  senderInstanceId: string;
}

interface PeerPendingUpdateRow {
  id: string;
  itemId: string;
  itemType: PeerPendingUpdateItemType;
  senderInstanceId: string;
  senderSequence: number;
  updateData: Uint8Array;
  receivedAt: number;
}

export class PeerPendingUpdatesRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async insert(row: PeerPendingUpdateRow): Promise<void> {
    await this.adapter.exec(
      `INSERT OR IGNORE INTO peer_pending_updates
         (id, item_id, item_type, sender_instance_id, sender_sequence, update_data, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.itemId,
        row.itemType,
        row.senderInstanceId,
        row.senderSequence,
        row.updateData,
        row.receivedAt,
      ]
    );
  }

  async getByItem(
    itemId: string,
    itemType: PeerPendingUpdateItemType
  ): Promise<PeerPendingUpdateRow[]> {
    const rows = await this.adapter.all<{
      id: string;
      item_id: string;
      item_type: string;
      sender_instance_id: string;
      sender_sequence: number;
      update_data: Buffer;
      received_at: number;
    }>(
      `SELECT id, item_id, item_type, sender_instance_id, sender_sequence, update_data, received_at
       FROM peer_pending_updates
       WHERE item_id = ? AND item_type = ?`,
      [itemId, itemType]
    );

    return rows.map((r) => ({
      id: r.id,
      itemId: r.item_id,
      itemType: r.item_type as PeerPendingUpdateItemType,
      senderInstanceId: r.sender_instance_id,
      senderSequence: r.sender_sequence,
      updateData: new Uint8Array(r.update_data),
      receivedAt: r.received_at,
    }));
  }

  async getAllPendingGroups(): Promise<PendingGroup[]> {
    const rows = await this.adapter.all<{
      item_id: string;
      item_type: string;
      sender_instance_id: string;
    }>(`SELECT DISTINCT item_id, item_type, sender_instance_id FROM peer_pending_updates`, []);
    return rows.map((r) => ({
      itemId: r.item_id,
      itemType: r.item_type as PeerPendingUpdateItemType,
      senderInstanceId: r.sender_instance_id,
    }));
  }

  async deleteUpToSequence(
    itemId: string,
    itemType: PeerPendingUpdateItemType,
    senderInstanceId: string,
    senderSequence: number
  ): Promise<void> {
    await this.adapter.exec(
      `DELETE FROM peer_pending_updates
       WHERE item_id = ? AND item_type = ? AND sender_instance_id = ? AND sender_sequence <= ?`,
      [itemId, itemType, senderInstanceId, senderSequence]
    );
  }
}
