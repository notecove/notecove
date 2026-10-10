/**
 * SdTranscoder: converts a whole storage directory between plain and encrypted by copying
 * its logical content into a new directory (with a new SD_ID).
 *
 * Protocol (agreed in the encryption plan):
 *   1. Refuse sources that still hold legacy `.yjson` content.
 *   2. Write `MIGRATED_TO` into the source. Other instances see it and stop writing.
 *   3. Copy every file through the encrypting adapter, which decrypts with the source key
 *      and encrypts with the target key (or neither).
 *   4. Verify by re-reading both sides; files changed by a straggling writer are re-copied.
 *   5. Finalise: write the target's `SD_VERSION`, then `SD_ID`. A target without `SD_ID` is
 *      incomplete, so a crash at any earlier point never yields a half-converted SD.
 *
 * The caller registers the target's key (if it is encrypted) and writes `keys/` before
 * calling; the `fs` passed in must route by the process key registry.
 */

import type { FileSystemAdapter } from '../storage/types.js';
import { CURRENT_SD_VERSION, ENCRYPTED_SD_VERSION } from '../storage/versioning/types.js';

export const MIGRATED_TO_FILE = 'MIGRATED_TO';
const SD_ID_FILE = 'SD_ID';
const SD_VERSION_FILE = 'SD_VERSION';
const KEYS_DIR = 'keys';
const MAX_PASSES = 3;

/** Directory listing is not part of FileSystemAdapter semantics everywhere, so it is injected */
export interface SdTreeWalker {
  list(dir: string): Promise<{ name: string; isDirectory: boolean }[]>;
}

export type TranscodeDirection = 'encrypt' | 'decrypt';

export interface MigratedTo {
  version: 1;
  targetSdId: string;
  direction: TranscodeDirection;
  at: number;
}

export type TranscodeEvent =
  | { type: 'frozen' }
  | { type: 'copied'; path: string }
  | { type: 'verify-start'; pass: number }
  | { type: 'finalised' };

export interface TranscodeOptions {
  source: string;
  target: string;
  targetEncrypted: boolean;
  newSdId: string;
  /** Progress hook; an error thrown from it aborts the transcode (and unfreezes the source) */
  onEvent?: (event: TranscodeEvent) => void | Promise<void>;
}

export interface TranscodeResult {
  sdId: string;
  filesCopied: number;
  bytesCopied: number;
  passes: number;
}

export class LegacyYjsonError extends Error {
  constructor(readonly path: string) {
    super(
      `Storage directory contains legacy .yjson content (${path}); upgrade it before encrypting or decrypting`
    );
    this.name = 'LegacyYjsonError';
  }
}

export class SdAlreadyMigratedError extends Error {
  constructor(readonly targetSdId: string) {
    super(`This storage directory was already migrated to ${targetSdId}`);
    this.name = 'SdAlreadyMigratedError';
  }
}

