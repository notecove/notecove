/**
 * iOS Link Autocomplete Extension
 *
 * Desktop-style autocomplete using TipTap Suggestion with an in-editor popup.
 * Features:
 * - Triggers on [[ pattern
 * - Shows notes/headings in a dropdown
 * - Two-step flow: note selection → heading selection (if note has headings)
 * - Keyboard navigation (arrow keys, enter, escape)
 */

import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { ResolvedPos } from '@tiptap/pm/model';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion from '@tiptap/suggestion';
import type { SuggestionOptions, SuggestionProps } from '@tiptap/suggestion';
import { swiftRequest } from '../swift-bridge.js';
import { escapeHtml } from '../utils.js';
import { getNoteTitle, setCurrentNoteId, getCurrentNoteId } from './inter-note-link.js';

// Re-export for external access
export { setCurrentNoteId, getCurrentNoteId };

// Types for suggestion items (matching desktop)
export interface NoteSuggestionItem {
  type: 'note';
  id: string;
  title: string;
  preview?: string;
}

export interface HeadingSuggestionItem {
  type: 'heading';
  id: string; // heading ID (h_XXXXXXXX)
  text: string;
  level: number;
  noteId: string;
  noteTitle: string;
}

export interface EntireNoteSuggestionItem {
  type: 'entireNote';
  id: string;
  noteTitle: string;
}

export interface TaskSuggestionItem {
  type: 'task';
  id: string;
  title: string;
  slug: string; // e.g., "DEV-42"
  projectName?: string;
}

export interface FolderSuggestionItem {
  type: 'folder';
  id: string;
  name: string;
  path: string; // Full path: "SD / Parent / Folder"
  sdId: string;
  sdName: string;
}

export type SuggestionItem =
  | NoteSuggestionItem
  | HeadingSuggestionItem
  | EntireNoteSuggestionItem
  | TaskSuggestionItem
  | FolderSuggestionItem;

// State for autocomplete
let suggestionPopup: HTMLElement | null = null;
let suggestionItems: SuggestionItem[] = [];
let selectedIndex = 0;
let currentQuery = '';
let pendingNoteSelection: { noteId: string; noteTitle: string } | null = null;
let suggestionProps: SuggestionProps<SuggestionItem> | null = null;
// Guard: when true, onExit won't destroy the popup (a tap on the popup is in progress)
let popupTapInProgress = false;
// Set during touchmove when finger moves >8px — indicates scroll, not tap
let popupTouchWasScroll = false;

// Marker for heading mode (shows note title instead of ID)
const HEADING_MODE_MARKER = '→';

// Note title cache reference (shared with inter-note-link)
const noteTitleCache = new Map<string, string>();

/**
 * Cache a note title
 */
export function cacheNoteTitle(noteId: string, title: string): void {
  noteTitleCache.set(noteId, title);
}

/**
 * Heading info from Swift
 */
export type HeadingInfo = { id: string; text: string; level: number };

/**
 * Search notes for autocomplete (calls Swift, returns promise)
 */
async function searchNotesForAutocomplete(query: string): Promise<NoteSuggestionItem[]> {
  try {
    const result = await swiftRequest<NoteSuggestionItem[]>('searchNotesForAutocomplete', {
      query,
    });
    return result ?? [];
  } catch {
    return [];
  }
}

/**
 * Search tasks for autocomplete (calls Swift, returns promise)
 */
async function searchTasksForAutocomplete(query: string): Promise<TaskSuggestionItem[]> {
  try {
    const result = await swiftRequest<TaskSuggestionItem[]>('searchTasksForAutocomplete', {
      query,
    });
    return result ?? [];
  } catch {
    return [];
  }
}

/**
 * Search folders for autocomplete (calls Swift, returns promise)
 */
async function searchFoldersForAutocomplete(query: string): Promise<FolderSuggestionItem[]> {
  try {
    const result = await swiftRequest<FolderSuggestionItem[]>('searchFoldersForAutocomplete', {
      query,
    });
    return result ?? [];
  } catch {
    return [];
  }
}

/**
 * Get headings for a note (calls Swift, returns promise)
 */
