#!/usr/bin/env node
/**
 * Generates two small, populated encrypted storage directories under
 * packages/ios/fixtures/encrypted-sd/ for the iOS gateway tests:
 *
 *   desktop-made/  written the way the desktop app writes an encrypted SD: the shared storage
 *                  classes (LogWriter, SnapshotWriter, ActivityLogger, DeletionLogger, media bytes)
 *                  over EncryptingFileSystemAdapter with a freshly created key set
 *                  (cheap Argon2id so Swift tests stay fast).
 *   admin-made/    the same content written as a plain SD, then converted with the real
 *                  `notecove-admin sd-encrypt` command (production Argon2id cost: 64 MiB / t=3).
 *
 * Neither is produced by launching the Electron app; "desktop" means "the same shared code path
 * the desktop app uses". Build first: `pnpm --filter @notecove/shared build` and
 * `pnpm --filter @notecove/admin-cli build`.
 *
 *   node packages/ios/scripts/gen-encrypted-sd-fixtures.mjs
 *
 * Content is deterministic; nonces, salts, key ids, SD ids and timestamps in file names are not.
 * Run `pnpm exec prettier --write packages/ios/fixtures/encrypted-sd/manifest.json packages/ios/fixtures/encrypted-sd/README.md` afterwards.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const shared = resolve(here, '../../shared/dist/esm');
const adminMain = resolve(here, '../../admin-cli/dist/index.js');
const out = resolve(here, '../fixtures/encrypted-sd');
const { NodeFileSystemAdapter } = await import(
  resolve(here, '../../admin-cli/dist/node-fs-adapter.js')
);

const imp = (p) => import(`${shared}/${p}`);
const { NodeCryptoProvider } = await imp('crypto/node-crypto-provider.js');
const { SdKeyMaterial, keyIdToBytes } = await imp('crypto/sd-key-material.js');
const { SdKeyRegistry } = await imp('crypto/sd-key-registry.js');
const { EncryptingFileSystemAdapter } = await imp('crypto/encrypting-fs-adapter.js');
const { SyncDirectoryStructure } = await imp('storage/sd-structure.js');
const { LogWriter } = await imp('storage/log-writer.js');
const { SnapshotWriter } = await imp('storage/snapshot-writer.js');
const { ActivityLogger } = await imp('storage/activity-logger.js');
const { DeletionLogger } = await imp('storage/deletion-logger.js');

const crypto = new NodeCryptoProvider();
const disk = new NodeFileSystemAdapter();
const PASSPHRASE = 'ios sd fixture passphrase';
const FIXTURE_ARGON2 = { memoryKiB: 1024, iterations: 1, parallelism: 1, length: 32 };
const text = (s) => new TextEncoder().encode(s);
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

const NOTE_ID = 'N0TEFIXTURE000000000000001';
const PROFILE = 'fixtureprofile';
const INSTANCE = 'fixtureinstance';
const MEDIA_ID = 'MEDIAFIXTURE0000000000000A';

/** Records written to the note log, in order */
const LOG_PAYLOADS = ['first update', 'second update, a bit longer', 'third'];
/** A 150 KiB media file so the blob path (several 64 KiB frames) is exercised */
const MEDIA = Buffer.alloc(150 * 1024);
for (let i = 0; i < MEDIA.length; i++) MEDIA[i] = (i * 17 + 3) & 0xff;

/** Populate an SD (plain or encrypted, decided by `fs`) with a small but representative tree */
async function populate(fs, root, encrypted) {
  const structure = new SyncDirectoryStructure(fs, { id: 'fixture', path: root, label: 'fixture' });
  await structure.initialize({ encrypted });
  await fs.writeFile(fs.joinPath(root, 'SD_ID'), text('00000000-fixture-sd-id'));
  await structure.initializeNote(NOTE_ID);
  const paths = structure.getNotePaths(NOTE_ID);

  const writer = new LogWriter(paths.logs, PROFILE, INSTANCE, fs);
  let seq = 1;
  for (const p of LOG_PAYLOADS) await writer.appendRecord(1_700_000_000_000 + seq, seq++, text(p));
  await writer.finalize();

  await SnapshotWriter.write(
    paths.snapshots,
    INSTANCE,
    [{ sequence: 3, offset: 0, file: 'unused.crdtlog' }],
    text('snapshot document state '.repeat(40)),
    fs,
    { profileId: PROFILE }
  );

  const activity = new ActivityLogger(fs, fs.joinPath(root, 'activity'));
  activity.setIds(PROFILE, INSTANCE);
  await activity.findOrCreateLogFile();
  await activity.initialize();
  await activity.recordNoteActivity(NOTE_ID, 3);

  const deletions = new DeletionLogger(fs, fs.joinPath(root, 'deleted'));
  deletions.setIds(PROFILE, INSTANCE);
  await deletions.initialize();
  await deletions.recordDeletionWithVectorClock('note', 'N0TEDELETED0000000000000Z', 1, {
    [INSTANCE]: 1,
  });

  await fs.mkdir(fs.joinPath(root, 'media'));
  await fs.writeFile(fs.joinPath(root, 'media', `${MEDIA_ID}.png`), MEDIA);
}

