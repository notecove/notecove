/**
 * Stale-doc guard for chatChannel:editMessage and chatChannel:update (gh#92;
 * gh#131 code review Finding - Concurrency, applied project-wide). Both
 * overwrite existing content (a message's content/contentJson, or the
 * channel's name/description) rather than adding/removing by ID, so a stale
 * live channel doc (missing updates already on disk) must be merged via
 * resolveLiveDocForEdit before the mutation proceeds - the same protection
 * cli-server.ts's channel routes already have. Message delete, reactions and
 * replies are additive/delete-by-ID and are deliberately NOT guarded (no
 * content can be silently lost that way), so this suite only covers the two
 * overwrite-style handlers.
 */

import * as Y from 'yjs';
import type { IpcMainInvokeEvent } from 'electron';
import { ChannelDoc } from '@shared/crdt';
import { handleEditMessage, handleUpdateChannel } from '../../handlers/chat-channel-handlers';
import type { HandlerContext } from '../../handlers/types';

const CHANNEL_ID = 'channel-1';
const AUTHOR_ID = 'profile-1';
const mockEvent = {} as IpcMainInvokeEvent;

function makeLiveAndDisk() {
  const disk = new ChannelDoc(CHANNEL_ID);
  const updates: Uint8Array[] = [];
  disk.doc.on('update', (u: Uint8Array) => updates.push(u));
  disk.initialize({
    id: CHANNEL_ID,
    sdId: 'sd-1',
    name: 'Original name',
    participants: [AUTHOR_ID],
    deleted: false,
  });
  const messageId = disk.addMessage({
    channelId: CHANNEL_ID,
    authorId: AUTHOR_ID,
    authorName: 'Author',
    authorHandle: '@author',
    content: 'original content',
    created: 1,
    modified: 1,
  });
  // The disk-only edit: live below will be missing this.
  disk.updateMetadata({ name: 'Disk-updated name' });

  const liveDoc = new Y.Doc({ guid: CHANNEL_ID });
  // live has init + addMessage but is missing the metadata update.
  updates.slice(0, -1).forEach((u) => Y.applyUpdate(liveDoc, u));
  const live = new ChannelDoc(CHANNEL_ID, liveDoc);
  return { disk, live, messageId };
}

function buildCtx(opts: {
  live: ChannelDoc;
  readDiskState: jest.Mock;
  reloadChannel: jest.Mock;
}): HandlerContext {
  const chatChannelRepo = {
    getChannel: jest.fn().mockResolvedValue({ id: CHANNEL_ID, sdId: 'sd-1' }),
    getMessage: jest.fn().mockResolvedValue({
      id: 'msg-1',
      channelId: CHANNEL_ID,
      authorId: AUTHOR_ID,
    }),
    getRepliesForMessage: jest.fn().mockResolvedValue([]),
    getReactionsForTarget: jest.fn().mockResolvedValue([]),
    getReactionsForMessageAndReplies: jest.fn().mockResolvedValue([]),
    upsertMessage: jest.fn().mockResolvedValue(undefined),
    upsertChannel: jest.fn().mockResolvedValue(undefined),
  };
  return {
    profileId: AUTHOR_ID,
    database: {
      getChatChannelRepository: jest.fn().mockReturnValue(chatChannelRepo),
      getChatMessageRepository: jest.fn().mockReturnValue(chatChannelRepo),
      getChatMessageReplyRepository: jest.fn().mockReturnValue(chatChannelRepo),
      getChatMessageReactionRepository: jest.fn().mockReturnValue(chatChannelRepo),
    },
    storageManager: {
      readDiskState: opts.readDiskState,
    },
    crdtManager: {
      loadChannel: jest.fn().mockResolvedValue(undefined),
      unloadChannel: jest.fn().mockResolvedValue(undefined),
      getChannelDoc: jest.fn(() => opts.live),
      reloadChannel: opts.reloadChannel,
    },
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
  } as unknown as HandlerContext;
}

