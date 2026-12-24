/**
 * iOS @Mention Extension
 *
 * Provides @ mention autocomplete for date keywords and user mentions.
 * Includes MentionNode for rendering user mentions as chips.
 */

import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { ResolvedPos } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import Suggestion from '@tiptap/suggestion';
import type { SuggestionOptions, SuggestionProps } from '@tiptap/suggestion';
import { postToSwift } from '../swift-bridge.js';
import {
  getDateKeywords,
  resolveDateKeyword,
  findDateMatches,
  type DateKeywordItem,
} from '../../mention-utils.js';

/**
 * Mention user item for suggestions
 */
export interface MentionUserItem {
  type: 'user';
  profileId: string;
  handle: string;
  displayName: string;
  isSelf: boolean;
}

/**
 * Combined mention item type (date or user)
 */
export type MentionItem = DateKeywordItem | MentionUserItem;

// State for @mention suggestion popup
let atMentionPopup: HTMLElement | null = null;
let atMentionItems: MentionItem[] = [];
let atMentionSelectedIndex = 0;
let atMentionProps: SuggestionProps<MentionItem> | null = null;

// Date picker request tracking
let datePickerRequestCounter = 0;
const datePickerCallbacks = new Map<string, { editor: any; position: number }>();

// getMentionUsers request tracking
let mentionUsersRequestCounter = 0;
const mentionUsersCallbacks = new Map<string, (users: MentionUserItem[]) => void>();

/**
 * Hash a string to a consistent color
 */
export function hashStringToColor(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }

  // Generate a vibrant color
  const hue = Math.abs(hash % 360);
  return `hsl(${hue}, 70%, 50%)`;
}

/**
 * Find @ trigger for mentions
 */
function findAtMentionMatch(config: { $position: ResolvedPos }): {
  range: { from: number; to: number };
  query: string;
  text: string;
} | null {
  try {
    const { $position } = config;

    // Safety check for empty or invalid positions
    if (!$position || !$position.doc) {
      return null;
    }

    const textFrom = $position.start();
    const textTo = $position.pos;

    // Safety check for valid range
    if (textFrom < 0 || textTo < textFrom || textTo > $position.doc.content.size) {
      return null;
    }

    const text = $position.doc.textBetween(textFrom, textTo, '\0', '\0');

    // Match @ followed by optional word characters at the end
    // This will match: @, @tod, @today, etc.
    const match = text.match(/@(\w*)$/);
    if (!match) {
      return null;
    }

    // Calculate absolute positions
    const from = textFrom + (match.index ?? 0);
    const to = from + match[0].length;

    return {
      range: { from, to },
      query: match[1] ?? '',
      text: match[0],
    };
  } catch (error) {
    console.error('[iOSAtMention] Error in findAtMentionMatch:', error);
    return null;
  }
}

/**
 * Create and show the @mention popup
 */
function createAtMentionPopup(): HTMLElement {
  if (atMentionPopup) {
    return atMentionPopup;
  }

  const popup = document.createElement('div');
  popup.className = 'at-suggestion-popup';
  document.body.appendChild(popup);
  atMentionPopup = popup;
  return popup;
}

/**
 * Position @mention popup near the cursor
 */
function positionAtMentionPopup(clientRect: (() => DOMRect | null) | null | undefined) {
  if (!atMentionPopup || !clientRect) return;

  const rect = clientRect();
  if (!rect) return;

  // Position below the cursor
  atMentionPopup.style.left = `${rect.left}px`;
  atMentionPopup.style.top = `${rect.bottom + 4}px`;

  // Adjust if off-screen
  const popupRect = atMentionPopup.getBoundingClientRect();
  if (popupRect.right > window.innerWidth) {
    atMentionPopup.style.left = `${window.innerWidth - popupRect.width - 8}px`;
  }
  if (popupRect.bottom > window.innerHeight) {
    atMentionPopup.style.top = `${rect.top - popupRect.height - 4}px`;
  }
}

/**
 * Render @mention items in the popup
 */