function walk(dir, base = dir) {
  const files = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files.push(...walk(p, base));
    else files.push(relative(base, p).split('\\').join('/'));
  }
  return files;
}

const KEEP_PLAIN = (rel) =>
  ['SD_ID', 'SD_VERSION', 'MIGRATED_TO'].includes(rel) || rel.startsWith('keys/');

/** Expected logical content of every non-allowlisted file, read through `fs` */
async function describeTree(fs, root) {
  const files = {};
  for (const rel of walk(root)) {
    if (KEEP_PLAIN(rel)) continue;
    const data = await fs.readFile(join(root, rel));
    files[rel] = { logicalSize: data.length, sha256: sha256(data) };
  }
  return files;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const manifest = {
  description:
    'Generated by packages/ios/scripts/gen-encrypted-sd-fixtures.mjs. Do not edit by hand.',
  passphrase: PASSPHRASE,
  noteId: NOTE_ID,
  mediaId: MEDIA_ID,
  logPayloads: LOG_PAYLOADS,
  mediaSha256: sha256(MEDIA),
  mediaSize: MEDIA.length,
};

// 1. desktop-made: written through the encrypting adapter
{
  const root = join(out, 'desktop-made');
  mkdirSync(root, { recursive: true });
  const material = new SdKeyMaterial(crypto, disk, root, { argon2Params: FIXTURE_ARGON2 });
  const created = await material.create({ passphrase: PASSPHRASE });
  const registry = new SdKeyRegistry();
  registry.registerUnlocked(root, keyIdToBytes(created.keyId), created.contentKey);
  const fs = new EncryptingFileSystemAdapter(disk, registry, crypto);
  await populate(fs, root, true);
  manifest.desktopMade = {
    keyId: created.keyId,
    recoveryKey: created.recoveryKey,
    argon2: FIXTURE_ARGON2,
    files: await describeTree(fs, root),
  };
}

// 2. admin-made: plain SD converted by the real admin CLI
{
  const plainRoot = join(out, '.plain-source');
  const target = join(out, 'admin-made');
  mkdirSync(plainRoot, { recursive: true });
  await populate(disk, plainRoot, false);
  const expected = await describeTree(disk, plainRoot);

  const run = spawnSync(
    'node',
    [adminMain, 'sd-encrypt', plainRoot, target, '--passphrase-stdin'],
    {
      input: PASSPHRASE + '\n',
      encoding: 'utf8',
    }
  );
  if (run.status !== 0) {
    console.error(run.error, run.stdout, run.stderr);
    throw new Error('notecove-admin sd-encrypt failed');
  }
  rmSync(plainRoot, { recursive: true, force: true });

  const keyInfo = JSON.parse(readFileSync(join(target, 'keys', 'KEYINFO'), 'utf8'));
  manifest.adminMade = {
    keyId: keyInfo.keyId,
    recoveryKey: null,
    argon2: 'production (64 MiB, t=3, p=1)',
    adminOutput: run.stdout.trim().split('\n').slice(-6),
    files: expected,
  };
  // The recovery key is printed once by the command; keep it so tests can use the recovery slot
  const m = /Recovery key[^\n]*\n(\S+)/.exec(run.stdout);
  manifest.adminMade.recoveryKey = m ? m[1] : null;
}

writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(
  join(out, 'README.md'),
  `# Encrypted SD fixtures

Generated by \`packages/ios/scripts/gen-encrypted-sd-fixtures.mjs\`. Do not edit by hand; see the script header.

| Directory | Made by | Passphrase | Argon2id |
| --- | --- | --- | --- |
| \`desktop-made/\` | shared storage classes over \`EncryptingFileSystemAdapter\` (the desktop write path) | \`${PASSPHRASE}\` | 1 MiB, t=1 (fast tests) |
| \`admin-made/\` | plain SD converted by \`notecove-admin sd-encrypt\` | \`${PASSPHRASE}\` | production (64 MiB, t=3) |

\`manifest.json\` lists, per file, the expected plaintext size and SHA-256. These are test data only.
`
);
console.log('Wrote fixtures to', out);
