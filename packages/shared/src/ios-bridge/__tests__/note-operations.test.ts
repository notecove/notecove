/**
 * Tests for ios-bridge note-operations.ts
 *
 * Focused on BUG-4: loadNoteFromCache ref counting
 */

import * as Y from 'yjs';
import {
  createNote,
  closeNote,
  isNoteOpen,
  loadNoteFromCache,
  extractContent,
  extractNoteMetadata,
} from '../note-operations.js';
import { openNotes, noteRefCounts, noteVectorClocks } from '../state.js';

// Clean up state between tests
beforeEach(() => {
  openNotes.clear();
  noteRefCounts.clear();
  noteVectorClocks.clear();
});

describe('BUG-4: loadNoteFromCache ref counting', () => {
  function makeNoteState(): string {
    const doc = new Y.Doc();
    const content = doc.getXmlFragment('content');
    const text = new Y.XmlText();
    text.insert(0, 'test');
    content.insert(0, [text]);
    const state = Y.encodeStateAsUpdate(doc);
    doc.destroy();
    // Convert to base64
    return Buffer.from(state).toString('base64');
  }

  it('should set ref count when loading note from cache', () => {
    const noteId = 'test-note-1';
    const state = makeNoteState();

    loadNoteFromCache(noteId, state, '{}');

    // Ref count should be set to 1
    expect(noteRefCounts.get(noteId)).toBe(1);
    expect(isNoteOpen(noteId)).toBe(true);
  });

  it('should increment ref count when createNote called on cache-loaded note', () => {
    const noteId = 'test-note-2';
    const state = makeNoteState();

    // Load from cache first
    loadNoteFromCache(noteId, state, '{}');
    expect(noteRefCounts.get(noteId)).toBe(1);

    // Then createNote (e.g., a second view opens the same note)
    createNote(noteId);
    expect(noteRefCounts.get(noteId)).toBe(2);

    // First close should decrement, not destroy
    closeNote(noteId);
    expect(isNoteOpen(noteId)).toBe(true);
    expect(noteRefCounts.get(noteId)).toBe(1);

    // Second close should destroy
    closeNote(noteId);
    expect(isNoteOpen(noteId)).toBe(false);
  });

  it('should increment ref count when loadNoteFromCache called on already-open note', () => {
    const noteId = 'test-note-3';
    const state = makeNoteState();

    // Create note first
    createNote(noteId);
    expect(noteRefCounts.get(noteId)).toBe(1);

    // Then load from cache (e.g., sync applies cached state)
    loadNoteFromCache(noteId, state, '{}');
    expect(noteRefCounts.get(noteId)).toBe(2);

    // First close
    closeNote(noteId);
    expect(isNoteOpen(noteId)).toBe(true);

    // Second close
    closeNote(noteId);
    expect(isNoteOpen(noteId)).toBe(false);
  });
});

describe('extractNoteMetadata with empty/uninitialized metadata', () => {
  it('should return deleted=true when note metadata is completely empty (orphaned phantom note)', () => {
    const noteId = 'phantom-note-empty-meta';

    // Create a note but do NOT call initializeNote — simulates an orphaned note
    // created by a failed duplicate operation where metadata was never written
    createNote(noteId);
    // Do not set any metadata fields — metadata.size === 0

    const result = extractNoteMetadata(noteId);

    // Phantom notes should be treated as deleted so they don't appear in the note list
    expect(result.deleted).toBe(true);
    // ID should still be the noteId so the DB record can be found
    expect(result.id).toBe(noteId);

    closeNote(noteId);
  });

  it('should return normal metadata when note has been initialized', () => {
    const noteId = 'initialized-note';
    const now = Date.now();

    createNote(noteId);
    const noteDoc = openNotes.get(noteId)!;
    noteDoc.doc.transact(() => {
      noteDoc.metadata.set('id', noteId);
      noteDoc.metadata.set('sdId', 'test-sd');
      noteDoc.metadata.set('created', now);
      noteDoc.metadata.set('modified', now);
      noteDoc.metadata.set('deleted', false);
      noteDoc.metadata.set('pinned', false);
    });

    const result = extractNoteMetadata(noteId);

    // Initialized note should NOT be treated as deleted
    expect(result.deleted).toBe(false);
    expect(result.id).toBe(noteId);

    closeNote(noteId);
  });
});

describe('extractContent strips formatting tags', () => {
  function makeFormattedNoteState(): string {
    const doc = new Y.Doc();
    const content = doc.getXmlFragment('content');

    // Title paragraph
    const titlePara = new Y.XmlElement('paragraph');
    const titleText = new Y.XmlText();
    titleText.insert(0, 'My Title');
    titlePara.insert(0, [titleText]);

    // Body paragraph with bold and italic formatting
    const bodyPara = new Y.XmlElement('paragraph');
    const bodyText = new Y.XmlText();
    bodyText.insert(0, 'normal ');
    bodyText.insert(7, 'bold text', { bold: true });
    bodyText.insert(16, ' and ');
    bodyText.insert(21, 'italic text', { italic: true });
    bodyPara.insert(0, [bodyText]);

    content.insert(0, [titlePara, bodyPara]);

    const state = Y.encodeStateAsUpdate(doc);
    doc.destroy();
    return Buffer.from(state).toString('base64');
  }

  it('should not include HTML/XML formatting tags in extractContent output', () => {
    const stateBase64 = makeFormattedNoteState();
    const result = extractContent(stateBase64);

    // Should contain the plain text
    expect(result).toContain('normal ');
    expect(result).toContain('bold text');
    expect(result).toContain('italic text');

    // Should NOT contain any XML/HTML tags
    expect(result).not.toMatch(/<[^>]+>/);
  });

  it('should not include HTML/XML formatting tags in extractNoteMetadata preview', () => {
    const noteId = 'test-formatted-note';

    // Create and populate the note
    createNote(noteId);
    const noteDoc = openNotes.get(noteId)!;

    noteDoc.doc.transact(() => {
      noteDoc.metadata.set('id', noteId);
      noteDoc.metadata.set('sdId', 'test-sd');
      noteDoc.metadata.set('created', Date.now());
      noteDoc.metadata.set('modified', Date.now());
      noteDoc.metadata.set('deleted', false);
      noteDoc.metadata.set('pinned', false);

      // Title paragraph
      const titlePara = new Y.XmlElement('paragraph');
      const titleText = new Y.XmlText();
      titleText.insert(0, 'My Title');
      titlePara.insert(0, [titleText]);

      // Body paragraph with formatting
      const bodyPara = new Y.XmlElement('paragraph');
      const bodyText = new Y.XmlText();
      bodyText.insert(0, 'normal ');
      bodyText.insert(7, 'bold text', { bold: true });
      bodyText.insert(16, ' and ');
      bodyText.insert(21, 'italic text', { italic: true });
      bodyPara.insert(0, [bodyText]);

      noteDoc.content.insert(0, [titlePara, bodyPara]);
    });

    const metadata = extractNoteMetadata(noteId);

    // Preview should contain plain text
    expect(metadata.preview).toContain('normal ');
    expect(metadata.preview).toContain('bold text');
    expect(metadata.preview).toContain('italic text');

    // Preview should NOT contain any XML/HTML tags
    expect(metadata.preview).not.toMatch(/<[^>]+>/);

    closeNote(noteId);
  });
});
