import { parseDuration } from '../duration.js';

describe('parseDuration (gh#111 code review: duplication between link.ts and activity.ts)', () => {
  it('parses a bare number as milliseconds', () => {
    expect(parseDuration('500')).toBe(500);
  });

  it.each([
    ['1d', 24 * 60 * 60 * 1000],
    ['12h', 12 * 60 * 60 * 1000],
    ['30m', 30 * 60 * 1000],
    ['60s', 60 * 1000],
  ])('parses "%s" using its suffix', (value, expected) => {
    expect(parseDuration(value)).toBe(expected);
  });

  it('tolerates surrounding whitespace', () => {
    expect(parseDuration('  30m  ')).toBe(30 * 60 * 1000);
  });

  it.each(['', 'abc', '30x', '-5', '5.5m'])('rejects invalid input "%s"', (value) => {
    expect(() => parseDuration(value)).toThrow(/Invalid duration/);
  });
});
