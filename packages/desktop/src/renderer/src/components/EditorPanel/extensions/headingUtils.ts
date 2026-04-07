import type { JSONContent } from '@tiptap/core';

/**
 * A heading entry extracted from a TipTap document for use in the outline TOC.
 */
export interface TocHeading {
  id: string;
  text: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
}

/**
 * Extract all headings from a TipTap document JSON, in document order.
 *
 * Skips headings with no id (not yet assigned by the headingIdPlugin).
 * Includes collapsed headings so they remain visible in the outline TOC.
 */
export function extractHeadingsFromDoc(doc: JSONContent): TocHeading[] {
  const headings: TocHeading[] = [];

  for (const node of doc.content ?? []) {
    if (node.type === 'heading') {
      const id = node.attrs?.['id'] as string | null | undefined;
      if (!id) continue;

      const text = (node.content ?? [])
        .filter((child) => child.type === 'text')
        .map((child) => child.text ?? '')
        .join('');

      // Skip headings with no visible text (e.g. the blank title placeholder)
      if (!text.trim()) continue;

      const level = (node.attrs?.['level'] as number) ?? 1;
      headings.push({ id, text, level: level as TocHeading['level'] });
    }
  }

  return headings;
}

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
