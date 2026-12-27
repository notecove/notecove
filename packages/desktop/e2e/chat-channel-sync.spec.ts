/**
 * Chat Channel Sync E2E Tests (gh#131 Phase 5, task v3nv7nz7tw3ctvv3ybbwyqczy6)
 *
 * Basic multi-instance sync test for channel creation and message/reply/
 * reaction propagation, mirroring the Reference entity's basic-sync tier
 * (reference-sync.spec.ts): two instances share one real storage directory
 * (no FileSyncSimulator), so propagation relies on the app's own fs watcher
 * and ActivitySync chain exactly as it would across two real machines
 * pointed at the same synced folder.
 *
 * Channel creation has no IPC handler (by design - see chat-channel-api.ts's
 * header), so it goes through the CLI's Unix socket on instance A. Posting
 * messages/replies/reactions and all reads go through
 * window.electronAPI.chatChannel.* IPC, same as a real renderer would use.
 */

import { test, expect } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  getTestSocketPath,
  createChatChannel,
  listChatChannels,
  getChatChannel,
  getChatChannelMessages,
  postChatMessage,
  addChatReply,
  addChatReaction,
  plainTextFromContentJson,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('chat channel cross-instance sync', () => {
  test.setTimeout(300000);

  test('create: channel on A → appears on B', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-chat-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'chat-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'chat-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const senderSocket = getTestSocketPath('chat-sync-01');

      const { channelId } = await createChatChannel(senderSocket, sdId, 'general', ['alice']);

      await expect(async () => {
        const channel = await getChatChannel(inst2.window, channelId);
        expect(channel).toBeTruthy();
        expect(channel!.name).toBe('general');
        expect(channel!.participants).toContain('alice');
      }).toPass({ timeout: 30000 });

      const list = await listChatChannels(inst2.window, sdId);
      expect(list.find((c) => c.id === channelId)).toBeTruthy();

      console.log('[Chat Sync] channel create synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('message: posted on A → appears on B', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-chat-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'chat-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'chat-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const senderSocket = getTestSocketPath('chat-sync-01');

      const { channelId } = await createChatChannel(senderSocket, sdId, 'messages-test');

      await expect(async () => {
        expect(await getChatChannel(inst2.window, channelId)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await postChatMessage(inst1.window, channelId, 'Hello from A', 'Alice');

      await expect(async () => {
        const messages = await getChatChannelMessages(inst2.window, channelId);
        expect(
          messages.find((m) => plainTextFromContentJson(m.contentJson) === 'Hello from A')
        ).toBeTruthy();
      }).toPass({ timeout: 30000 });

      console.log('[Chat Sync] message synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('reply: added on A → appears on B', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-chat-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'chat-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'chat-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const senderSocket = getTestSocketPath('chat-sync-01');

      const { channelId } = await createChatChannel(senderSocket, sdId, 'replies-test');
      const { messageId } = await postChatMessage(
        inst1.window,
        channelId,
        'Original message',
        'Alice'
      );

      await expect(async () => {
        const messages = await getChatChannelMessages(inst2.window, channelId);
        expect(messages.find((m) => m.id === messageId)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await addChatReply(inst1.window, channelId, messageId, 'A reply from A', 'Bob');

      await expect(async () => {
        const messages = await getChatChannelMessages(inst2.window, channelId);
        const message = messages.find((m) => m.id === messageId);
        expect(
          message?.replies.find((r) => plainTextFromContentJson(r.contentJson) === 'A reply from A')
        ).toBeTruthy();
      }).toPass({ timeout: 30000 });

      console.log('[Chat Sync] reply synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('reaction: added on A → appears on B', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-chat-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'chat-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'chat-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const senderSocket = getTestSocketPath('chat-sync-01');

      const { channelId } = await createChatChannel(senderSocket, sdId, 'reactions-test');
      const { messageId } = await postChatMessage(
        inst1.window,
        channelId,
        'React to this',
        'Alice'
      );

      await expect(async () => {
        const messages = await getChatChannelMessages(inst2.window, channelId);
        expect(messages.find((m) => m.id === messageId)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await addChatReaction(inst1.window, channelId, messageId, '👍', 'Bob');

      await expect(async () => {
        const messages = await getChatChannelMessages(inst2.window, channelId);
        const message = messages.find((m) => m.id === messageId);
        expect(message?.reactions.find((r) => r.emoji === '👍')).toBeTruthy();
      }).toPass({ timeout: 30000 });

      console.log('[Chat Sync] reaction synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
