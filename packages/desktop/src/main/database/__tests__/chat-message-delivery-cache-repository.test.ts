/**
 * Chat Message Delivery Cache Repository Tests (gh#131 Phase 3)
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { ChatMessageDeliveryCacheRepository } from '../chat-message-delivery-cache-repository';
import type { DatabaseAdapter } from '@notecove/shared';

describe('ChatMessageDeliveryCacheRepository', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  let repo: ChatMessageDeliveryCacheRepository;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    repo = new ChatMessageDeliveryCacheRepository(adapter);

    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
    );
    await adapter.exec(
      `INSERT INTO chat_channels (id, sd_id, name, participants_json, pinned_link_id, deleted, purged, created, modified)
       VALUES ('channel-1', 'sd-1', 'general', '[]', NULL, 0, 0, 1000, 1000)`
    );
    await adapter.exec(
      `INSERT INTO chat_messages
         (id, channel_id, author_id, author_name, author_handle, content, content_json,
          created, modified, deleted)
       VALUES ('message-1', 'channel-1', 'user-1', 'Alice', '@alice', 'hello', NULL, 1000, 1000, 0)`
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('isDelivered returns false for a message with no cache entry', async () => {
    expect(await repo.isDelivered('message-1')).toBe(false);
  });

  it('markDelivered then isDelivered reports the message as delivered', async () => {
    await repo.markDelivered('message-1', 5000);
    expect(await repo.isDelivered('message-1')).toBe(true);
  });

  it('markDelivered is idempotent (calling it twice does not throw or change the outcome)', async () => {
    await repo.markDelivered('message-1', 5000);
    await repo.markDelivered('message-1', 9999);
    expect(await repo.isDelivered('message-1')).toBe(true);

    const row = await adapter.get<{ delivered_at: number }>(
      `SELECT delivered_at FROM chat_message_delivery_cache WHERE message_id = 'message-1'`
    );
    expect(row?.delivered_at).toBe(5000);
  });
});
