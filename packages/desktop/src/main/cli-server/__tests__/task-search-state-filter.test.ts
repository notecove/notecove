/**
 * @jest-environment node
 *
 * gh#120: `task search --state <unknown>` silently returned unfiltered
 * results instead of erroring, and `--state` without `--project` was
 * silently ignored for filtering purposes. These tests cover
 * GET /cli/tasks/search's --state handling (same bug as task list).
 *
 * Must use node environment (not jsdom) because light-my-request uses setImmediate.
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const PROJECT_ID = '00000000-0000-4000-a000-000000000020';

function buildMockContext() {
  const taskRepo = {
    searchTasks: jest.fn().mockResolvedValue([]),
  };

  const projectRepo = {
    listProjects: jest
      .fn()
      .mockResolvedValue([{ id: PROJECT_ID, slugPrefix: 'TEST', sdId: 'sd-1' }]),
    getStates: jest.fn().mockResolvedValue([
      { id: 'state-todo', name: 'To Do' },
      { id: 'state-doing', name: 'Doing' },
    ]),
    getTypes: jest.fn().mockResolvedValue([]),
  };

  const database = {
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue(projectRepo),
  };

  const ctx = {
    database,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, mocks: { taskRepo, projectRepo } };
}

describe('GET /cli/tasks/search — --state filtering', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`task-search-state-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns an error requiring --project when --state is given without --project', async () => {
    const { ctx, mocks } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/search?q=foo&state=Doing',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).not.toBe(200);
    const body = JSON.parse(res.body);
    expect(body.error).toContain('--project');
    expect(mocks.taskRepo.searchTasks).not.toHaveBeenCalled();
  });

  it('resolves --state against the given --project and filters by the resolved state ID', async () => {
    const { ctx, mocks } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/search?q=foo&projectSlugPrefix=TEST&state=Doing',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(mocks.taskRepo.searchTasks).toHaveBeenCalledWith(
      'foo',
      expect.objectContaining({ projectId: PROJECT_ID, stateId: 'state-doing' })
    );
  });

  it('returns a rich error naming valid states when --state does not resolve, instead of returning unfiltered results', async () => {
    const { ctx, mocks } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/tasks/search?q=foo&projectSlugPrefix=TEST&state=Bogus',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).not.toBe(200);
    const body = JSON.parse(res.body);
    expect(body.error).toContain('Bogus');
    expect(body.error).toContain('To Do');
    expect(body.error).toContain('Doing');
    expect(mocks.taskRepo.searchTasks).not.toHaveBeenCalled();
  });
});
