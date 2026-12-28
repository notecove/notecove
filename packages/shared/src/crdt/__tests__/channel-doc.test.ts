/**
 * Tests for ChannelDoc - per-channel CRDT document for chat channels
 *
 * Models messages/replies/reactions on NoteDoc's comment threads
 * (packages/shared/src/crdt/note-doc.ts), but without anchor fields since
 * chat messages aren't anchored to note text.
 */

import * as Y from 'yjs';
import {
  ChannelDoc,
  type ChannelMetadata,
  type CreateChannelInput,
  type ChannelReply,
  type ChannelReaction,
} from '../channel-doc.js';

describe('ChannelDoc', () => {
  const testId = 'chantest0000000000000000001';
  const testSdId = 'sdtest000000000000000000001';

  const makeInput = (
    overrides?: Partial<CreateChannelInput>
  ): CreateChannelInput & { id: string } => ({
    id: testId,
    sdId: testSdId,
    name: 'general',
    participants: ['user-1', 'user-2'],
    ...overrides,
  });

  describe('constructor and static methods', () => {
    it('should create empty channel doc', () => {
      const doc = new ChannelDoc(testId);
      expect(doc.doc).toBeInstanceOf(Y.Doc);
      expect(doc.isInitialized()).toBe(false);
      expect(doc.getMetadata()).toBeNull();
    });

    it('should create with existing Y.Doc', () => {
      const existingDoc = new Y.Doc({ guid: testId });
      const doc = new ChannelDoc(testId, existingDoc);
      expect(doc.doc).toBe(existingDoc);
    });

    it('should create from update', () => {
      const doc1 = new ChannelDoc(testId);
      doc1.initialize(makeInput());

      const update = Y.encodeStateAsUpdate(doc1.doc);

      const doc2 = ChannelDoc.fromUpdate(testId, update);
      expect(doc2.isInitialized()).toBe(true);
      expect(doc2.getMetadata()?.name).toBe('general');
    });
  });

  describe('initialize / metadata', () => {
    it('should initialize all metadata fields correctly', () => {
      const doc = new ChannelDoc(testId);
      const before = Date.now();
      doc.initialize(makeInput());
      const after = Date.now();

      const meta = doc.getMetadata() as ChannelMetadata;
      expect(meta).not.toBeNull();
      expect(meta.id).toBe(testId);
      expect(meta.sdId).toBe(testSdId);
      expect(meta.name).toBe('general');
      expect(meta.participants).toEqual(['user-1', 'user-2']);
      expect(meta.pinnedLinkId).toBeNull();
      expect(meta.description).toBeNull();
      expect(meta.purged).toBe(false);
      expect(meta.created).toBeGreaterThanOrEqual(before);
      expect(meta.created).toBeLessThanOrEqual(after);
      expect(meta.modified).toBe(meta.created);
    });

    it('should support an optional pinnedLinkId', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput({ pinnedLinkId: 'note-xyz' }));
      expect(doc.getMetadata()?.pinnedLinkId).toBe('note-xyz');
    });

    it('should support an optional description', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput({ description: 'Where we talk' }));
      expect(doc.getMetadata()?.description).toBe('Where we talk');
    });

    it('should update metadata fields', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());

      doc.updateMetadata({ name: 'renamed', participants: ['user-1', 'user-2', 'user-3'] });

      const meta = doc.getMetadata() as ChannelMetadata;
      expect(meta.name).toBe('renamed');
      expect(meta.participants).toEqual(['user-1', 'user-2', 'user-3']);
    });

    it('should update the description field', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());

      doc.updateMetadata({ description: 'Where we talk' });
      expect(doc.getMetadata()?.description).toBe('Where we talk');

      doc.updateMetadata({ description: null });
      expect(doc.getMetadata()?.description).toBeNull();
    });

    it('should report hasMetadata() false before initialize and true after', () => {
      const doc = new ChannelDoc(testId);
      expect(doc.hasMetadata()).toBe(false);
      doc.initialize(makeInput());
      expect(doc.hasMetadata()).toBe(true);
    });
  });

  describe('messages', () => {
    it('should return empty array when no messages exist', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());
      expect(doc.getMessages()).toEqual([]);
    });

    it('should add and retrieve a message', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());

      const now = Date.now();
      const id = doc.addMessage({
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: 'hello world',
        created: now,
        modified: now,
      });

      expect(typeof id).toBe('string');
      expect(id.length).toBeGreaterThan(0);

      const messages = doc.getMessages();
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({
        id,
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: 'hello world',
      });
    });

    it('should support optional contentJson on a message', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());

      const now = Date.now();
      const id = doc.addMessage({
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: '',
        contentJson: '{"type":"doc","content":[]}',
        created: now,
        modified: now,
      });

      const message = doc.getMessage(id);
      expect(message?.contentJson).toBe('{"type":"doc","content":[]}');
    });

    it('should default embeddedLinks to an empty array when not provided', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());

      const now = Date.now();
      const id = doc.addMessage({
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: 'hello',
        created: now,
        modified: now,
      });

      expect(doc.getMessage(id)?.embeddedLinks).toEqual([]);
    });

    it('should round-trip embeddedLinks through the Y.Map', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());

      const now = Date.now();
      const embeddedLinks = [
        {
          itemType: 'note' as const,
          itemId: 'note-1',
          vectorClock: { 'desktop-1': 5 },
          label: 'My Note',
        },
        {
          itemType: 'task' as const,
          itemId: 'task-1',
          vectorClock: { 'desktop-1': 2 },
          label: null,
        },
      ];
      const id = doc.addMessage({
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: '',
        contentJson: '{"type":"doc","content":[]}',
        created: now,
        modified: now,
        embeddedLinks,
      });

      expect(doc.getMessage(id)?.embeddedLinks).toEqual(embeddedLinks);
    });

    it('should preserve message insertion order', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());

      const now = Date.now();
      const id1 = doc.addMessage({
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: 'first',
        created: now,
        modified: now,
      });
      const id2 = doc.addMessage({
        channelId: testId,
        authorId: 'user-2',
        authorName: 'Bob',
        authorHandle: '@bob',
        content: 'second',
        created: now + 1,
        modified: now + 1,
      });

      const messages = doc.getMessages();
      expect(messages.map((m) => m.id)).toEqual([id1, id2]);
    });

    it('should return null for a missing message', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());
      expect(doc.getMessage('does-not-exist')).toBeNull();
    });
  });

  describe('replies', () => {
    let doc: ChannelDoc;
    let messageId: string;

    beforeEach(() => {
      doc = new ChannelDoc(testId);
      doc.initialize(makeInput());
      const now = Date.now();
      messageId = doc.addMessage({
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: 'parent message',
        created: now,
        modified: now,
      });
    });

    it('should return empty array when a message has no replies', () => {
      expect(doc.getReplies(messageId)).toEqual([]);
    });

    it('should add and retrieve a reply', () => {
      const now = Date.now();
      const replyId = doc.addReply(messageId, {
        messageId,
        authorId: 'user-2',
        authorName: 'Bob',
        authorHandle: '@bob',
        content: 'a reply',
        created: now,
        modified: now,
      });

      const replies = doc.getReplies(messageId);
      expect(replies).toHaveLength(1);
      expect(replies[0]).toMatchObject<Partial<ChannelReply>>({
        id: replyId,
        messageId,
        authorId: 'user-2',
        content: 'a reply',
      });
    });

    it('should throw when adding a reply to a missing message', () => {
      expect(() =>
        doc.addReply('does-not-exist', {
          messageId: 'does-not-exist',
          authorId: 'user-2',
          authorName: 'Bob',
          authorHandle: '@bob',
          content: 'a reply',
          created: Date.now(),
          modified: Date.now(),
        })
      ).toThrow();
    });
  });

  describe('reactions', () => {
    let doc: ChannelDoc;
    let messageId: string;

    beforeEach(() => {
      doc = new ChannelDoc(testId);
      doc.initialize(makeInput());
      const now = Date.now();
      messageId = doc.addMessage({
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: 'parent message',
        created: now,
        modified: now,
      });
    });

    it('should return empty array when a message has no reactions', () => {
      expect(doc.getReactions(messageId)).toEqual([]);
    });

    it('should add and retrieve a reaction on a message', () => {
      const reactionId = doc.addReaction(messageId, {
        targetType: 'message',
        targetId: messageId,
        emoji: '👍',
        authorId: 'user-2',
        authorName: 'Bob',
        created: Date.now(),
      });

      const reactions = doc.getReactions(messageId);
      expect(reactions).toHaveLength(1);
      expect(reactions[0]).toMatchObject<Partial<ChannelReaction>>({
        id: reactionId,
        targetType: 'message',
        targetId: messageId,
        emoji: '👍',
        authorId: 'user-2',
      });
    });

    it('should add and retrieve a reaction on a reply', () => {
      const replyId = doc.addReply(messageId, {
        messageId,
        authorId: 'user-2',
        authorName: 'Bob',
        authorHandle: '@bob',
        content: 'a reply',
        created: Date.now(),
        modified: Date.now(),
      });

      const reactionId = doc.addReaction(messageId, {
        targetType: 'reply',
        targetId: replyId,
        emoji: '🎉',
        authorId: 'user-1',
        authorName: 'Alice',
        created: Date.now(),
      });

      const reactions = doc.getReactions(messageId);
      expect(reactions).toHaveLength(1);
      expect(reactions[0].targetType).toBe('reply');
      expect(reactions[0].targetId).toBe(replyId);
    });

    it('should remove a reaction', () => {
      const reactionId = doc.addReaction(messageId, {
        targetType: 'message',
        targetId: messageId,
        emoji: '👍',
        authorId: 'user-2',
        authorName: 'Bob',
        created: Date.now(),
      });

      doc.removeReaction(messageId, reactionId);
      expect(doc.getReactions(messageId)).toEqual([]);
    });
  });

  describe('sync', () => {
    it('should round-trip metadata and messages through encodeStateAsUpdate/applyUpdate', () => {
      const doc1 = new ChannelDoc(testId);
      doc1.initialize(makeInput());
      doc1.addMessage({
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: 'hello',
        created: Date.now(),
        modified: Date.now(),
      });

      const update = doc1.encodeStateAsUpdate();

      const doc2 = new ChannelDoc(testId);
      doc2.applyUpdate(update);

      expect(doc2.getMetadata()?.name).toBe('general');
      expect(doc2.getMessages()).toHaveLength(1);
      expect(doc2.getMessages()[0].content).toBe('hello');
    });
  });

  describe('destroy', () => {
    it('should destroy the underlying Y.Doc without throwing', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());
      expect(() => doc.destroy()).not.toThrow();
    });
  });

  describe('editMessage', () => {
    let doc: ChannelDoc;
    let messageId: string;

    beforeEach(() => {
      doc = new ChannelDoc(testId);
      doc.initialize(makeInput());
      messageId = doc.addMessage({
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: 'original',
        created: Date.now(),
        modified: Date.now(),
      });
    });

    it('should update content and set editedAt', () => {
      const before = Date.now();
      doc.editMessage(messageId, { content: 'edited content' });
      const after = Date.now();

      const message = doc.getMessage(messageId);
      expect(message?.content).toBe('edited content');
      expect(message?.editedAt).toBeGreaterThanOrEqual(before);
      expect(message?.editedAt).toBeLessThanOrEqual(after);
      expect(message?.modified).toBe(message?.editedAt);
    });

    it('should update contentJson when provided', () => {
      doc.editMessage(messageId, { contentJson: '{"type":"doc","content":[]}' });
      expect(doc.getMessage(messageId)?.contentJson).toBe('{"type":"doc","content":[]}');
    });

    it('should not set editedAt on a message that has never been edited', () => {
      const message = doc.getMessage(messageId);
      expect(message?.editedAt).toBeUndefined();
    });

    it('should throw when editing a missing message', () => {
      expect(() => doc.editMessage('does-not-exist', { content: 'x' })).toThrow();
    });
  });

  describe('deleteMessage', () => {
    let doc: ChannelDoc;
    let messageId: string;

    beforeEach(() => {
      doc = new ChannelDoc(testId);
      doc.initialize(makeInput());
      messageId = doc.addMessage({
        channelId: testId,
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: 'to be deleted',
        created: Date.now(),
        modified: Date.now(),
      });
    });

    it('should set deleted/deletedAt but keep the message slot for ordering', () => {
      const before = Date.now();
      doc.deleteMessage(messageId);
      const after = Date.now();

      const message = doc.getMessage(messageId);
      expect(message).not.toBeNull();
      expect(message?.deleted).toBe(true);
      expect(message?.deletedAt).toBeGreaterThanOrEqual(before);
      expect(message?.deletedAt).toBeLessThanOrEqual(after);

      // Still appears in getMessages() (tombstone), not removed from the array.
      expect(doc.getMessages().map((m) => m.id)).toContain(messageId);
    });

    it('should report deleted: false for a message that was never deleted', () => {
      expect(doc.getMessage(messageId)?.deleted).toBe(false);
    });

    it('should throw when deleting a missing message', () => {
      expect(() => doc.deleteMessage('does-not-exist')).toThrow();
    });
  });

  describe('deleteChannel / restoreChannel', () => {
    it('should soft-delete a channel', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());

      expect(doc.getMetadata()?.deleted).toBe(false);
      doc.deleteChannel();
      expect(doc.getMetadata()?.deleted).toBe(true);
    });

    it('should restore a soft-deleted channel', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());
      doc.deleteChannel();

      doc.restoreChannel();
      expect(doc.getMetadata()?.deleted).toBe(false);
    });

    it('should throw when restoring a purged channel', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());
      doc.deleteChannel();
      doc.purgeChannel();

      expect(() => doc.restoreChannel()).toThrow();
    });
  });

  describe('purgeChannel', () => {
    it('should set both purged and deleted, irreversibly', () => {
      const doc = new ChannelDoc(testId);
      doc.initialize(makeInput());

      doc.purgeChannel();

      const meta = doc.getMetadata();
      expect(meta?.purged).toBe(true);
      expect(meta?.deleted).toBe(true);
    });
  });
});
