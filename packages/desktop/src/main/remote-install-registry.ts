/**
 * Remote Install Registry
 *
 * Pure helpers for tracking known remote CLI/headless installs.
 * State is stored in AppConfig.remoteInstalls as an array of RemoteInstallRecord.
 */

import type { ProfileTarget } from '@notecove/cli/lib';

interface RemoteInstallRecordBase {
  /** Stable identifier for this record, generated when the install is first registered. */
  id: string;
  sshHost: string;
  sshOpts?: string;
  lastDeployedVersion: string;
  /** ms epoch */
  lastDeployedAt: number;
}

/**
 * A plain remote CLI binary install, with no associated daemon profile
 * (`installCliOnRemote` has no profile concept — it only provisions the `notecove` binary).
 */
export interface RemoteCliInstallRecord extends RemoteInstallRecordBase {
  kind: 'cli';
}

/** A remote headless daemon install, tied to a specific local-side profile. */
export interface RemoteHeadlessInstallRecord extends RemoteInstallRecordBase {
  kind: 'headless';
  profile: ProfileTarget;
}

export type RemoteInstallRecord = RemoteCliInstallRecord | RemoteHeadlessInstallRecord;

/**
 * Returns the list of known remote installs, normalizing undefined to an empty array.
 */
export function listRemoteInstalls(
  records: RemoteInstallRecord[] | undefined
): RemoteInstallRecord[] {
  return records ?? [];
}

/**
 * Adds a new record, or replaces the existing record matched by id in place.
 * Returns a new array (does not mutate the input).
 */
export function upsertRemoteInstall(
  records: RemoteInstallRecord[] | undefined,
  record: RemoteInstallRecord
): RemoteInstallRecord[] {
  const existing = records ?? [];
  const index = existing.findIndex((r) => r.id === record.id);
  if (index === -1) {
    return [...existing, record];
  }
  const result = [...existing];
  result[index] = record;
  return result;
}

/**
 * Removes the record matched by id. Returns a new array (does not mutate the input).
 */
export function removeRemoteInstall(
  records: RemoteInstallRecord[] | undefined,
  id: string
): RemoteInstallRecord[] {
  return (records ?? []).filter((r) => r.id !== id);
}
