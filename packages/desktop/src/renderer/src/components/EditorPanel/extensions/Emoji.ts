/**
 * Emoji TipTap Extension
 *
 * Renders emoji shortcodes (e.g., :smile:, :blobwink:) as emojis in the editor.
 * - Unicode emojis render as native text (😊)
 * - Custom emojis render as <img> tags
 *
 * Uses ProseMirror decorations to replace :shortcode: with rendered emojis
 * without modifying the document structure itself (keeps :shortcode: in CRDT).
 *
 * Provides autocomplete suggestions when typing `:` using TipTap's suggestion API.
 */

import { Extension } from '@tiptap/react';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import Suggestion from '@tiptap/suggestion';
import type { SuggestionOptions } from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import { getChangedRanges, isFullDocumentReload } from './utils/transaction-ranges';
import { EmojiAutocomplete, type EmojiAutocompleteRef } from './EmojiAutocomplete';
import { createFloatingPopup, type FloatingPopup } from './utils/floating-popup';
import { getEmojiRegistry, handleEmojiImageError, type EmojiSearchResult } from '@notecove/shared';

// Emoji pattern: :shortcode: (letters, numbers, underscores, hyphens)
export const EMOJI_PATTERN = /:([\w-]+):/g;

export interface EmojiOptions {
  HTMLAttributes: Record<string, unknown>;
  suggestion: Omit<SuggestionOptions, 'editor'>;
  onEmojiPickerOpen?: () => void;
}

