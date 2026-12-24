/**
 * @jest-environment node
 *
 * Lock state, unlock and lock of encrypted storage spaces over the CLI server (same operations
 * as the sidebar). Requires SD admin access; the test secret grants it.
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

const list = jest.fn();
const unlock = jest.fn();
const lock = jest.fn();
jest.mock('../../ipc/handlers/sd-operations-factory', () => ({
  createSdOperations: jest.fn(() => ({})),
  createSdLockOperations: jest.fn(() => ({ list, unlock, lock })),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { SdLockError } from '../../storage/sd-lock-operations';
import { testSocketPath } from './test-socket-path';

const AUTH = { authorization: 'Bearer test-secret', 'content-type': 'application/json' };

describe('lock endpoints', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    jest.clearAllMocks();
    server = await createCLIServer({ socketPath: testSocketPath(`sd-lock-${Date.now()}`) });
    await server.ready();
    setCLIServerContext({ database: {}, broadcastToAll: jest.fn() } as unknown as HandlerContext);
  });

  afterEach(async () => {
    await server.close();
  });

  const post = (url: string, body: unknown) =>
    server.inject({ method: 'POST', url, headers: AUTH, payload: JSON.stringify(body) });

  it('GET /cli/storage-dirs/lock-states lists encrypted storage spaces', async () => {
    list.mockResolvedValue([{ sdId: 'a', name: 'A', locked: true, mode: 'password' }]);
    const res = await server.inject({
      method: 'GET',
      url: '/cli/storage-dirs/lock-states',
      headers: AUTH,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      storageDirs: [{ sdId: 'a', name: 'A', locked: true, mode: 'password' }],
    });
  });

  it('unlocks with a passphrase', async () => {
    unlock.mockResolvedValue({ status: 'unlocked', mode: 'passwordless' });
    const res = await post('/cli/storage-dirs/a/unlock', {
      passphrase: 'pp',
      mode: 'passwordless',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'unlocked', mode: 'passwordless' });
    expect(unlock).toHaveBeenCalledWith('a', { passphrase: 'pp' }, { mode: 'passwordless' });
  });

  it('unlocks with a recovery key, setting a new local password', async () => {
    unlock.mockResolvedValue({ status: 'unlocked', mode: 'password' });
    await post('/cli/storage-dirs/a/unlock', {
      recoveryKey: 'RK',
      mode: 'password',
      newLocalPassword: 'lp',
    });
    expect(unlock).toHaveBeenCalledWith(
      'a',
      { recoveryKey: 'RK' },
      {
        mode: 'password',
        localPassword: 'lp',
      }
    );
  });

  it('unlocks with the local password', async () => {
    unlock.mockResolvedValue({ status: 'unlocked', mode: 'password' });
    await post('/cli/storage-dirs/a/unlock', { localPassword: 'lp' });
    expect(unlock).toHaveBeenCalledWith('a', { localPassword: 'lp' }, {});
  });

  it.each(['wrong-secret', 'not-synced', 'local-password-required', 'no-cached-key'])(
    'returns %s as 422',
    async (status) => {
      unlock.mockResolvedValue({ status });
      const res = await post('/cli/storage-dirs/a/unlock', { passphrase: 'pp' });
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ status });
    }
  );

  it.each([
    [{}, /passphrase, recoveryKey or localPassword/],
    [{ passphrase: 'x', mode: 'bogus' }, /mode/],
  ])('rejects invalid unlock input %j', async (body, msg) => {
    const res = await post('/cli/storage-dirs/a/unlock', body);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(msg);
  });

  it.each([
    ['not-found', 404],
    ['invalid', 400],
  ] as const)('maps %s to %i', async (kind, code) => {
    unlock.mockRejectedValue(new SdLockError(kind, 'nope'));
    const res = await post('/cli/storage-dirs/a/unlock', { passphrase: 'pp' });
    expect(res.statusCode).toBe(code);
  });

  it('locks', async () => {
    lock.mockResolvedValue({ status: 'locked' });
    const res = await post('/cli/storage-dirs/a/lock', {});
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'locked' });
  });

  it('answers 409 when the storage space is not lockable', async () => {
    lock.mockResolvedValue({ status: 'not-lockable' });
    const res = await post('/cli/storage-dirs/a/lock', {});
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ status: 'not-lockable' });
  });
});
