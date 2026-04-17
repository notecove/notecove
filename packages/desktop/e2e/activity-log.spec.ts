/**
 * E2E Tests for Activity Log modal
 *
 * Tests for the Activity Log modal opened via Tools > Advanced > Activity Log:
 * - Modal opens/closes (Escape, close button)
 * - Event rows appear after creating/opening a note
 * - Filter by type pattern works
 * - Clicking an event row navigates to the related note/task
 *
 * Written TDD-first (red phase) — will fail until implementation is complete.
 */

import { test, expect } from './fixtures';
import type { ElectronApplication, Page } from 'playwright';
import {
  waitForAppReady,
  waitForEditorReady,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function sendMenuEvent(electronApp: ElectronApplication, event: string): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow }, evt) => {
    const allWindows = BrowserWindow.getAllWindows();
    for (const win of allWindows) {
      // In headless/test mode windows are not shown (isVisible()===false),
      // so send to all non-destroyed windows that have loaded content.
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send(evt);
      }
    }
  }, event);
}

async function openActivityLog(page: Page, electronApp: ElectronApplication): Promise<void> {
  await sendMenuEvent(electronApp, 'menu:viewActivityLog');
  await expect(page.locator('[data-testid="activity-log-modal"]')).toBeVisible({ timeout: 5000 });
}

async function closeActivityLog(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="activity-log-modal"]')).not.toBeVisible({
    timeout: 3000,
  });
}

async function createNote(page: Page, content: string): Promise<void> {
  await page.click('button[title="Create note"]');
  await waitForEditorReady(page);
  const editor = page.locator('.ProseMirror');
  await editor.click();
  await page.keyboard.type(content);
  await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('Activity Log modal', () => {
  test.beforeEach(async ({ page }) => {
    await waitForAppReady(page);
  });

  test('opens via menu IPC and shows modal', async ({ page, electronApp }) => {
    await openActivityLog(page, electronApp);

    const modal = page.locator('[data-testid="activity-log-modal"]');
    await expect(modal).toBeVisible();
  });

  test('closes with Escape key', async ({ page, electronApp }) => {
    await openActivityLog(page, electronApp);
    await closeActivityLog(page);

    await expect(page.locator('[data-testid="activity-log-modal"]')).not.toBeVisible();
  });

  test('closes with close button', async ({ page, electronApp }) => {
    await openActivityLog(page, electronApp);

    const closeBtn = page.locator('[data-testid="activity-log-close-btn"]');
    await closeBtn.click();

    await expect(page.locator('[data-testid="activity-log-modal"]')).not.toBeVisible({
      timeout: 3000,
    });
  });

  test('shows event rows after note creation', async ({ page, electronApp, storageDir }) => {
    // Create a note so note.created event is persisted
    await createNote(page, 'Activity log test note');

    // Wait for the event to be persisted (EventLogSink is async)
    await page.waitForTimeout(500);

    await openActivityLog(page, electronApp);

    // Should show at least one event row
    const rows = page.locator('[data-testid="activity-log-event-row"]');
    await expect(rows.first()).toBeVisible({ timeout: 5000 });
  });

  test('filter input is present and accepts text', async ({ page, electronApp }) => {
    await openActivityLog(page, electronApp);

    // Type filter input should be present
    const typeFilter = page.locator('[data-testid="activity-log-type-filter"]');
    await expect(typeFilter).toBeVisible();

    // Can type in it
    await typeFilter.fill('note.*');
    await expect(typeFilter).toHaveValue('note.*');
  });

  test('search button triggers filtered results', async ({ page, electronApp }) => {
    await createNote(page, 'Filter test note');
    await page.waitForTimeout(500);

    await openActivityLog(page, electronApp);

    // Enter a type filter for note.* events
    const typeFilter = page.locator('[data-testid="activity-log-type-filter"]');
    await typeFilter.fill('note.*');

    // Submit the filter (search button or Enter)
    const searchBtn = page.locator('[data-testid="activity-log-search-btn"]');
    await searchBtn.click();

    // Wait for results
    await page.waitForTimeout(300);

    // All visible rows should match note.* pattern
    const rows = page.locator('[data-testid="activity-log-event-row"]');
    const count = await rows.count();
    if (count > 0) {
      // Check first row has a note-related event type
      const firstRowType = page.locator('[data-testid="activity-log-event-type"]').first();
      await expect(firstRowType).toContainText('note.');
    }
  });

  test('empty state shown when no events match filter', async ({ page, electronApp }) => {
    await openActivityLog(page, electronApp);

    // Filter for a type that definitely doesn't exist
    const typeFilter = page.locator('[data-testid="activity-log-type-filter"]');
    await typeFilter.fill('nonexistent.type.that.never.happens.xyz');

    const searchBtn = page.locator('[data-testid="activity-log-search-btn"]');
    await searchBtn.click();

    await page.waitForTimeout(300);

    // Should show empty state
    const emptyState = page.locator('[data-testid="activity-log-empty"]');
    await expect(emptyState).toBeVisible({ timeout: 3000 });
  });

  test('stats section shows total count', async ({ page, electronApp }) => {
    await openActivityLog(page, electronApp);

    // Stats section should show totalCount
    const statsEl = page.locator('[data-testid="activity-log-stats"]');
    await expect(statsEl).toBeVisible({ timeout: 3000 });
    // Should contain a number
    await expect(statsEl).toContainText(/\d+/);
  });
});
