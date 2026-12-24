/**
 * The `local-fs` `Transport`: same-machine replication between two SD paths, no
 * network/subprocess hop (`notecove link --local <path>`).
 *
 * Message delivery is in-process, exactly like `InMemoryTransport` — there is no real
 * network medium to go down. What IS real here, and what justifies a dedicated class
 * rather than reusing `InMemoryTransport` directly (see that module's doc comment,
 * which explicitly disclaims being the local-fs Transport), is disk liveness: per
 * ADR/architecture/headless-disconnected-mode.md ("Link Drops"), a local-fs destination
 * whose path becomes unreadable (e.g. an unmounted external/cloud-synced drive) must
 * surface that failure through the same `send()`-rejection / `onError` channel a
 * dropped `ssh-frame` connection would use, not crash the shared process.
 *
 * Layering note: `send()` stats *this side's own* root, i.e. the caller's — not its
 * peer's. That only protects the direction where the unreliable path and the sender
 * coincide (a B-side reply, where `this.side.root` IS the at-risk path). It does
 * nothing for an A→B send when B's root is the one that might be gone and A's own root
 * is fine — `this.side.root` there is A's reliable root, so the check trivially passes
 * regardless of B's state. `createLocalLinkSession` (in `commands/link.ts`) knows this
 * and does NOT rely on this method for that direction: it runs its own
 * `defaultCheckAlive(target.localPath)` (B's root) both before creating a pair in
 * `connect()` and again inside the `onMessage` handler before handing the frame to
 * `bridgeB`, specifically because this class's own liveness check can't see it. Those
 * two call sites are deliberate, not redundant with each other or with this one.
 *
 * `openLocalFsSdPair` is the other D1/D2 piece: resolving the key for an encrypted SD
 * exactly once and reusing it for both local paths, since they are two physical copies
 * of the SAME SD (same `sdId`, same synced `keys/KEYINFO`) rather than two independent
 * SDs each needing their own unlock.
 */

import { promises as fsPromises } from 'node:fs';
import type { FileSystemAdapter } from '@notecove/shared';
import { NodeCryptoProvider } from '@notecove/shared/crypto/node';
import {
  SdKeyMaterial,
  keyIdToBytes,
  type UnlockSecret,
} from '@notecove/shared/crypto/sd-key-material';
import { SdKeyRegistry } from '@notecove/shared/crypto/sd-key-registry';
import { EncryptingFileSystemAdapter } from '@notecove/shared/crypto/encrypting-fs-adapter';
import { isEncryptedSd, SdUnlockError } from './sd-unlock.js';
import type { Transport, TransportMessage, TransportPair } from './transport';

export interface LocalFsTransportSide {
  /** The local SD root this side represents; its liveness is checked on every send(). */
  root: string;
  /** Injectable for tests; defaults to a real-disk check via `node:fs`. */
  checkAlive?: () => Promise<boolean>;
}

/**
 * Exported so a `connect()` implementation (e.g. `createLocalLinkSession`) can check a
 * peer root's liveness *before* resolving a fresh pair — without this, a reconnect
 * attempt against a still-missing root would always "succeed" (pairing is just two
 * plain objects; nothing about `createPair` itself can fail), masking the outage behind
 * a `'connected'` state that the first subsequent `send()` would immediately contradict.
 */
export async function defaultCheckAlive(root: string): Promise<boolean> {
  try {
    await fsPromises.access(root);
    return true;
  } catch {
    return false;
  }
}

export class LocalFsTransport implements Transport {
  private peer: LocalFsTransport | null = null;
  private readonly messageHandlers: Array<(message: TransportMessage) => void> = [];
  private readonly errorHandlers: Array<(error: Error) => void> = [];
  private closed = false;

  private constructor(private readonly side: LocalFsTransportSide) {}

  static createPair(a: LocalFsTransportSide, b: LocalFsTransportSide): TransportPair {
    const transportA = new LocalFsTransport(a);
    const transportB = new LocalFsTransport(b);
    transportA.peer = transportB;
    transportB.peer = transportA;
    return { a: transportA, b: transportB };
  }

  async send(message: TransportMessage): Promise<void> {
    if (this.closed) {
      throw new Error('Cannot send on a closed LocalFsTransport');
    }
    const alive = await (this.side.checkAlive ?? (() => defaultCheckAlive(this.side.root)))();
    if (!alive) {
      const error = new Error(
        `local-fs destination unreadable: ${this.side.root} (unmounted or removed?)`
      );
      this.emitError(error);
      throw error;
    }
    if (!this.peer || this.peer.closed) {
      throw new Error('Peer LocalFsTransport is closed');
    }

    const peer = this.peer;
    queueMicrotask(() => {
      for (const handler of peer.messageHandlers) {
        handler(message);
      }
    });
  }

  onMessage(handler: (message: TransportMessage) => void): void {
    this.messageHandlers.push(handler);
  }

  onError(handler: (error: Error) => void): void {
    this.errorHandlers.push(handler);
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }

  private emitError(error: Error): void {
    for (const handler of this.errorHandlers) {
      handler(error);
    }
  }
}

export interface LocalFsSdPair {
  fsA: FileSystemAdapter;
  fsB: FileSystemAdapter;
  encrypted: boolean;
}

/**
 * Opens both local paths of the same SD, resolving an encrypted SD's content key
 * exactly once (against `rootA`'s key material) and registering it for both roots in
 * one shared `SdKeyRegistry` — never calling `SdKeyMaterial.unlock` a second time for
 * `rootB`, since both paths carry identical synced key material for the same `sdId`.
 */
export async function openLocalFsSdPair(
  disk: FileSystemAdapter,
  rootA: string,
  rootB: string,
  secret: UnlockSecret | null
): Promise<LocalFsSdPair> {
  const encrypted = await isEncryptedSd(disk, rootA);
  if (!encrypted) return { fsA: disk, fsB: disk, encrypted: false };

  if (!secret) {
    throw new SdUnlockError(
      'This storage directory is encrypted. Supply the passphrase with --passphrase-stdin ' +
        'or NOTECOVE_SD_PASSPHRASE, or the recovery key with --recovery-key-stdin.'
    );
  }

  const crypto = new NodeCryptoProvider();
  const registry = new SdKeyRegistry();
  const result = await new SdKeyMaterial(crypto, disk, rootA).unlock(secret);
  if (result.status === 'not-synced') {
    throw new SdUnlockError(
      `This storage directory's keys have not synced yet (${result.reason}); try again once sync has finished`
    );
  }
  if (result.status === 'wrong-secret') {
    throw new SdUnlockError('passphrase' in secret ? 'Wrong passphrase' : 'Wrong recovery key');
  }

  const keyIdBytes = keyIdToBytes(result.keyId);
  registry.registerUnlocked(rootA, keyIdBytes, result.contentKey);
  registry.registerUnlocked(rootB, keyIdBytes, result.contentKey);
  result.contentKey.fill(0);

  const fs = new EncryptingFileSystemAdapter(disk, registry, crypto);
  return { fsA: fs, fsB: fs, encrypted: true };
}
