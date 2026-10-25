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

import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { TASK_LINK_PATTERN, TASK_LINK_NEAR_MISS_PATTERN, splitInlineCode } from '@notecove/shared';
import type { TaskLinkTitleSegment } from '@notecove/shared';
import { findTaskLinkMatchesInDoc } from './taskLinkMatches';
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
import { syncChipTitleOnHover } from '../../../utils/clipped-title';
import { createFloatingPopup, type FloatingPopup } from './utils/floating-popup';
import { TaskLinkUnfurlCard } from '../TaskLinkUnfurlCard';
import type { TaskCardData } from '../../TaskCard/TaskCard';
import { isPositionHidden } from './CollapseDecorations';

interface TaskLinkOptions {
  HTMLAttributes: Record<string, unknown>;
  suggestion: Omit<SuggestionOptions<TaskSuggestionItem>, 'editor'>;
  /**
   * When false, disables unfurl entirely: the toggle/collapse/unfurl-all/collapse-all
   * commands become no-ops and the "[[T:" autocomplete plugin is omitted. Used by the
   * read-only embedded task-body editor (see getTaskUnfurlBodyExtensions.ts) so a nested
   * task link inside an unfurled card can only ever render as a plain chip - never unfurl
   * (and therefore never recurse) another card inside itself.
   */
  allowUnfurl?: boolean;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    taskLink: {
      /**
       * Toggle the view-local unfurl state of the task link occurrence at [from, to).
       */
      toggleTaskLinkUnfurl: (from: number, to: number) => ReturnType;
      /**
       * Collapse the task link occurrence at [from, to) back to a chip. No-op if not unfurled.
       */
      collapseTaskLinkUnfurl: (from: number, to: number) => ReturnType;
      /**
       * Unfurl every task link currently in the document.
       */
      unfurlAllTaskLinks: () => ReturnType;
      /**
       * Collapse every unfurled task link in the document back to chips.
       */
      collapseAllTaskLinks: () => ReturnType;
    };
  }
}

/**
 * A single task link occurrence's position range, [from, to), as found by
 * {@link findAllTaskLinkRanges}. Used to key view-local unfurl state by position rather than
 * task id, since the same task may be linked more than once in a note.
 */
export interface TaskLinkRange {
  from: number;
  to: number;
}

/**
 * Plugin key for the view-local unfurl state plugin. State is an array of unfurled
 * TaskLinkRanges, remapped through tr.mapping on every document change so toggled state
 * survives unrelated edits. Not persisted to the Yjs document - resets on editor unmount.
 */
const taskLinkUnfurlPluginKey = new PluginKey<TaskLinkRange[]>('taskLinkUnfurl');

type TaskLinkUnfurlMeta =
  | { type: 'toggle'; from: number; to: number }
  | { type: 'collapse'; from: number; to: number }
  | { type: 'setAll'; ranges: TaskLinkRange[] }
  | { type: 'clearAll' };

/**
 * Find the position range of every [[T:taskId|title]] occurrence in the document.
 */
export function findAllTaskLinkRanges(doc: PMNode): TaskLinkRange[] {
  const ranges: TaskLinkRange[] = [];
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
      ranges.push({ from, to });
    }
  });

  return ranges;
}

/**
 * Whether the task link occurrence at [from, to) is currently unfurled (view-local only).
 */
export function isTaskLinkUnfurled(state: EditorState, from: number, to: number): boolean {
  const ranges = taskLinkUnfurlPluginKey.getState(state) ?? [];
  return ranges.some((range) => range.from === from && range.to === to);
}

/**
 * All currently-unfurled task link ranges (view-local only).
 */
export function getUnfurledTaskLinkRanges(state: EditorState): TaskLinkRange[] {
  return taskLinkUnfurlPluginKey.getState(state) ?? [];
}

// Cache for task data keyed by full taskId
const taskCache = new Map<string, TaskCache>();

// Cache for broken/deleted tasks
const brokenTaskCache = new Set<string>();

// Track pending fetches to avoid duplicate requests
const pendingFetches = new Set<string>();

// Loading state cache
const loadingCache = new Set<string>();

