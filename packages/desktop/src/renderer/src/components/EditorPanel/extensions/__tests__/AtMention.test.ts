/**
 * AtMention Extension Tests
 *
 * Tests for the @ mention extension that provides date keywords
 * and user mentions with autocomplete.
 */

import { format, subDays, addDays } from 'date-fns';
import { getDateKeywords, resolveDateKeyword } from '@notecove/shared/mention-utils';

describe('AtMention date utilities', () => {
  describe('getDateKeywords', () => {
    it('should return all date keywords when query is empty', () => {
      const keywords = getDateKeywords('');
      expect(keywords).toHaveLength(8);
      expect(keywords.map((k) => k.id)).toEqual([
        'today',
        'yesterday',
        'tomorrow',
        'date',
        'ts',
        'dt',
        'uts',
        'udt',
      ]);
    });

    it('should filter keywords by query', () => {
      expect(getDateKeywords('tod').map((k) => k.id)).toEqual(['today']);
      expect(getDateKeywords('yes').map((k) => k.id)).toEqual(['yesterday']);
      expect(getDateKeywords('tom').map((k) => k.id)).toEqual(['tomorrow']);
      expect(getDateKeywords('dat').map((k) => k.id)).toEqual(['date']);
    });

    it('should filter timestamp keywords by query', () => {
      expect(getDateKeywords('ts').map((k) => k.id)).toEqual(['ts']);
      expect(getDateKeywords('dt').map((k) => k.id)).toEqual(['dt']);
      expect(getDateKeywords('uts').map((k) => k.id)).toEqual(['uts']);
      expect(getDateKeywords('udt').map((k) => k.id)).toEqual(['udt']);
    });

    it('should return date and dt for query "d"', () => {
      expect(getDateKeywords('d').map((k) => k.id)).toEqual(['date', 'dt']);
    });

    it('should return uts and udt for query "u"', () => {
      expect(getDateKeywords('u').map((k) => k.id)).toEqual(['uts', 'udt']);
    });

    it('should be case insensitive', () => {
      expect(getDateKeywords('TOD').map((k) => k.id)).toEqual(['today']);
      expect(getDateKeywords('Today').map((k) => k.id)).toEqual(['today']);
      expect(getDateKeywords('TS').map((k) => k.id)).toEqual(['ts']);
    });

    it('should return empty array for non-matching query', () => {
      expect(getDateKeywords('xyz')).toEqual([]);
    });
  });

  describe('resolveDateKeyword', () => {
    it('should resolve today to current date', () => {
      const result = resolveDateKeyword('today');
      const expected = format(new Date(), 'yyyy-MM-dd');
      expect(result).toBe(expected);
    });

    it('should resolve yesterday to previous date', () => {
      const result = resolveDateKeyword('yesterday');
      const expected = format(subDays(new Date(), 1), 'yyyy-MM-dd');
      expect(result).toBe(expected);
    });

    it('should resolve tomorrow to next date', () => {
      const result = resolveDateKeyword('tomorrow');
      const expected = format(addDays(new Date(), 1), 'yyyy-MM-dd');
      expect(result).toBe(expected);
    });

    it('should return null for date keyword (requires picker)', () => {
      const result = resolveDateKeyword('date');
      expect(result).toBeNull();
    });

    it('should return null for unknown keyword', () => {
      const result = resolveDateKeyword('unknown');
      expect(result).toBeNull();
    });

    it('should resolve ts to local time HH:mm:ss', () => {
      const result = resolveDateKeyword('ts');
      expect(result).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    });

    it('should resolve dt to local datetime YYYY-MM-DDTHH:mm:ss', () => {
      const result = resolveDateKeyword('dt');
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    });

    it('should resolve uts to UTC time HH:mm:ss', () => {
      const result = resolveDateKeyword('uts');
      expect(result).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    });

    it('should resolve udt to UTC datetime YYYY-MM-DDTHH:mm:ss', () => {
      const result = resolveDateKeyword('udt');
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    });
  });
});
