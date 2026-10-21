/**
 * Editor Context Menu Hook
 *
 * Handles the right-click context menu with Cut, Copy, Paste operations.
 * Manages clipboard serialization and deserialization for rich text.
 * Also handles spellcheck suggestions when right-clicking a misspelled word.
 */

import { useState, useCallback } from 'react';
import type { Editor } from '@tiptap/react';
import { sanitizeClipboardHtml } from '../../utils/clipboard-sanitizer';
import { isUrl } from './utils/pasteUrlOverSelection';
import { serializeRangeForClipboard } from './contextMenuClipboard';
import type { LinkTarget } from '../LinkContextMenu';

/**
 * Context menu state - includes position and selection bounds
 * Selection bounds are captured when menu opens since editor loses focus
 */
interface ContextMenuState {
  x: number;
  y: number;
  from: number;
  to: number;
  /** Note/task link under the pointer (or at the cursor for keyboard-opened menus) */
  linkTarget: LinkTarget | null;
}

/**
 * Info about a misspelled word found at right-click position
 */
interface SpellSuggestionState {
  word: string;
  from: number;
  to: number;
  suggestions: string[];
}

/**
 * Return value from the useEditorContextMenu hook
 */
interface UseEditorContextMenuReturn {
  /** Current context menu state (null if closed) */
  contextMenu: ContextMenuState | null;
  /** Spell suggestions for misspelled word at click position (null if none) */
  spellSuggestions: SpellSuggestionState | null;
  /** Handler for the contextmenu event */
  handleContextMenu: (e: React.MouseEvent) => void;
  /** Close the context menu */
  handleClose: () => void;
  /** Cut operation */
  handleCut: () => Promise<void>;
  /** Copy operation */
  handleCopy: () => Promise<void>;
  /** Paste operation (with HTML support) */
  handlePaste: () => Promise<void>;
  /** Paste as plain text operation */
  handlePasteAsPlainText: () => Promise<void>;
  /** Accept a spell suggestion, replacing the misspelled word */
  handleSuggestionAccept: (suggestion: string) => void;
  /** Permanently add the misspelled word to the custom dictionary */
  handleAddToDictionary: () => Promise<void>;
  /** Ignore the misspelled word for this session only */
  handleIgnoreWord: () => Promise<void>;
}

/**
 * Find the word at the given document position.
 * Returns the word text and its from/to positions, or null if the position is not on a word.
 */
export function getWordAtPos(
  editor: Editor,
  pos: number
): { word: string; from: number; to: number } | null {
  const doc = editor.state.doc;

  // Resolve the position to get context
  let resolvedPos;
  try {
    resolvedPos = doc.resolve(pos);
  } catch {
    return null;
  }

  // Must be inside a text node
  const parent = resolvedPos.parent;
  if (!parent.isTextblock) return null;

  // Get text content of the parent block and the offset within it
  const textContent = parent.textContent;
  const offsetInParent = resolvedPos.parentOffset;

  // Check character at cursor - if it's not a word character, return null
  const charAtCursor = textContent[offsetInParent] ?? textContent[offsetInParent - 1];
  if (!charAtCursor || !/\w/.test(charAtCursor)) return null;

  // Find start of word (scan left)
  let wordStart = offsetInParent;
  while (wordStart > 0 && /\w/.test(textContent[wordStart - 1] ?? '')) {
    wordStart--;
  }

  // Find end of word (scan right)
  let wordEnd = offsetInParent;
  while (wordEnd < textContent.length && /\w/.test(textContent[wordEnd] ?? '')) {
    wordEnd++;
  }

  if (wordStart === wordEnd) return null;

  const word = textContent.slice(wordStart, wordEnd);
  // Convert parent-relative offsets to document positions
  // resolvedPos.start() gives the start of the parent node's content
  const blockStart = resolvedPos.start();
  return { word, from: blockStart + wordStart, to: blockStart + wordEnd };
}

/**
 * The note/task link an element is (or is inside), if any.
 * Near-miss widgets are not links.
 */