function renderAtMentionItems() {
  if (!atMentionPopup) return;

  atMentionPopup.innerHTML = '';

  if (atMentionItems.length === 0) {
    atMentionPopup.innerHTML = '<div style="padding: 8px 12px; color: #666;">No matches</div>';
    return;
  }

  // Separate items by type
  const dateItems = atMentionItems.filter((item): item is DateKeywordItem => item.type === 'date');
  const userItems = atMentionItems.filter((item): item is MentionUserItem => item.type === 'user');

  let currentIndex = 0;

  // Render date items if any
  if (dateItems.length > 0) {
    const dateHeader = document.createElement('div');
    dateHeader.className = 'at-suggestion-section-header';
    dateHeader.textContent = 'Dates';
    atMentionPopup.appendChild(dateHeader);

    dateItems.forEach((item) => {
      const index = currentIndex++;
      const itemEl = document.createElement('div');
      itemEl.className = 'at-suggestion-item';
      if (index === atMentionSelectedIndex) {
        itemEl.classList.add('selected');
      }

      // Create content structure
      const content = document.createElement('div');
      content.style.cssText = 'flex: 1; display: flex; flex-direction: column;';

      const label = document.createElement('div');
      label.style.cssText = 'font-weight: 500;';
      label.textContent = item.label;

      const description = document.createElement('div');
      description.style.cssText = 'font-size: 12px; color: #666;';
      description.textContent = item.description;

      content.appendChild(label);
      content.appendChild(description);
      itemEl.appendChild(content);

      // Click handler
      itemEl.addEventListener('click', () => {
        selectAtMentionItem(index);
      });

      atMentionPopup!.appendChild(itemEl);
    });
  }

  // Render user items if any
  if (userItems.length > 0) {
    const userHeader = document.createElement('div');
    userHeader.className = 'at-suggestion-section-header';
    userHeader.textContent = 'People';
    atMentionPopup.appendChild(userHeader);

    userItems.forEach((item) => {
      const index = currentIndex++;
      const itemEl = document.createElement('div');
      itemEl.className = 'at-suggestion-item';
      if (index === atMentionSelectedIndex) {
        itemEl.classList.add('selected');
      }

      // Create avatar circle
      const avatar = document.createElement('div');
      avatar.style.cssText = `
        width: 32px;
        height: 32px;
        border-radius: 50%;
        background-color: ${hashStringToColor(item.profileId)};
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 600;
        font-size: 14px;
        flex-shrink: 0;
      `;
      avatar.textContent = item.displayName.charAt(0).toUpperCase();

      // Create content structure
      const content = document.createElement('div');
      content.style.cssText = 'flex: 1; display: flex; flex-direction: column; margin-left: 8px;';

      const displayName = document.createElement('div');
      displayName.style.cssText = 'font-weight: 500;';
      displayName.textContent = item.displayName + (item.isSelf ? ' (you)' : '');

      const handle = document.createElement('div');
      handle.style.cssText = 'font-size: 12px; color: #666;';
      handle.textContent = `@${item.handle}`;

      content.appendChild(displayName);
      content.appendChild(handle);

      itemEl.appendChild(avatar);
      itemEl.appendChild(content);

      // Click handler
      itemEl.addEventListener('click', () => {
        selectAtMentionItem(index);
      });

      atMentionPopup!.appendChild(itemEl);
    });
  } else if (dateItems.length > 0) {
    // Show hint if there are no users but there are dates
    const hint = document.createElement('div');
    hint.style.cssText =
      'padding: 12px; font-size: 12px; color: #666; font-style: italic; text-align: center;';
    hint.textContent = 'Set up your @handle in Settings to mention people';
    atMentionPopup.appendChild(hint);
  }
}

/**
 * Select an @mention item and insert it
 */
