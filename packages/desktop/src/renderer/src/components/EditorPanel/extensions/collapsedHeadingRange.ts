/**
 * Helpers for including collapsed-heading content when copying or cutting.
 *
 * Collapsed headings keep their content in the document (it is only hidden via
 * CSS decorations — see CollapseDecorations). A normal copy/cut of just the
 * heading line therefore omits that hidden content. These helpers:
 *
 * 1. Expand a copy/cut range to cover the hidden content of any collapsed
 *    heading whose END is within the selection (see `expandRangeForCollapsedHeadings`).
 *    Selecting only the start of a collapsed heading does NOT pull in its
 *    content — matching the intuition that pasting a partial heading pastes only
 *    what was selected.
 * 2. Clear the `collapsed` attribute on copied heading nodes so pasted content
 *    is visible rather than hidden under a still-collapsed heading
 *    (see `uncollapseHeadingsInSlice`).
 *
 * The document model is flat: headings and their content are siblings. The
 * content "under" a collapsed heading at level N is every following sibling
 * block up to the next heading of level ≤ N (or the end of the document) — the
 * same rule CollapseDecorations uses to decide what to hide.
 */

import { Fragment, Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';

/**
 * Given a (collapsed) heading at `headingPos` with the given `level`, return the
 * document position where its subtree ends: the start of the next heading whose
 * level is ≤ `level`, or the end of the document if there is none.
 */
export function getCollapsedHeadingSubtreeEnd(
  doc: ProseMirrorNode,
  headingPos: number,
  level: number
): number {
  let end = doc.content.size;
  let found = false;
  doc.forEach((node, offset) => {
    if (found || offset <= headingPos) {
      return;
    }
    if (node.type.name === 'heading' && (node.attrs['level'] as number) <= level) {
      end = offset;
      found = true;
    }
  });
  return end;
}

/**
 * Expand `[from, to]` so that, for every collapsed heading whose end-of-text
 * position lies within the original selection, the hidden content under it is
 * included. `from` is never moved; only `to` may be extended. Nested headings
 * are covered automatically by the outer heading's subtree.
 */
export function expandRangeForCollapsedHeadings(
  doc: ProseMirrorNode,
  from: number,
  to: number
): { from: number; to: number } {
  let newTo = to;
  doc.forEach((node, offset) => {
    if (node.type.name !== 'heading' || !node.attrs['collapsed']) {
      return;
    }
    // End of the heading's text content (position just before the node closes).
    const headingContentEnd = offset + node.nodeSize - 1;
    // Only include the hidden content if the end of the heading is selected.
    if (from <= headingContentEnd && headingContentEnd <= to) {
      const subtreeEnd = getCollapsedHeadingSubtreeEnd(doc, offset, node.attrs['level'] as number);
      if (subtreeEnd > newTo) {
        newTo = subtreeEnd;
      }
    }
  });
  return { from, to: newTo };
}

/** Recursively clear the `collapsed` attribute on any heading node in a fragment. */
function uncollapseFragment(fragment: Fragment): Fragment {
  const nodes: ProseMirrorNode[] = [];
  fragment.forEach((node) => {
    const mappedContent = node.content.size > 0 ? uncollapseFragment(node.content) : node.content;
    if (node.type.name === 'heading' && node.attrs['collapsed']) {
      nodes.push(node.type.create({ ...node.attrs, collapsed: false }, mappedContent, node.marks));
    } else if (mappedContent !== node.content) {
      nodes.push(node.copy(mappedContent));
    } else {
      nodes.push(node);
    }
  });
  return Fragment.fromArray(nodes);
}

/**
 * Return a copy of `slice` with the `collapsed` attribute cleared on all heading
 * nodes, so that pasting the copied content shows it expanded.
 */
export function uncollapseHeadingsInSlice(slice: Slice): Slice {
  const content = uncollapseFragment(slice.content);
  if (content === slice.content) {
    return slice;
  }
  return new Slice(content, slice.openStart, slice.openEnd);
}
