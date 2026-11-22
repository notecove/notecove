/**
 * Shared close-guard for windows with unsaved comment drafts (gh#89).
 *
 * Extracted from window-manager.ts's createWindow so window-pool-claimed
 * windows (see index.ts's claimPoolWindow) can get the same guard: pool
 * windows are created bare in window-pool.ts and never had this listener
 * attached, which is why pool-claimed windows and tabs could be closed
 * without warning even with unsaved comment text.
 */

import { dialog, type BrowserWindow } from 'electron';
import { AppStateKey, type Database } from '@notecove/shared';
import { isHeadlessTestRun } from './headless';
import type { CreateWindowOptions } from './window-manager';

/**
 * Whether a window created with these options is a main content window that
 * should get the unsaved-comment close guard (as opposed to a utility window
 * like About, sync status, or the storage inspector, which can't have a
 * comment draft).
 */
export function shouldAttachUnsavedCommentCloseGuard(options?: CreateWindowOptions): boolean {
  return (
    !options?.about &&
    !options?.syncStatus &&
    !options?.noteInfo &&
    !options?.storageInspector &&
    !options?.sdPicker &&
    !options?.attachmentsBrowser &&
    !options?.printPreview &&
    !options?.presentation &&
    !options?.speakerNotes
  );
}

/**
 * Show a confirmation dialog when the renderer blocks window close due to
 * unsaved comment content. Skipped in test/headless mode to avoid blocking
 * teardown. Gated on the same setting as the task-state-change warning
 * (GH #79) — AppStateKey.WarnOnTaskStateChangeWithUnsavedComment — which the
 * user can turn off in Settings.
 */
export function attachUnsavedCommentCloseGuard(
  window: BrowserWindow,
  database: Database | null
): void {
  window.webContents.on('will-prevent-unload', (event) => {
    if (isHeadlessTestRun()) {
      // Force-close in tests — don't block teardown with a native dialog
      event.preventDefault();
      return;
    }
    void (async () => {
      const setting = database
        ? await database.getState(AppStateKey.WarnOnTaskStateChangeWithUnsavedComment)
        : null;
      const shouldWarn = setting !== 'false';
      if (!shouldWarn) {
        // Must use destroy() — close() would re-trigger beforeunload
        window.destroy();
        return;
      }
      // Do NOT call event.preventDefault() — window stays open while the
      // dialog is shown. If the user confirms, window.destroy() is called below.
      const { response } = await dialog.showMessageBox(window, {
        type: 'question',
        buttons: ['Cancel', 'Close Anyway'],
        defaultId: 0,
        cancelId: 0,
        message: 'You have unsaved comments',
        detail: 'If you close this window, your unsaved comments will be lost.',
      });
      if (response === 1) {
        window.destroy();
      }
    })();
  });
}
