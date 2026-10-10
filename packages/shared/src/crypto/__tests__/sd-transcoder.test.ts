import { NodeCryptoProvider } from '../node-crypto-provider';
import { SdKeyRegistry } from '../sd-key-registry';
import { EncryptingFileSystemAdapter } from '../encrypting-fs-adapter';
import { scanFrames } from '../nce1';
import {
  SdTranscoder,
  LegacyYjsonError,
  SdAlreadyMigratedError,
  TranscodeVerificationError,
  readMigratedTo,
  MIGRATED_TO_FILE,
  type SdTreeWalker,
} from '../sd-transcoder';
import { MemoryFs } from './helpers/memory-fs';

const crypto = new NodeCryptoProvider();
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const text = (b: Uint8Array): string => new TextDecoder().decode(b);

const NEW_ID = 'abcdefghjkmnpqrstvwxyz0123';

function memoryWalker(raw: MemoryFs): SdTreeWalker {
  return {
    list: (dir) => {
      const prefix = dir.endsWith('/') ? dir : dir + '/';
      const seen = new Map<string, boolean>();
      for (const p of raw.files.keys()) {
        if (!p.startsWith(prefix)) continue;
        const rest = p.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash === -1) seen.set(rest, false);
        else seen.set(rest.slice(0, slash), true);
      }
      return Promise.resolve([...seen].map(([name, isDirectory]) => ({ name, isDirectory })));
    },
  };
}

interface Rig {
  raw: MemoryFs;
  fs: EncryptingFileSystemAdapter;
  registry: SdKeyRegistry;
  transcoder: SdTranscoder;
}

function rig(): Rig {
  const raw = new MemoryFs();
  const registry = new SdKeyRegistry();
  const fs = new EncryptingFileSystemAdapter(raw, registry, crypto);
  return { raw, fs, registry, transcoder: new SdTranscoder(fs, memoryWalker(raw)) };
}

const PLAIN = '/plain';
const ENC = '/enc';

const content: Record<string, string> = {
  'notes/n1/logs/i1_1.crdtlog': 'log-one '.repeat(30),
  'notes/n1/snapshots/s1.snapshot': 'snap',
  'folders/folder-tree/log.crdtlog': 'folders',
  'media/ab/abcd.png': 'x'.repeat(70_000), // spans two 64 KiB frames once encrypted
  'activity/inst.log': 'n1|inst_1\n',
};

async function seedPlain(r: Rig): Promise<void> {
  for (const [rel, body] of Object.entries(content)) {
    await r.fs.mkdir(`${PLAIN}/${rel.split('/').slice(0, -1).join('/')}`);
    await r.fs.writeFile(`${PLAIN}/${rel}`, bytes(body));
  }
  await r.fs.writeFile(`${PLAIN}/SD_ID`, bytes('oldoldoldoldoldoldoldold12'));
  await r.fs.writeFile(`${PLAIN}/SD_VERSION`, bytes('1'));
}

