/**
 * E2E test for Tools -> Headless -> Install CLI on Remote Host... (gh#84a-remote / gh#84b).
 *
 * Drives the dialog end-to-end through the real IPC handler and the real
 * `installCliOnRemote` (from @notecove/cli/lib) — only the `ssh`/`scp` child processes it
 * spawns are replaced, by prepending a directory of fake `ssh`/`scp` scripts to PATH for
 * the whole Electron process (mirroring the HOME-override technique in
 * cli-reinstall.spec.ts). This avoids any real network access while still exercising the
 * genuine menu -> dialog -> IPC -> remote-cli-provision code path.
 *
 * Playwright cannot synthesize a real keypress/click that reaches Electron's native menu
 * system (handled by the OS/main process, not the renderer), so this invokes the menu
 * item's click() handler directly — the identical code path a real click triggers (see the
 * same established pattern in cli-reinstall.spec.ts).
 */

import { mkdtempSync, rmSync, writeFileSync, chmodSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { test, expect, type Page, type ElectronApplication } from './fixtures';
import type { Locator } from '@playwright/test';
import { waitForAppReady } from './utils/e2e-wait-helpers';

function makeFakeSshBinDir(scriptBody: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'notecove-e2e-fake-ssh-'));
  const sshPath = join(dir, 'ssh');
  writeFileSync(sshPath, `#!/bin/sh\n${scriptBody}\n`);
  chmodSync(sshPath, 0o755);
  const scpPath = join(dir, 'scp');
  writeFileSync(scpPath, '#!/bin/sh\nexit 0\n');
  chmodSync(scpPath, 0o755);
  return dir;
}

async function openDialog(electronApp: ElectronApplication, page: Page): Promise<Locator> {
  await electronApp.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu();
    if (!menu) throw new Error('No application menu found');
    const toolsMenu = menu.items.find((item) => item.label === 'Tools');
    if (!toolsMenu?.submenu) throw new Error('Tools menu not found');
    const headlessMenu = toolsMenu.submenu.items.find((item) => item.label === 'Headless');
    if (!headlessMenu?.submenu) throw new Error('Headless submenu not found');
    const installItem = headlessMenu.submenu.items.find(
      (item) => item.label === 'Install CLI on Remote Host...'
    );
    if (!installItem) throw new Error('Install CLI on Remote Host... menu item not found');
    if (installItem.click) {
      installItem.click({}, undefined as any, undefined as any);
    }
  });

  const dialog = page.getByRole('dialog', { name: 'Install CLI on Remote Host' });
  await expect(dialog).toBeVisible({ timeout: 5000 });
  return dialog;
}

test.describe('Tools > Headless > Install CLI on Remote Host...', () => {
  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);
  });

  test.describe('notecove already present on the remote', () => {
    const fakeSshDir = makeFakeSshBinDir(
      `case "$2" in
  *"which notecove"*) echo "/home/testuser/.local/bin/notecove"; exit 0 ;;
esac
exit 0`
    );
    test.use({ extraEnv: { PATH: `${fakeSshDir}:${process.env['PATH'] ?? ''}` } });
    test.afterAll(() => {
      rmSync(fakeSshDir, { recursive: true, force: true });
    });

    test('reports success without re-installing', async ({ page, electronApp }) => {
      const dialog = await openDialog(electronApp, page);

      await dialog.getByLabel('Remote host').fill('testuser@fakehost');
      const installButton = dialog.getByRole('button', { name: 'Install' });
      await expect(installButton).toBeEnabled();
      await installButton.click();

      await expect(
        dialog.getByTestId('remote-cli-install-log').getByText(/Checking for existing notecove/)
      ).toBeVisible({ timeout: 10000 });

      await expect(dialog.getByTestId('remote-cli-install-result')).toContainText(
        'Install complete',
        { timeout: 10000 }
      );

      const doneButton = dialog.getByRole('button', { name: 'Done' });
      await doneButton.click();
      await expect(dialog).toBeHidden({ timeout: 5000 });
    });
  });

  test.describe('ssh connection failure', () => {
    // sshExec rejects with a generic "SSH command failed (exit N): <cmd>" message on any
    // non-zero exit — it does not surface stderr — so the fake script only needs to fail.
    const fakeSshDir = makeFakeSshBinDir('exit 255');
    test.use({ extraEnv: { PATH: `${fakeSshDir}:${process.env['PATH'] ?? ''}` } });
    test.afterAll(() => {
      rmSync(fakeSshDir, { recursive: true, force: true });
    });

    test('shows the ssh error in the dialog', async ({ page, electronApp }) => {
      const dialog = await openDialog(electronApp, page);

      await dialog.getByLabel('Remote host').fill('testuser@fakehost');
      await dialog.getByRole('button', { name: 'Install' }).click();

      await expect(dialog.getByTestId('remote-cli-install-result')).toContainText(
        'SSH command failed (exit 255)',
        { timeout: 10000 }
      );

      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect(dialog).toBeHidden({ timeout: 5000 });
    });
  });
});
