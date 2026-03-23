/**
 * codeBlockTheme Tests
 *
 * Tests for the code block theme helper that provides syntax highlighting
 * and container styles for both dark and light modes.
 */

import { getCodeBlockStyles } from '../codeBlockTheme';

describe('getCodeBlockStyles', () => {
  describe('light mode (isDarkMode = false)', () => {
    it('includes a visible border on the pre container', () => {
      const styles = getCodeBlockStyles(false);
      expect(styles['& pre']).toHaveProperty('border', '1px solid #e1e4e8');
    });

    it('uses the One Light background color', () => {
      const styles = getCodeBlockStyles(false);
      expect(styles['& pre']).toHaveProperty('backgroundColor', '#fafafa');
    });
  });

  describe('dark mode (isDarkMode = true)', () => {
    it('does not add a border (dark background is sufficient contrast)', () => {
      const styles = getCodeBlockStyles(true);
      const pre = styles['& pre'] as Record<string, unknown>;
      // Either no border or an explicit 'none' — dark mode relies on background contrast
      expect(pre['border'] === undefined || pre['border'] === 'none').toBe(true);
    });

    it('uses the One Dark background color', () => {
      const styles = getCodeBlockStyles(true);
      expect(styles['& pre']).toHaveProperty('backgroundColor', '#282c34');
    });
  });
});
