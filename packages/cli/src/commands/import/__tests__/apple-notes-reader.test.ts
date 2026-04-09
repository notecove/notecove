/**
 * Tests for the Apple Notes reader — specifically the pure parsing logic
 * (parseExportedNotes). AppleScript execution is not tested here since it
 * requires Apple Notes to be running.
 */

import { parseExportedNotes, parseCoreDataPk } from '../apple-notes-reader.js';

const NOTE_SEPARATOR = '===NC_NOTE===';
const BODY_SEPARATOR = '===NC_BODY===';
const END_SEPARATOR = '===NC_END===';

function makeNoteBlock(opts: {
  account?: string;
  folder: string;
  title: string;
  id: string;
  body: string;
}): string {
  return [
    NOTE_SEPARATOR,
    `ACCOUNT: ${opts.account ?? 'iCloud'}`,
    `FOLDER: ${opts.folder}`,
    `TITLE: ${opts.title}`,
    `ID: ${opts.id}`,
    BODY_SEPARATOR,
    opts.body,
    END_SEPARATOR,
  ].join('\n');
}

describe('parseCoreDataPk', () => {
  it('parses Z_PK from a standard Core Data ID', () => {
    expect(parseCoreDataPk('x-coredata://STORE-EntityId/ICNote/p404')).toBe(404);
  });

  it('parses Z_PK 1', () => {
    expect(parseCoreDataPk('x-coredata://ABC/ICNote/p1')).toBe(1);
  });

  it('returns null for unrecognised formats', () => {
    expect(parseCoreDataPk('not-a-coredata-id')).toBeNull();
    expect(parseCoreDataPk('')).toBeNull();
  });
});

describe('parseExportedNotes', () => {
  it('parses a single note', () => {
    const text = makeNoteBlock({
      folder: 'Recipes',
      title: 'My Recipe',
      id: 'x-coredata://EntityId-1/ICNote/p1',
      body: '<div>Hello</div>',
    });

    const notes = parseExportedNotes(text);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      account: 'iCloud',
      folder: 'Recipes',
      title: 'My Recipe',
      id: 'x-coredata://EntityId-1/ICNote/p1',
      htmlBody: '<div>Hello</div>',
    });
  });

  it('parses multiple notes', () => {
    const text = [
      makeNoteBlock({
        folder: 'Work',
        title: 'Task List',
        id: 'x-coredata://EntityId/ICNote/p1',
        body: '<div>Tasks here</div>',
      }),
      makeNoteBlock({
        folder: 'Personal',
        title: 'Diary',
        id: 'x-coredata://EntityId/ICNote/p2',
        body: '<div>Personal note</div>',
      }),
    ].join('\n');

    const notes = parseExportedNotes(text);
    expect(notes).toHaveLength(2);
    expect(notes[0]?.title).toBe('Task List');
    expect(notes[1]?.title).toBe('Diary');
  });

  it('preserves multi-line HTML body', () => {
    const body = '<div>Line 1</div>\n<div>Line 2</div>\n<div>Line 3</div>';
    const text = makeNoteBlock({
      folder: 'Notes',
      title: 'Multi-line',
      id: 'x-coredata://EntityId/ICNote/p1',
      body,
    });

    const notes = parseExportedNotes(text);
    expect(notes[0]?.htmlBody).toBe(body);
  });

  it('handles body containing separator-like text', () => {
    // A note body that contains text that looks like a separator (but isn't)
    const body = '<div>This note mentions ===NC_NOTE=== as text</div>';
    const text = makeNoteBlock({
      folder: 'Notes',
      title: 'Tricky',
      id: 'x-coredata://EntityId/ICNote/p1',
      body,
    });

    const notes = parseExportedNotes(text);
    expect(notes).toHaveLength(1);
    expect(notes[0]?.htmlBody).toContain('===NC_NOTE===');
  });

  it('handles empty body', () => {
    const text = makeNoteBlock({
      folder: 'Notes',
      title: 'Empty Note',
      id: 'x-coredata://EntityId/ICNote/p1',
      body: '',
    });

    const notes = parseExportedNotes(text);
    expect(notes[0]?.htmlBody).toBe('');
  });

  it('returns empty array for empty input', () => {
    expect(parseExportedNotes('')).toHaveLength(0);
    expect(parseExportedNotes('\n\n')).toHaveLength(0);
  });

  it('includes inlineAttachments: [] on each parsed note', () => {
    const text = makeNoteBlock({
      folder: 'Notes',
      title: 'Test',
      id: 'x-coredata://EntityId/ICNote/p1',
      body: '<div>Hello</div>',
    });
    const notes = parseExportedNotes(text);
    expect(notes[0]?.inlineAttachments).toEqual([]);
  });

  it('preserves folder and account across multiple accounts', () => {
    const text = [
      makeNoteBlock({
        account: 'iCloud',
        folder: 'Work',
        title: 'Work Note',
        id: 'x-coredata://EntityId-1/ICNote/p1',
        body: '<div>Work</div>',
      }),
      makeNoteBlock({
        account: 'Local',
        folder: 'Personal',
        title: 'Personal Note',
        id: 'x-coredata://EntityId-2/ICNote/p2',
        body: '<div>Personal</div>',
      }),
    ].join('\n');

    const notes = parseExportedNotes(text);
    expect(notes[0]?.account).toBe('iCloud');
    expect(notes[1]?.account).toBe('Local');
    expect(notes[0]?.folder).toBe('Work');
    expect(notes[1]?.folder).toBe('Personal');
  });
});
