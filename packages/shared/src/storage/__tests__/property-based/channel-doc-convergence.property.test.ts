/**
 * Property-based test (per ADR/testing/property-testing.md) proving that
 * two instances concurrently appending messages/replies/reactions to the
 * same ChannelDoc converge to identical observable state regardless of
 * the order their updates are merged in.
 */

import fc from 'fast-check';
import * as Y from 'yjs';
import { ChannelDoc } from '../../../crdt/channel-doc.js';
import type { EntityId } from '../../../types.js';
import { getNumRuns } from './test-helpers.js';

const numRuns = getNumRuns();

const CHANNEL_ID: EntityId = 'channel-under-test';
const SD_ID: EntityId = 'sd-under-test';

type ChannelOp =
  | { kind: 'addMessage'; content: string }
  | { kind: 'addReply'; targetIndex: number; content: string }
  | { kind: 'addReaction'; targetIndex: number; emoji: string };

const arbChannelOp: fc.Arbitrary<ChannelOp> = fc.oneof(
  fc.record({
    kind: fc.constant('addMessage' as const),
    content: fc.string({ minLength: 1, maxLength: 12 }),
  }),
  fc.record({
    kind: fc.constant('addReply' as const),
    targetIndex: fc.nat({ max: 20 }),
    content: fc.string({ minLength: 1, maxLength: 12 }),
  }),
  fc.record({
    kind: fc.constant('addReaction' as const),
    targetIndex: fc.nat({ max: 20 }),
    emoji: fc.constantFrom('👍', '❤️', '😂', '🎉', '😮'),
  })
);

const arbChannelOpSequence = fc.array(arbChannelOp, { minLength: 0, maxLength: 8 });

/**
 * Apply a sequence of ops to `doc` as `author`. Every piece of generated
 * content is tagged with `${author}-${counter}-` so it is globally unique
 * across both instances, which makes the final comparison order-independent
 * without needing to track the opaque generated message/reply/reaction ids.
 */
function applyChannelOps(
  doc: ChannelDoc,
  seedMessageId: string,
  ops: ChannelOp[],
  author: string
): void {
  const knownMessageIds: string[] = [seedMessageId];
  let counter = 0;

  for (const op of ops) {
    counter++;
    const tag = `${author}-${counter}`;

    if (op.kind === 'addMessage') {
      const id = doc.addMessage({
        channelId: CHANNEL_ID,
        authorId: `author-${author}`,
        authorName: author,
        authorHandle: `@${author}`,
        content: `${tag}:${op.content}`,
        created: counter,
        modified: counter,
      });
      knownMessageIds.push(id);
    } else if (op.kind === 'addReply') {
      const targetId = knownMessageIds[op.targetIndex % knownMessageIds.length];
      doc.addReply(targetId, {
        messageId: targetId,
        authorId: `author-${author}`,
        authorName: author,
        authorHandle: `@${author}`,
        content: `${tag}:${op.content}`,
        created: counter,
        modified: counter,
      });
    } else {
      const targetId = knownMessageIds[op.targetIndex % knownMessageIds.length];
      doc.addReaction(targetId, {
        targetType: 'message',
        targetId,
        emoji: `${op.emoji}:${tag}`,
        authorId: `author-${author}`,
        authorName: author,
        created: counter,
      });
    }
  }
}

/** Observable state of a ChannelDoc, sorted deterministically for comparison. */
function snapshot(doc: ChannelDoc): string {
  const messages = doc
    .getMessages()
    .map((message) => ({
      content: message.content,
      replies: doc
        .getReplies(message.id)
        .map((reply) => reply.content)
        .sort(),
      reactions: doc
        .getReactions(message.id)
        .map((reaction) => reaction.emoji)
        .sort(),
    }))
    .sort((a, b) => a.content.localeCompare(b.content));

  return JSON.stringify(messages);
}

describe('ChannelDoc concurrent-append convergence (property-based)', () => {
  it('converges to identical state regardless of merge order', () => {
    fc.assert(
      fc.property(arbChannelOpSequence, arbChannelOpSequence, (opsA, opsB) => {
        // Shared base: both instances start from the same initialized
        // channel with one pre-existing message, so concurrent ops from
        // both sides can target the same shared message's replies/reactions.
        const base = new ChannelDoc(CHANNEL_ID);
        base.initialize({
          id: CHANNEL_ID,
          sdId: SD_ID,
          name: 'Test Channel',
          participants: ['author-a', 'author-b'],
        });
        const seedMessageId = base.addMessage({
          channelId: CHANNEL_ID,
          authorId: 'author-seed',
          authorName: 'seed',
          authorHandle: '@seed',
          content: 'seed-message',
          created: 0,
          modified: 0,
        });
        const baseUpdate = base.encodeStateAsUpdate();

        const docA = ChannelDoc.fromUpdate(CHANNEL_ID, baseUpdate);
        const docB = ChannelDoc.fromUpdate(CHANNEL_ID, baseUpdate);

        applyChannelOps(docA, seedMessageId, opsA, 'a');
        applyChannelOps(docB, seedMessageId, opsB, 'b');

        const updateA = docA.encodeStateAsUpdate();
        const updateB = docB.encodeStateAsUpdate();

        const mergedAB = new Y.Doc();
        Y.applyUpdate(mergedAB, updateA);
        Y.applyUpdate(mergedAB, updateB);

        const mergedBA = new Y.Doc();
        Y.applyUpdate(mergedBA, updateB);
        Y.applyUpdate(mergedBA, updateA);

        const channelAB = new ChannelDoc(CHANNEL_ID, mergedAB);
        const channelBA = new ChannelDoc(CHANNEL_ID, mergedBA);

        return snapshot(channelAB) === snapshot(channelBA);
      }),
      { numRuns }
    );
  });
});