function selectAtMentionItem(index: number) {
  const item = atMentionItems[index];
  if (!item || !atMentionProps) return;

  const { editor, range } = atMentionProps;

  if (item.type === 'user') {
    // Handle user mention selection - insert MentionNode
    console.log(
      `[iOSAtMention] User selected: @${item.handle} (${item.displayName}, profileId=${item.profileId})`
    );

    // Delete the @query text
    editor.chain().focus().deleteRange({ from: range.from, to: range.to }).run();

    // Insert the MentionNode
    editor
      .chain()
      .focus()
      .insertMention({
        profileId: item.profileId,
        handle: item.handle,
        displayName: item.displayName,
      })
      .run();

    hideAtMentionPopup();
    return;
  }

  // Handle date keyword selection (item.type === 'date')
  const resolvedDate = resolveDateKeyword((item as DateKeywordItem).id);

  if (resolvedDate) {
    // For today/yesterday/tomorrow: insert the resolved date
    editor
      .chain()
      .focus()
      .deleteRange({ from: range.from, to: range.to })
      .insertContent(resolvedDate)
      .run();
    console.log(`[iOSAtMention] Inserted: ${(item as DateKeywordItem).id} -> ${resolvedDate}`);
  } else if ((item as DateKeywordItem).id === 'date') {
    // For @date: show native date picker
    // Delete the @date text first
    editor.chain().focus().deleteRange({ from: range.from, to: range.to }).run();

    // Get the cursor position after deletion
    const position = range.from;

    // Create a unique request ID
    const requestId = `datepicker_${++datePickerRequestCounter}`;

    // Store the callback
    datePickerCallbacks.set(requestId, { editor, position });

    // Call Swift bridge to show date picker
    postToSwift('showDatePicker', {
      date: null, // No initial date for new date selection
      requestId,
    });

    console.log(`[iOSAtMention] Showing date picker with requestId: ${requestId}`);
  }

  hideAtMentionPopup();
}

/**
 * Hide and cleanup the @mention popup
 */
function hideAtMentionPopup() {
  if (atMentionPopup) {
    atMentionPopup.remove();
    atMentionPopup = null;
  }
  atMentionItems = [];
  atMentionSelectedIndex = 0;
  atMentionProps = null;
}

/**
 * Handle date picker result from Swift
 */
export function handleDatePickerResult(requestId: string, selectedDate: string): void {
  console.log(
    `[iOSAtMention] handleDatePickerResult: requestId=${requestId}, date=${selectedDate}`
  );

  const callback = datePickerCallbacks.get(requestId);
  if (!callback) {
    console.warn(`[iOSAtMention] No callback found for requestId: ${requestId}`);
    return;
  }

  const { editor, position } = callback;

  // If this is from @date selection, just insert at the position
  if (typeof editor.chain === 'function') {
    // This is an editor instance (from @mention)
    editor.chain().focus().insertContentAt(position, selectedDate).run();
    console.log(`[iOSAtMention] Inserted date at position ${position}: ${selectedDate}`);
  } else {
    // This is a ProseMirror view (from date chip click)
    // Find and replace the existing date
    const { state, dispatch } = editor;
    const tr = state.tr;

    // Find the date chip at the stored position
    const $pos = state.doc.resolve(position);
    const textNode = $pos.parent.maybeChild($pos.index());

    if (textNode && textNode.isText) {
      const text = textNode.text || '';
      const nodeStart = position - $pos.parentOffset;
      const matches = findDateMatches(text);

      // Find the date at our position
      for (const match of matches) {
        const from = nodeStart + match.index;
        const to = from + match.date.length;

        if (position >= from && position <= to) {
          // Replace the old date with the new one
          tr.replaceWith(from, to, state.schema.text(selectedDate));
          dispatch(tr);
          console.log(
            `[iOSAtMention] Replaced date at ${from}-${to}: ${match.date} -> ${selectedDate}`
          );
          break;
        }
      }
    }
  }

  // Clean up
  datePickerCallbacks.delete(requestId);
}

/**
 * Handle mention users result from Swift
 */
