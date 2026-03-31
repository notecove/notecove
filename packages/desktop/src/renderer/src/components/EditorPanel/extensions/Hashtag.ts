/**
 * Hashtag TipTap Extension
 *
 * Parses and renders #hashtag syntax in notes.
 * Syntax: #tagname (must start with a letter, followed by letters, numbers, or underscores)
 *
 * This uses a ProseMirror decoration plugin to identify and style hashtags
 * without modifying the document structure itself.
 *
 * Also provides autocomplete suggestions when typing `#` using TipTap's suggestion API.
 */

import { Extension } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { HASHTAG_PATTERN, MAX_TAG_LENGTH, isValidHeadingId } from '@notecove/shared';
import Suggestion from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import { TagSuggestionList, type TagSuggestionListRef } from './TagSuggestionList';
import type { SuggestionOptions } from '@tiptap/suggestion';
import { createFloatingPopup, type FloatingPopup } from './utils/floating-popup';
import { getChangedRanges, isFullDocumentReload } from './utils/transaction-ranges';

interface HashtagStorage {
  /** True once the user has made a local document change (typed something).
   * Used to suppress the autocomplete when cursor is restored to a #tag position
   * on initial load (e.g. via useEditorStateRestoration), without user intent to edit. */
  userHasTypedSinceLoad: boolean;
}

interface HashtagOptions {
  HTMLAttributes: Record<string, unknown>;
  suggestion: Omit<SuggestionOptions, 'editor'>;
}

