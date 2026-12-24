import { NodeCryptoProvider } from '../node-crypto-provider';
import { SdKeyRegistry, SdLockedError, PlaintextInEncryptedSdError } from '../sd-key-registry';
import { EncryptingFileSystemAdapter } from '../encrypting-fs-adapter';
import { HEADER_BYTES, FRAME_OVERHEAD_BYTES, Nce1AuthError, scanFrames } from '../nce1';
import { MemoryFs } from './helpers/memory-fs';

const crypto = new NodeCryptoProvider();
const SD = '/sd';
const OTHER = '/plain';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const dec = (b: Uint8Array): string => new TextDecoder().decode(b);

function setup(): {
  raw: MemoryFs;
  registry: SdKeyRegistry;
  fs: EncryptingFileSystemAdapter;
  keyId: Uint8Array;
  contentKey: Uint8Array;
} {
  const raw = new MemoryFs();
  const registry = new SdKeyRegistry();
  const keyId = crypto.randomBytes(16);
  const contentKey = crypto.randomBytes(32);
  registry.registerUnlocked(SD, keyId, contentKey);
  const fs = new EncryptingFileSystemAdapter(raw, registry, crypto);
  return { raw, registry, fs, keyId, contentKey };
}

describe('SdKeyRegistry', () => {
  it('resolves paths under a registered root, respecting path boundaries', () => {
    const r = new SdKeyRegistry();
    r.registerLocked('/a/sd');
    expect(r.resolve('/a/sd/notes/x')?.relative).toBe('notes/x');
    expect(r.resolve('/a/sd')?.relative).toBe('');
    expect(r.resolve('/a/sdx/notes')).toBeNull();
    expect(r.resolve('/other')).toBeNull();
  });

  it('prefers the longest matching root', () => {
    const r = new SdKeyRegistry();
    r.registerLocked('/a');
    r.registerUnlocked('/a/b', new Uint8Array(16), new Uint8Array(32));
    expect(r.resolve('/a/b/c')?.root).toBe('/a/b');
  });

  it('lock() zeroes the held key, flips state and notifies listeners', () => {
    const r = new SdKeyRegistry();
    const key = new Uint8Array(32).fill(7);
    r.registerUnlocked('/sd', new Uint8Array(16), key);
    const seen: string[] = [];
    r.subscribe((root) => seen.push(root));
    const held = r.resolve('/sd/x')?.state;
    r.lock('/sd');
    expect(r.resolve('/sd/x')?.state.kind).toBe('locked');
    expect(seen).toEqual(['/sd']);
    if (held?.kind === 'unlocked') expect([...held.contentKey].every((b) => b === 0)).toBe(true);
    // the caller's own array is not zeroed out from under them
    expect(key[0]).toBe(7);
  });

  it('unregister() makes the root unencrypted again', () => {
    const r = new SdKeyRegistry();
    r.registerLocked('/sd');
    r.unregister('/sd');
    expect(r.resolve('/sd/x')).toBeNull();
  });
});

