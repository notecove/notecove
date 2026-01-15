/**
 * Migration Utils Tests
 */

import {
  isBase32Id,
  isBase64Id,
  getShardPath,
  formatNumber,
  formatDuration,
  createProgressBar,
} from '../utils';

describe('Migration Utils', () => {
  describe('isBase32Id', () => {
    it('should return true for valid 26-char Base32 ID', () => {
      expect(isBase32Id('0123456789abcdefghjkmnpqrs')).toBe(true);
    });

    it('should return false for 22-char ID', () => {
      expect(isBase32Id('0123456789abcdefghjkmn')).toBe(false);
    });

    it('should return false for ID with invalid characters', () => {
      // 'l' and 'o' are not in Crockford Base32
      expect(isBase32Id('0123456789abcdeflhjkmnpqrs')).toBe(false);
    });

    it('should return false for ID with uppercase letters', () => {
      expect(isBase32Id('0123456789ABCDEFGHJKMNPQRS')).toBe(false);
    });

    it('should return false for empty string', () => {
      expect(isBase32Id('')).toBe(false);
    });
  });

  describe('isBase64Id', () => {
    it('should return true for valid Base64 URL-safe ID', () => {
      expect(isBase64Id('ABCDEFGHIJKLMNOPQRSTUv')).toBe(true);
    });

    it('should return true for ID with URL-safe characters', () => {
      // Must be 20-30 characters with URL-safe base64 chars
      expect(isBase64Id('abc-def_123-456_7890')).toBe(true);
    });

    it('should return false for ID that is too short', () => {
      expect(isBase64Id('short')).toBe(false);
    });

    it('should return false for ID with invalid characters', () => {
      expect(isBase64Id('abc!def@123#456$789%')).toBe(false);
    });
  });

  describe('getShardPath', () => {
    it('should extract first two characters', () => {
      const result = getShardPath('abcdef123456');
      expect(result.first).toBe('a');
      expect(result.second).toBe('b');
    });

    it('should handle numeric IDs', () => {
      const result = getShardPath('12345abcdef');
      expect(result.first).toBe('1');
      expect(result.second).toBe('2');
    });
  });

  describe('formatNumber', () => {
    it('should format numbers with thousand separators', () => {
      expect(formatNumber(1000)).toMatch(/1[,.]000/);
      expect(formatNumber(1000000)).toMatch(/1[,.]000[,.]000/);
    });

    it('should handle small numbers', () => {
      expect(formatNumber(0)).toBe('0');
      expect(formatNumber(1)).toBe('1');
      expect(formatNumber(999)).toBe('999');
    });
  });

  describe('formatDuration', () => {
    it('should format milliseconds', () => {
      expect(formatDuration(500)).toBe('500ms');
    });

    it('should format seconds', () => {
      expect(formatDuration(2500)).toBe('2.5s');
    });

    it('should format minutes and seconds', () => {
      expect(formatDuration(65000)).toBe('1m 5s');
    });

    it('should format hours and minutes', () => {
      expect(formatDuration(3665000)).toBe('1h 1m');
    });
  });

  describe('createProgressBar', () => {
    it('should create empty bar for 0%', () => {
      const bar = createProgressBar(0, 100);
      expect(bar).toContain('0.0%');
      expect(bar).toContain('0/100');
    });

    it('should create full bar for 100%', () => {
      const bar = createProgressBar(100, 100);
      expect(bar).toContain('100.0%');
      expect(bar).toContain('100/100');
    });

    it('should create partial bar for 50%', () => {
      const bar = createProgressBar(50, 100);
      expect(bar).toContain('50.0%');
      expect(bar).toContain('50/100');
    });

    it('should handle total of 0', () => {
      const bar = createProgressBar(0, 0);
      expect(bar).toContain('0.0%');
    });
  });
});
