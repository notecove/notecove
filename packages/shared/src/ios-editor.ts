/**
 * iOS Editor Bridge
 *
 * Standalone TipTap editor for iOS WKWebView.
 * Communicates with Swift via webkit.messageHandlers.
 */

import { Editor, Node, Mark, mergeAttributes, Extension } from '@tiptap/core';
import { Node as ProseMirrorNode, ResolvedPos, Mark as ProseMirrorMark } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { StarterKit } from '@tiptap/starter-kit';
import { Underline } from '@tiptap/extension-underline';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { Link } from '@tiptap/extension-link';
import { Placeholder } from '@tiptap/extension-placeholder';
import { Collaboration } from '@tiptap/extension-collaboration';
import Suggestion from '@tiptap/suggestion';
import type { SuggestionOptions, SuggestionProps } from '@tiptap/suggestion';
import * as Y from 'yjs';
import { extractTitleFromDoc } from './crdt/title-extractor.js';
import { LINK_WITH_HEADING_PATTERN } from './utils/link-extractor.js';
import { normalizeNoteId } from './utils/id-utils.js';
import { CollapsibleHeading } from './extensions/ios-collapsible-heading.js';
import { CollapseDecorations } from './extensions/ios-collapse-decorations.js';
import {
  getEmojiRegistry,
  handleEmojiImageError,
  loadUnicodeEmojis,
  loadBlobEmojis,
  type EmojiPack,
} from './emojis/index.js';
import {
  getDateKeywords,
  resolveDateKeyword,
  DATE_PATTERN,
  findDateMatches,
  type DateKeywordItem,
} from './mention-utils.js';

/**
 * Inter-Note Link Extension for iOS
 *
 * A simplified version of the desktop InterNoteLink extension.
 * Parses [[note-id]] patterns and makes them clickable.
 * On click, sends a message to Swift for navigation.
 *
 * Supports three note ID formats:
 * - Full UUID: 36 chars (e.g., 550e8400-e29b-41d4-a716-446655440000)
 * - Base32 ID: 26 chars (e.g., 7zjn42r72k7cgzy589m7jy7f7f)
 * - Compact UUID: 22 chars (e.g., VQ6EAOKbQdSnFkRmVUQAAA)
 *
 * Supports: [[note-id]], [[note-id#heading-id]], [[#heading-id]]
 * Heading IDs: h_XXXXXXXX format (8 base64url chars after prefix)
 *
 * Uses shared LINK_WITH_HEADING_PATTERN from link-extractor for consistency with desktop.
 */

// Cache for note titles (populated by Swift)
const noteTitleCache = new Map<string, string>();
const brokenLinkCache = new Set<string>();

// Cache for heading text: key is "noteId:headingId", value is heading text (null if not found)
const headingTextCache = new Map<string, string | null>();
// Track pending heading fetches to avoid duplicate requests
const pendingHeadingFetches = new Set<string>();

/**
 * Update the title cache for a note (called from Swift)
 */
function setNoteTitle(noteId: string, title: string, isBroken: boolean = false): void {
  noteTitleCache.set(noteId, title);
  if (isBroken) {
    brokenLinkCache.add(noteId);
  } else {
    brokenLinkCache.delete(noteId);
  }
}

/**
 * Update the heading text cache (called from Swift)
 * @param noteId - The note containing the heading
 * @param headingId - The heading ID (h_XXXXXXXX format)
 * @param text - The heading text, or null if heading not found
 */
function setHeadingText(noteId: string, headingId: string, text: string | null): void {
  const cacheKey = `${noteId}:${headingId}`;
  headingTextCache.set(cacheKey, text);
  pendingHeadingFetches.delete(cacheKey);
}

/**
 * Clear title caches (called when switching notes or on demand)
 */
function clearNoteTitleCache(): void {
  noteTitleCache.clear();
  brokenLinkCache.clear();
  headingTextCache.clear();
  pendingHeadingFetches.clear();
}

/**
 * Find a complete [[uuid]] or [[uuid#heading]] link ending exactly at the given position
 * Used for Backspace handling to select the entire link
 */
function findLinkEndingAt(doc: ProseMirrorNode, pos: number): { from: number; to: number } | null {
  const $pos = doc.resolve(pos);
  const parentStart = $pos.start();
  const textBefore = doc.textBetween(parentStart, pos, '\0', '\0');

  // Pattern must end exactly at cursor position
  const regex = new RegExp(LINK_WITH_HEADING_PATTERN.source + '$', 'i');
  const match = regex.exec(textBefore);

  if (!match) {
    return null;
  }

  return { from: parentStart + match.index, to: pos };
}

/**
 * Find a complete [[uuid]] or [[uuid#heading]] link starting exactly at the given position
 * Used for Delete and ArrowRight handling
 */
function findLinkStartingAt(
  doc: ProseMirrorNode,
  pos: number
): { from: number; to: number } | null {
  const $pos = doc.resolve(pos);
  const parentEnd = $pos.end();
  const textAfter = doc.textBetween(pos, parentEnd, '\0', '\0');

  // Pattern must start exactly at cursor position
  const regex = new RegExp('^' + LINK_WITH_HEADING_PATTERN.source, 'i');
  const match = regex.exec(textAfter);

  if (!match) {
    return null;
  }

  return { from: pos, to: pos + match[0].length };
}

/**
 * iOS Inter-Note Link Extension
 */
const iOSInterNoteLink = Extension.create({
  name: 'iOSInterNoteLink',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('iOSInterNoteLink'),
        state: {
          init(_, { doc }) {
            return findAndDecorateLinks(doc);
          },
          apply(transaction, oldState) {
            if (transaction.docChanged || transaction.getMeta('forceDecoration')) {
              return findAndDecorateLinks(transaction.doc);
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

            // Walk up the DOM to find the .inter-note-link element
            // (in case user clicked on text inside the span)
            let linkElement: HTMLElement | null = null;
            let currentElement: HTMLElement | null = target;
            let depth = 0;
            while (currentElement && depth < 5) {
              if (currentElement.classList.contains('inter-note-link')) {
                linkElement = currentElement;
                break;
              }
              currentElement = currentElement.parentElement;
              depth++;
            }

            if (!linkElement) {
              return false;
            }

            const noteId = linkElement.getAttribute('data-note-id');
            const headingId = linkElement.getAttribute('data-heading-id');

            // Must have at least noteId or headingId
            if (!noteId && !headingId) {
              return false;
            }

            // Check if broken (only applies to note links)
            if (noteId && brokenLinkCache.has(noteId)) {
              // Don't navigate to broken links
              return true;
            }

            // Send message to Swift for navigation
            // headingId-only links mean same-note heading navigation
            postToSwift('noteLink', { noteId, headingId });
            return true;
          },
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      // Backspace: Select link if cursor is at end of link
      Backspace: () => {
        const { state, view } = this.editor;
        const { selection } = state;

        // Only handle collapsed selections (cursor, no range)
        if (!selection.empty) {
          return false;
        }

        const pos = selection.from;
        const linkRange = findLinkEndingAt(state.doc, pos);
        if (!linkRange) {
          return false;
        }

        // If link is already selected, let default behavior delete it
        if (selection.from === linkRange.from && selection.to === linkRange.to) {
          return false;
        }

        // Select the link
        const tr = state.tr.setSelection(
          TextSelection.create(state.doc, linkRange.from, linkRange.to)
        );
        view.dispatch(tr);
        return true;
      },

      // Delete: Select link if cursor is at start of link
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

      // ArrowLeft: Skip over link when moving left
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

      // ArrowRight: Skip over link when moving right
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
});

/**
 * Hashtag Extension for iOS
 *
 * Styles #hashtag patterns in the editor with a distinctive appearance.
 * Uses ProseMirror decorations to style without modifying document structure.
 */

// Hashtag pattern: # followed by a letter, then letters/numbers/underscores
const HASHTAG_PATTERN = /#[a-zA-Z][a-zA-Z0-9_]*/g;
const MAX_TAG_LENGTH = 50;

// Heading ID pattern (h_XXXXXXXX format) to exclude from hashtags
const HEADING_ID_PATTERN = /^h_[A-Za-z0-9_-]{8}$/;

/**
 * Check if a tag looks like a heading ID
 */
function isValidHeadingId(tag: string): boolean {
  return HEADING_ID_PATTERN.test(tag);
}

/**
 * Find all hashtags in the document and create decorations
 */
function findHashtags(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  const regex = new RegExp(HASHTAG_PATTERN.source, HASHTAG_PATTERN.flags);

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) {
      return;
    }

    // Skip text nodes inside links (URL fragments should not be hashtags)
    const hasLinkMark = node.marks.some((mark) => mark.type.name === 'link');
    if (hasLinkMark) {
      return;
    }

    const text = node.text;
    let match;

    while ((match = regex.exec(text)) !== null) {
      const from = pos + match.index;
      const to = from + match[0].length;

      // Get the tag without the # prefix
      const tagWithoutHash = match[0].slice(1);

      // Skip if this looks like a heading ID
      if (isValidHeadingId(tagWithoutHash)) {
        continue;
      }

      let tag = tagWithoutHash.toLowerCase();
      if (tag.length > MAX_TAG_LENGTH) {
        tag = tag.slice(0, MAX_TAG_LENGTH);
      }

      decorations.push(
        Decoration.inline(from, to, {
          class: 'hashtag',
          'data-tag': tag,
        })
      );
    }
  });

  return DecorationSet.create(doc, decorations);
}

const iOSHashtag = Extension.create({
  name: 'iOSHashtag',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('iOSHashtag'),
        state: {
          init(_, { doc }) {
            return findHashtags(doc);
          },
          apply(transaction, oldState) {
            if (transaction.docChanged) {
              return findHashtags(transaction.doc);
            }
            return oldState.map(transaction.mapping, transaction.doc);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});

/**
 * Link Autocomplete Extension for iOS
 *
 * Desktop-style autocomplete using TipTap Suggestion with an in-editor popup.
 * Features:
 * - Triggers on [[ pattern
 * - Shows notes/headings in a dropdown
 * - Two-step flow: note selection → heading selection (if note has headings)
 * - Keyboard navigation (arrow keys, enter, escape)
 */

// Types for suggestion items (matching desktop)
interface NoteSuggestionItem {
  type: 'note';
  id: string;
  title: string;
  preview?: string;
}

interface HeadingSuggestionItem {
  type: 'heading';
  id: string; // heading ID (h_XXXXXXXX)
  text: string;
  level: number;
  noteId: string;
  noteTitle: string;
}

interface EntireNoteSuggestionItem {
  type: 'entireNote';
  id: string;
  noteTitle: string;
}

type SuggestionItem = NoteSuggestionItem | HeadingSuggestionItem | EntireNoteSuggestionItem;

// State for autocomplete
let suggestionPopup: HTMLElement | null = null;
let suggestionItems: SuggestionItem[] = [];
let selectedIndex = 0;
let currentQuery = '';
let pendingNoteSelection: { noteId: string; noteTitle: string } | null = null;
let suggestionProps: SuggestionProps<SuggestionItem> | null = null;

// Marker for heading mode (shows note title instead of ID)
const HEADING_MODE_MARKER = '→';

// Promise-based Swift request system
// Maps request IDs to their resolve/reject functions
type HeadingInfo = { id: string; text: string; level: number };
const pendingSwiftRequests = new Map<
  string,
  {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }
>();
let swiftRequestId = 0;

/**
 * Make a request to Swift and return a promise that resolves with the response
 */
function swiftRequest<T>(action: string, params: Record<string, unknown>): Promise<T> {
  const requestId = `req_${++swiftRequestId}`;
  return new Promise((resolve, reject) => {
    pendingSwiftRequests.set(requestId, {
      resolve: resolve as (value: unknown) => void,
      reject,
    });
    postToSwift(action, { ...params, requestId });

    // Timeout after 5 seconds
    setTimeout(() => {
      if (pendingSwiftRequests.has(requestId)) {
        pendingSwiftRequests.delete(requestId);
        reject(new Error(`Swift request ${action} timed out`));
      }
    }, 5000);
  });
}

/**
 * Resolve a pending Swift request (called from Swift via NoteCoveEditor)
 */
function resolveSwiftRequest(requestId: string, result: unknown): void {
  const pending = pendingSwiftRequests.get(requestId);
  if (pending) {
    pendingSwiftRequests.delete(requestId);
    pending.resolve(result);
  }
}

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
 * Parse query to determine mode (note search vs heading search)
 */
function parseAutocompleteQuery(query: string): {
  mode: 'note' | 'heading' | 'sameNoteHeading' | 'pendingHeading';
  noteId?: string;
  noteTitle?: string;
  headingQuery: string;
} {
  // Check for pending heading mode (user selected note, now picking heading)
  const markerIndex = query.indexOf(HEADING_MODE_MARKER);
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
  // Formats: Full UUID (36 chars), Base32 ID (26 chars), Compact UUID (22 chars)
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
  `;
  document.body.appendChild(popup);
  suggestionPopup = popup;
  return popup;
}

/**
 * Position popup near the cursor
 */
function positionPopup(clientRect: (() => DOMRect | null) | null) {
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
    suggestionPopup.innerHTML = `
      <div style="padding: 12px 16px; color: var(--placeholder-color, #999); font-size: 14px;">
        ${currentQuery ? 'No matching notes' : 'Type to search notes...'}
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
      selectItem(index);
    });
  });
}

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Handle item selection - matching desktop InterNoteLink.ts command callback
 */
function handleItemSelect(
  editor: Editor,
  range: { from: number; to: number },
  item: SuggestionItem
): void {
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
            .insertContent(`[[${item.id}]]`)
            .run();
        } else {
          // Multiple headings - enter heading mode with title displayed
          pendingNoteSelection = { noteId: item.id, noteTitle: item.title };
          // Cache the title for later use
          noteTitleCache.set(item.id, item.title);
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
          .insertContent(`[[${item.id}]]`)
          .run();
      }
    })();
  } else if (item.type === 'heading') {
    // Heading selected: complete the link with heading-id]]
    // Check if this is a same-note heading by looking at the original text
    const originalText = editor.state.doc.textBetween(range.from, range.to, '\0', '\0');
    const isSameNoteHeading = originalText.startsWith('[[#');

    // Get the note ID - either from pending selection or from the item
    const noteId = pendingNoteSelection?.noteId ?? item.noteId;
    pendingNoteSelection = null;

    // IMPORTANT: If linking to a heading in the current note, always use [[#heading]] format
    // even if the user selected the current note from autocomplete (not typed [[#)
    const isLinkingToCurrentNote = noteId === currentNoteId;

    if (isSameNoteHeading || isLinkingToCurrentNote) {
      // Same-note heading: use [[#heading-id]] format
      editor
        .chain()
        .focus()
        .deleteRange({ from: range.from, to: range.to })
        .insertContent(`[[#${item.id}]]`)
        .run();
    } else {
      // Cross-note heading: use [[note-id#heading-id]] format
      editor
        .chain()
        .focus()
        .deleteRange({ from: range.from, to: range.to })
        .insertContent(`[[${noteId}#${item.id}]]`)
        .run();
    }
  } else {
    // "Link to entire note" selected
    // Get the note ID from pending selection or from the item
    const noteId = pendingNoteSelection?.noteId ?? item.id;
    pendingNoteSelection = null;

    editor
      .chain()
      .focus()
      .deleteRange({ from: range.from, to: range.to })
      .insertContent(`[[${noteId}]]`)
      .run();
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

        if (parsed.mode === 'sameNoteHeading') {
          // Same-note heading mode: fetch headings for the current note
          if (!currentNoteId) {
            console.warn('[iOSLinkAutocomplete] No current note ID for same-note heading');
            return [];
          }

          const headings = await getHeadingsForNote(currentNoteId);
          const noteTitle = noteTitleCache.get(currentNoteId) ?? 'This note';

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
          const noteTitle = parsed.noteTitle ?? noteTitleCache.get(parsed.noteId) ?? 'Note';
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
          hidePopup();
        },
      };
    },
  };
}

