/**
 * Native macOS addon for switching browser-style window tabs by index.
 *
 * NoteCove uses macOS native tabs (each tab is a separate Electron BrowserWindow
 * grouped via `tabbingIdentifier`). Electron exposes only relative tab controls
 * (`selectNextTab`/`selectPreviousTab`), so absolute "go to tab N" requires
 * reaching into AppKit's `NSWindow.tabbedWindows`. This addon does exactly that.
 *
 * The `handle` argument is the Buffer returned by
 * `BrowserWindow.getNativeWindowHandle()` (on macOS it wraps the content
 * `NSView*`). The addon resolves the view's window and its tab group.
 *
 * Only available on darwin; consumers must load it lazily and degrade
 * gracefully elsewhere.
 */
export interface MacTabsAddon {
  /**
   * Number of tabs in the focused window's macOS tab group.
   * Returns 0 if the window is not in a tab group (or the handle is invalid).
   */
  getTabCount(handle: Buffer): number;

  /**
   * Select the tab at the given 0-based index within the window's tab group:
   * sets the tab-group selection and brings the tab to front. Returns true if a
   * tab was selected, false if the index is out of range or the window is not
   * tabbed.
   */
  selectTabAtIndex(handle: Buffer, index: number): boolean;

  /**
   * Index of the currently selected tab within the window's tab group, or -1 if
   * the window is not tabbed. Primarily for inspection/testing.
   */
  getSelectedTabIndex(handle: Buffer): number;

  /**
   * Set a small trailing label (e.g. "⌘1") on each tab of the window's tab group,
   * by tab order. An empty string (or a missing entry) clears that tab's label.
   * For an untabbed window, clears the window's own label. Returns true if the
   * window is tabbed, false otherwise.
   */
  setTabHints(handle: Buffer, hints: string[]): boolean;

  /**
   * Label currently shown on the tab at the 0-based index, or "" if none / out
   * of range. Primarily for inspection/testing.
   */
  getTabHint(handle: Buffer, index: number): string;

  /**
   * Native window handles of every window in the given window's macOS tab
   * group, in `tabbedWindows` order — each a Buffer in the same encoding as
   * `BrowserWindow.getNativeWindowHandle()`, directly usable as a `handle`
   * argument to the other functions here. If the window is not in a tab
   * group, returns an array containing only its own handle (matching the
   * "untabbed window is its own single tab" convention used by `getTabHint`).
   * Returns an empty array if the handle is invalid (window not found), or if
   * a tab in the group has no content view (e.g. mid-teardown) — such a tab
   * is omitted rather than represented as a bogus handle.
   */
  getTabbedWindowHandles(handle: Buffer): Buffer[];

  /**
   * Whether the window's macOS tab group currently shows its tab bar
   * (`NSWindowTabGroup.tabBarVisible`). Returns false if the window has no
   * tab group. `tabBarVisible` is readonly in AppKit — there is no setter,
   * native or otherwise — so forcing the bar visible means checking this and
   * calling Electron's `BrowserWindow.toggleTabBar()` only when it's false.
   */
  getTabBarVisible(handle: Buffer): boolean;
}
