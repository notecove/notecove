/**
 * E2E test: breadcrumb bar is present when a note is opened via `notecove open`
 *
 * This regression test covers the pool-window race condition where
 * window:configure arrives before React has registered its onWindowConfigure
 * listener, causing the breadcrumb bar to be absent.
 */

import { test, expect } from './fixtures';
import { join, resolve } from 'path';
import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'fs';
import { tmpdir, homedir } from 'os';
import { execSync } from 'child_process';
import type { ElectronApplication } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

const cliPath = resolve(__dirname, '..', '..', 'cli', 'dist', 'index.js');

let testCwd: string;

test.beforeEach(async ({ page }) => {
  testCwd = mkdtempSync(join(tmpdir(), 'notecove-breadcrumb-cwd-'));
  await waitForEditorReady(page, { timeout: 15000 });
  await page.waitForTimeout(3000);
});

test.afterEach(async () => {
  try {
    rmSync(testCwd, { recursive: true, force: true });
  } catch {
    // ignore
  }
});

function runCLI(args: string): string {
  return execSync(`node "${cliPath}" ${args}`, {
    cwd: testCwd,
    encoding: 'utf-8',
    env: { ...process.env, NODE_ENV: 'test' },
    timeout: 10000,
  });
}

function findInstanceByPid(pid: number): { profileId: string } | null {
  const registryDir = join(homedir(), 'Library', 'Application Support', 'Notecove', 'instances');
  try {
    for (const file of readdirSync(registryDir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const info = JSON.parse(readFileSync(join(registryDir, file), 'utf-8'));
        if (info.pid === pid) return { profileId: info.profileId };
      } catch {
        // skip
      }
    }
  } catch {
    // registry dir doesn't exist yet
  }
  return null;
}

async function initCLI(electronApp: ElectronApplication): Promise<void> {
  const electronPid = electronApp.process().pid;
  let profileId: string | undefined;

  for (let i = 0; i < 10; i++) {
    const instance = findInstanceByPid(electronPid);
    if (instance) {
      profileId = instance.profileId;
      break;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }

  if (!profileId) throw new Error(`Failed to find instance with PID ${electronPid}`);

  writeFileSync(
    join(testCwd, '.notecove'),
    JSON.stringify({
      version: 2,
      profileId,
      scope: { projects: { mode: 'all', allowedSlugs: [] }, storage: { mode: 'all' } },
      sharedSecret: 'test-secret',
    })
  );

  // Wait for CLI server to be ready
  for (let i = 0; i < 10; i++) {
    try {
      execSync(`node "${cliPath}" debug`, {
        cwd: testCwd,
        encoding: 'utf-8',
        env: { ...process.env, NODE_ENV: 'test' },
        timeout: 5000,
      });
      break;
    } catch {
      if (i === 9) throw new Error('CLI server failed to start');
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

test.describe('notecove open — breadcrumb bar', () => {
  test('breadcrumb bar is visible after notecove open', async ({ page, electronApp }) => {
    await initCLI(electronApp);

    // Create a note in a folder so the breadcrumb has meaningful content
    const folderOutput = runCLI('folder create "BreadcrumbTestFolder"');
    const folderIdMatch = folderOutput.match(/([a-z0-9]{20,})/);
    expect(folderIdMatch).toBeTruthy();
    const folderId = folderIdMatch![1];

    const noteOutput = runCLI(
      `note create --content "# Breadcrumb Test Note\n\nContent" --folder ${folderId}`
    );
    const noteIdMatch = noteOutput.match(/ID:\s*([a-z0-9]+)/i);
    expect(noteIdMatch).toBeTruthy();
    const noteId = noteIdMatch![1];

    // Listen for a new window BEFORE running notecove open
    const newWindowPromise = electronApp.waitForEvent('window', { timeout: 15000 });

    // Open the note in a minimal window via CLI
    runCLI(`open ${noteId}`);

    // Wait for the new window
    const newWindow = await newWindowPromise;
    await newWindow.waitForLoadState('domcontentloaded');

    // The breadcrumb bar must be visible
    const breadcrumb = newWindow.locator('[data-testid="note-breadcrumb"]');
    await expect(breadcrumb).toBeVisible({ timeout: 10000 });

    // The breadcrumb must not show only the skeleton — it must have resolved content
    // (SD name or folder name as text)
    await expect(newWindow.locator('[data-testid="breadcrumb-skeleton"]')).not.toBeVisible({
      timeout: 8000,
    });

    // There should be at least some breadcrumb text visible
    await expect(breadcrumb).not.toBeEmpty();
  });

  test('breadcrumb is present even when pool window is used immediately after replenishment', async ({
    page,
    electronApp,
  }) => {
    await initCLI(electronApp);

    const noteOutput = runCLI('note create --content "# Pool Race Test\n\nContent"');
    const noteIdMatch = noteOutput.match(/ID:\s*([a-z0-9]+)/i);
    expect(noteIdMatch).toBeTruthy();
    const noteId = noteIdMatch![1];

    // Open the same note twice in quick succession to exhaust and replenish the pool
    const w1Promise = electronApp.waitForEvent('window', { timeout: 15000 });
    runCLI(`open ${noteId}`);
    const w1 = await w1Promise;
    await w1.waitForLoadState('domcontentloaded');

    const w2Promise = electronApp.waitForEvent('window', { timeout: 15000 });
    runCLI(`open ${noteId}`);
    const w2 = await w2Promise;
    await w2.waitForLoadState('domcontentloaded');

    // Both windows must have the breadcrumb
    await expect(w1.locator('[data-testid="note-breadcrumb"]')).toBeVisible({ timeout: 10000 });
    await expect(w2.locator('[data-testid="note-breadcrumb"]')).toBeVisible({ timeout: 10000 });

    // Neither should be stuck on the skeleton
    await expect(w1.locator('[data-testid="breadcrumb-skeleton"]')).not.toBeVisible({
      timeout: 8000,
    });
    await expect(w2.locator('[data-testid="breadcrumb-skeleton"]')).not.toBeVisible({
      timeout: 8000,
    });
  });
});
