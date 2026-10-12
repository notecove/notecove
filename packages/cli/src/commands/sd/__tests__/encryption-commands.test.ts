import { ENCRYPTION_SCOPE_NOTICE } from '@notecove/shared';
import { createEncryptCommand, createDecryptCommand } from '../convert';
import { createChangePassphraseCommand } from '../change-passphrase';
import { createUnlockModeCommand } from '../unlock-mode';
import { createChangeLocalPasswordCommand } from '../change-local-password';
import { createRemoveSlotCommand } from '../remove-slot';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import type { Command } from 'commander';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('sd encryption commands', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let client: any;
  let log: jest.SpyInstance;
  let err: jest.SpyInstance;
  const out = () => log.mock.calls.map((c: unknown[]) => c.join(' ')).join('\n');
  const errs = () => err.mock.calls.flat().join(' ');
  const run = (command: Command, ...args: string[]) => command.parseAsync(['node', 't', ...args]);

  beforeEach(() => {
    client = createMockAPIClient({
      listStorageDirs: jest.fn().mockResolvedValue([{ id: 'a', name: 'Work', path: '/w' }]),
      encryptStorageDir: jest.fn().mockResolvedValue({ newSdId: 'n', recoveryKey: 'RK-1234' }),
      decryptStorageDir: jest.fn().mockResolvedValue({ newSdId: 'p' }),
      changeStorageDirPassphrase: jest.fn().mockResolvedValue({ status: 'changed' }),
      setStorageDirUnlockMode: jest.fn().mockResolvedValue({ status: 'changed' }),
      changeStorageDirLocalPassword: jest.fn().mockResolvedValue({ status: 'changed' }),
      removeStorageDirSlot: jest.fn().mockResolvedValue({ status: 'removed' }),
    });
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({ config: {}, path: '/x' });
    (utils.getClient as jest.Mock).mockResolvedValue(client);
    log = jest.spyOn(console, 'log').mockImplementation();
    err = jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
    for (const k of [
      'NOTECOVE_PASSPHRASE',
      'NOTECOVE_NEW_PASSPHRASE',
      'NOTECOVE_LOCAL_PASSWORD',
      'NOTECOVE_NEW_LOCAL_PASSWORD',
    ]) {
      delete process.env[k];
    }
  });

  afterEach(() => jest.restoreAllMocks());

  describe('encrypt', () => {
    it('encrypts into a new directory and prints the recovery key', async () => {
      process.env['NOTECOVE_PASSPHRASE'] = 'a long passphrase';
      await run(createEncryptCommand(), 'Work', 'Work (encrypted)', '--path', '/enc');
      expect(client.encryptStorageDir).toHaveBeenCalledWith('a', {
        targetPath: '/enc',
        name: 'Work (encrypted)',
        passphrase: 'a long passphrase',
      });
      expect(out()).toContain('RK-1234');
      expect(out()).toMatch(/recovery key/i);
      expect(out()).toContain(ENCRYPTION_SCOPE_NOTICE);
    });

    it('password mode sends a local password', async () => {
      process.env['NOTECOVE_PASSPHRASE'] = 'a long passphrase';
      process.env['NOTECOVE_LOCAL_PASSWORD'] = 'local-pass-1';
      await run(createEncryptCommand(), 'Work', 'E', '--path', '/enc', '--unlock-mode', 'password');
      expect(client.encryptStorageDir).toHaveBeenCalledWith(
        'a',
        expect.objectContaining({ mode: 'password', localPassword: 'local-pass-1' })
      );
    });

    it('shows progress on stderr while copying', async () => {
      process.env['NOTECOVE_PASSPHRASE'] = 'a long passphrase';
      client.getConversionProgress = jest
        .fn()
        .mockResolvedValue({ active: true, operation: 'encrypt', filesCopied: 12 });
      client.encryptStorageDir.mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve({ newSdId: 'n', recoveryKey: 'RK' }), 1300)
          )
      );
      const write = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
      let written: string;
      try {
        await run(createEncryptCommand(), 'Work', 'E', '--path', '/enc');
        written = write.mock.calls.map((c) => String(c[0])).join('');
      } finally {
        write.mockRestore();
      }
      expect(client.getConversionProgress).toHaveBeenCalledWith('a');
      expect(written).toMatch(/12 files/);
      expect(out()).not.toMatch(/12 files/);
    });

    it('reports failures and exits non-zero', async () => {
      process.env['NOTECOVE_PASSPHRASE'] = 'a long passphrase';
      client.encryptStorageDir.mockRejectedValue(new Error('disk full'));
      await expect(run(createEncryptCommand(), 'Work', 'E', '--path', '/enc')).rejects.toThrow(
        'process.exit'
      );
      expect(errs()).toMatch(/disk full/);
    });
  });

  describe('decrypt', () => {
    it('decrypts into a new directory', async () => {
      await run(createDecryptCommand(), 'Work', 'Work (plain)', '--path', '/plain');
      expect(client.decryptStorageDir).toHaveBeenCalledWith('a', {
        targetPath: '/plain',
        name: 'Work (plain)',
      });
      expect(out()).toMatch(/decrypted/i);
    });
  });

  describe('change-passphrase', () => {
    it('sends old and new', async () => {
      process.env['NOTECOVE_PASSPHRASE'] = 'old passphrase';
      process.env['NOTECOVE_NEW_PASSPHRASE'] = 'new passphrase';
      await run(createChangePassphraseCommand(), 'Work');
      expect(client.changeStorageDirPassphrase).toHaveBeenCalledWith(
        'a',
        'old passphrase',
        'new passphrase'
      );
    });

    it('reports a wrong passphrase', async () => {
      process.env['NOTECOVE_PASSPHRASE'] = 'bad';
      process.env['NOTECOVE_NEW_PASSPHRASE'] = 'new passphrase';
      client.changeStorageDirPassphrase.mockResolvedValue({ status: 'wrong-secret' });
      await expect(run(createChangePassphraseCommand(), 'Work')).rejects.toThrow('process.exit');
      expect(errs()).toMatch(/wrong/i);
    });
  });

  describe('unlock-mode', () => {
    it('switches to passwordless', async () => {
      await run(createUnlockModeCommand(), 'Work', 'passwordless');
      expect(client.setStorageDirUnlockMode).toHaveBeenCalledWith('a', 'passwordless', undefined);
    });

    it('switches to password with a local password', async () => {
      process.env['NOTECOVE_LOCAL_PASSWORD'] = 'local-pass-1';
      await run(createUnlockModeCommand(), 'Work', 'password');
      expect(client.setStorageDirUnlockMode).toHaveBeenCalledWith('a', 'password', 'local-pass-1');
    });

    it('rejects an unknown mode', async () => {
      await expect(run(createUnlockModeCommand(), 'Work', 'sometimes')).rejects.toThrow(
        'process.exit'
      );
      expect(client.setStorageDirUnlockMode).not.toHaveBeenCalled();
    });

    it('explains passwordless-unavailable', async () => {
      client.setStorageDirUnlockMode.mockResolvedValue({ status: 'passwordless-unavailable' });
      await expect(run(createUnlockModeCommand(), 'Work', 'passwordless')).rejects.toThrow(
        'process.exit'
      );
      expect(errs()).toMatch(/keychain/i);
    });
  });

  describe('change-local-password', () => {
    it('sends old and new', async () => {
      process.env['NOTECOVE_LOCAL_PASSWORD'] = 'old-local-1';
      process.env['NOTECOVE_NEW_LOCAL_PASSWORD'] = 'new-local-1';
      await run(createChangeLocalPasswordCommand(), 'Work');
      expect(client.changeStorageDirLocalPassword).toHaveBeenCalledWith(
        'a',
        'old-local-1',
        'new-local-1'
      );
    });

    it('explains not-password-mode', async () => {
      process.env['NOTECOVE_LOCAL_PASSWORD'] = 'old-local-1';
      process.env['NOTECOVE_NEW_LOCAL_PASSWORD'] = 'new-local-1';
      client.changeStorageDirLocalPassword.mockResolvedValue({ status: 'not-password-mode' });
      await expect(run(createChangeLocalPasswordCommand(), 'Work')).rejects.toThrow('process.exit');
      expect(errs()).toMatch(/password/);
    });
  });

  describe('remove-slot', () => {
    it('removes a slot', async () => {
      await run(createRemoveSlotCommand(), 'Work', 's1');
      expect(client.removeStorageDirSlot).toHaveBeenCalledWith('a', 's1');
      expect(out()).toMatch(/removed/i);
    });

    it('explains a refusal', async () => {
      client.removeStorageDirSlot.mockResolvedValue({
        status: 'refused',
        reason: 'last-passphrase-slot',
      });
      await expect(run(createRemoveSlotCommand(), 'Work', 's1')).rejects.toThrow('process.exit');
      expect(errs()).toMatch(/last passphrase/i);
    });
  });
});
