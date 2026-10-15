import {
  DEFAULT_PAGE_WIDTH,
  isValidPageWidth,
  pageWidthStateKey,
  resolvePageWidth,
} from '../page-width';

describe('page-width constants', () => {
  it('defaults to normal', () => {
    expect(DEFAULT_PAGE_WIDTH).toBe('normal');
  });

  it('validates page width values', () => {
    expect(isValidPageWidth('normal')).toBe(true);
    expect(isValidPageWidth('wide')).toBe(true);
    expect(isValidPageWidth('huge')).toBe(false);
    expect(isValidPageWidth(null)).toBe(false);
    expect(isValidPageWidth(undefined)).toBe(false);
  });

  it('builds a per-item app_state key', () => {
    expect(pageWidthStateKey('abc123')).toBe('pageWidth:abc123');
  });

  describe('resolvePageWidth', () => {
    it('uses the per-item override when valid', () => {
      expect(resolvePageWidth('wide', 'normal')).toBe('wide');
      expect(resolvePageWidth('normal', 'wide')).toBe('normal');
    });

    it('falls back to the default when there is no override', () => {
      expect(resolvePageWidth(null, 'wide')).toBe('wide');
      expect(resolvePageWidth(undefined, 'normal')).toBe('normal');
    });

    it('falls back to the default when the override is invalid', () => {
      expect(resolvePageWidth('bogus', 'wide')).toBe('wide');
    });
  });
});
