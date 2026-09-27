/**
 * Tests for the one-time headings_json backfill.
 *
 * Verifies that notes with stale, formatting-tag-contaminated headings_json
 * (cached before the Phase 1 extraction fix) get corrected by re-extracting
 * headings from the note's CRDT document, and that the backfill records its
 * completion in schema_version so it never re-runs.
 */

import * as Y from 'yjs';
import { runHeadingsBackfill } from '../headings-backfill';

describe('runHeadingsBackfill', () => {
  it('corrects stale bold-tag headings_json and records schema_version', async () => {
    // A note whose cached headings_json still contains the pre-fix literal
    // <bold> tag (simulating data poisoned before the Phase 1 fix).
    const staleHeadingsJson = JSON.stringify([
      { text: '<bold>Summary</bold>', level: 1, id: 'h_test0001' },
    ]);

    const mockNoteRepo = {
      getNotesForHeadingsBackfill: jest
        .fn()
        .mockResolvedValue([{ id: 'note-1', sdId: 'sd-1', headingsJson: staleHeadingsJson }]),
      updateNoteHeadingsCache: jest.fn().mockResolvedValue(undefined),
    };

    const mockDatabase = {
      getCurrentVersion: jest.fn().mockResolvedValue(50),
      recordVersion: jest.fn().mockResolvedValue(undefined),
      getNoteRepository: jest.fn().mockReturnValue(mockNoteRepo),
    };

    // Real CRDT doc with a bold-formatted heading, matching the note's real content.
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const heading = new Y.XmlElement('heading');
    heading.setAttribute('level', '1');
    heading.setAttribute('id', 'h_test0001');
    const xmlText = new Y.XmlText();
    heading.insert(0, [xmlText]);
    xmlText.insert(0, 'Summary');
    xmlText.format(0, 7, { bold: {} });
    fragment.insert(0, [heading]);

    const mockCrdtManager = {
      loadNote: jest.fn().mockResolvedValue(doc),
      getDocument: jest.fn().mockReturnValue(doc),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };

    await runHeadingsBackfill(mockDatabase as any, mockCrdtManager as any);

    expect(mockNoteRepo.updateNoteHeadingsCache).toHaveBeenCalledWith(
      'note-1',
      JSON.stringify([{ text: 'Summary', level: 1, id: 'h_test0001' }])
    );
    expect(mockDatabase.recordVersion).toHaveBeenCalledWith(51, expect.any(String));
  });

  it('isolates a single note load failure so the rest of the backfill still completes', async () => {
    const staleHeadingsJson = JSON.stringify([
      { text: '<bold>Summary</bold>', level: 1, id: 'h_test0001' },
    ]);

    const mockNoteRepo = {
      getNotesForHeadingsBackfill: jest.fn().mockResolvedValue([
        { id: 'poison-note', sdId: 'sd-1', headingsJson: null },
        { id: 'note-2', sdId: 'sd-1', headingsJson: staleHeadingsJson },
      ]),
      updateNoteHeadingsCache: jest.fn().mockResolvedValue(undefined),
    };

    const mockDatabase = {
      getCurrentVersion: jest.fn().mockResolvedValue(50),
      recordVersion: jest.fn().mockResolvedValue(undefined),
      getNoteRepository: jest.fn().mockReturnValue(mockNoteRepo),
    };

    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const heading = new Y.XmlElement('heading');
    heading.setAttribute('level', '1');
    heading.setAttribute('id', 'h_test0001');
    const xmlText = new Y.XmlText();
    heading.insert(0, [xmlText]);
    xmlText.insert(0, 'Summary');
    xmlText.format(0, 7, { bold: {} });
    fragment.insert(0, [heading]);

    const mockCrdtManager = {
      loadNote: jest.fn().mockImplementation((noteId: string) => {
        if (noteId === 'poison-note') {
          return Promise.reject(new Error('corrupted CRDT log'));
        }
        return Promise.resolve(doc);
      }),
      getDocument: jest.fn().mockReturnValue(doc),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };

    await runHeadingsBackfill(mockDatabase as any, mockCrdtManager as any);

    // The poisoned note's failure must not block note-2 from being corrected...
    expect(mockNoteRepo.updateNoteHeadingsCache).toHaveBeenCalledWith(
      'note-2',
      JSON.stringify([{ text: 'Summary', level: 1, id: 'h_test0001' }])
    );
    // ...and the whole pass must still be marked complete so it doesn't retry forever.
    expect(mockDatabase.recordVersion).toHaveBeenCalledWith(51, expect.any(String));
  });
});