/**
 * =============================================================================
 * iOS @Mention Extension
 * =============================================================================
 * Provides @ mention autocomplete for date keywords and user mentions.
 */

/**
 * Mention user item for suggestions
 */
interface MentionUserItem {
  type: 'user';
  profileId: string;
  handle: string;
  displayName: string;
  isSelf: boolean;
}

/**
 * Combined mention item type (date or user)
 */
type MentionItem = DateKeywordItem | MentionUserItem;

// State for @mention suggestion popup
let atMentionPopup: HTMLElement | null = null;
let atMentionItems: MentionItem[] = [];
let atMentionSelectedIndex = 0;
let atMentionProps: SuggestionProps<MentionItem> | null = null;

// Date picker request tracking
let datePickerRequestCounter = 0;
const datePickerCallbacks = new Map<string, { editor: any; position: number }>();

// getMentionUsers request tracking
let mentionUsersRequestCounter = 0;
const mentionUsersCallbacks = new Map<string, (users: MentionUserItem[]) => void>();

/**
 * Find @ trigger for mentions
 */
function findAtMentionMatch(config: { $position: ResolvedPos }): {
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

    // Match @ followed by optional word characters at the end
    // This will match: @, @tod, @today, etc.
    const match = text.match(/@(\w*)$/);
    if (!match) {
      return null;
    }

    // Calculate absolute positions
    const from = textFrom + (match.index ?? 0);
    const to = from + match[0].length;

    return {
      range: { from, to },
      query: match[1] ?? '',
      text: match[0],
    };
  } catch (error) {
    console.error('[iOSAtMention] Error in findAtMentionMatch:', error);
    return null;
  }
}

/**
 * Create and show the @mention popup
 */
function createAtMentionPopup(): HTMLElement {
  if (atMentionPopup) {
    return atMentionPopup;
  }

  const popup = document.createElement('div');
  popup.className = 'at-suggestion-popup';
  document.body.appendChild(popup);
  atMentionPopup = popup;
  return popup;
}

/**
 * Position @mention popup near the cursor
 */
function positionAtMentionPopup(clientRect: (() => DOMRect | null) | null) {
  if (!atMentionPopup || !clientRect) return;

  const rect = clientRect();
  if (!rect) return;

  // Position below the cursor
  atMentionPopup.style.left = `${rect.left}px`;
  atMentionPopup.style.top = `${rect.bottom + 4}px`;

  // Adjust if off-screen
  const popupRect = atMentionPopup.getBoundingClientRect();
  if (popupRect.right > window.innerWidth) {
    atMentionPopup.style.left = `${window.innerWidth - popupRect.width - 8}px`;
  }
  if (popupRect.bottom > window.innerHeight) {
    atMentionPopup.style.top = `${rect.top - popupRect.height - 4}px`;
  }
}

/**
 * Render @mention items in the popup
 */
function renderAtMentionItems() {
  if (!atMentionPopup) return;

  atMentionPopup.innerHTML = '';

  if (atMentionItems.length === 0) {
    atMentionPopup.innerHTML = '<div style="padding: 8px 12px; color: #666;">No matches</div>';
    return;
  }

  // Separate items by type
  const dateItems = atMentionItems.filter((item): item is DateKeywordItem => item.type === 'date');
  const userItems = atMentionItems.filter((item): item is MentionUserItem => item.type === 'user');

  let currentIndex = 0;

  // Render date items if any
  if (dateItems.length > 0) {
    const dateHeader = document.createElement('div');
    dateHeader.className = 'at-suggestion-section-header';
    dateHeader.textContent = 'Dates';
    atMentionPopup.appendChild(dateHeader);

    dateItems.forEach((item) => {
      const index = currentIndex++;
      const itemEl = document.createElement('div');
      itemEl.className = 'at-suggestion-item';
      if (index === atMentionSelectedIndex) {
        itemEl.classList.add('selected');
      }

      // Create content structure
      const content = document.createElement('div');
      content.style.cssText = 'flex: 1; display: flex; flex-direction: column;';

      const label = document.createElement('div');
      label.style.cssText = 'font-weight: 500;';
      label.textContent = item.label;

      const description = document.createElement('div');
      description.style.cssText = 'font-size: 12px; color: #666;';
      description.textContent = item.description;

      content.appendChild(label);
      content.appendChild(description);
      itemEl.appendChild(content);

      // Click handler
      itemEl.addEventListener('click', () => {
        selectAtMentionItem(index);
      });

      atMentionPopup!.appendChild(itemEl);
    });
  }

  // Render user items if any
  if (userItems.length > 0) {
    const userHeader = document.createElement('div');
    userHeader.className = 'at-suggestion-section-header';
    userHeader.textContent = 'People';
    atMentionPopup.appendChild(userHeader);

    userItems.forEach((item) => {
      const index = currentIndex++;
      const itemEl = document.createElement('div');
      itemEl.className = 'at-suggestion-item';
      if (index === atMentionSelectedIndex) {
        itemEl.classList.add('selected');
      }

      // Create avatar circle
      const avatar = document.createElement('div');
      avatar.style.cssText = `
        width: 32px;
        height: 32px;
        border-radius: 50%;
        background-color: ${hashStringToColor(item.profileId)};
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 600;
        font-size: 14px;
        flex-shrink: 0;
      `;
      avatar.textContent = item.displayName.charAt(0).toUpperCase();

      // Create content structure
      const content = document.createElement('div');
      content.style.cssText = 'flex: 1; display: flex; flex-direction: column; margin-left: 8px;';

      const displayName = document.createElement('div');
      displayName.style.cssText = 'font-weight: 500;';
      displayName.textContent = item.displayName + (item.isSelf ? ' (you)' : '');

      const handle = document.createElement('div');
      handle.style.cssText = 'font-size: 12px; color: #666;';
      handle.textContent = `@${item.handle}`;

      content.appendChild(displayName);
      content.appendChild(handle);

      itemEl.appendChild(avatar);
      itemEl.appendChild(content);

      // Click handler
      itemEl.addEventListener('click', () => {
        selectAtMentionItem(index);
      });

      atMentionPopup!.appendChild(itemEl);
    });
  } else if (dateItems.length > 0) {
    // Show hint if there are no users but there are dates
    const hint = document.createElement('div');
    hint.style.cssText =
      'padding: 12px; font-size: 12px; color: #666; font-style: italic; text-align: center;';
    hint.textContent = 'Set up your @handle in Settings to mention people';
    atMentionPopup.appendChild(hint);
  }
}

/**
 * Hash a string to a consistent color
 */
function hashStringToColor(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }

  // Generate a vibrant color
  const hue = Math.abs(hash % 360);
  return `hsl(${hue}, 70%, 50%)`;
}

/**
 * Select an @mention item and insert it
 */
function selectAtMentionItem(index: number) {
  const item = atMentionItems[index];
  if (!item || !atMentionProps) return;

  const { editor, range } = atMentionProps;

  if (item.type === 'user') {
    // Handle user mention selection - insert MentionNode
    console.log(
      `[iOSAtMention] User selected: @${item.handle} (${item.displayName}, profileId=${item.profileId})`
    );

    // Delete the @query text
    editor.chain().focus().deleteRange({ from: range.from, to: range.to }).run();

    // Insert the MentionNode
    editor
      .chain()
      .focus()
      .insertMention({
        profileId: item.profileId,
        handle: item.handle,
        displayName: item.displayName,
      })
      .run();

    hideAtMentionPopup();
    return;
  }

  // Handle date keyword selection (item.type === 'date')
  const resolvedDate = resolveDateKeyword((item as DateKeywordItem).id);

  if (resolvedDate) {
    // For today/yesterday/tomorrow: insert the resolved date
    editor
      .chain()
      .focus()
      .deleteRange({ from: range.from, to: range.to })
      .insertContent(resolvedDate)
      .run();
    console.log(`[iOSAtMention] Inserted: ${(item as DateKeywordItem).id} -> ${resolvedDate}`);
  } else if ((item as DateKeywordItem).id === 'date') {
    // For @date: show native date picker
    // Delete the @date text first
    editor.chain().focus().deleteRange({ from: range.from, to: range.to }).run();

    // Get the cursor position after deletion
    const position = range.from;

    // Create a unique request ID
    const requestId = `datepicker_${++datePickerRequestCounter}`;

    // Store the callback
    datePickerCallbacks.set(requestId, { editor, position });

    // Call Swift bridge to show date picker
    postToSwift('showDatePicker', {
      date: null, // No initial date for new date selection
      requestId,
    });

    console.log(`[iOSAtMention] Showing date picker with requestId: ${requestId}`);
  }

  hideAtMentionPopup();
}

/**
 * Hide and cleanup the @mention popup
 */
function hideAtMentionPopup() {
  if (atMentionPopup) {
    atMentionPopup.remove();
    atMentionPopup = null;
  }
  atMentionItems = [];
  atMentionSelectedIndex = 0;
  atMentionProps = null;
}

/**
 * Create the @mention suggestion configuration
 */
function createAtMentionSuggestion(): Partial<SuggestionOptions<MentionItem>> {
  return {
    char: '@',
    allowSpaces: false,
    pluginKey: new PluginKey('atMention'),

    // Custom match function
    findSuggestionMatch: findAtMentionMatch,

    // Items callback - returns date keywords and user mentions
    items: async ({ query }) => {
      console.log(`[iOSAtMention] Query: "${query}"`);

      // Get date keywords
      const dateKeywords = getDateKeywords(query);
      console.log(`[iOSAtMention] Found ${dateKeywords.length} date keywords`);

      // Get user mentions from Swift bridge (skip if not in native environment)
      let userMentions: MentionUserItem[] = [];
      if (window.webkit?.messageHandlers?.noteCove) {
        userMentions = await new Promise<MentionUserItem[]>((resolve) => {
          const requestId = `mentionusers_${++mentionUsersRequestCounter}`;

          // Store the callback
          mentionUsersCallbacks.set(requestId, resolve);

          // Call Swift bridge
          postToSwift('getMentionUsers', { query, requestId });

          // Timeout after 500ms (faster for better UX)
          setTimeout(() => {
            if (mentionUsersCallbacks.has(requestId)) {
              mentionUsersCallbacks.delete(requestId);
              resolve([]);
            }
          }, 500);
        });

        console.log(`[iOSAtMention] Found ${userMentions.length} user mentions`);
      } else {
        console.log(`[iOSAtMention] Skipping user mentions (not in native environment)`);
      }

      // Combine date keywords and user mentions
      const allItems: MentionItem[] = [...dateKeywords, ...userMentions];
      return allItems;
    },

    // Command callback - handles item selection
    command: ({ editor, range, props: item }) => {
      const resolvedDate = resolveDateKeyword(item.id);
      if (resolvedDate) {
        editor
          .chain()
          .focus()
          .deleteRange({ from: range.from, to: range.to })
          .insertContent(resolvedDate)
          .run();
      } else {
        // For @date: insert placeholder
        editor
          .chain()
          .focus()
          .deleteRange({ from: range.from, to: range.to })
          .insertContent('YYYY-MM-DD')
          .run();
      }
    },

    render: () => {
      return {
        onStart: (props) => {
          console.log('[iOSAtMention] onStart');
          atMentionProps = props;
          atMentionItems = props.items ?? [];
          atMentionSelectedIndex = 0;
          createAtMentionPopup();
          positionAtMentionPopup(props.clientRect);
          renderAtMentionItems();
        },

        onUpdate: (props) => {
          console.log('[iOSAtMention] onUpdate');
          atMentionProps = props;
          atMentionItems = props.items ?? [];
          atMentionSelectedIndex = 0;
          positionAtMentionPopup(props.clientRect);
          renderAtMentionItems();
        },

        onKeyDown: (props) => {
          if (props.event.key === 'Escape') {
            hideAtMentionPopup();
            return true;
          }

          if (props.event.key === 'ArrowDown') {
            atMentionSelectedIndex =
              (atMentionSelectedIndex + 1) % Math.max(1, atMentionItems.length);
            renderAtMentionItems();
            return true;
          }

          if (props.event.key === 'ArrowUp') {
            atMentionSelectedIndex =
              (atMentionSelectedIndex - 1 + atMentionItems.length) %
              Math.max(1, atMentionItems.length);
            renderAtMentionItems();
            return true;
          }

          if (props.event.key === 'Enter') {
            selectAtMentionItem(atMentionSelectedIndex);
            return true;
          }

          return false;
        },

        onExit: () => {
          console.log('[iOSAtMention] onExit');
          hideAtMentionPopup();
        },
      };
    },
  };
}

/**
 * =============================================================================
 * iOS MentionNode Extension
 * =============================================================================
 * Atomic inline node for user mentions.
 * Stores profileId, handle, and displayName as attributes.
 * Renders as a chip showing display name, with hidden handle for searchability.
 */

interface MentionNodeAttributes {
  profileId: string;
  handle: string;
  displayName: string;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    iOSMentionNode: {
      /**
       * Insert a mention node
       */
      insertMention: (attrs: MentionNodeAttributes) => ReturnType;
    };
  }
}

const iOSMentionNode = Node.create({
  name: 'mentionNode',

  // Inline node that sits within text
  group: 'inline',
  inline: true,

  // Atomic: treated as a single unit, can't place cursor inside
  atom: true,

  // Selectable and draggable
  selectable: true,
  draggable: true,

  addOptions() {
    return {
      HTMLAttributes: {
        class: 'mention-chip',
      },
    };
  },

  addAttributes() {
    return {
      profileId: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-profile-id'),
        renderHTML: (attributes) => ({
          'data-profile-id': attributes['profileId'] as string,
        }),
      },
      handle: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-handle'),
        renderHTML: (attributes) => ({
          'data-handle': attributes['handle'] as string,
        }),
      },
      displayName: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-display-name'),
        renderHTML: (attributes) => ({
          'data-display-name': attributes['displayName'] as string,
        }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-mention-node]',
      },
    ];
  },

  renderHTML({ HTMLAttributes, node }) {
    // The text content includes both handle and display name for searchability
    // But only the display name is visible (handle is hidden via CSS)
    const handle = node.attrs['handle'] as string;
    const displayName = node.attrs['displayName'] as string;

    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-mention-node': '',
      }),
      // Hidden handle for search
      ['span', { class: 'mention-handle-hidden' }, `@${handle} `],
      // Visible display name
      ['span', { class: 'mention-display-name' }, displayName],
    ];
  },

  renderText({ node }) {
    // For clipboard/plaintext: include both handle and name
    return `@${node.attrs['handle'] as string} ${node.attrs['displayName'] as string}`;
  },

  addCommands() {
    return {
      insertMention:
        (attrs) =>
        ({ chain }) => {
          return chain()
            .insertContent({
              type: this.name,
              attrs,
            })
            .insertContent(' ')
            .run();
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('iOSMentionNodeClick'),
        props: {
          handleClick(_view, _pos, event) {
            // Check if click is on a mention node
            const target = event.target as HTMLElement;
            const mentionEl = target.closest<HTMLElement>('[data-mention-node]');

            if (mentionEl) {
              const profileId = mentionEl.getAttribute('data-profile-id') ?? '';
              const handle = mentionEl.getAttribute('data-handle') ?? '';
              const displayName = mentionEl.getAttribute('data-display-name') ?? '';

              console.log(`[iOSMentionNode] Clicked mention: @${handle} (${displayName})`);

              // Phase 5.4 will implement the mention popover
              // For now, just log the click
              postToSwift('showMentionPopover', {
                profileId,
                handle,
                displayName,
              });

              return true;
            }
            return false;
          },
        },
      }),
    ];
  },
});

/**
 * =============================================================================
 * iOS @Mention Extension
 * =============================================================================
 */

/**
 * iOS @Mention Extension using TipTap Suggestion
 */
const iOSAtMention = Extension.create({
  name: 'iOSAtMention',

  addProseMirrorPlugins() {
    try {
      return [
        Suggestion({
          editor: this.editor,
          ...createAtMentionSuggestion(),
        }),
      ];
    } catch (error) {
      console.error('[iOSAtMention] Failed to create suggestion plugin:', error);
      return [];
    }
  },
});

