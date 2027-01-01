/**
 * Chat Message Reply Repository Tests
 */

import { ChatMessageReplyRepository } from '../chat-message-reply-repository';
import { createMockDatabaseAdapter } from '../../__tests__/test-utils';
import type { DatabaseAdapter, ChatMessageReplyCache } from '@notecove/shared';

describe('ChatMessageReplyRepository', () => {
  let adapter: jest.Mocked<DatabaseAdapter>;
  let repo: ChatMessageReplyRepository;

  beforeEach(() => {
    adapter = createMockDatabaseAdapter();
    repo = new ChatMessageReplyRepository(adapter);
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
