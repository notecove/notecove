/**
 * Version Utility Tests
 *
 * Tests for version comparison and changelog filtering utilities.
 */

import { isVersionGreaterThan, getChangelogsSince } from '../version';
import type { ChangelogEntry } from '../version';

const makeEntry = (version: string): ChangelogEntry => ({
  version,
  date: '2026-01-01',
  title: `v${version}`,
  content: `## v${version} changes`,
});

describe('isVersionGreaterThan', () => {
  it('returns true when a is greater than b (patch)', () => {
    expect(isVersionGreaterThan('0.3.10', '0.3.9')).toBe(true);
  });

  it('returns true when a is greater than b (minor)', () => {
    expect(isVersionGreaterThan('0.4.0', '0.3.10')).toBe(true);
  });

  it('returns true when a is greater than b (major)', () => {
    expect(isVersionGreaterThan('1.0.0', '0.9.9')).toBe(true);
  });

  it('returns false when a equals b', () => {
    expect(isVersionGreaterThan('0.3.10', '0.3.10')).toBe(false);
  });

  it('returns false when a is less than b', () => {
    expect(isVersionGreaterThan('0.3.9', '0.3.10')).toBe(false);
  });

  it('handles multi-digit patch versions', () => {
    expect(isVersionGreaterThan('0.3.10', '0.3.9')).toBe(true);
    expect(isVersionGreaterThan('0.3.9', '0.3.10')).toBe(false);
  });
});

describe('getChangelogsSince', () => {
  const changelogs: ChangelogEntry[] = [
    makeEntry('0.3.10'),
    makeEntry('0.3.9'),
    makeEntry('0.3.8'),
    makeEntry('0.3.7'),
  ];

  it('returns all entries newer than lastVersion', () => {
    const result = getChangelogsSince(changelogs, '0.3.8');
    expect(result.map((e) => e.version)).toEqual(['0.3.10', '0.3.9']);
  });

  it('returns only the single newest entry when one version was skipped', () => {
    const result = getChangelogsSince(changelogs, '0.3.9');
    expect(result.map((e) => e.version)).toEqual(['0.3.10']);
  });

  it('returns all entries when lastVersion is very old', () => {
    const result = getChangelogsSince(changelogs, '0.1.0');
    expect(result.map((e) => e.version)).toEqual(['0.3.10', '0.3.9', '0.3.8', '0.3.7']);
  });

  it('returns empty array when lastVersion equals the latest', () => {
    const result = getChangelogsSince(changelogs, '0.3.10');
    expect(result).toHaveLength(0);
  });

  it('preserves descending order (newest first)', () => {
    const result = getChangelogsSince(changelogs, '0.3.7');
    expect(result[0]?.version).toBe('0.3.10');
    expect(result[result.length - 1]?.version).toBe('0.3.8');
  });

  it('returns empty array for empty changelogs input', () => {
    const result = getChangelogsSince([], '0.3.9');
    expect(result).toHaveLength(0);
  });
});
