/**
 * Chat Message Delivery Cache Repository
 *
 * Local-only cache of messages whose embedded links have all been confirmed
 * delivered (gh#131 Phase 3). Deliberately not synced: once a message id is
 * recorded here, its delivery status is never re-evaluated.
 */

import type { DatabaseAdapter } from '@notecove/shared';

export class ChatMessageDeliveryCacheRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async isDelivered(messageId: string): Promise<boolean> {
    const row = await this.adapter.get<{ message_id: string }>(
      'SELECT message_id FROM chat_message_delivery_cache WHERE message_id = ?',
      [messageId]
    );
    return row != null;
  }

  async markDelivered(messageId: string, deliveredAt: number): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO chat_message_delivery_cache (message_id, delivered_at)
       VALUES (?, ?)
       ON CONFLICT(message_id) DO NOTHING`,
      [messageId, deliveredAt]
    );
  }
}
