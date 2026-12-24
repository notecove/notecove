/**
 * E2E test for Tools -> CLI -> Reinstall CLI... (gh#84a-local).
 *
 * Reinstall calls the real wrapper-script installer (installWrapper()), which writes to
 * $HOME/.local/bin/notecove. To avoid touching the developer's real home directory, this
 * suite overrides HOME via extraEnv to an isolated temp directory for the whole file.
 *
 * Playwright cannot synthesize a real keypress/click that reaches Electron's native menu
 * system (handled by the OS/main process, not the renderer), so this invokes the menu
 * item's click() handler directly — the identical code path a real click triggers (see the
 * same established pattern in backlinks-keyboard-shortcut.spec.ts).
 */

import { mkdtempSync, rmSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { test, expect } from './fixtures';
import { waitForAppReady } from './utils/e2e-wait-helpers';

const fakeHome = mkdtempSync(join(tmpdir(), 'notecove-e2e-cli-reinstall-home-'));

test.afterAll(() => {
  rmSync(fakeHome, { recursive: true, force: true });
});

test.describe('Tools > CLI > Reinstall CLI...', () => {
  test.use({ extraEnv: { HOME: fakeHome } });

  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);
  });

  test('reinstalls the CLI wrapper script via the menu', async ({ page, electronApp }) => {
    await electronApp.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu();
      if (!menu) throw new Error('No application menu found');
      const toolsMenu = menu.items.find((item) => item.label === 'Tools');
      if (!toolsMenu?.submenu) throw new Error('Tools menu not found');
      const cliMenu = toolsMenu.submenu.items.find((item) => item.label === 'CLI');
      if (!cliMenu?.submenu) throw new Error('CLI submenu not found');
      const reinstall = cliMenu.submenu.items.find((item) => item.label === 'Reinstall CLI...');
      if (!reinstall) throw new Error('Reinstall CLI... menu item not found');
      if (reinstall.click) {
        reinstall.click({}, undefined as any, undefined as any);
      }
    });

    const dialog = page.getByRole('dialog', { name: 'Reinstall CLI' });
    await expect(dialog).toBeVisible({ timeout: 5000 });

    const reinstallButton = dialog.getByRole('button', { name: 'Reinstall' });
    await expect(reinstallButton).toBeEnabled({ timeout: 5000 });
    await reinstallButton.click();

    await expect(dialog.getByText('CLI reinstalled successfully.')).toBeVisible({
      timeout: 10000,
    });

    expect(existsSync(join(fakeHome, '.local', 'bin', 'notecove'))).toBe(true);
  });
});
