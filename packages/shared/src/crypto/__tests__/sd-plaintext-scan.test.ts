/**
 * scanSdForPlaintext: the core scan over an injected read-only disk.
 * Files are hand-built NCE1 shapes (header + frames); the scan never decrypts, so the sealed
 * bytes are filler. Real adapter output is covered by the desktop e2e helper tests.
 */

import {
  assertNoPlaintext,
  scanSdForPlaintext,
  type SdScanDisk,
  type SdScanEntryKind,
} from '../sd-plaintext-scan';
import { HEADER_BYTES, NCE1_MAGIC, NCE1_VERSION } from '../nce1';

const SECRET = 'my very secret note body';
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function header(version = NCE1_VERSION): Uint8Array {
  const h = new Uint8Array(HEADER_BYTES);
  h.set(NCE1_MAGIC, 0);
  h[4] = version;
  return h;
}

/** header + one frame per given plaintext length (4 length + 12 nonce + len + 16 tag) */
function nce1(frameLengths: number[], tail: Uint8Array = new Uint8Array(0)): Uint8Array {
  const parts: Uint8Array[] = [header()];
  for (const len of frameLengths) {
    const frame = new Uint8Array(4 + 12 + len + 16);
    new DataView(frame.buffer).setUint32(0, len, true);
    parts.push(frame);
  }
  parts.push(tail);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

class MapDisk implements SdScanDisk {
  readonly files = new Map<string, Uint8Array>();
  readonly dirs = new Set<string>(['']);
  readonly others = new Set<string>();
  readonly reads: { path: string; length: number }[] = [];

  put(path: string, data: Uint8Array | string): void {
    this.files.set(path, typeof data === 'string' ? enc(data) : data);
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) this.dirs.add(parts.slice(0, i).join('/'));
  }

  list(dir: string): Promise<{ name: string; kind: SdScanEntryKind }[]> {
    const prefix = dir === '' ? '' : dir + '/';
    const direct = (p: string): string | null =>
      p.startsWith(prefix) && !p.slice(prefix.length).includes('/') ? p.slice(prefix.length) : null;
    const out: { name: string; kind: SdScanEntryKind }[] = [];
    for (const p of this.files.keys()) {
      const n = direct(p);
      if (n !== null) out.push({ name: n, kind: 'file' });
    }
    for (const p of this.dirs) {
      const n = p === '' ? null : direct(p);
      if (n !== null) out.push({ name: n, kind: 'directory' });
    }
    for (const p of this.others) {
      const n = direct(p);
      if (n !== null) out.push({ name: n, kind: 'other' });
    }
    return Promise.resolve(out);
  }

  size(path: string): Promise<number> {
    return Promise.resolve(this.files.get(path)?.length ?? 0);
  }

  readRange(path: string, offset: number, length: number): Promise<Uint8Array> {
    this.reads.push({ path, length });
    return Promise.resolve(
      (this.files.get(path) ?? new Uint8Array(0)).slice(offset, offset + length)
    );
  }
}

function cleanSd(): MapDisk {
  const d = new MapDisk();
  d.put('SD_ID', 'abc');
  d.put('SD_VERSION', '2\n');
  d.put('keys/KEYINFO', '{}');
  d.put('keys/s1.slot', '{}');
  d.put('notes/n1/logs/i_1.crdtlog', nce1([10, 20]));
  return d;
}

