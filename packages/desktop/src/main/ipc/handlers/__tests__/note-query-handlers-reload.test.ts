/**
 * Tests for the note:reloadFromCRDTLogs IPC handler.
 *
 * handleReloadFromCRDTLogs re-extracts contentText and headings_json from the
 * CRDT document after a forced reload. It has its own hand-rolled text
 * extraction (a third copy of the same `<bold>`-tag bug fixed in
 * heading-extractor.ts / text-extractor.ts) and never passes headingsJson to
 * upsertNote(), which silently wipes any existing headings_json to null.
 */

import { ipcMain } from 'electron';
import * as Y from 'yjs';
import { registerNoteQueryHandlers, unregisterNoteQueryHandlers } from '../note-query-handlers';
import type { HandlerContext } from '../types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

function getHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const call = calls.find(([ch]: [string]) => ch === channel);
  if (!call) throw new Error(`Handler for ${channel} not registered`);
  return call[1] as (...args: unknown[]) => Promise<unknown>;
}

function buildDocWithBoldHeading(): Y.Doc {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('content');

  const heading = new Y.XmlElement('heading');
  heading.setAttribute('level', '1');
  heading.setAttribute('id', 'h_test0001');
  const headingText = new Y.XmlText();
  heading.insert(0, [headingText]);
  headingText.insert(0, 'Summary');
  headingText.format(0, 7, { bold: {} });

  fragment.insert(0, [heading]);
  return doc;
}

function createMockContext(doc: Y.Doc) {
  const note = {
    id: 'note-1',
    sdId: 'sd-1',
    headingsJson: null,
  };

  const database = {
    getNote: jest.fn().mockResolvedValue(note),
    deleteNoteSyncState: jest.fn().mockResolvedValue(undefined),
    upsertNote: jest.fn().mockResolvedValue(undefined),
  };

  const crdtManager = {
    forceUnloadNote: jest.fn(),
    loadNote: jest.fn().mockResolvedValue(doc),
    getNoteDoc: jest.fn().mockReturnValue({
      getMetadata: () => ({
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
      }),
    }),
    getDocument: jest.fn().mockReturnValue(doc),
    getVectorClock: jest.fn().mockReturnValue({}),
  };

  const ctx = {
    database,
    crdtManager,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
  } as unknown as HandlerContext;

  return { ctx, database, crdtManager };
}

describe('note:reloadFromCRDTLogs', () => {
  afterEach(() => {
    unregisterNoteQueryHandlers();
    jest.clearAllMocks();
  });

  it('does not reintroduce formatting tags into contentText', async () => {
    const doc = buildDocWithBoldHeading();
    const { ctx, database } = createMockContext(doc);

    registerNoteQueryHandlers(ctx);
    const handler = getHandler('note:reloadFromCRDTLogs');

    const result = await handler({} as Event, 'note-1');
    expect(result).toEqual({ success: true });

    const upsertCall = (database.upsertNote as jest.Mock).mock.calls[0][0];
    expect(upsertCall.contentText).not.toContain('<bold>');
    expect(upsertCall.contentText).not.toContain('</bold>');
  });

  it('recomputes headings_json instead of wiping it to null', async () => {
    const doc = buildDocWithBoldHeading();
    const { ctx, database } = createMockContext(doc);

    registerNoteQueryHandlers(ctx);
    const handler = getHandler('note:reloadFromCRDTLogs');

    await handler({} as Event, 'note-1');

    const upsertCall = (database.upsertNote as jest.Mock).mock.calls[0][0];
    expect(upsertCall.headingsJson).toBe(
      JSON.stringify([{ text: 'Summary', level: 1, id: 'h_test0001' }])
    );
  });
});
