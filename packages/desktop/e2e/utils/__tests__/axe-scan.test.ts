/**
 * Unit tests for the pure parts of the Playwright axe helper (violation formatting and
 * allow-list filtering). The scan itself needs a live page and is exercised by the e2e specs.
 */

import { formatViolations, filterAllowed, WCAG_TAGS, type AxeViolation } from '../axe-scan';

const violation = (id: string, selector: string): AxeViolation => ({
  id,
  impact: 'serious',
  help: `help for ${id}`,
  helpUrl: `https://dequeuniversity.com/rules/axe/${id}`,
  tags: ['wcag2a', 'wcag412'],
  nodes: [{ target: [selector], html: `<div class="x"></div>`, failureSummary: 'Fix it' }],
});

describe('axe-scan helpers', () => {
  it('targets WCAG 2.0, 2.1 and 2.2 level A and AA', () => {
    expect(WCAG_TAGS).toEqual(
      expect.arrayContaining(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    );
  });

  it('formats a violation with rule, impact, selector and help URL', () => {
    const text = formatViolations([violation('button-name', '#save')]);
    expect(text).toContain('button-name');
    expect(text).toContain('serious');
    expect(text).toContain('#save');
    expect(text).toContain('dequeuniversity.com/rules/axe/button-name');
  });

  it('formats an empty list as an empty string', () => {
    expect(formatViolations([])).toBe('');
  });

  it('filterAllowed drops violations whose rule id is allow-listed and returns the rest', () => {
    const all = [violation('button-name', '#a'), violation('label', '#b')];
    expect(filterAllowed(all, ['button-name']).map((v) => v.id)).toEqual(['label']);
  });

  it('filterAllowed can allow a rule only for specific selectors', () => {
    const all = [violation('label', '#a'), violation('label', '#b')];
    const remaining = filterAllowed(all, [{ rule: 'label', selector: '#a' }]);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.nodes.map((n) => n.target[0])).toEqual(['#b']);
  });
});
