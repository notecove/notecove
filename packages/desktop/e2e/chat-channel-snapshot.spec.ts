/**
 * Chat Channel Snapshot E2E Test
 *
 * Verifies the channel-doc periodic-snapshot mechanism (SnapshotManager's
 * adaptive edit-count threshold, wired into crdt-manager.ts's loadChannel /
 * unloadChannel) actually produces a real `.snapshot.zst` file on disk when
 * driven through the real app - not just the mocked/fake-FS unit tests in
 * snapshot-manager-channel.test.ts and channel-storage-manager.test.ts.
 *
 * This is a crdt-inspection-style test: it drives real IPC calls against a
 * real Electron app, then reads the real sharded storage directory from the
 * test runner's Node.js process to confirm the snapshot file exists and that
 * a second, fresh instance can load the channel's full message history from
 * disk (snapshot + any trailing log entries) after the first instance exits.
 *
 * Every chat-channel IPC handler does its own self-contained
 * loadChannel() -> mutate -> unloadChannel() cycle (no persistent "open
 * channel" session like notes have via note:open/note:unload). Before the
 * crdt-manager.ts fix accompanying this test, the adaptive-threshold edit
 * tracking reset to zero on every single such cycle, so a channel could
 * never accumulate enough edits to cross the snapshot threshold no matter
 * how many messages were posted - this test would have failed against that
 * code (confirmed manually: 25 messages posted one at a time produced zero
 * snapshot files and the channel's snapshots/ directory didn't even exist).
 */

import { test, expect } from './fixtures';
import { existsSync, readdirSync, mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  getTestSocketPath,
  createChatChannel,
  postChatMessage,
  getChatChannelMessages,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

/** Mirrors getShardedPath('channels', channelId) from @notecove/shared/utils/sharding. */
function getChannelSnapshotsDir(sdPath: string, channelId: string): string {
  const first = channelId.charAt(0).toLowerCase();
  const second = channelId.charAt(1).toLowerCase();
  return join(sdPath, 'channels', first, second, channelId, 'snapshots');
}

test.describe('Chat Channel Snapshots', () => {
  test('posting enough messages one at a time creates a real snapshot file, and a fresh instance can load from it', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-chat-snapshot-'));
    try {
      const instanceName = 'chat-snapshot-01';
      const { window } = await launchInstance({
        name: instanceName,
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(window, { timeout: 30000 });

      const sdId = await getFirstSdId(window);
      const sdPath = await window.evaluate(async () => {
        const sds = await window.electronAPI.sd.list();
        return sds[0].path;
      });
      const socket = getTestSocketPath(instanceName);
      const { channelId } = await createChatChannel(socket, sdId, 'snapshot-test');

      // Posted one message at a time through the normal IPC path (each call
      // is its own load -> mutate -> unload cycle) - enough to cross the
      // adaptive threshold (10 edits at a high edit rate) at least once.
      const messageCount = 12;
      for (let i = 0; i < messageCount; i++) {
        await postChatMessage(window, channelId, `snapshot msg ${i}`, 'Alice');
      }

      const snapshotsDir = getChannelSnapshotsDir(sdPath, channelId);
      await expect(async () => {
        expect(existsSync(snapshotsDir)).toBe(true);
        const files = readdirSync(snapshotsDir);
        expect(files.some((f) => f.endsWith('.snapshot.zst'))).toBe(true);
      }).toPass({ timeout: 15000 });

      // A fresh second instance, sharing the same storage dir, must be able
      // to load the channel's full history correctly - i.e. the snapshot +
      // any trailing log entries combine to the same message set,
      // round-tripping through real disk I/O (not a fake FS).
      const inst2 = await launchInstance({
        name: 'chat-snapshot-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      await expect(async () => {
        const messages = await getChatChannelMessages(inst2.window, channelId);
        expect(messages.length).toBe(messageCount);
      }).toPass({ timeout: 20000 });
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
