// Rich-text (contentJson) support for comment threads and replies.
// Legacy comments have no contentJson and must keep working unchanged.
import * as Y from 'yjs';
import { NoteDoc } from '../note-doc.js';
import type { CommentThread, CommentReply } from '../../comments/types.js';

const doc = (text: string): string =>
  JSON.stringify({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: 'bold' }] }] }],
  });

describe('NoteDoc rich comments (contentJson)', () => {
  const noteId = 'rich-note';
  let noteDoc: NoteDoc;

  beforeEach(() => {
    noteDoc = new NoteDoc(noteId);
    noteDoc.initializeNote({
      id: noteId,
      created: Date.now(),
      modified: Date.now(),
      sdId: 'sd',
      folderId: null,
      deleted: false,
      pinned: false,
    });
  });

  afterEach(() => {
    noteDoc.destroy();
  });

  const thread = (extra: Partial<CommentThread> = {}): Omit<CommentThread, 'id'> => ({
    noteId,
    anchorStart: new Uint8Array([1]),
    anchorEnd: new Uint8Array([2]),
    originalText: 'sel',
    authorId: 'a1',
    authorName: 'Author',
    authorHandle: '@author',
    content: '',
    created: 1,
    modified: 1,
    resolved: false,
    ...extra,
  });

  const reply = (
    threadId: string,
    extra: Partial<CommentReply> = {}
  ): Omit<CommentReply, 'id'> => ({
    threadId,
    authorId: 'a2',
    authorName: 'Other',
    authorHandle: '@other',
    content: '',
    created: 2,
    modified: 2,
    ...extra,
  });

  describe('threads', () => {
    it('round-trips contentJson', () => {
      const id = noteDoc.addCommentThread(thread({ contentJson: doc('hi') }));
      expect(noteDoc.getCommentThread(id)?.contentJson).toBe(doc('hi'));
    });

    it('leaves contentJson absent for legacy threads', () => {
      const id = noteDoc.addCommentThread(thread({ content: 'plain' }));
      const read = noteDoc.getCommentThread(id);
      expect(read?.content).toBe('plain');
      expect(read).not.toHaveProperty('contentJson');
    });

    it('updates contentJson', () => {
      const id = noteDoc.addCommentThread(thread({ contentJson: doc('one') }));
      noteDoc.updateCommentThread(id, { contentJson: doc('two') });
      expect(noteDoc.getCommentThread(id)?.contentJson).toBe(doc('two'));
    });

    it('converts a legacy thread to rich on update', () => {
      const id = noteDoc.addCommentThread(thread({ content: 'plain' }));
      noteDoc.updateCommentThread(id, { content: '', contentJson: doc('rich') });
      const read = noteDoc.getCommentThread(id);
      expect(read?.content).toBe('');
      expect(read?.contentJson).toBe(doc('rich'));
    });

    it('does not touch contentJson when only resolving', () => {
      const id = noteDoc.addCommentThread(thread({ contentJson: doc('keep') }));
      noteDoc.updateCommentThread(id, { resolved: true });
      expect(noteDoc.getCommentThread(id)?.contentJson).toBe(doc('keep'));
    });
  });

  describe('replies', () => {
    it('round-trips contentJson', () => {
      const t = noteDoc.addCommentThread(thread());
      noteDoc.addReply(t, reply(t, { contentJson: doc('r') }));
      expect(noteDoc.getReplies(t)[0]?.contentJson).toBe(doc('r'));
    });

    it('leaves contentJson absent for legacy replies', () => {
      const t = noteDoc.addCommentThread(thread());
      noteDoc.addReply(t, reply(t, { content: 'plain reply' }));
      const read = noteDoc.getReplies(t)[0];
      expect(read?.content).toBe('plain reply');
      expect(read).not.toHaveProperty('contentJson');
    });

    it('updates contentJson', () => {
      const t = noteDoc.addCommentThread(thread());
      const r = noteDoc.addReply(t, reply(t, { contentJson: doc('a') }));
      noteDoc.updateReply(t, r, { contentJson: doc('b') });
      expect(noteDoc.getReplies(t)[0]?.contentJson).toBe(doc('b'));
    });
  });

  describe('sync and observation', () => {
    it('syncs contentJson to another doc', () => {
      const t = noteDoc.addCommentThread(thread({ contentJson: doc('sync') }));
      noteDoc.addReply(t, reply(t, { contentJson: doc('sync reply') }));

      const other = new NoteDoc(noteId);
      Y.applyUpdate(other.doc, Y.encodeStateAsUpdate(noteDoc.doc));
      expect(other.getCommentThread(t)?.contentJson).toBe(doc('sync'));
      expect(other.getReplies(t)[0]?.contentJson).toBe(doc('sync reply'));
      other.destroy();
    });

    it('notifies thread-update when contentJson changes', () => {
      const t = noteDoc.addCommentThread(thread({ contentJson: doc('x') }));
      const events: string[] = [];
      const unsubscribe = noteDoc.observeComments((e) => events.push(e.type));
      noteDoc.updateCommentThread(t, { contentJson: doc('y') });
      unsubscribe();
      expect(events).toContain('thread-update');
    });
  });
});
