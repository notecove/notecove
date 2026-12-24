/**
 * @jest-environment node
 *
 * Tests for:
 *   DELETE /cli/projects/:slugPrefix  (archive — soft delete)
 *   POST   /cli/projects/:slugPrefix/restore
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
  return {
    id,
    name: `Project ${slugPrefix}`,
    slugPrefix,
    sdId,
    description: null,
    defaultFolderId: null,
    deleted: false,
    purged: false,
    order: 3,
    created: 1000,
    modified: 2000,
    stateCount: 0,
    typeCount: 0,
    taskCount: 0,
    activeTaskCount: 0,
    fieldVisibility: {
      slug: true,
      typeBadge: true,
      tags: true,
      folderPath: true,
      priority: true,
      modifiedTime: true,
      relationships: true,
      discussion: true,
      assignee: true,
    },
  };
}

function buildMockContext(projects: ReturnType<typeof makeProject>[] = []) {
  const mockProjectsDoc = {
    deleteProject: jest.fn(),
    restoreProject: jest.fn(),
    getProject: jest.fn().mockImplementation((id: string) => {
      const p = projects.find((p) => p.id === id);
      if (!p) return undefined;
      return { metadata: p };
    }),
  };

  const projectRepo = {
    listProjects: jest.fn().mockResolvedValue(projects),
    getProject: jest
      .fn()
      .mockImplementation((id: string) =>
        Promise.resolve(projects.find((p) => p.id === id) ?? null)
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

describe('DELETE /cli/projects/:slugPrefix — archive', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`project-archive-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('archives a project via CRDT soft delete and returns the updated project', async () => {
    const project = makeProject('proj-1', 'TEST');
    const { ctx, mockProjectsDoc, crdtManager, projectRepo } = buildMockContext([project]);
    // After archive, listProjects returns the project with deleted: true
    projectRepo.listProjects.mockResolvedValue([{ ...project, deleted: true }]);
    projectRepo.getProject.mockResolvedValue({ ...project, deleted: true });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'DELETE',
      url: '/cli/projects/TEST',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(crdtManager.loadProjectsDoc).toHaveBeenCalledWith('sd-1');
    expect(mockProjectsDoc.deleteProject).toHaveBeenCalledWith('proj-1');
    expect(crdtManager.syncProjectsToCache).toHaveBeenCalledWith('sd-1');
    const body = JSON.parse(res.body) as { deleted: boolean };
    expect(body.deleted).toBe(true);
    expect(body).not.toHaveProperty('purged');
    expect(body).not.toHaveProperty('order');
    expect(body).toHaveProperty('fieldVisibility');
  });

  it('returns 404 when project not found', async () => {
    const { ctx } = buildMockContext([]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'DELETE',
      url: '/cli/projects/NONEXISTENT',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(404);
  });

  it('broadcasts project:deleted after archiving', async () => {
    const project = makeProject('proj-1', 'TEST');
    const { ctx } = buildMockContext([project]);
    setCLIServerContext(ctx);

    await server.inject({
      method: 'DELETE',
      url: '/cli/projects/TEST',
      headers: { authorization: AUTH_HEADER },
    });

    expect((ctx as unknown as { broadcastToAll: jest.Mock }).broadcastToAll).toHaveBeenCalledWith(
      'project.deleted',
      expect.objectContaining({ projectId: 'proj-1' })
    );
  });
});

describe('POST /cli/projects/:slugPrefix/restore', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`project-restore-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('restores an archived project via CRDT and returns the updated project', async () => {
    const project = makeProject('proj-1', 'TEST');
    const { ctx, mockProjectsDoc, crdtManager, projectRepo } = buildMockContext([project]);
    projectRepo.getProject.mockResolvedValue({ ...project, deleted: false });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/projects/TEST/restore',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(crdtManager.loadProjectsDoc).toHaveBeenCalledWith('sd-1');
    expect(mockProjectsDoc.restoreProject).toHaveBeenCalledWith('proj-1');
    expect(crdtManager.syncProjectsToCache).toHaveBeenCalledWith('sd-1');
    const body = JSON.parse(res.body) as { deleted: boolean };
    expect(body.deleted).toBe(false);
    expect(body).not.toHaveProperty('purged');
    expect(body).not.toHaveProperty('order');
    expect(body).toHaveProperty('fieldVisibility');
  });

  it('returns 404 when project not found', async () => {
    const { ctx } = buildMockContext([]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/projects/NONEXISTENT/restore',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns 422 when project is purged and cannot be restored', async () => {
    const project = makeProject('proj-1', 'TEST');
    const { ctx, mockProjectsDoc } = buildMockContext([project]);
    mockProjectsDoc.restoreProject.mockImplementation(() => {
      throw new Error('Cannot restore a purged project');
    });
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/projects/TEST/restore',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(422);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toMatch(/purged/i);
  });

  it('broadcasts project:restored after restoring', async () => {
    const project = makeProject('proj-1', 'TEST');
    const { ctx } = buildMockContext([project]);
    setCLIServerContext(ctx);

    await server.inject({
      method: 'POST',
      url: '/cli/projects/TEST/restore',
      headers: { authorization: AUTH_HEADER },
    });

    expect((ctx as unknown as { broadcastToAll: jest.Mock }).broadcastToAll).toHaveBeenCalledWith(
      'project.modified',
      expect.objectContaining({ projectId: 'proj-1' })
    );
  });
});
