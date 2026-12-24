/**
 * E2E Tests for Word Count Settings
 *
 * Regression test for: WordCountSettingsProvider missing from App.tsx,
 * which caused the word count switches to be permanently disabled
 * (context default isLoading: true never resolved).
 *
 * Tests:
 * - Word count switches are enabled (not stuck in loading state)
 * - Toggling "Show word count" shows/hides the status bar display
 * - Settings persist across dialog close/reopen
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe('Word Count Settings', () => {
  test('word count switches are enabled and functional', async ({ launchInstance, storageDir }) => {
    const { window } = await launchInstance({ storageDir });

    await window.waitForLoadState('domcontentloaded');
    await waitForEditorReady(window, { timeout: 15000 });

    // Create a note so we have content for word count to operate on
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+n' : 'Control+n');
    await window.waitForTimeout(500);
    const editor = window.locator('.ProseMirror').first();
    await editor.click();
    await editor.type('hello world this is a test note');
    await window.waitForTimeout(300);

    // Open Settings
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,');
    await expect(window.locator('text=Settings')).toBeVisible({ timeout: 5000 });

    // Navigate to Appearance tab
    const appearanceTab = window.locator('button[role="tab"]', { hasText: 'Appearance' });
    await appearanceTab.click();

    // Find the "Show word count" switch by its label
    const showWordCountLabel = window.locator('text=Show word count in status bar');
    await expect(showWordCountLabel).toBeVisible({ timeout: 5000 });

    // The switch must NOT be disabled — this is the regression check
    const showWordCountSwitch = window
      .locator('label', { hasText: 'Show word count in status bar' })
      .locator('input[type="checkbox"]');
    await expect(showWordCountSwitch).not.toBeDisabled({ timeout: 5000 });

    const includeSubfoldersSwitch = window
      .locator('label', { hasText: 'Include sub-folders in folder word count' })
      .locator('input[type="checkbox"]');
    await expect(includeSubfoldersSwitch).not.toBeDisabled();

    // Toggle "Show word count" on
    const showWordCountToggle = window
      .locator('.MuiFormControlLabel-root', { hasText: 'Show word count in status bar' })
      .locator('.MuiSwitch-input');
    const isChecked = await showWordCountToggle.isChecked();
    if (!isChecked) {
      await showWordCountToggle.click({ force: true });
      await window.waitForTimeout(300);
    }

    // Close settings
    const closeButton = window.locator('button[aria-label="close"]').first();
    await closeButton.click();
    await expect(window.locator('text=Settings')).not.toBeVisible({ timeout: 3000 });

    // Word count display should now be visible in the status bar
    await expect(window.locator('[data-testid="word-count-display"]')).toBeVisible({
      timeout: 5000,
    });

    // Reopen settings — verify the toggle state persisted
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,');
    await expect(window.locator('text=Settings')).toBeVisible({ timeout: 5000 });
    const appearanceTab2 = window.locator('button[role="tab"]', { hasText: 'Appearance' });
    await appearanceTab2.click();

    const showWordCountToggle2 = window
      .locator('.MuiFormControlLabel-root', { hasText: 'Show word count in status bar' })
      .locator('.MuiSwitch-input');
    await expect(showWordCountToggle2).toBeChecked();

    // Toggle it off
    await showWordCountToggle2.click({ force: true });
    await window.waitForTimeout(300);

    const closeButton2 = window.locator('button[aria-label="close"]').first();
    await closeButton2.click();
    await expect(window.locator('text=Settings')).not.toBeVisible({ timeout: 3000 });

    // Word count display should now be gone
    await expect(window.locator('[data-testid="word-count-display"]')).not.toBeVisible({
      timeout: 3000,
    });
  });

  test('reading time toggle is present and functional', async ({ launchInstance, storageDir }) => {
    const { window } = await launchInstance({ storageDir });

    await window.waitForLoadState('domcontentloaded');
    await waitForEditorReady(window, { timeout: 15000 });

    // Open Settings → Appearance tab
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,');
    await expect(window.locator('text=Settings')).toBeVisible({ timeout: 5000 });
    const appearanceTab = window.locator('button[role="tab"]', { hasText: 'Appearance' });
    await appearanceTab.click();

    // Reading time toggle should be present and enabled (not stuck in loading)
    const readingTimeLabel = window.locator('text=Show reading time estimate');
    await expect(readingTimeLabel).toBeVisible({ timeout: 5000 });

    const readingTimeSwitch = window
      .locator('.MuiFormControlLabel-root', { hasText: 'Show reading time estimate' })
      .locator('.MuiSwitch-input');
    await expect(readingTimeSwitch).not.toBeDisabled({ timeout: 5000 });

    // Toggle reading time on
    const isChecked = await readingTimeSwitch.isChecked();
    if (!isChecked) {
      await readingTimeSwitch.click({ force: true });
      await window.waitForTimeout(300);
    }

    // WPM input should appear
    await expect(window.locator('input[aria-label="Reading speed (WPM)"]')).toBeVisible({
      timeout: 3000,
    });

    // Toggle reading time off — WPM input should hide
    await readingTimeSwitch.click({ force: true });
    await window.waitForTimeout(300);
    await expect(window.locator('input[aria-label="Reading speed (WPM)"]')).not.toBeVisible({
      timeout: 3000,
    });
  });

  test('number format dropdown is present in settings', async ({ launchInstance, storageDir }) => {
    const { window } = await launchInstance({ storageDir });

    await window.waitForLoadState('domcontentloaded');
    await waitForEditorReady(window, { timeout: 15000 });

    // Open Settings → Appearance tab
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,');
    await expect(window.locator('text=Settings')).toBeVisible({ timeout: 5000 });
    const appearanceTab = window.locator('button[role="tab"]', { hasText: 'Appearance' });
    await appearanceTab.click();

    // Number format selector should be visible
    await expect(window.locator('#number-format-label')).toBeVisible({ timeout: 5000 });

    // Should default to "System default"
    const select = window.getByRole('combobox', { name: 'Number format' });
    await expect(select).toBeVisible({ timeout: 5000 });
  });
});
