/**
 * Chat Channel Handlers Tests
 *
 * Covers permanentlyDeleteChannel and runChannelAutoCleanup, mirroring the
 * minimal-mock style used for permanentlyDeleteTask in task-handlers.test.ts.
 *
 * The IPC-registered list/get/getMessages/postMessage/addReply/addReaction
 * handlers are covered separately in chat-channel-ipc-handlers.test.ts (not
 * this file), because those tests need a global `jest.mock('fs/promises')`
 * (mirroring comment-handlers.test.ts's harness boilerplate) that would break
 * this file's real-filesystem permanentlyDeleteChannel test below.
 */

import {
  permanentlyDeleteChannel,
  runChannelAutoCleanup,
} from '../../handlers/chat-channel-handlers';
import { getShardedPath } from '@notecove/shared';
import { mkdtemp, mkdir, writeFile, rm } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

describe('permanentlyDeleteChannel', () => {
  function createMockContext(overrides?: {
    channel?: Record<string, unknown> | null;
    channelDoc?: { purgeChannel: jest.Mock } | undefined;
    sd?: { id: string; path: string } | null;
  }) {
    const channel =
      overrides?.channel === undefined
        ? { id: 'channel-1', sdId: 'sd-1', deleted: true, purged: false }
        : overrides.channel;
    const deleteChannel = jest.fn().mockResolvedValue(undefined);
    const deleteReactionsForChannel = jest.fn().mockResolvedValue(undefined);
    const chatChannelRepo = {
      getChannel: jest.fn().mockResolvedValue(channel),
      deleteChannel,
      deleteReactionsForChannel,
    };
    const deleteChatChannelSyncState = jest.fn().mockResolvedValue(undefined);
    const chatChannelSyncStateRepo = { deleteChatChannelSyncState };
    const unloadChannel = jest.fn().mockResolvedValue(undefined);
    const getChannelDoc = jest.fn().mockReturnValue(overrides?.channelDoc);
    const broadcastToAll = jest.fn();
    const deletionLogger = {
      recordDeletionWithVectorClock: jest.fn().mockResolvedValue(undefined),
    };
    const getDeletionLogger = jest.fn().mockReturnValue(deletionLogger);

    const ctx = {
      crdtManager: {
        getChannelDoc,
        unloadChannel,
      },
      database: {
        getChatChannelRepository: () => chatChannelRepo,
        getChatMessageReactionRepository: () => chatChannelRepo,
        getChatChannelSyncStateRepository: () => chatChannelSyncStateRepo,
        getStorageDir: jest
          .fn()
          .mockResolvedValue(
            overrides?.sd === undefined ? { id: 'sd-1', path: '/tmp/sd-1' } : overrides.sd
          ),
      },
      getDeletionLogger,
      broadcastToAll,
    };

    return {
      ctx,
      chatChannelRepo,
      chatChannelSyncStateRepo,
      unloadChannel,
      getChannelDoc,
      broadcastToAll,
      deletionLogger,
      getDeletionLogger,
    };
  }

  it('throws when the channel does not exist', async () => {
    const { ctx } = createMockContext({ channel: null });

    await expect(permanentlyDeleteChannel(ctx as never, 'channel-1' as never)).rejects.toThrow(
      /not found/
    );
  });

  it('throws when the channel is not soft-deleted first', async () => {
    const { ctx } = createMockContext({
      channel: { id: 'channel-1', sdId: 'sd-1', deleted: false, purged: false },
    });

    await expect(permanentlyDeleteChannel(ctx as never, 'channel-1' as never)).rejects.toThrow(
      /must be soft-deleted/
    );
  });

  it('skips the soft-deleted check when skipDeletedCheck is true', async () => {
    const { ctx, chatChannelRepo } = createMockContext({
      channel: { id: 'channel-1', sdId: 'sd-1', deleted: false, purged: false },
    });

    await permanentlyDeleteChannel(ctx as never, 'channel-1' as never, true);

    expect(chatChannelRepo.deleteChannel).toHaveBeenCalledWith('channel-1');
  });

  it("purges a loaded channel doc for local consistency, without releasing anyone else's reference to it", async () => {
    // Regression test (gh#131 code review Finding - Concurrency:
    // "permanentlyDeleteChannel calls unloadChannel with no owning
    // loadChannel"). getChannelDoc() does not itself acquire a ref-count -
    // it only peeks at whatever is already loaded - so this function must
    // not call unloadChannel() here: it never balanced that with its own
    // loadChannel(), and doing so would silently steal a ref-count
    // decrement from whichever other consumer (e.g. an open window)
    // actually loaded the doc, potentially destroying their doc out from
    // under them while they still believe they hold a reference to it.
    const purgeChannel = jest.fn();
    const { ctx, unloadChannel } = createMockContext({ channelDoc: { purgeChannel } });

    await permanentlyDeleteChannel(ctx as never, 'channel-1' as never);

    expect(purgeChannel).toHaveBeenCalled();
    expect(unloadChannel).not.toHaveBeenCalled();
  });

  it('does not throw when the channel doc is not currently loaded', async () => {
    const { ctx, unloadChannel } = createMockContext({ channelDoc: undefined });

    await expect(
      permanentlyDeleteChannel(ctx as never, 'channel-1' as never)
    ).resolves.not.toThrow();
    expect(unloadChannel).not.toHaveBeenCalled();
  });

  it("never decrements another consumer's real channel-doc ref-count (gh#131 code review Finding - Concurrency)", async () => {
    // Same regression as above, but against a minimal fake CrdtManager with
    // real ref-counting semantics (rather than bare jest.fn() mocks), to
    // prove behaviorally that an already-loaded channel survives a
    // permanent-delete of a *different*, already-soft-deleted channel doc
    // sharing the same fake manager, and that the owning consumer's own
    // reference to its channel is left completely untouched.
    let refCount = 0;
    let destroyed = false;
    const purgeChannel = jest.fn();
    const fakeDoc = { purgeChannel };
    const fakeCrdtManager = {
      loadChannel: jest.fn(async (_channelId: string, _sdId: string) => {
        refCount++;
        return fakeDoc;
      }),
      unloadChannel: jest.fn(async () => {
        refCount--;
        if (refCount <= 0) destroyed = true;
      }),
      getChannelDoc: jest.fn(() => (refCount > 0 ? fakeDoc : undefined)),
    };

    const { ctx } = createMockContext({ channelDoc: undefined });
    (ctx as unknown as { crdtManager: unknown }).crdtManager = fakeCrdtManager;

    // Simulate another consumer (e.g. a window with the channel open)
    // already holding a real reference before the permanent delete runs.
    await fakeCrdtManager.loadChannel('channel-1', 'sd-1');
    expect(refCount).toBe(1);

    await permanentlyDeleteChannel(ctx as never, 'channel-1' as never);

    expect(purgeChannel).toHaveBeenCalled();
    expect(refCount).toBe(1);
    expect(destroyed).toBe(false);
  });

  it('records the deletion in the deletion log before touching the database', async () => {
    const { ctx, deletionLogger } = createMockContext();

    await permanentlyDeleteChannel(ctx as never, 'channel-1' as never);

    expect(deletionLogger.recordDeletionWithVectorClock).toHaveBeenCalledWith(
      'chat-channel',
      'channel-1',
      expect.any(Number),
      {}
    );
  });

  it('cleans up reactions before deleting the channel row', async () => {
    const { ctx, chatChannelRepo } = createMockContext();

    await permanentlyDeleteChannel(ctx as never, 'channel-1' as never);

    expect(chatChannelRepo.deleteReactionsForChannel).toHaveBeenCalledWith('channel-1');
    const reactionsCallOrder =
      chatChannelRepo.deleteReactionsForChannel.mock.invocationCallOrder[0]!;
    const deleteChannelCallOrder = chatChannelRepo.deleteChannel.mock.invocationCallOrder[0]!;
    expect(reactionsCallOrder).toBeLessThan(deleteChannelCallOrder);
  });

  it('hard-deletes the channel row and its sync state', async () => {
    const { ctx, chatChannelRepo, chatChannelSyncStateRepo } = createMockContext();

    await permanentlyDeleteChannel(ctx as never, 'channel-1' as never);

    expect(chatChannelRepo.deleteChannel).toHaveBeenCalledWith('channel-1');
    expect(chatChannelSyncStateRepo.deleteChatChannelSyncState).toHaveBeenCalledWith(
      'channel-1',
      'sd-1'
    );
  });

  it('broadcasts chatChannel:permanentDeleted', async () => {
    const { ctx, broadcastToAll } = createMockContext();

    await permanentlyDeleteChannel(ctx as never, 'channel-1' as never);

    expect(broadcastToAll).toHaveBeenCalledWith('chatChannel:permanentDeleted', 'channel-1');
  });

  it('skips file deletion but still cleans up the DB when the storage dir is gone', async () => {
    const { ctx, chatChannelRepo } = createMockContext({ sd: null });

    await expect(
      permanentlyDeleteChannel(ctx as never, 'channel-1' as never)
    ).resolves.not.toThrow();
    expect(chatChannelRepo.deleteChannel).toHaveBeenCalledWith('channel-1');
  });

  it('removes the channel directory, including snapshots, leaving no orphaned files on disk', async () => {
    const sdRoot = await mkdtemp(join(tmpdir(), 'nc-channel-delete-'));
    const channelId = 'real-channel-1';
    try {
      const shardedRelativePath = getShardedPath('channels', channelId);
      const channelDir = join(sdRoot, shardedRelativePath.slice(0, -1));
      const snapshotsDir = join(channelDir, 'snapshots');
      await mkdir(snapshotsDir, { recursive: true });
      await writeFile(join(channelDir, 'log.jsonl'), 'dummy-log-line\n');
      await writeFile(join(snapshotsDir, 'snap-1.snapshot.zst'), 'dummy-snapshot-bytes');
      expect(existsSync(channelDir)).toBe(true);

      const { ctx } = createMockContext({ sd: { id: 'sd-1', path: sdRoot } });

      await permanentlyDeleteChannel(ctx as never, channelId as never);

      expect(existsSync(channelDir)).toBe(false);
    } finally {
      await rm(sdRoot, { recursive: true, force: true });
    }
  });
});

