import fc from 'fast-check';
import { NodeCryptoProvider } from '../node-crypto-provider';
import {
  BLOB_FRAME_BYTES,
  FRAME_OVERHEAD_BYTES,
  HEADER_BYTES,
  MAX_FRAME_PLAINTEXT_BYTES,
  Nce1AuthError,
  Nce1FormatError,
  createHeader,
  decodeFile,
  decodeHeader,
  deriveFileKey,
  encodeBlob,
  encodeFrame,
  encodeHeader,
  readLogicalRange,
  scanFrames,
  type Nce1Header,
} from '../nce1';

const crypto = new NodeCryptoProvider();
const keyId = new Uint8Array(16).fill(7);
const contentKey = new Uint8Array(32).fill(9);

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const concat = (...parts: Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(parts));
const text = (b: Uint8Array): string => new TextDecoder().decode(b);

/** Build a log-style file: header + one frame per chunk */
function buildLog(chunks: Uint8Array[]): {
  file: Uint8Array;
  header: Nce1Header;
  fileKey: Uint8Array;
} {
  const header = createHeader(crypto, keyId);
  const fileKey = deriveFileKey(crypto, contentKey, header);
  const frames = chunks.map((c) => encodeFrame(crypto, fileKey, header, c));
  return { file: concat(encodeHeader(header), ...frames), header, fileKey };
}

describe('NCE1 header', () => {
  it('is HEADER_BYTES long and round-trips', () => {
    const h = createHeader(crypto, keyId);
    const enc = encodeHeader(h);
    expect(enc).toHaveLength(HEADER_BYTES);
    const dec = decodeHeader(enc);
    expect(Buffer.from(dec.keyId)).toEqual(Buffer.from(keyId));
    expect(Buffer.from(dec.salt)).toEqual(Buffer.from(h.salt));
  });

  it('starts with the NCE1 magic', () => {
    expect(text(encodeHeader(createHeader(crypto, keyId)).subarray(0, 4))).toBe('NCE1');
  });

  it('draws a fresh salt for every file', () => {
    const salts = new Set<string>();
    for (let i = 0; i < 200; i++) {
      salts.add(Buffer.from(createHeader(crypto, keyId).salt).toString('hex'));
    }
    expect(salts.size).toBe(200);
  });

  it('rejects a wrong magic', () => {
    const enc = encodeHeader(createHeader(crypto, keyId));
    enc[0] = 0x58;
    expect(() => decodeHeader(enc)).toThrow(Nce1FormatError);
  });

  it('rejects an unknown version', () => {
    const enc = encodeHeader(createHeader(crypto, keyId));
    enc[4] = 2;
    expect(() => decodeHeader(enc)).toThrow(Nce1FormatError);
  });

  it('rejects a short header', () => {
    const enc = encodeHeader(createHeader(crypto, keyId));
    expect(() => decodeHeader(enc.subarray(0, HEADER_BYTES - 1))).toThrow(Nce1FormatError);
    expect(() => decodeHeader(new Uint8Array(0))).toThrow(Nce1FormatError);
  });

  it('rejects a keyId that is not 16 bytes', () => {
    expect(() => createHeader(crypto, new Uint8Array(8))).toThrow(Nce1FormatError);
  });
});

describe('NCE1 file key', () => {
  it('differs per salt and per content key', () => {
    const a = createHeader(crypto, keyId);
    const b = createHeader(crypto, keyId);
    expect(Buffer.from(deriveFileKey(crypto, contentKey, a))).not.toEqual(
      Buffer.from(deriveFileKey(crypto, contentKey, b))
    );
    expect(Buffer.from(deriveFileKey(crypto, contentKey, a))).not.toEqual(
      Buffer.from(deriveFileKey(crypto, new Uint8Array(32).fill(1), a))
    );
  });

  it('is deterministic for the same inputs and 32 bytes', () => {
    const h = createHeader(crypto, keyId);
    const k = deriveFileKey(crypto, contentKey, h);
    expect(k).toHaveLength(32);
    expect(Buffer.from(deriveFileKey(crypto, contentKey, h))).toEqual(Buffer.from(k));
  });
});

