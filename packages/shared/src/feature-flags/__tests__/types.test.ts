/**
 * Tests for feature flag types and utilities
 */

import { describe, it, expect } from '@jest/globals';
import {
  FeatureFlag,
  getAllFeatureFlags,
  isValidFeatureFlag,
  DEFAULT_FEATURE_FLAGS,
  FEATURE_FLAG_METADATA,
} from '../types.js';

describe('Feature Flag Types', () => {
  describe('getAllFeatureFlags', () => {
    it('should return all feature flag values', () => {
      const flags = getAllFeatureFlags();

      expect(flags).toContain(FeatureFlag.Telemetry);
      expect(flags).toContain(FeatureFlag.ViewHistory);
      expect(flags).toContain(FeatureFlag.WebServer);
      expect(flags).toHaveLength(3);
    });

    it('should return an array of strings', () => {
      const flags = getAllFeatureFlags();

      flags.forEach((flag) => {
        expect(typeof flag).toBe('string');
      });
    });
  });

  describe('isValidFeatureFlag', () => {
    it('should return true for valid feature flags', () => {
      expect(isValidFeatureFlag('telemetry')).toBe(true);
      expect(isValidFeatureFlag('viewHistory')).toBe(true);
      expect(isValidFeatureFlag('webServer')).toBe(true);
    });

    it('should return false for invalid feature flags', () => {
      expect(isValidFeatureFlag('invalid')).toBe(false);
      expect(isValidFeatureFlag('TELEMETRY')).toBe(false);
      expect(isValidFeatureFlag('')).toBe(false);
      expect(isValidFeatureFlag('randomString')).toBe(false);
    });

    it('should work with FeatureFlag enum values', () => {
      expect(isValidFeatureFlag(FeatureFlag.Telemetry)).toBe(true);
      expect(isValidFeatureFlag(FeatureFlag.ViewHistory)).toBe(true);
      expect(isValidFeatureFlag(FeatureFlag.WebServer)).toBe(true);
    });
  });

  describe('DEFAULT_FEATURE_FLAGS', () => {
    it('should have all flags disabled by default', () => {
      expect(DEFAULT_FEATURE_FLAGS[FeatureFlag.Telemetry]).toBe(false);
      expect(DEFAULT_FEATURE_FLAGS[FeatureFlag.ViewHistory]).toBe(false);
      expect(DEFAULT_FEATURE_FLAGS[FeatureFlag.WebServer]).toBe(false);
    });

    it('should have entries for all feature flags', () => {
      const flags = getAllFeatureFlags();

      flags.forEach((flag) => {
        expect(DEFAULT_FEATURE_FLAGS).toHaveProperty(flag);
      });
    });
  });

  describe('FEATURE_FLAG_METADATA', () => {
    it('should have metadata for all feature flags', () => {
      const flags = getAllFeatureFlags();

      flags.forEach((flag) => {
        expect(FEATURE_FLAG_METADATA).toHaveProperty(flag);
        expect(FEATURE_FLAG_METADATA[flag]).toHaveProperty('name');
        expect(FEATURE_FLAG_METADATA[flag]).toHaveProperty('description');
        expect(FEATURE_FLAG_METADATA[flag]).toHaveProperty('requiresRestart');
      });
    });

    it('should have non-empty names and descriptions', () => {
      const flags = getAllFeatureFlags();

      flags.forEach((flag) => {
        const metadata = FEATURE_FLAG_METADATA[flag];
        expect(metadata.name.length).toBeGreaterThan(0);
        expect(metadata.description.length).toBeGreaterThan(0);
        expect(typeof metadata.requiresRestart).toBe('boolean');
      });
    });
  });
});
