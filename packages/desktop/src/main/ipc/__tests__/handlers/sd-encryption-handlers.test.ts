/**
 * IPC handlers for per-SD encryption settings.
 */

const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
jest.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...args: unknown[]) => Promise<unknown>) => handlers.set(ch, fn),
    removeHandler: (ch: string) => handlers.delete(ch),
  },
}));

const ops = {
  details: jest.fn(),
  setUnlockMode: jest.fn(),
  changeLocalPassword: jest.fn(),
  changePassphrase: jest.fn(),
  removeSlot: jest.fn(),
};
jest.mock('../../handlers/sd-operations-factory', () => ({
  createSdEncryptionOperations: jest.fn(() => ops),
}));

import {
  registerSdEncryptionHandlers,
  unregisterSdEncryptionHandlers,
} from '../../handlers/sd-encryption-handlers';

describe('sd encryption handlers', () => {
  const event = {} as never;
  beforeEach(() => {
    handlers.clear();
    jest.clearAllMocks();
    registerSdEncryptionHandlers({} as never);
  });

  it('registers and unregisters its channels', () => {
    expect([...handlers.keys()].sort()).toEqual([
      'sd:encryption:changeLocalPassword',
      'sd:encryption:changePassphrase',
      'sd:encryption:details',
      'sd:encryption:removeSlot',
      'sd:encryption:setUnlockMode',
    ]);
    unregisterSdEncryptionHandlers();
    expect(handlers.size).toBe(0);
  });

  it('forwards each call to the operations', async () => {
    ops.details.mockResolvedValue({ sdId: 'a' });
    expect(await handlers.get('sd:encryption:details')!(event, 'a')).toEqual({ sdId: 'a' });

    ops.setUnlockMode.mockResolvedValue({ status: 'changed', mode: 'password' });
    await handlers.get('sd:encryption:setUnlockMode')!(event, 'a', 'password', 'lp');
    expect(ops.setUnlockMode).toHaveBeenCalledWith('a', 'password', 'lp');

    ops.changeLocalPassword.mockResolvedValue({ status: 'changed' });
    await handlers.get('sd:encryption:changeLocalPassword')!(event, 'a', 'o', 'n');
    expect(ops.changeLocalPassword).toHaveBeenCalledWith('a', 'o', 'n');

    ops.changePassphrase.mockResolvedValue({ status: 'changed' });
    await handlers.get('sd:encryption:changePassphrase')!(event, 'a', 'o', 'n');
    expect(ops.changePassphrase).toHaveBeenCalledWith('a', 'o', 'n');

    ops.removeSlot.mockResolvedValue({ status: 'removed' });
    await handlers.get('sd:encryption:removeSlot')!(event, 'a', 's1');
    expect(ops.removeSlot).toHaveBeenCalledWith('a', 's1');
  });
});
