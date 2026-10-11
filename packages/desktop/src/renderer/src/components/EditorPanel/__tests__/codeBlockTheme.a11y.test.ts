/**
 * Syntax highlighting colors must meet WCAG 1.4.3 (4.5:1) against the code block background.
 */

import { getContrastRatio } from '@mui/material/styles';
import { getCodeBlockStyles } from '../codeBlockTheme';

describe.each([
  ['dark', true],
  ['light', false],
])('code block theme contrast (%s)', (_name, isDark) => {
  const styles = getCodeBlockStyles(isDark);
  const background = (styles['& pre'] as { backgroundColor: string }).backgroundColor;

  const tokenColors = Object.entries(styles)
    .filter(([selector]) => selector.includes('.hljs-') || selector === '& .hljs')
    .map(([selector, value]) => [selector, (value as { color?: string }).color] as const)
    .filter((entry): entry is readonly [string, string] => typeof entry[1] === 'string');

  it('has token colors to check', () => {
    expect(tokenColors.length).toBeGreaterThan(5);
  });

  it.each(tokenColors)('%s is readable on the code background', (_selector, color) => {
    expect(getContrastRatio(color, background)).toBeGreaterThanOrEqual(4.5);
  });
});
