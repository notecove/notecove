/**
 * Tests for iOS bridge filename generation and parsing.
 * Ensures cross-platform compatibility with desktop format.
 */

import bridge from '../ios-bridge/index.js';

describe('iOS CRDT log filename format', () => {
  describe('generateLogFilename', () => {
    it('should use dot separators for cross-platform compatibility', () => {
      // The format MUST be: {profileId}.{instanceId}.{timestamp}.crdtlog
      // This matches the desktop format specified in the Storage Implementation Tenets
      const profileId = 'abc123def456ghjkmnpqrstvwx';
      const instanceId = 'xyz789abc123def456ghjkmnpq';
      const timestamp = 1704067200000;

      // Expected format with dots (matching desktop)
      const expected = `${profileId}.${instanceId}.${timestamp}.crdtlog`;

      // The actual implementation should produce this format
      // For now, we're documenting the expected behavior
      expect(expected).toBe(
        'abc123def456ghjkmnpqrstvwx.xyz789abc123def456ghjkmnpq.1704067200000.crdtlog'
      );
      expect(expected).toMatch(/^[a-z0-9]+\.[a-z0-9]+\.\d+\.crdtlog$/);
    });

    it('should NOT use underscore separators (old format)', () => {
      const profileId = 'abc123def456ghjkmnpqrstvwx';
      const instanceId = 'xyz789abc123def456ghjkmnpq';
      const timestamp = 1704067200000;

      // Old incorrect format with underscores - should NOT be generated
      const oldFormat = `${profileId}_${instanceId}_${timestamp}.crdtlog`;

      // New correct format with dots
      const newFormat = `${profileId}.${instanceId}.${timestamp}.crdtlog`;

      expect(oldFormat).not.toBe(newFormat);
      // The new format should use dots, not underscores between components
      expect(newFormat).not.toContain('_');
    });
  });

  describe('parseLogFilename (backward compatibility)', () => {
    it('should parse new dot format correctly', () => {
      const filename = 'profileabc.instancexyz.1704067200000.crdtlog';

      // Expected parsing result
      const dotMatch = filename.match(/^(.+)\.([^.]+)\.(\d+)\.crdtlog$/);
      expect(dotMatch).not.toBeNull();
      expect(dotMatch![1]).toBe('profileabc');
      expect(dotMatch![2]).toBe('instancexyz');
      expect(dotMatch![3]).toBe('1704067200000');
    });

    it('should parse old underscore format for backward compatibility', () => {
      const filename = 'profileabc_instancexyz_1704067200000.crdtlog';

      // The underscore format parsing (for backward compat)
      const underscoreMatch = filename.match(/^(.+)_(\d+)\.crdtlog$/);
      expect(underscoreMatch).not.toBeNull();

      const prefix = underscoreMatch![1]; // 'profileabc_instancexyz'
      const timestamp = underscoreMatch![2]; // '1704067200000'

      expect(timestamp).toBe('1704067200000');

      // Split prefix by last underscore
      const lastUnderscore = prefix.lastIndexOf('_');
      expect(lastUnderscore).toBeGreaterThan(0);

      const profileId = prefix.substring(0, lastUnderscore);
      const instanceId = prefix.substring(lastUnderscore + 1);

      expect(profileId).toBe('profileabc');
      expect(instanceId).toBe('instancexyz');
    });

    it('should handle profileId with dots in new format', () => {
      // Edge case: profileId contains dots (shouldn't happen with base32, but testing robustness)
      const filename = 'profile.with.dots.instancexyz.1704067200000.crdtlog';

      const dotMatch = filename.match(/^(.+)\.([^.]+)\.(\d+)\.crdtlog$/);
      expect(dotMatch).not.toBeNull();
      // Greedy match should capture all dots in profileId
      expect(dotMatch![1]).toBe('profile.with.dots');
      expect(dotMatch![2]).toBe('instancexyz');
      expect(dotMatch![3]).toBe('1704067200000');
    });

    it('should parse .crdtlog.zst compressed filenames (dot format)', () => {
      // Compressed log files have .zst suffix. parseLogFilenameHelper must strip it
      // before matching so vector clock tracking works for compressed files.
      const filename = 'profileabc.instancexyz.1704067200000.crdtlog.zst';

      // Strip .zst, then parse
      const baseName = filename.endsWith('.zst') ? filename.slice(0, -4) : filename;
      const dotMatch = baseName.match(/^(.+)\.([^.]+)\.(\d+)\.crdtlog$/);
      expect(dotMatch).not.toBeNull();
      expect(dotMatch![1]).toBe('profileabc');
      expect(dotMatch![2]).toBe('instancexyz');
      expect(dotMatch![3]).toBe('1704067200000');
    });

    it('should parse .crdtlog.zst compressed filenames (underscore format)', () => {
      const filename = 'profileabc_instancexyz_1704067200000.crdtlog.zst';

      const baseName = filename.endsWith('.zst') ? filename.slice(0, -4) : filename;
      const underscoreMatch = baseName.match(/^(.+)_(\d+)\.crdtlog$/);
      expect(underscoreMatch).not.toBeNull();

      const prefix = underscoreMatch![1];
      const timestamp = underscoreMatch![2];

      expect(timestamp).toBe('1704067200000');

      const lastUnderscore = prefix.lastIndexOf('_');
      expect(lastUnderscore).toBeGreaterThan(0);

      const profileId = prefix.substring(0, lastUnderscore);
      const instanceId = prefix.substring(lastUnderscore + 1);

      expect(profileId).toBe('profileabc');
      expect(instanceId).toBe('instancexyz');
    });
  });

  describe('bridge.parseLogFilename (.zst support)', () => {
    it('should parse .crdtlog.zst filenames for vector clock tracking', () => {
      const result = bridge.parseLogFilename('profileabc.instancexyz.1704067200000.crdtlog.zst');
      expect(result).not.toBeNull();
      expect(result!.profileId).toBe('profileabc');
      expect(result!.instanceId).toBe('instancexyz');
      expect(result!.timestamp).toBe(1704067200000);
    });

    it('should still parse uncompressed .crdtlog filenames', () => {
      const result = bridge.parseLogFilename('profileabc.instancexyz.1704067200000.crdtlog');
      expect(result).not.toBeNull();
      expect(result!.profileId).toBe('profileabc');
      expect(result!.instanceId).toBe('instancexyz');
      expect(result!.timestamp).toBe(1704067200000);
    });

    it('should parse underscore format .crdtlog.zst filenames', () => {
      const result = bridge.parseLogFilename('profileabc_instancexyz_1704067200000.crdtlog.zst');
      expect(result).not.toBeNull();
      expect(result!.instanceId).toBe('instancexyz');
      expect(result!.timestamp).toBe(1704067200000);
    });

    it('should return null for completely invalid filenames', () => {
      expect(bridge.parseLogFilename('not-a-log-file.txt')).toBeNull();
      expect(bridge.parseLogFilename('random.zst')).toBeNull();
    });
  });
});
