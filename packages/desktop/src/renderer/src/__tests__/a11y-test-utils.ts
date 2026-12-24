/**
 * Shared jest-axe helper for component accessibility tests.
 *
 * jsdom has no layout engine, so layout-based rules (color-contrast, target-size) are
 * disabled here and covered by the Playwright axe scan in the real renderer instead
 * (see e2e/utils/axe-scan.ts and e2e/a11y-audit.spec.ts).
 */

import { configureAxe } from 'jest-axe';
import type { AxeResults } from 'axe-core';

export type A11yViolation = AxeResults['violations'][number];

const axe = configureAxe({
  rules: {
    'color-contrast': { enabled: false },
    'target-size': { enabled: false },
    // Components are rendered in isolation, so page-level rules do not apply
    region: { enabled: false },
  },
});

/** Runs axe on a rendered container and returns the raw violations. */
export const getA11yViolations = async (container: Element): Promise<A11yViolation[]> => {
  const results = await axe(container);
  return results.violations;
};

/** Human-readable summary: rule id, impact, WCAG tags, help text and failing selectors. */
export const formatA11yViolations = (violations: A11yViolation[]): string =>
  violations
    .map((v) => {
      const wcag = v.tags.filter((t) => t.startsWith('wcag')).join(', ');
      const targets = v.nodes.map((n) => `    ${n.target.join(' ')}`).join('\n');
      return `${v.id} (${v.impact ?? 'n/a'}; ${wcag}): ${v.help}\n${targets}\n  ${v.helpUrl}`;
    })
    .join('\n');

/** Fails the test with a readable message if axe finds any violation. */
export const expectNoA11yViolations = async (container: Element): Promise<void> => {
  const violations = await getA11yViolations(container);
  if (violations.length > 0) {
    throw new Error(`Accessibility violations found:\n${formatA11yViolations(violations)}`);
  }
};
