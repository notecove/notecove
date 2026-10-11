/**
 * SdKeyService: holds unlocked content keys for encrypted SDs, feeds the SdKeyRegistry, and
 * persists a per-profile local unlock cache (passwordless via safeStorage, or password-wrapped).
 */

import { mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import { SdKeyMaterial, keyIdToBytes } from '@shared/crypto/sd-key-material';
import { MemoryFs } from '@shared/crypto/__tests__/helpers/memory-fs';
import { SdKeyService, type KeySource, type SafeStorageLike, type SdRef } from '../sd-key-service';

const FAST = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };
const crypto = new NodeCryptoProvider();

function fakeSafeStorage(
  opts: { available?: boolean; backend?: string; failDecrypt?: boolean } = {}
): SafeStorageLike & { calls: { encrypt: number; decrypt: number } } {
  const calls = { encrypt: 0, decrypt: 0 };
  return {
    calls,
    isEncryptionAvailable: () => opts.available ?? true,
    getSelectedStorageBackend: () => opts.backend ?? 'keychain',
    encryptString: (s: string) => {
      calls.encrypt++;
      return Buffer.from('ss:' + Buffer.from(s).toString('base64'));
    },
    decryptString: (b: Buffer) => {
      calls.decrypt++;
      if (opts.failDecrypt) throw new Error('keychain changed');
      return Buffer.from(b.toString().slice(3), 'base64').toString();
    },
  };
}

const SD: SdRef = { id: 'sd-1', path: '/sd' };
const PASSPHRASE = 'correct horse battery staple';

