/**
 * Migration v57 -> v58 Tests
 *
 * Adds chat_channels, chat_messages, chat_message_replies, chat_message_reactions
 * and chat_channel_sync_state tables (gh#131 chat channels), exercised against a
 * real SQLite database to verify the FK cascade and CHECK constraints that a
 * mocked-adapter unit test cannot observe.
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';
import { ChatChannelRepository } from '../chat-channel-repository';
import { ChatMessageRepository } from '../chat-message-repository';
import { ChatMessageReplyRepository } from '../chat-message-reply-repository';
import { ChatChannelSyncStateRepository } from '../chat-channel-sync-state-repository';

describe('Migration v57 -> v58', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  let repo: ChatChannelRepository;
  let messageRepo: ChatMessageRepository;
  let replyRepo: ChatMessageReplyRepository;
  let syncStateRepo: ChatChannelSyncStateRepository;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    repo = new ChatChannelRepository(adapter);
    messageRepo = new ChatMessageRepository(adapter);
    replyRepo = new ChatMessageReplyRepository(adapter);
    syncStateRepo = new ChatChannelSyncStateRepository(adapter);
    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'SD', 1000, 0)`
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('is at schema version 58 or later', async () => {
    expect(await ctx.db.getCurrentVersion()).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(58);
  });

  it('round-trips a channel through the repository', async () => {
    await repo.upsertChannel({
      id: 'channel-1',
      sdId: 'sd-1',
      name: 'general',
      participantsJson: '["user-1"]',
      description: null,
      pinnedLinkId: null,
      deleted: false,
      purged: false,
      created: 1,
      modified: 1,
    });

    const channel = await repo.getChannel('channel-1');
    expect(channel?.name).toBe('general');
    expect(await repo.getChannelsForSD('sd-1')).toHaveLength(1);
  });

  it('cascade-deletes messages, replies and reactions when their channel is deleted', async () => {
    await repo.upsertChannel({
      id: 'channel-1',
      sdId: 'sd-1',
      name: 'general',
      participantsJson: '[]',
      description: null,
      pinnedLinkId: null,
      deleted: false,
      purged: false,
      created: 1,
      modified: 1,
    });
    await messageRepo.upsertMessage({
      id: 'message-1',
      channelId: 'channel-1',
      authorId: 'user-1',
      authorName: 'Alice',
      authorHandle: '@alice',
      content: 'hello',
      contentJson: null,
      created: 1,
      modified: 1,
      editedAt: null,
      deleted: false,
      deletedAt: null,
      embeddedLinksJson: null,
    });
    await replyRepo.upsertReply({
      id: 'reply-1',
      messageId: 'message-1',
      authorId: 'user-2',
      authorName: 'Bob',
      authorHandle: '@bob',
      content: 'hi',
      contentJson: null,
      created: 1,
      modified: 1,
    });

    await repo.deleteChannel('channel-1');

    expect(await messageRepo.getMessage('message-1')).toBeNull();
    expect(await replyRepo.getReply('reply-1')).toBeNull();
  });

  it('rejects a reaction with a target_type outside message/reply', async () => {
    await expect(
      adapter.exec(
        `INSERT INTO chat_message_reactions (id, target_type, target_id, emoji, author_id, author_name, created)
         VALUES ('reaction-x', 'channel', 'channel-1', '👍', 'user-1', 'Alice', 1)`
      )
    ).rejects.toThrow();
  });

  it('round-trips chat channel sync state', async () => {
    await syncStateRepo.upsertChatChannelSyncState({
      channelId: 'channel-1',
      sdId: 'sd-1',
      vectorClock: JSON.stringify({ 'desktop-1': { sequence: 1, offset: 0, file: 'log.jsonl' } }),
      documentState: new Uint8Array([1, 2, 3]),
      updatedAt: 1,
    });

    const state = await syncStateRepo.getChatChannelSyncState('channel-1', 'sd-1');
    expect(state?.vectorClock).toBe(
      JSON.stringify({ 'desktop-1': { sequence: 1, offset: 0, file: 'log.jsonl' } })
    );
    expect(Array.from(state?.documentState ?? [])).toEqual([1, 2, 3]);

    await syncStateRepo.deleteChatChannelSyncState('channel-1', 'sd-1');
    expect(await syncStateRepo.getChatChannelSyncState('channel-1', 'sd-1')).toBeNull();
  });

  it('lists all chat channel sync states for an SD (gh#131 code review Finding - activity-log-consumption ADR)', async () => {
    await syncStateRepo.upsertChatChannelSyncState({
      channelId: 'channel-1',
      sdId: 'sd-1',
      vectorClock: JSON.stringify({ 'desktop-1': 5 }),
      documentState: new Uint8Array([1]),
      updatedAt: 1,
    });
    await syncStateRepo.upsertChatChannelSyncState({
      channelId: 'channel-2',
      sdId: 'sd-1',
      vectorClock: JSON.stringify({ 'desktop-1': 9 }),
      documentState: new Uint8Array([2]),
      updatedAt: 2,
    });
    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-2', '/tmp/sd-2', 'SD2', 1000, 0)`
    );
    await syncStateRepo.upsertChatChannelSyncState({
      channelId: 'channel-other-sd',
      sdId: 'sd-2',
      vectorClock: JSON.stringify({ 'desktop-1': 1 }),
      documentState: new Uint8Array([3]),
      updatedAt: 3,
    });

    const states = await syncStateRepo.getChatChannelSyncStatesBySd('sd-1');
    expect(states).toHaveLength(2);
    expect(states.map((s) => s.channelId).sort()).toEqual(['channel-1', 'channel-2']);
  });
});
