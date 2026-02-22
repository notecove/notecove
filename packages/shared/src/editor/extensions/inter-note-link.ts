/**
 * Inter-Note Link TipTap Extension (Shared)
 *
 * Parses and renders [[note-id]] syntax in notes.
 * - User types [[Note Title]] and autocomplete suggests notes
 * - When selected, inserts [[note-id]] into document
 * - When rendering, displays the note title (looked up from database)
 *
 * This extension is platform-agnostic. Platform-specific behavior
 * (data fetching, popup rendering) is provided via the backend interface.
 */

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import Suggestion from '@tiptap/suggestion';
import type { SuggestionOptions, SuggestionProps, SuggestionMatch } from '@tiptap/suggestion';
import {
  LINK_WITH_HEADING_PATTERN,
  parseLink,
  isCompactUuid,
  isFullUuid,
} from '../../utils/link-extractor.js';
import { isValidBase32Id } from '../../utils/id-generation.js';

// ============================================================================
// Types
// ============================================================================

/**
 * Represents a note suggestion item for autocomplete
 */
export interface NoteSuggestionItem {
  type: 'note';
  id: string;
  title: string;
  sdId?: string;
  folderId?: string | null;
  folderPath?: string;
  preview?: string;
  created?: number;
  modified?: number;
}

/**
 * Represents a heading suggestion item for autocomplete
 */
export interface HeadingSuggestionItem {
  type: 'heading';
  id: string; // The heading ID (h_XXXXXXXX)
  text: string; // The heading text
  level: number; // Heading level 1-6
  noteId: string; // The parent note ID
  noteTitle: string; // The parent note title (for display)
}

/**
 * Represents an "entire note" option shown in heading mode
 */
export interface EntireNoteSuggestionItem {
  type: 'entireNote';
  id: string; // The note ID
  noteTitle: string; // The note title for display
}

/**
 * Union type for all suggestion items
 */
export type SuggestionItem = NoteSuggestionItem | HeadingSuggestionItem | EntireNoteSuggestionItem;

/**
 * Heading info returned from backend
 */
export interface HeadingInfo {
  id: string;
  text: string;
  level: number;
}

/**
 * Backend interface for platform-specific data fetching
 */
export interface InterNoteLinkBackend {
  /** Search notes for autocomplete */
  searchNotes(query: string): Promise<NoteSuggestionItem[]>;
  /** Get headings for a specific note */
  getHeadingsForNote(noteId: string): Promise<HeadingInfo[]>;
  /** Get note title and metadata by exact ID (for link resolution) */
  getNoteById(noteId: string): Promise<{ id: string; title: string; deleted: boolean } | null>;
}

/**
 * Render callbacks for the suggestion popup
 */
export interface InterNoteLinkRenderer {
  onStart: (props: SuggestionProps<SuggestionItem>) => void;
  onUpdate: (props: SuggestionProps<SuggestionItem>) => void;
  onKeyDown: (props: { event: KeyboardEvent }) => boolean;
  onExit: () => void;
}

/**
 * Options for the InterNoteLink extension
 */
export interface InterNoteLinkOptions {
  HTMLAttributes: Record<string, unknown>;
  /** Platform-specific backend for data fetching */
  backend: InterNoteLinkBackend;
  /** Platform-specific popup renderer (optional - uses default if not provided) */
  createRenderer?: () => InterNoteLinkRenderer;
  /** Callback when a link is clicked */
  onLinkClick?: (noteId: string, headingId?: string) => void;
  /** Callback when a link is double-clicked */
  onLinkDoubleClick?: (noteId: string, headingId?: string) => void;
  /** Callback to get the current note ID for same-note heading autocomplete */
  getCurrentNoteId?: () => string | null;
}

// ============================================================================
// Caches (module-level state)
// ============================================================================

// Cache for note titles to avoid excessive lookups
const noteTitleCache = new Map<string, string>();

// Cache for broken link status (note doesn't exist or is deleted)
const brokenLinkCache = new Set<string>();

// Cache for heading text: key is "noteId:headingId", value is heading text
const headingTextCache = new Map<string, string | null>();