export class TranscodeVerificationError extends Error {
  constructor(readonly paths: string[]) {
    super(
      `Copy did not settle; ${paths.length} file(s) still differ: ${paths.slice(0, 3).join(', ')}`
    );
    this.name = 'TranscodeVerificationError';
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export async function readMigratedTo(
  fs: FileSystemAdapter,
  sdPath: string
): Promise<MigratedTo | null> {
  const p = fs.joinPath(sdPath, MIGRATED_TO_FILE);
  if (!(await fs.exists(p))) return null;
  try {
    const parsed = JSON.parse(dec.decode(await fs.readFile(p))) as Partial<MigratedTo>;
    if (typeof parsed.targetSdId !== 'string') return null;
    return {
      version: 1,
      targetSdId: parsed.targetSdId,
      direction: parsed.direction === 'decrypt' ? 'decrypt' : 'encrypt',
      at: typeof parsed.at === 'number' ? parsed.at : 0,
    };
  } catch {
    return null;
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class SdTranscoder {
  constructor(
    private readonly fs: FileSystemAdapter,
    private readonly walker: SdTreeWalker
  ) {}

  async transcode(opts: TranscodeOptions): Promise<TranscodeResult> {
    const { source, target, newSdId } = opts;
    const direction: TranscodeDirection = opts.targetEncrypted ? 'encrypt' : 'decrypt';

    if (await this.fs.exists(this.fs.joinPath(target, SD_ID_FILE))) {
      throw new Error(`Target ${target} is already a storage directory`);
    }
    const existing = await readMigratedTo(this.fs, source);
    if (existing && existing.targetSdId !== newSdId) {
      throw new SdAlreadyMigratedError(existing.targetSdId);
    }

    // Nothing is written until the source is known to be convertible
    const initial = await this.listFiles(source, true);

    let froze = false;
    if (!existing) {
      const marker: MigratedTo = { version: 1, targetSdId: newSdId, direction, at: Date.now() };
      await this.fs.writeFile(
        this.fs.joinPath(source, MIGRATED_TO_FILE),
        enc.encode(JSON.stringify(marker))
      );
      froze = true;
    }

    try {
      await opts.onEvent?.({ type: 'frozen' });
      let bytesCopied = 0;
      let toCopy = initial;
      let files: string[] = initial;
      let passes = 0;

      for (;;) {
        passes++;
        for (const rel of toCopy) bytesCopied += await this.copyOne(source, target, rel, opts);

        await opts.onEvent?.({ type: 'verify-start', pass: passes });
        files = await this.listFiles(source, false);
        const stale = await this.findStale(source, target, files);
        if (stale.length === 0) break;
        if (passes >= MAX_PASSES) throw new TranscodeVerificationError(stale);
        toCopy = stale;
      }

      await this.fs.writeFile(
        this.fs.joinPath(target, SD_VERSION_FILE),
        enc.encode(String(opts.targetEncrypted ? ENCRYPTED_SD_VERSION : CURRENT_SD_VERSION))
      );
      await this.fs.writeFile(this.fs.joinPath(target, SD_ID_FILE), enc.encode(newSdId));
      await opts.onEvent?.({ type: 'finalised' });
      return { sdId: newSdId, filesCopied: files.length, bytesCopied, passes };
    } catch (error) {
      if (froze) await this.unfreeze(source);
      throw error;
    }
  }

  /** Remove the freeze marker so the source can be written to again */
  async unfreeze(source: string): Promise<void> {
    try {
      await this.fs.deleteFile(this.fs.joinPath(source, MIGRATED_TO_FILE));
    } catch {
      // best effort: already gone
    }
  }

  private async copyOne(
    source: string,
    target: string,
    rel: string,
    opts: TranscodeOptions
  ): Promise<number> {
    const data = await this.fs.readFile(this.fs.joinPath(source, ...rel.split('/')));
    const to = this.fs.joinPath(target, ...rel.split('/'));
    await this.fs.mkdir(to.slice(0, Math.max(to.lastIndexOf('/'), 0)) || target);
    await this.fs.writeFile(to, data);
    await opts.onEvent?.({ type: 'copied', path: rel });
    return data.length;
  }

  private async findStale(source: string, target: string, files: string[]): Promise<string[]> {
    const stale: string[] = [];
    for (const rel of files) {
      const parts = rel.split('/');
      const from = await this.fs.readFile(this.fs.joinPath(source, ...parts));
      let same: boolean;
      try {
        same = sameBytes(from, await this.fs.readFile(this.fs.joinPath(target, ...parts)));
      } catch {
        same = false;
      }
      if (!same) stale.push(rel);
    }
    return stale;
  }

  /** Relative paths (forward slashes) of everything to copy, skipping the identity files */
  private async listFiles(root: string, refuseLegacy: boolean): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: string, rel: string): Promise<void> => {
      for (const entry of await this.walker.list(dir)) {
        const relPath = rel ? `${rel}/${entry.name}` : entry.name;
        if (!rel) {
          if (
            entry.name === SD_ID_FILE ||
            entry.name === SD_VERSION_FILE ||
            entry.name === MIGRATED_TO_FILE ||
            entry.name === KEYS_DIR
          ) {
            continue;
          }
        }
        if (entry.isDirectory) {
          await walk(this.fs.joinPath(dir, entry.name), relPath);
        } else {
          if (refuseLegacy && entry.name.includes('.yjson')) throw new LegacyYjsonError(relPath);
          out.push(relPath);
        }
      }
    };
    await walk(root, '');
    return out.sort();
  }
}