async function getHeadingsForNote(noteId: string): Promise<HeadingInfo[]> {
  try {
    const result = await swiftRequest<HeadingInfo[]>('getHeadingsForNote', { noteId });
    return result ?? [];
  } catch {
    return [];
  }
}

/**
 * Find [[ pattern for suggestion trigger
 * Note: TipTap Suggestion passes an object with $position, not $position directly
 */
function findDoubleBracketMatch(config: { $position: ResolvedPos }): {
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

    // Look for [[ followed by any characters that aren't ]
    const regex = /\[\[([^\]]*?)$/;
    const match = regex.exec(text);

    if (!match) {
      return null;
    }

    const matchStart = textFrom + match.index;
    const matchEnd = $position.pos;

    return {
      range: { from: matchStart, to: matchEnd },
      query: match[1] ?? '',
      text: match[0],
    };
  } catch (error) {
    // If anything goes wrong, just return null to prevent breaking the editor
    console.error('[iOSLinkAutocomplete] Error in findDoubleBracketMatch:', error);
    return null;
  }
}

/**
 * Parse query to determine mode (note search, heading search, or task search)
 */
function parseAutocompleteQuery(query: string): {
  mode: 'note' | 'heading' | 'sameNoteHeading' | 'pendingHeading' | 'task' | 'folder';
  noteId?: string;
  noteTitle?: string;
  headingQuery: string;
} {
  // Check for folder link prefix: [[F: or [[f:
  if (/^[Ff]:/.test(query)) {
    return { mode: 'folder', headingQuery: query.substring(2) };
  }

  // Check for task link prefix: [[T: or [[t:
  if (/^[Tt]:/.test(query)) {
    return { mode: 'task', headingQuery: query.substring(2) };
  }

  // Check for pending heading mode (user selected note, now picking heading)
  const markerIndex = query.lastIndexOf(HEADING_MODE_MARKER);
  if (markerIndex !== -1 && pendingNoteSelection) {
    return {
      mode: 'pendingHeading',
      noteId: pendingNoteSelection.noteId,
      noteTitle: pendingNoteSelection.noteTitle,
      headingQuery: query.substring(markerIndex + 1),
    };
  }

  // Check for # to indicate heading mode
  const hashIndex = query.indexOf('#');
  if (hashIndex === -1) {
    return { mode: 'note', headingQuery: query };
  }

  const beforeHash = query.substring(0, hashIndex);
  const afterHash = query.substring(hashIndex + 1);

  // [[#heading - same note heading
  if (!beforeHash) {
    return { mode: 'sameNoteHeading', headingQuery: afterHash };
  }

  // [[noteId#heading - cross-note heading
  // Check if beforeHash is a valid note ID (any of the three formats)
  // Formats: Full EntityId (36 chars), Base32 ID (26 chars), Compact EntityId (22 chars)
  const idPattern =
    /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-z]{26}|[A-Za-z0-9_-]{22})$/i;
  if (idPattern.test(beforeHash)) {
    return { mode: 'heading', noteId: beforeHash, headingQuery: afterHash };
  }

  return { mode: 'note', headingQuery: query };
}

/**
 * Create and show the suggestion popup
 */
function createPopup(): HTMLElement {
  if (suggestionPopup) {
    return suggestionPopup;
  }

  const popup = document.createElement('div');
  popup.className = 'link-suggestion-popup';
  popup.style.cssText = `
    position: absolute;
    z-index: 1000;
    background: var(--bg-color, #fff);
    border: 1px solid var(--border-color, #e0e0e0);
    border-radius: 8px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    max-height: 300px;
    overflow-y: auto;
    min-width: 250px;
    max-width: 350px;
    -webkit-user-select: none;
    user-select: none;
  `;
  // Prevent taps on the popup from blurring the editor.
  popup.addEventListener('mousedown', (e) => e.preventDefault());
  // In WKWebView, tapping the popup causes editor blur → Suggestion onExit
  // fires BEFORE the click/touchend handler. We set a flag on touchstart so
  // onExit defers popup destruction, giving touchend a chance to fire.
  // We also track touch position to distinguish taps from scrolls.
  let touchStartY = 0;
  popup.addEventListener('touchstart', (e) => {
    popupTapInProgress = true;
    touchStartY = e.touches[0]?.clientY ?? 0;
    popupTouchWasScroll = false;
  });
  popup.addEventListener('touchmove', (e) => {
    const dy = Math.abs((e.touches[0]?.clientY ?? 0) - touchStartY);
    if (dy > 8) {
      popupTouchWasScroll = true;
    }
  });
  popup.addEventListener('touchend', () => {
    // Clear the flag after a short delay to let item handlers fire first
    setTimeout(() => {
      popupTapInProgress = false;
    }, 100);
  });
  popup.addEventListener('touchcancel', () => {
    popupTapInProgress = false;
    popupTouchWasScroll = false;
  });
  document.body.appendChild(popup);
  suggestionPopup = popup;
  return popup;
}