describe('NCE1 frames', () => {
  it('adds FRAME_OVERHEAD_BYTES to the plaintext length', () => {
    const h = createHeader(crypto, keyId);
    const k = deriveFileKey(crypto, contentKey, h);
    expect(encodeFrame(crypto, k, h, bytes('hello'))).toHaveLength(5 + FRAME_OVERHEAD_BYTES);
    expect(encodeFrame(crypto, k, h, new Uint8Array(0))).toHaveLength(FRAME_OVERHEAD_BYTES);
  });

  it('uses a different nonce for each frame, even with equal plaintext', () => {
    const h = createHeader(crypto, keyId);
    const k = deriveFileKey(crypto, contentKey, h);
    const a = encodeFrame(crypto, k, h, bytes('same'));
    const b = encodeFrame(crypto, k, h, bytes('same'));
    expect(Buffer.from(a.subarray(4, 16))).not.toEqual(Buffer.from(b.subarray(4, 16)));
    expect(Buffer.from(a)).not.toEqual(Buffer.from(b));
  });

  it('does not contain the plaintext', () => {
    const { file } = buildLog([bytes('very recognisable plaintext')]);
    expect(Buffer.from(file).includes('recognisable')).toBe(false);
  });

  it('refuses a frame larger than MAX_FRAME_PLAINTEXT_BYTES', () => {
    const h = createHeader(crypto, keyId);
    const k = deriveFileKey(crypto, contentKey, h);
    expect(() => encodeFrame(crypto, k, h, new Uint8Array(MAX_FRAME_PLAINTEXT_BYTES + 1))).toThrow(
      Nce1FormatError
    );
  });
});

describe('NCE1 scan (no decryption)', () => {
  it('reports logical offsets, logical size and no torn tail', () => {
    const { file } = buildLog([bytes('aaa'), bytes('bb'), bytes('c')]);
    const scan = scanFrames(file);
    expect(scan.frames.map((f) => f.logicalOffset)).toEqual([0, 3, 5]);
    expect(scan.frames.map((f) => f.plaintextLength)).toEqual([3, 2, 1]);
    expect(scan.logicalSize).toBe(6);
    expect(scan.torn).toBe(false);
    expect(scan.validLength).toBe(file.length);
  });

  it('works on a header-only file', () => {
    const { file } = buildLog([]);
    const scan = scanFrames(file);
    expect(scan.frames).toEqual([]);
    expect(scan.logicalSize).toBe(0);
    expect(scan.validLength).toBe(HEADER_BYTES);
    expect(scan.torn).toBe(false);
  });

  it('reports a torn final frame and where valid data ends', () => {
    const { file } = buildLog([bytes('aaa'), bytes('bbbb')]);
    const cut = file.subarray(0, file.length - 3);
    const scan = scanFrames(cut);
    expect(scan.torn).toBe(true);
    expect(scan.frames).toHaveLength(1);
    expect(scan.logicalSize).toBe(3);
    expect(scan.validLength).toBe(HEADER_BYTES + 3 + FRAME_OVERHEAD_BYTES);
  });

  it('treats a stub shorter than a length prefix as torn', () => {
    const { file } = buildLog([bytes('aaa')]);
    const scan = scanFrames(concat(file, new Uint8Array([1, 0])));
    expect(scan.torn).toBe(true);
    expect(scan.validLength).toBe(file.length);
  });

  it('throws on an impossible frame length', () => {
    const { file } = buildLog([bytes('aaa')]);
    const bad = concat(file, new Uint8Array([0xff, 0xff, 0xff, 0xff]), new Uint8Array(40));
    expect(() => scanFrames(bad)).toThrow(Nce1FormatError);
  });
});

