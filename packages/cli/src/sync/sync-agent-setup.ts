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
import type { UnlockSecret } from '@notecove/shared/crypto/sd-key-material';
import {
  resolveSdSecret,
  type SdKeyResolutionIo,
  type SdSecretOptions,
  type KeystoreProvider,
} from '@notecove/shared';
import { isEncryptedSd, openSd } from './sd-unlock.js';
import { LinkWatermarkRepository } from './link-watermark-repository.js';
import { LinkSentOffsetRepository } from './link-sent-offset-repository.js';
import { getOrCreateInstanceId } from './sync-agent-identity.js';
import { SyncAgentBridge, type SyncAgentBridgeOptions } from './sync-agent-bridge.js';
import type { SyncLinkEvent } from './sync-link-event';

export interface SyncAgentSetupOptions {
  root: string;
  sdId: string;
  dbPath: string;
  secretOptions: SdSecretOptions;
  io: SdKeyResolutionIo;
  keystore?: KeystoreProvider | null;
  /** Raw disk adapter. Defaults to a real `NodeFileSystemAdapter`; injectable for tests. */
  disk: FileSystemAdapter;
  /** Forwarded to every bridge `createBridge()` produces — see `SyncAgentBridgeOptions.onEvent`. */
  onEvent?: (event: SyncLinkEvent) => void;
  /** Forwarded to every bridge `createBridge()` produces (gh#111 Phase 5) — see `SyncAgentBridgeOptions.onDiagnosticRequest`. */
  onDiagnosticRequest?: SyncAgentBridgeOptions['onDiagnosticRequest'];
}

export interface SyncAgentSetupResult {
  bridge: SyncAgentBridge;
  instanceId: string;
  db: InstanceType<typeof Database>;
  /**
   * The secret resolved to unlock `options.root`, or `null` for an unencrypted SD.
   * Exposed so a caller juggling a second local path for the same SD (e.g. `notecove
   * link --local <path>`) can reuse it with `openLocalFsSdPair` instead of resolving
   * (and potentially re-prompting for) a secret a second time.
   */
  secret: UnlockSecret | null;
  /**
   * Builds another bridge for the same local SD(s), sharing `instanceId`/watermarks/
   * sent-offsets with `bridge` but with its own independent peer-handshake state.
   * `notecove link --ssh host1 --ssh host2 ...` needs one bridge per remote — a shared
   * bridge's single `peerInstanceId` field would have each remote's handshake stomp on
   * the others'.
   *
   * `onEvent`, if given, overrides `SyncAgentSetupOptions.onEvent` for this bridge only
   * — `notecove link` uses this to tag each remote's events with its own host before
   * logging, which a single setup-wide callback couldn't do.
   */
  createBridge: (onEvent?: (event: SyncLinkEvent) => void) => SyncAgentBridge;
}

export async function setupSyncAgent(
  options: SyncAgentSetupOptions
): Promise<SyncAgentSetupResult> {
  const { disk } = options;

  const encrypted = await isEncryptedSd(disk, options.root);
  const resolved = encrypted
    ? await resolveSdSecret(options.sdId, options.secretOptions, options.io, options.keystore)
    : null;
  const opened = await openSd(disk, options.root, resolved?.secret ?? null);

  fs.mkdirSync(path.dirname(options.dbPath), { recursive: true });
  const db = new Database(options.dbPath);
  const watermarks = new LinkWatermarkRepository(db);
  const sentOffsets = new LinkSentOffsetRepository(db);
  const instanceId = getOrCreateInstanceId(db);

  const sds = new Map([
    [options.sdId, { root: options.root, physicalFs: disk, logicalFs: opened.fs }],
  ]);
  const createBridge = (onEvent?: (event: SyncLinkEvent) => void): SyncAgentBridge =>
    new SyncAgentBridge({
      instanceId,
      sds,
      watermarks,
      sentOffsets,
      onEvent: onEvent ?? options.onEvent,
      onDiagnosticRequest: options.onDiagnosticRequest,
    });
  const bridge = createBridge();

  return { bridge, instanceId, db, createBridge, secret: resolved?.secret ?? null };
}
