/**
 * Project IPC Handler — Reorder persistence tests
 *
 * Verifies that handleReorderProjects explicitly persists the CRDT to disk
 * (awaited) in addition to syncing SQLite, so the order survives app restarts.
 */

import * as Y from 'yjs';
import type { HandlerContext } from '../types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

jest.mock('@notecove/shared', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@notecove/shared');
  return {
    ...actual,
    generateBase32Id: jest.fn().mockReturnValue('gen-id-1'),
  };
});

import { ipcMain } from 'electron';
import { registerProjectHandlers } from '../project-handlers';

function getRegisteredHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const match = calls.find((call: unknown[]) => call[0] === channel);
  if (!match) throw new Error(`No handler registered for channel: ${channel}`);
  return match[1] as (...args: unknown[]) => Promise<unknown>;
}

function createMockContext(overrides: Partial<{ persistProjectsToDisk: jest.Mock }> = {}): {
  ctx: HandlerContext;
  persistProjectsToDisk: jest.Mock;
  syncProjectsToCache: jest.Mock;
} {
  const projectsDoc = {
    doc: new Y.Doc(),
    extractAllProjects: jest.fn().mockReturnValue([]),
    extractStates: jest.fn().mockReturnValue([]),
    extractTypes: jest.fn().mockReturnValue([]),
    extractBoards: jest.fn().mockReturnValue([]),
    createProject: jest.fn().mockReturnValue({ id: 'proj-1' }),
    updateProject: jest.fn(),
    deleteProject: jest.fn(),
    restoreProject: jest.fn(),
    addState: jest.fn(),
    updateState: jest.fn(),
    removeState: jest.fn(),
    reorderProjects: jest.fn(),
    addType: jest.fn(),
    updateType: jest.fn(),
    removeType: jest.fn(),
    addBoard: jest.fn(),
    updateBoard: jest.fn(),
    removeBoard: jest.fn(),
    addColumn: jest.fn(),
    updateColumn: jest.fn(),
    removeColumn: jest.fn(),
  };

  const persistProjectsToDisk =
    overrides.persistProjectsToDisk ?? jest.fn().mockResolvedValue(undefined);
  const syncProjectsToCache = jest.fn().mockResolvedValue(undefined);

  const crdtManager = {
    loadProjectsDoc: jest.fn().mockResolvedValue(projectsDoc),
    syncProjectsToCache,
    persistProjectsToDisk,
  };

  const projectRepo = {
    isSlugPrefixAvailable: jest.fn().mockResolvedValue(true),
    getProject: jest.fn().mockResolvedValue({ id: 'proj-1' }),
    getStates: jest.fn().mockResolvedValue([]),
    getTypes: jest.fn().mockResolvedValue([]),
    listProjects: jest.fn().mockResolvedValue([]),
  };

  const database = {
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
    getBoardRepository: jest.fn().mockReturnValue({ getBoard: jest.fn() }),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
    eventBus: { emit: jest.fn(), on: jest.fn() },
  } as unknown as HandlerContext;

  return { ctx, persistProjectsToDisk, syncProjectsToCache };
}

describe('handleReorderProjects — disk persistence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('calls persistProjectsToDisk with the sdId', async () => {
    const { ctx, persistProjectsToDisk } = createMockContext();
    registerProjectHandlers(ctx);
    const handler = getRegisteredHandler('project:reorder');

    await handler({}, 'sd-1', ['proj-2', 'proj-1']);

    expect(persistProjectsToDisk).toHaveBeenCalledWith('sd-1', expect.any(Uint8Array));
  });

  it('calls syncProjectsToCache with the sdId', async () => {
    const { ctx, syncProjectsToCache } = createMockContext();
    registerProjectHandlers(ctx);
    const handler = getRegisteredHandler('project:reorder');

    await handler({}, 'sd-1', ['proj-2', 'proj-1']);

    expect(syncProjectsToCache).toHaveBeenCalledWith('sd-1');
  });

  it('calls persistProjectsToDisk before syncProjectsToCache', async () => {
    const callOrder: string[] = [];
    const persistProjectsToDisk = jest.fn().mockImplementation(() => {
      callOrder.push('persist');
      return Promise.resolve();
    });
    const { ctx, syncProjectsToCache } = createMockContext({ persistProjectsToDisk });
    syncProjectsToCache.mockImplementation(() => {
      callOrder.push('sync');
      return Promise.resolve();
    });

    registerProjectHandlers(ctx);
    const handler = getRegisteredHandler('project:reorder');

    await handler({}, 'sd-1', ['proj-2', 'proj-1']);

    expect(callOrder).toEqual(['persist', 'sync']);
  });
});
