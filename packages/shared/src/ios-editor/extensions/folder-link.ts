/**
 * iOS Folder Link Extension
 *
 * Parses [[F:folderId|path]] syntax and renders folder link chips in the iOS editor.
 * On click, sends a "folderLink" message to Swift for navigation.
 * Folder path data is fetched from Swift via swiftRequest('getFolderLinkData', { folderId }).
 *
 * Follows the same pattern as task-link.ts for iOS editor integration.
 */

import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { FOLDER_LINK_PATTERN, parseFolderLink } from '../../utils/folder-link-patterns.js';
import { postToSwift, swiftRequest } from '../swift-bridge.js';

/**
 * Inject folder link CSS into the document head at runtime.
 */
let cssInjected = false;
function injectFolderLinkCSS(): void {
  if (cssInjected || typeof document === 'undefined') return;
  cssInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .ProseMirror .folder-link {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid var(--border-color, #e0e0e0);
      background-color: rgba(88, 86, 214, 0.08);
      color: #5856d6;
      font-size: 13px;
      line-height: 1.4;
      cursor: pointer;
      white-space: nowrap;
      vertical-align: baseline;
      margin: 0 1px;
    }
    @media (prefers-color-scheme: dark) {
      .ProseMirror .folder-link {
        background-color: rgba(88, 86, 214, 0.15);
        color: #af52de;
      }
    }
    .ProseMirror .folder-link:active {
      background-color: rgba(88, 86, 214, 0.2);
    }
    .ProseMirror .folder-link-icon {
      margin-right: 4px;
      font-size: 12px;
      opacity: 0.8;
    }
    .ProseMirror .folder-link-loading {
      opacity: 0.7;
      font-style: italic;
    }
    .ProseMirror .folder-link--broken {
      border-color: #ff3b30;
      color: #ff3b30;
      background-color: rgba(255, 59, 48, 0.05);
      cursor: not-allowed;
    }
    .ProseMirror .folder-link-hidden {
      font-size: 0;
      opacity: 0;
      position: absolute;
      pointer-events: none;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Folder data returned from Swift for rendering chips.
 */
export interface FolderLinkData {
  id: string;
  name: string;
  path: string; // Full path: "SD / Parent / Folder"
  sdId: string;
  sdName: string;
}

// Cache for folder data keyed by folderId
const folderDataCache = new Map<string, FolderLinkData>();

// Cache for broken/deleted folders
const brokenFolderCache = new Set<string>();

// Track pending fetches to avoid duplicate requests
const pendingFetches = new Set<string>();

// Loading state cache
const loadingCache = new Set<string>();

/**
 * Clear the folder link cache (called when switching notes or on demand).
 */
export function clearFolderLinkCache(): void {
  folderDataCache.clear();
  brokenFolderCache.clear();
  pendingFetches.clear();
  loadingCache.clear();
}

/**
 * Find a complete [[F:folderId|path]] link ending exactly at the given position.
 */
export function findFolderLinkEndingAt(
  doc: ProseMirrorNode,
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

  return { from: parentStart + match.index, to: pos };
}

/**
 * Find a complete [[F:folderId|path]] link starting exactly at the given position.
 */
export function findFolderLinkStartingAt(
  doc: ProseMirrorNode,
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

  return { from: pos, to: pos + match[0].length };
}

/**
 * Fetch folder data from Swift and cache it.
 * After the fetch resolves, posts 'refreshFolderLinkDecorations' to Swift,
 * which calls NoteCoveEditor.refreshFolderLinkDecorations() in response.
 */
async function fetchFolderData(folderId: string): Promise<void> {
  if (pendingFetches.has(folderId)) {
    return;
  }

  pendingFetches.add(folderId);

  try {
    const result = await swiftRequest<FolderLinkData | null>('getFolderLinkData', { folderId });

    if (result) {
      folderDataCache.set(folderId, result);
      loadingCache.delete(folderId);
    } else {
      brokenFolderCache.add(folderId);
      loadingCache.delete(folderId);
    }
  } catch (error) {
    console.error('[iOSFolderLink] Failed to fetch folder data:', error);
    brokenFolderCache.add(folderId);
    loadingCache.delete(folderId);
  } finally {
    pendingFetches.delete(folderId);
  }

  postToSwift('refreshFolderLinkDecorations');
}

/**
 * Find all folder links in the document and create decorations.
 */
export function findAndDecorateFolderLinks(doc: ProseMirrorNode): DecorationSet {
  injectFolderLinkCSS();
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

      // Request folder data from Swift if not cached
      if (
        !folderDataCache.has(folderId) &&
        !brokenFolderCache.has(folderId) &&
        !pendingFetches.has(folderId)
      ) {
        loadingCache.add(folderId);
        void fetchFolderData(folderId);
      }

      // Capture for widget closure
      const capturedFolderId = folderId;
      const capturedEmbeddedPath = embeddedPath;

      // Create a widget that renders the folder chip
      const widget = Decoration.widget(
        to,
        () => {
          const folderData = folderDataCache.get(capturedFolderId);
          const isBroken = brokenFolderCache.has(capturedFolderId);
          const isLoading = loadingCache.has(capturedFolderId);

          const span = document.createElement('span');

          if (isBroken) {
            span.className = 'folder-link folder-link--broken';
            span.setAttribute('data-broken', 'true');
          } else if (isLoading) {
            span.className = 'folder-link folder-link-loading';
          } else {
            span.className = 'folder-link';
          }

          span.setAttribute('data-folder-id', capturedFolderId);
          span.setAttribute('role', isBroken ? 'text' : 'link');

          // Folder icon
          const icon = document.createElement('span');
          icon.className = 'folder-link-icon';
          icon.textContent = '📁';
          span.appendChild(icon);

          // Path label
          const label = document.createElement('span');
          if (isBroken) {
            label.textContent = `${capturedEmbeddedPath} (deleted)`;
          } else if (isLoading || !folderData) {
            label.textContent = `${capturedEmbeddedPath}...`;
          } else {
            label.textContent = folderData.path;
          }
          span.appendChild(label);

          // Direct click handler for iOS
          if (!isBroken) {
            span.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              postToSwift('folderLink', { folderId: capturedFolderId });
            });
          }

          return span;
        },
        { side: -1 }
      );

      // Hide the original [[F:folderId|path]] text
      const hideDecoration = Decoration.inline(from, to, {
        class: 'folder-link-hidden',
      });

      decorations.push(hideDecoration, widget);
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * iOS Folder Link Extension
 */
export const iOSFolderLink = Extension.create({
  name: 'iOSFolderLink',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('iOSFolderLink'),
        state: {
          init(_, { doc }) {
            return findAndDecorateFolderLinks(doc);
          },
          apply(transaction, oldState) {
            if (transaction.docChanged || transaction.getMeta('forceFolderLinkDecoration')) {
              return findAndDecorateFolderLinks(transaction.doc);
            }
            return oldState;
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
          handleClick(_view, _pos, event) {
            let target = event.target as HTMLElement;

            // Walk up DOM to find folder-link element
            let linkElement: HTMLElement | null = null;
            let currentElement: HTMLElement | null = target;
            let depth = 0;
            while (currentElement && depth < 5) {
              if (currentElement.classList.contains('folder-link')) {
                linkElement = currentElement;
                break;
              }
              currentElement = currentElement.parentElement;
              depth++;
            }

            if (!linkElement) {
              return false;
            }

            const folderId = linkElement.getAttribute('data-folder-id');
            if (!folderId) {
              return false;
            }

            // Don't navigate to broken folders
            if (brokenFolderCache.has(folderId)) {
              return true;
            }

            postToSwift('folderLink', { folderId });
            return true;
          },
        },
      }),
    ];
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
});
