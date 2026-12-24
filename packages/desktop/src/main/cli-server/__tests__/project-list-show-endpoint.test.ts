/**
 * @jest-environment node
 *
 * Regression tests for:
 *   GET /cli/projects
 *   GET /cli/projects/:slugPrefix
 *
 * Both used to return a raw spread of the desktop ProjectCache/Project row,
 * leaking internal-only `purged`/`order` fields into the public CLI API (the
 * same raw-row-spread bug class as gh#118). They now go through
 * `toProjectResponse()` (see ../project-response.ts).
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

const fieldVisibility = {
  slug: true,
  typeBadge: true,
  tags: true,
  folderPath: true,
  priority: true,
  modifiedTime: true,
  relationships: true,
  discussion: true,
  assignee: false,
};

function makeProjectCache(id: string, slugPrefix: string) {
  return {
    id,
    name: `Project ${slugPrefix}`,
    slugPrefix,
    sdId: 'sd-1',
    description: null,
    defaultFolderId: null,
    deleted: false,
    purged: false,
    order: 7,
    created: 1000,
    modified: 2000,
    stateCount: 0,
    typeCount: 0,
    taskCount: 0,
    activeTaskCount: 0,
    fieldVisibility,
  };
}

function buildContext(projects: ReturnType<typeof makeProjectCache>[]) {
  const projectRepo = {
    listProjects: jest.fn().mockResolvedValue(projects),
    getStates: jest.fn().mockResolvedValue([]),
    getTypes: jest.fn().mockResolvedValue([]),
  };

  const crdtManager = {
    loadProjectsDoc: jest.fn().mockResolvedValue({
      extractBoards: jest.fn().mockReturnValue([]),
    }),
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

  return ctx;
}

describe('GET /cli/projects and /cli/projects/:slugPrefix', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`project-list-show-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('list never leaks purged/order and includes fieldVisibility', async () => {
    const ctx = buildContext([makeProjectCache('p1', 'TEST')]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/projects',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const [project] = res.json();
    expect(project).not.toHaveProperty('purged');
    expect(project).not.toHaveProperty('order');
    expect(project.fieldVisibility).toEqual(fieldVisibility);
    expect(project).not.toHaveProperty('states');
    expect(project).not.toHaveProperty('types');
  });

  it('show never leaks purged/order and includes fieldVisibility alongside states/types/boards', async () => {
    const ctx = buildContext([makeProjectCache('p1', 'TEST')]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/projects/TEST',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const project = res.json();
    expect(project).not.toHaveProperty('purged');
    expect(project).not.toHaveProperty('order');
    expect(project.fieldVisibility).toEqual(fieldVisibility);
    expect(project.states).toEqual([]);
    expect(project.types).toEqual([]);
    expect(project.boards).toEqual([]);
  });
});
