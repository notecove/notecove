/**
 * iOS Inter-Note Link Extension
 *
 * A simplified version of the desktop InterNoteLink extension.
 * Parses [[note-id]] patterns and makes them clickable.
 * On click, sends a message to Swift for navigation.
 *
 * Supports three note ID formats:
 * - Full EntityId: 36 chars (e.g., 550e8400-e29b-41d4-a716-446655440000)
 * - Base32 ID: 26 chars (e.g., 7zjn42r72k7cgzy589m7jy7f7f)
 * - Compact EntityId: 22 chars (e.g., VQ6EAOKbQdSnFkRmVUQAAA)
 *
 * Supports: [[note-id]], [[note-id#heading-id]], [[#heading-id]]
 * Heading IDs: h_XXXXXXXX format (8 base64url chars after prefix)
 *
 * Uses shared LINK_WITH_HEADING_PATTERN from link-extractor for consistency with desktop.
 */

import { Extension } from '@tiptap/core';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import {
  LINK_WITH_HEADING_PATTERN,
  NOTE_LINK_PATTERN,
  parseNoteLink,
} from '../../utils/link-extractor.js';
import {
  resolveHeadingSuffix,
  resolveNoteLinkAriaLabel,
  resolveNoteLinkClassName,
} from '../../utils/note-link-display.js';
import { normalizeNoteId } from '../../utils/id-utils.js';
import { postToSwift } from '../swift-bridge.js';

// Cache for note titles (populated by Swift)
const noteTitleCache = new Map<string, string>();
const brokenLinkCache = new Set<string>();

// Cache for heading text: key is "noteId:headingId", value is heading text (null if not found)
const headingTextCache = new Map<string, string | null>();
// Track pending heading fetches to avoid duplicate requests
const pendingHeadingFetches = new Set<string>();

// Current note ID - set by the editor when loading a note
let currentNoteId: string | null = null;

/**
 * Set the current note ID (called when loading a note)
 */
export function setCurrentNoteId(noteId: string | null): void {
  currentNoteId = noteId;
}

/**
 * Get the current note ID
 */
export function getCurrentNoteId(): string | null {
  return currentNoteId;
}

/**
 * Update the title cache for a note (called from Swift)
 */
export function setNoteTitle(noteId: string, title: string, isBroken: boolean = false): void {
  noteTitleCache.set(noteId, title);
  if (isBroken) {
    brokenLinkCache.add(noteId);
  } else {
    brokenLinkCache.delete(noteId);
  }
}

/**
 * Get a note title from the cache
 */
export function getNoteTitle(noteId: string): string | undefined {
  return noteTitleCache.get(noteId);
}

/**
 * Get display text for a note link for use in search.
 * Returns the current title from cache if available, otherwise falls back to embedded title.
 */
export function getNoteDisplayTextForSearch(noteId: string, embeddedTitle: string): string {
  return noteTitleCache.get(noteId) ?? embeddedTitle;
}

/**
 * Update the heading text cache (called from Swift)
 * @param noteId - The note containing the heading
 * @param headingId - The heading ID (h_XXXXXXXX format)
 * @param text - The heading text, or null if heading not found
 */
export function setHeadingText(noteId: string, headingId: string, text: string | null): void {
  const cacheKey = `${noteId}:${headingId}`;
  headingTextCache.set(cacheKey, text);
  pendingHeadingFetches.delete(cacheKey);
}

/**
 * Clear title caches (called when switching notes or on demand)
 */
export function clearNoteTitleCache(): void {
  noteTitleCache.clear();
  brokenLinkCache.clear();
  headingTextCache.clear();
  pendingHeadingFetches.clear();
}

/**
 * Find a complete [[uuid]] or [[uuid#heading]] link ending exactly at the given position
 * Used for Backspace handling to select the entire link
 */
