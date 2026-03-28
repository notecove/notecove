/**
 * ProfilePicker Accessibility Tests (D-06)
 *
 * Verifies that input elements in ProfilePicker do not suppress focus rings
 * without providing a replacement focus indicator (WCAG 2.1 AA).
 */

import * as fs from 'fs';
import * as path from 'path';

const sourceFile = path.resolve(__dirname, '../ProfilePicker.tsx');
const source = fs.readFileSync(sourceFile, 'utf-8');

describe('ProfilePicker - D-06 focus-visible accessibility', () => {
  it('should not set outline:none on input styles without a focus-visible replacement', () => {
    // The styles object must not contain outline: 'none' for interactive inputs.
    // Extract just the styles object content to check for outline:none.
    // Find any occurrence of outline: 'none' or outline: "none" or outline: 0
    const outlineNoneMatches = source.match(/outline:\s*['"]none['"]/g) ?? [];
    const outlineZeroMatches = source.match(/outline:\s*0[,\s]/g) ?? [];
    const totalMatches = outlineNoneMatches.length + outlineZeroMatches.length;

    // After D-06 fix, there should be no bare outline:none in style objects
    // (input elements must rely on browser default or have a :focus-visible override)
    expect(totalMatches).toBe(0);
  });
});
