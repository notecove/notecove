/**
 * Tests for plain-text bridge operations:
 * - replaceNoteContentWithText
 * - appendTextToNote
 *
 * These methods treat input as raw text (no markdown syntax) and convert
 * each paragraph-separated block into a ProseMirror paragraph node.
 */

import { createNote, closeNote, applyUpdate } from '../note-operations.js';
import { replaceNoteContentWithText, appendTextToNote } from '../plaintext-bridge-operations.js';
import { getNoteContentAsMarkdown } from '../markdown-bridge-operations.js';
import { openNotes, noteRefCounts, noteVectorClocks } from '../state.js';

beforeEach(() => {
  openNotes.clear();
  noteRefCounts.clear();
  noteVectorClocks.clear();
});

afterEach(() => {
  openNotes.clear();
  noteRefCounts.clear();
  noteVectorClocks.clear();
});

describe('replaceNoteContentWithText', () => {
  it('returns a non-empty base64 update', () => {
    const noteId = 'pt-replace-1';
    createNote(noteId);
    const result = replaceNoteContentWithText(noteId, 'Hello world');
    expect(result.updateBase64).toBeTruthy();
    expect(() => Buffer.from(result.updateBase64, 'base64')).not.toThrow();
    closeNote(noteId);
  });

  it('content is retrievable after applying the update', () => {
    const noteId = 'pt-replace-2';
    createNote(noteId);
    const { updateBase64 } = replaceNoteContentWithText(noteId, 'Hello world');
    applyUpdate(noteId, updateBase64);
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/Hello world/);
    closeNote(noteId);
  });

  it('double-newline creates separate paragraphs', () => {
    const noteId = 'pt-replace-3';
    createNote(noteId);
    replaceNoteContentWithText(noteId, 'First\n\nSecond');
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/First/);
    expect(md).toMatch(/Second/);
    closeNote(noteId);
  });

  it('replaces existing content', () => {
    const noteId = 'pt-replace-4';
    createNote(noteId);
    replaceNoteContentWithText(noteId, 'Old content');
    replaceNoteContentWithText(noteId, 'New content');
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).not.toMatch(/Old content/);
    expect(md).toMatch(/New content/);
    closeNote(noteId);
  });

  it('does not interpret markdown syntax (asterisks stay as-is)', () => {
    const noteId = 'pt-replace-5';
    createNote(noteId);
    replaceNoteContentWithText(noteId, '**not bold**');
    const md = getNoteContentAsMarkdown(noteId);
    // The literal asterisks should be in the text, not interpreted as bold
    expect(md).toMatch(/\*\*not bold\*\*/);
    closeNote(noteId);
  });

  it('throws if note is not open', () => {
    expect(() => replaceNoteContentWithText('not-open-xyz', 'text')).toThrow();
  });
});

describe('appendTextToNote', () => {
  it('returns a non-empty base64 update', () => {
    const noteId = 'pt-append-1';
    createNote(noteId);
    const result = appendTextToNote(noteId, 'Appended text');
    expect(result.updateBase64).toBeTruthy();
    closeNote(noteId);
  });

  it('appends content after existing content', () => {
    const noteId = 'pt-append-2';
    createNote(noteId);
    replaceNoteContentWithText(noteId, 'Original');
    const { updateBase64 } = appendTextToNote(noteId, 'Appended');
    applyUpdate(noteId, updateBase64);
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/Original/);
    expect(md).toMatch(/Appended/);
    closeNote(noteId);
  });

  it('multi-paragraph text creates multiple paragraphs', () => {
    const noteId = 'pt-append-3';
    createNote(noteId);
    appendTextToNote(noteId, 'Para one\n\nPara two');
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/Para one/);
    expect(md).toMatch(/Para two/);
    closeNote(noteId);
  });

  it('does not interpret markdown syntax', () => {
    const noteId = 'pt-append-4';
    createNote(noteId);
    appendTextToNote(noteId, '# not a heading');
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/# not a heading/);
    closeNote(noteId);
  });

  it('throws if note is not open', () => {
    expect(() => appendTextToNote('not-open-abc', 'text')).toThrow();
  });
});
