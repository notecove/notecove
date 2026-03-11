/**
 * E2E tests for CLI Auth Settings tab
 *
 * Tests:
 * - CLI Keys tab appears in Settings dialog
 * - Empty state when no CLI keys exist
 * - Displays CLI auth entries with scope details
 * - Secret masking and reveal toggle
 * - Revoke single key with confirmation
 * - Revoke all keys with confirmation
 *
 * Auth data is seeded via a test-only IPC handler (cli-auth:store) that
 * is registered when NODE_ENV=test. Each test gets its own isolated temp
 * user-data dir with its own DB.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from 'playwright';
import { join, resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

/** Sample CLI authorization entries for testing */
const testAuthorizations = [
  {
    sharedSecret: 'secret-alpha-abc123',
    cwd: '/tmp/test-project-alpha',
    scope: {
      projects: { mode: 'allowlist', allowedSlugs: ['PROJ1', 'PROJ2'] },
      storage: { mode: 'none' },
    },
    createdAt: Date.now() - 86400000, // 1 day ago
  },
  {
    sharedSecret: 'secret-beta-def456',
    cwd: '/tmp/test-project-beta',
    scope: {
      projects: { mode: 'all', allowedSlugs: [] },
      storage: { mode: 'all' },
    },
    createdAt: Date.now() - 3600000, // 1 hour ago
  },
];

/**
 * Seed CLI authorization entries via the test-only cli-auth:store IPC handler.
 * This calls storeCLIAuthorization in the main process through the app's own DB connection.
 */
async function seedAuthEntries(entries: typeof testAuthorizations): Promise<void> {
  for (const entry of entries) {
    await page.evaluate(async (auth) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = (window as any).electronAPI;
      await api.cliAuth.storeAuthorization(auth);
    }, entry);
  }
}

async function openSettingsAndNavigateToCLIKeys(): Promise<void> {
  const isMac = process.platform === 'darwin';
  const modifier = isMac ? 'Meta' : 'Control';
  await page.keyboard.press(`${modifier}+Comma`);

  const settingsDialog = page.locator('[role="dialog"]', { hasText: 'Settings' });
  await expect(settingsDialog).toBeVisible({ timeout: 5000 });

  // Click CLI Keys tab
  await settingsDialog.locator('button[role="tab"]', { hasText: 'CLI Keys' }).click();
  await page.waitForTimeout(500);
}

test.beforeEach(async () => {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-cliauth-'));

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  page = await electronApp.firstWindow();
  await page.waitForSelector('.ProseMirror', { timeout: 15000 });
  await page.waitForTimeout(1000);
}, 60000);

