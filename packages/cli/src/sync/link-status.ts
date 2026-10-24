/**
 * `notecove link --status` — a lightweight, read-only inspection surface for diagnosing a
 * sync-link without re-running tests or trawling logs (Phase C9). Reads the local
 * watermark db and probes SD key state; never connects to any remote.
 *
 * Keyed per-SD (one report per `--sd-id`, matching the rest of `link.ts`'s single-SD
 * flag surface today) and per-destination (one row per peer in `destinations`, so a
 * future multi-SD `--config` surface (Phase I) can call this once per configured SD
 * without restructuring).
 *
 * Security constraint (C9, verbatim from the task body): must never log or expose the
 * passphrase, recovery key, or derived content key in any status output or log line.
 * {@link SdKeyStatus} only ever carries `state`/`source` — never the resolved secret
 * itself, by construction (see `resolveSdSecret`'s `ResolvedSdSecret.secret` field, which
 * is deliberately not read here).
 */

import type Database from 'better-sqlite3';
import type { FileSystemAdapter } from '@notecove/shared';
import { isEncryptedSd } from './sd-unlock';
import {
  resolveSdSecret,
  type SdKeyResolutionIo,
  type SdSecretOptions,
  type SdSecretSource,
  type KeystoreProvider,
} from './sd-key-resolution';
import { LinkWatermarkRepository } from './link-watermark-repository';

export interface SdKeyStatus {
  state: 'unencrypted' | 'awaiting-secret' | 'unlocked';
  source?: SdSecretSource;
}

export interface SdDestinationStatus {
  peerInstanceId: string;
  activitySeq: number;
  deletionSeq: number;
  updatedAt: number;
}

export interface SdStatusReport {
  sdId: string;
  key: SdKeyStatus;
  destinations: SdDestinationStatus[];
}

export interface BuildLinkStatusReportOptions {
  disk: FileSystemAdapter;
  root: string;
  sdId: string;
  db: InstanceType<typeof Database>;
  secretOptions: SdSecretOptions;
  io: SdKeyResolutionIo;
  keystore?: KeystoreProvider | null;
}

export async function buildLinkStatusReport(
  options: BuildLinkStatusReportOptions
): Promise<SdStatusReport> {
  const encrypted = await isEncryptedSd(options.disk, options.root);
  const key = encrypted ? await probeKeyStatus(options) : { state: 'unencrypted' as const };

  const watermarks = new LinkWatermarkRepository(options.db);
  const destinations: SdDestinationStatus[] = watermarks
    .getAllWatermarksForSd(options.sdId)
    .map((w) => ({
      peerInstanceId: w.peerInstanceId,
      activitySeq: w.activitySeq,
      deletionSeq: w.deletionSeq,
      updatedAt: w.updatedAt,
    }));

  return { sdId: options.sdId, key, destinations };
}

/**
 * Resolves key state without ever blocking on a TTY prompt — a status probe forces
 * `isTTY: false` regardless of the real terminal, so an SD that would need an
 * interactive prompt is reported as `awaiting-secret` instead of hanging.
 */
async function probeKeyStatus(options: BuildLinkStatusReportOptions): Promise<SdKeyStatus> {
  const nonInteractiveIo: SdKeyResolutionIo = { ...options.io, isTTY: false };
  const resolved = await resolveSdSecret(
    options.sdId,
    options.secretOptions,
    nonInteractiveIo,
    options.keystore
  );
  return resolved ? { state: 'unlocked', source: resolved.source } : { state: 'awaiting-secret' };
}
