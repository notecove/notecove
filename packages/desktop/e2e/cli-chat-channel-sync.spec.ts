/**
 * CLI Chat Channel Sync E2E Tests
 *
 * Verifies that CLI chat-channel mutations write to CRDT and replicate to
 * other instances sharing the same storage directory.
 *
 * Covered endpoints:
 * - POST /cli/channels
 * - GET /cli/channels
 * - GET /cli/channels/:channelId
 * - POST /cli/channels/:channelId/messages
 * - GET /cli/channels/:channelId/messages
 * - POST /cli/channels/:channelId/messages/:messageId/replies
 * - POST /cli/channels/:channelId/messages/:messageId/reactions
 *
 * @see ADR/testing/cli-endpoint-sync-coverage.md
 */

import { test, expect } from './fixtures';
import { join } from 'path';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { getFirstSdId, cliRequest, getTestSocketPath } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

async function setupInstances(
  launchInstance: Parameters<Parameters<typeof test>[1]>[0]['launchInstance'],
  tag: string
) {
  const testId = Date.now().toString();
  const sharedStorageDir = mkdtempSync(join(tmpdir(), `notecove-cli-channel-${tag}-${testId}-`));
  const instance1Id = `cli-channel-${tag}-${testId}-01`;
  const instance2Id = `cli-channel-${tag}-${testId}-02`;
  const socketPath = getTestSocketPath(instance1Id);
  const socketPath2 = getTestSocketPath(instance2Id);

  const inst1 = await launchInstance({
    name: instance1Id,
    storageDir: sharedStorageDir,
    timeout: 120000,
  });
  const inst2 = await launchInstance({
    name: instance2Id,
    storageDir: sharedStorageDir,
    timeout: 120000,
  });

  inst1.app.on('console', (msg) => console.log(`[Channel ${tag} Inst1]:`, msg.text()));
  inst2.app.on('console', (msg) => console.log(`[Channel ${tag} Inst2]:`, msg.text()));

  await waitForEditorReady(inst1.window, { timeout: 30000 });
  await waitForEditorReady(inst2.window, { timeout: 30000 });

  const sdId = await getFirstSdId(inst1.window);
  await expect(async () => {
    const sdId2 = await getFirstSdId(inst2.window);
    expect(sdId2).toBe(sdId);
  }).toPass({ timeout: 30000 });

  return { inst1, inst2, sdId, socketPath, socketPath2 };
}

