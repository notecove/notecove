/**
 * Benchmark: plaintext vs encrypting adapter on real disk I/O. Skipped unless
 * NC_BENCH=1, so it never runs in CI:
 *
 *   NC_BENCH=1 npx jest src/crypto/__tests__/encrypting-fs-adapter.bench.test.ts
 *
 * Scenarios (from the plan, step 1.5):
 *   (a) activity poll on a log with 100k entries: cold read, then warm polls
 *       (unchanged file), then a poll after one new entry
 *   (b) stat + append on a 10 MB .crdtlog
 */

import { mkdtempSync, rmSync } from 'node:fs';
import {
  appendFile,
  mkdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
  readdir,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { NodeCryptoProvider } from '../node-crypto-provider';
import { SdKeyRegistry } from '../sd-key-registry';
import { EncryptingFileSystemAdapter } from '../encrypting-fs-adapter';
import { createHeader, deriveFileKey, encodeFrame, encodeHeader } from '../nce1';
import type { FileSystemAdapter, FileStats } from '../../storage/types';

const run = process.env['NC_BENCH'] ? describe : describe.skip;
const crypto = new NodeCryptoProvider();

class DiskFs implements FileSystemAdapter {
  async exists(p: string): Promise<boolean> {
    return stat(p).then(
      () => true,
      () => false
    );
  }
  async mkdir(p: string): Promise<void> {
    await mkdir(p, { recursive: true });
  }
  async readFile(p: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(p));
  }
  async writeFile(p: string, d: Uint8Array): Promise<void> {
    await writeFile(p, d);
  }
  async appendFile(p: string, d: Uint8Array): Promise<void> {
    await appendFile(p, d);
  }
  async deleteFile(p: string): Promise<void> {
    await unlink(p);
  }
  async listFiles(p: string): Promise<string[]> {
    return readdir(p);
  }
  joinPath(...s: string[]): string {
    return join(...s);
  }
  basename(p: string): string {
    return basename(p);
  }
  async stat(p: string): Promise<FileStats> {
    const s = await stat(p);
    return { size: s.size, mtimeMs: s.mtimeMs, ctimeMs: s.ctimeMs, isDirectory: s.isDirectory() };
  }
  async rename(a: string, b: string): Promise<void> {
    await rename(a, b);
  }
}

async function time<T>(fn: () => Promise<T>, repeat = 1): Promise<number> {
  const start = process.hrtime.bigint();
  for (let i = 0; i < repeat; i++) await fn();
  return Number(process.hrtime.bigint() - start) / 1e6 / repeat;
}

run('encrypting adapter benchmark', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'nc-bench-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function adapters(sdPath: string): {
    plain: FileSystemAdapter;
    enc: EncryptingFileSystemAdapter;
    keyId: Uint8Array;
    contentKey: Uint8Array;
  } {
    const registry = new SdKeyRegistry();
    const keyId = crypto.randomBytes(16);
    const contentKey = crypto.randomBytes(32);
    registry.registerUnlocked(sdPath, keyId, contentKey);
    return {
      plain: new DiskFs(),
      enc: new EncryptingFileSystemAdapter(new DiskFs(), registry, crypto),
      keyId,
      contentKey,
    };
  }

  /** Write a log of `frames` entries straight to disk in the real format (avoids n disk appends). */
  async function seedEncrypted(
    path: string,
    keyId: Uint8Array,
    contentKey: Uint8Array,
    frames: number,
    entryBytes: number
  ): Promise<void> {
    const header = createHeader(crypto, keyId);
    const fileKey = deriveFileKey(crypto, contentKey, header);
    const chunks: Uint8Array[] = [encodeHeader(header)];
    const entry = new Uint8Array(entryBytes).fill(0x61);
    for (let i = 0; i < frames; i++) chunks.push(encodeFrame(crypto, fileKey, header, entry));
    await writeFile(path, Buffer.concat(chunks));
  }

  it('reports numbers', async () => {
    const sd = join(dir, 'sd');
    await mkdir(sd, { recursive: true });
    const { plain, enc, keyId, contentKey } = adapters(sd);
    const rows: string[] = [];
    const report = (name: string, p: number, e: number): void => {
      rows.push(
        `${name.padEnd(46)} plain ${p.toFixed(2).padStart(9)} ms   enc ${e.toFixed(2).padStart(9)} ms`
      );
    };

    // (a) activity poll: 100k lines of ~40 bytes
    const lines = 100_000;
    const lineBytes = 40;
    await writeFile(join(sd, 'a-plain.log'), Buffer.alloc(lines * lineBytes, 0x61));
    await seedEncrypted(join(sd, 'a-enc.log'), keyId, contentKey, lines, lineBytes);

    report(
      'activity: cold stat+read (100k entries)',
      await time(async () => {
        await plain.stat(join(sd, 'a-plain.log'));
        await plain.readFile(join(sd, 'a-plain.log'));
      }),
      await time(async () => {
        await enc.stat(join(sd, 'a-enc.log'));
        await enc.readFile(join(sd, 'a-enc.log'));
      })
    );
    report(
      'activity: warm poll, unchanged (stat only)',
      await time(() => plain.stat(join(sd, 'a-plain.log')), 50),
      await time(() => enc.stat(join(sd, 'a-enc.log')), 50)
    );
    report(
      'activity: append 1 entry then poll (stat+read)',
      await time(async () => {
        await plain.appendFile(join(sd, 'a-plain.log'), new Uint8Array(lineBytes).fill(0x62));
        await plain.stat(join(sd, 'a-plain.log'));
        await plain.readFile(join(sd, 'a-plain.log'));
      }, 10),
      await time(async () => {
        await enc.appendFile(join(sd, 'a-enc.log'), new Uint8Array(lineBytes).fill(0x62));
        await enc.stat(join(sd, 'a-enc.log'));
        await enc.readFile(join(sd, 'a-enc.log'));
      }, 10)
    );

    // (b) 10 MB crdtlog: 10k records of 1 KiB
    await writeFile(join(sd, 'b-plain.crdtlog'), Buffer.alloc(10 * 1024 * 1024, 0x63));
    await seedEncrypted(join(sd, 'b-enc.crdtlog'), keyId, contentKey, 10 * 1024, 1024);
    report(
      'crdtlog 10MB: cold stat',
      await time(() => plain.stat(join(sd, 'b-plain.crdtlog'))),
      await time(() => enc.stat(join(sd, 'b-enc.crdtlog')))
    );
    report(
      'crdtlog 10MB: stat (warm)',
      await time(() => plain.stat(join(sd, 'b-plain.crdtlog')), 50),
      await time(() => enc.stat(join(sd, 'b-enc.crdtlog')), 50)
    );
    report(
      'crdtlog 10MB: append 1 KiB record + stat (warm)',
      await time(async () => {
        await plain.appendFile(join(sd, 'b-plain.crdtlog'), new Uint8Array(1024).fill(1));
        await plain.stat(join(sd, 'b-plain.crdtlog'));
      }, 50),
      await time(async () => {
        await enc.appendFile(join(sd, 'b-enc.crdtlog'), new Uint8Array(1024).fill(1));
        await enc.stat(join(sd, 'b-enc.crdtlog'));
      }, 50)
    );

    console.log(`\nBENCHMARK RESULTS\n${rows.join('\n')}\n`);
    expect(rows).toHaveLength(6);
  }, 600_000);
});