export function handleMentionUsersResult(requestId: string, usersJson: string): void {
  console.log(`[iOSAtMention] handleMentionUsersResult: requestId=${requestId}`);

  const callback = mentionUsersCallbacks.get(requestId);
  if (!callback) {
    console.warn(`[iOSAtMention] No callback found for requestId: ${requestId}`);
    return;
  }

  try {
    // Parse the JSON array
    const usersData = JSON.parse(usersJson);
    console.log(`[iOSAtMention] Parsed ${usersData.length} users`);

    // Convert to MentionUserItem format
    const users: MentionUserItem[] = usersData.map((user: any) => ({
      type: 'user' as const,
      profileId: user.profileId,
      handle: user.handle,
      displayName: user.displayName,
      isSelf: user.isSelf ?? false,
    }));

    // Resolve the promise
    callback(users);
  } catch (error) {
    console.error(`[iOSAtMention] Failed to parse users JSON:`, error);
    callback([]);
  }

  // Clean up
  mentionUsersCallbacks.delete(requestId);
}

/**
 * Create the @mention suggestion configuration
 */
function createAtMentionSuggestion(): Partial<SuggestionOptions<MentionItem>> {
  return {
    char: '@',
    allowSpaces: false,
    pluginKey: new PluginKey('atMention'),

    // Custom match function
    findSuggestionMatch: findAtMentionMatch,

    // Items callback - returns date keywords and user mentions
    items: async ({ query }) => {
      console.log(`[iOSAtMention] Query: "${query}"`);

      // Get date keywords
      const dateKeywords = getDateKeywords(query);
      console.log(`[iOSAtMention] Found ${dateKeywords.length} date keywords`);

      // Get user mentions from Swift bridge (skip if not in native environment)
      let userMentions: MentionUserItem[] = [];
      if (window.webkit?.messageHandlers?.noteCove) {
        userMentions = await new Promise<MentionUserItem[]>((resolve) => {
          const requestId = `mentionusers_${++mentionUsersRequestCounter}`;

          // Store the callback
          mentionUsersCallbacks.set(requestId, resolve);

          // Call Swift bridge
          postToSwift('getMentionUsers', { query, requestId });

          // Timeout after 500ms (faster for better UX)
          setTimeout(() => {
            if (mentionUsersCallbacks.has(requestId)) {
              mentionUsersCallbacks.delete(requestId);
              resolve([]);
            }
          }, 500);
        });

        console.log(`[iOSAtMention] Found ${userMentions.length} user mentions`);
      } else {
        console.log(`[iOSAtMention] Skipping user mentions (not in native environment)`);
      }

      // Combine date keywords and user mentions
      const allItems: MentionItem[] = [...dateKeywords, ...userMentions];
      return allItems;
    },

    // Command callback - handles item selection
    command: ({ editor, range, props: item }) => {
      const resolvedDate = resolveDateKeyword(item.id);
      if (resolvedDate) {
        editor
          .chain()
          .focus()
          .deleteRange({ from: range.from, to: range.to })
          .insertContent(resolvedDate)
          .run();
      } else {
        // For @date: insert placeholder
        editor
          .chain()
          .focus()
          .deleteRange({ from: range.from, to: range.to })
          .insertContent('YYYY-MM-DD')
          .run();
      }
    },

    render: () => {
      return {
        onStart: (props) => {
          console.log('[iOSAtMention] onStart');
          atMentionProps = props;
          atMentionItems = props.items ?? [];
          atMentionSelectedIndex = 0;
          createAtMentionPopup();
          positionAtMentionPopup(props.clientRect);
          renderAtMentionItems();
        },

        onUpdate: (props) => {
          console.log('[iOSAtMention] onUpdate');
          atMentionProps = props;
          atMentionItems = props.items ?? [];
          atMentionSelectedIndex = 0;
          positionAtMentionPopup(props.clientRect);
          renderAtMentionItems();
        },

        onKeyDown: (props) => {
          if (props.event.key === 'Escape') {
            hideAtMentionPopup();
            return true;
          }

          if (props.event.key === 'ArrowDown') {
            atMentionSelectedIndex =
              (atMentionSelectedIndex + 1) % Math.max(1, atMentionItems.length);
            renderAtMentionItems();
            return true;
          }

          if (props.event.key === 'ArrowUp') {
            atMentionSelectedIndex =
              (atMentionSelectedIndex - 1 + atMentionItems.length) %
              Math.max(1, atMentionItems.length);
            renderAtMentionItems();
            return true;
          }

          if (props.event.key === 'Enter') {
            selectAtMentionItem(atMentionSelectedIndex);
            return true;
          }

          return false;
        },

        onExit: () => {
          console.log('[iOSAtMention] onExit');
          hideAtMentionPopup();
        },
      };
    },
  };
}