describe('EncryptingFileSystemAdapter: basic file operations', () => {
  it('round-trips writeFile/readFile and stores only ciphertext', async () => {
    const { raw, fs } = setup();
    await fs.writeFile(`${SD}/notes/n1/info.bin`, enc('top secret text'));
    expect(dec(await fs.readFile(`${SD}/notes/n1/info.bin`))).toBe('top secret text');

    const stored = raw.files.get(`${SD}/notes/n1/info.bin`);
    expect(stored).toBeDefined();
    expect(Buffer.from(stored ?? []).includes(Buffer.from('top secret'))).toBe(false);
  });

  it('passes unencrypted roots straight through', async () => {
    const { raw, fs } = setup();
    await fs.writeFile(`${OTHER}/a.txt`, enc('plain'));
    expect(dec(raw.files.get(`${OTHER}/a.txt`) ?? new Uint8Array())).toBe('plain');
    expect(dec(await fs.readFile(`${OTHER}/a.txt`))).toBe('plain');
  });

  it('writes an empty file as header only and reads it back empty', async () => {
    const { raw, fs } = setup();
    await fs.writeFile(`${SD}/e`, new Uint8Array(0));
    expect(raw.files.get(`${SD}/e`)).toHaveLength(HEADER_BYTES);
    expect((await fs.readFile(`${SD}/e`)).length).toBe(0);
    expect((await fs.stat(`${SD}/e`)).size).toBe(0);
  });

  it('treats a zero-byte physical file as empty', async () => {
    const { raw, fs } = setup();
    await raw.writeFile(`${SD}/z`, new Uint8Array(0));
    expect((await fs.readFile(`${SD}/z`)).length).toBe(0);
    await fs.appendFile(`${SD}/z`, enc('hi'));
    expect(dec(await fs.readFile(`${SD}/z`))).toBe('hi');
  });

  it('appendFile builds a log of frames and readFile concatenates them', async () => {
    const { raw, fs } = setup();
    await fs.appendFile(`${SD}/l.crdtlog`, enc('aaa'));
    await fs.appendFile(`${SD}/l.crdtlog`, enc('bb'));
    await fs.appendFile(`${SD}/l.crdtlog`, enc('c'));
    expect(dec(await fs.readFile(`${SD}/l.crdtlog`))).toBe('aaabbc');
    const physical = raw.files.get(`${SD}/l.crdtlog`) ?? new Uint8Array();
    expect(physical.length).toBe(HEADER_BYTES + 6 + 3 * FRAME_OVERHEAD_BYTES);
    expect(scanFrames(physical).frames).toHaveLength(3);
  });

  it('stat reports the logical (plaintext) size', async () => {
    const { fs } = setup();
    await fs.appendFile(`${SD}/l`, enc('12345'));
    await fs.appendFile(`${SD}/l`, enc('678'));
    expect((await fs.stat(`${SD}/l`)).size).toBe(8);
  });

  it('exists/listFiles/mkdir/deleteFile work on names unchanged', async () => {
    const { fs } = setup();
    await fs.mkdir(`${SD}/notes`);
    await fs.writeFile(`${SD}/notes/a`, enc('x'));
    await fs.writeFile(`${SD}/notes/b`, enc('y'));
    expect((await fs.listFiles(`${SD}/notes`)).sort()).toEqual(['a', 'b']);
    expect(await fs.exists(`${SD}/notes/a`)).toBe(true);
    await fs.deleteFile(`${SD}/notes/a`);
    expect(await fs.exists(`${SD}/notes/a`)).toBe(false);
    await expect(fs.readFile(`${SD}/notes/a`)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('does not expose seekWrite so callers fall back to rewriting', () => {
    const { fs } = setup();
    expect(fs.seekWrite).toBeUndefined();
  });

  it('each write uses a fresh salt, so identical content gives different ciphertext', async () => {
    const { raw, fs } = setup();
    await fs.writeFile(`${SD}/a`, enc('same'));
    await fs.writeFile(`${SD}/b`, enc('same'));
    expect(raw.files.get(`${SD}/a`)).not.toEqual(raw.files.get(`${SD}/b`));
  });

  it('refuses legacy .yjson paths inside an encrypted SD', async () => {
    const { fs } = setup();
    await expect(fs.writeFile(`${SD}/notes/n/updates/x.yjson`, enc('x'))).rejects.toThrow(/yjson/);
  });
});

describe('EncryptingFileSystemAdapter: plaintext allowlist', () => {
  it.each(['SD_ID', 'SD_VERSION', 'MIGRATED_TO', 'keys/KEYINFO', 'keys/abc.slot'])(
    'leaves %s as plaintext',
    async (rel) => {
      const { raw, fs } = setup();
      await fs.writeFile(`${SD}/${rel}`, enc('visible'));
      expect(dec(raw.files.get(`${SD}/${rel}`) ?? new Uint8Array())).toBe('visible');
      expect(dec(await fs.readFile(`${SD}/${rel}`))).toBe('visible');
    }
  );

  it('does not treat nested or look-alike names as allowlisted', async () => {
    const { raw, fs } = setup();
    for (const rel of ['notes/SD_ID', 'keys/sub/x.slot', 'keys/other', 'SD_VERSION.bak']) {
      await fs.writeFile(`${SD}/${rel}`, enc('hidden'));
      const stored = raw.files.get(`${SD}/${rel}`) ?? new Uint8Array();
      expect(Buffer.from(stored).includes(Buffer.from('hidden'))).toBe(false);
    }
  });

  it('works while the SD is locked', async () => {
    const { registry, fs } = setup();
    registry.lock(SD);
    await fs.writeFile(`${SD}/SD_ID`, enc('id'));
    expect(dec(await fs.readFile(`${SD}/SD_ID`))).toBe('id');
  });
});

describe('EncryptingFileSystemAdapter: locked SD', () => {
  it('content operations throw SdLockedError', async () => {
    const { registry, fs } = setup();
    await fs.writeFile(`${SD}/a`, enc('x'));
    registry.lock(SD);
    await expect(fs.readFile(`${SD}/a`)).rejects.toBeInstanceOf(SdLockedError);
    await expect(fs.writeFile(`${SD}/a`, enc('y'))).rejects.toBeInstanceOf(SdLockedError);
    await expect(fs.appendFile(`${SD}/a`, enc('y'))).rejects.toBeInstanceOf(SdLockedError);
    await expect(fs.stat(`${SD}/a`)).rejects.toBeInstanceOf(SdLockedError);
  });

  it('structural operations still work', async () => {
    const { registry, fs } = setup();
    await fs.writeFile(`${SD}/a`, enc('x'));
    registry.lock(SD);
    expect(await fs.exists(`${SD}/a`)).toBe(true);
    expect(await fs.listFiles(SD)).toContain('a');
    await fs.deleteFile(`${SD}/a`);
    expect(await fs.exists(`${SD}/a`)).toBe(false);
  });

  it('lock drops decrypted data; re-unlock reads again', async () => {
    const { registry, fs, keyId, contentKey } = setup();
    await fs.writeFile(`${SD}/a`, enc('x'));
    await fs.readFile(`${SD}/a`);
    registry.lock(SD);
    registry.registerUnlocked(SD, keyId, contentKey);
    expect(dec(await fs.readFile(`${SD}/a`))).toBe('x');
  });
});

describe('EncryptingFileSystemAdapter: wrong data', () => {
  it('rejects a plaintext file inside an encrypted SD and never mixes it', async () => {
    const { raw, fs } = setup();
    await raw.writeFile(`${SD}/notes/leak`, enc('legacy plaintext content that is long enough'));
    await expect(fs.readFile(`${SD}/notes/leak`)).rejects.toBeInstanceOf(
      PlaintextInEncryptedSdError
    );
    await expect(fs.appendFile(`${SD}/notes/leak`, enc('more'))).rejects.toBeInstanceOf(
      PlaintextInEncryptedSdError
    );
    await expect(fs.stat(`${SD}/notes/leak`)).rejects.toBeInstanceOf(PlaintextInEncryptedSdError);
    // untouched
    expect(dec(raw.files.get(`${SD}/notes/leak`) ?? new Uint8Array())).toContain('legacy');
  });

  it('rejects a file encrypted under a different key id', async () => {
    const { raw, fs } = setup();
    const other = new EncryptingFileSystemAdapter(
      raw,
      (() => {
        const r = new SdKeyRegistry();
        r.registerUnlocked(SD, crypto.randomBytes(16), crypto.randomBytes(32));
        return r;
      })(),
      crypto
    );
    await other.writeFile(`${SD}/a`, enc('x'));
    await expect(fs.readFile(`${SD}/a`)).rejects.toThrow(/key/i);
  });

  it('rejects the right key id with the wrong key material (non-final frame)', async () => {
    const { raw, fs, keyId } = setup();
    await fs.appendFile(`${SD}/a`, enc('one'));
    await fs.appendFile(`${SD}/a`, enc('two'));
    const bad = new SdKeyRegistry();
    bad.registerUnlocked(SD, keyId, crypto.randomBytes(32));
    const wrong = new EncryptingFileSystemAdapter(raw, bad, crypto);
    await expect(wrong.readFile(`${SD}/a`)).rejects.toBeInstanceOf(Nce1AuthError);
  });

  it('detects a flipped bit in a middle frame', async () => {
    const { raw, fs } = setup();
    await fs.appendFile(`${SD}/a`, enc('one'));
    await fs.appendFile(`${SD}/a`, enc('two'));
    await fs.appendFile(`${SD}/a`, enc('three'));
    const physical = (raw.files.get(`${SD}/a`) ?? new Uint8Array()).slice();
    physical[HEADER_BYTES + 4 + 12 + 1] ^= 0x01;
    await raw.writeFile(`${SD}/a`, physical);
    await expect(fs.readFile(`${SD}/a`)).rejects.toBeInstanceOf(Nce1AuthError);
  });
});

describe('EncryptingFileSystemAdapter: torn tails', () => {
  it('reads ignore an incomplete final frame', async () => {
    const { raw, fs } = setup();
    await fs.appendFile(`${SD}/a`, enc('good'));
    await fs.appendFile(`${SD}/a`, enc('lost'));
    const physical = raw.files.get(`${SD}/a`) ?? new Uint8Array();
    await raw.writeFile(`${SD}/a`, physical.slice(0, physical.length - 5));
    expect(dec(await fs.readFile(`${SD}/a`))).toBe('good');
    expect((await fs.stat(`${SD}/a`)).size).toBe(4);
  });

  it('appendFile cuts back an incomplete tail before appending', async () => {
    const { raw, fs } = setup();
    await fs.appendFile(`${SD}/a`, enc('good'));
    await fs.appendFile(`${SD}/a`, enc('lost'));
    const physical = raw.files.get(`${SD}/a`) ?? new Uint8Array();
    await raw.writeFile(`${SD}/a`, physical.slice(0, physical.length - 5));

    await fs.appendFile(`${SD}/a`, enc('next'));
    expect(dec(await fs.readFile(`${SD}/a`))).toBe('goodnext');
    const after = scanFrames(raw.files.get(`${SD}/a`) ?? new Uint8Array());
    expect(after.torn).toBe(false);
    expect(after.frames).toHaveLength(2);
  });

  it('appendFile cuts back a complete final frame that fails authentication', async () => {
    const { raw, fs } = setup();
    await fs.appendFile(`${SD}/a`, enc('good'));
    await fs.appendFile(`${SD}/a`, enc('torn'));
    const physical = (raw.files.get(`${SD}/a`) ?? new Uint8Array()).slice();
    physical[physical.length - 1] ^= 0xff; // damage tag of last frame
    await raw.writeFile(`${SD}/a`, physical);

    expect(dec(await fs.readFile(`${SD}/a`))).toBe('good');
    await fs.appendFile(`${SD}/a`, enc('ok'));
    expect(dec(await fs.readFile(`${SD}/a`))).toBe('goodok');
  });

  it('a lone header with trailing garbage shorter than a frame is cut back on append', async () => {
    const { raw, fs } = setup();
    await fs.writeFile(`${SD}/a`, new Uint8Array(0));
    const h = raw.files.get(`${SD}/a`) ?? new Uint8Array();
    const withJunk = new Uint8Array(h.length + 3);
    withJunk.set(h);
    await raw.writeFile(`${SD}/a`, withJunk);
    await fs.appendFile(`${SD}/a`, enc('x'));
    expect(dec(await fs.readFile(`${SD}/a`))).toBe('x');
  });
});

describe('EncryptingFileSystemAdapter: rename', () => {
  it('preserves decryptability across rename (snapshot .tmp -> final)', async () => {
    const { raw, fs } = setup();
    await fs.writeFile(`${SD}/snap.tmp`, enc('snapshot body'));
    await fs.rename(`${SD}/snap.tmp`, `${SD}/snap.crdtsnap`);
    expect(await raw.exists(`${SD}/snap.tmp`)).toBe(false);
    expect(dec(await fs.readFile(`${SD}/snap.crdtsnap`))).toBe('snapshot body');
  });

  it('rename over an existing file replaces its cached content', async () => {
    const { fs } = setup();
    await fs.writeFile(`${SD}/final`, enc('old'));
    await fs.readFile(`${SD}/final`);
    await fs.writeFile(`${SD}/final.tmp`, enc('newer'));
    await fs.rename(`${SD}/final.tmp`, `${SD}/final`);
    expect(dec(await fs.readFile(`${SD}/final`))).toBe('newer');
  });

  it('refuses to rename between an encrypted SD and another root', async () => {
    const { fs } = setup();
    await fs.writeFile(`${SD}/a`, enc('x'));
    await expect(fs.rename(`${SD}/a`, `${OTHER}/a`)).rejects.toThrow(/across/i);
  });
});

describe('EncryptingFileSystemAdapter: log rotation shape', () => {
  it('a compressed (.zst) log written via writeFile is wrapped and round-trips bytes exactly', async () => {
    const { raw, fs } = setup();
    // stand-in for compressed bytes: arbitrary binary
    const compressed = crypto.randomBytes(200_000);
    await fs.writeFile(`${SD}/notes/n/logs/a.crdtlog.zst`, compressed);
    const stored = raw.files.get(`${SD}/notes/n/logs/a.crdtlog.zst`) ?? new Uint8Array();
    expect(stored.subarray(0, 4)).toEqual(new Uint8Array([0x4e, 0x43, 0x45, 0x31]));
    expect(Buffer.from(await fs.readFile(`${SD}/notes/n/logs/a.crdtlog.zst`))).toEqual(
      Buffer.from(compressed)
    );
    // blob frames: 200000 / 65536 -> 4 frames
    expect(scanFrames(stored).frames).toHaveLength(4);
  });

  it('write new, then delete original, leaves only the encrypted copy', async () => {
    const { raw, fs } = setup();
    await fs.appendFile(`${SD}/l.crdtlog`, enc('entries'));
    await fs.writeFile(`${SD}/l.crdtlog.zst`, enc('compressed'));
    await fs.deleteFile(`${SD}/l.crdtlog`);
    expect([...raw.files.keys()].filter((k) => k.startsWith(`${SD}/l`))).toEqual([
      `${SD}/l.crdtlog.zst`,
    ]);
  });
});

describe('EncryptingFileSystemAdapter: decrypt cache', () => {
  /** Counts decrypts by wrapping the provider */
  function counting(): { provider: NodeCryptoProvider; opens: () => number } {
    const provider = new NodeCryptoProvider();
    let n = 0;
    const open = provider.aesGcmOpen.bind(provider);
    provider.aesGcmOpen = (...args: Parameters<typeof open>) => {
      n++;
      return open(...args);
    };
    return { provider, opens: () => n };
  }

  function build(): {
    raw: MemoryFs;
    fs: EncryptingFileSystemAdapter;
    opens: () => number;
  } {
    const { provider, opens } = counting();
    const raw = new MemoryFs();
    const registry = new SdKeyRegistry();
    registry.registerUnlocked(SD, crypto.randomBytes(16), crypto.randomBytes(32));
    return { raw, fs: new EncryptingFileSystemAdapter(raw, registry, provider), opens };
  }

  it('does not decrypt again when the file is unchanged', async () => {
    const { fs, opens } = build();
    await fs.appendFile(`${SD}/l`, enc('a'));
    await fs.appendFile(`${SD}/l`, enc('b'));
    await fs.readFile(`${SD}/l`);
    const before = opens();
    await fs.readFile(`${SD}/l`);
    await fs.readFile(`${SD}/l`);
    expect(opens()).toBe(before);
  });

  it('decrypts only the new frames after the file grows', async () => {
    const { fs, opens } = build();
    for (let i = 0; i < 20; i++) await fs.appendFile(`${SD}/l`, enc(`entry-${i}`));
    await fs.readFile(`${SD}/l`);
    const before = opens();
    await fs.appendFile(`${SD}/l`, enc('x'));
    await fs.appendFile(`${SD}/l`, enc('y'));
    const out = dec(await fs.readFile(`${SD}/l`));
    expect(out.endsWith('xy')).toBe(true);
    expect(opens() - before).toBeLessThanOrEqual(2);
  });

  it('append followed by stat does not rescan or decrypt the whole file', async () => {
    const { fs, opens } = build();
    for (let i = 0; i < 50; i++) await fs.appendFile(`${SD}/l`, enc(`e${i}`));
    await fs.stat(`${SD}/l`);
    const before = opens();
    await fs.appendFile(`${SD}/l`, enc('more'));
    await fs.stat(`${SD}/l`);
    expect(opens()).toBe(before);
  });

  it('invalidates when the file shrinks', async () => {
    const { raw, fs } = build();
    await fs.appendFile(`${SD}/l`, enc('aaa'));
    await fs.appendFile(`${SD}/l`, enc('bbb'));
    await fs.readFile(`${SD}/l`);
    const physical = raw.files.get(`${SD}/l`) ?? new Uint8Array();
    await raw.writeFile(`${SD}/l`, physical.slice(0, HEADER_BYTES + 3 + FRAME_OVERHEAD_BYTES));
    expect(dec(await fs.readFile(`${SD}/l`))).toBe('aaa');
  });

  it('invalidates when the file is rewritten at the same path (different salt, larger size)', async () => {
    const { fs } = build();
    await fs.writeFile(`${SD}/l`, enc('first'));
    await fs.readFile(`${SD}/l`);
    await fs.writeFile(`${SD}/l`, enc('a much longer second version'));
    expect(dec(await fs.readFile(`${SD}/l`))).toBe('a much longer second version');
  });

  it('invalidates when a different file with a different salt appears (e.g. sync replaced it)', async () => {
    const { raw, fs } = build();
    await fs.appendFile(`${SD}/l`, enc('one'));
    await fs.readFile(`${SD}/l`);
    // Another file encrypted under the same key but different salt, same size
    await fs.appendFile(`${SD}/other`, enc('two'));
    await raw.writeFile(`${SD}/l`, (raw.files.get(`${SD}/other`) ?? new Uint8Array()).slice());
    expect(dec(await fs.readFile(`${SD}/l`))).toBe('two');
  });

  it('bounds memory with an LRU', async () => {
    const { provider } = counting();
    const raw = new MemoryFs();
    const registry = new SdKeyRegistry();
    registry.registerUnlocked(SD, crypto.randomBytes(16), crypto.randomBytes(32));
    const fs = new EncryptingFileSystemAdapter(raw, registry, provider, { maxCachedBytes: 1000 });
    for (let i = 0; i < 10; i++) {
      await fs.writeFile(`${SD}/f${i}`, new Uint8Array(400).fill(i));
      await fs.readFile(`${SD}/f${i}`);
    }
    expect(fs.cachedBytes()).toBeLessThanOrEqual(1000);
    // evicted entries still read correctly
    expect((await fs.readFile(`${SD}/f0`))[0]).toBe(0);
  });
});

describe('EncryptingFileSystemAdapter: file larger than the cache budget', () => {
  it('stays appendable and readable when a single file exceeds maxCachedBytes', async () => {
    const raw = new MemoryFs();
    const registry = new SdKeyRegistry();
    registry.registerUnlocked(SD, crypto.randomBytes(16), crypto.randomBytes(32));
    const fs = new EncryptingFileSystemAdapter(raw, registry, crypto, { maxCachedBytes: 10 });
    await fs.appendFile(`${SD}/log`, enc('0123456789abcdef'));
    await fs.appendFile(`${SD}/log`, enc('second-'));
    await fs.appendFile(`${SD}/log`, enc('third'));
    expect(dec(await fs.readFile(`${SD}/log`))).toBe('0123456789abcdefsecond-third');
    expect(fs.cachedBytes()).toBeGreaterThanOrEqual(0);
  });
});

describe('EncryptingFileSystemAdapter: concurrent operations on one path', () => {
  it('serialises concurrent appends to a warm file', async () => {
    const { fs } = setup();
    await fs.appendFile(`${SD}/log`, enc('start;'));
    await Promise.all([
      fs.appendFile(`${SD}/log`, enc('A;')),
      fs.appendFile(`${SD}/log`, enc('B;')),
      fs.appendFile(`${SD}/log`, enc('C;')),
    ]);
    const text = dec(await fs.readFile(`${SD}/log`));
    expect(text.length).toBe('start;A;B;C;'.length);
    expect([...text.matchAll(/[ABC];/g)].map((m) => m[0]).sort()).toEqual(['A;', 'B;', 'C;']);
    expect(fs.cachedBytes()).toBe(text.length);
  });

  it('writes a single header when two first-appends race on a new file', async () => {
    const { raw, fs } = setup();
    await Promise.all([
      fs.appendFile(`${SD}/new`, enc('A;')),
      fs.appendFile(`${SD}/new`, enc('B;')),
    ]);
    expect(dec(await fs.readFile(`${SD}/new`)).length).toBe(4);
    expect(scanFrames(raw.files.get(`${SD}/new`) ?? new Uint8Array()).frames).toHaveLength(2);
  });

  it('keeps cache accounting consistent across interleaved reads and appends', async () => {
    const { fs } = setup();
    await fs.appendFile(`${SD}/log`, enc('start;'));
    await Promise.all([
      fs.readFile(`${SD}/log`),
      fs.appendFile(`${SD}/log`, enc('A;')),
      fs.stat(`${SD}/log`),
      fs.appendFile(`${SD}/log`, enc('B;')),
      fs.readFile(`${SD}/log`),
    ]);
    const text = dec(await fs.readFile(`${SD}/log`));
    expect(fs.cachedBytes()).toBe(text.length);
  });
});

describe('EncryptingFileSystemAdapter: lock during an in-flight operation', () => {
  class GatedFs extends MemoryFs {
    gate: Promise<void> | null = null;
    async stat(path: string): ReturnType<MemoryFs['stat']> {
      if (this.gate) await this.gate;
      return super.stat(path);
    }
    async readFile(path: string): Promise<Uint8Array> {
      if (this.gate) await this.gate;
      return super.readFile(path);
    }
  }

  function gated(): {
    raw: GatedFs;
    registry: SdKeyRegistry;
    fs: EncryptingFileSystemAdapter;
    open: () => void;
    keyId: Uint8Array;
    contentKey: Uint8Array;
  } {
    const raw = new GatedFs();
    const registry = new SdKeyRegistry();
    const keyId = crypto.randomBytes(16);
    const contentKey = crypto.randomBytes(32);
    registry.registerUnlocked(SD, keyId, contentKey);
    const fs = new EncryptingFileSystemAdapter(raw, registry, crypto);
    let open = (): void => undefined;
    raw.gate = new Promise<void>((r) => {
      open = r;
    });
    return { raw, registry, fs, open, keyId, contentKey };
  }

  it('does not write a frame when the SD is locked while appending to a new file', async () => {
    const { raw, registry, fs, open } = gated();
    const pending = fs.appendFile(`${SD}/new`, enc('secret'));
    registry.lock(SD);
    open();
    await expect(pending).rejects.toBeInstanceOf(SdLockedError);
    expect(raw.files.has(`${SD}/new`)).toBe(false);
  });

  it('does not cache plaintext or misread when locked mid-read', async () => {
    const { raw, registry, fs, open, keyId, contentKey } = gated();
    const gate = raw.gate;
    raw.gate = null;
    await fs.writeFile(`${SD}/f`, enc('payload'));
    raw.gate = gate;
    const pending = fs.readFile(`${SD}/f`);
    registry.lock(SD);
    open();
    await expect(pending).rejects.toBeInstanceOf(SdLockedError);
    expect(fs.cachedBytes()).toBe(0);
    // unlocking again with the real key reads the intact file
    registry.registerUnlocked(SD, keyId, contentKey);
    expect(dec(await fs.readFile(`${SD}/f`))).toBe('payload');
  });
});

describe('EncryptingFileSystemAdapter: readFileRange', () => {
  const BIG = 64 * 1024 * 10 + 1234; // 10 full blob frames + a partial one
  const bigData = (): Uint8Array => {
    const d = new Uint8Array(BIG);
    for (let i = 0; i < d.length; i++) d[i] = (i * 31 + 7) & 0xff;
    return d;
  };

  it('returns the requested plaintext range and the logical total size', async () => {
    const { fs } = setup();
    const data = bigData();
    await fs.writeFile('/sd/media/v.mp4', data);

    const r = await fs.readFileRange!('/sd/media/v.mp4', 100_000, 100_100);

    expect(r.totalSize).toBe(BIG);
    expect(Array.from(r.data)).toEqual(Array.from(data.subarray(100_000, 100_100)));
  });

  it('reads only the physical frames overlapping the range', async () => {
    const { fs, raw } = setup();
    await fs.writeFile('/sd/media/v.mp4', bigData());
    raw.rangeReads.length = 0;

    await fs.readFileRange!('/sd/media/v.mp4', 3 * 65536 + 10, 3 * 65536 + 20);

    const physical = raw.rangeReads.reduce((n, x) => n + (x.end - x.start), 0);
    const frame = 65536 + FRAME_OVERHEAD_BYTES;
    expect(physical).toBeLessThanOrEqual(HEADER_BYTES + 4 + frame);
  });

  it('spans frame boundaries and clamps past the end', async () => {
    const { fs } = setup();
    const data = bigData();
    await fs.writeFile('/sd/media/v.mp4', data);

    const across = await fs.readFileRange!('/sd/media/v.mp4', 65536 - 5, 65536 + 5);
    expect(Array.from(across.data)).toEqual(Array.from(data.subarray(65531, 65541)));

    const tail = await fs.readFileRange!('/sd/media/v.mp4', BIG - 10, BIG + 5000);
    expect(Array.from(tail.data)).toEqual(Array.from(data.subarray(BIG - 10)));

    const past = await fs.readFileRange!('/sd/media/v.mp4', BIG + 10, BIG + 20);
    expect(past.data.length).toBe(0);
    expect(past.totalSize).toBe(BIG);
  });

  it('handles empty and exact-multiple files', async () => {
    const { fs } = setup();
    await fs.writeFile('/sd/media/e.bin', new Uint8Array(0));
    expect((await fs.readFileRange!('/sd/media/e.bin', 0, 10)).totalSize).toBe(0);
    const exact = new Uint8Array(65536 * 2).fill(9);
    await fs.writeFile('/sd/media/x.bin', exact);
    const r = await fs.readFileRange!('/sd/media/x.bin', 65530, 65540);
    expect(r.totalSize).toBe(65536 * 2);
    expect(Array.from(r.data)).toEqual(new Array(10).fill(9));
  });

  it('falls back to a full decrypt for files that are not uniform blob frames', async () => {
    const { fs } = setup();
    await fs.appendFile('/sd/activity/a.log', enc('line one\n'));
    await fs.appendFile('/sd/activity/a.log', enc('line two\n'));

    const r = await fs.readFileRange!('/sd/activity/a.log', 5, 13);

    expect(dec(r.data)).toBe('one\nline');
    expect(r.totalSize).toBe(18);
  });

  it('detects tampering in the frames it reads', async () => {
    const { fs, raw } = setup();
    await fs.writeFile('/sd/media/v.mp4', bigData());
    const stored = raw.files.get('/sd/media/v.mp4')!;
    stored[HEADER_BYTES + 4 + 12 + 5] ^= 0xff; // flip a ciphertext byte in frame 0

    await expect(fs.readFileRange!('/sd/media/v.mp4', 0, 10)).rejects.toThrow();
  });

  it('throws SdLockedError when the SD is locked', async () => {
    const { fs, registry } = setup();
    await fs.writeFile('/sd/media/v.mp4', bigData());
    registry.lock(SD);
    await expect(fs.readFileRange!('/sd/media/v.mp4', 0, 10)).rejects.toThrow(SdLockedError);
  });

  it('passes through for plaintext paths', async () => {
    const { fs, raw } = setup();
    await raw.writeFile('/plain/a.bin', new Uint8Array([1, 2, 3, 4, 5]));
    const r = await fs.readFileRange!(`${OTHER}/a.bin`, 1, 3);
    expect(Array.from(r.data)).toEqual([2, 3]);
    expect(r.totalSize).toBe(5);
  });
});
