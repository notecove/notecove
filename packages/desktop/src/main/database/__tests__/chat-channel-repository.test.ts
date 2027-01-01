/**
 * Chat Channel Repository Tests
 */

import { ChatChannelRepository } from '../chat-channel-repository';
import { createMockDatabaseAdapter } from '../../__tests__/test-utils';
import type { DatabaseAdapter, ChatChannelCache } from '@notecove/shared';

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

    expect(adapter.all).toHaveBeenCalledWith(expect.stringContaining('AND deleted = 0'), ['sd-1']);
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
});