describe('NCE1 decode', () => {
  it('round-trips a log', () => {
    const { file, fileKey } = buildLog([bytes('one'), bytes('two'), bytes('three')]);
    const r = decodeFile(crypto, fileKey, file);
    expect(text(r.plaintext)).toBe('onetwothree');
    expect(r.logicalSize).toBe(11);
    expect(r.tornTail).toBeNull();
    expect(r.validLength).toBe(file.length);
  });

  it('drops an incomplete final frame and reports it', () => {
    const { file, fileKey } = buildLog([bytes('one'), bytes('two')]);
    const r = decodeFile(crypto, fileKey, file.subarray(0, file.length - 1));
    expect(text(r.plaintext)).toBe('one');
    expect(r.tornTail).toEqual({ reason: 'incomplete' });
    expect(r.validLength).toBe(HEADER_BYTES + 3 + FRAME_OVERHEAD_BYTES);
  });

  it('throws on tamper in a non-final frame', () => {
    const { file, fileKey } = buildLog([bytes('one'), bytes('two')]);
    const bad = file.slice();
    bad[HEADER_BYTES + 4 + 12] ^= 1; // first ciphertext byte of frame 0
    expect(() => decodeFile(crypto, fileKey, bad)).toThrow(Nce1AuthError);
  });

  it('throws on a complete but corrupt final frame by default', () => {
    const { file, fileKey } = buildLog([bytes('one'), bytes('two')]);
    const bad = file.slice();
    bad[bad.length - 1] ^= 1;
    expect(() => decodeFile(crypto, fileKey, bad)).toThrow(Nce1AuthError);
  });

  it('can tolerate a corrupt final frame when the key is already verified', () => {
    const { file, fileKey } = buildLog([bytes('one'), bytes('two')]);
    const bad = file.slice();
    bad[bad.length - 1] ^= 1;
    const r = decodeFile(crypto, fileKey, bad, { tolerateFinalFrameAuthFailure: true });
    expect(text(r.plaintext)).toBe('one');
    expect(r.tornTail).toEqual({ reason: 'auth' });
    expect(r.validLength).toBe(HEADER_BYTES + 3 + FRAME_OVERHEAD_BYTES);
  });

  it('rejects the wrong key rather than returning an empty file', () => {
    const { file } = buildLog([bytes('only frame')]);
    const wrong = deriveFileKey(crypto, new Uint8Array(32).fill(1), decodeHeader(file));
    expect(() => decodeFile(crypto, wrong, file)).toThrow(Nce1AuthError);
  });

  it('rejects a header whose keyId was altered', () => {
    const { file, fileKey } = buildLog([bytes('one')]);
    const bad = file.slice();
    bad[5] ^= 1; // keyId is authenticated as AAD
    expect(() => decodeFile(crypto, fileKey, bad)).toThrow(Nce1AuthError);
  });

  it('rejects frames moved to another file with a different salt', () => {
    const a = buildLog([bytes('secret one')]);
    const b = buildLog([bytes('x')]);
    const spliced = concat(b.file.subarray(0, HEADER_BYTES), a.file.subarray(HEADER_BYTES));
    expect(() => decodeFile(crypto, b.fileKey, spliced)).toThrow(Nce1AuthError);
  });
});

describe('NCE1 blobs and ranged reads', () => {
  const makeBlob = (n: number): { file: Uint8Array; plain: Uint8Array; fileKey: Uint8Array } => {
    const plain = new Uint8Array(n).map((_, i) => (i * 31 + 7) & 0xff);
    const header = createHeader(crypto, keyId);
    const fileKey = deriveFileKey(crypto, contentKey, header);
    const file = concat(encodeHeader(header), encodeBlob(crypto, fileKey, header, plain));
    return { file, plain, fileKey };
  };

  it('splits into BLOB_FRAME_BYTES frames', () => {
    const { file } = makeBlob(BLOB_FRAME_BYTES * 2 + 10);
    expect(scanFrames(file).frames.map((f) => f.plaintextLength)).toEqual([
      BLOB_FRAME_BYTES,
      BLOB_FRAME_BYTES,
      10,
    ]);
  });

  it('encodes an empty blob as header only', () => {
    const { file, fileKey } = makeBlob(0);
    expect(file).toHaveLength(HEADER_BYTES);
    expect(decodeFile(crypto, fileKey, file).plaintext).toHaveLength(0);
  });

  it('reads a range spanning frames identically to slicing the plaintext', () => {
    const { file, plain, fileKey } = makeBlob(BLOB_FRAME_BYTES * 3 + 123);
    const start = BLOB_FRAME_BYTES - 5;
    const end = BLOB_FRAME_BYTES * 2 + 17;
    expect(Buffer.from(readLogicalRange(crypto, fileKey, file, start, end))).toEqual(
      Buffer.from(plain.subarray(start, end))
    );
  });

  it('only decrypts the frames the range overlaps', () => {
    const { file, plain, fileKey } = makeBlob(BLOB_FRAME_BYTES * 3);
    const bad = file.slice();
    bad[bad.length - 1] ^= 1; // corrupt the last frame only
    expect(Buffer.from(readLogicalRange(crypto, fileKey, bad, 0, 100))).toEqual(
      Buffer.from(plain.subarray(0, 100))
    );
    expect(() =>
      readLogicalRange(crypto, fileKey, bad, BLOB_FRAME_BYTES * 3 - 10, BLOB_FRAME_BYTES * 3)
    ).toThrow(Nce1AuthError);
  });

  it('clamps a range past the end and returns empty for an empty range', () => {
    const { file, plain, fileKey } = makeBlob(50);
    expect(Buffer.from(readLogicalRange(crypto, fileKey, file, 40, 1000))).toEqual(
      Buffer.from(plain.subarray(40))
    );
    expect(readLogicalRange(crypto, fileKey, file, 10, 10)).toHaveLength(0);
    expect(readLogicalRange(crypto, fileKey, file, 500, 600)).toHaveLength(0);
  });
});

