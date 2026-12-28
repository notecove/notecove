/**
 * Chat Channel Read State Repository Tests (gh#131 unread indicators)
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { ChatChannelReadStateRepository } from '../chat-channel-read-state-repository';
import type { DatabaseAdapter } from '@notecove/shared';

describe('ChatChannelReadStateRepository', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  let repo: ChatChannelReadStateRepository;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    repo = new ChatChannelReadStateRepository(adapter);

    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
    );
    await adapter.exec(
      `INSERT INTO chat_channels (id, sd_id, name, participants_json, pinned_link_id, deleted, purged, created, modified)
       VALUES ('channel-1', 'sd-1', 'general', '[]', NULL, 0, 0, 1000, 1000)`
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('returns the fully-unread default when a channel has no read-state row', async () => {
    expect(await repo.getReadState('channel-1')).toEqual({
      lastReadCreated: 0,
      lastReadMessageId: null,
    });
  });

  it('markRead then getReadState reports the marked state', async () => {
    await repo.markRead('channel-1', 5000, 'message-1');
    expect(await repo.getReadState('channel-1')).toEqual({
      lastReadCreated: 5000,
      lastReadMessageId: 'message-1',
    });
  });

  it('markRead overwrites a previous read state (unlike delivery cache, this is not insert-once)', async () => {
    await repo.markRead('channel-1', 5000, 'message-1');
    await repo.markRead('channel-1', 9000, 'message-2');
    expect(await repo.getReadState('channel-1')).toEqual({
      lastReadCreated: 9000,
      lastReadMessageId: 'message-2',
    });
  });

  it('is deleted when its channel is deleted (ON DELETE CASCADE)', async () => {
    await repo.markRead('channel-1', 5000, 'message-1');
    await adapter.exec(`DELETE FROM chat_channels WHERE id = 'channel-1'`);
    const row = await adapter.get(
      `SELECT * FROM chat_channel_read_state WHERE channel_id = 'channel-1'`
    );
    expect(row).toBeNull();
  });
});
