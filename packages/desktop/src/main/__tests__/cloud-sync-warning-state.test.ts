/**
 * Tests for cloud sync warning state helpers.
 *
 * shouldWarnAboutCloudSync: returns true if we haven't warned in the last 7 days
 * recordCloudSyncWarningDismissed: saves the current timestamp for the given sdId
 */

import {
  shouldWarnAboutCloudSync,
  recordCloudSyncWarningDismissed,
  CLOUD_SYNC_WARNING_COOLDOWN_MS,
} from '../cloud-sync-warning-state';

const SD_ID = 'test-sd-id-abc123';
const OTHER_SD_ID = 'other-sd-id-xyz789';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

describe('shouldWarnAboutCloudSync', () => {
  it('returns true when no warning has been recorded for the SD', () => {
    expect(shouldWarnAboutCloudSync(SD_ID, {})).toBe(true);
  });

  it('returns true when cloudSyncWarnings is undefined', () => {
    expect(shouldWarnAboutCloudSync(SD_ID, undefined)).toBe(true);
  });

  it('returns false when warning was recorded less than 7 days ago', () => {
    const recentTimestamp = Date.now() - SEVEN_DAYS_MS + 60_000; // 1 minute before the boundary
    const warnings = { [SD_ID]: recentTimestamp };
    expect(shouldWarnAboutCloudSync(SD_ID, warnings)).toBe(false);
  });

  it('returns true when warning was recorded more than 7 days ago', () => {
    const oldTimestamp = Date.now() - SEVEN_DAYS_MS - 60_000; // 1 minute past the boundary
    const warnings = { [SD_ID]: oldTimestamp };
    expect(shouldWarnAboutCloudSync(SD_ID, warnings)).toBe(true);
  });

  it('returns true exactly at the 7-day boundary', () => {
    const exactTimestamp = Date.now() - SEVEN_DAYS_MS;
    const warnings = { [SD_ID]: exactTimestamp };
    expect(shouldWarnAboutCloudSync(SD_ID, warnings)).toBe(true);
  });

  it('does not mix up different SD IDs', () => {
    const recentTimestamp = Date.now() - 1000;
    const warnings = { [OTHER_SD_ID]: recentTimestamp };
    // OTHER_SD is warned recently, but SD_ID has not been warned
    expect(shouldWarnAboutCloudSync(SD_ID, warnings)).toBe(true);
    expect(shouldWarnAboutCloudSync(OTHER_SD_ID, warnings)).toBe(false);
  });

  it('exports CLOUD_SYNC_WARNING_COOLDOWN_MS equal to 7 days', () => {
    expect(CLOUD_SYNC_WARNING_COOLDOWN_MS).toBe(SEVEN_DAYS_MS);
  });
});

describe('recordCloudSyncWarningDismissed', () => {
  it('adds a timestamp for the SD when warnings record is empty', () => {
    const before = Date.now();
    const result = recordCloudSyncWarningDismissed(SD_ID, {});
    const after = Date.now();
    expect(result[SD_ID]).toBeGreaterThanOrEqual(before);
    expect(result[SD_ID]).toBeLessThanOrEqual(after);
  });

  it('adds a timestamp for the SD when warnings record is undefined', () => {
    const before = Date.now();
    const result = recordCloudSyncWarningDismissed(SD_ID, undefined);
    const after = Date.now();
    expect(result[SD_ID]).toBeGreaterThanOrEqual(before);
    expect(result[SD_ID]).toBeLessThanOrEqual(after);
  });

  it('updates an existing timestamp for the SD', () => {
    const oldTimestamp = Date.now() - SEVEN_DAYS_MS - 1000;
    const warnings = { [SD_ID]: oldTimestamp };
    const before = Date.now();
    const result = recordCloudSyncWarningDismissed(SD_ID, warnings);
    const after = Date.now();
    expect(result[SD_ID]).toBeGreaterThanOrEqual(before);
    expect(result[SD_ID]).toBeLessThanOrEqual(after);
  });

  it('preserves timestamps for other SDs', () => {
    const otherTimestamp = Date.now() - 1000;
    const warnings = { [OTHER_SD_ID]: otherTimestamp };
    const result = recordCloudSyncWarningDismissed(SD_ID, warnings);
    expect(result[OTHER_SD_ID]).toBe(otherTimestamp);
    expect(result[SD_ID]).toBeDefined();
  });

  it('does not mutate the input record', () => {
    const warnings = { [OTHER_SD_ID]: Date.now() };
    const original = { ...warnings };
    recordCloudSyncWarningDismissed(SD_ID, warnings);
    expect(warnings).toEqual(original);
  });
});
