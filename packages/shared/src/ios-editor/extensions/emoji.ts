/**
 * iOS Emoji Extension
 *
 * Renders emoji shortcodes (e.g., :smile:, :blobwink:) as emojis in the editor.
 * - Unicode emojis render as native text
 * - Custom emojis render as <img> tags
 *
 * Uses ProseMirror decorations to replace :shortcode: with rendered emojis
 * without modifying the document structure itself (keeps :shortcode: in CRDT).
 */

import { Extension } from '@tiptap/core';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import Suggestion from '@tiptap/suggestion';
import type {
  SuggestionOptions,
  SuggestionProps,
  SuggestionKeyDownProps,
} from '@tiptap/suggestion';
import { getEmojiRegistry } from '../../emojis/emoji-registry.js';
import { handleEmojiImageError } from '../../emojis/emoji-error-handling.js';

// Emoji item interface
interface EmojiItem {
  shortcode: string;
  unicode?: string;
  imageUrl?: string;
  name?: string;
  animated?: boolean;
}

// Emoji pattern: :shortcode: (any non-whitespace, non-colon characters)
// Supports symbols like +1, -1, etc.
const EMOJI_PATTERN = /:([^\s:]+):/g;

/**
 * Find all emojis in the document and create decorations
 */
function findEmojis(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  const registry = getEmojiRegistry();

  doc.descendants((node, pos) => {
    // Only process text nodes
    if (!node.isText || !node.text) {
      return;
    }

    const text = node.text;
    const regex = new RegExp(EMOJI_PATTERN.source, EMOJI_PATTERN.flags);
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      const shortcode = match[1];
      if (!shortcode) continue;

      const from = pos + match.index;
      const to = from + match[0].length;

      // Look up emoji in registry
      const emoji = registry.get(shortcode);

      if (emoji) {
        if (emoji.unicode) {
          // Unicode emoji - render as native text with styling
          const unicode = emoji.unicode;
          const emojiName = emoji.name;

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
      }
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * iOS Emoji Extension using ProseMirror decorations and Suggestion
 */
export const iOSEmoji = Extension.create({
  name: 'emoji',

  addOptions() {
    return {
      suggestion: {
        char: ':',
        allowSpaces: false,
        startOfLine: false,
        items: ({ query }: { query: string }): EmojiItem[] => {
          const registry = getEmojiRegistry();

          if (!query) {
            // Show popular emojis when no query
            return registry.getAll().slice(0, 20);
          }

          try {
            // Search and filter out skin tone variants for cleaner results
            const results = registry
              .search(query)
              .filter((result) => !/_tone[1-5]$/.test(result.emoji.shortcode));

            // Take top 20 results
            return results.slice(0, 20).map((result) => result.emoji);
          } catch (error) {
            console.error('[iOSEmoji] Search error:', error);
            return [];
          }
        },
        render: () => {
          let popup: HTMLElement | null = null;
          let selectedIndex = 0;
          let currentItems: EmojiItem[] = [];
          let currentCommand: ((props: { id: string; label: string }) => void) | null = null;

          return {
            onStart(props: SuggestionProps<EmojiItem>) {
              selectedIndex = 0;
              currentItems = props.items;
              currentCommand = props.command;

              // Create popup
              popup = document.createElement('div');
              popup.className = 'emoji-suggestion-popup';

              // Position fixed at bottom (above keyboard area)
              popup.style.cssText = `
                position: fixed;
                bottom: 0;
                left: 0;
                right: 0;
                background: var(--bg-color, #fff);
                border-top: 1px solid var(--border-color, #e0e0e0);
                max-height: 200px;
                overflow-y: auto;
                z-index: 10000;
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                padding: 12px;
                box-shadow: 0 -2px 8px rgba(0, 0, 0, 0.1);
              `;

              renderItems();
              document.body.appendChild(popup);
            },

            onUpdate(props: SuggestionProps<EmojiItem>) {
              if (!popup) return;
              currentItems = props.items;
              currentCommand = props.command;
              renderItems();
            },

            onKeyDown(props: SuggestionKeyDownProps) {
              if (!popup) return false;

              if (props.event.key === 'ArrowUp') {
                selectedIndex = (selectedIndex - 1 + currentItems.length) % currentItems.length;
                renderItems();
                return true;
              }

              if (props.event.key === 'ArrowDown') {
                selectedIndex = (selectedIndex + 1) % currentItems.length;
                renderItems();
                return true;
              }

              if (props.event.key === 'Enter') {
                const item = currentItems[selectedIndex];
                if (item && currentCommand) {
                  currentCommand({ id: item.shortcode, label: item.shortcode });
                }
                return true;
              }

              return false;
            },

            onExit() {
              if (popup) {
                popup.remove();
                popup = null;
              }
            },
          };

          function renderItems() {
            if (!popup) return;

            popup.innerHTML = '';

            if (currentItems.length === 0) {
              const emptyDiv = document.createElement('div');
              emptyDiv.textContent = 'No emojis found';
              emptyDiv.style.cssText = `
                color: var(--placeholder-color, #999);
                padding: 8px;
                width: 100%;
                text-align: center;
              `;
              popup.appendChild(emptyDiv);
              return;
            }

            currentItems.forEach((item, index) => {
              const button = document.createElement('button');
              button.type = 'button';
              button.className = 'emoji-suggestion-item';

              // Display emoji (unicode) or shortcode for custom emojis
              if (item.unicode) {
                button.textContent = item.unicode;
              } else if (item.imageUrl) {
                const img = document.createElement('img');
                img.src = item.imageUrl;
                img.alt = `:${item.shortcode}:`;
                img.style.cssText = 'width: 32px; height: 32px;';
                button.appendChild(img);
              } else {
                button.textContent = `:${item.shortcode}:`;
              }

              button.style.cssText = `
                width: 48px;
                height: 48px;
                border: 2px solid ${index === selectedIndex ? 'var(--link-color, #007aff)' : 'transparent'};
                border-radius: 8px;
                background: ${index === selectedIndex ? 'rgba(0, 122, 255, 0.1)' : 'transparent'};
                cursor: pointer;
                font-size: 32px;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 0;
                transition: background-color 0.15s ease, border-color 0.15s ease;
              `;

              button.addEventListener('click', () => {
                if (currentCommand) {
                  currentCommand({ id: item.shortcode, label: item.shortcode });
                }
              });

              popup!.appendChild(button);
            });
          }
        },
        command: ({ editor, range, props }: { editor: any; range: any; props: { id: string } }) => {
          // Insert :shortcode: at the trigger position
          editor.chain().focus().deleteRange(range).insertContent(`:${props.id}: `).run();
        },
      } as Omit<SuggestionOptions<EmojiItem>, 'editor'>,
    };
  },

  addKeyboardShortcuts() {
    return {
      ArrowLeft: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const range = findEmojiRangeAt(state, selection.from, 'left');
        if (range) {
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, range.from)));
          return true;
        }
        return false;
      },

      ArrowRight: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const range = findEmojiRangeAt(state, selection.from, 'right');
        if (range) {
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, range.to)));
          return true;
        }
        return false;
      },

      Backspace: () => {
        const { state, dispatch } = this.editor.view;
        const { selection } = state;
        const { $from } = selection;

        // Check if we're at a text position
        if (selection.empty && $from.parent.isTextblock) {
          const textBefore = $from.parent.textContent.slice(0, $from.parentOffset);

          // Case 1: Cursor is right after an emoji shortcode (e.g., ":emoji:|")
          const emojiMatch = textBefore.match(/:([^\s:]+):$/);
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
          // This handles the common case of selecting emoji from picker (which adds trailing space)
          const emojiWithSpaceMatch = textBefore.match(/:([^\s:]+): $/);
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

        // Default backspace behavior
        return false;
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

            // For simplicity, always do a full re-scan on iOS
            // (incremental updates can be added later if needed for performance)
            return findEmojis(transaction.doc);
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
 * Find an emoji shortcode range at or containing the given document position.
 *
 * Walks the parent textblock's children by actual node size (not textContent)
 * to compute correct document positions even in paragraphs that contain
 * atomic inline nodes.
 *
 * direction='right': intercept if pos is at or inside the emoji (pos >= from && pos < to)
 * direction='left':  intercept if pos is at or inside the emoji (pos > from && pos <= to)
 */
function findEmojiRangeAt(
  state: EditorState,
  pos: number,
  direction: 'left' | 'right'
): { from: number; to: number } | null {
  const $pos = state.doc.resolve(pos);
  if (!$pos.parent.isTextblock) return null;

  const registry = getEmojiRegistry();
  const parentStart = $pos.start();
  let childOffset = 0;

  for (let i = 0; i < $pos.parent.childCount; i++) {
    const child = $pos.parent.child(i);
    if (child.isText && child.text) {
      const text = child.text;
      const regex = new RegExp(EMOJI_PATTERN.source, EMOJI_PATTERN.flags);
      let match: RegExpExecArray | null;
      while ((match = regex.exec(text)) !== null) {
        const shortcode = match[1];
        if (!shortcode || !registry.get(shortcode)) continue;
        const from = parentStart + childOffset + match.index;
        const to = from + match[0].length;
        if (direction === 'right' && pos >= from && pos < to) {
          return { from, to };
        }
        if (direction === 'left' && pos > from && pos <= to) {
          return { from, to };
        }
      }
    }
    childOffset += child.nodeSize;
  }
  return null;
}