// Track pending heading fetches to avoid duplicate requests
const pendingHeadingFetches = new Set<string>();

// Pending note selection for heading mode
let pendingNoteSelection: { noteId: string; noteTitle: string } | null = null;

// Marker used in heading mode to show note title instead of UUID
const HEADING_MODE_MARKER = '→';

// ============================================================================
// Cache Management (exported for external use)
// ============================================================================

/**
 * Clear the pending note selection (called when autocomplete completes or cancels)
 */
export function clearPendingNoteSelection(): void {
  pendingNoteSelection = null;
}

/**
 * Clear the title cache for a specific note ID or all caches
 */
export function clearNoteTitleCache(noteId?: string): void {
  if (noteId) {
    noteTitleCache.delete(noteId);
    brokenLinkCache.delete(noteId);
    for (const key of headingTextCache.keys()) {
      if (key.startsWith(`${noteId}:`)) {
        headingTextCache.delete(key);
      }
    }
  } else {
    noteTitleCache.clear();
    brokenLinkCache.clear();
    headingTextCache.clear();
    pendingHeadingFetches.clear();
  }
}

/**
 * Pre-fetch all note titles into the cache.
 */
export async function prefetchNoteTitles(backend: InterNoteLinkBackend): Promise<void> {
  try {
    const notes = await backend.searchNotes('');
    for (const note of notes) {
      noteTitleCache.set(note.id, note.title);
      brokenLinkCache.delete(note.id);
    }
  } catch (error) {
    console.error('[InterNoteLink] Failed to prefetch note titles:', error);
  }
}

// ============================================================================
// Query Parsing
// ============================================================================

/**
 * Parse the autocomplete query to determine the mode (note or heading).
 */
export function parseAutocompleteQuery(query: string): {
  mode: 'note' | 'heading' | 'sameNoteHeading' | 'pendingHeading';
  noteId?: string;
  noteTitle?: string;
  headingQuery: string;
} {
  // Check if we're in pending heading mode
  const markerIndex = query.lastIndexOf(HEADING_MODE_MARKER);
  if (markerIndex !== -1 && pendingNoteSelection) {
    const headingQuery = query.substring(markerIndex + 1);
    return {
      mode: 'pendingHeading',
      noteId: pendingNoteSelection.noteId,
      noteTitle: pendingNoteSelection.noteTitle,
      headingQuery,
    };
  }

  // Check if query contains # to indicate heading mode
  const hashIndex = query.indexOf('#');

  if (hashIndex === -1) {
    return { mode: 'note', headingQuery: query };
  }

  const beforeHash = query.substring(0, hashIndex);
  const afterHash = query.substring(hashIndex + 1);

  // If query starts with # (no note specified), it's same-note heading mode
  if (!beforeHash) {
    return { mode: 'sameNoteHeading', headingQuery: afterHash };
  }

  // Check if the part before # is a valid note ID (UUID or Base32)
  if (isFullUuid(beforeHash) || isCompactUuid(beforeHash) || isValidBase32Id(beforeHash)) {
    return { mode: 'heading', noteId: beforeHash, headingQuery: afterHash };
  }

  return { mode: 'note', headingQuery: query };
}

// ============================================================================
// Link Finding Utilities
// ============================================================================

/**
 * Custom find suggestion match function for [[ trigger
 */
export function findDoubleBracketMatch($position: ResolvedPos): SuggestionMatch {
  const textFrom = $position.start();
  const textTo = $position.pos;
  const text = $position.doc.textBetween(textFrom, textTo, '\0', '\0');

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
}

/**
 * Find a complete [[uuid]] or [[uuid#heading]] link ending exactly at the given position
 */
export function findLinkEndingAt(doc: PMNode, pos: number): { from: number; to: number } | null {
  const $pos = doc.resolve(pos);
  const parentStart = $pos.start();
  const textBefore = doc.textBetween(parentStart, pos, '\0', '\0');

  const regex = new RegExp(LINK_WITH_HEADING_PATTERN.source + '$', 'i');
  const match = regex.exec(textBefore);

  if (!match) {
    return null;
  }

  return { from: parentStart + match.index, to: pos };
}