describe('scanSdForPlaintext', () => {
  it('passes a clean encrypted SD and counts files', async () => {
    const r = await scanSdForPlaintext(cleanSd(), { knownPlaintext: [SECRET] });
    expect(r.violations).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.encryptedFiles).toBe(1);
    expect(r.allowlistedFiles).toBe(4);
    expect(r.tornTails).toEqual([]);
  });

  it('flags a non-NCE1 file', async () => {
    const d = cleanSd();
    d.put('notes/n1/logs/leak.crdtlog', SECRET);
    expect((await scanSdForPlaintext(d)).violations).toEqual([
      expect.objectContaining({ path: 'notes/n1/logs/leak.crdtlog', reason: 'not-encrypted' }),
    ]);
  });

  it('flags plaintext appended after a valid header', async () => {
    const d = cleanSd();
    d.put(
      'notes/n1/logs/spliced.crdtlog',
      nce1([], enc('plaintext after a real header, long enough'))
    );
    expect((await scanSdForPlaintext(d)).violations).toEqual([
      expect.objectContaining({ path: 'notes/n1/logs/spliced.crdtlog', reason: 'bad-frames' }),
    ]);
  });

  it('flags plaintext appended after a valid frame', async () => {
    const d = cleanSd();
    d.put('notes/n1/logs/spliced.crdtlog', nce1([5], enc('{"leak": "this is json"}')));
    expect((await scanSdForPlaintext(d)).violations).toEqual([
      expect.objectContaining({ path: 'notes/n1/logs/spliced.crdtlog', reason: 'bad-frames' }),
    ]);
  });

  it('accepts a torn final frame and reports it', async () => {
    const d = cleanSd();
    const whole = nce1([10, 20]);
    d.put('notes/n1/logs/torn.crdtlog', whole.slice(0, whole.length - 3));
    const r = await scanSdForPlaintext(d);
    expect(r.violations).toEqual([]);
    expect(r.tornTails).toEqual(['notes/n1/logs/torn.crdtlog']);
  });

  it('accepts a header-only file and a file ending with a partial length field', async () => {
    const d = cleanSd();
    d.put('notes/n1/logs/h.crdtlog', header());
    d.put('notes/n1/logs/l.crdtlog', nce1([4], new Uint8Array([1, 2])));
    const r = await scanSdForPlaintext(d);
    expect(r.violations).toEqual([]);
    expect(r.encryptedFiles).toBe(3);
  });

  it('tolerates a file that has only received the start of a valid header', async () => {
    const d = cleanSd();
    const full = header();
    d.put('notes/n1/logs/a.crdtlog', full.slice(0, 1));
    d.put('notes/n1/logs/b.crdtlog', full.slice(0, 5));
    d.put('notes/n1/logs/c.crdtlog', full.slice(0, 30));
    d.put('notes/n1/logs/d.crdtlog', full.slice(0, full.length - 1));
    const r = await scanSdForPlaintext(d);
    expect(r.violations).toEqual([]);
    expect(r.tornTails.sort()).toEqual([
      'notes/n1/logs/a.crdtlog',
      'notes/n1/logs/b.crdtlog',
      'notes/n1/logs/c.crdtlog',
      'notes/n1/logs/d.crdtlog',
    ]);
  });

  it('flags a short file that is not the start of a valid header', async () => {
    const d = cleanSd();
    d.put('notes/n1/logs/plain.crdtlog', enc('hi'));
    d.put('notes/n1/logs/wrongver.crdtlog', Uint8Array.from([...NCE1_MAGIC, 9, 1, 2]));
    expect((await scanSdForPlaintext(d)).violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'notes/n1/logs/plain.crdtlog', reason: 'not-encrypted' }),
        expect.objectContaining({ path: 'notes/n1/logs/wrongver.crdtlog', reason: 'bad-header' }),
      ])
    );
  });

  it('flags a complete header with an unsupported version', async () => {
    const d = cleanSd();
    d.put(
      'notes/n1/logs/v9.crdtlog',
      (() => {
        const h = header(9);
        return h;
      })()
    );
    expect((await scanSdForPlaintext(d)).violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'notes/n1/logs/v9.crdtlog', reason: 'bad-header' }),
      ])
    );
  });

  it('flags known plaintext in an allowlisted file and in names', async () => {
    const d = cleanSd();
    d.put('MIGRATED_TO', `{"note":"${SECRET}"}`);
    d.put('notes/title-secret-word/x', nce1([1]));
    const r = await scanSdForPlaintext(d, { knownPlaintext: [SECRET, 'secret-word'] });
    expect(r.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'MIGRATED_TO', reason: 'known-plaintext' }),
        expect.objectContaining({
          path: 'notes/title-secret-word',
          reason: 'known-plaintext-in-name',
        }),
      ])
    );
  });

  it('flags known plaintext in a non-NCE1 file as known-plaintext', async () => {
    const d = cleanSd();
    d.put('leak.txt', `x ${SECRET} y`);
    expect((await scanSdForPlaintext(d, { knownPlaintext: [SECRET] })).violations).toEqual([
      expect.objectContaining({ path: 'leak.txt', reason: 'known-plaintext' }),
    ]);
  });

  it('flags symlinks and other non-regular entries', async () => {
    const d = cleanSd();
    d.others.add('notes/link');
    expect((await scanSdForPlaintext(d)).violations).toEqual([
      expect.objectContaining({ path: 'notes/link', reason: 'not-encrypted' }),
    ]);
  });

  it('requires SD_VERSION 2 and keys/KEYINFO when encryption is expected', async () => {
    const wrongVersion = cleanSd();
    wrongVersion.put('SD_VERSION', '1\n');
    expect((await scanSdForPlaintext(wrongVersion)).violations).toEqual([
      expect.objectContaining({ path: 'SD_VERSION', reason: 'sd-not-encrypted' }),
    ]);

    const noMarkers = cleanSd();
    noMarkers.files.delete('SD_VERSION');
    noMarkers.files.delete('keys/KEYINFO');
    const missing = (await scanSdForPlaintext(noMarkers)).violations;
    expect(missing).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'SD_VERSION', reason: 'sd-not-encrypted' }),
        expect.objectContaining({ path: 'keys/KEYINFO', reason: 'sd-not-encrypted' }),
      ])
    );

    expect((await scanSdForPlaintext(wrongVersion, { expectEncrypted: false })).violations).toEqual(
      []
    );
    expect((await scanSdForPlaintext(noMarkers, { expectEncrypted: false })).violations).toEqual(
      []
    );
  });

  it('ignores .DS_Store and empty files', async () => {
    const d = cleanSd();
    d.put('.DS_Store', 'x');
    d.put('notes/n1/logs/empty.crdtlog', new Uint8Array(0));
    expect((await scanSdForPlaintext(d)).ok).toBe(true);
  });

  it('reads only headers and length fields from encrypted files', async () => {
    const d = cleanSd();
    d.put('big.bin', nce1([100_000, 100_000, 100_000]));
    d.reads.length = 0;
    await scanSdForPlaintext(d);
    const big = d.reads.filter((x) => x.path === 'big.bin');
    expect(big.length).toBeGreaterThan(0);
    expect(Math.max(...big.map((x) => x.length))).toBeLessThanOrEqual(HEADER_BYTES);
  });

  it('assertNoPlaintext resolves when clean and throws a readable report otherwise', async () => {
    const d = cleanSd();
    await expect(assertNoPlaintext(d)).resolves.toBeUndefined();
    d.put('leak.txt', SECRET);
    await expect(assertNoPlaintext(d)).rejects.toThrow(/leak\.txt.*not-encrypted/s);
  });
});
