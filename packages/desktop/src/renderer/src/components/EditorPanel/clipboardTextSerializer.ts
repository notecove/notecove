/**
 * Builds the `text/plain` clipboard payload for native copy (Cmd+C / Edit > Copy).
 *
 * Default TipTap behavior adds too many newlines within lists, so this customizes:
 * - Paragraphs separated by blank lines (double newline) to preserve that spacing
 * - List items separated by single newlines (not double)
 * - List markers (-, 1., [ ], etc.) preserved
 *
 * @see contextMenuClipboard.ts for the separate right-click Copy/Cut path, which is
 * unaffected by this module (it uses `doc.textBetween` and never adds markers).
 */

import type { Slice } from '@tiptap/pm/model';

type PMNode = NonNullable<Slice['content']['firstChild']>;

// Helper to get text content from a node
function getTextContent(node: PMNode | null): string {
  if (!node) return '';
  if (node.isText) return node.text ?? '';

  let text = '';
  node.forEach((child) => {
    text += getTextContent(child);
  });
  return text;
}

// Helper to process list items - returns array of item texts, with markers only
// when the item is not a lone, partially-selected copy (see isFullySelectedSingleItem).
function processListItems(
  listNode: PMNode | null,
  listType: string,
  singleItemFullySelected: boolean
): string[] {
  const items: string[] = [];
  let index = 1;
  listNode?.forEach((item) => {
    const text = getTextContent(item).trim();
    if (text) {
      if (!singleItemFullySelected) {
        items.push(text);
        return;
      }
      // Add appropriate marker based on list type and item state
      if (listType === 'orderedList') {
        items.push(`${index}. ${text}`);
        index++;
      } else if (listType === 'taskList' || item.type.name === 'taskItem') {
        // Check task item state
        const checked = item.attrs['checked'] as string | undefined;
        const marker = checked === 'checked' ? '[x]' : checked === 'nope' ? '[-]' : '[ ]';
        items.push(`${marker} ${text}`);
      } else {
        // bulletList
        items.push(`- ${text}`);
      }
    }
  });
  return items;
}

// A copy that contains exactly one list item (whether wrapped in a bulletList/
// orderedList or, via a NodeSelection, as a bare top-level node) should only keep
// its `[ ]`/`-`/`1.` marker when that one item was selected in full. Partial
// single-item selections get bare text, per the reported bug; multi-item copies
// always keep every marker regardless of partial selection at a boundary item.
//
// `slice.openStart`/`openEnd` are the ABSOLUTE depth (from the doc root) of the
// slice's cut boundaries. A list wrapper is always a top-level doc node (depth 0),
// so its sole child item sits at depth 1 -- a fully-selected item therefore gives
// openStart/openEnd <= 1, not 0, once wrapped. A bare top-level item (no wrapper,
// reachable via NodeSelection.content(), which hardcodes openStart/openEnd to 0)
// requires the stricter openStart === 0 && openEnd === 0.
function isFullySelectedSingleItem(slice: Slice, hasWrapper: boolean): boolean {
  const maxDepth = hasWrapper ? 1 : 0;
  return slice.openStart <= maxDepth && slice.openEnd <= maxDepth;
}

export function clipboardTextSerializer(slice: Slice): string {
  const results: string[] = [];

  // Collect consecutive list items together so they can be joined with single newlines
  let pendingListItems: string[] = [];

  const flushListItems = (): void => {
    if (pendingListItems.length > 0) {
      results.push(pendingListItems.join('\n'));
      pendingListItems = [];
    }
  };

  const isSingleTopLevelNode = slice.content.childCount === 1;

  // Process each top-level node
  slice.content.forEach((node) => {
    const nodeType = node.type.name;

    // Handle lists specially - join items with single newlines
    if (nodeType === 'bulletList' || nodeType === 'orderedList' || nodeType === 'taskList') {
      flushListItems(); // Flush any pending individual items first
      const singleItemFullySelected =
        !isSingleTopLevelNode || node.childCount !== 1 || isFullySelectedSingleItem(slice, true);
      const items = processListItems(node, nodeType, singleItemFullySelected);
      if (items.length > 0) {
        results.push(items.join('\n'));
      }
    } else if (nodeType === 'listItem') {
      // Collect individual listItem nodes (when copying just a list without wrapper)
      const text = getTextContent(node).trim();
      if (text) {
        const fullySelected = !isSingleTopLevelNode || isFullySelectedSingleItem(slice, false);
        pendingListItems.push(fullySelected ? `- ${text}` : text);
      }
    } else if (nodeType === 'taskItem') {
      // Collect individual taskItem nodes
      const text = getTextContent(node).trim();
      if (text) {
        const fullySelected = !isSingleTopLevelNode || isFullySelectedSingleItem(slice, false);
        if (!fullySelected) {
          pendingListItems.push(text);
        } else {
          const checked = node.attrs['checked'] as string | undefined;
          const marker = checked === 'checked' ? '[x]' : checked === 'nope' ? '[-]' : '[ ]';
          pendingListItems.push(`${marker} ${text}`);
        }
      }
    } else if (nodeType === 'oembedUnfurl') {
      flushListItems();
      // For oEmbed unfurl blocks, return the URL (title is in the HTML format)
      const url = node.attrs['url'] as string | undefined;
      if (url) {
        results.push(url);
      }
    } else {
      flushListItems();
      // For paragraphs, headings, etc - get text content
      const text = getTextContent(node).trim();
      if (text) {
        results.push(text);
      }
    }
  });

  // Flush any remaining list items
  flushListItems();

  // Join top-level blocks with double newlines to preserve paragraph spacing
  return results.join('\n\n');
}
