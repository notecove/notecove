/**
 * Stale-doc guard for history:restoreAt (gh#92; gh#131 code review Finding -
 * Concurrency, applied project-wide). This is a read-modify-write: it reads
 * the live note doc, then deletes and replaces the whole 'content' fragment
 * with a historical clone. If the live doc is missing updates already on
 * disk (e.g. written by another instance or the CLI), the restore would
 * discard that content permanently when it replaces the fragment. The
 * handler must merge fresh disk state in first (resolveLiveDocForEdit), the
 * same protection cli-server.ts's PATCH routes already have.
 */

jest.mock('../../../storage/sd-file-system', () => ({
  getSdFileSystem: jest.fn(() => ({})),
}));

const mockBuildTimeline = jest.fn();
jest.mock('@notecove/shared/history', () => ({
  TimelineBuilder: jest.fn().mockImplementation(() => ({
    buildTimeline: mockBuildTimeline,
  })),
  computeTextDiff: jest.fn(),
}));

import * as Y from 'yjs';
import type { IpcMainInvokeEvent } from 'electron';
import { extractTextFromFragment } from '@notecove/shared';
import { handleRestoreAt } from '../../handlers/history-handlers';
import type { HandlerContext } from '../../handlers/types';

const NOTE_ID = 'note-restore-1';
const mockEvent = {} as IpcMainInvokeEvent;

/** Builds a single historical update inserting `text` into a fresh doc's 'content' fragment. */
function historicalUpdateFor(text: string): Uint8Array {
  const doc = new Y.Doc();
  let update: Uint8Array | undefined;
  doc.on('update', (u: Uint8Array) => {
    update = u;
  });
  doc.getXmlFragment('content').insert(0, [new Y.XmlText(text)]);
  doc.destroy();
  if (!update) throw new Error('no update captured');
  return update;
}

/** A disk doc with content the live doc is missing, and the stale live copy. */
function makeLiveAndDisk() {
  const disk = new Y.Doc();
  const updates: Uint8Array[] = [];
  disk.on('update', (u: Uint8Array) => updates.push(u));
  const fragment = disk.getXmlFragment('content');
  fragment.insert(0, [new Y.XmlText('current ')]);
  fragment.insert(fragment.length, [new Y.XmlText('disk-only-edit')]);

  const live = new Y.Doc();
  // live is missing the last update ("disk-only-edit")
  updates.slice(0, -1).forEach((u) => Y.applyUpdate(live, u));
  return { disk, live };
}

function buildCtx(opts: {
  liveDoc: Y.Doc;
  readDiskState: jest.Mock;
  reloadNote: jest.Mock;
}): HandlerContext {
  return {
    database: {
      getTaskRepository: jest.fn().mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
      getNote: jest.fn().mockResolvedValue({ id: NOTE_ID, sdId: 'sd-1', title: 'Test' }),
      getPeerPendingUpdatesRepository: jest
        .fn()
        .mockReturnValue({ getByItem: jest.fn().mockResolvedValue([]) }),
    },
    storageManager: {
      getSDPath: jest.fn().mockReturnValue('/mock/sd'),
      readDiskState: opts.readDiskState,
    },
    crdtManager: {
      loadNote: jest.fn().mockResolvedValue(undefined),
      getDocument: jest.fn(() => opts.liveDoc),
      reloadNote: opts.reloadNote,
    },
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
  } as unknown as HandlerContext;
}

describe('handleRestoreAt — stale live doc guard (gh#92)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('merges disk state into the live doc before restoring when the live doc is stale', async () => {
    const { disk, live } = makeLiveAndDisk();
    mockBuildTimeline.mockResolvedValue([
      { updates: [{ timestamp: 500, sequence: 1, data: historicalUpdateFor('historical text') }] },
    ]);

    const readDiskState = jest.fn().mockImplementation(async () => {
      const clone = new Y.Doc();
      Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk));
      return clone;
    });
    const reloadNote = jest.fn(async () => {
      Y.applyUpdate(live, Y.encodeStateAsUpdate(disk));
    });
    const ctx = buildCtx({ liveDoc: live, readDiskState, reloadNote });

    await handleRestoreAt(ctx)(mockEvent, NOTE_ID, { timestamp: 1000 });

    expect(reloadNote).toHaveBeenCalledWith(NOTE_ID);
    // The restore still replaced content with the historical clone (the
    // documented behavior), but it ran against the merged/fresh doc, not the
    // stale one, so the merge's protection was actually exercised.
    expect(extractTextFromFragment(live.getXmlFragment('content'))).toBe('historical text');
  });

  it('restores normally without reloading when the live doc is already fresh', async () => {
    const { disk, live } = makeLiveAndDisk();
    Y.applyUpdate(live, Y.encodeStateAsUpdate(disk)); // live now fully caught up
    mockBuildTimeline.mockResolvedValue([
      { updates: [{ timestamp: 500, sequence: 1, data: historicalUpdateFor('historical text') }] },
    ]);

    const readDiskState = jest.fn().mockImplementation(async () => {
      const clone = new Y.Doc();
      Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk));
      return clone;
    });
    const reloadNote = jest.fn();
    const ctx = buildCtx({ liveDoc: live, readDiskState, reloadNote });

    await handleRestoreAt(ctx)(mockEvent, NOTE_ID, { timestamp: 1000 });

    expect(reloadNote).not.toHaveBeenCalled();
    expect(extractTextFromFragment(live.getXmlFragment('content'))).toBe('historical text');
  });

  it('refuses the restore instead of mutating the doc when the merge fails', async () => {
    const { disk, live } = makeLiveAndDisk();
    mockBuildTimeline.mockResolvedValue([
      { updates: [{ timestamp: 500, sequence: 1, data: historicalUpdateFor('historical text') }] },
    ]);

    const readDiskState = jest.fn().mockImplementation(async () => {
      const clone = new Y.Doc();
      Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk));
      return clone;
    });
    const reloadNote = jest.fn().mockRejectedValue(new Error('disk read failed'));
    const ctx = buildCtx({ liveDoc: live, readDiskState, reloadNote });

    await expect(handleRestoreAt(ctx)(mockEvent, NOTE_ID, { timestamp: 1000 })).rejects.toThrow(
      /Refusing to edit/
    );
    // The fragment must be untouched by the failed restore attempt.
    expect(extractTextFromFragment(live.getXmlFragment('content'))).not.toBe('historical text');
  });
});