describe('SdTranscoder', () => {
  it('encrypts a plain SD into a new directory with a new SD_ID', async () => {
    const r = rig();
    await seedPlain(r);
    r.registry.registerUnlocked(ENC, crypto.randomBytes(16), crypto.randomBytes(32));

    const result = await r.transcoder.transcode({
      source: PLAIN,
      target: ENC,
      targetEncrypted: true,
      newSdId: NEW_ID,
    });

    expect(result.filesCopied).toBe(Object.keys(content).length);
    for (const [rel, body] of Object.entries(content)) {
      expect(text(await r.fs.readFile(`${ENC}/${rel}`))).toBe(body);
      // ciphertext on disk
      const onDisk = r.raw.files.get(`${ENC}/${rel}`);
      expect(onDisk && scanFrames(onDisk).frames.length).toBeGreaterThan(0);
      expect(text(onDisk as Uint8Array)).not.toContain(body.slice(0, 8));
    }
    expect(text(await r.fs.readFile(`${ENC}/SD_ID`))).toBe(NEW_ID);
    expect(text(await r.fs.readFile(`${ENC}/SD_VERSION`)).trim()).toBe('2');
    // the source SD is left in place, frozen
    expect(text(await r.fs.readFile(`${PLAIN}/notes/n1/snapshots/s1.snapshot`))).toBe('snap');
    expect(await readMigratedTo(r.fs, PLAIN)).toMatchObject({
      targetSdId: NEW_ID,
      direction: 'encrypt',
    });
  });

  it('round-trips encrypt then decrypt byte-for-byte', async () => {
    const r = rig();
    await seedPlain(r);
    r.registry.registerUnlocked(ENC, crypto.randomBytes(16), crypto.randomBytes(32));
    await r.transcoder.transcode({
      source: PLAIN,
      target: ENC,
      targetEncrypted: true,
      newSdId: NEW_ID,
    });

    await r.transcoder.transcode({
      source: ENC,
      target: '/back',
      targetEncrypted: false,
      newSdId: 'zzzzzzzzzzzzzzzzzzzzzzzzzz',
    });

    for (const [rel, body] of Object.entries(content)) {
      expect(text(r.raw.files.get(`/back/${rel}`) as Uint8Array)).toBe(body);
    }
    expect(text(r.raw.files.get('/back/SD_VERSION') as Uint8Array).trim()).toBe('1');
    expect(text(r.raw.files.get('/back/SD_ID') as Uint8Array)).toBe('zzzzzzzzzzzzzzzzzzzzzzzzzz');
  });

  it('does not copy SD_ID, SD_VERSION, MIGRATED_TO or keys/ from the source', async () => {
    const r = rig();
    await seedPlain(r);
    await r.fs.mkdir(`${PLAIN}/keys`);
    await r.fs.writeFile(`${PLAIN}/keys/KEYINFO`, bytes('{}'));
    r.registry.registerUnlocked(ENC, crypto.randomBytes(16), crypto.randomBytes(32));

    await r.transcoder.transcode({
      source: PLAIN,
      target: ENC,
      targetEncrypted: true,
      newSdId: NEW_ID,
    });

    expect(r.raw.files.has(`${ENC}/keys/KEYINFO`)).toBe(false);
    expect(r.raw.files.has(`${ENC}/${MIGRATED_TO_FILE}`)).toBe(false);
  });

  describe('legacy .yjson content', () => {
    it('is refused before anything is written, source untouched', async () => {
      const r = rig();
      await seedPlain(r);
      await r.fs.writeFile(`${PLAIN}/notes/n1/legacy.yjson`, bytes('old'));
      r.registry.registerUnlocked(ENC, crypto.randomBytes(16), crypto.randomBytes(32));

      await expect(
        r.transcoder.transcode({
          source: PLAIN,
          target: ENC,
          targetEncrypted: true,
          newSdId: NEW_ID,
        })
      ).rejects.toBeInstanceOf(LegacyYjsonError);

      expect(r.raw.files.has(`${PLAIN}/${MIGRATED_TO_FILE}`)).toBe(false);
      expect([...r.raw.files.keys()].some((p) => p.startsWith(ENC + '/'))).toBe(false);
    });
  });

  describe('crash points', () => {
    it('a crash mid-copy leaves the target without SD_ID, and a rerun completes', async () => {
      const r = rig();
      await seedPlain(r);
      r.registry.registerUnlocked(ENC, crypto.randomBytes(16), crypto.randomBytes(32));
      let copied = 0;

      await expect(
        r.transcoder.transcode({
          source: PLAIN,
          target: ENC,
          targetEncrypted: true,
          newSdId: NEW_ID,
          onEvent: () => {
            if (++copied === 2) throw new Error('simulated crash');
          },
        })
      ).rejects.toThrow('simulated crash');
      expect(r.raw.files.has(`${ENC}/SD_ID`)).toBe(false);

      // a crash leaves the source frozen so the resume sees the same target
      await r.fs.writeFile(
        `${PLAIN}/${MIGRATED_TO_FILE}`,
        bytes(JSON.stringify({ version: 1, targetSdId: NEW_ID, direction: 'encrypt', at: 1 }))
      );
      await r.transcoder.transcode({
        source: PLAIN,
        target: ENC,
        targetEncrypted: true,
        newSdId: NEW_ID,
      });

      expect(text(await r.fs.readFile(`${ENC}/SD_ID`))).toBe(NEW_ID);
      for (const [rel, body] of Object.entries(content)) {
        expect(text(await r.fs.readFile(`${ENC}/${rel}`))).toBe(body);
      }
    });

    it('unfreezes the source when the copy fails cleanly', async () => {
      const r = rig();
      await seedPlain(r);
      r.registry.registerUnlocked(ENC, crypto.randomBytes(16), crypto.randomBytes(32));

      await expect(
        r.transcoder.transcode({
          source: PLAIN,
          target: ENC,
          targetEncrypted: true,
          newSdId: NEW_ID,
          onEvent: () => {
            throw new Error('disk full');
          },
        })
      ).rejects.toThrow('disk full');
      // handled errors roll the freeze back; only a hard crash leaves MIGRATED_TO behind
      expect(r.raw.files.has(`${PLAIN}/${MIGRATED_TO_FILE}`)).toBe(false);
    });

    it('refuses a source already migrated to a different target', async () => {
      const r = rig();
      await seedPlain(r);
      r.registry.registerUnlocked(ENC, crypto.randomBytes(16), crypto.randomBytes(32));
      await r.fs.writeFile(
        `${PLAIN}/${MIGRATED_TO_FILE}`,
        bytes(
          JSON.stringify({ version: 1, targetSdId: 'someoneelse', direction: 'encrypt', at: 1 })
        )
      );

      await expect(
        r.transcoder.transcode({
          source: PLAIN,
          target: ENC,
          targetEncrypted: true,
          newSdId: NEW_ID,
        })
      ).rejects.toBeInstanceOf(SdAlreadyMigratedError);
    });

    it('refuses to overwrite a target that is already an SD', async () => {
      const r = rig();
      await seedPlain(r);
      r.registry.registerUnlocked(ENC, crypto.randomBytes(16), crypto.randomBytes(32));
      await r.fs.writeFile(`${ENC}/SD_ID`, bytes('existing'));

      await expect(
        r.transcoder.transcode({
          source: PLAIN,
          target: ENC,
          targetEncrypted: true,
          newSdId: NEW_ID,
        })
      ).rejects.toThrow(/already/i);
    });
  });

  describe('concurrent writer', () => {
    it('re-copies a file another instance appended to while copying', async () => {
      const r = rig();
      await seedPlain(r);
      r.registry.registerUnlocked(ENC, crypto.randomBytes(16), crypto.randomBytes(32));
      let injected = false;

      const result = await r.transcoder.transcode({
        source: PLAIN,
        target: ENC,
        targetEncrypted: true,
        newSdId: NEW_ID,
        onEvent: async (e) => {
          if (e.type === 'verify-start' && !injected) {
            injected = true;
            const p = `${PLAIN}/notes/n1/logs/i1_1.crdtlog`;
            await r.fs.writeFile(p, bytes(content['notes/n1/logs/i1_1.crdtlog'] + 'LATE'));
          }
        },
      });

      expect(result.passes).toBeGreaterThan(1);
      expect(text(await r.fs.readFile(`${ENC}/notes/n1/logs/i1_1.crdtlog`))).toBe(
        content['notes/n1/logs/i1_1.crdtlog'] + 'LATE'
      );
    });

    it('fails verification (and unfreezes) if the source never settles', async () => {
      const r = rig();
      await seedPlain(r);
      r.registry.registerUnlocked(ENC, crypto.randomBytes(16), crypto.randomBytes(32));
      let n = 0;

      await expect(
        r.transcoder.transcode({
          source: PLAIN,
          target: ENC,
          targetEncrypted: true,
          newSdId: NEW_ID,
          onEvent: async (e) => {
            if (e.type === 'verify-start') {
              await r.fs.writeFile(`${PLAIN}/activity/inst.log`, bytes(`change ${++n}`));
            }
          },
        })
      ).rejects.toBeInstanceOf(TranscodeVerificationError);
      expect(r.raw.files.has(`${ENC}/SD_ID`)).toBe(false);
      expect(r.raw.files.has(`${PLAIN}/${MIGRATED_TO_FILE}`)).toBe(false);
    });
  });
});
