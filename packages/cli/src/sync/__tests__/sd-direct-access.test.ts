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
  readActivityLogEntries,
  verifySequenceReached,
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

  describe('NCE1 torn-tail classification', () => {
    function setup(): { raw: MemoryFs; registry: SdKeyRegistry; fs: EncryptingFileSystemAdapter } {
      const raw = new MemoryFs();
      const crypto = new NodeCryptoProvider();
      const registry = new SdKeyRegistry();
      registry.registerUnlocked('/sd', crypto.randomBytes(16), crypto.randomBytes(32));
      const fs = new EncryptingFileSystemAdapter(raw, registry, crypto);
      return { raw, registry, fs };
    }

    it('tolerates an incomplete final frame, returning only the earlier-verified content', async () => {
      const { raw, fs } = setup();
      await fs.appendFile('/sd/a', new TextEncoder().encode('good'));
      await fs.appendFile('/sd/a', new TextEncoder().encode('lost'));
      const physical = raw.files.get('/sd/a') ?? new Uint8Array();
      await raw.writeFile('/sd/a', physical.slice(0, physical.length - 5));

      const logical = await readLogicalFile(fs, '/sd/a');
      expect(new TextDecoder().decode(logical)).toBe('good');
    });

    it('tolerates a complete-but-auth-failed final frame once an earlier frame has verified the key', async () => {
      const { raw, fs } = setup();
      await fs.appendFile('/sd/a', new TextEncoder().encode('good'));
      await fs.appendFile('/sd/a', new TextEncoder().encode('torn'));
      const physical = (raw.files.get('/sd/a') ?? new Uint8Array()).slice();
      physical[physical.length - 1] ^= 0xff; // damage the tag of the last frame only
      await raw.writeFile('/sd/a', physical);

      const logical = await readLogicalFile(fs, '/sd/a');
      expect(new TextDecoder().decode(logical)).toBe('good');
    });

    it('tolerates a damaged lone (also final) frame as an empty/torn file rather than erroring', async () => {
      // Classification is purely positional: a failure in a non-final frame always
      // throws (see shared's own "wrong key material (non-final frame)" test); a
      // failure in the final frame is always tolerated as a torn tail, even when it's
      // also the first/only frame and so no earlier frame verified the key.
      const { raw, fs } = setup();
      await fs.appendFile('/sd/a', new TextEncoder().encode('only'));
      const physical = (raw.files.get('/sd/a') ?? new Uint8Array()).slice();
      physical[physical.length - 1] ^= 0xff; // damage the tag of the only frame
      await raw.writeFile('/sd/a', physical);

      const logical = await readLogicalFile(fs, '/sd/a');
      expect(logical).toHaveLength(0);
    });

    it('still throws for a damaged middle frame, even with a verified frame before it', async () => {
      const { raw, fs } = setup();
      await fs.appendFile('/sd/a', new TextEncoder().encode('one'));
      await fs.appendFile('/sd/a', new TextEncoder().encode('two'));
      await fs.appendFile('/sd/a', new TextEncoder().encode('three'));
      const physical = (raw.files.get('/sd/a') ?? new Uint8Array()).slice();
      // Damage a byte inside the middle (non-final) frame's ciphertext, not the last one.
      physical[20] ^= 0x01;
      await raw.writeFile('/sd/a', physical);

      await expect(readLogicalFile(fs, '/sd/a')).rejects.toThrow();
    });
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

describe('readActivityLogEntries', () => {
  it('decrypts and parses entries from an encrypted activity log', async () => {
    const raw = new MemoryFs();
    const crypto = new NodeCryptoProvider();
    const registry = new SdKeyRegistry();
    registry.registerUnlocked('/sd', crypto.randomBytes(16), crypto.randomBytes(32));
    const fs = new EncryptingFileSystemAdapter(raw, registry, crypto);

    const content = 'note|note-1|5\ntask|task-1|9\n';
    await fs.writeFile('/sd/activity/a.log', new TextEncoder().encode(content));

    // The physical bytes are not the plaintext.
    const physical = raw.files.get('/sd/activity/a.log') ?? new Uint8Array();
    expect(Buffer.from(physical).includes(Buffer.from('note-1'))).toBe(false);

    const entries = await readActivityLogEntries(fs, '/sd/activity/a.log');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ itemType: 'note', itemId: 'note-1', sequence: 5 });
    expect(entries[1]).toMatchObject({ itemType: 'task', itemId: 'task-1', sequence: 9 });
  });

  it('parses entries straight from an unencrypted activity log', async () => {
    const fs = new MemoryFs();
    await fs.writeFile('/sd/activity/a.log', new TextEncoder().encode('note|note-1|5\n'));
    const entries = await readActivityLogEntries(fs, '/sd/activity/a.log');
    expect(entries).toEqual([
      expect.objectContaining({ itemType: 'note', itemId: 'note-1', sequence: 5 }),
    ]);
  });

  it('drops a malformed/partial trailing line without throwing', async () => {
    const fs = new MemoryFs();
    // Second line is a torn write: cut off mid-field, no sequence at all.
    await fs.writeFile('/sd/activity/a.log', new TextEncoder().encode('note|note-1|5\ntask|ta'));
    const entries = await readActivityLogEntries(fs, '/sd/activity/a.log');
    expect(entries).toEqual([
      expect.objectContaining({ itemType: 'note', itemId: 'note-1', sequence: 5 }),
    ]);
  });
});

describe('verifySequenceReached', () => {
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

  it('reports reached=true once a record carries the expected sequence', async () => {
    const fs = new MemoryFs();
    await fs.writeFile(
      '/sd/notes/n1/logs/a.crdtlog',
      buildLogFile([
        { timestamp: 1000, sequence: 1, data: new Uint8Array() },
        { timestamp: 2000, sequence: 5, data: new Uint8Array() },
      ])
    );

    const result = await verifySequenceReached(fs, '/sd/notes/n1/logs/a.crdtlog', 5);
    expect(result).toEqual({ reached: true, highestSequence: 5, torn: false });
  });

  it('reports reached=false when the file exists but has not caught up to the expected sequence', async () => {
    const fs = new MemoryFs();
    await fs.writeFile(
      '/sd/notes/n1/logs/a.crdtlog',
      buildLogFile([{ timestamp: 1000, sequence: 1, data: new Uint8Array() }])
    );

    const result = await verifySequenceReached(fs, '/sd/notes/n1/logs/a.crdtlog', 5);
    expect(result).toEqual({ reached: false, highestSequence: 1, torn: false });
  });

  it('reports reached=false and torn=true when the expected record was cut off mid-write', async () => {
    const fs = new MemoryFs();
    const full = buildLogFile([
      { timestamp: 1000, sequence: 1, data: new Uint8Array() },
      { timestamp: 2000, sequence: 5, data: new TextEncoder().encode('longer-payload') },
    ]);
    await fs.writeFile('/sd/notes/n1/logs/a.crdtlog', full.slice(0, full.length - 5));

    const result = await verifySequenceReached(fs, '/sd/notes/n1/logs/a.crdtlog', 5);
    expect(result).toEqual({ reached: false, highestSequence: 1, torn: true });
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
