/**
 * Assembles a {@link SyncAgentBridge} for one SD from CLI-level inputs: unlocking the SD
 * (if encrypted) and opening its local watermark/identity sqlite db. Split out from the
 * `sync-agent` command itself so it can be exercised in tests without going through real
 * process stdin/stdout.
 */

import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { FileSystemAdapter } from '@notecove/shared';
import { isEncryptedSd, openSd } from './sd-unlock';
import {
  resolveSdSecret,
  type SdKeyResolutionIo,
  type SdSecretOptions,
  type KeystoreProvider,
} from './sd-key-resolution';
import { LinkWatermarkRepository } from './link-watermark-repository';
import { LinkSentOffsetRepository } from './link-sent-offset-repository';
import { getOrCreateInstanceId } from './sync-agent-identity';
import { SyncAgentBridge } from './sync-agent-bridge';

export interface SyncAgentSetupOptions {
  root: string;
  sdId: string;
  dbPath: string;
  secretOptions: SdSecretOptions;
  io: SdKeyResolutionIo;
  keystore?: KeystoreProvider | null;
  /** Raw disk adapter. Defaults to a real `NodeFileSystemAdapter`; injectable for tests. */
  disk: FileSystemAdapter;
}

export interface SyncAgentSetupResult {
  bridge: SyncAgentBridge;
  instanceId: string;
  db: InstanceType<typeof Database>;
  /**
   * Builds another bridge for the same local SD(s), sharing `instanceId`/watermarks/
   * sent-offsets with `bridge` but with its own independent peer-handshake state.
   * `notecove link --ssh host1 --ssh host2 ...` needs one bridge per remote — a shared
   * bridge's single `peerInstanceId` field would have each remote's handshake stomp on
   * the others'.
   */
  createBridge: () => SyncAgentBridge;
}

export async function setupSyncAgent(
  options: SyncAgentSetupOptions
): Promise<SyncAgentSetupResult> {
  const { disk } = options;

  const encrypted = await isEncryptedSd(disk, options.root);
  const secret = encrypted
    ? await resolveSdSecret(options.sdId, options.secretOptions, options.io, options.keystore)
    : null;
  const opened = await openSd(disk, options.root, secret);

  fs.mkdirSync(path.dirname(options.dbPath), { recursive: true });
  const db = new Database(options.dbPath);
  const watermarks = new LinkWatermarkRepository(db);
  const sentOffsets = new LinkSentOffsetRepository(db);
  const instanceId = getOrCreateInstanceId(db);

  const sds = new Map([
    [options.sdId, { root: options.root, physicalFs: disk, logicalFs: opened.fs }],
  ]);
  const createBridge = (): SyncAgentBridge =>
    new SyncAgentBridge({ instanceId, sds, watermarks, sentOffsets });
  const bridge = createBridge();

  return { bridge, instanceId, db, createBridge };
}
