/**
 * Note Edit Handlers — EventBus vectorClock coverage
 *
 * Verifies that note.modified events emitted from note-edit-handlers.ts
 * (togglePin, same-SD move) include a vectorClock field matching
 * crdtManager.getVectorClock(id) when the CRDT doc is loaded at emit time.
 */

import type { HandlerContext } from '../types';
import { EventBus } from '../../../events/event-bus';
import type { NotecoveEvent } from '../../../events/event-types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

import { ipcMain } from 'electron';
import { registerNoteEditHandlers } from '../note-edit-handlers';

const MOCK_VECTOR_CLOCK = { 'instance-1': { sequence: 5, offset: 100, file: 'log-0' } };

function getRegisteredHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const match = calls.find((call: unknown[]) => call[0] === channel);
  if (!match) throw new Error(`No handler registered for channel: ${channel}`);
  return match[1] as (...args: unknown[]) => Promise<unknown>;
}

function createMockContext() {
  const noteDoc = { updateMetadata: jest.fn() };
  const crdtManager = {
    getNoteDoc: jest.fn().mockReturnValue(noteDoc),
    loadNote: jest.fn().mockResolvedValue(undefined),
    getVectorClock: jest.fn().mockReturnValue(MOCK_VECTOR_CLOCK),
  };

  const database = {
    getNote: jest.fn().mockResolvedValue({
      id: 'note-1',
      sdId: 'sd-1',
      folderId: 'folder-1',
      pinned: false,
      title: 'Test',
      created: 1000,
      modified: 1000,
      deleted: false,
      contentPreview: '',
      contentText: '',
    }),
    upsertNote: jest.fn().mockResolvedValue(undefined),
  };

  const eventBus = new EventBus();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    eventBus,
  } as unknown as HandlerContext;

  return { ctx, eventBus, crdtManager, database, noteDoc };
}

function captureEmits(eventBus: EventBus): NotecoveEvent[] {
  const events: NotecoveEvent[] = [];
  eventBus.on('*', (evt) => events.push(evt));
  return events;
}

describe('note-edit-handlers emit coverage — vectorClock', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('includes vectorClock on note.modified when toggling pin', async () => {
    const { ctx, eventBus, crdtManager } = createMockContext();
    const events = captureEmits(eventBus);

    registerNoteEditHandlers(ctx);
    const handler = getRegisteredHandler('note:togglePin');
    await handler({}, 'note-1');

    expect(crdtManager.getVectorClock).toHaveBeenCalledWith('note-1');
    const modifiedEvent = events.find((e) => e.type === 'note.modified');
    expect(modifiedEvent?.payload).toMatchObject({ vectorClock: MOCK_VECTOR_CLOCK });
  });

  it('includes vectorClock on note.modified for a same-SD move', async () => {
    const { ctx, eventBus, crdtManager } = createMockContext();
    const events = captureEmits(eventBus);

    registerNoteEditHandlers(ctx);
    const handler = getRegisteredHandler('note:move');
    await handler({}, 'note-1', 'folder-2');

    expect(crdtManager.getVectorClock).toHaveBeenCalledWith('note-1');
    const modifiedEvent = events.find((e) => e.type === 'note.modified');
    expect(modifiedEvent?.payload).toMatchObject({ vectorClock: MOCK_VECTOR_CLOCK });
  });
});
