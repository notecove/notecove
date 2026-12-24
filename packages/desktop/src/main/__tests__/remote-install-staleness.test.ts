/**
 * Tests for the remote-install staleness computation used by the upgrade-nag flow.
 *
 * getStaleRemoteInstalls: which known remote installs are running an older version
 * than the current app, and are not currently snoozed.
 */

import { getStaleRemoteInstalls } from '../remote-install-staleness';
import type { RemoteInstallRecord } from '../remote-install-registry';

function cliRecord(overrides: Partial<RemoteInstallRecord> = {}): RemoteInstallRecord {
  return {
    id: 'entry-1',
    kind: 'cli',
    sshHost: 'example.com',
    lastDeployedVersion: '1.0.0',
    lastDeployedAt: Date.now(),
    ...overrides,
  } as RemoteInstallRecord;
}

describe('getStaleRemoteInstalls', () => {
  it('returns an empty array when there are no registry entries', () => {
    expect(getStaleRemoteInstalls(undefined, '1.1.0', {})).toEqual([]);
    expect(getStaleRemoteInstalls([], '1.1.0', {})).toEqual([]);
  });

  it('includes an entry whose lastDeployedVersion is older than the current version', () => {
    const entry = cliRecord({ lastDeployedVersion: '1.0.0' });
    expect(getStaleRemoteInstalls([entry], '1.1.0', {})).toEqual([entry]);
  });

  it('excludes an entry whose lastDeployedVersion matches the current version', () => {
    const entry = cliRecord({ lastDeployedVersion: '1.1.0' });
    expect(getStaleRemoteInstalls([entry], '1.1.0', {})).toEqual([]);
  });

  it('excludes an entry whose lastDeployedVersion is newer than the current version', () => {
    const entry = cliRecord({ lastDeployedVersion: '2.0.0' });
    expect(getStaleRemoteInstalls([entry], '1.1.0', {})).toEqual([]);
  });

  it('excludes a stale entry that is currently snoozed', () => {
    const entry = cliRecord({ id: 'entry-1', lastDeployedVersion: '1.0.0' });
    const snoozes = { 'entry-1': Date.now() };
    expect(getStaleRemoteInstalls([entry], '1.1.0', snoozes)).toEqual([]);
  });

  it('includes a stale entry whose snooze has expired', () => {
    const entry = cliRecord({ id: 'entry-1', lastDeployedVersion: '1.0.0' });
    const snoozes = { 'entry-1': Date.now() - 25 * 60 * 60 * 1000 }; // 25h ago, past 24h cooldown
    expect(getStaleRemoteInstalls([entry], '1.1.0', snoozes)).toEqual([entry]);
  });

  it('does not mix up snoozes between different entries', () => {
    const entryA = cliRecord({ id: 'entry-a', lastDeployedVersion: '1.0.0' });
    const entryB = cliRecord({ id: 'entry-b', lastDeployedVersion: '1.0.0' });
    const snoozes = { 'entry-a': Date.now() };
    expect(getStaleRemoteInstalls([entryA, entryB], '1.1.0', snoozes)).toEqual([entryB]);
  });

  it('treats a non-semver lastDeployedVersion as unknown and does not nag', () => {
    const entry = cliRecord({ lastDeployedVersion: 'dev-build-local' });
    expect(() => getStaleRemoteInstalls([entry], '1.1.0', {})).not.toThrow();
    expect(getStaleRemoteInstalls([entry], '1.1.0', {})).toEqual([]);
  });

  it('returns multiple stale, non-snoozed entries', () => {
    const entryA = cliRecord({ id: 'entry-a', lastDeployedVersion: '1.0.0' });
    const entryB = cliRecord({ id: 'entry-b', lastDeployedVersion: '0.9.0' });
    expect(getStaleRemoteInstalls([entryA, entryB], '1.1.0', {})).toEqual([entryA, entryB]);
  });
});