/**
 * Find a complete [[uuid]] or [[uuid#heading]] link starting exactly at the given position
 */
export function findLinkStartingAt(doc: PMNode, pos: number): { from: number; to: number } | null {
  const $pos = doc.resolve(pos);
  const parentEnd = $pos.end();
  const textAfter = doc.textBetween(pos, parentEnd, '\0', '\0');

  const regex = new RegExp('^' + LINK_WITH_HEADING_PATTERN.source, 'i');
  const match = regex.exec(textAfter);

  if (!match) {
    return null;
  }

  return { from: pos, to: pos + match[0].length };
}

// ============================================================================
// Default HTML Renderer (for iOS and fallback)
// ============================================================================

let suggestionPopup: HTMLElement | null = null;
let suggestionItems: SuggestionItem[] = [];
let selectedIndex = 0;
let currentSuggestionProps: SuggestionProps<SuggestionItem> | null = null;

function createDefaultPopup(): HTMLElement {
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
  `;
  document.body.appendChild(popup);
  suggestionPopup = popup;
  return popup;
}

function positionDefaultPopup(clientRect: (() => DOMRect | null) | null): void {
  if (!suggestionPopup || !clientRect) return;

  const rect = clientRect();
  if (!rect) return;

  const popupHeight = suggestionPopup.offsetHeight || 200;
  const spaceBelow = window.innerHeight - rect.bottom;
  const showAbove = spaceBelow < popupHeight && rect.top > popupHeight;

  suggestionPopup.style.left = `${rect.left}px`;
  if (showAbove) {
    suggestionPopup.style.top = `${rect.top - popupHeight - 8}px`;
  } else {
    suggestionPopup.style.top = `${rect.bottom + 8}px`;
  }
}

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function renderDefaultItems(): void {
  if (!suggestionPopup) return;

  if (suggestionItems.length === 0) {
    suggestionPopup.innerHTML = `
      <div style="padding: 12px 16px; color: var(--placeholder-color, #999); font-size: 14px;">
        No matching notes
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
      }
      return '';
    })
    .join('');

  // Add click handlers
  suggestionPopup.querySelectorAll('.suggestion-item').forEach((el) => {
    el.addEventListener('click', (e) => {
      const index = parseInt((e.currentTarget as HTMLElement).dataset.index || '0', 10);
      selectDefaultItem(index);
    });
  });
}

function selectDefaultItem(index: number): void {
  const item = suggestionItems[index];
  if (!item || !currentSuggestionProps) return;

  currentSuggestionProps.command(item);
}

function hideDefaultPopup(): void {
  if (suggestionPopup) {
    suggestionPopup.remove();
    suggestionPopup = null;
  }
  suggestionItems = [];
  selectedIndex = 0;
  currentSuggestionProps = null;
  pendingNoteSelection = null;
}

/**
 * Create the default HTML-based renderer
 */
export function createDefaultRenderer(): InterNoteLinkRenderer {
  return {
    onStart: (props) => {
      currentSuggestionProps = props;
      suggestionItems = props.items ?? [];
      selectedIndex = 0;
      createDefaultPopup();
      positionDefaultPopup(props.clientRect);
      renderDefaultItems();
    },
    onUpdate: (props) => {
      currentSuggestionProps = props;
      suggestionItems = props.items ?? [];
      selectedIndex = 0;
      positionDefaultPopup(props.clientRect);
      renderDefaultItems();
    },
    onKeyDown: (props) => {
      if (props.event.key === 'Escape') {
        hideDefaultPopup();
        pendingNoteSelection = null;
        return true;
      }
      if (props.event.key === 'ArrowDown') {
        selectedIndex = (selectedIndex + 1) % Math.max(1, suggestionItems.length);
        renderDefaultItems();
        return true;
      }
      if (props.event.key === 'ArrowUp') {
        selectedIndex =
          (selectedIndex - 1 + suggestionItems.length) % Math.max(1, suggestionItems.length);
        renderDefaultItems();
        return true;
      }
      if (props.event.key === 'Enter') {
        selectDefaultItem(selectedIndex);
        return true;
      }
      return false;
    },
    onExit: () => {
      hideDefaultPopup();
    },
  };
}

