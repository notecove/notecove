/**
 * Remote Install Staleness
 *
 * Pure helper computing which known remote CLI/headless installs are running
 * an older version than the current app, and are not currently snoozed via
 * the "Remind Me Later" action. Used to drive the upgrade-nag prompt shown
 * at startup.
 */

import semver from 'semver';
import type { RemoteInstallRecord } from './remote-install-registry';
import { shouldNagAboutRemoteInstallUpgrade } from './remote-install-upgrade-snooze';

/**
 * Returns the subset of `records` whose lastDeployedVersion is older than
 * `currentVersion` and are not currently snoozed.
 *
 * A `lastDeployedVersion` that isn't a valid semver string (e.g. a dev/local
 * build tag) is treated as "unknown, don't nag" rather than thrown on —
 * `semver.gt()` throws on invalid input.
 */
export function getStaleRemoteInstalls(
  records: RemoteInstallRecord[] | undefined,
  currentVersion: string,
  snoozes: Record<string, number> | undefined
): RemoteInstallRecord[] {
  return (records ?? []).filter((record) => {
    if (!semver.valid(record.lastDeployedVersion)) return false;
    if (!semver.gt(currentVersion, record.lastDeployedVersion)) return false;
    return shouldNagAboutRemoteInstallUpgrade(record.id, snoozes);
  });
}
