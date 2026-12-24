/**
 * @jest-environment node
 */
import { SdLockOperations, SdLockError } from '../sd-lock-operations';

describe('SdLockOperations', () => {
  const rows = [
    { id: 'plain', name: 'Plain', path: '/p', encrypted: false },
    { id: 'pw', name: 'Work', path: '/w', encrypted: true },
    { id: 'auto', name: 'Home', path: '/h', encrypted: true },
    { id: 'gone', name: 'Cold', path: '/c', encrypted: true },
  ];
  const lockedIds = new Set(['gone']);
  const lifecycle = {
    isLocked: jest.fn((id: string) => lockedIds.has(id)),
    unlock: jest.fn(),
    lock: jest.fn(),
  };
  const modes: Record<string, 'password' | 'passwordless' | null> = {
    pw: 'password',
    auto: 'passwordless',
    gone: null,
  };
  const keyService = {
    status: jest.fn((sd: { id: string }) =>
      Promise.resolve({ mode: modes[sd.id] ?? null, state: 'unlocked' as const })
    ),
  };
  const make = () =>
    new SdLockOperations({
      lifecycle,
      keyService,
      db: { getAllStorageDirs: () => Promise.resolve(rows) },
    });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lists only encrypted storage spaces with lock state and unlock mode', async () => {
    expect(await make().list()).toEqual([
      { sdId: 'pw', name: 'Work', locked: false, mode: 'password' },
      { sdId: 'auto', name: 'Home', locked: false, mode: 'passwordless' },
      { sdId: 'gone', name: 'Cold', locked: true, mode: null },
    ]);
  });

  it('unlocks through the lifecycle with the SD reference', async () => {
    lifecycle.unlock.mockResolvedValue({ status: 'unlocked', mode: 'password' });
    const out = await make().unlock('gone', { passphrase: 'pp' }, { mode: 'password' });
    expect(out).toEqual({ status: 'unlocked', mode: 'password' });
    expect(lifecycle.unlock).toHaveBeenCalledWith(
      { id: 'gone', path: '/c' },
      { passphrase: 'pp' },
      {
        mode: 'password',
      }
    );
  });

  it.each([['wrong-secret'], ['not-synced'], ['local-password-required'], ['no-cached-key']])(
    'passes %s through as a status',
    async (status) => {
      lifecycle.unlock.mockResolvedValue({ status });
      expect(await make().unlock('gone', { localPassword: 'x' })).toEqual({ status });
    }
  );

  it('locks a password-mode storage space', async () => {
    lifecycle.lock.mockResolvedValue({ status: 'locked' });
    expect(await make().lock('pw')).toEqual({ status: 'locked' });
    expect(lifecycle.lock).toHaveBeenCalledWith({ id: 'pw', path: '/w' });
  });

  it('reports not-lockable for a passwordless one', async () => {
    lifecycle.lock.mockResolvedValue({ status: 'not-lockable' });
    expect(await make().lock('auto')).toEqual({ status: 'not-lockable' });
  });

  it('refuses unknown and unencrypted storage spaces with typed errors', async () => {
    await expect(make().unlock('nope', { passphrase: 'x' })).rejects.toMatchObject({
      name: 'SdLockError',
      kind: 'not-found',
    });
    await expect(make().lock('plain')).rejects.toMatchObject({ kind: 'invalid' });
    await expect(make().unlock('plain', { passphrase: 'x' })).rejects.toBeInstanceOf(SdLockError);
    expect(lifecycle.unlock).not.toHaveBeenCalled();
  });
});
