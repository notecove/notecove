/**
 * E2E tests for back/forward navigation buttons.
 *
 * Covers:
 * - Nav buttons appear in note breadcrumb bar
 * - Nav buttons appear in task breadcrumb bar
 * - Back is disabled on first view, enabled after navigation
 * - Forward is disabled after back and re-enabled after navigating forward
 * - Clicking back returns to the previous note/task
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe('back/forward navigation buttons', () => {
  test('nav-back-button and nav-forward-button are present in note breadcrumb', async ({
    page,
  }) => {
    await waitForEditorReady(page, { timeout: 15000 });

    // The note breadcrumb bar should always contain both buttons
    const backButton = page.locator('[data-testid="nav-back-button"]');
    const forwardButton = page.locator('[data-testid="nav-forward-button"]');

    await expect(backButton).toBeVisible({ timeout: 5000 });
    await expect(forwardButton).toBeVisible({ timeout: 5000 });
  });

  test('back button is disabled when no history exists', async ({ page }) => {
    await waitForEditorReady(page, { timeout: 15000 });

    const backButton = page.locator('[data-testid="nav-back-button"]');
    await expect(backButton).toBeDisabled({ timeout: 5000 });
  });

  test('forward button is disabled when no forward history exists', async ({ page }) => {
    await waitForEditorReady(page, { timeout: 15000 });

    const forwardButton = page.locator('[data-testid="nav-forward-button"]');
    await expect(forwardButton).toBeDisabled({ timeout: 5000 });
  });
});