/**
 * =============================================================================
 * iOS DateChip Extension
 * =============================================================================
 * Decorates YYYY-MM-DD date patterns with date-chip styling.
 * Click handler will integrate with native date picker in Phase 3.
 */

/**
 * Find and decorate date patterns in the document
 */
function findAndDecorateDates(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) {
      return;
    }

    const text = node.text;
    const matches = findDateMatches(text);

    for (const match of matches) {
      const from = pos + match.index;
      const to = from + match.date.length;

      // Create widget decoration for the date chip
      const decoration = Decoration.inline(from, to, {
        class: 'date-chip',
        'data-date': match.date,
      });

      decorations.push(decoration);
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Handle clicks on date chips
 */
function handleDateChipClick(view: any, pos: number, event: MouseEvent) {
  const target = event.target as HTMLElement;
  if (!target.classList.contains('date-chip')) {
    return false;
  }

  const date = target.getAttribute('data-date');
  if (!date) {
    return false;
  }

  console.log(`[iOSDateChip] Clicked on date: ${date} at position ${pos}`);

  // Find the exact range of the date text in the document
  const { state } = view;
  const $pos = state.doc.resolve(pos);
  const textNode = $pos.parent.maybeChild($pos.index());

  if (!textNode || !textNode.isText) {
    console.warn('[iOSDateChip] Could not find text node at position');
    return false;
  }

  // Find the date pattern in the text node
  const text = textNode.text || '';
  const nodeStart = pos - $pos.parentOffset;
  const matches = findDateMatches(text);

  // Find which match we clicked on
  for (const match of matches) {
    const from = nodeStart + match.index;
    const to = from + match.date.length;

    if (pos >= from && pos <= to && match.date === date) {
      // Create a unique request ID
      const requestId = `datepicker_${++datePickerRequestCounter}`;

      // Store the callback with the range to replace
      datePickerCallbacks.set(requestId, {
        editor: view,
        position: from, // Store the start position for replacement
      });

      // Call Swift bridge to show date picker with current date
      postToSwift('showDatePicker', {
        date,
        requestId,
      });

      console.log(`[iOSDateChip] Showing date picker for: ${date} (requestId: ${requestId})`);
      break;
    }
  }

  event.preventDefault();
  return true;
}

/**
 * iOS DateChip Extension using ProseMirror decorations
 */
const iOSDateChip = Extension.create({
  name: 'iOSDateChip',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('dateChip'),

        state: {
          init(_, { doc }) {
            return findAndDecorateDates(doc);
          },
          apply(tr, oldState) {
            // If document didn't change, keep decorations
            if (!tr.docChanged) {
              return oldState.map(tr.mapping, tr.doc);
            }
            // Document changed, rebuild decorations
            return findAndDecorateDates(tr.doc);
          },
        },

        props: {
          decorations(state) {
            return this.getState(state);
          },

          handleClick(view, pos, event) {
            return handleDateChipClick(view, pos, event);
          },
        },
      }),
    ];
  },
});

/**
 * iOS Link Autocomplete Extension using TipTap Suggestion
 */
const iOSLinkAutocomplete = Extension.create({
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

/**
 * Find all [[uuid]] and [[uuid#heading]] patterns and create decorations
 */
function findAndDecorateLinks(doc: ProseMirrorNode): DecorationSet {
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
      const noteId = match[1] || null; // May be undefined for same-note heading links
      const headingId = match[2] || null; // May be undefined for note-only links

      // Skip invalid matches (must have at least noteId or headingId)
      if (!noteId && !headingId) {
        continue;
      }

      // Normalize note IDs using shared utility
      // - Full UUID (36 chars): lowercase
      // - Base32 ID (26 chars): lowercase
      // - Compact UUID (22 chars): preserve case (case-sensitive)
      const normalizedNoteId = normalizeNoteId(noteId ?? null);

      // Check if this is a same-note heading link
      const isSameNoteLink = !normalizedNoteId && !!headingId;

      // For same-note links, use the current note's ID
      const resolvedNoteId = isSameNoteLink ? currentNoteId : normalizedNoteId;

      // Skip if we can't resolve the note ID
      if (!resolvedNoteId) {
        continue;
      }

      // Check if note is broken
      const isNoteBroken = brokenLinkCache.has(resolvedNoteId);

      // Get heading text from cache if we have a heading
      const headingCacheKey = headingId ? `${resolvedNoteId}:${headingId}` : null;
      let headingText: string | null | undefined = undefined;
      let isHeadingBroken = false;
      if (headingId && headingCacheKey) {
        headingText = headingTextCache.get(headingCacheKey);
        // null means we fetched and heading wasn't found
        isHeadingBroken = headingText === null;
      }

      // Build display text
      let displayText: string;
      if (isSameNoteLink) {
        // Same-note heading link: [[#Heading Text]] format
        if (headingText) {
          displayText = `#${headingText}`;
        } else if (headingText === null) {
          displayText = '#[heading not found]';
        } else {
          displayText = '#...'; // Loading
        }
      } else {
        // Cross-note link
        const title = noteTitleCache.get(resolvedNoteId) ?? 'Loading...';
        displayText = title;

        if (headingId) {
          // Add heading text if available
          if (headingText) {
            displayText += `#${headingText}`;
          } else if (headingText === null) {
            displayText += '#[heading not found]';
          }
          // If undefined, still loading - don't show anything for heading yet
        }
      }

      // Determine CSS class based on broken status
      let className = 'inter-note-link';
      if (isNoteBroken) {
        className = 'inter-note-link-broken';
      } else if (isHeadingBroken) {
        className = 'inter-note-link-heading-broken';
      }

      // Capture values for widget closure
      const capturedNoteId = resolvedNoteId;
      const capturedHeadingId = headingId;
      const capturedIsSameNoteLink = isSameNoteLink;

      // Create a widget decoration that replaces the [[uuid]] text
      const widget = Decoration.widget(
        to,
        () => {
          const span = document.createElement('span');
          span.className = className;
          // For same-note links, don't set data-note-id (Swift expects it to be nil)
          if (!capturedIsSameNoteLink) {
            span.setAttribute('data-note-id', capturedNoteId);
          }
          if (capturedHeadingId) {
            span.setAttribute('data-heading-id', capturedHeadingId);
          }
          if (capturedIsSameNoteLink) {
            span.setAttribute('data-same-note', 'true');
          }
          span.setAttribute('role', isNoteBroken ? 'text' : 'link');
          span.textContent = `[[${displayText}]]`;
          return span;
        },
        { side: -1 }
      );

      // Hide the original [[uuid]] text
      const hideDecoration = Decoration.inline(from, to, {
        class: 'inter-note-link-hidden',
      });

      decorations.push(hideDecoration, widget);

      // Request note title from Swift if not cached
      if (!isSameNoteLink && !noteTitleCache.has(resolvedNoteId)) {
        noteTitleCache.set(resolvedNoteId, 'Loading...');
        postToSwift('requestNoteTitle', { noteId: resolvedNoteId });
      }

      // Request heading text from Swift if not cached
      if (headingId && headingCacheKey && !headingTextCache.has(headingCacheKey)) {
        if (!pendingHeadingFetches.has(headingCacheKey)) {
          pendingHeadingFetches.add(headingCacheKey);
          postToSwift('requestHeadingText', { noteId: resolvedNoteId, headingId });
        }
      }
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * NotecoveImage - iOS TipTap Image Extension
 *
 * A simplified block node for displaying images stored in sync directories.
 * Images are loaded via the notecove:// URL scheme which is handled by Swift's WKURLSchemeHandler.
 */

interface NotecoveImageAttrs {
  imageId: string | null;
  sdId: string | null;
  alt: string;
  caption: string;
  width: string | null;
  linkHref: string | null;
}

// Extend TipTap's Commands interface
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    notecoveImage: {
      insertNotecoveImage: (attrs: Partial<NotecoveImageAttrs>) => ReturnType;
    };
  }
}

const NotecoveImage = Node.create({
  name: 'notecoveImage',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      imageId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-image-id'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.imageId) return {};
          return { 'data-image-id': attributes.imageId };
        },
      },
      sdId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sd-id'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.sdId) return {};
          return { 'data-sd-id': attributes.sdId };
        },
      },
      alt: {
        default: '',
        parseHTML: (element) => {
          const img = element.querySelector('img');
          return img?.getAttribute('alt') ?? '';
        },
        renderHTML: () => ({}),
      },
      caption: {
        default: '',
        parseHTML: (element) => {
          const figcaption = element.querySelector('figcaption');
          return figcaption?.textContent ?? '';
        },
        renderHTML: () => ({}),
      },
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-width'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.width) return {};
          return { 'data-width': attributes.width };
        },
      },
      linkHref: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-link-href'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.linkHref) return {};
          return { 'data-link-href': attributes.linkHref };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'figure.notecove-image' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    // Access attributes from node.attrs, not HTMLAttributes (which contains rendered HTML attrs)
    const { imageId, sdId, alt, caption, width } = node.attrs as NotecoveImageAttrs;

    // Build the image src using the notecove:// scheme
    // New format imageIds (notes_{noteId}_{attachmentId} or tasks_{taskId}_{attachmentId})
    // use notecove://media/{itemType}/{sdId}/{itemId}/{attachmentId}
    // Legacy hash-based imageIds use notecove://image/{sdId}/{imageId}
    let src = '';
    if (imageId && sdId) {
      const mediaRefMatch = imageId.match(/^(notes|tasks)_(.+)_([a-zA-Z0-9]+)$/);
      if (mediaRefMatch) {
        const itemType = mediaRefMatch[1] === 'notes' ? 'note' : 'task';
        const itemId = mediaRefMatch[2];
        const attachmentId = mediaRefMatch[3];
        src = `notecove://media/${itemType}/${sdId}/${itemId}/${attachmentId}`;
      } else {
        src = `notecove://image/${sdId}/${imageId}`;
      }
    }
    console.log(`[NotecoveImage] renderHTML: imageId=${imageId}, sdId=${sdId}, src=${src}`);

    // Build style for width
    const imgStyle = width ? `width: ${width}` : '';

    return [
      'figure',
      mergeAttributes(HTMLAttributes, { class: 'notecove-image' }),
      ['img', { src, alt, style: imgStyle, class: 'notecove-image-element' }],
      caption ? ['figcaption', {}, caption] : ['figcaption', { style: 'display: none' }],
    ];
  },

  addCommands() {
    return {
      insertNotecoveImage:
        (attrs) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs,
          });
        },
    };
  },
});

/**
 * Custom BulletList that accepts both listItem and taskItem
 * This matches the desktop schema where taskItems live inside bulletList
 */
const NotecoveBulletList = Node.create({
  name: 'bulletList',
  group: 'block list',
  content: '(listItem | taskItem)+',

  parseHTML() {
    return [{ tag: 'ul' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['ul', mergeAttributes(HTMLAttributes), 0];
  },

  addCommands() {
    return {
      toggleBulletList:
        () =>
        ({ commands }) => {
          return commands.toggleList('bulletList', 'listItem');
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-8': () => this.editor.commands.toggleBulletList(),
    };
  },
});

// Note: We use the Collaboration extension which handles Y.Doc <-> ProseMirror sync automatically
// No need for manual yXmlFragmentToProseMirrorRootNode or prosemirrorJSONToYXmlFragment calls

/**
 * TriStateTaskItem - Task list item with three states for iOS
 *
 * Simplified version of desktop's TriStateTaskItem.
 * Supports: unchecked, checked (green ✓), nope (red ✗)
 */
type TaskItemState = 'unchecked' | 'checked' | 'nope';

function getNextState(currentState: TaskItemState): TaskItemState {
  if (currentState === 'unchecked') return 'checked';
  if (currentState === 'checked') return 'nope';
  return 'unchecked';
}

const TriStateTaskItem = Node.create({
  name: 'taskItem',

  addOptions() {
    return {
      nested: true,
      HTMLAttributes: {},
    };
  },

  content() {
    return this.options.nested ? 'paragraph block*' : 'paragraph+';
  },

  defining: true,

  addAttributes() {
    return {
      checked: {
        default: 'unchecked' as TaskItemState,
        keepOnSplit: false,
        parseHTML: (element: HTMLElement) => {
          const dataChecked = element.getAttribute('data-checked');
          if (dataChecked === 'checked' || dataChecked === 'true') return 'checked';
          if (dataChecked === 'nope') return 'nope';
          return 'unchecked';
        },
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-checked': attributes['checked'],
        }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: `li[data-type="${this.name}"]`,
        priority: 51,
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'li',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': this.name,
      }),
      [
        'label',
        { class: 'task-checkbox-wrapper', contenteditable: 'false' },
        ['span', { class: 'task-checkbox' }],
      ],
      ['div', { class: 'task-content' }, 0],
    ];
  },

  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.splitListItem(this.name),
      'Shift-Tab': () => this.editor.commands.liftListItem(this.name),
      Tab: () => this.editor.commands.sinkListItem(this.name),
    };
  },

  addCommands() {
    return {
      toggleTaskItem:
        () =>
        ({ state, chain, editor: ed }) => {
          const { $from } = state.selection;

          // Check if we're in a taskItem
          let inTaskItem = false;
          let inListItem = false;
          for (let depth = $from.depth; depth > 0; depth--) {
            const node = $from.node(depth);
            if (node.type.name === 'taskItem') {
              inTaskItem = true;
              break;
            }
            if (node.type.name === 'listItem') {
              inListItem = true;
              break;
            }
          }

          if (inTaskItem) {
            // Convert taskItem to listItem
            const listItemType = ed.schema.nodes['listItem'];
            if (!listItemType) return false;

            let taskItemPos = -1;
            for (let depth = $from.depth; depth > 0; depth--) {
              if ($from.node(depth).type.name === 'taskItem') {
                taskItemPos = $from.before(depth);
                break;
              }
            }
            if (taskItemPos === -1) return false;

            return chain()
              .command(({ tr }) => {
                tr.setNodeMarkup(taskItemPos, listItemType, {});
                return true;
              })
              .run();
          }

          if (inListItem) {
            // Convert listItem to taskItem
            let listItemPos = -1;
            for (let depth = $from.depth; depth > 0; depth--) {
              if ($from.node(depth).type.name === 'listItem') {
                listItemPos = $from.before(depth);
                break;
              }
            }
            if (listItemPos === -1) return false;

            return chain()
              .command(({ tr }) => {
                tr.setNodeMarkup(listItemPos, this.type, { checked: 'unchecked' });
                return true;
              })
              .run();
          }

          // Not in a list - create bullet list then convert to task item
          return chain()
            .toggleBulletList()
            .command(({ tr, state: newState }) => {
              const { $from: newFrom } = newState.selection;
              for (let depth = newFrom.depth; depth > 0; depth--) {
                if (newFrom.node(depth).type.name === 'listItem') {
                  const pos = newFrom.before(depth);
                  tr.setNodeMarkup(pos, this.type, { checked: 'unchecked' });
                  return true;
                }
              }
              return false;
            })
            .run();
        },
    };
  },

  addNodeView() {
    return ({ node, HTMLAttributes, getPos, editor }) => {
      const listItem = document.createElement('li');
      const checkboxWrapper = document.createElement('label');
      const checkbox = document.createElement('span');
      const content = document.createElement('div');

      checkboxWrapper.className = 'task-checkbox-wrapper';
      checkboxWrapper.contentEditable = 'false';
      checkbox.className = 'task-checkbox';
      content.className = 'task-content';

      const updateVisualState = (state: TaskItemState) => {
        listItem.dataset['checked'] = state;
        listItem.dataset['type'] = 'taskItem';

        checkbox.textContent = '';
        checkbox.className = 'task-checkbox';

        if (state === 'checked') {
          checkbox.textContent = '✓';
          checkbox.classList.add('task-checkbox-checked');
        } else if (state === 'nope') {
          checkbox.textContent = '✗';
          checkbox.classList.add('task-checkbox-nope');
        }
      };

      // Click handler for cycling through states
      checkboxWrapper.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();

        if (!editor.isEditable) return;
        if (typeof getPos !== 'function') return;

        const position = getPos();
        if (typeof position !== 'number') return;

        const currentNode = editor.state.doc.nodeAt(position);
        if (!currentNode) return;

        const currentState = currentNode.attrs['checked'] as TaskItemState;
        const nextState = getNextState(currentState);

        editor
          .chain()
          .focus(undefined, { scrollIntoView: false })
          .command(({ tr }) => {
            const pos = getPos();
            if (typeof pos !== 'number') return false;

            tr.setNodeMarkup(pos, undefined, {
              ...currentNode.attrs,
              checked: nextState,
            });

            return true;
          })
          .run();
      });

      // Apply HTML attributes
      Object.entries(this.options.HTMLAttributes).forEach(([key, value]) => {
        listItem.setAttribute(key, String(value));
      });
      Object.entries(HTMLAttributes).forEach(([key, value]) => {
        listItem.setAttribute(key, String(value));
      });

      // Set initial state
      const initialState = node.attrs['checked'] as TaskItemState;
      updateVisualState(initialState);

      checkboxWrapper.appendChild(checkbox);
      listItem.appendChild(checkboxWrapper);
      listItem.appendChild(content);

      return {
        dom: listItem,
        contentDOM: content,
        update: (updatedNode: ProseMirrorNode) => {
          if (updatedNode.type !== this.type) return false;
          const newState = updatedNode.attrs['checked'] as TaskItemState;
          updateVisualState(newState);
          return true;
        },
      };
    };
  },
});

