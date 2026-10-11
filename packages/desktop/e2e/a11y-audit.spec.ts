/**
 * E2E: accessibility audit (GitHub issue #29).
 *
 * Scans every renderer surface we can open from the app menu with axe-core (WCAG 2.0/2.1/2.2
 * A + AA) in each of the five theme presets, in the real Electron renderer so color-contrast
 * and target-size are evaluated with real layout.
 *
 * Known, not-yet-fixed violations live in ALLOW (report mode). The goal is an empty list;
 * see ADR/testing/accessibility.md. Set A11Y_REPORT_FILE=/path.json to dump every violation
 * (ignoring ALLOW) as JSON for triage instead of failing.
 */

import { appendFileSync } from 'fs';
import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForAppReady, waitForEditorReady } from './utils/e2e-wait-helpers';
import { scanPage, formatViolations, type AllowEntry, type AxeViolation } from './utils/axe-scan';

const THEMES = ['light', 'vs-code-dark', 'github-dark', 'warm-dark', 'high-contrast'] as const;
type Theme = (typeof THEMES)[number];

/** Known violations to fix (report mode). Keyed by surface so an entry cannot hide new problems elsewhere. */
const ALLOW: Record<string, AllowEntry[]> = {};

interface Surface {
  name: string;
  /** Menu path to click (labels from src/main/menu.ts); empty for the main window itself. */
  menu: string[];
  kind: 'main' | 'window' | 'dialog';
  /** Dialogs only: test id of the surface when it is not an ARIA dialog (itself an a11y finding). */
  testId?: string;
  /** Dialogs only: test id of a button that closes it (Escape does not work for it). */
  closeTestId?: string;
}

const SURFACES: Surface[] = [
  { name: 'main-window', menu: [], kind: 'main' },
  { name: 'settings', menu: ['NoteCove', 'Settings...'], kind: 'dialog' },
  { name: 'keyboard-shortcuts', menu: ['Help', 'Keyboard Shortcuts'], kind: 'dialog' },
  { name: 'attachments-browser', menu: ['Tools', 'Attachments Browser'], kind: 'window' },
  { name: 'sync-status', menu: ['Tools', 'Advanced', 'Sync Status'], kind: 'window' },
  { name: 'storage-inspector', menu: ['Tools', 'Advanced', 'Storage Inspector'], kind: 'window' },
  { name: 'sync-nearby', menu: ['Tools', 'Sync Nearby'], kind: 'window' },
  {
    name: 'activity-log',
    menu: ['Tools', 'Advanced', 'Activity Log...'],
    kind: 'dialog',
    testId: 'activity-log-modal',
    closeTestId: 'activity-log-close-btn',
  },
  { name: 'feature-flags', menu: ['Tools', 'Advanced', 'Feature Flags...'], kind: 'dialog' },
];

const clickMenu = async (app: ElectronApplication, path: string[]): Promise<void> => {
  await app.evaluate(({ Menu }, labels) => {
    let items = Menu.getApplicationMenu()?.items ?? [];
    for (const [i, label] of labels.entries()) {
      const item = items.find((m) => m.label === label);
      if (!item) throw new Error(`Menu item not found: ${labels.slice(0, i + 1).join(' > ')}`);
      if (i === labels.length - 1) item.click();
      else items = item.submenu?.items ?? [];
    }
  }, path);
};

const record = (label: string, violations: AxeViolation[]): void => {
  const file = process.env.A11Y_REPORT_FILE;
  if (!file) return;
  for (const v of violations) {
    appendFileSync(
      file,
      JSON.stringify({
        surface: label,
        rule: v.id,
        impact: v.impact,
        tags: v.tags.filter((t) => t.startsWith('wcag')),
        help: v.help,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          html: n.html.slice(0, 200),
          summary: (n.failureSummary ?? '').slice(0, 400),
        })),
      }) + '\n'
    );
  }
};

/** Opens a surface and returns the page to scan plus a cleanup function. */
const openSurface = async (
  app: ElectronApplication,
  main: Page,
  surface: Surface
): Promise<{ page: Page; close: () => Promise<void> }> => {
  if (surface.kind === 'main') return { page: main, close: async () => undefined };

  if (surface.kind === 'window') {
    const opened = app.waitForEvent('window', { timeout: 15000 });
    await clickMenu(app, surface.menu);
    const page = await opened;
    await page.waitForLoadState('load');
    await page.locator('#root > *').first().waitFor({ state: 'attached', timeout: 15000 });
    return { page, close: () => page.close() };
  }

  await clickMenu(app, surface.menu);
  const dialog = surface.testId
    ? main.getByTestId(surface.testId)
    : main.getByRole('dialog').first();
  await dialog.waitFor({ state: 'visible', timeout: 15000 });
  return {
    page: main,
    close: async () => {
      if (surface.closeTestId) await main.getByTestId(surface.closeTestId).click();
      else await main.keyboard.press('Escape');
      // Strict: a dialog left open would be scanned again as the next surface
      await dialog.waitFor({ state: 'hidden', timeout: 5000 });
    },
  };
};

test.describe('Accessibility audit (axe, WCAG 2.2 AA)', () => {
  test.setTimeout(300000);

  for (const theme of THEMES) {
    test(`all surfaces in the ${theme} theme`, async ({ electronApp, page }) => {
      await waitForAppReady(page);
      await waitForEditorReady(page, { timeout: 15000 });
      await page.evaluate((t: Theme) => window.electronAPI.theme.set(t), theme);
      await expect
        .poll(() => page.evaluate(() => window.electronAPI.appState.get('themePreset')))
        .toBe(theme);

      const failures: string[] = [];
      for (const surface of SURFACES) {
        const label = `${surface.name} [${theme}]`;
        await test.step(label, async () => {
          let opened: { page: Page; close: () => Promise<void> };
          try {
            opened = await openSurface(electronApp, page, surface);
          } catch (err) {
            failures.push(`${label}: could not open surface (${String(err)})`);
            return;
          }
          // A window can still be navigating when it first appears; retry once if so.
          const include =
            surface.kind === 'dialog'
              ? surface.testId
                ? `[data-testid="${surface.testId}"]`
                : '[role="dialog"]'
              : undefined;
          const scan = async (allow: AllowEntry[]): Promise<AxeViolation[]> => {
            try {
              return await scanPage(opened.page, { allow, include });
            } catch (err) {
              if (!String(err).includes('Execution context was destroyed')) throw err;
              await opened.page.waitForLoadState('load');
              return scanPage(opened.page, { allow, include });
            }
          };
          record(label, await scan([]));
          const violations = await scan(ALLOW[surface.name] ?? []);
          if (violations.length > 0) failures.push(`${label}\n${formatViolations(violations)}`);
          await opened.close();
        });
      }

      if (process.env.A11Y_REPORT_FILE) {
        console.log(
          `[a11y-audit] ${theme}: ${failures.filter((f) => f.includes('could not open')).join(' | ') || 'all surfaces opened'}`
        );
      } else {
        expect(failures, failures.join('\n\n')).toEqual([]);
      }
    });
  }
});
