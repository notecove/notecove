/**
 * Folder Link TipTap Extension
 *
 * Parses and renders [[F:folderId|Path / Name]] syntax for folder links in the editor.
 * - User types [[F:query and sees autocomplete suggestions
 * - Chips display: full folder path (SD / Parent / Folder)
 * - Deleted/missing folders fall back to embedded path from the link
 * - Clicking navigates to the folder in the sidebar
 *
 * This uses a ProseMirror decoration plugin to identify and style folder links
 * without modifying the document structure itself.
 */

import { Extension } from '@tiptap/react';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { FOLDER_LINK_PATTERN, parseFolderLink } from '@notecove/shared';
import type { FolderAutocompleteResult } from '../../../types/electron';
import Suggestion from '@tiptap/suggestion';
import type { SuggestionOptions, SuggestionProps } from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import {
  FolderSuggestionList,
  type FolderSuggestionListRef,
  type FolderSuggestionItem,
} from './FolderSuggestionList';
import { syncChipTitleOnHover } from '../../../utils/clipped-title';
import { createFloatingPopup, type FloatingPopup } from './utils/floating-popup';

interface FolderLinkOptions {
  HTMLAttributes: Record<string, unknown>;
  suggestion: Omit<SuggestionOptions<FolderSuggestionItem>, 'editor'>;
}

// Cache for folder data keyed by folderId
const folderCache = new Map<string, FolderAutocompleteResult>();

// Cache for broken/deleted folders
const brokenFolderCache = new Set<string>();

// Track pending fetches to avoid duplicate requests
const pendingFetches = new Set<string>();

// Loading state cache
const loadingCache = new Set<string>();

/**
 * Clear the folder link cache.
 * Call this when switching notes or for testing.
 */
export function clearFolderLinkCache(): void {
  folderCache.clear();
  brokenFolderCache.clear();
  pendingFetches.clear();
  loadingCache.clear();
}

/**
 * Whether $position falls strictly inside an already-complete [[F:id|path]] link in its
 * text block (not merely at its start or end, where normal typing/trigger detection applies).
 */
export function isPositionInsideCompleteFolderLink($position: ResolvedPos): boolean {
  const textFrom = $position.start();
  const textTo = $position.end();
  const fullText = $position.doc.textBetween(textFrom, textTo, '\0', '\0');

  const regex = new RegExp(FOLDER_LINK_PATTERN.source, FOLDER_LINK_PATTERN.flags);
  let match;
  while ((match = regex.exec(fullText)) !== null) {
    const matchStart = textFrom + match.index;
    const matchEnd = matchStart + match[0].length;
    if ($position.pos > matchStart && $position.pos < matchEnd) {
      return true;
    }
  }
  return false;
}

/**
 * Custom find suggestion match function for [[F: trigger
 *
 * @param $position - The resolved position in the document where the cursor is
 * @returns A SuggestionMatch with the range to replace and query text, or null if no match
 */
