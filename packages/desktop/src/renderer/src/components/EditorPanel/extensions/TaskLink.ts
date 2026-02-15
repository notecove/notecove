/**
 * Task Link TipTap Extension
 *
 * Parses and renders [[T:PROJECT-abc]] syntax for task links in the editor.
 * - User types [[T:project-slug]] and sees a styled chip with task info
 * - Chips display: slug | state (colored) | title
 * - Links update live when task state changes
 *
 * This uses a ProseMirror decoration plugin to identify and style task links
 * without modifying the document structure itself.
 */

import { Extension } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { TASK_LINK_PATTERN, parseTaskLink } from '@notecove/shared';
import type { TaskCache } from '../../../types/electron';
import { dispatchTaskLinkClick } from '../useTaskLinkPreview';

export interface TaskLinkOptions {
  HTMLAttributes: Record<string, unknown>;
}

// Cache for task data to avoid excessive IPC calls
const taskCache = new Map<string, TaskCache>();

// Cache for broken/deleted tasks
const brokenTaskCache = new Set<string>();

// Track pending fetches to avoid duplicate requests
const pendingFetches = new Set<string>();

// Loading state cache - tracks which slugs are currently loading
const loadingCache = new Set<string>();

/**
 * Clear the task link cache.
 * Call this when switching notes or for testing.
 */
export function clearTaskLinkCache(): void {
  taskCache.clear();
  brokenTaskCache.clear();
  pendingFetches.clear();
  loadingCache.clear();
}

/**
 * Get a cache key for a task link
 */
function getCacheKey(projectSlugPrefix: string, partialId: string): string {
  return `${projectSlugPrefix}-${partialId}`;
}

/**
 * Find all task links in the document and create decorations for them
 */
