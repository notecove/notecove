/**
 * Note Core Handlers — EventBus vectorClock coverage
 *
 * Verifies that note.created and note.modified/task.modified events emitted
 * from note-handlers.ts include a vectorClock field matching
 * crdtManager.getVectorClock(id) when the CRDT doc is loaded at emit time.
 */

import * as Y from 'yjs';
import type { HandlerContext } from '../types';
import { EventBus } from '../../../events/event-bus';
import type { NotecoveEvent } from '../../../events/event-types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    on: jest.fn(),
    removeHandler: jest.fn(),
    removeAllListeners: jest.fn(),
  },
}));

import { ipcMain } from 'electron';
import { registerNoteHandlers } from '../note-handlers';

const MOCK_VECTOR_CLOCK = { 'instance-1': { sequence: 5, offset: 100, file: 'log-0' } };

function getRegisteredHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const match = calls.find((call: unknown[]) => call[0] === channel);
  if (!match) throw new Error(`No handler registered for channel: ${channel}`);
  return match[1] as (...args: unknown[]) => Promise<unknown>;
}

function createMockContext() {
  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue({ initializeNote: jest.fn() }),
    getDocument: jest.fn().mockReturnValue(null),
    applyUpdate: jest.fn().mockResolvedValue(undefined),
    getVectorClock: jest.fn().mockReturnValue(MOCK_VECTOR_CLOCK),
  };

  const noteRepository = { updateNoteContentCache: jest.fn() };
  const taskRepository = { getTask: jest.fn().mockResolvedValue(null) };

  const database = {
    getStorageDir: jest.fn().mockResolvedValue(undefined),
    getNote: jest.fn().mockResolvedValue(null),
    upsertNote: jest.fn().mockResolvedValue(undefined),
    getNoteRepository: jest.fn().mockReturnValue(noteRepository),
    getTaskRepository: jest.fn().mockReturnValue(taskRepository),
    // Minimal NoteIndexDb surface for syncNoteIndexes (called from handleApplyUpdate)
    getTagsForNote: jest.fn().mockResolvedValue([]),
    getTagByName: jest.fn().mockResolvedValue(null),
    createTag: jest.fn().mockResolvedValue({ id: 'tag-1', name: 'tag' }),
    addTagToNote: jest.fn().mockResolvedValue(undefined),
    removeTagFromNote: jest.fn().mockResolvedValue(undefined),
    getLinksFromNote: jest.fn().mockResolvedValue([]),
    addLink: jest.fn().mockResolvedValue(true),
    removeLink: jest.fn().mockResolvedValue(undefined),
    getTaskLinksFromNote: jest.fn().mockResolvedValue([]),
    addTaskLink: jest.fn().mockResolvedValue(true),
    removeTaskLink: jest.fn().mockResolvedValue(undefined),
    getFolderLinksFromNote: jest.fn().mockResolvedValue([]),
    addFolderLink: jest.fn().mockResolvedValue(true),
    removeFolderLink: jest.fn().mockResolvedValue(undefined),
  };

  const eventBus = new EventBus();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    eventBus,
    openedEventDebouncer: { shouldEmit: jest.fn().mockReturnValue(true), clear: jest.fn() },
  } as unknown as HandlerContext;

  return { ctx, eventBus, crdtManager, database, noteRepository, taskRepository };
}

function captureEmits(eventBus: EventBus): NotecoveEvent[] {
  const events: NotecoveEvent[] = [];
  eventBus.on('*', (evt) => events.push(evt));
  return events;
}

describe('note-handlers emit coverage — vectorClock', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('includes vectorClock on note.created', async () => {
    const { ctx, eventBus, crdtManager } = createMockContext();
    const events = captureEmits(eventBus);

    registerNoteHandlers(ctx);
    const handler = getRegisteredHandler('note:create');
    const noteId = (await handler({}, 'sd-1', null)) as string;

    expect(crdtManager.getVectorClock).toHaveBeenCalledWith(noteId);
    const createdEvent = events.find((e) => e.type === 'note.created');
    expect(createdEvent?.payload).toMatchObject({ vectorClock: MOCK_VECTOR_CLOCK });
  });

  it('includes vectorClock on note.modified from applyUpdate when content changed', async () => {
    const { ctx, eventBus, crdtManager, database, taskRepository } = createMockContext();
    taskRepository.getTask.mockResolvedValue(null);
    database.getNote.mockResolvedValue({
      id: 'note-1',
      contentPreview: 'old preview',
      contentText: 'old text',
      headingsJson: null,
    });
    const doc = new Y.Doc();
    doc.getXmlFragment('content'); // leave it empty — extracted contentText will be ''
    crdtManager.getDocument.mockReturnValue(doc);

    const events = captureEmits(eventBus);
    registerNoteHandlers(ctx);
    const handler = getRegisteredHandler('note:applyUpdate');
    await handler({}, 'note-1', new Uint8Array());

    expect(crdtManager.getVectorClock).toHaveBeenCalledWith('note-1');
    const modifiedEvent = events.find((e) => e.type === 'note.modified');
    expect(modifiedEvent?.payload).toMatchObject({ vectorClock: MOCK_VECTOR_CLOCK });
  });

  it('includes vectorClock on task.modified from applyUpdate when the note is a task', async () => {
    const { ctx, eventBus, crdtManager, database, taskRepository } = createMockContext();
    const task = { id: 'note-1', title: 'A Task' };
    taskRepository.getTask.mockResolvedValue(task);
    database.getNote.mockResolvedValue({
      id: 'note-1',
      contentPreview: 'old preview',
      contentText: 'old text',
      headingsJson: null,
    });
    const doc = new Y.Doc();
    doc.getXmlFragment('content');
    crdtManager.getDocument.mockReturnValue(doc);

    const events = captureEmits(eventBus);
    registerNoteHandlers(ctx);
    const handler = getRegisteredHandler('note:applyUpdate');
    await handler({}, 'note-1', new Uint8Array());

    expect(crdtManager.getVectorClock).toHaveBeenCalledWith('note-1');
    const modifiedEvent = events.find((e) => e.type === 'task.modified');
    expect(modifiedEvent?.payload).toMatchObject({ vectorClock: MOCK_VECTOR_CLOCK });
  });
});