// ============================================================================
// Decoration Logic
// ============================================================================

// Counter for testing
let decorationRegenerationCount = 0;

export function getDecorationRegenerationCount(): number {
  return decorationRegenerationCount;
}

export function resetDecorationRegenerationCount(): void {
  decorationRegenerationCount = 0;
}

/**
 * Find all inter-note links in the document and create decorations
 */
function findAndDecorateLinks(
  doc: PMNode,
  backend: InterNoteLinkBackend,
  editorView?: EditorView | null,
  getCurrentNoteId?: () => string | null
): DecorationSet {
  decorationRegenerationCount++;
  const decorations: Decoration[] = [];
  const regex = new RegExp(LINK_WITH_HEADING_PATTERN.source, LINK_WITH_HEADING_PATTERN.flags);

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) {
      return;
    }

    const text = node.text;
    let match;

    while ((match = regex.exec(text)) !== null) {
      const from = pos + match.index;
      const to = from + match[0].length;

      const parsed = parseLink(match[0]);
      if (!parsed || (!parsed.noteId && !parsed.headingId)) {
        continue;
      }

      const headingId = parsed.headingId ?? undefined;
      const isSameNoteLink = !parsed.noteId && !!headingId;

      let resolvedNoteId: string | null = parsed.noteId;
      if (isSameNoteLink) {
        resolvedNoteId = getCurrentNoteId?.() ?? null;
      }

      if (!resolvedNoteId) {
        continue;
      }

      const noteId: string = resolvedNoteId;

      // Fetch title if not cached
      if (!noteTitleCache.has(noteId)) {
        noteTitleCache.set(noteId, 'Loading...');
        void fetchNoteTitle(noteId, backend, editorView);
      }

      // Fetch heading text if needed
      const headingCacheKey = headingId ? `${noteId}:${headingId}` : null;
      if (headingId && headingCacheKey && !headingTextCache.has(headingCacheKey)) {
        void fetchHeadingText(noteId, headingId, backend, editorView);
      }

      // Capture values for closures
      const capturedNoteId = noteId;
      const capturedIsSameNoteLink = isSameNoteLink;

      // Create widget decoration
      const widget = Decoration.widget(
        to,
        () => {
          const title = noteTitleCache.get(capturedNoteId) ?? 'Loading...';
          const isNoteBroken = brokenLinkCache.has(capturedNoteId);

          let isHeadingBroken = false;
          if (headingId && headingCacheKey && !isNoteBroken) {
            const headingText = headingTextCache.get(headingCacheKey);
            isHeadingBroken = headingText === null;
          }

          const span = document.createElement('span');
          if (isNoteBroken) {
            span.className = 'inter-note-link-broken';
          } else if (isHeadingBroken) {
            span.className = 'inter-note-link-heading-broken';
          } else {
            span.className = 'inter-note-link';
          }
          span.setAttribute('data-note-id', capturedNoteId);
          if (headingId) {
            span.setAttribute('data-heading-id', headingId);
          }
          if (capturedIsSameNoteLink) {
            span.setAttribute('data-same-note', 'true');
          }
          span.setAttribute('role', isNoteBroken ? 'text' : 'link');

          // Build display text
          let displayText: string;
          if (capturedIsSameNoteLink) {
            if (headingId && headingCacheKey) {
              const headingText = headingTextCache.get(headingCacheKey);
              if (headingText) {
                displayText = `[[#${headingText}]]`;
              } else if (headingText === null) {
                displayText = '[[#[heading not found]]]';
              } else {
                displayText = '[[#...]]';
              }
            } else {
              displayText = '[[#]]';
            }
          } else {
            displayText = `[[${title}`;
            if (headingId && headingCacheKey) {
              const headingText = headingTextCache.get(headingCacheKey);
              if (headingText) {
                displayText += `#${headingText}`;
              } else if (headingText === null) {
                displayText += '#[heading not found]';
              }
            }
            displayText += ']]';
          }

          span.setAttribute(
            'aria-label',
            isNoteBroken ? `Broken link to ${title}` : `Link to ${title}`
          );
          if (!isNoteBroken) {
            span.setAttribute('tabindex', '0');
          }
          span.textContent = displayText;
          return span;
        },
        { side: -1 }
      );

      // Hide original text
      const hideDecoration = Decoration.inline(from, to, {
        class: 'inter-note-link-hidden',
      });

      decorations.push(hideDecoration, widget);
    }
  });

  return DecorationSet.create(doc, decorations);
}

