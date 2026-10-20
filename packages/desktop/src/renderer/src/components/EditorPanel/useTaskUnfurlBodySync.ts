/**
 * Loads a task's body into a Yjs doc for the read-only embedded editor shown inside an
 * unfurled task-link card (GH #57, Step 6), and keeps it live via note:updated.
 *
 * Tasks and notes share the same CRDT storage/IPC surface - there is no separate task-body
 * API, the task id is used verbatim as the note id / Y.Doc guid (see TaskDetailPanel, which
 * passes task.id straight through to TipTapEditor's noteId prop).
 *
 * Unlike useNoteSync, nothing is ever typed into this editor, so there is no local-update
 * effect to echo-guard against - only load + remote-update application + teardown.
 */

import { useEffect } from 'react';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Editor extensions require Yjs types
import * as Y from 'yjs';

export function useTaskUnfurlBodySync(taskId: string, yDoc: Y.Doc): void {
  useEffect(() => {
    let cancelled = false;

    void window.electronAPI.note.loadAndGetState(taskId).then((state) => {
      if (cancelled) {
        return;
      }
      try {
        Y.applyUpdate(yDoc, state, 'load');
      } catch (error) {
        console.error(`[useTaskUnfurlBodySync] Failed to apply loaded state for ${taskId}:`, error);
      }
    });

    const unsubscribe = window.electronAPI.note.onUpdated((updatedNoteId, update) => {
      if (updatedNoteId !== taskId) {
        return;
      }
      try {
        Y.applyUpdate(yDoc, update, 'remote');
      } catch (error) {
        console.error(
          `[useTaskUnfurlBodySync] Failed to apply remote update for ${taskId}:`,
          error
        );
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      void window.electronAPI.note.unload(taskId);
    };
  }, [taskId, yDoc]);
}
