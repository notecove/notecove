/**
 * EncryptingFileSystemAdapter: a FileSystemAdapter decorator that transparently
 * stores files of encrypted storage directories as NCE1.
 *
 * Callers see plaintext bytes and plaintext sizes/offsets, so vector clocks,
 * watermarks and DB caches are unaffected. Paths outside any registered SD, and
 * the plaintext allowlist inside one, pass straight through.
 *
 * Per-path decrypt cache: keyed by (physical size, mtime); holds the frame index
 * and the decrypted prefix, so a grown file decrypts only its new frames and an
 * append followed by stat/read costs no decryption at all. Bounded by an LRU on
 * decrypted bytes.
 *
 * This module must stay free of Node imports (shared also runs in iOS
 * JavaScriptCore).
 */

import type { FileStats, FileSystemAdapter } from '../storage/types.js';
import type { CryptoProvider } from './crypto-provider.js';
import {
  BLOB_FRAME_BYTES,
  HEADER_BYTES,
  NCE1_MAGIC,
  FRAME_OVERHEAD_BYTES,
  Nce1AuthError,
  createHeader,
  decodeHeader,
  decryptFrame,
  deriveFileKey,
  encodeBlob,
  encodeFrame,
  encodeHeader,
  scanFrames,
  type FrameInfo,
  type Nce1Header,
} from './nce1.js';
import {
  PlaintextInEncryptedSdError,
  SdLockedError,
  SdFrozenError,
  type ResolvedSdPath,
  type SdKeyRegistry,
} from './sd-key-registry.js';

const TAG_BYTES = 16;
const DEFAULT_MAX_CACHED_BYTES = 64 * 1024 * 1024;

export class SdKeyMismatchError extends Error {
  constructor(readonly path: string) {
    super(
      `File was encrypted with a different key than the one this storage directory holds: ${path}`
    );
    this.name = 'SdKeyMismatchError';
  }
}

export interface EncryptingFsOptions {
  /** Upper bound on decrypted bytes held in the cache (LRU). Default 64 MiB. */
  maxCachedBytes?: number;
}

interface CacheEntry {
  root: string;
  /** Physical size and mtime this entry describes */
  size: number;
  mtimeMs: number;
  /** null when the file has no complete header (empty or torn before the header finished) */
  header: Nce1Header | null;
  fileKey: Uint8Array | null;
  frames: FrameInfo[];
  /** Physical length through the last good frame (0 when there is no header) */
  validLength: number;
  /** Tag bytes of the last good frame, to confirm a grown file still has the same prefix */
  lastTag: Uint8Array | null;
  /** Decrypted plaintext of all good frames */
  plain: Uint8Array;
}

function isEnoent(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'ENOENT';
}

function isPlaintextAllowlisted(relative: string): boolean {
  if (relative === 'SD_ID' || relative === 'SD_VERSION' || relative === 'MIGRATED_TO') return true;
  if (relative === 'keys/KEYINFO') return true;
  return (
    relative.startsWith('keys/') && relative.endsWith('.slot') && !relative.slice(5).includes('/')
  );
}

