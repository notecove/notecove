/**
 * Task Link TipTap Extension
 *
 * Parses and renders [[T:taskId|Title Text]] syntax for task links in the editor.
 * - User types [[T:query and sees autocomplete suggestions
 * - Chips display: slug | state (colored) | title
 * - Links update live when task state changes
 * - Deleted/missing tasks fall back to embedded title from the link
 *
 * This uses a ProseMirror decoration plugin to identify and style task links
 * without modifying the document structure itself.
 */

import { Extension } from '@tiptap/react';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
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

// Cache for task data keyed by full taskId
const taskCache = new Map<string, TaskCache>();

// Cache for broken/deleted tasks
const brokenTaskCache = new Set<string>();

// Track pending fetches to avoid duplicate requests
const pendingFetches = new Set<string>();

// Loading state cache
const loadingCache = new Set<string>();

/**
 * Get display text for a task link for use in search.
 * Returns "SLUG title" if the task is cached, otherwise falls back to the embedded title.
 */
export function getTaskDisplayText(taskId: string, embeddedTitle: string): string {
  const task = taskCache.get(taskId);
  if (task) {
    const slug = `${task.projectSlugPrefix}-${taskId.substring(0, 3)}`;
    return `${slug} ${task.title}`;
  }
  return embeddedTitle;
}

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
 * Find a complete [[T:taskId|title]] link ending exactly at the given position.
 */
export function findTaskLinkEndingAt(
  doc: PMNode,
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

  const from = parentStart + match.index;
  const to = pos;

  return { from, to };
}

/**
 * Find a complete [[T:taskId|title]] link starting exactly at the given position.
 */
export function findTaskLinkStartingAt(
  doc: PMNode,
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

  const from = pos;
  const to = pos + match[0].length;

  return { from, to };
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

      // Parse the link to extract taskId and embedded title
      const parsed = parseTaskLink(match[0]);
      if (!parsed) {
        continue;
      }

      const { taskId, title: embeddedTitle } = parsed;

      // Check if we need to fetch task data
      if (!taskCache.has(taskId) && !brokenTaskCache.has(taskId) && !pendingFetches.has(taskId)) {
        loadingCache.add(taskId);
        void fetchTaskData(taskId, editorView);
      }

      // Capture values for use in widget factory
      const capturedTaskId = taskId;
      const capturedEmbeddedTitle = embeddedTitle;

      // Create a widget that renders the task chip
      const widget = Decoration.widget(
        to,
        () => {
          const task = taskCache.get(capturedTaskId);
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
          span.setAttribute('role', 'link');
          span.setAttribute('tabindex', '0');

          // Build display text
          let displayText: string;
          if (isBroken) {
            // Deleted/missing task: show embedded title as fallback
            displayText = `${capturedEmbeddedTitle} (deleted)`;
          } else if (isLoading || !task) {
            displayText = `${capturedEmbeddedTitle}...`;
          } else {
            // Format: SLUG | State | Title (live from DB)
            const shortSlug = `${task.projectSlugPrefix}-${capturedTaskId.substring(0, 3)}`;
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
              dispatchTaskLinkClick({
                taskId: capturedTaskId,
                embeddedTitle: capturedEmbeddedTitle,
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
 * Fetch task data from the API and cache it
 */
async function fetchTaskData(taskId: string, editorView?: EditorView | null): Promise<void> {
  // Avoid duplicate fetches
  if (pendingFetches.has(taskId)) {
    return;
  }

  pendingFetches.add(taskId);

  try {
    const task = await window.electronAPI.task.get(taskId);

    if (task) {
      if (task.deleted) {
        brokenTaskCache.add(taskId);
      } else {
        taskCache.set(taskId, task);
      }
    } else {
      // Task not found
      brokenTaskCache.add(taskId);
    }

    loadingCache.delete(taskId);

    // Trigger editor update to re-render with task data
    if (editorView && !editorView.isDestroyed) {
      const tr = editorView.state.tr;
      tr.setMeta('forceTaskLinkDecoration', true);
      editorView.dispatch(tr);
    }
  } catch (error) {
    console.error('[TaskLink] Failed to fetch task data:', error);
    brokenTaskCache.add(taskId);
    loadingCache.delete(taskId);

    // Still trigger re-render to show error state
    if (editorView && !editorView.isDestroyed) {
      const tr = editorView.state.tr;
      tr.setMeta('forceTaskLinkDecoration', true);
      editorView.dispatch(tr);
    }
  } finally {
    pendingFetches.delete(taskId);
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

          // Insert the task link with full taskId and title
          editor
            .chain()
            .focus()
            .deleteRange({ from: range.from, to: range.to })
            .insertContent(`[[T:${item.id}|${item.title}]]`)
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

  addProseMirrorPlugins() {
    // Store a reference to the editor view for triggering re-renders
    let editorView: EditorView | null = null;

    // Cleanup functions for subscriptions
    let cleanupUpdated: (() => void) | null = null;
    let cleanupDeleted: (() => void) | null = null;
    let cleanupStateChanged: (() => void) | null = null;
    let cleanupProjectStateUpdated: (() => void) | null = null;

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
              const taskId = data.task.id;
              if (taskCache.has(taskId)) {
                taskCache.set(taskId, data.task);
                if (editorView && !editorView.isDestroyed) {
                  const tr = editorView.state.tr;
                  tr.setMeta('forceTaskLinkDecoration', true);
                  editorView.dispatch(tr);
                }
              }
            });

            cleanupStateChanged = window.electronAPI.task.onStateChanged((data) => {
              const taskId = data.task.id;
              if (taskCache.has(taskId)) {
                taskCache.set(taskId, data.task);
                if (editorView && !editorView.isDestroyed) {
                  const tr = editorView.state.tr;
                  tr.setMeta('forceTaskLinkDecoration', true);
                  editorView.dispatch(tr);
                }
              }
            });

            cleanupDeleted = window.electronAPI.task.onDeleted((data) => {
              const taskId = data.taskId;
              if (taskCache.has(taskId)) {
                taskCache.delete(taskId);
                brokenTaskCache.add(taskId);
                if (editorView && !editorView.isDestroyed) {
                  const tr = editorView.state.tr;
                  tr.setMeta('forceTaskLinkDecoration', true);
                  editorView.dispatch(tr);
                }
              }
            });
          }

          // Subscribe to project state definition changes (color, name, isTerminal)
          if (typeof window !== 'undefined' && window.electronAPI?.project) {
            cleanupProjectStateUpdated = window.electronAPI.project.onStateUpdated((data) => {
              const { state: updatedState } = data;
              let needsRefresh = false;
              for (const [, cached] of taskCache) {
                if (cached.stateId === updatedState.id) {
                  cached.stateColor = updatedState.color;
                  cached.stateName = updatedState.name;
                  cached.isTerminal = updatedState.isTerminal;
                  needsRefresh = true;
                }
              }
              if (needsRefresh && editorView && !editorView.isDestroyed) {
                const tr = editorView.state.tr;
                tr.setMeta('forceTaskLinkDecoration', true);
                editorView.dispatch(tr);
              }
            });
          }

          return {
            destroy() {
              editorView = null;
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
              if (cleanupProjectStateUpdated) {
                cleanupProjectStateUpdated();
                cleanupProjectStateUpdated = null;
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

            const taskId = target.getAttribute('data-task-id');
            if (!taskId) {
              return false;
            }

            const task = taskCache.get(taskId) ?? null;

            // Dispatch click event to show preview popup
            dispatchTaskLinkClick({
              taskId,
              embeddedTitle: task?.title ?? '',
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
