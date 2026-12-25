import { SdLifecycle, type SdLifecycleDeps } from '../sd-lifecycle';

interface Sd {
  id: string;
  path: string;
  encrypted?: boolean;
}

const plain: Sd = { id: 'plain', path: '/sd/plain' };
const encA: Sd = { id: 'a', path: '/sd/a', encrypted: true };
const encB: Sd = { id: 'b', path: '/sd/b', encrypted: true };

function setup(overrides: Partial<SdLifecycleDeps> = {}) {
  const calls: string[] = [];
  const keyService = {
    restore: jest.fn(async (sd: { id: string }) => {
      calls.push(`restore:${sd.id}`);
      return sd.id === 'a'
        ? ({ state: 'unlocked', mode: 'passwordless' } as const)
        : ({ state: 'locked', mode: 'password' } as const);
    }),
    unlock: jest.fn(async (): Promise<unknown> => ({ status: 'unlocked', mode: 'password' })),
    lock: jest.fn(async (sd: { id: string }) => {
      calls.push(`keylock:${sd.id}`);
      return { status: 'locked' } as const;
    }),
    status: jest.fn(async () => ({ mode: 'password', state: 'unlocked' })),
  };
  const initSd = jest.fn(async (id: string) => {
    calls.push(`init:${id}`);
  });
  const teardownSd = jest.fn(async (id: string) => {
    calls.push(`teardown:${id}`);
  });
  const onStateChanged = jest.fn((id: string, state: string) => {
    calls.push(`state:${id}:${state}`);
  });
  const lifecycle = new SdLifecycle({
    keyService: keyService as never,
    initSd,
    teardownSd,
    onStateChanged,
    ...overrides,
  });
  return { lifecycle, keyService, initSd, teardownSd, onStateChanged, calls };
}

describe('SdLifecycle.restoreAtStartup', () => {
  it('leaves plain SDs alone and does not consult the key service for them', async () => {
    const { lifecycle, keyService } = setup();
    const locked = await lifecycle.restoreAtStartup([plain]);
    expect(locked.size).toBe(0);
    expect(keyService.restore).not.toHaveBeenCalled();
  });

  it('returns the ids of encrypted SDs that could not be unlocked from cache', async () => {
    const { lifecycle } = setup();
    const locked = await lifecycle.restoreAtStartup([plain, encA, encB]);
    expect([...locked]).toEqual(['b']); // a restored passwordless, b needs the user
    expect(lifecycle.isLocked('b')).toBe(true);
    expect(lifecycle.isLocked('a')).toBe(false);
  });

  it('reports every SD locked when all are encrypted and none restore', async () => {
    const { lifecycle } = setup();
    const locked = await lifecycle.restoreAtStartup([encB, { ...encB, id: 'c', path: '/sd/c' }]);
    expect([...locked].sort()).toEqual(['b', 'c']);
  });

  it('treats a restore failure as locked instead of aborting startup', async () => {
    const { lifecycle, keyService } = setup();
    keyService.restore.mockRejectedValueOnce(new Error('boom'));
    const locked = await lifecycle.restoreAtStartup([encA]);
    expect([...locked]).toEqual(['a']);
  });
});

describe('SdLifecycle.unlock', () => {
  it('runs the SD init path after a successful unlock and announces it', async () => {
    const { lifecycle, calls } = setup();
    await lifecycle.restoreAtStartup([encB]);

    const outcome = await lifecycle.unlock(encB, { localPassword: 'pw' });

    expect(outcome).toEqual({ status: 'unlocked', mode: 'password' });
    expect(calls.slice(-2)).toEqual(['init:b', 'state:b:unlocked']);
    expect(lifecycle.isLocked('b')).toBe(false);
  });

  it.each(['wrong-secret', 'not-synced', 'local-password-required', 'no-cached-key'])(
    'does not initialise the SD on %s',
    async (status) => {
      const { lifecycle, keyService, initSd } = setup();
      await lifecycle.restoreAtStartup([encB]);
      keyService.unlock.mockResolvedValueOnce({ status });

      const outcome = await lifecycle.unlock(encB, { passphrase: 'x' });

      expect(outcome).toEqual({ status });
      expect(initSd).not.toHaveBeenCalled();
      expect(lifecycle.isLocked('b')).toBe(true);
    }
  );

  it('runs the after-init hook once the SD is initialised, before announcing the unlock', async () => {
    const afterUnlockInit = jest.fn(async (id: string) => {
      calls.push(`after:${id}`);
    });
    const { lifecycle, calls } = setup({ afterUnlockInit });
    await lifecycle.restoreAtStartup([encB]);
    await lifecycle.unlock(encB, { mode: 'password', password: 'pw' } as never);
    expect(calls.indexOf('init:b')).toBeLessThan(calls.indexOf('after:b'));
    expect(calls.indexOf('after:b')).toBeLessThan(calls.indexOf('state:b:unlocked'));
  });

  it('still unlocks when the after-init hook throws', async () => {
    const afterUnlockInit = jest.fn(async () => {
      throw new Error('boom');
    });
    const { lifecycle, keyService } = setup({ afterUnlockInit });
    await lifecycle.restoreAtStartup([encB]);
    const outcome = await lifecycle.unlock(encB, { mode: 'password', password: 'pw' } as never);
    expect(outcome).toMatchObject({ status: 'unlocked' });
    expect(lifecycle.isLocked('b')).toBe(false);
    expect(keyService.lock).not.toHaveBeenCalled();
  });

  it('does not initialise twice when unlock is called again or concurrently', async () => {
    const { lifecycle, initSd } = setup();
    await lifecycle.restoreAtStartup([encB]);

    await Promise.all([
      lifecycle.unlock(encB, { localPassword: 'pw' }),
      lifecycle.unlock(encB, { localPassword: 'pw' }),
    ]);
    await lifecycle.unlock(encB, { localPassword: 'pw' });

    expect(initSd).toHaveBeenCalledTimes(1);
  });

  it('keeps the SD locked and reports the error when init fails', async () => {
    const { lifecycle, initSd, keyService } = setup();
    await lifecycle.restoreAtStartup([encB]);
    initSd.mockRejectedValueOnce(new Error('init failed'));

    await expect(lifecycle.unlock(encB, { localPassword: 'pw' })).rejects.toThrow('init failed');

    expect(lifecycle.isLocked('b')).toBe(true);
    expect(keyService.lock).toHaveBeenCalled(); // key is dropped again rather than left half-open
  });

  it('unlocks an SD that was not locked at startup but initialises it only once', async () => {
    const { lifecycle, initSd } = setup();
    await lifecycle.restoreAtStartup([encA]); // restored unlocked
    await lifecycle.unlock(encA, { localPassword: 'pw' });
    expect(initSd).not.toHaveBeenCalled();
  });
});

