/**
 * Tests for the remote-install registry pure helpers.
 *
 * listRemoteInstalls: normalizes undefined to an empty array
 * upsertRemoteInstall: adds a new record, or replaces an existing one matched by id
 * removeRemoteInstall: removes a record matched by id
 */

import {
  listRemoteInstalls,
  upsertRemoteInstall,
  removeRemoteInstall,
  type RemoteInstallRecord,
} from '../remote-install-registry';

function makeRecord(overrides: Partial<RemoteInstallRecord> = {}): RemoteInstallRecord {
  return {
    id: 'record-1',
    sshHost: 'example.com',
    kind: 'cli',
    lastDeployedVersion: '1.0.0',
    lastDeployedAt: 1000,
    ...overrides,
  } as RemoteInstallRecord;
}

describe('listRemoteInstalls', () => {
  it('returns an empty array when records is undefined', () => {
    expect(listRemoteInstalls(undefined)).toEqual([]);
  });

  it('returns the records array unchanged when defined', () => {
    const records = [makeRecord()];
    expect(listRemoteInstalls(records)).toEqual(records);
  });

  it('round-trips a headless record carrying a profile target', () => {
    const headless = makeRecord({ kind: 'headless', profile: { name: 'default' } });
    expect(listRemoteInstalls([headless])).toEqual([headless]);
  });
});

describe('upsertRemoteInstall', () => {
  it('adds a new record when records is undefined', () => {
    const record = makeRecord();
    expect(upsertRemoteInstall(undefined, record)).toEqual([record]);
  });

  it('adds a new record when no existing record matches the id', () => {
    const existing = makeRecord({ id: 'record-1' });
    const newRecord = makeRecord({ id: 'record-2', sshHost: 'other.example.com' });
    const result = upsertRemoteInstall([existing], newRecord);
    expect(result).toEqual([existing, newRecord]);
  });

  it('replaces the existing record matched by id, preserving position', () => {
    const first = makeRecord({ id: 'record-1', sshHost: 'first.example.com' });
    const second = makeRecord({ id: 'record-2', sshHost: 'second.example.com' });
    const updatedSecond = makeRecord({
      id: 'record-2',
      sshHost: 'second.example.com',
      lastDeployedVersion: '2.0.0',
      lastDeployedAt: 2000,
    });
    const result = upsertRemoteInstall([first, second], updatedSecond);
    expect(result).toEqual([first, updatedSecond]);
  });

  it('does not mutate the input array', () => {
    const existing = [makeRecord({ id: 'record-1' })];
    const original = [...existing];
    upsertRemoteInstall(existing, makeRecord({ id: 'record-2' }));
    expect(existing).toEqual(original);
  });
});

describe('removeRemoteInstall', () => {
  it('removes the record matched by id', () => {
    const first = makeRecord({ id: 'record-1' });
    const second = makeRecord({ id: 'record-2' });
    const result = removeRemoteInstall([first, second], 'record-1');
    expect(result).toEqual([second]);
  });

  it('returns an empty array when records is undefined', () => {
    expect(removeRemoteInstall(undefined, 'record-1')).toEqual([]);
  });

  it('is a no-op when no record matches the id', () => {
    const records = [makeRecord({ id: 'record-1' })];
    const result = removeRemoteInstall(records, 'nonexistent-id');
    expect(result).toEqual(records);
  });

  it('does not mutate the input array', () => {
    const records = [makeRecord({ id: 'record-1' }), makeRecord({ id: 'record-2' })];
    const original = [...records];
    removeRemoteInstall(records, 'record-1');
    expect(records).toEqual(original);
  });
});
