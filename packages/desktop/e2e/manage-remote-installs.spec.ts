/**
 * E2E test for Tools -> Headless -> Manage Remote Installs... (gh#84c, Phase 7).
 *
 * Seeds the Phase 4 registry (AppConfig.remoteInstalls) by actually running the real
 * "Install CLI on Remote Host..." and "Install Headless on Remote Host..." dialogs
 * against fake `ssh`/`scp` scripts (mirroring remote-cli-install.spec.ts and
 * remote-headless-install.spec.ts), then drives the Manage Remote Installs dialog
 * end-to-end through the real IPC handlers: list, upgrade (reusing the same real
 * `performRemoteCliInstall`/`performRemoteHeadlessInstall` orchestration against the
 * existing record id), and remove.
 */

import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { CLI_VERSION } from '@notecove/cli/lib';
import { test, expect, type Page, type ElectronApplication } from './fixtures';
import type { Locator } from '@playwright/test';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import { clickMenu } from './utils/app-menu';

/**
 * One fake ssh/scp bin dir that serves both the cli-install and headless-install flows:
 * - `which notecove` (cli-install): reports notecove already present, so the cli install
 *   completes without touching the (nonexistent) tarball resolution path.
 * - `uname -s` / `uname -m` / `profiles.json` / `echo $HOME` (headless-install): reports a
 *   fresh Linux/x64 remote with no profiles.json yet.
 */
function makeFakeSshBinDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'notecove-e2e-fake-ssh-manage-'));
  const sshPath = join(dir, 'ssh');
  writeFileSync(
    sshPath,
    `#!/bin/sh
case "$2" in
  *"which notecove"*) echo "/home/testuser/.local/bin/notecove"; exit 0 ;;
  *"uname -s"*) echo "Linux"; exit 0 ;;
  *"uname -m"*) echo "x86_64"; exit 0 ;;
  *"profiles.json"*) echo "MISSING"; exit 0 ;;
  *"echo \\$HOME"*) echo "/home/testuser"; exit 0 ;;
esac
exit 0
`
  );
  chmodSync(sshPath, 0o755);
  const scpPath = join(dir, 'scp');
  writeFileSync(scpPath, '#!/bin/sh\nexit 0\n');
  chmodSync(scpPath, 0o755);
  return dir;
}

/** A throwaway repoRoot with a cached headless release, so the headless install never
 * attempts a real network download or build (see remote-headless-install.spec.ts). */
function makeFakeRepoRootWithCachedRelease(): string {
  const repoRoot = mkdtempSync(join(tmpdir(), 'notecove-e2e-fake-repo-manage-'));
  const releaseDir = join(repoRoot, 'headless-release', CLI_VERSION, 'linux-x64', 'run');
  mkdirSync(releaseDir, { recursive: true });
  const binPath = join(releaseDir, 'notecove-headless');
  writeFileSync(binPath, '#!/bin/sh\nexit 0\n');
  chmodSync(binPath, 0o755);
  return repoRoot;
}

async function seedCliInstall(
  electronApp: ElectronApplication,
  page: Page,
  sshHost: string
): Promise<void> {
  await clickMenu(electronApp, ['Tools', 'Headless', 'Install CLI on Remote Host...']);
  const dialog = page.getByRole('dialog', { name: 'Install CLI on Remote Host' });
  await expect(dialog).toBeVisible({ timeout: 5000 });

  await dialog.getByLabel('Remote host').fill(sshHost);
  await dialog.getByRole('button', { name: 'Install' }).click();
  await expect(dialog.getByTestId('remote-cli-install-result')).toContainText('Install complete', {
    timeout: 10000,
  });
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden({ timeout: 5000 });
}

async function seedHeadlessInstall(
  electronApp: ElectronApplication,
  page: Page,
  sshHost: string,
  repoRoot: string
): Promise<void> {
  await clickMenu(electronApp, ['Tools', 'Headless', 'Install Headless on Remote Host...']);
  const dialog = page.getByRole('dialog', { name: 'Install Headless on Remote Host' });
  await expect(dialog).toBeVisible({ timeout: 5000 });

  await dialog.getByLabel('Remote host').fill(sshHost);
  await dialog.getByLabel('Repository root').fill(repoRoot);
  await dialog.getByRole('button', { name: 'Install' }).click();
  await expect(dialog.getByTestId('remote-headless-install-result')).toContainText(
    'Install complete',
    { timeout: 15000 }
  );
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden({ timeout: 5000 });
}

async function openManageDialog(electronApp: ElectronApplication, page: Page): Promise<Locator> {
  await clickMenu(electronApp, ['Tools', 'Headless', 'Manage Remote Installs...']);
  const dialog = page.getByRole('dialog', { name: 'Manage Remote Installs' });
  await expect(dialog).toBeVisible({ timeout: 5000 });
  return dialog;
}

test.describe('Tools > Headless > Manage Remote Installs...', () => {
  const fakeSshDir = makeFakeSshBinDir();
  const fakeRepoRoot = makeFakeRepoRootWithCachedRelease();
  test.use({ extraEnv: { PATH: `${fakeSshDir}:${process.env['PATH'] ?? ''}` } });
  test.afterAll(() => {
    rmSync(fakeSshDir, { recursive: true, force: true });
    rmSync(fakeRepoRoot, { recursive: true, force: true });
  });

  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);
  });

  test('lists, upgrades, and removes seeded registry entries', async ({ page, electronApp }) => {
    await seedCliInstall(electronApp, page, 'cli-host.example.com');
    await seedHeadlessInstall(electronApp, page, 'headless-host.example.com', fakeRepoRoot);

    const dialog = await openManageDialog(electronApp, page);

    const cliRow = dialog.getByRole('row', { name: /cli-host\.example\.com/ });
    const headlessRow = dialog.getByRole('row', { name: /headless-host\.example\.com/ });
    await expect(cliRow).toBeVisible({ timeout: 5000 });
    await expect(headlessRow).toBeVisible();
    await expect(cliRow).toContainText('cli');
    await expect(cliRow).toContainText(CLI_VERSION);
    await expect(headlessRow).toContainText('headless');

    // Upgrade re-runs the real install against the existing record id.
    await dialog.getByRole('button', { name: /upgrade.*cli-host\.example\.com/i }).click();
    await expect(
      dialog.getByTestId('manage-remote-installs-log').getByText(/Checking for existing notecove/)
    ).toBeVisible({ timeout: 10000 });
    await expect(cliRow).toBeVisible({ timeout: 10000 });
    await expect(headlessRow).toBeVisible();

    // Remove deletes only the local bookkeeping entry, never touching the remote host.
    await dialog.getByRole('button', { name: /remove.*headless-host\.example\.com/i }).click();
    await expect(headlessRow).toBeHidden({ timeout: 5000 });
    await expect(cliRow).toBeVisible();

    await dialog.getByRole('button', { name: /remove.*cli-host\.example\.com/i }).click();
    await expect(cliRow).toBeHidden({ timeout: 5000 });
    await expect(dialog.getByText(/no remote installs yet/i)).toBeVisible();

    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(dialog).toBeHidden({ timeout: 5000 });
  });
});
