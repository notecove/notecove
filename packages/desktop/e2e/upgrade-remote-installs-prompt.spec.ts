/**
 * E2E test for the remote-install upgrade-nag prompt (gh#84/gh#85, Phase 8).
 *
 * Seeds AppConfig.remoteInstalls directly via TEST_CONFIG_PATH (no real ssh involved
 * except for the "Upgrade Now" test) with a stale, non-snoozed entry, then verifies the
 * prompt that auto-opens at startup: lists the entry, "Remind Me Later" records a
 * snooze (persisted to AppConfig.remoteInstallUpgradeSnoozes) and closes the prompt,
 * "Upgrade Now" re-runs the real install (against a fake ssh host) and closes the
 * prompt once the row is removed, and a second tab never re-shows it — the startup
 * claim is per-session, mirroring claimStartupWhatsNew (see tabs.spec.ts).
 */

import { mkdtempSync, rmSync, writeFileSync, chmodSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { test, expect } from './fixtures';
import { waitForAppReady } from './utils/e2e-wait-helpers';

function seedConfig(dir: string, remoteInstalls: unknown[]): string {
  const configPath = join(dir, 'config.json');
  writeFileSync(configPath, JSON.stringify({ remoteInstalls }, null, 2));
  return configPath;
}

/** Fake `ssh`/`scp` reporting notecove already present, so the cli upgrade completes
 * without touching the (nonexistent) tarball resolution path (mirrors
 * manage-remote-installs.spec.ts's makeFakeSshBinDir). */
function makeFakeSshBinDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'notecove-e2e-fake-ssh-nag-'));
  const sshPath = join(dir, 'ssh');
  writeFileSync(
    sshPath,
    `#!/bin/sh
case "$2" in
  *"which notecove"*) echo "/home/testuser/.local/bin/notecove"; exit 0 ;;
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

test.describe('Remote install upgrade-nag prompt', () => {
  let configDir: string;

  test.beforeEach(() => {
    configDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-nag-config-'));
  });

  test.afterEach(() => {
    rmSync(configDir, { recursive: true, force: true });
  });

  test('shows a stale entry at startup; "Remind Me Later" snoozes and persists it', async ({
    launchInstance,
    storageDir,
  }) => {
    const configPath = seedConfig(configDir, [
      {
        id: 'stale-cli-1',
        sshHost: 'stale-host.example.com',
        kind: 'cli',
        lastDeployedVersion: '0.0.1',
        lastDeployedAt: 1,
      },
    ]);
    const { window } = await launchInstance({
      storageDir,
      name: 'nag-snooze',
      env: { TEST_CONFIG_PATH: configPath },
    });
    await waitForAppReady(window);

    const dialog = window.getByRole('dialog', { name: /remote install upgrade available/i });
    await expect(dialog).toBeVisible({ timeout: 10000 });
    const row = dialog.getByRole('row', { name: /stale-host\.example\.com/ });
    await expect(row).toBeVisible();
    await expect(row).toContainText('0.0.1');

    await dialog
      .getByRole('button', { name: /remind me later.*stale-host\.example\.com/i })
      .click();
    await expect(dialog).toBeHidden({ timeout: 5000 });

    const saved = JSON.parse(readFileSync(configPath, 'utf-8')) as {
      remoteInstallUpgradeSnoozes?: Record<string, number>;
    };
    expect(saved.remoteInstallUpgradeSnoozes?.['stale-cli-1']).toBeGreaterThan(Date.now() - 10000);
  });

  test('"Upgrade Now" re-runs the install for a stale entry and closes the prompt', async ({
    launchInstance,
    storageDir,
  }) => {
    const fakeSshDir = makeFakeSshBinDir();
    try {
      const configPath = seedConfig(configDir, [
        {
          id: 'stale-cli-2',
          sshHost: 'upgrade-host.example.com',
          kind: 'cli',
          lastDeployedVersion: '0.0.1',
          lastDeployedAt: 1,
        },
      ]);
      const { window } = await launchInstance({
        storageDir,
        name: 'nag-upgrade',
        env: {
          TEST_CONFIG_PATH: configPath,
          PATH: `${fakeSshDir}:${process.env['PATH'] ?? ''}`,
        },
      });
      await waitForAppReady(window);

      const dialog = window.getByRole('dialog', { name: /remote install upgrade available/i });
      await expect(dialog).toBeVisible({ timeout: 10000 });
      const row = dialog.getByRole('row', { name: /upgrade-host\.example\.com/ });
      await expect(row).toBeVisible();

      await dialog
        .getByRole('button', { name: /upgrade now.*upgrade-host\.example\.com/i })
        .click();
      // The real install runs against the fake ssh host; once it resolves, the row is
      // removed and (being the only stale entry) the prompt closes itself.
      await expect(dialog).toBeHidden({ timeout: 15000 });
    } finally {
      rmSync(fakeSshDir, { recursive: true, force: true });
    }
  });

  test('a new tab does not re-show the nag (claimed by the first window)', async ({
    launchInstance,
    storageDir,
  }) => {
    const configPath = seedConfig(configDir, [
      {
        id: 'stale-cli-3',
        sshHost: 'denied-host.example.com',
        kind: 'cli',
        lastDeployedVersion: '0.0.1',
        lastDeployedAt: 1,
      },
    ]);
    const { app, window } = await launchInstance({
      storageDir,
      name: 'nag-denial',
      env: { TEST_CONFIG_PATH: configPath },
    });
    await waitForAppReady(window);

    const dialog = window.getByRole('dialog', { name: /remote install upgrade available/i });
    await expect(dialog).toBeVisible({ timeout: 10000 });

    // Open a new tab (native new-tab -> app-level 'new-window-for-tab').
    const windowPromise = app.waitForEvent('window', { timeout: 10000 });
    await app.evaluate(({ app: electronApp }) => {
      electronApp.emit('new-window-for-tab');
    });
    const newTab = await windowPromise;
    await waitForAppReady(newTab);

    // The session claim belongs to the first window, so the new tab is denied
    // and must NOT show the nag.
    const claimed = await newTab.evaluate(() =>
      (window as any).electronAPI.app.claimStartupRemoteInstallNag()
    );
    expect(claimed).toBe(false);
    await expect(
      newTab.getByRole('dialog', { name: /remote install upgrade available/i })
    ).toHaveCount(0);
  });
});
