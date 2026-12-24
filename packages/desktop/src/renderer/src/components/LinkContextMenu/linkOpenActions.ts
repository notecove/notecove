/**
 * Link open actions
 *
 * Shared by every surface that renders note/task links (editor, backlinks,
 * task relationships, comment chips): which "Open…" entries a link's context
 * menu offers, and what each one does.
 *
 * "Open in new tab"/"Open in new window" always open the minimal layout
 * (editor only), same as double-clicking a card.
 */

import { IS_MAC } from '../../utils/platform';

export interface LinkTarget {
  kind: 'note' | 'task';
  id: string;
  /** Heading to scroll to (note links only); only honoured by "Open" */
  headingId?: string;
  /**
   * Document position range of this specific task link occurrence (editor only).
   * Lets the editor's context menu toggle the unfurl state of exactly the
   * occurrence that was right-clicked, since the same task may be linked more
   * than once in a note.
   */
  linkRange?: { from: number; to: number };
}

export type LinkOpenAction = 'open' | 'tab' | 'window';

export interface LinkOpenEntry {
  action: LinkOpenAction;
  label: string;
}

/**
 * Menu entries for a link.
 * @param canOpen whether the surface can navigate in place (has an onOpen handler)
 */
export function getLinkOpenEntries({ canOpen }: { canOpen: boolean }): LinkOpenEntry[] {
  const entries: LinkOpenEntry[] = [];
  if (canOpen) entries.push({ action: 'open', label: 'Open' });
  // Native tabs exist on macOS only
  if (IS_MAC) entries.push({ action: 'tab', label: 'Open in new tab' });
  entries.push({ action: 'window', label: 'Open in new window' });
  return entries;
}

/** Run an entry's action. Never throws: failures are logged. */
export async function performLinkOpenAction(
  target: LinkTarget,
  action: LinkOpenAction,
  onOpen?: (target: LinkTarget) => void
): Promise<void> {
  if (action === 'open') {
    onOpen?.(target);
    return;
  }
  const api = window.electronAPI.window;
  try {
    const result =
      target.kind === 'note'
        ? action === 'tab'
          ? await api.openNoteInNewTab(target.id, true)
          : await api.openNoteInNewWindow(target.id)
        : action === 'tab'
          ? await api.openTaskInNewTab(target.id, true)
          : await api.openTaskInNewWindow(target.id);
    if (!result.success) {
      console.error(`Failed to open ${target.kind} ${target.id}:`, result.error);
    }
  } catch (err) {
    console.error(`Failed to open ${target.kind} ${target.id}:`, err);
  }
}
