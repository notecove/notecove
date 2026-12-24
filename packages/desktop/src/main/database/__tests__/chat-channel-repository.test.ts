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
        ['channel-1', 'sd-1', 'general', '["user-1","user-2"]', null, 0, 0, 1000, 1000]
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
        makeChannel({ pinnedLinkId: 'link-1', modified: 2000, participantsJson: '["user-1"]' })
      );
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

    it('getMessagesForChannel orders by created ascending', async () => {
      await repo.getMessagesForChannel('channel-1');

      expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('ORDER BY created ASC'), [
        'channel-1',
      ]);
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

    it('deleteReactionsForTarget deletes by target type and id', async () => {
      await repo.deleteReactionsForTarget('message', 'message-1');
      expect(adapter.exec).toHaveBeenCalledWith(
        'DELETE FROM chat_message_reactions WHERE target_type = ? AND target_id = ?',
        ['message', 'message-1']
      );
    });
  });
});
