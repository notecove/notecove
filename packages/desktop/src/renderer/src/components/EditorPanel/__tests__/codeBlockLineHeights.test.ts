/**
 * codeBlockLineHeights Tests
 *
 * GH #39: gutter numbers must line up with the first visual row of each logical
 * line even when long lines wrap.
 */

import { computeLineHeights, getLineStartOffsets } from '../codeBlockLineHeights';

describe('getLineStartOffsets', () => {
  it('returns [0] for empty text', () => {
    expect(getLineStartOffsets('')).toEqual([0]);
  });

  it('returns the offset of the first character of each logical line', () => {
    expect(getLineStartOffsets('ab\ncde\n\nf')).toEqual([0, 3, 7, 8]);
  });

  it('treats a trailing newline as an empty last line', () => {
    expect(getLineStartOffsets('a\n')).toEqual([0, 2]);
  });
});

describe('computeLineHeights', () => {
  it('uses the distance to the next line top for each line', () => {
    // line 1 wraps onto 3 rows of 20px, line 2 and 3 are single rows
    expect(computeLineHeights([0, 60, 80], 100)).toEqual([60, 20, 20]);
  });

  it('uses the content bottom for the last line', () => {
    expect(computeLineHeights([0], 80)).toEqual([80]);
  });

  it('returns an empty list when there are no tops', () => {
    expect(computeLineHeights([], 50)).toEqual([]);
  });

  it('never returns a negative or non-finite height', () => {
    expect(computeLineHeights([0, 20, 10], 5)).toEqual([20, 0, 0]);
    expect(computeLineHeights([0, Number.NaN], 20).every((h) => Number.isFinite(h))).toBe(true);
  });
});