export function getLinkTargetFromElement(element: Element | null): LinkTarget | null {
  // A link inside an embedded unfurl-card body belongs to a separate TipTap instance
  // (TaskUnfurlBodyEditor) with its own document. Its data-link-from/to positions are
  // meaningless against the outer editor's document, so never resolve a link target for
  // it - this is what keeps "no nested unfurl" from being reachable via right-click.
  if (element?.closest('[data-testid="task-unfurl-body"]')) return null;
  // The unfurl card's own rendered root carries no .task-link class - it's the
  // ReactRenderer wrapper TaskLink.ts mounts it in that carries data-task-id/
  // data-link-from/data-link-to (see createUnfurlCardWidget). Matching on the
  // attribute (excluding near-miss widgets, which carry it too but aren't real
  // links) lets right-clicking the card itself reach Unfurl/Collapse all, even
  // when every link in the note is already unfurled and no chip remains.
  const link = element?.closest(
    '.inter-note-link, .task-link, [data-task-id]:not(.task-link-near-miss)'
  );
  if (!link) return null;
  const taskId = link.getAttribute('data-task-id');
  if (taskId) {
    const fromAttr = link.getAttribute('data-link-from');
    const toAttr = link.getAttribute('data-link-to');
    if (fromAttr !== null && toAttr !== null) {
      return {
        kind: 'task',
        id: taskId,
        linkRange: { from: Number(fromAttr), to: Number(toAttr) },
      };
    }
    return { kind: 'task', id: taskId };
  }
  const noteId = link.getAttribute('data-note-id');
  if (!noteId) return null;
  const headingId = link.getAttribute('data-heading-id');
  return headingId ? { kind: 'note', id: noteId, headingId } : { kind: 'note', id: noteId };
}

/**
 * Write content to clipboard with both HTML and plain text formats
 */
async function writeToClipboard(html: string, plainText: string): Promise<void> {
  await navigator.clipboard.write([
    new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([plainText], { type: 'text/plain' }),
    }),
  ]);
}

/**
 * Helper to read blob as text (for clipboard reading)
 */
function readBlobAsText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as string);
    };
    reader.onerror = () => {
      reject(new Error(reader.error?.message ?? 'Failed to read blob'));
    };
    reader.readAsText(blob);
  });
}

/**
 * Hook to handle context menu interactions in the editor.
 *
 * Manages:
 * - Context menu state (position and selection bounds)
 * - Cut/Copy/Paste operations with rich text support
 * - Paste as plain text
 * - Spellcheck suggestions for misspelled words
 *
 * @param editor - TipTap editor instance
 * @returns Context menu state and handlers
 */
