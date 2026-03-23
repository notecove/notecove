/**
 * Version Utility
 *
 * Semver comparison and changelog filtering utilities for the What's New dialog.
 */

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  content: string;
}

/**
 * Returns true if version `a` is strictly greater than version `b`.
 * Compares major.minor.patch numerically.
 */
export function isVersionGreaterThan(a: string, b: string): boolean {
  const parse = (v: string): [number, number, number] => {
    const parts = v.split('.').map(Number);
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
  };

  const [aMaj, aMin, aPatch] = parse(a);
  const [bMaj, bMin, bPatch] = parse(b);

  if (aMaj !== bMaj) return aMaj > bMaj;
  if (aMin !== bMin) return aMin > bMin;
  return aPatch > bPatch;
}

/**
 * Returns changelog entries with versions strictly greater than `lastVersion`,
 * preserving descending order (newest first).
 */
export function getChangelogsSince(
  changelogs: ChangelogEntry[],
  lastVersion: string
): ChangelogEntry[] {
  return changelogs.filter((entry) => isVersionGreaterThan(entry.version, lastVersion));
}
