/**
 * iOS Task Link Extension
 *
 * Parses [[T:taskId|Title Text]] syntax and renders task link chips in the iOS editor.
 * On click, sends a message to Swift for navigation.
 * Task data (slug, state, title) is fetched from Swift via swiftRequest().
 * Live updates are pushed from Swift via NoteCoveEditor.updateTaskLinkState().
 *
 * Follows the same pattern as inter-note-link.ts for iOS editor integration.
 */

import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { TASK_LINK_PATTERN, parseTaskLink } from '../../utils/task-link-patterns.js';
import { postToSwift, swiftRequest } from '../swift-bridge.js';

/**
 * Inject task link CSS into the document head at runtime.
 * We do this from JS because the ios-editor.html file is reformatted by Prettier
 * which strips CSS it can't parse (e.g. color-mix()).
 */
let cssInjected = false;
function injectTaskLinkCSS(): void {
  if (cssInjected || typeof document === 'undefined') return;
  cssInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .ProseMirror .task-link {
      display: inline-flex;
      align-items: center;
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid;
      border-color: var(--task-state-color, var(--border-color, #e0e0e0));
      background-color: rgba(0, 122, 255, 0.08);
      font-size: 13px;
      line-height: 1.4;
      cursor: pointer;
      white-space: nowrap;
      vertical-align: baseline;
      margin: 0 1px;
    }
    .ProseMirror .task-link-slug {
      font-family: 'SF Mono', Menlo, Monaco, monospace;
      font-size: 11px;
      opacity: 0.7;
      margin-right: 4px;
    }
    .ProseMirror .task-link-state {
      font-size: 11px;
      opacity: 0.8;
      margin-right: 4px;
    }
    .ProseMirror .task-link-state-terminal {
      text-decoration: line-through;
      opacity: 0.6;
    }
    .ProseMirror .task-link-loading {
      opacity: 0.7;
      font-style: italic;
    }
    .ProseMirror .task-link-broken {
      border-color: #ff3b30;
      color: #ff3b30;
      background-color: rgba(255, 59, 48, 0.05);
      cursor: not-allowed;
    }
    .ProseMirror .task-link-hidden {
      font-size: 0;
      opacity: 0;
      position: absolute;
      pointer-events: none;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Task data returned from Swift for rendering chips
 */
export interface TaskLinkData {
  id: string;
  title: string;
  slug: string;
  stateColor: string;
  stateName: string;
  isTerminal: boolean;
}

// Cache for task data keyed by full taskId
const taskDataCache = new Map<string, TaskLinkData>();

// Cache for broken/deleted tasks
const brokenTaskCache = new Set<string>();

// Track pending fetches to avoid duplicate requests
const pendingFetches = new Set<string>();

// Loading state cache
const loadingCache = new Set<string>();

/**
 * Update task link data in the cache (called from Swift via NoteCoveEditor)
 */
export function updateTaskLinkState(
  taskId: string,
  data: Partial<TaskLinkData> & { id: string }
): void {
  const existing = taskDataCache.get(taskId);
  if (existing) {
    taskDataCache.set(taskId, { ...existing, ...data });
  } else {
    // If we get a push update for a task we haven't fetched yet, store it
    taskDataCache.set(taskId, {
      id: data.id,
      title: data.title ?? '',
      slug: data.slug ?? '',
      stateColor: data.stateColor ?? '',
      stateName: data.stateName ?? '',
      isTerminal: data.isTerminal ?? false,
    });
  }
}

/**
 * Mark a task as broken/deleted in the cache
 */
export function markTaskLinkBroken(taskId: string): void {
  taskDataCache.delete(taskId);
  brokenTaskCache.add(taskId);
  loadingCache.delete(taskId);
  pendingFetches.delete(taskId);
}

/**
 * Get display text for a task link for use in search.
 * Returns "slug title" if the task is cached, otherwise falls back to the embedded title.
 */
export function getTaskDisplayTextForSearch(taskId: string, embeddedTitle: string): string {
  const task = taskDataCache.get(taskId);
  if (task) {
    return `${task.slug} ${task.title}`;
  }
  return embeddedTitle;
}

/**
 * Clear the task link cache (called when switching notes or on demand)
 */
export function clearTaskLinkCache(): void {
  taskDataCache.clear();
  brokenTaskCache.clear();
  pendingFetches.clear();
  loadingCache.clear();
}

/**
 * Find a complete [[T:taskId|title]] link ending exactly at the given position.
 */
export function findTaskLinkEndingAt(
  doc: ProseMirrorNode,
  pos: number
): { from: number; to: number } | null {
  const $pos = doc.resolve(pos);
  const parentStart = $pos.start();
  const textBefore = doc.textBetween(parentStart, pos, '\0', '\0');

  const regex = new RegExp(TASK_LINK_PATTERN.source + '$', 'i');
  const match = regex.exec(textBefore);

  if (!match) {
    return null;
  }

  return { from: parentStart + match.index, to: pos };
}

/**
 * Find a complete [[T:taskId|title]] link starting exactly at the given position.
 */
export function findTaskLinkStartingAt(
  doc: ProseMirrorNode,
  pos: number
): { from: number; to: number } | null {
  const $pos = doc.resolve(pos);
  const parentEnd = $pos.end();
  const textAfter = doc.textBetween(pos, parentEnd, '\0', '\0');

  const regex = new RegExp('^' + TASK_LINK_PATTERN.source, 'i');
  const match = regex.exec(textAfter);

  if (!match) {
    return null;
  }

  return { from: pos, to: pos + match[0].length };
}

/**
 * Fetch task data from Swift and cache it.
 * After the fetch resolves, requests Swift to trigger a decoration refresh
 * via NoteCoveEditor.refreshTaskLinkDecorations().
 */
async function fetchTaskData(taskId: string): Promise<void> {
  if (pendingFetches.has(taskId)) {
    return;
  }

  pendingFetches.add(taskId);

  try {
    const result = await swiftRequest<TaskLinkData | null>('getTaskLinkData', { taskId });

    if (result) {
      taskDataCache.set(taskId, result);
      loadingCache.delete(taskId);
    } else {
      brokenTaskCache.add(taskId);
      loadingCache.delete(taskId);
    }
  } catch (error) {
    console.error('[iOSTaskLink] Failed to fetch task data:', error);
    brokenTaskCache.add(taskId);
    loadingCache.delete(taskId);
  } finally {
    pendingFetches.delete(taskId);
  }

  // Ask Swift to trigger a decoration refresh (Swift will call
  // NoteCoveEditor.refreshTaskLinkDecorations() in response)
  postToSwift('refreshTaskLinkDecorations');
}

/**
 * Find all task links in the document and create decorations
 */
export function findAndDecorateTaskLinks(doc: ProseMirrorNode): DecorationSet {
  injectTaskLinkCSS();
  const decorations: Decoration[] = [];
  const regex = new RegExp(TASK_LINK_PATTERN.source, TASK_LINK_PATTERN.flags);

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) {
      return;
    }

    const text = node.text;
    let match;

    while ((match = regex.exec(text)) !== null) {
      const from = pos + match.index;
      const to = from + match[0].length;

      const parsed = parseTaskLink(match[0]);
      if (!parsed) {
        continue;
      }

      const { taskId, title: embeddedTitle } = parsed;

      // Request task data from Swift if not cached
      if (
        !taskDataCache.has(taskId) &&
        !brokenTaskCache.has(taskId) &&
        !pendingFetches.has(taskId)
      ) {
        loadingCache.add(taskId);
        // Fire and forget — decoration will refresh when data arrives
        void fetchTaskData(taskId);
      }

      // Capture for widget closure
      const capturedTaskId = taskId;
      const capturedEmbeddedTitle = embeddedTitle;

      // Create a widget that renders the task chip
      const widget = Decoration.widget(
        to,
        () => {
          const taskData = taskDataCache.get(capturedTaskId);
          const isBroken = brokenTaskCache.has(capturedTaskId);
          const isLoading = loadingCache.has(capturedTaskId);

          const span = document.createElement('span');

          if (isBroken) {
            span.className = 'task-link task-link-broken';
          } else if (isLoading) {
            span.className = 'task-link task-link-loading';
          } else {
            span.className = 'task-link';
          }

          span.setAttribute('data-task-id', capturedTaskId);
          span.setAttribute('role', isBroken ? 'text' : 'link');

          // Build display text
          let displayText: string;
          if (isBroken) {
            displayText = `${capturedEmbeddedTitle} (deleted)`;
          } else if (isLoading || !taskData) {
            displayText = `${capturedEmbeddedTitle}...`;
          } else {
            displayText = `${taskData.slug} | ${taskData.stateName} | ${taskData.title}`;
          }

          span.textContent = displayText;

          // Apply state color if available
          if (taskData?.stateColor && !isBroken) {
            span.style.borderColor = taskData.stateColor;
            span.style.setProperty('--task-state-color', taskData.stateColor);
          }

          // Direct click handler for iOS — ProseMirror's handleClick doesn't
          // reliably fire on widget decorations in WKWebView
          if (!isBroken) {
            span.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              postToSwift('taskLink', { taskId: capturedTaskId });
            });
          }

          return span;
        },
        { side: -1 }
      );

      // Hide the original [[T:taskId|title]] text
      const hideDecoration = Decoration.inline(from, to, {
        class: 'task-link-hidden',
      });

      decorations.push(hideDecoration, widget);
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * iOS Task Link Extension
 */
export const iOSTaskLink = Extension.create({
  name: 'iOSTaskLink',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('iOSTaskLink'),
        state: {
          init(_, { doc }) {
            return findAndDecorateTaskLinks(doc);
          },
          apply(transaction, oldState) {
            if (transaction.docChanged || transaction.getMeta('forceTaskLinkDecoration')) {
              return findAndDecorateTaskLinks(transaction.doc);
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

            // Walk up DOM to find task-link element
            let linkElement: HTMLElement | null = null;
            let currentElement: HTMLElement | null = target;
            let depth = 0;
            while (currentElement && depth < 5) {
              if (currentElement.classList.contains('task-link')) {
                linkElement = currentElement;
                break;
              }
              currentElement = currentElement.parentElement;
              depth++;
            }

            if (!linkElement) {
              return false;
            }

            const taskId = linkElement.getAttribute('data-task-id');
            if (!taskId) {
              return false;
            }

            // Don't navigate to broken tasks
            if (brokenTaskCache.has(taskId)) {
              return true;
            }

            // Send message to Swift for navigation
            postToSwift('taskLink', { taskId });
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

        const linkRange = findTaskLinkEndingAt(state.doc, selection.from);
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

        const linkRange = findTaskLinkStartingAt(state.doc, selection.from);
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

        const linkRange = findTaskLinkEndingAt(state.doc, selection.from);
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

        const linkRange = findTaskLinkStartingAt(state.doc, selection.from);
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
