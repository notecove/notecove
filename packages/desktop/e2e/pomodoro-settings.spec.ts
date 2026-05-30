/**
 * E2E Tests for Pomodoro Notification Settings
 *
 * Regression coverage for the 3 new notification setting toggles added to
 * the Pomodoro settings tab. Verifies they are:
 * - Visible in the settings dialog
 * - Not stuck in a disabled/loading state (context is wired correctly)
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe('Pomodoro Settings — notification toggles', () => {
  test('notification toggles are visible and enabled in Pomodoro settings tab', async ({
    launchInstance,
    storageDir,
  }) => {
    const { window } = await launchInstance({ storageDir });

    await window.waitForLoadState('domcontentloaded');
    await waitForEditorReady(window, { timeout: 15000 });

    // Open Settings
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,');
    await expect(window.locator('text=Settings')).toBeVisible({ timeout: 5000 });

    // Navigate to Pomodoro tab
    const pomodoroTab = window.locator('button[role="tab"]', { hasText: 'Pomodoro' });
    await pomodoroTab.click();

    // Verify the 3 new toggles are visible
    await expect(window.locator('text=Play sound when timer completes')).toBeVisible({
      timeout: 5000,
    });
    await expect(
      window.locator('text=Show system notification when timer completes')
    ).toBeVisible();
    await expect(window.locator('text=Flash timer chip when session ends')).toBeVisible();

    // Verify they are NOT disabled (context is properly wired and loaded)
    const soundSwitch = window
      .locator('label', { hasText: 'Play sound when timer completes' })
      .locator('input[type="checkbox"]');
    await expect(soundSwitch).not.toBeDisabled({ timeout: 5000 });

    const osNotifSwitch = window
      .locator('label', { hasText: 'Show system notification when timer completes' })
      .locator('input[type="checkbox"]');
    await expect(osNotifSwitch).not.toBeDisabled();

    const chipPulseSwitch = window
      .locator('label', { hasText: 'Flash timer chip when session ends' })
      .locator('input[type="checkbox"]');
    await expect(chipPulseSwitch).not.toBeDisabled();

    // Verify defaults are off
    await expect(soundSwitch).not.toBeChecked();
    await expect(osNotifSwitch).not.toBeChecked();
    await expect(chipPulseSwitch).not.toBeChecked();
  });
});
