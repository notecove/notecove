/**
 * Tests for computeTabHints — the pure mapping from tab-group size to the
 * per-tab hotkey hint labels (Cmd+1..8 = that tab, Cmd+9 = last tab).
 */

import { computeTabHints } from '../tabs/tab-hints.js';

describe('computeTabHints', () => {
  it('returns no hints for an untabbed window (count 0)', () => {
    expect(computeTabHints(0)).toEqual([]);
  });

  it('returns a single empty hint for a single tab (tab bar is hidden)', () => {
    expect(computeTabHints(1)).toEqual(['']);
  });

  it('labels tabs ⌘1..⌘N for 2..8 tabs', () => {
    expect(computeTabHints(2)).toEqual(['⌘1', '⌘2']);
    expect(computeTabHints(8)).toEqual(['⌘1', '⌘2', '⌘3', '⌘4', '⌘5', '⌘6', '⌘7', '⌘8']);
  });

  it('labels the 9th (last) tab ⌘9 when there are exactly 9 tabs', () => {
    expect(computeTabHints(9)).toEqual(['⌘1', '⌘2', '⌘3', '⌘4', '⌘5', '⌘6', '⌘7', '⌘8', '⌘9']);
  });

  it('labels only the last tab ⌘9 and blanks tabs 9..n-1 when there are more than 9 tabs', () => {
    expect(computeTabHints(11)).toEqual([
      '⌘1',
      '⌘2',
      '⌘3',
      '⌘4',
      '⌘5',
      '⌘6',
      '⌘7',
      '⌘8',
      '',
      '',
      '⌘9',
    ]);
  });
});
