/**
 * Profile presence over plain and encrypted storage directories.
 *
 * Presence files live at {sd}/profiles/{profileId}.json, which is not on the
 * encryption plaintext allowlist, so inside an encrypted SD they are NCE1
 * ciphertext. The manager and reader must not notice.
 */

import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import { EncryptingFileSystemAdapter } from '@shared/crypto/encrypting-fs-adapter';
import { MemoryFs } from '@shared/crypto/__tests__/helpers/memory-fs';
import type { CachedProfilePresence, FileSystemAdapter } from '@notecove/shared';
import { ProfilePresenceManager } from '../profile-presence-manager';
import { ProfilePresenceReader } from '../profile-presence-reader';

const crypto = new NodeCryptoProvider();
const SD = '/sd';
const SD_ID = 'sd-1';
const PROFILE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const INSTANCE_ID = 'BBBBBBBBBBBBBBBBBBBBBB';

interface Rig {
  fs: FileSystemAdapter;
  raw: MemoryFs;
  registry: SdKeyRegistry | null;
}

const modes: [string, () => Rig][] = [
  [
    'plain',
    () => {
      const raw = new MemoryFs();
      return { fs: raw, raw, registry: null };
    },
  ],
  [
    'encrypted',
    () => {
      const raw = new MemoryFs();
      const registry = new SdKeyRegistry();
      registry.registerUnlocked(SD, crypto.randomBytes(16), crypto.randomBytes(32));
      return { fs: new EncryptingFileSystemAdapter(raw, registry, crypto), raw, registry };
    },
  ],
];

function makeDb(): {
  getState: jest.Mock;
  cache: Map<string, CachedProfilePresence>;
  getProfilePresenceCache: jest.Mock;
  upsertProfilePresenceCache: jest.Mock;
  getProfilePresenceCacheBySd: jest.Mock;
} {
  const cache = new Map<string, CachedProfilePresence>();
  return {
    cache,
    getState: jest.fn(async (key: string) => {
      if (key === 'userHandle') return '@testuser';
      if (key === 'username') return 'Test User';
      return null;
    }),
    getProfilePresenceCache: jest.fn(async (profileId: string, sdId: string) => {
      return cache.get(`${profileId}:${sdId}`) ?? null;
    }),
    upsertProfilePresenceCache: jest.fn(async (p: CachedProfilePresence) => {
      cache.set(`${p.profileId}:${p.sdId}`, p);
    }),
    getProfilePresenceCacheBySd: jest.fn(async (sdId: string) =>
      Array.from(cache.values()).filter((p) => p.sdId === sdId)
    ),
  };
}

describe.each(modes)('profile presence over %s adapter', (mode, makeRig) => {
  let rig: Rig;
  let db: ReturnType<typeof makeDb>;
  let manager: ProfilePresenceManager;
  let reader: ProfilePresenceReader;

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    rig = makeRig();
    db = makeDb();
    manager = new ProfilePresenceManager(rig.fs, db as never, {
      profileId: PROFILE_ID,
      instanceId: INSTANCE_ID,
      profileName: 'Test Profile',
      hostname: 'test-host.local',
      platform: 'darwin',
      appVersion: '1.2.3',
    });
    reader = new ProfilePresenceReader(rig.fs, db as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('writes a presence file that the reader reads back', async () => {
    await manager.writePresence(SD);
    const presence = await reader.readAndCachePresence(SD, SD_ID, PROFILE_ID);
    expect(presence).toMatchObject({
      profileId: PROFILE_ID,
      instanceId: INSTANCE_ID,
      profileName: 'Test Profile',
      user: '@testuser',
      username: 'Test User',
      hostname: 'test-host.local',
      appVersion: '1.2.3',
    });
    expect(db.upsertProfilePresenceCache).toHaveBeenCalledTimes(1);
  });

  it('lists every presence file in the SD', async () => {
    await manager.writePresence(SD);
    const second = new ProfilePresenceManager(rig.fs, db as never, {
      profileId: 'CCCCCCCCCCCCCCCCCCCCCC',
      instanceId: INSTANCE_ID,
      profileName: 'Other',
      hostname: 'other-host',
      platform: 'darwin',
      appVersion: '1.2.3',
    });
    await second.writePresence(SD);
    const all = await reader.readAllPresenceFiles(SD, SD_ID);
    expect(all.map((p) => p.profileName).sort()).toEqual(['Other', 'Test Profile']);
  });

  it(`stores the file as ${mode === 'encrypted' ? 'ciphertext' : 'plain JSON'}`, async () => {
    await manager.writePresence(SD);
    const stored = rig.raw.files.get(`${SD}/profiles/${PROFILE_ID}.json`) ?? new Uint8Array();
    const leaks = Buffer.from(stored).includes(Buffer.from('test-host.local'));
    expect(leaks).toBe(mode === 'plain');
  });

  if (mode === 'encrypted') {
    it('falls back to the cached value when the SD is locked', async () => {
      await manager.writePresence(SD);
      await reader.readAndCachePresence(SD, SD_ID, PROFILE_ID);
      rig.registry?.lock(SD);
      const presence = await reader.readAndCachePresence(SD, SD_ID, PROFILE_ID);
      expect(presence?.profileName).toBe('Test Profile');
    });
  }
});