export function findLinkEndingAt(
  doc: ProseMirrorNode,
  pos: number
): { from: number; to: number } | null {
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
export function findLinkStartingAt(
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
 * Find all [[uuid]] and [[uuid#heading]] patterns and create decorations
 */
export function findAndDecorateLinks(doc: ProseMirrorNode): DecorationSet {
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
      const embeddedTitle = match[3] || null; // Title embedded in the link

      // Skip invalid matches (must have at least noteId or headingId)
      if (!noteId && !headingId) {
        continue;
      }

      // Normalize note IDs using shared utility
      // - Full EntityId (36 chars): lowercase
      // - Base32 ID (26 chars): lowercase
      // - Compact EntityId (22 chars): preserve case (case-sensitive)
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
      const headingText: string | null | undefined = headingCacheKey
        ? headingTextCache.get(headingCacheKey)
        : undefined;
      const { isHeadingBroken } = resolveHeadingSuffix(headingId, headingText);

      // Title used for cross-note display text and for most aria-label branches
      const title = noteTitleCache.get(resolvedNoteId) ?? embeddedTitle ?? 'Loading...';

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
        // Cross-note link: prefer DB title, fall back to embedded title
        displayText = `${title}${resolveHeadingSuffix(headingId, headingText).suffix}`;
      }

      const className = resolveNoteLinkClassName({ isNoteBroken, isHeadingBroken });
      const ariaLabel = resolveNoteLinkAriaLabel({
        title,
        isNoteBroken,
        isHeadingBroken,
        isSameNoteLink,
        sameNoteHeadingText: headingText,
      });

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
          span.setAttribute('aria-label', ariaLabel);
          span.textContent = `[[${displayText}]]`;

          // Direct click handler for iOS — ProseMirror's handleClick doesn't
          // reliably fire on widget decorations in WKWebView
          if (!isNoteBroken) {
            span.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              const nId = capturedIsSameNoteLink ? null : capturedNoteId;
              postToSwift('noteLink', { noteId: nId, headingId: capturedHeadingId });
            });
          }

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

    // Also find [[N:id|title]] note link alias format
    const noteLinkRegex = new RegExp(NOTE_LINK_PATTERN.source, NOTE_LINK_PATTERN.flags);
    let noteMatch;
    while ((noteMatch = noteLinkRegex.exec(text)) !== null) {
      const from = pos + noteMatch.index;
      const to = from + noteMatch[0].length;

      const parsed = parseNoteLink(noteMatch[0]);
      if (!parsed) {
        continue;
      }

      const noteId = parsed.noteId;
      const headingId = parsed.headingId ?? null;
      const embeddedTitle = parsed.title ?? null;

      const isNoteBroken = brokenLinkCache.has(noteId);

      // Get heading text from cache if we have a heading
      const headingCacheKey = headingId ? `${noteId}:${headingId}` : null;
      const headingText: string | null | undefined = headingCacheKey
        ? headingTextCache.get(headingCacheKey)
        : undefined;
      const { suffix: headingSuffix, isHeadingBroken } = resolveHeadingSuffix(
        headingId,
        headingText
      );

      // Build display text: prefer DB title, fall back to embedded title
      const title = noteTitleCache.get(noteId) ?? embeddedTitle ?? 'Loading...';
      const displayText = `${title}${headingSuffix}`;

      const className = resolveNoteLinkClassName({ isNoteBroken, isHeadingBroken });
      const ariaLabel = resolveNoteLinkAriaLabel({ title, isNoteBroken, isHeadingBroken });

      const capturedNoteId = noteId;
      const capturedHeadingId = headingId;

      const widget = Decoration.widget(
        to,
        () => {
          const span = document.createElement('span');
          span.className = className;
          span.setAttribute('data-note-id', capturedNoteId);
          if (capturedHeadingId) {
            span.setAttribute('data-heading-id', capturedHeadingId);
          }
          span.setAttribute('role', isNoteBroken ? 'text' : 'link');
          span.setAttribute('aria-label', ariaLabel);
          span.textContent = `[[${displayText}]]`;

          if (!isNoteBroken) {
            span.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              postToSwift('noteLink', { noteId: capturedNoteId, headingId: capturedHeadingId });
            });
          }

          return span;
        },
        { side: -1 }
      );

      const hideDecoration = Decoration.inline(from, to, {
        class: 'inter-note-link-hidden',
      });

      decorations.push(hideDecoration, widget);

      // Request note title from Swift if not cached
      if (!noteTitleCache.has(noteId)) {
        noteTitleCache.set(noteId, 'Loading...');
        postToSwift('requestNoteTitle', { noteId });
      }

      // Request heading text from Swift if not cached
      if (headingId && headingCacheKey && !headingTextCache.has(headingCacheKey)) {
        if (!pendingHeadingFetches.has(headingCacheKey)) {
          pendingHeadingFetches.add(headingCacheKey);
          postToSwift('requestHeadingText', { noteId, headingId });
        }
      }
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * iOS Inter-Note Link Extension
 */
export const iOSInterNoteLink = Extension.create({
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