/**
 * iOS @Mention Extension using TipTap Suggestion
 */
export const iOSAtMention = Extension.create({
  name: 'iOSAtMention',

  addProseMirrorPlugins() {
    try {
      return [
        Suggestion({
          editor: this.editor,
          ...createAtMentionSuggestion(),
        }),
      ];
    } catch (error) {
      console.error('[iOSAtMention] Failed to create suggestion plugin:', error);
      return [];
    }
  },
});

/**
 * =============================================================================
 * iOS MentionNode Extension
 * =============================================================================
 * Atomic inline node for user mentions.
 * Stores profileId, handle, and displayName as attributes.
 * Renders as a chip showing display name, with hidden handle for searchability.
 */

interface MentionNodeAttributes {
  profileId: string;
  handle: string;
  displayName: string;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    iOSMentionNode: {
      /**
       * Insert a mention node
       */
      insertMention: (attrs: MentionNodeAttributes) => ReturnType;
    };
  }
}

export const iOSMentionNode = Node.create({
  name: 'mentionNode',

  // Inline node that sits within text
  group: 'inline',
  inline: true,

  // Atomic: treated as a single unit, can't place cursor inside
  atom: true,

  // Selectable and draggable
  selectable: true,
  draggable: true,

  addOptions() {
    return {
      HTMLAttributes: {
        class: 'mention-chip',
      },
    };
  },

  addAttributes() {
    return {
      profileId: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-profile-id'),
        renderHTML: (attributes) => ({
          'data-profile-id': attributes['profileId'] as string,
        }),
      },
      handle: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-handle'),
        renderHTML: (attributes) => ({
          'data-handle': attributes['handle'] as string,
        }),
      },
      displayName: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-display-name'),
        renderHTML: (attributes) => ({
          'data-display-name': attributes['displayName'] as string,
        }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-mention-node]',
      },
    ];
  },

  renderHTML({ HTMLAttributes, node }) {
    // The text content includes both handle and display name for searchability
    // But only the display name is visible (handle is hidden via CSS)
    const handle = node.attrs['handle'] as string;
    const displayName = node.attrs['displayName'] as string;

    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-mention-node': '',
      }),
      // Hidden handle for search
      ['span', { class: 'mention-handle-hidden' }, `@${handle} `],
      // Visible display name
      ['span', { class: 'mention-display-name' }, displayName],
    ];
  },

  renderText({ node }) {
    // For clipboard/plaintext: include both handle and name
    return `@${node.attrs['handle'] as string} ${node.attrs['displayName'] as string}`;
  },

  addCommands() {
    return {
      insertMention:
        (attrs) =>
        ({ chain }) => {
          return chain()
            .insertContent({
              type: this.name,
              attrs,
            })
            .insertContent(' ')
            .run();
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('iOSMentionNodeClick'),
        props: {
          handleClick(_view, _pos, event) {
            // Check if click is on a mention node
            const target = event.target as HTMLElement;
            const mentionEl = target.closest<HTMLElement>('[data-mention-node]');

            if (mentionEl) {
              const profileId = mentionEl.getAttribute('data-profile-id') ?? '';
              const handle = mentionEl.getAttribute('data-handle') ?? '';
              const displayName = mentionEl.getAttribute('data-display-name') ?? '';

              console.log(`[iOSMentionNode] Clicked mention: @${handle} (${displayName})`);

              // Phase 5.4 will implement the mention popover
              // For now, just log the click
              postToSwift('showMentionPopover', {
                profileId,
                handle,
                displayName,
              });

              return true;
            }
            return false;
          },
        },
      }),
    ];
  },
});
