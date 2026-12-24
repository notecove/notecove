/**
 * @jest-environment node
 *
 * Encrypt / decrypt / unfreeze a storage space over the CLI server (same operations as the UI).
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

const ops = { encrypt: jest.fn(), decrypt: jest.fn(), unfreeze: jest.fn() };
jest.mock('../../ipc/handlers/sd-operations-factory', () => ({
  createSdOperations: jest.fn(() => ops),
  createSdLockOperations: jest.fn(() => ({})),
  createSdEncryptionOperations: jest.fn(() => ({})),
}));
const monitor = {
  current: jest.fn(() => [{ sdId: 'a', name: 'Old', targetSdId: 'b', direction: 'encrypt' }]),
};
jest.mock('../../sd-migration-monitor', () => ({
  ...jest.requireActual('../../sd-migration-monitor'),
  getSdMigrationMonitor: () => monitor,
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH = { authorization: 'Bearer test-secret', 'content-type': 'application/json' };

describe('conversion endpoints', () => {
  let server: FastifyInstance;
  const broadcastToAll = jest.fn();

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    jest.clearAllMocks();
    server = await createCLIServer({ socketPath: testSocketPath(`sd-conv-${Date.now()}`) });
    await server.ready();
    setCLIServerContext({ database: {}, broadcastToAll } as unknown as HandlerContext);
  });
  afterEach(async () => {
    await server.close();
  });

  const post = (url: string, body?: unknown) =>
    server.inject({
      method: 'POST',
      url,
      headers: body === undefined ? { authorization: AUTH.authorization } : AUTH,
      ...(body !== undefined ? { payload: JSON.stringify(body) } : {}),
    });

  it('POST /encrypt returns the new id and recovery key', async () => {
    ops.encrypt.mockResolvedValue({ newSdId: 'n', recoveryKey: 'RK' });
    const res = await post('/cli/storage-dirs/a/encrypt', {
      targetPath: '/t',
      name: 'Enc',
      passphrase: 'a long passphrase',
      mode: 'password',
      localPassword: 'local-pass-1',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ newSdId: 'n', recoveryKey: 'RK' });
    expect(ops.encrypt).toHaveBeenCalledWith(
      expect.objectContaining({
        sdId: 'a',
        targetPath: '/t',
        name: 'Enc',
        passphrase: 'a long passphrase',
        mode: 'password',
        localPassword: 'local-pass-1',
      })
    );
    expect(broadcastToAll).toHaveBeenCalledWith('storage_dir.updated', {
      operation: 'create',
      sdId: 'n',
    });
  });

  it.each([
    [{ name: 'E', passphrase: 'a long passphrase' }, 'targetPath'],
    [{ targetPath: '/t', passphrase: 'a long passphrase' }, 'name'],
    [{ targetPath: '/t', name: 'E' }, 'passphrase'],
    [{ targetPath: '/t', name: 'E', passphrase: 'short' }, 'passphrase'],
    [{ targetPath: '/t', name: 'E', passphrase: 'a long passphrase', mode: 'x' }, 'mode'],
  ])('POST /encrypt rejects %j', async (body, field) => {
    const res = await post('/cli/storage-dirs/a/encrypt', body);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain(field);
    expect(ops.encrypt).not.toHaveBeenCalled();
  });

  it('POST /decrypt returns the new id', async () => {
    ops.decrypt.mockResolvedValue({ newSdId: 'n' });
    const res = await post('/cli/storage-dirs/a/decrypt', { targetPath: '/t', name: 'Plain' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ newSdId: 'n' });
    expect(broadcastToAll).toHaveBeenCalledWith('storage_dir.updated', {
      operation: 'create',
      sdId: 'n',
    });
  });

  it('POST /decrypt requires targetPath and name', async () => {
    expect((await post('/cli/storage-dirs/a/decrypt', { name: 'P' })).statusCode).toBe(400);
    expect((await post('/cli/storage-dirs/a/decrypt', { targetPath: '/t' })).statusCode).toBe(400);
  });

  it('POST /unfreeze lifts the freeze; unknown SD is 404', async () => {
    ops.unfreeze.mockResolvedValue(undefined);
    expect((await post('/cli/storage-dirs/a/unfreeze')).statusCode).toBe(200);
    expect(ops.unfreeze).toHaveBeenCalledWith('a');
    ops.unfreeze.mockRejectedValue(new Error('Storage directory not found: zzz'));
    expect((await post('/cli/storage-dirs/zzz/unfreeze')).statusCode).toBe(404);
  });

  it('conversion failures are 500 with the message', async () => {
    ops.decrypt.mockRejectedValue(new Error('target is not empty'));
    const res = await post('/cli/storage-dirs/a/decrypt', { targetPath: '/t', name: 'P' });
    expect(res.statusCode).toBe(500);
    expect(res.json().error).toContain('target is not empty');
  });

  it('GET /migrated lists frozen storage spaces and where they went', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/cli/storage-dirs/migrated',
      headers: { authorization: AUTH.authorization },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([{ sdId: 'a', name: 'Old', targetSdId: 'b', direction: 'encrypt' }]);
  });

  describe('GET /conversion-progress', () => {
    const progress = (id = 'a') =>
      server.inject({
        method: 'GET',
        url: `/cli/storage-dirs/${id}/conversion-progress`,
        headers: { authorization: AUTH.authorization },
      });

    it('is inactive when nothing is running', async () => {
      expect((await progress()).json()).toEqual({ active: false });
    });

    it.each([
      ['encrypt', 'encrypt', { targetPath: '/t', name: 'E', passphrase: 'a long passphrase' }],
      ['decrypt', 'decrypt', { targetPath: '/t', name: 'P' }],
    ])('reports %s progress while it runs, then clears', async (op, route, body) => {
      let finish: (v: unknown) => void = () => undefined;
      let report: (p: { filesCopied: number }) => void = () => undefined;
      ops[op as 'encrypt' | 'decrypt'].mockImplementation(
        (o: { onProgress: (p: { filesCopied: number }) => void }) => {
          report = o.onProgress;
          return new Promise((resolve) => (finish = resolve));
        }
      );
      const pending = post(`/cli/storage-dirs/a/${route}`, body);
      await new Promise((r) => setTimeout(r, 20));
      expect((await progress()).json()).toEqual({ active: true, operation: op, filesCopied: 0 });
      report({ filesCopied: 7 });
      expect((await progress()).json()).toEqual({ active: true, operation: op, filesCopied: 7 });
      expect((await progress('other')).json()).toEqual({ active: false });
      finish({ newSdId: 'n', recoveryKey: 'RK' });
      expect((await pending).statusCode).toBe(200);
      expect((await progress()).json()).toEqual({ active: false });
    });

    it('clears when the conversion fails', async () => {
      ops.decrypt.mockRejectedValue(new Error('boom'));
      await post('/cli/storage-dirs/a/decrypt', { targetPath: '/t', name: 'P' });
      expect((await progress()).json()).toEqual({ active: false });
    });
  });
});
