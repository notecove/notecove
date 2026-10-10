/**
 * Decrypt-to-temp hand-off for consumers that need a real filesystem path
 * (shell.openPath, OCR binaries, pdf rendering, native image loading).
 *
 * Files in an encrypted SD are decrypted into `<baseDir>/<sdKey>/` (dirs 0700, files 0600).
 * The directory of an SD is wiped when it locks or is unregistered; everything is wiped at
 * startup and quit. Files outside encrypted SDs are returned as-is (no copy).
 *
 * Plaintext on disk is an accepted, bounded exposure window (see the encryption ADR).
 */

import { createHash, randomBytes } from 'crypto';
import { mkdirSync, rmSync } from 'fs';
import { chmod, mkdir, rm, writeFile, readdir } from 'fs/promises';
import { basename, extname, join } from 'path';
import type { FileSystemAdapter } from '@notecove/shared';
import type { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import { getSdFileSystem, getSdKeyRegistry } from './sd-file-system';

interface TempEntry {
  tmpPath: string;
  size: number;
  mtimeMs: number;
}

export class DecryptedTempService {
  private readonly entries = new Map<string, TempEntry>();
  private readonly unsubscribe: () => void;

  constructor(
    private readonly baseDir: string,
    private readonly fsa: FileSystemAdapter,
    private readonly registry: SdKeyRegistry
  ) {
    const unsub = registry.subscribe((root) => this.wipeRoot(root));
    this.unsubscribe = typeof unsub === 'function' ? unsub : () => undefined;
  }

  /**
   * A path at which `srcPath`'s plaintext can be read by an external consumer.
   * Throws if the SD is locked.
   */
  async materialize(srcPath: string): Promise<string> {
    const resolved = this.registry.resolve(srcPath);
    if (!resolved) return srcPath;

    // stat/readFile through the adapter enforce the lock state and give plaintext values.
    const st = await this.fsa.stat(srcPath);
    const hit = this.entries.get(srcPath);
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.tmpPath;
    if (hit) await rm(hit.tmpPath, { force: true });

    const data = await this.fsa.readFile(srcPath);
    const dir = join(this.baseDir, this.dirKey(resolved.root));
    await mkdir(this.baseDir, { recursive: true, mode: 0o700 });
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(this.baseDir, 0o700);
    await chmod(dir, 0o700);

    const tmpPath = join(dir, `${randomBytes(6).toString('hex')}-${safeName(srcPath)}`);
    await writeFile(tmpPath, data, { mode: 0o600 });
    this.entries.set(srcPath, { tmpPath, size: st.size, mtimeMs: st.mtimeMs });
    return tmpPath;
  }

  /** Remove one SD's temp files (called when it locks / is unregistered). */
  wipeRoot(root: string): void {
    rmSync(join(this.baseDir, this.dirKey(root)), { recursive: true, force: true });
    for (const [src, entry] of [...this.entries]) {
      if (entry.tmpPath.startsWith(join(this.baseDir, this.dirKey(root)))) this.entries.delete(src);
    }
  }

  /** Remove all temp files, including leftovers from a previous run. */
  async wipeAll(): Promise<void> {
    this.entries.clear();
    try {
      for (const name of await readdir(this.baseDir)) {
        await rm(join(this.baseDir, name), { recursive: true, force: true });
      }
    } catch (e) {
      if ((e as { code?: unknown }).code !== 'ENOENT') throw e;
    }
  }

  /** Synchronous variant for the quit path. */
  wipeAllSync(): void {
    this.entries.clear();
    rmSync(this.baseDir, { recursive: true, force: true });
    mkdirSync(this.baseDir, { recursive: true, mode: 0o700 });
  }

  dispose(): void {
    this.unsubscribe();
  }

  private dirKey(root: string): string {
    return createHash('sha256').update(root).digest('hex').slice(0, 16);
  }
}

/** Keep the extension (openers and decoders key off it) but drop anything path-like. */
function safeName(srcPath: string): string {
  const ext = extname(srcPath).replace(/[^.\w]/g, '');
  const stem = basename(srcPath, extname(srcPath))
    .replace(/[^\w.-]/g, '_')
    .slice(0, 60);
  return `${stem}${ext}`;
}

let service: DecryptedTempService | null = null;

/** Process-wide instance rooted at `<userData>/decrypted-tmp`. */
export function getDecryptedTempService(): DecryptedTempService {
  if (!service) {
    // Loaded lazily so tests of this module need no electron
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { app } = require('electron') as typeof import('electron');
    service = new DecryptedTempService(
      join(app.getPath('userData'), 'decrypted-tmp'),
      getSdFileSystem(),
      getSdKeyRegistry()
    );
  }
  return service;
}

/** Test hook: forget the singleton. */
export function resetDecryptedTempServiceForTests(): void {
  service?.dispose();
  service = null;
}

/**
 * A path an external consumer can read: `srcPath` itself unless it lies in an encrypted SD,
 * in which case a decrypted temp copy. The service is only constructed when needed.
 */
export async function materializeForExternal(srcPath: string): Promise<string> {
  if (!getSdKeyRegistry().resolve(srcPath)) return srcPath;
  return getDecryptedTempService().materialize(srcPath);
}
