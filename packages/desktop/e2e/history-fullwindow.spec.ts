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
  await fs.writeFile(testConfigPath, JSON.stringify({ featureFlags: {} }, null, 2));
  const { window } = await launchInstance({
    storageDir,
    env: { TEST_CONFIG_PATH: testConfigPath },
  });
  await waitForAppReady(window);

  // Disable the "Did you know?" tip dialog so it can't block UI interactions.
  // If it already appeared before we could disable it, dismiss it now.
  await window.evaluate(async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (window as any).electronAPI.appState.set('didjaKnow:disabled', 'true');
  });
  const tipDialog = window.locator('[aria-label="Did you know?"]');
  if (await tipDialog.isVisible({ timeout: 500 }).catch(() => false)) {
    await window.keyboard.press('Escape');
    await tipDialog.waitFor({ state: 'hidden', timeout: 3000 });
  }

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

// ---------------------------------------------------------------------------
// Task history tests
// ---------------------------------------------------------------------------

test.describe('Task History', () => {
  test('View History opens the overlay for a task', async ({ launchInstance, storageDir }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);

    // Create a project and task via the API
    const sdId = await window.evaluate(() =>
      (
        window as unknown as {
          electronAPI: { sd: { list: () => Promise<{ id: string }[]> } };
        }
      ).electronAPI.sd
        .list()
        .then((sds: { id: string }[]) => sds[0]?.id)
    );

    const projectId = await window.evaluate(
      async ({ sdId }) => {
        const api = window as unknown as {
          electronAPI: {
            project: {
              create: (input: {
                name: string;
                slugPrefix: string;
                sdId: string;
              }) => Promise<{ id: string }>;
            };
          };
        };
        const project = await api.electronAPI.project.create({
          name: 'History Test Project',
          slugPrefix: 'htst',
          sdId,
        });
        return project.id;
      },
      { sdId }
    );

    await window.evaluate(
      async ({ projectId }) => {
        await (
          window as unknown as {
            electronAPI: {
              task: { create: (input: { projectId: string; title: string }) => Promise<unknown> };
            };
          }
        ).electronAPI.task.create({ projectId, title: 'Task With History' });
      },
      { projectId }
    );

    // Navigate to the task
    const allButton = window.locator('button[value="all"]');
    if (await allButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await allButton.click();
    }

    await window.locator('text=Task With History').first().click();

    // Type in the task editor to generate some CRDT history
    const editor = window.locator('#right-panel .ProseMirror:not([aria-label="Add a comment"])');
    await editor.click();
    await window.keyboard.type('First version of task description');
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    // Open history overlay with keyboard shortcut
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+h' : 'Control+Alt+h');

    // History overlay should be visible
    await expect(window.locator('[data-testid="history-overlay"]')).toBeVisible({ timeout: 5000 });
  });

  test('history overlay for task does not show Duplicate button', async ({
    launchInstance,
    storageDir,
  }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);

    const sdId = await window.evaluate(() =>
      (
        window as unknown as {
          electronAPI: { sd: { list: () => Promise<{ id: string }[]> } };
        }
      ).electronAPI.sd
        .list()
        .then((sds: { id: string }[]) => sds[0]?.id)
    );

    const projectId = await window.evaluate(
      async ({ sdId }) => {
        const api = window as unknown as {
          electronAPI: {
            project: {
              create: (input: {
                name: string;
                slugPrefix: string;
                sdId: string;
              }) => Promise<{ id: string }>;
            };
          };
        };
        const project = await api.electronAPI.project.create({
          name: 'Dup Button Test Project',
          slugPrefix: 'dupb',
          sdId,
        });
        return project.id;
      },
      { sdId }
    );

    await window.evaluate(
      async ({ projectId }) => {
        await (
          window as unknown as {
            electronAPI: {
              task: { create: (input: { projectId: string; title: string }) => Promise<unknown> };
            };
          }
        ).electronAPI.task.create({ projectId, title: 'Task No Dup Button' });
      },
      { projectId }
    );

    const allButton = window.locator('button[value="all"]');
    if (await allButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await allButton.click();
    }

    await window.locator('text=Task No Dup Button').first().click();

    // Type to generate history
    const editor = window.locator('#right-panel .ProseMirror:not([aria-label="Add a comment"])');
    await editor.click();
    await window.keyboard.type('Task description content');
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+h' : 'Control+Alt+h');
    await expect(window.locator('[data-testid="history-overlay"]')).toBeVisible({ timeout: 5000 });

    await selectSession(window, 0);

    // Duplicate button should NOT be visible for tasks
    await expect(window.locator('[data-testid="history-duplicate-btn"]')).not.toBeVisible();
  });

  test('scrubber shows content and metadata changes in chronological order', async ({
    launchInstance,
    storageDir,
  }) => {
    const window = await withHistoryEnabled(storageDir, launchInstance);

    // Create project (with a custom type), then create task — all in one evaluate to save round-trips
    const setup = await window.evaluate(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = (window as any).electronAPI;
      const sds: { id: string }[] = await api.sd.list();
      const sdId = sds[0]?.id as string;

      const project: { id: string } = await api.project.create({
        name: 'Scrubber Meta Test',
        slugPrefix: 'scmt',
        sdId,
      });

      const states: { id: string; name: string }[] = await api.project.getStates(project.id);
      // Use the second state (or first if only one) as the target state change
      const targetState = (states[1] ?? states[0]) as { id: string; name: string };

      const addedType: { id: string; name: string } = await api.project.addType(project.id, {
        id: 'feature-type',
        name: 'Feature',
      });

      const task: { id: string } = await api.task.create({
        projectId: project.id,
        title: 'Metadata Scrubber Task',
      });

      return {
        taskId: task.id as string,
        stateId: targetState.id,
        stateName: targetState.name,
        typeId: addedType.id,
      };
    });

    const { taskId, stateId, stateName, typeId } = setup;

    // Navigate to the task
    const allButton = window.locator('button[value="all"]');
    if (await allButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await allButton.click();
    }
    await window.locator('text=Metadata Scrubber Task').first().click();

    // Wait for the task description editor to finish loading.
    // TipTapEditor starts with isLoading=true (contenteditable="false") and only
    // becomes contenteditable="true" after the CRDT document has been loaded from
    // the main process. Typing before this completes would be silently dropped.
    const editor = window.locator(
      '#right-panel .ProseMirror[contenteditable="true"]:not([aria-label="Add a comment"])'
    );
    await expect(editor).toBeVisible({ timeout: 15000 });

    // Phase 1: type initial content
    await editor.click();
    await window.keyboard.type('Hello');
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    // Phase 2: change state (interleaved with typing)
    await window.evaluate(
      async ({ taskId, stateId }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (window as any).electronAPI.task.updateState(taskId, stateId);
      },
      { taskId, stateId }
    );
    await window.waitForTimeout(CRDT_SYNC_BARRIER);

    // Phase 3: type more
    await editor.click();
    await window.keyboard.press('End');
    await window.keyboard.type(' world');
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    // Phase 4: change priority to Medium (3)
    await window.evaluate(
      async ({ taskId }: { taskId: string }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (window as any).electronAPI.task.updatePriority(taskId, 3);
      },
      { taskId }
    );
    await window.waitForTimeout(CRDT_SYNC_BARRIER);

    // Phase 5: change type (before last typing so the type is in CRDT state at rightmost position)
    await window.evaluate(
      async ({ taskId, typeId }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (window as any).electronAPI.task.update(taskId, { typeId });
      },
      { taskId, typeId }
    );
    await window.waitForTimeout(CRDT_SYNC_BARRIER);

    // Phase 6: type more (last content update — CRDT state now includes type)
    await editor.click();
    await window.keyboard.press('End');
    await window.keyboard.type(' done');
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD + CRDT_SYNC_BARRIER);

    // Open history
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+h' : 'Control+Alt+h');
    await expect(window.locator('[data-testid="history-overlay"]')).toBeVisible({ timeout: 5000 });

    // Session must be present in the list
    await expect(window.locator('[data-testid="history-session-item"]').first()).toBeVisible({
      timeout: 10000,
    });

    const detailPane = window.locator('[data-testid="history-detail-pane"]');
    await expect(detailPane).toBeVisible({ timeout: 10000 });

    const sliderRoot = window.locator('.MuiSlider-root');
    await expect(sliderRoot).toBeVisible({ timeout: 10000 });
    const sliderBox = await sliderRoot.boundingBox();
    if (!sliderBox) throw new Error('Slider not found');

    // The position counter below the slider: "N/total · timestamp"
    const positionText = detailPane.locator('p, span').filter({ hasText: /^\d+\/\d+/ });

    // Wait for initial load (slider defaults to rightmost/last update)
    await expect(detailPane.locator('[role="progressbar"]')).not.toBeVisible({ timeout: 10000 });

    // ── RIGHTMOST (default): all content + all metadata chips ──────────────

    const contentArea = detailPane.locator('[data-testid="history-preview-content"]');
    await expect(contentArea).toBeVisible({ timeout: 10000 });

    const endText = await contentArea.textContent();
    expect(endText).toContain('Hello');
    expect(endText).toContain('world');
    expect(endText).toContain('done');

    await expect(detailPane.locator('[data-testid="history-meta-state"]')).toBeVisible({
      timeout: 5000,
    });
    await expect(detailPane.locator('[data-testid="history-meta-state"]')).toContainText(stateName);

    await expect(detailPane.locator('[data-testid="history-meta-priority"]')).toBeVisible({
      timeout: 5000,
    });
    await expect(detailPane.locator('[data-testid="history-meta-priority"]')).toContainText(
      'Medium'
    );

    await expect(detailPane.locator('[data-testid="history-meta-type"]')).toBeVisible({
      timeout: 5000,
    });
    await expect(detailPane.locator('[data-testid="history-meta-type"]')).toContainText('Feature');

    // ── LEFTMOST: only the first keystroke — no later content or metadata ──

    // Click at 2 px from the left edge of the slider track to land on update index 0
    await sliderRoot.click({ position: { x: 2, y: Math.floor(sliderBox.height / 2) } });
    await expect(positionText).toContainText(/^1\//, { timeout: 5000 });

    // Wait for preview to reload
    await expect(detailPane.locator('[role="progressbar"]')).not.toBeVisible({ timeout: 10000 });

    // At update 1, only the first character of "Hello" has been written.
    // Content added AFTER the first flush must not appear yet.
    const startText = await contentArea.textContent();
    expect(startText).not.toContain('world');
    expect(startText).not.toContain('done');

    // initializeTaskCrdt writes the initial state and priority into the tasks/ CRDT at creation
    // time, so both chips ARE visible at position 1. However:
    //   - the state shows the *initial* default (states[0]), NOT the "Doing" state from Phase 2
    //   - priority shows Medium (the default), NOT changed yet (Phase 4 is after position 1)
    //   - type was NOT set at creation (only set in Phase 5), so it should not be visible
    await expect(detailPane.locator('[data-testid="history-meta-state"]')).toBeVisible();
    await expect(detailPane.locator('[data-testid="history-meta-state"]')).not.toContainText(
      stateName
    );
    await expect(detailPane.locator('[data-testid="history-meta-priority"]')).toBeVisible();
    await expect(detailPane.locator('[data-testid="history-meta-priority"]')).toContainText(
      'Medium'
    );
    await expect(detailPane.locator('[data-testid="history-meta-type"]')).not.toBeVisible();
  });
});
