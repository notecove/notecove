/**
 * E2E tests for window titlebar
 *
 * Tests that the window title correctly displays [DEV] prefix in dev mode
 * and profile name when selected.
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe('Window Titlebar', () => {
  test('should display [DEV] prefix in dev build', async ({ page }) => {
    // Wait for app to be ready
    await waitForEditorReady(page, { timeout: 15000 });

    // Get the document title from the renderer
    const documentTitle = await page.title();

    // In dev/test mode, title should start with [DEV]
    // Format may be "[DEV] NoteCove" or "[DEV] Note Title - NoteCove"
    expect(documentTitle).toMatch(/^\[DEV\] /);
  });

  test('should include NoteCove in title', async ({ page }) => {
    await waitForEditorReady(page, { timeout: 15000 });

    const documentTitle = await page.title();

    expect(documentTitle).toContain('NoteCove');
  });

  test('should show note title when a note is selected', async ({ page }) => {
    // Wait for app to be ready and default note to load
    await waitForEditorReady(page, { timeout: 15000 });

    const documentTitle = await page.title();

    // With a note selected, format should be "[DEV] NoteCove - Note Title"
    // The default note typically has a title like "Untitled" or the first line content
    expect(documentTitle).toMatch(/^\[DEV\] NoteCove - .+/);
  });
});
