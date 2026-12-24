/**
 * Ordering of CRDT log files relative to a vector clock entry.
 *
 * Log file names are `{profileId}.{instanceId}.{timestamp}.crdtlog[.zst]` (older formats use `_`).
 * Because the name starts with the profile id, comparing whole names lexically does not order
 * files by age when one instance id appears under two profile ids (e.g. a copied or restored
 * profile): a newer file can sort below the one the clock points at and be skipped forever.
 * Always order by the embedded timestamp.
 */

/** Extract the creation timestamp from a log file name, or null if it has none. */
export function parseLogFileTimestamp(filename: string): number | null {
  const match = filename.match(/[._](\d+)\.crdtlog(?:\.zst)?$/);
  const digits = match?.[1];
  return digits === undefined ? null : parseInt(digits, 10);
}

/**
 * Has the file called `filename` already been fully accounted for by a vector clock entry that
 * points at `clockFile` (a different file of the same instance)?
 *
 * True only when `filename` is older than `clockFile`. If either name has no parsable timestamp
 * this returns false, so the file is (idempotently) re-applied rather than risking a skip.
 */
export function isLogFileCoveredByClock(filename: string, clockFile: string): boolean {
  const fileTimestamp = parseLogFileTimestamp(filename);
  const clockTimestamp = parseLogFileTimestamp(clockFile);
  if (fileTimestamp === null || clockTimestamp === null) return false;
  if (fileTimestamp !== clockTimestamp) return fileTimestamp < clockTimestamp;
  return filename <= clockFile;
}