async function fetchNoteTitle(
  noteId: string,
  backend: InterNoteLinkBackend,
  editorView?: EditorView | null
): Promise<void> {
  try {
    // Fetch note by exact ID (efficient, works for any number of notes)
    const note = await backend.getNoteById(noteId);

    if (note && !note.deleted) {
      noteTitleCache.set(noteId, note.title);
      brokenLinkCache.delete(noteId);
    } else {
      noteTitleCache.set(noteId, '[Note not found]');
      brokenLinkCache.add(noteId);
    }

    if (editorView) {
      const tr = editorView.state.tr.setMeta('forceDecoration', true);
      editorView.dispatch(tr);
    }
  } catch (error) {
    console.error('[InterNoteLink] Failed to fetch note title:', error);
    noteTitleCache.set(noteId, '[Note not found]');
    brokenLinkCache.add(noteId);
  }
}

async function fetchHeadingText(
  noteId: string,
  headingId: string,
  backend: InterNoteLinkBackend,
  editorView?: EditorView | null
): Promise<void> {
  const cacheKey = `${noteId}:${headingId}`;

  if (pendingHeadingFetches.has(cacheKey)) {
    return;
  }

  pendingHeadingFetches.add(cacheKey);

  try {
    const headings = await backend.getHeadingsForNote(noteId);
    const heading = headings.find((h) => h.id === headingId);

    if (heading) {
      headingTextCache.set(cacheKey, heading.text);
    } else {
      headingTextCache.set(cacheKey, null);
    }

    if (editorView) {
      const tr = editorView.state.tr.setMeta('forceDecoration', true);
      editorView.dispatch(tr);
    }
  } catch (error) {
    console.error('[InterNoteLink] Failed to fetch heading text:', error);
    headingTextCache.set(cacheKey, null);
  } finally {
    pendingHeadingFetches.delete(cacheKey);
  }
}

// ============================================================================
// The Extension
// ============================================================================

