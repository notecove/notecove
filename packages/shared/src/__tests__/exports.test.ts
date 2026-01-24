/**
 * Package Exports Tests
 *
 * Verifies that critical utilities are properly exported from the package root.
 * This ensures they can be imported directly from '@notecove/shared' without
 * needing to know the internal file structure.
 */

import { generateHeadingId, isValidHeadingId } from '../index';

describe('Package Exports - Heading Utilities', () => {
  describe('generateHeadingId', () => {
    it('should be exported from package root', () => {
      expect(generateHeadingId).toBeDefined();
      expect(typeof generateHeadingId).toBe('function');
    });

    it('should generate valid heading IDs when imported from package root', () => {
      const id = generateHeadingId();
      expect(id).toMatch(/^h_[A-Za-z0-9_-]{8}$/);
    });

    it('should generate unique IDs on multiple calls', () => {
      const id1 = generateHeadingId();
      const id2 = generateHeadingId();
      const id3 = generateHeadingId();

      expect(id1).not.toBe(id2);
      expect(id2).not.toBe(id3);
      expect(id1).not.toBe(id3);
    });
  });

  describe('isValidHeadingId', () => {
    it('should be exported from package root', () => {
      expect(isValidHeadingId).toBeDefined();
      expect(typeof isValidHeadingId).toBe('function');
    });

    it('should validate correct heading ID format when imported from package root', () => {
      expect(isValidHeadingId('h_12345678')).toBe(true);
      expect(isValidHeadingId('h_abcdefgh')).toBe(true);
      expect(isValidHeadingId('h_ABC-_012')).toBe(true);
    });

    it('should reject invalid heading ID formats', () => {
      expect(isValidHeadingId('h_123')).toBe(false); // Too short
      expect(isValidHeadingId('h_123456789')).toBe(false); // Too long
      expect(isValidHeadingId('x_12345678')).toBe(false); // Wrong prefix
      expect(isValidHeadingId('h12345678')).toBe(false); // Missing underscore
      expect(isValidHeadingId('h_1234567!')).toBe(false); // Invalid character
      expect(isValidHeadingId('')).toBe(false); // Empty
    });
  });

  describe('Integration - generateHeadingId and isValidHeadingId', () => {
    it('should work together - generated IDs should validate', () => {
      for (let i = 0; i < 100; i++) {
        const id = generateHeadingId();
        expect(isValidHeadingId(id)).toBe(true);
      }
    });
  });
});