export const Emoji = Extension.create<EmojiOptions>({
  name: 'emoji',

  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { state, dispatch } = this.editor.view;
        const { selection } = state;
        const { $from } = selection;

        // Check if we're at a text position
        if (selection.empty && $from.parent.isTextblock) {
          const textBefore = $from.parent.textContent.slice(0, $from.parentOffset);

          // Case 1: Cursor is right after an emoji shortcode (e.g., ":emoji:|")
          const emojiMatch = textBefore.match(/:([\w-]+):$/);
          if (emojiMatch) {
            // Delete the entire emoji shortcode
            const from = $from.pos - emojiMatch[0].length;
            const to = $from.pos;

            if (dispatch) {
              dispatch(state.tr.delete(from, to));
            }
            return true;
          }

          // Case 2: Cursor is after a space that follows an emoji (e.g., ":emoji: |")
          // This handles the case where autocomplete adds a trailing space
          const emojiWithSpaceMatch = textBefore.match(/:([\w-]+): $/);
          if (emojiWithSpaceMatch) {
            // Delete both the space and the emoji shortcode
            const from = $from.pos - emojiWithSpaceMatch[0].length;
            const to = $from.pos;

            if (dispatch) {
              dispatch(state.tr.delete(from, to));
            }
            return true;
          }
        }

        return false;
      },
    };
  },

  addOptions() {
    return {
      HTMLAttributes: {},
      suggestion: {
        char: ':',
        pluginKey: new PluginKey('emojiSuggestion'),
        allowSpaces: false,
        startOfLine: false,
        command: ({ editor, range, props }) => {
          // Replace the : and partial query with the full emoji shortcode
          const shortcode = (props as { shortcode: string }).shortcode;
          editor.chain().focus().deleteRange(range).insertContent(`:${shortcode}: `).run();
        },
        items: ({ query }) => {
          try {
            const registry = getEmojiRegistry();

            // If no query, return empty (user just typed :)
            if (!query || query.length === 0) {
              return [];
            }

            // Search emojis
            const results = registry.search(query, 20); // Limit to 20 for autocomplete grid

            return results.map((result: EmojiSearchResult) => ({
              ...result.emoji,
              score: result.score,
            }));
          } catch (error) {
            console.error('[Emoji] Failed to search emojis:', error);
            return [];
          }
        },
        render: () => {
          let component: ReactRenderer | undefined;
          let popup: FloatingPopup | undefined;

          return {
            onStart: (props) => {
              // Get the callback from the extension's options via the editor
              const emojiExtension = props.editor.extensionManager.extensions.find(
                (ext) => ext.name === 'emoji'
              );
              const onBrowseAll = emojiExtension?.options?.onEmojiPickerOpen;

              component = new ReactRenderer(EmojiAutocomplete, {
                props: {
                  ...props,
                  onBrowseAll,
                  onClose: () => {
                    popup?.hide();
                  },
                },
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
                popup?.hide();
                return true;
              }

              return (
                (component?.ref as EmojiAutocompleteRef | undefined)?.onKeyDown(props) ?? false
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
    return [
      // Decoration plugin for rendering emojis
      new Plugin({
        key: new PluginKey('emoji'),
        state: {
          init(_, { doc }) {
            return findEmojis(doc);
          },
          apply(transaction, oldState) {
            // No document change - return old state
            if (!transaction.docChanged) {
              return oldState;
            }

            // Full document reload (CRDT sync, etc) - do full re-scan
            if (isFullDocumentReload(transaction)) {
              return findEmojis(transaction.doc);
            }

            // Incremental update: only re-scan changed regions
            return updateEmojisIncrementally(transaction, oldState);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
      // Suggestion plugin for autocomplete
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion,
      }),
    ];
  },
});

/**
 * Find all emojis in the document and create decorations
 */
function findEmojis(doc: PMNode): DecorationSet {
  const decorations = findEmojisInRange(doc, 0, doc.content.size);
  return DecorationSet.create(doc, decorations);
}

/**
 * Find emojis within a specific range of the document
 */
function findEmojisInRange(doc: PMNode, rangeFrom: number, rangeTo: number): Decoration[] {
  const decorations: Decoration[] = [];
  const registry = getEmojiRegistry();

  doc.nodesBetween(rangeFrom, rangeTo, (node, pos) => {
    // Only process text nodes
    if (!node.isText || !node.text) {
      return;
    }

    const text = node.text;
    const regex = new RegExp(EMOJI_PATTERN.source, EMOJI_PATTERN.flags);
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      const shortcode = match[1];
      if (!shortcode) continue; // Skip if no capture group (shouldn't happen)

      const from = pos + match.index;
      const to = from + match[0].length;

      // Skip if outside our target range
      if (to < rangeFrom || from > rangeTo) {
        continue;
      }

      // Look up emoji in registry
      const emoji = registry.get(shortcode);

      // Debug logging for emoji lookup failures
      if (!emoji && shortcode) {
        console.log('[Emoji] Failed to find emoji for shortcode:', shortcode);
        console.log('[Emoji] Registry stats:', registry.getStats());
        // Try searching to see if there are similar emojis
        const similar = registry.search(shortcode, 5);
        console.log('[Emoji] Similar emojis:', similar.map((r) => r.emoji.shortcode));
      }

      if (emoji) {
        if (emoji.unicode) {
          // Unicode emoji - render as native text with styling
          const unicode = emoji.unicode;
          const emojiName = emoji.name;

          decorations.push(
            Decoration.inline(from, to, {
              class: 'emoji emoji-unicode',
              'data-shortcode': shortcode,
            })
          );

          // Replace the :shortcode: with the actual Unicode emoji
          decorations.push(
            Decoration.widget(
              from,
              () => {
                const span = document.createElement('span');
                span.textContent = unicode;
                span.className = 'emoji emoji-unicode';
                span.setAttribute('data-shortcode', shortcode);
                span.setAttribute('aria-label', emojiName || shortcode);
                return span;
              },
              {
                side: 0,
              }
            )
          );

          // Hide the original :shortcode: text
          decorations.push(
            Decoration.inline(from, to, {
              class: 'emoji-hidden',
            })
          );
        } else if (emoji.imageUrl) {
          // Custom emoji - render as <img>
          const imageUrl = emoji.imageUrl;
          const emojiName = emoji.name;
          decorations.push(
            Decoration.widget(
              from,
              () => {
                const img = document.createElement('img');
                img.src = imageUrl;
                img.alt = `:${shortcode}:`;
                img.className = `emoji emoji-custom${emoji.animated ? ' emoji-animated' : ''}`;
                img.setAttribute('data-shortcode', shortcode);
                img.setAttribute('aria-label', emojiName || shortcode);
                img.loading = 'lazy';

                // Error handling: fallback to :shortcode: if image fails to load
                img.onerror = () => {
                  handleEmojiImageError(shortcode, img);
                };

                return img;
              },
              {
                side: 0,
              }
            )
          );

          // Hide the original :shortcode: text
          decorations.push(
            Decoration.inline(from, to, {
              class: 'emoji-hidden',
            })
          );
        }
      } else {
        // Emoji not found - leave as :shortcode: (no decoration)
        // This allows for graceful fallback
      }
    }
  });

  return decorations;
}

/**
 * Update emojis incrementally based on transaction changes
 */
function updateEmojisIncrementally(
  transaction: Transaction,
  oldState: DecorationSet
): DecorationSet {
  // Get changed ranges
  const changedRanges = getChangedRanges(transaction);

  if (changedRanges.length === 0) {
    // No meaningful changes, map old decorations to new positions
    return oldState.map(transaction.mapping, transaction.doc);
  }

  // Map old decorations to new positions
  let decorations = oldState.map(transaction.mapping, transaction.doc);

  // Remove decorations in changed ranges and re-scan those ranges
  for (const range of changedRanges) {
    // Remove old decorations in this range
    decorations = decorations.remove(decorations.find(range.from, range.to));

    // Find new emojis in this range
    const newDecorations = findEmojisInRange(transaction.doc, range.from, range.to);

    // Add new decorations
    decorations = decorations.add(transaction.doc, newDecorations);
  }

  return decorations;
}
