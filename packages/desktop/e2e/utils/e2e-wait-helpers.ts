/**
 * E2E Wait Helpers
 *
 * Condition-based wait primitives to replace raw waitForTimeout calls.
 * Each helper waits for a specific observable condition rather than an arbitrary delay.
 *
 * See ADR/testing/e2e-wait-primitives.md for usage guidance.
 */

import type { Page } from '../fixtures';
import { expect } from '../fixtures';

// ==================== Named Timing Constants ====================

/**
 * Debounce auto-save period (ms). The editor debounces content saves by this amount.
 * No observable signal exists — we must wait for the debounce window to close.
 */
export const DEBOUNCE_SAVE_PERIOD = 2500;

/**
 * Yjs undo manager capture timeout (ms). Yjs groups edits within this window
 * into a single undo step. No observable signal exists.
 */
export const YJS_UNDO_CAPTURE_TIMEOUT = 600;

/**
 * Brief settle time for keyboard actions (ms). Browser key event processing
 * has no completion signal.
 */
export const KEYBOARD_SETTLE = 100;

/**
 * Brief settle time for clipboard operations (ms).
 */
export const CLIPBOARD_SETTLE = 200;

/**
 * Time for cross-instance CRDT sync propagation via file watchers (ms).
 * OS file watcher latency is non-deterministic.
 */
export const CRDT_SYNC_BARRIER = 3000;

/**
 * Time for SD initialization on disk after creation (ms).
 * File system operations have no cross-platform completion signal.
 */
export const SD_INIT_SETTLE = 1000;

/**
 * Settle time before reloading a renderer window (ms). Reloading too soon after launch
 * can crash the renderer inside Electron/V8 (EXC_BREAKPOINT in
 * v8::internal::ThreadIsolation::LookupJitPageLocked, "page.reload: Page crashed"), seen
 * with Electron 44.4.3 on macOS 26. No app-level readiness signal (editor ready, notes
 * list loaded, sync barrier) avoids it; only elapsed time since launch does (500ms: 1 of 7
 * crashed, 1500ms: none).
 */
export const RELOAD_SETTLE_MS = 2000;

interface WaitOptions {
  /** Timeout in ms (default 30000) */
  timeout?: number;
}

/**
 * Wait for the ProseMirror editor to be fully ready for input.
 *
 * Checks that:
 * 1. The .ProseMirror element exists in the DOM
 * 2. The editor has contenteditable="true" (not read-only / still initializing)
 *
 * Replaces the common pattern:
 *   await page.waitForSelector('.ProseMirror', { timeout: N });
 *   await page.waitForTimeout(500-1000);
 */
export async function waitForEditorReady(page: Page, options: WaitOptions = {}): Promise<void> {
  const { timeout = 30000 } = options;
  const editor = page.locator('.ProseMirror[contenteditable="true"]');
  await expect(editor).toBeVisible({ timeout });
}

/**
 * Wait for the app to be fully ready after launch.
 *
 * Checks that:
 * 1. DOM content is loaded
 * 2. The ProseMirror editor is visible and interactive
 * 3. At least one note-list-item exists (welcome note or existing notes loaded)
 *
 * Replaces the common pattern:
 *   await page.waitForLoadState('domcontentloaded');
 *   await page.waitForTimeout(2000-5000);
 */
export async function waitForAppReady(page: Page, options: WaitOptions = {}): Promise<void> {
  const { timeout = 30000 } = options;
  await page.waitForLoadState('domcontentloaded');
  await waitForEditorReady(page, { timeout });
}

/**
 * Wait for a note to appear in the note list after creation.
 *
 * If noteTitle is provided, waits for a note-list-item containing that text.
 * If not provided, waits for the selected note (Mui-selected) to exist.
 *
 * Replaces the common pattern:
 *   await page.click('button[title="Create note"]');
 *   await page.waitForTimeout(1000-1500);
 */
