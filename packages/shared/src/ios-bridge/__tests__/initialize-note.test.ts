/**
 * Tests for initializeNote() — the note equivalent of initializeTask().
 *
 * Regression guard for: createNote() in iOS bridge never called initializeNote(),
 * so extractNoteMetadata() returned deleted:true and the note was silently upserted
 * into the DB with deleted=true, making it invisible after the first DB refresh.
 */

import * as Y from 'yjs';
import { createNote, extractNoteMetadata } from '../note-operations.js';
import { openNotes, noteRefCounts } from '../state.js';

// This import will fail until initializeNote is added to note-operations.ts
import { initializeNote } from '../note-operations.js';

const TEST_NOTE_ID = '01hx2y4z6a8b0c2d4e6f8g0h2n';
const TEST_SD_ID = 'sd-test-123';
const now = Date.now();

beforeEach(() => {
  openNotes.clear();
  noteRefCounts.clear();
  createNote(TEST_NOTE_ID);
});

describe('initializeNote', () => {
  it('should set all required metadata fields', () => {
    const result = initializeNote(TEST_NOTE_ID, {
      id: TEST_NOTE_ID,
      sdId: TEST_SD_ID,
      folderId: 'folder-abc',
      created: now,
      modified: now,
    });

    expect(result).toHaveProperty('updateBase64');
    expect(typeof result.updateBase64).toBe('string');
    expect(result.updateBase64.length).toBeGreaterThan(0);

    const noteDoc = openNotes.get(TEST_NOTE_ID)!;
    expect(noteDoc.metadata.get('id')).toBe(TEST_NOTE_ID);
    expect(noteDoc.metadata.get('sdId')).toBe(TEST_SD_ID);
    expect(noteDoc.metadata.get('folderId')).toBe('folder-abc');
    expect(noteDoc.metadata.get('created')).toBe(now);
    expect(noteDoc.metadata.get('modified')).toBe(now);
    expect(noteDoc.metadata.get('deleted')).toBe(false);
    expect(noteDoc.metadata.get('pinned')).toBe(false);
    expect(noteDoc.metadata.get('isTask')).toBe(false);
  });

  it('should allow extractNoteMetadata to succeed without returning deleted:true', () => {
    initializeNote(TEST_NOTE_ID, {
      id: TEST_NOTE_ID,
      sdId: TEST_SD_ID,
      folderId: null,
      created: now,
      modified: now,
    });

    // Before the fix, extractNoteMetadata returned deleted:true for uninitialized notes.
    // After the fix, it must return deleted:false.
    const info = extractNoteMetadata(TEST_NOTE_ID);
    expect(info.deleted).toBe(false);
    expect(info.id).toBe(TEST_NOTE_ID);
  });

  it('should return updateBase64 that encodes all metadata when applied to a fresh doc', () => {
    const result = initializeNote(TEST_NOTE_ID, {
      id: TEST_NOTE_ID,
      sdId: TEST_SD_ID,
      folderId: null,
      created: now,
      modified: now,
    });

    // Apply the update to a completely new empty doc and verify metadata survives
    const freshDoc = new Y.Doc();
    const updateBytes = Buffer.from(result.updateBase64, 'base64');
    Y.applyUpdate(freshDoc, updateBytes);

    const meta = freshDoc.getMap('metadata');
    expect(meta.get('id')).toBe(TEST_NOTE_ID);
    expect(meta.get('sdId')).toBe(TEST_SD_ID);
    expect(meta.get('deleted')).toBe(false);
    freshDoc.destroy();
  });

  it('should throw if note is not open', () => {
    openNotes.clear();
    expect(() =>
      initializeNote(TEST_NOTE_ID, {
        id: TEST_NOTE_ID,
        sdId: TEST_SD_ID,
        folderId: null,
        created: now,
        modified: now,
      })
    ).toThrow(`Note ${TEST_NOTE_ID} is not open`);
  });

  it('extractNoteMetadata should return deleted:true for uninitialized note (pre-fix baseline)', () => {
    // This test documents the bug: a bare createNote() without initializeNote()
    // causes extractNoteMetadata to return deleted:true.
    // This test MUST PASS (it describes the broken state, not the fixed state).
    const info = extractNoteMetadata(TEST_NOTE_ID);
    expect(info.deleted).toBe(true);
  });
});
