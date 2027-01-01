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
 * - DELETE /cli/channels/:channelId/messages/:messageId/reactions/:reactionId
 * - DELETE /cli/channels/:channelId/messages/:messageId
 * - POST /cli/channels/:channelId/history/tags
 * - DELETE /cli/channels/:channelId/history/tags/:tagId
 * - POST /cli/channels/:channelId/restore
 *
 * The last four were added to close a gap found in a gh#131 ADR-compliance
 * re-review (sync-test-guardrails/cli-endpoint-sync-coverage): the registry
 * claimed cross-machine coverage for them but none existed anywhere in the
 * repo.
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
    const replyId = (replyResult.body as { replyId: string }).replyId;
    expect(replyId).toBeTruthy();

    // CLI: add a reaction
    const reactionResult = await cliRequest(
      socketPath,
      'POST',
      `/cli/channels/${channelId}/messages/${messageId}/reactions`,
      { emoji: '👍' }
    );
    console.log('[Channel Test] POST reaction result:', JSON.stringify(reactionResult));
    expect(reactionResult.statusCode).toBe(200);
    const reactionId = (reactionResult.body as { reactionId: string }).reactionId;
    expect(reactionId).toBeTruthy();

    // CLI: add a reply-targeted reaction
    const replyReactionResult = await cliRequest(
      socketPath,
      'POST',
      `/cli/channels/${channelId}/messages/${messageId}/reactions`,
      { emoji: '🎉', targetType: 'reply', targetId: replyId }
    );
    console.log('[Channel Test] POST reply-reaction result:', JSON.stringify(replyReactionResult));
    expect(replyReactionResult.statusCode).toBe(200);
    const replyReactionId = (replyReactionResult.body as { reactionId: string }).reactionId;
    expect(replyReactionId).toBeTruthy();

    // Verify the message now carries the reply and both reactions
    const messagesAfter = await cliRequest(
      socketPath,
      'GET',
      `/cli/channels/${channelId}/messages`
    );
    const messagesAfterBody = messagesAfter.body as {
      messages: Array<{
        id: string;
        replies: unknown[];
        reactions: Array<{ id: string; targetType: string; targetId: string }>;
      }>;
    };
    const messageAfter = messagesAfterBody.messages.find((m) => m.id === messageId);
    expect(messageAfter?.replies.length).toBeGreaterThan(0);
    expect(messageAfter?.reactions.length).toBe(2);
    expect(messageAfter?.reactions.find((r) => r.id === replyReactionId)?.targetType).toBe('reply');

    // CLI: remove the message-level reaction
    const removeReactionResult = await cliRequest(
      socketPath,
      'DELETE',
      `/cli/channels/${channelId}/messages/${messageId}/reactions/${reactionId}`
    );
    console.log('[Channel Test] DELETE reaction result:', JSON.stringify(removeReactionResult));
    expect(removeReactionResult.statusCode).toBe(200);

    // Verify the reaction is gone but the reply-reaction remains
    const messagesAfterRemoval = await cliRequest(
      socketPath,
      'GET',
      `/cli/channels/${channelId}/messages`
    );
    const messagesAfterRemovalBody = messagesAfterRemoval.body as {
      messages: Array<{ id: string; reactions: Array<{ id: string }> }>;
    };
    const messageAfterRemoval = messagesAfterRemovalBody.messages.find((m) => m.id === messageId);
    expect(messageAfterRemoval?.reactions.find((r) => r.id === reactionId)).toBeFalsy();
    expect(messageAfterRemoval?.reactions.find((r) => r.id === replyReactionId)).toBeTruthy();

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

    // Cross-machine: the reply-reaction survives and the removed reaction
    // stays removed once replicated to instance 2.
    await expect(async () => {
      const result = await cliRequest(socketPath2, 'GET', `/cli/channels/${channelId}/messages`);
      expect(result.statusCode).toBe(200);
      const body = result.body as {
        messages: Array<{ id: string; reactions: Array<{ id: string }> }>;
      };
      const message = body.messages.find((m) => m.id === messageId);
      expect(message?.reactions.find((r) => r.id === replyReactionId)).toBeTruthy();
      expect(message?.reactions.find((r) => r.id === reactionId)).toBeFalsy();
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

  test('CLI delete-message, history tags, and restore replicate to second instance', async ({
    launchInstance,
  }) => {
    const { sdId, socketPath, socketPath2 } = await setupInstances(launchInstance, 'lifecycle2');

    const createResult = await cliRequest(socketPath, 'POST', '/cli/channels', {
      sdId,
      name: 'lifecycle-test',
    });
    expect(createResult.statusCode).toBe(200);
    const channelId = (createResult.body as { channelId: string }).channelId;

    // --- Soft-delete a message, verify it propagates as deleted:true ---
    const messageResult = await cliRequest(
      socketPath,
      'POST',
      `/cli/channels/${channelId}/messages`,
      { content: 'Message to delete' }
    );
    expect(messageResult.statusCode).toBe(200);
    const messageId = (messageResult.body as { messageId: string }).messageId;

    const deleteMessageResult = await cliRequest(
      socketPath,
      'DELETE',
      `/cli/channels/${channelId}/messages/${messageId}`
    );
    console.log('[Channel Test] DELETE message result:', JSON.stringify(deleteMessageResult));
    expect(deleteMessageResult.statusCode).toBe(200);
    expect((deleteMessageResult.body as { message: { deleted: boolean } }).message.deleted).toBe(
      true
    );

    await expect(async () => {
      const result = await cliRequest(socketPath2, 'GET', `/cli/channels/${channelId}/messages`);
      expect(result.statusCode).toBe(200);
      const body = result.body as { messages: Array<{ id: string; deleted: boolean }> };
      expect(body.messages.find((m) => m.id === messageId)?.deleted).toBe(true);
    }).toPass({ timeout: 30000 });
    console.log('[Channel Test] message soft-delete synced to instance 2');

    // --- Create a history tag, verify it propagates, then delete it ---
    const createTagResult = await cliRequest(
      socketPath,
      'POST',
      `/cli/channels/${channelId}/history/tags`,
      { name: 'v1' }
    );
    console.log('[Channel Test] POST history tag result:', JSON.stringify(createTagResult));
    expect(createTagResult.statusCode).toBe(201);
    const tagId = (createTagResult.body as { id: string }).id;
    expect(tagId).toBeTruthy();

    await expect(async () => {
      const result = await cliRequest(
        socketPath2,
        'GET',
        `/cli/channels/${channelId}/history/tags`
      );
      expect(result.statusCode).toBe(200);
      const tags = result.body as Array<{ id: string; name: string }>;
      expect(tags.find((t) => t.id === tagId)?.name).toBe('v1');
    }).toPass({ timeout: 30000 });
    console.log('[Channel Test] history tag creation synced to instance 2');

    const deleteTagResult = await cliRequest(
      socketPath,
      'DELETE',
      `/cli/channels/${channelId}/history/tags/${tagId}`
    );
    expect(deleteTagResult.statusCode).toBe(200);

    await expect(async () => {
      const result = await cliRequest(
        socketPath2,
        'GET',
        `/cli/channels/${channelId}/history/tags`
      );
      expect(result.statusCode).toBe(200);
      const tags = result.body as Array<{ id: string }>;
      expect(tags.find((t) => t.id === tagId)).toBeFalsy();
    }).toPass({ timeout: 30000 });
    console.log('[Channel Test] history tag deletion synced to instance 2');

    // --- Soft-delete then restore the channel, verify both propagate ---
    const deleteChannelResult = await cliRequest(
      socketPath,
      'DELETE',
      `/cli/channels/${channelId}`
    );
    expect(deleteChannelResult.statusCode).toBe(200);

    await expect(async () => {
      const result = await cliRequest(socketPath2, 'GET', `/cli/channels/${channelId}`);
      expect(result.statusCode).toBe(200);
      expect((result.body as { deleted: boolean }).deleted).toBe(true);
    }).toPass({ timeout: 30000 });
    console.log('[Channel Test] channel soft-delete synced to instance 2');

    const restoreResult = await cliRequest(
      socketPath,
      'POST',
      `/cli/channels/${channelId}/restore`
    );
    console.log('[Channel Test] POST restore result:', JSON.stringify(restoreResult));
    expect(restoreResult.statusCode).toBe(200);
    expect((restoreResult.body as { channel: { deleted: boolean } }).channel.deleted).toBe(false);

    await expect(async () => {
      const result = await cliRequest(socketPath2, 'GET', `/cli/channels/${channelId}`);
      expect(result.statusCode).toBe(200);
      expect((result.body as { deleted: boolean }).deleted).toBe(false);
    }).toPass({ timeout: 30000 });
    console.log('[Channel Test] channel restore synced to instance 2');
  });
});
