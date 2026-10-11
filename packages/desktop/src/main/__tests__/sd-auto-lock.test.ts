/**
 * @jest-environment node
 */
import { SdAutoLock, AUTO_LOCK_STATE_KEY, parseAutoLockMinutes } from '../sd-auto-lock';

describe('parseAutoLockMinutes', () => {
  it.each([
    [null, 0],
    ['', 0],
    ['off', 0],
    ['garbage', 0],
    ['-5', 0],
    ['0', 0],
    ['15', 15],
  ])('%j -> %i', (raw, expected) => {
    expect(parseAutoLockMinutes(raw)).toBe(expected);
  });
});

describe('SdAutoLock', () => {
  const list = jest.fn();
  const lock = jest.fn();
  let setting: string | null;
  let idle: number;
  const make = () =>
    new SdAutoLock({
      getSetting: async (key) => {
        expect(key).toBe(AUTO_LOCK_STATE_KEY);
        return setting;
      },
      getIdleSeconds: () => idle,
      lockOps: { list, lock },
    });

  beforeEach(() => {
    jest.clearAllMocks();
    setting = '5';
    idle = 0;
    list.mockResolvedValue([
      { sdId: 'pw', name: 'Work', locked: false, mode: 'password' },
      { sdId: 'auto', name: 'Home', locked: false, mode: 'passwordless' },
      { sdId: 'cold', name: 'Cold', locked: true, mode: 'password' },
    ]);
    lock.mockResolvedValue({ status: 'locked' });
  });

  it('does nothing while the user is active', async () => {
    idle = 299;
    await make().tick();
    expect(lock).not.toHaveBeenCalled();
  });

  it('locks only unlocked password-mode storage spaces once idle long enough', async () => {
    idle = 300;
    await make().tick();
    expect(lock).toHaveBeenCalledTimes(1);
    expect(lock).toHaveBeenCalledWith('pw');
  });

  it('does nothing when the setting is off', async () => {
    setting = 'off';
    idle = 99999;
    await make().tick();
    expect(list).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
  });

  it('keeps locking the others when one lock fails', async () => {
    list.mockResolvedValue([
      { sdId: 'a', name: 'A', locked: false, mode: 'password' },
      { sdId: 'b', name: 'B', locked: false, mode: 'password' },
    ]);
    lock.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ status: 'locked' });
    idle = 600;
    await expect(make().tick()).resolves.toBeUndefined();
    expect(lock).toHaveBeenCalledWith('b');
  });

  it('never throws when reading the setting fails', async () => {
    const svc = new SdAutoLock({
      getSetting: () => Promise.reject(new Error('db closed')),
      getIdleSeconds: () => 99999,
      lockOps: { list, lock },
    });
    await expect(svc.tick()).resolves.toBeUndefined();
  });

  it('start() polls on an interval and stop() ends it', async () => {
    jest.useFakeTimers();
    try {
      idle = 600;
      const svc = make();
      svc.start(1000);
      await jest.advanceTimersByTimeAsync(1000);
      expect(lock).toHaveBeenCalledTimes(1);
      svc.stop();
      await jest.advanceTimersByTimeAsync(5000);
      expect(lock).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
