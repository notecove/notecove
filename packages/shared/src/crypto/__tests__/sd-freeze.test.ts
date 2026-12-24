import { NodeCryptoProvider } from '../node-crypto-provider';
import { SdKeyRegistry, SdFrozenError } from '../sd-key-registry';
import { EncryptingFileSystemAdapter } from '../encrypting-fs-adapter';
import { MemoryFs } from './helpers/memory-fs';

const crypto = new NodeCryptoProvider();
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const text = (b: Uint8Array): string => new TextDecoder().decode(b);

describe('SdKeyRegistry freeze', () => {
  it('tracks frozen roots by prefix, not by registration', () => {
    const r = new SdKeyRegistry();
    r.freeze('/sd/');
    expect(r.isFrozen('/sd/notes/a')).toBe(true);
    expect(r.isFrozen('/sd')).toBe(true);
    expect(r.isFrozen('/sd2/notes')).toBe(false);
    r.unfreeze('/sd');
    expect(r.isFrozen('/sd/notes/a')).toBe(false);
  });
});

describe.each([['plain'], ['encrypted']])('frozen %s SD', (mode) => {
  const SD = '/sd';
  let raw: MemoryFs;
  let registry: SdKeyRegistry;
  let fs: EncryptingFileSystemAdapter;

  beforeEach(async () => {
    raw = new MemoryFs();
    registry = new SdKeyRegistry();
    if (mode === 'encrypted') {
      registry.registerUnlocked(SD, crypto.randomBytes(16), crypto.randomBytes(32));
    }
    fs = new EncryptingFileSystemAdapter(raw, registry, crypto);
    await fs.writeFile(`${SD}/a.txt`, bytes('before'));
    registry.freeze(SD);
  });

  it('rejects every write kind with SdFrozenError', async () => {
    await expect(fs.writeFile(`${SD}/a.txt`, bytes('x'))).rejects.toBeInstanceOf(SdFrozenError);
    await expect(fs.appendFile(`${SD}/a.txt`, bytes('x'))).rejects.toBeInstanceOf(SdFrozenError);
    await expect(fs.deleteFile(`${SD}/a.txt`)).rejects.toBeInstanceOf(SdFrozenError);
    await expect(fs.rename(`${SD}/a.txt`, `${SD}/b.txt`)).rejects.toBeInstanceOf(SdFrozenError);
  });

  it('still reads', async () => {
    expect(text(await fs.readFile(`${SD}/a.txt`))).toBe('before');
  });

  it('leaves other directories writable', async () => {
    await fs.writeFile('/other/a.txt', bytes('ok'));
    expect(text(await fs.readFile('/other/a.txt'))).toBe('ok');
  });

  it('keeps MIGRATED_TO writable so the freeze can be lifted', async () => {
    await fs.writeFile(`${SD}/MIGRATED_TO`, bytes('{}'));
    await fs.deleteFile(`${SD}/MIGRATED_TO`);
  });

  it('writes again after unfreeze', async () => {
    registry.unfreeze(SD);
    await fs.writeFile(`${SD}/a.txt`, bytes('after'));
    expect(text(await fs.readFile(`${SD}/a.txt`))).toBe('after');
  });
});
