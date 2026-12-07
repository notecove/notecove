import type { FileStats, FileSystemAdapter } from '@notecove/shared';
import { collectAllSdPaths, collectSdEntries, SD_ROOT_FILES, SD_SUBDIRECTORIES } from '../sd-scan';

// Mirrors `sync-agent-bridge.test.ts`'s/`sd-manifest.test.ts`'s `MemoryFs`: an in-memory
// `FileSystemAdapter` whose `listFiles`/`stat` model real-filesystem semantics closely
// enough to exercise directory-walk edge cases without a real disk.
class MemoryFs implements FileSystemAdapter {
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>();
  /** Paths that `stat` should reject for, regardless of whether they're known files/dirs. */
  readonly statFailures = new Set<string>();
  /** Paths that `listFiles` should reject for, regardless of whether they're known dirs. */
  readonly listFailures = new Set<string>();

  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path) || this.dirs.has(path));
  }

  mkdir(path: string): Promise<void> {
    this.dirs.add(path);
    return Promise.resolve();
  }

  readFile(path: string): Promise<Uint8Array> {
    const data = this.files.get(path);
    if (!data) return Promise.reject(enoent(path));
    return Promise.resolve(data.slice());
  }

  writeFile(path: string, data: Uint8Array): Promise<void> {
    this.files.set(path, data.slice());
    return Promise.resolve();
  }

  appendFile(path: string, data: Uint8Array): Promise<void> {
    this.files.set(path, data.slice());
    return Promise.resolve();
  }

  deleteFile(path: string): Promise<void> {
    this.files.delete(path);
    return Promise.resolve();
  }

  listFiles(path: string): Promise<string[]> {
    if (this.listFailures.has(path)) return Promise.reject(enoent(path));
    const prefix = path.endsWith('/') ? path : path + '/';
    const names = new Set<string>();
    let dirExists = this.dirs.has(path);
    for (const p of this.files.keys()) {
      if (!p.startsWith(prefix)) continue;
      dirExists = true;
      const rest = p.slice(prefix.length);
      const slash = rest.indexOf('/');
      names.add(slash === -1 ? rest : rest.slice(0, slash));
    }
    for (const d of this.dirs) {
      if (!d.startsWith(prefix)) continue;
      dirExists = true;
      const rest = d.slice(prefix.length);
      if (rest.length === 0) continue;
      const slash = rest.indexOf('/');
      names.add(slash === -1 ? rest : rest.slice(0, slash));
    }
    if (!dirExists) return Promise.reject(enoent(path));
    return Promise.resolve([...names]);
  }

  joinPath(...segments: string[]): string {
    return segments
      .filter((s) => s.length > 0)
      .join('/')
      .replace(/\/+/g, '/');
  }

  basename(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
  }

  stat(path: string): Promise<FileStats> {
    if (this.statFailures.has(path)) return Promise.reject(enoent(path));
    const data = this.files.get(path);
    if (data) {
      return Promise.resolve({ size: data.length, mtimeMs: 0, ctimeMs: 0, isDirectory: false });
    }
    if (this.dirs.has(path)) {
      return Promise.resolve({ size: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: true });
    }
    const prefix = path.endsWith('/') ? path : path + '/';
    for (const p of [...this.files.keys(), ...this.dirs]) {
      if (p !== path && p.startsWith(prefix)) {
        return Promise.resolve({ size: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: true });
      }
    }
    return Promise.reject(enoent(path));
  }

  rename(oldPath: string, newPath: string): Promise<void> {
    const data = this.files.get(oldPath);
    if (!data) return Promise.reject(enoent(oldPath));
    this.files.delete(oldPath);
    this.files.set(newPath, data);
    return Promise.resolve();
  }
}

function enoent(path: string): NodeJS.ErrnoException {
  const err: NodeJS.ErrnoException = new Error(`ENOENT: ${path}`);
  err.code = 'ENOENT';
  return err;
}

