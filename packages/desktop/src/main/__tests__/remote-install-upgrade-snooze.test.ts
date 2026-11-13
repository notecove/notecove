/**
 * Tests for remote install upgrade-nag snooze state helpers.
 *
 * shouldNagAboutRemoteInstallUpgrade: returns true if we haven't snoozed in the last 24h
 * recordRemoteInstallUpgradeSnoozed: saves the current timestamp for the given entry id
 */

import {
  shouldNagAboutRemoteInstallUpgrade,
  recordRemoteInstallUpgradeSnoozed,
  REMOTE_INSTALL_UPGRADE_SNOOZE_COOLDOWN_MS,
} from '../remote-install-upgrade-snooze';

const ENTRY_ID = 'test-entry-id-abc123';
const OTHER_ENTRY_ID = 'other-entry-id-xyz789';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

describe('shouldNagAboutRemoteInstallUpgrade', () => {
  it('returns true when no snooze has been recorded for the entry', () => {
    expect(shouldNagAboutRemoteInstallUpgrade(ENTRY_ID, {})).toBe(true);
  });

  it('returns true when remoteInstallUpgradeSnoozes is undefined', () => {
    expect(shouldNagAboutRemoteInstallUpgrade(ENTRY_ID, undefined)).toBe(true);
  });

  it('returns false when snoozed less than 24 hours ago', () => {
    const recentTimestamp = Date.now() - TWENTY_FOUR_HOURS_MS + 60_000; // 1 minute before the boundary
    const snoozes = { [ENTRY_ID]: recentTimestamp };
    expect(shouldNagAboutRemoteInstallUpgrade(ENTRY_ID, snoozes)).toBe(false);
  });

  it('returns true when snoozed more than 24 hours ago', () => {
    const oldTimestamp = Date.now() - TWENTY_FOUR_HOURS_MS - 60_000; // 1 minute past the boundary
    const snoozes = { [ENTRY_ID]: oldTimestamp };
    expect(shouldNagAboutRemoteInstallUpgrade(ENTRY_ID, snoozes)).toBe(true);
  });

  it('returns true exactly at the 24-hour boundary', () => {
    const exactTimestamp = Date.now() - TWENTY_FOUR_HOURS_MS;
    const snoozes = { [ENTRY_ID]: exactTimestamp };
    expect(shouldNagAboutRemoteInstallUpgrade(ENTRY_ID, snoozes)).toBe(true);
  });

  it('does not mix up different entry IDs', () => {
    const recentTimestamp = Date.now() - 1000;
    const snoozes = { [OTHER_ENTRY_ID]: recentTimestamp };
    // OTHER_ENTRY_ID is snoozed recently, but ENTRY_ID has not been snoozed
    expect(shouldNagAboutRemoteInstallUpgrade(ENTRY_ID, snoozes)).toBe(true);
    expect(shouldNagAboutRemoteInstallUpgrade(OTHER_ENTRY_ID, snoozes)).toBe(false);
  });

  it('exports REMOTE_INSTALL_UPGRADE_SNOOZE_COOLDOWN_MS equal to 24 hours', () => {
    expect(REMOTE_INSTALL_UPGRADE_SNOOZE_COOLDOWN_MS).toBe(TWENTY_FOUR_HOURS_MS);
  });
});

describe('recordRemoteInstallUpgradeSnoozed', () => {
  it('adds a timestamp for the entry when snoozes record is empty', () => {
    const before = Date.now();
    const result = recordRemoteInstallUpgradeSnoozed(ENTRY_ID, {});
    const after = Date.now();
    expect(result[ENTRY_ID]).toBeGreaterThanOrEqual(before);
    expect(result[ENTRY_ID]).toBeLessThanOrEqual(after);
  });

  it('adds a timestamp for the entry when snoozes record is undefined', () => {
    const before = Date.now();
    const result = recordRemoteInstallUpgradeSnoozed(ENTRY_ID, undefined);
    const after = Date.now();
    expect(result[ENTRY_ID]).toBeGreaterThanOrEqual(before);
    expect(result[ENTRY_ID]).toBeLessThanOrEqual(after);
  });

  it('updates an existing timestamp for the entry', () => {
    const oldTimestamp = Date.now() - TWENTY_FOUR_HOURS_MS - 1000;
    const snoozes = { [ENTRY_ID]: oldTimestamp };
    const before = Date.now();
    const result = recordRemoteInstallUpgradeSnoozed(ENTRY_ID, snoozes);
    const after = Date.now();
    expect(result[ENTRY_ID]).toBeGreaterThanOrEqual(before);
    expect(result[ENTRY_ID]).toBeLessThanOrEqual(after);
  });

  it('preserves timestamps for other entries', () => {
    const otherTimestamp = Date.now() - 1000;
    const snoozes = { [OTHER_ENTRY_ID]: otherTimestamp };
    const result = recordRemoteInstallUpgradeSnoozed(ENTRY_ID, snoozes);
    expect(result[OTHER_ENTRY_ID]).toBe(otherTimestamp);
    expect(result[ENTRY_ID]).toBeDefined();
  });

  it('does not mutate the input record', () => {
    const snoozes = { [OTHER_ENTRY_ID]: Date.now() };
    const original = { ...snoozes };
    recordRemoteInstallUpgradeSnoozed(ENTRY_ID, snoozes);
    expect(snoozes).toEqual(original);
  });
});
