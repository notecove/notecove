import type { FileStats, FileSystemAdapter } from '@notecove/shared';
import { writeLogHeader, writeLogRecord } from '@notecove/shared';
import { NodeCryptoProvider } from '@notecove/shared/crypto/node';
import { SdKeyRegistry } from '@notecove/shared/crypto/sd-key-registry';
import { EncryptingFileSystemAdapter } from '@notecove/shared/crypto/encrypting-fs-adapter';
import {
  readPhysicalFile,
  writePhysicalFile,
  readLogicalFile,
  scanLogFileTolerant,
  listActivityLogFiles,
  PhysicalAccessViolationError,
} from '../sd-direct-access';

class MemoryFs implements FileSystemAdapter {
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>();
  private readonly mtimes = new Map<string, number>();
  private clock = 0;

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
    this.mtimes.set(path, ++this.clock);
    return Promise.resolve();
  }

  appendFile(path: string, data: Uint8Array): Promise<void> {
    const old = this.files.get(path) ?? new Uint8Array(0);
    const next = new Uint8Array(old.length + data.length);
    next.set(old, 0);
    next.set(data, old.length);
    this.files.set(path, next);
    this.mtimes.set(path, ++this.clock);
    return Promise.resolve();
  }

  deleteFile(path: string): Promise<void> {
    if (!this.files.has(path)) return Promise.reject(enoent(path));
    this.files.delete(path);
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
    return Promise.resolve();
  }
}

function enoent(path: string): Error {
  const e = new Error(`ENOENT: no such file or directory, '${path}'`) as NodeJS.ErrnoException;
  e.code = 'ENOENT';
  return e;
}

describe('readPhysicalFile / writePhysicalFile: physical path never touches EncryptingFileSystemAdapter', () => {
  it('rejects an EncryptingFileSystemAdapter on read', async () => {
    const raw = new MemoryFs();
    const crypto = new NodeCryptoProvider();
    const registry = new SdKeyRegistry();
    registry.registerUnlocked('/sd', crypto.randomBytes(16), crypto.randomBytes(32));
    const encrypting = new EncryptingFileSystemAdapter(raw, registry, crypto);
    await expect(readPhysicalFile(encrypting, '/sd/a')).rejects.toThrow(
      PhysicalAccessViolationError
    );
  });

  it('rejects an EncryptingFileSystemAdapter on write', async () => {
    const raw = new MemoryFs();
    const crypto = new NodeCryptoProvider();
    const registry = new SdKeyRegistry();
    registry.registerUnlocked('/sd', crypto.randomBytes(16), crypto.randomBytes(32));
    const encrypting = new EncryptingFileSystemAdapter(raw, registry, crypto);
    await expect(writePhysicalFile(encrypting, '/sd/a', new Uint8Array([1]))).rejects.toThrow(
      PhysicalAccessViolationError
    );
  });

  it('round-trips raw bytes through a plain adapter, verbatim', async () => {
    const raw = new MemoryFs();
    const bytes = new Uint8Array([1, 2, 3, 255, 0]);
    await writePhysicalFile(raw, '/sd/a', bytes);
    expect(await readPhysicalFile(raw, '/sd/a')).toEqual(bytes);
  });
});

describe('readLogicalFile', () => {
  it('transparently decrypts through EncryptingFileSystemAdapter', async () => {
    const raw = new MemoryFs();
    const crypto = new NodeCryptoProvider();
    const registry = new SdKeyRegistry();
    registry.registerUnlocked('/sd', crypto.randomBytes(16), crypto.randomBytes(32));
    const encrypting = new EncryptingFileSystemAdapter(raw, registry, crypto);
    await encrypting.writeFile('/sd/a', new TextEncoder().encode('secret'));

    // The physical bytes are not the plaintext.
    const physical = raw.files.get('/sd/a') ?? new Uint8Array();
    expect(Buffer.from(physical).includes(Buffer.from('secret'))).toBe(false);

    const logical = await readLogicalFile(encrypting, '/sd/a');
    expect(new TextDecoder().decode(logical)).toBe('secret');
  });

  it('passes an unencrypted file straight through', async () => {
    const raw = new MemoryFs();
    await raw.writeFile('/plain/a', new TextEncoder().encode('hello'));
    const logical = await readLogicalFile(raw, '/plain/a');
    expect(new TextDecoder().decode(logical)).toBe('hello');
  });
});

describe('scanLogFileTolerant', () => {
  function buildLogFile(
    records: { timestamp: number; sequence: number; data: Uint8Array }[]
  ): Uint8Array {
    const parts = [
      writeLogHeader(),
      ...records.map((r) => writeLogRecord(r.timestamp, r.sequence, r.data)),
    ];
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.length;
    }
    return out;
  }

  it('reads all complete records from a well-formed log file', async () => {
    const fs = new MemoryFs();
    const data1 = new TextEncoder().encode('update-1');
    const data2 = new TextEncoder().encode('update-2');
    await fs.writeFile(
      '/sd/notes/n1/logs/a.crdtlog',
      buildLogFile([
        { timestamp: 1000, sequence: 1, data: data1 },
        { timestamp: 2000, sequence: 2, data: data2 },
      ])
    );

    const result = await scanLogFileTolerant(fs, '/sd/notes/n1/logs/a.crdtlog');
    expect(result.torn).toBe(false);
    expect(result.records).toHaveLength(2);
    expect(result.records[0].sequence).toBe(1);
    expect(result.records[1].sequence).toBe(2);
    expect(result.records[1].data).toEqual(data2);
  });

  it('tolerates a torn final record, keeping records read before the tear', async () => {
    const fs = new MemoryFs();
    const data1 = new TextEncoder().encode('update-1');
    const data2 = new TextEncoder().encode('update-2-longer-payload');
    const full = buildLogFile([
      { timestamp: 1000, sequence: 1, data: data1 },
      { timestamp: 2000, sequence: 2, data: data2 },
    ]);
    // Truncate mid-way through the second record to simulate a torn write.
    const torn = full.slice(0, full.length - 5);
    await fs.writeFile('/sd/notes/n1/logs/a.crdtlog', torn);

    const result = await scanLogFileTolerant(fs, '/sd/notes/n1/logs/a.crdtlog');
    expect(result.torn).toBe(true);
    expect(result.records).toHaveLength(1);
    expect(result.records[0].sequence).toBe(1);
  });

  it('propagates a genuine, non-truncation error', async () => {
    const fs = new MemoryFs();
    const result = scanLogFileTolerant(fs, '/sd/notes/n1/logs/missing.crdtlog');
    await expect(result).rejects.toThrow();
  });
});

describe('listActivityLogFiles', () => {
  it('parses and sorts activity log filenames oldest-first', async () => {
    const fs = new MemoryFs();
    await fs.writeFile(
      '/sd/activity/profileidlong.instanceidlong.1700000002000.log',
      new Uint8Array()
    );
    await fs.writeFile(
      '/sd/activity/profileidlong.instanceidlong.1700000001000.log',
      new Uint8Array()
    );
    await fs.writeFile('/sd/activity/not-an-activity-file.txt', new Uint8Array());

    const files = await listActivityLogFiles(fs, '/sd/activity');
    expect(files).toHaveLength(2);
    expect(files[0].timestamp).toBe(1700000001000);
    expect(files[1].timestamp).toBe(1700000002000);
    expect(files[0].instanceId).toBe('instanceidlong');
  });
});
