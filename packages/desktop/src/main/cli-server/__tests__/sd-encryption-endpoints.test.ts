/**
 * @jest-environment node
 *
 * Per-SD encryption settings over the CLI server (same operations as Settings → Storage).
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

const settingStore = new Map<string, string>();
const ops = {
  details: jest.fn(),
  setUnlockMode: jest.fn(),
  changeLocalPassword: jest.fn(),
  changePassphrase: jest.fn(),
  removeSlot: jest.fn(),
};
jest.mock('../../ipc/handlers/sd-operations-factory', () => ({
  createSdOperations: jest.fn(() => ({})),
  createSdLockOperations: jest.fn(() => ({})),
  createSdEncryptionOperations: jest.fn(() => ops),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { SdLockError } from '../../storage/sd-lock-operations';
import { testSocketPath } from './test-socket-path';

const AUTH = { authorization: 'Bearer test-secret', 'content-type': 'application/json' };

describe('encryption settings endpoints', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    jest.clearAllMocks();
    server = await createCLIServer({ socketPath: testSocketPath(`sd-encryption-${Date.now()}`) });
    await server.ready();
    settingStore.clear();
    setCLIServerContext({
      database: {
        getState: async (k: string) => settingStore.get(k) ?? null,
        setState: async (k: string, v: string) => {
          settingStore.set(k, v);
        },
      },
      broadcastToAll: jest.fn(),
    } as unknown as HandlerContext);
  });
  afterEach(async () => {
    await server.close();
  });

  const call = (method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown) =>
    server.inject({
      method,
      url,
      headers: body === undefined ? { authorization: AUTH.authorization } : AUTH,
      ...(body !== undefined ? { payload: JSON.stringify(body) } : {}),
    });

  it('GET /encryption returns the details', async () => {
    ops.details.mockResolvedValue({ sdId: 'a', mode: 'password', slots: [] });
    const res = await call('GET', '/cli/storage-dirs/a/encryption');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ sdId: 'a', mode: 'password', slots: [] });
  });

  it('POST /unlock-mode switches the mode', async () => {
    ops.setUnlockMode.mockResolvedValue({ status: 'changed', mode: 'password' });
    const res = await call('POST', '/cli/storage-dirs/a/unlock-mode', {
      mode: 'password',
      localPassword: 'lp',
    });
    expect(res.statusCode).toBe(200);
    expect(ops.setUnlockMode).toHaveBeenCalledWith('a', 'password', 'lp');
  });

  it('POST /unlock-mode rejects a bad mode', async () => {
    const res = await call('POST', '/cli/storage-dirs/a/unlock-mode', { mode: 'x' });
    expect(res.statusCode).toBe(400);
  });

  it.each(['locked', 'local-password-required', 'passwordless-unavailable'])(
    'POST /unlock-mode answers 422 %s',
    async (status) => {
      ops.setUnlockMode.mockResolvedValue({ status });
      const res = await call('POST', '/cli/storage-dirs/a/unlock-mode', { mode: 'passwordless' });
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ status });
    }
  );

  it('POST /local-password changes it; wrong-secret is 422', async () => {
    ops.changeLocalPassword.mockResolvedValue({ status: 'changed' });
    expect(
      (
        await call('POST', '/cli/storage-dirs/a/local-password', {
          oldPassword: 'o',
          newPassword: 'n',
        })
      ).statusCode
    ).toBe(200);
    ops.changeLocalPassword.mockResolvedValue({ status: 'wrong-secret' });
    const res = await call('POST', '/cli/storage-dirs/a/local-password', {
      oldPassword: 'o',
      newPassword: 'n',
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'wrong-secret' });
  });

  it('POST /passphrase changes it; requires both fields', async () => {
    ops.changePassphrase.mockResolvedValue({ status: 'changed' });
    expect(
      (
        await call('POST', '/cli/storage-dirs/a/passphrase', {
          oldPassphrase: 'old one',
          newPassphrase: 'new passphrase',
        })
      ).statusCode
    ).toBe(200);
    expect(
      (await call('POST', '/cli/storage-dirs/a/passphrase', { oldPassphrase: 'x' })).statusCode
    ).toBe(400);
  });

  it('DELETE /slots/:slotId removes; refusals are 409', async () => {
    ops.removeSlot.mockResolvedValue({ status: 'removed' });
    expect((await call('DELETE', '/cli/storage-dirs/a/slots/s1')).statusCode).toBe(200);
    ops.removeSlot.mockResolvedValue({ status: 'refused', reason: 'last-passphrase-slot' });
    const res = await call('DELETE', '/cli/storage-dirs/a/slots/s1');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ status: 'refused', reason: 'last-passphrase-slot' });
  });

  it.each([
    ['not-found', 404],
    ['invalid', 400],
  ] as const)('maps SdLockError %s to %i', async (kind, code) => {
    ops.details.mockRejectedValue(new SdLockError(kind, 'nope'));
    expect((await call('GET', '/cli/storage-dirs/a/encryption')).statusCode).toBe(code);
  });

  describe('auto-lock setting', () => {
    it('GET returns 0 (off) by default and the stored value afterwards', async () => {
      expect((await call('GET', '/cli/settings/auto-lock')).json()).toEqual({ minutes: 0 });
      settingStore.set('autoLockMinutes', '15');
      expect((await call('GET', '/cli/settings/auto-lock')).json()).toEqual({ minutes: 15 });
    });

    it('POST stores the minutes', async () => {
      const res = await call('POST', '/cli/settings/auto-lock', { minutes: 30 });
      expect(res.statusCode).toBe(200);
      expect(settingStore.get('autoLockMinutes')).toBe('30');
    });

    it.each([-1, 1.5, '5', null, 100000])('POST rejects %j', async (minutes) => {
      const res = await call('POST', '/cli/settings/auto-lock', { minutes });
      expect(res.statusCode).toBe(400);
      expect(settingStore.has('autoLockMinutes')).toBe(false);
    });
  });
});
