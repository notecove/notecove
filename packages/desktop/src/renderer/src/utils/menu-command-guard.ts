/**
 * GH #72: safeBroadcast (main process) sends menu commands to every open
 * window, including hidden pre-warmed pool windows — there is no reliable
 * main-process signal for "which window is actually focused" for single-note
 * windows (BrowserWindow.getFocusedWindow()/.isFocused() are exactly the APIs
 * that were unreliable and caused the original bug). Each renderer must
 * instead self-filter using the DOM-level document.hasFocus(), which does not
 * share that unreliability.
 *
 * Any window-scoped menu.onX(...) listener MUST wrap its handler with
 * focusGuardedMenuHandler, or it will fire in every open window at once.
 */
export function isMenuCommandForThisWindow(): boolean {
  return document.hasFocus();
}

/**
 * Wraps a menu-command handler so it only runs in the window that currently
 * has OS focus. Pass `label` (e.g. the IPC channel name) to log when a
 * command is ignored — without it, a broadcast reaching no focused window
 * (e.g. during an OS focus transition) no-ops silently everywhere.
 */
export function focusGuardedMenuHandler<Args extends unknown[]>(
  handler: (...args: Args) => void,
  label?: string
): (...args: Args) => void {
  return (...args: Args) => {
    if (!isMenuCommandForThisWindow()) {
      if (label) {
        console.debug(`[Menu] Ignoring "${label}": this window is not focused`);
      }
      return;
    }
    handler(...args);
  };
}
