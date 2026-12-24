import { formatNumber, calculateReadingTime } from '../documentStats';

describe('formatNumber', () => {
  describe('commas format', () => {
    it('formats numbers with comma thousands separator', () => {
      expect(formatNumber(1234, 'commas')).toBe('1,234');
    });

    it('formats large numbers with multiple comma separators', () => {
      expect(formatNumber(1234567, 'commas')).toBe('1,234,567');
    });

    it('formats small numbers without separator', () => {
      expect(formatNumber(999, 'commas')).toBe('999');
    });

    it('formats zero', () => {
      expect(formatNumber(0, 'commas')).toBe('0');
    });

    it('formats exactly 1000', () => {
      expect(formatNumber(1000, 'commas')).toBe('1,000');
    });
  });

  describe('periods format', () => {
    it('formats numbers with period thousands separator', () => {
      expect(formatNumber(1234, 'periods')).toBe('1.234');
    });

    it('formats large numbers with multiple period separators', () => {
      expect(formatNumber(1234567, 'periods')).toBe('1.234.567');
    });

    it('formats small numbers without separator', () => {
      expect(formatNumber(999, 'periods')).toBe('999');
    });

    it('formats zero', () => {
      expect(formatNumber(0, 'periods')).toBe('0');
    });

    it('formats exactly 1000', () => {
      expect(formatNumber(1000, 'periods')).toBe('1.000');
    });
  });

  describe('system format', () => {
    it('returns a string for any number', () => {
      const result = formatNumber(1234, 'system');
      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(0);
    });

    it('returns a string for zero', () => {
      const result = formatNumber(0, 'system');
      expect(typeof result).toBe('string');
    });
  });
});

describe('calculateReadingTime', () => {
  it('returns "< 1 min read" for zero words', () => {
    expect(calculateReadingTime(0, 200)).toBe('< 1 min read');
  });

  it('returns "< 1 min read" for fewer words than one minute at given wpm', () => {
    expect(calculateReadingTime(199, 200)).toBe('< 1 min read');
  });

  it('returns "1 min read" for exactly 200 words at 200 wpm', () => {
    expect(calculateReadingTime(200, 200)).toBe('1 min read');
  });

  it('returns "1 min read" for just over 200 words (rounds up)', () => {
    expect(calculateReadingTime(201, 200)).toBe('2 min read');
  });

  it('returns correct minutes for larger word counts', () => {
    expect(calculateReadingTime(1000, 200)).toBe('5 min read');
  });

  it('rounds up fractional minutes', () => {
    expect(calculateReadingTime(210, 200)).toBe('2 min read');
  });

  it('works with different wpm values', () => {
    expect(calculateReadingTime(250, 250)).toBe('1 min read');
    expect(calculateReadingTime(500, 250)).toBe('2 min read');
  });

  it('returns "< 1 min read" for words below threshold with custom wpm', () => {
    expect(calculateReadingTime(100, 250)).toBe('< 1 min read');
  });
});
