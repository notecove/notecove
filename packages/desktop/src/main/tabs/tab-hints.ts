/**
 * Hotkey hint labels for macOS native tabs.
 *
 * Mirrors the Cmd+1…Cmd+9 menu accelerators: Cmd+1…8 jump to that tab position
 * and Cmd+9 jumps to the last tab (see switchToTabPosition). Kept pure so the
 * position semantics are unit-testable.
 */

/**
 * Hint label for each tab in a group of `count` tabs, in tab order. An empty
 * string means "no hint" (the tab has no direct hotkey, or the tab bar is hidden).
 */
export function computeTabHints(count: number): string[] {
  if (count <= 0) return [];
  // A lone tab has its tab bar hidden by macOS; nothing to hint.
  if (count === 1) return [''];

  return Array.from({ length: count }, (_, i) => {
    // The last tab is always reachable via Cmd+9; with ≤9 tabs its own position
    // number is the more natural hint (and equals 9 only for the 9th tab).
    if (i === count - 1) return `⌘${Math.min(count, 9)}`;
    return i < 8 ? `⌘${i + 1}` : '';
  });
}
