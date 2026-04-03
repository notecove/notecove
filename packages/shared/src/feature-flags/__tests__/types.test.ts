/**
 * Tests for feature flag types and utilities
 */

import { describe, it, expect } from '@jest/globals';
import {
  getAllFeatureFlags,
  isValidFeatureFlag,
  DEFAULT_FEATURE_FLAGS,
  FEATURE_FLAG_METADATA,
} from '../types.js';

describe('Feature Flag Types', () => {
  describe('getAllFeatureFlags', () => {
    it('should return empty array when no flags are defined', () => {
      const flags = getAllFeatureFlags();

      expect(flags).toHaveLength(0);
    });
  });

  describe('isValidFeatureFlag', () => {
    it('should return false for any string since no flags are defined', () => {
      expect(isValidFeatureFlag('telemetry')).toBe(false);
      expect(isValidFeatureFlag('invalid')).toBe(false);
      expect(isValidFeatureFlag('')).toBe(false);
      expect(isValidFeatureFlag('randomString')).toBe(false);
    });
  });

  describe('DEFAULT_FEATURE_FLAGS', () => {
    it('should be empty when no flags are defined', () => {
      expect(DEFAULT_FEATURE_FLAGS).toEqual({});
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
  });
});