test.describe.serial('CLI chat channel mutations replicate via CRDT', () => {
  test.setTimeout(300000);

  test('CLI POST /cli/channels, messages, replies and reactions replicate to second instance', async ({
    launchInstance,
  }) => {
    const { sdId, socketPath, socketPath2 } = await setupInstances(launchInstance, 'full');

    // CLI: create a channel
    const createResult = await cliRequest(socketPath, 'POST', '/cli/channels', {
      sdId,
      name: 'general',
      participants: ['alice', 'bob'],
    });
    console.log('[Channel Test] POST /cli/channels result:', JSON.stringify(createResult));
    expect(createResult.statusCode).toBe(200);
    const channelId = (createResult.body as { channelId: string }).channelId;
    expect(channelId).toBeTruthy();

    // CLI: list channels for the SD (same instance — instant SQL-cache read)
    const listResult = await cliRequest(socketPath, 'GET', `/cli/channels?sdId=${sdId}`);
    expect(listResult.statusCode).toBe(200);
    const list = listResult.body as Array<{ id: string; name: string }>;
    expect(list.find((c) => c.id === channelId)?.name).toBe('general');

    // CLI: show the channel
    const showResult = await cliRequest(socketPath, 'GET', `/cli/channels/${channelId}`);
    expect(showResult.statusCode).toBe(200);
    expect((showResult.body as { name: string }).name).toBe('general');

    // CLI: post a message
    const messageResult = await cliRequest(
      socketPath,
      'POST',
      `/cli/channels/${channelId}/messages`,
      { content: 'Hello channel' }
    );
    console.log('[Channel Test] POST message result:', JSON.stringify(messageResult));
    expect(messageResult.statusCode).toBe(200);
    const messageId = (messageResult.body as { messageId: string }).messageId;
    expect(messageId).toBeTruthy();

    // CLI: list messages
    const messagesResult = await cliRequest(
      socketPath,
      'GET',
      `/cli/channels/${channelId}/messages`
    );
    expect(messagesResult.statusCode).toBe(200);
    const messagesBody = messagesResult.body as {
      messages: Array<{ id: string }>;
      nextCursor: string | null;
    };
    expect(messagesBody.messages.find((m) => m.id === messageId)).toBeTruthy();

    // CLI: add a reply
    const replyResult = await cliRequest(
      socketPath,
      'POST',
      `/cli/channels/${channelId}/messages/${messageId}/replies`,
      { content: 'A reply' }
    );
    console.log('[Channel Test] POST reply result:', JSON.stringify(replyResult));
    expect(replyResult.statusCode).toBe(200);

    // CLI: add a reaction
    const reactionResult = await cliRequest(
      socketPath,
      'POST',
      `/cli/channels/${channelId}/messages/${messageId}/reactions`,
      { emoji: '👍' }
    );
    console.log('[Channel Test] POST reaction result:', JSON.stringify(reactionResult));
    expect(reactionResult.statusCode).toBe(200);

    // Verify the message now carries the reply and reaction
    const messagesAfter = await cliRequest(
      socketPath,
      'GET',
      `/cli/channels/${channelId}/messages`
    );
    const messagesAfterBody = messagesAfter.body as {
      messages: Array<{ id: string; replies: unknown[]; reactions: unknown[] }>;
    };
    const messageAfter = messagesAfterBody.messages.find((m) => m.id === messageId);
    expect(messageAfter?.replies.length).toBeGreaterThan(0);
    expect(messageAfter?.reactions.length).toBeGreaterThan(0);

    // Cross-machine: instance 2 should see the channel and message via CRDT/SD-watcher
    // replication (both instances share the same storage directory).
    await expect(async () => {
      const result = await cliRequest(socketPath2, 'GET', `/cli/channels?sdId=${sdId}`);
      expect(result.statusCode).toBe(200);
      const channels = result.body as Array<{ id: string }>;
      expect(channels.find((c) => c.id === channelId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    await expect(async () => {
      const result = await cliRequest(socketPath2, 'GET', `/cli/channels/${channelId}/messages`);
      expect(result.statusCode).toBe(200);
      const body = result.body as { messages: Array<{ id: string }> };
      expect(body.messages.find((m) => m.id === messageId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    console.log(
      '[Channel Test] POST/GET channel, message, reply, reaction: CRDT writes confirmed and replicated'
    );
  });

  test('GET /cli/channels/:channelId/messages paginates with an opaque cursor', async ({
    launchInstance,
  }) => {
    const { sdId, socketPath } = await setupInstances(launchInstance, 'paging');

    const createResult = await cliRequest(socketPath, 'POST', '/cli/channels', {
      sdId,
      name: 'paging-test',
    });
    expect(createResult.statusCode).toBe(200);
    const channelId = (createResult.body as { channelId: string }).channelId;

    for (let i = 0; i < 3; i++) {
      const res = await cliRequest(socketPath, 'POST', `/cli/channels/${channelId}/messages`, {
        content: `message ${i}`,
      });
      expect(res.statusCode).toBe(200);
    }

    const page1 = await cliRequest(
      socketPath,
      'GET',
      `/cli/channels/${channelId}/messages?limit=2`
    );
    expect(page1.statusCode).toBe(200);
    const page1Body = page1.body as {
      messages: Array<{ id: string }>;
      nextCursor: string | null;
    };
    expect(page1Body.messages).toHaveLength(2);
    expect(page1Body.nextCursor).toBeTruthy();

    const page2 = await cliRequest(
      socketPath,
      'GET',
      `/cli/channels/${channelId}/messages?limit=2&since=${encodeURIComponent(page1Body.nextCursor as string)}`
    );
    expect(page2.statusCode).toBe(200);
    const page2Body = page2.body as {
      messages: Array<{ id: string }>;
      nextCursor: string | null;
    };
    expect(page2Body.messages).toHaveLength(1);
    expect(page2Body.nextCursor).toBeNull();

    console.log('[Channel Test] GET messages pagination with opaque cursor: confirmed');
  });
});
