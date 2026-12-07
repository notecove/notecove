import { createHash } from 'node:crypto';
import type { FileStats, FileSystemAdapter } from '@notecove/shared';
import { NodeCryptoProvider } from '@notecove/shared/crypto/node';
import { SdKeyRegistry } from '@notecove/shared/crypto/sd-key-registry';
import { EncryptingFileSystemAdapter } from '@notecove/shared/crypto/encrypting-fs-adapter';
import { PhysicalAccessViolationError } from '../sd-direct-access';
import { buildSdManifest, diffSdManifests } from '../sd-manifest';

// Mirrors `sync-agent-bridge.test.ts`'s `MemoryFs`: an in-memory `FileSystemAdapter` whose
// `listFiles`/`stat` model real-filesystem semantics closely enough to exercise the
// empty-leaf-directory case (gh#111) without a real disk.
class MemoryFs implements FileSystemAdapter {
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>();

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
    const old = this.files.get(path) ?? new Uint8Array(0);
    const next = new Uint8Array(old.length + data.length);
    next.set(old, 0);
    next.set(data, old.length);
    this.files.set(path, next);
    return Promise.resolve();
  }

  deleteFile(path: string): Promise<void> {
    if (!this.files.has(path)) return Promise.reject(enoent(path));
    this.files.delete(path);
    return Promise.resolve();
  }

  listFiles(path: string): Promise<string[]> {
    const prefix = path.endsWith('/') ? path : path + '/';
    const names = new Set<string>();
    let dirExists = path === '' || this.dirs.has(path);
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
    const data = this.files.get(path);
    if (data) {
      return Promise.resolve({ size: data.length, mtimeMs: 0, ctimeMs: 0, isDirectory: false });
    }
    if (this.dirs.has(path)) {
      return Promise.resolve({ size: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: true });
    }
    const prefix = path.endsWith('/') ? path : path + '/';
    for (const p of this.files.keys()) {
      if (p.startsWith(prefix)) {
        return Promise.resolve({ size: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: true });
      }
    }
    for (const d of this.dirs) {
      if (d !== path && d.startsWith(prefix)) {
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

const encoder = new TextEncoder();

describe('buildSdManifest', () => {
  it('lists every file under the scanned SD subdirectories, sorted by path', async () => {
    const fs = new MemoryFs();
    await fs.writeFile('root/activity/profile1_instance1.log', encoder.encode('hello'));
    await fs.writeFile('root/notes/a/b/note1/logs/1.log', encoder.encode('note content'));
    await fs.writeFile('root/SD_ID', encoder.encode('sd-a'));

    const manifest = await buildSdManifest(fs, 'root');

    expect(manifest.files).toEqual([
      { path: 'SD_ID', size: 4 },
      { path: 'activity/profile1_instance1.log', size: 5 },
      { path: 'notes/a/b/note1/logs/1.log', size: 12 },
    ]);
  });

  it('includes an empty leaf directory with no files in it', async () => {
    const fs = new MemoryFs();
    await fs.mkdir('root/notes/a/b/note1/snapshots');
    await fs.writeFile('root/activity/profile1_instance1.log', encoder.encode('x'));

    const manifest = await buildSdManifest(fs, 'root');

    expect(manifest.dirs).toEqual(['notes/a/b/note1/snapshots']);
  });

  it('excludes macOS noise files from the manifest', async () => {
    const fs = new MemoryFs();
    await fs.writeFile('root/notes/a/b/note1/.DS_Store', encoder.encode('noise'));
    await fs.writeFile('root/notes/a/b/note1/._note1', encoder.encode('noise'));
    await fs.writeFile('root/activity/profile1_instance1.log', encoder.encode('real'));

    const manifest = await buildSdManifest(fs, 'root');

    expect(manifest.files).toEqual([{ path: 'activity/profile1_instance1.log', size: 4 }]);
  });

  it('omits content hashes by default', async () => {
    const fs = new MemoryFs();
    await fs.writeFile('root/activity/profile1_instance1.log', encoder.encode('hello'));

    const manifest = await buildSdManifest(fs, 'root');

    expect(manifest.files[0]?.hash).toBeUndefined();
  });

  it('includes a sha256 content hash per file when requested', async () => {
    const fs = new MemoryFs();
    await fs.writeFile('root/activity/profile1_instance1.log', encoder.encode('hello'));

    const manifest = await buildSdManifest(fs, 'root', { hash: true });

    expect(manifest.files[0]?.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never reads through an EncryptingFileSystemAdapter when hashing', async () => {
    // Regression guard for the ADR's physical/logical access-path split: the manifest
    // builder must only ever be handed a physical/raw adapter, matching
    // `readPhysicalFile`'s own `assertPhysical` enforcement in `sd-direct-access.ts`.
    const raw = new MemoryFs();
    const crypto = new NodeCryptoProvider();
    const registry = new SdKeyRegistry();
    registry.registerUnlocked('root', crypto.randomBytes(16), crypto.randomBytes(32));
    const encrypting = new EncryptingFileSystemAdapter(raw, registry, crypto);
    await encrypting.writeFile('root/activity/profile1_instance1.log', encoder.encode('hello'));

    await expect(buildSdManifest(encrypting, 'root', { hash: true })).rejects.toThrow(
      PhysicalAccessViolationError
    );
  });

  it('stats each file discovered by the directory walk only once, not once during the walk and again for its size (gh#111 code review: performance)', async () => {
    const fs = new MemoryFs();
    await fs.writeFile('root/activity/profile1_instance1.log', encoder.encode('hello'));
    await fs.writeFile('root/notes/a/b/note1/logs/1.log', encoder.encode('note content'));

    const statSpy = jest.spyOn(fs, 'stat');
    await buildSdManifest(fs, 'root');

    for (const full of [
      'root/activity/profile1_instance1.log',
      'root/notes/a/b/note1/logs/1.log',
    ]) {
      expect(statSpy.mock.calls.filter(([p]) => p === full)).toHaveLength(1);
    }
  });

  it('reports a size consistent with the hash it computes, even when the file is rewritten between the walk and the hash read (gh#111 code review: concurrency -- stale cached stat under --verify-hash)', async () => {
    // Reusing the walk's cached stat for `size` while hashing bytes read afterward widens
    // the staleness window to the whole scan: under concurrent writes (the normal
    // operating condition for `--verify-hash`), the reported size can describe an older
    // version of the file than the hash does. Re-stat immediately before hashing instead.
    const fs = new MemoryFs();
    const path = 'root/activity/profile1_instance1.log';
    await fs.writeFile(path, encoder.encode('hello'));

    // Model a concurrent writer that grows the file immediately after the directory
    // walk's first stat() of it (the moment the old, buggy code would have cached
    // `{ size: 5 }` for good) but before anything reads its bytes for hashing.
    const realStat = fs.stat.bind(fs);
    let sawFirstStat = false;
    fs.stat = (p: string) => {
      if (p === path && !sawFirstStat) {
        sawFirstStat = true;
        const result = realStat(p);
        fs.files.set(path, encoder.encode('hello world'));
        return result;
      }
      return realStat(p);
    };

    const manifest = await buildSdManifest(fs, 'root', { hash: true });

    const entry = manifest.files[0];
    expect(entry?.size).toBe('hello world'.length);
    expect(entry?.hash).toBe(
      createHash('sha256').update(encoder.encode('hello world')).digest('hex')
    );
  });
});

describe('diffSdManifests', () => {
  it('reports no differences for two identical manifests', () => {
    const a = {
      files: [{ path: 'activity/profile1_instance1.log', size: 5, hash: 'h1' }],
      dirs: ['notes/a/b/note1/snapshots'],
    };
    const b = {
      files: [{ path: 'activity/profile1_instance1.log', size: 5, hash: 'h1' }],
      dirs: ['notes/a/b/note1/snapshots'],
    };

    expect(diffSdManifests(a, b)).toEqual({ added: [], removed: [], changed: [] });
  });

  it('reports a file present in b but not a as added', () => {
    const a = { files: [], dirs: [] };
    const b = { files: [{ path: 'activity/profile1_instance1.log', size: 5 }], dirs: [] };

    expect(diffSdManifests(a, b)).toEqual({
      added: ['activity/profile1_instance1.log'],
      removed: [],
      changed: [],
    });
  });

  it('reports a file present in a but not b as removed', () => {
    const a = { files: [{ path: 'activity/profile1_instance1.log', size: 5 }], dirs: [] };
    const b = { files: [], dirs: [] };

    expect(diffSdManifests(a, b)).toEqual({
      added: [],
      removed: ['activity/profile1_instance1.log'],
      changed: [],
    });
  });

  it('reports a file with a different size as changed', () => {
    const a = { files: [{ path: 'activity/profile1_instance1.log', size: 5 }], dirs: [] };
    const b = { files: [{ path: 'activity/profile1_instance1.log', size: 9 }], dirs: [] };

    expect(diffSdManifests(a, b)).toEqual({
      added: [],
      removed: [],
      changed: ['activity/profile1_instance1.log'],
    });
  });

  it('reports a file with the same size but a different hash as changed', () => {
    const a = {
      files: [{ path: 'activity/profile1_instance1.log', size: 5, hash: 'h1' }],
      dirs: [],
    };
    const b = {
      files: [{ path: 'activity/profile1_instance1.log', size: 5, hash: 'h2' }],
      dirs: [],
    };

    expect(diffSdManifests(a, b)).toEqual({
      added: [],
      removed: [],
      changed: ['activity/profile1_instance1.log'],
    });
  });

  it('reports an empty leaf directory present only in b as added, and only in a as removed', () => {
    const a = { files: [], dirs: ['notes/a/b/note1/snapshots'] };
    const b = { files: [], dirs: ['notes/a/b/note1/snapshots', 'notes/a/b/note2/snapshots'] };

    expect(diffSdManifests(a, b)).toEqual({
      added: ['notes/a/b/note2/snapshots'],
      removed: [],
      changed: [],
    });
    expect(diffSdManifests(b, a)).toEqual({
      added: [],
      removed: ['notes/a/b/note2/snapshots'],
      changed: [],
    });
  });
});
