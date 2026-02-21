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
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { TASK_LINK_PATTERN, parseTaskLink } from '@notecove/shared';
import type { TaskCache } from '../../../types/electron';
import { dispatchTaskLinkClick } from '../useTaskLinkPreview';
import Suggestion from '@tiptap/suggestion';
import type { SuggestionMatch, SuggestionOptions, SuggestionProps } from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import {
  TaskSuggestionList,
  type TaskSuggestionListRef,
  type TaskSuggestionItem,
} from './TaskSuggestionList';
import { createFloatingPopup, type FloatingPopup } from './utils/floating-popup';

export interface TaskLinkOptions {
  HTMLAttributes: Record<string, unknown>;
  suggestion: Omit<SuggestionOptions<TaskSuggestionItem>, 'editor'>;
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
 * Custom find suggestion match function for [[T: trigger
 * Based on TipTap's default findSuggestionMatch but modified for [[T: pattern
 *
 * @param $position - The resolved position in the document where the cursor is
 * @returns A SuggestionMatch with the range to replace and query text, or null if no match
 */
export function findTaskLinkMatch($position: ResolvedPos): SuggestionMatch {
  // Get the text before the current position within the current text block.
  const textFrom = $position.start();
  const textTo = $position.pos;
  const text = $position.doc.textBetween(textFrom, textTo, '\0', '\0');

  // Look for [[T: or [[t: followed by any characters that aren't ] (the query)
  // Must be at the end of the text (where cursor is)
  // Pattern: [[T: followed by any non-] characters, ending at cursor position
  const regex = /\[\[[Tt]:([^\]]*?)$/;
  const match = regex.exec(text);

  if (!match) {
    return null;
  }

  // Calculate the actual position in the document
  const matchStart = textFrom + match.index;
  // Use current cursor position as the end
  const matchEnd = $position.pos;

  return {
    range: {
      from: matchStart,
      to: matchEnd,
    },
    query: match[1] ?? '', // The text after [[T:
    text: match[0], // The full match including [[T:
  };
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

          // Add keyboard handler for Enter key (accessibility)
          span.addEventListener('keydown', (event: KeyboardEvent) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              const slug = `${capturedProjectSlug}-${capturedPartialId.substring(0, 3)}`;
              dispatchTaskLinkClick({
                slug,
                projectSlugPrefix: capturedProjectSlug,
                partialId: capturedPartialId,
                element: span,
                task: task ?? null,
              });
            }
          });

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
      suggestion: {
        // Use custom findSuggestionMatch for [[T: trigger
        findSuggestionMatch: ({ $position }: { $position: ResolvedPos }) => {
          return findTaskLinkMatch($position);
        },
        pluginKey: new PluginKey('taskLinkSuggestion'),

        command: ({ editor, range, props }) => {
          // props contains the selected task item
          const item = props as TaskSuggestionItem;

          // Insert the task link with full slug
          editor
            .chain()
            .focus()
            .deleteRange({ from: range.from, to: range.to })
            .insertContent(`[[T:${item.slug}]]`)
            .run();
        },

        items: async ({ query }) => {
          try {
            // Search tasks using the query
            const tasks = await window.electronAPI.task.search(query.trim());

            // Convert to TaskSuggestionItem format
            return tasks.slice(0, 10).map(
              (task): TaskSuggestionItem => ({
                id: task.id,
                slug: `${task.projectSlugPrefix}-${task.id.substring(0, 3)}`,
                title: task.title,
                stateName: task.stateName,
                stateColor: task.stateColor,
              })
            );
          } catch (error) {
            console.error('[TaskLink] Failed to fetch tasks for autocomplete:', error);
            return [];
          }
        },

        render: () => {
          let component: ReactRenderer | undefined;
          let popup: FloatingPopup | undefined;

          return {
            onStart: (props: SuggestionProps<TaskSuggestionItem>) => {
              component = new ReactRenderer(TaskSuggestionList, {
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

            onUpdate(props: SuggestionProps<TaskSuggestionItem>) {
              component?.updateProps(props);

              if (!props.clientRect) {
                return;
              }

              popup?.setReferenceClientRect(props.clientRect as () => DOMRect);
            },

            onKeyDown(props: { event: KeyboardEvent }) {
              if (props.event.key === 'Escape') {
                popup?.hide();
                return true;
              }

              return (
                (component?.ref as TaskSuggestionListRef | undefined)?.onKeyDown(props) ?? false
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
    // Store a reference to the editor view for triggering re-renders
    let editorView: EditorView | null = null;

    // Cleanup functions for subscriptions
    let cleanupUpdated: (() => void) | null = null;
    let cleanupDeleted: (() => void) | null = null;
    let cleanupStateChanged: (() => void) | null = null;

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

            cleanupStateChanged = window.electronAPI.task.onStateChanged((data) => {
              // State changes also provide the updated task
              const taskId = data.task.id;
              for (const [key, cachedTask] of taskCache.entries()) {
                if (cachedTask.id === taskId) {
                  taskCache.set(key, data.task);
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
              if (cleanupStateChanged) {
                cleanupStateChanged();
                cleanupStateChanged = null;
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
      // Suggestion plugin for autocomplete
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion,
      }),
    ];
  },
});
