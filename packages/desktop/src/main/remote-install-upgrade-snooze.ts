/**
 * Remote Install Upgrade-Nag Snooze State
 *
 * Helpers for tracking per-registry-entry "Remind Me Later" snoozes of the
 * upgrade-nag prompt. State is stored in AppConfig.remoteInstallUpgradeSnoozes
 * as a map from registry-entry id to the timestamp (ms) when the user last
 * snoozed the nag for that entry.
 */

/** How long to suppress re-nagging after a "Remind Me Later" snooze */
export const REMOTE_INSTALL_UPGRADE_SNOOZE_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Returns true if we should nag about the upgrade for the given registry entry.
 * Nags if never snoozed, or if snoozed more than 24 hours ago.
 */
export function shouldNagAboutRemoteInstallUpgrade(
  entryId: string,
  snoozes: Record<string, number> | undefined
): boolean {
  if (!snoozes || snoozes[entryId] === undefined) {
    return true;
  }
  const elapsed = Date.now() - snoozes[entryId];
  return elapsed >= REMOTE_INSTALL_UPGRADE_SNOOZE_COOLDOWN_MS;
}

/**
 * Records that the user chose "Remind Me Later" for the given registry entry.
 * Returns a new snoozes object (does not mutate the input).
 */
export function recordRemoteInstallUpgradeSnoozed(
  entryId: string,
  snoozes: Record<string, number> | undefined
): Record<string, number> {
  return { ...(snoozes ?? {}), [entryId]: Date.now() };
}
