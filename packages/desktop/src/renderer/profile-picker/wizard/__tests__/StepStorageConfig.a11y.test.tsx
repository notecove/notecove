/**
 * StepStorageConfig Accessibility Tests (D-06)
 *
 * Verifies that input elements in StepStorageConfig do not suppress focus rings
 * without providing a replacement focus indicator (WCAG 2.1 AA).
 */

import * as fs from 'fs';
import * as path from 'path';

const sourceFile = path.resolve(__dirname, '../StepStorageConfig.tsx');
const source = fs.readFileSync(sourceFile, 'utf-8');

describe('StepStorageConfig - D-06 focus-visible accessibility', () => {
  it('should not set outline:none on input styles without a focus-visible replacement', () => {
    // The inline style on the custom folder name input must not suppress focus ring.
    // After D-06 fix, outline:none should be removed from plain input style objects.
    const outlineNoneMatches = source.match(/outline:\s*['"]none['"]/g) ?? [];
    const outlineZeroMatches = source.match(/outline:\s*0[,\s]/g) ?? [];
    const totalMatches = outlineNoneMatches.length + outlineZeroMatches.length;

    expect(totalMatches).toBe(0);
  });
});