function startsWithMagic(raw: Uint8Array): boolean {
  const n = Math.min(raw.length, NCE1_MAGIC.length);
  for (let i = 0; i < n; i++) if (raw[i] !== NCE1_MAGIC[i]) return false;
  return true;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/**
 * Append to a buffer whose backing store has spare capacity, doubling when it
 * runs out, so n appends cost O(n) copying overall instead of O(n^2). The
 * returned view's length is exact; only the backing store is over-allocated.
 */
function appendAmortised(view: Uint8Array, data: Uint8Array): Uint8Array {
  const newLength = view.length + data.length;
  let backing = view.buffer as ArrayBuffer;
  if (view.byteOffset !== 0 || newLength > backing.byteLength) {
    const grown = new ArrayBuffer(Math.max(newLength, backing.byteLength * 2, 1024));
    new Uint8Array(grown).set(view, 0);
    backing = grown;
  }
  const out = new Uint8Array(backing, 0, newLength);
  out.set(data, view.length);
  return out;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class EncryptingFileSystemAdapter implements FileSystemAdapter {
  /** Deliberately absent: seekWrite would corrupt frames, so callers rewrite via writeFile. */
  readonly seekWrite?: never;

  private readonly cache = new Map<string, CacheEntry>();
  private cacheBytes = 0;
  private readonly maxCachedBytes: number;
  /** Tail of the per-path operation chain; see withPath. */
  private readonly queues = new Map<string, Promise<void>>();

  constructor(
    private readonly inner: FileSystemAdapter,
    private readonly registry: SdKeyRegistry,
    private readonly crypto: CryptoProvider,
    options: EncryptingFsOptions = {}
  ) {
    this.maxCachedBytes = options.maxCachedBytes ?? DEFAULT_MAX_CACHED_BYTES;
    registry.subscribe((root) => {
      for (const [path, entry] of [...this.cache]) {
        if (entry.root === root) this.drop(path);
      }
    });
  }

  /** Decrypted bytes currently cached (for tests and diagnostics). */
  cachedBytes(): number {
    return this.cacheBytes;
  }

  // ---- pass-through operations -------------------------------------------------

  exists(path: string): Promise<boolean> {
    return this.inner.exists(path);
  }

  mkdir(path: string): Promise<void> {
    return this.inner.mkdir(path);
  }

  listFiles(path: string): Promise<string[]> {
    return this.inner.listFiles(path);
  }

  joinPath(...segments: string[]): string {
    return this.inner.joinPath(...segments);
  }

  basename(path: string): string {
    return this.inner.basename(path);
  }

  /** Writes to a migrated (frozen) SD are refused, except the MIGRATED_TO marker itself */
  private assertWritable(path: string): void {
    if (!this.registry.isFrozen(path)) return;
    if (path.replace(/\\/g, '/').endsWith('/MIGRATED_TO')) return;
    throw new SdFrozenError(path);
  }

  async deleteFile(path: string): Promise<void> {
    this.assertWritable(path);
    await this.withPath(path, async () => {
      this.drop(path);
      await this.inner.deleteFile(path);
    });
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    this.assertWritable(oldPath);
    this.assertWritable(newPath);
    const from = this.registry.resolve(oldPath);
    const to = this.registry.resolve(newPath);
    if ((from || to) && from?.root !== to?.root) {
      throw new Error(
        `Cannot rename across storage directories (${oldPath} -> ${newPath}); copy the content instead`
      );
    }
    const run = async (): Promise<void> => {
      this.drop(oldPath);
      this.drop(newPath);
      await this.inner.rename(oldPath, newPath);
    };
    // Lock both paths in a fixed order so opposite renames cannot deadlock.
    const [first, second] = oldPath <= newPath ? [oldPath, newPath] : [newPath, oldPath];
    if (first === second) await this.withPath(first, run);
    else await this.withPath(first, () => this.withPath(second, run));
  }

  // ---- encrypted operations ----------------------------------------------------
  //
  // Every operation that can touch a path's cache entry runs through withPath, so
  // two operations on the same path never interleave their awaits. The encrypted
  // target is resolved again inside the queue, so a lock or key change while
  // queued is seen.

  async stat(path: string): Promise<FileStats> {
    if (!this.encryptedTarget(path)) return this.inner.stat(path);
    return this.withPath(path, async () => {
      const st = await this.inner.stat(path);
      const r = this.encryptedTarget(path);
      if (!r || st.isDirectory) return st;
      const entry = await this.load(path, r, st);
      return { ...st, size: entry.plain.length };
    });
  }

  async readFile(path: string): Promise<Uint8Array> {
    if (!this.encryptedTarget(path)) return this.inner.readFile(path);
    return this.withPath(path, async () => {
      const r = this.encryptedTarget(path);
      if (!r) return this.inner.readFile(path);
      const st = await this.inner.stat(path);
      const entry = await this.load(path, r, st);
      return entry.plain.slice();
    });
  }

  /**
   * Plaintext bytes [start, end) plus the logical file size. Files written whole
   * (uniform 64 KiB frames, as media are) are served by reading and decrypting
   * only the overlapping frames; anything else, or an inner adapter without
   * ranged reads, decrypts the whole file via the cache.
   */
  async readFileRange(
    path: string,
    start: number,
    end: number
  ): Promise<{ data: Uint8Array; totalSize: number }> {
    if (!this.encryptedTarget(path)) return this.readPlainRange(path, start, end);
    return this.withPath(path, async () => {
      const r = this.encryptedTarget(path);
      if (!r) return this.readPlainRange(path, start, end);
      const st = await this.inner.stat(path);
      const hit = this.cache.get(path);
      if (!(hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs)) {
        const ranged = await this.readBlobRange(path, r, start, end);
        if (ranged) return ranged;
      }
      const entry = await this.load(path, r, st);
      return {
        data: entry.plain.slice(Math.max(0, start), Math.max(0, Math.min(end, entry.plain.length))),
        totalSize: entry.plain.length,
      };
    });
  }

  private async readPlainRange(
    path: string,
    start: number,
    end: number
  ): Promise<{ data: Uint8Array; totalSize: number }> {
    if (this.inner.readFileRange) return this.inner.readFileRange(path, start, end);
    const all = await this.inner.readFile(path);
    return {
      data: all.slice(Math.max(0, start), Math.max(0, Math.min(end, all.length))),
      totalSize: all.length,
    };
  }

  /** Ranged read of a uniform-frame file, or null if the file is not one (or cannot be read in parts). */
  private async readBlobRange(
    path: string,
    r: ResolvedSdPath,
    start: number,
    end: number
  ): Promise<{ data: Uint8Array; totalSize: number } | null> {
    if (!this.inner.readFileRange) return null;
    const head = await this.inner.readFileRange(path, 0, HEADER_BYTES + 4);
    if (head.data.length < HEADER_BYTES + 4 || !startsWithMagic(head.data)) return null;
    const firstLen = new DataView(head.data.buffer, head.data.byteOffset).getUint32(
      HEADER_BYTES,
      true
    );
    const stride = BLOB_FRAME_BYTES + FRAME_OVERHEAD_BYTES;
    const body = head.totalSize - HEADER_BYTES;
    if (firstLen !== BLOB_FRAME_BYTES && body !== firstLen + FRAME_OVERHEAD_BYTES) return null;
    const frameCount = Math.ceil(body / stride);
    const lastLen = body - (frameCount - 1) * stride - FRAME_OVERHEAD_BYTES;
    if (lastLen <= 0 || lastLen > BLOB_FRAME_BYTES) return null;
    const logicalSize = (frameCount - 1) * BLOB_FRAME_BYTES + lastLen;

    const from = Math.max(0, start);
    const to = Math.min(end, logicalSize);
    if (to <= from) return { data: new Uint8Array(0), totalSize: logicalSize };

    const header = decodeHeader(head.data);
    const firstFrame = Math.floor(from / BLOB_FRAME_BYTES);
    const lastFrame = Math.floor((to - 1) / BLOB_FRAME_BYTES);
    const chunk = await this.inner.readFileRange(
      path,
      HEADER_BYTES + firstFrame * stride,
      Math.min(HEADER_BYTES + (lastFrame + 1) * stride, head.totalSize)
    );

    const { keyId, contentKey } = this.unlocked(r);
    try {
      this.assertStillUnlocked(r, keyId);
      if (!sameBytes(header.keyId, keyId)) return null; // let the full path report it
      const fileKey = deriveFileKey(this.crypto, contentKey, header);
      try {
        const synthetic = concat(head.data.subarray(0, HEADER_BYTES), chunk.data);
        const view = new DataView(synthetic.buffer, synthetic.byteOffset);
        const parts: Uint8Array[] = [];
        for (let i = firstFrame; i <= lastFrame; i++) {
          const physicalOffset = HEADER_BYTES + (i - firstFrame) * stride;
          const plaintextLength = i === frameCount - 1 ? lastLen : BLOB_FRAME_BYTES;
          if (
            physicalOffset + 4 > synthetic.length ||
            view.getUint32(physicalOffset, true) !== plaintextLength
          ) {
            return null; // not the uniform layout we assumed
          }
          const plain = decryptFrame(this.crypto, fileKey, synthetic, {
            physicalOffset,
            logicalOffset: i * BLOB_FRAME_BYTES,
            plaintextLength,
          });
          const frameStart = i * BLOB_FRAME_BYTES;
          parts.push(plain.subarray(Math.max(from, frameStart) - frameStart, to - frameStart));
        }
        return { data: parts.reduce(concat, new Uint8Array(0)), totalSize: logicalSize };
      } finally {
        fileKey.fill(0);
      }
    } finally {
      contentKey.fill(0);
    }
  }

  async writeFile(path: string, data: Uint8Array): Promise<void> {
    this.assertWritable(path);
    if (!this.encryptedTarget(path)) return this.inner.writeFile(path, data);
    await this.withPath(path, async () => {
      const r = this.encryptedTarget(path);
      if (!r) return this.inner.writeFile(path, data);
      const { keyId, contentKey } = this.unlocked(r);
      let bytes: Uint8Array;
      try {
        const header = createHeader(this.crypto, keyId);
        const fileKey = deriveFileKey(this.crypto, contentKey, header);
        const body = encodeBlob(this.crypto, fileKey, header, data);
        fileKey.fill(0);
        bytes = concat(encodeHeader(header), body);
      } finally {
        contentKey.fill(0);
      }
      this.drop(path);
      await this.inner.writeFile(path, bytes);
    });
  }

  async appendFile(path: string, data: Uint8Array): Promise<void> {
    this.assertWritable(path);
    if (!this.encryptedTarget(path)) return this.inner.appendFile(path, data);
    await this.withPath(path, async () => {
      const r = this.encryptedTarget(path);
      if (!r) return this.inner.appendFile(path, data);
      await this.appendEncrypted(path, r, data);
    });
  }

  private async appendEncrypted(path: string, r: ResolvedSdPath, data: Uint8Array): Promise<void> {
    // A private copy of the key: lock() zeroes the registry's array, and this
    // operation awaits between reading the key and using it.
    const { keyId, contentKey } = this.unlocked(r);
    try {
      let entry: CacheEntry | null = null;
      try {
        entry = await this.load(path, r, await this.inner.stat(path));
      } catch (e) {
        if (!isEnoent(e)) throw e;
      }
      this.assertStillUnlocked(r, keyId);

      if (!entry?.header) {
        // New file, or one that never got a complete header: start a fresh one.
        const header = createHeader(this.crypto, keyId);
        const fileKey = deriveFileKey(this.crypto, contentKey, header);
        const frame = encodeFrame(this.crypto, fileKey, header, data);
        fileKey.fill(0);
        this.drop(path);
        const bytes = concat(encodeHeader(header), frame);
        if (entry) await this.inner.writeFile(path, bytes);
        else await this.inner.appendFile(path, bytes);
        return;
      }

      // Derive the file key here rather than borrowing the cache entry's: the
      // entry may already have been evicted, which zeroes its key.
      const fileKey = deriveFileKey(this.crypto, contentKey, entry.header);
      const frame = encodeFrame(this.crypto, fileKey, entry.header, data);
      fileKey.fill(0);
      if (entry.size > entry.validLength) {
        // Cut back our own torn tail so the new frame lands on a frame boundary.
        const raw = await this.inner.readFile(path);
        this.assertStillUnlocked(r, keyId);
        this.drop(path);
        await this.inner.writeFile(path, concat(raw.subarray(0, entry.validLength), frame));
        return;
      }

      await this.inner.appendFile(path, frame);
      await this.extendCache(path, entry, data, frame);
    } finally {
      contentKey.fill(0);
    }
  }

  /** Extend the cache in place so a following stat/read needs no decryption. */
  private async extendCache(
    path: string,
    entry: CacheEntry,
    data: Uint8Array,
    frame: Uint8Array
  ): Promise<void> {
    // The entry may have been evicted (over budget) or dropped (lock); then the
    // next load rebuilds it and there is nothing to extend.
    if (this.cache.get(path) !== entry) return;
    const st = await this.inner.stat(path);
    if (this.cache.get(path) !== entry) return;
    const physicalStart = entry.validLength;
    this.cacheBytes -= entry.plain.length;
    entry.frames.push({
      physicalOffset: physicalStart,
      logicalOffset: entry.plain.length,
      plaintextLength: data.length,
    });
    entry.plain = appendAmortised(entry.plain, data);
    entry.validLength = physicalStart + frame.length;
    entry.lastTag = frame.slice(frame.length - TAG_BYTES);
    entry.size = st.size;
    entry.mtimeMs = st.mtimeMs;
    this.cacheBytes += entry.plain.length;
    if (entry.size !== entry.validLength)
      this.drop(path); // someone else wrote too
    else this.touch(path, entry);
  }

  // ---- internals ---------------------------------------------------------------

  /** The encrypted-SD target for `path`, or null if the path is not subject to encryption. */
  private encryptedTarget(path: string): ResolvedSdPath | null {
    const r = this.registry.resolve(path);
    if (!r || isPlaintextAllowlisted(r.relative)) return null;
    if (path.includes('.yjson')) {
      throw new Error(
        `Legacy .yjson files are not supported in an encrypted storage directory: ${path}`
      );
    }
    if (r.state.kind === 'locked') throw new SdLockedError(r.root);
    return r;
  }

  /**
   * Private copies of the SD's key material. The registry zeroes its own arrays
   * on lock, and an operation awaits between reading the key and using it, so
   * callers must zero their copy when done.
   */
  private unlocked(r: ResolvedSdPath): { keyId: Uint8Array; contentKey: Uint8Array } {
    if (r.state.kind !== 'unlocked') throw new SdLockedError(r.root);
    return { keyId: r.state.keyId.slice(), contentKey: r.state.contentKey.slice() };
  }

  /** Throw SdLockedError if the SD was locked, replaced or re-keyed since `keyId` was read. */
  private assertStillUnlocked(r: ResolvedSdPath, keyId: Uint8Array): void {
    const now = this.registry.resolve(r.root);
    if (now?.state.kind !== 'unlocked' || !sameBytes(now.state.keyId, keyId)) {
      throw new SdLockedError(r.root);
    }
  }

  /** Run `fn` after every earlier operation queued on `path` has settled. */
  private withPath<T>(path: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(path) ?? Promise.resolve();
    const result = prev.then(fn);
    const tail = result.then(
      () => undefined,
      () => undefined
    );
    this.queues.set(path, tail);
    void tail.then(() => {
      if (this.queues.get(path) === tail) this.queues.delete(path);
    });
    return result;
  }

  private drop(path: string): void {
    const entry = this.cache.get(path);
    if (!entry) return;
    entry.fileKey?.fill(0);
    this.cacheBytes -= entry.plain.length;
    this.cache.delete(path);
  }

  private touch(path: string, entry: CacheEntry): void {
    this.cache.delete(path);
    this.cache.set(path, entry);
    while (this.cacheBytes > this.maxCachedBytes && this.cache.size > 1) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined || oldest === path) break;
      this.drop(oldest);
    }
    if (this.cacheBytes > this.maxCachedBytes) this.drop(path);
  }

  /** Bring the cache entry for `path` up to date with the file on disk. */
  private async load(path: string, r: ResolvedSdPath, st: FileStats): Promise<CacheEntry> {
    const hit = this.cache.get(path);
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) {
      this.touch(path, hit);
      return hit;
    }

    const { keyId, contentKey } = this.unlocked(r);
    try {
      return await this.rebuild(path, r, st, keyId, contentKey);
    } finally {
      contentKey.fill(0);
    }
  }

  private async rebuild(
    path: string,
    r: ResolvedSdPath,
    st: FileStats,
    keyId: Uint8Array,
    contentKey: Uint8Array
  ): Promise<CacheEntry> {
    const raw = await this.inner.readFile(path);
    // A lock during the read zeroed the registry's key and dropped (and zeroed)
    // the cache; do not decrypt with a copy or resurrect an entry.
    this.assertStillUnlocked(r, keyId);
    const cached = this.cache.get(path);

    if (raw.length === 0 || (raw.length < HEADER_BYTES && startsWithMagic(raw))) {
      // Empty, or a crash before the first write finished its header.
      return this.store(path, r, st, null, null, [], 0, null, new Uint8Array(0));
    }
    if (!startsWithMagic(raw)) throw new PlaintextInEncryptedSdError(path);

    const scan = scanFrames(raw);
    if (!sameBytes(scan.header.keyId, keyId)) throw new SdKeyMismatchError(path);

    // Reuse the cached prefix only if this is the same file, strictly grown. Same-size
    // or smaller means rewritten or damaged, so re-verify every frame.
    let start = 0;
    let parts: Uint8Array = new Uint8Array(0);
    let fileKey: Uint8Array;
    let reusedKey = false;
    if (
      cached?.header &&
      cached.fileKey &&
      sameBytes(cached.header.salt, scan.header.salt) &&
      st.size > cached.size &&
      cached.frames.length <= scan.frames.length &&
      cached.validLength <= scan.validLength &&
      (cached.lastTag === null ||
        sameBytes(cached.lastTag, raw.subarray(cached.validLength - TAG_BYTES, cached.validLength)))
    ) {
      start = cached.frames.length;
      parts = cached.plain;
      fileKey = cached.fileKey;
      reusedKey = true;
    } else {
      this.drop(path);
      fileKey = deriveFileKey(this.crypto, contentKey, scan.header);
    }

    const frames = scan.frames.slice(0, start);
    const chunks: Uint8Array[] = [];
    let validLength = start > 0 && cached ? cached.validLength : HEADER_BYTES;
    let lastTag = start > 0 ? (cached?.lastTag ?? null) : null;
    let logical = parts.length;

    for (let i = start; i < scan.frames.length; i++) {
      const frame = scan.frames.at(i);
      if (!frame) break;
      try {
        const plain = decryptFrame(this.crypto, fileKey, raw, frame);
        chunks.push(plain);
        frames.push({ ...frame, logicalOffset: logical });
        logical += plain.length;
      } catch (e) {
        // The content key was verified when the SD was unlocked and the key id
        // matched, so a bad final frame is a torn write, not a wrong key.
        const isFinal = i === scan.frames.length - 1 && !scan.torn;
        if (e instanceof Nce1AuthError && isFinal) break;
        throw e;
      }
      validLength = frame.physicalOffset + frame.plaintextLength + FRAME_OVERHEAD_BYTES;
      lastTag = raw.slice(validLength - TAG_BYTES, validLength);
    }

    let plain = parts;
    if (chunks.length > 0) {
      let total = parts.length;
      for (const c of chunks) total += c.length;
      plain = new Uint8Array(total);
      plain.set(parts, 0);
      let pos = parts.length;
      for (const c of chunks) {
        plain.set(c, pos);
        pos += c.length;
      }
    }
    if (cached && reusedKey) {
      // The key moves to the new entry; release the old one without zeroing it.
      this.cacheBytes -= cached.plain.length;
      this.cache.delete(path);
    } else if (cached) {
      this.drop(path);
    }
    return this.store(path, r, st, scan.header, fileKey, frames, validLength, lastTag, plain);
  }

  private store(
    path: string,
    r: ResolvedSdPath,
    st: FileStats,
    header: Nce1Header | null,
    fileKey: Uint8Array | null,
    frames: FrameInfo[],
    validLength: number,
    lastTag: Uint8Array | null,
    plain: Uint8Array
  ): CacheEntry {
    const entry: CacheEntry = {
      root: r.root,
      size: st.size,
      mtimeMs: st.mtimeMs,
      header,
      fileKey,
      frames,
      validLength,
      lastTag,
      plain,
    };
    this.drop(path);
    this.cacheBytes += plain.length;
    this.cache.set(path, entry);
    this.touch(path, entry);
    return entry;
  }
}
