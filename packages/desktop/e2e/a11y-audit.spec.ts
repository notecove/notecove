/**
 * E2E: accessibility audit (GitHub issue #29).
 *
 * Scans every renderer surface we can open from the app menu with axe-core (WCAG 2.0/2.1/2.2
 * A + AA) in each of the five theme presets, in the real Electron renderer so color-contrast
 * and target-size are evaluated with real layout.
 *
 * Strict: any violation fails the test (see ADR/testing/accessibility.md). Set
 * A11Y_REPORT_FILE=/path.jsonl to dump every violation as JSON for triage instead of failing.
 */

import { appendFileSync, mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForAppReady, waitForEditorReady, waitForNoteCreated } from './utils/e2e-wait-helpers';
import { createTestProjectWithTask } from './utils/sd-helpers';
import { scanPage, formatViolations, type AxeViolation } from './utils/axe-scan';
import { clickMenu } from './utils/app-menu';
import { createNoteWithUnfurledTaskLink } from './utils/task-link-unfurl-helpers';
import { createAndOpenChatChannelWithMessage } from './utils/chat-channel-a11y-helpers';

const THEMES = ['light', 'vs-code-dark', 'github-dark', 'warm-dark', 'high-contrast'] as const;
type Theme = (typeof THEMES)[number];

interface Surface {
  name: string;
  /** Menu path to click (labels from src/main/menu.ts); empty for the main window itself. */
  menu: string[];
  kind: 'main' | 'window' | 'dialog';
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
  },
  { name: 'feature-flags', menu: ['Tools', 'Advanced', 'Feature Flags...'], kind: 'dialog' },
  { name: 'switch-window', menu: ['Window', 'Switch Window...'], kind: 'dialog' },
  {
    name: 'remote-cli-install',
    menu: ['Tools', 'Headless', 'Install CLI on Remote Host...'],
    kind: 'dialog',
  },
  {
    name: 'remote-headless-install',
    menu: ['Tools', 'Headless', 'Install Headless on Remote Host...'],
    kind: 'dialog',
  },
  {
    name: 'manage-remote-installs',
    menu: ['Tools', 'Headless', 'Manage Remote Installs...'],
    kind: 'dialog',
  },
];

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
  const dialog = main.getByRole('dialog').first();
  await dialog.waitFor({ state: 'visible', timeout: 15000 });
  return {
    page: main,
    close: async () => {
      await main.keyboard.press('Escape');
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
      // Keep a note with an unfurled task-link card (GH #57) open and visible so the
      // main-window surface scan covers it in every theme.
      await createNoteWithUnfurledTaskLink(page);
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
          const include = surface.kind === 'dialog' ? '[role="dialog"]' : undefined;
          const scan = async (): Promise<AxeViolation[]> => {
            try {
              return await scanPage(opened.page, { include });
            } catch (err) {
              if (!String(err).includes('Execution context was destroyed')) throw err;
              await opened.page.waitForLoadState('load');
              return scanPage(opened.page, { include });
            }
          };
          const violations = await scan();
          record(label, violations);
          if (violations.length > 0) failures.push(`${label}\n${formatViolations(violations)}`);
          await opened.close();
        });
      }

      // The chat channel surface (gh#131 ADR review - accessibility) swaps out the note
      // editor/list entirely while a channel is selected, so it can't share the main-window
      // scan above without losing that scan's task-link-card coverage. Scan it as a separate
      // step instead, after the main surfaces are done with the note editor.
      const chatLabel = `chat-channel [${theme}]`;
      await test.step(chatLabel, async () => {
        await createAndOpenChatChannelWithMessage(page);
        const violations = await scanPage(page);
        record(chatLabel, violations);
        if (violations.length > 0) failures.push(`${chatLabel}\n${formatViolations(violations)}`);
      });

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