describe('SdLifecycle.lock', () => {
  it('tears the SD down before the key is forgotten, then announces it', async () => {
    const { lifecycle, calls } = setup();
    await lifecycle.restoreAtStartup([encA]);

    const outcome = await lifecycle.lock(encA);

    expect(outcome).toEqual({ status: 'locked' });
    expect(calls.slice(-3)).toEqual(['teardown:a', 'keylock:a', 'state:a:locked']);
    expect(lifecycle.isLocked('a')).toBe(true);
  });

  it('does nothing for an SD that cannot be locked (passwordless or plain)', async () => {
    const { lifecycle, keyService, teardownSd, onStateChanged } = setup();
    keyService.status.mockResolvedValueOnce({ mode: 'passwordless', state: 'unlocked' });
    await lifecycle.restoreAtStartup([encA]);

    const outcome = await lifecycle.lock(encA);

    expect(outcome).toEqual({ status: 'not-lockable' });
    expect(teardownSd).not.toHaveBeenCalled();
    expect(onStateChanged).not.toHaveBeenCalled();
    expect(lifecycle.isLocked('a')).toBe(false);
  });

  it('is a no-op for an SD that is already locked', async () => {
    const { lifecycle, teardownSd } = setup();
    await lifecycle.restoreAtStartup([encB]);
    expect(await lifecycle.lock(encB)).toEqual({ status: 'locked' });
    expect(teardownSd).not.toHaveBeenCalled();
  });

  it('an SD can be unlocked again after being locked, re-running init', async () => {
    const { lifecycle, initSd } = setup();
    await lifecycle.restoreAtStartup([encA]);
    await lifecycle.lock(encA);
    await lifecycle.unlock(encA, { localPassword: 'pw' });
    expect(initSd).toHaveBeenCalledTimes(1);
    expect(lifecycle.isLocked('a')).toBe(false);
  });

  it('still forgets the key if teardown throws', async () => {
    const { lifecycle, teardownSd, keyService } = setup();
    await lifecycle.restoreAtStartup([encA]);
    teardownSd.mockRejectedValueOnce(new Error('teardown failed'));

    await expect(lifecycle.lock(encA)).rejects.toThrow('teardown failed');

    expect(keyService.lock).toHaveBeenCalled();
    expect(lifecycle.isLocked('a')).toBe(true);
  });
});

describe('SdLifecycle.lockedIds', () => {
  it('lists currently locked SDs', async () => {
    const { lifecycle } = setup();
    await lifecycle.restoreAtStartup([encA, encB]);
    expect([...lifecycle.lockedIds()]).toEqual(['b']);
  });
});

describe('SdLifecycle event bus emission', () => {
  function setupWithEventBus() {
    const emit = jest.fn();
    const { lifecycle, ...rest } = setup();
    lifecycle.setEventBus({ emit });
    return { lifecycle, emit, ...rest };
  }

  it('emits storage_dir.locked with the sdId when an SD is locked', async () => {
    const { lifecycle, emit } = setupWithEventBus();
    await lifecycle.restoreAtStartup([encA]);

    await lifecycle.lock(encA);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'storage_dir.locked',
        item: { type: 'storage_dir', id: 'a' },
        payload: { sdId: 'a' },
      })
    );
  });

  it('emits storage_dir.unlocked with the sdId when a previously-locked SD is unlocked', async () => {
    const { lifecycle, emit } = setupWithEventBus();
    await lifecycle.restoreAtStartup([encB]);

    await lifecycle.unlock(encB, { localPassword: 'pw' });

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'storage_dir.unlocked',
        item: { type: 'storage_dir', id: 'b' },
        payload: { sdId: 'b' },
      })
    );
  });

  it('does not emit when lock() is a no-op (not lockable)', async () => {
    const { lifecycle, keyService, emit } = setupWithEventBus();
    keyService.status.mockResolvedValueOnce({ mode: 'passwordless', state: 'unlocked' });
    await lifecycle.restoreAtStartup([encA]);

    await lifecycle.lock(encA);

    expect(emit).not.toHaveBeenCalled();
  });

  it('does not emit when unlock() does not change state (was not locked)', async () => {
    const { lifecycle, emit } = setupWithEventBus();
    await lifecycle.restoreAtStartup([encA]); // restored unlocked already

    await lifecycle.unlock(encA, { localPassword: 'pw' });

    expect(emit).not.toHaveBeenCalled();
  });

  it('does not throw when no event bus has been set', async () => {
    const { lifecycle } = setup();
    await lifecycle.restoreAtStartup([encA]);
    await expect(lifecycle.lock(encA)).resolves.toEqual({ status: 'locked' });
  });
});