function findAndDecorateTaskLinks(doc: PMNode, editorView?: EditorView | null): DecorationSet {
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

      // Parse the link to extract components
      const parsed = parseTaskLink(match[0]);
      if (!parsed) {
        continue;
      }

      const { projectSlugPrefix, partialId } = parsed;
      const cacheKey = getCacheKey(projectSlugPrefix, partialId);

      // Check if we need to fetch task data
      if (
        !taskCache.has(cacheKey) &&
        !brokenTaskCache.has(cacheKey) &&
        !pendingFetches.has(cacheKey)
      ) {
        loadingCache.add(cacheKey);
        void fetchTaskData(projectSlugPrefix, partialId, editorView);
      }

      // Capture values for use in widget factory
      const capturedProjectSlug = projectSlugPrefix;
      const capturedPartialId = partialId;
      const capturedCacheKey = cacheKey;

      // Create a widget that renders the task chip
      const widget = Decoration.widget(
        to,
        () => {
          const task = taskCache.get(capturedCacheKey);
          const isBroken = brokenTaskCache.has(capturedCacheKey);
          const isLoading = loadingCache.has(capturedCacheKey);

          const span = document.createElement('span');

          if (isBroken) {
            span.className = 'task-link task-link-broken';
          } else if (isLoading) {
            span.className = 'task-link task-link-loading';
          } else {
            span.className = 'task-link';
          }

          span.setAttribute('data-project-slug', capturedProjectSlug);
          span.setAttribute('data-partial-id', capturedPartialId);
          span.setAttribute('role', 'link');
          span.setAttribute('tabindex', '0');

          // Build display text
          let displayText: string;
          if (isBroken) {
            displayText = `${capturedProjectSlug}-${capturedPartialId} (deleted)`;
          } else if (isLoading || !task) {
            displayText = `${capturedProjectSlug}-${capturedPartialId}...`;
          } else {
            // Format: SLUG | State | Title
            const shortSlug = `${task.projectSlugPrefix}-${capturedPartialId.substring(0, 3)}`;
            displayText = `${shortSlug} | ${task.stateName} | ${task.title}`;
          }

          span.textContent = displayText;

          // Apply state color if available
          if (task?.stateColor && !isBroken) {
            span.style.borderColor = task.stateColor;
            span.style.setProperty('--task-state-color', task.stateColor);
          }

          return span;
        },
        {
          side: -1,
        }
      );

      // Hide the original [[T:PROJECT-abc]] text
      const hideDecoration = Decoration.inline(from, to, {
        class: 'task-link-hidden',
      });

      decorations.push(hideDecoration, widget);
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Fetch task data from the API and cache it
 */
async function fetchTaskData(
  projectSlugPrefix: string,
  partialId: string,
  editorView?: EditorView | null
): Promise<void> {
  const cacheKey = getCacheKey(projectSlugPrefix, partialId);

  // Avoid duplicate fetches
  if (pendingFetches.has(cacheKey)) {
    return;
  }

  pendingFetches.add(cacheKey);

  try {
    const result = await window.electronAPI.task.getBySlug(projectSlugPrefix, partialId);

    if (result && result.task) {
      if (result.task.deleted) {
        brokenTaskCache.add(cacheKey);
      } else {
        taskCache.set(cacheKey, result.task);
      }
    } else {
      // Task not found
      brokenTaskCache.add(cacheKey);
    }

    loadingCache.delete(cacheKey);

    // Trigger editor update to re-render with task data
    if (editorView && !editorView.isDestroyed) {
      const tr = editorView.state.tr;
      tr.setMeta('forceTaskLinkDecoration', true);
      editorView.dispatch(tr);
    }
  } catch (error) {
    console.error('[TaskLink] Failed to fetch task data:', error);
    brokenTaskCache.add(cacheKey);
    loadingCache.delete(cacheKey);

    // Still trigger re-render to show error state
    if (editorView && !editorView.isDestroyed) {
      const tr = editorView.state.tr;
      tr.setMeta('forceTaskLinkDecoration', true);
      editorView.dispatch(tr);
    }
  } finally {
    pendingFetches.delete(cacheKey);
  }
}

/**
 * TaskLink TipTap Extension
 */
export const TaskLinkExtension = Extension.create<TaskLinkOptions>({
  name: 'taskLink',

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  addProseMirrorPlugins() {
    // Store a reference to the editor view for triggering re-renders
    let editorView: EditorView | null = null;

    // Cleanup functions for subscriptions
    let cleanupUpdated: (() => void) | null = null;
    let cleanupDeleted: (() => void) | null = null;

    return [
      new Plugin({
        key: new PluginKey('taskLink'),
        state: {
          init(_, { doc }) {
            return findAndDecorateTaskLinks(doc, editorView);
          },
          apply(transaction, oldState) {
            // forceTaskLinkDecoration is used when task cache updates
            if (transaction.getMeta('forceTaskLinkDecoration')) {
              return findAndDecorateTaskLinks(transaction.doc, editorView);
            }

            // No document change - just return old state
            if (!transaction.docChanged) {
              return oldState;
            }

            // Full recalculation on document changes
            return findAndDecorateTaskLinks(transaction.doc, editorView);
          },
        },
        view(view) {
          editorView = view;

          // Subscribe to task updates for live refresh
          if (typeof window !== 'undefined' && window.electronAPI?.task) {
            cleanupUpdated = window.electronAPI.task.onUpdated((data) => {
              // Check if any of our cached tasks match
              const taskId = data.task.id;
              for (const [key, cachedTask] of taskCache.entries()) {
                if (cachedTask.id === taskId) {
                  // Update the cache
                  taskCache.set(key, data.task);
                  // Trigger re-render
                  if (editorView && !editorView.isDestroyed) {
                    const tr = editorView.state.tr;
                    tr.setMeta('forceTaskLinkDecoration', true);
                    editorView.dispatch(tr);
                  }
                  break;
                }
              }
            });

            cleanupDeleted = window.electronAPI.task.onDeleted((data) => {
              // Mark task as broken if it's in our cache
              const taskId = data.taskId;
              for (const [key, cachedTask] of taskCache.entries()) {
                if (cachedTask.id === taskId) {
                  taskCache.delete(key);
                  brokenTaskCache.add(key);
                  // Trigger re-render
                  if (editorView && !editorView.isDestroyed) {
                    const tr = editorView.state.tr;
                    tr.setMeta('forceTaskLinkDecoration', true);
                    editorView.dispatch(tr);
                  }
                  break;
                }
              }
            });
          }

          return {
            destroy() {
              editorView = null;
              // Cleanup subscriptions
              if (cleanupUpdated) {
                cleanupUpdated();
                cleanupUpdated = null;
              }
              if (cleanupDeleted) {
                cleanupDeleted();
                cleanupDeleted = null;
              }
            },
          };
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
          handleClick(_view, _pos, event) {
            const target = event.target as HTMLElement;
            if (!target.classList.contains('task-link')) {
              return false;
            }

            const projectSlug = target.getAttribute('data-project-slug');
            const partialId = target.getAttribute('data-partial-id');
            if (!projectSlug || !partialId) {
              return false;
            }

            const cacheKey = getCacheKey(projectSlug, partialId);
            const task = taskCache.get(cacheKey) ?? null;
            const slug = `${projectSlug}-${partialId.substring(0, 3)}`;

            // Dispatch click event to show preview popup
            dispatchTaskLinkClick({
              slug,
              projectSlugPrefix: projectSlug,
              partialId,
              element: target,
              task,
            });

            return true;
          },
        },
      }),
    ];
  },
});
