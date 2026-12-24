/**
 * The single filesystem adapter for desktop SD I/O.
 *
 * Every read or write of a file inside a storage directory goes through
 * getSdFileSystem(). Under a root registered in the SdKeyRegistry the adapter
 * transparently encrypts and decrypts (NCE1); everywhere else it is the plain
 * Node adapter. Constructing NodeFileSystemAdapter directly bypasses
 * encryption, so don't (an eslint rule enforces this).
 *
 * It is a process-wide singleton so the decrypt cache and the per-path write
 * queues are shared by all callers.
 */

import { EncryptingFileSystemAdapter } from '@shared/crypto/encrypting-fs-adapter';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import type { FileSystemAdapter } from '@notecove/shared';
import { NodeFileSystemAdapter } from './node-fs-adapter';

let registry: SdKeyRegistry | null = null;
let adapter: EncryptingFileSystemAdapter | null = null;

/** Which SDs are encrypted and whether they are unlocked. */
export function getSdKeyRegistry(): SdKeyRegistry {
  registry ??= new SdKeyRegistry();
  return registry;
}

/** The adapter all SD file I/O must use. */
export function getSdFileSystem(): FileSystemAdapter {
  adapter ??= new EncryptingFileSystemAdapter(
    new NodeFileSystemAdapter(),
    getSdKeyRegistry(),
    new NodeCryptoProvider()
  );
  return adapter;
}

/** Test hook: forget the singletons. */
export function resetSdFileSystemForTests(): void {
  registry = null;
  adapter = null;
}

/** True when `sdPath` is inside an encrypted SD that is currently locked. */
export function isSdPathLocked(sdPath: string): boolean {
  return getSdKeyRegistry().resolve(sdPath)?.state.kind === 'locked';
}