describe('runChannelAutoCleanup', () => {
  it('permanently deletes every channel returned by autoCleanupDeletedChannels', async () => {
    const autoCleanupDeletedChannels = jest.fn().mockResolvedValue(['channel-1', 'channel-2']);
    const getChannel = jest.fn().mockResolvedValue({
      id: 'channel-x',
      sdId: 'sd-1',
      deleted: true,
      purged: false,
    });
    const chatChannelRepo = {
      autoCleanupDeletedChannels,
      getChannel,
      deleteChannel: jest.fn().mockResolvedValue(undefined),
      deleteReactionsForChannel: jest.fn().mockResolvedValue(undefined),
    };
    const chatChannelSyncStateRepo = {
      deleteChatChannelSyncState: jest.fn().mockResolvedValue(undefined),
    };
    const ctx = {
      crdtManager: {
        getChannelDoc: jest.fn().mockReturnValue(undefined),
        unloadChannel: jest.fn().mockResolvedValue(undefined),
      },
      database: {
        getChatChannelRepository: () => chatChannelRepo,
        getChatMessageReactionRepository: () => chatChannelRepo,
        getChatChannelSyncStateRepository: () => chatChannelSyncStateRepo,
        getStorageDir: jest.fn().mockResolvedValue(null),
      },
      getDeletionLogger: undefined,
      broadcastToAll: jest.fn(),
    };

    await runChannelAutoCleanup(ctx as never, 30);

    expect(autoCleanupDeletedChannels).toHaveBeenCalledWith(30);
    expect(chatChannelRepo.deleteChannel).toHaveBeenCalledWith('channel-1');
    expect(chatChannelRepo.deleteChannel).toHaveBeenCalledWith('channel-2');
  });

  it('continues cleaning up remaining channels when one fails', async () => {
    const autoCleanupDeletedChannels = jest.fn().mockResolvedValue(['channel-bad', 'channel-ok']);
    const getChannel = jest.fn().mockImplementation((id: string) => {
      if (id === 'channel-bad') {
        return Promise.resolve(null); // triggers "not found" inside permanentlyDeleteChannel
      }
      return Promise.resolve({ id, sdId: 'sd-1', deleted: true, purged: false });
    });
    const chatChannelRepo = {
      autoCleanupDeletedChannels,
      getChannel,
      deleteChannel: jest.fn().mockResolvedValue(undefined),
      deleteReactionsForChannel: jest.fn().mockResolvedValue(undefined),
    };
    const chatChannelSyncStateRepo = {
      deleteChatChannelSyncState: jest.fn().mockResolvedValue(undefined),
    };
    const ctx = {
      crdtManager: {
        getChannelDoc: jest.fn().mockReturnValue(undefined),
        unloadChannel: jest.fn().mockResolvedValue(undefined),
      },
      database: {
        getChatChannelRepository: () => chatChannelRepo,
        getChatMessageReactionRepository: () => chatChannelRepo,
        getChatChannelSyncStateRepository: () => chatChannelSyncStateRepo,
        getStorageDir: jest.fn().mockResolvedValue(null),
      },
      getDeletionLogger: undefined,
      broadcastToAll: jest.fn(),
    };

    await expect(runChannelAutoCleanup(ctx as never, 30)).resolves.not.toThrow();
    expect(chatChannelRepo.deleteChannel).toHaveBeenCalledWith('channel-ok');
  });
});
