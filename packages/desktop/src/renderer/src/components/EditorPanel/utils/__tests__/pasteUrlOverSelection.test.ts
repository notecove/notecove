import { isUrl } from '../pasteUrlOverSelection';

describe('isUrl', () => {
  it('should return true for http URLs', () => {
    expect(isUrl('http://example.com')).toBe(true);
  });

  it('should return true for https URLs', () => {
    expect(isUrl('https://example.com')).toBe(true);
  });

  it('should return true for https URL with path', () => {
    expect(isUrl('https://example.com/path?q=1')).toBe(true);
  });

  it('should return false for plain text', () => {
    expect(isUrl('not a url')).toBe(false);
  });

  it('should return false for empty string', () => {
    expect(isUrl('')).toBe(false);
  });

  it('should return true for shortcuts:// URL', () => {
    expect(isUrl('shortcuts://run?name=MyShortcut')).toBe(true);
  });

  it('should return true for shortcuts:// URL with no path', () => {
    expect(isUrl('shortcuts://')).toBe(true);
  });
});