// Declare webkit message handler type
declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        noteCove?: {
          postMessage: (message: unknown) => void;
        };
      };
    };
    NoteCoveEditor?: typeof NoteCoveEditor;
  }
}

// Send message to Swift
function postToSwift(action: string, data: unknown = {}) {
  window.webkit?.messageHandlers?.noteCove?.postMessage({ action, ...data });
}

// Note: Console logging is handled by Swift's user script injection at document start.
// No JS override needed here - Swift already forwards console.log/error to NSLog.

// Performance instrumentation - logs timings > threshold to help identify lag sources
const PERF_THRESHOLD_MS = 5; // Only log if operation takes longer than this
function perfLog(label: string, startTime: number) {
  const duration = performance.now() - startTime;
  if (duration > PERF_THRESHOLD_MS) {
    console.log(`[PERF] ${label}: ${duration.toFixed(1)}ms`);
  }
}

// The editor instance
let editor: Editor | null = null;
let ydoc: Y.Doc | null = null;
let currentNoteId: string | null = null;
let originalStateVector: Uint8Array | null = null; // Track original state for delta encoding

// Auto-save debounce timer
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
const AUTO_SAVE_DELAY_MS = 1000; // 1 second debounce (reduced from 5s for faster persistence)
let isLoadingNote = false; // Flag to prevent auto-save during note loading

/**
 * Convert base64 string to Uint8Array
 */
function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Convert Uint8Array to base64 string
 */
function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Cancel any pending auto-save timer
 */
function cancelAutoSave() {
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
}

/**
 * Extract the title from the Y.Doc using the shared title extractor.
 * Returns "Untitled" if the document is empty.
 */
function extractEditorTitle(): string {
  if (!ydoc) return 'Untitled';
  return extractTitleFromDoc(ydoc, 'default');
}

/**
 * Perform an auto-save: encode Y.Doc delta and send to Swift
 *
 * With the Collaboration extension, the Y.Doc is automatically kept in sync
 * with the editor content. We just need to encode the delta since the last save.
 *
 * IMPORTANT: We no longer do "delete all + insert all" which caused content
 * duplication when concurrent edits merged.
 */
function performAutoSave() {
  if (!editor || !ydoc || !currentNoteId) return;
  const t0 = performance.now();

  try {
    // Y.Doc is already up-to-date thanks to Collaboration extension
    // Just encode the delta since the last save
    const isDelta = !!originalStateVector;
    const t1 = performance.now();
    const update = originalStateVector
      ? Y.encodeStateAsUpdate(ydoc, originalStateVector)
      : Y.encodeStateAsUpdate(ydoc);
    perfLog('performAutoSave.encodeStateAsUpdate', t1);

    // Check if there's actually anything to save (update might be empty)
    if (update.length <= 2) {
      // Empty updates are typically just 2 bytes (state vector header)
      return;
    }

    // Diagnostic: log update size and encoding mode to help debug full-state writes
    console.log(
      `[ios-editor] autoSave: ${isDelta ? 'delta' : 'FULL_STATE'} ${update.length} bytes for ${currentNoteId}`
    );

    const t2 = performance.now();
    const updateBase64 = uint8ArrayToBase64(update);
    perfLog('performAutoSave.base64', t2);

    // Update the state vector for next save
    const t3 = performance.now();
    originalStateVector = Y.encodeStateVector(ydoc);
    perfLog('performAutoSave.encodeStateVector', t3);

    // Extract the current title for live UI updates
    const title = extractEditorTitle();

    // Send to Swift for persistence
    postToSwift('autoSave', { noteId: currentNoteId, updateBase64, title });
    perfLog('performAutoSave.total', t0);
  } catch (error) {
    console.error('[ios-editor] Auto-save error:', error);
  }
}

/**
 * Schedule an auto-save with debouncing
 */
function scheduleAutoSave() {
  // Don't schedule during note loading
  if (isLoadingNote) return;

  // Cancel any existing timer
  cancelAutoSave();

  // Schedule new auto-save
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = null;
    performAutoSave();
  }, AUTO_SAVE_DELAY_MS);
}

// ============================================================================
// OEmbed Unfurl Extension for iOS
// ============================================================================

/**
 * OEmbedUnfurl node attributes - compatible with desktop
 */
interface OEmbedUnfurlAttrs {
  url: string;
  oembedType: string | null;
  title: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  providerName: string | null;
  providerUrl: string | null;
  authorName: string | null;
  html: string | null;
  width: number | null;
  height: number | null;
  fetchedAt: number | null;
  isLoading: boolean;
  error: string | null;
  errorType: string | null;
}

/**
 * Pending oEmbed fetch requests (requestId -> position callback)
 */
const pendingOEmbedRequests = new Map<
  string,
  { getPos: () => number | undefined; attrs: OEmbedUnfurlAttrs }
>();

/**
 * Generate a unique request ID
 */