export const InterNoteLink = Extension.create<InterNoteLinkOptions>({
  name: 'interNoteLink',

  addOptions() {
    return {
      HTMLAttributes: {},
      backend: {
        searchNotes: async () => [],
        getHeadingsForNote: async () => [],
        getNoteById: async () => null,
      },
      createRenderer: undefined,
      onLinkClick: undefined,
      onLinkDoubleClick: undefined,
      getCurrentNoteId: undefined,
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

        const pos = selection.from;
        const linkRange = findLinkEndingAt(state.doc, pos);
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

        const pos = selection.from;
        const linkRange = findLinkStartingAt(state.doc, pos);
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

      'Shift-ArrowLeft': () => {
        const { state, view } = this.editor;
        const { selection } = state;

        const headPos = selection.$head.pos;
        const linkRange = findLinkEndingAt(state.doc, headPos);
        if (!linkRange) {
          return false;
        }

        const anchor = selection.$anchor.pos;
        const newHead = linkRange.from;
        const newFrom = Math.min(anchor, newHead);
        const newTo = Math.max(anchor, newHead);

        const tr = state.tr.setSelection(TextSelection.create(state.doc, newFrom, newTo));
        view.dispatch(tr);
        return true;
      },

      ArrowLeft: () => {
        const { state, view } = this.editor;
        const { selection } = state;

        if (!selection.empty) {
          return false;
        }

        const pos = selection.from;
        const linkRange = findLinkEndingAt(state.doc, pos);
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

        const pos = selection.from;
        const linkRange = findLinkStartingAt(state.doc, pos);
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
    const backend = this.options.backend;
    const onLinkClick = this.options.onLinkClick;
    const onLinkDoubleClick = this.options.onLinkDoubleClick;
    const getCurrentNoteId = this.options.getCurrentNoteId;
    const createRenderer = this.options.createRenderer ?? createDefaultRenderer;

    let editorView: EditorView | null = null;
    let clickTimeout: ReturnType<typeof setTimeout> | null = null;

    // Create suggestion config
    const suggestionConfig: Partial<SuggestionOptions<SuggestionItem>> = {
      findSuggestionMatch: ({ $position }) => findDoubleBracketMatch($position),
      pluginKey: new PluginKey('interNoteLinkSuggestion'),

      command: ({ editor, range, props }) => {
        const item = props as SuggestionItem;

        if (item.type === 'note') {
          void (async () => {
            try {
              const headings = await backend.getHeadingsForNote(item.id);

              if (headings.length <= 1) {
                pendingNoteSelection = null;
                editor
                  .chain()
                  .focus()
                  .deleteRange({ from: range.from, to: range.to })
                  .insertContent(`[[${item.id}|${item.title}]]`)
                  .run();
              } else {
                pendingNoteSelection = { noteId: item.id, noteTitle: item.title };
                noteTitleCache.set(item.id, item.title);
                editor
                  .chain()
                  .focus()
                  .deleteRange({ from: range.from, to: range.to })
                  .insertContent(`[[${item.title} ${HEADING_MODE_MARKER}`)
                  .run();
              }
            } catch (error) {
              console.error('[InterNoteLink] Failed to fetch headings:', error);
              pendingNoteSelection = null;
              editor
                .chain()
                .focus()
                .deleteRange({ from: range.from, to: range.to })
                .insertContent(`[[${item.id}|${item.title}]]`)
                .run();
            }
          })();
        } else if (item.type === 'heading') {
          const originalText = editor.state.doc.textBetween(range.from, range.to, '\0', '\0');
          const isSameNoteHeading = originalText.startsWith('[[#');
          const noteId = pendingNoteSelection?.noteId ?? item.noteId;
          pendingNoteSelection = null;

          if (isSameNoteHeading) {
            editor
              .chain()
              .focus()
              .deleteRange({ from: range.from, to: range.to })
              .insertContent(`[[#${item.id}|${item.text}]]`)
              .run();
          } else {
            editor
              .chain()
              .focus()
              .deleteRange({ from: range.from, to: range.to })
              .insertContent(`[[${noteId}#${item.id}|${item.noteTitle}]]`)
              .run();
          }
        } else {
          const noteId = pendingNoteSelection?.noteId ?? item.id;
          const noteTitle =
            pendingNoteSelection?.noteTitle ?? (item as EntireNoteSuggestionItem).noteTitle;
          pendingNoteSelection = null;

          editor
            .chain()
            .focus()
            .deleteRange({ from: range.from, to: range.to })
            .insertContent(`[[${noteId}|${noteTitle}]]`)
            .run();
        }
      },

      items: async ({ query, editor }) => {
        try {
          const parsed = parseAutocompleteQuery(query);

          if (parsed.mode === 'sameNoteHeading') {
            const interNoteLinkExt = editor.extensionManager.extensions.find(
              (ext) => ext.name === 'interNoteLink'
            );
            const options = interNoteLinkExt?.options as InterNoteLinkOptions | undefined;
            const currentNoteId = options?.getCurrentNoteId?.();

            if (!currentNoteId) {
              return [];
            }

            const headings = await backend.getHeadingsForNote(currentNoteId);
            const noteTitle = noteTitleCache.get(currentNoteId) ?? 'This note';

            const filteredHeadings = parsed.headingQuery
              ? headings.filter((h) =>
                  h.text.toLowerCase().includes(parsed.headingQuery.toLowerCase())
                )
              : headings;

            return filteredHeadings.slice(0, 10).map(
              (h): HeadingSuggestionItem => ({
                type: 'heading',
                id: h.id,
                text: h.text,
                level: h.level,
                noteId: currentNoteId,
                noteTitle,
              })
            );
          } else if (parsed.mode === 'pendingHeading' && parsed.noteId) {
            const headings = await backend.getHeadingsForNote(parsed.noteId);
            const noteTitle = parsed.noteTitle ?? noteTitleCache.get(parsed.noteId) ?? 'Note';
            const targetNoteId = parsed.noteId;

            const filteredHeadings = parsed.headingQuery
              ? headings.filter((h) =>
                  h.text.toLowerCase().includes(parsed.headingQuery.toLowerCase())
                )
              : headings;

            const result: SuggestionItem[] = [{ type: 'entireNote', id: targetNoteId, noteTitle }];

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
          } else if (parsed.mode === 'heading' && parsed.noteId) {
            const headings = await backend.getHeadingsForNote(parsed.noteId);
            const noteTitle = noteTitleCache.get(parsed.noteId) ?? 'Note';
            const targetNoteId = parsed.noteId;

            const filteredHeadings = parsed.headingQuery
              ? headings.filter((h) =>
                  h.text.toLowerCase().includes(parsed.headingQuery.toLowerCase())
                )
              : headings;

            const result: SuggestionItem[] = [{ type: 'entireNote', id: targetNoteId, noteTitle }];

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
          } else {
            const notes = await backend.searchNotes(query);
            return notes.slice(0, 10);
          }
        } catch (error) {
          console.error('[InterNoteLink] Failed to fetch items:', error);
          return [];
        }
      },

      render: () => {
        const renderer = createRenderer();
        return {
          onStart: (props) => renderer.onStart(props),
          onUpdate: (props) => renderer.onUpdate(props),
          onKeyDown: (props) => renderer.onKeyDown(props),
          onExit: () => {
            renderer.onExit();
            pendingNoteSelection = null;
          },
        };
      },
    };

    return [
      // Decoration plugin
      new Plugin({
        key: new PluginKey('interNoteLink'),
        state: {
          init(_, { doc }) {
            return findAndDecorateLinks(doc, backend, editorView, getCurrentNoteId);
          },
          apply(transaction, oldState) {
            if (transaction.getMeta('forceDecoration')) {
              return findAndDecorateLinks(transaction.doc, backend, editorView, getCurrentNoteId);
            }
            if (!transaction.docChanged) {
              return oldState;
            }
            return findAndDecorateLinks(transaction.doc, backend, editorView, getCurrentNoteId);
          },
        },
        view(view) {
          editorView = view;
          return {
            destroy() {
              editorView = null;
            },
          };
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
          handleClick(_view, _pos, event) {
            const target = event.target as HTMLElement;
            if (!target.classList.contains('inter-note-link')) {
              return false;
            }

            const noteId = target.getAttribute('data-note-id');
            if (!noteId) {
              return false;
            }

            const headingId = target.getAttribute('data-heading-id') ?? undefined;

            if (clickTimeout) {
              clearTimeout(clickTimeout);
              clickTimeout = null;
            }

            if (onLinkClick) {
              clickTimeout = setTimeout(() => {
                onLinkClick(noteId, headingId);
                clickTimeout = null;
              }, 300);
            }

            return true;
          },
          handleDoubleClick(_view, _pos, event) {
            const target = event.target as HTMLElement;
            if (!target.classList.contains('inter-note-link')) {
              return false;
            }

            const noteId = target.getAttribute('data-note-id');
            if (!noteId) {
              return false;
            }

            const headingId = target.getAttribute('data-heading-id') ?? undefined;

            if (clickTimeout) {
              clearTimeout(clickTimeout);
              clickTimeout = null;
            }

            if (onLinkDoubleClick) {
              onLinkDoubleClick(noteId, headingId);
            }

            return true;
          },
        },
      }),
      // Suggestion plugin
      Suggestion({
        editor: this.editor,
        ...suggestionConfig,
      }),
    ];
  },
});