describe('NCE1 properties', () => {
  const chunkArb = fc.uint8Array({ minLength: 0, maxLength: 200 });

  it('a cut at any byte keeps exactly the complete frames, with stable logical offsets', () => {
    fc.assert(
      fc.property(fc.array(chunkArb, { maxLength: 12 }), fc.nat(), (chunks, seed) => {
        const { file, fileKey } = buildLog(chunks);
        const cutAt = HEADER_BYTES + (seed % (file.length - HEADER_BYTES + 1));
        const cut = file.subarray(0, cutAt);

        let pos = HEADER_BYTES;
        const kept: Uint8Array[] = [];
        for (const c of chunks) {
          const end = pos + c.length + FRAME_OVERHEAD_BYTES;
          if (end > cutAt) break;
          kept.push(c);
          pos = end;
        }

        const r = decodeFile(crypto, fileKey, cut);
        expect(Buffer.from(r.plaintext)).toEqual(Buffer.from(concat(...kept)));
        expect(r.logicalSize).toBe(kept.reduce((n, c) => n + c.length, 0));
        expect(r.validLength).toBe(pos);
        expect(r.tornTail !== null).toBe(cutAt !== pos);
      }),
      { numRuns: 200 }
    );
  });

  it('crash, drop own torn tail, append more: every complete frame is readable exactly once', () => {
    fc.assert(
      fc.property(
        fc.array(chunkArb, { minLength: 1, maxLength: 8 }),
        fc.array(chunkArb, { minLength: 1, maxLength: 8 }),
        fc.nat(),
        (before, after, seed) => {
          const { file, header, fileKey } = buildLog(before);
          const cutAt = HEADER_BYTES + (seed % (file.length - HEADER_BYTES + 1));
          const first = decodeFile(crypto, fileKey, file.subarray(0, cutAt));

          const survivors: Uint8Array[] = [];
          let pos = HEADER_BYTES;
          for (const c of before) {
            const end = pos + c.length + FRAME_OVERHEAD_BYTES;
            if (end > cutAt) break;
            survivors.push(c);
            pos = end;
          }

          const reopened = concat(
            file.subarray(0, first.validLength),
            ...after.map((c) => encodeFrame(crypto, fileKey, header, c))
          );
          const r = decodeFile(crypto, fileKey, reopened);
          expect(Buffer.from(r.plaintext)).toEqual(Buffer.from(concat(...survivors, ...after)));
          expect(r.tornTail).toBeNull();
        }
      ),
      { numRuns: 200 }
    );
  });

  it('never repeats a (fileKey, nonce) pair across rewrites of the same path', () => {
    const seen = new Set<string>();
    for (let rewrite = 0; rewrite < 100; rewrite++) {
      // same path, same content, rewritten: a fresh header (salt) each time
      const { file, fileKey } = buildLog([bytes('same'), bytes('same'), bytes('same')]);
      const scan = scanFrames(file);
      for (const f of scan.frames) {
        const nonce = file.subarray(f.physicalOffset + 4, f.physicalOffset + 16);
        const id = `${Buffer.from(fileKey).toString('hex')}:${Buffer.from(nonce).toString('hex')}`;
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
    }
    expect(seen.size).toBe(300);
  });

  it('range reads equal slicing the plaintext for random ranges', () => {
    fc.assert(
      fc.property(
        fc.array(chunkArb, { minLength: 1, maxLength: 10 }),
        fc.nat(),
        fc.nat(),
        (chunks, a, b) => {
          const { file, fileKey } = buildLog(chunks);
          const plain = concat(...chunks);
          const start = plain.length === 0 ? 0 : a % (plain.length + 1);
          const end = start + (plain.length === 0 ? 0 : b % (plain.length - start + 1));
          expect(Buffer.from(readLogicalRange(crypto, fileKey, file, start, end))).toEqual(
            Buffer.from(plain.subarray(start, end))
          );
        }
      ),
      { numRuns: 200 }
    );
  });
});
