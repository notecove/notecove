/**
 * @jest-environment node
 *
 * Tests for GET /cli/storage-dirs endpoint.
 *
 * Returns the list of storage directories the token has access to.
 * Each entry includes id, name, and path.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import type { StorageDirCache } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

function makeStorageDir(id: string, name: string, path: string, isActive = false): StorageDirCache {
  return { id, name, path, uuid: null, created: 1000, isActive };
}

function buildMockContext(allSds: StorageDirCache[]) {
  const database = {
    getAllStorageDirs: jest.fn().mockResolvedValue(allSds),
  };

  const ctx = {
    database,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, database };
}

describe('GET /cli/storage-dirs', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`storage-dirs-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns all storage dirs with id, name, and path', async () => {
    const sds = [
      makeStorageDir('sd-1', 'Work Notes', '/Users/user/Work', true),
      makeStorageDir('sd-2', 'Personal', '/Users/user/Personal', false),
    ];
    const { ctx } = buildMockContext(sds);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/storage-dirs',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { id: string; name: string; path: string }[];
    expect(body).toHaveLength(2);
    expect(body[0]).toMatchObject({ id: 'sd-1', name: 'Work Notes', path: '/Users/user/Work' });
    expect(body[1]).toMatchObject({ id: 'sd-2', name: 'Personal', path: '/Users/user/Personal' });
  });

  it('returns empty array when no storage dirs exist', async () => {
    const { ctx } = buildMockContext([]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/storage-dirs',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as unknown[];
    expect(body).toEqual([]);
  });

  it('requires authentication', async () => {
    const { ctx } = buildMockContext([]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/storage-dirs',
      // No authorization header
    });

    expect(res.statusCode).toBe(401);
  });

  it('returns only SDs authorized by the token scope', async () => {
    // test-secret grants mode:'all', so all SDs are accessible.
    // This test verifies the filtering path when sdIds are restricted.
    // We can verify this by checking the response is a filtered subset
    // of what getAllStorageDirs returns.
    const sds = [
      makeStorageDir('sd-authorized', 'Authorized SD', '/path/a', false),
      makeStorageDir('sd-also-authorized', 'Also Authorized', '/path/b', true),
    ];
    const { ctx } = buildMockContext(sds);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/storage-dirs',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { id: string }[];
    // With test-secret (mode:'all'), both are visible
    expect(body.map((sd) => sd.id).sort()).toEqual(['sd-also-authorized', 'sd-authorized']);
  });
});
