/**
 * Raw (ciphertext) access for the storage inspector.
 *
 * The inspector normally reads through the encrypting adapter and sees plaintext. To show
 * the NCE1 layer, and to keep a locked SD browsable, it also needs the bytes as they are on
 * disk. This is the one place besides the adapter that deliberately reads SD files raw.
 */

import { readFile, stat } from 'fs/promises';
import type { SdKeyRegistry } from '@shared/crypto/sd-key-registry';

export interface RawStats {
  size: number;
  mtimeMs: number;
  isDirectory: boolean;
}

export interface RawAccess {
  readFile(path: string): Promise<Uint8Array>;
  stat(path: string): Promise<RawStats>;
  /** Lock state of the encrypted SD containing `path`, or null if it is not inside one */
  state(path: string): 'locked' | 'unlocked' | null;
}

export function createRawAccess(registry: SdKeyRegistry): RawAccess {
  return {
    // eslint-disable-next-line no-restricted-syntax -- inspector deliberately shows on-disk ciphertext
    readFile: async (path) => new Uint8Array(await readFile(path)),
    stat: async (path) => {
      const st = await stat(path);
      return { size: st.size, mtimeMs: st.mtimeMs, isDirectory: st.isDirectory() };
    },
    state: (path) => registry.resolve(path)?.state.kind ?? null,
  };
}