describe('chatChannel stale live doc guard (gh#92)', () => {
  describe('chatChannel:editMessage', () => {
    it('merges disk state into the live channel doc before editing when stale', async () => {
      const { disk, live, messageId } = makeLiveAndDisk();
      const readDiskState = jest.fn().mockImplementation(async () => {
        const clone = new Y.Doc();
        Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
        return clone;
      });
      const reloadChannel = jest.fn(async () => {
        Y.applyUpdate(live.doc, Y.encodeStateAsUpdate(disk.doc));
      });
      const ctx = buildCtx({ live, readDiskState, reloadChannel });

      const result = await handleEditMessage(ctx)(mockEvent, CHANNEL_ID, messageId, {
        content: 'edited content',
      });

      expect(result.success).toBe(true);
      expect(reloadChannel).toHaveBeenCalledWith(CHANNEL_ID, 'sd-1');
      // Merge pulled in the disk-only channel-name update, so it survives
      // rather than being silently left behind by the stale live doc.
      expect(live.getMetadata()?.name).toBe('Disk-updated name');
      expect(live.getMessage(messageId)?.editedAt).toBeTruthy();
    });

    it('edits normally without reloading when the live doc is already fresh', async () => {
      const { disk, live, messageId } = makeLiveAndDisk();
      Y.applyUpdate(live.doc, Y.encodeStateAsUpdate(disk.doc));
      const readDiskState = jest.fn().mockImplementation(async () => {
        const clone = new Y.Doc();
        Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
        return clone;
      });
      const reloadChannel = jest.fn();
      const ctx = buildCtx({ live, readDiskState, reloadChannel });

      const result = await handleEditMessage(ctx)(mockEvent, CHANNEL_ID, messageId, {
        content: 'edited content',
      });

      expect(result.success).toBe(true);
      expect(reloadChannel).not.toHaveBeenCalled();
    });

    it('refuses the edit instead of mutating the doc when the merge fails', async () => {
      const { disk, live, messageId } = makeLiveAndDisk();
      const readDiskState = jest.fn().mockImplementation(async () => {
        const clone = new Y.Doc();
        Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
        return clone;
      });
      const reloadChannel = jest.fn().mockRejectedValue(new Error('disk read failed'));
      const ctx = buildCtx({ live, readDiskState, reloadChannel });
      const originalContent = live.getMessage(messageId)?.contentJson;

      const result = await handleEditMessage(ctx)(mockEvent, CHANNEL_ID, messageId, {
        content: 'edited content',
      });

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/Refusing to edit/);
      expect(live.getMessage(messageId)?.contentJson).toEqual(originalContent);
    });
  });

  describe('chatChannel:update', () => {
    it('merges disk state into the live channel doc before updating when stale', async () => {
      const { disk, live } = makeLiveAndDisk();
      const readDiskState = jest.fn().mockImplementation(async () => {
        const clone = new Y.Doc();
        Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
        return clone;
      });
      const reloadChannel = jest.fn(async () => {
        Y.applyUpdate(live.doc, Y.encodeStateAsUpdate(disk.doc));
      });
      const ctx = buildCtx({ live, readDiskState, reloadChannel });

      const result = await handleUpdateChannel(ctx)(mockEvent, CHANNEL_ID, {
        description: 'new description',
      });

      expect(result.success).toBe(true);
      expect(reloadChannel).toHaveBeenCalledWith(CHANNEL_ID, 'sd-1');
      expect(live.getMetadata()?.description).toBe('new description');
      // The disk-only name update also survived the merge.
      expect(live.getMetadata()?.name).toBe('Disk-updated name');
    });

    it('refuses the update instead of mutating the doc when the merge fails', async () => {
      const { disk, live } = makeLiveAndDisk();
      const readDiskState = jest.fn().mockImplementation(async () => {
        const clone = new Y.Doc();
        Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
        return clone;
      });
      const reloadChannel = jest.fn().mockRejectedValue(new Error('disk read failed'));
      const ctx = buildCtx({ live, readDiskState, reloadChannel });
      const originalDescription = live.getMetadata()?.description;

      const result = await handleUpdateChannel(ctx)(mockEvent, CHANNEL_ID, {
        description: 'new description',
      });

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/Refusing to edit/);
      expect(live.getMetadata()?.description).toBe(originalDescription);
    });
  });
});
