import { hastToHtml } from '../hast-to-html';

describe('hastToHtml', () => {
  describe('text nodes', () => {
    it('should render plain text', () => {
      expect(hastToHtml({ type: 'text', value: 'hello' })).toBe('hello');
    });

    it('should escape ampersands', () => {
      expect(hastToHtml({ type: 'text', value: 'a & b' })).toBe('a &amp; b');
    });

    it('should escape less-than signs', () => {
      expect(hastToHtml({ type: 'text', value: 'a < b' })).toBe('a &lt; b');
    });

    it('should render apostrophes as literal characters, not HTML entities', () => {
      expect(hastToHtml({ type: 'text', value: "it's" })).toBe("it's");
    });

    it('should not encode apostrophes as &#039;', () => {
      const result = hastToHtml({ type: 'text', value: "don't" });
      expect(result).not.toContain('&#039;');
      expect(result).toContain("don't");
    });
  });

  describe('element nodes', () => {
    it('should render a simple element', () => {
      expect(
        hastToHtml({
          type: 'element',
          tagName: 'span',
          children: [{ type: 'text', value: 'hello' }],
        })
      ).toBe('<span>hello</span>');
    });

    it('should render class attributes', () => {
      expect(
        hastToHtml({
          type: 'element',
          tagName: 'span',
          properties: { className: ['foo', 'bar'] },
          children: [],
        })
      ).toBe('<span class="foo bar"></span>');
    });

    it('should render apostrophes in child text without entity encoding', () => {
      const result = hastToHtml({
        type: 'element',
        tagName: 'span',
        children: [{ type: 'text', value: "user's code" }],
      });
      expect(result).toContain("user's code");
      expect(result).not.toContain('&#039;');
    });
  });

  describe('root nodes', () => {
    it('should render children of root', () => {
      expect(
        hastToHtml({
          type: 'root',
          children: [
            { type: 'text', value: 'a' },
            { type: 'text', value: 'b' },
          ],
        })
      ).toBe('ab');
    });
  });
});