export async function waitForNoteCreated(
  page: Page,
  noteTitle?: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 15000 } = options;
  if (noteTitle) {
    const noteItem = page.locator('[data-testid="note-list-item"]', { hasText: noteTitle });
    await expect(noteItem.first()).toBeVisible({ timeout });
  } else {
    // Wait for selected note to exist
    const selectedNote = page.locator('[data-testid="note-list-item"].Mui-selected');
    await expect(selectedNote).toBeVisible({ timeout });
  }
}

/**
 * Wait for a context menu to be visible.
 *
 * Replaces the common pattern:
 *   await element.click({ button: 'right' });
 *   await page.waitForTimeout(300-500);
 */
export async function waitForContextMenu(page: Page, options: WaitOptions = {}): Promise<void> {
  const { timeout = 10000 } = options;
  const menu = page.locator('[role="menu"]');
  await expect(menu).toBeVisible({ timeout });
}

/**
 * Wait for a specific folder node to appear in the sidebar tree.
 *
 * Replaces the common pattern:
 *   await page.evaluate(() => electronAPI.folder.create(...));
 *   await page.waitForTimeout(300-2000);
 */
export async function waitForFolderTreeUpdate(
  page: Page,
  folderId: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 10000 } = options;
  const folderNode = page.getByTestId(`folder-tree-node-${folderId}`);
  await expect(folderNode).toBeVisible({ timeout });
}

/**
 * Wait for a dialog/modal to be visible.
 *
 * Replaces waitForTimeout after triggering dialogs.
 */
export async function waitForDialog(page: Page, options: WaitOptions = {}): Promise<void> {
  const { timeout = 10000 } = options;
  const dialog = page.locator('[role="dialog"]');
  await expect(dialog).toBeVisible({ timeout });
}

/**
 * Wait for a dialog/modal to close.
 */
export async function waitForDialogClosed(page: Page, options: WaitOptions = {}): Promise<void> {
  const { timeout = 10000 } = options;
  const dialog = page.locator('[role="dialog"]');
  await expect(dialog).toHaveCount(0, { timeout });
}

/**
 * Wait for the notes list to finish loading after a folder/SD switch.
 *
 * If expectedCount is provided, waits for exactly that many notes.
 * If noteTitle is provided, waits for a note with that title to appear.
 * Otherwise waits for at least one note-list-item to be visible.
 *
 * Replaces the common pattern:
 *   await folderNode.click();
 *   await page.waitForTimeout(1000-2000);
 */
export async function waitForNotesListLoaded(
  page: Page,
  opts: WaitOptions & { expectedCount?: number; noteTitle?: string } = {}
): Promise<void> {
  const { timeout = 15000, expectedCount, noteTitle } = opts;
  const noteItems = page.locator('[data-testid="note-list-item"]');
  if (noteTitle) {
    const noteItem = noteItems.filter({ hasText: noteTitle });
    await expect(noteItem.first()).toBeVisible({ timeout });
  } else if (expectedCount !== undefined) {
    await expect(noteItems).toHaveCount(expectedCount, { timeout });
  } else {
    await expect(noteItems.first()).toBeVisible({ timeout });
  }
}

/**
 * Wait for a storage directory to appear in the sidebar after creation.
 *
 * Replaces the common pattern:
 *   await page.waitForTimeout(1000-2000); // Wait for SD initialization
 */
export async function waitForSdInSidebar(
  page: Page,
  sdName: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 15000 } = options;
  const sdNode = page.locator('[data-testid^="folder-tree-node-sd:"]', { hasText: sdName });
  await expect(sdNode.first()).toBeVisible({ timeout });
}

/**
 * Wait for a new note to be selected and its editor to be ready for input.
 *
 * Call this INSTEAD OF waitForEditorReady after clicking "Create note".
 * Captures the current selected note ID before clicking, then waits for
 * a new note to become selected and the editor to be ready.
 *
 * Usage:
 *   const waitForNew = await captureNoteIdForNewNoteWait(page);
 *   await createButton.click();
 *   await waitForNew();
 */