export const Hashtag = Extension.create<HashtagOptions, HashtagStorage>({
  name: 'hashtag',

  addStorage() {
    return {
      userHasTypedSinceLoad: false,
    };
  },

  addOptions() {
    return {
      HTMLAttributes: {},
      suggestion: {
        char: '#',
        pluginKey: new PluginKey('hashtagSuggestion'),
        command: ({ editor, range, props }) => {
          // Replace the # and partial query with the full tag plus a space
          const tagName = (props as { name: string }).name;
          editor.chain().focus().deleteRange(range).insertContent(`#${tagName} `).run();
        },
        items: async ({ query }) => {
          // Don't show suggestions for empty queries (nothing typed after #)
          if (!query || query.length === 0) {
            return [];
          }

          try {
            // Fetch all tags from database
            const allTags = await window.electronAPI.tag.getAll();

            // Filter tags based on the query
            const filtered = allTags.filter((tag) =>
              tag.name.toLowerCase().includes(query.toLowerCase())
            );

            // Limit to 10 suggestions
            return filtered.slice(0, 10);
          } catch (error) {
            console.error('Failed to fetch tags:', error);
            return [];
          }
        },
        render: () => {
          let component: ReactRenderer | undefined;
          let popup: FloatingPopup | undefined;

          return {
            onStart: (props) => {
              component = new ReactRenderer(TagSuggestionList, {
                props,
                editor: props.editor,
              });

              if (!props.clientRect) {
                return;
              }

              popup = createFloatingPopup({
                getReferenceClientRect: props.clientRect as () => DOMRect,
                content: component.element,
              });
            },

            onUpdate(props) {
              component?.updateProps(props);

              if (!props.clientRect) {
                return;
              }

              popup?.setReferenceClientRect(props.clientRect as () => DOMRect);
            },

            onKeyDown(props) {
              if (props.event.key === 'Escape') {
                // Hide the popup immediately for instant visual feedback, then return
                // false so TipTap's default Escape handling runs: it calls onExit() and
                // dispatches an exit transaction that sets active=false on the suggestion
                // plugin. Returning true here (the previous behaviour) prevented that
                // deactivation, leaving the suggestion active after dismissal so that
                // subsequent ArrowDown/Up events were still intercepted by the dropdown.
                popup?.hide();
                return false;
              }

              return (
                (component?.ref as TagSuggestionListRef | undefined)?.onKeyDown(props) ?? false
              );
            },

            onExit() {
              popup?.destroy();
              component?.destroy();
            },
          };
        },
      },
    };
  },

  addProseMirrorPlugins() {
    // True only on transactions where the user actively changed the document (typed).
    // Set in the decoration plugin's apply (which runs BEFORE the Suggestion plugin's
    // apply in ProseMirror's plugin ordering) so allow() sees the correct value on
    // the same transaction.
    // Used by allow() to distinguish "user is typing a hashtag" (activate suggestion)
    // from "user navigated cursor into an existing hashtag" (don't activate, so
    // ArrowDown/Up perform line navigation instead of being consumed by the dropdown).
    let lastTransactionChangedDoc = false;

    return [
      // Decoration plugin for styling existing hashtags
      new Plugin({
        key: new PluginKey('hashtag'),
        state: {
          init(_, { doc }) {
            return findHashtags(doc);
          },
          apply: (transaction, oldState) => {
            // Track user typing before the Suggestion plugin's allow() check.
            // y-prosemirror sets getMeta('y-sync$') = { isChangeOrigin: true } on all
            // Yjs-driven transactions (initial load, remote sync, etc.). Any transaction
            // WITHOUT this meta AND with docChanged is a local user edit.
            const ySyncMeta = transaction.getMeta('y-sync$') as
              | { isChangeOrigin?: boolean }
              | undefined;
            const isYjsTransaction = ySyncMeta?.isChangeOrigin === true;
            const isLocalDocChange = transaction.docChanged && !isYjsTransaction;
            if (isLocalDocChange) {
              // Keep storage in sync for external introspection (e.g., tests)
              this.storage.userHasTypedSinceLoad = true;
            }
            // Track whether THIS specific transaction was a local doc change.
            // allow() uses this to gate activation: the suggestion only activates
            // when the user is currently typing (doc changed), not when they merely
            // navigate the cursor into an existing hashtag (selection-only tx).
            lastTransactionChangedDoc = isLocalDocChange;

            // No document change - just return old state
            if (!transaction.docChanged) {
              return oldState;
            }

            // Full document reload (CRDT sync, etc) - do full re-scan
            if (isFullDocumentReload(transaction)) {
              console.log(
                '[Hashtag] Full reload triggered, origin:',
                transaction.getMeta('y-sync$')
              );
              return findHashtags(transaction.doc);
            }

            // Incremental update: only re-scan changed regions
            return updateHashtagsIncrementally(transaction, oldState);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
      // Suggestion plugin for autocomplete.
      // allow() reads lastTransactionChangedDoc (set by the decoration plugin above
      // on the same transaction) to gate activation on actual typing vs. navigation.
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion,
        // Activate only when:
        // - Already active (user is mid-typing a hashtag) — keeps the suggestion
        //   alive as the user continues adding characters after the trigger; OR
        // - The current transaction changed the document (user is actively typing).
        //
        // This prevents the suggestion from activating on cursor navigation into an
        // existing hashtag (selection-only transactions where lastTransactionChangedDoc
        // is false), which was causing ArrowDown/Up to be consumed by the dropdown
        // instead of moving the cursor to the next/previous line.
        allow: ({ isActive }) => isActive || lastTransactionChangedDoc,
      }),
    ];
  },
});

// Counter for testing - tracks how many times decorations are regenerated
let decorationRegenerationCount = 0;

/**
 * Get the number of times decorations have been regenerated.
 * Used for testing to verify we're not doing unnecessary work.
 */
export function getHashtagDecorationRegenerationCount(): number {
  return decorationRegenerationCount;
}

/**
 * Reset the regeneration counter. Call this at the start of each test.
 */
export function resetHashtagDecorationRegenerationCount(): void {
  decorationRegenerationCount = 0;
}

/**
 * Find all hashtags in the document and create decorations for them
 *
 * Hashtags inside links (like URL fragments) are NOT decorated.
 * For example, in "https://example.com#section", the "#section" is a URL fragment
 * and will not be styled as a hashtag.
 */
function findHashtags(doc: PMNode): DecorationSet {
  decorationRegenerationCount++;
  const decorations = findHashtagsInRange(doc, 0, doc.content.size);
  return DecorationSet.create(doc, decorations);
}

/**
 * Check if a position in the text falls inside wikilink brackets [[...]].
 * Used to prevent decorating heading references (e.g., #heading in [[noteId#heading|Title]])
 * as hashtags.
 */
function isInsideWikilink(text: string, index: number): boolean {
  // Search backward from the match position for [[ without an intervening ]]
  const before = text.substring(0, index);
  const lastOpen = before.lastIndexOf('[[');
  if (lastOpen === -1) return false;
  const lastClose = before.lastIndexOf(']]');
  // If [[ is after ]] (or no ]] found), we're inside a wikilink
  return lastOpen > lastClose;
}

/**
 * Find hashtags within a specific range of the document.
 *
 * @param doc - The document node
 * @param rangeFrom - Start of the range to search
 * @param rangeTo - End of the range to search
 * @returns Array of decorations for hashtags found in the range
 */
function findHashtagsInRange(doc: PMNode, rangeFrom: number, rangeTo: number): Decoration[] {
  const decorations: Decoration[] = [];
  const regex = new RegExp(HASHTAG_PATTERN.source, HASHTAG_PATTERN.flags);

  doc.nodesBetween(rangeFrom, rangeTo, (node, pos) => {
    if (!node.isText || !node.text) {
      return;
    }

    // Skip text nodes that are inside links (URL fragments should not be hashtags)
    const hasLinkMark = node.marks.some((mark) => mark.type.name === 'link');
    if (hasLinkMark) {
      return;
    }

    const text = node.text;
    let match;

    while ((match = regex.exec(text)) !== null) {
      const from = pos + match.index;
      const to = from + match[0].length;

      // Include decorations that OVERLAP with the specified range
      // This matches the behavior of DecorationSet.find() used when removing stale decorations
      if (from < rangeTo && to > rangeFrom) {
        // Get the tag without the # prefix
        const tagWithoutHash = match[0].slice(1);

        // Skip if this looks like a heading ID (h_XXXXXXXX format)
        // These appear in same-note heading links like [[#h_abc12xyz]]
        if (isValidHeadingId(tagWithoutHash)) {
          continue;
        }

        // Skip hashtags inside wikilink brackets [[...]]
        // The # in [[noteId#headingId|Title]] is a heading reference, not a hashtag
        if (isInsideWikilink(text, match.index)) {
          continue;
        }

        let tag = tagWithoutHash.toLowerCase();

        if (tag.length > MAX_TAG_LENGTH) {
          tag = tag.slice(0, MAX_TAG_LENGTH);
        }

        decorations.push(
          Decoration.inline(from, to, {
            class: 'hashtag',
            'data-tag': tag,
            role: 'button',
            'aria-label': `Tag: ${tag}`,
            tabindex: '0',
          })
        );
      }
    }
  });

  return decorations;
}

/**
 * Incrementally update hashtag decorations based on transaction changes.
 * Only re-scans the changed regions instead of the entire document.
 *
 * @param transaction - The transaction that caused the change
 * @param oldState - The previous decoration set
 * @returns Updated decoration set
 */
function updateHashtagsIncrementally(
  transaction: Transaction,
  oldState: DecorationSet
): DecorationSet {
  const doc = transaction.doc;

  // Get the ranges that were changed
  const changedRanges = getChangedRanges(transaction);

  // If no specific changes detected, fall back to full scan
  if (changedRanges.length === 0) {
    return findHashtags(doc);
  }

  // Map old decorations through the transaction (updates positions automatically)
  let decorations = oldState.map(transaction.mapping, doc);

  // For each changed range, check if we actually need to update decorations
  for (const range of changedRanges) {
    // Expand the search area slightly to catch hashtags at boundaries
    let searchFrom = Math.max(0, range.from - 30);
    let searchTo = Math.min(doc.content.size, range.to + 30);

    // Check if any existing decoration overlaps with this range
    const existingInRange = decorations.find(searchFrom, searchTo);

    // CRITICAL: If we have existing decorations, we MUST include their full range
    // in our search. Otherwise, we might remove a decoration but not re-add it
    // because part of it falls outside our search range.
    for (const deco of existingInRange) {
      searchFrom = Math.min(searchFrom, deco.from);
      searchTo = Math.max(searchTo, deco.to);
    }

    // Get the text in this range to see if it might contain hashtags
    const textInRange = doc.textBetween(searchFrom, searchTo, ' ');
    const mightHaveHashtag = textInRange.includes('#');

    // Only update if there are existing decorations OR we might have new hashtags
    if (existingInRange.length > 0 || mightHaveHashtag) {
      // Remove only the decorations that overlap with the change
      decorations = decorations.remove(existingInRange);

      // Re-scan for hashtags in this area
      const newDecorations = findHashtagsInRange(doc, searchFrom, searchTo);
      if (newDecorations.length > 0) {
        decorations = decorations.add(doc, newDecorations);
      }
    }
    // If no decorations overlap AND no # in the text, do nothing - mapping handled it
  }

  return decorations;
}
