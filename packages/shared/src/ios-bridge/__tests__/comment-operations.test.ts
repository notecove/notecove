/**
 * iOS bridge comment operations: rich comment (contentJson) plumbing.
 * Legacy comments (no contentJson) must serialize exactly as before.
 */

import { NoteDoc } from '../../crdt/note-doc.js';
import {
  addCommentThread,
  addCommentReply,
  updateCommentThread,
  updateCommentReply,
  getCommentThreads,
  getCommentReplies,
} from '../comment-operations.js';
import { openNotes, noteRefCounts, noteVectorClocks } from '../state.js';

const NOTE_ID = 'bridge-note';
const rich = JSON.stringify({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }],
});

beforeEach(() => {
  openNotes.clear();
  noteRefCounts.clear();
  noteVectorClocks.clear();
  const doc = new NoteDoc(NOTE_ID);
  doc.initializeNote({
    id: NOTE_ID,
    created: 1,
    modified: 1,
    sdId: 'sd',
    folderId: null,
    deleted: false,
    pinned: false,
  });
  openNotes.set(NOTE_ID, doc);
});

const threadInput = (extra: Record<string, unknown> = {}) => ({
  noteId: NOTE_ID,
  anchorStartBase64: '',
  anchorEndBase64: '',
  originalText: '',
  authorId: 'a',
  authorName: 'A',
  authorHandle: '@a',
  content: '',
  created: 1,
  modified: 1,
  resolved: false,
  ...extra,
});

describe('ios-bridge comment contentJson', () => {
  it('round-trips thread contentJson through add and get', () => {
    addCommentThread(NOTE_ID, threadInput({ contentJson: rich }));
    expect(getCommentThreads(NOTE_ID)[0]?.contentJson).toBe(rich);
  });

  it('omits contentJson for legacy threads', () => {
    addCommentThread(NOTE_ID, threadInput({ content: 'plain' }));
    const t = getCommentThreads(NOTE_ID)[0];
    expect(t?.content).toBe('plain');
    expect(t).not.toHaveProperty('contentJson');
  });

  it('updates thread contentJson', () => {
    const { threadId } = addCommentThread(NOTE_ID, threadInput({ contentJson: rich }));
    const next = rich.replace('hi', 'bye');
    updateCommentThread(NOTE_ID, threadId, { contentJson: next });
    expect(getCommentThreads(NOTE_ID)[0]?.contentJson).toBe(next);
  });

  it('round-trips reply contentJson through add and update', () => {
    const { threadId } = addCommentThread(NOTE_ID, threadInput());
    const { replyId } = addCommentReply(NOTE_ID, threadId, {
      authorId: 'b',
      authorName: 'B',
      authorHandle: '@b',
      content: '',
      contentJson: rich,
      created: 2,
      modified: 2,
    });
    expect(getCommentReplies(NOTE_ID, threadId)[0]?.contentJson).toBe(rich);

    const next = rich.replace('hi', 'edited');
    updateCommentReply(NOTE_ID, threadId, replyId, '', next);
    expect(getCommentReplies(NOTE_ID, threadId)[0]?.contentJson).toBe(next);
  });

  it('still updates legacy reply content with the 4-argument form', () => {
    const { threadId } = addCommentThread(NOTE_ID, threadInput());
    const { replyId } = addCommentReply(NOTE_ID, threadId, {
      authorId: 'b',
      authorName: 'B',
      authorHandle: '@b',
      content: 'old',
      created: 2,
      modified: 2,
    });
    updateCommentReply(NOTE_ID, threadId, replyId, 'new');
    const r = getCommentReplies(NOTE_ID, threadId)[0];
    expect(r?.content).toBe('new');
    expect(r).not.toHaveProperty('contentJson');
  });
});