export function findFolderLinkMatch(
  $position: ResolvedPos
): ReturnType<NonNullable<SuggestionOptions['findSuggestionMatch']>> {
  const textFrom = $position.start();
  const textTo = $position.pos;
  const text = $position.doc.textBetween(textFrom, textTo, '\0', '\0');

  // Don't reopen the suggestion popup when the cursor merely sits inside an
  // already-complete [[F:id|path]] link (e.g. the raw syntax can remain in the
  // document while visually hidden). Only an unclosed "[[F:" should trigger autocomplete.
  if (isPositionInsideCompleteFolderLink($position)) {
    return null;
  }

  // Look for [[F: or [[f: followed by any characters that aren't ] (the query)
  const regex = /\[\[[Ff]:([^\]]*?)$/;
  const match = regex.exec(text);

  if (!match) {
    return null;
  }

  const matchStart = textFrom + match.index;
  const matchEnd = $position.pos;

  return {
    range: {
      from: matchStart,
      to: matchEnd,
    },
    query: match[1] ?? '',
    text: match[0],
  };
}

/**
 * Find a complete [[F:folderId|path]] link ending exactly at the given position.
 */
export function findFolderLinkEndingAt(
  doc: PMNode,
  pos: number
): { from: number; to: number } | null {
  const $pos = doc.resolve(pos);
  const parentStart = $pos.start();
  const textBefore = doc.textBetween(parentStart, pos, '\0', '\0');

  const regex = new RegExp(FOLDER_LINK_PATTERN.source + '$', 'i');
  const match = regex.exec(textBefore);

  if (!match) {
    return null;
  }

  const from = parentStart + match.index;
  const to = pos;

  return { from, to };
}

/**
 * Find a complete [[F:folderId|path]] link starting exactly at the given position.
 */
export function findFolderLinkStartingAt(
  doc: PMNode,
  pos: number
): { from: number; to: number } | null {
  const $pos = doc.resolve(pos);
  const parentEnd = $pos.end();
  const textAfter = doc.textBetween(pos, parentEnd, '\0', '\0');

  const regex = new RegExp('^' + FOLDER_LINK_PATTERN.source, 'i');
  const match = regex.exec(textAfter);

  if (!match) {
    return null;
  }

  const from = pos;
  const to = pos + match[0].length;

  return { from, to };
}

/**
 * Find all folder links in the document and create decorations for them
 */
function findAndDecorateFolderLinks(doc: PMNode, getView: () => EditorView | null): DecorationSet {
  const decorations: Decoration[] = [];
  const regex = new RegExp(FOLDER_LINK_PATTERN.source, FOLDER_LINK_PATTERN.flags);

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) {
      return;
    }

    const text = node.text;
    let match;

    while ((match = regex.exec(text)) !== null) {
      const from = pos + match.index;
      const to = from + match[0].length;

      const parsed = parseFolderLink(match[0]);
      if (!parsed) {
        continue;
      }

      const { folderId, path: embeddedPath } = parsed;

      if (
        !folderCache.has(folderId) &&
        !brokenFolderCache.has(folderId) &&
        !pendingFetches.has(folderId)
      ) {
        loadingCache.add(folderId);
        void fetchFolderData(folderId, getView);
      }

      const capturedFolderId = folderId;
      const capturedEmbeddedPath = embeddedPath;

      const widget = Decoration.widget(
        to,
        () => {
          const folder = folderCache.get(capturedFolderId);
          const isBroken = brokenFolderCache.has(capturedFolderId);
          const isLoading = loadingCache.has(capturedFolderId);

          const span = document.createElement('span');

          if (isBroken) {
            span.className = 'folder-link folder-link--broken';
            span.setAttribute('data-broken', 'true');
          } else if (isLoading) {
            span.className = 'folder-link folder-link--loading';
          } else {
            span.className = 'folder-link';
          }

          span.setAttribute('data-folder-id', capturedFolderId);
          span.setAttribute('role', 'link');
          span.setAttribute('tabindex', '0');

          let displayText: string;
          if (isBroken) {
            displayText = `${capturedEmbeddedPath} (deleted)`;
          } else if (isLoading || !folder) {
            displayText = `${capturedEmbeddedPath}...`;
          } else {
            displayText = folder.path;
          }

          span.textContent = displayText;

          span.addEventListener('keydown', (event: KeyboardEvent) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              void window.electronAPI.folder.emitSelected(capturedFolderId);
            }
          });

          return span;
        },
        { side: -1 }
      );

      const hideDecoration = Decoration.inline(from, to, {
        class: 'folder-link-hidden',
      });

      decorations.push(hideDecoration, widget);
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Fetch folder data from the API and cache it
 */
async function fetchFolderData(folderId: string, getView: () => EditorView | null): Promise<void> {
  if (pendingFetches.has(folderId)) {
    return;
  }

  pendingFetches.add(folderId);

  try {
    const folder = await window.electronAPI.link.getFolderById(folderId);

    if (folder) {
      folderCache.set(folderId, folder);
    } else {
      brokenFolderCache.add(folderId);
    }

    loadingCache.delete(folderId);

    const view = getView();
    if (view && !view.isDestroyed) {
      const tr = view.state.tr;
      tr.setMeta('forceFolderLinkDecoration', true);
      view.dispatch(tr);
    }
  } catch (error) {
    console.error('[FolderLink] Failed to fetch folder data:', error);
    brokenFolderCache.add(folderId);
    loadingCache.delete(folderId);

    const view = getView();
    if (view && !view.isDestroyed) {
      const tr = view.state.tr;
      tr.setMeta('forceFolderLinkDecoration', true);
      view.dispatch(tr);
    }
  } finally {
    pendingFetches.delete(folderId);
  }
}

/**
 * FolderLink TipTap Extension
 */
