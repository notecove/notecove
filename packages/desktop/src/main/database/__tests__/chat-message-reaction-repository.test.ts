/**
 * Chat Message Reaction Repository Tests
 */

import { ChatMessageReactionRepository } from '../chat-message-reaction-repository';
import { createMockDatabaseAdapter } from '../../__tests__/test-utils';
import type { DatabaseAdapter, ChatMessageReactionCache } from '@notecove/shared';

describe('ChatMessageReactionRepository', () => {
  let adapter: jest.Mocked<DatabaseAdapter>;
  let repo: ChatMessageReactionRepository;

  beforeEach(() => {
    adapter = createMockDatabaseAdapter();
    repo = new ChatMessageReactionRepository(adapter);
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
    await repo.getReactionsForTarget({ targetType: 'reply', targetId: 'reply-1' });
    expect(adapter.all).toHaveBeenCalledWith(
      expect.stringContaining('WHERE target_type = ? AND target_id = ?'),
      ['reply', 'reply-1']
    );
  });

  it('getReactionsForMessageAndReplies fetches the message reaction plus every reply reaction in one query', async () => {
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
      {
        id: 'reaction-2',
        target_type: 'reply',
        target_id: 'reply-1',
        emoji: '🎉',
        author_id: 'user-3',
        author_name: 'Carol',
        created: 2000,
      },
    ]);

    const result = await repo.getReactionsForMessageAndReplies('message-1', ['reply-1', 'reply-2']);

    expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining("target_type = 'message'"), [
      'message-1',
      'reply-1',
      'reply-2',
    ]);
    expect(result).toEqual([
      makeReaction(),
      makeReaction({
        id: 'reaction-2',
        targetType: 'reply',
        targetId: 'reply-1',
        emoji: '🎉',
        authorId: 'user-3',
        authorName: 'Carol',
        created: 2000,
      }),
    ]);
  });

  it('getReactionsForMessageAndReplies falls back to a message-only lookup when there are no replies', async () => {
    await repo.getReactionsForMessageAndReplies('message-1', []);

    expect(adapter.all).toHaveBeenCalledWith(
      expect.stringContaining('WHERE target_type = ? AND target_id = ?'),
      ['message', 'message-1']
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
    await repo.deleteReactionsForTarget({ targetType: 'message', targetId: 'message-1' });
    expect(adapter.exec).toHaveBeenCalledWith(
      'DELETE FROM chat_message_reactions WHERE target_type = ? AND target_id = ?',
      ['message', 'message-1']
    );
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
