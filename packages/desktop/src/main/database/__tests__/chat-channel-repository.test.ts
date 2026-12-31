/**
 * Chat Channel Repository Tests
 */

import { ChatChannelRepository } from '../chat-channel-repository';
import { createMockDatabaseAdapter } from '../../__tests__/test-utils';
import type {
  DatabaseAdapter,
  ChatChannelCache,
  ChatMessageCache,
  ChatMessageReplyCache,
  ChatMessageReactionCache,
} from '@notecove/shared';

describe('ChatChannelRepository', () => {
  let adapter: jest.Mocked<DatabaseAdapter>;
  let repo: ChatChannelRepository;

  beforeEach(() => {
    adapter = createMockDatabaseAdapter();
    repo = new ChatChannelRepository(adapter);
  });

  const makeChannel = (overrides: Partial<ChatChannelCache> = {}): ChatChannelCache => ({
    id: 'channel-1',
    sdId: 'sd-1',
    name: 'general',
    participantsJson: '["user-1","user-2"]',
    pinnedLinkId: null,
    description: null,
    deleted: false,
    purged: false,
    created: 1000,
    modified: 1000,
    ...overrides,
  });

  const makeMessage = (overrides: Partial<ChatMessageCache> = {}): ChatMessageCache => ({
    id: 'message-1',
    channelId: 'channel-1',
    authorId: 'user-1',
    authorName: 'Alice',
    authorHandle: '@alice',
    content: 'hello',
    contentJson: null,
    created: 1000,
    modified: 1000,
    editedAt: null,
    deleted: false,
    deletedAt: null,
    embeddedLinksJson: null,
    ...overrides,
  });

  const makeReply = (overrides: Partial<ChatMessageReplyCache> = {}): ChatMessageReplyCache => ({
    id: 'reply-1',
    messageId: 'message-1',
    authorId: 'user-2',
    authorName: 'Bob',
    authorHandle: '@bob',
    content: 'hi back',
    contentJson: null,
    created: 1000,
    modified: 1000,
    ...overrides,
  });

  const makeReaction = (
    overrides: Partial<ChatMessageReactionCache> = {}
  ): ChatMessageReactionCache => ({
    id: 'reaction-1',
    targetType: 'message',
    targetId: 'message-1',
    emoji: '👍',
    authorId: 'user-2',
    authorName: 'Bob',
    created: 1000,
    ...overrides,
  });

  describe('Channel operations', () => {
    it('upsertChannel runs an upsert against chat_channels', async () => {
      await repo.upsertChannel(makeChannel());

      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO chat_channels'),
        ['channel-1', 'sd-1', 'general', '["user-1","user-2"]', null, null, 0, 0, 1000, 1000]
      );
      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('ON CONFLICT(id) DO UPDATE SET'),
        expect.anything()
      );
    });

    it('upsertChannel converts deleted/purged booleans to integers', async () => {
      await repo.upsertChannel(makeChannel({ deleted: true, purged: true }));

      expect(adapter.exec).toHaveBeenCalledWith(expect.any(String), [
        'channel-1',
        'sd-1',
        'general',
        '["user-1","user-2"]',
        null,
        null,
        1,
        1,
        1000,
        1000,
      ]);
    });

    it('getChannel maps a row back to ChatChannelCache', async () => {
      adapter.get.mockResolvedValueOnce({
        id: 'channel-1',
        sd_id: 'sd-1',
        name: 'general',
        participants_json: '["user-1"]',
        pinned_link_id: 'link-1',
        description: 'Where we talk',
        deleted: 0,
        purged: 0,
        created: 1000,
        modified: 2000,
      });

      const result = await repo.getChannel('channel-1');

      expect(adapter.get).toHaveBeenCalledWith(
        expect.stringContaining('SELECT * FROM chat_channels WHERE id = ?'),
        ['channel-1']
      );
      expect(result).toEqual(
        makeChannel({
          pinnedLinkId: 'link-1',
          description: 'Where we talk',
          modified: 2000,
          participantsJson: '["user-1"]',
        })
      );
    });

    it('upsertChannel persists the description column', async () => {
      await repo.upsertChannel(makeChannel({ description: 'Where we talk' }));

      expect(adapter.exec).toHaveBeenCalledWith(expect.any(String), [
        'channel-1',
        'sd-1',
        'general',
        '["user-1","user-2"]',
        null,
        'Where we talk',
        0,
        0,
        1000,
        1000,
      ]);
    });

    it('getChannel returns null when no row is found', async () => {
      const result = await repo.getChannel('missing');
      expect(result).toBeNull();
    });

    it('getChannelsForSD excludes deleted channels by default', async () => {
      await repo.getChannelsForSD('sd-1');

      expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('AND deleted = 0'), [
        'sd-1',
      ]);
    });

    it('getChannelsForSD includes deleted channels when requested', async () => {
      await repo.getChannelsForSD('sd-1', { includeDeleted: true });

      const [sql] = adapter.all.mock.calls[0] as [string, unknown[]];
      expect(sql).not.toContain('deleted = 0');
    });

    it('deleteChannel deletes by id', async () => {
      await repo.deleteChannel('channel-1');

      expect(adapter.exec).toHaveBeenCalledWith('DELETE FROM chat_channels WHERE id = ?', [
        'channel-1',
      ]);
    });

    it('getDeletedChannels filters to deleted channels ordered by modified desc', async () => {
      await repo.getDeletedChannels();

      expect(adapter.all).toHaveBeenCalledWith(
        expect.stringMatching(/WHERE deleted = 1.*ORDER BY modified DESC/s),
        []
      );
    });

    it('getDeletedChannels scopes to a single SD when provided', async () => {
      await repo.getDeletedChannels('sd-1');

      expect(adapter.all).toHaveBeenCalledWith(
        expect.stringMatching(/WHERE deleted = 1 AND sd_id = \?/),
        ['sd-1']
      );
    });

    it('getDeletedChannels maps rows back to ChatChannelCache', async () => {
      adapter.all.mockResolvedValueOnce([
        {
          id: 'channel-1',
          sd_id: 'sd-1',
          name: 'general',
          participants_json: '["user-1","user-2"]',
          pinned_link_id: null,
          description: null,
          deleted: 1,
          purged: 0,
          created: 1000,
          modified: 1000,
        },
      ]);

      const result = await repo.getDeletedChannels();
      expect(result).toEqual([makeChannel({ deleted: true })]);
    });

    it('autoCleanupDeletedChannels returns ids of deleted, non-purged channels past the threshold', async () => {
      adapter.all.mockResolvedValueOnce([{ id: 'channel-1' }, { id: 'channel-2' }]);

      const result = await repo.autoCleanupDeletedChannels(30);

      expect(adapter.all).toHaveBeenCalledWith(
        expect.stringContaining('WHERE deleted = 1 AND purged = 0 AND modified < ?'),
        [expect.any(Number)]
      );
      expect(result).toEqual(['channel-1', 'channel-2']);
    });

    it('autoCleanupDeletedChannels defaults the threshold to 30 days', async () => {
      const now = 1_000_000_000_000;
      jest.spyOn(Date, 'now').mockReturnValue(now);

      await repo.autoCleanupDeletedChannels();

      const [, params] = adapter.all.mock.calls[0] as [string, number[]];
      expect(params[0]).toBe(now - 30 * 24 * 60 * 60 * 1000);

      jest.restoreAllMocks();
    });

    it('deleteReactionsForChannel removes reactions on the channel messages and replies', async () => {
      await repo.deleteReactionsForChannel('channel-1');

      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringMatching(/DELETE FROM chat_message_reactions/),
        ['channel-1', 'channel-1']
      );
      const [sql] = adapter.exec.mock.calls.find(([s]) =>
        String(s).includes('DELETE FROM chat_message_reactions')
      ) as [string, unknown[]];
      expect(sql).toContain('chat_messages');
      expect(sql).toContain('chat_message_replies');
    });
  });

  describe('Message operations', () => {
    it('upsertMessage runs an upsert against chat_messages', async () => {
      await repo.upsertMessage(makeMessage());

      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO chat_messages'),
        [
          'message-1',
          'channel-1',
          'user-1',
          'Alice',
          '@alice',
          'hello',
          null,
          1000,
          1000,
          null,
          0,
          null,
          null,
        ]
      );
    });

    it('getMessage maps a row back to ChatMessageCache', async () => {
      adapter.get.mockResolvedValueOnce({
        id: 'message-1',
        channel_id: 'channel-1',
        author_id: 'user-1',
        author_name: 'Alice',
        author_handle: '@alice',
        content: 'hello',
        content_json: null,
        created: 1000,
        modified: 1000,
        edited_at: null,
        deleted: 0,
        deleted_at: null,
      });

      const result = await repo.getMessage('message-1');
      expect(result).toEqual(makeMessage());
    });

    it('getMessagesForChannel orders by created, id ascending with no bound by default', async () => {
      await repo.getMessagesForChannel('channel-1');

      expect(adapter.all).toHaveBeenCalledWith(
        expect.stringContaining('ORDER BY created ASC, id ASC'),
        ['channel-1']
      );
      const [sql] = adapter.all.mock.calls[0] as [string];
      expect(sql).not.toContain('LIMIT');
    });

    it('getMessagesForChannel pushes limit into SQL (gh#131 code review Finding #8)', async () => {
      await repo.getMessagesForChannel('channel-1', { limit: 20 });

      expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('LIMIT ?'), [
        'channel-1',
        20,
      ]);
    });

    it('getMessagesForChannel pushes an after-cursor keyset filter into SQL (gh#131 code review Finding #8)', async () => {
      await repo.getMessagesForChannel('channel-1', { after: { created: 5000, id: 'msg-5' } });

      expect(adapter.all).toHaveBeenCalledWith(
        expect.stringMatching(/created > \? OR \(created = \? AND id > \?\)/),
        ['channel-1', 5000, 5000, 'msg-5']
      );
    });

    it('getMessagesForChannel combines the after-cursor and limit into one query', async () => {
      await repo.getMessagesForChannel('channel-1', {
        after: { created: 5000, id: 'msg-5' },
        limit: 20,
      });

      expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('LIMIT ?'), [
        'channel-1',
        5000,
        5000,
        'msg-5',
        20,
      ]);
    });

    it('getLatestMessageForChannel queries only the single most recent row (gh#131 code review Finding #8)', async () => {
      await repo.getLatestMessageForChannel('channel-1');

      expect(adapter.get).toHaveBeenCalledWith(
        expect.stringContaining('ORDER BY created DESC, id DESC LIMIT 1'),
        ['channel-1']
      );
    });

    it('deleteMessage deletes by id', async () => {
      await repo.deleteMessage('message-1');
      expect(adapter.exec).toHaveBeenCalledWith('DELETE FROM chat_messages WHERE id = ?', [
        'message-1',
      ]);
    });

    it('deleteMessagesForChannel deletes by channel id', async () => {
      await repo.deleteMessagesForChannel('channel-1');
      expect(adapter.exec).toHaveBeenCalledWith('DELETE FROM chat_messages WHERE channel_id = ?', [
        'channel-1',
      ]);
    });

    it('getLatestMessageTimestamps maps each channel id to its max created timestamp', async () => {
      adapter.all.mockResolvedValueOnce([
        { channel_id: 'channel-1', created: 5000 },
        { channel_id: 'channel-2', created: 7000 },
      ]);

      const result = await repo.getLatestMessageTimestamps();

      expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('GROUP BY channel_id'));
      expect(result).toEqual(
        new Map([
          ['channel-1', 5000],
          ['channel-2', 7000],
        ])
      );
    });
  });

  describe('getThreadRootMessagesForProfile (gh#131 Threads nav item)', () => {
    it('queries for messages with replies scoped to the sd, filtered to this profile, mapped back to ChatMessageCache', async () => {
      adapter.all.mockResolvedValueOnce([
        {
          id: 'message-1',
          channel_id: 'channel-1',
          author_id: 'user-1',
          author_name: 'Alice',
          author_handle: '@alice',
          content: 'hello',
          content_json: null,
          created: 1000,
          modified: 1000,
          edited_at: null,
          deleted: 0,
          deleted_at: null,
        },
      ]);

      const result = await repo.getThreadRootMessagesForProfile('sd-1', 'user-1');

      expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('c.sd_id = ?'), [
        'sd-1',
        'user-1',
        'user-1',
      ]);
      expect(result).toEqual([makeMessage()]);
    });
  });

  describe('Reply operations', () => {
    it('upsertReply runs an upsert against chat_message_replies', async () => {
      await repo.upsertReply(makeReply());

      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO chat_message_replies'),
        ['reply-1', 'message-1', 'user-2', 'Bob', '@bob', 'hi back', null, 1000, 1000]
      );
    });

    it('getReply maps a row back to ChatMessageReplyCache', async () => {
      adapter.get.mockResolvedValueOnce({
        id: 'reply-1',
        message_id: 'message-1',
        author_id: 'user-2',
        author_name: 'Bob',
        author_handle: '@bob',
        content: 'hi back',
        content_json: null,
        created: 1000,
        modified: 1000,
      });

      const result = await repo.getReply('reply-1');
      expect(result).toEqual(makeReply());
    });

    it('getRepliesForMessage orders by created ascending', async () => {
      await repo.getRepliesForMessage('message-1');
      expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('ORDER BY created ASC'), [
        'message-1',
      ]);
    });

    it('deleteReply deletes by id', async () => {
      await repo.deleteReply('reply-1');
      expect(adapter.exec).toHaveBeenCalledWith('DELETE FROM chat_message_replies WHERE id = ?', [
        'reply-1',
      ]);
    });

    it('deleteRepliesForMessage deletes by message id', async () => {
      await repo.deleteRepliesForMessage('message-1');
      expect(adapter.exec).toHaveBeenCalledWith(
        'DELETE FROM chat_message_replies WHERE message_id = ?',
        ['message-1']
      );
    });

    it('getAllRepliesForChannel joins through chat_messages to fetch every reply in one query (gh#131 code review Finding - Performance)', async () => {
      adapter.all.mockResolvedValueOnce([
        {
          id: 'reply-1',
          message_id: 'message-1',
          author_id: 'user-2',
          author_name: 'Bob',
          author_handle: '@bob',
          content: 'hi back',
          content_json: null,
          created: 1000,
          modified: 1000,
        },
      ]);

      const result = await repo.getAllRepliesForChannel('channel-1');

      expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('JOIN chat_messages'), [
        'channel-1',
      ]);
      expect(result).toEqual([makeReply()]);
    });
  });

  describe('Reaction operations', () => {
    it('upsertReaction runs an upsert against chat_message_reactions', async () => {
      await repo.upsertReaction(makeReaction());

      expect(adapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO chat_message_reactions'),
        ['reaction-1', 'message', 'message-1', '👍', 'user-2', 'Bob', 1000]
      );
    });

    it('getReaction maps a row back to ChatMessageReactionCache', async () => {
      adapter.get.mockResolvedValueOnce({
        id: 'reaction-1',
        target_type: 'message',
        target_id: 'message-1',
        emoji: '👍',
        author_id: 'user-2',
        author_name: 'Bob',
        created: 1000,
      });

      const result = await repo.getReaction('reaction-1');
      expect(result).toEqual(makeReaction());
    });

    it('getReactionsForTarget filters by target type and id', async () => {
      await repo.getReactionsForTarget('reply', 'reply-1');
      expect(adapter.all).toHaveBeenCalledWith(
        expect.stringContaining('WHERE target_type = ? AND target_id = ?'),
        ['reply', 'reply-1']
      );
    });

    it('deleteReaction deletes by id', async () => {
      await repo.deleteReaction('reaction-1');
      expect(adapter.exec).toHaveBeenCalledWith('DELETE FROM chat_message_reactions WHERE id = ?', [
        'reaction-1',
      ]);
    });

    it("getAllReactionsForChannel fetches every reaction on the channel's messages and replies in one query (gh#131 code review Finding - Performance)", async () => {
      adapter.all.mockResolvedValueOnce([
        {
          id: 'reaction-1',
          target_type: 'message',
          target_id: 'message-1',
          emoji: '👍',
          author_id: 'user-2',
          author_name: 'Bob',
          created: 1000,
        },
      ]);

      const result = await repo.getAllReactionsForChannel('channel-1');

      expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining("target_type = 'message'"), [
        'channel-1',
        'channel-1',
      ]);
      expect(result).toEqual([makeReaction()]);
    });

    it('deleteReactionsForTarget deletes by target type and id', async () => {
      await repo.deleteReactionsForTarget('message', 'message-1');
      expect(adapter.exec).toHaveBeenCalledWith(
        'DELETE FROM chat_message_reactions WHERE target_type = ? AND target_id = ?',
        ['message', 'message-1']
      );
    });
  });
});