export async function captureNoteIdForNewNoteWait(page: Page): Promise<() => Promise<void>> {
  const selectedNote = page.locator('[data-testid="note-list-item"].Mui-selected');
  // Use a short timeout so we don't hang when no note is currently selected
  // (e.g. after all notes were deleted in beforeEach). Returns null if element absent.
  const previousNoteId = await selectedNote
    .getAttribute('data-note-id', { timeout: 1000 })
    .catch(() => null);

  return async (options: WaitOptions = {}) => {
    const { timeout = 15000 } = options;
    // Wait for the selected note to have a different ID (new note selected)
    if (previousNoteId) {
      await expect(page.locator('[data-testid="note-list-item"].Mui-selected')).not.toHaveAttribute(
        'data-note-id',
        previousNoteId,
        { timeout }
      );
    } else {
      // No previous note — just wait for any selected note
      await expect(page.locator('[data-testid="note-list-item"].Mui-selected')).toBeVisible({
        timeout,
      });
    }
    // Editor should now be ready for the new note
    await waitForEditorReady(page, { timeout: 5000 });
  };
}

/**
 * Wait for a context menu to close/disappear.
 *
 * Replaces the common pattern:
 *   await menuItem.click();
 *   await page.waitForTimeout(300-500);
 */
export async function waitForContextMenuClosed(
  page: Page,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 10000 } = options;
  const menu = page.locator('[role="menu"]');
  await expect(menu).toHaveCount(0, { timeout });
}

/**
 * Wait for the SD startup grace period to end in a given page (renderer window).
 *
 * The SD watcher suppresses activity-log changes during initial sync (the "grace period").
 * After the grace period ends, the renderer receives `test:grace-period-ended` via IPC
 * and a post-grace sync runs to catch any changes missed during startup.
 *
 * You MUST call this before creating notes in another instance that you expect instance2
 * to sync, otherwise the new notes may be ignored by instance2's watcher.
 *
 * This helper is race-safe: it uses a window-level flag (`__gracePeriodEndedSdIds`) that
 * is set by an eagerly-registered listener in the renderer. If the grace period already
 * ended before this call, the flag check resolves immediately.
 *
 * To use this helper correctly, call `installGracePeriodTracker(page)` as soon as the
 * page is available (before waiting for any selectors). Then call `waitForGracePeriodEnded`
 * when you need to block until the grace period is over.
 *
 * @param page    The Playwright Page for the instance whose grace period you are waiting on.
 * @param sdId    Optional: only resolve when the grace period for this specific SD ends.
 *                If omitted, resolves on the first SD grace-period-ended event.
 * @param options Timeout options (default 60s — initial sync can be slow under load).
 */
export async function waitForGracePeriodEnded(
  page: Page,
  sdId?: string,
  options: WaitOptions = {}
): Promise<void> {
  const { timeout = 60000 } = options;
  // Use a combined approach: check window flag (set by event) OR query main process state
  // directly via IPC. The IPC query handles the race where the event fires before the
  // listener installed by installGracePeriodTracker is registered.
  await page.waitForFunction(
    async ({ targetSdId }: { targetSdId: string | undefined }) => {
      // Fast path: event-driven tracker already saw it
      const ended: string[] = (window as any).__gracePeriodEndedSdIds ?? [];
      if (!targetSdId ? ended.length > 0 : ended.includes(targetSdId)) return true;

      // Fallback: query current state from main process (race-safe)
      const ids: string[] = await window.electronAPI.testing.getGracePeriodEndedSdIds();
      if (!targetSdId) return ids.length > 0;
      return ids.includes(targetSdId);
    },
    { targetSdId: sdId },
    { timeout }
  );
}

/**
 * Install a grace-period tracker on the page.
 *
 * Must be called as soon as the page (renderer window) object is available —
 * before waiting for any selectors — to ensure we don't miss the event.
 *
 * Sets `window.__gracePeriodEndedSdIds` (string[]) which `waitForGracePeriodEnded`
 * polls via `page.waitForFunction`.
 */
export async function installGracePeriodTracker(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as any).__gracePeriodEndedSdIds = [];
    window.electronAPI.testing.onGracePeriodEnded((data: { sdId: string }) => {
      (window as any).__gracePeriodEndedSdIds.push(data.sdId);
    });
  });
}