// Cache for near-miss suggestions (nearMissId → suggested TaskCache)
const nearMissSuggestionCache = new Map<string, TaskCache>();
const nearMissPendingFetches = new Set<string>();
// Live DOM references for near-miss widgets — updated directly when async fetch completes
const nearMissWidgetElements = new Map<string, HTMLSpanElement>();

/**
 * Map a TaskCache entry to the TaskCardData shape consumed by TaskLinkUnfurlCard.
 * TaskCache has no `tags` or `folderPath` fields (unlike the richer TaskCardData used by the
 * project-board TaskCard), so the unfurl card simply renders without those fields - no new IPC
 * call was added to backfill them for this step.
 */
function toUnfurlCardData(task: TaskCache): TaskCardData {
  return {
    id: task.id,
    title: task.title,
    projectSlugPrefix: task.projectSlugPrefix,
    slug: task.slug,
    stateId: task.stateId,
    stateName: task.stateName,
    stateColor: task.stateColor,
    priority: task.priority,
    typeNames: task.typeNames,
    hasUncompletedBlockers: task.hasUncompletedBlockers,
    childCount: task.childCount,
    modified: task.modified,
    isTerminal: task.isTerminal,
    pinned: task.pinned,
    hasDescription: false,
    commentCount: task.commentCount,
  };
}

/**
 * Get display text for a task link for use in search.
 * Returns "SLUG title" if the task is cached, otherwise falls back to the embedded title.
 */
