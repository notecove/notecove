/**
 * @jest-environment node
 *
 * Regression test for:
 *   POST /cli/projects  (create)
 *
 * Its success-path fallback used to return the raw CRDT `Project`/cached
 * `ProjectCache` row directly, leaking internal-only `purged`/`order` fields
 * into the public CLI API (the same raw-row-spread bug class as gh#118).
 * It now goes through `toProjectResponse()` on every path, including the
 * `cached` lookup miss fallback (see ../project-response.ts).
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

function buildContext() {
  const createdProject = {
    id: 'proj-1',
    name: 'My Project',
    slugPrefix: 'MYPROJ',
    sdId: 'sd-1',
    description: null,
    defaultFolderId: null,
    deleted: false,
    purged: false,
    order: 5,
    created: 1000,
    modified: 1000,
  };

  const projectsDoc = {
    createProject: jest.fn().mockReturnValue(createdProject),
    extractStates: jest.fn().mockReturnValue([]),
    extractTypes: jest.fn().mockReturnValue([]),
    addBoard: jest.fn(),
  };

  const projectRepo = {
    listProjects: jest.fn().mockResolvedValue([]),
    // Simulate the cache-lookup-miss fallback path so the fallback object
    // (built from the raw CRDT `Project`) is what actually gets returned.
    getProject: jest.fn().mockResolvedValue(null),
  };

  const crdtManager = {
    loadProjectsDoc: jest.fn().mockResolvedValue(projectsDoc),
    syncProjectsToCache: jest.fn().mockResolvedValue(undefined),
  };

  const database = {
    getAllStorageDirs: jest.fn().mockResolvedValue([{ id: 'sd-1' }]),
    getStorageDir: jest.fn().mockResolvedValue({ id: 'sd-1' }),
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, projectsDoc, projectRepo };
}

describe('POST /cli/projects — create', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`project-create-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('never leaks purged/order, even on the cache-lookup-miss fallback path', async () => {
    const { ctx } = buildContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: '/cli/projects',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: { name: 'My Project', slugPrefix: 'MYPROJ' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).not.toHaveProperty('purged');
    expect(body).not.toHaveProperty('order');
    expect(body).toHaveProperty('fieldVisibility');
    expect(body.slugPrefix).toBe('MYPROJ');
  });
});
