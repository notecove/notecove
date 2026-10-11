/**
 * @jest-environment node
 *
 * POST /cli/storage-dirs/encrypted — create an encrypted SD (same code path as the UI).
 * Requires SD admin access; the test secret grants it.
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

const createEncrypted = jest.fn();
jest.mock('../../ipc/handlers/sd-operations-factory', () => ({
  createSdOperations: jest.fn(() => ({ createEncrypted })),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';

const AUTH = { authorization: 'Bearer test-secret', 'content-type': 'application/json' };

describe('POST /cli/storage-dirs/encrypted', () => {
  let server: FastifyInstance;
  const broadcastToAll = jest.fn();

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    jest.clearAllMocks();
    server = await createCLIServer({ socketPath: `/tmp/test-sd-enc-${Date.now()}.sock` });
    await server.ready();
    setCLIServerContext({ database: {}, broadcastToAll } as unknown as HandlerContext);
  });

  afterEach(async () => {
    await server.close();
  });

  const post = (body: unknown) =>
    server.inject({
      method: 'POST',
      url: '/cli/storage-dirs/encrypted',
      headers: AUTH,
      body: JSON.stringify(body),
    });

  it('creates the encrypted SD and returns the recovery key once', async () => {
    createEncrypted.mockResolvedValue({
      sdId: 'sd1',
      path: '/v/Vault',
      recoveryKey: 'RK-1234',
      keyId: 'k',
      mode: 'passwordless',
    });
    const res = await post({ name: 'Vault', path: '/v/Vault', passphrase: 'correct horse' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      id: 'sd1',
      name: 'Vault',
      path: '/v/Vault',
      recoveryKey: 'RK-1234',
      mode: 'passwordless',
    });
    expect(createEncrypted).toHaveBeenCalledWith({
      name: 'Vault',
      path: '/v/Vault',
      passphrase: 'correct horse',
    });
    expect(broadcastToAll).toHaveBeenCalledWith('storage_dir.updated', {
      operation: 'create',
      sdId: 'sd1',
    });
  });

  it('forwards unlock mode and local password', async () => {
    createEncrypted.mockResolvedValue({
      sdId: 's',
      path: '/p',
      recoveryKey: 'r',
      keyId: 'k',
      mode: 'password',
    });
    await post({
      name: 'V',
      path: '/p',
      passphrase: 'pppppppp',
      mode: 'password',
      localPassword: 'lp',
    });
    expect(createEncrypted).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'password', localPassword: 'lp' })
    );
  });

  it.each([
    [{ path: '/p', passphrase: 'pppppppp' }, /name/],
    [{ name: 'V', passphrase: 'pppppppp' }, /path/],
    [{ name: 'V', path: '/p' }, /passphrase/],
    [{ name: 'V', path: '/p', passphrase: 'short' }, /8/],
    [{ name: 'V', path: '/p', passphrase: 'pppppppp', mode: 'bogus' }, /mode/],
    [{ name: 'V', path: '/p', passphrase: 'pppppppp', mode: 'password' }, /localPassword/],
  ])('rejects invalid input %j', async (body, msg) => {
    const res = await post(body);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(msg);
    expect(createEncrypted).not.toHaveBeenCalled();
  });

  it('reports operation errors', async () => {
    createEncrypted.mockRejectedValue(new Error('not empty'));
    const res = await post({ name: 'V', path: '/p', passphrase: 'pppppppp' });
    expect(res.statusCode).toBe(500);
    expect(res.json().error).toBe('not empty');
  });
});
