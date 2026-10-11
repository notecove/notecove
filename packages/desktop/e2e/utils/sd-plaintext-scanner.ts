/**
 * sd-plaintext-scanner: verifies an encrypted SD holds no plaintext outside its allowlist.
 *
 * Thin Node wrapper over the shared scan (`@shared/crypto/sd-plaintext-scan`, also behind the
 * admin-cli `sd-scan-plaintext` command). It reads with plain Node fs, never the decrypting
 * adapter, so it sees exactly what is on disk. Use it as a Jest helper or after e2e scenarios.
 */

import { lstat, open, readdir } from 'fs/promises';
import { join } from 'path';
import {
  assertNoPlaintext as assertNoPlaintextOn,
  scanSdForPlaintext as scanOn,
  type ScanOptions,
  type ScanResult,
  type SdScanDisk,
} from '@shared/crypto/sd-plaintext-scan';

export type {
  PlaintextViolation,
  PlaintextViolationReason,
  ScanOptions,
  ScanResult,
} from '@shared/crypto/sd-plaintext-scan';

export function nodeScanDisk(root: string): SdScanDisk {
  const abs = (rel: string): string => join(root, ...rel.split('/').filter((p) => p.length > 0));
  return {
    async list(dir) {
      const entries = await readdir(abs(dir), { withFileTypes: true });
      return entries.map((e) => ({
        name: e.name,
        kind: e.isDirectory() ? 'directory' : e.isFile() ? 'file' : 'other',
      }));
    },
    async size(path) {
      return (await lstat(abs(path))).size;
    },
    async readRange(path, offset, length) {
      const handle = await open(abs(path), 'r');
      try {
        const buffer = new Uint8Array(length);
        const { bytesRead } = await handle.read(buffer, 0, length, offset);
        return buffer.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    },
  };
}

export function scanSdForPlaintext(sdPath: string, options: ScanOptions = {}): Promise<ScanResult> {
  return scanOn(nodeScanDisk(sdPath), options);
}

export function assertNoPlaintext(sdPath: string, options: ScanOptions = {}): Promise<void> {
  return assertNoPlaintextOn(nodeScanDisk(sdPath), options, `storage directory ${sdPath}`);
}
