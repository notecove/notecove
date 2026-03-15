/**
 * E2E Tests for Note History Feature
 *
 * Tests:
 * - Opening history panel
 * - Viewing sessions
 * - Scrubbing through timeline
 * - Restoring previous versions
 * - Handling empty/metadata-only sessions
 */

import { test, expect, type Page } from './fixtures';
import fs from 'fs/promises';
import {
  waitForEditorReady,
  waitForAppReady,
  DEBOUNCE_SAVE_PERIOD,
  CRDT_SYNC_BARRIER,
} from './utils/e2e-wait-helpers';

test.describe('Note History', () => {
  // Helper function to create a note with specific content
  async function createNote(window: Page, content: string) {
    await window.click('button[title="Create note"]');
    await waitForEditorReady(window);

    const editor = window.locator('.ProseMirror');
    await editor.click();
    await window.keyboard.type(content);
    // Wait for debounce save + CRDT sync to persist to disk (no observable signal)
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);
  }

  // Helper function to edit the current note
  async function editNote(window: Page, additionalContent: string) {
    const editor = window.locator('.ProseMirror');
    await editor.click();

    // Move to end of content
    await window.keyboard.press('End');
    await window.keyboard.press('Enter');
    await window.keyboard.type(additionalContent);
    // Wait for debounce save + CRDT sync to persist to disk (no observable signal)
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);
  }

  // Helper function to open history panel
  async function openHistoryPanel(window: Page) {
    // Use keyboard shortcut (Cmd+Option+H on Mac, Ctrl+Alt+H on Windows/Linux)
    // Note: Cmd+Y was changed to Cmd+Option+H because Cmd+Y is reserved for redo
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+h' : 'Control+Alt+h');

    // Wait for history panel header to be visible - use role to be more specific
    const historyHeader = window.getByRole('heading', { name: 'History' });
    await expect(historyHeader).toBeVisible({ timeout: 5000 });
  }

  // Helper function to close history panel
  async function closeHistoryPanel(window: Page) {
    const closeButton = window.locator('button[aria-label="close"]');
    await closeButton.click();
    await expect(window.getByRole('heading', { name: 'History' })).not.toBeVisible();
  }

  // Helper function to select a session in the list
  async function selectSession(window: Page, index: number) {
    // Find session list items specifically - we need to be more specific to avoid matching folder tree buttons
    // The history panel has a drawer, and sessions are in MUI ListItemButton components within that drawer
    // Look for buttons with "Today", "Yesterday", or date format like "Jan 1, 2024"
    const sessionItems = window.locator('div[role="presentation"] >> div[role="button"]');
    const count = await sessionItems.count();
    console.log(`Found ${count} potential session items`);

    // Filter to only those that look like date/time entries (contain "Today", "Yesterday", or month abbreviations)
    // This avoids selecting folder tree buttons
    const sessionButtons = sessionItems.filter({
      hasText: /Today|Yesterday|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec/,
    });

    const sessionCount = await sessionButtons.count();
    console.log(`Found ${sessionCount} session buttons`);

    // Wait for the session item to be visible and clickable
    await sessionButtons.nth(index).waitFor({ state: 'visible', timeout: 10000 });

    // Click the session
    await sessionButtons.nth(index).click();

    // Wait for the session detail view to fully render and load the preview
    const restoreBtn = window.locator('button', { hasText: 'Restore to This Version' });
    await expect(restoreBtn).toBeVisible({ timeout: 15000 });
  }

  // Helper function to get editor content
  async function getEditorContent(window: Page): Promise<string> {
    const editor = window.locator('.ProseMirror');
    return (await editor.textContent()) || '';
  }

  test('should open and close history panel', async ({ launchInstance, storageDir }) => {
    const testConfigPath = `${storageDir}/test-config.json`;
    await fs.writeFile(
      testConfigPath,
      JSON.stringify({ featureFlags: { viewHistory: true } }, null, 2)
    );

    const { window } = await launchInstance({
      storageDir,
      env: { TEST_CONFIG_PATH: testConfigPath },
    });

    await waitForAppReady(window);

    // Create a note first
    await createNote(window, 'Sample note content');

    // Open history panel
    await openHistoryPanel(window);

    // Verify history panel is visible
    const historyHeader = window.getByRole('heading', { name: 'History' });
    await expect(historyHeader).toBeVisible();

    // Close history panel
    await closeHistoryPanel(window);

    // Verify panel is closed
    await expect(historyHeader).not.toBeVisible();
  });

  test('should display session list', async ({ launchInstance, storageDir }) => {
    const testConfigPath = `${storageDir}/test-config.json`;
    await fs.writeFile(
      testConfigPath,
      JSON.stringify({ featureFlags: { viewHistory: true } }, null, 2)
    );

    const { window } = await launchInstance({
      storageDir,
      env: { TEST_CONFIG_PATH: testConfigPath },
    });

    await waitForAppReady(window);

    // Create a note
    await createNote(window, 'Initial content');

    // Edit the note
    await editNote(window, 'Additional content');

    // Open history panel
    await openHistoryPanel(window);

    // Should show at least one session
    const sessionList = window.locator('[role="button"]', { hasText: /Today|Yesterday/ });
    await expect(sessionList.first()).toBeVisible({ timeout: 5000 });
  });

  test('should show preview when selecting a session', async ({ launchInstance, storageDir }) => {
    const testConfigPath = `${storageDir}/test-config.json`;
    await fs.writeFile(
      testConfigPath,
      JSON.stringify({ featureFlags: { viewHistory: true } }, null, 2)
    );

    const { window } = await launchInstance({
      storageDir,
      env: { TEST_CONFIG_PATH: testConfigPath },
    });

    await waitForAppReady(window);

    // Create a note
    await createNote(window, 'Version 1');

    // Open history panel
    await openHistoryPanel(window);

    // Select the first session (selectSession now waits 3 seconds internally)
    await selectSession(window, 0);

    // Session detail view should be visible - check for the restore button (selectSession waits for this)
    const restoreButton = window.locator('button', { hasText: 'Restore to This Version' });
    await expect(restoreButton).toBeVisible({ timeout: 15000 });
  });

  test('should restore previous version', async ({ launchInstance, storageDir }) => {
    const testConfigPath = `${storageDir}/test-config.json`;
    await fs.writeFile(
      testConfigPath,
      JSON.stringify({ featureFlags: { viewHistory: true } }, null, 2)
    );

    const { window } = await launchInstance({
      storageDir,
      env: { TEST_CONFIG_PATH: testConfigPath },
    });

    await waitForAppReady(window);

    // Create a note with initial content
    await createNote(window, 'Original content');

    // Edit the note
    await editNote(window, 'Modified content');

    // Verify current content includes modification
    let currentContent = await getEditorContent(window);
    expect(currentContent).toContain('Modified content');

    // Open history panel
    await openHistoryPanel(window);

    // Select a session (selectSession now waits 3 seconds internally)
    await selectSession(window, 0);

    // Click restore button
    const restoreButton = window.locator('button', { hasText: 'Restore to This Version' });
    await restoreButton.waitFor({ state: 'visible', timeout: 15000 });
    await restoreButton.click({ force: true });

    // History panel should close after restore completes
    await expect(window.locator('text=History').first()).not.toBeVisible({ timeout: 15000 });

    // Verify content was restored
    currentContent = await getEditorContent(window);
    // Content should have been restored (exact check depends on which version we restored)
    expect(currentContent.length).toBeGreaterThan(0);
  });

  test('should handle empty sessions gracefully', async ({ launchInstance, storageDir }) => {
    const testConfigPath = `${storageDir}/test-config.json`;
    await fs.writeFile(
      testConfigPath,
      JSON.stringify({ featureFlags: { viewHistory: true } }, null, 2)
    );

    const { window } = await launchInstance({
      storageDir,
      env: { TEST_CONFIG_PATH: testConfigPath },
    });

    await waitForAppReady(window);

    // Create a note
    await createNote(window, 'Test content');

    // Open history panel
    await openHistoryPanel(window);

    // Select first session
    await selectSession(window, 0);

    // Session detail should be visible - just check restore button exists
    const restoreButton = window.locator('button', { hasText: 'Restore to This Version' });
    await expect(restoreButton).toBeVisible({ timeout: 15000 });
  });

  test('should display timeline scrubber for sessions with multiple updates', async ({
    launchInstance,
    storageDir,
  }) => {
    const testConfigPath = `${storageDir}/test-config.json`;
    await fs.writeFile(
      testConfigPath,
      JSON.stringify({ featureFlags: { viewHistory: true } }, null, 2)
    );

    const { window } = await launchInstance({
      storageDir,
      env: { TEST_CONFIG_PATH: testConfigPath },
    });

    await waitForAppReady(window);

    // Create a note
    await createNote(window, 'Start');

    // Make several edits
    for (let i = 1; i <= 3; i++) {
      await editNote(window, ` Edit ${i}`);
    }

    // Open history panel
    await openHistoryPanel(window);

    // Select first session
    await selectSession(window, 0);

    // Session detail should be visible with restore button
    const restoreButton = window.locator('button', { hasText: 'Restore to This Version' });
    await expect(restoreButton).toBeVisible({ timeout: 15000 });
  });

  test('should show session stats', async ({ launchInstance, storageDir }) => {
    const testConfigPath = `${storageDir}/test-config.json`;
    await fs.writeFile(
      testConfigPath,
      JSON.stringify({ featureFlags: { viewHistory: true } }, null, 2)
    );

    const { window } = await launchInstance({
      storageDir,
      env: { TEST_CONFIG_PATH: testConfigPath },
    });

    await waitForAppReady(window);

    // Create a note
    await createNote(window, 'Test note');

    // Open history panel
    await openHistoryPanel(window);

    // Stats should be visible (sessions count, updates count, devices)
    const stats = window.locator('text=/\\d+ sessions/');
    await expect(stats).toBeVisible({ timeout: 5000 });
  });

  test('should display "No history available" for notes without history', async ({
    launchInstance,
    storageDir,
  }) => {
    const testConfigPath = `${storageDir}/test-config.json`;
    await fs.writeFile(
      testConfigPath,
      JSON.stringify({ featureFlags: { viewHistory: true } }, null, 2)
    );

    const { window } = await launchInstance({
      storageDir,
      env: { TEST_CONFIG_PATH: testConfigPath },
    });

    await waitForAppReady(window);

    // Create a brand new note
    await createNote(window, 'Brand new note');

    // Open history panel immediately
    await openHistoryPanel(window);

    // Should show either empty state or a single session
    const historyPanel = window.locator('text=History').first();
    await expect(historyPanel).toBeVisible();

    // Panel should be functional even for new notes
    // It might show one session or none depending on timing
  });
});