describe('SdKeyService', () => {
  let cacheDir: string;
  let sdFs: MemoryFs;
  let registry: SdKeyRegistry;
  let contentKey: Uint8Array;
  let recoveryKey: string;
  let keyId: string;

  const makeService = (
    safeStorage = fakeSafeStorage(),
    extra: { keySources?: KeySource[]; registry?: SdKeyRegistry } = {}
  ): SdKeyService =>
    new SdKeyService({
      crypto,
      registry: extra.registry ?? registry,
      safeStorage,
      cacheDir,
      sdFs,
      argon2Params: FAST,
      ...(extra.keySources ? { keySources: extra.keySources } : {}),
    });

  const cacheFile = (): string => join(cacheDir, `${SD.id}.json`);

  beforeEach(async () => {
    cacheDir = await mkdtemp(join(tmpdir(), 'sd-key-service-'));
    sdFs = new MemoryFs();
    registry = new SdKeyRegistry();
    const created = await new SdKeyMaterial(crypto, sdFs, SD.path, {
      argon2Params: FAST,
    }).create({ passphrase: PASSPHRASE });
    contentKey = created.contentKey;
    recoveryKey = created.recoveryKey;
    keyId = created.keyId;
  });

  afterEach(async () => {
    await rm(cacheDir, { recursive: true, force: true });
  });

  const unlockedKey = (reg = registry): Uint8Array | null => {
    const r = reg.resolve(SD.path);
    return r?.state.kind === 'unlocked' ? r.state.contentKey : null;
  };

  describe('first unlock with the SD passphrase', () => {
    it('registers the SD unlocked with the right content key and keyId', async () => {
      const outcome = await makeService().unlock(SD, { passphrase: PASSPHRASE });

      expect(outcome).toEqual({ status: 'unlocked', mode: 'passwordless' });
      expect(Buffer.from(unlockedKey() as Uint8Array)).toEqual(Buffer.from(contentKey));
      const state = registry.resolve(SD.path)?.state;
      expect(state?.kind === 'unlocked' && Buffer.from(state.keyId)).toEqual(
        Buffer.from(keyIdToBytes(keyId))
      );
    });

    it('also unlocks with the recovery key', async () => {
      const outcome = await makeService().unlock(SD, { recoveryKey });
      expect(outcome.status).toBe('unlocked');
      expect(Buffer.from(unlockedKey() as Uint8Array)).toEqual(Buffer.from(contentKey));
    });

    it('rejects a wrong passphrase without touching the registry or writing a cache', async () => {
      const outcome = await makeService().unlock(SD, { passphrase: 'nope' });

      expect(outcome).toEqual({ status: 'wrong-secret' });
      expect(registry.resolve(SD.path)).toBeNull();
      expect(await readdir(cacheDir)).toEqual([]);
    });

    it('reports not-synced when the key files have not arrived', async () => {
      const outcome = await makeService().unlock(
        { id: 'sd-2', path: '/other' },
        { passphrase: PASSPHRASE }
      );
      expect(outcome.status).toBe('not-synced');
      expect(await readdir(cacheDir)).toEqual([]);
    });
  });

  describe('passwordless mode', () => {
    it('caches the content key under {cacheDir}/{sdId}.json, protected by safeStorage', async () => {
      const ss = fakeSafeStorage();
      await makeService(ss).unlock(SD, { passphrase: PASSPHRASE });

      expect(ss.calls.encrypt).toBe(1);
      const raw = await readFile(cacheFile(), 'utf8');
      const parsed = JSON.parse(raw) as { mode: string; keyId: string };
      expect(parsed.mode).toBe('passwordless');
      expect(parsed.keyId).toBe(keyId);
      // The raw key must not appear in the file in any common encoding
      expect(raw).not.toContain(Buffer.from(contentKey).toString('hex'));
      expect(raw).not.toContain(Buffer.from(contentKey).toString('base64'));
    });

    it('restore() after a restart unlocks without any secret', async () => {
      await makeService().unlock(SD, { passphrase: PASSPHRASE });

      const freshRegistry = new SdKeyRegistry();
      const result = await makeService(fakeSafeStorage(), { registry: freshRegistry }).restore(SD);

      expect(result).toEqual({ state: 'unlocked', mode: 'passwordless' });
      expect(Buffer.from(unlockedKey(freshRegistry) as Uint8Array)).toEqual(
        Buffer.from(contentKey)
      );
    });

    it('restore() leaves the SD locked when safeStorage can no longer decrypt', async () => {
      await makeService().unlock(SD, { passphrase: PASSPHRASE });

      const freshRegistry = new SdKeyRegistry();
      const result = await makeService(fakeSafeStorage({ failDecrypt: true }), {
        registry: freshRegistry,
      }).restore(SD);

      expect(result.state).toBe('locked');
      expect(freshRegistry.resolve(SD.path)?.state.kind).toBe('locked');
    });

    it('restore() leaves the SD locked when the cached keyId no longer matches KEYINFO', async () => {
      await makeService().unlock(SD, { passphrase: PASSPHRASE });
      // The SD was re-keyed elsewhere: replace KEYINFO's keyId
      const other = new MemoryFs();
      const created = await new SdKeyMaterial(crypto, other, SD.path, {
        argon2Params: FAST,
      }).create({ passphrase: 'x' });
      expect(created.keyId).not.toBe(keyId);
      const swapped = new SdKeyService({
        crypto,
        registry: new SdKeyRegistry(),
        safeStorage: fakeSafeStorage(),
        cacheDir,
        sdFs: other,
        argon2Params: FAST,
      });

      expect((await swapped.restore(SD)).state).toBe('locked');
    });

    it('restore() with no cache registers the SD locked', async () => {
      const result = await makeService().restore(SD);
      expect(result).toEqual({ state: 'locked', mode: null });
      expect(registry.resolve(SD.path)?.state.kind).toBe('locked');
    });

    it('restore() still unlocks when KEYINFO has not synced yet (cached key is trusted)', async () => {
      await makeService().unlock(SD, { passphrase: PASSPHRASE });
      const freshRegistry = new SdKeyRegistry();
      const empty = new SdKeyService({
        crypto,
        registry: freshRegistry,
        safeStorage: fakeSafeStorage(),
        cacheDir,
        sdFs: new MemoryFs(),
        argon2Params: FAST,
      });
      expect((await empty.restore(SD)).state).toBe('unlocked');
    });

    it('cannot be locked: lock() is refused and the SD stays unlocked', async () => {
      const svc = makeService();
      await svc.unlock(SD, { passphrase: PASSPHRASE });

      expect(await svc.lock(SD)).toEqual({ status: 'not-lockable' });
      expect(registry.resolve(SD.path)?.state.kind).toBe('unlocked');
    });
  });

  describe('password mode', () => {
    const LOCAL = 'my local password';

    it('wraps the key with the local password; nothing is handed to safeStorage', async () => {
      const ss = fakeSafeStorage();
      const outcome = await makeService(ss).unlock(
        SD,
        { passphrase: PASSPHRASE },
        { mode: 'password', localPassword: LOCAL }
      );

      expect(outcome).toEqual({ status: 'unlocked', mode: 'password' });
      expect(ss.calls.encrypt).toBe(0);
      const raw = await readFile(cacheFile(), 'utf8');
      expect(JSON.parse(raw)).toMatchObject({ mode: 'password' });
      expect(raw).not.toContain(Buffer.from(contentKey).toString('base64'));
    });

    it('requires a local password when password mode is chosen', async () => {
      const outcome = await makeService().unlock(
        SD,
        { passphrase: PASSPHRASE },
        { mode: 'password' }
      );
      expect(outcome).toEqual({ status: 'local-password-required' });
      expect(registry.resolve(SD.path)).toBeNull();
    });

    it('restore() starts locked; unlocking with the local password needs no SD passphrase', async () => {
      await makeService().unlock(
        SD,
        { passphrase: PASSPHRASE },
        { mode: 'password', localPassword: LOCAL }
      );

      const freshRegistry = new SdKeyRegistry();
      const svc = makeService(fakeSafeStorage(), { registry: freshRegistry });
      expect(await svc.restore(SD)).toEqual({ state: 'locked', mode: 'password' });

      expect(await svc.unlock(SD, { localPassword: 'wrong' })).toEqual({ status: 'wrong-secret' });
      expect(freshRegistry.resolve(SD.path)?.state.kind).toBe('locked');

      expect(await svc.unlock(SD, { localPassword: LOCAL })).toEqual({
        status: 'unlocked',
        mode: 'password',
      });
      expect(Buffer.from(unlockedKey(freshRegistry) as Uint8Array)).toEqual(
        Buffer.from(contentKey)
      );
    });

    it('a local-password unlock with no cache reports no-cached-key', async () => {
      expect(await makeService().unlock(SD, { localPassword: LOCAL })).toEqual({
        status: 'no-cached-key',
      });
    });

    it('lock() locks the SD and zeroes the key held by the registry', async () => {
      const svc = makeService();
      await svc.unlock(SD, { passphrase: PASSPHRASE }, { mode: 'password', localPassword: LOCAL });
      const held = unlockedKey() as Uint8Array;

      expect(await svc.lock(SD)).toEqual({ status: 'locked' });
      expect(registry.resolve(SD.path)?.state.kind).toBe('locked');
      expect([...held].every((b) => b === 0)).toBe(true);
    });

    it('changeLocalPassword() re-wraps; the old password stops working', async () => {
      const svc = makeService();
      await svc.unlock(SD, { passphrase: PASSPHRASE }, { mode: 'password', localPassword: LOCAL });

      expect(await svc.changeLocalPassword(SD, 'bad', 'new local')).toEqual({
        status: 'wrong-secret',
      });
      expect(await svc.changeLocalPassword(SD, LOCAL, 'new local')).toEqual({ status: 'changed' });

      await svc.lock(SD);
      expect((await svc.unlock(SD, { localPassword: LOCAL })).status).toBe('wrong-secret');
      expect((await svc.unlock(SD, { localPassword: 'new local' })).status).toBe('unlocked');
    });

    it('changeLocalPassword() is refused outside password mode', async () => {
      const svc = makeService();
      await svc.unlock(SD, { passphrase: PASSPHRASE });
      expect(await svc.changeLocalPassword(SD, 'a', 'b')).toEqual({ status: 'not-password-mode' });
    });
  });

  describe('no usable keyring (basic_text / unavailable)', () => {
    it.each([
      ['basic_text backend', { backend: 'basic_text' }],
      ['encryption unavailable', { available: false }],
    ])('forces password mode: %s', async (_name, opts) => {
      const ss = fakeSafeStorage(opts);
      const svc = makeService(ss);
      expect(svc.passwordlessAvailable()).toBe(false);

      // Asking for passwordless, or not choosing, both need a local password
      expect(await svc.unlock(SD, { passphrase: PASSPHRASE })).toEqual({
        status: 'local-password-required',
      });
      expect(await svc.unlock(SD, { passphrase: PASSPHRASE }, { mode: 'passwordless' })).toEqual({
        status: 'local-password-required',
      });
      expect(registry.resolve(SD.path)).toBeNull();

      const outcome = await svc.unlock(SD, { passphrase: PASSPHRASE }, { localPassword: 'pw' });
      expect(outcome).toEqual({ status: 'unlocked', mode: 'password' });
      expect(ss.calls.encrypt).toBe(0);
    });

    it('setUnlockMode(passwordless) is refused', async () => {
      const svc = makeService(fakeSafeStorage({ backend: 'basic_text' }));
      await svc.unlock(SD, { passphrase: PASSPHRASE }, { localPassword: 'pw' });
      expect(await svc.setUnlockMode(SD, 'passwordless')).toEqual({
        status: 'passwordless-unavailable',
      });
    });

    it('a pre-existing passwordless cache is not trusted when the keyring is now basic_text', async () => {
      await makeService().unlock(SD, { passphrase: PASSPHRASE });
      const freshRegistry = new SdKeyRegistry();
      const svc = makeService(fakeSafeStorage({ backend: 'basic_text' }), {
        registry: freshRegistry,
      });
      expect((await svc.restore(SD)).state).toBe('locked');
    });
  });

  describe('setUnlockMode', () => {
    it('switches passwordless → password → passwordless, rewriting the cache each time', async () => {
      const svc = makeService();
      await svc.unlock(SD, { passphrase: PASSPHRASE });

      expect(await svc.setUnlockMode(SD, 'password')).toEqual({
        status: 'local-password-required',
      });
      expect(await svc.setUnlockMode(SD, 'password', 'pw')).toEqual({
        status: 'changed',
        mode: 'password',
      });
      expect(JSON.parse(await readFile(cacheFile(), 'utf8'))).toMatchObject({ mode: 'password' });

      expect(await svc.setUnlockMode(SD, 'passwordless')).toEqual({
        status: 'changed',
        mode: 'passwordless',
      });
      expect(JSON.parse(await readFile(cacheFile(), 'utf8'))).toMatchObject({
        mode: 'passwordless',
      });
      // Still unlocked throughout
      expect(registry.resolve(SD.path)?.state.kind).toBe('unlocked');
    });

    it('is refused while the SD is locked', async () => {
      const svc = makeService();
      await svc.unlock(SD, { passphrase: PASSPHRASE }, { mode: 'password', localPassword: 'pw' });
      await svc.lock(SD);
      expect(await svc.setUnlockMode(SD, 'passwordless')).toEqual({ status: 'locked' });
    });
  });

  describe('changeSdPassphrase', () => {
    it('makes the new passphrase work and retires the old one; recovery key still works', async () => {
      const svc = makeService();
      await svc.unlock(SD, { passphrase: PASSPHRASE });

      expect(await svc.changeSdPassphrase(SD, 'wrong', 'new pass')).toEqual({
        status: 'wrong-secret',
      });
      expect(await svc.changeSdPassphrase(SD, PASSPHRASE, 'new pass')).toEqual({
        status: 'changed',
      });

      const material = new SdKeyMaterial(crypto, sdFs, SD.path, { argon2Params: FAST });
      expect((await material.unlock({ passphrase: 'new pass' })).status).toBe('unlocked');
      expect((await material.unlock({ passphrase: PASSPHRASE })).status).toBe('wrong-secret');
      expect((await material.unlock({ recoveryKey })).status).toBe('unlocked');
    });
  });

  describe('slots', () => {
    it('listSlots() lists the passphrase and recovery slots', async () => {
      const slots = await makeService().listSlots(SD);
      expect(slots.map((s) => s.kind).sort()).toEqual(['passphrase', 'recovery']);
    });

    it('removeSlot() deletes an extra passphrase slot', async () => {
      const service = makeService();
      await service.unlock(SD, { passphrase: PASSPHRASE });
      const added = await new SdKeyMaterial(crypto, sdFs, SD.path, {
        argon2Params: FAST,
      }).addPassphraseSlot(contentKey, 'second passphrase');

      expect(await service.removeSlot(SD, added)).toEqual({ status: 'removed' });
      expect((await service.listSlots(SD)).map((s) => s.slotId)).not.toContain(added);
    });

    it('removeSlot() refuses the last passphrase slot', async () => {
      const service = makeService();
      const only = (await service.listSlots(SD)).find((s) => s.kind === 'passphrase');
      expect(await service.removeSlot(SD, only?.slotId as string)).toEqual({
        status: 'refused',
        reason: 'last-passphrase-slot',
      });
      expect(await service.listSlots(SD)).toHaveLength(2);
    });

    it('removeSlot() of an unknown slot is a no-op (another device may have removed it)', async () => {
      const service = makeService();
      expect(await service.removeSlot(SD, 'no-such-slot')).toEqual({ status: 'removed' });
      expect(await service.listSlots(SD)).toHaveLength(2);
    });

    it('removeSlot() refuses the recovery slot', async () => {
      const service = makeService();
      const rec = (await service.listSlots(SD)).find((s) => s.kind === 'recovery');
      expect(await service.removeSlot(SD, rec?.slotId as string)).toEqual({
        status: 'refused',
        reason: 'recovery-slot-protected',
      });
    });
  });

  describe('forget', () => {
    it('removes the cache file and unregisters the SD', async () => {
      const svc = makeService();
      await svc.unlock(SD, { passphrase: PASSPHRASE });
      await svc.forget(SD);

      expect(await readdir(cacheDir)).toEqual([]);
      expect(registry.resolve(SD.path)).toBeNull();
      // Idempotent
      await expect(svc.forget(SD)).resolves.toBeUndefined();
    });
  });

  describe('status', () => {
    it('reports mode and lock state', async () => {
      const svc = makeService();
      expect(await svc.status(SD)).toEqual({ mode: null, state: 'unregistered' });

      await svc.unlock(SD, { passphrase: PASSPHRASE }, { mode: 'password', localPassword: 'pw' });
      expect(await svc.status(SD)).toEqual({ mode: 'password', state: 'unlocked' });

      await svc.lock(SD);
      expect(await svc.status(SD)).toEqual({ mode: 'password', state: 'locked' });
    });
  });

  describe('pluggable KeySource', () => {
    it('restore() falls back to a KeySource when there is no local cache', async () => {
      const source: KeySource = {
        name: 'test-headless',
        load: jest.fn(async (sdId: string) => (sdId === SD.id ? contentKey.slice() : null)),
      };
      const svc = makeService(fakeSafeStorage(), { keySources: [source] });

      expect(await svc.restore(SD)).toEqual({ state: 'unlocked', mode: null });
      expect(Buffer.from(unlockedKey() as Uint8Array)).toEqual(Buffer.from(contentKey));
    });

    it('treats a KeySource that returns null as no key', async () => {
      const source: KeySource = { name: 'empty', load: async () => null };
      const svc = makeService(fakeSafeStorage(), { keySources: [source] });
      expect(await svc.restore(SD)).toEqual({ state: 'locked', mode: null });
    });
  });

  describe('createSd', () => {
    const NEW: SdRef = { id: 'sd-new', path: '/new-sd' };

    it('writes key material, registers the SD unlocked and caches the key', async () => {
      const svc = makeService();

      const created = await svc.createSd(NEW, { passphrase: PASSPHRASE });

      expect(created.recoveryKey).toMatch(/\S+/);
      expect(created.mode).toBe('passwordless');
      expect(
        await new SdKeyMaterial(crypto, sdFs, NEW.path, { argon2Params: FAST }).readKeyId()
      ).toBe(created.keyId);
      const r = registry.resolve(NEW.path);
      expect(r?.state.kind).toBe('unlocked');
      // a fresh service (restart) restores it from the cache
      const fresh = makeService(fakeSafeStorage(), { registry: new SdKeyRegistry() });
      expect(await fresh.restore(NEW)).toEqual({ state: 'unlocked', mode: 'passwordless' });
    });

    it('unlocks again with the passphrase and with the recovery key', async () => {
      const svc = makeService();
      const created = await svc.createSd(NEW, { passphrase: PASSPHRASE });
      const other = makeService(fakeSafeStorage(), { registry: new SdKeyRegistry() });
      expect((await other.unlock(NEW, { passphrase: PASSPHRASE })).status).toBe('unlocked');
      expect((await other.unlock(NEW, { recoveryKey: created.recoveryKey })).status).toBe(
        'unlocked'
      );
    });

    it('supports password mode and then needs the local password', async () => {
      const svc = makeService();
      const created = await svc.createSd(NEW, {
        passphrase: PASSPHRASE,
        mode: 'password',
        localPassword: 'local-pw',
      });
      expect(created.mode).toBe('password');
      await svc.lock(NEW);
      expect((await svc.unlock(NEW, { localPassword: 'local-pw' })).status).toBe('unlocked');
    });

    it('requires a local password for password mode', async () => {
      await expect(
        makeService().createSd(NEW, { passphrase: PASSPHRASE, mode: 'password' })
      ).rejects.toThrow(/local password/i);
      expect(registry.resolve(NEW.path)).toBeNull();
    });

    it('falls back to password mode when no OS keyring is available', async () => {
      const svc = makeService(fakeSafeStorage({ available: false }));
      await expect(svc.createSd(NEW, { passphrase: PASSPHRASE })).rejects.toThrow(
        /local password/i
      );
      const ok = await svc.createSd(NEW, { passphrase: PASSPHRASE, localPassword: 'pw' });
      expect(ok.mode).toBe('password');
    });

    it('refuses an SD that already has a key set', async () => {
      await expect(makeService().createSd(SD, { passphrase: 'x' })).rejects.toThrow(/already/i);
    });
  });

  it('survives a corrupt cache file by treating the SD as locked', async () => {
    await writeFile(cacheFile(), '{not json');
    const result = await makeService().restore(SD);
    expect(result).toEqual({ state: 'locked', mode: null });
  });
});
