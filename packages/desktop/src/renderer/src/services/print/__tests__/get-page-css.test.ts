/**
 * Tests for getPageCss utility
 */

import {
  getPageCss,
  getDefaultPaperSize,
  DEFAULT_MARGIN_LETTER,
  DEFAULT_MARGIN_A4,
  type PrintPageOptions,
} from '../get-page-css';

describe('getPageCss', () => {
  describe('Letter paper size', () => {
    it('should generate @page rule with letter size and 1in margin by default', () => {
      const options: PrintPageOptions = {
        paperSize: 'letter',
        margin: 1,
        showPageNumbers: false,
      };

      const css = getPageCss(options);

      expect(css).toContain('@page');
      expect(css).toContain('size: letter');
      expect(css).toContain('margin: 1in');
    });

    it('should use inches unit for letter paper', () => {
      const options: PrintPageOptions = {
        paperSize: 'letter',
        margin: 1.5,
        showPageNumbers: false,
      };

      const css = getPageCss(options);

      expect(css).toContain('margin: 1.5in');
    });

    it('should use custom margin value for letter', () => {
      const options: PrintPageOptions = {
        paperSize: 'letter',
        margin: 0.75,
        showPageNumbers: false,
      };

      const css = getPageCss(options);

      expect(css).toContain('margin: 0.75in');
    });
  });

  describe('A4 paper size', () => {
    it('should generate @page rule with A4 size and 25mm margin by default', () => {
      const options: PrintPageOptions = {
        paperSize: 'a4',
        margin: 25,
        showPageNumbers: false,
      };

      const css = getPageCss(options);

      expect(css).toContain('@page');
      expect(css).toContain('size: A4');
      expect(css).toContain('margin: 25mm');
    });

    it('should use mm unit for A4 paper', () => {
      const options: PrintPageOptions = {
        paperSize: 'a4',
        margin: 30,
        showPageNumbers: false,
      };

      const css = getPageCss(options);

      expect(css).toContain('margin: 30mm');
    });
  });

  describe('page numbers', () => {
    it('should include @bottom-center rule when showPageNumbers is true', () => {
      const options: PrintPageOptions = {
        paperSize: 'letter',
        margin: 1,
        showPageNumbers: true,
      };

      const css = getPageCss(options);

      expect(css).toContain('@bottom-center');
      expect(css).toContain('counter(page)');
      expect(css).toContain('counter(pages)');
    });

    it('should include "Page X of Y" format in page number content', () => {
      const options: PrintPageOptions = {
        paperSize: 'letter',
        margin: 1,
        showPageNumbers: true,
      };

      const css = getPageCss(options);

      expect(css).toMatch(/content.*Page.*counter\(page\).*of.*counter\(pages\)/);
    });

    it('should NOT include @bottom-center rule when showPageNumbers is false', () => {
      const options: PrintPageOptions = {
        paperSize: 'letter',
        margin: 1,
        showPageNumbers: false,
      };

      const css = getPageCss(options);

      expect(css).not.toContain('@bottom-center');
    });

    it('should include font-size for page numbers', () => {
      const options: PrintPageOptions = {
        paperSize: 'a4',
        margin: 25,
        showPageNumbers: true,
      };

      const css = getPageCss(options);

      expect(css).toContain('10pt');
    });
  });

  describe('default values', () => {
    it('should export DEFAULT_MARGIN_LETTER as 1', () => {
      expect(DEFAULT_MARGIN_LETTER).toBe(1);
    });

    it('should export DEFAULT_MARGIN_A4 as 25', () => {
      expect(DEFAULT_MARGIN_A4).toBe(25);
    });
  });

  describe('default paper size detection', () => {
    it('should export getDefaultPaperSize function', () => {
      expect(typeof getDefaultPaperSize).toBe('function');
    });

    it('should return a valid paper size', () => {
      const result = getDefaultPaperSize();
      expect(['letter', 'a4']).toContain(result);
    });
  });
});