test.afterEach(async () => {
  try {
    await Promise.race([
      electronApp.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
    ]);
  } catch {
    // Ignore close errors
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
});

test.describe('CLI Auth Settings Tab', () => {
  test('CLI Keys tab is visible in Settings dialog', async () => {
    const isMac = process.platform === 'darwin';
    const modifier = isMac ? 'Meta' : 'Control';
    await page.keyboard.press(`${modifier}+Comma`);

    const settingsDialog = page.locator('[role="dialog"]', { hasText: 'Settings' });
    await expect(settingsDialog).toBeVisible({ timeout: 5000 });

    const cliKeysTab = settingsDialog.locator('button[role="tab"]', { hasText: 'CLI Keys' });
    await expect(cliKeysTab).toBeVisible();
  });

  test('shows empty state when no CLI keys exist', async () => {
    // No seeding — DB has empty cli_authorizations table
    await openSettingsAndNavigateToCLIKeys();

    // Should show heading
    await expect(page.getByRole('heading', { name: 'CLI Authorization Keys' })).toBeVisible({
      timeout: 5000,
    });

    // Should show empty state message with 'notecove init' instruction
    await expect(page.getByText('notecove init')).toBeVisible();
  });

  test('displays CLI auth entries with scope details', async () => {
    await seedAuthEntries(testAuthorizations);

    await openSettingsAndNavigateToCLIKeys();

    // Should show both auth entries — use getByText to avoid regex interpretation
    await expect(page.getByText('/tmp/test-project-alpha')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('/tmp/test-project-beta')).toBeVisible();

    // Should show key count
    await expect(page.getByText('Active Keys (2)')).toBeVisible();

    // Should show project scope details
    await expect(page.getByText('PROJ1')).toBeVisible(); // allowlist slug chip
    await expect(page.getByText('PROJ2')).toBeVisible();
    await expect(page.getByText('All projects')).toBeVisible(); // beta's scope

    // Should show notes scope details
    await expect(page.getByText('No notes access')).toBeVisible(); // alpha's scope
    await expect(page.getByText('All notes', { exact: true })).toBeVisible(); // beta's scope
  });

  test('secret is masked by default and can be revealed', async () => {
    // Use only ONE auth entry to avoid multiple masked-secret matches
    await seedAuthEntries([testAuthorizations[0]]);

    await openSettingsAndNavigateToCLIKeys();

    // Wait for the entry to appear
    await expect(page.getByText('/tmp/test-project-alpha')).toBeVisible({ timeout: 5000 });

    // Should show masked secret (dots) — use first() since the text could match elsewhere
    await expect(page.getByText('••••••••••••••••').first()).toBeVisible();

    // Should NOT show the actual secret
    await expect(page.getByText('secret-alpha-abc123')).not.toBeVisible();

    // Click the reveal button (eye icon)
    const revealButton = page.locator('button[title="Show secret"]');
    await revealButton.click();
    await page.waitForTimeout(300);

    // Now the actual secret should be visible
    await expect(page.getByText('secret-alpha-abc123')).toBeVisible();

    // Click hide button
    const hideButton = page.locator('button[title="Hide secret"]');
    await hideButton.click();
    await page.waitForTimeout(300);

    // Secret should be masked again
    await expect(page.getByText('secret-alpha-abc123')).not.toBeVisible();
  });

  test('revoke single key with confirmation dialog', async () => {
    await seedAuthEntries(testAuthorizations);

    await openSettingsAndNavigateToCLIKeys();

    // Wait for entries to load
    await expect(page.getByText('Active Keys (2)')).toBeVisible({ timeout: 5000 });

    // Click the first Revoke button (not "Revoke All")
    const revokeButtons = page.locator('button:has-text("Revoke"):not(:has-text("Revoke All"))');
    await revokeButtons.first().click();
    await page.waitForTimeout(300);

    // Confirmation dialog should appear
    await expect(page.getByText('Revoke CLI Authorization')).toBeVisible({ timeout: 3000 });
    await expect(page.getByText('Are you sure you want to revoke')).toBeVisible();

    // Confirm revocation — click the Revoke button inside the confirmation dialog
    const confirmDialog = page.locator('[role="dialog"]', {
      hasText: 'Revoke CLI Authorization',
    });
    // The dialog's confirm button has text "Revoke" (not "Revoke All")
    await confirmDialog.locator('button:has-text("Revoke"):not(:has-text("Cancel"))').click();
    await page.waitForTimeout(1000);

    // Should now show only 1 key
    await expect(page.getByText('Active Keys (1)')).toBeVisible({ timeout: 5000 });
  });

  test('revoke all keys with confirmation dialog', async () => {
    await seedAuthEntries(testAuthorizations);

    await openSettingsAndNavigateToCLIKeys();

    await expect(page.getByText('Active Keys (2)')).toBeVisible({ timeout: 5000 });

    // Click Revoke All button
    await page.locator('button', { hasText: 'Revoke All' }).click();
    await page.waitForTimeout(300);

    // Confirmation dialog should appear
    await expect(page.getByText('Revoke All CLI Authorizations')).toBeVisible({ timeout: 3000 });

    // Confirm revoke all
    const confirmDialog = page.locator('[role="dialog"]', {
      hasText: 'Revoke All CLI Authorizations',
    });
    await confirmDialog.locator('button', { hasText: 'Revoke All' }).click();
    await page.waitForTimeout(1000);

    // Should show empty state now
    await expect(page.getByText('notecove init')).toBeVisible({ timeout: 5000 });
  });
});
