/**
 * Chat Thread Read State Repository Tests (gh#131 Threads nav item)
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { ChatThreadReadStateRepository } from '../chat-thread-read-state-repository';
import type { DatabaseAdapter } from '@notecove/shared';

describe('ChatThreadReadStateRepository', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  let repo: ChatThreadReadStateRepository;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    repo = new ChatThreadReadStateRepository(adapter);

    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'Test SD', 1000, 0)`
    );
    await adapter.exec(
      `INSERT INTO chat_channels (id, sd_id, name, participants_json, pinned_link_id, deleted, purged, created, modified)
       VALUES ('channel-1', 'sd-1', 'general', '[]', NULL, 0, 0, 1000, 1000)`
    );
    await adapter.exec(
      `INSERT INTO chat_messages (id, channel_id, author_id, author_name, author_handle, content, created, modified, deleted)
       VALUES ('message-1', 'channel-1', 'user-1', 'User One', '@user1', 'hello', 1000, 1000, 0)`
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('returns the fully-unread default when a thread has no read-state row', async () => {
    expect(await repo.getReadState('message-1')).toEqual({
      lastReadCreated: 0,
      lastReadReplyId: null,
    });
  });

  it('markRead then getReadState reports the marked state', async () => {
    await repo.markRead('message-1', 5000, 'reply-1');
    expect(await repo.getReadState('message-1')).toEqual({
      lastReadCreated: 5000,
      lastReadReplyId: 'reply-1',
    });
  });

  it('markRead overwrites a previous read state', async () => {
    await repo.markRead('message-1', 5000, 'reply-1');
    await repo.markRead('message-1', 9000, 'reply-2');
    expect(await repo.getReadState('message-1')).toEqual({
      lastReadCreated: 9000,
      lastReadReplyId: 'reply-2',
    });
  });

  it('is deleted when its root message is deleted (ON DELETE CASCADE)', async () => {
    await repo.markRead('message-1', 5000, 'reply-1');
    await adapter.exec(`DELETE FROM chat_messages WHERE id = 'message-1'`);
    const row = await adapter.get(
      `SELECT * FROM chat_thread_read_state WHERE message_id = 'message-1'`
    );
    expect(row).toBeNull();
  });
});