export const FolderLinkExtension = Extension.create<FolderLinkOptions>({
  name: 'folderLink',

  addOptions() {
    return {
      HTMLAttributes: {},
      suggestion: {
        findSuggestionMatch: ({ $position }: { $position: ResolvedPos }) => {
          return findFolderLinkMatch($position);
        },
        pluginKey: new PluginKey('folderLinkSuggestion'),

        command: ({ editor, range, props }) => {
          const item = props as FolderSuggestionItem;

          editor
            .chain()
            .focus()
            .deleteRange({ from: range.from, to: range.to })
            .insertContent(`[[F:${item.id}|${item.path}]]`)
            .run();
        },

        items: async ({ query }) => {
          try {
            const folders = await window.electronAPI.link.searchFoldersForAutocomplete(
              query.trim()
            );

            return folders.slice(0, 50).map((folder): FolderSuggestionItem => ({
              id: folder.id,
              name: folder.name,
              path: folder.path,
              sdId: folder.sdId,
              sdName: folder.sdName,
            }));
          } catch (error) {
            console.error('[FolderLink] Failed to fetch folders for autocomplete:', error);
            return [];
          }
        },

        render: () => {
          let component: ReactRenderer | undefined;
          let popup: FloatingPopup | undefined;

          return {
            onStart: (props: SuggestionProps<FolderSuggestionItem>) => {
              component = new ReactRenderer(FolderSuggestionList, {
                props,
                editor: props.editor,
              });

              if (!props.clientRect) {
                return;
              }

              popup = createFloatingPopup({
                getReferenceClientRect: props.clientRect,
                content: component.element,
              });
            },

            onUpdate(props: SuggestionProps<FolderSuggestionItem>) {
              component?.updateProps(props);

              if (!props.clientRect) {
                return;
              }

              popup?.setReferenceClientRect(props.clientRect);
            },

            onKeyDown(props: { event: KeyboardEvent }) {
              if (props.event.key === 'Escape') {
                popup?.hide();
                return true;
              }

              return (
                (component?.ref as FolderSuggestionListRef | undefined)?.onKeyDown(props) ?? false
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

  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { state, view } = this.editor;
        const { selection } = state;

        if (!selection.empty) {
          return false;
        }

        const linkRange = findFolderLinkEndingAt(state.doc, selection.from);
        if (!linkRange) {
          return false;
        }

        if (selection.from === linkRange.from && selection.to === linkRange.to) {
          return false;
        }

        const tr = state.tr.setSelection(
          TextSelection.create(state.doc, linkRange.from, linkRange.to)
        );
        view.dispatch(tr);
        return true;
      },

      Delete: () => {
        const { state, view } = this.editor;
        const { selection } = state;

        if (!selection.empty) {
          return false;
        }

        const linkRange = findFolderLinkStartingAt(state.doc, selection.from);
        if (!linkRange) {
          return false;
        }

        if (selection.from === linkRange.from && selection.to === linkRange.to) {
          return false;
        }

        const tr = state.tr.setSelection(
          TextSelection.create(state.doc, linkRange.from, linkRange.to)
        );
        view.dispatch(tr);
        return true;
      },

      ArrowLeft: () => {
        const { state, view } = this.editor;
        const { selection } = state;

        if (!selection.empty) {
          return false;
        }

        const linkRange = findFolderLinkEndingAt(state.doc, selection.from);
        if (linkRange) {
          const tr = state.tr.setSelection(TextSelection.create(state.doc, linkRange.from));
          view.dispatch(tr);
          return true;
        }

        return false;
      },

      ArrowRight: () => {
        const { state, view } = this.editor;
        const { selection } = state;

        if (!selection.empty) {
          return false;
        }

        const linkRange = findFolderLinkStartingAt(state.doc, selection.from);
        if (linkRange) {
          const tr = state.tr.setSelection(TextSelection.create(state.doc, linkRange.to));
          view.dispatch(tr);
          return true;
        }

        return false;
      },
    };
  },

  addProseMirrorPlugins() {
    let editorView: EditorView | null = null;

    return [
      new Plugin({
        key: new PluginKey('folderLink'),
        state: {
          init(_, { doc }) {
            return findAndDecorateFolderLinks(doc, () => editorView);
          },
          apply(transaction, oldState) {
            if (transaction.getMeta('forceFolderLinkDecoration')) {
              return findAndDecorateFolderLinks(transaction.doc, () => editorView);
            }

            if (!transaction.docChanged) {
              return oldState;
            }

            return findAndDecorateFolderLinks(transaction.doc, () => editorView);
          },
        },
        view(view) {
          editorView = view;

          // Subscribe to folder updates so chips reflect renames/moves immediately
          let cleanupFolderUpdated: (() => void) | undefined;
          if (typeof window !== 'undefined' && window.electronAPI?.folder) {
            cleanupFolderUpdated = window.electronAPI.folder.onUpdated((data) => {
              const { folderId } = data;
              if (!folderCache.has(folderId)) {
                return;
              }
              // Invalidate the cached entry so it gets re-fetched on next decoration pass
              folderCache.delete(folderId);
              brokenFolderCache.delete(folderId);
              pendingFetches.delete(folderId);

              if (editorView && !editorView.isDestroyed) {
                const tr = editorView.state.tr;
                tr.setMeta('forceFolderLinkDecoration', true);
                editorView.dispatch(tr);
              }
            });
          }

          return {
            destroy() {
              cleanupFolderUpdated?.();
              editorView = null;
            },
          };
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
          handleDOMEvents: {
            mouseover: (_view, event) => {
              syncChipTitleOnHover(event, '.folder-link');
              return false;
            },
          },
          handleClick(_view, _pos, event) {
            const target = event.target as HTMLElement;

            if (!target.classList.contains('folder-link')) {
              return false;
            }

            const folderId = target.getAttribute('data-folder-id');
            if (!folderId) {
              return false;
            }

            void window.electronAPI.folder.emitSelected(folderId);
            return true;
          },
        },
      }),
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion,
      }),
    ];
  },
});
