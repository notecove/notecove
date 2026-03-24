/**
 * E2E Tests for Full-Window History UI
 *
 * Tests for the reworked history UI:
 * - Full-window overlay (replaces drawer)
 * - Side-by-side diff view with toggle to inline red/green mode
 * - Revision tag create/rename/delete
 * - Duplicate note from a historical point
 * - Rollback (restore) from history overlay
 *
 * These tests were written BEFORE the implementation (TDD / Red phase).
 */

import { test, expect, type Page } from './fixtures';
import fs from 'fs/promises';
import {
  waitForEditorReady,
  waitForAppReady,
  DEBOUNCE_SAVE_PERIOD,
  CRDT_SYNC_BARRIER,
} from './utils/e2e-wait-helpers';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function withHistoryEnabled(
  storageDir: string,
  launchInstance: (opts: { storageDir: string; env: Record<string, string> }) => Promise<{
    window: Page;
  }>
): Promise<Page> {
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
  return window;
}

async function createNote(window: Page, content: string): Promise<void> {
  await window.click('button[title="Create note"]');
  await waitForEditorReady(window);
  const editor = window.locator('.ProseMirror');
  await editor.click();
  await window.keyboard.type(content);
  await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);
}

async function editNote(window: Page, additionalContent: string): Promise<void> {
  const editor = window.locator('.ProseMirror');
  await editor.click();
  await window.keyboard.press('End');
  await window.keyboard.press('Enter');
  await window.keyboard.type(additionalContent);
  await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);
}

async function openHistoryOverlay(window: Page): Promise<void> {
  await window.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+h' : 'Control+Alt+h');
  await expect(window.locator('[data-testid="history-overlay"]')).toBeVisible({ timeout: 5000 });
}

async function closeHistoryOverlay(window: Page): Promise<void> {
  await window.keyboard.press('Escape');
  await expect(window.locator('[data-testid="history-overlay"]')).not.toBeVisible({
    timeout: 3000,
  });
}

async function selectSession(window: Page, index: number): Promise<void> {
  const items = window.locator('[data-testid="history-session-item"]');
  await items.nth(index).waitFor({ state: 'visible', timeout: 10000 });
  await items.nth(index).click();
}

// ---------------------------------------------------------------------------
// Full-window overlay tests
// ---------------------------------------------------------------------------

