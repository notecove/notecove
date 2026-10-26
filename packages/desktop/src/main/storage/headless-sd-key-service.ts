/**
 * HeadlessSdKeyService: the ELECTRON_RUN_AS_NODE=1 daemon's drop-in replacement for
 * SdKeyService (see `sd-key-service-factory.ts`), which cannot run there — it imports
 * Electron's `app`/`safeStorage`, both unavailable once Electron is running as plain
 * Node. Per ADR/architecture/headless-disconnected-mode.md ("Key Access for Standalone
 * Processes"), this reuses the same keystore/env/TTY secret-resolution chain already
 * built for `notecove link`/`notecove sync-agent` (`resolveSdSecret`), rather than
 * inventing a second one.
 *
 * Confirmed scope (A4): resolve each encrypted SD's secret once per process start and
 * hold the derived content key in the shared `SdKeyRegistry` for the daemon's lifetime —
 * no safeStorage-backed local cache, no local-password wrapping, no lock/unlock UI loop.
 * `lock()` is therefore always `not-lockable`: there is nothing here that could ever
 * re-derive the key afterwards, unlike SdKeyService's password mode, so refusing to drop
 * it is the only safe behavior. An `unlocked` SD is reported with `mode: 'passwordless'`
 * only because `UnlockMode` has no third "not locally cached at all" option — it reflects
 * "cannot be locked this session", not an actual OS-keyring-backed passwordless cache.
 */

import type { FileSystemAdapter } from '@notecove/shared';
import {
  resolveSdSecret,
  type KeystoreProvider,
  type SdKeyResolutionIo,
  type SdSecretOptions,
} from '@notecove/shared';
import type { CryptoProvider } from '@shared/crypto/crypto-provider';
import { SdKeyMaterial, keyIdToBytes } from '@shared/crypto/sd-key-material';
import type { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import type {
  RestoreResult,
  SdKeyServiceStatus,
  SdUnlockInput,
  UnlockOutcome,
} from './sd-key-service';

export interface HeadlessSdKeyServiceSdRef {
  id: string;
  path: string;
}

export interface HeadlessSdKeyServiceDeps {
  crypto: CryptoProvider;
  registry: SdKeyRegistry;
  /** Used to read `keys/` in the SD (plaintext files, so any plain adapter works) */
  sdFs: FileSystemAdapter;
  io: SdKeyResolutionIo;
  keystore?: KeystoreProvider | null;
  /** Per-SD secret resolution options (stdin flags, a non-default env var name). Defaults to `{}` for every SD. */
  secretOptions?: (sdId: string) => SdSecretOptions;
}

export class HeadlessSdKeyService {
  constructor(private readonly deps: HeadlessSdKeyServiceDeps) {}

  /** Startup: resolve this SD's secret once and register it, or leave it locked. Never throws. */
  async restore(sd: HeadlessSdKeyServiceSdRef): Promise<RestoreResult> {
    const resolved = await this.resolveSecret(sd);
    if (!resolved) {
      this.deps.registry.registerLocked(sd.path);
      return { state: 'locked', mode: null };
    }

    const result = await this.material(sd).unlock(resolved);
    if (result.status !== 'unlocked') {
      this.deps.registry.registerLocked(sd.path);
      return { state: 'locked', mode: null };
    }

    this.deps.registry.registerUnlocked(sd.path, keyIdToBytes(result.keyId), result.contentKey);
    result.contentKey.fill(0);
    return { state: 'unlocked', mode: 'passwordless' };
  }

  /** Direct unlock with a supplied secret (e.g. a headless-profile unlock prompt). */
  async unlock(sd: HeadlessSdKeyServiceSdRef, input: SdUnlockInput): Promise<UnlockOutcome> {
    if ('localPassword' in input) return { status: 'no-cached-key' };

    const result = await this.material(sd).unlock(input);
    if (result.status === 'not-synced') return { status: 'not-synced' };
    if (result.status === 'wrong-secret') return { status: 'wrong-secret' };

    this.deps.registry.registerUnlocked(sd.path, keyIdToBytes(result.keyId), result.contentKey);
    result.contentKey.fill(0);
    return { status: 'unlocked', mode: 'passwordless' };
  }

  /** Always not-lockable: there is no local-password cache to safely drop the key for. */
  lock(_sd: HeadlessSdKeyServiceSdRef): Promise<{ status: 'not-lockable' }> {
    return Promise.resolve({ status: 'not-lockable' });
  }

  status(sd: HeadlessSdKeyServiceSdRef): Promise<SdKeyServiceStatus> {
    const resolved = this.deps.registry.resolve(sd.path);
    return Promise.resolve({
      mode: resolved?.state.kind === 'unlocked' ? 'passwordless' : null,
      state: resolved ? resolved.state.kind : 'unregistered',
    });
  }

  private material(sd: HeadlessSdKeyServiceSdRef): SdKeyMaterial {
    return new SdKeyMaterial(this.deps.crypto, this.deps.sdFs, sd.path);
  }

  private async resolveSecret(sd: HeadlessSdKeyServiceSdRef) {
    const resolved = await resolveSdSecret(
      sd.id,
      this.deps.secretOptions?.(sd.id) ?? {},
      this.deps.io,
      this.deps.keystore
    );
    return resolved?.secret ?? null;
  }
}
