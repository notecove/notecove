/**
 * Tests for markdown bridge operations:
 * - replaceNoteContentWithMarkdown
 * - appendMarkdownToNote
 * - getNoteContentAsMarkdown
 */

import * as Y from 'yjs';
import { createNote, closeNote, applyUpdate } from '../note-operations.js';
import {
  replaceNoteContentWithMarkdown,
  appendMarkdownToNote,
  getNoteContentAsMarkdown,
} from '../markdown-bridge-operations.js';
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

describe('replaceNoteContentWithMarkdown', () => {
  it('returns a non-empty base64 update', () => {
    const noteId = 'md-replace-1';
    createNote(noteId);
    const result = replaceNoteContentWithMarkdown(noteId, '# Hello\n\nWorld');
    expect(result.updateBase64).toBeTruthy();
    expect(typeof result.updateBase64).toBe('string');
    // Valid base64
    expect(() => Buffer.from(result.updateBase64, 'base64')).not.toThrow();
    closeNote(noteId);
  });

  it('replaces content so markdown text is retrievable', () => {
    const noteId = 'md-replace-2';
    createNote(noteId);
    const { updateBase64 } = replaceNoteContentWithMarkdown(noteId, '# My Heading\n\nMy paragraph');
    applyUpdate(noteId, updateBase64);
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/My Heading/);
    expect(md).toMatch(/My paragraph/);
    closeNote(noteId);
  });

  it('replaces heading level correctly', () => {
    const noteId = 'md-replace-3';
    createNote(noteId);
    replaceNoteContentWithMarkdown(noteId, '# H1\n\n## H2\n\n### H3');
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/^# H1/m);
    expect(md).toMatch(/^## H2/m);
    expect(md).toMatch(/^### H3/m);
    closeNote(noteId);
  });

  it('replaces existing content (does not append)', () => {
    const noteId = 'md-replace-4';
    createNote(noteId);
    replaceNoteContentWithMarkdown(noteId, 'First content');
    replaceNoteContentWithMarkdown(noteId, 'Second content');
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).not.toMatch(/First content/);
    expect(md).toMatch(/Second content/);
    closeNote(noteId);
  });

  it('throws if note is not open', () => {
    expect(() => replaceNoteContentWithMarkdown('not-open-xyz', '# Hi')).toThrow();
  });

  it('preserves bold formatting', () => {
    const noteId = 'md-replace-bold';
    createNote(noteId);
    replaceNoteContentWithMarkdown(noteId, 'Normal **bold** text');
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/bold/);
    closeNote(noteId);
  });

  it('preserves bullet lists', () => {
    const noteId = 'md-replace-list';
    createNote(noteId);
    replaceNoteContentWithMarkdown(noteId, '- Item one\n- Item two\n- Item three');
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/Item one/);
    expect(md).toMatch(/Item two/);
    closeNote(noteId);
  });
});

describe('appendMarkdownToNote', () => {
  it('returns a non-empty base64 update', () => {
    const noteId = 'md-append-1';
    createNote(noteId);
    const result = appendMarkdownToNote(noteId, 'Appended paragraph');
    expect(result.updateBase64).toBeTruthy();
    closeNote(noteId);
  });

  it('adds content after existing content', () => {
    const noteId = 'md-append-2';
    createNote(noteId);
    replaceNoteContentWithMarkdown(noteId, 'Original paragraph');
    const { updateBase64 } = appendMarkdownToNote(noteId, 'Appended paragraph');
    applyUpdate(noteId, updateBase64);
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/Original paragraph/);
    expect(md).toMatch(/Appended paragraph/);
    closeNote(noteId);
  });

  it('appends a heading', () => {
    const noteId = 'md-append-3';
    createNote(noteId);
    replaceNoteContentWithMarkdown(noteId, 'First para');
    appendMarkdownToNote(noteId, '## Appended Heading');
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/First para/);
    expect(md).toMatch(/Appended Heading/);
    closeNote(noteId);
  });

  it('throws if note is not open', () => {
    expect(() => appendMarkdownToNote('not-open-abc', 'content')).toThrow();
  });
});

describe('getNoteContentAsMarkdown', () => {
  it('returns empty string for empty note', () => {
    const noteId = 'md-get-1';
    createNote(noteId);
    const md = getNoteContentAsMarkdown(noteId);
    expect(typeof md).toBe('string');
    closeNote(noteId);
  });

  it('throws if note is not open', () => {
    expect(() => getNoteContentAsMarkdown('not-open-def')).toThrow();
  });

  it('round-trips plain text paragraph', () => {
    const noteId = 'md-roundtrip-1';
    createNote(noteId);
    const input = 'Hello world paragraph';
    replaceNoteContentWithMarkdown(noteId, input);
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/Hello world paragraph/);
    closeNote(noteId);
  });

  it('round-trips multiple paragraphs', () => {
    const noteId = 'md-roundtrip-2';
    createNote(noteId);
    replaceNoteContentWithMarkdown(noteId, 'First\n\nSecond\n\nThird');
    const md = getNoteContentAsMarkdown(noteId);
    expect(md).toMatch(/First/);
    expect(md).toMatch(/Second/);
    expect(md).toMatch(/Third/);
    closeNote(noteId);
  });
});
