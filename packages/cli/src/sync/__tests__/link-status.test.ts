import type { FileStats, FileSystemAdapter } from '@notecove/shared';
import Database from 'better-sqlite3';
import { LinkWatermarkRepository } from '../link-watermark-repository';
import { buildLinkStatusReport } from '../link-status';
import type { SdKeyResolutionIo, KeystoreProvider } from '../sd-key-resolution';

class MemoryFs implements FileSystemAdapter {
  readonly files = new Map<string, Uint8Array>();

  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path));
  }
  mkdir(): Promise<void> {
    return Promise.resolve();
  }
  readFile(path: string): Promise<Uint8Array> {
    const data = this.files.get(path);
    if (!data) return Promise.reject(new Error(`ENOENT: ${path}`));
    return Promise.resolve(data.slice());
  }
  writeFile(path: string, data: Uint8Array): Promise<void> {
    this.files.set(path, data.slice());
    return Promise.resolve();
  }
  appendFile(path: string, data: Uint8Array): Promise<void> {
    return this.writeFile(path, data);
  }
  deleteFile(path: string): Promise<void> {
    this.files.delete(path);
    return Promise.resolve();
  }
  listFiles(): Promise<string[]> {
    return Promise.resolve([]);
  }
  joinPath(...segments: string[]): string {
    return segments.join('/').replace(/\/+/g, '/');
  }
  basename(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
  }
  stat(): Promise<FileStats> {
    return Promise.resolve({ size: 0, mtimeMs: 0, ctimeMs: 0 });
  }
  rename(oldPath: string, newPath: string): Promise<void> {
    const data = this.files.get(oldPath);
    if (data) {
      this.files.set(newPath, data);
      this.files.delete(oldPath);
    }
    return Promise.resolve();
  }
}

function makeIo(overrides: Partial<SdKeyResolutionIo> = {}): SdKeyResolutionIo {
  return {
    readStdinLine: jest.fn().mockResolvedValue(''),
    env: {},
    isTTY: false,
    promptHidden: jest.fn().mockResolvedValue(''),
    confirm: jest.fn().mockResolvedValue(false),
    ...overrides,
  };
}

function makeKeystore(overrides: Partial<KeystoreProvider> = {}): KeystoreProvider {
  return {
    name: 'Test Keystore',
    probe: jest.fn().mockResolvedValue(false),
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const textEncoder = new TextEncoder();

describe('buildLinkStatusReport', () => {
  it('reports "unencrypted" for a plaintext SD, with no source', async () => {
    const disk = new MemoryFs();
    const db = new Database(':memory:');
    const report = await buildLinkStatusReport({
      disk,
      root: '/sd',
      sdId: 'sd-1',
      db,
      secretOptions: {},
      io: makeIo(),
    });
    expect(report.key).toEqual({ state: 'unencrypted' });
  });

  it('reports "unlocked" with source "keystore" when an encrypted SD resolves via a running keystore', async () => {
    const disk = new MemoryFs();
    await disk.writeFile('/sd/keys/KEYINFO', textEncoder.encode('{}'));
    const db = new Database(':memory:');
    const keystore = makeKeystore({
      probe: jest.fn().mockResolvedValue(true),
      get: jest.fn().mockResolvedValue('from-keystore'),
    });

    const report = await buildLinkStatusReport({
      disk,
      root: '/sd',
      sdId: 'sd-1',
      db,
      secretOptions: {},
      io: makeIo(),
      keystore,
    });

    expect(report.key).toEqual({ state: 'unlocked', source: 'keystore' });
  });

  it('reports "unlocked" with source "stdin-or-env" when resolved via the env var', async () => {
    const disk = new MemoryFs();
    await disk.writeFile('/sd/keys/KEYINFO', textEncoder.encode('{}'));
    const db = new Database(':memory:');

    const report = await buildLinkStatusReport({
      disk,
      root: '/sd',
      sdId: 'sd-1',
      db,
      secretOptions: {},
      io: makeIo({ env: { NOTECOVE_SD_PASSPHRASE: 'env-secret' } }),
    });

    expect(report.key).toEqual({ state: 'unlocked', source: 'stdin-or-env' });
  });

  it('reports "awaiting-secret" for an encrypted SD with nothing resolvable, never prompting even on a real TTY', async () => {
    const disk = new MemoryFs();
    await disk.writeFile('/sd/keys/KEYINFO', textEncoder.encode('{}'));
    const db = new Database(':memory:');
    const promptHidden = jest.fn().mockResolvedValue('typed-secret');

    const report = await buildLinkStatusReport({
      disk,
      root: '/sd',
      sdId: 'sd-1',
      db,
      secretOptions: {},
      // isTTY: true would normally trigger a blocking prompt — a status probe must
      // never do that (see C9's security/UX constraint).
      io: makeIo({ isTTY: true, promptHidden }),
    });

    expect(report.key).toEqual({ state: 'awaiting-secret' });
    expect(promptHidden).not.toHaveBeenCalled();
  });

  it('never includes the resolved secret value anywhere in the report', async () => {
    const disk = new MemoryFs();
    await disk.writeFile('/sd/keys/KEYINFO', textEncoder.encode('{}'));
    const db = new Database(':memory:');

    const report = await buildLinkStatusReport({
      disk,
      root: '/sd',
      sdId: 'sd-1',
      db,
      secretOptions: {},
      io: makeIo({ env: { NOTECOVE_SD_PASSPHRASE: 'super-secret-value' } }),
    });

    expect(JSON.stringify(report)).not.toContain('super-secret-value');
  });

  it('lists per-destination watermarks for the SD, keyed by peer instance id', async () => {
    const disk = new MemoryFs();
    const db = new Database(':memory:');
    const watermarks = new LinkWatermarkRepository(db);
    watermarks.upsertWatermark('peer-1', 'sd-1', { activitySeq: 5, deletionSeq: 1 });
    watermarks.upsertWatermark('peer-2', 'sd-1', { activitySeq: 9, deletionSeq: 0 });
    watermarks.upsertWatermark('peer-1', 'sd-other', { activitySeq: 100, deletionSeq: 0 });

    const report = await buildLinkStatusReport({
      disk,
      root: '/sd',
      sdId: 'sd-1',
      db,
      secretOptions: {},
      io: makeIo(),
    });

    expect(report.sdId).toBe('sd-1');
    const byPeer = new Map(report.destinations.map((d) => [d.peerInstanceId, d]));
    expect(byPeer.get('peer-1')).toMatchObject({ activitySeq: 5, deletionSeq: 1 });
    expect(byPeer.get('peer-2')).toMatchObject({ activitySeq: 9, deletionSeq: 0 });
    expect(byPeer.has('sd-other')).toBe(false);
    expect(report.destinations).toHaveLength(2);
  });
});
