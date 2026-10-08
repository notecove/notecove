import { mkdtemp, rm, readFile, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { getSdFileSystem, getSdKeyRegistry, resetSdFileSystemForTests } from '../sd-file-system';
import { copySdDir, writeSdTextFile } from '../sd-copy';

describe('sd-copy', () => {
  const roots: string[] = [];
  const crypto = new NodeCryptoProvider();

  const makeRoot = async (encrypted: boolean): Promise<string> => {
    const root = await mkdtemp(join(tmpdir(), 'nc-sdcopy-'));
    roots.push(root);
    if (encrypted) {
      getSdKeyRegistry().registerUnlocked(root, crypto.randomBytes(16), crypto.randomBytes(32));
    }
    return root;
  };

  beforeEach(() => resetSdFileSystemForTests());
  afterEach(async () => {
    for (const r of roots.splice(0)) {
      getSdKeyRegistry().unregister(r);
      await rm(r, { recursive: true, force: true });
    }
    resetSdFileSystemForTests();
  });

  it('re-encrypts under the destination SD key when copying between encrypted SDs', async () => {
    const a = await makeRoot(true);
    const b = await makeRoot(true);
    const fsa = getSdFileSystem();
    await mkdir(join(a, 'notes/ab/cd/n1/updates'), { recursive: true });
    await fsa.writeFile(
      join(a, 'notes/ab/cd/n1/updates/u1.crdtlog'),
      new TextEncoder().encode('secret-update')
    );

    await copySdDir(join(a, 'notes/ab/cd/n1'), join(b, 'notes/ab/cd/n2'));

    const out = await fsa.readFile(join(b, 'notes/ab/cd/n2/updates/u1.crdtlog'));
    expect(new TextDecoder().decode(out)).toBe('secret-update');
    const raw = await readFile(join(b, 'notes/ab/cd/n2/updates/u1.crdtlog'));
    expect(raw.includes(Buffer.from('secret-update'))).toBe(false);
  });

  it('encrypts when copying from a plain SD into an encrypted SD', async () => {
    const plain = await makeRoot(false);
    const enc = await makeRoot(true);
    const fsa = getSdFileSystem();
    await mkdir(join(plain, 'notes/n1'), { recursive: true });
    await fsa.writeFile(
      join(plain, 'notes/n1/snap.crdtlog'),
      new TextEncoder().encode('hello-plain')
    );

    await copySdDir(join(plain, 'notes/n1'), join(enc, 'notes/n2'));

    expect(
      (await readFile(join(enc, 'notes/n2/snap.crdtlog'))).includes(Buffer.from('hello-plain'))
    ).toBe(false);
    expect(new TextDecoder().decode(await fsa.readFile(join(enc, 'notes/n2/snap.crdtlog')))).toBe(
      'hello-plain'
    );
  });

  it('writeSdTextFile creates parent dirs and encrypts', async () => {
    const enc = await makeRoot(true);
    await writeSdTextFile(join(enc, 'notes/x/y/mapping.txt'), 'sd:new');
    expect(
      (await readFile(join(enc, 'notes/x/y/mapping.txt'))).includes(Buffer.from('sd:new'))
    ).toBe(false);
    expect(
      new TextDecoder().decode(await getSdFileSystem().readFile(join(enc, 'notes/x/y/mapping.txt')))
    ).toBe('sd:new');
  });
});
