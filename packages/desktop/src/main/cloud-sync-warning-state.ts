/**
 * Cloud Sync Warning State
 *
 * Helpers for tracking per-SD cloud sync warning dismissals.
 * State is stored in AppConfig.cloudSyncWarnings as a map from sdId to the
 * timestamp (ms) when the user last dismissed the warning.
 */

/** How long to suppress re-showing the warning after dismissal */
export const CLOUD_SYNC_WARNING_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Returns true if we should show the cloud sync warning for the given SD.
 * Shows if never dismissed, or if dismissed more than 7 days ago.
 */
export function shouldWarnAboutCloudSync(
  sdId: string,
  warnings: Record<string, number> | undefined
): boolean {
  if (!warnings || warnings[sdId] === undefined) {
    return true;
  }
  const elapsed = Date.now() - warnings[sdId];
  return elapsed >= CLOUD_SYNC_WARNING_COOLDOWN_MS;
}

/**
 * Records that the user dismissed the cloud sync warning for the given SD.
 * Returns a new warnings object (does not mutate the input).
 */
export function recordCloudSyncWarningDismissed(
  sdId: string,
  warnings: Record<string, number> | undefined
): Record<string, number> {
  return { ...(warnings ?? {}), [sdId]: Date.now() };
}
