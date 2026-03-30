/**
 * Utility for scrolling to a heading element by its heading ID.
 *
 * Extracted into its own module so TipTapEditor.tsx can import it without
 * pulling in the full InterNoteLink extension (which has a module-level
 * Extension.create() call that fails under @tiptap/react mocks in tests).
 */

const HEADING_SELECTOR_PREFIX = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];

/**
 * Scroll to a heading element within the given container by its heading ID.
 *
 * Uses heading-element-specific selectors (h1–h6) to avoid matching link widget
 * spans, which also carry `data-heading-id` attributes for click handling.
 * Querying with a bare `[data-heading-id="..."]` finds the span first when a
 * table-of-contents link appears before the heading it targets.
 *
 * This function is stateless and safe to call repeatedly for the same heading.
 *
 * @returns true if the heading was found and scrolled into view, false otherwise
 */
export function scrollToHeadingById(container: Element, headingId: string): boolean {
  const selector = HEADING_SELECTOR_PREFIX.map(
    (tag) => `${tag}[data-heading-id="${headingId}"]`
  ).join(', ');
  const headingEl = container.querySelector(selector);
  if (!headingEl) return false;

  headingEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  headingEl.classList.add('heading-target-highlight');
  setTimeout(() => {
    headingEl.classList.remove('heading-target-highlight');
  }, 2000);
  return true;
}
