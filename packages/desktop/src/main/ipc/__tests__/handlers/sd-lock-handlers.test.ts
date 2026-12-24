/**
 * IPC handlers for locking / unlocking encrypted storage spaces.
 */

const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
jest.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(ch, fn),
    removeHandler: (ch: string) => handlers.delete(ch),
  },
}));

import { registerSdLockHandlers, unregisterSdLockHandlers } from '../../handlers/sd-lock-handlers';

describe('sd lock handlers', () => {
  const unlock = jest.fn();
  const lock = jest.fn();
  const ctx = {
    database: {
      getAllStorageDirs: jest.fn(async () => [
        { id: 'a', name: 'A', path: '/a', encrypted: true },
        { id: 'p', name: 'P', path: '/p', encrypted: false },
      ]),
    },
    sdKeyService: { status: jest.fn(async () => ({ mode: 'password', state: 'locked' })) },
    sdLifecycle: { isLocked: () => true, unlock, lock },
  } as never;
  const event = {} as never;

  beforeEach(() => {
    handlers.clear();
    jest.clearAllMocks();
    registerSdLockHandlers(ctx);
  });

  it('registers and unregisters its channels', () => {
    expect([...handlers.keys()].sort()).toEqual(['sd:getLockStates', 'sd:lock', 'sd:unlock']);
    unregisterSdLockHandlers();
    expect(handlers.size).toBe(0);
  });

  it('sd:getLockStates lists encrypted storage spaces', async () => {
    expect(await handlers.get('sd:getLockStates')!(event)).toEqual([
      { sdId: 'a', name: 'A', locked: true, mode: 'password' },
    ]);
  });

  it('sd:unlock forwards the secret and options, and returns the outcome', async () => {
    unlock.mockResolvedValue({ status: 'wrong-secret' });
    const res = await handlers.get('sd:unlock')!(
      event,
      'a',
      { localPassword: 'x' },
      { mode: 'password' }
    );
    expect(res).toEqual({ status: 'wrong-secret' });
    expect(unlock).toHaveBeenCalledWith(
      { id: 'a', path: '/a' },
      { localPassword: 'x' },
      {
        mode: 'password',
      }
    );
  });

  it('sd:lock locks the storage space', async () => {
    lock.mockResolvedValue({ status: 'locked' });
    expect(await handlers.get('sd:lock')!(event, 'a')).toEqual({ status: 'locked' });
  });

  it('fails clearly when encryption is not available', async () => {
    handlers.clear();
    registerSdLockHandlers({ database: {} } as never);
    await expect(handlers.get('sd:getLockStates')!(event)).rejects.toThrow(/not available/);
  });
});
