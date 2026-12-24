/**
 * Project IPC Handler — EventBus emit coverage tests
 *
 * Verifies that project mutations emit structured NotecoveEvents for the
 * Activity Log feature. Covers create/update/delete/restore and sub-mutations.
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

// Mock @notecove/shared generateBase32Id deterministically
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

function makeProject(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'proj-1',
    name: 'Test Project',
    slugPrefix: 'test',
    sdId: 'sd-1',
    deleted: false,
    purged: false,
    ...overrides,
  };
}

function createMockContext(): { ctx: HandlerContext; eventBus: EventBus } {
  const project = makeProject();

  const projectsDoc = {
    extractAllProjects: jest.fn().mockReturnValue([]),
    extractStates: jest.fn().mockReturnValue([]),
    extractTypes: jest.fn().mockReturnValue([]),
    extractBoards: jest.fn().mockReturnValue([]),
    createProject: jest.fn().mockReturnValue(project),
    updateProject: jest.fn(),
    deleteProject: jest.fn(),
    restoreProject: jest.fn(),
    addState: jest.fn(),
    updateState: jest.fn(),
    removeState: jest.fn(),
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

  const projectRepo = {
    isSlugPrefixAvailable: jest.fn().mockResolvedValue(true),
    getProject: jest.fn().mockResolvedValue(project),
    getStates: jest.fn().mockResolvedValue([{ id: 'state-new', name: 'New State', order: 0 }]),
    getTypes: jest.fn().mockResolvedValue([{ id: 'type-new', name: 'New Type', order: 0 }]),
  };

  const boardRepo = {
    getBoard: jest.fn().mockResolvedValue({ id: 'board-1', name: 'Board', columns: [] }),
  };

  const database = {
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
    getBoardRepository: jest.fn().mockReturnValue(boardRepo),
  };

  const crdtManager = {
    loadProjectsDoc: jest.fn().mockResolvedValue(projectsDoc),
    syncProjectsToCache: jest.fn().mockResolvedValue(undefined),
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

describe('project-handlers emit coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('emits project.created on create', async () => {
    const { ctx, eventBus } = createMockContext();
    const events = captureEmits(eventBus);

    registerProjectHandlers(ctx);
    const handler = getRegisteredHandler('project:create');
    await handler({}, { sdId: 'sd-1', name: 'Test Project', slugPrefix: 'test' });

    expect(events.some((e) => e.type === 'project.created')).toBe(true);
    const evt = events.find((e) => e.type === 'project.created');
    expect(evt).toMatchObject({
      source: 'local',
      item: { type: 'project', id: 'proj-1' },
      payload: expect.objectContaining({ sdId: 'sd-1' }),
    });
  });

  it('emits project.modified on update', async () => {
    const { ctx, eventBus } = createMockContext();
    const events = captureEmits(eventBus);

    registerProjectHandlers(ctx);
    const handler = getRegisteredHandler('project:update');
    await handler({}, 'proj-1', { name: 'Renamed' });

    expect(events.some((e) => e.type === 'project.modified')).toBe(true);
  });

  it('emits project.deleted on delete', async () => {
    const { ctx, eventBus } = createMockContext();
    const events = captureEmits(eventBus);

    registerProjectHandlers(ctx);
    const handler = getRegisteredHandler('project:delete');
    await handler({}, 'proj-1');

    expect(events.some((e) => e.type === 'project.deleted')).toBe(true);
  });

  it('emits project.state_added when adding a state', async () => {
    const { ctx, eventBus } = createMockContext();
    const events = captureEmits(eventBus);

    registerProjectHandlers(ctx);
    const handler = getRegisteredHandler('project:addState');
    await handler({}, 'proj-1', { id: 'state-new', name: 'New State', color: '#000' });

    expect(events.some((e) => e.type === 'project.state_added')).toBe(true);
  });

  it('emits project.board_added when adding a board', async () => {
    const { ctx, eventBus } = createMockContext();
    const events = captureEmits(eventBus);

    registerProjectHandlers(ctx);
    const handler = getRegisteredHandler('project:addBoard');
    await handler({}, 'proj-1', {
      id: 'board-1',
      name: 'New Board',
      boardType: 'state-based',
      columns: [],
    });

    expect(events.some((e) => e.type === 'project.board_added')).toBe(true);
  });
});