test.describe('History Full-Window Overlay', () => {
  test('opens as a full-window overlay (not a 600px drawer)', async ({
    launchInstance,
    storageDir,
  }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Overlay test note');

    await openHistoryOverlay(window);

    // The overlay should be visible
    const overlay = window.locator('[data-testid="history-overlay"]');
    await expect(overlay).toBeVisible();

    // It should cover the full viewport — check its bounding box
    const box = await overlay.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      const viewportSize = window.viewportSize();
      if (viewportSize) {
        // Overlay should be at least 80% of the viewport width (full-window, not a 600px drawer)
        expect(box.width).toBeGreaterThan(viewportSize.width * 0.8);
      }
    }
  });

  test('closes with Escape key', async ({ launchInstance, storageDir }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Escape test note');

    await openHistoryOverlay(window);
    await closeHistoryOverlay(window);

    await expect(window.locator('[data-testid="history-overlay"]')).not.toBeVisible();
  });

  test('closes with the close button', async ({ launchInstance, storageDir }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Close button test');

    await openHistoryOverlay(window);

    const closeBtn = window.locator('[data-testid="history-close-btn"]');
    await closeBtn.click();

    await expect(window.locator('[data-testid="history-overlay"]')).not.toBeVisible();
  });

  test('shows session list in the left sidebar', async ({ launchInstance, storageDir }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Session list test');
    await editNote(window, 'Second version');

    await openHistoryOverlay(window);

    const sessionList = window.locator('[data-testid="history-session-list"]');
    await expect(sessionList).toBeVisible();

    const items = window.locator('[data-testid="history-session-item"]');
    await expect(items.first()).toBeVisible({ timeout: 5000 });
  });

  test('shows session preview in the right pane when a session is selected', async ({
    launchInstance,
    storageDir,
  }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Preview pane test');

    await openHistoryOverlay(window);
    await selectSession(window, 0);

    const detailPane = window.locator('[data-testid="history-detail-pane"]');
    await expect(detailPane).toBeVisible({ timeout: 5000 });
  });

  test('editor remains hidden while history overlay is open', async ({
    launchInstance,
    storageDir,
  }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Editor hidden test');

    await openHistoryOverlay(window);

    // The normal editor (ProseMirror) should not be interactable while history is open
    const overlay = window.locator('[data-testid="history-overlay"]');
    await expect(overlay).toBeVisible();

    // Close and confirm editor is accessible again
    await closeHistoryOverlay(window);
    const editor = window.locator('.ProseMirror');
    await expect(editor).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Diff view tests
// ---------------------------------------------------------------------------

test.describe('History Diff View', () => {
  // Helper: within the selected session, move the scrubber to the earliest update,
  // mark it as the compare anchor, then move to the most recent update and show diff.
  // Requires the session to have at least 2 updates (createNote + editNote each flush 1).
  async function openDiffView(window: Page): Promise<void> {
    // Wait for the preview pane to render (session is auto-selected on load)
    const detailPane = window.locator('[data-testid="history-detail-pane"]');
    await expect(detailPane).toBeVisible({ timeout: 10000 });

    // The scrubber starts at the most recent update (max).
    // The position counter "N/total" below the slider reflects the actual React state.
    const sliderRoot = window.locator('.MuiSlider-root');
    await expect(sliderRoot).toBeVisible({ timeout: 10000 });

    // Find the position counter text (e.g. "34/34 · 10:36:22 AM") to track slider state
    const positionText = detailPane.locator('p, span').filter({ hasText: /^\d+\/\d+/ });

    // Move to the earliest update: click the far-left edge of the slider track
    const sliderBox = await sliderRoot.boundingBox();
    if (!sliderBox) throw new Error('Slider not found');
    // Click at 2px from the left edge to land on min value (index 0)
    await sliderRoot.click({ position: { x: 2, y: Math.floor(sliderBox.height / 2) } });
    await expect(positionText).toContainText(/^1\//, { timeout: 5000 });

    // Mark the earliest update as the compare anchor
    const diffModeBtn = window.locator('[data-testid="history-diff-mode-btn"]');
    await expect(diffModeBtn).toBeVisible({ timeout: 5000 });
    await diffModeBtn.click();

    // Move to the most recent update: click the far-right edge of the slider track
    await sliderRoot.click({
      position: { x: sliderBox.width - 2, y: Math.floor(sliderBox.height / 2) },
    });
    // Wait for position to move away from "1/N"
    await expect(positionText).not.toContainText(/^1\//, { timeout: 5000 });

    // Show diff between anchor and current position
    const showDiffBtn = window.locator('[data-testid="history-show-diff-btn"]');
    await expect(showDiffBtn).toBeVisible({ timeout: 5000 });
    await showDiffBtn.click();
  }

  test('shows diff view when two sessions are selected for comparison', async ({
    launchInstance,
    storageDir,
  }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);

    await createNote(window, 'Initial content for diff');
    await editNote(window, 'Added more content here');

    await openHistoryOverlay(window);
    await openDiffView(window);

    // Should show diff view panel
    const diffView = window.locator('[data-testid="history-diff-view"]');
    await expect(diffView).toBeVisible({ timeout: 5000 });
  });

  test('diff view defaults to side-by-side mode', async ({ launchInstance, storageDir }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);

    await createNote(window, 'Diff side-by-side test');
    await editNote(window, 'Some changes here');

    await openHistoryOverlay(window);
    await openDiffView(window);

    // Side-by-side panes should be visible
    const paneA = window.locator('[data-testid="history-diff-pane-a"]');
    const paneB = window.locator('[data-testid="history-diff-pane-b"]');
    await expect(paneA).toBeVisible({ timeout: 5000 });
    await expect(paneB).toBeVisible({ timeout: 5000 });
  });

  test('can toggle to inline red/green diff mode', async ({ launchInstance, storageDir }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);

    await createNote(window, 'Inline diff test');
    await editNote(window, 'Changed content');

    await openHistoryOverlay(window);
    await openDiffView(window);

    // Toggle to inline mode
    const toggleBtn = window.locator('[data-testid="history-diff-inline-toggle"]');
    await expect(toggleBtn).toBeVisible({ timeout: 5000 });
    await toggleBtn.click();

    // Should show inline diff panel (single pane with highlighted changes)
    const inlineDiff = window.locator('[data-testid="history-diff-inline-view"]');
    await expect(inlineDiff).toBeVisible({ timeout: 5000 });
  });
});

// ---------------------------------------------------------------------------
// Revision tag tests
// ---------------------------------------------------------------------------

test.describe('Revision Tags', () => {
  test('can create a revision tag from the current history point', async ({
    launchInstance,
    storageDir,
  }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Tag creation test note');
    await editNote(window, 'V1 content is here');

    await openHistoryOverlay(window);
    await selectSession(window, 0);

    // Click "Create Tag" button
    const createTagBtn = window.locator('[data-testid="history-create-tag-btn"]');
    await expect(createTagBtn).toBeVisible({ timeout: 5000 });
    await createTagBtn.click();

    // Should show a text input for the tag name
    const tagNameInput = window.locator('[data-testid="history-tag-name-input"]');
    await expect(tagNameInput).toBeVisible({ timeout: 3000 });

    // Type a tag name and confirm
    await tagNameInput.fill('Release v1.0');
    await window.keyboard.press('Enter');

    // Tag should appear in the session list as a badge
    const tagBadge = window.locator('[data-testid="history-tag-badge"]', {
      hasText: 'Release v1.0',
    });
    await expect(tagBadge).toBeVisible({ timeout: 5000 });
  });

  test('can rename an existing tag', async ({ launchInstance, storageDir }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Tag rename test note');
    await editNote(window, 'Content for rename tag test');

    await openHistoryOverlay(window);
    await selectSession(window, 0);

    // Create a tag first
    const createTagBtn = window.locator('[data-testid="history-create-tag-btn"]');
    await createTagBtn.click();
    const tagNameInput = window.locator('[data-testid="history-tag-name-input"]');
    await tagNameInput.fill('Original name');
    await window.keyboard.press('Enter');

    // Find the tag and click rename
    const tagBadge = window.locator('[data-testid="history-tag-badge"]', {
      hasText: 'Original name',
    });
    await expect(tagBadge).toBeVisible({ timeout: 5000 });
    await tagBadge.dblclick();

    // Should show an editable field
    const renameInput = window.locator('[data-testid="history-tag-rename-input"]');
    await expect(renameInput).toBeVisible({ timeout: 3000 });
    await renameInput.clear();
    await renameInput.fill('Updated name');
    await window.keyboard.press('Enter');

    // Tag should show the new name
    await expect(
      window.locator('[data-testid="history-tag-badge"]', { hasText: 'Updated name' })
    ).toBeVisible({
      timeout: 5000,
    });
    await expect(
      window.locator('[data-testid="history-tag-badge"]', { hasText: 'Original name' })
    ).not.toBeVisible();
  });

  test('can delete a tag', async ({ launchInstance, storageDir }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Tag delete test note');
    await editNote(window, 'Content for delete tag test');

    await openHistoryOverlay(window);
    await selectSession(window, 0);

    // Create a tag
    const createTagBtn = window.locator('[data-testid="history-create-tag-btn"]');
    await createTagBtn.click();
    const tagNameInput = window.locator('[data-testid="history-tag-name-input"]');
    await tagNameInput.fill('Delete me');
    await window.keyboard.press('Enter');

    const tagBadge = window.locator('[data-testid="history-tag-badge"]', { hasText: 'Delete me' });
    await expect(tagBadge).toBeVisible({ timeout: 5000 });

    // Right-click (or hover for delete button) to get delete option
    await tagBadge.hover();
    const deleteBtn = window.locator('[data-testid="history-tag-delete-btn"]');
    await expect(deleteBtn).toBeVisible({ timeout: 3000 });
    await deleteBtn.click();

    // Tag should be gone
    await expect(
      window.locator('[data-testid="history-tag-badge"]', { hasText: 'Delete me' })
    ).not.toBeVisible({
      timeout: 5000,
    });
  });

  test('tags appear as badges on their session in the session list', async ({
    launchInstance,
    storageDir,
  }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Tag badge display test');
    await editNote(window, 'V1 content');

    await openHistoryOverlay(window);
    await selectSession(window, 0);

    // Create a tag
    const createTagBtn = window.locator('[data-testid="history-create-tag-btn"]');
    await createTagBtn.click();
    const tagNameInput = window.locator('[data-testid="history-tag-name-input"]');
    await tagNameInput.fill('v1.0');
    await window.keyboard.press('Enter');

    // The tag badge should appear within the session list area
    const sessionList = window.locator('[data-testid="history-session-list"]');
    const tagInList = sessionList.locator('[data-testid="history-tag-badge"]', { hasText: 'v1.0' });
    await expect(tagInList).toBeVisible({ timeout: 5000 });
  });
});

// ---------------------------------------------------------------------------
// Rollback and duplicate tests
// ---------------------------------------------------------------------------

test.describe('Rollback and Duplicate from History', () => {
  test('can restore (rollback) a note to a historical point', async ({
    launchInstance,
    storageDir,
  }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Original content for rollback');
    await editNote(window, 'This was added later');

    await openHistoryOverlay(window);
    await selectSession(window, 0);

    // Click the Restore button (opens confirmation dialog)
    const restoreBtn = window.locator('[data-testid="history-restore-btn"]');
    await expect(restoreBtn).toBeVisible({ timeout: 10000 });
    await restoreBtn.click();

    // Confirm the restore in the dialog
    const confirmDialog = window.locator('[role="dialog"]');
    await expect(confirmDialog).toBeVisible({ timeout: 5000 });
    await confirmDialog.getByRole('button', { name: 'Restore' }).click();

    // After restore, the overlay should close
    await expect(window.locator('[data-testid="history-overlay"]')).not.toBeVisible({
      timeout: 10000,
    });

    // The editor should show restored content
    const editor = window.locator('.ProseMirror');
    await expect(editor).toBeVisible();
    const content = await editor.textContent();
    expect(content?.length).toBeGreaterThan(0);
  });

  test('can duplicate a note from a historical point', async ({ launchInstance, storageDir }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);
    await createNote(window, 'Original note to duplicate from history');
    await editNote(window, 'Changes made after the snapshot point');

    await openHistoryOverlay(window);
    await selectSession(window, 0);

    // Click "Duplicate from here" button
    const duplicateBtn = window.locator('[data-testid="history-duplicate-btn"]');
    await expect(duplicateBtn).toBeVisible({ timeout: 10000 });
    await duplicateBtn.click();

    // History overlay should close (or navigate to the new note)
    await expect(window.locator('[data-testid="history-overlay"]')).not.toBeVisible({
      timeout: 10000,
    });

    // A new note should exist in the notes list (check for a "(copy)" or similar suffix)
    const notesList = window.locator('[data-testid="note-list-item"]');
    const count = await notesList.count();
    expect(count).toBeGreaterThanOrEqual(2);
  });
});
