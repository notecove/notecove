/**
 * Tests for legal version constants
 */

import { getCurrentLegalVersion, getLegalVersion, isLegalVersionCurrent } from '../legal.js';

describe('Legal Version Constants', () => {
  describe('getLegalVersion', () => {
    it('should return a valid legal version config', () => {
      const config = getLegalVersion();

      expect(config).toHaveProperty('version');
      expect(config).toHaveProperty('lastUpdated');
      expect(config).toHaveProperty('description');

      expect(typeof config.version).toBe('string');
      expect(typeof config.lastUpdated).toBe('string');
      expect(typeof config.description).toBe('string');
    });

    it('should return a version string in semver format', () => {
      const config = getLegalVersion();
      // Version should match semver pattern (e.g., "1.0.0")
      expect(config.version).toMatch(/^\d+\.\d+\.\d+$/);
    });

    it('should return a valid date for lastUpdated', () => {
      const config = getLegalVersion();
      // Date should be in YYYY-MM-DD format
      expect(config.lastUpdated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  describe('getCurrentLegalVersion', () => {
    it('should return a version string', () => {
      const version = getCurrentLegalVersion();
      expect(typeof version).toBe('string');
      expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    });

    it('should return the same version as getLegalVersion().version', () => {
      const fullConfig = getLegalVersion();
      const versionString = getCurrentLegalVersion();
      expect(versionString).toBe(fullConfig.version);
    });
  });

  describe('isLegalVersionCurrent', () => {
    it('should return true when stored version matches current version', () => {
      const currentVersion = getCurrentLegalVersion();
      expect(isLegalVersionCurrent(currentVersion)).toBe(true);
    });

    it('should return false when stored version does not match current version', () => {
      expect(isLegalVersionCurrent('0.0.1')).toBe(false);
      expect(isLegalVersionCurrent('999.999.999')).toBe(false);
    });

    it('should return false for null or undefined stored version', () => {
      expect(isLegalVersionCurrent(null)).toBe(false);
      expect(isLegalVersionCurrent(undefined)).toBe(false);
    });

    it('should return false for empty string', () => {
      expect(isLegalVersionCurrent('')).toBe(false);
    });
  });
});
