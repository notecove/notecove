/**
 * @jest-environment node
 */
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Profile } from '@notecove/shared';

const mockInit = jest.fn();
jest.mock('../profile-database-init', () => ({
  initializeProfileDatabase: (...args: unknown[]) => mockInit(...args),
}));
jest.mock('../sd-folder-icon', () => ({ setSDFolderIcon: jest.fn() }));
jest.mock('../sd-id-migration', () => ({
  checkIsExistingSd: jest.fn(async (p: string) => existsSync(join(p, 'SD_ID'))),
}));

import { ProfileStorage } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../storage/node-fs-adapter';
import { createProfileWithConfig, type ProfileCreationDeps } from '../profile-creation';
import type { SdKeyService } from '../storage/sd-key-service';

describe('createProfileWithConfig', () => {
  let root: string;
  let storage: ProfileStorage;
  let deps: ProfileCreationDeps;
  const createKeyService = jest.fn(() => ({}) as unknown as SdKeyService);

  const profiles = async (): Promise<Profile[]> => (await storage.loadProfiles()).profiles;

  beforeEach(async () => {
    mockInit.mockReset();
    createKeyService.mockClear();
    root = await mkdtemp(join(tmpdir(), 'nc-profcreate-'));
    storage = new ProfileStorage(new NodeFileSystemAdapter(), root);
    deps = { storage, isDevBuild: false, createKeyService };
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('passes the encryption options through and returns the recovery key', async () => {
    mockInit.mockResolvedValue({ sdId: 'x', sdUuid: 'x', recoveryKey: 'AAAA-BBBB' });
    const result = await createProfileWithConfig(deps, {
      name: 'Secret',
      mode: 'local',
      encryption: { passphrase: 'correct horse' },
    });
    expect(result.recoveryKey).toBe('AAAA-BBBB');
    expect(mockInit).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      'Default',
      expect.objectContaining({ passphrase: 'correct horse' })
    );
    expect(createKeyService).toHaveBeenCalledWith(result.id);
    expect(await profiles()).toHaveLength(1);
  });

  describe('on a device without a system keyring (passwordless unavailable)', () => {
    beforeEach(() => {
      deps = { ...deps, passwordlessAvailable: () => false };
    });

    it('rejects an automatic-unlock encrypted profile up front, leaving nothing behind', async () => {
      await expect(
        createProfileWithConfig(deps, {
          name: 'Secret',
          mode: 'local',
          encryption: { passphrase: 'correct horse' },
        })
      ).rejects.toThrow(/system keyring.*local password/i);
      expect(await profiles()).toHaveLength(0);
      expect(mockInit).not.toHaveBeenCalled();
    });

    it('rejects attaching in automatic-unlock mode up front', async () => {
      await expect(
        createProfileWithConfig(deps, {
          name: 'Joined',
          mode: 'local',
          attachEncrypted: { secret: { passphrase: 'correct horse' } },
        })
      ).rejects.toThrow(/system keyring.*local password/i);
      expect(await profiles()).toHaveLength(0);
    });

    it('creates an encrypted profile when a local password is supplied', async () => {
      mockInit.mockResolvedValue({ sdId: 'x', sdUuid: 'x', recoveryKey: 'AAAA-BBBB' });
      const result = await createProfileWithConfig(deps, {
        name: 'Secret',
        mode: 'local',
        encryption: { passphrase: 'correct horse', mode: 'password', localPassword: 'pw' },
      });
      expect(result.recoveryKey).toBe('AAAA-BBBB');
      expect(await profiles()).toHaveLength(1);
    });

    it('still creates plain profiles', async () => {
      mockInit.mockResolvedValue({ sdId: 'x', sdUuid: 'x' });
      await createProfileWithConfig(deps, { name: 'Plain', mode: 'local' });
      expect(await profiles()).toHaveLength(1);
    });
  });

  it('does not touch encryption for plain profiles', async () => {
    mockInit.mockResolvedValue({ sdId: 'x', sdUuid: 'x' });
    const result = await createProfileWithConfig(deps, { name: 'Plain', mode: 'local' });
    expect(result.recoveryKey).toBeUndefined();
    expect(mockInit.mock.calls[0]?.[3]).toBeUndefined();
    expect(createKeyService).not.toHaveBeenCalled();
  });

  it('rejects an existing storage space without leaving anything behind', async () => {
    const sd = join(root, 'existing');
    await mkdir(sd);
    await writeFile(join(sd, 'SD_ID'), 'abc');
    await expect(
      createProfileWithConfig(deps, {
        name: 'X',
        mode: 'custom',
        storagePath: sd,
        encryption: { passphrase: 'correct horse' },
      })
    ).rejects.toThrow(/existing storage directory/);
    expect(await profiles()).toHaveLength(0);
    expect(mockInit).not.toHaveBeenCalled();
    expect(existsSync(join(sd, 'SD_ID'))).toBe(true);
  });

  it('rolls back the profile, its data dir and the folder it created when init fails', async () => {
    mockInit.mockRejectedValue(new Error('boom'));
    const parent = join(root, 'parent');
    await mkdir(parent);
    await expect(
      createProfileWithConfig(deps, {
        name: 'X',
        mode: 'custom',
        storagePath: parent,
        customSdName: 'Vault',
        encryption: { passphrase: 'correct horse' },
      })
    ).rejects.toThrow('boom');
    expect(await profiles()).toHaveLength(0);
    expect(await readdir(parent)).toEqual([]);
    expect(await readdir(join(root, 'profiles')).catch(() => [])).toEqual([]);
  });

  it('rejects an invalid unlock mode and a missing local password before creating anything', async () => {
    await expect(
      createProfileWithConfig(deps, {
        name: 'X',
        mode: 'local',
        encryption: { passphrase: 'correct horse', mode: 'password' },
      })
    ).rejects.toThrow(/local password/);
    await expect(
      createProfileWithConfig(deps, {
        name: 'X',
        mode: 'local',
        encryption: { passphrase: 'correct horse', mode: 'bogus' as never },
      })
    ).rejects.toThrow(/unlock mode/);
    expect(await profiles()).toHaveLength(0);
  });

  describe('existing encrypted storage directory', () => {
    let sd: string;
    beforeEach(async () => {
      sd = join(root, 'enc');
      await mkdir(sd);
      await writeFile(join(sd, 'SD_ID'), 'abc');
      await writeFile(join(sd, 'SD_VERSION'), '2');
    });

    it('attaches with the secret and never reports a recovery key', async () => {
      mockInit.mockResolvedValue({ sdId: 'abc', sdUuid: 'abc' });
      const result = await createProfileWithConfig(deps, {
        name: 'Joined',
        mode: 'custom',
        storagePath: sd,
        attachEncrypted: {
          secret: { passphrase: 'correct horse' },
          mode: 'password',
          localPassword: 'lp',
        },
      });
      expect(result.recoveryKey).toBeUndefined();
      expect(mockInit).toHaveBeenCalledWith(
        expect.any(String),
        sd,
        expect.any(String),
        expect.objectContaining({
          secret: { passphrase: 'correct horse' },
          mode: 'password',
          localPassword: 'lp',
        })
      );
      expect(createKeyService).toHaveBeenCalledWith(result.id);
    });

    it('refuses an encrypted folder when no secret was given, leaving nothing behind', async () => {
      await expect(
        createProfileWithConfig(deps, { name: 'X', mode: 'custom', storagePath: sd })
      ).rejects.toThrow(/encrypted/);
      expect(await profiles()).toHaveLength(0);
      expect(mockInit).not.toHaveBeenCalled();
    });

    it('rolls the profile back when the secret is wrong, keeping the folder', async () => {
      mockInit.mockRejectedValue(new Error('Wrong passphrase'));
      await expect(
        createProfileWithConfig(deps, {
          name: 'X',
          mode: 'custom',
          storagePath: sd,
          attachEncrypted: { secret: { passphrase: 'nope nope nope' } },
        })
      ).rejects.toThrow(/wrong passphrase/i);
      expect(await profiles()).toHaveLength(0);
      expect(existsSync(join(sd, 'SD_ID'))).toBe(true);
    });

    it('rejects attach options for a folder that is not an encrypted storage directory', async () => {
      const plain = join(root, 'plain');
      await mkdir(plain);
      await expect(
        createProfileWithConfig(deps, {
          name: 'X',
          mode: 'custom',
          storagePath: plain,
          attachEncrypted: { secret: { passphrase: 'correct horse' } },
        })
      ).rejects.toThrow(/not an encrypted storage directory/);
      expect(await profiles()).toHaveLength(0);
    });
  });
});
