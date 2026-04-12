/**
 * AtMention TipTap Extension
 *
 * Provides @-mention autocomplete for:
 * - Date keywords: @today, @yesterday, @tomorrow, @date
 * - User mentions: @username (from profile presence)
 * - Reference citations: @citekey (from reference library)
 *
 * Uses TipTap's suggestion API for autocomplete functionality.
 */

import { Extension } from '@tiptap/react';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import { AtSuggestionList, type AtSuggestionListRef } from '../AtSuggestionList';
import type { SuggestionOptions } from '@tiptap/suggestion';
import { createFloatingPopup, type FloatingPopup } from './utils/floating-popup';
import {
  getDateKeywords,
  resolveDateKeyword,
  type DateKeywordItem,
} from '@notecove/shared/mention-utils';

export interface UserItem {
  id: string;
  type: 'user';
  profileId: string;
  handle: string;
  displayName: string;
}

export interface HintItem {
  id: string;
  type: 'hint';
  message: string;
}

export interface ReferenceItem {
  id: string;
  type: 'reference';
  citekey: string;
  title: string;
  displayText: string; // e.g. "Smith (2024)"
}

export type AtSuggestionItem = DateKeywordItem | UserItem | HintItem | ReferenceItem;

interface AtMentionOptions {
  HTMLAttributes: Record<string, unknown>;
  suggestion: Omit<SuggestionOptions, 'editor'>;
}

export const AtMention = Extension.create<AtMentionOptions>({
  name: 'atMention',

  addOptions() {
    return {
      HTMLAttributes: {},
      suggestion: {
        char: '@',
        pluginKey: new PluginKey('atMentionSuggestion'),
        command: ({ editor, range, props }) => {
          const item = props as AtSuggestionItem;

          if (item.type === 'date') {
            const dateStr = resolveDateKeyword(item.id);

            if (dateStr) {
              // Insert the resolved date
              editor.chain().focus().deleteRange(range).insertContent(`${dateStr} `).run();
            } else if (item.id === 'date') {
              // Delete the @date text and dispatch event to show date picker
              // Store the range where the date will be inserted
              const insertFrom = range.from;
              const insertTo = range.from; // After deletion, we insert at the same position

              // Delete the @date text first
              editor.chain().focus().deleteRange(range).run();

              // Dispatch custom event to trigger the date picker in TipTapEditor
              // Pass the position where the date should be inserted
              const event = new CustomEvent('notecove:showDatePicker', {
                detail: { from: insertFrom, to: insertTo },
              });
              window.dispatchEvent(event);
              console.log('[AtMention] Dispatched date picker event at', insertFrom);
            }
          } else if (item.type === 'user') {
            // Insert mention node
            editor
              .chain()
              .focus()
              .deleteRange(range)
              .insertMention({
                profileId: item.profileId,
                handle: item.handle,
                displayName: item.displayName,
              })
              .run();
          } else if (item.type === 'reference') {
            // Insert @citekey as plain text (Pandoc-compatible citation syntax)
            editor.chain().focus().deleteRange(range).insertContent(`@${item.citekey} `).run();
          }
        },
        items: async ({ query }): Promise<AtSuggestionItem[]> => {
          const items: AtSuggestionItem[] = [];

          // Add filtered date keywords
          const dateKeywords = getDateKeywords(query);
          items.push(...dateKeywords);

          // Fetch users from profile presence
          try {
            const users = await window.electronAPI.mention.getUsers();
            const q = query.toLowerCase();

            // Filter users by query (handle or display name) and exclude those without handles
            const filteredUsers = users
              .filter((user) => {
                // Exclude users without handles
                if (!user.handle || user.handle.trim() === '') {
                  return false;
                }
                // If no query, include all users with handles
                if (!q) {
                  return true;
                }
                // Filter by handle (without @) or name
                const handleWithoutAt = user.handle.replace(/^@/, '').toLowerCase();
                const nameLower = user.name.toLowerCase();
                return handleWithoutAt.includes(q) || nameLower.includes(q);
              })
              .slice(0, 5); // Limit to 5 users

            // Convert to UserItem format
            for (const user of filteredUsers) {
              items.push({
                id: `user-${user.profileId}`,
                type: 'user',
                profileId: user.profileId,
                handle: user.handle,
                displayName: user.name,
              });
            }

            // Check if current user is missing from results (no handle set)
            // We need to check if any user in the original list has no handle
            // and add a hint for the current user
            const currentUserMissingHandle = users.some((u) => !u.handle || u.handle.trim() === '');
            if (currentUserMissingHandle && items.filter((i) => i.type === 'user').length === 0) {
              // Only show hint if no other users are shown
              items.push({
                id: 'hint-no-handle',
                type: 'hint',
                message: 'Set your @handle in Settings to be mentionable',
              });
            }
          } catch (error) {
            console.error('[AtMention] Failed to fetch users:', error);
          }

          // Fetch matching references from the active SD
          try {
            const sdId = await window.electronAPI.sd.getActive();
            if (sdId) {
              const refs = await window.electronAPI.reference.listBySD(sdId);
              const q = query.toLowerCase();
              const filtered = refs
                .filter((r) => !r.deleted && (!q || r.citekey.toLowerCase().includes(q)))
                .slice(0, 5);

              for (const ref of filtered) {
                const authors = JSON.parse(ref.authorsJson || '[]') as string[];
                const first = authors[0];
                let displayText = ref.title;
                if (first) {
                  const words = first.trim().split(/\s+/);
                  const family = words[words.length - 1] ?? first;
                  const suffix = authors.length > 1 ? ' et al.' : '';
                  displayText = `${family}${suffix}${ref.year != null ? ` (${ref.year})` : ''}`;
                }
                items.push({
                  id: `ref-${ref.id}`,
                  type: 'reference',
                  citekey: ref.citekey,
                  title: ref.title,
                  displayText,
                });
              }
            }
          } catch (error) {
            console.error('[AtMention] Failed to fetch references:', error);
          }

          return items;
        },
        render: () => {
          let component: ReactRenderer | undefined;
          let popup: FloatingPopup | undefined;

          return {
            onStart: (props) => {
              component = new ReactRenderer(AtSuggestionList, {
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
                popup?.hide();
                return true;
              }

              return (component?.ref as AtSuggestionListRef | undefined)?.onKeyDown(props) ?? false;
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
      // Suggestion plugin for autocomplete
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion,
      }),
    ];
  },
});
