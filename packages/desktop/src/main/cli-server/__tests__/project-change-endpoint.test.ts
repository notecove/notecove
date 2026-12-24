/**
 * @jest-environment node
 *
 * Tests for PATCH /cli/projects/:slugPrefix (project change endpoint).
 *
 * Supports state and type CRUD operations via an `operation` field in the body.
 * All mutations go through the ProjectsDoc CRDT layer (not direct SQL).
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

function makeProject(id: string, slugPrefix: string, sdId = 'sd-1') {
  return { id, name: `Project ${slugPrefix}`, slugPrefix, sdId, defaultFolderId: null };
}

function buildMockContext(projects: ReturnType<typeof makeProject>[] = []) {
  const mockProjectsDoc = {
    addState: jest.fn(),
    updateState: jest.fn(),
    removeState: jest.fn(),
    extractStates: jest.fn().mockReturnValue([]),
    addType: jest.fn(),
    updateType: jest.fn(),
    removeType: jest.fn(),
    extractTypes: jest.fn().mockReturnValue([]),
  };

  const projectRepo = {
    getProject: jest
      .fn()
      .mockImplementation((id: string) =>
        Promise.resolve(projects.find((p) => p.id === id) ?? null)
      ),
    listProjects: jest.fn().mockResolvedValue(projects),
    getProjectBySlug: jest
      .fn()
      .mockImplementation((slug: string) =>
        Promise.resolve(
          projects.find((p) => p.slugPrefix.toLowerCase() === slug.toLowerCase()) ?? null
        )
      ),
    getStates: jest.fn().mockResolvedValue([]),
    getTypes: jest.fn().mockResolvedValue([]),
  };

  const crdtManager = {
    loadProjectsDoc: jest.fn().mockResolvedValue(mockProjectsDoc),
    syncProjectsToCache: jest.fn().mockResolvedValue(undefined),
  };

  const database = {
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, projectRepo, crdtManager, mockProjectsDoc };
}

describe('PATCH /cli/projects/:slugPrefix — project change', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`project-change-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe('renderer broadcast (GH #46)', () => {
    it.each([
      ['addState', { state: { id: 's1', name: 'Review', color: '#8B5CF6', isTerminal: false } }],
      ['addType', { type: { id: 't1', name: 'Bug' } }],
      ['removeState', { stateId: 's1' }],
      ['removeType', { typeId: 't1' }],
    ])('%s broadcasts project.modified with the project object', async (operation, extra) => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx } = buildMockContext([project]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ operation, ...extra }),
      });

      expect(res.statusCode).toBe(200);
      expect(ctx.broadcastToAll).toHaveBeenCalledWith(
        'project.modified',
        expect.objectContaining({
          project: expect.objectContaining({ id: 'proj-1' }),
          sdId: 'sd-1',
        })
      );
    });
  });

  describe('addState operation', () => {
    it('adds a new state to a project via CRDT', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc, crdtManager } = buildMockContext([project]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'addState',
          state: { id: 'state-review', name: 'In Review', color: '#8B5CF6', isTerminal: false },
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(crdtManager.loadProjectsDoc).toHaveBeenCalledWith('sd-1');
      expect(mockProjectsDoc.addState).toHaveBeenCalledWith(
        'proj-1',
        expect.objectContaining({ id: 'state-review', name: 'In Review', color: '#8B5CF6' })
      );
      expect(crdtManager.syncProjectsToCache).toHaveBeenCalledWith('sd-1');
    });

    it('returns 404 when project not found', async () => {
      const { ctx } = buildMockContext([]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/NONEXISTENT',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'addState',
          state: { id: 'state-1', name: 'New', color: '#000', isTerminal: false },
        }),
      });

      expect(res.statusCode).toBe(404);
    });
  });

  describe('updateState operation', () => {
    it('updates a state via CRDT', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc, crdtManager } = buildMockContext([project]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'updateState',
          stateId: 'state-1',
          updates: { name: 'Updated Name', color: '#FF0000' },
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.updateState).toHaveBeenCalledWith('proj-1', 'state-1', {
        name: 'Updated Name',
        color: '#FF0000',
      });
      expect(crdtManager.syncProjectsToCache).toHaveBeenCalledWith('sd-1');
    });
  });

  describe('removeState operation', () => {
    it('removes a state via CRDT', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc, crdtManager } = buildMockContext([project]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'removeState',
          stateId: 'state-to-remove',
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.removeState).toHaveBeenCalledWith('proj-1', 'state-to-remove');
      expect(crdtManager.syncProjectsToCache).toHaveBeenCalledWith('sd-1');
    });
  });

  describe('addType operation', () => {
    it('adds a new type via CRDT', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc, crdtManager } = buildMockContext([project]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'addType',
          type: { id: 'type-bug', name: 'Bug', icon: '🐛' },
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.addType).toHaveBeenCalledWith(
        'proj-1',
        expect.objectContaining({ id: 'type-bug', name: 'Bug', icon: '🐛' })
      );
      expect(crdtManager.syncProjectsToCache).toHaveBeenCalledWith('sd-1');
    });
  });

  describe('updateType operation', () => {
    it('updates a type via CRDT', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc, crdtManager } = buildMockContext([project]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'updateType',
          typeId: 'type-1',
          updates: { name: 'Feature', icon: '✨' },
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.updateType).toHaveBeenCalledWith('proj-1', 'type-1', {
        name: 'Feature',
        icon: '✨',
      });
      expect(crdtManager.syncProjectsToCache).toHaveBeenCalledWith('sd-1');
    });
  });

  describe('removeType operation', () => {
    it('removes a type via CRDT', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc, crdtManager } = buildMockContext([project]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'removeType',
          typeId: 'type-to-remove',
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.removeType).toHaveBeenCalledWith('proj-1', 'type-to-remove');
      expect(crdtManager.syncProjectsToCache).toHaveBeenCalledWith('sd-1');
    });
  });

  describe('ordering', () => {
    it('addState auto-appends order when no order specified', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc } = buildMockContext([project]);
      // Existing states have orders 0 and 5
      mockProjectsDoc.extractStates.mockReturnValue([
        { id: 's1', name: 'Todo', color: '#000', isTerminal: false, order: 0 },
        { id: 's2', name: 'Done', color: '#0f0', isTerminal: true, order: 5 },
      ]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'addState',
          state: { id: 'state-new', name: 'In Review', color: '#8B5CF6', isTerminal: false },
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.addState).toHaveBeenCalledWith(
        'proj-1',
        expect.objectContaining({ id: 'state-new', order: 6 })
      );
    });

    it('addState uses explicit order when provided', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc } = buildMockContext([project]);
      mockProjectsDoc.extractStates.mockReturnValue([
        { id: 's1', name: 'Todo', color: '#000', isTerminal: false, order: 0 },
        { id: 's2', name: 'Done', color: '#0f0', isTerminal: true, order: 5 },
      ]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'addState',
          state: {
            id: 'state-new',
            name: 'In Review',
            color: '#8B5CF6',
            isTerminal: false,
            order: 1,
          },
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.addState).toHaveBeenCalledWith(
        'proj-1',
        expect.objectContaining({ id: 'state-new', order: 1 })
      );
    });

    it('updateState can reorder a state', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc } = buildMockContext([project]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'updateState',
          stateId: 'state-1',
          updates: { order: 2 },
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.updateState).toHaveBeenCalledWith('proj-1', 'state-1', { order: 2 });
    });

    it('addType auto-appends order when no order specified', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc } = buildMockContext([project]);
      mockProjectsDoc.extractTypes.mockReturnValue([
        { id: 't1', name: 'Bug', order: 0 },
        { id: 't2', name: 'Feature', order: 3 },
      ]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'addType',
          type: { id: 'type-chore', name: 'Chore' },
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.addType).toHaveBeenCalledWith(
        'proj-1',
        expect.objectContaining({ id: 'type-chore', order: 4 })
      );
    });

    it('addType uses explicit order when provided', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc } = buildMockContext([project]);
      mockProjectsDoc.extractTypes.mockReturnValue([
        { id: 't1', name: 'Bug', order: 0 },
        { id: 't2', name: 'Feature', order: 3 },
      ]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'addType',
          type: { id: 'type-chore', name: 'Chore', order: 1 },
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.addType).toHaveBeenCalledWith(
        'proj-1',
        expect.objectContaining({ id: 'type-chore', order: 1 })
      );
    });

    it('updateType can reorder a type', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx, mockProjectsDoc } = buildMockContext([project]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          operation: 'updateType',
          typeId: 'type-1',
          updates: { order: 0 },
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(mockProjectsDoc.updateType).toHaveBeenCalledWith('proj-1', 'type-1', { order: 0 });
    });
  });

  describe('unknown operation', () => {
    it('returns 400 for unknown operation', async () => {
      const project = makeProject('proj-1', 'TEST');
      const { ctx } = buildMockContext([project]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/projects/TEST',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ operation: 'unknownOp' }),
      });

      expect(res.statusCode).toBe(400);
    });
  });
});
