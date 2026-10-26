/**
 * HeadlessSdKeyService: the ELECTRON_RUN_AS_NODE=1 daemon's replacement for
 * SdKeyService — resolves a secret via sd-key-resolution.ts's keystore/env/TTY chain
 * once per process start and holds the derived content key in memory only, with no
 * safeStorage-backed local cache and no lock/unlock UI loop.
 */

import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import { SdKeyMaterial } from '@shared/crypto/sd-key-material';
import { MemoryFs } from '@shared/crypto/__tests__/helpers/memory-fs';
import type { SdKeyResolutionIo, KeystoreProvider } from '@notecove/shared';
import { HeadlessSdKeyService, type HeadlessSdKeyServiceSdRef } from '../headless-sd-key-service';

const FAST = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };
const crypto = new NodeCryptoProvider();
const SD: HeadlessSdKeyServiceSdRef = { id: 'sd-1', path: '/sd' };
const PASSPHRASE = 'correct horse battery staple';
const ENV_VAR = 'NOTECOVE_SD_PASSPHRASE';

function fakeIo(overrides: Partial<SdKeyResolutionIo> = {}): SdKeyResolutionIo {
  return {
    env: {},
    isTTY: false,
    readStdinLine: () => Promise.resolve(''),
    promptHidden: () => Promise.resolve(''),
    confirm: () => Promise.resolve(false),
    ...overrides,
  };
}

describe('HeadlessSdKeyService', () => {
  let sdFs: MemoryFs;
  let registry: SdKeyRegistry;

  const makeService = (io: SdKeyResolutionIo, keystore: KeystoreProvider | null = null) =>
    new HeadlessSdKeyService({ crypto, registry, sdFs, io, keystore });

  beforeEach(async () => {
    sdFs = new MemoryFs();
    registry = new SdKeyRegistry();
    await new SdKeyMaterial(crypto, sdFs, SD.path, { argon2Params: FAST }).create({
      passphrase: PASSPHRASE,
    });
  });

  const unlockedKey = (): Uint8Array | null => {
    const r = registry.resolve(SD.path);
    return r?.state.kind === 'unlocked' ? r.state.contentKey : null;
  };

  describe('restore (startup)', () => {
    it('resolves the secret from the env var and registers the SD unlocked', async () => {
      const service = makeService(fakeIo({ env: { [ENV_VAR]: PASSPHRASE } }));

      const result = await service.restore(SD);

      expect(result).toEqual({ state: 'unlocked', mode: 'passwordless' });
      expect(unlockedKey()).not.toBeNull();
    });

    it('leaves the SD locked when no secret can be resolved (no TTY, no env, no keystore)', async () => {
      const service = makeService(fakeIo());

      const result = await service.restore(SD);

      expect(result).toEqual({ state: 'locked', mode: null });
      expect(registry.resolve(SD.path)?.state.kind).toBe('locked');
    });

    it('leaves the SD locked (never throws) when the resolved secret is wrong', async () => {
      const service = makeService(fakeIo({ env: { [ENV_VAR]: 'wrong passphrase entirely' } }));

      const result = await service.restore(SD);

      expect(result).toEqual({ state: 'locked', mode: null });
      expect(unlockedKey()).toBeNull();
    });

    it('prefers a running native keystore over the env var', async () => {
      const keystore: KeystoreProvider = {
        name: 'fake keystore',
        probe: () => Promise.resolve(true),
        get: () => Promise.resolve(PASSPHRASE),
        set: () => Promise.resolve(),
      };
      const service = makeService(
        fakeIo({ env: { [ENV_VAR]: 'wrong passphrase entirely' } }),
        keystore
      );

      const result = await service.restore(SD);

      expect(result).toEqual({ state: 'unlocked', mode: 'passwordless' });
    });
  });

  describe('unlock', () => {
    it('unlocks with the correct passphrase and registers the content key', async () => {
      const service = makeService(fakeIo());

      const outcome = await service.unlock(SD, { passphrase: PASSPHRASE });

      expect(outcome).toEqual({ status: 'unlocked', mode: 'passwordless' });
      expect(unlockedKey()).not.toBeNull();
    });

    it('reports wrong-secret for an incorrect passphrase, without registering a key', async () => {
      const service = makeService(fakeIo());

      const outcome = await service.unlock(SD, { passphrase: 'nope' });

      expect(outcome).toEqual({ status: 'wrong-secret' });
      expect(unlockedKey()).toBeNull();
    });

    it('reports no-cached-key for a local-password unlock attempt: headless never caches one', async () => {
      const service = makeService(fakeIo());

      const outcome = await service.unlock(SD, { localPassword: 'whatever' });

      expect(outcome).toEqual({ status: 'no-cached-key' });
    });
  });

  describe('lock', () => {
    it('is always not-lockable: headless has no local-password cache to re-derive from', async () => {
      const service = makeService(fakeIo());
      await service.unlock(SD, { passphrase: PASSPHRASE });

      const outcome = await service.lock(SD);

      expect(outcome).toEqual({ status: 'not-lockable' });
      // Locking must be a no-op: the key stays registered since there is nothing that
      // could ever re-unlock it afterwards.
      expect(unlockedKey()).not.toBeNull();
    });
  });

  describe('status', () => {
    it('reports unregistered before restore/unlock has run', async () => {
      const service = makeService(fakeIo());

      expect(await service.status(SD)).toEqual({ mode: null, state: 'unregistered' });
    });

    it('reports locked mode null after a failed restore', async () => {
      const service = makeService(fakeIo());
      await service.restore(SD);

      expect(await service.status(SD)).toEqual({ mode: null, state: 'locked' });
    });

    it('reports unlocked with mode passwordless after a successful unlock', async () => {
      const service = makeService(fakeIo());
      await service.unlock(SD, { passphrase: PASSPHRASE });

      expect(await service.status(SD)).toEqual({ mode: 'passwordless', state: 'unlocked' });
    });
  });
});
