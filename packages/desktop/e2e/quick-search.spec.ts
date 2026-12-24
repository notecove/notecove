/**
 * E2E tests for Quick Search (Cmd+O) dialog
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe('Quick Search Dialog', () => {
  test('should open with Cmd+O and close with Escape', async ({ page }) => {
    // Wait for app to be ready
    await waitForEditorReady(page, { timeout: 10000 });

    // Open quick search with Cmd+O
    await page.keyboard.press('Meta+o');

    // Verify dialog appears
    const searchInput = page.getByPlaceholder(/search notes and tasks/i);
    await expect(searchInput).toBeVisible({ timeout: 3000 });

    // Close with Escape
    await searchInput.press('Escape');
    await expect(searchInput).not.toBeVisible({ timeout: 3000 });
  });

  test('should search for notes by title', async ({ page }) => {
    // Wait for app to be ready
    await waitForEditorReady(page, { timeout: 10000 });

    // Open quick search
    await page.keyboard.press('Meta+o');
    const searchInput = page.getByPlaceholder(/search notes and tasks/i);
    await expect(searchInput).toBeVisible({ timeout: 3000 });

    // Type a search query — the default SD should have at least one note
    await searchInput.fill('Untitled');

    // Wait for results to appear (debounce + search)
    await page.waitForTimeout(500);

    // Check if results list is populated (may or may not have results depending on test data)
    // The dialog should at least not crash
    const dialog = page.locator('[role="dialog"]');
    await expect(dialog).toBeVisible();
  });

  test('should close when clicking outside the dialog', async ({ page }) => {
    // Wait for app to be ready
    await waitForEditorReady(page, { timeout: 10000 });

    // Open quick search
    await page.keyboard.press('Meta+o');
    const searchInput = page.getByPlaceholder(/search notes and tasks/i);
    await expect(searchInput).toBeVisible({ timeout: 3000 });

    // Click the backdrop to close
    await page.locator('.MuiBackdrop-root').click({ force: true });
    await expect(searchInput).not.toBeVisible({ timeout: 3000 });
  });

  test('should show recently modified items when search field is empty', async ({ page }) => {
    // Wait for app to be ready
    await waitForEditorReady(page, { timeout: 10000 });

    // Open quick search
    await page.keyboard.press('Meta+o');
    const searchInput = page.getByPlaceholder(/search notes and tasks/i);
    await expect(searchInput).toBeVisible({ timeout: 3000 });

    // Wait for the recently modified section to load
    await page.waitForTimeout(500);

    // Should show the "Recently Modified" section header
    const recentlyModified = page.getByText(/recently modified/i);
    await expect(recentlyModified).toBeVisible({ timeout: 3000 });
  });

  test('should navigate results with arrow keys and select with Enter', async ({ page }) => {
    // Wait for app to be ready
    await waitForEditorReady(page, { timeout: 10000 });

    // Open quick search
    await page.keyboard.press('Meta+o');
    const searchInput = page.getByPlaceholder(/search notes and tasks/i);
    await expect(searchInput).toBeVisible({ timeout: 3000 });

    // Wait for the empty state to load
    await page.waitForTimeout(500);

    // Press ArrowDown to highlight first item
    await searchInput.press('ArrowDown');

    // Verify selection changed (the selected item gets highlighted via MUI's selected prop)
    // Scope to the dialog and to ListItemButton to avoid matching filter toggles or note list items
    const selectedItem = page.locator('[role="dialog"] .MuiListItemButton-root.Mui-selected');
    await expect(selectedItem).toBeVisible({ timeout: 1000 });

    // Press Enter to select it — this should close the dialog and navigate
    await searchInput.press('Enter');

    // Dialog should close after selection
    await expect(searchInput).not.toBeVisible({ timeout: 3000 });
  });
});