/**
 * Position popup near the cursor
 */
function positionPopup(clientRect: (() => DOMRect | null) | null | undefined) {
  if (!suggestionPopup || !clientRect) return;

  const rect = clientRect();
  if (!rect) return;

  // Position below the cursor
  suggestionPopup.style.left = `${rect.left}px`;
  suggestionPopup.style.top = `${rect.bottom + 4}px`;

  // Adjust if off-screen
  const popupRect = suggestionPopup.getBoundingClientRect();
  if (popupRect.right > window.innerWidth) {
    suggestionPopup.style.left = `${window.innerWidth - popupRect.width - 8}px`;
  }
  if (popupRect.bottom > window.innerHeight) {
    suggestionPopup.style.top = `${rect.top - popupRect.height - 4}px`;
  }
}

/**
 * Render items in the popup
 */
function renderItems() {
  if (!suggestionPopup) return;

  if (suggestionItems.length === 0) {
    const isFolderMode = /^[Ff]:/.test(currentQuery);
    const isTaskMode = !isFolderMode && /^[Tt]:/.test(currentQuery);
    const emptyText = currentQuery
      ? isFolderMode
        ? 'No matching folders'
        : isTaskMode
          ? 'No matching tasks'
          : 'No matching notes'
      : isFolderMode
        ? 'Type to search folders...'
        : isTaskMode
          ? 'Type to search tasks...'
          : 'Type to search notes...';
    suggestionPopup.innerHTML = `
      <div style="padding: 12px 16px; color: var(--placeholder-color, #999); font-size: 14px;">
        ${emptyText}
      </div>
    `;
    return;
  }

  suggestionPopup.innerHTML = suggestionItems
    .map((item, index) => {
      const isSelected = index === selectedIndex;
      const bgColor = isSelected ? 'rgba(0, 122, 255, 0.1)' : 'transparent';

      if (item.type === 'note') {
        return `
          <div class="suggestion-item" data-index="${index}" style="
            padding: 10px 16px;
            cursor: pointer;
            background: ${bgColor};
            border-bottom: 1px solid var(--border-color, #e0e0e0);
          ">
            <div style="font-weight: 500; font-size: 15px; color: var(--text-color);">${escapeHtml(item.title)}</div>
            ${item.preview ? `<div style="font-size: 12px; color: var(--placeholder-color, #999); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(item.preview)}</div>` : ''}
          </div>
        `;
      } else if (item.type === 'heading') {
        const indent = (item.level - 1) * 12;
        return `
          <div class="suggestion-item" data-index="${index}" style="
            padding: 8px 16px 8px ${16 + indent}px;
            cursor: pointer;
            background: ${bgColor};
            border-bottom: 1px solid var(--border-color, #e0e0e0);
          ">
            <div style="font-size: 14px; color: var(--text-color);">
              <span style="color: var(--placeholder-color, #999);">H${item.level}</span>
              ${escapeHtml(item.text)}
            </div>
          </div>
        `;
      } else if (item.type === 'task') {
        return `
          <div class="suggestion-item" data-index="${index}" style="
            padding: 10px 16px;
            cursor: pointer;
            background: ${bgColor};
            border-bottom: 1px solid var(--border-color, #e0e0e0);
          ">
            <div style="font-weight: 500; font-size: 15px; color: var(--text-color);">
              <span style="font-family: monospace; font-size: 12px; color: var(--placeholder-color, #999); margin-right: 6px;">${escapeHtml(item.slug)}</span>
              ${escapeHtml(item.title)}
            </div>
            ${item.projectName ? `<div style="font-size: 12px; color: var(--placeholder-color, #999); margin-top: 2px;">${escapeHtml(item.projectName)}</div>` : ''}
          </div>
        `;
      } else if (item.type === 'entireNote') {
        return `
          <div class="suggestion-item" data-index="${index}" style="
            padding: 10px 16px;
            cursor: pointer;
            background: ${bgColor};
            border-bottom: 1px solid var(--border-color, #e0e0e0);
          ">
            <div style="font-size: 14px; color: var(--link-color, #007aff);">
              Link to entire note: ${escapeHtml(item.noteTitle)}
            </div>
          </div>
        `;
      } else if (item.type === 'folder') {
        return `
          <div class="suggestion-item" data-index="${index}" style="
            padding: 10px 16px;
            cursor: pointer;
            background: ${bgColor};
            border-bottom: 1px solid var(--border-color, #e0e0e0);
          ">
            <div style="font-weight: 500; font-size: 15px; color: var(--text-color);">
              <span style="margin-right: 6px;">📁</span>${escapeHtml(item.name)}
            </div>
            <div style="font-size: 12px; color: var(--placeholder-color, #999); margin-top: 2px;">${escapeHtml(item.path)}</div>
          </div>
        `;
      }
      return '';
    })
    .join('');

  // Add tap/click handlers.
  // We use both touchend (for iOS, since preventDefault on touchstart suppresses click)
  // and click (for desktop/fallback).
  suggestionPopup.querySelectorAll('.suggestion-item').forEach((el) => {
    let touchHandled = false;
    el.addEventListener('touchend', (e) => {
      if (popupTouchWasScroll) {
        // Finger moved — this was a scroll, not a tap
        return;
      }
      e.preventDefault();
      touchHandled = true;
      const index = parseInt((e.currentTarget as HTMLElement).dataset.index || '0', 10);
      selectItem(index);
    });
    el.addEventListener('click', (e) => {
      if (touchHandled) {
        touchHandled = false;
        return;
      }
      const index = parseInt((e.currentTarget as HTMLElement).dataset.index || '0', 10);
      selectItem(index);
    });
  });
}

/**
 * Handle item selection - matching desktop InterNoteLink.ts command callback
 */
function handleItemSelect(
  editor: Editor,
  range: { from: number; to: number },
  item: SuggestionItem
): void {
  const currentNoteId = getCurrentNoteId();

  if (item.type === 'note') {
    // Note selected: check if it has multiple headings (desktop pattern)
    // Use async IIFE to handle the async flow
    void (async () => {
      try {
        const headings = await getHeadingsForNote(item.id);

        if (headings.length <= 1) {
          // No meaningful headings (just title or none) - insert link directly
          pendingNoteSelection = null;
          editor
            .chain()
            .focus()
            .deleteRange({ from: range.from, to: range.to })
            .insertContent(`[[${item.id}|${item.title}]]`)
            .run();
          hidePopup();
        } else {
          // Multiple headings - enter heading mode with title displayed
          // Don't hide popup — it will update to show headings
          pendingNoteSelection = { noteId: item.id, noteTitle: item.title };
          // Cache the title for later use
          cacheNoteTitle(item.id, item.title);
          editor
            .chain()
            .focus()
            .deleteRange({ from: range.from, to: range.to })
            .insertContent(`[[${item.title} ${HEADING_MODE_MARKER}`)
            .run();
        }
      } catch (error) {
        console.error('[iOSLinkAutocomplete] Failed to fetch headings:', error);
        // On error, just insert the link directly
        pendingNoteSelection = null;
        editor
          .chain()
          .focus()
          .deleteRange({ from: range.from, to: range.to })
          .insertContent(`[[${item.id}|${item.title}]]`)
          .run();
        hidePopup();
      }
    })();
  } else if (item.type === 'heading') {
    // Heading selected: complete the link with heading-id]]
    // Check if this is a same-note heading by looking at the original text
    const originalText = editor.state.doc.textBetween(range.from, range.to, '\0', '\0');
    const isSameNoteHeading = originalText.startsWith('[[#');

    // Get the note ID and title - either from pending selection or from the item
    const noteId = pendingNoteSelection?.noteId ?? item.noteId;
    const noteTitle = pendingNoteSelection?.noteTitle ?? item.title;
    pendingNoteSelection = null;

    // IMPORTANT: If linking to a heading in the current note, always use [[#heading]] format
    // even if the user selected the current note from autocomplete (not typed [[#)
    const isLinkingToCurrentNote = noteId === currentNoteId;

    if (isSameNoteHeading || isLinkingToCurrentNote) {
      // Same-note heading: use [[#heading-id|text]] format
      editor
        .chain()
        .focus()
        .deleteRange({ from: range.from, to: range.to })
        .insertContent(`[[#${item.id}|${item.text}]]`)
        .run();
    } else {
      // Cross-note heading: use [[note-id#heading-id|noteTitle]] format
      editor
        .chain()
        .focus()
        .deleteRange({ from: range.from, to: range.to })
        .insertContent(`[[${noteId}#${item.id}|${noteTitle}]]`)
        .run();
    }
    hidePopup();
  } else if (item.type === 'task') {
    // Task selected: insert [[T:taskId|title]]
    pendingNoteSelection = null;
    editor
      .chain()
      .focus()
      .deleteRange({ from: range.from, to: range.to })
      .insertContent(`[[T:${item.id}|${item.title}]]`)
      .run();
    hidePopup();
  } else if (item.type === 'folder') {
    // Folder selected: insert [[F:folderId|path]]
    pendingNoteSelection = null;
    editor
      .chain()
      .focus()
      .deleteRange({ from: range.from, to: range.to })
      .insertContent(`[[F:${item.id}|${item.path}]]`)
      .run();
    hidePopup();
  } else {
    // "Link to entire note" selected
    // Get the note ID and title from pending selection or from the item
    const noteId = pendingNoteSelection?.noteId ?? item.id;
    const noteTitle = pendingNoteSelection?.noteTitle ?? item.title;
    pendingNoteSelection = null;

    editor
      .chain()
      .focus()
      .deleteRange({ from: range.from, to: range.to })
      .insertContent(`[[${noteId}|${noteTitle}]]`)
      .run();
    hidePopup();
  }
}

/**
 * Legacy selectItem for popup click handling
 */
function selectItem(index: number) {
  const item = suggestionItems[index];
  if (!item || !suggestionProps) return;

  const { editor, range } = suggestionProps;
  handleItemSelect(editor, range, item);
}

/**
 * Hide and cleanup the popup
 */
function hidePopup() {
  if (suggestionPopup) {
    suggestionPopup.remove();
    suggestionPopup = null;
  }
  suggestionItems = [];
  selectedIndex = 0;
  currentQuery = '';
  pendingNoteSelection = null;
  suggestionProps = null;
}

/**
 * Check if popup is currently visible
 */
export function isLinkAutocompleteActive(): boolean {
  return suggestionPopup !== null;
}

/**
 * Create the suggestion configuration for TipTap
 * Matches desktop InterNoteLink.ts pattern
 */
function createLinkSuggestion(): Partial<SuggestionOptions<SuggestionItem>> {
  return {
    // char is required even with custom findSuggestionMatch
    char: '[',
    allowSpaces: true,
    pluginKey: new PluginKey('linkSuggestion'),

    // Use custom match function for [[ trigger
    findSuggestionMatch: findDoubleBracketMatch,

    // Async items callback - matches desktop pattern exactly
    items: async ({ query }) => {
      try {
        currentQuery = query;
        const parsed = parseAutocompleteQuery(query);
        const currentNoteId = getCurrentNoteId();

        if (parsed.mode === 'sameNoteHeading') {
          // Same-note heading mode: fetch headings for the current note
          if (!currentNoteId) {
            console.warn('[iOSLinkAutocomplete] No current note ID for same-note heading');
            return [];
          }

          const headings = await getHeadingsForNote(currentNoteId);
          const noteTitle = getNoteTitle(currentNoteId) ?? 'This note';

          // Filter headings by the heading query (case-insensitive)
          const filteredHeadings = parsed.headingQuery
            ? headings.filter((h) =>
                h.text.toLowerCase().includes(parsed.headingQuery.toLowerCase())
              )
            : headings;

          // Build result: show headings only (no "entire note" option for same-note)
          return filteredHeadings.slice(0, 10).map(
            (h): HeadingSuggestionItem => ({
              type: 'heading',
              id: h.id,
              text: h.text,
              level: h.level,
              noteId: currentNoteId!,
              noteTitle,
            })
          );
        } else if (parsed.mode === 'pendingHeading' && parsed.noteId) {
          // Pending heading mode: user selected a note, now picking heading
          const headings = await getHeadingsForNote(parsed.noteId);
          const noteTitle = parsed.noteTitle ?? getNoteTitle(parsed.noteId) ?? 'Note';
          const targetNoteId = parsed.noteId;

          // Filter headings by the heading query (case-insensitive)
          const filteredHeadings = parsed.headingQuery
            ? headings.filter((h) =>
                h.text.toLowerCase().includes(parsed.headingQuery.toLowerCase())
              )
            : headings;

          // Build result: "Link to entire note" option first, then headings
          const result: SuggestionItem[] = [
            {
              type: 'entireNote',
              id: targetNoteId,
              noteTitle,
            },
          ];

          // Add filtered headings
          for (const h of filteredHeadings.slice(0, 9)) {
            result.push({
              type: 'heading',
              id: h.id,
              text: h.text,
              level: h.level,
              noteId: targetNoteId,
              noteTitle,
            });
          }

          return result;
        } else if (parsed.mode === 'folder') {
          // Folder mode: search for folders
          const folders = await searchFoldersForAutocomplete(parsed.headingQuery);
          return folders.slice(0, 10);
        } else if (parsed.mode === 'task') {
          // Task mode: search for tasks
          const tasks = await searchTasksForAutocomplete(parsed.headingQuery);
          return tasks.slice(0, 10);
        } else {
          // Note mode: search for notes
          const notes = await searchNotesForAutocomplete(parsed.headingQuery);
          return notes.slice(0, 10);
        }
      } catch (error) {
        console.error('[iOSLinkAutocomplete] Error in items:', error);
        return [];
      }
    },

    // Command callback - uses handleItemSelect which matches desktop pattern
    command: ({ editor, range, props: item }) => {
      handleItemSelect(editor, range, item);
    },

    render: () => {
      return {
        onStart: (props) => {
          suggestionProps = props;
          suggestionItems = props.items ?? [];
          selectedIndex = 0;
          createPopup();
          positionPopup(props.clientRect);
          renderItems();
        },

        onUpdate: (props) => {
          suggestionProps = props;
          suggestionItems = props.items ?? [];
          selectedIndex = 0;
          positionPopup(props.clientRect);
          renderItems();
        },

        onKeyDown: (props) => {
          if (props.event.key === 'Escape') {
            hidePopup();
            pendingNoteSelection = null;
            return true;
          }

          if (props.event.key === 'ArrowDown') {
            selectedIndex = (selectedIndex + 1) % Math.max(1, suggestionItems.length);
            renderItems();
            return true;
          }

          if (props.event.key === 'ArrowUp') {
            selectedIndex =
              (selectedIndex - 1 + suggestionItems.length) % Math.max(1, suggestionItems.length);
            renderItems();
            return true;
          }

          if (props.event.key === 'Enter') {
            selectItem(selectedIndex);
            return true;
          }

          return false;
        },

        onExit: () => {
          // In WKWebView, tapping the popup causes editor blur → onExit fires
          // BEFORE the touchend/click handler. If a tap is in progress, defer
          // the cleanup so the tap handler can still fire and select an item.
          if (popupTapInProgress) {
            return;
          }
          hidePopup();
        },
      };
    },
  };
}

/**
 * iOS Link Autocomplete Extension using TipTap Suggestion
 */
export const iOSLinkAutocomplete = Extension.create({
  name: 'iOSLinkAutocomplete',

  addProseMirrorPlugins() {
    try {
      return [
        Suggestion({
          editor: this.editor,
          ...createLinkSuggestion(),
        }),
      ];
    } catch (error) {
      console.error('[iOSLinkAutocomplete] Failed to create suggestion plugin:', error);
      return [];
    }
  },
});
