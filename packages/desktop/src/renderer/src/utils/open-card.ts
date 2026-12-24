/**
 * Open a note/task from a card double-click.
 *
 * Always uses the minimal layout (editor only). The `openIn` preference only
 * chooses whether that minimal window is a separate window or a native macOS
 * tab; non-mac platforms have no tabs, so they always get a window.
 */

import { AppStateKey } from '@notecove/shared';
import { isElectron, IS_MAC } from './platform';

type OpenResult = { success: boolean; error?: string };

async function prefersTab(): Promise<boolean> {
  if (!IS_MAC) return false;
  const openIn = await window.electronAPI.appState.get(AppStateKey.OpenIn);
  return openIn !== 'window';
}

/** Run an open call, logging (never throwing) on rejection or `success: false`. */
async function open(what: string, id: string, call: () => Promise<OpenResult>): Promise<void> {
  try {
    const result = await call();
    if (!result.success) {
      console.error(`Failed to open ${what} ${id}:`, result.error);
    }
  } catch (err) {
    console.error(`Failed to open ${what} ${id}:`, err);
  }
}

export async function openNoteCard(noteId: string): Promise<void> {
  if (!isElectron()) return;
  await open('note', noteId, async () =>
    (await prefersTab())
      ? window.electronAPI.window.openNoteInNewTab(noteId, true)
      : window.electronAPI.window.openNoteInNewWindow(noteId)
  );
}

export async function openTaskCard(taskId: string): Promise<void> {
  if (!isElectron()) return;
  await open('task', taskId, async () =>
    (await prefersTab())
      ? window.electronAPI.window.openTaskInNewTab(taskId, true)
      : window.electronAPI.window.openTaskInNewWindow(taskId)
  );
}
