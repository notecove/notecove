/**
 * Chat Message Repository Tests
 */

import { ChatMessageRepository } from '../chat-message-repository';
import { createMockDatabaseAdapter } from '../../__tests__/test-utils';
import type { DatabaseAdapter, ChatMessageCache } from '@notecove/shared';

describe('ChatMessageRepository', () => {
  let adapter: jest.Mocked<DatabaseAdapter>;
  let repo: ChatMessageRepository;

  beforeEach(() => {
    adapter = createMockDatabaseAdapter();
    repo = new ChatMessageRepository(adapter);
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

    expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('LIMIT ?'), ['channel-1', 20]);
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
});
