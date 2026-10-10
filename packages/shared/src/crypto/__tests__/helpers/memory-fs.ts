import type { FileStats, FileSystemAdapter } from '../../../storage/types';

/**
 * In-memory FileSystemAdapter for crypto tests. Models one "device's" view of a
 * synced directory; use {@link syncDevices} to replicate files and deletions
 * between two of them the way a cloud-sync client would.
 */
export class MemoryFs implements FileSystemAdapter {
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>();
  /** Paths deleted locally, so a later sync can propagate the deletion */
  readonly tombstones = new Set<string>();
  /** Per-file modification stamp, bumped on every write so same-size replacements are visible */
  private readonly mtimes = new Map<string, number>();
  private clock = 0;

  private touch(path: string): void {
    this.mtimes.set(path, ++this.clock);
  }

  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path) || this.dirs.has(path));
  }

  mkdir(path: string): Promise<void> {
    let current = '';
    for (const part of path.split('/').filter((p) => p.length > 0)) {
      current += '/' + part;
      this.dirs.add(current);
    }
    return Promise.resolve();
  }

  readFile(path: string): Promise<Uint8Array> {
    const data = this.files.get(path);
    if (!data) return Promise.reject(enoent(path));
    return Promise.resolve(data.slice());
  }

  /** Physical byte ranges served by readFileRange, so tests can assert partial reads */
  readonly rangeReads: { path: string; start: number; end: number }[] = [];

  readFileRange(
    path: string,
    start: number,
    end: number
  ): Promise<{ data: Uint8Array; totalSize: number }> {
    const data = this.files.get(path);
    if (!data) return Promise.reject(enoent(path));
    this.rangeReads.push({ path, start, end });
    return Promise.resolve({
      data: data.slice(start, Math.min(end, data.length)),
      totalSize: data.length,
    });
  }

  writeFile(path: string, data: Uint8Array): Promise<void> {
    this.files.set(path, data.slice());
    this.tombstones.delete(path);
    this.touch(path);
    return Promise.resolve();
  }

  appendFile(path: string, data: Uint8Array): Promise<void> {
    const old = this.files.get(path) ?? new Uint8Array(0);
    const next = new Uint8Array(old.length + data.length);
    next.set(old, 0);
    next.set(data, old.length);
    this.files.set(path, next);
    this.touch(path);
    return Promise.resolve();
  }

  deleteFile(path: string): Promise<void> {
    if (!this.files.has(path)) return Promise.reject(enoent(path));
    this.files.delete(path);
    this.tombstones.add(path);
    return Promise.resolve();
  }

  listFiles(path: string): Promise<string[]> {
    const prefix = path.endsWith('/') ? path : path + '/';
    const names: string[] = [];
    for (const p of this.files.keys()) {
      if (p.startsWith(prefix) && !p.slice(prefix.length).includes('/')) {
        names.push(p.slice(prefix.length));
      }
    }
    return Promise.resolve(names);
  }

  joinPath(...segments: string[]): string {
    return segments.join('/').replace(/\/+/g, '/');
  }

  basename(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
  }

  stat(path: string): Promise<FileStats> {
    const data = this.files.get(path);
    if (!data) return Promise.reject(enoent(path));
    return Promise.resolve({ size: data.length, mtimeMs: this.mtimes.get(path) ?? 0, ctimeMs: 0 });
  }

  rename(oldPath: string, newPath: string): Promise<void> {
    const data = this.files.get(oldPath);
    if (!data) return Promise.reject(enoent(oldPath));
    this.files.delete(oldPath);
    this.files.set(newPath, data);
    this.touch(newPath);
    return Promise.resolve();
  }
}

function enoent(path: string): Error {
  const e = new Error(`ENOENT: no such file or directory, '${path}'`) as NodeJS.ErrnoException;
  e.code = 'ENOENT';
  return e;
}

/**
 * Replicate files and deletions between two devices (a full, non-sloppy sync).
 * Files missing on one side are copied unless that side deleted them; a
 * deletion on either side removes the file from the other.
 */
export function syncDevices(a: MemoryFs, b: MemoryFs): void {
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    for (const path of from.tombstones) {
      if (to.files.delete(path)) to.tombstones.add(path);
    }
  }
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    for (const [path, data] of from.files) {
      if (!to.files.has(path) && !to.tombstones.has(path)) to.files.set(path, data.slice());
    }
  }
  for (const d of [a, b]) {
    for (const dir of [...a.dirs, ...b.dirs]) d.dirs.add(dir);
  }
}
