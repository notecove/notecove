/**
 * Folder IPC Handler — EventBus emit coverage tests
 *
 * Verifies that folder mutations emit structured NotecoveEvents for the
 * Activity Log feature. Covers create/rename/delete/move/reorder.
 */

import type { HandlerContext } from '../types';
import { EventBus } from '../../../events/event-bus';
import type { NotecoveEvent } from '../../../events/event-types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
  BrowserWindow: {
    fromWebContents: jest.fn().mockReturnValue(null),
  },
}));

import { ipcMain } from 'electron';
import { registerFolderHandlers } from '../folder-handlers';

function getRegisteredHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const match = calls.find((call: unknown[]) => call[0] === channel);
  if (!match) throw new Error(`No handler registered for channel: ${channel}`);
  return match[1] as (...args: unknown[]) => Promise<unknown>;
}

function createMockContext(): { ctx: HandlerContext; eventBus: EventBus } {
  const folderTree = {
    getRootFolders: jest.fn().mockReturnValue([]),
    getChildFolders: jest.fn().mockReturnValue([]),
    createFolder: jest.fn(),
    reorderFolder: jest.fn(),
    getFolder: jest.fn().mockReturnValue({
      id: 'folder-1',
      name: 'Test',
      parentId: null,
      sdId: 'sd-1',
      order: 0,
      deleted: false,
    }),
    getSiblings: jest.fn().mockReturnValue([]),
    updateFolder: jest.fn(),
    deleteFolder: jest.fn(),
    getDescendants: jest.fn().mockReturnValue([]),
    getAllFolders: jest.fn().mockReturnValue([]),
  };

  const database = {
    upsertFolder: jest.fn(),
    getFolder: jest.fn(),
    getChildFolders: jest.fn().mockResolvedValue([]),
    getDescendants: jest.fn().mockResolvedValue([]),
    getNotesByFolder: jest.fn().mockResolvedValue([]),
    upsertNote: jest.fn(),
    getProjectsUsingFolderAsDefault: jest.fn().mockResolvedValue([]),
  };

  const crdtManager = {
    loadFolderTree: jest.fn().mockResolvedValue(folderTree),
    flushFolderTreeWrite: jest.fn().mockResolvedValue(undefined),
  };

  const eventBus = new EventBus();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
    eventBus,
  } as unknown as HandlerContext;

  return { ctx, eventBus };
}

function captureEmits(eventBus: EventBus): NotecoveEvent[] {
  const events: NotecoveEvent[] = [];
  eventBus.on('*', (evt) => events.push(evt));
  return events;
}

describe('folder-handlers emit coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('emits folder.created on create', async () => {
    const { ctx, eventBus } = createMockContext();
    const events = captureEmits(eventBus);

    registerFolderHandlers(ctx);
    const handler = getRegisteredHandler('folder:create');
    await handler({}, 'sd-1', null, 'New Folder');

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'folder.created',
      source: 'local',
      item: { type: 'folder' },
      payload: expect.objectContaining({ sdId: 'sd-1', name: 'New Folder' }),
    });
  });

  it('emits folder.renamed on rename', async () => {
    const { ctx, eventBus } = createMockContext();
    const events = captureEmits(eventBus);

    registerFolderHandlers(ctx);
    const handler = getRegisteredHandler('folder:rename');
    await handler({}, 'sd-1', 'folder-1', 'Renamed');

    expect(events.some((e) => e.type === 'folder.renamed')).toBe(true);
    const renameEvent = events.find((e) => e.type === 'folder.renamed');
    expect(renameEvent).toMatchObject({
      source: 'local',
      item: { type: 'folder', id: 'folder-1' },
      payload: expect.objectContaining({ name: 'Renamed' }),
    });
  });

  it('emits folder.deleted on delete', async () => {
    const { ctx, eventBus } = createMockContext();
    const events = captureEmits(eventBus);

    registerFolderHandlers(ctx);
    const handler = getRegisteredHandler('folder:delete');
    await handler({}, 'sd-1', 'folder-1', 'simple');

    expect(events.some((e) => e.type === 'folder.deleted')).toBe(true);
  });

  it('emits folder.moved on move', async () => {
    const { ctx, eventBus } = createMockContext();
    const events = captureEmits(eventBus);

    registerFolderHandlers(ctx);
    const handler = getRegisteredHandler('folder:move');
    await handler({}, 'sd-1', 'folder-1', null);

    expect(events.some((e) => e.type === 'folder.moved')).toBe(true);
  });

  it('emits folder.reordered on reorder', async () => {
    const { ctx, eventBus } = createMockContext();
    const events = captureEmits(eventBus);

    registerFolderHandlers(ctx);
    const handler = getRegisteredHandler('folder:reorder');
    await handler({}, 'sd-1', 'folder-1', 2);

    expect(events.some((e) => e.type === 'folder.reordered')).toBe(true);
  });
});
