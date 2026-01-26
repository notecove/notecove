/**
 * Tests for mention utilities
 */

import {
  DATE_KEYWORDS,
  getDateKeywords,
  resolveDateKeyword,
  DATE_PATTERN,
  findDateMatches,
} from '../mention-utils';
import { format, subDays, addDays } from 'date-fns';

describe('mention-utils', () => {
  describe('DATE_KEYWORDS', () => {
    it('should have 4 date keywords', () => {
      expect(DATE_KEYWORDS).toHaveLength(4);
    });

    it('should have correct keyword ids', () => {
      const ids = DATE_KEYWORDS.map((k) => k.id);
      expect(ids).toEqual(['today', 'yesterday', 'tomorrow', 'date']);
    });

    it('should have type "date" for all keywords', () => {
      DATE_KEYWORDS.forEach((k) => {
        expect(k.type).toBe('date');
      });
    });
  });

  describe('getDateKeywords', () => {
    it('should return all keywords for empty query', () => {
      const result = getDateKeywords('');
      expect(result).toHaveLength(4);
    });

    it('should filter keywords by query (case insensitive)', () => {
      expect(getDateKeywords('to')).toHaveLength(2); // today, tomorrow
      expect(getDateKeywords('TO')).toHaveLength(2);
      expect(getDateKeywords('tod')).toHaveLength(1); // today
      expect(getDateKeywords('ye')).toHaveLength(1); // yesterday
      expect(getDateKeywords('da')).toHaveLength(1); // date
    });

    it('should return empty array for non-matching query', () => {
      expect(getDateKeywords('xyz')).toHaveLength(0);
      expect(getDateKeywords('week')).toHaveLength(0);
    });
  });

  describe('resolveDateKeyword', () => {
    it('should resolve "today" to current date', () => {
      const today = new Date();
      const expected = format(today, 'yyyy-MM-dd');
      expect(resolveDateKeyword('today')).toBe(expected);
    });

    it('should resolve "yesterday" to previous day', () => {
      const yesterday = subDays(new Date(), 1);
      const expected = format(yesterday, 'yyyy-MM-dd');
      expect(resolveDateKeyword('yesterday')).toBe(expected);
    });

    it('should resolve "tomorrow" to next day', () => {
      const tomorrow = addDays(new Date(), 1);
      const expected = format(tomorrow, 'yyyy-MM-dd');
      expect(resolveDateKeyword('tomorrow')).toBe(expected);
    });

    it('should be case insensitive', () => {
      const today = new Date();
      const expected = format(today, 'yyyy-MM-dd');
      expect(resolveDateKeyword('TODAY')).toBe(expected);
      expect(resolveDateKeyword('Today')).toBe(expected);
      expect(resolveDateKeyword('tOdAy')).toBe(expected);
    });

    it('should return null for "date" keyword (requires picker)', () => {
      expect(resolveDateKeyword('date')).toBeNull();
      expect(resolveDateKeyword('DATE')).toBeNull();
    });

    it('should return null for unknown keywords', () => {
      expect(resolveDateKeyword('unknown')).toBeNull();
      expect(resolveDateKeyword('week')).toBeNull();
      expect(resolveDateKeyword('')).toBeNull();
    });
  });

  describe('DATE_PATTERN', () => {
    it('should match valid YYYY-MM-DD dates', () => {
      const text = 'Event on 2025-01-15 and 2025-12-31';
      const matches = text.match(DATE_PATTERN);
      expect(matches).toEqual(['2025-01-15', '2025-12-31']);
    });

    it('should match dates at word boundaries', () => {
      expect('2025-01-15'.match(DATE_PATTERN)).toBeTruthy();
      expect('The date 2025-01-15 is valid'.match(DATE_PATTERN)).toBeTruthy();
    });

    it('should not match invalid dates', () => {
      expect('2025-13-01'.match(DATE_PATTERN)).toBeNull(); // Invalid month
      expect('2025-00-01'.match(DATE_PATTERN)).toBeNull(); // Invalid month
      expect('2025-01-32'.match(DATE_PATTERN)).toBeNull(); // Invalid day
      expect('2025-01-00'.match(DATE_PATTERN)).toBeNull(); // Invalid day
    });

    it('should not match dates without word boundaries', () => {
      // Pattern should not match dates embedded in other text without boundaries
      const text = 'x2025-01-15y';
      expect(text.match(DATE_PATTERN)).toBeNull();
    });

    it('should validate month ranges', () => {
      expect('2025-01-15'.match(DATE_PATTERN)).toBeTruthy(); // January
      expect('2025-12-15'.match(DATE_PATTERN)).toBeTruthy(); // December
      expect('2025-06-15'.match(DATE_PATTERN)).toBeTruthy(); // June
      expect('2025-13-15'.match(DATE_PATTERN)).toBeNull(); // Invalid
    });

    it('should validate day ranges', () => {
      expect('2025-01-01'.match(DATE_PATTERN)).toBeTruthy(); // Min
      expect('2025-01-31'.match(DATE_PATTERN)).toBeTruthy(); // Max
      expect('2025-01-15'.match(DATE_PATTERN)).toBeTruthy(); // Mid
      expect('2025-01-32'.match(DATE_PATTERN)).toBeNull(); // Invalid
    });
  });

  describe('findDateMatches', () => {
    it('should find single date', () => {
      const result = findDateMatches('Meeting on 2025-01-15');
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({ index: 11, date: '2025-01-15' });
    });

    it('should find multiple dates', () => {
      const result = findDateMatches('From 2025-01-15 to 2025-01-20');
      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({ index: 5, date: '2025-01-15' });
      expect(result[1]).toEqual({ index: 19, date: '2025-01-20' });
    });

    it('should return empty array when no dates found', () => {
      expect(findDateMatches('No dates here')).toHaveLength(0);
      expect(findDateMatches('')).toHaveLength(0);
    });

    it('should find dates at start and end of string', () => {
      const result = findDateMatches('2025-01-15 is the date 2025-12-31');
      expect(result).toHaveLength(2);
      expect(result[0].index).toBe(0);
      expect(result[1].date).toBe('2025-12-31');
    });

    it('should not find invalid dates', () => {
      expect(findDateMatches('2025-13-01')).toHaveLength(0);
      expect(findDateMatches('2025-01-32')).toHaveLength(0);
    });

    it('should handle dates in various contexts', () => {
      const text = `
        Deadline: 2025-01-15
        Start: 2025-02-01
        End: 2025-03-31
      `;
      const result = findDateMatches(text);
      expect(result).toHaveLength(3);
      expect(result.map((m) => m.date)).toEqual(['2025-01-15', '2025-02-01', '2025-03-31']);
    });
  });
});