describe('collectSdEntries (gh#111 code review: test coverage gap)', () => {
  it('skips .tmp files entirely, neither as a file nor contributing to leaf-emptiness', async () => {
    const fs = new MemoryFs();
    await fs.writeFile('root/notes/a.json', new Uint8Array([1]));
    await fs.writeFile('root/notes/compacting.tmp', new Uint8Array([2]));

    const files = new Set<string>();
    const emptyDirs = new Set<string>();
    await collectSdEntries(fs, 'root/notes', 'notes', {
      acc: files,
      seenDirs: new Set(),
      emptyDirs,
    });

    expect(files).toEqual(new Set(['notes/a.json']));
    expect(emptyDirs.size).toBe(0);
  });

  it('records only the innermost empty leaf directory, not an ancestor whose only child is itself an empty directory', async () => {
    const fs = new MemoryFs();
    fs.dirs.add('root/notes/noteA/attachments');
    fs.dirs.add('root/notes/noteA');

    const files = new Set<string>();
    const emptyDirs = new Set<string>();
    await collectSdEntries(fs, 'root/notes', 'notes', {
      acc: files,
      seenDirs: new Set(),
      emptyDirs,
    });

    expect(emptyDirs).toEqual(new Set(['notes/noteA/attachments']));
    expect(emptyDirs.has('notes/noteA')).toBe(false);
  });

  it('does not record the scan root itself as an empty directory when relativeDir is empty', async () => {
    const fs = new MemoryFs();
    // No entries at all under 'root/empty-sub' -- it would be recorded as a leaf
    // EXCEPT that collectAllSdPaths always passes a non-empty relativeDir (the
    // subdirectory name); this test pins the guard directly at the recursive level.
    const files = new Set<string>();
    const emptyDirs = new Set<string>();
    await collectSdEntries(fs, 'root/empty-sub', '', {
      acc: files,
      seenDirs: new Set(),
      emptyDirs,
    });

    expect(emptyDirs.size).toBe(0);
  });

  it('treats a path whose stat() fails as a leaf file rather than attempting to descend into it', async () => {
    const fs = new MemoryFs();
    fs.dirs.add('root/notes');
    fs.files.set('root/notes/weird-entry', new Uint8Array([9]));
    fs.statFailures.add('root/notes/weird-entry');

    const files = new Set<string>();
    const emptyDirs = new Set<string>();
    await collectSdEntries(fs, 'root/notes', 'notes', {
      acc: files,
      seenDirs: new Set(),
      emptyDirs,
    });

    expect(files).toEqual(new Set(['notes/weird-entry']));
  });

  it('never descends into the same directory twice (seenDirs cycle guard)', async () => {
    const fs = new MemoryFs();
    fs.dirs.add('root/notes/noteA');
    await fs.writeFile('root/notes/noteA/content.json', new Uint8Array([1]));

    const files = new Set<string>();
    const emptyDirs = new Set<string>();
    const seenDirs = new Set<string>(['root/notes/noteA']);
    await collectSdEntries(fs, 'root/notes', 'notes', { acc: files, seenDirs, emptyDirs });

    // Pre-seeded as already-seen -- its contents must not be collected.
    expect(files.size).toBe(0);
  });

  it('returns silently (adds nothing) when listFiles itself fails for the given dir', async () => {
    const fs = new MemoryFs();
    fs.listFailures.add('root/does-not-exist');

    const files = new Set<string>();
    const emptyDirs = new Set<string>();
    await expect(
      collectSdEntries(fs, 'root/does-not-exist', 'does-not-exist', {
        acc: files,
        seenDirs: new Set(),
        emptyDirs,
      })
    ).resolves.toBeUndefined();

    expect(files.size).toBe(0);
    expect(emptyDirs.size).toBe(0);
  });
});

describe('collectAllSdPaths (gh#111 code review: test coverage gap)', () => {
  it('unconditionally offers every SD_ROOT_FILES entry as a candidate, present or not', async () => {
    const fs = new MemoryFs();
    await fs.writeFile('root/SD_ID', new Uint8Array([1]));
    // SD-TYPE and SD_VERSION deliberately absent.

    const { files } = await collectAllSdPaths(fs, 'root');

    for (const rootFile of SD_ROOT_FILES) {
      expect(files.has(rootFile)).toBe(true);
    }
  });

  it('tolerates a missing top-level SD subdirectory rather than throwing', async () => {
    const fs = new MemoryFs();
    // None of SD_SUBDIRECTORIES exist under root at all.
    await expect(collectAllSdPaths(fs, 'root')).resolves.toEqual({
      files: new Set(SD_ROOT_FILES),
      emptyDirs: new Set(),
      fileStats: new Map(),
    });
  });

  it('scans every configured top-level subdirectory independently, with its own seenDirs so siblings cannot false-positive each other as cycles', async () => {
    const fs = new MemoryFs();
    for (const sub of SD_SUBDIRECTORIES) {
      await fs.writeFile(`root/${sub}/same-name.json`, new Uint8Array([1]));
    }

    const { files } = await collectAllSdPaths(fs, 'root');

    for (const sub of SD_SUBDIRECTORIES) {
      expect(files.has(`${sub}/same-name.json`)).toBe(true);
    }
  });
});
