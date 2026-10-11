import { createStatusCommand } from '../status';
import { createUnlockCommand } from '../unlock';
import { createLockCommand } from '../lock';
import { createUnfreezeCommand } from '../unfreeze';
import { createAutoLockCommand } from '../auto-lock';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('sd lock-related commands', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let log: jest.SpyInstance;
  let err: jest.SpyInstance;
  const out = () => log.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');

  const run = (command: Command, ...args: string[]) => command.parseAsync(['node', 't', ...args]);

  beforeEach(() => {
    client = createMockAPIClient({
      listStorageDirs: jest.fn().mockResolvedValue([
        { id: 'a', name: 'Work', path: '/w' },
        { id: 'b', name: 'Home', path: '/h' },
      ]),
      getStorageDirLockStates: jest.fn().mockResolvedValue([
        { sdId: 'a', name: 'Work', locked: true, mode: 'password' },
        { sdId: 'b', name: 'Home', locked: false, mode: 'passwordless' },
      ]),
      getMigratedStorageDirs: jest.fn().mockResolvedValue([]),
      unlockStorageDir: jest.fn().mockResolvedValue({ status: 'unlocked', mode: 'password' }),
      lockStorageDir: jest.fn().mockResolvedValue({ status: 'locked' }),
      unfreezeStorageDir: jest.fn().mockResolvedValue({ success: true }),
      getStorageDirEncryption: jest.fn().mockResolvedValue({
        sdId: 'a',
        name: 'Work',
        locked: true,
        mode: 'password',
        passwordlessAvailable: true,
        slots: [
          { slotId: 's1', kind: 'passphrase', createdAt: 1 },
          { slotId: 's2', kind: 'recovery', createdAt: 2 },
        ],
      }),
      getAutoLockMinutes: jest.fn().mockResolvedValue(15),
      setAutoLockMinutes: jest.fn().mockResolvedValue(undefined),
    });
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: {}, path: '/x' });
    (utils.getClient as jest.Mock).mockResolvedValue(client);
    log = jest.spyOn(console, 'log').mockImplementation();
    err = jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
    delete process.env['NOTECOVE_PASSPHRASE'];
    delete process.env['NOTECOVE_LOCAL_PASSWORD'];
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('status', () => {
    it('lists encrypted storage directories with their state', async () => {
      await run(createStatusCommand());
      expect(out()).toMatch(/Work.*locked/);
      expect(out()).toMatch(/Home.*unlocked/);
    });

    it('--json prints the raw states', async () => {
      await run(createStatusCommand(), '--json');
      expect(JSON.parse(String(log.mock.calls[0][0]))).toMatchObject({
        encrypted: [
          { sdId: 'a', locked: true },
          { sdId: 'b', locked: false },
        ],
        frozen: [],
      });
    });

    it('calls out frozen (converted) storage directories', async () => {
      client.getMigratedStorageDirs.mockResolvedValue([
        { sdId: 'z', name: 'Old', targetSdId: 'n', direction: 'encrypt' },
      ]);
      await run(createStatusCommand());
      expect(out()).toMatch(/Old.*frozen/i);
      expect(out()).toMatch(/unfreeze/);
    });

    it('with a storage directory shows its mode and key slots', async () => {
      await run(createStatusCommand(), 'Work');
      expect(client.getStorageDirEncryption).toHaveBeenCalledWith('a');
      expect(out()).toMatch(/password/);
      expect(out()).toContain('s1');
      expect(out()).toMatch(/recovery/);
    });
  });

  describe('status of one directory', () => {
    it('explains that a plain directory is not encrypted', async () => {
      client.getStorageDirEncryption.mockRejectedValue(
        new Error('That storage directory is not encrypted')
      );
      await expect(run(createStatusCommand(), 'Work')).rejects.toThrow('process.exit');
      expect(err.mock.calls.flat().join(' ')).toMatch(/not encrypted/);
    });
  });

  describe('unlock', () => {
    it('uses the local password for a password-mode directory', async () => {
      process.env['NOTECOVE_LOCAL_PASSWORD'] = 'local-pass-1';
      await run(createUnlockCommand(), 'Work');
      expect(client.unlockStorageDir).toHaveBeenCalledWith(
        'a',
        { localPassword: 'local-pass-1' },
        {}
      );
      expect(out()).toMatch(/unlocked/i);
    });

    it('uses the passphrase for a passwordless directory', async () => {
      client.getStorageDirLockStates.mockResolvedValue([
        { sdId: 'b', name: 'Home', locked: true, mode: 'passwordless' },
      ]);
      process.env['NOTECOVE_PASSPHRASE'] = 'a long passphrase';
      await run(createUnlockCommand(), 'Home');
      expect(client.unlockStorageDir).toHaveBeenCalledWith(
        'b',
        { passphrase: 'a long passphrase' },
        {}
      );
    });

    it('reports a wrong secret and exits non-zero', async () => {
      process.env['NOTECOVE_LOCAL_PASSWORD'] = 'nope';
      client.unlockStorageDir.mockResolvedValue({ status: 'wrong-secret' });
      await expect(run(createUnlockCommand(), 'Work')).rejects.toThrow('process.exit');
      expect(err.mock.calls.flat().join(' ')).toMatch(/wrong/i);
    });

    it('explains local-password-required', async () => {
      client.getStorageDirLockStates.mockResolvedValue([
        { sdId: 'b', name: 'Home', locked: true, mode: 'passwordless' },
      ]);
      process.env['NOTECOVE_PASSPHRASE'] = 'a long passphrase';
      client.unlockStorageDir.mockResolvedValue({ status: 'local-password-required' });
      await expect(run(createUnlockCommand(), 'Home')).rejects.toThrow('process.exit');
      expect(err.mock.calls.flat().join(' ')).toMatch(/--unlock-mode password/);
    });

    it('says what may have happened when a password-mode directory only got a passphrase', async () => {
      process.env['NOTECOVE_PASSPHRASE'] = 'a long passphrase';
      await expect(run(createUnlockCommand(), 'Work')).rejects.toThrow('process.exit');
      const msg = err.mock.calls.flat().join(' ');
      expect(msg).toMatch(/asks for a local password on this device/);
      expect(msg).toMatch(/sd lock/);
      expect(msg).toMatch(/--passphrase-file/);
      expect(msg).toMatch(/--unlock-mode/);
      expect(client.unlockStorageDir).not.toHaveBeenCalled();
    });

    it('adds the same hint when the local password is wrong', async () => {
      process.env['NOTECOVE_LOCAL_PASSWORD'] = 'nope';
      client.unlockStorageDir.mockResolvedValue({ status: 'wrong-secret' });
      await expect(run(createUnlockCommand(), 'Work')).rejects.toThrow('process.exit');
      expect(err.mock.calls.flat().join(' ')).toMatch(/--passphrase-file/);
    });

    it('fails for an unknown storage directory', async () => {
      await expect(run(createUnlockCommand(), 'Nope')).rejects.toThrow('process.exit');
      expect(err.mock.calls.flat().join(' ')).toMatch(/No storage directory/);
    });
  });

  describe('lock', () => {
    it('locks a password-mode directory', async () => {
      await run(createLockCommand(), 'Work');
      expect(client.lockStorageDir).toHaveBeenCalledWith('a');
      expect(out()).toMatch(/locked/i);
    });

    it('explains not-lockable', async () => {
      client.lockStorageDir.mockResolvedValue({ status: 'not-lockable' });
      await expect(run(createLockCommand(), 'Home')).rejects.toThrow('process.exit');
      expect(err.mock.calls.flat().join(' ')).toMatch(/password/i);
    });
  });

  describe('unfreeze', () => {
    it('lifts the freeze', async () => {
      await run(createUnfreezeCommand(), 'Work');
      expect(client.unfreezeStorageDir).toHaveBeenCalledWith('a');
    });
  });

  describe('auto-lock', () => {
    it('shows the current setting', async () => {
      await run(createAutoLockCommand());
      expect(out()).toMatch(/15 minutes/);
    });

    it('sets it, and off sets 0', async () => {
      await run(createAutoLockCommand(), '30');
      expect(client.setAutoLockMinutes).toHaveBeenCalledWith(30);
      await run(createAutoLockCommand(), 'off');
      expect(client.setAutoLockMinutes).toHaveBeenCalledWith(0);
    });

    it('rejects a bad value', async () => {
      await expect(run(createAutoLockCommand(), 'soon')).rejects.toThrow('process.exit');
      expect(client.setAutoLockMinutes).not.toHaveBeenCalled();
    });
  });
});
