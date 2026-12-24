/**
 * E2E tests: turning encryption on shows a beta warning and needs an acknowledgement (GH #49).
 * Decrypting is exempt.
 */

import { test, expect, electron, MAIN_PATH, clearMacOSSavedState } from './fixtures';
import { ENCRYPTION_BETA_ACK_LABEL, ENCRYPTION_BETA_CONVERT_NOTE } from '@notecove/shared';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { scanPage, formatViolations } from './utils/axe-scan';

test.describe('encryption beta warning', () => {
  test('profile wizard: Next is blocked until the beta warning is acknowledged', async () => {
    clearMacOSSavedState();
    const userDataDir = mkdtempSync(join(tmpdir(), 'notecove-beta-wizard-'));
    const app = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${userDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: undefined,
        E2E_FAST_SHUTDOWN: '1',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
        E2E_WIZARD_TEST: '1',
        E2E_SKIP_LEGAL: '1',
      },
      timeout: 60000,
    });
    try {
      const page = await app.firstWindow();
      await page.waitForSelector('text=Select Profile', { timeout: 15000 });
      await page.locator('button:has-text("+ New Profile")').click();
      await page.fill('#profileName', 'Beta Profile');
      await page.locator('button:has-text("Next")').click();
      await page.locator('[data-testid="mode-card-local"]').click();
      await page.locator('button:has-text("Next")').click();
      await page.waitForSelector('text=Local Storage', { timeout: 5000 });

      const next = page.locator('button:has-text("Next")');
      await expect(page.getByRole('note').filter({ hasText: 'in beta' })).toHaveCount(0);
      await page.getByLabel('Encrypt my notes').check();
      const warning = page.getByRole('note').filter({ hasText: 'in beta' });
      await expect(warning).toBeVisible();

      await page.getByLabel('Passphrase', { exact: true }).fill('a beta passphrase');
      await page.getByLabel('Confirm passphrase').fill('a beta passphrase');
      await expect(next).toBeDisabled();

      await page.getByLabel(ENCRYPTION_BETA_ACK_LABEL).check();
      await expect(next).toBeEnabled();

      const violations = await scanPage(page);
      expect(violations, formatViolations(violations)).toEqual([]);
    } finally {
      await app.close().catch(() => undefined);
      rmSync(userDataDir, { recursive: true, force: true });
      clearMacOSSavedState();
    }
  }, 90000);

  test('convert dialog: Encrypt is gated on the acknowledgement', async ({ launchInstance }) => {
    const parent = mkdtempSync(join(tmpdir(), 'notecove-beta-convert-'));
    try {
      const { app, window: page } = await launchInstance({ name: `beta-convert-${Date.now()}` });
      await waitForEditorReady(page, { timeout: 20000 });

      await page.locator('button[title="Settings"]').click();
      const settings = page.locator('[role="dialog"]', { hasText: 'Settings' });
      // Right-click the first (plaintext) storage space
      await settings.getByText('Test Storage', { exact: true }).first().click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Encrypt…' }).click();

      const dialog = page.locator('[role="dialog"]', { hasText: 'Encrypt storage space' });
      await expect(dialog.getByRole('note').filter({ hasText: 'in beta' })).toBeVisible();
      await expect(dialog.getByText(ENCRYPTION_BETA_CONVERT_NOTE)).toBeVisible();

      await app.evaluate(({ dialog }, dir) => {
        dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [dir] });
      }, parent);
      await dialog.getByRole('button', { name: 'Choose location…' }).click();
      await expect(dialog.getByText(parent)).toBeVisible();
      await dialog.getByLabel('Passphrase', { exact: true }).fill('a beta passphrase');
      await dialog.getByLabel('Confirm passphrase').fill('a beta passphrase');
      const encrypt = dialog.getByRole('button', { name: 'Encrypt', exact: true });
      await expect(encrypt).toBeDisabled();
      await dialog.getByLabel(ENCRYPTION_BETA_ACK_LABEL).check();
      await expect(encrypt).toBeEnabled();
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });
});
