/**
 * Cross-SD move guard + transcoding across the four plain/encrypted combinations.
 */
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { SdLockedError } from '@shared/crypto/sd-key-registry';
import { getSdFileSystem, getSdKeyRegistry, resetSdFileSystemForTests } from '../sd-file-system';
import { copySdDir } from '../sd-copy';
import { assertCrossSdMoveAllowed, PlaintextMoveNotConfirmedError } from '../cross-sd-move-guard';

const crypto = new NodeCryptoProvider();
const roots: string[] = [];

async function makeSd(kind: 'plain' | 'encrypted' | 'locked'): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `nc-xsd-${kind}-`));
  roots.push(root);
  if (kind === 'encrypted') {
    getSdKeyRegistry().registerUnlocked(root, crypto.randomBytes(16), crypto.randomBytes(32));
  } else if (kind === 'locked') {
    getSdKeyRegistry().registerLocked(root);
  }
  return root;
}

beforeEach(() => resetSdFileSystemForTests());
afterEach(async () => {
  resetSdFileSystemForTests();
  await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
});

describe('assertCrossSdMoveAllowed', () => {
  it.each([
    ['plain', 'plain'],
    ['plain', 'encrypted'],
    ['encrypted', 'encrypted'],
  ] as const)('allows %s -> %s without confirmation', async (a, b) => {
    const src = await makeSd(a);
    const dst = await makeSd(b);
    expect(() => assertCrossSdMoveAllowed(src, dst, false)).not.toThrow();
  });

  it('refuses encrypted -> plain until confirmed', async () => {
    const src = await makeSd('encrypted');
    const dst = await makeSd('plain');
    expect(() => assertCrossSdMoveAllowed(src, dst, false)).toThrow(PlaintextMoveNotConfirmedError);
    expect(() => assertCrossSdMoveAllowed(src, dst, true)).not.toThrow();
  });

  it('refuses when either side is locked, even if confirmed', async () => {
    const plain = await makeSd('plain');
    const enc = await makeSd('encrypted');
    const locked = await makeSd('locked');
    expect(() => assertCrossSdMoveAllowed(enc, locked, true)).toThrow(SdLockedError);
    expect(() => assertCrossSdMoveAllowed(locked, plain, true)).toThrow(SdLockedError);
    expect(() => assertCrossSdMoveAllowed(plain, locked, false)).toThrow(SdLockedError);
  });

  it('is not fooled by paths nested inside an SD', async () => {
    const src = await makeSd('encrypted');
    const dst = await makeSd('plain');
    expect(() => assertCrossSdMoveAllowed(join(src, 'notes', 'a'), dst, false)).toThrow(
      PlaintextMoveNotConfirmedError
    );
  });
});

describe('copySdDir across plain/encrypted combinations', () => {
  const payload = new TextEncoder().encode('hello logical world');

  it.each([
    ['plain', 'plain'],
    ['plain', 'encrypted'],
    ['encrypted', 'plain'],
    ['encrypted', 'encrypted'],
  ] as const)('%s -> %s preserves content and encodes at rest per target', async (a, b) => {
    const src = await makeSd(a);
    const dst = await makeSd(b);
    const fsa = getSdFileSystem();
    await fsa.mkdir(join(src, 'notes', 'ab'));
    await fsa.writeFile(join(src, 'notes', 'ab', 'f.crdtlog'), payload);

    await copySdDir(join(src, 'notes'), join(dst, 'notes'));

    expect(Buffer.from(await fsa.readFile(join(dst, 'notes', 'ab', 'f.crdtlog')))).toEqual(
      Buffer.from(payload)
    );
    const raw = await readFile(join(dst, 'notes', 'ab', 'f.crdtlog'));
    if (b === 'encrypted') {
      expect(raw.subarray(0, 4).toString('latin1')).toBe('NCE1');
    } else {
      expect(raw.includes(Buffer.from(payload))).toBe(true);
    }
  });
});
