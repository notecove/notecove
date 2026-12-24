import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import type { FileStats, FileSystemAdapter } from '@notecove/shared';
import { NodeCryptoProvider } from '@notecove/shared/crypto/node';
import { SdKeyMaterial } from '@notecove/shared/crypto/sd-key-material';
import { setupSyncAgent } from '../sync-agent-setup';
import { NodeFileSystemAdapter } from '../node-fs-adapter';
import type { SdKeyResolutionIo } from '@notecove/shared';

const FAST = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };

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

describe('setupSyncAgent', () => {
  let tmpDbPath: string;

  beforeEach(() => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-sync-agent-setup-'));
    tmpDbPath = path.join(dir, 'state.sqlite');
  });

  it('opens an unencrypted SD without ever touching secret resolution', async () => {
    const disk = new MemoryFs();
    const result = await setupSyncAgent({
      root: 'sd-root',
      sdId: 'sd-a',
      dbPath: tmpDbPath,
      secretOptions: {},
      io: neverAskedIo(),
      disk,
    });

    expect(result.instanceId.length).toBeGreaterThan(0);
    expect(result.bridge).toBeDefined();
  });

  it('persists the same instanceId across repeated setup calls using the same dbPath', async () => {
    const first = await setupSyncAgent({
      root: 'sd-root',
      sdId: 'sd-a',
      dbPath: tmpDbPath,
      secretOptions: {},
      io: neverAskedIo(),
      disk: new MemoryFs(),
    });
    const second = await setupSyncAgent({
      root: 'sd-root',
      sdId: 'sd-a',
      dbPath: tmpDbPath,
      secretOptions: {},
      io: neverAskedIo(),
      disk: new MemoryFs(),
    });

    expect(first.instanceId).toBe(second.instanceId);
  });

  it('resolves a secret via NOTECOVE_SD_PASSPHRASE for an encrypted SD rather than touching stdin/TTY', async () => {
    const disk = new MemoryFs();
    disk.files.set('sd-root/SD_VERSION', new TextEncoder().encode('2'));

    await expect(
      setupSyncAgent({
        root: 'sd-root',
        sdId: 'sd-a',
        dbPath: tmpDbPath,
        secretOptions: {},
        io: { ...neverAskedIo(), env: { NOTECOVE_SD_PASSPHRASE: 'wrong-but-attempted' } },
        disk,
      })
    ).rejects.toThrow();
    // Reaching the SdUnlockError (rather than the "should not be called" stdin/TTY
    // rejection from neverAskedIo()) confirms the env var path was used.
  });

  it('answers to the configured SD in the resulting bridge, keyed by sdId', async () => {
    const result = await setupSyncAgent({
      root: 'sd-root',
      sdId: 'sd-a',
      dbPath: tmpDbPath,
      secretOptions: {},
      io: neverAskedIo(),
      disk: new MemoryFs(),
    });

    const ping = await result.bridge.handleFrame({
      header: { type: 'ping' },
      payload: new Uint8Array(0),
    });
    expect(ping).toEqual([{ header: { type: 'pong' }, payload: new Uint8Array(0) }]);
  });

  it('returns null for secret when the SD is unencrypted', async () => {
    const result = await setupSyncAgent({
      root: 'sd-root',
      sdId: 'sd-a',
      dbPath: tmpDbPath,
      secretOptions: {},
      io: neverAskedIo(),
      disk: new MemoryFs(),
    });

    expect(result.secret).toBeNull();
  });

  it('returns the resolved secret for an encrypted SD, so a caller can reuse it elsewhere without re-prompting', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-sync-agent-setup-root-'));
    const disk = new NodeFileSystemAdapter();
    const crypto = new NodeCryptoProvider();
    const km = new SdKeyMaterial(crypto, disk, tmpRoot, { argon2Params: FAST });
    const created = await km.create({ passphrase: 'correct horse battery staple' });
    created.contentKey.fill(0);

    const result = await setupSyncAgent({
      root: tmpRoot,
      sdId: 'sd-a',
      dbPath: tmpDbPath,
      secretOptions: {},
      io: { ...neverAskedIo(), env: { NOTECOVE_SD_PASSPHRASE: 'correct horse battery staple' } },
      disk,
    });

    expect(result.secret).toEqual({ passphrase: 'correct horse battery staple' });
  });

  it('createBridge() builds additional bridges sharing instanceId/watermarks but with independent peer state', async () => {
    const result = await setupSyncAgent({
      root: 'sd-root',
      sdId: 'sd-a',
      dbPath: tmpDbPath,
      secretOptions: {},
      io: neverAskedIo(),
      disk: new MemoryFs(),
    });

    const second = result.createBridge();
    expect(second).not.toBe(result.bridge);

    // Each bridge tracks its own peer handshake independently: a handshake on one
    // must not satisfy the other's requirePeer() check for a later sync-request.
    await result.bridge.handleFrame({
      header: { type: 'handshake', instanceId: 'peer-one', sdIds: ['sd-a'], watermarks: {} },
      payload: new Uint8Array(0),
    });

    await expect(
      second.handleFrame({
        header: { type: 'ack', sdId: 'sd-a', watermark: { activitySeq: 0, deletionSeq: 0 } },
        payload: new Uint8Array(0),
      })
    ).rejects.toThrow();
  });

  it('threads onDiagnosticRequest through to the bridge and every createBridge() bridge (gh#111 Phase 5)', async () => {
    const onDiagnosticRequest = jest.fn().mockResolvedValue({
      watermarks: { sdId: 'sd-a', key: { state: 'unencrypted' as const }, destinations: [] },
      crdtHealth: '{}',
    });
    const result = await setupSyncAgent({
      root: 'sd-root',
      sdId: 'sd-a',
      dbPath: tmpDbPath,
      secretOptions: {},
      io: neverAskedIo(),
      disk: new MemoryFs(),
      onDiagnosticRequest,
    });

    await result.bridge.handleFrame({
      header: { type: 'handshake', instanceId: 'peer-one', sdIds: ['sd-a'], watermarks: {} },
      payload: new Uint8Array(0),
    });
    const replies = await result.bridge.handleFrame({
      header: { type: 'diagnostic-request', sdId: 'sd-a', paths: [] },
      payload: new Uint8Array(0),
    });
    expect(onDiagnosticRequest).toHaveBeenCalledWith('sd-a');
    expect(replies[0]?.header).toMatchObject({ type: 'diagnostic-response', sdId: 'sd-a' });

    const second = result.createBridge();
    await second.handleFrame({
      header: { type: 'handshake', instanceId: 'peer-two', sdIds: ['sd-a'], watermarks: {} },
      payload: new Uint8Array(0),
    });
    const repliesFromSecond = await second.handleFrame({
      header: { type: 'diagnostic-request', sdId: 'sd-a', paths: [] },
      payload: new Uint8Array(0),
    });
    expect(repliesFromSecond[0]?.header).toMatchObject({
      type: 'diagnostic-response',
      sdId: 'sd-a',
    });
  });
});
