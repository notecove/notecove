/**
 * E2E test for Tools -> Headless -> Install Headless on Remote Host... (gh#84a-remote /
 * gh#84c, Phase 6).
 *
 * Drives the dialog end-to-end through the real IPC handler and the real
 * `installHeadlessOnRemote` (from @notecove/cli/lib) — only the `ssh`/`scp` child
 * processes it spawns are replaced, by prepending a directory of fake `ssh`/`scp`
 * scripts to PATH for the whole Electron process (mirroring remote-cli-install.spec.ts).
 * `resolveTarballPath`'s local-build-dir cache is also pre-seeded (via a fake `repoRoot`
 * pointing at a throwaway `headless-release/{version}/{platform}-{arch}/` directory with
 * a dummy binary) so release resolution never attempts a real network download or build —
 * the fake ssh script never actually extracts anything remotely, so the tarball's content
 * is irrelevant.
 *
 * Playwright cannot synthesize a real keypress/click that reaches Electron's native menu
 * system (handled by the OS/main process, not the renderer), so this invokes the menu
 * item's click() handler directly via the `clickMenu` helper — the identical code path a
 * real click triggers.
 */

import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { CLI_VERSION } from '@notecove/cli/lib';
import { test, expect, type Page, type ElectronApplication } from './fixtures';
import type { Locator } from '@playwright/test';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import { clickMenu } from './utils/app-menu';

function makeFakeSshBinDir(scriptBody: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'notecove-e2e-fake-ssh-headless-'));
  const sshPath = join(dir, 'ssh');
  writeFileSync(sshPath, `#!/bin/sh\n${scriptBody}\n`);
  chmodSync(sshPath, 0o755);
  const scpPath = join(dir, 'scp');
  writeFileSync(scpPath, '#!/bin/sh\nexit 0\n');
  chmodSync(scpPath, 0o755);
  return dir;
}

/**
 * A throwaway `repoRoot` containing just enough of a `headless-release/` cache for
 * `resolveLocalBuildDir` (in @notecove/cli's resolve-release-tarball.ts) to find a
 * "pre-built" linux/x64 release, so `installHeadlessOnRemote` never falls through to a
 * real notecove.io download or on-demand build.
 */
function makeFakeRepoRootWithCachedRelease(): string {
  const repoRoot = mkdtempSync(join(tmpdir(), 'notecove-e2e-fake-repo-'));
  const releaseDir = join(repoRoot, 'headless-release', CLI_VERSION, 'linux-x64', 'run');
  mkdirSync(releaseDir, { recursive: true });
  const binPath = join(releaseDir, 'notecove-headless');
  writeFileSync(binPath, '#!/bin/sh\nexit 0\n');
  chmodSync(binPath, 0o755);
  return repoRoot;
}

async function openDialog(electronApp: ElectronApplication, page: Page): Promise<Locator> {
  await clickMenu(electronApp, ['Tools', 'Headless', 'Install Headless on Remote Host...']);
  const dialog = page.getByRole('dialog', { name: 'Install Headless on Remote Host' });
  await expect(dialog).toBeVisible({ timeout: 5000 });
  return dialog;
}

test.describe('Tools > Headless > Install Headless on Remote Host...', () => {
  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);
  });

  test.describe('fresh remote, no profiles.json yet', () => {
    const fakeRepoRoot = makeFakeRepoRootWithCachedRelease();
    const fakeSshDir = makeFakeSshBinDir(
      `case "$2" in
  *"uname -s"*) echo "Linux"; exit 0 ;;
  *"uname -m"*) echo "x86_64"; exit 0 ;;
  *"profiles.json"*) echo "MISSING"; exit 0 ;;
  *"echo \\$HOME"*) echo "/home/testuser"; exit 0 ;;
esac
exit 0`
    );
    test.use({ extraEnv: { PATH: `${fakeSshDir}:${process.env['PATH'] ?? ''}` } });
    test.afterAll(() => {
      rmSync(fakeSshDir, { recursive: true, force: true });
      rmSync(fakeRepoRoot, { recursive: true, force: true });
    });

    test('deploys the release and enables the service', async ({ page, electronApp }) => {
      const dialog = await openDialog(electronApp, page);

      await dialog.getByLabel('Remote host').fill('testuser@fakehost');
      await dialog.getByLabel('Repository root').fill(fakeRepoRoot);
      const installButton = dialog.getByRole('button', { name: 'Install' });
      await expect(installButton).toBeEnabled();
      await installButton.click();

      await expect(
        dialog.getByTestId('remote-headless-install-log').getByText(/Detecting remote platform/)
      ).toBeVisible({ timeout: 10000 });

      await expect(dialog.getByTestId('remote-headless-install-result')).toContainText(
        'Install complete',
        { timeout: 15000 }
      );
      await expect(
        dialog.getByTestId('remote-headless-install-log').getByText(/running on testuser@fakehost/)
      ).toBeVisible();

      const doneButton = dialog.getByRole('button', { name: 'Done' });
      await doneButton.click();
      await expect(dialog).toBeHidden({ timeout: 5000 });
    });
  });

  test.describe('profile name mismatch against an existing remote profile', () => {
    const fakeRepoRoot = makeFakeRepoRootWithCachedRelease();
    const fakeSshDir = makeFakeSshBinDir(
      `case "$2" in
  *"uname -s"*) echo "Linux"; exit 0 ;;
  *"uname -m"*) echo "x86_64"; exit 0 ;;
  *"profiles.json"*) echo '{"profiles":[{"id":"abc","name":"work","isDev":false,"created":1,"lastUsed":1}],"defaultProfileId":"abc","skipPicker":false}'; exit 0 ;;
  *"echo \\$HOME"*) echo "/home/testuser"; exit 0 ;;
esac
exit 0`
    );
    test.use({ extraEnv: { PATH: `${fakeSshDir}:${process.env['PATH'] ?? ''}` } });
    test.afterAll(() => {
      rmSync(fakeSshDir, { recursive: true, force: true });
      rmSync(fakeRepoRoot, { recursive: true, force: true });
    });

    test('surfaces the mismatch warning in the progress log', async ({ page, electronApp }) => {
      const dialog = await openDialog(electronApp, page);

      await dialog.getByLabel('Remote host').fill('testuser@fakehost');
      await dialog.getByLabel('Repository root').fill(fakeRepoRoot);
      await dialog.getByRole('button', { name: 'Install' }).click();

      await expect(
        dialog
          .getByTestId('remote-headless-install-log')
          .getByText(/Profile 'default' not found among existing profiles \[work\]/)
      ).toBeVisible({ timeout: 15000 });

      await expect(dialog.getByTestId('remote-headless-install-result')).toContainText(
        'Install complete',
        { timeout: 15000 }
      );

      await dialog.getByRole('button', { name: 'Done' }).click();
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

      await expect(dialog.getByTestId('remote-headless-install-result')).toContainText(
        'SSH command failed (exit 255)',
        { timeout: 10000 }
      );

      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect(dialog).toBeHidden({ timeout: 5000 });
    });
  });
});