export function useEditorContextMenu(editor: Editor | null): UseEditorContextMenuReturn {
  // Context menu state - includes selection bounds for clipboard operations
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  // Spell suggestions state - set when right-clicking a misspelled word
  const [spellSuggestions, setSpellSuggestions] = useState<SpellSuggestionState | null>(null);

  /**
   * Handle context menu open
   * Shows custom context menu with Cut, Copy, Paste options
   * Captures selection bounds for clipboard operations since focus is lost when menu opens
   * Also checks if cursor is on a misspelled word to show spell suggestions
   */
  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      // Capture selection bounds - needed because editor loses focus when menu opens
      const { from, to } = editor?.state.selection ?? { from: 0, to: 0 };

      // Link under the pointer. Keyboard-opened menus (ContextMenu key, Shift+F10) report
      // detail 0 and target the editor itself, so use the link at the cursor instead.
      let linkTarget = getLinkTargetFromElement(e.target instanceof Element ? e.target : null);
      if (!linkTarget && e.detail === 0 && editor && from === to) {
        const { node } = editor.view.domAtPos(from);
        linkTarget = getLinkTargetFromElement(node instanceof Element ? node : node.parentElement);
      }
      setContextMenu({ x: e.clientX, y: e.clientY, from, to, linkTarget });

      // Check for misspelled word at click position (only when no text is selected)
      setSpellSuggestions(null);
      if (editor && from === to) {
        const clickPos = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
        if (clickPos) {
          const wordInfo = getWordAtPos(editor, clickPos.pos);
          if (wordInfo) {
            const api = window.electronAPI?.spellcheckSettings;
            if (api?.isWordMisspelled(wordInfo.word)) {
              const suggestions = api.getWordSuggestions(wordInfo.word);
              setSpellSuggestions({ ...wordInfo, suggestions });
            }
          }
        }
      }
    },
    [editor]
  );

  /**
   * Handle context menu close
   */
  const handleClose = useCallback(() => {
    setContextMenu(null);
    setSpellSuggestions(null);
  }, []);

  /**
   * Accept a spell suggestion — replaces the misspelled word with the chosen suggestion
   */
  const handleSuggestionAccept = useCallback(
    (suggestion: string) => {
      if (!editor || !spellSuggestions) return;
      const { from, to } = spellSuggestions;
      editor.chain().focus().setTextSelection({ from, to }).insertContent(suggestion).run();
      handleClose();
    },
    [editor, spellSuggestions, handleClose]
  );

  const handleAddToDictionary = useCallback(async () => {
    if (!spellSuggestions) return;
    await window.electronAPI?.spellcheckSettings?.addWordToDictionary(spellSuggestions.word);
    handleClose();
  }, [spellSuggestions, handleClose]);

  const handleIgnoreWord = useCallback(async () => {
    if (!spellSuggestions) return;
    await window.electronAPI?.spellcheckSettings?.ignoreWord(spellSuggestions.word);
    handleClose();
  }, [spellSuggestions, handleClose]);

  /**
   * Handle context menu Cut operation
   */
  const handleCut = useCallback(async () => {
    if (!editor || !contextMenu) return;

    const { from, to } = contextMenu;
    if (from === to) {
      // Nothing selected
      handleClose();
      return;
    }

    try {
      // Expand the range to include any collapsed-heading content, so cut both
      // copies and removes the hidden content (and clears collapsed for paste).
      const { html, plainText, to: expandedTo } = serializeRangeForClipboard(editor, from, to);
      await writeToClipboard(html, plainText);
      // Focus editor, restore the (expanded) selection, and delete
      editor.chain().focus().setTextSelection({ from, to: expandedTo }).deleteSelection().run();
      console.log('[useEditorContextMenu] Cut operation completed');
    } catch (err) {
      console.error('[useEditorContextMenu] Cut failed:', err);
    }

    handleClose();
  }, [editor, contextMenu, handleClose]);

  /**
   * Handle context menu Copy operation
   */
  const handleCopy = useCallback(async () => {
    if (!editor || !contextMenu) return;

    const { from, to } = contextMenu;
    if (from === to) {
      // Nothing selected
      handleClose();
      return;
    }

    try {
      // Expand the range to include any collapsed-heading content (clears
      // collapsed so the pasted content is visible).
      const { html, plainText } = serializeRangeForClipboard(editor, from, to);
      await writeToClipboard(html, plainText);
      console.log('[useEditorContextMenu] Copy operation completed');
    } catch (err) {
      console.error('[useEditorContextMenu] Copy failed:', err);
    }

    handleClose();
  }, [editor, contextMenu, handleClose]);

  /**
   * Handle context menu Paste operation
   */
  const handlePaste = useCallback(async () => {
    if (!editor || !contextMenu) return;

    const { from, to } = contextMenu;

    try {
      // If text is selected and clipboard contains a URL, create a link
      if (from !== to) {
        const plainText = await navigator.clipboard.readText();
        if (plainText && isUrl(plainText)) {
          const url = plainText.trim();
          editor
            .chain()
            .focus()
            .setTextSelection({ from, to })
            .setMark('link', { href: url, displayMode: 'link' })
            .run();
          console.log('[useEditorContextMenu] Paste URL as link over selection');
          handleClose();
          return;
        }
      }

      const items = await navigator.clipboard.read();
      let pasted = false;

      for (const item of items) {
        if (item.types.includes('text/html')) {
          const blob = await item.getType('text/html');
          const rawHtml = await readBlobAsText(blob);
          // Sanitize HTML to remove <meta charset>, <style>, and other unwanted elements
          const html = sanitizeClipboardHtml(rawHtml);
          // Focus editor, set position (delete selection if any), and insert
          if (from !== to) {
            editor.chain().focus().setTextSelection({ from, to }).deleteSelection().run();
          }
          editor.chain().focus().setTextSelection(from).insertContent(html).run();
          pasted = true;
          break;
        }
      }

      if (!pasted) {
        // Fallback to plain text
        const text = await navigator.clipboard.readText();
        if (from !== to) {
          editor.chain().focus().setTextSelection({ from, to }).deleteSelection().run();
        }
        editor.chain().focus().setTextSelection(from).insertContent(text).run();
      }

      console.log('[useEditorContextMenu] Paste operation completed');
    } catch (err) {
      console.error('[useEditorContextMenu] Paste failed:', err);
    }

    handleClose();
  }, [editor, contextMenu, handleClose]);

  /**
   * Handle context menu Paste Without Formatting operation
   * Pastes clipboard content as plain text, stripping all HTML formatting
   */
  const handlePasteAsPlainText = useCallback(async () => {
    if (!editor || !contextMenu) return;

    const { from, to } = contextMenu;

    try {
      const text = await navigator.clipboard.readText();

      // If text is selected and clipboard contains a URL, create a link
      if (from !== to && text && isUrl(text)) {
        const url = text.trim();
        editor
          .chain()
          .focus()
          .setTextSelection({ from, to })
          .setMark('link', { href: url, displayMode: 'link' })
          .run();
        console.log('[useEditorContextMenu] Paste URL as link over selection');
        handleClose();
        return;
      }

      // Focus editor, set position (delete selection if any), and insert
      if (from !== to) {
        editor.chain().focus().setTextSelection({ from, to }).deleteSelection().run();
      }
      editor.chain().focus().setTextSelection(from).insertContent(text).run();
      console.log('[useEditorContextMenu] Paste without formatting completed');
    } catch (err) {
      console.error('[useEditorContextMenu] Paste without formatting failed:', err);
    }

    handleClose();
  }, [editor, contextMenu, handleClose]);

  return {
    contextMenu,
    spellSuggestions,
    handleContextMenu,
    handleClose,
    handleCut,
    handleCopy,
    handlePaste,
    handlePasteAsPlainText,
    handleSuggestionAccept,
    handleAddToDictionary,
    handleIgnoreWord,
  };
}
