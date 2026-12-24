/**
 * sd-plaintext-scanner: verifies an encrypted SD holds no plaintext outside its allowlist.
 * Files are produced by the real encrypting adapter, so the scanner is checked against real NCE1.
 */

import {
  appendFile,
  mkdtemp,
  mkdir,
  readdir,
  rm,
  symlink,
  stat,
  truncate,
  unlink,
  writeFile,
} from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { SdKeyMaterial, keyIdToBytes } from '@shared/crypto/sd-key-material';
import { SdKeyRegistry } from '@shared/crypto/sd-key-registry';
import { EncryptingFileSystemAdapter } from '@shared/crypto/encrypting-fs-adapter';
import { NodeFileSystemAdapter } from '../../../src/main/storage/node-fs-adapter';
import { scanSdForPlaintext, assertNoPlaintext } from '../sd-plaintext-scanner';

const FAST = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };
const SECRET_TEXT = 'my very secret note body';

describe('scanSdForPlaintext', () => {
  let root: string;
  let sd: string;
  let adapter: EncryptingFileSystemAdapter;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'nc-scan-'));
    sd = join(root, 'sd');
    await mkdir(sd);
    const disk = new NodeFileSystemAdapter();
    const crypto = new NodeCryptoProvider();
    const keys = await new SdKeyMaterial(crypto, disk, sd, { argon2Params: FAST }).create({
      passphrase: 'a long passphrase',
    });
    const registry = new SdKeyRegistry();
    registry.registerUnlocked(sd, keyIdToBytes(keys.keyId), keys.contentKey);
    adapter = new EncryptingFileSystemAdapter(disk, registry, crypto);
    await writeFile(join(sd, 'SD_ID'), 'scanned');
    await writeFile(join(sd, 'SD_VERSION'), '2\n');
    await mkdir(join(sd, 'notes', 'n1', 'logs'), { recursive: true });
    await adapter.writeFile(
      join(sd, 'notes', 'n1', 'logs', 'i_1.crdtlog'),
      new TextEncoder().encode(SECRET_TEXT)
    );
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('passes a properly encrypted SD and counts what it checked', async () => {
    const result = await scanSdForPlaintext(sd, { knownPlaintext: [SECRET_TEXT] });
    expect(result.violations).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.encryptedFiles).toBe(1);
    // SD_ID, SD_VERSION, KEYINFO and the slot file are the allowlist
    expect(result.allowlistedFiles).toBeGreaterThanOrEqual(4);
  });

  it('flags a file written as plaintext', async () => {
    await writeFile(join(sd, 'notes', 'n1', 'logs', 'leak.crdtlog'), SECRET_TEXT);
    const result = await scanSdForPlaintext(sd);
    expect(result.ok).toBe(false);
    expect(result.violations).toEqual([
      expect.objectContaining({ path: 'notes/n1/logs/leak.crdtlog', reason: 'not-encrypted' }),
    ]);
  });

  it('flags known plaintext found in an allowlisted file', async () => {
    await writeFile(join(sd, 'MIGRATED_TO'), `{"note":"${SECRET_TEXT}"}`);
    const result = await scanSdForPlaintext(sd, { knownPlaintext: [SECRET_TEXT] });
    expect(result.violations).toEqual([
      expect.objectContaining({ path: 'MIGRATED_TO', reason: 'known-plaintext' }),
    ]);
  });

  it('flags known plaintext in a file or directory name', async () => {
    await mkdir(join(sd, 'notes', 'title-secret-word'));
    const result = await scanSdForPlaintext(sd, { knownPlaintext: ['secret-word'] });
    expect(result.violations).toEqual([
      expect.objectContaining({
        path: 'notes/title-secret-word',
        reason: 'known-plaintext-in-name',
      }),
    ]);
  });

  it('tolerates a file that has only received the start of an NCE1 header', async () => {
    await writeFile(join(sd, 'notes', 'n1', 'logs', 'torn.crdtlog'), Buffer.from('NCE1\x01abc'));
    const result = await scanSdForPlaintext(sd);
    expect(result.violations).toEqual([]);
    expect(result.tornTails).toContain('notes/n1/logs/torn.crdtlog');
  });

  it('flags a short file that is not the start of an NCE1 header', async () => {
    await writeFile(join(sd, 'notes', 'n1', 'logs', 'short.crdtlog'), Buffer.from('hello'));
    const result = await scanSdForPlaintext(sd);
    expect(result.violations).toEqual([
      expect.objectContaining({ path: 'notes/n1/logs/short.crdtlog', reason: 'not-encrypted' }),
    ]);
  });

  it('flags an unsupported NCE1 version', async () => {
    const bytes = Buffer.alloc(60);
    Buffer.from('NCE1').copy(bytes);
    bytes[4] = 9;
    await writeFile(join(sd, 'notes', 'n1', 'logs', 'v9.crdtlog'), bytes);
    const result = await scanSdForPlaintext(sd);
    expect(result.violations).toEqual([
      expect.objectContaining({ path: 'notes/n1/logs/v9.crdtlog', reason: 'bad-header' }),
    ]);
  });

  it('flags a plain SD when encryption is expected, and accepts it when not', async () => {
    await writeFile(join(sd, 'SD_VERSION'), '1\n');
    expect((await scanSdForPlaintext(sd)).violations).toEqual(
      expect.arrayContaining([expect.objectContaining({ reason: 'sd-not-encrypted' })])
    );
    const relaxed = await scanSdForPlaintext(sd, { expectEncrypted: false });
    expect(relaxed.violations).toEqual([]);
  });

  it('assertNoPlaintext throws a readable report and passes a clean SD', async () => {
    await expect(assertNoPlaintext(sd)).resolves.toBeUndefined();
    await writeFile(join(sd, 'leak.txt'), SECRET_TEXT);
    await expect(assertNoPlaintext(sd)).rejects.toThrow(/leak\.txt.*not-encrypted/s);
  });

  it('flags plaintext appended to a real encrypted file', async () => {
    const file = join(sd, 'notes', 'n1', 'logs', 'i_1.crdtlog');
    await appendFile(file, 'plaintext tail that is certainly not a frame');
    const result = await scanSdForPlaintext(sd);
    expect(result.violations).toEqual([
      expect.objectContaining({ path: 'notes/n1/logs/i_1.crdtlog', reason: 'bad-frames' }),
    ]);
  });

  it('tolerates a torn final frame in a real encrypted log and reports it', async () => {
    const file = join(sd, 'notes', 'n1', 'logs', 'torn.crdtlog');
    await adapter.appendFile(file, new TextEncoder().encode('first record'));
    await adapter.appendFile(file, new TextEncoder().encode('second record'));
    const { size } = await stat(file);
    await truncate(file, size - 5);
    const result = await scanSdForPlaintext(sd);
    expect(result.violations).toEqual([]);
    expect(result.tornTails).toEqual(['notes/n1/logs/torn.crdtlog']);
  });

  it('flags a symlink to a plaintext file', async () => {
    await writeFile(join(root, 'outside.txt'), SECRET_TEXT);
    await symlink(join(root, 'outside.txt'), join(sd, 'notes', 'link.crdtlog'));
    const result = await scanSdForPlaintext(sd);
    expect(result.violations).toEqual([
      expect.objectContaining({ path: 'notes/link.crdtlog', reason: 'not-encrypted' }),
    ]);
  });

  it('flags missing SD_VERSION and keys/KEYINFO when encryption is expected', async () => {
    await unlink(join(sd, 'SD_VERSION'));
    await unlink(join(sd, 'keys', 'KEYINFO'));
    const result = await scanSdForPlaintext(sd);
    expect(result.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'SD_VERSION', reason: 'sd-not-encrypted' }),
        expect.objectContaining({ path: 'keys/KEYINFO', reason: 'sd-not-encrypted' }),
      ])
    );
  });

  it('ignores OS litter such as .DS_Store', async () => {
    await writeFile(join(sd, '.DS_Store'), 'x');
    expect((await scanSdForPlaintext(sd)).ok).toBe(true);
    expect(await readdir(sd)).toContain('.DS_Store');
  });
});
