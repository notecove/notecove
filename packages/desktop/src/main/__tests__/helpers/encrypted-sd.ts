/**
 * Test helper: a real temp directory registered as an unlocked encrypted SD.
 *
 * Code that bypasses getSdFileSystem() reads ciphertext (or writes plaintext) here, so
 * round-trip tests against this helper catch raw `fs` use on SD paths.
 */

import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import {
  getSdFileSystem,
  getSdKeyRegistry,
  resetSdFileSystemForTests,
} from '../../storage/sd-file-system';

export interface EncryptedSdFixture {
  /** Absolute SD root, registered as unlocked in the process-wide SdKeyRegistry */
  root: string;
  /** Write a file through the encrypting adapter (creating parent dirs) */
  write(relPath: string, data: string | Uint8Array): Promise<void>;
  /** Read a file through the encrypting adapter */
  read(relPath: string): Promise<Uint8Array>;
  /** The raw on-disk bytes, bypassing the adapter */
  readRaw(relPath: string): Promise<Uint8Array>;
  cleanup(): Promise<void>;
}

export async function createEncryptedSd(): Promise<EncryptedSdFixture> {
  resetSdFileSystemForTests();
  const root = await mkdtemp(join(tmpdir(), 'nc-enc-sd-'));
  const crypto = new NodeCryptoProvider();
  getSdKeyRegistry().registerUnlocked(root, crypto.randomBytes(16), crypto.randomBytes(32));
  const fsa = getSdFileSystem();

  const ensureDir = async (file: string): Promise<void> => {
    const parts = file.split('/').slice(0, -1);
    let cur = root;
    for (const p of parts) {
      cur = join(cur, p);
      await fsa.mkdir(cur);
    }
  };

  return {
    root,
    async write(relPath, data) {
      await ensureDir(relPath);
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      await fsa.writeFile(join(root, relPath), bytes);
    },
    read: (relPath) => fsa.readFile(join(root, relPath)),
    readRaw: async (relPath) => new Uint8Array(await readFile(join(root, relPath))),
    async cleanup() {
      getSdKeyRegistry().unregister(root);
      resetSdFileSystemForTests();
      await rm(root, { recursive: true, force: true });
    },
  };
}
