import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import Database from 'better-sqlite3';
import type { FileStats, FileSystemAdapter } from '@notecove/shared';
import type { SdKeyResolutionIo } from '@notecove/shared';
import { makeDiagnosticResponder } from '../diagnostic-responder';

class MemoryFs implements FileSystemAdapter {
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>();

  exists(p: string): Promise<boolean> {
    return Promise.resolve(this.files.has(p) || this.dirs.has(p));
  }
  mkdir(p: string): Promise<void> {
    this.dirs.add(p);
    return Promise.resolve();
  }
  readFile(p: string): Promise<Uint8Array> {
    const d = this.files.get(p);
    if (!d) return Promise.reject(new Error(`ENOENT: ${p}`));
    return Promise.resolve(d.slice());
  }
  writeFile(p: string, data: Uint8Array): Promise<void> {
    this.files.set(p, data.slice());
    return Promise.resolve();
  }
  appendFile(p: string, data: Uint8Array): Promise<void> {
    const old = this.files.get(p) ?? new Uint8Array(0);
    const next = new Uint8Array(old.length + data.length);
    next.set(old, 0);
    next.set(data, old.length);
    this.files.set(p, next);
    return Promise.resolve();
  }
  deleteFile(p: string): Promise<void> {
    this.files.delete(p);
    return Promise.resolve();
  }
  listFiles(p: string): Promise<string[]> {
    const prefix = p.endsWith('/') ? p : p + '/';
    const names: string[] = [];
    for (const key of this.files.keys()) {
      if (key.startsWith(prefix) && !key.slice(prefix.length).includes('/')) {
        names.push(key.slice(prefix.length));
      }
    }
    return Promise.resolve(names);
  }
  joinPath(...segments: string[]): string {
    return segments.join('/').replace(/\/+/g, '/');
  }
  basename(p: string): string {
    return p.slice(p.lastIndexOf('/') + 1);
  }
  stat(p: string): Promise<FileStats> {
    const d = this.files.get(p);
    if (!d) return Promise.reject(new Error(`ENOENT: ${p}`));
    return Promise.resolve({ size: d.length, mtimeMs: 0, ctimeMs: 0 });
  }
  rename(oldPath: string, newPath: string): Promise<void> {
    const d = this.files.get(oldPath);
    if (!d) return Promise.reject(new Error(`ENOENT: ${oldPath}`));
    this.files.delete(oldPath);
    this.files.set(newPath, d);
    return Promise.resolve();
  }
}

function neverAskedIo(): SdKeyResolutionIo {
  return {
    env: {},
    isTTY: false,
    readStdinLine: () => Promise.reject(new Error('should not be called')),
    promptHidden: () => Promise.reject(new Error('should not be called')),
    confirm: () => Promise.reject(new Error('should not be called')),
  };
}

describe('makeDiagnosticResponder (gh#111 Phase 5)', () => {
  let tmpDir: string;
  let db: InstanceType<typeof Database>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-diagnostic-responder-'));
    db = new Database(path.join(tmpDir, 'state.sqlite'));
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("returns this side's own watermarks (via buildLinkStatusReport) and crdt-health (via the given binary)", async () => {
    const fakeBinary = path.join(tmpDir, 'fake-notecove-admin.js');
    fs.writeFileSync(
      fakeBinary,
      `#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ root: process.argv[3] }));\n`,
      { mode: 0o755 }
    );

    const responder = makeDiagnosticResponder({
      disk: new MemoryFs(),
      root: 'sd-root',
      db,
      secretOptions: {},
      io: neverAskedIo(),
      crdtHealthBinary: fakeBinary,
    });

    const result = await responder('sd-a');

    expect(result.watermarks).toMatchObject({ sdId: 'sd-a', key: { state: 'unencrypted' } });
    expect(JSON.parse(result.crdtHealth)).toEqual({ root: 'sd-root' });
  });
});
