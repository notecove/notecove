/**
 * @jest-environment node
 *
 * Tests for SD management endpoints:
 *   POST   /cli/storage-dirs          — create a new SD
 *   PATCH  /cli/storage-dirs/:sdId    — rename an SD
 *   DELETE /cli/storage-dirs/:sdId    — remove an SD
 *
 * All three require --sd-admin scope (hasSdAdminAccess = true).
 * In test mode the test-secret grants unrestricted access, so the
 * hasSdAdminAccess check passes automatically.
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

function buildMockContext(
  opts: {
    allSds?: StorageDirCache[];
  } = {}
) {
  const { allSds = [] } = opts;

  const database = {
    getAllStorageDirs: jest.fn().mockResolvedValue(allSds),
    createStorageDir: jest.fn().mockResolvedValue(undefined),
    updateStorageDirName: jest.fn().mockResolvedValue(undefined),
    deleteStorageDir: jest.fn().mockResolvedValue(undefined),
    getProjectRepository: jest.fn().mockReturnValue({
      listProjects: jest.fn().mockResolvedValue([]),
    }),
    getSmartFolderRepository: jest.fn().mockReturnValue({
      getSmartFoldersBySd: jest.fn().mockResolvedValue([]),
    }),
  };

  const ctx = {
    database,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    onStorageDirCreated: jest.fn().mockResolvedValue(undefined),
    onStorageDirDeleted: jest.fn().mockResolvedValue(undefined),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, database };
}

describe('SD management endpoints', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`sd-mgmt-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe('POST /cli/storage-dirs — create SD', () => {
    it('creates a new SD and returns its id and name', async () => {
      const { ctx, database } = buildMockContext();
      setCLIServerContext(ctx);

      // Mock migrateAndGetSdId - it's dynamically imported so we need to intercept
      // The endpoint uses the sdId from body (CLI-provided) for tests
      const res = await server.inject({
        method: 'POST',
        url: '/cli/storage-dirs',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'My SD', path: '/tmp/my-sd', sdId: 'sd-new-123' }),
      });

      expect(res.statusCode).toBe(201);
      const body = JSON.parse(res.body) as { id: string; name: string };
      expect(body.id).toBe('sd-new-123');
      expect(body.name).toBe('My SD');
      expect(database.createStorageDir).toHaveBeenCalledWith('sd-new-123', 'My SD', '/tmp/my-sd');
    });

    it('returns 400 when name is missing', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/storage-dirs',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ path: '/tmp/my-sd', sdId: 'sd-123' }),
      });

      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when path is missing', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/storage-dirs',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'My SD', sdId: 'sd-123' }),
      });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('PATCH /cli/storage-dirs/:sdId — rename SD', () => {
    it('renames an existing SD', async () => {
      const sd = makeStorageDir('sd-1', 'Old Name', '/path/sd1');
      const { ctx, database } = buildMockContext({ allSds: [sd] });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/storage-dirs/sd-1',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'New Name' }),
      });

      expect(res.statusCode).toBe(200);
      expect(database.updateStorageDirName).toHaveBeenCalledWith('sd-1', 'New Name');
    });

    it('returns 404 when SD does not exist', async () => {
      const { ctx } = buildMockContext({ allSds: [] });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/storage-dirs/sd-nonexistent',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'New Name' }),
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns 400 when name is missing', async () => {
      const sd = makeStorageDir('sd-1', 'Old Name', '/path/sd1');
      const { ctx } = buildMockContext({ allSds: [sd] });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'PATCH',
        url: '/cli/storage-dirs/sd-1',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('DELETE /cli/storage-dirs/:sdId — remove SD', () => {
    it('removes an existing SD', async () => {
      const sd = makeStorageDir('sd-1', 'My SD', '/path/sd1');
      const { ctx, database } = buildMockContext({ allSds: [sd] });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'DELETE',
        url: '/cli/storage-dirs/sd-1',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ force: true }),
      });

      expect(res.statusCode).toBe(200);
      expect(database.deleteStorageDir).toHaveBeenCalledWith('sd-1');
    });

    it('returns 404 when SD does not exist', async () => {
      const { ctx } = buildMockContext({ allSds: [] });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'DELETE',
        url: '/cli/storage-dirs/sd-nonexistent',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ force: true }),
      });

      expect(res.statusCode).toBe(404);
    });

    it('returns 400 without --force flag', async () => {
      const sd = makeStorageDir('sd-1', 'My SD', '/path/sd1');
      const { ctx } = buildMockContext({ allSds: [sd] });
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'DELETE',
        url: '/cli/storage-dirs/sd-1',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });

      expect(res.statusCode).toBe(400);
      const body = JSON.parse(res.body) as { error: string };
      expect(body.error).toMatch(/--force/i);
    });
  });
});
