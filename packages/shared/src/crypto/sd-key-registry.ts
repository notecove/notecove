/**
 * SdKeyRegistry: which storage directories are encrypted, and whether each is
 * currently unlocked. The EncryptingFileSystemAdapter consults it on every
 * operation. A root that is not registered is an ordinary plaintext SD.
 *
 * This module must stay free of Node imports (shared also runs in iOS
 * JavaScriptCore).
 */

export type SdKeyState =
  { kind: 'unlocked'; keyId: Uint8Array; contentKey: Uint8Array } | { kind: 'locked' };

export interface ResolvedSdPath {
  /** Registered SD root the path lives under */
  root: string;
  /** Path relative to the root, '/'-separated ('' for the root itself) */
  relative: string;
  state: SdKeyState;
}

export class SdLockedError extends Error {
  constructor(readonly sdPath: string) {
    super(`Storage directory is locked: ${sdPath}`);
    this.name = 'SdLockedError';
  }
}

export class PlaintextInEncryptedSdError extends Error {
  constructor(readonly path: string) {
    super(`Unencrypted file found inside an encrypted storage directory: ${path}`);
    this.name = 'PlaintextInEncryptedSdError';
  }
}

/** The storage directory was migrated elsewhere (MIGRATED_TO), so this copy no longer accepts writes */
export class SdFrozenError extends Error {
  constructor(readonly path: string) {
    super(`Storage directory was migrated and is now read-only: ${path}`);
    this.name = 'SdFrozenError';
  }
}

type Listener = (root: string) => void;

function normalizeRoot(path: string): string {
  const unified = path.replace(/\\/g, '/');
  return unified.length > 1 ? unified.replace(/\/+$/, '') : unified;
}

export class SdKeyRegistry {
  private readonly roots = new Map<string, SdKeyState>();
  private readonly listeners = new Set<Listener>();
  private readonly frozen = new Set<string>();

  /** Register an encrypted SD as unlocked. The key bytes are copied. */
  registerUnlocked(sdPath: string, keyId: Uint8Array, contentKey: Uint8Array): void {
    const root = normalizeRoot(sdPath);
    this.zeroKey(this.roots.get(root));
    this.roots.set(root, {
      kind: 'unlocked',
      keyId: keyId.slice(),
      contentKey: contentKey.slice(),
    });
    this.notify(root);
  }

  registerLocked(sdPath: string): void {
    const root = normalizeRoot(sdPath);
    this.zeroKey(this.roots.get(root));
    this.roots.set(root, { kind: 'locked' });
    this.notify(root);
  }

  /** Forget the key and mark the SD locked. */
  lock(sdPath: string): void {
    this.registerLocked(sdPath);
  }

  /** The SD is no longer treated as encrypted. */
  unregister(sdPath: string): void {
    const root = normalizeRoot(sdPath);
    this.zeroKey(this.roots.get(root));
    this.roots.delete(root);
    this.notify(root);
  }

  /** Make a storage directory (encrypted or not) read-only. Registration is not required. */
  freeze(sdPath: string): void {
    this.frozen.add(normalizeRoot(sdPath));
  }

  unfreeze(sdPath: string): void {
    this.frozen.delete(normalizeRoot(sdPath));
  }

  isFrozen(path: string): boolean {
    const p = path.replace(/\\/g, '/');
    for (const root of this.frozen) {
      if (p === root || p.startsWith(root === '/' ? '/' : root + '/')) return true;
    }
    return false;
  }

  /** Find the encrypted SD containing `path`, preferring the longest matching root. */
  resolve(path: string): ResolvedSdPath | null {
    const p = path.replace(/\\/g, '/');
    let best: string | null = null;
    for (const root of this.roots.keys()) {
      const matches = p === root || p.startsWith(root === '/' ? '/' : root + '/');
      if (matches && (best === null || root.length > best.length)) best = root;
    }
    if (best === null) return null;
    const state = this.roots.get(best);
    if (!state) return null;
    const relative = p === best ? '' : p.slice(best === '/' ? 1 : best.length + 1);
    return { root: best, relative, state };
  }

  /** Called whenever a root's state changes (lock, unlock, unregister). */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(root: string): void {
    for (const l of this.listeners) l(root);
  }

  private zeroKey(state: SdKeyState | undefined): void {
    if (state?.kind === 'unlocked') state.contentKey.fill(0);
  }
}
