/**
 * I1: `notecove link --config <file>` orchestration isolation (Phase I, multi-SD
 * support).
 *
 * Exercises the new `runConfigSdEntry` (the per-SD-entry runner `runLinkFromConfig` calls
 * once per `LinkConfigFile` entry) directly, proving two isolation properties demanded by
 * I2's task body:
 *
 *  - per-SD: one SD entry failing to even set up (e.g. an encrypted root with no secret
 *    available) must not prevent any OTHER SD entry in the same `--config` file from
 *    starting.
 *  - per-destination: one destination within a single SD entry failing to build must not
 *    prevent a SIBLING destination in that same entry from starting.
 *
 * Uses real temp directories/sqlite dbs (same convention as link-local-target.test.ts's
 * D5 coverage) rather than mocked Transports — the failures under test here happen
 * during *setup* (SD unlock, db open), before any Transport even exists, so there is
 * nothing meaningful to mock at that layer.
 */

import * as fsSync from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { NodeFileSystemAdapter } from '../../sync/node-fs-adapter';
import type { SdKeyResolutionIo } from '../../sync/sd-key-resolution';
import { runConfigSdEntry } from '../link';
import type { LinkConfigSdEntry } from '../../sync/link-config';

function mkTempDir(label: string): string {
  return fsSync.mkdtempSync(path.join(os.tmpdir(), `nc-link-config-orch-${label}-`));
}

function noninteractiveIo(): SdKeyResolutionIo {
  return {
    readStdinLine: () => Promise.resolve(''),
    env: {},
    isTTY: false,
    promptHidden: () => Promise.resolve(''),
    confirm: () => Promise.resolve(false),
  };
}

async function cleanup(
  result: {
    sessions: { stop(): Promise<void> }[];
    dbs: { close(): void }[];
    activityWatcher: { close(): void };
  } | null
): Promise<void> {
  if (!result) return;
  await Promise.all(result.sessions.map((s) => s.stop()));
  result.activityWatcher.close();
  for (const db of result.dbs) db.close();
}

describe('I1: runConfigSdEntry isolation', () => {
  it('starts an SD entry whose sibling entry failed to unlock (encrypted, no secret available)', async () => {
    const goodRoot = mkTempDir('good-root');
    const goodLocalTarget = mkTempDir('good-local-target');
    const encryptedRoot = mkTempDir('encrypted-root');
    // Flags this root as encrypted (SD_VERSION=2) without any real key material — just
    // enough for `isEncryptedSd`/`openSd` to require a secret, which this test never
    // supplies, so setup for this entry fails deterministically.
    fsSync.writeFileSync(path.join(encryptedRoot, 'SD_VERSION'), '2');
    const encryptedLocalTarget = mkTempDir('encrypted-local-target');

    const disk = new NodeFileSystemAdapter();
    const io = noninteractiveIo();

    const goodEntry: LinkConfigSdEntry = {
      sdId: 'sd-good',
      root: goodRoot,
      dbPath: path.join(goodRoot, 'link.sqlite'),
      secretEnvVar: undefined,
      destinations: [
        { type: 'local', path: goodLocalTarget, dbPath: path.join(goodRoot, 'local-b.sqlite') },
      ],
    };
    const encryptedEntry: LinkConfigSdEntry = {
      sdId: 'sd-encrypted',
      root: encryptedRoot,
      dbPath: path.join(encryptedRoot, 'link.sqlite'),
      secretEnvVar: undefined,
      destinations: [
        {
          type: 'local',
          path: encryptedLocalTarget,
          dbPath: path.join(encryptedRoot, 'local-b.sqlite'),
        },
      ],
    };

    try {
      const [goodResult, encryptedResult] = await Promise.all([
        runConfigSdEntry(goodEntry, {
          disk,
          io,
          keystore: null,
          sshArgs: [],
          onEvent: () => undefined,
        }),
        runConfigSdEntry(encryptedEntry, {
          disk,
          io,
          keystore: null,
          sshArgs: [],
          onEvent: () => undefined,
        }),
      ]);

      expect(encryptedResult).toBeNull();
      expect(goodResult).not.toBeNull();
      expect(goodResult!.sessions).toHaveLength(1);

      await cleanup(goodResult);
      await cleanup(encryptedResult);
    } finally {
      for (const dir of [goodRoot, goodLocalTarget, encryptedRoot, encryptedLocalTarget]) {
        fsSync.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('starts a destination whose sibling destination in the same SD entry failed to build', async () => {
    const root = mkTempDir('root');
    const okTarget = mkTempDir('ok-target');
    // A regular FILE sitting where a directory needs to be created — makes
    // `fs.mkdirSync(path.dirname(dbPath), { recursive: true })` fail with ENOTDIR for
    // this one destination's own identity db, without touching the SD root's unlock
    // path at all (this is a per-destination, not per-SD, failure).
    const blockerFile = path.join(root, 'blocker-file');
    fsSync.writeFileSync(blockerFile, 'not a directory');
    const badDbPath = path.join(blockerFile, 'sub', 'db.sqlite');
    const badTarget = mkTempDir('bad-target');

    const disk = new NodeFileSystemAdapter();
    const io = noninteractiveIo();

    const entry: LinkConfigSdEntry = {
      sdId: 'sd-1',
      root,
      dbPath: path.join(root, 'link.sqlite'),
      secretEnvVar: undefined,
      destinations: [
        { type: 'local', path: okTarget, dbPath: path.join(root, 'ok-local-b.sqlite') },
        { type: 'local', path: badTarget, dbPath: badDbPath },
      ],
    };

    try {
      const result = await runConfigSdEntry(entry, {
        disk,
        io,
        keystore: null,
        sshArgs: [],
        onEvent: () => undefined,
      });

      expect(result).not.toBeNull();
      // Only the surviving destination started a session — the broken one was skipped,
      // not allowed to take the whole entry down with it.
      expect(result!.sessions).toHaveLength(1);

      await cleanup(result);
    } finally {
      for (const dir of [root, okTarget, badTarget]) {
        fsSync.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});