// The remote-install upgrade-nag prompt (gh#84/gh#85, Phase 8) auto-opens at startup via
// a session claim rather than a menu click, so it doesn't fit openSurface()'s clickMenu
// flow. Each run gets its own launched instance, seeded via TEST_CONFIG_PATH with a
// stale remote install so the prompt is already open when the window appears.
test.describe('Accessibility audit: remote install upgrade-nag prompt (axe, WCAG 2.2 AA)', () => {
  for (const theme of THEMES) {
    test(`remote-install-upgrade-nag prompt in the ${theme} theme`, async ({
      launchInstance,
      storageDir,
    }) => {
      const configDir = mkdtempSync(join(tmpdir(), 'notecove-a11y-nag-config-'));
      try {
        const configPath = join(configDir, 'config.json');
        writeFileSync(
          configPath,
          JSON.stringify({
            remoteInstalls: [
              {
                id: 'a11y-stale-cli',
                sshHost: 'a11y-stale-host.example.com',
                kind: 'cli',
                lastDeployedVersion: '0.0.1',
                lastDeployedAt: 1,
              },
            ],
          })
        );

        const { window } = await launchInstance({
          storageDir,
          name: `a11y-remote-install-nag-${theme}`,
          env: { TEST_CONFIG_PATH: configPath },
        });
        await waitForAppReady(window);
        await window.evaluate((t: Theme) => window.electronAPI.theme.set(t), theme);
        await expect
          .poll(() => window.evaluate(() => window.electronAPI.appState.get('themePreset')))
          .toBe(theme);

        const dialog = window.getByRole('dialog', { name: /remote install upgrade available/i });
        await expect(dialog).toBeVisible({ timeout: 10000 });

        const label = `remote-install-upgrade-nag [${theme}]`;
        const violations = await scanPage(window, { include: '[role="dialog"]' });
        record(label, violations);
        if (!process.env.A11Y_REPORT_FILE) {
          expect(violations, formatViolations(violations)).toEqual([]);
        }
      } finally {
        rmSync(configDir, { recursive: true, force: true });
      }
    });
  }
});

// PrintPreviewWindow (gh#104) requires a note or task to already be selected before it
// can be opened, so it doesn't fit openSurface()'s plain clickMenu flow. Opened directly
// via the window API (same call the menu handler makes) for both the note and task
// print-preview variants.
test.describe('Accessibility audit: PrintPreviewWindow (axe, WCAG 2.2 AA)', () => {
  for (const theme of THEMES) {
    test(`print preview window (note and task) in the ${theme} theme`, async ({
      electronApp,
      page,
    }) => {
      await waitForAppReady(page);
      await waitForEditorReady(page, { timeout: 15000 });
      await page.evaluate((t: Theme) => window.electronAPI.theme.set(t), theme);
      await expect
        .poll(() => page.evaluate(() => window.electronAPI.appState.get('themePreset')))
        .toBe(theme);

      const failures: string[] = [];

      await test.step(`print-preview-note [${theme}]`, async () => {
        const createButton = page.locator('#middle-panel button[title="Create note"]');
        await createButton.click();
        await waitForNoteCreated(page);
        const noteId = await page.evaluate(
          () =>
            document
              .querySelector('#middle-panel [data-testid="note-list-item"].Mui-selected')
              ?.getAttribute('data-note-id') ?? null
        );
        if (!noteId) {
          failures.push(`print-preview-note [${theme}]: could not open surface (no note id)`);
          return;
        }

        const opened = electronApp.waitForEvent('window', { timeout: 15000 });
        await page.evaluate((id) => window.electronAPI.window.openPrintPreview(id), noteId);
        const printWindow = await opened;
        await printWindow.waitForLoadState('load');
        await printWindow
          .locator('[data-testid="paper-size-select"][role="combobox"]')
          .waitFor({ state: 'visible', timeout: 15000 });

        const label = `print-preview-note [${theme}]`;
        const violations = await scanPage(printWindow);
        record(label, violations);
        if (violations.length > 0) failures.push(`${label}\n${formatViolations(violations)}`);
        await printWindow.close();
      });

      await test.step(`print-preview-task [${theme}]`, async () => {
        const { task } = await createTestProjectWithTask(page, {
          projectName: 'A11y Print Task Project',
          slugPrefix: `A11YP${Date.now() % 100000}`,
          taskTitle: 'A11y Print Task',
        });

        const opened = electronApp.waitForEvent('window', { timeout: 15000 });
        await page.evaluate((id) => window.electronAPI.window.openPrintPreviewForTask(id), task.id);
        const printWindow = await opened;
        await printWindow.waitForLoadState('load');
        await printWindow
          .locator('[data-testid="paper-size-select"][role="combobox"]')
          .waitFor({ state: 'visible', timeout: 15000 });

        const label = `print-preview-task [${theme}]`;
        const violations = await scanPage(printWindow);
        record(label, violations);
        if (violations.length > 0) failures.push(`${label}\n${formatViolations(violations)}`);
        await printWindow.close();
      });

      if (process.env.A11Y_REPORT_FILE) {
        console.log(`[a11y-audit] print-preview ${theme}: scanned`);
      } else {
        expect(failures, failures.join('\n\n')).toEqual([]);
      }
    });
  }
});
