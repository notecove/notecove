/**
 * Playwright helper for axe-core accessibility scans of the real Electron renderer.
 *
 * Unlike jest-axe (jsdom), this runs with real layout, so it also checks color-contrast and
 * target-size. Known, not-yet-fixed violations can be allow-listed so a spec can run in
 * "report mode"; the allow-list is emptied as issues are fixed (see ADR/testing/accessibility.md).
 */

import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { AxeResults } from 'axe-core';

export type AxeViolation = AxeResults['violations'][number];

/** WCAG 2.0, 2.1 and 2.2, levels A and AA. */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Allow a rule everywhere (string) or only for nodes matching a selector. */
export type AllowEntry = string | { rule: string; selector: string };

export interface ScanOptions {
  /** Restrict the scan to this selector (default: whole page). */
  include?: string;
  /** Selectors to exclude from the scan. */
  exclude?: string[];
  /** Known violations to ignore (report mode). */
  allow?: AllowEntry[];
}

/** Human-readable summary of violations; empty string when there are none. */
export const formatViolations = (violations: AxeViolation[]): string =>
  violations
    .map((v) => {
      const wcag = v.tags.filter((t) => t.startsWith('wcag')).join(', ');
      const nodes = v.nodes
        .map((n) => `    ${n.target.join(' ')}\n      ${n.html.slice(0, 160)}`)
        .join('\n');
      return `${v.id} [${v.impact ?? 'n/a'}] (${wcag}): ${v.help}\n${nodes}\n  ${v.helpUrl}`;
    })
    .join('\n');

/** Removes allow-listed violations (or allow-listed nodes within a violation). */
export const filterAllowed = (violations: AxeViolation[], allow: AllowEntry[]): AxeViolation[] => {
  const wholeRules = new Set(allow.filter((a): a is string => typeof a === 'string'));
  const perNode = allow.filter(
    (a): a is { rule: string; selector: string } => typeof a !== 'string'
  );

  return violations
    .filter((v) => !wholeRules.has(v.id))
    .map((v) => {
      const nodes = v.nodes.filter(
        (n) => !perNode.some((a) => a.rule === v.id && n.target.includes(a.selector))
      );
      return { ...v, nodes };
    })
    .filter((v) => v.nodes.length > 0);
};

/** Scans a page and returns the violations that are not allow-listed. */
export const scanPage = async (page: Page, options: ScanOptions = {}): Promise<AxeViolation[]> => {
  // Legacy mode: Electron does not support the extra page that the default mode opens
  // (`browserContext.newPage` -> "Target.createTarget: Not supported").
  // Colors blend while dialogs/tabs fade in; scanning mid-transition reports colors nobody sees.
  // Infinite animations (spinners) never finish, so only wait on finite ones, with a cap.
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => undefined))
      ),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ])
  );
  let builder = new AxeBuilder({ page }).setLegacyMode().withTags(WCAG_TAGS);
  if (options.include) builder = builder.include(options.include);
  for (const selector of options.exclude ?? []) builder = builder.exclude(selector);
  const results = await builder.analyze();
  return filterAllowed(results.violations, options.allow ?? []);
};