export function getTaskDisplayText(taskId: string, embeddedTitle: string): string {
  const task = taskCache.get(taskId);
  if (task) {
    return `${task.slug?.short ?? `${task.projectSlugPrefix}-${taskId.substring(0, 3)}`} ${task.title}`;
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
  nearMissSuggestionCache.clear();
  nearMissPendingFetches.clear();
  nearMissWidgetElements.clear();
}

/**
 * Whether $position falls strictly inside an already-complete [[T:id|title]] link in its
 * text block (not merely at its start or end, where normal typing/trigger detection applies).
 */
function isPositionInsideCompleteTaskLink($position: ResolvedPos): boolean {
  const textFrom = $position.start();
  const textTo = $position.end();
  const fullText = $position.doc.textBetween(textFrom, textTo, '\0', '\0');

  const regex = new RegExp(TASK_LINK_PATTERN.source, TASK_LINK_PATTERN.flags);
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

  // Don't reopen the suggestion popup when the cursor merely sits inside an
  // already-complete [[T:id|title]] link (e.g. after unfurling, the raw syntax
  // is still in the document, just visually hidden - see .task-link-hidden).
  // Only an unclosed "[[T:" should trigger autocomplete.
  if (isPositionInsideCompleteTaskLink($position)) {
    return null;
  }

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
 * Find all task links in the document and create decorations for them.
 *
 * Unfurl card lifecycle: every call rebuilds the entire DecorationSet from scratch (matching
 * this plugin's existing full-rescan approach for chip widgets - nothing here attempts the
 * incremental DecorationSet.map() some other PM plugins use). Widget decorations have no
 * built-in destroy hook, so for occurrences rendered as a TaskLinkUnfurlCard (which mounts a
 * React tree via ReactRenderer, unlike the plain-span chip widgets) we explicitly destroy every
 * previously-tracked renderer at the start of each call and create fresh ones for whatever is
 * unfurled this pass. This avoids leaking mounted React roots at the cost of a full re-mount of
 * unfurl cards on every doc change, even unrelated ones - acceptable for now since Step 3 cards
 * have no live-updating content yet.
 */
function findAndDecorateTaskLinks(
  doc: PMNode,
  getEditorView: (() => EditorView | null) | undefined,
  unfurledRanges: TaskLinkRange[],
  unfurlCardRenderers: Map<string, ReactRenderer>,
  editor: Editor
): DecorationSet {
  for (const renderer of unfurlCardRenderers.values()) {
    renderer.destroy();
  }
  unfurlCardRenderers.clear();

  const createUnfurlCardWidget = (from: number, to: number, taskId: string): Decoration => {
    const task = taskCache.get(taskId);
    const isBroken = brokenTaskCache.has(taskId);

    // Place the card as a block sibling right after the textblock (paragraph/heading) that
    // holds the link, rather than at `to` (which would nest it inline inside that textblock).
    // When the textblock is itself inside a list item, this still lands within that list
    // item's content (before its closing tag) - inside the item, not after the whole list.
    const $to = doc.resolve(to);
    const insertPos = $to.after($to.depth);

    const onGoToTicket = (): void => {
      const current = taskCache.get(taskId);
      if (!current) {
        return;
      }
      window.electronAPI?.project
        ?.openWindowWithTask(current.projectId, taskId)
        .catch((error: unknown) => {
          console.error('[TaskLink] Failed to open task in project window:', error);
        });
    };

    const onCollapse = (): void => {
      const view = getEditorView?.();
      if (view && !view.isDestroyed) {
        view.dispatch(
          view.state.tr.setMeta(taskLinkUnfurlPluginKey, { type: 'collapse', from, to })
        );
      }
    };

    const renderer = new ReactRenderer(TaskLinkUnfurlCard, {
      editor,
      props: {
        task: isBroken || !task ? null : toUnfurlCardData(task),
        taskId,
        onGoToTicket,
        onCollapse,
      },
    });
    unfurlCardRenderers.set(`${from}:${to}`, renderer);

    const element = renderer.element;
    element.setAttribute('data-task-id', taskId);
    element.setAttribute('data-link-from', String(from));
    element.setAttribute('data-link-to', String(to));
    element.style.display = 'block';

    // The card is a widget decoration placed in the gap after the enclosing textblock, so
    // it's a DOM sibling of that textblock rather than one of its children - CollapseDecorations'
    // `collapsed-content` node decoration (applied to the textblock itself when a heading above
    // it is collapsed) never reaches it. Apply the same class directly here so the card is hidden
    // (and shown again on expand/print) exactly when its enclosing content is - GH #68.
    if (isPositionHidden(doc, insertPos)) {
      element.classList.add('collapsed-content');
    }

    return Decoration.widget(insertPos, () => element, { side: 1 });
  };

  const decorations: Decoration[] = [];
  const matches = findTaskLinkMatchesInDoc(doc);

  {
    for (const { from, to, taskId, title: embeddedTitle, titleSegments } of matches) {
      // Check if we need to fetch task data
      if (!taskCache.has(taskId) && !brokenTaskCache.has(taskId) && !pendingFetches.has(taskId)) {
        loadingCache.add(taskId);
        void fetchTaskData(taskId, getEditorView);
      }

      // Capture values for use in widget factory
      const capturedTaskId = taskId;
      const capturedEmbeddedTitle = embeddedTitle;
      const capturedTitleSegments = titleSegments;

      const isLoading = loadingCache.has(capturedTaskId);
      const isUnfurled = unfurledRanges.some((range) => range.from === from && range.to === to);

      // Hide the original [[T:taskId|title]] text (kept hidden even when unfurled,
      // so the rendered chip below is what stays visible — GH #69).
      const hideDecoration = Decoration.inline(from, to, {
        class: 'task-link-hidden',
      });
      decorations.push(hideDecoration);

      // Create a widget that renders the task chip. The original ticket link is
      // kept visible when the link is unfurled (GH #69) — only the unfurled
      // card is added alongside it, the chip itself no longer disappears.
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
          span.setAttribute('data-link-from', String(from));
          span.setAttribute('data-link-to', String(to));
          span.setAttribute('role', 'link');
          span.setAttribute('tabindex', '0');

          // Build display parts; backticked title text is rendered as code
          let parts: TaskLinkTitleSegment[];
          if (isBroken) {
            // Deleted/missing task: show embedded title as fallback
            parts = [...capturedTitleSegments, { text: ' (deleted)', code: false }];
          } else if (isLoading || !task) {
            parts = [...capturedTitleSegments, { text: '...', code: false }];
          } else {
            // Format: SLUG | State | Title (live from DB)
            const shortSlug =
              task.slug?.short ?? `${task.projectSlugPrefix}-${capturedTaskId.substring(0, 3)}`;
            parts = [
              { text: `${shortSlug} | ${task.stateName} | `, code: false },
              ...splitInlineCode(task.title),
            ];
          }

          for (const part of parts) {
            if (part.code) {
              const code = document.createElement('code');
              code.textContent = part.text;
              span.appendChild(code);
            } else {
              span.appendChild(document.createTextNode(part.text));
            }
          }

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

      decorations.push(widget);

      // When unfurled, additionally render the unfurled card alongside the chip.
      if (isUnfurled && !isLoading) {
        decorations.push(createUnfurlCardWidget(from, to, capturedTaskId));
      }
    }
  }

  // Scan for near-miss task links (wrong-length IDs that look like task links)
  const nearMissRegex = new RegExp(
    TASK_LINK_NEAR_MISS_PATTERN.source,
    TASK_LINK_NEAR_MISS_PATTERN.flags
  );

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) {
      return;
    }

    const text = node.text;
    let match;

    while ((match = nearMissRegex.exec(text)) !== null) {
      const from = pos + match.index;
      const to = from + match[0].length;
      const nearMissId = match[1];
      const embeddedTitle = match[2];

      if (!nearMissId || !embeddedTitle) continue;

      // Try prefix search to suggest "did you mean?"
      if (!nearMissSuggestionCache.has(nearMissId) && !nearMissPendingFetches.has(nearMissId)) {
        nearMissPendingFetches.add(nearMissId);
        void fetchNearMissSuggestion(nearMissId);
      }

      const capturedNearMissId = nearMissId;
      const capturedEmbeddedTitle = embeddedTitle;

      const widget = Decoration.widget(
        to,
        () => {
          const span = document.createElement('span');
          span.className = 'task-link-near-miss';
          span.setAttribute('data-task-id', capturedNearMissId);
          span.setAttribute('data-embedded-title', capturedEmbeddedTitle);

          const suggestion = nearMissSuggestionCache.get(capturedNearMissId);
          if (suggestion) {
            const shortSlug =
              suggestion.slug?.short ??
              `${suggestion.projectSlugPrefix}-${suggestion.id.substring(0, 3)}`;
            span.textContent = `⚠ Did you mean ${shortSlug} | ${suggestion.title}? (click to fix)`;
            span.style.cursor = 'pointer';
          } else {
            span.textContent = `⚠ ${capturedEmbeddedTitle} (invalid link ID)`;
            // Store DOM ref so async fetch can update it directly
            nearMissWidgetElements.set(capturedNearMissId, span);
          }

          return span;
        },
        { side: -1 }
      );

      const hideDecoration = Decoration.inline(from, to, {
        class: 'task-link-hidden',
      });

      decorations.push(hideDecoration, widget);
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Fetch a near-miss suggestion by prefix-matching the invalid ID against real tasks
 */
async function fetchNearMissSuggestion(nearMissId: string): Promise<void> {
  try {
    // Try progressively shorter prefixes — an inserted/deleted char shifts
    // everything after the error point, so longer prefixes won't match.
    // E.g., "rd811a67..." (malformed) vs "rd81a679..." (real) — only "rd81" prefix matches.
    const prefixLengths = [8, 6, 4, 3];
    let found = false;

    for (const len of prefixLengths) {
      if (len > nearMissId.length) continue;
      const prefix = nearMissId.substring(0, len);
      const matches = await window.electronAPI.task.findByIdPrefix(prefix, 3);
      if (matches.length > 0 && matches[0]) {
        nearMissSuggestionCache.set(nearMissId, matches[0]);
        found = true;
        break;
      }
    }

    if (!found) return;

    // Directly update the widget DOM if it's still in the document
    const span = nearMissWidgetElements.get(nearMissId);
    const suggestion = nearMissSuggestionCache.get(nearMissId);
    if (span && span.isConnected && suggestion) {
      const shortSlug =
        suggestion.slug?.short ??
        `${suggestion.projectSlugPrefix}-${suggestion.id.substring(0, 3)}`;
      span.textContent = `⚠ Did you mean ${shortSlug} | ${suggestion.title}? (click to fix)`;
      span.style.cursor = 'pointer';
      nearMissWidgetElements.delete(nearMissId);
    }
  } catch (error) {
    console.error('[TaskLink] Failed to fetch near-miss suggestion:', error);
  } finally {
    nearMissPendingFetches.delete(nearMissId);
  }
}

/**
 * Fetch task data from the API and cache it
 */
async function fetchTaskData(
  taskId: string,
  getEditorView?: () => EditorView | null
): Promise<void> {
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
    const editorView = getEditorView?.();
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
    const editorView = getEditorView?.();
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
      allowUnfurl: true,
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
            return tasks.slice(0, 10).map((task): TaskSuggestionItem => ({
              id: task.id,
              slug: task.slug?.short ?? `${task.projectSlugPrefix}-${task.id.substring(0, 3)}`,
              title: task.title,
              stateName: task.stateName,
              stateColor: task.stateColor,
            }));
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
                getReferenceClientRect: props.clientRect,
                content: component.element,
              });
            },

            onUpdate(props: SuggestionProps<TaskSuggestionItem>) {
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

  addCommands() {
    return {
      toggleTaskLinkUnfurl:
        (from: number, to: number) =>
        ({ tr, dispatch }) => {
          if (this.options.allowUnfurl === false) {
            return false;
          }
          if (dispatch) {
            dispatch(tr.setMeta(taskLinkUnfurlPluginKey, { type: 'toggle', from, to }));
          }
          return true;
        },

      collapseTaskLinkUnfurl:
        (from: number, to: number) =>
        ({ tr, dispatch }) => {
          if (this.options.allowUnfurl === false) {
            return false;
          }
          if (dispatch) {
            dispatch(tr.setMeta(taskLinkUnfurlPluginKey, { type: 'collapse', from, to }));
          }
          return true;
        },

      unfurlAllTaskLinks:
        () =>
        ({ tr, dispatch }) => {
          if (this.options.allowUnfurl === false) {
            return false;
          }
          if (dispatch) {
            const ranges = findAllTaskLinkRanges(tr.doc);
            dispatch(tr.setMeta(taskLinkUnfurlPluginKey, { type: 'setAll', ranges }));
          }
          return true;
        },

      collapseAllTaskLinks:
        () =>
        ({ tr, dispatch }) => {
          if (this.options.allowUnfurl === false) {
            return false;
          }
          if (dispatch) {
            dispatch(tr.setMeta(taskLinkUnfurlPluginKey, { type: 'clearAll' }));
          }
          return true;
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
    const editor = this.editor;

    // Store a reference to the editor view for triggering re-renders
    let editorView: EditorView | null = null;
    // Fetches complete asynchronously, possibly before the view exists (initial state is
    // computed before view() runs), so they look the view up when they finish.
    const getEditorView = (): EditorView | null => editorView;

    // Mounted ReactRenderers for unfurled task-link cards, keyed by `${from}:${to}`. See
    // findAndDecorateTaskLinks for the teardown strategy - every call destroys and repopulates
    // this map from scratch, so it always reflects "what's currently in the DOM".
    const unfurlCardRenderers = new Map<string, ReactRenderer>();

    // Cleanup functions for subscriptions
    let cleanupUpdated: (() => void) | null = null;
    let cleanupDeleted: (() => void) | null = null;
    let cleanupStateChanged: (() => void) | null = null;
    let cleanupProjectStateUpdated: (() => void) | null = null;

    return [
      // View-local unfurl state - not persisted to the Yjs document, resets on unmount.
      // Keyed by position range (not task id) since the same task may be linked more than
      // once in a note, and each occurrence toggles independently.
      //
      // Registered before the 'taskLink' decoration plugin below so that by the time its
      // state.apply/init run, this plugin's field is already up to date on the (partially
      // constructed) EditorState passed as the 4th/2nd argument - letting the decoration
      // plugin read the current unfurl ranges for the very transaction that toggled them.
      new Plugin({
        key: taskLinkUnfurlPluginKey,
        state: {
          init(): TaskLinkRange[] {
            return [];
          },
          apply(tr, ranges): TaskLinkRange[] {
            let next = ranges;

            if (tr.docChanged) {
              next = next
                .map(({ from, to }) => ({
                  from: tr.mapping.map(from, 1),
                  to: tr.mapping.map(to, -1),
                }))
                .filter(({ from, to }) => to > from);
            }

            const meta = tr.getMeta(taskLinkUnfurlPluginKey) as TaskLinkUnfurlMeta | undefined;
            if (meta) {
              switch (meta.type) {
                case 'toggle': {
                  const exists = next.some(
                    (range) => range.from === meta.from && range.to === meta.to
                  );
                  next = exists
                    ? next.filter((range) => !(range.from === meta.from && range.to === meta.to))
                    : [...next, { from: meta.from, to: meta.to }];
                  break;
                }
                case 'collapse':
                  next = next.filter(
                    (range) => !(range.from === meta.from && range.to === meta.to)
                  );
                  break;
                case 'setAll':
                  next = meta.ranges;
                  break;
                case 'clearAll':
                  next = [];
                  break;
              }
            }

            return next;
          },
        },
      }),
      new Plugin({
        key: new PluginKey('taskLink'),
        state: {
          init(_, state) {
            return findAndDecorateTaskLinks(
              state.doc,
              getEditorView,
              taskLinkUnfurlPluginKey.getState(state) ?? [],
              unfurlCardRenderers,
              editor
            );
          },
          apply(transaction, oldState, _oldEditorState, newEditorState) {
            // forceTaskLinkDecoration is used when task cache updates
            if (transaction.getMeta('forceTaskLinkDecoration')) {
              return findAndDecorateTaskLinks(
                transaction.doc,
                getEditorView,
                taskLinkUnfurlPluginKey.getState(newEditorState) ?? [],
                unfurlCardRenderers,
                editor
              );
            }

            const unfurlMetaChanged = transaction.getMeta(taskLinkUnfurlPluginKey) !== undefined;

            // No document change and no unfurl toggle - just return old state
            if (!transaction.docChanged && !unfurlMetaChanged) {
              return oldState;
            }

            // Full recalculation on document changes or unfurl toggles
            return findAndDecorateTaskLinks(
              transaction.doc,
              getEditorView,
              taskLinkUnfurlPluginKey.getState(newEditorState) ?? [],
              unfurlCardRenderers,
              editor
            );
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
            // Scroll a card into view the moment its range transitions from collapsed to
            // unfurled (not on every doc change/redraw) - `block: 'nearest'` is a no-op if the
            // card is already visible, so this also covers "only when not already in view".
            update(view, prevState) {
              const prevRanges = taskLinkUnfurlPluginKey.getState(prevState) ?? [];
              const newRanges = taskLinkUnfurlPluginKey.getState(view.state) ?? [];
              const newlyUnfurled = newRanges.filter(
                (range) =>
                  !prevRanges.some((prev) => prev.from === range.from && prev.to === range.to)
              );
              for (const range of newlyUnfurled) {
                const renderer = unfurlCardRenderers.get(`${range.from}:${range.to}`);
                renderer?.element.scrollIntoView?.({ block: 'nearest' });
              }
            },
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
              for (const renderer of unfurlCardRenderers.values()) {
                renderer.destroy();
              }
              unfurlCardRenderers.clear();
            },
          };
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
          handleDOMEvents: {
            mouseover: (_view, event) => {
              syncChipTitleOnHover(event, '.task-link');
              return false;
            },
          },
          handleClick(view, _pos, event) {
            const target = event.target as HTMLElement;

            // Handle near-miss widget click — replace malformed link with correct one
            if (target.classList.contains('task-link-near-miss')) {
              const nearMissId = target.getAttribute('data-task-id');
              if (!nearMissId) return false;

              const suggestion = nearMissSuggestionCache.get(nearMissId);
              if (!suggestion) return false;

              const embeddedTitle = target.getAttribute('data-embedded-title') || '';

              // Find the hidden near-miss text in the document by scanning for it
              const nearMissPattern = `[[T:${nearMissId}|${embeddedTitle}]]`;
              let replaceFrom = -1;
              let replaceTo = -1;
              view.state.doc.descendants((node, pos) => {
                if (replaceFrom >= 0) return false; // already found
                if (!node.isText || !node.text) return true;
                const idx = node.text.indexOf(nearMissPattern);
                if (idx >= 0) {
                  replaceFrom = pos + idx;
                  replaceTo = replaceFrom + nearMissPattern.length;
                  return false;
                }
                return true;
              });

              if (replaceFrom < 0) return false;

              const correctLink = `[[T:${suggestion.id}|${embeddedTitle}]]`;
              const tr = view.state.tr.replaceWith(
                replaceFrom,
                replaceTo,
                view.state.schema.text(correctLink)
              );
              view.dispatch(tr);
              return true;
            }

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
      // Suggestion plugin for autocomplete - omitted entirely when allowUnfurl is false
      ...(this.options.allowUnfurl !== false
        ? [
            Suggestion({
              editor: this.editor,
              ...this.options.suggestion,
            }),
          ]
        : []),
    ];
  },
});