function generateRequestId(): string {
  return `oembed_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Extract domain from URL for display
 */
function extractDomain(url: string): string {
  try {
    const urlObj = new URL(url);
    return urlObj.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * OEmbedUnfurl TipTap Node Extension for iOS
 *
 * Simplified version that renders basic HTML and communicates with Swift for fetching.
 * Compatible with desktop CRDT structure.
 */
const iOSOEmbedUnfurl = Node.create({
  name: 'oembedUnfurl',

  group: 'block',

  atom: true,

  draggable: true,

  addAttributes() {
    return {
      url: { default: '' },
      oembedType: { default: null },
      title: { default: null },
      description: { default: null },
      thumbnailUrl: { default: null },
      providerName: { default: null },
      providerUrl: { default: null },
      authorName: { default: null },
      html: { default: null },
      width: { default: null },
      height: { default: null },
      fetchedAt: { default: null },
      isLoading: { default: false },
      error: { default: null },
      errorType: { default: null },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-oembed-unfurl]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-oembed-unfurl': '' })];
  },

  addCommands() {
    return {
      insertUnfurl:
        (url: string) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: { url, isLoading: true },
          });
        },
      updateUnfurl:
        (attrs: Partial<OEmbedUnfurlAttrs>) =>
        ({ commands }) => {
          return commands.updateAttributes(this.name, attrs);
        },
      deleteUnfurl:
        () =>
        ({ commands }) => {
          return commands.deleteNode(this.name);
        },
    };
  },

  addNodeView() {
    return ({ node, getPos, editor: nodeEditor }) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'oembed-unfurl-wrapper';
      wrapper.contentEditable = 'false';
      wrapper.setAttribute('data-url', node.attrs['url']);

      const renderCard = (attrs: OEmbedUnfurlAttrs) => {
        const domain = extractDomain(attrs.url);

        if (attrs.isLoading) {
          // Loading state
          wrapper.innerHTML = `
            <div class="unfurl-card unfurl-loading">
              <div class="unfurl-skeleton">
                <div class="skeleton-title"></div>
                <div class="skeleton-desc"></div>
                <div class="skeleton-meta"></div>
              </div>
            </div>
          `;
        } else if (attrs.error) {
          // Error state
          wrapper.innerHTML = `
            <div class="unfurl-card unfurl-error">
              <div class="unfurl-error-content">
                <span class="unfurl-error-icon">⚠️</span>
                <span class="unfurl-error-text">Preview not available</span>
                <button class="unfurl-retry-btn" data-action="retry">Try Again</button>
                <button class="unfurl-delete-btn" data-action="delete">✕</button>
              </div>
            </div>
          `;
        } else {
          // Success state - render preview card matching desktop layout
          // Desktop shows: thumbnail (large), then title + provider badge at bottom
          const thumbnailHtml = attrs.thumbnailUrl
            ? `<img class="unfurl-thumbnail" src="${attrs.thumbnailUrl}" alt="" loading="lazy" />`
            : '';
          const titleText = attrs.title || attrs.url;
          const providerText = attrs.providerName || domain;

          wrapper.innerHTML = `
            <div class="unfurl-card">
              ${thumbnailHtml}
              <div class="unfurl-content">
                <div class="unfurl-title">${escapeHtml(titleText)}</div>
                <div class="unfurl-meta">
                  <span class="unfurl-provider">${escapeHtml(providerText)}</span>
                </div>
              </div>
            </div>
          `;
        }

        // Add click handlers
        wrapper.querySelectorAll('[data-action]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const action = (btn as HTMLElement).dataset.action;
            const pos = typeof getPos === 'function' ? getPos() : undefined;

            if (action === 'open') {
              postToSwift('openUrl', { url: attrs.url });
            } else if (action === 'refresh' || action === 'retry') {
              if (typeof pos === 'number') {
                // Set loading state
                const tr = nodeEditor.state.tr.setNodeMarkup(pos, undefined, {
                  ...attrs,
                  isLoading: true,
                  error: null,
                  errorType: null,
                });
                nodeEditor.view.dispatch(tr);
                // Request fetch from Swift
                requestOEmbedFetch(attrs.url, getPos, attrs);
              }
            } else if (action === 'delete') {
              if (typeof pos === 'number') {
                const tr = nodeEditor.state.tr.delete(pos, pos + node.nodeSize);
                nodeEditor.view.dispatch(tr);
              }
            }
          });
        });

        // Make the card itself clickable to open the URL
        const card = wrapper.querySelector('.unfurl-card');
        if (card && !attrs.isLoading && !attrs.error) {
          card.addEventListener('click', () => {
            postToSwift('openUrl', { url: attrs.url });
          });
        }
      };

      const requestOEmbedFetch = (
        url: string,
        posGetter: () => number | undefined,
        attrs: OEmbedUnfurlAttrs
      ) => {
        const requestId = generateRequestId();
        pendingOEmbedRequests.set(requestId, { getPos: posGetter, attrs });
        postToSwift('fetchOEmbed', { url, requestId });
      };

      // Initial render
      const attrs = node.attrs as OEmbedUnfurlAttrs;
      renderCard(attrs);

      // If loading and no data yet, request fetch from Swift
      if (attrs.isLoading && !attrs.title && !attrs.fetchedAt) {
        requestOEmbedFetch(attrs.url, getPos, attrs);
      }

      return {
        dom: wrapper,
        update: (updatedNode: ProseMirrorNode) => {
          if (updatedNode.type.name !== 'oembedUnfurl') return false;
          renderCard(updatedNode.attrs as OEmbedUnfurlAttrs);
          return true;
        },
        destroy: () => {
          // Cleanup if needed
        },
      };
    };
  },
});

/**
 * Handle oEmbed fetch result from Swift
 */
function handleOEmbedResult(
  requestId: string,
  result: {
    success: boolean;
    data?: {
      type: string;
      title?: string;
      description?: string;
      thumbnail_url?: string;
      provider_name?: string;
      provider_url?: string;
      author_name?: string;
      html?: string;
      width?: number;
      height?: number;
    };
    error?: string;
    errorType?: string;
  }
): void {
  const pending = pendingOEmbedRequests.get(requestId);
  if (!pending) return;

  pendingOEmbedRequests.delete(requestId);

  const pos = pending.getPos();
  if (typeof pos !== 'number' || !editor) return;

  const attrs = pending.attrs;

  if (result.success && result.data) {
    const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
      ...attrs,
      oembedType: result.data.type,
      title: result.data.title ?? null,
      description: result.data.description ?? result.data.author_name ?? null,
      thumbnailUrl: result.data.thumbnail_url ?? null,
      providerName: result.data.provider_name ?? null,
      providerUrl: result.data.provider_url ?? null,
      authorName: result.data.author_name ?? null,
      html: result.data.html ?? null,
      width: result.data.width ?? null,
      height: result.data.height ?? null,
      fetchedAt: Date.now(),
      isLoading: false,
      error: null,
      errorType: null,
    });
    editor.view.dispatch(tr);
  } else {
    const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
      ...attrs,
      isLoading: false,
      error: result.error ?? 'Failed to fetch preview',
      errorType: result.errorType ?? null,
    });
    editor.view.dispatch(tr);
  }
}

// =============================================================================
// COMMENT MARK EXTENSION
// =============================================================================

/**
 * CommentMark TipTap Extension for iOS
 *
 * A mark extension for highlighting text that has comments attached.
 * Each mark stores the thread ID and can be clicked to select that thread
 * in the comment panel.
 */
const iOSCommentMark = Mark.create({
  name: 'commentMark',

  // Allow multiple comment marks to stack on the same text range
  excludes: '',

  addAttributes() {
    return {
      threadId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-thread-id'),
        renderHTML: (attributes) => {
          if (!attributes['threadId']) {
            return {};
          }
          return {
            'data-thread-id': attributes['threadId'] as string,
          };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-comment-mark]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-comment-mark': '',
        class: 'comment-highlight',
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setCommentMark:
        (threadId: string) =>
        ({ tr, state, dispatch }) => {
          const { from, to } = state.selection;
          const markType = state.schema.marks[this.name];
          if (!markType) return false;

          const mark = markType.create({ threadId });
          if (dispatch) {
            tr.addMark(from, to, mark);
            dispatch(tr);
          }
          return true;
        },
      toggleCommentMark:
        (threadId: string) =>
        ({ commands }) => {
          return commands.toggleMark(this.name, { threadId });
        },
      unsetCommentMark:
        () =>
        ({ commands }) => {
          return commands.unsetMark(this.name);
        },
      removeCommentMarkById:
        (threadId: string) =>
        ({ tr, state, dispatch }) => {
          const { doc } = state;
          let modified = false;

          doc.descendants((node, pos) => {
            if (node.isText) {
              const marks = node.marks.filter(
                (mark) => mark.type.name === this.name && mark.attrs['threadId'] === threadId
              );
              if (marks.length > 0) {
                marks.forEach((mark) => {
                  tr.removeMark(pos, pos + node.nodeSize, mark);
                  modified = true;
                });
              }
            }
          });

          if (modified && dispatch) {
            dispatch(tr);
          }

          return modified;
        },
    };
  },

  // Add click handler to notify Swift when comment is clicked
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('commentMarkClick'),
        props: {
          handleClick(view, pos, event) {
            const target = event.target as HTMLElement;
            const commentHighlight = target.closest('.comment-highlight');
            if (commentHighlight) {
              const threadId = commentHighlight.getAttribute('data-thread-id');
              if (threadId) {
                postToSwift('commentClicked', { threadId });
                return true;
              }
            }
            return false;
          },
        },
      }),
    ];
  },
});

/**
 * iOS Emoji Extension
 *
 * Renders emoji shortcodes (e.g., :smile:, :blobwink:) as emojis in the editor.
 * - Unicode emojis render as native text (😊)
 * - Custom emojis render as <img> tags
 *
 * Uses ProseMirror decorations to replace :shortcode: with rendered emojis
 * without modifying the document structure itself (keeps :shortcode: in CRDT).
 */

// Emoji pattern: :shortcode: (any non-whitespace, non-colon characters)
// Supports symbols like +1, -1, etc.
const EMOJI_PATTERN = /:([^\s:]+):/g;

const iOSEmoji = Extension.create({
  name: 'emoji',

  addOptions() {
    return {
      suggestion: {
        char: ':',
        allowSpaces: false,
        startOfLine: false,
        items: ({ query }: { query: string }) => {
          const registry = getEmojiRegistry();

          if (!query) {
            // Show popular emojis when no query
            return registry.getAll().slice(0, 20);
          }

          try {
            // Search and filter out skin tone variants for cleaner results
            const results = registry
              .search(query)
              .filter((result) => !/_tone[1-5]$/.test(result.emoji.shortcode));

            // Take top 20 results
            return results.slice(0, 20).map((result) => result.emoji);
          } catch (error) {
            console.error('[iOSEmoji] Search error:', error);
            return [];
          }
        },
        render: () => {
          let popup: HTMLElement | null = null;
          let selectedIndex = 0;

          return {
            onStart(props: SuggestionProps) {
              selectedIndex = 0;

              // Create popup
              popup = document.createElement('div');
              popup.className = 'emoji-suggestion-popup';

              // Position fixed at bottom (above keyboard area)
              popup.style.cssText = `
                position: fixed;
                bottom: 0;
                left: 0;
                right: 0;
                background: var(--bg-color, #fff);
                border-top: 1px solid var(--border-color, #e0e0e0);
                max-height: 200px;
                overflow-y: auto;
                z-index: 10000;
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                padding: 12px;
                box-shadow: 0 -2px 8px rgba(0, 0, 0, 0.1);
              `;

              renderItems(props);
              document.body.appendChild(popup);
            },

            onUpdate(props: SuggestionProps) {
              if (!popup) return;
              renderItems(props);
            },

            onKeyDown(props: SuggestionProps) {
              if (!popup) return false;

              const items = props.items as any[];

              if (props.event.key === 'ArrowUp') {
                selectedIndex = (selectedIndex - 1 + items.length) % items.length;
                renderItems(props);
                return true;
              }

              if (props.event.key === 'ArrowDown') {
                selectedIndex = (selectedIndex + 1) % items.length;
                renderItems(props);
                return true;
              }

              if (props.event.key === 'Enter') {
                const item = items[selectedIndex];
                if (item) {
                  props.command({ id: item.shortcode, label: item.shortcode });
                }
                return true;
              }

              return false;
            },

            onExit() {
              if (popup) {
                popup.remove();
                popup = null;
              }
            },
          };

          function renderItems(props: SuggestionProps) {
            if (!popup) return;

            const items = props.items as any[];
            popup.innerHTML = '';

            if (items.length === 0) {
              const emptyDiv = document.createElement('div');
              emptyDiv.textContent = 'No emojis found';
              emptyDiv.style.cssText = `
                color: var(--placeholder-color, #999);
                padding: 8px;
                width: 100%;
                text-align: center;
              `;
              popup.appendChild(emptyDiv);
              return;
            }

            items.forEach((item, index) => {
              const button = document.createElement('button');
              button.type = 'button';
              button.className = 'emoji-suggestion-item';

              // Display emoji (unicode) or shortcode for custom emojis
              if (item.unicode) {
                button.textContent = item.unicode;
              } else if (item.imageUrl) {
                const img = document.createElement('img');
                img.src = item.imageUrl;
                img.alt = `:${item.shortcode}:`;
                img.style.cssText = 'width: 32px; height: 32px;';
                button.appendChild(img);
              } else {
                button.textContent = `:${item.shortcode}:`;
              }

              button.style.cssText = `
                width: 48px;
                height: 48px;
                border: 2px solid ${index === selectedIndex ? 'var(--link-color, #007aff)' : 'transparent'};
                border-radius: 8px;
                background: ${index === selectedIndex ? 'rgba(0, 122, 255, 0.1)' : 'transparent'};
                cursor: pointer;
                font-size: 32px;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 0;
                transition: background-color 0.15s ease, border-color 0.15s ease;
              `;

              button.addEventListener('click', () => {
                props.command({ id: item.shortcode, label: item.shortcode });
              });

              popup!.appendChild(button);
            });
          }
        },
        command: ({ editor, range, props }: any) => {
          // Insert :shortcode: at the trigger position
          editor.chain().focus().deleteRange(range).insertContent(`:${props.id}: `).run();
        },
      } as SuggestionOptions,
    };
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { state, dispatch } = this.editor.view;
        const { selection } = state;
        const { $from } = selection;

        // Check if we're at a text position
        if (selection.empty && $from.parent.isTextblock) {
          const textBefore = $from.parent.textContent.slice(0, $from.parentOffset);

          // Case 1: Cursor is right after an emoji shortcode (e.g., ":emoji:|")
          const emojiMatch = textBefore.match(/:([^\s:]+):$/);
          if (emojiMatch) {
            // Delete the entire emoji shortcode
            const from = $from.pos - emojiMatch[0].length;
            const to = $from.pos;

            if (dispatch) {
              dispatch(state.tr.delete(from, to));
            }
            return true;
          }

          // Case 2: Cursor is after a space that follows an emoji (e.g., ":emoji: |")
          // This handles the common case of selecting emoji from picker (which adds trailing space)
          const emojiWithSpaceMatch = textBefore.match(/:([^\s:]+): $/);
          if (emojiWithSpaceMatch) {
            // Delete both the space and the emoji shortcode
            const from = $from.pos - emojiWithSpaceMatch[0].length;
            const to = $from.pos;

            if (dispatch) {
              dispatch(state.tr.delete(from, to));
            }
            return true;
          }
        }

        // Default backspace behavior
        return false;
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      // Decoration plugin for rendering emojis
      new Plugin({
        key: new PluginKey('emoji'),
        state: {
          init(_, { doc }) {
            return findEmojis(doc);
          },
          apply(transaction, oldState) {
            // No document change - return old state
            if (!transaction.docChanged) {
              return oldState;
            }

            // For simplicity, always do a full re-scan on iOS
            // (incremental updates can be added later if needed for performance)
            return findEmojis(transaction.doc);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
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

/**
 * Find all emojis in the document and create decorations
 */
function findEmojis(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  const registry = getEmojiRegistry();

  doc.descendants((node, pos) => {
    // Only process text nodes
    if (!node.isText || !node.text) {
      return;
    }

    const text = node.text;
    const regex = new RegExp(EMOJI_PATTERN.source, EMOJI_PATTERN.flags);
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      const shortcode = match[1];
      if (!shortcode) continue;

      const from = pos + match.index;
      const to = from + match[0].length;

      // Look up emoji in registry
      const emoji = registry.get(shortcode);

      if (emoji) {
        if (emoji.unicode) {
          // Unicode emoji - render as native text with styling
          const unicode = emoji.unicode;
          const emojiName = emoji.name;

          // Replace the :shortcode: with the actual Unicode emoji
          decorations.push(
            Decoration.widget(
              from,
              () => {
                const span = document.createElement('span');
                span.textContent = unicode;
                span.className = 'emoji emoji-unicode';
                span.setAttribute('data-shortcode', shortcode);
                span.setAttribute('aria-label', emojiName || shortcode);
                return span;
              },
              {
                side: 0,
              }
            )
          );

          // Hide the original :shortcode: text
          decorations.push(
            Decoration.inline(from, to, {
              class: 'emoji-hidden',
            })
          );
        } else if (emoji.imageUrl) {
          // Custom emoji - render as <img>
          const imageUrl = emoji.imageUrl;
          const emojiName = emoji.name;
          decorations.push(
            Decoration.widget(
              from,
              () => {
                const img = document.createElement('img');
                img.src = imageUrl;
                img.alt = `:${shortcode}:`;
                img.className = `emoji emoji-custom${emoji.animated ? ' emoji-animated' : ''}`;
                img.setAttribute('data-shortcode', shortcode);
                img.setAttribute('aria-label', emojiName || shortcode);
                img.loading = 'lazy';

                // Error handling: fallback to :shortcode: if image fails to load
                img.onerror = () => {
                  handleEmojiImageError(shortcode, img);
                };

                return img;
              },
              {
                side: 0,
              }
            )
          );

          // Hide the original :shortcode: text
          decorations.push(
            Decoration.inline(from, to, {
              class: 'emoji-hidden',
            })
          );
        }
      }
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Link Context Detection Utilities
 *
 * Determines how web links should be displayed based on their context in the document.
 * Links in headings, lists, and blockquotes render as chips.
 * Links in paragraphs can render as unfurl cards (unless there are multiple links).
 * Links in code blocks are not decorated.
 */
type LinkContext = 'heading' | 'list' | 'blockquote' | 'paragraph' | 'code' | 'table' | 'other';

/**
 * Global link display preference for iOS.
 * Defaults to 'unfurl' - single links in paragraphs unfurl, others chip.
 * TODO: Will be configurable via Settings in Phase G
 */
type LinkDisplayPreference = 'unfurl' | 'chip' | 'link' | 'none';
let iosLinkDisplayPreference: LinkDisplayPreference = 'unfurl';

function getIOSLinkDisplayPreference(): LinkDisplayPreference {
  return iosLinkDisplayPreference;
}

function setIOSLinkDisplayPreference(pref: LinkDisplayPreference): void {
  iosLinkDisplayPreference = pref;
}

/**
 * Detect the block context for a link at a given position
 */
function detectLinkContext(state: EditorState, pos: number): LinkContext {
  const $pos = state.doc.resolve(pos);

  // Walk up the node tree to find the parent block type
  for (let depth = $pos.depth; depth >= 0; depth--) {
    const node = $pos.node(depth);
    const nodeName = node.type.name;

    switch (nodeName) {
      case 'heading':
        return 'heading';
      case 'listItem':
      case 'taskItem':
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        return 'list';
      case 'blockquote':
        return 'blockquote';
      case 'codeBlock':
        return 'code';
      case 'table':
      case 'tableRow':
      case 'tableCell':
      case 'tableHeader':
        return 'table';
      case 'paragraph':
        // Continue searching - might be inside a list or blockquote
        continue;
      default:
        // Continue searching
        continue;
    }
  }

  // If we found a paragraph without special parent, it's a standalone paragraph
  for (let depth = $pos.depth; depth >= 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === 'paragraph') {
      return 'paragraph';
    }
  }

  return 'other';
}

/**
 * Count the number of web links in the same paragraph as the given position
 */
function countLinksInParagraph(state: EditorState, pos: number): number {
  const $pos = state.doc.resolve(pos);

  // Find the paragraph node containing this position
  let paragraphNode = null;

  for (let depth = $pos.depth; depth >= 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === 'paragraph') {
      paragraphNode = node;
      break;
    }
  }

  if (!paragraphNode) {
    return 0;
  }

  // Count links in the paragraph
  let linkCount = 0;
  const seenHrefs = new Set<string>();

  paragraphNode.descendants((node) => {
    if (node.isText) {
      const linkMark = node.marks.find((m) => m.type.name === 'link');
      if (linkMark) {
        const href = linkMark.attrs['href'] as string;
        if (!seenHrefs.has(href)) {
          seenHrefs.add(href);
          linkCount++;
        }
      }
    }
    return true;
  });

  return linkCount;
}

/**
 * iOS WebLink Extension
 *
 * Extends TipTap's Link with displayMode attribute for chip/unfurl/link display.
 * Creates decorations to hide links and render chips.
 * Fetches metadata (title, favicon) from Swift for chip display.
 */
type WebLinkDisplayMode = 'auto' | 'chip' | 'unfurl' | 'link';

// Caches for chip metadata
const chipMetadataCache = new Map<string, { title?: string; favicon?: string }>();
const pendingChipFetches = new Set<string>();
const chipPluginKey = new PluginKey<DecorationSet>('iOSWebLinkChips');

// Track pending chip metadata requests
const pendingChipMetadataRequests = new Map<string, { url: string }>();

/**
 * Request chip metadata (title + favicon) from Swift
 */
function requestChipMetadata(url: string): void {
  // Skip if already fetching or cached
  if (pendingChipFetches.has(url) || chipMetadataCache.has(url)) {
    return;
  }

  pendingChipFetches.add(url);
  const requestId = generateRequestId();
  pendingChipMetadataRequests.set(requestId, { url });
  postToSwift('fetchChipMetadata', { url, requestId });
}

/**
 * Handle chip metadata response from Swift
 */
function handleChipMetadataResponse(
  requestId: string,
  data: { title?: string; favicon?: string } | null
): void {
  const request = pendingChipMetadataRequests.get(requestId);
  if (!request) return;

  pendingChipMetadataRequests.delete(requestId);
  pendingChipFetches.delete(request.url);

  // Cache the result
  chipMetadataCache.set(request.url, data ?? {});

  // Refresh decorations to update chip display
  if (editor) {
    const tr = editor.state.tr.setMeta(chipPluginKey, { refresh: true });
    editor.view.dispatch(tr);
  }
}

const iOSWebLink = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      displayMode: {
        default: 'auto' as WebLinkDisplayMode,
        parseHTML: (element: HTMLElement) =>
          (element.getAttribute('data-display-mode') as WebLinkDisplayMode | null) ?? 'auto',
        renderHTML: (attributes: { displayMode?: WebLinkDisplayMode }) => {
          if (!attributes.displayMode || attributes.displayMode === 'auto') {
            return {};
          }
          return { 'data-display-mode': attributes.displayMode };
        },
      },
    };
  },

  addOptions() {
    return {
      ...this.parent?.(),
      openOnClick: false,
      autolink: true, // Automatically convert URLs to links on typing
      linkOnPaste: true, // Automatically convert pasted URLs to links
      HTMLAttributes: {
        class: 'web-link',
        rel: 'noopener noreferrer',
      },
    };
  },

  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];

    // Plugin to render chips and hide unfurl links
    const chipDecorationPlugin = new Plugin({
      key: chipPluginKey,
      state: {
        init(_, state) {
          return findLinkDecorations(state.doc);
        },
        apply(tr, oldDecorations, _oldState, newState) {
          // Check for refresh meta
          const meta = tr.getMeta(chipPluginKey) as { refresh?: boolean } | undefined;
          if (meta?.refresh) {
            return findLinkDecorations(newState.doc);
          }
          if (tr.docChanged) {
            return findLinkDecorations(newState.doc);
          }
          return oldDecorations;
        },
      },
      props: {
        decorations(state) {
          return this.getState(state);
        },
        handleClick(_view, _pos, event) {
          // Handle chip clicks - open URL
          const target = event.target as HTMLElement;
          const chip = target.closest('.link-chip');
          if (chip) {
            const url = chip.getAttribute('data-url');
            if (url) {
              postToSwift('openUrl', { url });
            }
            return true;
          }
          return false;
        },
      },
    });

    // Setup long-press handler for link conversion menu
    // Shows a popover menu for converting between chip/unfurl/link display modes
    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let longPressTarget: HTMLElement | null = null;
    let linkMenuElement: HTMLElement | null = null;

    // Create and show the link menu
    const showLinkMenu = (
      x: number,
      y: number,
      from: number,
      to: number,
      url: string,
      currentMode: string,
      canUnfurl: boolean
    ) => {
      // Remove existing menu if any
      if (linkMenuElement) {
        linkMenuElement.remove();
        linkMenuElement = null;
      }

      const menu = document.createElement('div');
      menu.className = 'link-conversion-menu';
      menu.style.cssText = `
        position: fixed;
        left: ${x}px;
        top: ${y}px;
        background: var(--background-color, #fff);
        border: 1px solid var(--border-color, #ccc);
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        z-index: 10000;
        overflow: hidden;
        min-width: 160px;
      `;

      const createItem = (
        label: string,
        icon: string,
        mode: 'chip' | 'unfurl' | 'link',
        disabled = false
      ) => {
        const item = document.createElement('button');
        item.className = 'link-menu-item';
        item.disabled = disabled;
        item.style.cssText = `
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
          padding: 12px 16px;
          border: none;
          background: ${currentMode === mode ? 'var(--selection-color, #e6f2ff)' : 'transparent'};
          text-align: left;
          font-size: 16px;
          cursor: pointer;
          opacity: ${disabled ? '0.5' : '1'};
        `;
        item.innerHTML = `<span style="font-size: 20px;">${icon}</span><span>${label}</span>`;
        if (!disabled) {
          item.onclick = () => {
            menu.remove();
            linkMenuElement = null;
            NoteCoveEditor.convertLinkDisplayMode(from, to, url, mode);
          };
        }
        return item;
      };

      menu.appendChild(createItem('Show as Chip', '🏷️', 'chip'));
      menu.appendChild(
        createItem('Show as Preview', '📋', 'unfurl', !canUnfurl && currentMode !== 'unfurl')
      );
      menu.appendChild(createItem('Show as Plain Link', '🔗', 'link'));

      // Add cancel button
      const cancelItem = document.createElement('button');
      cancelItem.className = 'link-menu-item';
      cancelItem.style.cssText = `
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 12px 16px;
        border: none;
        border-top: 1px solid var(--border-color, #ccc);
        background: transparent;
        text-align: left;
        font-size: 16px;
        cursor: pointer;
        color: #999;
      `;
      cancelItem.innerHTML = `<span style="font-size: 20px;">✕</span><span>Cancel</span>`;
      cancelItem.onclick = () => {
        menu.remove();
        linkMenuElement = null;
      };
      menu.appendChild(cancelItem);

      document.body.appendChild(menu);
      linkMenuElement = menu;

      // Adjust position if menu goes off screen
      const rect = menu.getBoundingClientRect();
      if (rect.right > window.innerWidth) {
        menu.style.left = `${window.innerWidth - rect.width - 10}px`;
      }
      if (rect.bottom > window.innerHeight) {
        menu.style.top = `${y - rect.height}px`;
      }

      // Close on tap outside
      const closeHandler = (e: Event) => {
        if (!menu.contains(e.target as Node)) {
          menu.remove();
          linkMenuElement = null;
          document.removeEventListener('touchstart', closeHandler);
          document.removeEventListener('click', closeHandler);
        }
      };
      setTimeout(() => {
        document.addEventListener('touchstart', closeHandler);
        document.addEventListener('click', closeHandler);
      }, 100);
    };

    const linkLongPressPlugin = new Plugin({
      key: new PluginKey('iOSWebLinkLongPress'),
      view() {
        return {
          update(view) {
            const editorDom = view.dom;

            // Attach long-press handlers to editor
            const handleTouchStart = (e: TouchEvent) => {
              const target = e.target as HTMLElement;
              const touch = e.touches[0];

              // Check if touching a chip, link, or unfurl wrapper
              const chip = target.closest('.link-chip');
              const link = target.closest('a.web-link');
              const unfurlWrapper = target.closest('.oembed-unfurl-wrapper');

              if (chip || link || unfurlWrapper) {
                longPressTarget = (chip || link || unfurlWrapper) as HTMLElement;
                const touchX = touch.clientX;
                const touchY = touch.clientY;

                longPressTimer = setTimeout(() => {
                  if (!longPressTarget) return;

                  let url: string | null | undefined;
                  if (chip) {
                    url = chip.getAttribute('data-url');
                  } else if (link) {
                    url = (link as HTMLAnchorElement).href;
                  } else if (unfurlWrapper) {
                    url = unfurlWrapper.getAttribute('data-url');
                  }
                  if (!url) return;

                  // Find link position in document
                  let pos = view.posAtDOM(longPressTarget, 0);

                  // If it's an unfurl wrapper, we need to search the paragraph before it
                  // because the link is in the paragraph, not in the unfurl block
                  if (unfurlWrapper) {
                    // The unfurl block is at pos, so the paragraph before it ends at pos - 1
                    const $pos = view.state.doc.resolve(Math.max(0, pos - 1));
                    // Go up to find the paragraph
                    for (let d = $pos.depth; d >= 0; d--) {
                      const node = $pos.node(d);
                      if (node.type.name === 'paragraph') {
                        pos = $pos.start(d);
                        break;
                      }
                    }
                  }

                  // Find the link mark at this position
                  let linkMark: ProseMirrorMark | null = null;
                  let linkFrom = pos;
                  let linkTo = pos;

                  view.state.doc.nodesBetween(
                    Math.max(0, pos - 1),
                    Math.min(view.state.doc.content.size, pos + 200),
                    (node, nodePos) => {
                      if (node.isText && !linkMark) {
                        const mark = node.marks.find((m) => m.type.name === 'link');
                        if (mark && mark.attrs['href'] === url) {
                          linkMark = mark;
                          linkFrom = nodePos;
                          linkTo = nodePos + node.nodeSize;
                        }
                      }
                      return !linkMark;
                    }
                  );

                  if (!linkMark) return;

                  const currentMode = (linkMark.attrs['displayMode'] as string) || 'auto';
                  const context = detectLinkContext(view.state, pos);
                  const linkCount =
                    context === 'paragraph' ? countLinksInParagraph(view.state, pos) : 0;
                  const canUnfurl = context === 'paragraph' && linkCount === 1;

                  // Show the menu at touch position
                  showLinkMenu(touchX, touchY, linkFrom, linkTo, url, currentMode, canUnfurl);
                }, 500); // 500ms long press
              }
            };

            const handleTouchEnd = () => {
              if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
              }
              longPressTarget = null;
            };

            const handleTouchMove = () => {
              // Cancel long press on movement
              if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
              }
              longPressTarget = null;
            };

            editorDom.addEventListener('touchstart', handleTouchStart, { passive: true });
            editorDom.addEventListener('touchend', handleTouchEnd, { passive: true });
            editorDom.addEventListener('touchmove', handleTouchMove, { passive: true });
            editorDom.addEventListener('touchcancel', handleTouchEnd, { passive: true });
          },
          destroy() {
            // Cleanup handled by editor destroy
            if (linkMenuElement) {
              linkMenuElement.remove();
              linkMenuElement = null;
            }
          },
        };
      },
    });

    // Plugin to bake in displayMode when links are created
    // This ensures changing global preferences doesn't affect existing links
    const displayModeBakeInPlugin = new Plugin({
      key: new PluginKey('iOSWebLinkDisplayModeBakeIn'),

      appendTransaction: (transactions, oldState, newState) => {
        // Only process if document changed
        if (!transactions.some((tr) => tr.docChanged)) {
          return null;
        }

        const globalPreference = getIOSLinkDisplayPreference();

        // Track positions of links in old state
        const oldLinkPositions = new Set<string>();
        oldState.doc.descendants((node, pos) => {
          if (!node.isText) return true;
          const linkMark = node.marks.find((m) => m.type.name === 'link');
          if (linkMark) {
            const href = linkMark.attrs['href'] as string;
            oldLinkPositions.add(`${pos}:${href}`);
          }
          return true;
        });

        // Find new links with 'auto' displayMode and bake in the appropriate mode
        const linksToUpdate: {
          pos: number;
          nodeSize: number;
          mark: ProseMirrorMark;
          newDisplayMode: string;
        }[] = [];

        newState.doc.descendants((node, pos) => {
          if (!node.isText) return true;

          const linkMark = node.marks.find((m) => m.type.name === 'link');
          if (!linkMark) return true;

          const href = linkMark.attrs['href'] as string;
          const key = `${pos}:${href}`;

          // Skip if this exact link existed before
          if (oldLinkPositions.has(key)) return true;

          // CRITICAL: Never override an explicitly set displayMode
          // This preserves the creating editor's decision across sync
          const currentDisplayMode = linkMark.attrs['displayMode'] as string | undefined;
          if (
            currentDisplayMode === 'link' ||
            currentDisplayMode === 'chip' ||
            currentDisplayMode === 'unfurl'
          ) {
            return true; // Already has explicit displayMode, don't change it
          }

          // Determine the display mode to bake in based on global preference and context
          let newDisplayMode: string;
          if (globalPreference === 'none') {
            newDisplayMode = 'link';
          } else if (globalPreference === 'chip') {
            newDisplayMode = 'chip';
          } else if (globalPreference === 'link') {
            newDisplayMode = 'link';
          } else {
            // 'unfurl' preference - check context
            const context = detectLinkContext(newState, pos);
            if (context === 'paragraph') {
              const linkCount = countLinksInParagraph(newState, pos);
              newDisplayMode = linkCount === 1 ? 'unfurl' : 'chip';
            } else if (context === 'code') {
              newDisplayMode = 'link';
            } else {
              newDisplayMode = 'chip';
            }
          }

          linksToUpdate.push({ pos, nodeSize: node.nodeSize, mark: linkMark, newDisplayMode });
          return true;
        });

        // No links to update
        if (linksToUpdate.length === 0) {
          return null;
        }

        // Create transaction to update displayMode
        let tr = newState.tr;
        const linkMarkType = newState.schema.marks['link'];
        if (!linkMarkType) return null;

        // Process in reverse order to maintain positions
        for (const { pos, nodeSize, mark, newDisplayMode } of linksToUpdate.reverse()) {
          const newMark = linkMarkType.create({
            ...mark.attrs,
            displayMode: newDisplayMode,
          });
          tr = tr.removeMark(pos, pos + nodeSize, mark).addMark(pos, pos + nodeSize, newMark);
        }

        return tr;
      },
    });

    // Auto-unfurl plugin - inserts OEmbedUnfurl blocks when links are added in paragraphs
    // Only active when the link's displayMode is 'unfurl'
    const autoUnfurlPluginKey = new PluginKey('iOSWebLinkAutoUnfurl');
    const autoUnfurlPlugin = new Plugin({
      key: autoUnfurlPluginKey,

      appendTransaction: (transactions, oldState, newState) => {
        // Only process if document changed
        if (!transactions.some((tr) => tr.docChanged)) {
          return null;
        }

        // Skip if this transaction is from convertLinkDisplayMode (it handles unfurl insertion itself)
        const skipAutoUnfurl = transactions.some(
          (tr) => tr.getMeta('iOSWebLinkAutoUnfurl')?.skipAutoUnfurl
        );
        if (skipAutoUnfurl) {
          return null;
        }

        // Find new links added in this transaction
        const newLinks: { url: string; linkFrom: number; linkTo: number; paragraphEnd: number }[] =
          [];

        // Track positions of links in old state
        const oldLinkPositions = new Set<string>();
        oldState.doc.descendants((node, pos) => {
          if (!node.isText) return true;
          const linkMark = node.marks.find((m) => m.type.name === 'link');
          if (linkMark) {
            const href = linkMark.attrs['href'] as string;
            oldLinkPositions.add(`${pos}:${href}`);
          }
          return true;
        });

        // Find links in new state that weren't in old state
        newState.doc.descendants((node, pos) => {
          if (!node.isText) return true;

          const linkMark = node.marks.find((m) => m.type.name === 'link');
          if (!linkMark) return true;

          const href = linkMark.attrs['href'] as string;
          const displayMode = linkMark.attrs['displayMode'] as string | undefined;

          // Only process links with displayMode='unfurl'
          if (displayMode !== 'unfurl') return true;

          const key = `${pos}:${href}`;

          // Skip if this exact link existed before (even with different displayMode)
          // This prevents re-processing when displayMode changes
          if (oldLinkPositions.has(key)) return true;

          // Check context - only unfurl in paragraph
          const context = detectLinkContext(newState, pos);
          if (context !== 'paragraph') return true;

          // Find the end of the paragraph
          const $pos = newState.doc.resolve(pos);
          const paragraphEnd = $pos.end($pos.depth);

          // Check if unfurl already exists after this paragraph for this URL
          const nextPos = paragraphEnd + 1;
          if (nextPos < newState.doc.content.size) {
            const nextNode = newState.doc.nodeAt(nextPos);
            if (nextNode?.type.name === 'oembedUnfurl' && nextNode.attrs['url'] === href) {
              return true; // Already has unfurl for this URL
            }
          }

          // Store link start position (current pos) and calculate end
          const linkFrom = pos;
          const linkTo = pos + node.nodeSize;

          newLinks.push({ url: href, linkFrom, linkTo, paragraphEnd });
          return true;
        });

        // No new single-link paragraphs found
        if (newLinks.length === 0) {
          return null;
        }

        // Create transaction to insert unfurl blocks and remove link text
        let tr = newState.tr;

        // Process in reverse order to maintain positions
        for (const link of newLinks.reverse()) {
          // Get the OEmbedUnfurl node type
          const unfurlType = newState.schema.nodes['oembedUnfurl'];
          if (!unfurlType) {
            continue;
          }

          // Create the unfurl node
          const unfurlNode = unfurlType.create({
            url: link.url,
            isLoading: true,
          });

          // Insert after the paragraph (paragraphEnd + 1 is after the closing tag)
          tr = tr.insert(link.paragraphEnd + 1, unfurlNode);

          // Note: We don't delete the link text - CSS decorations hide it with 'web-link-hidden'
          // Keeping the link text in the document allows proper conversion between modes
        }

        return tr;
      },
    });

    // Put our plugins BEFORE parentPlugins so they run first
    // Order: chip decorations, displayMode bake-in, auto-unfurl, long-press, then parent plugins
    return [
      chipDecorationPlugin,
      displayModeBakeInPlugin,
      autoUnfurlPlugin,
      linkLongPressPlugin,
      ...parentPlugins,
    ];
  },
});

/**
 * Find all links and create decorations for chips and hidden unfurl links
 */
function findLinkDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (!node.isText) return true;

    // Find link mark
    const linkMark = node.marks.find((m) => m.type.name === 'link');
    if (!linkMark) return true;

    const href = linkMark.attrs['href'] as string;
    const displayMode = (linkMark.attrs['displayMode'] as WebLinkDisplayMode) ?? 'auto';
    const nodeEnd = pos + node.nodeSize;

    // Handle chip mode - hide text and show chip widget
    if (displayMode === 'chip') {
      // Hide the link text
      decorations.push(Decoration.inline(pos, nodeEnd, { class: 'web-link-hidden' }));

      // Add chip widget
      decorations.push(Decoration.widget(nodeEnd, () => createLinkChip(href), { side: 1 }));

      // Trigger metadata fetch if not cached
      if (!chipMetadataCache.has(href)) {
        requestChipMetadata(href);
      }
    }

    // Handle unfurl mode - hide the link text (unfurl block renders separately)
    if (displayMode === 'unfurl') {
      decorations.push(Decoration.inline(pos, nodeEnd, { class: 'web-link-hidden' }));
    }

    return true;
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Create a chip element for a link
 */
function createLinkChip(href: string): HTMLElement {
  const domain = extractDomain(href);
  const cached = chipMetadataCache.get(href);
  const displayTitle = cached?.title || domain;
  const favicon = cached?.favicon;

  const chip = document.createElement('span');
  chip.className = 'link-chip';
  chip.setAttribute('data-url', href);
  chip.setAttribute('title', href);

  // Favicon or default icon
  if (favicon) {
    const img = document.createElement('img');
    img.src = favicon;
    img.alt = '';
    img.className = 'link-chip-favicon';
    chip.appendChild(img);
  } else {
    // Link icon SVG
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'link-chip-icon');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '2');

    const path1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path1.setAttribute('d', 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71');
    const path2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path2.setAttribute('d', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71');

    icon.appendChild(path1);
    icon.appendChild(path2);
    chip.appendChild(icon);
  }

  // Title text
  const title = document.createElement('span');
  title.className = 'link-chip-title';
  title.textContent = displayTitle;
  chip.appendChild(title);

  return chip;
}

/**
 * iOS Editor Bridge API
 */
const NoteCoveEditor = {
  /**
   * Initialize the editor in a container element
   *
   * Creates a Y.Doc and binds it to the editor via the Collaboration extension.
   * This ensures all editor changes automatically flow to the Y.Doc and vice versa.
   */
  init(containerId: string = 'editor') {
    const container = document.getElementById(containerId);
    if (!container) {
      postToSwift('error', { message: `Container #${containerId} not found` });
      return false;
    }

    // Initialize emoji registry
    try {
      const registry = getEmojiRegistry();
      console.log('[NoteCoveEditor] Emoji registry initialized:', registry.getStats());
    } catch (error) {
      console.error('[NoteCoveEditor] Failed to initialize emoji registry:', error);
    }

    // Inject emoji CSS (in case HTML file gets reverted by linters)
    if (!document.getElementById('emoji-styles')) {
      const style = document.createElement('style');
      style.id = 'emoji-styles';
      style.textContent = `
        .ProseMirror .emoji {
          display: inline-block;
          vertical-align: middle;
          font-size: 1.25em;
          line-height: 1;
        }
        .ProseMirror .emoji-unicode {
          font-family: 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', 'Android Emoji', 'EmojiSymbols';
        }
        .ProseMirror .emoji-custom {
          width: 1.25em;
          height: 1.25em;
          object-fit: contain;
        }
        .ProseMirror .emoji-hidden {
          display: none;
        }
        .ProseMirror .emoji-error {
          color: #ff3b30;
          font-style: italic;
          font-size: 0.8em;
        }
      `;
      document.head.appendChild(style);
    }

    // Create Y.Doc BEFORE editor - Collaboration extension needs it at init time
    ydoc = new Y.Doc();

    editor = new Editor({
      element: container,
      extensions: [
        StarterKit.configure({
          heading: false, // Use CollapsibleHeading instead
          bulletList: false, // Use custom version that accepts taskItem
          // IMPORTANT: Disable built-in history - Collaboration uses yUndoManager
          history: false,
        }),
        // CollapsibleHeading with heading IDs and collapse functionality
        CollapsibleHeading.configure({
          levels: [1, 2, 3],
        }),
        // CollapseDecorations to hide content under collapsed headings
        CollapseDecorations,
        // Custom BulletList that accepts both listItem and taskItem (matches desktop)
        NotecoveBulletList,
        Underline,
        TriStateTaskItem,
        Table.configure({
          resizable: false,
        }),
        TableRow,
        TableCell,
        TableHeader,
        // Custom WebLink with displayMode support for chip/unfurl/link display
        iOSWebLink,
        NotecoveImage,
        Placeholder.configure({
          placeholder: 'Start writing...',
        }),
        // Collaboration extension binds Y.Doc to editor
        // Changes flow automatically: editor <-> Y.Doc
        Collaboration.configure({
          document: ydoc,
          field: 'content', // Use 'content' fragment for ProseMirror content
        }),
        // Inter-note link extension for [[note-id]] support
        iOSInterNoteLink,
        // Hashtag styling extension for #hashtag support
        iOSHashtag,
        // MentionNode for user mentions (atomic inline node)
        iOSMentionNode,
        // @mention autocomplete extension for @ trigger
        iOSAtMention,
        // Date chip decoration extension for YYYY-MM-DD patterns
        iOSDateChip,
        // Link autocomplete extension for [[ trigger
        iOSLinkAutocomplete,
        // oEmbed unfurl extension for link previews
        iOSOEmbedUnfurl,
        // Comment mark extension for comment thread highlighting
        iOSCommentMark,
        // Emoji extension for :shortcode: rendering
        iOSEmoji,
      ],
      editorProps: {
        attributes: {
          class: 'prose prose-sm sm:prose focus:outline-none',
        },
        handlePaste: (view, event) => {
          // Check for pasted images
          const items = event.clipboardData?.items;
          if (!items) return false;

          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item.type.startsWith('image/')) {
              // Get the image as a blob
              const blob = item.getAsFile();
              if (blob) {
                event.preventDefault();
                // Read as base64 and send to Swift for storage
                const reader = new FileReader();
                reader.onload = () => {
                  const base64 = (reader.result as string).split(',')[1];
                  const mimeType = blob.type;
                  postToSwift('imagePasted', { base64, mimeType });
                };
                reader.readAsDataURL(blob);
                return true;
              }
            }
          }
          return false;
        },
        handleDrop: (view, event) => {
          // Check for dropped image files
          const files = event.dataTransfer?.files;
          if (!files || files.length === 0) return false;

          for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (file.type.startsWith('image/')) {
              event.preventDefault();
              // Read as base64 and send to Swift for storage
              const reader = new FileReader();
              reader.onload = () => {
                const base64 = (reader.result as string).split(',')[1];
                const mimeType = file.type;
                const filename = file.name || `dropped.${mimeType.split('/')[1] || 'jpg'}`;
                postToSwift('imageDropped', { base64, mimeType, filename });
              };
              reader.readAsDataURL(file);
              return true;
            }
          }
          return false;
        },
      },
      onUpdate: () => {
        const t0 = performance.now();
        // Schedule auto-save (debounced)
        // Note: We intentionally don't call getHTML()/getJSON() here as they're expensive
        // and would cause noticeable lag during fast typing (e.g., Scribble input)
        scheduleAutoSave();
        perfLog('onUpdate', t0);
      },
      // Note: onSelectionUpdate removed for performance - it was firing on every
      // selection change but Swift wasn't using the data. Can re-add if we need
      // toolbar formatting state in the future.
      onFocus: () => {
        postToSwift('focused');
        // Warm up Y.js paths to reduce first-keystroke lag (especially with Scribble)
        // A no-op transaction primes the code paths before actual typing starts
        if (ydoc) {
          Y.transact(ydoc, () => {}, 'warmup');
        }
      },
      onBlur: () => {
        postToSwift('blurred');
        // Save immediately on blur if there are pending changes
        // This ensures changes are persisted when user navigates away
        // Only save if there's actually a pending auto-save timer (unsaved changes)
        if (autoSaveTimer) {
          cancelAutoSave();
          performAutoSave();
        }
      },
    });

    postToSwift('ready');
    return true;
  },

  /**
   * Load emoji data from JSON strings provided by Swift
   * Called from Swift after loading emoji files from Bundle
   *
   * @param unicodeJSON - JSON string containing Unicode emoji data
   * @param blobJSON - JSON string containing Blob emoji pack manifest
   */
  loadEmojisFromJSON(unicodeJSON: string, blobJSON: string) {
    try {
      const registry = getEmojiRegistry();
      console.log('[NoteCoveEditor] Loading emojis from JSON...');

      // Load Unicode emojis
      try {
        if (unicodeJSON) {
          const data = JSON.parse(unicodeJSON);
          if (data && data.emojis) {
            registry.registerMany(data.emojis);
            console.log(`[NoteCoveEditor] Loaded ${data.emojis.length} Unicode emojis`);
          }
        } else {
          console.warn('[NoteCoveEditor] Unicode emoji JSON is empty (non-fatal)');
        }
      } catch (error) {
        console.error('[NoteCoveEditor] Failed to parse Unicode emoji JSON:', error);
      }

      // Load Blob emoji pack
      try {
        if (blobJSON) {
          const blobPack = JSON.parse(blobJSON) as EmojiPack;

          // Platform-specific URL generator for iOS
          // Use notecove://bundle/ scheme to load from app bundle via ImageSchemeHandler
          const getImageUrl = (filename: string) =>
            `notecove://bundle/emojis/blob-emoji/${filename}`;

          loadBlobEmojis(registry, blobPack, getImageUrl);
          console.log(`[NoteCoveEditor] Loaded ${blobPack.emojis.length} Blob emojis`);
        } else {
          console.warn('[NoteCoveEditor] Blob emoji JSON is empty (non-fatal)');
        }
      } catch (error) {
        console.error('[NoteCoveEditor] Failed to parse Blob emoji JSON:', error);
      }

      const stats = registry.getStats();
      console.log('[NoteCoveEditor] Emoji loading complete:', stats);
      postToSwift('emojisLoaded', { stats });
      return true;
    } catch (error) {
      console.error('[NoteCoveEditor] Failed to load emojis from JSON:', error);
      return false;
    }
  },

  /**
   * Load content from a Yjs document state (base64 encoded)
   *
   * With the Collaboration extension, we just apply the update to the Y.Doc
   * and the editor content syncs automatically.
   */
  loadFromYjs(noteId: string, stateBase64: string, isNewNote: boolean = false) {
    if (!editor || !ydoc) {
      postToSwift('error', { message: 'Editor not initialized' });
      return false;
    }

    // Cancel any pending auto-save from previous note
    cancelAutoSave();
    isLoadingNote = true;

    try {
      currentNoteId = noteId;

      // Decode the state
      const bytes = base64ToUint8Array(stateBase64);

      // Apply to Y.Doc - Collaboration extension automatically syncs to editor
      Y.applyUpdate(ydoc, bytes, 'load');

      // Capture the state vector BEFORE any modifications - this is our baseline for delta encoding
      originalStateVector = Y.encodeStateVector(ydoc);

      // For new notes (or if document is empty), insert an H1 heading and focus
      const isEmpty = editor.isEmpty;
      if (isNewNote || isEmpty) {
        // Allow saves now so the H1 insertion is captured
        isLoadingNote = false;

        editor
          .chain()
          .setContent([{ type: 'heading', attrs: { level: 1 }, content: [] }])
          .focus('end')
          .run();

        // Trigger an immediate save to persist the H1
        scheduleAutoSave();
      } else {
        // Allow auto-saves now that loading is complete
        isLoadingNote = false;
      }

      postToSwift('loaded', { noteId });
      return true;
    } catch (error) {
      isLoadingNote = false;
      postToSwift('error', {
        message: `Failed to load: ${error instanceof Error ? error.message : 'Unknown error'}`,
      });
      return false;
    }
  },

  /**
   * Load content from HTML
   */
  loadFromHTML(noteId: string, html: string) {
    if (!editor) {
      postToSwift('error', { message: 'Editor not initialized' });
      return false;
    }

    currentNoteId = noteId;
    editor.commands.setContent(html);
    postToSwift('loaded', { noteId });
    return true;
  },

  /**
   * Create a new empty document
   *
   * The Y.Doc was already created during init() and is empty.
   * We just need to set the noteId and capture the state vector.
   * For new notes, we insert an H1 heading and focus the editor.
   */
  newDocument(noteId: string) {
    if (!editor || !ydoc) {
      postToSwift('error', { message: 'Editor not initialized' });
      return false;
    }

    // Cancel any pending auto-save from previous note
    cancelAutoSave();
    isLoadingNote = true;

    currentNoteId = noteId;

    // Insert an H1 heading as the first block for new notes
    // This gives users a clear starting point for their note title
    editor
      .chain()
      .setContent([{ type: 'heading', attrs: { level: 1 }, content: [] }])
      .focus('end')
      .run();

    // For new documents, capture the state AFTER inserting the H1
    originalStateVector = Y.encodeStateVector(ydoc);

    // Allow auto-saves now
    isLoadingNote = false;

    postToSwift('loaded', { noteId });
    return true;
  },

  /**
   * Get the current Yjs state as base64 (full state, not delta)
   */
  getYjsState(): string | null {
    if (!ydoc) return null;
    const state = Y.encodeStateAsUpdate(ydoc);
    return uint8ArrayToBase64(state);
  },

  /**
   * Get the update (delta) since the last save as base64.
   *
   * With the Collaboration extension, the Y.Doc is automatically kept in sync
   * with the editor. We just encode the delta since the original state.
   *
   * IMPORTANT: We no longer do "delete all + insert all" which caused content
   * duplication when concurrent edits merged.
   *
   * Returns null if editor is not initialized.
   */
  syncAndGetUpdate(): string | null {
    // Cancel any pending auto-save since we're saving now
    cancelAutoSave();

    if (!editor || !ydoc) return null;

    try {
      // Y.Doc is already up-to-date thanks to Collaboration extension
      // Just encode the delta since the original state
      const update = originalStateVector
        ? Y.encodeStateAsUpdate(ydoc, originalStateVector)
        : Y.encodeStateAsUpdate(ydoc);

      // Update the state vector for next save
      originalStateVector = Y.encodeStateVector(ydoc);

      postToSwift('synced', { noteId: currentNoteId });
      return uint8ArrayToBase64(update);
    } catch (error) {
      postToSwift('error', {
        message: `Failed to sync: ${error instanceof Error ? error.message : 'Unknown error'}`,
      });
      return null;
    }
  },

  /**
   * Apply a remote Yjs update to the current document.
   *
   * Called by Swift when ActivitySync detects changes from another instance.
   * The Collaboration extension will automatically update the editor content.
   *
   * @param noteId - The note ID (must match current note)
   * @param updateBase64 - Base64-encoded Yjs update
   * @returns true if applied, false if note mismatch or error
   */
  applyRemoteUpdate(noteId: string, updateBase64: string): boolean {
    if (!editor || !ydoc) {
      console.log('[ios-editor] applyRemoteUpdate: editor not initialized');
      return false;
    }

    if (currentNoteId !== noteId) {
      console.log(
        `[ios-editor] applyRemoteUpdate: note mismatch (current: ${currentNoteId}, received: ${noteId})`
      );
      return false;
    }

    try {
      // IMPORTANT: Save any pending local edits BEFORE applying the remote update.
      // Otherwise, local edits made since the last save would be "forgotten" when
      // we update originalStateVector after applying the remote state.
      // Only save if there's actually a pending auto-save timer (unsaved changes).
      if (autoSaveTimer) {
        cancelAutoSave();
        performAutoSave();
      }

      const bytes = base64ToUint8Array(updateBase64);

      // Apply update with 'remote' origin - Collaboration extension syncs to editor
      Y.applyUpdate(ydoc, bytes, 'remote');

      // Update state vector for future delta encoding
      originalStateVector = Y.encodeStateVector(ydoc);

      console.log(`[ios-editor] Applied remote update: ${bytes.length} bytes`);
      postToSwift('remoteUpdateApplied', { noteId });
      return true;
    } catch (error) {
      console.error('[ios-editor] Failed to apply remote update:', error);
      return false;
    }
  },

  /**
   * Get current content as HTML
   */
  getHTML(): string {
    return editor?.getHTML() || '';
  },

  /**
   * Get current content as JSON
   */
  getJSON(): object {
    return editor?.getJSON() || {};
  },

  // MARK: - Formatting Commands

  toggleBold() {
    editor?.chain().focus().toggleBold().run();
  },

  toggleItalic() {
    editor?.chain().focus().toggleItalic().run();
  },

  toggleUnderline() {
    editor?.chain().focus().toggleUnderline().run();
  },

  toggleStrike() {
    editor?.chain().focus().toggleStrike().run();
  },

  toggleCode() {
    editor?.chain().focus().toggleCode().run();
  },

  toggleHeading(level: 1 | 2 | 3) {
    editor?.chain().focus().toggleHeading({ level }).run();
  },

  setParagraph() {
    editor?.chain().focus().setParagraph().run();
  },

  toggleBulletList() {
    editor?.chain().focus().toggleBulletList().run();
  },

  toggleOrderedList() {
    editor?.chain().focus().toggleOrderedList().run();
  },

  toggleTaskList() {
    editor?.chain().focus().toggleTaskItem().run();
  },

  toggleBlockquote() {
    editor?.chain().focus().toggleBlockquote().run();
  },

  toggleCodeBlock() {
    editor?.chain().focus().toggleCodeBlock().run();
  },

  setHorizontalRule() {
    editor?.chain().focus().setHorizontalRule().run();
  },

  // MARK: - Link Commands

  setLink(url: string) {
    editor?.chain().focus().setLink({ href: url }).run();
  },

  unsetLink() {
    editor?.chain().focus().unsetLink().run();
  },

  // MARK: - Link Display Preference

  /**
   * Set the global link display preference.
   * This affects how newly created links are displayed.
   *
   * @param preference - 'unfurl' (single links unfurl), 'chip' (all chips), 'link' (plain links), 'none' (no decoration)
   */
  setLinkDisplayPreference(preference: 'unfurl' | 'chip' | 'link' | 'none') {
    setIOSLinkDisplayPreference(preference);
  },

  /**
   * Get the current link display preference.
   */
  getLinkDisplayPreference(): 'unfurl' | 'chip' | 'link' | 'none' {
    return getIOSLinkDisplayPreference();
  },

  /**
   * Convert a specific link's display mode.
   * Called by Swift after user selects from the link conversion menu.
   *
   * @param from - Start position of the link
   * @param to - End position of the link
   * @param url - The link URL
   * @param newMode - 'chip', 'unfurl', or 'link'
   */
  convertLinkDisplayMode(
    from: number,
    to: number,
    url: string,
    newMode: 'chip' | 'unfurl' | 'link'
  ) {
    if (!editor) {
      console.error('[NoteCoveEditor] convertLinkDisplayMode: editor not initialized');
      return;
    }

    const { state, dispatch } = editor.view;
    const linkMarkType = state.schema.marks['link'];
    if (!linkMarkType) return;

    let tr = state.tr;

    // Check current displayMode
    // Link text is always present (hidden via CSS decorations when displayMode='unfurl')
    let currentMode: string | undefined;
    try {
      const node = state.doc.nodeAt(from);
      if (node) {
        const existingLinkMark = node.marks.find((m) => m.type === linkMarkType);
        currentMode = existingLinkMark?.attrs['displayMode'];
      }
    } catch (e) {
      // Position invalid
      console.error('[convertLinkDisplayMode] Invalid position:', from, e);
      return;
    }

    // Find paragraph for inserting/removing unfurl block
    const $pos = state.doc.resolve(from);
    const paragraphEnd = $pos.end($pos.depth);
    const nextPos = paragraphEnd + 1;

    // If converting TO unfurl, insert unfurl block
    if (newMode === 'unfurl' && currentMode !== 'unfurl') {
      if (nextPos < state.doc.content.size) {
        const nextNode = state.doc.nodeAt(nextPos);
        // Check if there's already an unfurl for this URL
        if (nextNode?.type.name !== 'oembedUnfurl' || nextNode.attrs['url'] !== url) {
          // Either no unfurl, or unfurl for different URL - safe to insert
          const unfurlType = state.schema.nodes['oembedUnfurl'];
          if (unfurlType) {
            const unfurlNode = unfurlType.create({
              url,
              isLoading: true,
            });
            tr = tr.insert(paragraphEnd + 1, unfurlNode);
          }
        }
      } else {
        // No node after paragraph, safe to insert
        const unfurlType = state.schema.nodes['oembedUnfurl'];
        if (unfurlType) {
          const unfurlNode = unfurlType.create({
            url,
            isLoading: true,
          });
          tr = tr.insert(paragraphEnd + 1, unfurlNode);
        }
      }
    }

    // If converting FROM unfurl to something else, remove unfurl block
    if (currentMode === 'unfurl' && newMode !== 'unfurl') {
      if (nextPos < state.doc.content.size) {
        const nextNode = state.doc.nodeAt(nextPos);
        if (nextNode?.type.name === 'oembedUnfurl' && nextNode.attrs['url'] === url) {
          tr = tr.delete(nextPos, nextPos + nextNode.nodeSize);
        }
      }
    }

    // Update the link mark's displayMode (link text stays in document, CSS hides it if needed)
    const newMark = linkMarkType.create({ href: url, displayMode: newMode });
    tr = tr.removeMark(from, to, linkMarkType);
    tr = tr.addMark(from, to, newMark);

    // Force chip plugin to refresh decorations
    tr = tr.setMeta(chipPluginKey, { refresh: true });

    // Tell autoUnfurlPlugin to skip this transaction (we handled unfurl insertion/removal)
    tr = tr.setMeta('iOSWebLinkAutoUnfurl', { skipAutoUnfurl: true });

    dispatch(tr);
    editor.commands.focus();
  },

  // MARK: - Image Commands

  /**
   * Insert a NoteCove image at the current cursor position.
   * Used when user selects an image from photo library or pastes from clipboard.
   */
  insertNotecoveImage(imageId: string, sdId: string, alt?: string) {
    console.log(`[NoteCoveEditor] insertNotecoveImage called: imageId=${imageId}, sdId=${sdId}`);
    if (!editor) {
      console.error('[NoteCoveEditor] insertNotecoveImage: editor not initialized');
      return;
    }
    editor
      ?.chain()
      .focus()
      .insertNotecoveImage({ imageId, sdId, alt: alt || '' })
      .run();
    // Log the DOM after insertion
    setTimeout(() => {
      const imgs = document.querySelectorAll('.notecove-image img');
      console.log(`[NoteCoveEditor] After insertion: found ${imgs.length} images`);
      imgs.forEach((img, i) => {
        const imgEl = img as HTMLImageElement;
        console.log(
          `[NoteCoveEditor] Image ${i}: src=${imgEl.src}, complete=${imgEl.complete}, naturalWidth=${imgEl.naturalWidth}`
        );
      });
    }, 100);
    postToSwift('imageInserted', { imageId, sdId });
  },

  // MARK: - Generic Content Insertion

  /**
   * Insert arbitrary content at the current cursor position
   * Used by emoji picker and other components that need to insert text/nodes
   */
  insertContent(content: string) {
    if (!editor) {
      console.error('[NoteCoveEditor] insertContent: editor not initialized');
      return;
    }
    editor.chain().focus().insertContent(content).run();
  },

  // MARK: - Table Commands

  insertTable(rows: number = 3, cols: number = 3) {
    editor?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
  },

  addRowBefore() {
    editor?.chain().focus().addRowBefore().run();
  },

  addRowAfter() {
    editor?.chain().focus().addRowAfter().run();
  },

  addColumnBefore() {
    editor?.chain().focus().addColumnBefore().run();
  },

  addColumnAfter() {
    editor?.chain().focus().addColumnAfter().run();
  },

  deleteRow() {
    editor?.chain().focus().deleteRow().run();
  },

  deleteColumn() {
    editor?.chain().focus().deleteColumn().run();
  },

  deleteTable() {
    editor?.chain().focus().deleteTable().run();
  },

  // MARK: - History

  undo() {
    editor?.chain().focus().undo().run();
  },

  redo() {
    editor?.chain().focus().redo().run();
  },

  // MARK: - Focus & Editable

  focus() {
    editor?.commands.focus();
  },

  blur() {
    editor?.commands.blur();
  },

  /**
   * Set whether the editor is editable.
   * Use false for read-only view mode.
   */
  setEditable(enabled: boolean) {
    editor?.setEditable(enabled);
  },

  /**
   * Check if the editor is currently editable.
   */
  isEditable(): boolean {
    return editor?.isEditable ?? false;
  },

  // MARK: - Inter-Note Links

  /**
   * Set the title for a note ID (called by Swift after title lookup)
   * This updates the display of [[note-id]] links to show the note title
   *
   * @param noteId - The note ID
   * @param title - The note title to display
   * @param isBroken - Whether the note doesn't exist (deleted or not found)
   */
  setNoteTitle(noteId: string, title: string, isBroken: boolean = false) {
    setNoteTitle(noteId, title, isBroken);
    // Trigger decoration refresh to show the new title
    this.refreshLinkDecorations();
  },

  /**
   * Clear the note title cache (call when loading a new note)
   */
  clearNoteTitleCache() {
    clearNoteTitleCache();
  },

  /**
   * Set the heading text for a heading ID (called by Swift after heading lookup)
   * This updates the display of [[note-id#heading-id]] links to show the heading text
   *
   * @param noteId - The note ID containing the heading
   * @param headingId - The heading ID (h_XXXXXXXX format)
   * @param text - The heading text to display, or null if not found
   */
  setHeadingText(noteId: string, headingId: string, text: string | null) {
    setHeadingText(noteId, headingId, text);
    // Trigger decoration refresh to show the new heading text
    this.refreshLinkDecorations();
  },

  /**
   * Force refresh of inter-note link decorations
   * Call this after updating note titles in the cache
   */
  refreshLinkDecorations() {
    if (!editor) return;
    // Dispatch a transaction with forceDecoration meta to trigger re-decoration
    const tr = editor.state.tr.setMeta('forceDecoration', true);
    editor.view.dispatch(tr);
  },

  // MARK: - Link Autocomplete

  /**
   * Resolve a pending Swift request (promise-based communication)
   * Called by Swift to return results for searchNotesForAutocomplete, getHeadingsForNote, etc.
   *
   * @param requestId - The request ID from the original message
   * @param result - The result data to resolve the promise with
   */
  resolveSwiftRequest(requestId: string, result: unknown) {
    resolveSwiftRequest(requestId, result);
  },

  /**
   * Check if link autocomplete popup is currently visible
   */
  isLinkAutocompleteActive(): boolean {
    return suggestionPopup !== null;
  },

  // MARK: - oEmbed

  /**
   * Set oEmbed fetch result from Swift
   *
   * Called by Swift after fetching oEmbed data for a URL.
   * Updates the corresponding unfurl node with the result.
   *
   * @param requestId - The request ID from the original fetchOEmbed message
   * @param result - The fetch result with data or error
   */
  setOEmbedResult(
    requestId: string,
    result: {
      success: boolean;
      data?: {
        type: string;
        title?: string;
        description?: string;
        thumbnail_url?: string;
        provider_name?: string;
        provider_url?: string;
        author_name?: string;
        html?: string;
        width?: number;
        height?: number;
      };
      error?: string;
      errorType?: string;
    }
  ) {
    handleOEmbedResult(requestId, result);
  },

  /**
   * Set chip metadata result from Swift
   *
   * Called by Swift after fetching title and favicon for a chip URL.
   * Updates the chip display with the fetched metadata.
   *
   * @param requestId - The request ID from the original fetchChipMetadata message
   * @param result - The metadata with title and/or favicon (base64 data URL)
   */
  setChipMetadata(requestId: string, result: { title?: string; favicon?: string } | null) {
    handleChipMetadataResponse(requestId, result);
  },

  // MARK: - Comments

  /**
   * Get the current selection for creating a comment.
   * Returns the selection positions and selected text.
   *
   * Called by Swift when the user taps the comment button.
   *
   * @returns Object with from, to positions and selected text, or null if no selection
   */
  getSelectionForComment(): { from: number; to: number; text: string } | null {
    if (!editor) return null;

    const { from, to, empty } = editor.state.selection;
    if (empty) {
      return { from, to, text: '' };
    }

    const text = editor.state.doc.textBetween(from, to, ' ');
    return { from, to, text };
  },

  /**
   * Apply a comment mark to a range of text.
   * Called by Swift after creating a comment thread.
   *
   * @param threadId - The ID of the comment thread
   * @param from - Start position
   * @param to - End position
   */
  applyCommentMark(threadId: string, from: number, to: number): boolean {
    if (!editor) return false;

    editor.chain().focus().setTextSelection({ from, to }).setCommentMark(threadId).run();
    return true;
  },

  /**
   * Remove a comment mark from the editor.
   * Called by Swift when a comment thread is deleted.
   *
   * @param threadId - The ID of the comment thread to remove
   */
  removeCommentMark(threadId: string): boolean {
    if (!editor) return false;

    // Find and remove the comment mark with this threadId
    const { doc, schema } = editor.state;
    const markType = schema.marks['commentMark'];
    if (!markType) return false;

    let foundMark = false;
    const tr = editor.state.tr;

    // Search for all ranges with this mark
    doc.descendants((node, pos) => {
      if (node.isText) {
        const marks = node.marks.filter(
          (m) => m.type === markType && m.attrs['threadId'] === threadId
        );
        if (marks.length > 0) {
          foundMark = true;
          const mark = marks[0];
          tr.removeMark(pos, pos + node.nodeSize, mark);
        }
      }
    });

    if (foundMark) {
      editor.view.dispatch(tr);
    }
    return foundMark;
  },

  // MARK: - Cleanup

  /**
   * Flush any pending changes immediately.
   *
   * Called by Swift when the view is about to disappear. This ensures
   * any changes made since the last auto-save are persisted.
   *
   * Unlike syncAndGetUpdate(), this doesn't return a value - it triggers
   * the auto-save flow which sends the update via postToSwift('autoSave').
   */
  flushPendingChanges() {
    // Only save if there are pending changes (autoSaveTimer is set)
    // This prevents spurious writes when just viewing a note without editing
    let hadChanges = false;
    if (autoSaveTimer) {
      cancelAutoSave();
      performAutoSave();
      hadChanges = true;
    }
    // Signal Swift that flush is complete. WKWebView delivers messages in order,
    // so this arriving guarantees any preceding autoSave message was already delivered.
    postToSwift('flushComplete', { hadChanges });
  },

  /**
   * Handle date picker result from Swift
   *
   * Called by Swift when the user selects a date from the native date picker.
   * Inserts the selected date at the stored position.
   */
  handleDatePickerResult(requestId: string, selectedDate: string) {
    console.log(
      `[NoteCoveEditor] handleDatePickerResult: requestId=${requestId}, date=${selectedDate}`
    );

    const callback = datePickerCallbacks.get(requestId);
    if (!callback) {
      console.warn(`[NoteCoveEditor] No callback found for requestId: ${requestId}`);
      return;
    }

    const { editor: view, position } = callback;

    // If this is from @date selection, just insert at the position
    if (typeof view.chain === 'function') {
      // This is an editor instance (from @mention)
      view.chain().focus().insertContentAt(position, selectedDate).run();
      console.log(`[NoteCoveEditor] Inserted date at position ${position}: ${selectedDate}`);
    } else {
      // This is a ProseMirror view (from date chip click)
      // Find and replace the existing date
      const { state, dispatch } = view;
      const tr = state.tr;

      // Find the date chip at the stored position
      const $pos = state.doc.resolve(position);
      const textNode = $pos.parent.maybeChild($pos.index());

      if (textNode && textNode.isText) {
        const text = textNode.text || '';
        const nodeStart = position - $pos.parentOffset;
        const matches = findDateMatches(text);

        // Find the date at our position
        for (const match of matches) {
          const from = nodeStart + match.index;
          const to = from + match.date.length;

          if (position >= from && position <= to) {
            // Replace the old date with the new one
            tr.replaceWith(from, to, state.schema.text(selectedDate));
            dispatch(tr);
            console.log(
              `[NoteCoveEditor] Replaced date at ${from}-${to}: ${match.date} -> ${selectedDate}`
            );
            break;
          }
        }
      }
    }

    // Clean up
    datePickerCallbacks.delete(requestId);
  },

  /**
   * Handle mention users result from Swift
   *
   * Called by Swift when getMentionUsers returns user data.
   * Resolves the pending promise with the user array.
   */
  handleMentionUsersResult(requestId: string, usersJson: string) {
    console.log(`[NoteCoveEditor] handleMentionUsersResult: requestId=${requestId}`);

    const callback = mentionUsersCallbacks.get(requestId);
    if (!callback) {
      console.warn(`[NoteCoveEditor] No callback found for requestId: ${requestId}`);
      return;
    }

    try {
      // Parse the JSON array
      const usersData = JSON.parse(usersJson);
      console.log(`[NoteCoveEditor] Parsed ${usersData.length} users`);

      // Convert to MentionUserItem format
      const users: MentionUserItem[] = usersData.map((user: any) => ({
        type: 'user' as const,
        profileId: user.profileId,
        handle: user.handle,
        displayName: user.displayName,
        isSelf: user.isSelf ?? false,
      }));

      // Resolve the promise
      callback(users);
    } catch (error) {
      console.error(`[NoteCoveEditor] Failed to parse users JSON:`, error);
      callback([]);
    }

    // Clean up
    mentionUsersCallbacks.delete(requestId);
  },

  destroy() {
    cancelAutoSave();
    editor?.destroy();
    editor = null;
    ydoc = null;
    currentNoteId = null;
    isLoadingNote = false;
  },

  /**
   * Get the editor instance (for testing)
   */
  get editor() {
    return editor;
  },
};

// Export to window for Swift access
window.NoteCoveEditor = NoteCoveEditor;

export default NoteCoveEditor;
