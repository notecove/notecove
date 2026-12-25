/**
 * @jest-environment node
 *
 * RED tests for CLAU-df2: GET /cli/storage-dirs must expose per-SD encrypted/locked
 * status so the macOS companion app can decide which items are eligible for Spotlight
 * indexing (per Plan Questions 2, Q10: encrypted/locked SDs are excluded by default).
 *
 * `encrypted` comes straight off `StorageDirCache.encrypted`; `locked` is only
 * meaningful for encrypted SDs and is resolved via `HandlerContext.sdLifecycle.isLocked`.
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

function makeStorageDir(
  id: string,
  name: string,
  path: string,
  encrypted = false
): StorageDirCache {
  return { id, name, path, uuid: null, created: 1000, isActive: false, encrypted };
}

function buildMockContext(allSds: StorageDirCache[], lockedIds: string[] = []) {
  const database = {
    getAllStorageDirs: jest.fn().mockResolvedValue(allSds),
  };

  const sdLifecycle = {
    isLocked: jest.fn((sdId: string) => lockedIds.includes(sdId)),
  };

  const ctx = {
    database,
    sdLifecycle,
    crdtManager: {},
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, database, sdLifecycle };
}

describe('GET /cli/storage-dirs — encrypted/locked status', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`storage-dirs-enc-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('reports encrypted: false, locked: false for a plaintext SD', async () => {
    const sds = [makeStorageDir('sd-plain', 'Plain', '/path/plain', false)];
    const { ctx } = buildMockContext(sds);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/storage-dirs',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { id: string; encrypted: boolean; locked: boolean }[];
    expect(body[0]).toMatchObject({ id: 'sd-plain', encrypted: false, locked: false });
  });

  it('reports encrypted: true, locked: true for a locked encrypted SD', async () => {
    const sds = [makeStorageDir('sd-locked', 'Locked', '/path/locked', true)];
    const { ctx, sdLifecycle } = buildMockContext(sds, ['sd-locked']);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/storage-dirs',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { id: string; encrypted: boolean; locked: boolean }[];
    expect(body[0]).toMatchObject({ id: 'sd-locked', encrypted: true, locked: true });
    expect(sdLifecycle.isLocked).toHaveBeenCalledWith('sd-locked');
  });

  it('reports encrypted: true, locked: false for an unlocked encrypted SD', async () => {
    const sds = [makeStorageDir('sd-unlocked', 'Unlocked', '/path/unlocked', true)];
    const { ctx } = buildMockContext(sds, []);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/storage-dirs',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { id: string; encrypted: boolean; locked: boolean }[];
    expect(body[0]).toMatchObject({ id: 'sd-unlocked', encrypted: true, locked: false });
  });

  it('mixes plaintext and encrypted SDs correctly in one response', async () => {
    const sds = [
      makeStorageDir('sd-a', 'A', '/path/a', false),
      makeStorageDir('sd-b', 'B', '/path/b', true),
    ];
    const { ctx } = buildMockContext(sds, ['sd-b']);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/storage-dirs',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { id: string; encrypted: boolean; locked: boolean }[];
    expect(body.find((sd) => sd.id === 'sd-a')).toMatchObject({ encrypted: false, locked: false });
    expect(body.find((sd) => sd.id === 'sd-b')).toMatchObject({ encrypted: true, locked: true });
  });
});
