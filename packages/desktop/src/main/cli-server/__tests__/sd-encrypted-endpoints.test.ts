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
const attachEncrypted = jest.fn();
const inspectPath = jest.fn();
jest.mock('../../ipc/handlers/sd-operations-factory', () => ({
  createSdOperations: jest.fn(() => ({ createEncrypted, attachEncrypted, inspectPath })),
}));
const readFile = jest.fn();
jest.mock('../../storage/sd-file-system', () => ({
  getSdFileSystem: () => ({
    joinPath: (...p: string[]) => p.join('/'),
    readFile,
  }),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { AttachEncryptedError } from '../../storage/sd-operations';
import { testSocketPath } from './test-socket-path';

const AUTH = { authorization: 'Bearer test-secret', 'content-type': 'application/json' };

describe('POST /cli/storage-dirs/encrypted', () => {
  let server: FastifyInstance;
  const broadcastToAll = jest.fn();

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    jest.clearAllMocks();
    server = await createCLIServer({ socketPath: testSocketPath(`sd-enc-${Date.now()}`) });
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

describe('existing encrypted storage directories', () => {
  let server: FastifyInstance;
  const broadcastToAll = jest.fn();

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    jest.clearAllMocks();
    server = await createCLIServer({ socketPath: testSocketPath(`sd-att-${Date.now()}`) });
    await server.ready();
    setCLIServerContext({ database: {}, broadcastToAll } as unknown as HandlerContext);
  });

  afterEach(async () => {
    await server.close();
  });

  const post = (url: string, body: unknown) =>
    server.inject({ method: 'POST', url, headers: AUTH, body: JSON.stringify(body) });

  it('inspects a path', async () => {
    const info = { isSd: true, encrypted: true, sdId: 's', keysPresent: true };
    inspectPath.mockResolvedValue(info);
    const res = await post('/cli/storage-dirs/inspect', { path: '/p' });
    expect(res.json()).toEqual(info);
    expect(inspectPath).toHaveBeenCalledWith('/p');
  });

  it('attaches with a passphrase and announces it', async () => {
    attachEncrypted.mockResolvedValue({
      status: 'attached',
      sdId: 'sd1',
      keyId: 'k',
      mode: 'passwordless',
    });
    const res = await post('/cli/storage-dirs/attach-encrypted', {
      name: 'Vault',
      path: '/v',
      passphrase: 'correct horse',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ id: 'sd1', name: 'Vault', path: '/v', mode: 'passwordless' });
    expect(attachEncrypted).toHaveBeenCalledWith({
      name: 'Vault',
      path: '/v',
      secret: { passphrase: 'correct horse' },
    });
    expect(broadcastToAll).toHaveBeenCalledWith('storage_dir.updated', {
      operation: 'create',
      sdId: 'sd1',
    });
  });

  it('attaches with a recovery key', async () => {
    attachEncrypted.mockResolvedValue({
      status: 'attached',
      sdId: 's',
      keyId: 'k',
      mode: 'password',
    });
    await post('/cli/storage-dirs/attach-encrypted', {
      name: 'V',
      path: '/v',
      recoveryKey: 'RK',
      mode: 'password',
      localPassword: 'lp',
    });
    expect(attachEncrypted).toHaveBeenCalledWith({
      name: 'V',
      path: '/v',
      secret: { recoveryKey: 'RK' },
      mode: 'password',
      localPassword: 'lp',
    });
  });

  it.each(['wrong-secret', 'not-synced', 'local-password-required'])(
    'returns %s as 422 without announcing',
    async (status) => {
      attachEncrypted.mockResolvedValue({ status });
      const res = await post('/cli/storage-dirs/attach-encrypted', {
        name: 'V',
        path: '/v',
        passphrase: 'pppppppp',
      });
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ status });
      expect(broadcastToAll).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['conflict', 409],
    ['invalid', 400],
  ] as const)('maps a %s refusal to %i', async (kind, code) => {
    attachEncrypted.mockRejectedValue(new AttachEncryptedError(kind, 'nope'));
    const res = await post('/cli/storage-dirs/attach-encrypted', {
      name: 'V',
      path: '/v',
      passphrase: 'pppppppp',
    });
    expect(res.statusCode).toBe(code);
    expect(res.json()).toEqual({ error: 'nope' });
    expect(broadcastToAll).not.toHaveBeenCalled();
  });

  it('keeps 500 for unexpected failures', async () => {
    attachEncrypted.mockRejectedValue(new Error('disk on fire'));
    const res = await post('/cli/storage-dirs/attach-encrypted', {
      name: 'V',
      path: '/v',
      passphrase: 'pppppppp',
    });
    expect(res.statusCode).toBe(500);
  });

  it.each([
    [{ path: '/p', passphrase: 'x' }, /name/],
    [{ name: 'V', passphrase: 'x' }, /path/],
    [{ name: 'V', path: '/p' }, /passphrase or recoveryKey/],
    [{ name: 'V', path: '/p', passphrase: 'x', mode: 'bogus' }, /mode/],
  ])('rejects invalid input %j', async (body, msg) => {
    const res = await post('/cli/storage-dirs/attach-encrypted', body);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(msg);
  });

  it('plain POST /cli/storage-dirs refuses an encrypted directory', async () => {
    readFile.mockImplementation((p: string) =>
      Promise.resolve(new TextEncoder().encode(p.endsWith('SD_ID') ? 'abc' : '2'))
    );
    const res = await post('/cli/storage-dirs', { name: 'V', path: '/enc' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatch(/encrypted/);
  });
});
